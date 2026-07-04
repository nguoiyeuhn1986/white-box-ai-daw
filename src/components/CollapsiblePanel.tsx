"use client";

import type { ReactNode } from "react";
import { useCollapsiblePanel } from "@/hooks/useCollapsiblePanel";
import { PANEL_LABELS, type PanelId } from "@/types/panelLayout";

export function CollapsiblePanel({
  panelId,
  title,
  children,
  summary,
  className = "",
  contentClassName = "",
}: {
  panelId: PanelId;
  title?: string;
  children: ReactNode;
  summary?: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  const { isOpen, toggle } = useCollapsiblePanel(panelId);
  const label = title ?? PANEL_LABELS[panelId];

  return (
    <section className={`shrink-0 border-b border-[#333] bg-[#161616] ${className}`}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={isOpen}
        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-[#1e1e1e]"
      >
        <span className="w-3 shrink-0 text-[10px] text-[#888]" aria-hidden>
          {isOpen ? "▼" : "▶"}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-widest text-[#aaa]">
          {label}
        </span>
        {!isOpen && summary && (
          <span className="min-w-0 flex-1 truncate text-[9px] text-[#666]">
            {summary}
          </span>
        )}
      </button>
      {isOpen && (
        <div className={contentClassName}>{children}</div>
      )}
    </section>
  );
}

/** Renders children only when a shared panel is open (no duplicate header). */
export function CollapsiblePanelContent({
  panelId,
  children,
  className = "",
}: {
  panelId: PanelId;
  children: ReactNode;
  className?: string;
}) {
  const { isOpen, toggle } = useCollapsiblePanel(panelId);
  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={toggle}
        className="w-full border-b border-[#333] px-3 py-2 text-left text-[9px] text-[#666] hover:bg-[#1e1e1e] hover:text-[#aaa]"
      >
        ▶ {PANEL_LABELS[panelId]} — mở Harmony Framework phía dưới để hiển thị
      </button>
    );
  }
  return <div className={className}>{children}</div>;
}
