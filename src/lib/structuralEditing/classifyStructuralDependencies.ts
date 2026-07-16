/**
 * Phase 3F.7 — Classify notation metadata dependencies for structural edits.
 * Classification only — does not mutate state.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import type { MeasureId, NoteId } from "@/types/orchestralScore";

/** A — note-ID based relations / attachments. */
export type NoteIdDependencyKind =
  | "articulation"
  | "tie"
  | "slur"
  | "tuplet"
  | "beam"
  | "tremolo"
  | "arpeggio"
  | "glissando";

/** B — staff/time point anchors. */
export type PointAnchorDependencyKind = "dynamic" | "expressionText";

/** C — staff/time spans. */
export type SpanDependencyKind = "hairpin" | "pedal" | "ottava";

/** D — structural score events. */
export type StructuralEventDependencyKind =
  | "tempo"
  | "keySignature"
  | "timeSignature";

export type StructuralDependencyClass = "A" | "B" | "C" | "D";

export type ClassifiedStructuralDependency = {
  class: StructuralDependencyClass;
  kind: string;
  entityId: string;
  noteIds?: readonly NoteId[];
  measureIds?: readonly MeasureId[];
};

export type StructuralDependencyInventory = {
  noteIdBased: readonly ClassifiedStructuralDependency[];
  pointAnchors: readonly ClassifiedStructuralDependency[];
  spans: readonly ClassifiedStructuralDependency[];
  structuralEvents: readonly ClassifiedStructuralDependency[];
};

function freezeDep(
  dep: ClassifiedStructuralDependency
): ClassifiedStructuralDependency {
  return Object.freeze({
    ...dep,
    ...(dep.noteIds ? { noteIds: Object.freeze([...dep.noteIds]) } : {}),
    ...(dep.measureIds
      ? { measureIds: Object.freeze([...dep.measureIds]) }
      : {}),
  });
}

/**
 * Inventory all notation metadata dependencies present in command-bus state.
 */
export function classifyStructuralDependencies(
  state: Readonly<
    Pick<
      CommandBusHistoryState,
      | "ties"
      | "slurs"
      | "tuplets"
      | "beamOverrides"
      | "expressiveMarks"
      | "performanceMarks"
      | "scoreEvents"
    >
  >
): StructuralDependencyInventory {
  const noteIdBased: ClassifiedStructuralDependency[] = [];
  const pointAnchors: ClassifiedStructuralDependency[] = [];
  const spans: ClassifiedStructuralDependency[] = [];
  const structuralEvents: ClassifiedStructuralDependency[] = [];

  const expressive = state.expressiveMarks ?? emptyExpressiveMarkState();
  const performance = state.performanceMarks ?? emptyPerformanceMarkState();
  const ties = state.ties ?? emptyTieRelationState();
  const slurs = state.slurs ?? emptySlurRelationState();
  const tuplets = state.tuplets ?? emptyTupletGroupState();
  const beams = state.beamOverrides ?? emptyBeamOverrideState();

  for (const [id, art] of Object.entries(expressive.articulations)) {
    const noteIds =
      art.target.type === "note"
        ? [art.target.noteId]
        : [...art.target.noteIds];
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "articulation",
        entityId: id,
        noteIds,
      })
    );
  }

  for (const [id, tie] of Object.entries(ties.ties)) {
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "tie",
        entityId: id,
        noteIds: [tie.fromNoteId, tie.toNoteId],
      })
    );
  }

  for (const [id, slur] of Object.entries(slurs.slurs)) {
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "slur",
        entityId: id,
        noteIds: [slur.startNoteId, slur.endNoteId],
      })
    );
  }

  for (const [id, group] of Object.entries(tuplets.tuplets ?? {})) {
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "tuplet",
        entityId: id,
        noteIds: [...group.noteIds],
      })
    );
  }

  for (const [id, beam] of Object.entries(beams.overrides)) {
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "beam",
        entityId: id,
        noteIds: [...beam.noteIds],
      })
    );
  }

  for (const [id, mark] of Object.entries(performance.tremolos ?? {})) {
    const noteIds: NoteId[] = [];
    if (mark.mark === "singleTremolo") {
      if (mark.target.type === "note") noteIds.push(mark.target.noteId);
      else noteIds.push(...mark.target.noteIds);
    } else {
      for (const target of [mark.firstTarget, mark.secondTarget]) {
        if (target.type === "note") noteIds.push(target.noteId);
        else noteIds.push(...target.noteIds);
      }
    }
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "tremolo",
        entityId: id,
        noteIds,
      })
    );
  }

  for (const [id, mark] of Object.entries(performance.arpeggios ?? {})) {
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "arpeggio",
        entityId: id,
        noteIds: [...mark.targetNoteIds],
      })
    );
  }

  for (const [id, mark] of Object.entries(performance.glissandos ?? {})) {
    noteIdBased.push(
      freezeDep({
        class: "A",
        kind: "glissando",
        entityId: id,
        noteIds: [mark.fromNoteId, mark.toNoteId],
      })
    );
  }

  for (const [id, mark] of Object.entries(expressive.dynamics)) {
    pointAnchors.push(
      freezeDep({
        class: "B",
        kind: "dynamic",
        entityId: id,
        measureIds: [mark.anchor.measureId],
      })
    );
  }

  for (const [id, mark] of Object.entries(expressive.expressionTexts)) {
    pointAnchors.push(
      freezeDep({
        class: "B",
        kind: "expressionText",
        entityId: id,
        measureIds: [mark.anchor.measureId],
      })
    );
  }

  for (const [id, span] of Object.entries(expressive.hairpins)) {
    spans.push(
      freezeDep({
        class: "C",
        kind: "hairpin",
        entityId: id,
        measureIds: [span.start.measureId, span.end.measureId],
      })
    );
  }

  for (const [id, span] of Object.entries(performance.pedals)) {
    const measureIds = [span.start.measureId, span.end.measureId];
    for (const a of span.changeAnchors ?? []) {
      measureIds.push(a.measureId);
    }
    spans.push(
      freezeDep({
        class: "C",
        kind: "pedal",
        entityId: id,
        measureIds,
      })
    );
  }

  for (const [id, span] of Object.entries(performance.ottavas)) {
    spans.push(
      freezeDep({
        class: "C",
        kind: "ottava",
        entityId: id,
        measureIds: [span.start.measureId, span.end.measureId],
      })
    );
  }

  const events = state.scoreEvents;
  const pushEvents = (
    kind: StructuralEventDependencyKind,
    list: readonly { id: string; position: { measureId: string } }[]
  ) => {
    for (const event of list) {
      structuralEvents.push(
        freezeDep({
          class: "D",
          kind,
          entityId: event.id,
          measureIds: [event.position.measureId as MeasureId],
        })
      );
    }
  };
  pushEvents("tempo", events.tempoEvents);
  pushEvents("keySignature", events.keySignatureEvents);
  pushEvents("timeSignature", events.timeSignatureEvents);

  return Object.freeze({
    noteIdBased: Object.freeze(noteIdBased),
    pointAnchors: Object.freeze(pointAnchors),
    spans: Object.freeze(spans),
    structuralEvents: Object.freeze(structuralEvents),
  });
}
