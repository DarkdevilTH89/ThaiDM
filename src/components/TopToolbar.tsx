import React from "react";
import {
  ArrowDownCircle,
  CheckCheck,
  Hand,
  Magnet,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  Square,
  Trash2,
  Video,
} from "lucide-react";

interface TopToolbarProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  hasSelection: boolean;
  canResumeSelected: boolean;
  canStopSelected: boolean;
  hasActiveDownloads: boolean;
  hasCompletedDownloads: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenAddUrl: () => void;
  onOpenAddTorrent: () => void;
  onOpenGrabVideo: () => void;
  onResumeSelected: () => void;
  onStopSelected: () => void;
  onStopAll: () => void;
  onDeleteSelected: () => void;
  onDeleteCompleted: () => void;
  onOpenOptions: () => void;
}

interface ToolbarBtnProps {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  accent?: boolean;
  title?: string;
}

const ToolbarButton: React.FC<ToolbarBtnProps> = ({
  label,
  icon,
  onClick,
  disabled = false,
  accent = false,
  title,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    title={title || label}
    className={`royal-gloss-btn neon-icon-btn flex min-w-[66px] flex-col items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-amber-50 transition-all duration-150 ${
      accent
        ? "!border-amber-300/80 !bg-gradient-to-b !from-amber-400 !to-amber-600 !text-red-950 font-bold shadow-md hover:!from-amber-300 hover:!to-amber-500"
        : ""
    } disabled:cursor-not-allowed disabled:opacity-35`}
  >
    <span className="flex items-center justify-center">{icon}</span>
    <span className="whitespace-nowrap text-[11px] font-medium leading-none tracking-tight">
      {label}
    </span>
  </button>
);

export const TopToolbar: React.FC<TopToolbarProps> = ({
  sidebarCollapsed,
  onToggleSidebar,
  hasSelection,
  canResumeSelected,
  canStopSelected,
  hasActiveDownloads,
  hasCompletedDownloads,
  searchQuery,
  onSearchChange,
  onOpenAddUrl,
  onOpenAddTorrent,
  onOpenGrabVideo,
  onResumeSelected,
  onStopSelected,
  onStopAll,
  onDeleteSelected,
  onDeleteCompleted,
  onOpenOptions,
}) => {
  return (
    <header className="royal-gloss-bar flex shrink-0 items-center justify-between gap-3 px-3 py-2 text-amber-50">
      {/* Left: Brand + Sidebar Toggle + Neon Action Buttons */}
      <div className="flex items-center gap-2 overflow-x-auto">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={sidebarCollapsed ? "Expand Categories" : "Collapse Categories"}
          className="royal-gloss-btn neon-icon-btn flex h-11 w-9 shrink-0 items-center justify-center rounded-md text-amber-300 transition-colors hover:text-amber-200"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        {/* Brand Badge */}
        <div className="mr-1 flex shrink-0 items-center gap-2 border-r border-amber-400/25 pr-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-300/70 bg-gradient-to-b from-red-500 to-red-900 text-sm font-extrabold tracking-tight text-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.35)]">
            DM
          </div>
          <div className="leading-tight">
            <div className="text-sm font-bold tracking-tight text-amber-300">ไทยDM</div>
            <div className="text-[10px] font-medium text-amber-100/80">Red &amp; Gold Edition</div>
          </div>
        </div>

        {/* Classic IDM-style Neon Action Buttons */}
        <div className="flex items-center gap-1.5">
          <ToolbarButton
            label="Add URL"
            icon={<Plus className="h-4 w-4 text-emerald-300" />}
            onClick={onOpenAddUrl}
          />
          <ToolbarButton
            label="Add Torrent"
            icon={<Magnet className="h-4 w-4 text-amber-300" />}
            onClick={onOpenAddTorrent}
            title="Download from Magnet Link or .torrent file"
          />
          <ToolbarButton
            label="Resume"
            icon={<ArrowDownCircle className="h-4 w-4 text-amber-200" />}
            onClick={onResumeSelected}
            disabled={!canResumeSelected}
          />
          <ToolbarButton
            label="Stop"
            icon={<Square className="h-4 w-4 text-amber-300" />}
            onClick={onStopSelected}
            disabled={!canStopSelected}
          />
          <ToolbarButton
            label="Stop All"
            icon={<Hand className="h-4 w-4 text-rose-300" />}
            onClick={onStopAll}
            disabled={!hasActiveDownloads}
          />
          <ToolbarButton
            label="Delete"
            icon={<Trash2 className="h-4 w-4 text-rose-300" />}
            onClick={onDeleteSelected}
            disabled={!hasSelection}
          />
          <ToolbarButton
            label="Del Done"
            icon={<CheckCheck className="h-4 w-4 text-amber-300" />}
            onClick={onDeleteCompleted}
            disabled={!hasCompletedDownloads}
            title="Delete Completed Downloads"
          />

          <div className="mx-0.5 h-8 w-px bg-amber-400/25" />

          <ToolbarButton
            label="Grab Video"
            icon={<Video className="h-4 w-4 text-red-950" />}
            onClick={onOpenGrabVideo}
            accent
            title="Grab Video or Audio from Any Streaming Website"
          />

          <ToolbarButton
            label="Options"
            icon={<Settings className="h-4 w-4 text-amber-200" />}
            onClick={onOpenOptions}
          />
        </div>
      </div>

      {/* Right: Quick Filter Input */}
      <div className="relative hidden w-52 shrink-0 lg:block">
        <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-amber-300" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search downloads..."
          className="w-full rounded-md border border-amber-400/35 bg-red-950/70 py-1.5 pl-8 pr-2.5 text-xs text-amber-50 placeholder-amber-200/55 shadow-inner focus:border-amber-300 focus:bg-red-950/90 focus:outline-none"
        />
      </div>
    </header>
  );
};
