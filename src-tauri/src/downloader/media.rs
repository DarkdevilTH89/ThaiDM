use crate::downloader::manager::DownloadManager;
use crate::downloader::{
    app_data_binary_path, format_eta, resolve_sidecar_binary, sanitize_filename,
    DownloadErrorEvent, DownloadItem, DownloadProgressEvent, DownloadStatus, MediaFormatOption,
    MediaProbeResult, EVENT_DOWNLOAD_ERROR, EVENT_DOWNLOAD_PROGRESS,
};
use crate::settings::{AppSettings, SettingsStore};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::fs;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio_util::sync::CancellationToken;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn configure_hidden(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

fn apply_request_headers(
    args: &mut Vec<String>,
    referrer: Option<&str>,
    user_agent: Option<&str>,
    cookies: Option<&str>,
) {
    if let Some(ref_url) = referrer.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--referer".to_string());
        args.push(ref_url.to_string());
    }
    if let Some(ua) = user_agent.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--user-agent".to_string());
        args.push(ua.to_string());
    }
    if let Some(cookie_hdr) = cookies.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--add-header".to_string());
        args.push(format!("Cookie:{cookie_hdr}"));
    }
}

fn estimate_stream_bytes(fmt: &Value, duration_secs: Option<u64>) -> Option<u64> {
    if let Some(exact) = fmt.get("filesize").and_then(|v| v.as_u64()).filter(|&n| n > 0) {
        return Some(exact);
    }
    if let Some(approx) = fmt
        .get("filesize_approx")
        .and_then(|v| v.as_u64())
        .filter(|&n| n > 0)
    {
        return Some(approx);
    }
    let dur = duration_secs.filter(|&d| d > 0)?;
    let tbr_kbps = fmt
        .get("tbr")
        .or_else(|| fmt.get("vbr"))
        .or_else(|| fmt.get("abr"))
        .and_then(|v| v.as_f64())
        .filter(|&b| b > 0.0)?;
    Some(((tbr_kbps * 1000.0 / 8.0) * dur as f64) as u64)
}

fn format_fps_suffix(fps: Option<u64>) -> String {
    match fps {
        Some(f) if f >= 50 => format!(" {f}fps"),
        _ => String::new(),
    }
}

/// Probe any video, audio, HLS/DASH stream, or streaming platform URL via `yt-dlp --dump-single-json`.
pub async fn probe_media(
    app: &AppHandle,
    url: &str,
    referrer: Option<&str>,
    user_agent: Option<&str>,
    cookies: Option<&str>,
) -> Result<MediaProbeResult, String> {
    let yt_dlp = resolve_sidecar_binary(app, "yt-dlp").ok_or_else(|| {
        "yt-dlp sidecar binary not found. Run `npm run fetch-sidecars` to install yt-dlp and ffmpeg."
            .to_string()
    })?;

    let mut args: Vec<String> = vec![
        "--dump-single-json".to_string(),
        "--no-warnings".to_string(),
        "--no-playlist".to_string(),
        "--skip-download".to_string(),
    ];
    apply_request_headers(&mut args, referrer, user_agent, cookies);
    args.push(url.to_string());

    let mut cmd = Command::new(&yt_dlp);
    configure_hidden(&mut cmd);
    cmd.args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to execute yt-dlp sidecar: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("yt-dlp probe failed: {}", stderr.trim()));
    }

    let json: Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Failed to parse yt-dlp metadata JSON: {e}"))?;

    let title = json
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Untitled Video")
        .to_string();
    let uploader = json
        .get("uploader")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let thumbnail = json
        .get("thumbnail")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let duration_seconds = json.get("duration").and_then(|v| v.as_u64());
    let extractor = json
        .get("extractor_key")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    // Collect available video resolutions, fps, and file sizes from yt-dlp `formats` (capped at 4K 2160p max)
    let mut heights: BTreeSet<u64> = BTreeSet::new();
    let mut best_audio_bytes: Option<u64> = None;
    let mut best_m4a_bytes: Option<u64> = None;
    let mut best_opus_bytes: Option<u64> = None;
    let mut best_video_by_height: std::collections::HashMap<u64, (u64, Option<u64>)> =
        std::collections::HashMap::new();
    let mut best_webm_4k_bytes: Option<u64> = None;

    if let Some(arr) = json.get("formats").and_then(|v| v.as_array()) {
        for fmt in arr {
            let vcodec = fmt.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
            let acodec = fmt.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
            let ext = fmt.get("ext").and_then(|v| v.as_str()).unwrap_or("");
            let est = estimate_stream_bytes(fmt, duration_seconds);

            if vcodec == "none" && acodec != "none" {
                if let Some(sz) = est {
                    best_audio_bytes = Some(best_audio_bytes.map_or(sz, |cur| cur.max(sz)));
                    if ext == "m4a" {
                        best_m4a_bytes = Some(best_m4a_bytes.map_or(sz, |cur| cur.max(sz)));
                    }
                    if ext == "webm" || ext == "opus" {
                        best_opus_bytes = Some(best_opus_bytes.map_or(sz, |cur| cur.max(sz)));
                    }
                }
                continue;
            }

            if let Some(h) = fmt.get("height").and_then(|v| v.as_u64()) {
                if (144..=2160).contains(&h) {
                    heights.insert(h);
                    let fps = fmt
                        .get("fps")
                        .and_then(|v| v.as_f64())
                        .map(|f| f.round() as u64);
                    // If stream already includes audio, keep as-is; otherwise add best audio size
                    let combined_est = match (est, acodec != "none") {
                        (Some(v_sz), true) => Some(v_sz),
                        (Some(v_sz), false) => Some(v_sz + best_audio_bytes.unwrap_or(0)),
                        (None, _) => None,
                    };
                    let entry = best_video_by_height.entry(h).or_insert((0, None));
                    if let Some(f) = fps {
                        entry.0 = entry.0.max(f);
                    }
                    if let Some(sz) = combined_est {
                        let prefer_mp4 = ext == "mp4";
                        if entry.1.is_none() || (prefer_mp4 && sz > 0) || sz > entry.1.unwrap_or(0) {
                            entry.1 = Some(sz);
                        }
                    }
                    if ext == "webm" {
                        if let Some(sz) = combined_est {
                            best_webm_4k_bytes =
                                Some(best_webm_4k_bytes.map_or(sz, |cur| cur.max(sz)));
                        }
                    }
                }
            }
        }
        // Second pass for video-only streams encountered before audio streams in `formats`
        if let Some(audio_sz) = best_audio_bytes {
            for fmt in arr {
                let acodec = fmt.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
                if acodec != "none" {
                    continue;
                }
                if let Some(h) = fmt.get("height").and_then(|v| v.as_u64()) {
                    if (144..=2160).contains(&h) {
                        if let Some(v_sz) = estimate_stream_bytes(fmt, duration_seconds) {
                            let combined = v_sz + audio_sz;
                            if let Some(entry) = best_video_by_height.get_mut(&h) {
                                if combined > entry.1.unwrap_or(0) {
                                    entry.1 = Some(combined);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let max_video_bytes = heights
        .iter()
        .rev()
        .find_map(|h| best_video_by_height.get(h).and_then(|e| e.1))
        .or_else(|| json.get("filesize").and_then(|v| v.as_u64()))
        .or_else(|| json.get("filesize_approx").and_then(|v| v.as_u64()));

    let mut options: Vec<MediaFormatOption> = vec![
        MediaFormatOption {
            id: "best-mp4".to_string(),
            label: "Best Quality up to 4K (MP4)".to_string(),
            format_selector:
                "bestvideo[height<=2160][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=2160]+bestaudio/best[height<=2160][ext=mp4]/best[height<=2160]/best"
                    .to_string(),
            ext: "mp4".to_string(),
            audio_only: false,
            filesize_approx: max_video_bytes,
        },
        MediaFormatOption {
            id: "best-mkv".to_string(),
            label: "Best Quality up to 4K (MKV — Original Codecs)".to_string(),
            format_selector: "bestvideo[height<=2160]+bestaudio/best[height<=2160]/best".to_string(),
            ext: "mkv".to_string(),
            audio_only: false,
            filesize_approx: max_video_bytes,
        },
        MediaFormatOption {
            id: "best-webm".to_string(),
            label: "Best Quality up to 4K (WebM)".to_string(),
            format_selector: "bestvideo[height<=2160][ext=webm]+bestaudio[ext=webm]/bestvideo[height<=2160]+bestaudio/best[height<=2160]/best"
                .to_string(),
            ext: "webm".to_string(),
            audio_only: false,
            filesize_approx: best_webm_4k_bytes.or(max_video_bytes),
        },
    ];

    for target_h in [2160_u64, 1440, 1080, 720, 480, 360, 240, 144] {
        let info = best_video_by_height.get(&target_h);
        if heights.contains(&target_h)
            || (heights.is_empty() && matches!(target_h, 1080 | 720 | 480 | 360))
        {
            let fps_suffix = format_fps_suffix(info.map(|e| e.0).filter(|&f| f > 0));
            let tag = match target_h {
                2160 => format!("2160p{fps_suffix} 4K (MP4)"),
                1440 => format!("1440p{fps_suffix} 2K (MP4)"),
                1080 => format!("1080p{fps_suffix} Full HD (MP4)"),
                720 => format!("720p{fps_suffix} HD (MP4)"),
                480 => format!("480p{fps_suffix} SD (MP4)"),
                360 => format!("360p{fps_suffix} (MP4)"),
                240 => format!("240p{fps_suffix} (MP4)"),
                _ => format!("144p{fps_suffix} (MP4)"),
            };
            options.push(MediaFormatOption {
                id: format!("mp4-{target_h}p"),
                label: tag,
                format_selector: format!(
                    "bestvideo[height<={target_h}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<={target_h}]+bestaudio/best[height<={target_h}]/best"
                ),
                ext: "mp4".to_string(),
                audio_only: false,
                filesize_approx: info.and_then(|e| e.1),
            });
        }
    }

    let dur_bitrate_bytes = |kbps: u64| -> Option<u64> {
        duration_seconds
            .filter(|&d| d > 0)
            .map(|d| (kbps * 1000 / 8) * d)
    };

    options.extend([
        MediaFormatOption {
            id: "audio-mp3-320".to_string(),
            label: "Audio Only — MP3 (320kbps High)".to_string(),
            format_selector: "bestaudio/best".to_string(),
            ext: "mp3".to_string(),
            audio_only: true,
            filesize_approx: dur_bitrate_bytes(320).or(best_audio_bytes),
        },
        MediaFormatOption {
            id: "audio-mp3".to_string(),
            label: "Audio Only — MP3 (192kbps Standard)".to_string(),
            format_selector: "bestaudio/best".to_string(),
            ext: "mp3".to_string(),
            audio_only: true,
            filesize_approx: dur_bitrate_bytes(192).or(best_audio_bytes),
        },
        MediaFormatOption {
            id: "audio-m4a".to_string(),
            label: "Audio Only — M4A (AAC)".to_string(),
            format_selector: "bestaudio[ext=m4a]/bestaudio/best".to_string(),
            ext: "m4a".to_string(),
            audio_only: true,
            filesize_approx: best_m4a_bytes.or(best_audio_bytes).or_else(|| dur_bitrate_bytes(128)),
        },
        MediaFormatOption {
            id: "audio-flac".to_string(),
            label: "Audio Only — FLAC (Lossless)".to_string(),
            format_selector: "bestaudio/best".to_string(),
            ext: "flac".to_string(),
            audio_only: true,
            filesize_approx: dur_bitrate_bytes(900).or(best_audio_bytes),
        },
        MediaFormatOption {
            id: "audio-wav".to_string(),
            label: "Audio Only — WAV (Uncompressed)".to_string(),
            format_selector: "bestaudio/best".to_string(),
            ext: "wav".to_string(),
            audio_only: true,
            filesize_approx: dur_bitrate_bytes(1411).or(best_audio_bytes),
        },
        MediaFormatOption {
            id: "audio-opus".to_string(),
            label: "Audio Only — Opus".to_string(),
            format_selector: "bestaudio/best".to_string(),
            ext: "opus".to_string(),
            audio_only: true,
            filesize_approx: best_opus_bytes.or(best_audio_bytes).or_else(|| dur_bitrate_bytes(160)),
        },
    ]);

    Ok(MediaProbeResult {
        url: url.to_string(),
        title,
        uploader,
        thumbnail,
        duration_seconds,
        extractor,
        formats: options,
    })
}

pub async fn run_media_download(
    app: AppHandle,
    manager: Arc<DownloadManager>,
    item: DownloadItem,
    token: CancellationToken,
) {
    let id = item.id.clone();
    let result = execute_yt_dlp_transfer(&app, &manager, &item, &token).await;

    manager.remove_token(&id);

    match result {
        Ok(MediaOutcome::Completed {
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
        Ok(MediaOutcome::Paused {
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

enum MediaOutcome {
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

fn parse_optional_u64(raw: &str) -> u64 {
    raw.trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v >= 0.0)
        .map(|v| v as u64)
        .unwrap_or(0)
}

fn parse_percent(raw: &str) -> Option<f64> {
    raw.trim()
        .trim_end_matches('%')
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
        .map(|v| v.clamp(0.0, 100.0))
}

async fn execute_yt_dlp_transfer(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    item: &DownloadItem,
    token: &CancellationToken,
) -> Result<MediaOutcome, String> {
    let yt_dlp = resolve_sidecar_binary(app, "yt-dlp").ok_or_else(|| {
        "yt-dlp sidecar binary not found. Run `npm run fetch-sidecars` to install yt-dlp and ffmpeg."
            .to_string()
    })?;
    let ffmpeg_opt = resolve_sidecar_binary(app, "ffmpeg");

    let save_dir = PathBuf::from(&item.save_dir);
    fs::create_dir_all(&save_dir)
        .await
        .map_err(|e| format!("Failed to create destination folder: {e}"))?;

    let safe_name = sanitize_filename(&item.file_name);
    let output_path = save_dir.join(&safe_name);

    let mut args: Vec<String> = vec![
        "--newline".to_string(),
        "--no-warnings".to_string(),
        "--no-playlist".to_string(),
        "--continue".to_string(),
        "--concurrent-fragments".to_string(),
        "16".to_string(),
        "--http-chunk-size".to_string(),
        "10M".to_string(),
        "--progress-template".to_string(),
        "download:THAIDM_PROG|%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s".to_string(),
    ];

    apply_request_headers(
        &mut args,
        item.referrer.as_deref(),
        item.user_agent.as_deref(),
        item.cookies.as_deref(),
    );

    let app_settings = app
        .try_state::<Arc<SettingsStore>>()
        .map(|s| s.get())
        .unwrap_or_else(AppSettings::default);
    let (default_selector, default_audio_only) = app_settings.default_format_selector();
    let effective_audio_only = item.audio_only || (item.format_selector.is_none() && default_audio_only);

    let has_ffmpeg = ffmpeg_opt.is_some();
    if let Some(ffmpeg_path) = ffmpeg_opt {
        args.push("--ffmpeg-location".to_string());
        args.push(ffmpeg_path.to_string_lossy().to_string());
    }

    if effective_audio_only {
        let audio_fmt = item
            .output_format
            .as_deref()
            .filter(|f| matches!(*f, "mp3" | "m4a" | "flac" | "wav" | "opus" | "aac" | "vorbis"))
            .unwrap_or("mp3");
        let audio_qual = item
            .audio_quality
            .as_deref()
            .filter(|q| !q.trim().is_empty())
            .unwrap_or("192K");
        args.extend([
            "-f".to_string(),
            item.format_selector
                .clone()
                .unwrap_or_else(|| "bestaudio/best".to_string()),
            "-x".to_string(),
            "--audio-format".to_string(),
            audio_fmt.to_string(),
            "--audio-quality".to_string(),
            audio_qual.to_string(),
        ]);
    } else {
        let merge_fmt = item
            .output_format
            .as_deref()
            .filter(|f| matches!(*f, "mp4" | "mkv" | "webm" | "mov" | "avi" | "flv"))
            .unwrap_or("mp4");
        args.extend([
            "-f".to_string(),
            item.format_selector
                .clone()
                .unwrap_or_else(|| default_selector.to_string()),
            "--merge-output-format".to_string(),
            merge_fmt.to_string(),
        ]);
    }

    if item.embed_subtitles {
        args.push("--write-subs".to_string());
        args.push("--write-auto-subs".to_string());
        args.push("--sub-langs".to_string());
        args.push("all,-live_chat".to_string());
        if has_ffmpeg {
            args.push("--embed-subs".to_string());
        }
    }

    if app_settings.embed_metadata && has_ffmpeg {
        args.push("--embed-metadata".to_string());
    }
    if app_settings.embed_thumbnail && has_ffmpeg {
        args.push("--embed-thumbnail".to_string());
    }

    args.push("-o".to_string());
    args.push(output_path.to_string_lossy().to_string());
    args.push(item.url.clone());

    let mut cmd = Command::new(&yt_dlp);
    configure_hidden(&mut cmd);
    cmd.args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch yt-dlp process: {e}"))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture yt-dlp stdout".to_string())?;
    let stderr_handle = child.stderr.take().map(|stderr| {
        tokio::spawn(async move {
            let mut buf = String::new();
            let mut reader = BufReader::new(stderr);
            let mut line = String::new();
            while let Ok(n) = reader.read_line(&mut line).await {
                if n == 0 {
                    break;
                }
                if buf.len() < 4096 {
                    buf.push_str(&line);
                }
                line.clear();
            }
            buf
        })
    });
    let mut lines = BufReader::new(stdout).lines();

    let mut last_emit = Instant::now() - Duration::from_millis(300);
    let mut latest_downloaded: u64 = item.downloaded_bytes;
    let mut latest_total: u64 = item.size_bytes;
    let mut latest_progress: f64 = item.progress;

    loop {
        let next_line = tokio::select! {
            _ = token.cancelled() => {
                // Cleanly kill yt-dlp child process to prevent orphaned processes
                let _ = child.kill().await;
                let _ = child.wait().await;
                return Ok(MediaOutcome::Paused {
                    total_bytes: latest_total,
                    downloaded_bytes: latest_downloaded,
                    progress: latest_progress,
                });
            }
            line_res = lines.next_line() => line_res,
        };

        let Ok(Some(line)) = next_line else {
            break;
        };

        if let Some(payload) = line.strip_prefix("THAIDM_PROG|") {
            let parts: Vec<&str> = payload.split('|').collect();
            if parts.len() >= 6 {
                let pct = parse_percent(parts[0]).unwrap_or(latest_progress);
                let dl_bytes = parse_optional_u64(parts[1]);
                let tot_exact = parse_optional_u64(parts[2]);
                let tot_est = parse_optional_u64(parts[3]);
                let total_bytes = if tot_exact > 0 {
                    tot_exact
                } else if tot_est > 0 {
                    tot_est
                } else {
                    latest_total
                };
                let speed_bps = parts[4].trim().parse::<f64>().ok().unwrap_or(0.0);
                let speed_kbps = (speed_bps / 1024.0).max(0.0);
                let eta_secs = parse_optional_u64(parts[5]);
                let time_left = if eta_secs > 0 {
                    format_eta(eta_secs)
                } else {
                    "—".to_string()
                };

                latest_downloaded = dl_bytes.max(latest_downloaded);
                latest_total = total_bytes.max(latest_downloaded);
                latest_progress = (pct * 10.0).round() / 10.0;

                if last_emit.elapsed() >= Duration::from_millis(250) {
                    manager.update_progress_in_memory(
                        &item.id,
                        latest_downloaded,
                        latest_total,
                        latest_progress,
                        speed_kbps,
                        &time_left,
                    );
                    let _ = app.emit(
                        EVENT_DOWNLOAD_PROGRESS,
                        DownloadProgressEvent {
                            id: item.id.clone(),
                            downloaded_bytes: latest_downloaded,
                            size_bytes: latest_total,
                            progress: latest_progress,
                            speed_kbps,
                            time_left,
                        },
                    );
                    last_emit = Instant::now();
                }
            }
        }
    }

    let wait_outcome = tokio::select! {
        _ = token.cancelled() => None,
        st = child.wait() => Some(st),
    };

    let status = match wait_outcome {
        None => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Ok(MediaOutcome::Paused {
                total_bytes: latest_total,
                downloaded_bytes: latest_downloaded,
                progress: latest_progress,
            });
        }
        Some(st) => st.map_err(|e| format!("Error waiting for yt-dlp: {e}"))?,
    };

    if !status.success() {
        let stderr_text = match stderr_handle {
            Some(h) => h.await.unwrap_or_default(),
            None => String::new(),
        };
        let detail = stderr_text
            .lines()
            .rev()
            .find(|l| !l.trim().is_empty())
            .map(|l| l.trim().to_string());
        return Err(match detail {
            Some(d) => format!("yt-dlp failed: {d}"),
            None => format!("yt-dlp exited with code {}", status.code().unwrap_or(-1)),
        });
    }

    let final_size = fs::metadata(&output_path)
        .await
        .map(|m| m.len())
        .unwrap_or(latest_total.max(latest_downloaded));

    Ok(MediaOutcome::Completed {
        total_bytes: final_size,
        downloaded_bytes: final_size,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateYtDlpResult {
    pub updated: bool,
    pub version: Option<String>,
    pub path: String,
    pub message: String,
}

pub async fn detect_binary_version(binary_path: &Path, version_arg: &str) -> Option<String> {
    let mut cmd = Command::new(binary_path);
    configure_hidden(&mut cmd);
    cmd.arg(version_arg)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let output = cmd.output().await.ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout.lines().next()?.trim();
    if first_line.is_empty() {
        None
    } else {
        Some(first_line.to_string())
    }
}

/// Update `yt-dlp`: if a writable copy already exists in `<app_data_dir>/bin/`, run `yt-dlp -U`.
/// Otherwise download the latest official release binary into `<app_data_dir>/bin/` so YouTube
/// and social grabbing stay working even when the bundled sidecar is inside a read-only install dir.
pub async fn update_yt_dlp_binary(app: &AppHandle) -> Result<UpdateYtDlpResult, String> {
    let target_path = app_data_binary_path(app, "yt-dlp")
        .ok_or_else(|| "Could not resolve Tauri app data directory.".to_string())?;

    if target_path.is_file() {
        let mut cmd = Command::new(&target_path);
        configure_hidden(&mut cmd);
        cmd.arg("-U")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if let Ok(output) = cmd.output().await {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
                let ver = detect_binary_version(&target_path, "--version").await;
                return Ok(UpdateYtDlpResult {
                    updated: !stdout.to_lowercase().contains("up to date"),
                    version: ver,
                    path: target_path.to_string_lossy().to_string(),
                    message: if stdout.is_empty() {
                        "yt-dlp check completed.".to_string()
                    } else {
                        stdout.lines().last().unwrap_or("yt-dlp updated.").to_string()
                    },
                });
            }
        }
    }

    // Download the latest official release binary into app data directory
    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Failed to create bin directory: {e}"))?;
    }

    let download_url = if cfg!(target_os = "windows") {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    } else if cfg!(target_os = "macos") {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos"
    } else {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
    };

    let client = reqwest::Client::builder()
        .user_agent("ThaiDM/0.1.0")
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let resp = client
        .get(download_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download latest yt-dlp: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "GitHub returned HTTP {} while downloading yt-dlp.",
            resp.status()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read yt-dlp binary payload: {e}"))?;

    let tmp_path = target_path.with_extension("download.tmp");
    fs::write(&tmp_path, &bytes)
        .await
        .map_err(|e| format!("Failed to save downloaded yt-dlp: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = std::fs::Permissions::from_mode(0o755);
        let _ = std::fs::set_permissions(&tmp_path, perms);
    }

    if target_path.exists() {
        let _ = fs::remove_file(&target_path).await;
    }
    fs::rename(&tmp_path, &target_path)
        .await
        .map_err(|e| format!("Failed to activate updated yt-dlp binary: {e}"))?;

    let ver = detect_binary_version(&target_path, "--version").await;
    Ok(UpdateYtDlpResult {
        updated: true,
        version: ver.clone(),
        path: target_path.to_string_lossy().to_string(),
        message: match ver {
            Some(v) => format!("Updated yt-dlp to {v} in app data directory."),
            None => "Downloaded latest yt-dlp binary into app data directory.".to_string(),
        },
    })
}
