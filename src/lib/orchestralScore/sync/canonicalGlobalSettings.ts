import type { GlobalSettings } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import {
  applyAddScoreEventCommand,
  applyUpdateScoreEventCommand,
} from "@/lib/scoreEventCommands";
import {
  cloneScoreEvents,
  keyModeFromStoreKey,
  legacyGlobalsFromScoreEvents,
  measureIndexFromId,
  parseTimeSignatureParts,
} from "@/lib/scoreEvents";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";

export type CanonicalGlobalsState = {
  scoreEvents: ScoreEventsState;
  globalSettings: GlobalSettings;
  orchestralDocument: OrchestralScoreDocument | null;
};

export type CanonicalGlobalsPatch = {
  key?: string;
  tempo?: number;
  tempoText?: string;
  timeSignature?: string;
};

export type CanonicalGlobalsResult = CanonicalGlobalsState & {
  timeSignature: string;
};

export function globalSettingsMatchMeasureZero(
  scoreEvents: ScoreEventsState,
  globalSettings: GlobalSettings
): boolean {
  const legacy = legacyGlobalsFromScoreEvents(scoreEvents);
  return legacy.key === globalSettings.key && legacy.tempo === globalSettings.tempo;
}

/**
 * Upsert a score-level event at a measure/beat: update the primary init event
 * when present, collapse duplicate same-position events, otherwise add.
 *
 * Prevents stacked measure-0 key/tempo/meter events that desync the orchestral
 * renderer (document sort) from legacy getEffective* (array order).
 */
function upsertGlobalEventAtPosition(
  scoreEvents: ScoreEventsState,
  kind: "keySignature" | "tempo" | "timeSignature",
  measure: number,
  beat: number,
  patch: Record<string, unknown>,
  preferredId: string,
  add: () => ScoreEventsState
): ScoreEventsState {
  const listKey =
    kind === "keySignature"
      ? "keySignatureEvents"
      : kind === "tempo"
        ? "tempoEvents"
        : "timeSignatureEvents";

  const list = scoreEvents[listKey] as Array<{
    id: string;
    position: { measureId: string; beat: number };
  }>;
  const atPosition = list.filter(
    (e) =>
      measureIndexFromId(e.position.measureId) === measure &&
      Math.abs(e.position.beat - beat) < 1e-6
  );

  if (atPosition.length === 0) {
    return add();
  }

  const primary =
    atPosition.find((e) => e.id === preferredId) ??
    atPosition[atPosition.length - 1]!;

  const next = cloneScoreEvents(scoreEvents);
  const nextList = (next[listKey] as Array<{ id: string; position: { measureId: string; beat: number } }>).filter(
    (e) =>
      !(
        measureIndexFromId(e.position.measureId) === measure &&
        Math.abs(e.position.beat - beat) < 1e-6 &&
        e.id !== primary.id
      )
  );
  (next as ScoreEventsState)[listKey] = nextList as never;

  return applyUpdateScoreEventCommand(next, kind, primary.id, patch);
}

export function applyCanonicalKeySignatureEvent(
  scoreEvents: ScoreEventsState,
  key: string,
  measure = 0,
  beat = 0
): ScoreEventsState {
  const mode = keyModeFromStoreKey(key);
  return upsertGlobalEventAtPosition(
    scoreEvents,
    "keySignature",
    measure,
    beat,
    { key, mode },
    "key-init",
    () =>
      applyAddScoreEventCommand(
        scoreEvents,
        measure,
        { kind: "keySignature", key, mode },
        beat
      )
  );
}

export function applyCanonicalTempoEvent(
  scoreEvents: ScoreEventsState,
  bpm: number,
  measure = 0,
  beat = 0,
  text?: string
): ScoreEventsState {
  return upsertGlobalEventAtPosition(
    scoreEvents,
    "tempo",
    measure,
    beat,
    { bpm, text },
    "tempo-init",
    () =>
      applyAddScoreEventCommand(
        scoreEvents,
        measure,
        { kind: "tempo", bpm, text },
        beat
      )
  );
}

export function applyCanonicalTimeSignatureEvent(
  scoreEvents: ScoreEventsState,
  timeSignature: string,
  measure = 0,
  beat = 0
): ScoreEventsState {
  const { numerator, denominator } = parseTimeSignatureParts(timeSignature);
  return upsertGlobalEventAtPosition(
    scoreEvents,
    "timeSignature",
    measure,
    beat,
    { numerator, denominator },
    "meter-init",
    () =>
      applyAddScoreEventCommand(
        scoreEvents,
        measure,
        { kind: "timeSignature", numerator, denominator },
        beat
      )
  );
}

export function applyCanonicalGlobalsPatch(
  state: CanonicalGlobalsState,
  patch: CanonicalGlobalsPatch,
  options?: { keyMeasure?: number; keyBeat?: number }
): CanonicalGlobalsResult {
  let scoreEvents = state.scoreEvents;

  if (patch.tempo !== undefined) {
    scoreEvents = applyCanonicalTempoEvent(
      scoreEvents,
      patch.tempo,
      0,
      0,
      patch.tempoText
    );
  }

  if (patch.key !== undefined) {
    scoreEvents = applyCanonicalKeySignatureEvent(
      scoreEvents,
      patch.key,
      options?.keyMeasure ?? 0,
      options?.keyBeat ?? 0
    );
  }

  if (patch.timeSignature !== undefined) {
    scoreEvents = applyCanonicalTimeSignatureEvent(scoreEvents, patch.timeSignature);
  }

  const legacy = legacyGlobalsFromScoreEvents(scoreEvents);

  return {
    scoreEvents,
    globalSettings: {
      ...state.globalSettings,
      tempo: legacy.tempo,
      key: legacy.key,
    },
    orchestralDocument: refreshDerivedOrchestralScoreEvents({
      orchestralDocument: state.orchestralDocument,
      scoreEvents,
    }).orchestralDocument,
    timeSignature: legacy.timeSignature,
  };
}
