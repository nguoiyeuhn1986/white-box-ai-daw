/**
 * Phase 3J.3 — Pure semantic staff emptiness (no glyphs / VexFlow / DOM).
 */

import type { Tracks, Note } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type { PerformanceMarkState } from "@/types/performanceMarks";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type {
  InstrumentId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import type { StaffVisibilityRange } from "./types";

export type StaffEmptinessStateSlices = {
  tracks?: Tracks;
  noteRouting?: NoteRoutingState;
  scoreEvents?: ScoreEventsState;
  expressiveMarks?: ExpressiveMarkState;
  performanceMarks?: PerformanceMarkState;
  /** Accepts NotationHistorySnapshot.scoreTopology without structural narrowing. */
  scoreTopology?: {
    instruments?: readonly { id: InstrumentId; family?: string }[];
    staves?: readonly {
      id: StaffId;
      instrumentId: InstrumentId;
      staffIndex?: number;
      role?: string;
    }[];
    divisiStructures?: readonly {
      instrumentId: InstrumentId;
      sourceStaffId: StaffId;
      divisionStaffIds: readonly StaffId[];
      start: { measureId: MeasureId };
      end?: { measureId: MeasureId };
      mode?: string;
    }[];
    instrumentChanges?: readonly unknown[];
  };
  timeline?: ScoreTimeline;
};

export type StaffSemanticEmptinessResult = {
  empty: boolean;
  reasons: string[];
};

function collectNotes(tracks: Tracks | undefined): Note[] {
  if (!tracks) return [];
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function measureOrderMap(
  timeline: ScoreTimeline | undefined
): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of timeline?.measures ?? []) {
    map.set(String(m.id), m.order);
  }
  return map;
}

function measureBeatBounds(
  timeline: ScoreTimeline | undefined
): Map<string, { start: number; end: number }> {
  const map = new Map<string, { start: number; end: number }>();
  const measures = [...(timeline?.measures ?? [])].sort(
    (a, b) => a.order - b.order
  );
  let cursor = 0;
  for (const m of measures) {
    const beats =
      m.timeSignature?.numerator && m.timeSignature.numerator > 0
        ? m.timeSignature.numerator
        : 4;
    map.set(String(m.id), { start: cursor, end: cursor + beats });
    cursor += beats;
  }
  return map;
}

function rangeOrders(
  range: StaffVisibilityRange | undefined,
  orders: Map<string, number>
): { min: number; max: number } | null {
  if (!range || range.type === "entireScore") return null;
  const start = orders.get(String(range.startMeasureId));
  const end = orders.get(String(range.endMeasureId));
  if (start === undefined || end === undefined) return null;
  return { min: Math.min(start, end), max: Math.max(start, end) };
}

function measureInRange(
  measureId: MeasureId | string | undefined,
  range: StaffVisibilityRange | undefined,
  orders: Map<string, number>
): boolean {
  if (!measureId) return !range || range.type === "entireScore";
  const bounds = rangeOrders(range, orders);
  if (!bounds) return true;
  const order = orders.get(String(measureId));
  if (order === undefined) return false;
  return order >= bounds.min && order <= bounds.max;
}

function noteInRange(
  note: Note,
  range: StaffVisibilityRange | undefined,
  beatBounds: Map<string, { start: number; end: number }>,
  orders: Map<string, number>
): boolean {
  const bounds = rangeOrders(range, orders);
  if (!bounds) return true;
  for (const [measureId, span] of beatBounds) {
    const order = orders.get(measureId);
    if (order === undefined) continue;
    if (order < bounds.min || order > bounds.max) continue;
    if (note.time >= span.start && note.time < span.end) return true;
  }
  return false;
}

/**
 * Semantic emptiness for a staff (+ instrument) over an optional measure range.
 * Never uses rendered glyph counts.
 */
export function resolveStaffSemanticEmptiness(input: {
  state: StaffEmptinessStateSlices;
  staffId: StaffId;
  instrumentId: InstrumentId;
  range?: StaffVisibilityRange;
  /** When true, rehearsal/system context marks the staff non-empty. */
  showWhenContextEventPresent?: boolean;
}): StaffSemanticEmptinessResult {
  const reasons: string[] = [];
  const staffKey = String(input.staffId);
  const instrumentKey = String(input.instrumentId);
  const orders = measureOrderMap(input.state.timeline);
  const beatBounds = measureBeatBounds(input.state.timeline);
  const routing = input.state.noteRouting?.assignments ?? {};

  for (const note of collectNotes(input.state.tracks)) {
    const assignment = routing[note.id];
    if (!assignment || String(assignment.staffId) !== staffKey) continue;
    if (!noteInRange(note, input.range, beatBounds, orders)) continue;
    if (
      note.velocity === 0 ||
      note.pitch === "rest" ||
      note.writtenDuration === undefined && note.duration <= 0
    ) {
      reasons.push("rest");
    } else {
      reasons.push("notes");
    }
  }

  const expressive = input.state.expressiveMarks;
  if (expressive) {
    for (const mark of Object.values(expressive.dynamics ?? {})) {
      if (String(mark.anchor.staffId) !== staffKey) continue;
      if (!measureInRange(mark.anchor.measureId, input.range, orders)) continue;
      reasons.push("dynamics");
    }
    for (const mark of Object.values(expressive.articulations ?? {})) {
      if (
        mark.instrumentId &&
        String(mark.instrumentId) !== instrumentKey
      ) {
        continue;
      }
      reasons.push("expression");
      break;
    }
    for (const mark of Object.values(expressive.expressionTexts ?? {})) {
      if (String(mark.anchor.staffId) !== staffKey) continue;
      if (!measureInRange(mark.anchor.measureId, input.range, orders)) continue;
      reasons.push("expression");
    }
    for (const mark of Object.values(expressive.hairpins ?? {})) {
      if (String(mark.start.staffId) !== staffKey) continue;
      if (!measureInRange(mark.start.measureId, input.range, orders)) continue;
      reasons.push("expression");
    }
  }

  const performance = input.state.performanceMarks;
  if (performance) {
    for (const mark of Object.values(performance.pedals ?? {})) {
      if (String(mark.instrumentId) !== instrumentKey) continue;
      reasons.push("performance");
      break;
    }
    for (const mark of Object.values(performance.ottavas ?? {})) {
      if (String(mark.staffId) !== staffKey) continue;
      reasons.push("performance");
      break;
    }
    for (const mark of Object.values(performance.tremolos ?? {})) {
      if (
        mark.instrumentId &&
        String(mark.instrumentId) !== instrumentKey
      ) {
        continue;
      }
      reasons.push("performance");
      break;
    }
    for (const mark of Object.values(performance.arpeggios ?? {})) {
      if (
        mark.instrumentId &&
        String(mark.instrumentId) !== instrumentKey
      ) {
        continue;
      }
      reasons.push("performance");
      break;
    }
    for (const mark of Object.values(performance.glissandos ?? {})) {
      if (
        mark.instrumentId &&
        String(mark.instrumentId) !== instrumentKey
      ) {
        continue;
      }
      reasons.push("performance");
      break;
    }
  }

  const events = input.state.scoreEvents;
  if (events) {
    for (const clef of events.clefEvents ?? []) {
      if (clef.staffId && String(clef.staffId) !== staffKey) continue;
      if (
        clef.instrumentId &&
        String(clef.instrumentId) !== instrumentKey
      ) {
        continue;
      }
      if (!clef.staffId && !clef.instrumentId) continue;
      if (!measureInRange(clef.position?.measureId, input.range, orders)) {
        continue;
      }
      reasons.push("clef");
    }
    for (const ann of events.annotationEvents ?? []) {
      if (ann.staffId && String(ann.staffId) !== staffKey) continue;
      if (
        ann.instrumentId &&
        String(ann.instrumentId) !== instrumentKey
      ) {
        continue;
      }
      if (!ann.staffId && !ann.instrumentId) continue;
      if (!measureInRange(ann.position?.measureId, input.range, orders)) {
        continue;
      }
      reasons.push("annotation");
    }
    for (const meter of events.staffMeterContextEvents ?? []) {
      if (String(meter.staffId) !== staffKey) continue;
      if (
        meter.instrumentId &&
        String(meter.instrumentId) !== instrumentKey
      ) {
        continue;
      }
      if (!measureInRange(meter.position?.measureId, input.range, orders)) {
        continue;
      }
      reasons.push("staffMeterContext");
    }
  }

  const topology = input.state.scoreTopology;
  for (const div of topology?.divisiStructures ?? []) {
    if (String(div.instrumentId) !== instrumentKey) continue;
    const staffIds = [div.sourceStaffId, ...div.divisionStaffIds].map(String);
    if (!staffIds.includes(staffKey)) continue;
    if (div.mode === "unis") continue;
    if (!measureInRange(div.start.measureId, input.range, orders)) continue;
    reasons.push("divisi");
  }

  for (const change of topology?.instrumentChanges ?? []) {
    const event = change as {
      instrumentId?: InstrumentId;
      targetInstrumentId?: InstrumentId;
      staffId?: StaffId;
      position?: { measureId: MeasureId };
      measureId?: MeasureId;
    };
    const changeInstrumentId =
      event.instrumentId ?? event.targetInstrumentId;
    if (
      !changeInstrumentId ||
      String(changeInstrumentId) !== instrumentKey
    ) {
      continue;
    }
    if (event.staffId && String(event.staffId) !== staffKey) continue;
    const mid = event.position?.measureId ?? event.measureId ?? undefined;
    if (!measureInRange(mid, input.range, orders)) continue;
    reasons.push("instrumentChange");
  }

  if (input.showWhenContextEventPresent && events) {
    for (const reh of events.rehearsalMarkEvents ?? []) {
      if (!measureInRange(reh.position?.measureId, input.range, orders)) {
        continue;
      }
      reasons.push("rehearsalContext");
      break;
    }
    for (const tempo of events.tempoEvents ?? []) {
      if (!measureInRange(tempo.position?.measureId, input.range, orders)) {
        continue;
      }
      reasons.push("systemContext");
      break;
    }
  }

  const unique = [...new Set(reasons)];
  return {
    empty: unique.length === 0,
    reasons: unique,
  };
}
