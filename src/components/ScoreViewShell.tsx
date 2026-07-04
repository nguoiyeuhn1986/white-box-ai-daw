"use client";

/** Phase 2 — Score view placeholder (VexFlow render in Phase 3+). */
export function ScoreViewShell() {
  return (
    <div className="flex h-full flex-col border-t border-[#333] bg-[#141414]">
      <div className="border-b border-[#333] px-3 py-1.5 text-[10px] uppercase tracking-widest text-[#666]">
        Score View (VexFlow)
      </div>
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-lg rounded border border-dashed border-[#444] bg-[#1a1a1a] px-6 py-10 text-center">
          <div className="mb-3 space-y-1">
            {["𝄞", "♩ ♪ ♩ ♪", "────────"].map((line) => (
              <p key={line} className="font-serif text-lg text-[#444]">
                {line}
              </p>
            ))}
          </div>
          <p className="text-xs text-[#666]">
            Bản phổ sẽ đồng bộ từ Piano Roll ở Phase 3
          </p>
        </div>
      </div>
    </div>
  );
}
