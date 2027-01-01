use crate::downloader::http::run_http_download;
use crate::downloader::media::run_media_download;
use crate::downloader::torrent::{is_torrent_source, run_torrent_download};
use crate::downloader::{
    infer_filename_from_url, is_media_site_url, now_timestamp, sanitize_filename,
    AddDownloadRequest, DownloadItem, DownloadStatus, DownloadStatusEvent, EVENT_DOWNLOAD_STATUS,
};
use crate::settings::SettingsStore;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub struct DownloadManager {
    items: Mutex<Vec<DownloadItem>>,
    active_tokens: Mutex<HashMap<String, CancellationToken>>,
    queue_file: PathBuf,
}

impl DownloadManager {
    pub fn new(app_data_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&app_data_dir);
        let queue_file = app_data_dir.join("queue.json");
        let loaded = Self::load_from_disk(&queue_file);

        Self {
            items: Mutex::new(loaded),
            active_tokens: Mutex::new(HashMap::new()),
            queue_file,
        }
    }

    fn load_from_disk(queue_file: &PathBuf) -> Vec<DownloadItem> {
        let Ok(raw) = fs::read_to_string(queue_file) else {
            return Vec::new();
        };
        let mut items: Vec<DownloadItem> = serde_json::from_str(&raw).unwrap_or_default();
        // Any download that was in-flight when the app closed is safely marked Paused
        for item in &mut items {
            if item.status == DownloadStatus::Downloading {
                item.status = DownloadStatus::Paused;
                item.speed_kbps = 0.0;
                item.time_left = "—".to_string();
            }
        }
        items
    }

    fn persist_snapshot(&self, snapshot: &[DownloadItem]) {
        if let Some(parent) = self.queue_file.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(snapshot) {
            let tmp = self.queue_file.with_extension("json.tmp");
            if fs::write(&tmp, json).is_ok() {
                let _ = fs::rename(&tmp, &self.queue_file);
            }
        }
    }

    pub fn list_downloads(&self) -> Vec<DownloadItem> {
        self.items
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn add_download(
        self: &Arc<Self>,
        app: &AppHandle,
        req: AddDownloadRequest,
    ) -> Result<DownloadItem, String> {
        let trimmed_url = req.url.trim().to_string();
        if trimmed_url.is_empty() {
            return Err("URL cannot be empty.".to_string());
        }

        let audio_only = req.audio_only.unwrap_or(false);
        let is_torrent = is_torrent_source(&trimmed_url);
        let is_media = !is_torrent
            && (req.is_media.unwrap_or(false)
                || is_media_site_url(&trimmed_url)
                || req.format_selector.is_some());

        let mut file_name = req
            .file_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(sanitize_filename)
            .unwrap_or_else(|| infer_filename_from_url(&trimmed_url, audio_only));

        if is_media {
            let desired_ext_clean = req
                .output_format
                .as_deref()
                .map(|e| e.trim().trim_start_matches('.').to_lowercase())
                .filter(|e| !e.is_empty())
                .unwrap_or_else(|| if audio_only { "mp3".to_string() } else { "mp4".to_string() });
            let desired_ext = format!(".{desired_ext_clean}");
            if !file_name.to_lowercase().ends_with(&desired_ext) {
                for strip in [".mp4", ".mkv", ".webm", ".mov", ".mp3", ".m4a", ".flac", ".wav", ".opus", ".m3u8", ".mpd"] {
                    if file_name.to_lowercase().ends_with(strip) {
                        let new_len = file_name.len().saturating_sub(strip.len());
                        file_name.truncate(new_len);
                        break;
                    }
                }
                file_name.push_str(&desired_ext);
            }
        }

        let can_start_now = req.start_now && self.active_count() < self.max_concurrent(app);
        let initial_status = if can_start_now {
            DownloadStatus::Downloading
        } else {
            DownloadStatus::Queued
        };

        let item = DownloadItem {
            id: Uuid::new_v4().to_string(),
            file_name,
            url: trimmed_url,
            save_dir: req.save_dir.trim().to_string(),
            category: req.category,
            size_bytes: 0,
            downloaded_bytes: 0,
            progress: 0.0,
            status: initial_status,
            time_left: "—".to_string(),
            speed_kbps: 0.0,
            last_try_date: now_timestamp(),
            source_label: req.source_label.or_else(|| {
                Some(if is_torrent {
                    "BitTorrent".to_string()
                } else if is_media {
                    "Media Grabber".to_string()
                } else {
                    "Direct HTTPS".to_string()
                })
            }),
            is_media,
            format_selector: req.format_selector,
            audio_only,
            output_format: req.output_format,
            audio_quality: req.audio_quality,
            embed_subtitles: req.embed_subtitles.unwrap_or(false),
            error_message: None,
            referrer: req.referrer,
            user_agent: req.user_agent,
            cookies: req.cookies,
        };

        {
            let mut guard = self.items.lock().map_err(|_| "Queue lock poisoned")?;
            guard.insert(0, item.clone());
            self.persist_snapshot(&guard);
        }

        if can_start_now {
            self.spawn_worker(app, item.clone());
        }

        Ok(item)
    }

    fn max_concurrent(&self, app: &AppHandle) -> usize {
        app.try_state::<Arc<SettingsStore>>()
            .map(|s| s.get().max_concurrent as usize)
            .unwrap_or(16)
            .clamp(1, 16)
    }

    fn active_count(&self) -> usize {
        self.active_tokens.lock().map(|t| t.len()).unwrap_or(0)
    }

    /// Start any Queued downloads while active transfers are below `max_concurrent` (up to 16).
    pub fn pump_queue(self: &Arc<Self>, app: &AppHandle) {
        let limit = self.max_concurrent(app);
        let active = self.active_count();
        if active >= limit {
            return;
        }
        let slots = limit - active;
        let mut to_start: Vec<DownloadItem> = Vec::new();
        {
            if let Ok(mut guard) = self.items.lock() {
                // Start oldest queued items first (new items are inserted at index 0)
                for item in guard.iter_mut().rev() {
                    if to_start.len() >= slots {
                        break;
                    }
                    if item.status == DownloadStatus::Queued {
                        item.status = DownloadStatus::Downloading;
                        item.error_message = None;
                        item.last_try_date = now_timestamp();
                        to_start.push(item.clone());
                    }
                }
                if !to_start.is_empty() {
                    self.persist_snapshot(&guard);
                }
            }
        }

        for target in to_start {
            let _ = app.emit(
                EVENT_DOWNLOAD_STATUS,
                DownloadStatusEvent {
                    id: target.id.clone(),
                    status: DownloadStatus::Downloading,
                    progress: target.progress,
                    size_bytes: target.size_bytes,
                    downloaded_bytes: target.downloaded_bytes,
                    file_name: target.file_name.clone(),
                    last_try_date: target.last_try_date.clone(),
                },
            );
            self.spawn_worker(app, target);
        }
    }

    pub fn resume_download(self: &Arc<Self>, app: &AppHandle, id: &str) -> Result<DownloadItem, String> {
        let can_start = self.active_count() < self.max_concurrent(app);
        let target: DownloadItem;
        {
            let mut guard = self.items.lock().map_err(|_| "Queue lock poisoned")?;
            let item = guard
                .iter_mut()
                .find(|d| d.id == id)
                .ok_or_else(|| "Download not found.".to_string())?;

            if item.status == DownloadStatus::Completed {
                return Ok(item.clone());
            }
            if item.status == DownloadStatus::Downloading {
                return Ok(item.clone());
            }

            item.status = if can_start {
                DownloadStatus::Downloading
            } else {
                DownloadStatus::Queued
            };
            item.error_message = None;
            item.last_try_date = now_timestamp();
            target = item.clone();
            self.persist_snapshot(&guard);
        }

        let _ = app.emit(
            EVENT_DOWNLOAD_STATUS,
            DownloadStatusEvent {
                id: target.id.clone(),
                status: target.status.clone(),
                progress: target.progress,
                size_bytes: target.size_bytes,
                downloaded_bytes: target.downloaded_bytes,
                file_name: target.file_name.clone(),
                last_try_date: target.last_try_date.clone(),
            },
        );

        if can_start {
            self.spawn_worker(app, target.clone());
        }
        Ok(target)
    }

    pub fn resume_all_downloads(self: &Arc<Self>, app: &AppHandle) -> Result<usize, String> {
        let ids_to_resume: Vec<String> = {
            let guard = self.items.lock().map_err(|_| "Queue lock poisoned")?;
            guard
                .iter()
                .filter(|d| {
                    matches!(
                        d.status,
                        DownloadStatus::Paused | DownloadStatus::Queued | DownloadStatus::Error
                    )
                })
                .map(|d| d.id.clone())
                .collect()
        };

        let mut resumed = 0;
        for id in ids_to_resume {
            if self.resume_download(app, &id).is_ok() {
                resumed += 1;
            }
        }
        Ok(resumed)
    }

    pub fn pause_download(self: &Arc<Self>, app: &AppHandle, id: &str) -> Result<(), String> {
        if let Some(token) = self
            .active_tokens
            .lock()
            .map_err(|_| "Token registry lock poisoned")?
            .remove(id)
        {
            token.cancel();
        }

        let mut updated: Option<DownloadItem> = None;
        {
            let mut guard = self.items.lock().map_err(|_| "Queue lock poisoned")?;
            if let Some(item) = guard.iter_mut().find(|d| d.id == id) {
                if item.status == DownloadStatus::Downloading || item.status == DownloadStatus::Queued {
                    item.status = DownloadStatus::Paused;
                    item.speed_kbps = 0.0;
                    item.time_left = "—".to_string();
                    updated = Some(item.clone());
                    self.persist_snapshot(&guard);
                }
            }
        }

        if let Some(item) = updated {
            let _ = app.emit(
                EVENT_DOWNLOAD_STATUS,
                DownloadStatusEvent {
                    id: item.id,
                    status: DownloadStatus::Paused,
                    progress: item.progress,
                    size_bytes: item.size_bytes,
                    downloaded_bytes: item.downloaded_bytes,
                    file_name: item.file_name,
                    last_try_date: item.last_try_date,
                },
            );
        }

        self.pump_queue(app);
        Ok(())
    }

    pub fn stop_all_downloads(&self, app: &AppHandle) -> Result<(), String> {
        {
            let mut tokens = self
                .active_tokens
                .lock()
                .map_err(|_| "Token registry lock poisoned")?;
            for (_, token) in tokens.drain() {
                token.cancel();
            }
        }

        let mut changed: Vec<DownloadItem> = Vec::new();
        {
            let mut guard = self.items.lock().map_err(|_| "Queue lock poisoned")?;
            for item in guard.iter_mut() {
                if item.status == DownloadStatus::Downloading {
                    item.status = DownloadStatus::Paused;
                    item.speed_kbps = 0.0;
                    item.time_left = "—".to_string();
                    changed.push(item.clone());
                }
            }
            if !changed.is_empty() {
                self.persist_snapshot(&guard);
            }
        }

        for item in changed {
            let _ = app.emit(
                EVENT_DOWNLOAD_STATUS,
                DownloadStatusEvent {
                    id: item.id,
                    status: DownloadStatus::Paused,
                    progress: item.progress,
                    size_bytes: item.size_bytes,
                    downloaded_bytes: item.downloaded_bytes,
                    file_name: item.file_name,
                    last_try_date: item.last_try_date,
                },
            );
        }

        Ok(())
    }

    pub fn delete_completed_downloads(&self) -> Result<usize, String> {
        let mut guard = self.items.lock().map_err(|_| "Queue lock poisoned")?;
        let before = guard.len();
        guard.retain(|d| d.status != DownloadStatus::Completed);
        let removed = before.saturating_sub(guard.len());
        if removed > 0 {
            self.persist_snapshot(&guard);
        }
        Ok(removed)
    }

    pub fn delete_download(&self, id: &str) -> Result<(), String> {
        if let Some(token) = self
            .active_tokens
            .lock()
            .map_err(|_| "Token registry lock poisoned")?
            .remove(id)
        {
            token.cancel();
        }

        let mut guard = self.items.lock().map_err(|_| "Queue lock poisoned")?;
        guard.retain(|d| d.id != id);
        self.persist_snapshot(&guard);
        Ok(())
    }

    pub fn remove_token(&self, id: &str) {
        if let Ok(mut tokens) = self.active_tokens.lock() {
            tokens.remove(id);
        }
    }

    pub fn update_progress_in_memory(
        &self,
        id: &str,
        downloaded_bytes: u64,
        size_bytes: u64,
        progress: f64,
        speed_kbps: f64,
        time_left: &str,
    ) {
        if let Ok(mut guard) = self.items.lock() {
            if let Some(item) = guard.iter_mut().find(|d| d.id == id) {
                item.downloaded_bytes = downloaded_bytes;
                if size_bytes > 0 {
                    item.size_bytes = size_bytes;
                }
                item.progress = progress;
                item.speed_kbps = speed_kbps;
                item.time_left = time_left.to_string();
            }
        }
    }

    pub fn update_status(
        &self,
        app: &AppHandle,
        id: &str,
        status: DownloadStatus,
        progress: f64,
        size_bytes: u64,
        downloaded_bytes: u64,
        error_message: Option<String>,
    ) {
        let mut emitted: Option<DownloadItem> = None;
        if let Ok(mut guard) = self.items.lock() {
            if let Some(item) = guard.iter_mut().find(|d| d.id == id) {
                item.status = status;
                item.progress = progress;
                if size_bytes > 0 {
                    item.size_bytes = size_bytes;
                }
                item.downloaded_bytes = downloaded_bytes;
                item.speed_kbps = 0.0;
                item.time_left = "—".to_string();
                item.last_try_date = now_timestamp();
                item.error_message = error_message;
                emitted = Some(item.clone());
                self.persist_snapshot(&guard);
            }
        }

        if let Some(item) = emitted {
            let _ = app.emit(
                EVENT_DOWNLOAD_STATUS,
                DownloadStatusEvent {
                    id: item.id,
                    status: item.status,
                    progress: item.progress,
                    size_bytes: item.size_bytes,
                    downloaded_bytes: item.downloaded_bytes,
                    file_name: item.file_name,
                    last_try_date: item.last_try_date,
                },
            );
        }
    }

    fn spawn_worker(self: &Arc<Self>, app: &AppHandle, item: DownloadItem) {
        let token = CancellationToken::new();
        if let Ok(mut tokens) = self.active_tokens.lock() {
            if let Some(prev) = tokens.insert(item.id.clone(), token.clone()) {
                prev.cancel();
            }
        }

        let app_clone = app.clone();
        let manager_clone = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            if is_torrent_source(&item.url) {
                run_torrent_download(app_clone, manager_clone, item, token).await;
            } else if item.is_media {
                run_media_download(app_clone, manager_clone, item, token).await;
            } else {
                run_http_download(app_clone, manager_clone, item, token).await;
            }
        });
    }
}
