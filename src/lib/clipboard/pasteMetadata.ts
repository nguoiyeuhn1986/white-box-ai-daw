/**
 * Phase 3E.6 — Apply planned clipboard metadata remaps onto score state.
 *
 * Generates new relation/mark IDs, remaps note/instrument/staff/voice/anchors.
 * Validates before commit — never creates dangling references.
 * Pure: no React/Zustand/DOM.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import {
  beatUnitsToWholeOffset,
} from "@/lib/orchestralScore/position/rational";
import { fullScorePositionToBeatInMeasure } from "@/lib/fullScoreInput/durationPitch";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asSlurRelationId, emptySlurRelationState } from "@/types/notationSlur";
import {
  asTupletGroupId,
  emptyTupletGroupState,
  type TupletBracketDisplay,
  type TupletNumberDisplay,
} from "@/types/notationTuplet";
import {
  asBeamOverrideId,
  emptyBeamOverrideState,
  type BeamOverrideMode,
} from "@/types/beamOverride";
import {
  asCrossStaffBeamGroupId,
  emptyCrossStaffBeamState,
  type CrossStaffBeamStemDirection,
} from "@/types/crossStaffBeam";
import {
  asArticulationId,
  asDynamicMarkId,
  asExpressionTextId,
  asHairpinId,
  emptyExpressiveMarkState,
  type ArticulationKind,
  type DynamicKind,
  type ExpressionTextCategory,
  type ExpressionTextStyle,
  type HairpinKind,
  type MarkPlacement,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";
import {
  asArpeggioId,
  asGlissandoId,
  asOttavaSpanId,
  asPedalSpanId,
  asTremoloId,
  emptyPerformanceMarkState,
  type ArpeggioDirection,
  type ArpeggioStyle,
  type GlissandoKind,
  type GlissandoLineStyle,
  type GlissandoText,
  type OttavaKind,
  type OttavaPlacement,
  type PedalKind,
  type PedalStyle,
  type TremoloStrokes,
} from "@/types/performanceMarks";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asVoiceId,
  type InstrumentId,
  type MeasureId,
  type NoteId,
  type StaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import type { ClipboardPasteDestination } from "./pasteTypes";
import type { PlannedPasteMetadataRemap } from "./pasteTypes";
import type { ClipboardPastePlan } from "./pasteTypes";
import type { ClipboardFragment } from "./types";
import {
  resolveClipboardMetadataPolicy,
  type ClipboardMetadataPolicy,
} from "./metadataPolicy";

export type ApplyPasteMetadataResult = {
  ok: boolean;
  state: CommandBusHistoryState;
  relationIds: string[];
  engravingMarkIds: string[];
  diagnostics: ClipboardDiagnostic[];
};

function resolveNoteInstrumentVoice(
  state: CommandBusHistoryState,
  noteId: NoteId
): { instrumentId: string; voiceId: string; staffId?: string } | null {
  const voice = state.voiceRouting?.assignments?.[String(noteId)];
  const staff = state.noteRouting?.assignments?.[String(noteId)];
  const note = [
    ...state.tracks.strings,
    ...state.tracks.woodwinds,
    ...state.tracks.brass,
    ...state.tracks.percussion,
  ].find((n) => n.id === String(noteId));
  if (!note) return null;
  return {
    instrumentId: note.instrument,
    voiceId: voice ? String(voice.voiceId) : "v1",
    staffId: staff ? String(staff.staffId) : undefined,
  };
}

function allNotesExist(
  state: CommandBusHistoryState,
  noteIds: readonly NoteId[]
): boolean {
  const live = new Set(
    [
      ...state.tracks.strings,
      ...state.tracks.woodwinds,
      ...state.tracks.brass,
      ...state.tracks.percussion,
    ].map((n) => n.id)
  );
  return noteIds.every((id) => live.has(String(id)));
}

function chordOrNoteTarget(noteIds: readonly NoteId[]) {
  return noteIds.length === 1
    ? { type: "note" as const, noteId: noteIds[0]! }
    : { type: "chord" as const, noteIds: [...noteIds] };
}

function remapRelativeToAbsolute(input: {
  relativeMeasureOffset: number;
  relativePosition: Rational;
  destination: ClipboardPasteDestination;
  measures: readonly { id: MeasureId; order: number }[];
  measureBeats: number;
}): { measureId: MeasureId; position: Rational } | null {
  const destMeasure = input.measures.find(
    (m) => String(m.id) === String(input.destination.measureId)
  );
  if (!destMeasure) return null;
  const destBeat =
    fullScorePositionToBeatInMeasure(input.destination.position) ?? 0;
  const relBeat =
    fullScorePositionToBeatInMeasure(input.relativePosition) ?? 0;
  const absolute =
    destMeasure.order * input.measureBeats +
    destBeat +
    input.relativeMeasureOffset * input.measureBeats +
    relBeat;
  const order = Math.floor(absolute / input.measureBeats);
  const beatIn = absolute - order * input.measureBeats;
  const measure = input.measures.find((m) => m.order === order);
  if (!measure) return null;
  return {
    measureId: asMeasureId(String(measure.id)),
    position: beatUnitsToWholeOffset(beatIn),
  };
}

function mapStaff(
  sourceStaffId: StaffId,
  plan: Pick<ClipboardPastePlan, "staffMap">,
  destination: ClipboardPasteDestination
): StaffId {
  return plan.staffMap[String(sourceStaffId)] ?? destination.staffId;
}

function mapInstrument(
  sourceInstrumentId: InstrumentId,
  plan: Pick<ClipboardPastePlan, "instrumentMap">,
  destination: ClipboardPasteDestination
): InstrumentId {
  return (
    plan.instrumentMap[String(sourceInstrumentId)] ?? destination.instrumentId
  );
}

/**
 * Remap supported fragment metadata onto newly pasted destination note IDs.
 */
export function applyClipboardPasteMetadataRemaps(input: {
  state: CommandBusHistoryState;
  fragment: ClipboardFragment;
  remaps: readonly PlannedPasteMetadataRemap[];
  plan: Pick<
    ClipboardPastePlan,
    "noteIdMap" | "instrumentMap" | "staffMap" | "voiceMap"
  >;
  destination: ClipboardPasteDestination;
  measures: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  metadataPolicy?: ClipboardMetadataPolicy;
}): ApplyPasteMetadataResult {
  const policy = resolveClipboardMetadataPolicy({
    metadataPolicy: input.metadataPolicy,
    includeSupportedMetadata: true,
  });
  const diagnostics: ClipboardDiagnostic[] = [];
  if (policy === "notesOnly") {
    return {
      ok: true,
      state: input.state,
      relationIds: [],
      engravingMarkIds: [],
      diagnostics,
    };
  }

  const relationIds: string[] = [];
  const engravingMarkIds: string[] = [];
  const measureBeats = input.measureBeats ?? 4;
  let ties = input.state.ties ?? emptyTieRelationState();
  let slurs = input.state.slurs ?? emptySlurRelationState();
  let tuplets = input.state.tuplets ?? emptyTupletGroupState();
  let beams = input.state.beamOverrides ?? emptyBeamOverrideState();
  let crossStaffBeams =
    input.state.crossStaffBeams ?? emptyCrossStaffBeamState();
  let expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  let performance = input.state.performanceMarks ?? emptyPerformanceMarkState();

  const remapLookup = new Map(
    input.remaps.map((r) => [`${r.kind}:${r.sourceId}`, r] as const)
  );

  const failDangling = (kind: string, sourceId: string, ids: string[]) => {
    diagnostics.push({
      code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_METADATA_DANGLING,
      severity: "error",
      message: `Refusing dangling ${kind} remap for "${sourceId}"`,
      entityIds: ids,
    });
  };

  for (const relation of input.fragment.metadata.relations) {
    const planned = remapLookup.get(
      `${relation.kind}:${relation.sourceRelationId}`
    );
    if (!planned) continue;
    if (!allNotesExist(input.state, planned.destinationNoteIds)) {
      failDangling(
        relation.kind,
        relation.sourceRelationId,
        planned.destinationNoteIds.map(String)
      );
      continue;
    }
    const anchor = resolveNoteInstrumentVoice(
      input.state,
      planned.destinationNoteIds[0]!
    );
    if (!anchor) continue;
    const fields = relation.fields ?? {};

    if (relation.kind === "tie" && planned.destinationNoteIds.length >= 2) {
      const id = asTieRelationId(`paste-tie-${relation.sourceRelationId}`);
      ties = {
        ties: {
          ...ties.ties,
          [String(id)]: {
            relation: "tie",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            fromNoteId: planned.destinationNoteIds[0]!,
            toNoteId: planned.destinationNoteIds[1]!,
            placement:
              fields.placement === "above" || fields.placement === "below"
                ? fields.placement
                : "auto",
            origin: "explicit",
          },
        },
      };
      relationIds.push(String(id));
      continue;
    }

    if (relation.kind === "slur" && planned.destinationNoteIds.length >= 2) {
      const id = asSlurRelationId(`paste-slur-${relation.sourceRelationId}`);
      slurs = {
        slurs: {
          ...slurs.slurs,
          [String(id)]: {
            relation: "slur",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            startNoteId: planned.destinationNoteIds[0]!,
            endNoteId:
              planned.destinationNoteIds[
                planned.destinationNoteIds.length - 1
              ]!,
            placement:
              fields.placement === "above" || fields.placement === "below"
                ? fields.placement
                : "auto",
            origin: "explicit",
          },
        },
      };
      relationIds.push(String(id));
      continue;
    }

    if (relation.kind === "tuplet" && planned.destinationNoteIds.length >= 2) {
      const id = asTupletGroupId(`paste-tuplet-${relation.sourceRelationId}`);
      tuplets = {
        tuplets: {
          ...tuplets.tuplets,
          [String(id)]: {
            relation: "tuplet",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            noteIds: [...planned.destinationNoteIds],
            actualNotes:
              typeof fields.actualNotes === "number" ? fields.actualNotes : 3,
            normalNotes:
              typeof fields.normalNotes === "number" ? fields.normalNotes : 2,
            bracket: (typeof fields.bracket === "string"
              ? fields.bracket
              : "auto") as TupletBracketDisplay,
            numberDisplay: (typeof fields.numberDisplay === "string"
              ? fields.numberDisplay
              : "number") as TupletNumberDisplay,
            origin: "explicit",
          },
        },
      };
      relationIds.push(String(id));
      continue;
    }

    if (relation.kind === "beam" && planned.destinationNoteIds.length >= 2) {
      const id = asBeamOverrideId(`paste-beam-${relation.sourceRelationId}`);
      beams = {
        overrides: {
          ...beams.overrides,
          [String(id)]: {
            relation: "beamOverride",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            noteIds: [...planned.destinationNoteIds],
            mode: (typeof fields.mode === "string"
              ? fields.mode
              : "beam") as BeamOverrideMode,
            origin: "explicit",
          },
        },
      };
      relationIds.push(String(id));
      continue;
    }

    if (
      relation.kind === "crossStaffBeam" &&
      planned.destinationNoteIds.length >= 2
    ) {
      const id = asCrossStaffBeamGroupId(
        `paste-xbeam-${relation.sourceRelationId}`
      );
      const homeSource =
        typeof fields.homeStaffId === "string"
          ? asStaffId(fields.homeStaffId)
          : input.destination.staffId;
      const homeStaffId = mapStaff(
        homeSource,
        input.plan,
        input.destination
      );
      crossStaffBeams = {
        groups: {
          ...crossStaffBeams.groups,
          [String(id)]: {
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            noteIds: [...planned.destinationNoteIds],
            homeStaffId,
            stemDirection: (typeof fields.stemDirection === "string"
              ? fields.stemDirection
              : "auto") as CrossStaffBeamStemDirection,
            origin: "explicit",
          },
        },
      };
      relationIds.push(String(id));
    }
  }

  for (const mark of input.fragment.metadata.expressiveMarks) {
    const planned = remapLookup.get(`${mark.kind}:${mark.sourceMarkId}`);
    if (!planned || planned.destinationNoteIds.length < 1) continue;
    if (!allNotesExist(input.state, planned.destinationNoteIds)) {
      failDangling(
        mark.kind,
        mark.sourceMarkId,
        planned.destinationNoteIds.map(String)
      );
      continue;
    }
    if (mark.kind !== "articulation") continue;
    const anchor = resolveNoteInstrumentVoice(
      input.state,
      planned.destinationNoteIds[0]!
    );
    if (!anchor) continue;
    const id = asArticulationId(`paste-art-${mark.sourceMarkId}`);
    const kind = (
      typeof mark.fields.articulationKind === "string"
        ? mark.fields.articulationKind
        : "staccato"
    ) as ArticulationKind;
    expressive = {
      ...expressive,
      articulations: {
        ...expressive.articulations,
        [String(id)]: {
          mark: "articulation",
          id,
          instrumentId: asInstrumentId(anchor.instrumentId),
          voiceId: asVoiceId(anchor.voiceId),
          target: chordOrNoteTarget(planned.destinationNoteIds),
          kind,
          placement: (typeof mark.fields.placement === "string"
            ? mark.fields.placement
            : "auto") as MarkPlacement,
          origin: "explicit",
        },
      },
    };
    engravingMarkIds.push(String(id));
  }

  for (const mark of input.fragment.metadata.performanceMarks) {
    const planned = remapLookup.get(`${mark.kind}:${mark.sourceMarkId}`);
    if (!planned || planned.destinationNoteIds.length < 1) continue;
    if (!allNotesExist(input.state, planned.destinationNoteIds)) {
      failDangling(
        mark.kind,
        mark.sourceMarkId,
        planned.destinationNoteIds.map(String)
      );
      continue;
    }
    const anchor = resolveNoteInstrumentVoice(
      input.state,
      planned.destinationNoteIds[0]!
    );
    if (!anchor) continue;

    if (mark.kind === "glissando" && planned.destinationNoteIds.length >= 2) {
      const id = asGlissandoId(`paste-gliss-${mark.sourceMarkId}`);
      performance = {
        ...performance,
        glissandos: {
          ...performance.glissandos,
          [String(id)]: {
            mark: "glissando",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            fromNoteId: planned.destinationNoteIds[0]!,
            toNoteId: planned.destinationNoteIds[1]!,
            kind: (typeof mark.fields.glissKind === "string"
              ? mark.fields.glissKind
              : "glissando") as GlissandoKind,
            lineStyle: (typeof mark.fields.lineStyle === "string"
              ? mark.fields.lineStyle
              : "straight") as GlissandoLineStyle,
            text: (typeof mark.fields.text === "string"
              ? mark.fields.text
              : "none") as GlissandoText,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
      continue;
    }

    if (mark.kind === "arpeggio" && planned.destinationNoteIds.length >= 1) {
      const id = asArpeggioId(`paste-arp-${mark.sourceMarkId}`);
      performance = {
        ...performance,
        arpeggios: {
          ...performance.arpeggios,
          [String(id)]: {
            mark: "arpeggio",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            targetNoteIds: planned.destinationNoteIds.map((n) =>
              asNoteId(String(n))
            ),
            direction: (typeof mark.fields.direction === "string"
              ? mark.fields.direction
              : "none") as ArpeggioDirection,
            style: (typeof mark.fields.style === "string"
              ? mark.fields.style
              : "normal") as ArpeggioStyle,
            spansStaves: mark.fields.spansStaves === true,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
      continue;
    }

    if (mark.kind === "singleTremolo") {
      const id = asTremoloId(`paste-trem-${mark.sourceMarkId}`);
      performance = {
        ...performance,
        tremolos: {
          ...performance.tremolos,
          [String(id)]: {
            mark: "singleTremolo",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            target: chordOrNoteTarget(planned.destinationNoteIds),
            strokes: (typeof mark.fields.strokes === "number"
              ? mark.fields.strokes
              : 3) as TremoloStrokes,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
      continue;
    }

    if (
      mark.kind === "betweenTremolo" &&
      planned.destinationNoteIds.length >= 2
    ) {
      const id = asTremoloId(`paste-btrem-${mark.sourceMarkId}`);
      const firstCount =
        typeof mark.fields.firstCount === "number" ? mark.fields.firstCount : 1;
      const first = planned.destinationNoteIds.slice(0, firstCount);
      const second = planned.destinationNoteIds.slice(firstCount);
      if (first.length === 0 || second.length === 0) continue;
      performance = {
        ...performance,
        tremolos: {
          ...performance.tremolos,
          [String(id)]: {
            mark: "betweenTremolo",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            firstTarget: chordOrNoteTarget(first),
            secondTarget: chordOrNoteTarget(second),
            strokes: (typeof mark.fields.strokes === "number"
              ? mark.fields.strokes
              : 3) as TremoloStrokes,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
    }
  }

  for (const span of input.fragment.metadata.staffTimeSpans) {
    const startAbs = remapRelativeToAbsolute({
      relativeMeasureOffset: span.relativeStart.relativeMeasureOffset,
      relativePosition: span.relativeStart.relativePosition,
      destination: input.destination,
      measures: input.measures,
      measureBeats,
    });
    if (!startAbs) {
      diagnostics.push({
        code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_METADATA_REMAP_FAILED,
        severity: "warning",
        message: `Could not remap ${span.kind} "${span.sourceMarkId}" start anchor`,
        entityIds: [span.sourceMarkId],
      });
      continue;
    }
    const endAbs = span.relativeEnd
      ? remapRelativeToAbsolute({
          relativeMeasureOffset: span.relativeEnd.relativeMeasureOffset,
          relativePosition: span.relativeEnd.relativePosition,
          destination: input.destination,
          measures: input.measures,
          measureBeats,
        })
      : null;

    const instrumentId = mapInstrument(
      span.sourceInstrumentId,
      input.plan,
      input.destination
    );
    const staffId = mapStaff(
      span.sourceStaffId,
      input.plan,
      input.destination
    );
    const startAnchor: StaffPositionAnchor = {
      instrumentId,
      staffId,
      measureId: startAbs.measureId,
      position: startAbs.position,
    };
    const endAnchor: StaffPositionAnchor | null = endAbs
      ? {
          instrumentId,
          staffId,
          measureId: endAbs.measureId,
          position: endAbs.position,
        }
      : null;

    if (span.kind === "dynamic") {
      const id = asDynamicMarkId(`paste-dyn-${span.sourceMarkId}`);
      expressive = {
        ...expressive,
        dynamics: {
          ...expressive.dynamics,
          [String(id)]: {
            mark: "dynamic",
            id,
            anchor: startAnchor,
            kind: (typeof span.fields.dynamicKind === "string"
              ? span.fields.dynamicKind
              : "mf") as DynamicKind,
            placement: (typeof span.fields.placement === "string"
              ? span.fields.placement
              : "auto") as MarkPlacement,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
      continue;
    }

    if (span.kind === "expressionText") {
      const id = asExpressionTextId(`paste-expr-${span.sourceMarkId}`);
      expressive = {
        ...expressive,
        expressionTexts: {
          ...expressive.expressionTexts,
          [String(id)]: {
            mark: "expressionText",
            id,
            anchor: startAnchor,
            category: (typeof span.fields.category === "string"
              ? span.fields.category
              : "expression") as ExpressionTextCategory,
            text:
              typeof span.fields.text === "string" ? span.fields.text : "expr",
            placement: (typeof span.fields.placement === "string"
              ? span.fields.placement
              : "auto") as MarkPlacement,
            textStyle: (typeof span.fields.textStyle === "string"
              ? span.fields.textStyle
              : "italic") as ExpressionTextStyle,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
      continue;
    }

    if (span.kind === "hairpin" && endAnchor) {
      const id = asHairpinId(`paste-hp-${span.sourceMarkId}`);
      expressive = {
        ...expressive,
        hairpins: {
          ...expressive.hairpins,
          [String(id)]: {
            mark: "hairpin",
            id,
            instrumentId,
            staffId,
            start: startAnchor,
            end: endAnchor,
            kind: (typeof span.fields.hairpinKind === "string"
              ? span.fields.hairpinKind
              : "crescendo") as HairpinKind,
            placement: (typeof span.fields.placement === "string"
              ? span.fields.placement
              : "auto") as MarkPlacement,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
      continue;
    }

    if (span.kind === "pedal" && endAnchor) {
      const id = asPedalSpanId(`paste-ped-${span.sourceMarkId}`);
      performance = {
        ...performance,
        pedals: {
          ...performance.pedals,
          [String(id)]: {
            mark: "pedal",
            id,
            instrumentId,
            staffId,
            start: startAnchor,
            end: endAnchor,
            kind: (typeof span.fields.pedalKind === "string"
              ? span.fields.pedalKind
              : "sustain") as PedalKind,
            style: (typeof span.fields.style === "string"
              ? span.fields.style
              : "line") as PedalStyle,
            startText:
              typeof span.fields.startText === "string"
                ? span.fields.startText
                : undefined,
            endText:
              typeof span.fields.endText === "string"
                ? span.fields.endText
                : undefined,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
      continue;
    }

    if (span.kind === "ottava" && endAnchor) {
      const id = asOttavaSpanId(`paste-ott-${span.sourceMarkId}`);
      performance = {
        ...performance,
        ottavas: {
          ...performance.ottavas,
          [String(id)]: {
            mark: "ottava",
            id,
            instrumentId,
            staffId,
            start: startAnchor,
            end: endAnchor,
            kind: (typeof span.fields.ottavaKind === "string"
              ? span.fields.ottavaKind
              : "8va") as OttavaKind,
            placement: (typeof span.fields.placement === "string"
              ? span.fields.placement
              : "auto") as OttavaPlacement,
            text:
              typeof span.fields.text === "string" ? span.fields.text : undefined,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
    }
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return {
      ok: false,
      state: input.state,
      relationIds: [],
      engravingMarkIds: [],
      diagnostics,
    };
  }

  const next: CommandBusHistoryState = {
    ...input.state,
    ties,
    slurs,
    tuplets,
    beamOverrides: beams,
    crossStaffBeams,
    expressiveMarks: expressive,
    performanceMarks: performance,
  };
  next.engravingMetaFingerprint = computeEngravingMetaFingerprint(next);
  return {
    ok: true,
    state: next,
    relationIds,
    engravingMarkIds,
    diagnostics,
  };
}
