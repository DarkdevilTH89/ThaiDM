use crate::downloader::manager::DownloadManager;
use crate::downloader::{
    DownloadErrorEvent, DownloadItem, DownloadProgressEvent, DownloadStatus,
    EVENT_DOWNLOAD_ERROR, EVENT_DOWNLOAD_PROGRESS,
};
use librqbit::{AddTorrent, AddTorrentOptions, Session, SessionOptions};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::fs;
use tokio_util::sync::CancellationToken;

pub fn is_torrent_source(raw_url: &str) -> bool {
    let trimmed = raw_url.trim();
    let lower = trimmed.to_lowercase();
    if lower.starts_with("magnet:?") {
        return true;
    }
    let path_part = lower.split(['?', '#']).next().unwrap_or(&lower);
    path_part.ends_with(".torrent")
}

pub async fn run_torrent_download(
    app: AppHandle,
    manager: Arc<DownloadManager>,
    item: DownloadItem,
    token: CancellationToken,
) {
    let id = item.id.clone();
    let result = execute_torrent_transfer(&app, &manager, &item, &token).await;

    manager.remove_token(&id);

    match result {
        Ok(TorrentOutcome::Completed {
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
        Ok(TorrentOutcome::Paused {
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

enum TorrentOutcome {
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

async fn execute_torrent_transfer(
    app: &AppHandle,
    manager: &Arc<DownloadManager>,
    item: &DownloadItem,
    token: &CancellationToken,
) -> Result<TorrentOutcome, String> {
    let save_dir = PathBuf::from(&item.save_dir);
    fs::create_dir_all(&save_dir)
        .await
        .map_err(|e| format!("Failed to create torrent destination folder: {e}"))?;

    let mut opts = SessionOptions::default();
    opts.persistence = None;

    let session = Session::new_with_opts(save_dir.clone(), opts)
        .await
        .map_err(|e| format!("Failed to start torrent session: {e}"))?;

    let trimmed = item.url.trim();
    let add_torrent = if trimmed.to_lowercase().starts_with("http://")
        || trimmed.to_lowercase().starts_with("https://")
        || trimmed.to_lowercase().starts_with("magnet:?")
    {
        AddTorrent::from_url(trimmed)
    } else {
        let local_path = trimmed.strip_prefix("file:///").unwrap_or(trimmed);
        let bytes = fs::read(local_path)
            .await
            .map_err(|e| format!("Failed to read .torrent file: {e}"))?;
        AddTorrent::from_bytes(bytes)
    };

    let add_opts = AddTorrentOptions {
        overwrite: true,
        ..Default::default()
    };

    let response = tokio::select! {
        _ = token.cancelled() => {
            session.stop().await;
            return Ok(TorrentOutcome::Paused {
                total_bytes: item.size_bytes,
                downloaded_bytes: item.downloaded_bytes,
                progress: item.progress,
            });
        }
        res = session.add_torrent(add_torrent, Some(add_opts)) => {
            res.map_err(|e| format!("Failed to add torrent: {e}"))?
        }
    };

    let handle = response
        .into_handle()
        .ok_or_else(|| "Torrent handle was not returned by session.".to_string())?;

    let mut last_total = item.size_bytes;
    let mut last_dl = item.downloaded_bytes;
    let mut last_pct = item.progress;
    let mut interval = tokio::time::interval(Duration::from_millis(400));

    loop {
        tokio::select! {
            _ = token.cancelled() => {
                let _ = session.pause(&handle).await;
                session.stop().await;
                return Ok(TorrentOutcome::Paused {
                    total_bytes: last_total,
                    downloaded_bytes: last_dl,
                    progress: last_pct,
                });
            }
            _ = interval.tick() => {
                let stats = handle.stats();
                last_total = stats.total_bytes.max(last_dl);
                last_dl = stats.progress_bytes;
                last_pct = if stats.total_bytes > 0 {
                    (((stats.progress_bytes as f64 / stats.total_bytes as f64) * 100.0) * 10.0).round() / 10.0
                } else {
                    0.0
                };

                let speed_kbps = stats
                    .live
                    .as_ref()
                    .map(|l| (l.download_speed.mbps * 1024.0 / 8.0).max(0.0))
                    .unwrap_or(0.0);

                let time_left = stats
                    .live
                    .as_ref()
                    .and_then(|l| l.time_remaining.as_ref())
                    .map(|d| d.to_string())
                    .unwrap_or_else(|| "—".to_string());

                manager.update_progress_in_memory(
                    &item.id,
                    last_dl,
                    last_total,
                    last_pct.min(99.9),
                    speed_kbps,
                    &time_left,
                );

                let _ = app.emit(
                    EVENT_DOWNLOAD_PROGRESS,
                    DownloadProgressEvent {
                        id: item.id.clone(),
                        downloaded_bytes: last_dl,
                        size_bytes: last_total,
                        progress: last_pct.min(99.9),
                        speed_kbps,
                        time_left,
                    },
                );

                if stats.finished {
                    break;
                }
                if let Some(err) = stats.error {
                    session.stop().await;
                    return Err(format!("Torrent error: {err}"));
                }
            }
        }
    }

    session.stop().await;

    Ok(TorrentOutcome::Completed {
        total_bytes: last_total.max(last_dl),
        downloaded_bytes: last_total.max(last_dl),
    })
}
