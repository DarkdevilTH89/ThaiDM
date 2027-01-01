export type DownloadCategory =
  | "video"
  | "music"
  | "documents"
  | "programs"
  | "compressed"
  | "torrents";

export type SidebarFilter =
  | "all"
  | DownloadCategory
  | "unfinished"
  | "finished";

export type DownloadStatus = "downloading" | "completed" | "paused" | "queued" | "error";

export interface DownloadItem {
  id: string;
  fileName: string;
  url: string;
  saveDir: string;
  category: DownloadCategory;
  sizeBytes: number;
  downloadedBytes?: number;
  progress: number; // 0..100
  status: DownloadStatus;
  timeLeft: string;
  speedKBps: number; // mapped from speedKbps in Rust
  lastTryDate: string;
  sourceLabel?: string | null;
  isMedia?: boolean;
  formatSelector?: string | null;
  audioOnly?: boolean;
  errorMessage?: string | null;
}

export interface MediaFormatOption {
  id: string;
  label: string;
  formatSelector: string;
  ext: string;
  audioOnly: boolean;
  filesizeApprox?: number | null;
}

export interface MediaProbeResult {
  url: string;
  title: string;
  uploader?: string | null;
  thumbnail?: string | null;
  durationSeconds?: number | null;
  extractor?: string | null;
  formats: MediaFormatOption[];
}

export interface SidecarStatus {
  ytDlpReady: boolean;
  ffmpegReady: boolean;
  ytDlpPath?: string | null;
  ffmpegPath?: string | null;
  defaultDownloadDir: string;
}

export interface DownloadProgressEvent {
  id: string;
  downloadedBytes: number;
  sizeBytes: number;
  progress: number;
  speedKbps: number;
  timeLeft: string;
}

export interface DownloadStatusEvent {
  id: string;
  status: DownloadStatus;
  progress: number;
  sizeBytes: number;
  downloadedBytes: number;
  fileName: string;
  lastTryDate: string;
}

export interface DownloadErrorEvent {
  id: string;
  message: string;
}

export interface BridgeStatus {
  online: boolean;
  address: string;
  error?: string | null;
}

export interface BridgeUrlEvent {
  url: string;
  filename?: string | null;
  referrer?: string | null;
  userAgent?: string | null;
  cookies?: string | null;
  isMedia: boolean;
  autoStarted: boolean;
  formatSelector?: string | null;
  audioOnly?: boolean | null;
  outputFormat?: string | null;
  audioQuality?: string | null;
  embedSubtitles?: boolean | null;
}

export type PreferredQuality = "best_mp4" | "1080p" | "720p" | "audio_mp3";

export interface AppSettings {
  defaultDownloadDir: string;
  maxConcurrent: number;
  askSaveLocation: boolean;
  autoStartBridgeDownloads: boolean;
  minimizeToTrayOnClose: boolean;
  launchAtStartup: boolean;
  lowRamTrayMode: boolean;
  autoCheckUpdates: boolean;
  preferredQuality: PreferredQuality;
  embedThumbnail: boolean;
  embedMetadata: boolean;
  bridgePort: number;
}

export type UpdatePhase =
  | "idle"
  | "checking"
  | "up_to_date"
  | "downloading"
  | "ready"
  | "error";

export interface AppUpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  latestVersion?: string | null;
  releaseUrl?: string | null;
  releaseNotes?: string | null;
  assetName?: string | null;
  downloadedPath?: string | null;
  progress: number;
  message?: string | null;
}

export interface DiagnosticsInfo {
  bridge: BridgeStatus;
  ytDlpVersion?: string | null;
  ffmpegVersion?: string | null;
  ytDlpPath?: string | null;
  ffmpegPath?: string | null;
  usingUpdatedYtDlp: boolean;
}

export interface UpdateYtDlpResult {
  updated: boolean;
  version?: string | null;
  path: string;
  message: string;
}

export const CATEGORY_LABELS: Record<DownloadCategory, string> = {
  video: "Video (YouTube / Social)",
  music: "Music",
  documents: "Documents",
  programs: "Programs",
  compressed: "Compressed",
  torrents: "Torrents",
};

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(idx >= 2 ? 2 : 1)} ${units[idx]}`;
}

export function formatSpeed(speedKBps: number): string {
  if (!speedKBps || speedKBps <= 0) return "0 KB/s";
  if (speedKBps >= 1024) {
    return `${(speedKBps / 1024).toFixed(2)} MB/s`;
  }
  return `${Math.round(speedKBps)} KB/s`;
}

export function formatDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return "";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

const MEDIA_HOSTS = [
  "youtube.com",
  "youtu.be",
  "music.youtube.com",
  "tiktok.com",
  "facebook.com",
  "fb.watch",
  "instagram.com",
  "twitter.com",
  "x.com",
  "vimeo.com",
  "dailymotion.com",
  "dai.ly",
  "bilibili.com",
  "b23.tv",
  "twitch.tv",
  "kick.com",
  "rumble.com",
  "odysee.com",
  "soundcloud.com",
  "bandcamp.com",
  "mixcloud.com",
  "reddit.com",
  "v.redd.it",
  "pinterest.com",
  "linkedin.com",
  "threads.net",
  "nicovideo.jp",
  "crunchyroll.com",
  "loom.com",
  "wistia.com",
  "streamable.com",
  "ok.ru",
  "vk.com",
  "vkvideo.ru",
  "rutube.ru",
  "ted.com",
  "archive.org",
  "coub.com",
];

export function isStreamManifestUrl(url: string): boolean {
  const lower = url.toLowerCase();
  const pathPart = lower.split("?")[0] ?? lower;
  return (
    pathPart.endsWith(".m3u8") ||
    pathPart.endsWith(".mpd") ||
    pathPart.endsWith(".f4m") ||
    pathPart.includes("/manifest.mpd") ||
    pathPart.includes(".ism/manifest") ||
    lower.includes("format=m3u8") ||
    lower.includes("type=m3u8")
  );
}

export function isMediaSiteUrl(url: string): boolean {
  if (isStreamManifestUrl(url)) return true;
  const lower = url.toLowerCase();
  return MEDIA_HOSTS.some((h) => lower.includes(h));
}

export function isTorrentUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  if (lower.startsWith("magnet:?")) return true;
  const pathPart = lower.split(/[?#]/)[0] ?? lower;
  return pathPart.endsWith(".torrent");
}

export function inferCategoryFromUrl(url: string, fileName: string): DownloadCategory {
  if (isTorrentUrl(url) || fileName.toLowerCase().endsWith(".torrent")) {
    return "torrents";
  }
  const combined = `${url.split(/[?#]/)[0]} ${fileName}`.toLowerCase();
  if (
    isMediaSiteUrl(url) ||
    /\.(3gp|asf|avi|f4v|flv|m4v|mkv|mov|mp4|mpe|mpeg|mpg|ogv|qt|rm|rmvb|ts|webm|wmv)\b/.test(
      combined
    )
  ) {
    return "video";
  }
  if (/\.(aac|aif|flac|m4a|mp3|mpa|ogg|opus|ra|wav|wma)\b/.test(combined)) {
    return "music";
  }
  if (/\.(7z|ace|arj|bz2|gz|gzip|lzh|r[01]\d*|rar|sea|sit|sitx|tar|z|zip)\b/.test(combined)) {
    return "compressed";
  }
  if (/\.(apk|appimage|bin|deb|dmg|exe|img|iso|msi|msu|pkg|rpm)\b/.test(combined)) {
    return "programs";
  }
  if (/\.(pdf|plj|pps|ppt|pptx|docx?|xlsx?|odt|txt|epub|tif|tiff|jpe?g|png|gif|bmp|webp)\b/.test(combined)) {
    return "documents";
  }
  return "documents";
}

export function inferFileNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && last.includes(".")) {
      return decodeURIComponent(last);
    }
    if (parsed.hostname.includes("youtube") || parsed.hostname.includes("youtu.be")) {
      return "YouTube_Video.mp4";
    }
    if (parsed.hostname.includes("tiktok") || parsed.hostname.includes("instagram")) {
      return "Social_Clip.mp4";
    }
    return `${parsed.hostname.replace(/^www\./, "")}_download.bin`;
  } catch {
    return "downloaded_file.bin";
  }
}

export function formatNowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
