/**
 * Phase 3I.1 — Pure effective musical-context resolution at a Rational position.
 */

import type {
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import { resolveDisplayInstrumentAt } from "@/lib/instrumentTopology/resolveDisplayInstrument";
import type { InstrumentDefinition } from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import {
  compareScoreEventAnchors,
  eventAnchorFromScoreEvent,
  sortScoreEventsDeterministically,
} from "./anchors";
import type {
  ActiveInstrumentContext,
  EffectiveClef,
  EffectiveKey,
  EffectiveMeter,
  EffectiveTempo,
  EffectiveTonality,
} from "./types";

export type ResolveContextInput = {
  events: readonly ScoreEvent[];
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
  staffId?: StaffId;
};

function lastEventAtOrBefore<T extends ScoreEvent>(
  events: readonly T[],
  measureId: MeasureId,
  position: Rational,
  measureOrder?: ReadonlyMap<string, number>
): T | null {
  const query = { measureId, position };
  let active: T | null = null;
  for (const event of sortScoreEventsDeterministically(
    events,
    measureOrder
  ) as T[]) {
    if (
      compareScoreEventAnchors(
        eventAnchorFromScoreEvent(event),
        query,
        measureOrder
      ) <= 0
    ) {
      active = event;
    } else {
      break;
    }
  }
  return active;
}

export type ResolveResult<T> = {
  ok: boolean;
  value: T | null;
  diagnostics: readonly ScoreEventDiagnostic[];
};

function unresolved<T>(message: string): ResolveResult<T> {
  return Object.freeze({
    ok: false,
    value: null,
    diagnostics: Object.freeze([
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_EFFECTIVE_CONTEXT_UNRESOLVED,
        "error",
        message
      ),
    ]),
  });
}

export function resolveEffectiveMeterAt(
  input: ResolveContextInput
): ResolveResult<EffectiveMeter> {
  const meters = input.events.filter(
    (e): e is Extract<ScoreEvent, { type: "timeSignature" }> =>
      e.type === "timeSignature"
  );
  const active = lastEventAtOrBefore(
    meters,
    input.measureId,
    input.position,
    input.measureOrder
  );
  if (!active) {
    return unresolved("No effective meter at position");
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      numerator: active.payload.numerator,
      denominator: active.payload.denominator,
      eventId: active.id,
    }),
    diagnostics: Object.freeze([]),
  });
}

export function resolveEffectiveKeyAt(
  input: ResolveContextInput
): ResolveResult<EffectiveKey> {
  const keys = input.events.filter(
    (e): e is Extract<ScoreEvent, { type: "keySignature" }> =>
      e.type === "keySignature"
  );
  const active = lastEventAtOrBefore(
    keys,
    input.measureId,
    input.position,
    input.measureOrder
  );
  if (!active) {
    return unresolved("No effective key at position");
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      key: active.payload.key,
      fifths: active.payload.fifths,
      mode: active.payload.mode,
      eventId: active.id,
    }),
    diagnostics: Object.freeze([]),
  });
}

/** Tonality is derived from key-signature events (key + mode). */
export function resolveEffectiveTonalityAt(
  input: ResolveContextInput
): ResolveResult<EffectiveTonality> {
  return resolveEffectiveKeyAt(input);
}

export function resolveEffectiveTempoAt(
  input: ResolveContextInput
): ResolveResult<EffectiveTempo> {
  const tempos = input.events.filter(
    (e): e is Extract<ScoreEvent, { type: "tempo" }> => e.type === "tempo"
  );
  const sorted = sortScoreEventsDeterministically(
    tempos,
    input.measureOrder
  ) as Extract<ScoreEvent, { type: "tempo" }>[];
  const query = { measureId: input.measureId, position: input.position };
  let lastAny: Extract<ScoreEvent, { type: "tempo" }> | null = null;
  let lastBpm: Extract<ScoreEvent, { type: "tempo" }> | null = null;
  for (const event of sorted) {
    if (
      compareScoreEventAnchors(
        eventAnchorFromScoreEvent(event),
        query,
        input.measureOrder
      ) <= 0
    ) {
      lastAny = event;
      if (
        typeof event.payload.bpm === "number" &&
        Number.isFinite(event.payload.bpm)
      ) {
        lastBpm = event;
      }
    } else {
      break;
    }
  }
  if (!lastAny && !lastBpm) {
    return unresolved("No effective tempo at position");
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      bpm: lastBpm?.payload.bpm ?? null,
      text: lastAny?.payload.text,
      eventId: lastAny?.id ?? lastBpm?.id ?? null,
      beatUnit: lastAny?.payload.beatUnit ?? lastBpm?.payload.beatUnit,
      dotted: lastAny?.payload.dotted ?? lastBpm?.payload.dotted,
    }),
    diagnostics: Object.freeze([]),
  });
}

export function resolveEffectiveClefAt(
  input: ResolveContextInput & { staffId: StaffId }
): ResolveResult<EffectiveClef> {
  const clefs = input.events.filter(
    (e): e is Extract<ScoreEvent, { type: "clef" }> =>
      e.type === "clef" && String(e.staffId) === String(input.staffId)
  );
  const active = lastEventAtOrBefore(
    clefs,
    input.measureId,
    input.position,
    input.measureOrder
  );
  if (!active) {
    return unresolved(
      `No effective clef for staff "${String(input.staffId)}" at position`
    );
  }
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      clef: active.payload.clef,
      eventId: active.id,
      staffId: active.staffId,
    }),
    diagnostics: Object.freeze([]),
  });
}

/**
 * Active display instrument via Phase 3H instrument-change events.
 * Not a scoreEvents timeline entry — topology-owned.
 */
export function resolveActiveInstrumentAt(input: {
  instrument: InstrumentDefinition;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): ResolveResult<ActiveInstrumentContext> {
  const resolved = resolveDisplayInstrumentAt({
    instrument: input.instrument,
    changes: input.changes,
    measureId: input.measureId,
    position: input.position,
    measureOrder: input.measureOrder,
  });
  return Object.freeze({
    ok: true,
    value: Object.freeze({
      instrumentId: input.instrument.id,
      registryInstrumentId: String(resolved.registryInstrumentId),
      source: resolved.source,
      changeEventId: resolved.changeEventId,
    }),
    diagnostics: Object.freeze([]),
  });
}
