/**
 * Phase 3I.9 — Idempotent score-event persistence normalization.
 * Preserves canonical events; never persists courtesy/derived/pixel/playback artifacts.
 */

import { cloneScoreEvents, ensureScoreEventsMigrated } from "@/lib/scoreEvents";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { BarNumberPolicy } from "@/types/scoreEvents";

export type ScoreEventPersistenceBundle = {
  scoreEvents: ScoreEventsState;
  barNumberPolicy?: BarNumberPolicy;
};

const FORBIDDEN_PERSIST_KEYS = Object.freeze([
  "courtesyEvents",
  "derivedWrittenKeyEvents",
  "derivedBarNumberLabels",
  "systemFragmentIds",
  "svg",
  "dom",
  "vexflow",
  "pixelX",
  "pixelY",
  "playbackSchedule",
]);

/**
 * Normalize legacy + optional families without duplicating canonical IDs.
 * Idempotent: running twice yields equal JSON.
 */
export function normalizeScoreEventPersistence(
  input: ScoreEventPersistenceBundle & {
    defaults?: {
      tempo: number;
      key: string;
      timeSignature: string;
      tempoText?: string;
    };
  }
): ScoreEventPersistenceBundle {
  const defaults = input.defaults ?? {
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
  };
  const migrated = ensureScoreEventsMigrated(input.scoreEvents, defaults);
  const deduped = dedupeById(migrated);
  return {
    scoreEvents: cloneScoreEvents(deduped),
    ...(input.barNumberPolicy
      ? { barNumberPolicy: { ...input.barNumberPolicy } }
      : {}),
  };
}

export function isScoreEventMigrationIdempotent(
  input: ScoreEventPersistenceBundle
): boolean {
  const once = normalizeScoreEventPersistence(input);
  const twice = normalizeScoreEventPersistence(once);
  return JSON.stringify(once) === JSON.stringify(twice);
}

export function assertNoForbiddenPersistedScoreEventArtifacts(
  serialized: string
): boolean {
  const lower = serialized.toLowerCase();
  for (const key of FORBIDDEN_PERSIST_KEYS) {
    if (lower.includes(`"${key.toLowerCase()}"`)) return false;
  }
  return true;
}

function dedupeById(state: ScoreEventsState): ScoreEventsState {
  const dedupe = <T extends { id: string }>(events: T[]): T[] => {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const e of events) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.push(e);
    }
    return out;
  };
  return {
    tempoEvents: dedupe(state.tempoEvents),
    keySignatureEvents: dedupe(state.keySignatureEvents),
    timeSignatureEvents: dedupe(state.timeSignatureEvents),
    clefEvents: dedupe(state.clefEvents),
    rehearsalMarkEvents: dedupe(state.rehearsalMarkEvents),
    tempoTransitionEvents: state.tempoTransitionEvents
      ? dedupe(state.tempoTransitionEvents)
      : state.tempoTransitionEvents,
    navigationMarkEvents: state.navigationMarkEvents
      ? dedupe(state.navigationMarkEvents)
      : state.navigationMarkEvents,
    annotationEvents: state.annotationEvents
      ? dedupe(state.annotationEvents)
      : state.annotationEvents,
    staffMeterContextEvents: state.staffMeterContextEvents
      ? dedupe(state.staffMeterContextEvents)
      : state.staffMeterContextEvents,
  };
}
