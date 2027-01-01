use crate::AppLifecycleState;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::fs;
use tokio::io::AsyncWriteExt;

pub const GITHUB_REPO_OWNER: &str = "DarkdevilTH89";
pub const GITHUB_REPO_NAME: &str = "ThaiDM";
pub const EVENT_APP_UPDATE_STATUS: &str = "app-update-status";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UpdatePhase {
    Idle,
    Checking,
    UpToDate,
    Downloading,
    Ready,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateStatus {
    pub phase: UpdatePhase,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_url: Option<String>,
    pub release_notes: Option<String>,
    pub asset_name: Option<String>,
    pub downloaded_path: Option<String>,
    pub progress: f64,
    pub message: Option<String>,
}

impl Default for AppUpdateStatus {
    fn default() -> Self {
        Self {
            phase: UpdatePhase::Idle,
            current_version: env!("CARGO_PKG_VERSION").to_string(),
            latest_version: None,
            release_url: None,
            release_notes: None,
            asset_name: None,
            downloaded_path: None,
            progress: 0.0,
            message: None,
        }
    }
}

pub struct UpdaterRegistry {
    status: Mutex<AppUpdateStatus>,
    in_progress: Mutex<bool>,
}

impl UpdaterRegistry {
    pub fn new() -> Self {
        Self {
            status: Mutex::new(AppUpdateStatus::default()),
            in_progress: Mutex::new(false),
        }
    }

    pub fn get_status(&self) -> AppUpdateStatus {
        self.status
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    fn set_status(&self, app: &AppHandle, next: AppUpdateStatus) {
        if let Ok(mut guard) = self.status.lock() {
            *guard = next.clone();
        }
        let _ = app.emit(EVENT_APP_UPDATE_STATUS, next);
    }

    fn try_begin(&self) -> bool {
        if let Ok(mut guard) = self.in_progress.lock() {
            if *guard {
                return false;
            }
            *guard = true;
            return true;
        }
        false
    }

    fn finish(&self) {
        if let Ok(mut guard) = self.in_progress.lock() {
            *guard = false;
        }
    }
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    draft: Option<bool>,
    prerelease: Option<bool>,
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches(['v', 'V', '.']);
    let core = cleaned.split(['-', '+']).next()?;
    let parts: Vec<&str> = core.split('.').collect();
    let major = parts.first()?.parse::<u64>().ok()?;
    let minor = parts.get(1).copied().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.get(2).copied().unwrap_or("0").parse::<u64>().ok()?;
    // Support compact 2-part release tags like `0.121169` matching semver `0.12.1169`
    if parts.len() == 2 && minor >= 100_000 {
        return Some((major, minor / 10_000, minor % 10_000));
    }
    Some((major, minor, patch))
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(l), Some(c)) => l > c,
        _ => false,
    }
}

fn pick_installer_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    #[cfg(target_os = "windows")]
    {
        assets
            .iter()
            .find(|a| {
                let lower = a.name.to_lowercase();
                lower.ends_with("-setup.exe") || lower.ends_with(".exe")
            })
            .or_else(|| assets.iter().find(|a| a.name.to_lowercase().ends_with(".msi")))
    }

    #[cfg(target_os = "macos")]
    {
        assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(".dmg"))
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        assets
            .iter()
            .find(|a| {
                let lower = a.name.to_lowercase();
                lower.ends_with(".appimage") || lower.ends_with(".deb")
            })
    }
}

/// Spawn a non-blocking background update check shortly after startup and repeat every 6 hours
/// so ไทยDM stays up to date automatically even when running continuously in the system tray.
pub fn spawn_startup_update_check(app: AppHandle, registry: Arc<UpdaterRegistry>) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(4)).await;
        loop {
            let _ = check_and_download_update(&app, &registry).await;
            tokio::time::sleep(Duration::from_secs(6 * 60 * 60)).await;
        }
    });
}

/// Check GitHub Releases for a newer version of ไทยDM and automatically download the installer
/// into `<app_data_dir>/updates/` in the background when found.
pub async fn check_and_download_update(
    app: &AppHandle,
    registry: &Arc<UpdaterRegistry>,
) -> Result<AppUpdateStatus, String> {
    if !registry.try_begin() {
        return Ok(registry.get_status());
    }

    let result = run_update_flow(app, registry).await;
    registry.finish();

    match result {
        Ok(status) => Ok(status),
        Err(err_msg) => {
            let err_status = AppUpdateStatus {
                phase: UpdatePhase::Error,
                current_version: env!("CARGO_PKG_VERSION").to_string(),
                message: Some(err_msg.clone()),
                ..AppUpdateStatus::default()
            };
            registry.set_status(app, err_status);
            Err(err_msg)
        }
    }
}

async fn run_update_flow(
    app: &AppHandle,
    registry: &Arc<UpdaterRegistry>,
) -> Result<AppUpdateStatus, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();

    registry.set_status(
        app,
        AppUpdateStatus {
            phase: UpdatePhase::Checking,
            current_version: current_version.clone(),
            message: Some("Checking GitHub for new releases...".to_string()),
            ..AppUpdateStatus::default()
        },
    );

    let client = reqwest::Client::builder()
        .user_agent(format!("ThaiDM/{current_version}"))
        .timeout(Duration::from_secs(30))
        .pool_idle_timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Failed to initialize update HTTP client: {e}"))?;

    let api_url = format!(
        "https://api.github.com/repos/{GITHUB_REPO_OWNER}/{GITHUB_REPO_NAME}/releases/latest"
    );

    let resp = client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub Releases: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "GitHub Releases API returned HTTP {}",
            resp.status()
        ));
    }

    let body_bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read GitHub release response: {e}"))?;
    let release: GitHubRelease = serde_json::from_slice(&body_bytes)
        .map_err(|e| format!("Failed to parse GitHub release metadata: {e}"))?;

    if release.draft.unwrap_or(false) || release.prerelease.unwrap_or(false) {
        let up_to_date = AppUpdateStatus {
            phase: UpdatePhase::UpToDate,
            current_version: current_version.clone(),
            latest_version: Some(current_version),
            release_url: Some(release.html_url),
            message: Some("ไทยDM is up to date.".to_string()),
            ..AppUpdateStatus::default()
        };
        registry.set_status(app, up_to_date.clone());
        return Ok(up_to_date);
    }

    let latest_clean = release.tag_name.trim().trim_start_matches(['v', 'V', '.']).to_string();
    if !is_newer_version(&latest_clean, &current_version) {
        let up_to_date = AppUpdateStatus {
            phase: UpdatePhase::UpToDate,
            current_version: current_version.clone(),
            latest_version: Some(latest_clean),
            release_url: Some(release.html_url),
            message: Some("You are running the latest version of ไทยDM.".to_string()),
            ..AppUpdateStatus::default()
        };
        registry.set_status(app, up_to_date.clone());
        return Ok(up_to_date);
    }

    let asset = pick_installer_asset(&release.assets).ok_or_else(|| {
        format!(
            "New release v{latest_clean} found, but no compatible installer asset was attached."
        )
    })?;

    let updates_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data directory: {e}"))?
        .join("updates")
        .join(&latest_clean);

    fs::create_dir_all(&updates_dir)
        .await
        .map_err(|e| format!("Failed to create updates directory: {e}"))?;

    let dest_path = updates_dir.join(&asset.name);

    // If this exact installer was already downloaded completely, mark Ready immediately!
    if let Ok(meta) = fs::metadata(&dest_path).await {
        let expected = asset.size.unwrap_or(0);
        if meta.len() > 0 && (expected == 0 || meta.len() == expected) {
            let ready = AppUpdateStatus {
                phase: UpdatePhase::Ready,
                current_version,
                latest_version: Some(latest_clean.clone()),
                release_url: Some(release.html_url),
                release_notes: release.body,
                asset_name: Some(asset.name.clone()),
                downloaded_path: Some(dest_path.to_string_lossy().to_string()),
                progress: 100.0,
                message: Some(format!("ไทยDM v{latest_clean} is ready to install.")),
            };
            registry.set_status(app, ready.clone());
            return Ok(ready);
        }
    }

    // Stream the new installer automatically in the background
    let dl_client = reqwest::Client::builder()
        .user_agent(format!("ThaiDM/{current_version}"))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Failed to build download client: {e}"))?;

    let dl_resp = dl_client
        .get(&asset.browser_download_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download update installer: {e}"))?;

    if !dl_resp.status().is_success() {
        return Err(format!(
            "Update download failed with HTTP {}",
            dl_resp.status()
        ));
    }

    let total_bytes = dl_resp
        .content_length()
        .or(asset.size)
        .unwrap_or(0);

    let tmp_path = dest_path.with_extension("part");
    let mut file = fs::File::create(&tmp_path)
        .await
        .map_err(|e| format!("Failed to create temporary update file: {e}"))?;

    registry.set_status(
        app,
        AppUpdateStatus {
            phase: UpdatePhase::Downloading,
            current_version: current_version.clone(),
            latest_version: Some(latest_clean.clone()),
            release_url: Some(release.html_url.clone()),
            release_notes: release.body.clone(),
            asset_name: Some(asset.name.clone()),
            downloaded_path: None,
            progress: 0.0,
            message: Some(format!("Downloading ไทยDM v{latest_clean}...")),
        },
    );

    let mut stream = dl_resp.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_millis(400);

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Error reading update stream: {e}"))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Error writing update installer: {e}"))?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(300) {
            let pct = if total_bytes > 0 {
                ((downloaded as f64 / total_bytes as f64) * 100.0).min(99.9)
            } else {
                0.0
            };
            registry.set_status(
                app,
                AppUpdateStatus {
                    phase: UpdatePhase::Downloading,
                    current_version: current_version.clone(),
                    latest_version: Some(latest_clean.clone()),
                    release_url: Some(release.html_url.clone()),
                    release_notes: release.body.clone(),
                    asset_name: Some(asset.name.clone()),
                    downloaded_path: None,
                    progress: (pct * 10.0).round() / 10.0,
                    message: Some(format!("Downloading ไทยDM v{latest_clean}... ({pct:.0}%)")),
                },
            );
            last_emit = Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Failed to flush update installer: {e}"))?;
    drop(file);

    if dest_path.exists() {
        let _ = fs::remove_file(&dest_path).await;
    }
    fs::rename(&tmp_path, &dest_path)
        .await
        .map_err(|e| format!("Failed to finalize downloaded installer: {e}"))?;

    let ready = AppUpdateStatus {
        phase: UpdatePhase::Ready,
        current_version,
        latest_version: Some(latest_clean.clone()),
        release_url: Some(release.html_url),
        release_notes: release.body,
        asset_name: Some(asset.name.clone()),
        downloaded_path: Some(dest_path.to_string_lossy().to_string()),
        progress: 100.0,
        message: Some(format!("ไทยDM v{latest_clean} downloaded and ready to install.")),
    };
    registry.set_status(app, ready.clone());
    Ok(ready)
}

/// Launch the downloaded installer and exit ไทยDM cleanly so the upgrade can proceed.
pub fn launch_downloaded_installer(
    app: &AppHandle,
    registry: &Arc<UpdaterRegistry>,
) -> Result<(), String> {
    let status = registry.get_status();
    let installer_path = status
        .downloaded_path
        .ok_or_else(|| "No downloaded update installer is ready yet.".to_string())?;
    let path = PathBuf::from(&installer_path);
    if !path.is_file() {
        return Err("Downloaded installer file could not be found on disk.".to_string());
    }

    spawn_installer_process(&path)?;

    if let Some(lifecycle) = app.try_state::<AppLifecycleState>() {
        lifecycle.allow_exit.store(true, Ordering::SeqCst);
    }
    app.exit(0);
    Ok(())
}

fn spawn_installer_process(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let lower = path.to_string_lossy().to_lowercase();
        if lower.ends_with(".msi") {
            std::process::Command::new("msiexec")
                .arg("/i")
                .arg(path)
                .spawn()
                .map_err(|e| format!("Failed to launch MSI installer: {e}"))?;
        } else {
            std::process::Command::new(path)
                .spawn()
                .map_err(|e| format!("Failed to launch setup installer: {e}"))?;
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Failed to open macOS update DMG: {e}"))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("Failed to open update package: {e}"))?;
        Ok(())
    }
}
