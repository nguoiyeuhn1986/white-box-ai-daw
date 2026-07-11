"use client";

import { useMemo, useState } from "react";
import { ALL_KEY_OPTIONS } from "@/lib/keyOptions";
import {
  formatTimeSignatureParts,
  keyModeFromStoreKey,
} from "@/lib/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";

const TIME_SIG_PRESETS = [
  { numerator: 4, denominator: 4 },
  { numerator: 3, denominator: 4 },
  { numerator: 2, denominator: 4 },
  { numerator: 6, denominator: 8 },
  { numerator: 2, denominator: 2 },
];

const CLEF_PRESETS = ["treble", "bass", "alto", "tenor"];

function ActionBtn({
  label,
  onClick,
  title,
}: {
  label: string;
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="h-[34px] min-h-[34px] rounded border border-[#333] bg-[#111] px-2.5 text-[12px] font-medium text-[#ddd] hover:bg-[#252525] hover:text-white"
    >
      {label}
    </button>
  );
}

export function ScoreEventActions() {
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const addScoreEventAtMeasure = useMusicStore((s) => s.addScoreEventAtMeasure);
  const [openKind, setOpenKind] = useState<
    null | "tempo" | "key" | "meter" | "clef" | "rehearsal"
  >(null);

  const targetMeasure = activeMeasure ?? 0;
  const measureLabel = `m${targetMeasure + 1}`;

  const defaults = useMemo(
    () => ({
      tempo: globalSettings.tempo,
      key: globalSettings.key,
      timeSignature,
    }),
    [globalSettings.key, globalSettings.tempo, timeSignature]
  );

  return (
    <div
      className="flex shrink-0 items-center gap-1.5"
      role="group"
      aria-label="Score events"
      data-toolbar-group="score-events"
    >
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[#888]">
        {measureLabel}
      </span>
      <ActionBtn
        label="+ Tempo"
        title={`Add tempo at ${measureLabel}`}
        onClick={() => setOpenKind((k) => (k === "tempo" ? null : "tempo"))}
      />
      <ActionBtn
        label="+ Key"
        title={`Add key signature at ${measureLabel}`}
        onClick={() => setOpenKind((k) => (k === "key" ? null : "key"))}
      />
      <ActionBtn
        label="+ Meter"
        title={`Add time signature at ${measureLabel}`}
        onClick={() => setOpenKind((k) => (k === "meter" ? null : "meter"))}
      />
      <ActionBtn
        label="+ Clef"
        title={`Add clef change at ${measureLabel}`}
        onClick={() => setOpenKind((k) => (k === "clef" ? null : "clef"))}
      />
      <ActionBtn
        label="+ Rehearsal"
        title={`Add rehearsal mark at ${measureLabel}`}
        onClick={() => setOpenKind((k) => (k === "rehearsal" ? null : "rehearsal"))}
      />

      {openKind === "tempo" && (
        <div className="flex items-center gap-1 rounded border border-[#333] bg-[#0a0a0a] px-1 py-0.5">
          <input
            type="number"
            min={40}
            max={240}
            defaultValue={defaults.tempo}
            className="h-[34px] min-h-[34px] w-14 rounded border border-[#333] bg-[#111] px-1 text-center font-mono text-[12px] text-[#ddd]"
            id="score-event-tempo-input"
          />
          <button
            type="button"
            className="h-[34px] min-h-[34px] rounded bg-[#333] px-2 text-[12px] text-white"
            onClick={() => {
              const el = document.getElementById(
                "score-event-tempo-input"
              ) as HTMLInputElement | null;
              const bpm = Number(el?.value) || defaults.tempo;
              addScoreEventAtMeasure(targetMeasure, { kind: "tempo", bpm });
              setOpenKind(null);
            }}
          >
            Add
          </button>
        </div>
      )}

      {openKind === "key" && (
        <select
          className="h-[34px] min-h-[34px] rounded border border-[#333] bg-[#111] px-1.5 text-[12px] text-[#ddd]"
          defaultValue={defaults.key}
          onChange={(e) => {
            addScoreEventAtMeasure(targetMeasure, {
              kind: "keySignature",
              key: e.target.value,
              mode: keyModeFromStoreKey(e.target.value),
            });
            setOpenKind(null);
          }}
        >
          {ALL_KEY_OPTIONS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      )}

      {openKind === "meter" && (
        <div className="flex gap-0.5">
          {TIME_SIG_PRESETS.map((preset) => (
            <button
              key={`${preset.numerator}/${preset.denominator}`}
              type="button"
              className="h-[34px] min-h-[34px] rounded border border-[#333] bg-[#111] px-2 text-[12px] text-[#bbb] hover:text-white"
              onClick={() => {
                addScoreEventAtMeasure(targetMeasure, {
                  kind: "timeSignature",
                  numerator: preset.numerator,
                  denominator: preset.denominator,
                });
                setOpenKind(null);
              }}
            >
              {formatTimeSignatureParts(preset.numerator, preset.denominator)}
            </button>
          ))}
        </div>
      )}

      {openKind === "clef" && (
        <div className="flex gap-0.5">
          {CLEF_PRESETS.map((clef) => (
            <button
              key={clef}
              type="button"
              className="h-[34px] min-h-[34px] rounded border border-[#333] bg-[#111] px-2 text-[12px] capitalize text-[#bbb] hover:text-white"
              onClick={() => {
                addScoreEventAtMeasure(targetMeasure, { kind: "clef", clef });
                setOpenKind(null);
              }}
            >
              {clef}
            </button>
          ))}
        </div>
      )}

      {openKind === "rehearsal" && (
        <div className="flex items-center gap-1">
          <input
            type="text"
            maxLength={8}
            placeholder="A"
            className="h-[34px] min-h-[34px] w-12 rounded border border-[#333] bg-[#111] px-1 text-center text-[12px] text-[#ddd]"
            id="score-event-rehearsal-input"
          />
          <button
            type="button"
            className="h-[34px] min-h-[34px] rounded bg-[#333] px-2 text-[12px] text-white"
            onClick={() => {
              const el = document.getElementById(
                "score-event-rehearsal-input"
              ) as HTMLInputElement | null;
              const label = el?.value.trim() || "A";
              addScoreEventAtMeasure(targetMeasure, {
                kind: "rehearsalMark",
                label,
              });
              setOpenKind(null);
            }}
          >
            Add
          </button>
        </div>
      )}
    </div>
  );
}
