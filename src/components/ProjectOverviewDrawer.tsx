"use client";

import { useEffect, useRef } from "react";
import { ComposeMainTabs } from "@/components/compose/ComposeMainTabs";

export function ProjectOverviewDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/50"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Project overview"
        className="fixed inset-x-0 top-[96px] bottom-8 z-50 flex flex-col overflow-hidden border border-[#333] bg-[#141414] shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#2a2a2a] px-4 py-2">
          <p className="text-[10px] text-[#666]">Project workspace</p>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-[#444] px-2 py-1 text-[10px] text-[#aaa] hover:bg-[#2a2a2a] hover:text-white"
          >
            Đóng
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <ComposeMainTabs />
        </div>
      </div>
    </>
  );
}
