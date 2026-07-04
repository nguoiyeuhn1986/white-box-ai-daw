"use client";

import type { AiSuggestionCompareSnapshot } from "@/types/aiSuggestions";

export function AiSuggestionCompareModal({
  compare,
  onClose,
}: {
  compare: AiSuggestionCompareSnapshot;
  onClose: () => void;
}) {
  const chordKeys = [
    ...new Set([
      ...Object.keys(compare.chordsBefore).map(Number),
      ...Object.keys(compare.chordsAfter).map(Number),
    ]),
  ].sort((a, b) => a - b);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-[#444] bg-[#1a1a1a] shadow-2xl"
        role="dialog"
        aria-labelledby="compare-title"
      >
        <div className="border-b border-[#333] px-4 py-3">
          <h2 id="compare-title" className="text-sm font-semibold text-white">
            Compare — {compare.title}
          </h2>
          <p className="mt-1 text-[10px] text-[#888]">{compare.preview}</p>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <CompareColumn title="Before" variant="before">
            <ChordList chords={compare.chordsBefore} keys={chordKeys} />
            <CountGrid counts={compare.noteCountsBefore} />
            <MixerRow levels={compare.mixerBefore} />
          </CompareColumn>
          <CompareColumn title="After" variant="after">
            <ChordList chords={compare.chordsAfter} keys={chordKeys} />
            <CountGrid counts={compare.noteCountsAfter} />
            <MixerRow levels={compare.mixerAfter} />
          </CompareColumn>
        </div>

        <p className="border-t border-[#333] px-4 py-2 text-[10px] leading-snug text-[#aaa]">
          {compare.explain}
        </p>

        <div className="flex justify-end border-t border-[#333] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-[#333] px-4 py-1.5 text-xs text-white hover:bg-[#444]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function CompareColumn({
  title,
  variant,
  children,
}: {
  title: string;
  variant: "before" | "after";
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded border p-3 ${
        variant === "after"
          ? "border-[#7c3aed]/50 bg-[#1a1428]"
          : "border-[#333] bg-[#141414]"
      }`}
    >
      <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#888]">
        {title}
      </h3>
      {children}
    </div>
  );
}

function ChordList({
  chords,
  keys,
}: {
  chords: Record<number, string>;
  keys: number[];
}) {
  return (
    <div className="mb-2">
      <p className="mb-1 text-[9px] text-[#666]">Chords</p>
      {keys.length === 0 ? (
        <p className="text-[10px] text-[#555]">—</p>
      ) : (
        <ul className="space-y-0.5 text-[10px] font-mono text-[#ddd]">
          {keys.map((m) => (
            <li key={m}>
              m{m + 1}: {chords[m] || "—"}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CountGrid({ counts }: { counts: Record<string, number> }) {
  return (
    <div className="mb-2">
      <p className="mb-1 text-[9px] text-[#666]">Notes</p>
      <div className="grid grid-cols-2 gap-1 text-[10px] text-[#ccc]">
        {Object.entries(counts).map(([k, v]) => (
          <span key={k}>
            {k}: {v}
          </span>
        ))}
      </div>
    </div>
  );
}

function MixerRow({ levels }: { levels: Record<string, number> }) {
  return (
    <div>
      <p className="mb-1 text-[9px] text-[#666]">Mixer</p>
      <div className="flex flex-wrap gap-1 text-[9px] font-mono text-[#aaa]">
        {Object.entries(levels).map(([k, v]) => (
          <span key={k} className="rounded bg-[#222] px-1 py-0.5">
            {k.slice(0, 4)} {v}
          </span>
        ))}
      </div>
    </div>
  );
}
