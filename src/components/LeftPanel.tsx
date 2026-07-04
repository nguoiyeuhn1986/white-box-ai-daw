"use client";

import { useMusicStore } from "@/store/useMusicStore";
import { AIComposerPanel } from "./AIComposerPanel";
import { SmarterPrompting } from "./SmarterPrompting";
import { PianoInput } from "./PianoInput";

export function LeftPanel({ embedded = false }: { embedded?: boolean }) {
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);

  return (
    <aside
      className={
        embedded
          ? "flex w-full flex-col bg-[#1a1a1a]"
          : "flex w-full flex-col overflow-y-auto border-b border-[#333] bg-[#1a1a1a] xl:h-full xl:border-b-0 xl:border-r"
      }
    >
      <div className="border-b border-[#333] p-3">
        {!embedded && (
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#888]">
            Input &amp; Analysis
          </h2>
        )}
        <PianoInput />
      </div>

      <AIComposerPanel />

      {selectedNoteIds.length > 0 && <SmarterPrompting />}
    </aside>
  );
}
