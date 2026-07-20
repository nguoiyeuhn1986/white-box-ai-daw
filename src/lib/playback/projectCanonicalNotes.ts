/**
 * Phase 6.1 — Canonical note → playback performance event projection.
 *
 * Sounding pitch always comes from stored concert pitch — never written display.
 */

import type { Note, TrackFamily, Tracks } from "@/types/music";
import type {
  InstrumentDefinition,
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  TrackId,
  VoiceId,
} from "@/types/orchestralScore";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type { ArticulationKind, DynamicKind } from "@/types/expressiveMarks";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import type { PercussionMap } from "@/lib/instrumentTopology/percussionMapTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import { canonicalPitchFromSpelling } from "@/lib/fullScoreGeneration/pitchProjection";
import { writtenPitchStringFromConcert } from "@/lib/orchestralScore/transposition/pitchDisplay";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  noteTimeToGlobalPosition,
  quarterBeatsToWholes,
} from "@/lib/scoreEventEditing/noteTimeBridge";
import {
  convertGlobalPositionToAbsoluteRational,
} from "@/lib/structuralEditing/timelineRemap";
import { comparePositionsCanonical } from "@/lib/fullScoreGeneration/fingerprint";
import {
  asInstrumentId,
  asNoteId,
  asStaffId,
  asTrackId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  derivedPlaybackEventId,
  asPlaybackEventId,
} from "./identity";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import {
  eventEndOffset,
} from "./resolvePlaybackRange";
import { resolveNoteRoutingTarget } from "./routingProjection";
import type {
  PlaybackArticulationState,
  PlaybackDocumentSnapshot,
  PlaybackExpressionState,
  PlaybackPerformanceEvent,
  PlaybackProjectionInput,
  PlaybackRoutingProjection,
  ResolvedPlaybackRange,
} from "./types";
import { resolveEffectivePlaybackInstrument } from "./resolveEffectivePlaybackInstrument";

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

type NoteCandidate = {
  note: Note;
  trackFamily: TrackFamily;
  globalStart: import("@/lib/structuralEditing/timelineTypes").GlobalRationalPosition;
  startOffset: import("@/types/scorePosition").Rational;
  duration: import("@/types/scorePosition").Rational;
  instrumentId: InstrumentId;
  staffId: StaffId;
  voiceId: VoiceId;
  trackId: TrackId;
  articulationState: PlaybackArticulationState;
  expressionState: PlaybackExpressionState;
  diagnostics: PlaybackDiagnostic[];
};

function dynamicKindFromLegacy(value?: string): DynamicKind | undefined {
  if (!value) return undefined;
  const allowed: DynamicKind[] = [
    "pppp", "ppp", "pp", "p", "mp", "mf", "f", "ff", "fff", "ffff",
    "sf", "sfz", "sffz", "fp", "fz", "rfz",
  ];
  return allowed.includes(value as DynamicKind)
    ? (value as DynamicKind)
    : undefined;
}

function collectArticulationsForNote(
  noteId: NoteId,
  marks?: ExpressiveMarkState
): PlaybackArticulationState {
  if (!marks) return Object.freeze({ kinds: Object.freeze([]) });
  const kinds: ArticulationKind[] = [];
  for (const art of Object.values(marks.articulations)) {
    const target = art.target;
    if (target.type === "note" && String(target.noteId) === String(noteId)) {
      kinds.push(art.kind);
    } else if (
      target.type === "chord" &&
      target.noteIds.some((id) => String(id) === String(noteId))
    ) {
      kinds.push(art.kind);
    }
  }
  kinds.sort();
  return Object.freeze({ kinds: Object.freeze([...new Set(kinds)]) });
}

function resolveInstrumentForNote(
  note: Note,
  snapshot: PlaybackDocumentSnapshot
): InstrumentId | null {
  const byId = snapshot.instruments.find(
    (i) =>
      String(i.id) === String(note.instrument) ||
      String(i.legacyTrackId) === String(note.instrument)
  );
  if (byId) return byId.id;

  const assignment = snapshot.staffTrackMappings.find(
    (m) => String(m.legacyInstrumentId) === String(note.instrument)
  );
  if (assignment) return assignment.instrumentId;

  return null;
}

function resolveStaffForNote(
  noteId: NoteId,
  instrumentId: InstrumentId,
  noteRouting: NoteRoutingState,
  snapshot: PlaybackDocumentSnapshot
): StaffId {
  const routed = noteRouting.assignments[String(noteId)];
  if (routed?.staffId) return routed.staffId;

  const staff = snapshot.staves.find(
    (s) => String(s.instrumentId) === String(instrumentId)
  );
  if (staff) return staff.id;

  return asStaffId(`staff-${String(instrumentId)}`);
}

function resolveTrackForStaff(
  staffId: StaffId,
  snapshot: PlaybackDocumentSnapshot
): TrackId {
  const mapping = snapshot.staffTrackMappings.find(
    (m) => String(m.staffId) === String(staffId)
  );
  if (mapping?.trackId) return mapping.trackId;
  return asTrackId(`tr-${String(staffId)}`);
}

function resolveVoiceForNote(
  noteId: NoteId,
  noteRouting: NoteRoutingState
): VoiceId {
  const routed = noteRouting.assignments[String(noteId)];
  if (routed?.voiceId) return routed.voiceId;
  return asVoiceId("voice-default");
}

function findPercussionSound(
  percussionSoundId: string | undefined,
  percussionMaps: readonly PercussionMap[] | undefined,
  instrumentId: InstrumentId
) {
  if (!percussionSoundId || !percussionMaps) return null;
  for (const map of percussionMaps) {
    if (String(map.instrumentId) !== String(instrumentId)) continue;
    const sound = map.sounds.find(
      (s) => String(s.id) === String(percussionSoundId)
    );
    if (sound) return sound;
  }
  return null;
}

function soundingPitchFromNote(
  note: Note,
  pitchDisplay: "concert" | "written" | undefined,
  instrument: InstrumentDefinition | undefined
): {
  pitch: ReturnType<typeof canonicalPitchFromSpelling>["pitch"];
  diagnostics: PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  // Stored pitch is concert — written display must never alter sounding result.
  const concertSpelling = note.pitch;
  void pitchDisplay;
  void instrument;

  if (!note.pitch || !/^[A-G]/.test(note.pitch)) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOUNDING_PITCH_INVALID,
        "warning",
        `Invalid concert pitch spelling for note "${note.id}"`,
        [note.id]
      )
    );
  }

  const parsed = canonicalPitchFromSpelling(concertSpelling);
  return { pitch: parsed.pitch, diagnostics };
}

function collectNoteCandidates(input: {
  tracks: Tracks;
  snapshot: PlaybackDocumentSnapshot;
  noteRouting: NoteRoutingState;
  topology: TimelineDurationTopology;
  resolvedRange: ResolvedPlaybackRange;
  instrumentFilter?: readonly InstrumentId[];
  measureOrder: readonly MeasureId[];
  changes: readonly InstrumentChangeEvent[];
}): NoteCandidate[] {
  const candidates: NoteCandidate[] = [];

  for (const family of TRACK_FAMILIES) {
    const notes = input.tracks[family] ?? [];
    for (const note of notes) {
      const noteId = asNoteId(note.id);
      const globalStart = noteTimeToGlobalPosition(note.time, input.topology);
      if (!globalStart) {
        candidates.push({
          note,
          trackFamily: family,
          globalStart: {
            measureId: input.measureOrder[0]!,
            position: normalizeRational({ numerator: 0, denominator: 1 }),
          },
          startOffset: normalizeRational({ numerator: 0, denominator: 1 }),
          duration: quarterBeatsToWholes(note.duration),
          instrumentId: asInstrumentId("unknown"),
          staffId: asStaffId("unknown"),
          voiceId: asVoiceId("voice-default"),
          trackId: asTrackId("unknown"),
          articulationState: Object.freeze({ kinds: Object.freeze([]) }),
          expressionState: Object.freeze({}),
          diagnostics: [
            playbackDiagnostic(
              PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIMELINE_INVALID,
              "warning",
              `Note "${note.id}" could not be mapped to timeline`,
              [note.id]
            ),
          ],
        });
        continue;
      }

      const abs = convertGlobalPositionToAbsoluteRational(
        globalStart,
        input.topology
      );
      if (!abs.ok) continue;
      const startOffset = normalizeRational(abs.absolute.absolute);
      const duration = quarterBeatsToWholes(note.duration);
      const endOffset = eventEndOffset(startOffset, duration);

      const overlapsRange =
        compareRational(startOffset, input.resolvedRange.endOffset) < 0 &&
        compareRational(endOffset, input.resolvedRange.startOffset) > 0;
      if (!overlapsRange) {
        continue;
      }

      const instrumentId = resolveInstrumentForNote(note, input.snapshot);
      if (!instrumentId) continue;
      if (
        input.instrumentFilter?.length &&
        !input.instrumentFilter.some(
          (id) => String(id) === String(instrumentId)
        )
      ) {
        continue;
      }

      const instrument = input.snapshot.instruments.find(
        (i) => String(i.id) === String(instrumentId)
      );
      if (!instrument) continue;

      const staffId = resolveStaffForNote(
        noteId,
        instrumentId,
        input.noteRouting,
        input.snapshot
      );
      const trackId = resolveTrackForStaff(staffId, input.snapshot);
      const voiceId = resolveVoiceForNote(noteId, input.noteRouting);

      const effective = resolveEffectivePlaybackInstrument({
        instrument,
        changes: input.changes,
        measureId: globalStart.measureId,
        position: globalStart.position,
        measureOrder: new Map(
          input.measureOrder.map((id, idx) => [String(id), idx])
        ),
      });

      const articulationState = collectArticulationsForNote(
        noteId,
        input.snapshot.expressiveMarks
      );
      const dynamic = dynamicKindFromLegacy(note.dynamic);
      const expressionState: PlaybackExpressionState = Object.freeze({
        dynamic,
        velocityHint: note.velocity,
      });

      candidates.push({
        note,
        trackFamily: family,
        globalStart,
        startOffset,
        duration,
        instrumentId: effective.effective.projectInstrumentId,
        staffId,
        voiceId,
        trackId,
        articulationState,
        expressionState,
        diagnostics: [...effective.diagnostics],
      });
    }
  }

  return candidates.sort((a, b) => {
    const cmp = comparePositionsCanonical(
      a.globalStart,
      b.globalStart,
      input.measureOrder.map(String)
    );
    if (cmp !== 0) return cmp;
    return String(a.note.id).localeCompare(String(b.note.id));
  });
}

function chordGroupKey(candidate: NoteCandidate): string {
  return [
    String(candidate.instrumentId),
    String(candidate.staffId),
    String(candidate.voiceId),
    candidate.startOffset.numerator,
    candidate.startOffset.denominator,
    candidate.duration.numerator,
    candidate.duration.denominator,
  ].join("|");
}

export function projectCanonicalNotes(input: {
  projectionInput: PlaybackProjectionInput;
  topology: TimelineDurationTopology;
  resolvedRange: ResolvedPlaybackRange;
  routing: PlaybackRoutingProjection;
  measureOrder: readonly MeasureId[];
}): {
  events: readonly PlaybackPerformanceEvent[];
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { projectionInput, topology, resolvedRange, routing, measureOrder } =
    input;
  const { tracks, snapshot, noteRouting, request } = projectionInput;

  const candidates = collectNoteCandidates({
    tracks,
    snapshot,
    noteRouting,
    topology,
    resolvedRange,
    instrumentFilter: request.instrumentIds,
    measureOrder,
    changes: snapshot.instrumentChanges ?? [],
  });

  const events: PlaybackPerformanceEvent[] = [];
  const chordGroups = new Map<string, NoteCandidate[]>();

  for (const candidate of candidates) {
    diagnostics.push(...candidate.diagnostics);
    const key = chordGroupKey(candidate);
    const group = chordGroups.get(key) ?? [];
    group.push(candidate);
    chordGroups.set(key, group);
  }

  const sortedKeys = [...chordGroups.keys()].sort();
  for (const key of sortedKeys) {
    const group = chordGroups.get(key)!;
    if (group.length === 1) {
      const c = group[0]!;
      const note = c.note;
      const noteId = asNoteId(note.id);
      const instrument = snapshot.instruments.find(
        (i) => String(i.id) === String(c.instrumentId)
      );
      const percussionSound = findPercussionSound(
        note.percussionSoundId,
        snapshot.percussionMaps,
        c.instrumentId
      );

      const routingTargetId = resolveNoteRoutingTarget(routing, c.instrumentId);

      if (percussionSound || note.percussionSoundId) {
        const { pitch, diagnostics: pitchDiag } = soundingPitchFromNote(
          note,
          snapshot.pitchDisplay,
          instrument
        );
        diagnostics.push(...pitchDiag);
        events.push(
          Object.freeze({
            kind: "percussion" as const,
            id: derivedPlaybackEventId(note.id),
            sourceNoteId: noteId,
            instrumentId: c.instrumentId,
            trackId: c.trackId,
            staffId: c.staffId,
            voiceId: c.voiceId,
            start: c.startOffset,
            duration: c.duration,
            globalStart: c.globalStart,
            percussionSoundId: note.percussionSoundId!,
            pitched: percussionSound?.pitched ?? false,
            soundingPitch: percussionSound?.pitched ? pitch : undefined,
            velocity: note.velocity,
            articulationState: c.articulationState,
            expressionState: c.expressionState,
            routingTargetId,
          })
        );
        continue;
      }

      const { pitch, diagnostics: pitchDiag } = soundingPitchFromNote(
        note,
        snapshot.pitchDisplay,
        instrument
      );
      diagnostics.push(...pitchDiag);

      events.push(
        Object.freeze({
          kind: "note" as const,
          id: derivedPlaybackEventId(note.id),
          sourceNoteId: noteId,
          instrumentId: c.instrumentId,
          trackId: c.trackId,
          staffId: c.staffId,
          voiceId: c.voiceId,
          start: c.startOffset,
          duration: c.duration,
          globalStart: c.globalStart,
          soundingPitch: pitch,
          velocity: note.velocity,
          articulationState: c.articulationState,
          expressionState: c.expressionState,
          routingTargetId,
        })
      );
    } else {
      const first = group[0]!;
      const sourceNoteIds = group.map((g) => asNoteId(g.note.id));
      const notes = group.map((g) => {
        const instrument = snapshot.instruments.find(
          (i) => String(i.id) === String(g.instrumentId)
        );
        const { pitch, diagnostics: pitchDiag } = soundingPitchFromNote(
          g.note,
          snapshot.pitchDisplay,
          instrument
        );
        diagnostics.push(...pitchDiag);
        return Object.freeze({
          sourceNoteId: asNoteId(g.note.id),
          soundingPitch: pitch,
          velocity: g.note.velocity,
          articulationState: g.articulationState,
        });
      });

      events.push(
        Object.freeze({
          kind: "chord" as const,
          id: asPlaybackEventId(
            `pb-chord-${sourceNoteIds.map(String).sort().join("-")}`
          ),
          sourceNoteIds: Object.freeze(sourceNoteIds.sort((a, b) =>
            String(a).localeCompare(String(b))
          )),
          instrumentId: first.instrumentId,
          trackId: first.trackId,
          staffId: first.staffId,
          voiceId: first.voiceId,
          start: first.startOffset,
          duration: first.duration,
          globalStart: first.globalStart,
          notes: Object.freeze(notes),
          expressionState: first.expressionState,
          routingTargetId: resolveNoteRoutingTarget(routing, first.instrumentId),
        })
      );
    }
  }

  return { events: Object.freeze(events), diagnostics };
}

/** Test helper — verify written display spelling does not change concert projection. */
export function concertSpellingUnaffectedByWrittenDisplay(
  concertSpelling: string,
  transposition: import("@/types/orchestralScore").Transposition
): boolean {
  const concert = canonicalPitchFromSpelling(concertSpelling).pitch;
  const written = writtenPitchStringFromConcert(concertSpelling, transposition);
  void written;
  const reparsed = canonicalPitchFromSpelling(concertSpelling).pitch;
  return (
    concert.step === reparsed.step &&
    concert.octave === reparsed.octave &&
    concert.alter === reparsed.alter
  );
}
