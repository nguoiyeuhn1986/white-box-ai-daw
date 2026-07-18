"use client";

/**
 * Phase 3I.9 — Compact score-event action buttons (menu / Inspector / palette).
 * Dispatches only through useMusicStore → ViaStore → command bus.
 */

import {
  listFullScoreScoreEventCommands,
  resolveFullScoreScoreEventCommands,
  type FullScoreScoreEventCommandAvailability,
  type ScoreEventUiActionId,
} from "@/lib/fullScoreScoreEvent";
import { asInstrumentId, asStaffId } from "@/types/orchestralScore";
import { useMusicStore } from "@/store/useMusicStore";

export function runFullScoreScoreEventUiAction(
  id: ScoreEventUiActionId,
  availability: FullScoreScoreEventCommandAvailability
): void {
  const store = useMusicStore.getState();
  const measureId = availability.activeMeasureId;
  const staffId = availability.activeStaffId;
  const instrumentId =
    store.orchestralDocument?.staves.find((s) => String(s.id) === String(staffId))
      ?.instrumentId ?? store.orchestralDocument?.instruments[0]?.id;

  switch (id) {
    case "setTimeSignature":
      if (!measureId) return;
      store.setFullScoreTimeSignature({
        measureId: measureId as never,
        position: { numerator: 0, denominator: 1 },
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: availability.setTimeSignature.requiresContentPolicy
          ? "reflowWithinExistingMeasures"
          : "requireFit",
        followingContextPolicy: "untilNextEvent",
      });
      break;
    case "setKeySignature":
      if (!measureId) return;
      store.setFullScoreKeySignature({
        measureId: measureId as never,
        position: { numerator: 0, denominator: 1 },
        key: "G",
        mode: "major",
        fifths: 1,
      });
      break;
    case "setTempoMark":
      if (!measureId) return;
      store.setFullScoreTempoMark({
        measureId: measureId as never,
        position: { numerator: 0, denominator: 1 },
        bpm: 120,
        beatUnit: "quarter",
      });
      break;
    case "addClefChange":
      if (!measureId || !staffId || !instrumentId) return;
      store.addFullScoreClefChange({
        measureId: measureId as never,
        position: { numerator: 0, denominator: 1 },
        instrumentId: asInstrumentId(String(instrumentId)),
        staffId: asStaffId(staffId),
        clef: "bass",
      });
      break;
    case "addRehearsalMark":
      if (!measureId) return;
      store.addFullScoreRehearsalMark({
        measureId: measureId as never,
        position: { numerator: 0, denominator: 1 },
        labelPolicy: "alphabetic",
      });
      break;
    case "setBarNumberPolicy":
      store.setFullScoreBarNumberPolicy({
        policy: {
          mode: "everySystem",
          startNumber: 1,
          pickupNumbering: "exclude",
          enclosure: "none",
        },
      });
      break;
    case "addNavigationMark":
      if (!measureId) return;
      store.addFullScoreNavigationMark({
        measureId: measureId as never,
        position: { numerator: 0, denominator: 1 },
        kind: "fine",
      });
      break;
    case "addScoreAnnotation":
      if (!measureId) return;
      store.addFullScoreScoreAnnotation({
        measureId: measureId as never,
        position: { numerator: 0, denominator: 1 },
        text: "tutti",
        category: "systemText",
        scope: { type: "global" },
      });
      break;
    case "setStaffMeterContext":
      if (!measureId || !staffId || !instrumentId) return;
      store.setFullScoreStaffMeterContexts({
        entries: [
          {
            measureId: measureId as never,
            position: { numerator: 0, denominator: 1 },
            instrumentId: asInstrumentId(String(instrumentId)),
            staffId: asStaffId(staffId),
            displayedMeter: { numerator: 3, denominator: 4 },
            durationCompatibility: "mustEqualGlobalMeasure",
          },
        ],
      });
      break;
  }
}

export function FullScoreScoreEventMenuSection(props: {
  availability: FullScoreScoreEventCommandAvailability;
  onAfterAction?: () => void;
  compact?: boolean;
}): React.ReactNode {
  const { availability, onAfterAction, compact } = props;
  if (!availability.anyEnabled && !availability.activeMeasureId) {
    return null;
  }

  return (
    <>
      <div
        className={
          compact
            ? "mb-1 text-[9px] font-bold uppercase tracking-widest text-[#555]"
            : "px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
        }
        data-full-score-score-event-menu="true"
        data-score-event-command-palette="true"
      >
        Score events
      </div>
      {listFullScoreScoreEventCommands().map((cmd) => {
        const state =
          availability[
            cmd.id as keyof FullScoreScoreEventCommandAvailability
          ];
        if (!state || typeof state !== "object" || !("enabled" in state)) {
          return null;
        }
        return (
          <button
            key={cmd.id}
            type="button"
            disabled={!state.enabled}
            title={state.disabledReason ?? state.tooltip}
            className={
              compact
                ? "block w-full px-2 py-1 text-left text-[11px] disabled:opacity-40"
                : "block w-full px-3 py-1.5 text-left text-xs hover:bg-[#222] disabled:opacity-40"
            }
            data-score-event-action={cmd.id}
            data-command-type={cmd.commandType}
            onClick={() => {
              runFullScoreScoreEventUiAction(cmd.id, availability);
              onAfterAction?.();
            }}
          >
            {cmd.label}
          </button>
        );
      })}
    </>
  );
}

export { resolveFullScoreScoreEventCommands };
