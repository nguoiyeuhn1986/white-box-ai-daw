/**
 * Phase 3F.3 — Pre-flight analysis for atomic measure deletion.
 * Pure classification only — does not mutate state or mint IDs.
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
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import {
  findTopologyMeasure,
  snapshotMeasureTopology,
  validateMeasureTopology,
  validateStructuralMeasureTarget,
} from "./measureTopology";

export type MeasureContentClass =
  | "inside"
  | "crossing"
  | "outside"
  | "anchored";

export type ClassifiedEntity = {
  entityType: string;
  entityId: string;
  classification: MeasureContentClass;
};

export type MeasureDeletionAnalysis = {
  measureId: MeasureId;
  deleteOrder: number;
  durationBeats: number;
  measureCount: number;
  isLastMeasure: boolean;
  noteIdsInside: readonly NoteId[];
  restNoteIdsIgnored: readonly NoteId[];
  routingNoteIds: readonly string[];
  voiceRoutingNoteIds: readonly string[];
  noteAttachedMarkIds: readonly string[];
  relationsFullyInside: readonly ClassifiedEntity[];
  relationsCrossing: readonly ClassifiedEntity[];
  marksFullyInside: readonly ClassifiedEntity[];
  spansCrossing: readonly ClassifiedEntity[];
  structuralEventsAtMeasure: readonly ClassifiedEntity[];
  selectionCaretRefs: readonly string[];
  systemTopologyImpact: true;
  hasCanonicalContent: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
};

export type AnalyzeMeasureDeletionInput = {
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
  measureId: MeasureId;
  measureBeats?: number;
  meterMap?: EffectiveMeterMap;
  /** Optional ephemeral selection/caret measure refs (UI; never mutated here). */
  selectionMeasureIds?: readonly MeasureId[];
  caretMeasureId?: MeasureId | null;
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

function noteMeasureOrder(
  note: Note,
  measureBeats: number
): number {
  return Math.max(0, Math.floor(note.time / measureBeats + 1e-9));
}

function classifySpanOrders(
  startOrder: number,
  endOrder: number,
  deleteOrder: number
): MeasureContentClass {
  const lo = Math.min(startOrder, endOrder);
  const hi = Math.max(startOrder, endOrder);
  if (lo === deleteOrder && hi === deleteOrder) return "inside";
  if (lo < deleteOrder && hi > deleteOrder) return "crossing";
  if (lo === deleteOrder || hi === deleteOrder) return "crossing";
  return "outside";
}

/**
 * Classify all content that would be affected by deleting one measure.
 */
export function analyzeMeasureDeletion(
  input: AnalyzeMeasureDeletionInput
): MeasureDeletionAnalysis {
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

  const targetValidation = validateStructuralMeasureTarget(
    { measureId: input.measureId },
    topology
  );
  if (!targetValidation.ok) {
    diagnostics.push(
      structuralDiagnostic(
        DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_NOT_FOUND,
        "error",
        `Measure "${input.measureId}" not found`,
        [String(input.measureId)]
      )
    );
  }

  const entry = findTopologyMeasure(topology, input.measureId);
  const deleteOrder = entry?.order ?? -1;
  const measureCount = topology.measures.length;
  const isLastMeasure = measureCount <= 1;

  if (isLastMeasure && entry) {
    diagnostics.push(
      structuralDiagnostic(
        DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_LAST_MEASURE,
        "error",
        "Cannot delete the last remaining measure"
      )
    );
  }

  let durationBeats = measureBeats;
  if (entry) {
    const ts: TimeSignature =
      input.meterMap?.get(input.measureId) ??
      entry.timeSignature ?? { numerator: 4, denominator: 4 };
    durationBeats = legacyMeasureBeats(ts);
  }

  const noteIdsInside: NoteId[] = [];
  const restNoteIdsIgnored: NoteId[] = [];
  for (const note of allNotes(input.state.tracks)) {
    if (noteMeasureOrder(note, measureBeats) !== deleteOrder) continue;
    if (isCanonicalRest(note)) {
      restNoteIdsIgnored.push(note.id as NoteId);
      continue;
    }
    noteIdsInside.push(note.id as NoteId);
  }

  const noteIdSet = new Set(noteIdsInside.map(String));
  const routingNoteIds: string[] = [];
  for (const id of Object.keys(input.state.noteRouting?.assignments ?? {})) {
    if (noteIdSet.has(id)) routingNoteIds.push(id);
  }
  const voiceRoutingNoteIds: string[] = [];
  for (const id of Object.keys(input.state.voiceRouting?.assignments ?? {})) {
    if (noteIdSet.has(id)) voiceRoutingNoteIds.push(id);
  }

  const expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  const performance =
    input.state.performanceMarks ?? emptyPerformanceMarkState();

  const noteAttachedMarkIds: string[] = [];
  for (const [id, art] of Object.entries(expressive.articulations)) {
    const targets =
      art.target.type === "note"
        ? [String(art.target.noteId)]
        : art.target.noteIds.map(String);
    if (targets.some((t) => noteIdSet.has(t))) {
      noteAttachedMarkIds.push(id);
    }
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
    const cls = classifySpanOrders(a, b, deleteOrder);
    const entity = {
      entityType: "tie",
      entityId: id,
      classification: cls,
    };
    if (cls === "inside") relationsFullyInside.push(entity);
    else if (cls === "crossing") relationsCrossing.push(entity);
  }

  const slurs = input.state.slurs ?? emptySlurRelationState();
  for (const [id, slur] of Object.entries(slurs.slurs)) {
    const a = noteOrderById.get(String(slur.startNoteId));
    const b = noteOrderById.get(String(slur.endNoteId));
    if (a === undefined || b === undefined) continue;
    const cls = classifySpanOrders(a, b, deleteOrder);
    const entity = {
      entityType: "slur",
      entityId: id,
      classification: cls,
    };
    if (cls === "inside") relationsFullyInside.push(entity);
    else if (cls === "crossing") relationsCrossing.push(entity);
  }

  const marksFullyInside: ClassifiedEntity[] = [];
  const spansCrossing: ClassifiedEntity[] = [];

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    const order = orderOfMeasure(measures, mark.anchor.measureId);
    if (order === deleteOrder) {
      marksFullyInside.push({
        entityType: "dynamic",
        entityId: id,
        classification: "inside",
      });
    }
  }
  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    const order = orderOfMeasure(measures, mark.anchor.measureId);
    if (order === deleteOrder) {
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
    const startOrder = orderOfMeasure(measures, startId);
    const endOrder = orderOfMeasure(measures, endId);
    if (startOrder === null || endOrder === null) return;
    const cls = classifySpanOrders(startOrder, endOrder, deleteOrder);
    const entity = { entityType, entityId: id, classification: cls };
    if (cls === "inside") marksFullyInside.push(entity);
    else if (cls === "crossing") spansCrossing.push(entity);
  };

  for (const [id, span] of Object.entries(expressive.hairpins)) {
    classifyAnchoredSpan(
      "hairpin",
      id,
      span.start.measureId,
      span.end.measureId
    );
  }
  for (const [id, span] of Object.entries(performance.pedals)) {
    classifyAnchoredSpan(
      "pedal",
      id,
      span.start.measureId,
      span.end.measureId
    );
  }
  for (const [id, span] of Object.entries(performance.ottavas)) {
    classifyAnchoredSpan(
      "ottava",
      id,
      span.start.measureId,
      span.end.measureId
    );
  }

  const structuralEventsAtMeasure: ClassifiedEntity[] = [];
  const events = input.state.scoreEvents;
  const pushEvents = (
    kind: string,
    list: readonly { id: string; position: { measureId: string } }[]
  ) => {
    for (const event of list) {
      if (measureIndexFromId(event.position.measureId) === deleteOrder) {
        structuralEventsAtMeasure.push({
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

  const selectionCaretRefs: string[] = [];
  for (const id of input.selectionMeasureIds ?? []) {
    if (String(id) === String(input.measureId)) {
      selectionCaretRefs.push(`selection:${id}`);
    }
  }
  if (
    input.caretMeasureId &&
    String(input.caretMeasureId) === String(input.measureId)
  ) {
    selectionCaretRefs.push(`caret:${input.caretMeasureId}`);
  }

  const hasCanonicalContent =
    noteIdsInside.length > 0 ||
    marksFullyInside.length > 0 ||
    relationsFullyInside.length > 0 ||
    noteAttachedMarkIds.length > 0;

  return Object.freeze({
    measureId: input.measureId,
    deleteOrder,
    durationBeats,
    measureCount,
    isLastMeasure,
    noteIdsInside: Object.freeze([...noteIdsInside]),
    restNoteIdsIgnored: Object.freeze([...restNoteIdsIgnored]),
    routingNoteIds: Object.freeze([...routingNoteIds]),
    voiceRoutingNoteIds: Object.freeze([...voiceRoutingNoteIds]),
    noteAttachedMarkIds: Object.freeze([...noteAttachedMarkIds]),
    relationsFullyInside: Object.freeze(relationsFullyInside.map((e) => Object.freeze({ ...e }))),
    relationsCrossing: Object.freeze(relationsCrossing.map((e) => Object.freeze({ ...e }))),
    marksFullyInside: Object.freeze(marksFullyInside.map((e) => Object.freeze({ ...e }))),
    spansCrossing: Object.freeze(spansCrossing.map((e) => Object.freeze({ ...e }))),
    structuralEventsAtMeasure: Object.freeze(
      structuralEventsAtMeasure.map((e) => Object.freeze({ ...e }))
    ),
    selectionCaretRefs: Object.freeze([...selectionCaretRefs]),
    systemTopologyImpact: true as const,
    hasCanonicalContent,
    diagnostics: Object.freeze([...diagnostics]),
  });
}
