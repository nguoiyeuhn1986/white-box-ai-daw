"use client";

import { CompositionInspector } from "@/components/CompositionInspector";

export function InspectorRail() {
  return (
    <aside className="flex h-full w-[min(17rem,30vw)] shrink-0 flex-col border-l border-[#333] bg-[#161616]">
      <div className="shrink-0 border-b border-[#2a2a2a] px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-[#888]">
          Inspector
        </p>
      </div>
      <CompositionInspector />
    </aside>
  );
}
