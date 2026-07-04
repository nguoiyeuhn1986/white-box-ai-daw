"use client";

import { ACCENT, ACCENT_MUTED, MODULE_THEME } from "@/modules/core";
import { useStatusBar } from "./hooks/useStatusBar";

function Item({
  label,
  value,
  accent,
  title,
}: {
  label: string;
  value: string;
  accent?: string;
  title?: string;
}) {
  return (
    <div
      className="flex items-center gap-1 whitespace-nowrap"
      title={title ?? `${label}: ${value}`}
    >
      <span className="text-[9px] font-semibold uppercase tracking-wide text-[#666]">
        {label}
      </span>
      <span
        className="font-mono text-[10px]"
        style={{
          color: accent ?? MODULE_THEME.text,
          fontFamily: MODULE_THEME.fontMono,
        }}
      >
        {value}
      </span>
    </div>
  );
}

function Sep() {
  return (
    <div
      className="mx-1.5 h-3 w-px shrink-0 bg-[#333]"
      role="separator"
      aria-orientation="vertical"
    />
  );
}

/** Full workstation status bar. */
export function StatusBar({ compact = false }: { compact?: boolean }) {
  const status = useStatusBar();
  const playing = status.playback.startsWith("▶");
  const aiBusy = status.aiStatus !== "Ready";

  return (
    <footer
      className="flex h-7 shrink-0 items-center overflow-x-auto border-t px-2 text-[10px]"
      style={{
        backgroundColor: MODULE_THEME.bgDeep,
        borderColor: MODULE_THEME.border,
      }}
      role="status"
      aria-label="Workstation status"
    >
      <Item label="Cursor" value={status.cursor} accent={ACCENT_MUTED.control} />
      <Sep />
      <Item label="Measure" value={status.measure} />
      <Sep />
      <Item label="Beat" value={status.beat} />
      <Sep />
      <Item label="Track" value={status.track} accent={ACCENT.control} />
      <Sep />
      <Item label="Voice" value={status.voice} />
      <Sep />
      <Item label="Mode" value={status.editMode} accent={ACCENT_MUTED.control} />
      {!compact && (
        <>
          <Sep />
          <Item label="Selection" value={status.selection} />
          <Sep />
          <Item label="Snap" value={status.snap} accent={ACCENT_MUTED.control} />
          <Sep />
          <Item label="Zoom" value={status.zoom} />
        </>
      )}
      <div className="flex-1" aria-hidden />
      {!compact && status.memoryAvailable && status.memoryGb != null && (
        <>
          <Item
            label="Memory"
            value={`${status.memoryGb} GB`}
            title="JavaScript heap used (Chrome/Edge only)"
          />
          <Sep />
        </>
      )}
      {!compact && !status.memoryAvailable && (
        <>
          <Item label="Memory" value="N/A" title="Memory metrics unavailable in this browser" />
          <Sep />
        </>
      )}
      <Item
        label="Playback"
        value={status.playback}
        accent={playing ? ACCENT.success : undefined}
      />
      <Sep />
      <Item
        label="AI"
        value={status.aiStatus}
        accent={aiBusy ? ACCENT.ai : ACCENT_MUTED.ai}
      />
    </footer>
  );
}
