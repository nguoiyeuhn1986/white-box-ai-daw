"use client";

import { buildPreviewLabel, pitchToMiniY } from "@/lib/themeLibrary";
import type { ThemeVersionCompareSnapshot } from "@/types/themeVersionCompare";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";

const METRIC_LABELS: {
  key: keyof ThemeVersionCompareSnapshot["bestByMetric"];
  label: string;
}[] = [
  { key: "harmony", label: "Harmony" },
  { key: "melody", label: "Melody" },
  { key: "orchestration", label: "Orchestration" },
  { key: "aiScore", label: "AI Score" },
];

function MiniContour({ entry }: { entry?: ThemeLibraryEntry }) {
  const notes = entry?.sourceMotif ?? [];
  const sorted = [...notes].sort((a, b) => a.time - b.time).slice(0, 10);
  const width = 80;
  const step = width / Math.max(sorted.length, 1);

  return (
    <svg viewBox={`0 0 ${width} 28`} className="mx-auto h-7 w-full max-w-[88px] rounded bg-[#111]">
      {sorted.length === 0 ? (
        <text x={6} y={16} fill="#555" fontSize={7}>
          —
        </text>
      ) : (
        sorted.map((note, i) => (
          <circle
            key={`${note.id}-${i}`}
            cx={i * step + step / 2}
            cy={pitchToMiniY(note.pitch)}
            r={2.5}
            fill="#ff764d"
          />
        ))
      )}
    </svg>
  );
}

interface ThemeVersionCompareModalProps {
  compare: ThemeVersionCompareSnapshot;
  entriesById: Map<string, ThemeLibraryEntry>;
  onClose: () => void;
}

export function ThemeVersionCompareModal({
  compare,
  entriesById,
  onClose,
}: ThemeVersionCompareModalProps) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-[#444] bg-[#1a1a1a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#333] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Compare Versions</h2>
            <p className="mt-0.5 text-[11px] text-[#7c3aed]">{compare.themeLineName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-[11px] text-[#888] hover:bg-[#333] hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="overflow-x-auto p-4">
          <table className="w-full min-w-[480px] border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-[#333] text-left">
                <th className="pb-2 pr-3 text-[9px] font-medium uppercase tracking-wider text-[#666]">
                  Metric
                </th>
                {compare.versions.map((v) => {
                  const entry = entriesById.get(v.entryId);
                  return (
                    <th
                      key={v.entryId}
                      className="pb-2 px-2 text-center text-[10px] font-semibold text-[#ddd]"
                    >
                      <div>{v.label}</div>
                      <MiniContour entry={entry} />
                      {entry && (
                        <p className="mt-1 truncate text-[8px] font-normal text-[#666]">
                          {buildPreviewLabel(entry.sourceMotif)}
                        </p>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {METRIC_LABELS.map(({ key, label }) => (
                <tr key={key} className="border-b border-[#2a2a2a]">
                  <td className="py-2 pr-3 font-medium text-[#aaa]">{label}</td>
                  {compare.versions.map((v) => {
                    const value = v.scores[key];
                    const isBest =
                      compare.versions.length > 1 &&
                      value === compare.bestByMetric[key];
                    return (
                      <td key={`${v.entryId}-${key}`} className="px-2 py-2 text-center">
                        <span
                          className={`inline-block min-w-[2.5rem] rounded px-2 py-1 font-mono font-semibold tabular-nums ${
                            isBest
                              ? "bg-[#1a2e1a] text-[#7ddf7d] ring-1 ring-[#7ddf7d]/40"
                              : "bg-[#222] text-[#ddd]"
                          }`}
                        >
                          {value}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {compare.versions.length === 1 && (
          <p className="border-t border-[#333] px-4 py-3 text-[10px] text-[#888]">
            Duplicate this theme to create Version 2 and compare iterations.
          </p>
        )}

        {compare.versions.length > 1 && (
          <p className="border-t border-[#333] px-4 py-3 text-[10px] text-[#666]">
            Green highlights the best score per metric across versions. Use{" "}
            <strong className="text-[#aaa]">+ Ver</strong> to save a new version after
            each AI orchestration pass.
          </p>
        )}
      </div>
    </div>
  );
}
