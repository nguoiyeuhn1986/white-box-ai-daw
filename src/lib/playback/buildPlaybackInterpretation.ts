/**
 * Phase 6.3 — Build notation-to-performance interpretation from projection.
 *
 * Pure derived layer — never mutates score notation or edit history.
 */

import type { NoteId, StaffId } from "@/types/orchestralScore";
import type { ArticulationKind } from "@/types/expressiveMarks";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";
import { applyArticulationMappings } from "./defaultInterpretationProfile";
import {
  expressionToVelocity,
  resolveExpressionAtOffset,
} from "./dynamicInterpretation";
import {
  addDuration,
  buildNoteRelationIndex,
  scaleDurationByArticulation,
} from "./interpretRelations";
import {
  resolveArpeggioForNote,
  resolveGlissandoForNote,
  resolveOttavaAtGlobalPosition,
  resolveOttavaAtOffset,
  resolvePedalAtOffset,
  resolvePedalFromControlEvents,
  resolveTremoloForNote,
} from "./interpretPerformanceMarks";
import {
  resolveExpressionTextTags,
  resolveSectionModeAtPosition,
} from "./interpretSectionState";
import { derivedPlaybackInterpretationId } from "./interpretationIdentity";
import type {
  InterpretedNoteParameters,
  PlaybackInterpretation,
  PlaybackInterpretationInput,
} from "./interpretationTypes";
import { assertOttavaNoDoubleTranspose } from "./ottavaInterpretation";
import {
  filterApprovedTechniqueTags,
  interpretApprovedTechniqueText,
} from "./techniqueInterpretation";
import type {
  PlaybackNoteEvent,
  PlaybackPerformanceEvent,
} from "./types";
import { validateInterpretationProfile } from "./validateInterpretationProfile";

type NoteInterpretSource = {
  eventId: InterpretedNoteParameters["eventId"];
  sourceNoteId: NoteId;
  instrumentId: string;
  staffId: StaffId;
  startOffset: InterpretedNoteParameters["startOffset"];
  duration: import("@/types/scorePosition").Rational;
  globalStart: import("@/lib/structuralEditing/timelineTypes").GlobalRationalPosition;
  soundingPitch: InterpretedNoteParameters["soundingPitch"];
  velocity: number;
  articulations: readonly ArticulationKind[];
  perNoteExpression?: number;
};

function flattenPerformanceEvents(
  events: readonly PlaybackPerformanceEvent[]
): NoteInterpretSource[] {
  const out: NoteInterpretSource[] = [];
  for (const event of events) {
    if (event.kind === "note") {
      out.push(noteFromSingle(event));
    } else if (event.kind === "chord") {
      for (const note of event.notes) {
        out.push({
          eventId: event.id,
          sourceNoteId: note.sourceNoteId,
          instrumentId: String(event.instrumentId),
          staffId: event.staffId,
          startOffset: event.start,
          duration: event.duration,
          globalStart: event.globalStart,
          soundingPitch: note.soundingPitch,
          velocity: note.velocity,
          articulations: note.articulationState.kinds,
        });
      }
    } else if (event.kind === "percussion") {
      out.push(noteFromSingle(event));
    }
  }
  return out.sort((a, b) => {
    const cmp =
      a.startOffset.numerator * b.startOffset.denominator -
      b.startOffset.numerator * a.startOffset.denominator;
    if (cmp !== 0) return cmp < 0 ? -1 : 1;
    return String(a.sourceNoteId).localeCompare(String(b.sourceNoteId));
  });
}

function noteFromSingle(
  event: PlaybackNoteEvent | import("./types").PlaybackPercussionEvent
): NoteInterpretSource {
  const fallbackPitch: InterpretedNoteParameters["soundingPitch"] = {
    domain: "concert",
    step: "C",
    octave: 4,
    alter: 0,
  };
  return {
    eventId: event.id,
    sourceNoteId: event.sourceNoteId,
    instrumentId: String(event.instrumentId),
    staffId: event.staffId,
    startOffset: event.start,
    duration: event.duration,
    globalStart: event.globalStart,
    soundingPitch:
      event.kind === "percussion"
        ? event.soundingPitch ?? fallbackPitch
        : event.soundingPitch,
    velocity: event.velocity,
    articulations: event.articulationState.kinds,
    perNoteExpression: event.expressionState.velocityHint,
  };
}

export function buildPlaybackInterpretation(
  input: PlaybackInterpretationInput
): PlaybackInterpretation {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { projection, profile } = input;

  diagnostics.push(...validateInterpretationProfile(profile));

  const noteSources = flattenPerformanceEvents(projection.events);
  const pitchById = new Map<string, InterpretedNoteParameters["soundingPitch"]>();
  const durationById = new Map<
    string,
    import("@/types/scorePosition").Rational
  >();
  for (const note of noteSources) {
    pitchById.set(String(note.sourceNoteId), note.soundingPitch);
    durationById.set(String(note.sourceNoteId), note.duration);
  }

  const relationIndex = buildNoteRelationIndex({
    noteIds: noteSources.map((n) => n.sourceNoteId),
    tieState: input.tieState,
    slurState: input.slurState,
    tupletState: input.tupletState,
    pitchByNoteId: pitchById,
    durationByNoteId: durationById,
    diagnostics,
  });

  const interpreted: InterpretedNoteParameters[] = [];

  for (const note of noteSources) {
    const relations = relationIndex.get(String(note.sourceNoteId)) ?? {
      tiedFromPrevious: false,
      tiedToNext: false,
      legatoFromPrevious: false,
      legatoToNext: false,
    };

    const articulationParams = applyArticulationMappings(
      note.articulations,
      profile.articulationMappings,
      profile.timingPolicy
    );

    for (const kind of note.articulations) {
      if (
        !profile.articulationMappings[kind] &&
        kind !== "staccato" &&
        kind !== "staccatissimo" &&
        kind !== "fermata"
      ) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ARTICULATION_UNSUPPORTED,
            "info",
            `Articulation "${kind}" uses timing-policy fallback`,
            [String(kind), String(note.sourceNoteId)]
          )
        );
      }
    }

    let expression = resolveExpressionAtOffset({
      offset: note.startOffset,
      staffId: String(note.staffId),
      controlEvents: projection.controlEvents,
      curve: profile.dynamicCurve,
      hairpinEndpointPolicy: profile.hairpinEndpointPolicy,
      fallbackExpression:
        note.perNoteExpression !== undefined
          ? note.perNoteExpression / 127
          : note.velocity / 127,
      diagnostics,
    });
    expression = Math.max(
      0,
      Math.min(1, expression * articulationParams.accentGain)
    );

    let performedDuration = scaleDurationByArticulation(
      note.duration,
      articulationParams.durationScale
    );
    if (relations.tieExtensionDuration) {
      performedDuration = addDuration(
        performedDuration,
        relations.tieExtensionDuration
      );
    }

    if (relations.tuplet && profile.timingPolicy.tupletStrict) {
      performedDuration = normalizeRational(performedDuration);
    }

    const ottava =
      resolveOttavaAtGlobalPosition(
        input.performanceMarks,
        note.globalStart,
        input.measureOrder
      ) ??
      resolveOttavaAtOffset(
        input.performanceMarks,
        note.startOffset,
        input.topology
      );

    const soundingPitch = assertOttavaNoDoubleTranspose({
      concertPitch: note.soundingPitch,
      interpretedPitch: note.soundingPitch,
      ottava,
      diagnostics,
      noteId: String(note.sourceNoteId),
    });

    const pedal =
      resolvePedalFromControlEvents(projection.controlEvents, note.startOffset) ??
      resolvePedalAtOffset(
        input.performanceMarks,
        note.startOffset,
        input.topology
      );
    if (
      input.performanceMarks &&
      Object.keys(input.performanceMarks.pedals).length > 0 &&
      !pedal
    ) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_PEDAL_STATE_INVALID,
          "info",
          `Pedal state unresolved at note "${String(note.sourceNoteId)}"`,
          [String(note.sourceNoteId)]
        )
      );
    }

    const tremolo = resolveTremoloForNote(
      input.performanceMarks,
      note.sourceNoteId,
      profile.ornamentPolicy
    );
    const arpeggio = resolveArpeggioForNote(
      input.performanceMarks,
      note.sourceNoteId,
      profile.ornamentPolicy,
      diagnostics
    );
    const glissando = resolveGlissandoForNote(
      input.performanceMarks,
      note.sourceNoteId,
      pitchById,
      profile.ornamentPolicy,
      diagnostics
    );

    const textTags = resolveExpressionTextTags({
      expressiveMarks: input.expressiveMarks,
      instrumentId: note.instrumentId as import("@/types/orchestralScore").InstrumentId,
      globalStart: note.globalStart,
    });

    const rawTechnique = [
      ...textTags.techniqueTags,
      ...projection.controlEvents
        .filter(
          (e) =>
            e.controlKind === "technique" &&
            String(e.instrumentId) === note.instrumentId &&
            e.offset.numerator * note.startOffset.denominator ===
              note.startOffset.numerator * e.offset.denominator &&
            e.offset.denominator === note.startOffset.denominator
        )
        .map((e) => (e.controlKind === "technique" ? e.text : "")),
    ];
    const techniqueTags = filterApprovedTechniqueTags(
      rawTechnique,
      diagnostics,
      String(note.sourceNoteId)
    );
    for (const text of textTags.expressionTextTags) {
      interpretApprovedTechniqueText(text, diagnostics, String(note.sourceNoteId));
    }

    const sectionMode = resolveSectionModeAtPosition({
      instrumentId: note.instrumentId as import("@/types/orchestralScore").InstrumentId,
      position: note.globalStart,
      divisiStructures: input.divisiStructures,
      measureOrder: input.measureOrder,
      diagnostics,
    });

    if (
      relations.legatoFromPrevious &&
      profile.legatoPolicy.slurOverlapRatio <= 0
    ) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LEGATO_MAPPING_UNSUPPORTED,
          "info",
          `Slur legato overlap disabled for note "${String(note.sourceNoteId)}"`,
          [String(note.sourceNoteId)]
        )
      );
    }

    const releaseTrimRatio =
      profile.legatoPolicy.slurOverlapRatio *
      (relations.legatoToNext ? 1 : 0);

    interpreted.push(
      Object.freeze({
        eventId: note.eventId,
        sourceNoteId: note.sourceNoteId,
        instrumentId: note.instrumentId,
        startOffset: note.startOffset,
        performedDuration,
        soundingPitch,
        expression,
        velocity: expressionToVelocity(expression),
        gateRatio: articulationParams.gateRatio,
        attackEmphasis: articulationParams.attackEmphasis,
        releaseBehavior: articulationParams.releaseBehavior,
        attackDelayRatio: relations.tiedFromPrevious
          ? 1
          : articulationParams.attackDelayRatio,
        releaseTrimRatio,
        tiedFromPrevious: relations.tiedFromPrevious,
        tiedToNext: relations.tiedToNext,
        legatoFromPrevious: relations.legatoFromPrevious,
        legatoToNext: relations.legatoToNext,
        articulations: Object.freeze([...note.articulations]),
        techniqueTags: Object.freeze(techniqueTags),
        expressionTextTags: Object.freeze(textTags.expressionTextTags),
        sectionMode,
        pedal,
        ottava,
        tremolo,
        arpeggio,
        glissando,
        tuplet: relations.tuplet,
      })
    );
  }

  const id = derivedPlaybackInterpretationId(
    String(projection.id),
    String(profile.id),
    projection.sourceFingerprint
  );

  return Object.freeze({
    id,
    projectionId: projection.id,
    profileId: profile.id,
    sourceFingerprint: projection.sourceFingerprint,
    events: Object.freeze(interpreted),
    diagnostics: sortPlaybackDiagnostics(diagnostics),
  });
}

export function interpretationIsDeterministic(
  a: PlaybackInterpretation,
  b: PlaybackInterpretation
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
