import type { Note, Tracks } from "@/types/music";
import type {
  InstrumentDefinition,
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import { asNoteId } from "@/types/orchestralScore";
import type {
  NoteRoutingState,
  NoteStaffAssignment,
} from "@/types/noteRouting";
import { CURRENT_HEURISTIC_VERSION, emptyNoteRoutingState } from "@/types/noteRouting";
import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import { parsePitch } from "@/lib/pitchUtils";
import { TWO_STAFF_TEMPLATE_KEYS } from "@/lib/orchestralScore/templates/instrumentStaffTemplates";

const PIANO_SPLIT_MIDI_THRESHOLD = 60;

export function computeTracksContentFingerprint(tracks: Tracks): string {
  const payload = (["strings", "woodwinds", "brass", "percussion"] as const).flatMap(
    (family) =>
      tracks[family].map((n) => ({
        id: n.id,
        time: n.time,
        pitch: n.pitch,
        instrument: n.instrument,
        duration: n.duration,
      }))
  );
  return contentHash(payload);
}

export function findStaffForLegacyInstrument(
  document: Pick<OrchestralScoreDocument, "instruments" | "staves" | "staffTrackMappings">,
  legacyInstrumentId: string,
  staffIndex = 0
): StaffId | undefined {
  const instrument = document.instruments.find(
    (i) => i.legacyTrackId === legacyInstrumentId || i.templateKey === legacyInstrumentId
  );
  if (!instrument) {
    const mapping = document.staffTrackMappings.find(
      (m) => m.legacyInstrumentId === legacyInstrumentId
    );
    return mapping?.staffId;
  }
  return document.staves.find(
    (s) => s.instrumentId === instrument.id && s.staffIndex === staffIndex
  )?.id;
}

export function pianoSplitStaffIndex(note: Note): 0 | 1 {
  if (note.velocity === 0) return 0;
  try {
    const midi = parsePitch(note.pitch);
    return midi >= PIANO_SPLIT_MIDI_THRESHOLD ? 0 : 1;
  } catch {
    return 0;
  }
}

export function isTwoStaffInstrument(
  instrument: InstrumentDefinition | undefined
): boolean {
  if (!instrument) return false;
  return (
    TWO_STAFF_TEMPLATE_KEYS.has(instrument.templateKey) ||
    instrument.staffTemplates.length === 2
  );
}

export function provisionalStaffIndex(
  note: Note,
  instrument: InstrumentDefinition | undefined
): number {
  if (isTwoStaffInstrument(instrument)) {
    return pianoSplitStaffIndex(note);
  }
  return 0;
}

export function resolveStaffForNote(
  note: Note,
  document: Pick<OrchestralScoreDocument, "instruments" | "staves" | "staffTrackMappings">,
  routing: NoteRoutingState
): StaffId | undefined {
  const noteId = asNoteId(note.id);
  const existing = routing.assignments[noteId];

  if (existing?.origin === "explicit") {
    return existing.staffId;
  }

  if (
    existing?.origin === "heuristic" &&
    existing.heuristicVersion === CURRENT_HEURISTIC_VERSION &&
    !routing.staleHeuristicNoteIds.includes(noteId)
  ) {
    return existing.staffId;
  }

  const instrument = document.instruments.find(
    (i) =>
      i.legacyTrackId === note.instrument || i.templateKey === note.instrument
  );
  const staffIndex = provisionalStaffIndex(note, instrument);
  return findStaffForLegacyInstrument(document, note.instrument, staffIndex);
}

export function buildHeuristicAssignment(
  note: Note,
  staffId: StaffId
): NoteStaffAssignment {
  return {
    noteId: asNoteId(note.id),
    staffId,
    origin: "heuristic",
    heuristicVersion: CURRENT_HEURISTIC_VERSION,
  };
}

export function invalidateHeuristicRouting(
  routing: NoteRoutingState,
  newFingerprint: string
): NoteRoutingState {
  if (routing.contentFingerprint === newFingerprint) {
    return routing;
  }

  const staleHeuristicNoteIds = Object.values(routing.assignments)
    .filter((a) => a.origin === "heuristic")
    .map((a) => a.noteId);

  return {
    ...routing,
    contentFingerprint: newFingerprint,
    staleHeuristicNoteIds: [...new Set(staleHeuristicNoteIds)],
  };
}

export function buildInitialNoteRouting(
  tracks: Tracks,
  document: Pick<OrchestralScoreDocument, "instruments" | "staves" | "staffTrackMappings">
): NoteRoutingState {
  const fingerprint = computeTracksContentFingerprint(tracks);
  const assignments: Record<string, NoteStaffAssignment> = {};

  for (const note of [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ]) {
    const staffId = resolveStaffForNote(note, document, emptyNoteRoutingState());
    if (!staffId) continue;
    assignments[note.id] = buildHeuristicAssignment(note, staffId);
  }

  return {
    assignments,
    contentFingerprint: fingerprint,
    staleHeuristicNoteIds: [],
  };
}

export function refreshNoteRouting(
  tracks: Tracks,
  document: OrchestralScoreDocument,
  prior: NoteRoutingState
): NoteRoutingState {
  const fingerprint = computeTracksContentFingerprint(tracks);
  let routing = invalidateHeuristicRouting(prior, fingerprint);

  for (const note of [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ]) {
    const noteId = asNoteId(note.id);
    const existing = routing.assignments[noteId];

    if (existing?.origin === "explicit") continue;

    const needsRefresh =
      !existing ||
      existing.origin === "heuristic" &&
        (routing.staleHeuristicNoteIds.includes(noteId) ||
          existing.heuristicVersion !== CURRENT_HEURISTIC_VERSION);

    if (!needsRefresh) continue;

    const staffId = resolveStaffForNote(note, document, routing);
    if (!staffId) continue;

    routing = {
      ...routing,
      assignments: {
        ...routing.assignments,
        [noteId]: buildHeuristicAssignment(note, staffId),
      },
      staleHeuristicNoteIds: routing.staleHeuristicNoteIds.filter(
        (id) => id !== noteId
      ),
    };
  }

  return { ...routing, contentFingerprint: fingerprint };
}

export const CROSS_STAFF_SUPPORTED = false;
