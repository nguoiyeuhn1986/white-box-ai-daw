import type { GlobalSettings } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import {
  applyAddScoreEventCommand,
} from "@/lib/scoreEventCommands";
import {
  legacyGlobalsFromScoreEvents,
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

export function applyCanonicalKeySignatureEvent(
  scoreEvents: ScoreEventsState,
  key: string,
  measure = 0,
  beat = 0
): ScoreEventsState {
  return applyAddScoreEventCommand(
    scoreEvents,
    measure,
    { kind: "keySignature", key },
    beat
  );
}

export function applyCanonicalTempoEvent(
  scoreEvents: ScoreEventsState,
  bpm: number,
  measure = 0,
  beat = 0,
  text?: string
): ScoreEventsState {
  return applyAddScoreEventCommand(
    scoreEvents,
    measure,
    { kind: "tempo", bpm, text },
    beat
  );
}

export function applyCanonicalTimeSignatureEvent(
  scoreEvents: ScoreEventsState,
  timeSignature: string,
  measure = 0,
  beat = 0
): ScoreEventsState {
  const { numerator, denominator } = parseTimeSignatureParts(timeSignature);
  return applyAddScoreEventCommand(
    scoreEvents,
    measure,
    { kind: "timeSignature", numerator, denominator },
    beat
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
