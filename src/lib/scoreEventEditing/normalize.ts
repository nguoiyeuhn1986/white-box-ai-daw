/**
 * Phase 3I.1 — Redundant context-event normalization (pure, non-mutating input).
 *
 * Removes consecutive same-family events that repeat the prior effective value
 * at a later anchor. Does not invent a parallel timeline.
 */

import type { ScoreEvent } from "@/types/scoreEventsScoped";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import { sortScoreEventsDeterministically } from "./anchors";

function sameMeter(
  a: Extract<ScoreEvent, { type: "timeSignature" }>,
  b: Extract<ScoreEvent, { type: "timeSignature" }>
): boolean {
  return (
    a.payload.numerator === b.payload.numerator &&
    a.payload.denominator === b.payload.denominator
  );
}

function sameKey(
  a: Extract<ScoreEvent, { type: "keySignature" }>,
  b: Extract<ScoreEvent, { type: "keySignature" }>
): boolean {
  return (
    a.payload.key === b.payload.key &&
    a.payload.mode === b.payload.mode &&
    a.payload.fifths === b.payload.fifths
  );
}

function sameTempo(
  a: Extract<ScoreEvent, { type: "tempo" }>,
  b: Extract<ScoreEvent, { type: "tempo" }>
): boolean {
  return (
    a.payload.bpm === b.payload.bpm &&
    a.payload.text === b.payload.text &&
    a.payload.beatUnit === b.payload.beatUnit &&
    a.payload.dotted === b.payload.dotted &&
    a.payload.visible === b.payload.visible &&
    a.payload.placement === b.payload.placement
  );
}

function sameClef(
  a: Extract<ScoreEvent, { type: "clef" }>,
  b: Extract<ScoreEvent, { type: "clef" }>
): boolean {
  return (
    String(a.staffId) === String(b.staffId) &&
    a.payload.clef === b.payload.clef
  );
}

export type NormalizeRedundantContextEventsResult = {
  events: readonly ScoreEvent[];
  removedEventIds: readonly string[];
  diagnostics: readonly ScoreEventDiagnostic[];
};

/**
 * Drop redundant consecutive context events (meter/key/tempo/clef).
 * Returns a new array; input is never mutated.
 */
export function normalizeRedundantContextEvents(
  events: readonly ScoreEvent[],
  measureOrder?: ReadonlyMap<string, number>
): NormalizeRedundantContextEventsResult {
  const sorted = sortScoreEventsDeterministically(events, measureOrder);
  const kept: ScoreEvent[] = [];
  const removedEventIds: string[] = [];
  const diagnostics: ScoreEventDiagnostic[] = [];

  let lastMeter: Extract<ScoreEvent, { type: "timeSignature" }> | null = null;
  let lastKey: Extract<ScoreEvent, { type: "keySignature" }> | null = null;
  let lastTempo: Extract<ScoreEvent, { type: "tempo" }> | null = null;
  const lastClefByStaff = new Map<
    string,
    Extract<ScoreEvent, { type: "clef" }>
  >();

  for (const event of sorted) {
    let redundant = false;
    if (event.type === "timeSignature") {
      if (lastMeter && sameMeter(lastMeter, event)) redundant = true;
      else lastMeter = event;
    } else if (event.type === "keySignature") {
      if (lastKey && sameKey(lastKey, event)) redundant = true;
      else lastKey = event;
    } else if (event.type === "tempo") {
      if (lastTempo && sameTempo(lastTempo, event)) redundant = true;
      else lastTempo = event;
    } else if (event.type === "clef") {
      const prev = lastClefByStaff.get(String(event.staffId));
      if (prev && sameClef(prev, event)) redundant = true;
      else lastClefByStaff.set(String(event.staffId), event);
    }

    if (redundant) {
      removedEventIds.push(String(event.id));
      diagnostics.push(
        scoreEventDiagnostic(
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REDUNDANT,
          "warning",
          `Redundant ${event.type} event "${String(event.id)}" removed`,
          [String(event.id)]
        )
      );
      continue;
    }
    kept.push(event);
  }

  return Object.freeze({
    events: Object.freeze(kept),
    removedEventIds: Object.freeze(removedEventIds),
    diagnostics: Object.freeze(diagnostics),
  });
}
