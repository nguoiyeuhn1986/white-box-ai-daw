import type {
  ClefEvent,
  KeySignatureEvent,
  KeySignatureMode,
  RehearsalMarkEvent,
  ScoreEventsState,
  ScorePosition,
  TempoEvent,
  TimeSignatureEvent,
} from "@/types/scoreEvents";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";

export function measureIdFromIndex(measure: number): string {
  return `m${measure}`;
}

export function measureIndexFromId(measureId: string): number {
  const match = measureId.match(/^m(\d+)$/);
  return match ? Number(match[1]) : 0;
}

export function scorePosition(measure: number, beat = 0): ScorePosition {
  return { measureId: measureIdFromIndex(measure), beat };
}

export function compareScorePositions(a: ScorePosition, b: ScorePosition): number {
  const ma = measureIndexFromId(a.measureId);
  const mb = measureIndexFromId(b.measureId);
  if (ma !== mb) return ma - mb;
  return a.beat - b.beat;
}

export function isPositionBeforeOrAt(
  position: ScorePosition,
  measure: number,
  beat = 0
): boolean {
  const pm = measureIndexFromId(position.measureId);
  if (pm < measure) return true;
  if (pm > measure) return false;
  return position.beat <= beat + 1e-6;
}

function sortByPosition<T extends { position: ScorePosition }>(events: T[]): T[] {
  return [...events].sort((a, b) => compareScorePositions(a.position, b.position));
}

export function parseTimeSignatureParts(
  signature: string
): { numerator: number; denominator: number } {
  const [rawNum, rawDen] = signature.split("/");
  const numerator = Number(rawNum) || 4;
  const denominator = Number(rawDen) || 4;
  return { numerator, denominator };
}

export function formatTimeSignatureParts(numerator: number, denominator: number): string {
  return `${numerator}/${denominator}`;
}

export function keyModeFromStoreKey(key: string): KeySignatureMode {
  if (key.endsWith("m")) return "minor";
  return "major";
}

export function createEventId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function migrateDefaultsToScoreEvents(input: {
  tempo: number;
  key: string;
  timeSignature: string;
  tempoText?: string;
}): ScoreEventsState {
  const position = scorePosition(0, 0);
  const { numerator, denominator } = parseTimeSignatureParts(input.timeSignature);
  return {
    tempoEvents: [
      {
        id: "tempo-init",
        position,
        bpm: input.tempo,
        text: input.tempoText,
      },
    ],
    keySignatureEvents: [
      {
        id: "key-init",
        position,
        key: input.key,
        mode: keyModeFromStoreKey(input.key),
      },
    ],
    timeSignatureEvents: [
      {
        id: "meter-init",
        position,
        numerator,
        denominator,
      },
    ],
    clefEvents: [
      {
        id: "clef-init",
        position,
        clef: "treble",
      },
    ],
    rehearsalMarkEvents: [],
  };
}

export function hasScoreEvents(state: ScoreEventsState | undefined): boolean {
  if (!state) return false;
  return (
    state.tempoEvents.length > 0 ||
    state.keySignatureEvents.length > 0 ||
    state.timeSignatureEvents.length > 0 ||
    state.clefEvents.length > 0 ||
    state.rehearsalMarkEvents.length > 0
  );
}

export function ensureScoreEventsMigrated(
  events: ScoreEventsState | undefined,
  defaults: { tempo: number; key: string; timeSignature: string; tempoText?: string }
): ScoreEventsState {
  if (events && hasScoreEvents(events)) {
    return {
      tempoEvents: sortByPosition(events.tempoEvents),
      keySignatureEvents: sortByPosition(events.keySignatureEvents),
      timeSignatureEvents: sortByPosition(events.timeSignatureEvents),
      clefEvents: sortByPosition(events.clefEvents),
      rehearsalMarkEvents: sortByPosition(events.rehearsalMarkEvents),
      tempoTransitionEvents: events.tempoTransitionEvents
        ? [...events.tempoTransitionEvents].sort((a, b) => {
            const byStart = compareScorePositions(a.start, b.start);
            if (byStart !== 0) return byStart;
            return compareScorePositions(a.end, b.end);
          })
        : events.tempoTransitionEvents,
      navigationMarkEvents: events.navigationMarkEvents
        ? sortByPosition(events.navigationMarkEvents)
        : events.navigationMarkEvents,
      annotationEvents: events.annotationEvents
        ? sortByPosition(events.annotationEvents)
        : events.annotationEvents,
      staffMeterContextEvents: events.staffMeterContextEvents
        ? sortByPosition(events.staffMeterContextEvents)
        : events.staffMeterContextEvents,
    };
  }
  return migrateDefaultsToScoreEvents(defaults);
}

function effectiveEventAt<T extends { position: ScorePosition }>(
  events: T[],
  measure: number,
  beat = 0
): T | null {
  const sorted = sortByPosition(events);
  let best: T | null = null;
  for (const event of sorted) {
    if (isPositionBeforeOrAt(event.position, measure, beat)) {
      best = event;
    } else {
      break;
    }
  }
  return best;
}

export function getEffectiveTempoAt(
  events: ScoreEventsState,
  measure: number,
  beat = 0,
  fallbackBpm = 120
): TempoEvent {
  // Prefer last tempo mark that carries a numeric BPM (text-only does not invent BPM).
  const sorted = [...events.tempoEvents].sort((a, b) =>
    compareScorePositions(a.position, b.position)
  );
  let best: TempoEvent | null = null;
  for (const event of sorted) {
    if (!isPositionBeforeOrAt(event.position, measure, beat)) break;
    if (typeof event.bpm === "number" && Number.isFinite(event.bpm)) {
      best = event;
    }
  }
  return (
    best ?? {
      id: "tempo-fallback",
      position: scorePosition(measure, beat),
      bpm: fallbackBpm,
    }
  );
}

export function getEffectiveKeyAt(
  events: ScoreEventsState,
  measure: number,
  beat = 0,
  fallbackKey = "C"
): KeySignatureEvent {
  return (
    effectiveEventAt(events.keySignatureEvents, measure, beat) ?? {
      id: "key-fallback",
      position: scorePosition(measure, beat),
      key: fallbackKey,
      mode: keyModeFromStoreKey(fallbackKey),
    }
  );
}

export function getEffectiveTimeSignatureAt(
  events: ScoreEventsState,
  measure: number,
  beat = 0,
  fallback = "4/4"
): TimeSignatureEvent {
  const { numerator, denominator } = parseTimeSignatureParts(fallback);
  return (
    effectiveEventAt(events.timeSignatureEvents, measure, beat) ?? {
      id: "meter-fallback",
      position: scorePosition(measure, beat),
      numerator,
      denominator,
    }
  );
}

export function getEffectiveClefAt(
  events: ScoreEventsState,
  measure: number,
  beat = 0,
  fallbackClef = "treble",
  staffId?: string
): ClefEvent {
  const scoped = staffId
    ? events.clefEvents.filter(
        (e) => !e.staffId || String(e.staffId) === String(staffId)
      )
    : events.clefEvents;
  return (
    effectiveEventAt(scoped, measure, beat) ?? {
      id: "clef-fallback",
      position: scorePosition(measure, beat),
      clef: fallbackClef,
      ...(staffId ? { staffId } : {}),
    }
  );
}

export function getRehearsalMarkAt(
  events: ScoreEventsState,
  measure: number,
  beat = 0
): RehearsalMarkEvent | null {
  const sorted = sortByPosition(events.rehearsalMarkEvents);
  return (
    sorted.find(
      (event) =>
        measureIndexFromId(event.position.measureId) === measure &&
        Math.abs(event.position.beat - beat) < 1e-6
    ) ?? null
  );
}

export function findEventsStartingAtMeasure<T extends { position: ScorePosition }>(
  events: T[],
  measure: number
): T[] {
  return sortByPosition(events).filter(
    (event) =>
      measureIndexFromId(event.position.measureId) === measure &&
      Math.abs(event.position.beat) < 1e-6
  );
}

export function getEffectiveScoreValuesAt(
  events: ScoreEventsState,
  measure: number,
  beat = 0,
  fallbacks?: {
    tempo?: number;
    key?: string;
    timeSignature?: string;
    clef?: string;
  }
): import("@/types/scoreEvents").EffectiveScoreValues {
  return {
    tempo: getEffectiveTempoAt(events, measure, beat, fallbacks?.tempo ?? 120),
    keySignature: getEffectiveKeyAt(events, measure, beat, fallbacks?.key ?? "C"),
    timeSignature: getEffectiveTimeSignatureAt(
      events,
      measure,
      beat,
      fallbacks?.timeSignature ?? "4/4"
    ),
    clef: getEffectiveClefAt(events, measure, beat, fallbacks?.clef ?? "treble"),
    rehearsalMark: getRehearsalMarkAt(events, measure, beat),
  };
}

export function scoreEventRangeBlocks<T extends { id: string; position: ScorePosition }>(
  events: T[],
  totalMeasures: number,
  labelFor: (event: T) => string,
  shortLabelFor: (event: T) => string,
  color: string,
  tooltipPrefix: string
): {
  id: string;
  label: string;
  shortLabel: string;
  startMeasure: number;
  endMeasure: number;
  color: string;
  tooltip: string;
}[] {
  const sorted = sortByPosition(events);
  return sorted.map((event, index) => {
    const start = measureIndexFromId(event.position.measureId);
    const next = sorted[index + 1];
    const end = next
      ? Math.max(start, measureIndexFromId(next.position.measureId) - 1)
      : totalMeasures - 1;
    return {
      id: event.id,
      label: labelFor(event),
      shortLabel: shortLabelFor(event),
      startMeasure: start,
      endMeasure: Math.max(start, end),
      color,
      tooltip: `${tooltipPrefix} · m${start + 1}: ${labelFor(event)}`,
    };
  });
}

export function legacyGlobalsFromScoreEvents(events: ScoreEventsState): {
  tempo: number;
  key: string;
  timeSignature: string;
  tempoText?: string;
} {
  const tempo = getEffectiveTempoAt(events, 0);
  const key = getEffectiveKeyAt(events, 0);
  const meter = getEffectiveTimeSignatureAt(events, 0);
  return {
    tempo: tempo.bpm ?? 120,
    key: key.key,
    timeSignature: formatTimeSignatureParts(meter.numerator, meter.denominator),
    tempoText: tempo.text,
  };
}

export function addTempoEvent(
  state: ScoreEventsState,
  measure: number,
  bpm: number,
  text?: string,
  beat = 0
): ScoreEventsState {
  return {
    ...state,
    tempoEvents: sortByPosition([
      ...state.tempoEvents,
      {
        id: createEventId("tempo"),
        position: scorePosition(measure, beat),
        bpm,
        text,
      },
    ]),
  };
}

export function addKeySignatureEvent(
  state: ScoreEventsState,
  measure: number,
  key: string,
  mode: KeySignatureMode = keyModeFromStoreKey(key),
  beat = 0
): ScoreEventsState {
  return {
    ...state,
    keySignatureEvents: sortByPosition([
      ...state.keySignatureEvents,
      {
        id: createEventId("key"),
        position: scorePosition(measure, beat),
        key,
        mode,
      },
    ]),
  };
}

export function addTimeSignatureEvent(
  state: ScoreEventsState,
  measure: number,
  numerator: number,
  denominator: number,
  beat = 0
): ScoreEventsState {
  return {
    ...state,
    timeSignatureEvents: sortByPosition([
      ...state.timeSignatureEvents,
      {
        id: createEventId("meter"),
        position: scorePosition(measure, beat),
        numerator,
        denominator,
      },
    ]),
  };
}

export function addClefEvent(
  state: ScoreEventsState,
  measure: number,
  clef: string,
  beat = 0
): ScoreEventsState {
  return {
    ...state,
    clefEvents: sortByPosition([
      ...state.clefEvents,
      {
        id: createEventId("clef"),
        position: scorePosition(measure, beat),
        clef,
      },
    ]),
  };
}

export function addRehearsalMarkEvent(
  state: ScoreEventsState,
  measure: number,
  label: string,
  beat = 0
): ScoreEventsState {
  return {
    ...state,
    rehearsalMarkEvents: sortByPosition([
      ...state.rehearsalMarkEvents,
      {
        id: createEventId("rehearsal"),
        position: scorePosition(measure, beat),
        label,
      },
    ]),
  };
}

export function updateScoreEventById<T extends { id: string }>(
  events: T[],
  id: string,
  patch: Partial<T>
): T[] {
  return events.map((event) => (event.id === id ? { ...event, ...patch } : event));
}

export function deleteScoreEventById<T extends { id: string }>(
  events: T[],
  id: string
): T[] {
  return events.filter((event) => event.id !== id);
}

export function cloneScoreEvents(state: ScoreEventsState): ScoreEventsState {
  return {
    tempoEvents: state.tempoEvents.map((e) => ({ ...e, position: { ...e.position } })),
    keySignatureEvents: state.keySignatureEvents.map((e) => ({
      ...e,
      position: { ...e.position },
    })),
    timeSignatureEvents: state.timeSignatureEvents.map((e) => ({
      ...e,
      position: { ...e.position },
    })),
    clefEvents: state.clefEvents.map((e) => ({
      ...e,
      position: { ...e.position },
    })),
    rehearsalMarkEvents: state.rehearsalMarkEvents.map((e) => ({
      ...e,
      position: { ...e.position },
    })),
    tempoTransitionEvents: state.tempoTransitionEvents?.map((e) => ({
      ...e,
      start: { ...e.start },
      end: { ...e.end },
    })),
    navigationMarkEvents: state.navigationMarkEvents?.map((e) => ({
      ...e,
      position: { ...e.position },
    })),
    annotationEvents: state.annotationEvents?.map((e) => ({
      ...e,
      position: { ...e.position },
    })),
    staffMeterContextEvents: state.staffMeterContextEvents?.map((e) => ({
      ...e,
      position: { ...e.position },
      displayedMeter: { ...e.displayedMeter },
      beatGrouping: e.beatGrouping ? [...e.beatGrouping] : undefined,
    })),
  };
}

export function normalizeScoreEvents(
  events: ScoreEventsState | undefined
): ScoreEventsState {
  if (!events) return { ...EMPTY_SCORE_EVENTS };
  return cloneScoreEvents(events);
}
