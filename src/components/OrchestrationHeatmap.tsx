"use client";

import { useMemo, useState } from "react";
import { useMusicStore } from "@/store/useMusicStore";
import {
  buildOrchestrationHeatmap,
  heatmapColor,
} from "@/lib/orchestrationHeatmap";
import { VISIBLE_INSTRUMENT_ALIASES } from "@/lib/sanitizeNotesForVexFlow";
import type { OrchestrationSection } from "@/types/orchestrationHeatmap";

const SECTIONS: { id: OrchestrationSection; label: string; icon: string }[] = [
  { id: "all", label: "All", icon: "🎼" },
  { id: "strings", label: "Strings", icon: "🎻" },
  { id: "woodwinds", label: "Woodwinds", icon: "🎵" },
  { id: "brass", label: "Brass", icon: "🎺" },
  { id: "percussion", label: "Percussion", icon: "🥁" },
];

const METRICS = [
  { key: "activity" as const, label: "Activity" },
  { key: "density" as const, label: "Density" },
  { key: "register" as const, label: "Register" },
  { key: "dynamics" as const, label: "Dynamics" },
];

const CORE_INSTRUMENT_IDS = [
  "violin1",
  "violin2",
  "viola",
  "cello",
  "contrabass",
  "flute",
  "horn",
  "trumpet",
];

function registerDisplay(
  register: string,
  score: number
): { text: string; value: number } {
  if (register === "—") return { text: "—", value: 0 };
  return { text: register.toUpperCase(), value: score };
}

function scoreFilterName(instrumentId: string, label: string): string {
  const entry = Object.entries(VISIBLE_INSTRUMENT_ALIASES).find(([, aliases]) =>
    aliases.includes(instrumentId)
  );
  return entry?.[0] ?? label;
}

export function OrchestrationHeatmap() {
  const tracks = useMusicStore((s) => s.tracks);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const selectOnlyInstruments = useMusicStore((s) => s.selectOnlyInstruments);
  const setActiveInstrument = useMusicStore((s) => s.setActiveInstrument);
  const setInstrumentInspectorOpen = useMusicStore(
    (s) => s.setInstrumentInspectorOpen
  );
  const activeInstrument = useMusicStore((s) => s.activeInstrument);
  const [section, setSection] = useState<OrchestrationSection>("all");

  const analysis = useMemo(
    () =>
      buildOrchestrationHeatmap({
        tracks,
        timeSignature,
        section,
      }),
    [tracks, timeSignature, section]
  );

  const displayRows =
    section === "all"
      ? analysis.instruments.filter(
          (r) => r.noteCount > 0 || CORE_INSTRUMENT_IDS.includes(r.instrumentId)
        )
      : analysis.instruments;

  return (
    <div className="border-b border-[#333] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
            Orchestration Heatmap
          </h2>
          <p className="text-[9px] text-[#555]">{analysis.summaryEn}</p>
        </div>
      </div>

      {analysis.overused.length > 0 && (
        <div className="mb-2 rounded border border-[#ff764d]/40 bg-[#2a1818] px-2 py-1.5">
          <p className="text-[9px] font-medium text-[#ff8888]">
            ⚠ Overused:{" "}
            {analysis.overused.map((o) => o.label).join(", ")}
          </p>
        </div>
      )}

      <div className="mb-2 flex flex-wrap gap-1">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className={`rounded px-2 py-0.5 text-[9px] transition-colors ${
              section === s.id
                ? "bg-[#ff764d] text-white"
                : "border border-[#333] bg-[#141414] text-[#888] hover:border-[#555]"
            }`}
          >
            {s.icon} {s.label}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[320px] border-collapse text-[9px]">
          <thead>
            <tr className="text-left text-[#666]">
              <th className="pb-1 pr-2 font-normal">Instrument</th>
              {METRICS.map((m) => (
                <th key={m.key} className="pb-1 px-0.5 text-center font-normal">
                  {m.label}
                </th>
              ))}
              <th className="pb-1 pl-1 text-center font-normal">Share</th>
            </tr>
          </thead>
          <tbody>
            {displayRows.map((row) => {
              const isSelected = activeInstrument === row.instrumentId;
              return (
              <tr
                key={row.instrumentId}
                className={
                  isSelected
                    ? "border-t border-[#ff764d]/40 bg-[#2a1f18]/60"
                    : row.isOverused
                    ? "border-t border-[#ff764d]/20 bg-[#1f1414]/50"
                    : "border-t border-[#222]"
                }
              >
                <td className="py-1 pr-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveInstrument(row.instrumentId);
                      setInstrumentInspectorOpen(true);
                      selectOnlyInstruments([
                        scoreFilterName(row.instrumentId, row.label),
                      ]);
                    }}
                    className={`flex items-center gap-1 text-left ${
                      isSelected
                        ? "text-[#ff764d]"
                        : "hover:text-[#ff764d]"
                    }`}
                    title={`Inspect ${row.label}`}
                  >
                    <span>{row.icon}</span>
                    <span className="text-[#ddd]">{row.label}</span>
                    {row.isOverused && (
                      <span className="text-[#ff764d]" title={row.warningEn ?? ""}>
                        ⚠
                      </span>
                    )}
                  </button>
                </td>
                <MetricCell
                  value={row.activity}
                  overused={row.isOverused}
                />
                <MetricCell
                  value={row.density}
                  overused={row.isOverused}
                />
                <td className="px-0.5 py-1">
                  {(() => {
                    const reg = registerDisplay(
                      row.register,
                      row.registerScore
                    );
                    return (
                      <div
                        className="mx-auto flex h-5 w-full max-w-[52px] items-center justify-center rounded text-[8px] font-mono font-semibold text-[#eee]"
                        style={{
                          backgroundColor: heatmapColor(
                            reg.value,
                            row.isOverused
                          ),
                        }}
                        title={`Register: ${reg.text}`}
                      >
                        {reg.text}
                      </div>
                    );
                  })()}
                </td>
                <MetricCell
                  value={row.dynamics}
                  overused={row.isOverused}
                />
                <td className="py-1 pl-1 text-center font-mono text-[#aaa]">
                  {row.sharePercent}%
                </td>
              </tr>
            );
            })}
          </tbody>
        </table>
      </div>

      {analysis.totalNotes === 0 && (
        <p className="mt-2 text-[9px] text-[#555]">
          No pitched notes — orchestrate or compose to populate the heatmap.
        </p>
      )}
    </div>
  );
}

function MetricCell({
  value,
  overused,
}: {
  value: number;
  overused: boolean;
}) {
  return (
    <td className="px-0.5 py-1">
      <div
        className="mx-auto flex h-5 w-full max-w-[52px] items-center justify-center rounded font-mono text-[8px] text-[#eee]"
        style={{ backgroundColor: heatmapColor(value, overused && value > 50) }}
        title={`${value}/100`}
      >
        {value > 0 ? value : "—"}
      </div>
    </td>
  );
}
