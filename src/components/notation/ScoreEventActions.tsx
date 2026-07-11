"use client";

import { useEffect, useMemo, useState } from "react";
import { ALL_KEY_OPTIONS, keyToDisplayLabel } from "@/lib/keyOptions";
import {
  formatTimeSignatureParts,
  keyModeFromStoreKey,
} from "@/lib/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import { useOrchestralToolbarSurface } from "@/hooks/useOrchestralToolbarSurface";
import {
  assertKeyUiMatchesRender,
  logToolbarStateDiagnostic,
} from "@/lib/engraving/toolbarStateDiagnostics";
import {
  assertMeterUiMatchesRender,
  assertNoDuplicateMeasureZeroMeters,
} from "@/lib/engraving/meterDiagnostics";
import type { OrchestralToolbarCommandName } from "@/lib/engraving/orchestralToolbarCommandPolicy";
import { METER_PRESETS } from "@/lib/engraving/canonicalMeter";

const TIME_SIG_PRESETS = [...METER_PRESETS];

const CLEF_PRESETS = ["treble", "bass", "alto", "tenor"];

function ActionBtn({
  label,
  onClick,
  title,
  disabled,
  commandName,
  policy,
}: {
  label: string;
  onClick: () => void;
  title: string;
  disabled?: boolean;
  commandName: OrchestralToolbarCommandName;
  policy: "enabled" | "disabled";
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        onClick();
      }}
      data-command-name={commandName}
      data-command-policy={policy}
      className="h-[34px] min-h-[34px] rounded border border-[#333] bg-[#111] px-2.5 text-[12px] font-medium text-[#ddd] hover:bg-[#252525] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[#111] disabled:hover:text-[#ddd]"
    >
      {label}
    </button>
  );
}

export function ScoreEventActions() {
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const addScoreEventAtMeasure = useMusicStore((s) => s.addScoreEventAtMeasure);
  const setGlobalSettings = useMusicStore((s) => s.setGlobalSettings);
  const setTimeSignature = useMusicStore((s) => s.setTimeSignature);
  const surface = useOrchestralToolbarSurface();
  const [openKind, setOpenKind] = useState<
    null | "tempo" | "clef" | "rehearsal"
  >(null);

  const targetMeasure = activeMeasure ?? 0;
  const measureLabel = `m${targetMeasure + 1}`;
  const { policy, reasons, renderSource, effectiveScore, storeKey } = surface;

  const defaults = useMemo(
    () => ({
      tempo: effectiveScore.tempo,
      key: effectiveScore.key,
      timeSignature: effectiveScore.timeSignature,
    }),
    [effectiveScore.key, effectiveScore.tempo, effectiveScore.timeSignature]
  );

  const scoreEvents = useMusicStore((s) => s.scoreEvents);

  useEffect(() => {
    if (!surface.orchestralFullScoreActive) return;
    assertKeyUiMatchesRender({
      uiKey: defaults.key,
      renderedKey: effectiveScore.key,
      effectiveScoreKey: effectiveScore.key,
      pitchDisplayMode: "concert",
      rendererSource: renderSource,
    });
    assertMeterUiMatchesRender({
      uiMeter: defaults.timeSignature,
      effectiveMeter: effectiveScore.timeSignature,
      renderedMeter: effectiveScore.timeSignature,
    });
    assertNoDuplicateMeasureZeroMeters(scoreEvents.timeSignatureEvents);
    if (
      renderSource === "fixture-override" &&
      storeKey !== effectiveScore.key
    ) {
      // Expected under fixture: store may differ; UI must not use storeKey.
      logToolbarStateDiagnostic(
        "FIXTURE_OVERRIDE_STATE_MISMATCH",
        "Store key differs from fixture render key; toolbar uses fixture effective key",
        {
          uiKey: defaults.key,
          renderedKey: effectiveScore.key,
          effectiveScoreKey: effectiveScore.key,
          rendererSource: renderSource,
          pitchDisplayMode: "concert",
        }
      );
    }
  }, [
    surface.orchestralFullScoreActive,
    defaults.key,
    defaults.timeSignature,
    effectiveScore.key,
    effectiveScore.timeSignature,
    renderSource,
    storeKey,
    scoreEvents.timeSignatureEvents,
  ]);

  const reason = (name: OrchestralToolbarCommandName) =>
    reasons[name] ?? "Not available";

  const toggleOpen = (
    kind: NonNullable<typeof openKind>,
    command: OrchestralToolbarCommandName
  ) => {
    if (policy[command] === "disabled") {
      logToolbarStateDiagnostic(
        "UNSUPPORTED_COMMAND_IN_READONLY_MODE",
        `Blocked ${command} in orchestral read-only / fixture mode`,
        {
          commandName: command,
          commandPolicy: policy[command],
          rendererSource: renderSource,
          uiKey: defaults.key,
          effectiveScoreKey: effectiveScore.key,
        }
      );
      return;
    }
    setOpenKind((k) => (k === kind ? null : kind));
  };

  const applyKey = (key: string) => {
    if (policy.key === "disabled") return;
    // Measure-0 canonical update so globalSettings + scoreEvents + revision stay aligned.
    if (targetMeasure === 0) {
      setGlobalSettings({ key });
    } else {
      addScoreEventAtMeasure(targetMeasure, {
        kind: "keySignature",
        key,
        mode: keyModeFromStoreKey(key),
      });
    }
    setOpenKind(null);
  };

  const applyTempo = (bpm: number) => {
    if (policy.tempo === "disabled") return;
    if (targetMeasure === 0) {
      setGlobalSettings({ tempo: bpm });
    } else {
      addScoreEventAtMeasure(targetMeasure, { kind: "tempo", bpm });
    }
    setOpenKind(null);
  };

  const applyMeter = (numerator: number, denominator: number) => {
    if (policy.meter === "disabled") return;
    // Phase 2D.4: presets always change the global measure-1 / measure-0 meter.
    setTimeSignature(formatTimeSignatureParts(numerator, denominator));
    setOpenKind(null);
  };

  const effectiveMeterLabel = effectiveScore.timeSignature;
  const meterDisabled = policy.meter === "disabled";
  const meterTitle = meterDisabled
    ? reason("meter")
    : "Changes the time signature from measure 1";

  return (
    <div
      className="flex shrink-0 items-center gap-1.5"
      role="group"
      aria-label="Score events"
      data-toolbar-group="score-events"
      data-render-source={renderSource}
      data-effective-key={effectiveScore.key}
      data-effective-meter={effectiveScore.timeSignature}
    >
      <span className="text-[11px] font-semibold uppercase tracking-wide text-[#888]">
        {measureLabel}
      </span>

      {/* Always-visible Key control synced to effective render/canonical state */}
      <label
        className="flex items-center gap-1"
        data-command-name="key"
        data-command-policy={policy.key}
        title={
          policy.key === "disabled"
            ? reason("key")
            : `Key signature (effective: ${keyToDisplayLabel(effectiveScore.key)})`
        }
      >
        <span className="text-[11px] text-[#888]">Key</span>
        <select
          className="h-[34px] min-h-[34px] max-w-[9.5rem] rounded border border-[#333] bg-[#111] px-1.5 text-[12px] text-[#ddd] disabled:cursor-not-allowed disabled:opacity-40"
          value={effectiveScore.key}
          disabled={policy.key === "disabled"}
          data-command-name="key"
          data-command-policy={policy.key}
          aria-label="Key signature"
          onChange={(e) => applyKey(e.target.value)}
        >
          {ALL_KEY_OPTIONS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </label>

      {/* Always-visible meter presets — active state from canonical effective meter */}
      <div
        className="flex shrink-0 items-center gap-0.5"
        role="group"
        aria-label="Time signature"
        data-command-name="meter"
        data-command-policy={policy.meter}
        title={meterTitle}
      >
        <span className="text-[11px] text-[#888]">Meter</span>
        {TIME_SIG_PRESETS.map((preset) => {
          const label = formatTimeSignatureParts(
            preset.numerator,
            preset.denominator
          );
          const active = effectiveMeterLabel === label;
          return (
            <button
              key={label}
              type="button"
              disabled={meterDisabled}
              title={meterTitle}
              data-command-name="meter"
              data-command-policy={policy.meter}
              data-meter-preset={label}
              data-meter-active={active ? "true" : "false"}
              aria-pressed={active}
              onClick={() => applyMeter(preset.numerator, preset.denominator)}
              className={`h-[34px] min-h-[34px] rounded border px-2 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                active
                  ? "border-[#555] bg-[#333] text-white"
                  : "border-[#333] bg-[#111] text-[#bbb] hover:text-white"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <ActionBtn
        label="+ Tempo"
        title={
          policy.tempo === "disabled"
            ? reason("tempo")
            : `Add tempo at ${measureLabel}`
        }
        disabled={policy.tempo === "disabled"}
        commandName="tempo"
        policy={policy.tempo}
        onClick={() => toggleOpen("tempo", "tempo")}
      />
      <ActionBtn
        label="+ Clef"
        title={
          policy.clef === "disabled"
            ? reason("clef")
            : `Add clef change at ${measureLabel}`
        }
        disabled={policy.clef === "disabled"}
        commandName="clef"
        policy={policy.clef}
        onClick={() => toggleOpen("clef", "clef")}
      />
      <ActionBtn
        label="+ Rehearsal"
        title={
          policy.rehearsal === "disabled"
            ? reason("rehearsal")
            : `Add rehearsal mark at ${measureLabel}`
        }
        disabled={policy.rehearsal === "disabled"}
        commandName="rehearsal"
        policy={policy.rehearsal}
        onClick={() => toggleOpen("rehearsal", "rehearsal")}
      />

      {openKind === "tempo" && policy.tempo === "enabled" && (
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
              applyTempo(bpm);
            }}
          >
            Set
          </button>
        </div>
      )}

      {openKind === "clef" && policy.clef === "enabled" && (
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

      {openKind === "rehearsal" && policy.rehearsal === "enabled" && (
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
