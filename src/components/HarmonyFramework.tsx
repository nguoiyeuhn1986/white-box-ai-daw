"use client";

import { useMemo } from "react";
import {
  buildHarmonicTimeline,
  eventsAtMeasure,
} from "@/lib/harmonicTimeline";
import { buildHarmonyTimelineFrameworkSnapshot } from "@/lib/harmonyTimelineFramework";
import { buildTensionCurve } from "@/lib/tensionCurve";
import { TIMELINE_MEASURE_WIDTH } from "@/lib/timelineLayout";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import { TensionCurveGraph } from "@/components/TensionCurveGraph";

const EVENT_STYLES = {
  cadence: "border-[#333] bg-[#1a1a1a] text-[#ccc]",
  modulation: "border-[#333] bg-[#1a1a1a] text-[#ccc]",
  key_change: "border-[#333] bg-[#1a1a1a] text-[#ccc]",
} as const;

const EVENT_TEXT: Record<keyof typeof EVENT_STYLES, string | undefined> = {
  cadence: ACCENT.harmony,
  modulation: ACCENT.warning,
  key_change: ACCENT.harmony,
};

function FrameworkField({
  label,
  value,
  mono,
  accent,
}: {
  label: string;
  value: string;
  mono?: boolean;
  accent?: string;
}) {
  return (
    <div className="min-w-[88px] flex-1 rounded-lg border border-[#2a2a2a] bg-[#141414] p-4">
      <div className="text-[8px] font-medium uppercase tracking-wider text-[#666]">
        {label}
      </div>
      <div
        className={`mt-0.5 truncate text-[11px] font-semibold ${mono ? "font-mono" : ""}`}
        style={{ color: accent ?? "#e8e8e8" }}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}

function RomanChip({ roman }: { roman: string }) {
  return (
    <span className="rounded border border-[#333] bg-[#1a1a1a] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#ccc]">
      {roman}
    </span>
  );
}

function SuggestionChip({
  label,
  detail,
}: {
  label: string;
  detail?: string;
}) {
  return (
    <span
      className="rounded-full border border-[#333] bg-[#1a1a1a] px-2 py-0.5 text-[9px] font-medium text-[#aaa]"
      title={detail}
    >
      {label}
    </span>
  );
}

export function HarmonyFramework() {
  const tracks = useMusicStore((s) => s.tracks);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const homeKey = useMusicStore((s) => s.globalSettings.key);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const setHarmonySystemId = useMusicStore((s) => s.setHarmonySystemId);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);
  const regenerateWeakTensionSections = useMusicStore(
    (s) => s.regenerateWeakTensionSections
  );
  const regenerateTensionMeasure = useMusicStore(
    (s) => s.regenerateTensionMeasure
  );

  const timelineInput = useMemo(
    () => ({ tracks, measureChords, timeSignature, homeKey }),
    [tracks, measureChords, timeSignature, homeKey]
  );

  const framework = useMemo(
    () =>
      buildHarmonyTimelineFrameworkSnapshot({
        key: homeKey,
        harmonySystemId,
        measureChords,
        tracks,
        timeSignature,
        activeMeasure,
      }),
    [
      homeKey,
      harmonySystemId,
      measureChords,
      tracks,
      timeSignature,
      activeMeasure,
    ]
  );

  const analysis = useMemo(
    () => buildHarmonicTimeline(timelineInput),
    [timelineInput]
  );

  const tensionCurve = useMemo(
    () => buildTensionCurve(timelineInput),
    [timelineInput]
  );

  const suggestionDetails = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of framework.suggestions) {
      map.set(s.label.replace(/^Add |^Use /, ""), s.detail);
      if (s.action === "secondary_dominant") {
        map.set("Secondary Dominant", s.detail);
      }
      if (s.action === "modal_interchange") {
        map.set("Modal Interchange", s.detail);
      }
      if (s.action === "borrow_iv") {
        map.set("Borrowed Chord", s.detail);
      }
    }
    return map;
  }, [framework.suggestions]);

  const totalWidth = analysis.measureCount * TIMELINE_MEASURE_WIDTH + 24;

  return (
    <section className="ui-section bg-[#161616]">
      <div className="mb-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span
            className="text-[10px] font-bold uppercase tracking-widest"
            style={{ color: ACCENT.harmony }}
          >
            Harmony Framework
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {framework.alternativeSystems.map((sys) => {
              const active = sys.id === framework.harmonySystemId;
              return (
                <button
                  key={sys.id}
                  type="button"
                  onClick={() => setHarmonySystemId(sys.id)}
                  className={`rounded px-2 py-1 text-[8px] transition-colors ${
                    active
                      ? "text-white"
                      : "border border-[#333] bg-[#141414] text-[#777] hover:border-[#444]"
                  }`}
                  style={active ? { backgroundColor: ACCENT.harmony } : undefined}
                  title={sys.label}
                >
                  {sys.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-4">
          <FrameworkField
            label="Current Key"
            value={framework.keyLabel}
            accent={ACCENT.harmony}
          />
          <FrameworkField
            label="Current Mode"
            value={framework.modeLabel}
          />
          <FrameworkField
            label="Harmony System"
            value={framework.harmonySystemLabel}
          />
          <FrameworkField
            label="Cadence"
            value={framework.cadenceLabel}
          />
          <FrameworkField
            label="Current Modulation"
            value={framework.currentModulation}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[8px] font-medium uppercase tracking-wider text-[#666]">
            Roman Numerals
          </span>
          <div className="flex flex-wrap gap-1">
            {framework.timelineRomans.map((roman, i) => (
              <RomanChip key={`${roman}-${i}`} roman={roman} />
            ))}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[8px] font-medium uppercase tracking-wider text-[#666]">
            Chord Symbols
          </span>
          <span className="font-mono text-[11px] font-semibold text-[#eee]">
            {framework.chordTimelineDisplay}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="shrink-0 text-[8px] font-medium uppercase tracking-wider text-[#666]">
            Next Suggestions
          </span>
          <div className="flex flex-wrap gap-1">
            {framework.nextSuggestionChips.map((chip) => (
              <SuggestionChip
                key={chip}
                label={chip}
                detail={suggestionDetails.get(chip)}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#222] pt-4">
        <span className="text-[9px] uppercase tracking-wider text-[#666]">
          Harmonic Timeline · tension & events
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {tensionCurve.weakMeasures.length > 0 && (
            <button
              type="button"
              onClick={() => regenerateWeakTensionSections()}
              className="rounded border border-[#333] bg-[#1a1a1a] px-2 py-1 text-[9px] hover:bg-[#222]"
              style={{ color: ACCENT.warning }}
            >
              Regenerate {tensionCurve.weakMeasures.length} weak section
              {tensionCurve.weakMeasures.length > 1 ? "s" : ""}
            </button>
          )}
          <span className="text-[9px] text-[#666]">
            Peak m{(tensionCurve.peakMeasure ?? 0) + 1}: {tensionCurve.peakTension}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto py-4">
        <div style={{ width: totalWidth, minWidth: "100%" }}>
          <div className="mb-2 border-b border-[#222] pb-2">
            <p className="mb-1 text-[9px] uppercase tracking-wider text-[#666]">
              Tension Curve — {tensionCurve.labelEn}
            </p>
            <TensionCurveGraph
              analysis={tensionCurve}
              measureWidth={TIMELINE_MEASURE_WIDTH}
              activeMeasure={activeMeasure}
              onSelectMeasure={jumpToMeasure}
              onRegenerateMeasure={regenerateTensionMeasure}
            />
          </div>

          <div className="mb-1 flex">
            {Array.from({ length: analysis.measureCount }, (_, measure) => {
              const cell = analysis.cells.find((c) => c.measure === measure);
              const point = tensionCurve.points.find(
                (p) => p.measure === measure
              );
              const selected = activeMeasure === measure;
              return (
                <button
                  key={`chord-${measure}`}
                  type="button"
                  onClick={() => jumpToMeasure(measure)}
                  title={
                    cell
                      ? `Measure ${measure + 1}: ${cell.chord} · tension ${point?.musicalTension ?? "—"}`
                      : `Measure ${measure + 1}: no chord`
                  }
                  className={`flex shrink-0 flex-col items-center justify-center rounded border text-center transition-colors ${
                    selected
                      ? "border-[#555] bg-[#1a1a1a] text-[#eee]"
                      : point?.isWeak
                        ? "border-[#333] bg-[#141414] text-[#aaa] hover:border-[#444]"
                        : cell
                          ? "border-[#333] bg-[#1a1a1a] text-[#eee] hover:border-[#444]"
                          : "border-[#2a2a2a] bg-[#141414] text-[#555] hover:border-[#333]"
                  }`}
                  style={
                    selected
                      ? { borderColor: ACCENT.warning, color: "#eee" }
                      : point?.isWeak
                        ? { borderColor: "#333", color: ACCENT.warning }
                        : undefined
                  }
                  style={{
                    width: TIMELINE_MEASURE_WIDTH,
                    height: 44,
                    marginRight: 2,
                  }}
                >
                  <span className="text-[8px] text-[#666]">m {measure + 1}</span>
                  <span className="text-sm font-semibold leading-none">
                    {cell?.chord ?? "—"}
                  </span>
                  {point && (
                    <span className="text-[7px] text-[#888]">
                      {point.musicalTension}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex min-h-[28px]">
            {Array.from({ length: analysis.measureCount }, (_, measure) => {
              const evts = eventsAtMeasure(analysis, measure);
              const markers =
                tensionCurve.points.find((p) => p.measure === measure)
                  ?.markers ?? [];
              return (
                <div
                  key={`evt-${measure}`}
                  className="flex shrink-0 flex-col items-center justify-start gap-0.5 px-0.5"
                  style={{ width: TIMELINE_MEASURE_WIDTH + 2 }}
                >
                  {markers.map((m) => (
                    <span
                      key={m}
                      className="w-full truncate rounded border border-[#444] bg-[#1a1a1a] px-1 py-0.5 text-center text-[7px] capitalize text-[#aaa]"
                    >
                      {m.replace("_", "-")}
                    </span>
                  ))}
                  {evts.map((evt, i) => (
                    <span
                      key={`${evt.type}-${measure}-${i}`}
                      title={evt.detail}
                      className={`w-full truncate rounded border px-1 py-0.5 text-center text-[8px] leading-tight ${EVENT_STYLES[evt.type]}`}
                      style={{ color: EVENT_TEXT[evt.type] }}
                    >
                      {evt.label}
                    </span>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {analysis.cells.length === 0 && (
        <p className="pb-2 text-[9px] text-[#555]">
          No chords yet — assign on Chord Track or use defaults. Framework shows
          I–IV–V–I until measure chords are set.
        </p>
      )}
    </section>
  );
}
