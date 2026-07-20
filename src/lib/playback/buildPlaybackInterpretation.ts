/**
 * Phase 6.3 — Build notation-to-performance interpretation from projection.
 *
 * Pure derived layer — never mutates score notation or edit history.
 */

import type { NoteId } from "@/types/orchestralScore";
import type { ArticulationKind } from "@/types/expressiveMarks";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";
import {
  applyArticulationMappings,
} from "./defaultInterpretationProfile";
import {
  expressionToVelocity,
  resolveExpressionAtOffset,
} from "./dynamicInterpretation";
import {
  applyOttavaToPitch,
  resolveArpeggioForNote,
  resolveGlissandoForNote,
  resolveOttavaAtGlobalPosition,
  resolveOttavaAtOffset,
  resolvePedalFromControlEvents,
  resolvePedalAtOffset,
  resolveTremoloForNote,
} from "./interpretPerformanceMarks";
import {
  buildNoteRelationIndex,
  scaleDurationByArticulation,
} from "./interpretRelations";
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
import type {
  PlaybackNoteEvent,
  PlaybackPerformanceEvent,
} from "./types";
import { validateInterpretationProfile } from "./validateInterpretationProfile";

function compareOffsets(
  a: import("@/types/scorePosition").Rational,
  b: import("@/types/scorePosition").Rational
): number {
  const an = normalizeRational(a);
  const bn = normalizeRational(b);
  const cmp = an.numerator * bn.denominator - bn.numerator * an.denominator;
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

function mergeTechniqueTags(input: {
  controlEvents: readonly import("./types").PlaybackControlEvent[];
  instrumentId: string;
  offset: import("@/types/scorePosition").Rational;
  fromText: readonly string[];
}): string[] {
  const tags = new Set(input.fromText);
  for (const event of input.controlEvents) {
    if (event.controlKind !== "technique") continue;
    if (String(event.instrumentId) !== String(input.instrumentId)) continue;
    if (compareOffsets(event.offset, input.offset) !== 0) continue;
    tags.add(event.text);
  }
  return [...tags].sort();
}

type NoteInterpretSource = {
  eventId: InterpretedNoteParameters["eventId"];
  sourceNoteId: NoteId;
  instrumentId: string;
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
  const noteIds = noteSources.map((n) => n.sourceNoteId);
  const relationIndex = buildNoteRelationIndex({
    noteIds,
    tieState: input.tieState,
    slurState: input.slurState,
    tupletState: input.tupletState,
    diagnostics,
  });

  const pitchById = new Map<string, InterpretedNoteParameters["soundingPitch"]>();
  for (const note of noteSources) {
    pitchById.set(String(note.sourceNoteId), note.soundingPitch);
  }

  const interpreted: InterpretedNoteParameters[] = [];

  for (const note of noteSources) {
    const relations =
      relationIndex.get(String(note.sourceNoteId)) ?? {
        tiedFromPrevious: false,
        tiedToNext: false,
        legatoFromPrevious: false,
        legatoToNext: false,
      };

    if (relations.tiedFromPrevious && profile.legatoPolicy.tieSustain) {
      // Suppress re-attack; still emit interpreted parameters for scheduling.
    }

    const articulationParams = applyArticulationMappings(
      note.articulations,
      profile.articulationMappings,
      profile.timingPolicy
    );

    for (const kind of note.articulations) {
      if (!profile.articulationMappings[kind] && kind !== "staccato" && kind !== "staccatissimo" && kind !== "fermata") {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_ARTICULATION_UNSUPPORTED,
            "info",
            `Articulation "${kind}" uses timing-policy fallback`,
            [String(kind), String(note.sourceNoteId)]
          )
        );
      }
    }

    let expression = resolveExpressionAtOffset({
      offset: note.startOffset,
      controlEvents: projection.controlEvents,
      curve: profile.dynamicCurve,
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
    let soundingPitch = note.soundingPitch;
    if (ottava) {
      soundingPitch = applyOttavaToPitch(soundingPitch, ottava);
    }

    const pedal =
      resolvePedalFromControlEvents(projection.controlEvents, note.startOffset) ??
      resolvePedalAtOffset(
        input.performanceMarks,
        note.startOffset,
        input.topology
      );
    const tremolo = resolveTremoloForNote(
      input.performanceMarks,
      note.sourceNoteId,
      profile.ornamentPolicy
    );
    const arpeggio = resolveArpeggioForNote(
      input.performanceMarks,
      note.sourceNoteId,
      profile.ornamentPolicy
    );
    const glissando = resolveGlissandoForNote(
      input.performanceMarks,
      note.sourceNoteId,
      pitchById,
      profile.ornamentPolicy
    );

    const textTags = resolveExpressionTextTags({
      expressiveMarks: input.expressiveMarks,
      instrumentId: note.instrumentId as import("@/types/orchestralScore").InstrumentId,
      globalStart: note.globalStart,
    });
    const techniqueTags = mergeTechniqueTags({
      controlEvents: projection.controlEvents,
      instrumentId: note.instrumentId,
      offset: note.startOffset,
      fromText: textTags.techniqueTags,
    });

    const sectionMode = resolveSectionModeAtPosition({
      instrumentId: note.instrumentId as import("@/types/orchestralScore").InstrumentId,
      position: note.globalStart,
      divisiStructures: input.divisiStructures,
      measureOrder: input.measureOrder,
      diagnostics,
    });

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
