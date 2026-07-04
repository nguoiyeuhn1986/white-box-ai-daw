"use client";

import { InstrumentInspector } from "@/components/InstrumentInspector";
import { useMusicStore } from "@/store/useMusicStore";

export function InstrumentInspectorDrawer() {
  const open = useMusicStore((s) => s.instrumentInspectorOpen);
  const setOpen = useMusicStore((s) => s.setInstrumentInspectorOpen);

  if (!open) return null;

  return (
    <>
      <button
        type="button"
        aria-label="Close instrument inspector"
        className="fixed inset-0 z-[90] bg-black/40"
        onClick={() => setOpen(false)}
      />
      <aside
        className="fixed right-0 top-0 z-[91] flex h-full w-[min(22rem,92vw)] flex-col border-l border-[#444] bg-[#1a1a1a] shadow-[-12px_0_32px_rgba(0,0,0,0.45)]"
        role="dialog"
        aria-label="Instrument Inspector"
      >
        <div className="flex items-center justify-between border-b border-[#333] px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#888]">
            Instrument Inspector
          </p>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded px-2 py-1 text-[11px] text-[#888] hover:bg-[#2a2a2a] hover:text-white"
          >
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <InstrumentInspector embedded />
        </div>
      </aside>
    </>
  );
}
