/**
 * Phase 2F.3G / 2F.4G / 2F.5C–G / 2F.6G — Engraving metadata maps for Full Score
 * system content hashing. Voice, cross-staff placement, explicit beams,
 * notation relations, expressive marks, and performance marks must invalidate
 * affected systems even when pitch/time/duration are unchanged.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyTieRelationState } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { pitchedEventTargetNoteIds } from "@/types/performanceMarks";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

export type SystemEngravingMetaMaps = {
  voiceIdByNoteId: Readonly<Record<string, string>>;
  displayStaffIdByNoteId: Readonly<Record<string, string>>;
  beamGroupIdByNoteId: Readonly<Record<string, string>>;
  /** Stem policy / beam stem direction that can change engraved geometry. */
  stemPolicyByNoteId: Readonly<Record<string, string>>;
  /** Phase 2F.4G — tie membership + placement (geometry-affecting). */
  tieIdByNoteId: Readonly<Record<string, string>>;
  /** Phase 2F.4G — slur membership + placement. */
  slurIdByNoteId: Readonly<Record<string, string>>;
  /** Phase 2F.4G — tuplet membership + ratio/display. */
  tupletIdByNoteId: Readonly<Record<string, string>>;
  /** Phase 2F.4G — same-staff beam override membership + mode. */
  beamOverrideIdByNoteId: Readonly<Record<string, string>>;
  /**
   * Phase 2F.5G — note-bound articulations (kind+placement+id stack).
   * Value: sorted `kind:placement:id` joined by `;`.
   */
  articulationStampByNoteId: Readonly<Record<string, string>>;
  /**
   * Phase 2F.5C — staff-positioned dynamics (not note-bound).
   * Fingerprints: staffId|measureId|pos|kind|placement|id
   */
  dynamicMarkStamps: readonly string[];
  /**
   * Phase 2F.5D/G — explicit hairpins (not note-bound).
   * Fingerprints:
   * staffId|startMeasure|startPos|endMeasure|endPos|kind|placement|id|startOrder|endOrder
   */
  hairpinMarkStamps: readonly string[];
  /**
   * Phase 2F.5E — expression / technique text (not note-bound).
   * Fingerprints: staffId|measureId|pos|category|style|placement|text|id
   */
  expressionTextStamps: readonly string[];
  /**
   * Phase 2F.6G — explicit pedal spans (not note-bound).
   * staffId|startMeasure|startPos|endMeasure|endPos|kind|style|id|startOrder|endOrder
   */
  pedalMarkStamps: readonly string[];
  /**
   * Phase 2F.6G — explicit ottava spans (not note-bound).
   * staffId|startMeasure|startPos|endMeasure|endPos|kind|placement|id|startOrder|endOrder
   */
  ottavaMarkStamps: readonly string[];
  /**
   * Phase 2F.6G — note-bound tremolo stack (sorted kind:strokes:id joined by `;`).
   */
  tremoloStampByNoteId: Readonly<Record<string, string>>;
  /**
   * Phase 2F.6G — note-bound arpeggio stack (sorted direction:style:spans:id joined by `;`).
   */
  arpeggioStampByNoteId: Readonly<Record<string, string>>;
  /**
   * Phase 2F.6G — glissando endpoint stamps (from|to:kind:lineStyle:text:id).
   */
  glissandoStampByNoteId: Readonly<Record<string, string>>;
};

export function emptySystemEngravingMetaMaps(): SystemEngravingMetaMaps {
  return {
    voiceIdByNoteId: {},
    displayStaffIdByNoteId: {},
    beamGroupIdByNoteId: {},
    stemPolicyByNoteId: {},
    tieIdByNoteId: {},
    slurIdByNoteId: {},
    tupletIdByNoteId: {},
    beamOverrideIdByNoteId: {},
    articulationStampByNoteId: {},
    dynamicMarkStamps: [],
    hairpinMarkStamps: [],
    expressionTextStamps: [],
    pedalMarkStamps: [],
    ottavaMarkStamps: [],
    tremoloStampByNoteId: {},
    arpeggioStampByNoteId: {},
    glissandoStampByNoteId: {},
  };
}

/**
 * Project document voice / placement / beam / relation / dynamic state into
 * maps for system content hashing. Safe for null/legacy documents.
 */
export function buildSystemEngravingMetaMaps(
  document:
    | (Pick<
        OrchestralScoreDocument,
        | "voiceRouting"
        | "crossStaffPlacements"
        | "crossStaffBeams"
        | "ties"
        | "slurs"
        | "tuplets"
        | "beamOverrides"
        | "expressiveMarks"
        | "performanceMarks"
      > & {
        /** Optional — when present, hairpin stamps include measure-order span. */
        timeline?: OrchestralScoreDocument["timeline"] | null;
      })
    | null
    | undefined
): SystemEngravingMetaMaps {
  if (!document) return emptySystemEngravingMetaMaps();

  const voiceRouting = document.voiceRouting ?? emptyVoiceRoutingState();
  const placements =
    document.crossStaffPlacements ?? emptyCrossStaffPlacementState();
  const beams = document.crossStaffBeams ?? emptyCrossStaffBeamState();
  const ties = document.ties ?? emptyTieRelationState();
  const slurs = document.slurs ?? emptySlurRelationState();
  const tuplets = document.tuplets ?? emptyTupletGroupState();
  const beamOverrides = document.beamOverrides ?? emptyBeamOverrideState();
  const expressiveMarks =
    document.expressiveMarks ?? emptyExpressiveMarkState();
  const performanceMarks =
    document.performanceMarks ?? emptyPerformanceMarkState();
  const measureOrderById = new Map<string, number>();
  for (const measure of document.timeline?.measures ?? []) {
    measureOrderById.set(String(measure.id), measure.order);
  }

  const voiceIdByNoteId: Record<string, string> = {};
  for (const [noteId, assignment] of Object.entries(voiceRouting.assignments)) {
    voiceIdByNoteId[noteId] = String(assignment.voiceId);
  }

  const displayStaffIdByNoteId: Record<string, string> = {};
  for (const [noteId, placement] of Object.entries(placements.placements)) {
    displayStaffIdByNoteId[noteId] = String(placement.displayStaffId);
  }

  const beamGroupIdByNoteId: Record<string, string> = {};
  const stemPolicyByNoteId: Record<string, string> = {};
  for (const group of Object.values(beams.groups)) {
    const groupId = String(group.id);
    const stem = group.stemDirection;
    for (const noteId of group.noteIds) {
      const id = String(noteId);
      beamGroupIdByNoteId[id] = groupId;
      stemPolicyByNoteId[id] = stem;
    }
  }

  const tieIdByNoteId: Record<string, string> = {};
  for (const tie of Object.values(ties.ties)) {
    const stamp = `${tie.id}:${tie.placement}`;
    tieIdByNoteId[String(tie.fromNoteId)] = stamp;
    tieIdByNoteId[String(tie.toNoteId)] = stamp;
  }

  const slurIdByNoteId: Record<string, string> = {};
  for (const slur of Object.values(slurs.slurs)) {
    const stamp = `${slur.id}:${slur.placement}`;
    slurIdByNoteId[String(slur.startNoteId)] = stamp;
    slurIdByNoteId[String(slur.endNoteId)] = stamp;
  }

  const tupletIdByNoteId: Record<string, string> = {};
  for (const tuplet of Object.values(tuplets.tuplets)) {
    const stamp = `${tuplet.id}:${tuplet.actualNotes}:${tuplet.normalNotes}:${tuplet.bracket}:${tuplet.numberDisplay}`;
    for (const noteId of tuplet.noteIds) {
      tupletIdByNoteId[String(noteId)] = stamp;
    }
  }

  const beamOverrideIdByNoteId: Record<string, string> = {};
  for (const override of Object.values(beamOverrides.overrides)) {
    const stamp = `${override.id}:${override.mode}`;
    for (const noteId of override.noteIds) {
      beamOverrideIdByNoteId[String(noteId)] = stamp;
    }
  }

  const articulationBuckets: Record<string, string[]> = {};
  for (const mark of Object.values(expressiveMarks.articulations)) {
    const piece = `${mark.kind}:${mark.placement}:${mark.id}`;
    const noteIds =
      mark.target.type === "note"
        ? [String(mark.target.noteId)]
        : mark.target.noteIds.map(String);
    for (const noteId of noteIds) {
      (articulationBuckets[noteId] ??= []).push(piece);
    }
  }
  const articulationStampByNoteId: Record<string, string> = {};
  for (const [noteId, pieces] of Object.entries(articulationBuckets)) {
    articulationStampByNoteId[noteId] = [...pieces].sort().join(";");
  }

  const dynamicMarkStamps: string[] = [];
  for (const mark of Object.values(expressiveMarks.dynamics)) {
    const pos = normalizeRational(mark.anchor.position);
    dynamicMarkStamps.push(
      [
        String(mark.anchor.staffId),
        String(mark.anchor.measureId),
        `${pos.numerator}/${pos.denominator}`,
        mark.kind,
        mark.placement,
        String(mark.id),
      ].join("|")
    );
  }
  dynamicMarkStamps.sort();

  const hairpinMarkStamps: string[] = [];
  for (const mark of Object.values(expressiveMarks.hairpins)) {
    const startPos = normalizeRational(mark.start.position);
    const endPos = normalizeRational(mark.end.position);
    const startOrder =
      measureOrderById.get(String(mark.start.measureId)) ?? -1;
    const endOrder = measureOrderById.get(String(mark.end.measureId)) ?? -1;
    hairpinMarkStamps.push(
      [
        String(mark.staffId),
        String(mark.start.measureId),
        `${startPos.numerator}/${startPos.denominator}`,
        String(mark.end.measureId),
        `${endPos.numerator}/${endPos.denominator}`,
        mark.kind,
        mark.placement,
        String(mark.id),
        String(startOrder),
        String(endOrder),
      ].join("|")
    );
  }
  hairpinMarkStamps.sort();

  const expressionTextStamps: string[] = [];
  for (const mark of Object.values(expressiveMarks.expressionTexts)) {
    const pos = normalizeRational(mark.anchor.position);
    expressionTextStamps.push(
      [
        String(mark.anchor.staffId),
        String(mark.anchor.measureId),
        `${pos.numerator}/${pos.denominator}`,
        mark.category,
        mark.textStyle,
        mark.placement,
        mark.text,
        String(mark.id),
      ].join("|")
    );
  }
  expressionTextStamps.sort();

  const pedalMarkStamps: string[] = [];
  for (const mark of Object.values(performanceMarks.pedals)) {
    const startPos = normalizeRational(mark.start.position);
    const endPos = normalizeRational(mark.end.position);
    const startOrder =
      measureOrderById.get(String(mark.start.measureId)) ?? -1;
    const endOrder = measureOrderById.get(String(mark.end.measureId)) ?? -1;
    pedalMarkStamps.push(
      [
        String(mark.staffId),
        String(mark.start.measureId),
        `${startPos.numerator}/${startPos.denominator}`,
        String(mark.end.measureId),
        `${endPos.numerator}/${endPos.denominator}`,
        mark.kind,
        mark.style,
        String(mark.id),
        String(startOrder),
        String(endOrder),
      ].join("|")
    );
  }
  pedalMarkStamps.sort();

  const ottavaMarkStamps: string[] = [];
  for (const mark of Object.values(performanceMarks.ottavas)) {
    const startPos = normalizeRational(mark.start.position);
    const endPos = normalizeRational(mark.end.position);
    const startOrder =
      measureOrderById.get(String(mark.start.measureId)) ?? -1;
    const endOrder = measureOrderById.get(String(mark.end.measureId)) ?? -1;
    ottavaMarkStamps.push(
      [
        String(mark.staffId),
        String(mark.start.measureId),
        `${startPos.numerator}/${startPos.denominator}`,
        String(mark.end.measureId),
        `${endPos.numerator}/${endPos.denominator}`,
        mark.kind,
        mark.placement,
        String(mark.id),
        String(startOrder),
        String(endOrder),
      ].join("|")
    );
  }
  ottavaMarkStamps.sort();

  const tremoloBuckets: Record<string, string[]> = {};
  for (const mark of Object.values(performanceMarks.tremolos)) {
    if (mark.mark === "singleTremolo") {
      const piece = `single:${mark.strokes}:${mark.id}`;
      for (const noteId of pitchedEventTargetNoteIds(mark.target)) {
        (tremoloBuckets[noteId] ??= []).push(piece);
      }
      continue;
    }
    const firstPiece = `between:first:${mark.strokes}:${mark.id}`;
    const secondPiece = `between:second:${mark.strokes}:${mark.id}`;
    for (const noteId of pitchedEventTargetNoteIds(mark.firstTarget)) {
      (tremoloBuckets[noteId] ??= []).push(firstPiece);
    }
    for (const noteId of pitchedEventTargetNoteIds(mark.secondTarget)) {
      (tremoloBuckets[noteId] ??= []).push(secondPiece);
    }
  }
  const tremoloStampByNoteId: Record<string, string> = {};
  for (const [noteId, pieces] of Object.entries(tremoloBuckets)) {
    tremoloStampByNoteId[noteId] = [...pieces].sort().join(";");
  }

  const arpeggioBuckets: Record<string, string[]> = {};
  for (const mark of Object.values(performanceMarks.arpeggios)) {
    const piece = `${mark.direction}:${mark.style}:${mark.spansStaves ? 1 : 0}:${mark.id}`;
    for (const noteId of mark.targetNoteIds) {
      (arpeggioBuckets[String(noteId)] ??= []).push(piece);
    }
  }
  const arpeggioStampByNoteId: Record<string, string> = {};
  for (const [noteId, pieces] of Object.entries(arpeggioBuckets)) {
    arpeggioStampByNoteId[noteId] = [...pieces].sort().join(";");
  }

  const glissandoStampByNoteId: Record<string, string> = {};
  for (const mark of Object.values(performanceMarks.glissandos)) {
    const stamp = `${mark.kind}:${mark.lineStyle}:${mark.text}:${mark.id}`;
    glissandoStampByNoteId[String(mark.fromNoteId)] = `from:${stamp}`;
    glissandoStampByNoteId[String(mark.toNoteId)] = `to:${stamp}`;
  }

  return {
    voiceIdByNoteId,
    displayStaffIdByNoteId,
    beamGroupIdByNoteId,
    stemPolicyByNoteId,
    tieIdByNoteId,
    slurIdByNoteId,
    tupletIdByNoteId,
    beamOverrideIdByNoteId,
    articulationStampByNoteId,
    dynamicMarkStamps,
    hairpinMarkStamps,
    expressionTextStamps,
    pedalMarkStamps,
    ottavaMarkStamps,
    tremoloStampByNoteId,
    arpeggioStampByNoteId,
    glissandoStampByNoteId,
  };
}

/**
 * Filter dynamic stamps that belong to a system's staves and measures.
 * Stamp format: staffId|measureId|pos|kind|placement|id
 */
export function filterDynamicStampsForSystem(
  stamps: readonly string[],
  staffIds: ReadonlySet<string>,
  measureIds: ReadonlySet<string>
): string[] {
  return stamps.filter((stamp) => {
    const [staffId, measureId] = stamp.split("|");
    return (
      staffId != null &&
      measureId != null &&
      staffIds.has(staffId) &&
      measureIds.has(measureId)
    );
  });
}

/**
 * Filter hairpin stamps that intersect a system's staves and measures.
 * Stamp format:
 * staffId|startMeasure|startPos|endMeasure|endPos|kind|placement|id|startOrder|endOrder
 *
 * When startOrder/endOrder are present, any system whose measure-order range
 * overlaps the hairpin span is invalidated (cross-system fragments).
 */
export function filterHairpinStampsForSystem(
  stamps: readonly string[],
  staffIds: ReadonlySet<string>,
  measureIds: ReadonlySet<string>,
  measureOrders?: ReadonlySet<number>
): string[] {
  return stamps.filter((stamp) => {
    const parts = stamp.split("|");
    const staffId = parts[0];
    const startMeasureId = parts[1];
    const endMeasureId = parts[3];
    if (!staffId || !staffIds.has(staffId)) return false;
    if (!startMeasureId || !endMeasureId) return false;

    const startOrder = parts[8] != null ? Number(parts[8]) : NaN;
    const endOrder = parts[9] != null ? Number(parts[9]) : NaN;
    if (
      measureOrders &&
      measureOrders.size > 0 &&
      Number.isFinite(startOrder) &&
      Number.isFinite(endOrder) &&
      startOrder >= 0 &&
      endOrder >= 0
    ) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const order of measureOrders) {
        if (order < lo) lo = order;
        if (order > hi) hi = order;
      }
      return startOrder <= hi && endOrder >= lo;
    }

    return measureIds.has(startMeasureId) || measureIds.has(endMeasureId);
  });
}

/**
 * Filter expression-text stamps for a system's staves and measures.
 * Stamp format: staffId|measureId|pos|category|style|placement|text|id
 */
export function filterExpressionTextStampsForSystem(
  stamps: readonly string[],
  staffIds: ReadonlySet<string>,
  measureIds: ReadonlySet<string>
): string[] {
  return stamps.filter((stamp) => {
    const [staffId, measureId] = stamp.split("|");
    return (
      staffId != null &&
      measureId != null &&
      staffIds.has(staffId) &&
      measureIds.has(measureId)
    );
  });
}

/**
 * Filter pedal stamps that intersect a system's staves and measures.
 * Stamp format:
 * staffId|startMeasure|startPos|endMeasure|endPos|kind|style|id|startOrder|endOrder
 */
export function filterPedalStampsForSystem(
  stamps: readonly string[],
  staffIds: ReadonlySet<string>,
  measureIds: ReadonlySet<string>,
  measureOrders?: ReadonlySet<number>
): string[] {
  return stamps.filter((stamp) => {
    const parts = stamp.split("|");
    const staffId = parts[0];
    const startMeasureId = parts[1];
    const endMeasureId = parts[3];
    if (!staffId || !staffIds.has(staffId)) return false;
    if (!startMeasureId || !endMeasureId) return false;

    const startOrder = parts[8] != null ? Number(parts[8]) : NaN;
    const endOrder = parts[9] != null ? Number(parts[9]) : NaN;
    if (
      measureOrders &&
      measureOrders.size > 0 &&
      Number.isFinite(startOrder) &&
      Number.isFinite(endOrder) &&
      startOrder >= 0 &&
      endOrder >= 0
    ) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const order of measureOrders) {
        if (order < lo) lo = order;
        if (order > hi) hi = order;
      }
      return startOrder <= hi && endOrder >= lo;
    }

    return measureIds.has(startMeasureId) || measureIds.has(endMeasureId);
  });
}

/**
 * Filter ottava stamps that intersect a system's staves and measures.
 * Stamp format:
 * staffId|startMeasure|startPos|endMeasure|endPos|kind|placement|id|startOrder|endOrder
 */
export function filterOttavaStampsForSystem(
  stamps: readonly string[],
  staffIds: ReadonlySet<string>,
  measureIds: ReadonlySet<string>,
  measureOrders?: ReadonlySet<number>
): string[] {
  return stamps.filter((stamp) => {
    const parts = stamp.split("|");
    const staffId = parts[0];
    const startMeasureId = parts[1];
    const endMeasureId = parts[3];
    if (!staffId || !staffIds.has(staffId)) return false;
    if (!startMeasureId || !endMeasureId) return false;

    const startOrder = parts[8] != null ? Number(parts[8]) : NaN;
    const endOrder = parts[9] != null ? Number(parts[9]) : NaN;
    if (
      measureOrders &&
      measureOrders.size > 0 &&
      Number.isFinite(startOrder) &&
      Number.isFinite(endOrder) &&
      startOrder >= 0 &&
      endOrder >= 0
    ) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const order of measureOrders) {
        if (order < lo) lo = order;
        if (order > hi) hi = order;
      }
      return startOrder <= hi && endOrder >= lo;
    }

    return measureIds.has(startMeasureId) || measureIds.has(endMeasureId);
  });
}
