import React, { useRef } from "react";
import { Archive, Cpu, DownloadCloud, FileText, Film, Magnet, Music } from "lucide-react";
import {
  formatBytes,
  formatSpeed,
  type DownloadCategory,
  type DownloadItem,
} from "../types/download";

interface DownloadTableProps {
  items: DownloadItem[];
  selectedIds: Set<string>;
  onChangeSelection: (next: Set<string>) => void;
  onRowContextMenu: (e: React.MouseEvent, item: DownloadItem) => void;
}

const CATEGORY_ICON: Record<DownloadCategory, React.ReactNode> = {
  video: <Film className="h-4 w-4 text-red-400 drop-shadow-[0_0_5px_rgba(248,113,113,0.75)]" />,
  music: <Music className="h-4 w-4 text-amber-300 drop-shadow-[0_0_5px_rgba(252,211,77,0.75)]" />,
  documents: <FileText className="h-4 w-4 text-rose-300 drop-shadow-[0_0_5px_rgba(253,164,175,0.7)]" />,
  programs: <Cpu className="h-4 w-4 text-amber-200 drop-shadow-[0_0_5px_rgba(253,230,138,0.7)]" />,
  compressed: <Archive className="h-4 w-4 text-yellow-300 drop-shadow-[0_0_5px_rgba(253,224,71,0.75)]" />,
  torrents: <Magnet className="h-4 w-4 text-amber-400 drop-shadow-[0_0_6px_rgba(251,191,36,0.85)]" />,
};

const STATUS_TEXT: Record<DownloadItem["status"], string> = {
  downloading: "Downloading",
  completed: "Completed",
  paused: "Paused",
  queued: "Queued",
  error: "Error",
};

export const DownloadTable: React.FC<DownloadTableProps> = ({
  items,
  selectedIds,
  onChangeSelection,
  onRowContextMenu,
}) => {
  const lastClickedIndexRef = useRef<number | null>(null);

  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      onChangeSelection(new Set());
    } else {
      onChangeSelection(new Set(items.map((item) => item.id)));
    }
  };

  const handleRowClick = (e: React.MouseEvent, item: DownloadItem, index: number) => {
    if (e.shiftKey && lastClickedIndexRef.current !== null) {
      const start = Math.min(lastClickedIndexRef.current, index);
      const end = Math.max(lastClickedIndexRef.current, index);
      const next = new Set(selectedIds);
      for (let i = start; i <= end; i++) {
        next.add(items[i].id);
      }
      onChangeSelection(next);
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selectedIds);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      onChangeSelection(next);
      lastClickedIndexRef.current = index;
      return;
    }

    onChangeSelection(new Set([item.id]));
    lastClickedIndexRef.current = index;
  };

  const handleCheckboxClick = (e: React.MouseEvent, item: DownloadItem, index: number) => {
    e.stopPropagation();
    const next = new Set(selectedIds);
    if (next.has(item.id)) {
      next.delete(item.id);
    } else {
      next.add(item.id);
    }
    onChangeSelection(next);
    lastClickedIndexRef.current = index;
  };

  return (
    <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#140608]">
      <div className="flex-1 overflow-auto">
        <table className="w-full min-w-[740px] border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-amber-500/30 bg-gradient-to-b from-[#330d12] to-[#23080c] text-[11px] font-semibold text-amber-300">
            <tr>
              <th className="w-9 border-r border-amber-500/20 px-2.5 py-2 text-center">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleSelectAll}
                  aria-label="Select all downloads"
                  className="h-3.5 w-3.5 cursor-pointer accent-amber-400"
                />
              </th>
              <th className="border-r border-amber-500/20 px-3 py-2">File Name</th>
              <th className="w-24 border-r border-amber-500/20 px-3 py-2 text-right">Size</th>
              <th className="w-56 border-r border-amber-500/20 px-3 py-2">Status</th>
              <th className="w-24 border-r border-amber-500/20 px-3 py-2 text-right">Time Left</th>
              <th className="w-28 border-r border-amber-500/20 px-3 py-2 text-right">
                Transfer Rate
              </th>
              <th className="w-36 px-3 py-2">Last Try Date</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-amber-500/15 bg-[#160709]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-20 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center">
                    <div className="neon-icon-btn flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/40 bg-red-950/80 text-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.25)]">
                      <DownloadCloud className="h-6 w-6" />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-amber-200">
                      Your download queue is empty
                    </p>
                    <p className="mt-1 text-xs text-amber-100/65">
                      Click <strong className="text-amber-300">Add URL</strong> for files,{" "}
                      <strong className="text-amber-300">Add Torrent</strong> for magnet/torrent
                      files, or <strong className="text-amber-300">Grab Video</strong> for streaming
                      platforms.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              items.map((item, idx) => {
                const isSelected = selectedIds.has(item.id);
                return (
                  <tr
                    key={item.id}
                    onClick={(e) => handleRowClick(e, item, idx)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!selectedIds.has(item.id)) {
                        onChangeSelection(new Set([item.id]));
                      }
                      onRowContextMenu(e, item);
                    }}
                    className={`cursor-default transition-colors ${
                      isSelected
                        ? "bg-red-900/65 text-amber-50"
                        : item.status === "downloading"
                          ? "downloading-row-festive"
                          : idx % 2 === 1
                            ? "bg-[#1c090c] hover:bg-red-950/75"
                            : "bg-[#160709] hover:bg-red-950/75"
                    }`}
                  >
                    <td
                      className="border-r border-amber-500/15 px-2.5 py-2 text-center"
                      onClick={(e) => handleCheckboxClick(e, item, idx)}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        aria-label={`Select ${item.fileName}`}
                        className="h-3.5 w-3.5 cursor-pointer accent-amber-400"
                      />
                    </td>

                    {/* File Name */}
                    <td className="border-r border-amber-500/15 px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="neon-icon-btn shrink-0">{CATEGORY_ICON[item.category]}</span>
                        <div className="min-w-0">
                          <p
                            className="truncate font-medium text-amber-50"
                            title={`${item.fileName}\n${item.url}`}
                          >
                            {item.fileName}
                          </p>
                          {item.errorMessage ? (
                            <span
                              className="block truncate text-[10px] font-medium text-rose-300"
                              title={item.errorMessage}
                            >
                              {item.errorMessage}
                            </span>
                          ) : (
                            item.sourceLabel && (
                              <span className="text-[10px] text-amber-300/70">
                                {item.sourceLabel}
                              </span>
                            )
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Size */}
                    <td className="border-r border-amber-500/15 px-3 py-2 text-right font-mono text-[11px] text-amber-200/90">
                      {formatBytes(item.sizeBytes)}
                    </td>

                    {/* Status + Red & Golden Particle Progress Bar */}
                    <td className="border-r border-amber-500/15 px-3 py-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span
                          className={`font-semibold ${
                            item.status === "completed"
                              ? "text-emerald-300"
                              : item.status === "downloading"
                                ? "text-amber-300"
                                : item.status === "paused"
                                  ? "text-amber-200"
                                  : item.status === "error"
                                    ? "text-rose-400"
                                    : "text-amber-100/60"
                          }`}
                        >
                          {STATUS_TEXT[item.status]}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-semibold ${
                            item.status === "downloading" ? "text-amber-300" : "text-amber-100/75"
                          }`}
                        >
                          {Math.round(item.progress)}%
                        </span>
                      </div>
                      <div
                        className={`mt-1 h-2.5 w-full overflow-hidden rounded-sm border shadow-inner ${
                          item.status === "downloading"
                            ? "border-amber-400/60 bg-red-950"
                            : "border-amber-500/25 bg-[#290b10]"
                        }`}
                      >
                        <div
                          className={`h-full transition-all duration-200 ${
                            item.status === "completed"
                              ? "bg-gradient-to-b from-emerald-400 to-emerald-600"
                              : item.status === "paused"
                                ? "bg-gradient-to-b from-amber-300 to-amber-500"
                                : item.status === "error"
                                  ? "bg-gradient-to-b from-rose-400 to-rose-600"
                                  : item.status === "downloading"
                                    ? "crimson-gold-progress"
                                    : "royal-progress-fill"
                          }`}
                          style={{ width: `${Math.max(0, Math.min(100, item.progress))}%` }}
                        />
                      </div>
                    </td>

                    {/* Time Left */}
                    <td className="border-r border-amber-500/15 px-3 py-2 text-right font-mono text-[11px] text-amber-100/80">
                      {item.status === "downloading" ? item.timeLeft : "—"}
                    </td>

                    {/* Transfer Rate */}
                    <td
                      className={`border-r border-amber-500/15 px-3 py-2 text-right font-mono text-[11px] font-semibold ${
                        item.status === "downloading" ? "text-amber-300" : "text-amber-200/70"
                      }`}
                    >
                      {item.status === "downloading" ? formatSpeed(item.speedKBps) : "—"}
                    </td>

                    {/* Last Try Date */}
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-amber-200/60">
                      {item.lastTryDate}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
};
