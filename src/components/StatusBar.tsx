import React from "react";
import { Activity, Download, Radio, Terminal } from "lucide-react";
import { formatSpeed, type BridgeStatus, type SidecarStatus } from "../types/download";

interface StatusBarProps {
  activeCount: number;
  totalCount: number;
  selectedCount: number;
  totalSpeedKBps: number;
  sidecars: SidecarStatus | null;
  bridgeStatus: BridgeStatus | null;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  activeCount,
  totalCount,
  selectedCount,
  totalSpeedKBps,
  sidecars,
  bridgeStatus,
}) => {
  const sidecarsReady = Boolean(sidecars?.ytDlpReady && sidecars?.ffmpegReady);
  const bridgeOnline = Boolean(bridgeStatus?.online);
  const bridgeAddress = bridgeStatus?.address || "127.0.0.1:17890";

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-amber-500/30 bg-gradient-to-b from-[#2b0b10] to-[#1a0609] px-3 text-[11px] text-amber-100/85">
      <div className="flex items-center divide-x divide-amber-500/25">
        <span className="neon-icon-btn flex items-center gap-1.5 pr-3 font-medium">
          <Download className="h-3.5 w-3.5 text-amber-300" />
          <span>
            Active: <strong className="text-amber-300">{activeCount}</strong> / {totalCount}
          </span>
        </span>

        <span className="neon-icon-btn flex items-center gap-1.5 px-3 font-mono font-semibold text-amber-300">
          <Activity className="h-3.5 w-3.5 text-red-400" />
          <span>{formatSpeed(totalSpeedKBps)}</span>
        </span>

        {selectedCount > 0 && (
          <span className="pl-3 text-amber-200/75">
            {selectedCount} {selectedCount === 1 ? "item" : "items"} selected
          </span>
        )}
      </div>

      <div className="flex items-center divide-x divide-amber-500/25">
        <div
          className="neon-icon-btn flex items-center gap-1.5 pr-3 font-medium"
          title="Bundled yt-dlp & ffmpeg sidecars"
        >
          <Terminal className="h-3.5 w-3.5 text-amber-300" />
          <span
            className={`h-2 w-2 rounded-full ${sidecarsReady ? "bg-emerald-400" : "bg-amber-400"}`}
          />
          <span className={sidecarsReady ? "text-emerald-300" : "text-amber-200/80"}>
            {sidecarsReady ? "Media Engine: Ready" : "Sidecars: Check Options"}
          </span>
        </div>

        {/* Localhost Bridge Status Indicator */}
        <div
          className="neon-icon-btn flex items-center gap-1.5 pl-3 font-medium"
          title={
            bridgeOnline
              ? `Localhost Browser Extension Bridge listening on http://${bridgeAddress}`
              : bridgeStatus?.error || "Browser Extension Bridge is offline"
          }
        >
          <Radio
            className={`h-3.5 w-3.5 ${bridgeOnline ? "text-emerald-400" : "text-amber-400/50"}`}
          />
          <span
            className={`h-2 w-2 rounded-full ${
              bridgeOnline
                ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]"
                : "bg-slate-500"
            }`}
          />
          <span className={bridgeOnline ? "text-emerald-300" : "text-amber-200/70"}>
            {bridgeOnline ? `Bridge: Online (${bridgeAddress})` : "Bridge: Offline"}
          </span>
        </div>
      </div>
    </footer>
  );
};
