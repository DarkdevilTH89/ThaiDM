use crate::downloader::manager::DownloadManager;
use crate::downloader::{
    format_eta, DownloadErrorEvent, DownloadItem, DownloadProgressEvent, DownloadStatus,
    EVENT_DOWNLOAD_ERROR, EVENT_DOWNLOAD_PROGRESS,
};
use futures_util::StreamExt;
use reqwest::header::{ACCEPT, ACCEPT_LANGUAGE, ACCEPT_RANGES, CONTENT_LENGTH, COOKIE, RANGE, REFERER};
use reqwest::StatusCode;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::fs::{self, OpenOptions};
use tokio::io::{AsyncSeekExt, AsyncWriteExt, BufWriter, SeekFrom};
use tokio_util::sync::CancellationToken;

/// Number of parallel HTTP Range connections per file when the server supports Range requests.
const PARALLEL_SEGMENTS: u64 = 8;
/// Minimum file size (2 MB) before splitting into parallel range segments.
const MIN_SEGMENTED_SIZE_BYTES: u64 = 2 * 1024 * 1024;
/// Disk write buffer per stream for maximum throughput.
const WRITE_BUF_BYTES: usize = 256 * 1024;

pub async fn run_http_download(
    app: AppHandle,
    manager: Arc<DownloadManager>,
    item: DownloadItem,
    token: CancellationToken,
) {
    let id = item.id.clone();
    let result = execute_http_transfer(&app, &manager, &item, &token).await;

    manager.remove_token(&id);

    match result {
        Ok(TransferOutcome::Completed {
            total_bytes,
            downloaded_bytes,
        }) => {
            manager.update_status(
                &app,
                &id,
                DownloadStatus::Completed,
                100.0,
                total_bytes.max(downloaded_bytes),
                downloaded_bytes,
                None,
            );
        }
        Ok(TransferOutcome::Paused {
            total_bytes,
            downloaded_bytes,
            progress,
        }) => {
            manager.update_status(
                &app,
                &id,
                DownloadStatus::Paused,
                progress,
                total_bytes,
                downloaded_bytes,
                None,
            );
        }
        Err(err_msg) => {
            let _ = app.emit(
                EVENT_DOWNLOAD_ERROR,
                DownloadErrorEvent {
                    id: id.clone(),
                    message: err_msg.clone(),
                },
            );
            manager.update_status(
                &app,
                &id,
                DownloadStatus::Error,
                item.progress,
                item.size_bytes,
                item.downloaded_bytes,
                Some(err_msg),
            );
        }
    }

    manager.pump_queue(&app);
}

enum TransferOutcome {
    Completed {
        total_bytes: u64,
        downloaded_bytes: u64,
    },
    Paused {
        total_bytes: u64,
        downloaded_bytes: u64,
        progress: f64,
    },
}

fn build_http_client(item: &DownloadItem) -> Result<reqwest::Client, String> {
    let user_agent = item
        .user_agent
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        );

    reqwest::Client::builder()
        .user_agent(user_agent)
        .tcp_nodelay(true)
        .pool_idle_timeout(Duration::from_secs(60))
        .pool_max_idle_per_host(16)
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

fn apply_common_headers(
    mut req: reqwest::RequestBuilder,
    item: &DownloadItem,
) -> reqwest::RequestBuilder {
    req = req
        .header(ACCEPT, "*/*")
        .header(ACCEPT_LANGUAGE, "en-US,en;q=0.9,th;q=0.8");
    if let Some(ref referer) = item.referrer {
        let trimmed = referer.trim();
        if !trimmed.is_empty() {
            req = req.header(REFERER, trimmed);
        }
    }
    if let Some(ref cookie_header) = item.cookies {
        let trimmed = cookie_header.trim();
        if !trimmed.is_empty() {
            req = req.header(COOKIE, trimmed);
        }
    }
    req
}

/// Probe via HEAD to check if the server supports fast multi-connection Range downloads.
async fn probe_range_support(client: &reqwest::Client, item: &DownloadItem) -> Option<u64> {
    let head_req = apply_common_headers(client.head(&item.url), item);
    let resp = tokio::time::timeout(Duration::from_secs(6), head_req.send())
        .await
        .ok()?
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let accepts_bytes = resp
        .headers()
        .get(ACCEPT_RANGES)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_lowercase().contains("bytes"))
        .unwrap_or(false);
    if !accepts_bytes {
        return None;
    }
    let total = resp
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())?;
    if total >= MIN_SEGMENTED_SIZE_BYTES {
        Some(total)
    } else {
        None
    }
}

/// Full-speed multi-connection (8 parallel Range streams) transfer.
async fn execute_segmented_http(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    client: &reqwest::Client,
    item: &DownloadItem,
    total_bytes: u64,
    part_path: &PathBuf,
    final_path: &PathBuf,
    token: &CancellationToken,
) -> Result<TransferOutcome, String> {
    // Pre-allocate destination .part file
    {
        let file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(part_path)
            .await
            .map_err(|e| format!("Failed to create destination file: {e}"))?;
        file.set_len(total_bytes)
            .await
            .map_err(|e| format!("Failed to pre-allocate file space: {e}"))?;
    }

    let downloaded_counter = Arc::new(AtomicU64::new(0));
    let seg_size = total_bytes / PARALLEL_SEGMENTS;
    let mut handles = Vec::with_capacity(PARALLEL_SEGMENTS as usize);

    for seg_idx in 0..PARALLEL_SEGMENTS {
        let start = seg_idx * seg_size;
        let end = if seg_idx == PARALLEL_SEGMENTS - 1 {
            total_bytes - 1
        } else {
            (seg_idx + 1) * seg_size - 1
        };

        let client_clone = client.clone();
        let item_clone = item.clone();
        let path_clone = part_path.clone();
        let counter_clone = Arc::clone(&downloaded_counter);
        let token_clone = token.clone();

        handles.push(tokio::spawn(async move {
            let req = apply_common_headers(client_clone.get(&item_clone.url), &item_clone)
                .header(RANGE, format!("bytes={start}-{end}"));

            let resp = tokio::select! {
                _ = token_clone.cancelled() => return Ok::<(), String>(()),
                r = req.send() => r.map_err(|e| format!("Segment {seg_idx} request failed: {e}"))?,
            };

            let status = resp.status();
            if status != StatusCode::PARTIAL_CONTENT && !status.is_success() {
                return Err(format!("Segment {seg_idx} returned HTTP {}", status.as_u16()));
            }

            let mut file = OpenOptions::new()
                .write(true)
                .open(&path_clone)
                .await
                .map_err(|e| format!("Segment {seg_idx} open failed: {e}"))?;
            file.seek(SeekFrom::Start(start))
                .await
                .map_err(|e| format!("Segment {seg_idx} seek failed: {e}"))?;

            let mut writer = BufWriter::with_capacity(WRITE_BUF_BYTES, file);
            let mut stream = resp.bytes_stream();

            loop {
                let next_chunk = tokio::select! {
                    _ = token_clone.cancelled() => {
                        let _ = writer.flush().await;
                        return Ok(());
                    }
                    c = stream.next() => c,
                };
                let Some(chunk_res) = next_chunk else {
                    break;
                };
                let chunk = chunk_res.map_err(|e| format!("Segment {seg_idx} read error: {e}"))?;
                writer
                    .write_all(&chunk)
                    .await
                    .map_err(|e| format!("Segment {seg_idx} write error: {e}"))?;
                counter_clone.fetch_add(chunk.len() as u64, Ordering::Relaxed);
            }

            writer
                .flush()
                .await
                .map_err(|e| format!("Segment {seg_idx} flush error: {e}"))?;
            Ok(())
        }));
    }

    // Emit live combined speed & progress every 250ms while all 8 segments run at full speed
    let progress_done = CancellationToken::new();
    let progress_done_clone = progress_done.clone();
    let app_clone = app.clone();
    let manager_clone = Arc::clone(manager);
    let item_id = item.id.clone();
    let counter_for_ui = Arc::clone(&downloaded_counter);
    let token_for_ui = token.clone();

    let reporter = tokio::spawn(async move {
        let mut window_start = Instant::now();
        let mut window_base: u64 = 0;
        let mut interval = tokio::time::interval(Duration::from_millis(250));
        loop {
            tokio::select! {
                _ = progress_done_clone.cancelled() => break,
                _ = token_for_ui.cancelled() => break,
                _ = interval.tick() => {
                    let dl = counter_for_ui.load(Ordering::Relaxed).min(total_bytes);
                    let elapsed = window_start.elapsed().as_secs_f64().max(0.05);
                    let delta = dl.saturating_sub(window_base);
                    let bytes_per_sec = delta as f64 / elapsed;
                    let speed_kbps = bytes_per_sec / 1024.0;
                    let progress = ((dl as f64 / total_bytes as f64) * 100.0).clamp(0.0, 99.9);
                    let rounded_pct = (progress * 10.0).round() / 10.0;
                    let time_left = if total_bytes > dl && bytes_per_sec > 1.0 {
                        format_eta(((total_bytes - dl) as f64 / bytes_per_sec) as u64)
                    } else {
                        "—".to_string()
                    };

                    manager_clone.update_progress_in_memory(
                        &item_id,
                        dl,
                        total_bytes,
                        rounded_pct,
                        speed_kbps,
                        &time_left,
                    );
                    let _ = app_clone.emit(
                        EVENT_DOWNLOAD_PROGRESS,
                        DownloadProgressEvent {
                            id: item_id.clone(),
                            downloaded_bytes: dl,
                            size_bytes: total_bytes,
                            progress: rounded_pct,
                            speed_kbps,
                            time_left,
                        },
                    );
                    if window_start.elapsed() >= Duration::from_secs(2) {
                        window_start = Instant::now();
                        window_base = dl;
                    }
                }
            }
        }
    });

    let mut first_err: Option<String> = None;
    for handle in handles {
        match handle.await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                if first_err.is_none() {
                    first_err = Some(e);
                }
            }
            Err(e) => {
                if first_err.is_none() {
                    first_err = Some(format!("Segment worker panicked: {e}"));
                }
            }
        }
    }

    progress_done.cancel();
    let _ = reporter.await;

    let final_dl = downloaded_counter.load(Ordering::Relaxed).min(total_bytes);

    if token.is_cancelled() {
        let _ = fs::remove_file(part_path).await;
        let pct = ((final_dl as f64 / total_bytes as f64) * 100.0).clamp(0.0, 99.9);
        return Ok(TransferOutcome::Paused {
            total_bytes,
            downloaded_bytes: final_dl,
            progress: (pct * 10.0).round() / 10.0,
        });
    }

    if let Some(err) = first_err {
        let _ = fs::remove_file(part_path).await;
        return Err(err);
    }

    if final_path.exists() {
        let _ = fs::remove_file(final_path).await;
    }
    fs::rename(part_path, final_path)
        .await
        .map_err(|e| format!("Failed to finalize downloaded file: {e}"))?;

    Ok(TransferOutcome::Completed {
        total_bytes,
        downloaded_bytes: total_bytes,
    })
}

async fn execute_http_transfer(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    item: &DownloadItem,
    token: &CancellationToken,
) -> Result<TransferOutcome, String> {
    let save_dir = PathBuf::from(&item.save_dir);
    fs::create_dir_all(&save_dir)
        .await
        .map_err(|e| format!("Failed to create destination folder: {e}"))?;

    let final_path = save_dir.join(&item.file_name);
    let part_path = save_dir.join(format!("{}.thaidm.part", item.file_name));

    let existing_bytes = match fs::metadata(&part_path).await {
        Ok(meta) => meta.len(),
        Err(_) => 0,
    };

    let client = build_http_client(item)?;

    // For fresh downloads, use 8 parallel HTTP Range connections whenever the server supports it
    if existing_bytes == 0 {
        if let Some(total_bytes) = probe_range_support(&client, item).await {
            return execute_segmented_http(
                app,
                manager,
                &client,
                item,
                total_bytes,
                &part_path,
                &final_path,
                token,
            )
            .await;
        }
    }

    let build_request = |with_range: bool| {
        let mut r = apply_common_headers(client.get(&item.url), item);
        if with_range && existing_bytes > 0 {
            r = r.header(RANGE, format!("bytes={existing_bytes}-"));
        }
        r
    };

    let req = build_request(true);

    let mut response = tokio::select! {
        _ = token.cancelled() => {
            let pct = if item.size_bytes > 0 {
                (existing_bytes as f64 / item.size_bytes as f64) * 100.0
            } else {
                item.progress
            };
            return Ok(TransferOutcome::Paused {
                total_bytes: item.size_bytes,
                downloaded_bytes: existing_bytes,
                progress: pct.clamp(0.0, 99.9),
            });
        }
        res = req.send() => res.map_err(|e| format!("Network request failed: {e}"))?,
    };

    // If a stale partial file triggered 416 Range Not Satisfiable, retry cleanly from byte 0
    if existing_bytes > 0 && response.status() == StatusCode::RANGE_NOT_SATISFIABLE {
        let _ = fs::remove_file(&part_path).await;
        response = build_request(false)
            .send()
            .await
            .map_err(|e| format!("Network request failed: {e}"))?;
    }

    let status = response.status();
    if !status.is_success() && status != StatusCode::PARTIAL_CONTENT {
        if status == StatusCode::UNAUTHORIZED {
            return Err(
                "Server returned HTTP 401 (Unauthorized). This download requires browser session cookies or the link expired — trigger the download from your browser with the ไทยDM extension enabled."
                    .to_string(),
            );
        }
        return Err(format!("Server returned HTTP status {}", status.as_u16()));
    }

    let is_resuming = existing_bytes > 0 && status == StatusCode::PARTIAL_CONTENT;
    let content_len = response
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);

    let total_bytes = if is_resuming {
        if content_len > 0 {
            existing_bytes + content_len
        } else {
            item.size_bytes
        }
    } else {
        content_len
    };

    let mut downloaded_bytes = if is_resuming { existing_bytes } else { 0 };

    let raw_file = if is_resuming {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .await
            .map_err(|e| format!("Failed to open partial file for resume: {e}"))?
    } else {
        OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
            .await
            .map_err(|e| format!("Failed to create partial file: {e}"))?
    };

    let mut file = BufWriter::with_capacity(WRITE_BUF_BYTES, raw_file);
    let mut stream = response.bytes_stream();
    let mut last_emit = Instant::now() - Duration::from_millis(300);
    let mut window_start = Instant::now();
    let mut window_bytes: u64 = 0;

    loop {
        let next_chunk = tokio::select! {
            _ = token.cancelled() => {
                let _ = file.flush().await;
                let pct = if total_bytes > 0 {
                    (downloaded_bytes as f64 / total_bytes as f64) * 100.0
                } else {
                    0.0
                };
                return Ok(TransferOutcome::Paused {
                    total_bytes,
                    downloaded_bytes,
                    progress: (pct * 10.0).round() / 10.0,
                });
            }
            chunk = stream.next() => chunk,
        };

        let Some(chunk_res) = next_chunk else {
            break;
        };
        let chunk = chunk_res.map_err(|e| format!("Stream read error: {e}"))?;

        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Disk write error: {e}"))?;

        let n = chunk.len() as u64;
        downloaded_bytes += n;
        window_bytes += n;

        if last_emit.elapsed() >= Duration::from_millis(250) {
            let elapsed_secs = window_start.elapsed().as_secs_f64().max(0.05);
            let bytes_per_sec = window_bytes as f64 / elapsed_secs;
            let speed_kbps = bytes_per_sec / 1024.0;
            let progress = if total_bytes > 0 {
                ((downloaded_bytes as f64 / total_bytes as f64) * 100.0).clamp(0.0, 99.9)
            } else {
                0.0
            };
            let time_left = if total_bytes > downloaded_bytes && bytes_per_sec > 1.0 {
                let rem_secs = ((total_bytes - downloaded_bytes) as f64 / bytes_per_sec) as u64;
                format_eta(rem_secs)
            } else {
                "—".to_string()
            };

            let rounded_pct = (progress * 10.0).round() / 10.0;
            manager.update_progress_in_memory(
                &item.id,
                downloaded_bytes,
                total_bytes,
                rounded_pct,
                speed_kbps,
                &time_left,
            );

            let _ = app.emit(
                EVENT_DOWNLOAD_PROGRESS,
                DownloadProgressEvent {
                    id: item.id.clone(),
                    downloaded_bytes,
                    size_bytes: total_bytes,
                    progress: rounded_pct,
                    speed_kbps,
                    time_left,
                },
            );

            last_emit = Instant::now();
            if window_start.elapsed() >= Duration::from_secs(2) {
                window_start = Instant::now();
                window_bytes = 0;
            }
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Failed to flush file to disk: {e}"))?;
    drop(file);

    if final_path.exists() {
        let _ = fs::remove_file(&final_path).await;
    }
    fs::rename(&part_path, &final_path)
        .await
        .map_err(|e| format!("Failed to finalize downloaded file: {e}"))?;

    Ok(TransferOutcome::Completed {
        total_bytes: total_bytes.max(downloaded_bytes),
        downloaded_bytes,
    })
}
