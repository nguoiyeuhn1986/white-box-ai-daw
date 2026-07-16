/**
 * Phase 3E.6 — Collect supported clipboard metadata with dependency policy.
 *
 * Only copies metadata whose dependencies are fully contained and valid.
 * Incomplete intersections emit diagnostics; strictComplete rejects.
 */

import {
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import { fullScorePositionToBeatInMeasure } from "@/lib/fullScoreInput/durationPitch";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type { MeasureId, NoteId, StaffId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import {
  resolveClipboardMetadataPolicy,
  type ClipboardMetadataPolicy,
} from "./metadataPolicy";
import type {
  ClipboardExpressiveMarkFragment,
  ClipboardFragmentMetadata,
  ClipboardPerformanceMarkFragment,
  ClipboardRelationFragment,
  ClipboardRelativeAnchor,
  ClipboardStaffLane,
  ClipboardStaffTimeSpanFragment,
  ClipboardNoteRoutingFragment,
  ClipboardVoiceRoutingFragment,
} from "./types";

export type CollectFragmentMetadataInput = {
  state: Readonly<CommandBusHistoryState>;
  noteIdSet: ReadonlySet<string>;
  lanes: readonly ClipboardStaffLane[];
  originMeasureId: MeasureId;
  originMeasureOrder: number;
  originPosition: Rational;
  /** Exclusive end of fragment as absolute beat from score start (measureOrder*beats + beat). */
  fragmentEndAbsoluteBeat: number;
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  metadataPolicy?: ClipboardMetadataPolicy;
  includeSupportedMetadata?: boolean;
};

export type CollectFragmentMetadataResult = {
  ok: boolean;
  metadata: ClipboardFragmentMetadata;
  diagnostics: ClipboardDiagnostic[];
};

function emptyMetadata(): ClipboardFragmentMetadata {
  return {
    noteRouting: [],
    voiceRouting: [],
    relations: [],
    expressiveMarks: [],
    performanceMarks: [],
    staffTimeSpans: [],
  };
}

function targetNoteIds(
  target:
    | { type: "note"; noteId: NoteId }
    | { type: "chord"; noteIds: readonly NoteId[] }
): string[] {
  return target.type === "note"
    ? [String(target.noteId)]
    : target.noteIds.map(String);
}

function omitDiag(
  kind: string,
  sourceId: string,
  message: string,
  entityIds?: string[]
): ClipboardDiagnostic {
  return {
    code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_METADATA_OMITTED,
    severity: "warning",
    message: `${message} (${kind}:${sourceId})`,
    entityIds,
  };
}

function incompleteDiag(
  kind: string,
  sourceId: string,
  entityIds: string[]
): ClipboardDiagnostic {
  return {
    code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_METADATA_INCOMPLETE,
    severity: "warning",
    message: `Incomplete ${kind} "${sourceId}" omitted — not all members in selection`,
    entityIds,
  };
}

function strictDiag(
  kind: string,
  sourceId: string,
  entityIds: string[]
): ClipboardDiagnostic {
  return {
    code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_METADATA_STRICT_REJECT,
    severity: "error",
    message: `Strict metadata policy: incomplete ${kind} "${sourceId}"`,
    entityIds,
  };
}

function measureOrderOf(
  measureId: MeasureId,
  measures: readonly { id: MeasureId; order: number }[] | undefined
): number | null {
  if (!measures) return null;
  const match = measures.find((m) => String(m.id) === String(measureId));
  return match ? match.order : null;
}

function absoluteBeat(
  measureOrder: number,
  position: Rational,
  measureBeats: number
): number {
  const beatInMeasure = fullScorePositionToBeatInMeasure(position) ?? 0;
  return measureOrder * measureBeats + beatInMeasure;
}

function toRelativeAnchor(input: {
  instrumentId: string;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  originMeasureOrder: number;
  measures: readonly { id: MeasureId; order: number }[];
  measureBeats: number;
}): ClipboardRelativeAnchor | null {
  const order = measureOrderOf(input.measureId, input.measures);
  if (order === null) return null;
  return {
    sourceInstrumentId: input.instrumentId as never,
    sourceStaffId: input.staffId,
    relativeMeasureOffset: Math.max(0, order - input.originMeasureOrder),
    relativePosition: normalizeRational(input.position),
  };
}

function spanWithinFragment(input: {
  startMeasureId: MeasureId;
  startPosition: Rational;
  endMeasureId?: MeasureId;
  endPosition?: Rational;
  originMeasureOrder: number;
  originPosition: Rational;
  fragmentEndAbsoluteBeat: number;
  measures: readonly { id: MeasureId; order: number }[];
  measureBeats: number;
}): boolean {
  const startOrder = measureOrderOf(input.startMeasureId, input.measures);
  if (startOrder === null) return false;
  const startBeat = absoluteBeat(
    startOrder,
    input.startPosition,
    input.measureBeats
  );
  const originBeat = absoluteBeat(
    input.originMeasureOrder,
    input.originPosition,
    input.measureBeats
  );
  if (startBeat < originBeat - 1e-9) return false;
  if (startBeat > input.fragmentEndAbsoluteBeat + 1e-9) return false;

  if (input.endMeasureId && input.endPosition) {
    const endOrder = measureOrderOf(input.endMeasureId, input.measures);
    if (endOrder === null) return false;
    const endBeat = absoluteBeat(
      endOrder,
      input.endPosition,
      input.measureBeats
    );
    if (endBeat < originBeat - 1e-9) return false;
    if (endBeat > input.fragmentEndAbsoluteBeat + 1e-9) return false;
  }
  return true;
}

function laneIncludes(
  lanes: readonly ClipboardStaffLane[],
  instrumentId: string,
  staffId: string
): boolean {
  return lanes.some(
    (l) =>
      String(l.sourceInstrumentId) === instrumentId &&
      String(l.sourceStaffId) === staffId
  );
}

/**
 * Collect metadata for a clipboard fragment under the active policy.
 */
export function collectFragmentMetadata(
  input: CollectFragmentMetadataInput
): CollectFragmentMetadataResult {
  const policy = resolveClipboardMetadataPolicy({
    includeSupportedMetadata: input.includeSupportedMetadata,
    metadataPolicy: input.metadataPolicy,
  });
  const diagnostics: ClipboardDiagnostic[] = [];

  if (policy === "notesOnly") {
    return { ok: true, metadata: emptyMetadata(), diagnostics };
  }

  const state = input.state;
  const noteIdSet = input.noteIdSet;
  const measureBeats = input.measureBeats ?? 4;
  const measures = input.measures ?? [];

  const noteRouting: ClipboardNoteRoutingFragment[] = [];
  const voiceRouting: ClipboardVoiceRoutingFragment[] = [];
  const relations: ClipboardRelationFragment[] = [];
  const expressiveMarks: ClipboardExpressiveMarkFragment[] = [];
  const performanceMarks: ClipboardPerformanceMarkFragment[] = [];
  const staffTimeSpans: ClipboardStaffTimeSpanFragment[] = [];

  const allInSet = (ids: readonly string[]) =>
    ids.length > 0 && ids.every((id) => noteIdSet.has(String(id)));
  const anyInSet = (ids: readonly string[]) =>
    ids.some((id) => noteIdSet.has(String(id)));

  const handlePartial = (
    kind: string,
    sourceId: string,
    memberIds: string[]
  ): boolean => {
    // returns true if should reject whole collect (strict)
    if (!anyInSet(memberIds) || allInSet(memberIds)) return false;
    if (policy === "strictComplete") {
      diagnostics.push(strictDiag(kind, sourceId, memberIds));
      return true;
    }
    diagnostics.push(incompleteDiag(kind, sourceId, memberIds));
    return false;
  };

  for (const noteId of noteIdSet) {
    const a = state.noteRouting?.assignments?.[noteId];
    if (a) {
      noteRouting.push({
        sourceNoteId: a.noteId,
        sourceStaffId: a.staffId,
        sourceVoiceId: a.voiceId,
        origin: a.origin,
      });
    }
    const v = state.voiceRouting?.assignments?.[noteId];
    if (v) {
      voiceRouting.push({
        sourceNoteId: v.noteId,
        sourceVoiceId: v.voiceId,
        origin: v.origin,
      });
    }
  }

  for (const [id, tie] of Object.entries(state.ties?.ties ?? {})) {
    const ends = [String(tie.fromNoteId), String(tie.toNoteId)];
    if (handlePartial("tie", id, ends)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(ends)) continue;
    relations.push({
      kind: "tie",
      sourceRelationId: id,
      sourceNoteIds: [tie.fromNoteId, tie.toNoteId],
      sourceInstrumentId: tie.instrumentId,
      sourceVoiceId: tie.voiceId,
      fields: { placement: tie.placement },
    });
  }

  for (const [id, slur] of Object.entries(state.slurs?.slurs ?? {})) {
    const ends = [String(slur.startNoteId), String(slur.endNoteId)];
    if (handlePartial("slur", id, ends)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(ends)) continue;
    relations.push({
      kind: "slur",
      sourceRelationId: id,
      sourceNoteIds: [slur.startNoteId, slur.endNoteId],
      sourceInstrumentId: slur.instrumentId,
      sourceVoiceId: slur.voiceId,
      fields: { placement: slur.placement },
    });
  }

  for (const [id, tuplet] of Object.entries(state.tuplets?.tuplets ?? {})) {
    const members = tuplet.noteIds.map(String);
    if (handlePartial("tuplet", id, members)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(members)) continue;
    relations.push({
      kind: "tuplet",
      sourceRelationId: id,
      sourceNoteIds: [...tuplet.noteIds],
      sourceInstrumentId: tuplet.instrumentId,
      sourceVoiceId: tuplet.voiceId,
      fields: {
        actualNotes: tuplet.actualNotes,
        normalNotes: tuplet.normalNotes,
        bracket: tuplet.bracket,
        numberDisplay: tuplet.numberDisplay,
      },
    });
  }

  for (const [id, beam] of Object.entries(
    state.beamOverrides?.overrides ?? {}
  )) {
    const members = beam.noteIds.map(String);
    if (handlePartial("beam", id, members)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(members)) continue;
    relations.push({
      kind: "beam",
      sourceRelationId: id,
      sourceNoteIds: [...beam.noteIds],
      sourceInstrumentId: beam.instrumentId,
      sourceVoiceId: beam.voiceId,
      fields: { mode: beam.mode },
    });
  }

  for (const [id, group] of Object.entries(
    state.crossStaffBeams?.groups ?? {}
  )) {
    const members = group.noteIds.map(String);
    if (handlePartial("crossStaffBeam", id, members)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(members)) continue;
    relations.push({
      kind: "crossStaffBeam",
      sourceRelationId: id,
      sourceNoteIds: [...group.noteIds],
      sourceInstrumentId: group.instrumentId,
      sourceVoiceId: group.voiceId,
      fields: {
        homeStaffId: String(group.homeStaffId),
        stemDirection: group.stemDirection,
      },
    });
  }

  for (const [id, art] of Object.entries(
    state.expressiveMarks?.articulations ?? {}
  )) {
    const ids = targetNoteIds(art.target);
    if (handlePartial("articulation", id, ids)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(ids)) continue;
    expressiveMarks.push({
      kind: "articulation",
      sourceMarkId: id,
      sourceNoteIds: ids as NoteId[],
      fields: {
        articulationKind: art.kind,
        placement: art.placement,
      },
    });
  }

  for (const [id, mark] of Object.entries(
    state.performanceMarks?.tremolos ?? {}
  )) {
    if (mark.mark === "singleTremolo") {
      const ids = targetNoteIds(mark.target);
      if (handlePartial("singleTremolo", id, ids)) {
        return { ok: false, metadata: emptyMetadata(), diagnostics };
      }
      if (!allInSet(ids)) continue;
      performanceMarks.push({
        kind: "singleTremolo",
        sourceMarkId: id,
        sourceNoteIds: ids as NoteId[],
        fields: { strokes: mark.strokes },
      });
      continue;
    }
    const first = targetNoteIds(mark.firstTarget);
    const second = targetNoteIds(mark.secondTarget);
    const members = [...first, ...second];
    if (handlePartial("betweenTremolo", id, members)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(members)) continue;
    performanceMarks.push({
      kind: "betweenTremolo",
      sourceMarkId: id,
      sourceNoteIds: members as NoteId[],
      fields: {
        strokes: mark.strokes,
        firstCount: first.length,
        secondCount: second.length,
      },
    });
  }

  for (const [id, gliss] of Object.entries(
    state.performanceMarks?.glissandos ?? {}
  )) {
    const ends = [String(gliss.fromNoteId), String(gliss.toNoteId)];
    if (handlePartial("glissando", id, ends)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(ends)) continue;
    performanceMarks.push({
      kind: "glissando",
      sourceMarkId: id,
      sourceNoteIds: [gliss.fromNoteId, gliss.toNoteId],
      fields: {
        glissKind: gliss.kind,
        lineStyle: gliss.lineStyle,
        text: gliss.text,
      },
    });
  }

  for (const [id, arp] of Object.entries(
    state.performanceMarks?.arpeggios ?? {}
  )) {
    const targets = arp.targetNoteIds.map(String);
    if (handlePartial("arpeggio", id, targets)) {
      return { ok: false, metadata: emptyMetadata(), diagnostics };
    }
    if (!allInSet(targets)) continue;
    performanceMarks.push({
      kind: "arpeggio",
      sourceMarkId: id,
      sourceNoteIds: [...arp.targetNoteIds],
      fields: {
        direction: arp.direction,
        style: arp.style,
        spansStaves: arp.spansStaves,
      },
    });
  }

  // Staff/time anchored marks — require measures + lane membership + span ⊆ fragment.
  if (measures.length > 0) {
    const trySpan = (
      kind: ClipboardStaffTimeSpanFragment["kind"],
      id: string,
      instrumentId: string,
      staffId: StaffId,
      start: { measureId: MeasureId; position: Rational },
      end: { measureId: MeasureId; position: Rational } | undefined,
      fields: Record<string, string | number | boolean | null>
    ) => {
      if (!laneIncludes(input.lanes, instrumentId, String(staffId))) {
        diagnostics.push(
          omitDiag(
            kind,
            id,
            "Staff/time mark omitted — staff lane not in fragment",
            [id, String(staffId)]
          )
        );
        return;
      }
      const inside = spanWithinFragment({
        startMeasureId: start.measureId,
        startPosition: start.position,
        endMeasureId: end?.measureId,
        endPosition: end?.position,
        originMeasureOrder: input.originMeasureOrder,
        originPosition: input.originPosition,
        fragmentEndAbsoluteBeat: input.fragmentEndAbsoluteBeat,
        measures,
        measureBeats,
      });
      if (!inside) {
        if (policy === "strictComplete") {
          diagnostics.push(strictDiag(kind, id, [id]));
          return;
        }
        diagnostics.push(
          omitDiag(
            kind,
            id,
            "Staff/time mark omitted — anchor/span outside copied range",
            [id]
          )
        );
        return;
      }
      const relativeStart = toRelativeAnchor({
        instrumentId,
        staffId,
        measureId: start.measureId,
        position: start.position,
        originMeasureOrder: input.originMeasureOrder,
        measures,
        measureBeats,
      });
      if (!relativeStart) return;
      const relativeEnd = end
        ? toRelativeAnchor({
            instrumentId,
            staffId,
            measureId: end.measureId,
            position: end.position,
            originMeasureOrder: input.originMeasureOrder,
            measures,
            measureBeats,
          })
        : undefined;
      staffTimeSpans.push({
        kind,
        sourceMarkId: id,
        sourceInstrumentId: instrumentId as never,
        sourceStaffId: staffId,
        relativeStart: {
          relativeMeasureOffset: relativeStart.relativeMeasureOffset,
          relativePosition: relativeStart.relativePosition,
        },
        relativeEnd: relativeEnd
          ? {
              relativeMeasureOffset: relativeEnd.relativeMeasureOffset,
              relativePosition: relativeEnd.relativePosition,
            }
          : undefined,
        fields,
      });
    };

    for (const [id, dyn] of Object.entries(
      state.expressiveMarks?.dynamics ?? {}
    )) {
      trySpan(
        "dynamic",
        id,
        String(dyn.anchor.instrumentId),
        dyn.anchor.staffId,
        {
          measureId: dyn.anchor.measureId,
          position: dyn.anchor.position,
        },
        undefined,
        {
          dynamicKind: dyn.kind,
          placement: dyn.placement,
        }
      );
      if (diagnostics.some((d) => d.severity === "error")) {
        return { ok: false, metadata: emptyMetadata(), diagnostics };
      }
    }

    for (const [id, hp] of Object.entries(
      state.expressiveMarks?.hairpins ?? {}
    )) {
      trySpan(
        "hairpin",
        id,
        String(hp.instrumentId),
        hp.staffId,
        {
          measureId: hp.start.measureId,
          position: hp.start.position,
        },
        {
          measureId: hp.end.measureId,
          position: hp.end.position,
        },
        {
          hairpinKind: hp.kind,
          placement: hp.placement,
        }
      );
      if (diagnostics.some((d) => d.severity === "error")) {
        return { ok: false, metadata: emptyMetadata(), diagnostics };
      }
    }

    for (const [id, text] of Object.entries(
      state.expressiveMarks?.expressionTexts ?? {}
    )) {
      trySpan(
        "expressionText",
        id,
        String(text.anchor.instrumentId),
        text.anchor.staffId,
        {
          measureId: text.anchor.measureId,
          position: text.anchor.position,
        },
        undefined,
        {
          category: text.category,
          text: text.text,
          placement: text.placement,
          textStyle: text.textStyle,
        }
      );
      if (diagnostics.some((d) => d.severity === "error")) {
        return { ok: false, metadata: emptyMetadata(), diagnostics };
      }
    }

    for (const [id, pedal] of Object.entries(
      state.performanceMarks?.pedals ?? {}
    )) {
      trySpan(
        "pedal",
        id,
        String(pedal.instrumentId),
        pedal.staffId,
        {
          measureId: pedal.start.measureId,
          position: pedal.start.position,
        },
        {
          measureId: pedal.end.measureId,
          position: pedal.end.position,
        },
        {
          pedalKind: pedal.kind,
          style: pedal.style,
          startText: pedal.startText ?? null,
          endText: pedal.endText ?? null,
        }
      );
      if (diagnostics.some((d) => d.severity === "error")) {
        return { ok: false, metadata: emptyMetadata(), diagnostics };
      }
    }

    for (const [id, ott] of Object.entries(
      state.performanceMarks?.ottavas ?? {}
    )) {
      trySpan(
        "ottava",
        id,
        String(ott.instrumentId),
        ott.staffId,
        {
          measureId: ott.start.measureId,
          position: ott.start.position,
        },
        {
          measureId: ott.end.measureId,
          position: ott.end.position,
        },
        {
          ottavaKind: ott.kind,
          placement: ott.placement,
          text: ott.text ?? null,
        }
      );
      if (diagnostics.some((d) => d.severity === "error")) {
        return { ok: false, metadata: emptyMetadata(), diagnostics };
      }
    }
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, metadata: emptyMetadata(), diagnostics };
  }

  return {
    ok: true,
    metadata: {
      noteRouting,
      voiceRouting,
      relations,
      expressiveMarks,
      performanceMarks,
      staffTimeSpans,
    },
    diagnostics,
  };
}
