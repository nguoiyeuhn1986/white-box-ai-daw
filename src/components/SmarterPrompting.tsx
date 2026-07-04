"use client";

import { useMusicStore } from "@/store/useMusicStore";

export function SmarterPrompting() {
  const selectedNoteIds = useMusicStore((s) => s.selectedNoteIds);
  const callAndResponse = useMusicStore((s) => s.callAndResponse);
  const modulateSelection = useMusicStore((s) => s.modulateSelection);

  return (
    <div className="p-3 border-b border-[#333] bg-[#1f1a2e]">
      <h2 className="text-xs font-semibold text-[#b794f6] uppercase tracking-wider mb-2">
        Smarter Prompting
      </h2>
      <p className="text-[10px] text-[#888] mb-2">
        {selectedNoteIds.length} nốt được chọn
      </p>
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => callAndResponse()}
          className="w-full py-1.5 text-[10px] font-medium rounded bg-[#2d1f4e] hover:bg-[#3d2f5e] text-[#d4bfff] border border-[#5b3ea8]"
        >
          Call &amp; Response
        </button>
        <button
          type="button"
          onClick={() => modulateSelection()}
          className="w-full py-1.5 text-[10px] font-medium rounded bg-[#1f2d1f] hover:bg-[#2f3d2f] text-[#7ddf7d] border border-[#3a6a3a]"
        >
          Modulate (Major → Minor)
        </button>
      </div>
    </div>
  );
}
