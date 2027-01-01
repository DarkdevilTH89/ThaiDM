use crate::downloader::manager::DownloadManager;
use crate::downloader::media::probe_media;
use crate::downloader::torrent::is_torrent_source;
use crate::downloader::{is_media_site_url, AddDownloadRequest, DownloadCategory, MediaProbeResult};
use crate::settings::{SettingsStore, DEFAULT_BRIDGE_PORT};
use axum::extract::State;
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tower_http::cors::{AllowOrigin, CorsLayer};

pub const BRIDGE_HOST: &str = "127.0.0.1";
pub const EVENT_BRIDGE_URL_RECEIVED: &str = "bridge-url-received";
pub const EVENT_BRIDGE_STATUS_CHANGED: &str = "bridge-status-changed";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeStatus {
    pub online: bool,
    pub address: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BridgeAddRequest {
    pub url: String,
    pub filename: Option<String>,
    pub referrer: Option<String>,
    pub user_agent: Option<String>,
    pub cookies: Option<String>,
    pub is_media: Option<bool>,
    pub auto_start: Option<bool>,
    pub format_selector: Option<String>,
    pub audio_only: Option<bool>,
    pub output_format: Option<String>,
    pub audio_quality: Option<String>,
    pub embed_subtitles: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BridgeProbeRequest {
    pub url: String,
    pub referrer: Option<String>,
    pub user_agent: Option<String>,
    pub cookies: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeUrlEvent {
    pub url: String,
    pub filename: Option<String>,
    pub referrer: Option<String>,
    pub user_agent: Option<String>,
    pub cookies: Option<String>,
    pub is_media: bool,
    pub auto_started: bool,
    pub format_selector: Option<String>,
    pub audio_only: Option<bool>,
    pub output_format: Option<String>,
    pub audio_quality: Option<String>,
    pub embed_subtitles: Option<bool>,
}

#[derive(Debug, Serialize)]
struct ProbeResponse {
    ok: bool,
    result: Option<MediaProbeResult>,
    message: Option<String>,
}

#[derive(Debug, Serialize)]
struct HealthResponse {
    status: &'static str,
    app: &'static str,
    version: &'static str,
}

#[derive(Debug, Serialize)]
struct AddResponse {
    accepted: bool,
    message: String,
    auto_started: bool,
}

pub struct BridgeRegistry {
    status: Mutex<BridgeStatus>,
    pending_url: Mutex<Option<BridgeUrlEvent>>,
}

impl BridgeRegistry {
    pub fn new(port: u16) -> Self {
        Self {
            status: Mutex::new(BridgeStatus {
                online: false,
                address: format!("{BRIDGE_HOST}:{port}"),
                error: None,
            }),
            pending_url: Mutex::new(None),
        }
    }

    pub fn set_pending_url(&self, ev: BridgeUrlEvent) {
        if let Ok(mut guard) = self.pending_url.lock() {
            *guard = Some(ev);
        }
    }

    pub fn take_pending_url(&self) -> Option<BridgeUrlEvent> {
        self.pending_url.lock().ok().and_then(|mut g| g.take())
    }

    pub fn get_status(&self) -> BridgeStatus {
        self.status
            .lock()
            .map(|g| g.clone())
            .unwrap_or(BridgeStatus {
                online: false,
                address: format!("{BRIDGE_HOST}:{DEFAULT_BRIDGE_PORT}"),
                error: Some("Bridge lock poisoned".to_string()),
            })
    }

    pub fn set_status(&self, app: &AppHandle, port: u16, online: bool, error: Option<String>) {
        let next = BridgeStatus {
            online,
            address: format!("{BRIDGE_HOST}:{port}"),
            error,
        };
        if let Ok(mut guard) = self.status.lock() {
            *guard = next.clone();
        }
        let _ = app.emit(EVENT_BRIDGE_STATUS_CHANGED, next);
    }
}

#[derive(Clone)]
struct BridgeAppState {
    app: AppHandle,
    manager: Arc<DownloadManager>,
    settings: Arc<SettingsStore>,
    registry: Arc<BridgeRegistry>,
}

fn extract_ext_lower(raw: &str) -> Option<String> {
    let without_query = raw.split(['?', '#']).next().unwrap_or(raw);
    let last_segment = without_query.rsplit(['/', '\\']).next().unwrap_or(without_query);
    let (_, ext) = last_segment.rsplit_once('.')?;
    let clean = ext.trim().to_lowercase();
    if clean.is_empty() || clean.len() > 10 {
        None
    } else {
        Some(clean)
    }
}

fn is_split_rar_ext(ext: &str) -> bool {
    let bytes = ext.as_bytes();
    bytes.len() >= 2
        && bytes[0] == b'r'
        && (bytes[1] == b'0' || bytes[1] == b'1')
        && bytes[1..].iter().all(|b| b.is_ascii_digit())
}

fn infer_category_for_bridge(url: &str, filename: Option<&str>, is_media: bool) -> DownloadCategory {
    if is_torrent_source(url)
        || filename
            .map(|f| f.to_lowercase().ends_with(".torrent"))
            .unwrap_or(false)
    {
        return DownloadCategory::Torrents;
    }
    if is_media {
        return DownloadCategory::Video;
    }
    let ext = filename
        .and_then(extract_ext_lower)
        .or_else(|| extract_ext_lower(url))
        .unwrap_or_default();

    if matches!(
        ext.as_str(),
        "3gp"
            | "asf"
            | "avi"
            | "f4v"
            | "flv"
            | "m4v"
            | "mkv"
            | "mov"
            | "mp4"
            | "mpe"
            | "mpeg"
            | "mpg"
            | "ogv"
            | "qt"
            | "rm"
            | "rmvb"
            | "ts"
            | "webm"
            | "wmv"
    ) {
        return DownloadCategory::Video;
    }
    if matches!(
        ext.as_str(),
        "aac" | "aif" | "flac" | "m4a" | "mp3" | "mpa" | "ogg" | "opus" | "ra" | "wav" | "wma"
    ) {
        return DownloadCategory::Music;
    }
    if is_split_rar_ext(&ext)
        || matches!(
            ext.as_str(),
            "7z" | "ace"
                | "arj"
                | "bz2"
                | "gz"
                | "gzip"
                | "lzh"
                | "rar"
                | "sea"
                | "sit"
                | "sitx"
                | "tar"
                | "z"
                | "zip"
        )
    {
        return DownloadCategory::Compressed;
    }
    if matches!(
        ext.as_str(),
        "apk" | "appimage" | "bin" | "deb" | "dmg" | "exe" | "img" | "iso" | "msi" | "msu" | "pkg" | "rpm"
    ) {
        return DownloadCategory::Programs;
    }
    DownloadCategory::Documents
}

async fn handle_health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        app: "ThaiDM",
        version: env!("CARGO_PKG_VERSION"),
    })
}

async fn handle_probe(
    State(state): State<BridgeAppState>,
    Json(payload): Json<BridgeProbeRequest>,
) -> (StatusCode, Json<ProbeResponse>) {
    let trimmed_url = payload.url.trim().to_string();
    if !(trimmed_url.starts_with("http://") || trimmed_url.starts_with("https://")) {
        return (
            StatusCode::BAD_REQUEST,
            Json(ProbeResponse {
                ok: false,
                result: None,
                message: Some("URL must start with http:// or https://".to_string()),
            }),
        );
    }

    match probe_media(
        &state.app,
        &trimmed_url,
        payload.referrer.as_deref(),
        payload.user_agent.as_deref(),
        payload.cookies.as_deref(),
    )
    .await
    {
        Ok(res) => (
            StatusCode::OK,
            Json(ProbeResponse {
                ok: true,
                result: Some(res),
                message: None,
            }),
        ),
        Err(err) => (
            StatusCode::OK,
            Json(ProbeResponse {
                ok: false,
                result: None,
                message: Some(err),
            }),
        ),
    }
}

async fn handle_add(
    State(state): State<BridgeAppState>,
    Json(payload): Json<BridgeAddRequest>,
) -> (StatusCode, Json<AddResponse>) {
    let trimmed_url = payload.url.trim().to_string();
    let lower_url = trimmed_url.to_lowercase();
    let is_local_torrent = lower_url.ends_with(".torrent") && std::path::Path::new(&trimmed_url).is_file();
    if !(lower_url.starts_with("http://")
        || lower_url.starts_with("https://")
        || lower_url.starts_with("magnet:?")
        || is_local_torrent)
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(AddResponse {
                accepted: false,
                message: "URL must start with http://, https://, magnet:?, or be a .torrent file"
                    .to_string(),
                auto_started: false,
            }),
        );
    }

    let current_settings = state.settings.get();
    let is_media = payload.is_media.unwrap_or_else(|| is_media_site_url(&trimmed_url));
    let requested_auto_start = payload
        .auto_start
        .unwrap_or(current_settings.auto_start_bridge_downloads);
    // If "Ask where to save" is enabled, always show the save prompt instead of silently auto-starting
    let auto_start = requested_auto_start && !current_settings.ask_save_location;

    // Bring main ไทยDM window to the foreground (recreating WebView if unloaded in Low-RAM tray mode)
    let was_unloaded = crate::show_main_window(&state.app);

    if auto_start {
        let (default_fmt, default_audio_only) = current_settings.default_format_selector();
        let effective_audio_only = payload.audio_only.unwrap_or(is_media && default_audio_only);
        let category = if is_media && effective_audio_only {
            DownloadCategory::Music
        } else {
            infer_category_for_bridge(&trimmed_url, payload.filename.as_deref(), is_media)
        };
        let req = AddDownloadRequest {
            url: trimmed_url.clone(),
            file_name: payload.filename.clone(),
            save_dir: current_settings.default_download_dir.clone(),
            category,
            start_now: true,
            format_selector: payload.format_selector.clone().or_else(|| {
                if is_media {
                    Some(default_fmt.to_string())
                } else {
                    None
                }
            }),
            audio_only: Some(effective_audio_only),
            is_media: Some(is_media),
            output_format: payload.output_format.clone(),
            audio_quality: payload.audio_quality.clone(),
            embed_subtitles: payload.embed_subtitles,
            source_label: Some("Browser Extension".to_string()),
            referrer: payload.referrer.clone(),
            user_agent: payload.user_agent.clone(),
            cookies: payload.cookies.clone(),
        };
        if let Err(err) = state.manager.add_download(&state.app, req) {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(AddResponse {
                    accepted: false,
                    message: err,
                    auto_started: false,
                }),
            );
        }
    }

    // Notify frontend to open pre-filled modal (or refresh list when auto_started).
    // If the WebView was just recreated from Low-RAM tray mode, also queue it so React picks it up on mount.
    let event_payload = BridgeUrlEvent {
        url: trimmed_url,
        filename: payload.filename,
        referrer: payload.referrer,
        user_agent: payload.user_agent,
        cookies: payload.cookies,
        is_media,
        auto_started: auto_start,
        format_selector: payload.format_selector,
        audio_only: payload.audio_only,
        output_format: payload.output_format,
        audio_quality: payload.audio_quality,
        embed_subtitles: payload.embed_subtitles,
    };
    if was_unloaded {
        state.registry.set_pending_url(event_payload.clone());
    }
    let _ = state.app.emit(EVENT_BRIDGE_URL_RECEIVED, event_payload);

    (
        StatusCode::OK,
        Json(AddResponse {
            accepted: true,
            message: if auto_start {
                "Download started in ไทยDM.".to_string()
            } else {
                "Sent to ไทยDM.".to_string()
            },
            auto_started: auto_start,
        }),
    )
}

/// Spawn the loopback-only HTTP bridge strictly on `127.0.0.1:<port>` (never `0.0.0.0`).
pub fn spawn_localhost_bridge(
    app: AppHandle,
    manager: Arc<DownloadManager>,
    settings: Arc<SettingsStore>,
    registry: Arc<BridgeRegistry>,
) {
    let port = settings.get().bridge_port;

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(
            |origin: &HeaderValue, _req_parts| {
                origin
                    .to_str()
                    .map(|o| {
                        o.starts_with("chrome-extension://")
                            || o.starts_with("moz-extension://")
                            || o == "http://localhost:1420"
                            || o == "http://127.0.0.1:1420"
                    })
                    .unwrap_or(false)
            },
        ))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT]);

    let state = BridgeAppState {
        app: app.clone(),
        manager,
        settings,
        registry: Arc::clone(&registry),
    };

    let router = Router::new()
        .route("/health", get(handle_health))
        .route("/add", post(handle_add))
        .route("/probe", post(handle_probe))
        .layer(cors)
        .with_state(state);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));

    tauri::async_runtime::spawn(async move {
        match tokio::net::TcpListener::bind(addr).await {
            Ok(listener) => {
                registry.set_status(&app, port, true, None);
                if let Err(err) = axum::serve(listener, router).await {
                    registry.set_status(
                        &app,
                        port,
                        false,
                        Some(format!("Bridge server stopped: {err}")),
                    );
                }
            }
            Err(err) => {
                registry.set_status(
                    &app,
                    port,
                    false,
                    Some(format!("Could not bind 127.0.0.1:{port}: {err}")),
                );
            }
        }
    });
}
