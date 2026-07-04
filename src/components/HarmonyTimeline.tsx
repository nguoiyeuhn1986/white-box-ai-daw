"use client";

import { useMemo, useState, type ReactNode } from "react";
import { TensionCurveGraph } from "@/components/TensionCurveGraph";
import { VoiceLeadingGraph } from "@/components/VoiceLeadingGraph";
import { ACCENT } from "@/lib/designTokens";
import {
  buildHarmonyTimelineModel,
  displayLabelForCell,
} from "@/lib/harmonyTimelineView";
import { buildTensionCurve } from "@/lib/tensionCurve";
import { TIMELINE_MEASURE_WIDTH } from "@/lib/timelineLayout";
import { useMusicStore } from "@/store/useMusicStore";
import {
  HARMONY_DISPLAY_MODE_LABELS,
  HARMONY_DISPLAY_MODES,
  type HarmonyDisplayMode,
  type HarmonyTimelineMeasureCell,
} from "@/types/harmonyTimeline";

const MW = TIMELINE_MEASURE_WIDTH;
const GAP = 2;

function MeasureColumn({
  measure,
  width,
  selected,
  onClick,
  children,
  title,
}: {
  measure: number;
  width: number;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`flex shrink-0 flex-col items-center justify-center rounded border text-center transition-colors ${
        selected
          ? "border-[#666] bg-[#1e1e1e]"
          : "border-[#2a2a2a] bg-[#141414] hover:border-[#444]"
      }`}
      style={{
        width,
        marginRight: GAP,
        borderColor: selected ? ACCENT.harmony : undefined,
      }}
    >
      {children}
    </button>
  );
}

function TagRow({
  label,
  cells,
  activeMeasure,
  onSelect,
  getTag,
  accent = "#888",
}: {
  label: string;
  cells: HarmonyTimelineMeasureCell[];
  activeMeasure: number | null;
  onSelect: (m: number) => void;
  getTag: (c: HarmonyTimelineMeasureCell) => string | null;
  accent?: string;
}) {
  return (
    <div className="mb-2">
      <p className="mb-1 text-[8px] font-medium uppercase tracking-wider text-[#555]">
        {label}
      </p>
      <div className="flex">
        {cells.map((cell) => {
          const tag = getTag(cell);
          const selected = activeMeasure === cell.measure;
          return (
            <MeasureColumn
              key={`${label}-${cell.measure}`}
              measure={cell.measure}
              width={MW}
              selected={selected}
              onClick={() => onSelect(cell.measure)}
              title={tag ? `${label}: ${tag}` : undefined}
            >
              {tag ? (
                <span
                  className="truncate px-0.5 text-[8px] font-semibold leading-tight"
                  style={{ color: accent }}
                >
                  {tag}
                </span>
              ) : (
                <span className="text-[8px] text-[#333]">·</span>
              )}
            </MeasureColumn>
          );
        })}
      </div>
    </div>
  );
}

interface HarmonyTimelineProps {
  embedded?: boolean;
}

export function HarmonyTimeline({ embedded = false }: HarmonyTimelineProps) {
  const tracks = useMusicStore((s) => s.tracks);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const homeKey = useMusicStore((s) => s.globalSettings.key);
  const harmonySystemId = useMusicStore((s) => s.harmonySystemId);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);

  const [displayMode, setDisplayMode] = useState<HarmonyDisplayMode>("roman");

  const model = useMemo(
    () =>
      buildHarmonyTimelineModel({
        tracks,
        measureChords,
        timeSignature,
        homeKey,
        harmonySystemId,
        activeMeasure,
      }),
    [
      tracks,
      measureChords,
      timeSignature,
      homeKey,
      harmonySystemId,
      activeMeasure,
    ]
  );

  const tensionCurve = useMemo(
    () =>
      buildTensionCurve({
        tracks,
        measureChords,
        timeSignature,
        homeKey,
      }),
    [tracks, measureChords, timeSignature, homeKey]
  );

  const totalWidth = model.measureCount * (MW + GAP) + 8;

  const selectMeasure = (measure: number) => {
    jumpToMeasure(measure);
  };

  return (
    <section
      className={`flex h-full flex-col overflow-hidden ${
        embedded ? "bg-[#0f0f0f]" : "ui-section bg-[#161616]"
      }`}
      aria-label="Harmony timeline"
    >
      <div className="shrink-0 border-b border-[#222] px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span
              className="text-[10px] font-bold uppercase tracking-widest"
              style={{ color: ACCENT.harmony }}
            >
              Harmony Timeline
            </span>
            <span className="ml-2 text-[9px] text-[#666]">
              {model.homeKey} · VL {model.globalVoiceLeadingLabel}
              {model.modulationSummary !== "None"
                ? ` · ${model.modulationSummary}`
                : ""}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {HARMONY_DISPLAY_MODES.map((mode) => {
              const active = mode === displayMode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setDisplayMode(mode)}
                  className={`rounded px-2 py-0.5 text-[8px] font-medium transition-colors ${
                    active
                      ? "text-white"
                      : "border border-[#333] bg-[#141414] text-[#777] hover:border-[#444]"
                  }`}
                  style={
                    active ? { backgroundColor: ACCENT.harmony } : undefined
                  }
                >
                  {HARMONY_DISPLAY_MODE_LABELS[mode]}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
        <div style={{ width: totalWidth, minWidth: "100%" }}>
          <div className="mb-3 border-b border-[#222] pb-3">
            <p className="mb-1 text-[8px] font-medium uppercase tracking-wider text-[#555]">
              Tension graph
            </p>
            <TensionCurveGraph
              analysis={tensionCurve}
              measureWidth={MW}
              activeMeasure={activeMeasure}
              onSelectMeasure={selectMeasure}
            />
          </div>

          <div className="mb-3 border-b border-[#222] pb-3">
            <p className="mb-1 text-[8px] font-medium uppercase tracking-wider text-[#555]">
              Voice leading graph
            </p>
            <VoiceLeadingGraph
              cells={model.cells}
              measureWidth={MW}
              activeMeasure={activeMeasure}
              onSelectMeasure={selectMeasure}
            />
          </div>

          <div className="mb-2">
            <p className="mb-1 text-[8px] font-medium uppercase tracking-wider text-[#555]">
              {HARMONY_DISPLAY_MODE_LABELS[displayMode]}
            </p>
            <div className="flex">
              {model.cells.map((cell) => {
                const selected = activeMeasure === cell.measure;
                const label = displayLabelForCell(cell, displayMode);
                return (
                  <MeasureColumn
                    key={`harmony-${cell.measure}`}
                    measure={cell.measure}
                    width={MW}
                    selected={selected}
                    onClick={() => selectMeasure(cell.measure)}
                    title={`m${cell.measure + 1}: ${cell.chord || "—"} · ${label}`}
                  >
                    <span className="text-[7px] text-[#555]">
                      m{cell.measure + 1}
                    </span>
                    <span className="text-sm font-semibold leading-none text-[#eee]">
                      {label}
                    </span>
                    {displayMode !== "jazz" && cell.jazz !== "—" && (
                      <span className="mt-0.5 text-[7px] text-[#777]">
                        {cell.jazz}
                      </span>
                    )}
                  </MeasureColumn>
                );
              })}
            </div>
          </div>

          <TagRow
            label="Secondary dominants"
            cells={model.cells}
            activeMeasure={activeMeasure}
            onSelect={selectMeasure}
            getTag={(c) => c.secondaryDominant}
            accent="#c084fc"
          />
          <TagRow
            label="Modal mixture"
            cells={model.cells}
            activeMeasure={activeMeasure}
            onSelect={selectMeasure}
            getTag={(c) => c.modalMixture}
            accent="#a78bfa"
          />
          <TagRow
            label="Borrowed chords"
            cells={model.cells}
            activeMeasure={activeMeasure}
            onSelect={selectMeasure}
            getTag={(c) => c.borrowed}
            accent="#f472b6"
          />
          <TagRow
            label="Modulations"
            cells={model.cells}
            activeMeasure={activeMeasure}
            onSelect={selectMeasure}
            getTag={(c) => c.modulation}
            accent="#38bdf8"
          />
          <TagRow
            label="Cadences"
            cells={model.cells}
            activeMeasure={activeMeasure}
            onSelect={selectMeasure}
            getTag={(c) => c.cadence}
            accent={ACCENT.success}
          />
          <TagRow
            label="Parallel motion"
            cells={model.cells}
            activeMeasure={activeMeasure}
            onSelect={selectMeasure}
            getTag={(c) =>
              c.parallelMotion === "Parallel motion detected" ? "∥" : null
            }
            accent={ACCENT.warning}
          />
          <TagRow
            label="Warnings"
            cells={model.cells}
            activeMeasure={activeMeasure}
            onSelect={selectMeasure}
            getTag={(c) =>
              c.warnings.length > 0 ? `${c.warnings.length}` : null
            }
            accent="#ef4444"
          />

          {model.suggestionTags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1 border-t border-[#222] pt-3">
              {model.suggestionTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded border border-[#333] bg-[#1a1a1a] px-2 py-0.5 text-[8px] text-[#aaa]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
