/**
 * Phase 3F.6 — Pre-flight analysis for contiguous measure-range deletion.
 * Pure classification — does not mutate state or mint IDs.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  legacyMeasureBeats,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import { measureIndexFromId } from "@/lib/scoreEvents";
import type { Note, Tracks } from "@/types/music";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import type { MeasureId, NoteId } from "@/types/orchestralScore";
import type { TimeSignature } from "@/types/scorePosition";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { MEASURE_RANGE_DIAGNOSTIC_CODES } from "./measureRangeDiagnostics";
import {
  resolveStructuralMeasureRange,
  type ResolvedStructuralMeasureRange,
} from "./measureRange";
import {
  snapshotMeasureTopology,
  validateMeasureTopology,
} from "./measureTopology";
import type { StructuralMeasureRange } from "./types";
import type { ClassifiedEntity } from "./analyzeMeasureDeletion";

export type MeasureRangeDeletionAnalysis = {
  range: ResolvedStructuralMeasureRange;
  startOrder: number;
  endOrder: number;
  removeCount: number;
  totalDurationBeats: number;
  measureCount: number;
  wouldEmptyScore: boolean;
  noteIdsInside: readonly NoteId[];
  relationsFullyInside: readonly ClassifiedEntity[];
  relationsCrossing: readonly ClassifiedEntity[];
  marksFullyInside: readonly ClassifiedEntity[];
  spansCrossing: readonly ClassifiedEntity[];
  structuralEventsInRange: readonly ClassifiedEntity[];
  hasCanonicalContent: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
};

function isCanonicalRest(note: Note): boolean {
  return (
    note.pitch === "rest" ||
    (note.writtenDuration === undefined && note.velocity === 0)
  );
}

function allNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function orderOfMeasure(
  measures: readonly MeasureDefinition[],
  measureId: MeasureId
): number | null {
  const found = measures.find((m) => String(m.id) === String(measureId));
  return found ? found.order : null;
}

function noteMeasureOrder(note: Note, measureBeats: number): number {
  return Math.max(0, Math.floor(note.time / measureBeats + 1e-9));
}

function classifyAgainstRange(
  startOrder: number,
  endOrder: number,
  rangeStart: number,
  rangeEnd: number
): "inside" | "crossing" | "outside" {
  const lo = Math.min(startOrder, endOrder);
  const hi = Math.max(startOrder, endOrder);
  const fullyInside = lo >= rangeStart && hi <= rangeEnd;
  if (fullyInside) return "inside";
  const overlaps = hi >= rangeStart && lo <= rangeEnd;
  if (overlaps) return "crossing";
  return "outside";
}

export function analyzeMeasureRangeDeletion(input: {
  state: Readonly<
    Pick<
      CommandBusHistoryState,
      | "tracks"
      | "timeline"
      | "scoreEvents"
      | "noteRouting"
      | "voiceRouting"
      | "ties"
      | "slurs"
      | "expressiveMarks"
      | "performanceMarks"
    >
  >;
  range: StructuralMeasureRange;
  measureBeats?: number;
  meterMap?: EffectiveMeterMap;
}): MeasureRangeDeletionAnalysis | { ok: false; diagnostics: readonly StructuralEditDiagnostic[] } {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const measureBeats = input.measureBeats ?? 4;
  const measures = input.state.timeline?.measures ?? [];
  const topology = snapshotMeasureTopology(
    measures.map((m) => ({
      measureId: m.id,
      order: m.order,
      implicit: m.implicit,
      timeSignature: m.timeSignature,
    }))
  );

  const topologyValidation = validateMeasureTopology(topology);
  diagnostics.push(...topologyValidation.diagnostics);
  if (!topologyValidation.ok) {
    return { ok: false, diagnostics };
  }

  const resolved = resolveStructuralMeasureRange(input.range, topology);
  diagnostics.push(...resolved.diagnostics);
  if (!resolved.ok || !resolved.range) {
    return { ok: false, diagnostics };
  }

  const range = resolved.range;
  const { startOrder, endOrder, count: removeCount } = range;
  const measureCount = topology.measures.length;
  const wouldEmptyScore = measureCount - removeCount < 1;

  if (wouldEmptyScore) {
    diagnostics.push(
      structuralDiagnostic(
        MEASURE_RANGE_DIAGNOSTIC_CODES.DELETE_RANGE_MIN_MEASURES,
        "error",
        "Deleting this range would leave fewer than one measure"
      )
    );
  }

  let totalDurationBeats = 0;
  for (const id of range.measureIds) {
    const entry = topology.measures.find((m) => String(m.measureId) === String(id));
    const ts: TimeSignature =
      input.meterMap?.get(id) ??
      entry?.timeSignature ?? { numerator: 4, denominator: 4 };
    totalDurationBeats += legacyMeasureBeats(ts);
  }

  const noteIdsInside: NoteId[] = [];
  for (const note of allNotes(input.state.tracks)) {
    const order = noteMeasureOrder(note, measureBeats);
    if (order < startOrder || order > endOrder) continue;
    if (isCanonicalRest(note)) continue;
    noteIdsInside.push(note.id as NoteId);
  }

  const noteOrderById = new Map<string, number>();
  for (const note of allNotes(input.state.tracks)) {
    noteOrderById.set(String(note.id), noteMeasureOrder(note, measureBeats));
  }

  const relationsFullyInside: ClassifiedEntity[] = [];
  const relationsCrossing: ClassifiedEntity[] = [];

  const ties = input.state.ties ?? emptyTieRelationState();
  for (const [id, tie] of Object.entries(ties.ties)) {
    const a = noteOrderById.get(String(tie.fromNoteId));
    const b = noteOrderById.get(String(tie.toNoteId));
    if (a === undefined || b === undefined) continue;
    const cls = classifyAgainstRange(a, b, startOrder, endOrder);
    const entity = { entityType: "tie", entityId: id, classification: cls };
    if (cls === "inside") relationsFullyInside.push(entity);
    else if (cls === "crossing") relationsCrossing.push(entity);
  }

  const slurs = input.state.slurs ?? emptySlurRelationState();
  for (const [id, slur] of Object.entries(slurs.slurs)) {
    const a = noteOrderById.get(String(slur.startNoteId));
    const b = noteOrderById.get(String(slur.endNoteId));
    if (a === undefined || b === undefined) continue;
    const cls = classifyAgainstRange(a, b, startOrder, endOrder);
    const entity = { entityType: "slur", entityId: id, classification: cls };
    if (cls === "inside") relationsFullyInside.push(entity);
    else if (cls === "crossing") relationsCrossing.push(entity);
  }

  const expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  const performance =
    input.state.performanceMarks ?? emptyPerformanceMarkState();

  const marksFullyInside: ClassifiedEntity[] = [];
  const spansCrossing: ClassifiedEntity[] = [];

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    const order = orderOfMeasure(measures, mark.anchor.measureId);
    if (order !== null && order >= startOrder && order <= endOrder) {
      marksFullyInside.push({
        entityType: "dynamic",
        entityId: id,
        classification: "inside",
      });
    }
  }
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    const order = orderOfMeasure(measures, mark.anchor.measureId);
    if (order !== null && order >= startOrder && order <= endOrder) {
      marksFullyInside.push({
        entityType: "expressionText",
        entityId: id,
        classification: "inside",
      });
    }
  }

  const classifyAnchoredSpan = (
    entityType: string,
    id: string,
    startId: MeasureId,
    endId: MeasureId
  ) => {
    const a = orderOfMeasure(measures, startId);
    const b = orderOfMeasure(measures, endId);
    if (a === null || b === null) return;
    const cls = classifyAgainstRange(a, b, startOrder, endOrder);
    const entity = { entityType, entityId: id, classification: cls };
    if (cls === "inside") marksFullyInside.push(entity);
    else if (cls === "crossing") spansCrossing.push(entity);
  };

  for (const [id, span] of Object.entries(expressive.hairpins)) {
    classifyAnchoredSpan("hairpin", id, span.start.measureId, span.end.measureId);
  }
  for (const [id, span] of Object.entries(performance.pedals)) {
    classifyAnchoredSpan("pedal", id, span.start.measureId, span.end.measureId);
  }
  for (const [id, span] of Object.entries(performance.ottavas)) {
    classifyAnchoredSpan("ottava", id, span.start.measureId, span.end.measureId);
  }

  const structuralEventsInRange: ClassifiedEntity[] = [];
  const events = input.state.scoreEvents;
  const pushEvents = (
    kind: string,
    list: readonly { id: string; position: { measureId: string } }[]
  ) => {
    for (const event of list) {
      const idx = measureIndexFromId(event.position.measureId);
      if (idx >= startOrder && idx <= endOrder) {
        structuralEventsInRange.push({
          entityType: kind,
          entityId: event.id,
          classification: "anchored",
        });
      }
    }
  };
  pushEvents("tempo", events.tempoEvents);
  pushEvents("keySignature", events.keySignatureEvents);
  pushEvents("timeSignature", events.timeSignatureEvents);
  pushEvents("clef", events.clefEvents);
  pushEvents("rehearsalMark", events.rehearsalMarkEvents);

  const hasCanonicalContent =
    noteIdsInside.length > 0 ||
    marksFullyInside.length > 0 ||
    relationsFullyInside.length > 0;

  return Object.freeze({
    range,
    startOrder,
    endOrder,
    removeCount,
    totalDurationBeats,
    measureCount,
    wouldEmptyScore,
    noteIdsInside: Object.freeze([...noteIdsInside]),
    relationsFullyInside: Object.freeze(
      relationsFullyInside.map((e) => Object.freeze({ ...e }))
    ),
    relationsCrossing: Object.freeze(
      relationsCrossing.map((e) => Object.freeze({ ...e }))
    ),
    marksFullyInside: Object.freeze(
      marksFullyInside.map((e) => Object.freeze({ ...e }))
    ),
    spansCrossing: Object.freeze(
      spansCrossing.map((e) => Object.freeze({ ...e }))
    ),
    structuralEventsInRange: Object.freeze(
      structuralEventsInRange.map((e) => Object.freeze({ ...e }))
    ),
    hasCanonicalContent,
    diagnostics: Object.freeze([...diagnostics]),
  });
}

/** Narrow helper for callers that need the failure shape. */
export function isMeasureRangeDeletionAnalysis(
  value: MeasureRangeDeletionAnalysis | { ok: false; diagnostics: readonly StructuralEditDiagnostic[] }
): value is MeasureRangeDeletionAnalysis {
  return !("ok" in value && value.ok === false);
}
