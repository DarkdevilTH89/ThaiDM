import React, { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_APP_SETTINGS,
  addDownload,
  checkSidecars,
  deleteCompletedDownloads,
  deleteDownload,
  getBridgeStatus,
  getSettings,
  getUpdateStatus,
  installDownloadedUpdate,
  listDownloads,
  openFile,
  openFolder,
  pauseDownload,
  resumeDownload,
  saveSettings,
  stopAllDownloads,
  subscribeBridgeEvents,
  subscribeDownloadEvents,
  subscribeUpdateEvents,
  takePendingBridgeUrl,
} from "./api/tauriBridge";
import { AddUrlModal } from "./components/AddUrlModal";
import { CategorySidebar } from "./components/CategorySidebar";
import { ContextMenu } from "./components/ContextMenu";
import { DownloadTable } from "./components/DownloadTable";
import { OptionsModal } from "./components/OptionsModal";
import { StatusBar } from "./components/StatusBar";
import { TopToolbar } from "./components/TopToolbar";
import type {
  AppSettings,
  AppUpdateStatus,
  BridgeStatus,
  DownloadCategory,
  DownloadItem,
  SidebarFilter,
  SidecarStatus,
} from "./types/download";

interface AddModalState {
  mode: "url" | "video" | "torrent";
  initialUrl?: string;
  initialFileName?: string;
  initialSourceLabel?: string;
  initialReferrer?: string;
  initialUserAgent?: string;
  initialCookies?: string;
  initialFormatSelector?: string;
  initialAudioOnly?: boolean;
  initialOutputFormat?: string;
  initialAudioQuality?: string;
  initialEmbedSubtitles?: boolean;
}

interface ContextMenuState {
  x: number;
  y: number;
  item: DownloadItem;
}

function joinPath(dir: string, file: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return `${dir.replace(/[\\/]+$/, "")}${sep}${file}`;
}

export const App: React.FC = () => {
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [activeFilter, setActiveFilter] = useState<SidebarFilter>("all");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [addModal, setAddModal] = useState<AddModalState | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [settings, setSettings] = useState<AppSettings>({ ...DEFAULT_APP_SETTINGS });
  const [sidecars, setSidecars] = useState<SidecarStatus | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus | null>(null);
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  // Hydrate persisted download queue, settings, sidecars, bridge & update status, and subscribe to Rust events
  useEffect(() => {
    let mounted = true;
    let unlistenDownloads: (() => void) | null = null;
    let unlistenBridge: (() => void) | null = null;
    let unlistenUpdates: (() => void) | null = null;

    Promise.all([
      checkSidecars(),
      listDownloads(),
      getBridgeStatus(),
      getSettings(),
      takePendingBridgeUrl(),
      getUpdateStatus(),
    ])
      .then(([sc, items, bStatus, loadedSettings, pendingBridge, upStatus]) => {
        if (!mounted) return;
        setSidecars(sc);
        setSettings(loadedSettings);
        setDownloads(items);
        setBridgeStatus(bStatus);
        setUpdateStatus(upStatus);
        if (pendingBridge && !pendingBridge.autoStarted) {
          const isTor =
            pendingBridge.url.toLowerCase().startsWith("magnet:?") ||
            pendingBridge.url.toLowerCase().split(/[?#]/)[0].endsWith(".torrent");
          setAddModal({
            mode: isTor ? "torrent" : pendingBridge.isMedia ? "video" : "url",
            initialUrl: pendingBridge.url,
            initialFileName: pendingBridge.filename || "",
            initialSourceLabel: "Browser Extension",
            initialReferrer: pendingBridge.referrer || undefined,
            initialUserAgent: pendingBridge.userAgent || undefined,
            initialCookies: pendingBridge.cookies || undefined,
            initialFormatSelector: pendingBridge.formatSelector || undefined,
            initialAudioOnly: pendingBridge.audioOnly ?? undefined,
            initialOutputFormat: pendingBridge.outputFormat || undefined,
            initialAudioQuality: pendingBridge.audioQuality || undefined,
            initialEmbedSubtitles: pendingBridge.embedSubtitles ?? undefined,
          });
          showToast("Received URL from Browser Extension.");
        }
      })
      .catch(() => {
        // Running outside Tauri desktop runtime
      });

    subscribeDownloadEvents({
      onProgress: (ev) => {
        setDownloads((prev) =>
          prev.map((item) =>
            item.id === ev.id
              ? {
                  ...item,
                  downloadedBytes: ev.downloadedBytes,
                  sizeBytes: ev.sizeBytes > 0 ? ev.sizeBytes : item.sizeBytes,
                  progress: ev.progress,
                  speedKBps: ev.speedKbps,
                  timeLeft: ev.timeLeft,
                  status: "downloading",
                }
              : item
          )
        );
      },
      onStatusChanged: (ev) => {
        setDownloads((prev) =>
          prev.map((item) =>
            item.id === ev.id
              ? {
                  ...item,
                  status: ev.status,
                  progress: ev.progress,
                  sizeBytes: ev.sizeBytes > 0 ? ev.sizeBytes : item.sizeBytes,
                  downloadedBytes: ev.downloadedBytes,
                  fileName: ev.fileName || item.fileName,
                  lastTryDate: ev.lastTryDate,
                  speedKBps: ev.status === "downloading" ? item.speedKBps : 0,
                  timeLeft: ev.status === "downloading" ? item.timeLeft : "—",
                }
              : item
          )
        );
      },
      onError: (ev) => {
        setDownloads((prev) =>
          prev.map((item) =>
            item.id === ev.id
              ? {
                  ...item,
                  status: "error",
                  speedKBps: 0,
                  timeLeft: "—",
                  errorMessage: ev.message,
                }
              : item
          )
        );
        showToast(`Download error: ${ev.message}`);
      },
    }).then((fn) => {
      if (mounted) {
        unlistenDownloads = fn;
      } else {
        fn();
      }
    });

    subscribeBridgeEvents({
      onStatusChanged: (status) => {
        if (!mounted) return;
        setBridgeStatus(status);
      },
      onUrlReceived: (ev) => {
        if (!mounted) return;
        if (ev.autoStarted) {
          listDownloads()
            .then((items) => {
              if (mounted) setDownloads(items);
            })
            .catch(() => {});
          showToast(`Browser download started: ${ev.filename || ev.url}`);
        } else {
          const isTor =
            ev.url.toLowerCase().startsWith("magnet:?") ||
            ev.url.toLowerCase().split(/[?#]/)[0].endsWith(".torrent");
          setAddModal({
            mode: isTor ? "torrent" : ev.isMedia ? "video" : "url",
            initialUrl: ev.url,
            initialFileName: ev.filename || "",
            initialSourceLabel: "Browser Extension",
            initialReferrer: ev.referrer || undefined,
            initialUserAgent: ev.userAgent || undefined,
            initialCookies: ev.cookies || undefined,
            initialFormatSelector: ev.formatSelector || undefined,
            initialAudioOnly: ev.audioOnly ?? undefined,
            initialOutputFormat: ev.outputFormat || undefined,
            initialAudioQuality: ev.audioQuality || undefined,
            initialEmbedSubtitles: ev.embedSubtitles ?? undefined,
          });
          showToast("Received URL from Browser Extension.");
        }
      },
    }).then((fn) => {
      if (mounted) {
        unlistenBridge = fn;
      } else {
        fn();
      }
    });

    subscribeUpdateEvents((nextStatus) => {
      if (!mounted) return;
      setUpdateStatus(nextStatus);
      if (nextStatus.phase === "ready") {
        setUpdateBannerDismissed(false);
      }
    }).then((fn) => {
      if (mounted) {
        unlistenUpdates = fn;
      } else {
        fn();
      }
    });

    return () => {
      mounted = false;
      if (unlistenDownloads) unlistenDownloads();
      if (unlistenBridge) unlistenBridge();
      if (unlistenUpdates) unlistenUpdates();
    };
  }, []);

  const visibleDownloads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return downloads.filter((item) => {
      if (activeFilter === "unfinished" && item.status === "completed") return false;
      if (activeFilter === "finished" && item.status !== "completed") return false;
      if (
        activeFilter !== "all" &&
        activeFilter !== "unfinished" &&
        activeFilter !== "finished" &&
        item.category !== activeFilter
      ) {
        return false;
      }
      if (q) {
        return (
          item.fileName.toLowerCase().includes(q) ||
          item.url.toLowerCase().includes(q) ||
          (item.sourceLabel || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [downloads, activeFilter, searchQuery]);

  const selectedItems = useMemo(
    () => downloads.filter((d) => selectedIds.has(d.id)),
    [downloads, selectedIds]
  );

  const activeDownloads = useMemo(
    () => downloads.filter((d) => d.status === "downloading"),
    [downloads]
  );

  const totalSpeedKBps = useMemo(
    () => activeDownloads.reduce((sum, d) => sum + d.speedKBps, 0),
    [activeDownloads]
  );

  const canResumeSelected = selectedItems.some(
    (d) => d.status === "paused" || d.status === "queued" || d.status === "error"
  );
  const canStopSelected = selectedItems.some((d) => d.status === "downloading");

  const handleResumeIds = async (ids: Set<string>) => {
    for (const id of ids) {
      try {
        const updated = await resumeDownload(id);
        if (updated) {
          setDownloads((prev) => prev.map((d) => (d.id === id ? updated : d)));
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleStopIds = async (ids: Set<string>) => {
    for (const id of ids) {
      try {
        await pauseDownload(id);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleStopAll = async () => {
    try {
      await stopAllDownloads();
      showToast("Stopped all active downloads.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.size === 0) return;
    const idsToDelete = Array.from(selectedIds);
    for (const id of idsToDelete) {
      try {
        await deleteDownload(id);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
    }
    setDownloads((prev) => prev.filter((d) => !selectedIds.has(d.id)));
    setSelectedIds(new Set());
    showToast(
      `Removed ${idsToDelete.length} ${idsToDelete.length === 1 ? "item" : "items"} from queue.`
    );
  };

  const handleDeleteCompleted = async () => {
    try {
      const removed = await deleteCompletedDownloads();
      setDownloads((prev) => prev.filter((d) => d.status !== "completed"));
      setSelectedIds(new Set());
      showToast(
        removed > 0
          ? `Removed ${removed} completed ${removed === 1 ? "item" : "items"}.`
          : "No completed downloads to remove."
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddDownload = async (payload: {
    url: string;
    fileName: string;
    saveDir: string;
    category: DownloadCategory;
    startNow: boolean;
    isMedia?: boolean;
    formatSelector?: string;
    audioOnly?: boolean;
    outputFormat?: string;
    audioQuality?: string;
    embedSubtitles?: boolean;
    sourceLabel?: string;
    referrer?: string;
    userAgent?: string;
    cookies?: string;
  }) => {
    const created = await addDownload(payload);
    setDownloads((prev) => [created, ...prev]);
    setSelectedIds(new Set([created.id]));
    setAddModal(null);
    showToast(
      payload.startNow
        ? `Downloading: ${created.fileName}`
        : `Queued: ${created.fileName}`
    );
  };

  const handleOpenFile = async (item: DownloadItem) => {
    try {
      await openFile(joinPath(item.saveDir, item.fileName));
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenFolder = async (item: DownloadItem) => {
    try {
      await openFolder(item.saveDir);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCopyUrl = async (item: DownloadItem) => {
    try {
      await navigator.clipboard.writeText(item.url);
      showToast("URL copied to clipboard.");
    } catch {
      showToast(`URL: ${item.url}`);
    }
  };

  return (
    <div
      className="flex h-full flex-col bg-[#120507] text-amber-50"
      onContextMenu={(e) => {
        if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault();
        }
      }}
    >
      <TopToolbar
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        hasSelection={selectedIds.size > 0}
        canResumeSelected={canResumeSelected}
        canStopSelected={canStopSelected}
        hasActiveDownloads={activeDownloads.length > 0}
        hasCompletedDownloads={downloads.some((d) => d.status === "completed")}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onOpenAddUrl={() => setAddModal({ mode: "url" })}
        onOpenAddTorrent={() => setAddModal({ mode: "torrent" })}
        onOpenGrabVideo={() => setAddModal({ mode: "video" })}
        onResumeSelected={() => handleResumeIds(selectedIds)}
        onStopSelected={() => handleStopIds(selectedIds)}
        onStopAll={handleStopAll}
        onDeleteSelected={handleDeleteSelected}
        onDeleteCompleted={handleDeleteCompleted}
        onOpenOptions={() => setShowOptions(true)}
      />

      {!updateBannerDismissed &&
        (updateStatus?.phase === "downloading" || updateStatus?.phase === "ready") && (
          <div className="flex items-center justify-between gap-3 border-b border-blue-200 bg-blue-50 px-4 py-1.5 text-xs text-[#1E40AF]">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="font-semibold">
                {updateStatus.phase === "ready"
                  ? `ไทยDM v${updateStatus.latestVersion} is downloaded and ready to install.`
                  : `Downloading ไทยDM v${updateStatus.latestVersion} in background (${Math.round(updateStatus.progress)}%)...`}
              </span>
              {updateStatus.phase === "downloading" && (
                <div className="h-1.5 w-28 overflow-hidden rounded-full bg-blue-200">
                  <div
                    className="h-full bg-[#2563EB] transition-all"
                    style={{ width: `${Math.min(100, Math.max(4, updateStatus.progress))}%` }}
                  />
                </div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {updateStatus.phase === "ready" && (
                <button
                  type="button"
                  onClick={() =>
                    installDownloadedUpdate().catch((err) =>
                      showToast(err instanceof Error ? err.message : String(err))
                    )
                  }
                  className="royal-gloss-active rounded px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  Install &amp; Restart
                </button>
              )}
              <button
                type="button"
                onClick={() => setUpdateBannerDismissed(true)}
                className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 hover:bg-blue-100 hover:text-slate-800"
              >
                Later
              </button>
            </div>
          </div>
        )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <CategorySidebar
          collapsed={sidebarCollapsed}
          activeFilter={activeFilter}
          downloads={downloads}
          onSelectFilter={(f) => {
            setActiveFilter(f);
            setContextMenu(null);
          }}
        />

        <DownloadTable
          items={visibleDownloads}
          selectedIds={selectedIds}
          onChangeSelection={setSelectedIds}
          onRowContextMenu={(e, item) =>
            setContextMenu({ x: e.clientX, y: e.clientY, item })
          }
        />
      </div>

      <StatusBar
        activeCount={activeDownloads.length}
        totalCount={downloads.length}
        selectedCount={selectedIds.size}
        totalSpeedKBps={totalSpeedKBps}
        sidecars={sidecars}
        bridgeStatus={bridgeStatus}
      />

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          item={contextMenu.item}
          selectedCount={selectedIds.size}
          onClose={() => setContextMenu(null)}
          onOpenFile={handleOpenFile}
          onOpenFolder={handleOpenFolder}
          onTogglePauseResume={(item) => {
            if (item.status === "downloading") {
              handleStopIds(new Set([item.id]));
            } else {
              handleResumeIds(new Set([item.id]));
            }
          }}
          onCopyUrl={handleCopyUrl}
          onDelete={handleDeleteSelected}
        />
      )}

      {addModal && (
        <AddUrlModal
          mode={addModal.mode}
          defaultSaveDir={settings.defaultDownloadDir}
          preferredQuality={settings.preferredQuality}
          initialUrl={addModal.initialUrl}
          initialFileName={addModal.initialFileName}
          initialSourceLabel={addModal.initialSourceLabel}
          initialReferrer={addModal.initialReferrer}
          initialUserAgent={addModal.initialUserAgent}
          initialCookies={addModal.initialCookies}
          initialFormatSelector={addModal.initialFormatSelector}
          initialAudioOnly={addModal.initialAudioOnly}
          initialOutputFormat={addModal.initialOutputFormat}
          initialAudioQuality={addModal.initialAudioQuality}
          initialEmbedSubtitles={addModal.initialEmbedSubtitles}
          askSaveLocation={settings.askSaveLocation}
          onRememberSaveDir={async (chosenDir) => {
            const saved = await saveSettings({
              ...settings,
              defaultDownloadDir: chosenDir,
              askSaveLocation: false,
              autoStartBridgeDownloads: true,
            });
            setSettings(saved);
            showToast("Future downloads will save automatically to this folder.");
          }}
          onClose={() => setAddModal(null)}
          onSubmit={handleAddDownload}
        />
      )}

      {showOptions && (
        <OptionsModal
          settings={settings}
          sidecars={sidecars}
          bridgeStatus={bridgeStatus}
          updateStatus={updateStatus}
          onSave={async (next) => {
            const saved = await saveSettings(next);
            setSettings(saved);
            showToast("Settings saved.");
          }}
          onSidecarsUpdated={() => {
            checkSidecars()
              .then(setSidecars)
              .catch(() => {});
          }}
          onClose={() => setShowOptions(false)}
        />
      )}

      {toast && (
        <div className="fixed bottom-10 right-4 z-50 rounded-lg border border-amber-400/60 bg-gradient-to-r from-red-800 to-red-700 px-3.5 py-2 text-xs font-medium text-amber-100 shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;
