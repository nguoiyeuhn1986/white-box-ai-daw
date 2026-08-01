import type { Note, Tracks } from "@/types/music";
import type {
  InstrumentDefinition,
  InstrumentFamily,
  InstrumentId,
  NoteId,
  OrchestralScoreDocument,
  PartId,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import { asNoteId } from "@/types/orchestralScore";
import {
  resolveInstrumentTransposition,
  resolveInstrumentTranspositionSource,
} from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import type {
  OrchestralRenderOptions,
  RenderStaff,
} from "@/lib/engraving/orchestralRenderModel";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { isTwoStaffInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { getStaffsForInstrument } from "@/lib/orchestralScore/selectors/documentSelectors";

type StaffCandidate = {
  staff: StaffDefinition;
  instrument: InstrumentDefinition;
  mappingTrackId?: RenderStaff["trackId"];
};

function collectAllNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function staffRole(
  instrument: InstrumentDefinition,
  staff: StaffDefinition
): RenderStaff["role"] {
  return (
    instrument.staffTemplates.find((t) => t.staffIndex === staff.staffIndex)?.role ??
    "main"
  );
}

function isTemplateVisible(
  instrument: InstrumentDefinition,
  staff: StaffDefinition,
  layoutSettings: OrchestralScoreDocument["layoutSettings"]
): boolean {
  if (layoutSettings.showAllStaves) {
    return true;
  }
  return instrument.visible && staff.visible;
}

function buildStaffCandidates(document: OrchestralScoreDocument): StaffCandidate[] {
  const candidates: StaffCandidate[] = [];

  for (const staff of document.staves) {
    const instrument = document.instruments.find((i) => i.id === staff.instrumentId);
    if (!instrument) continue;
    if (!isTemplateVisible(instrument, staff, document.layoutSettings)) continue;

    const mapping = document.staffTrackMappings.find((m) => m.staffId === staff.id);
    candidates.push({
      staff,
      instrument,
      mappingTrackId: mapping?.trackId,
    });
  }

  return candidates.sort((a, b) => {
    if (a.instrument.scoreOrder !== b.instrument.scoreOrder) {
      return a.instrument.scoreOrder - b.instrument.scoreOrder;
    }
    return a.staff.staffIndex - b.staff.staffIndex;
  });
}

function notesByStaffId(
  document: OrchestralScoreDocument,
  tracks: Tracks
): Map<StaffId, NoteId[]> {
  const map = new Map<StaffId, NoteId[]>();

  for (const note of collectAllNotes(tracks)) {
    const staffId = resolveStaffForNote(note, document, document.noteRouting);
    if (!staffId) continue;
    const noteId = asNoteId(note.id);
    const bucket = map.get(staffId) ?? [];
    bucket.push(noteId);
    map.set(staffId, bucket);
  }

  return map;
}

function pairedStaffIds(
  document: OrchestralScoreDocument,
  instrument: InstrumentDefinition
): StaffId[] {
  return getStaffsForInstrument(document, instrument.id)
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((s) => s.id);
}

function applyHideEmptyStaves(
  document: OrchestralScoreDocument,
  candidates: StaffCandidate[],
  notesForStaff: Map<StaffId, NoteId[]>
): StaffCandidate[] {
  if (!document.layoutSettings.hideEmptyStaves) {
    return candidates;
  }

  // An empty but valid score still needs a real notation surface. Hiding
  // every empty staff would incorrectly turn it into a renderer fallback.
  if (notesForStaff.size === 0 || [...notesForStaff.values()].every((ids) => ids.length === 0)) {
    return candidates;
  }

  const candidateIds = new Set(candidates.map((c) => c.staff.id));
  const keep = new Set<StaffId>();

  for (const candidate of candidates) {
    const noteIds = notesForStaff.get(candidate.staff.id) ?? [];
    if (noteIds.length > 0) {
      keep.add(candidate.staff.id);
      if (isTwoStaffInstrument(candidate.instrument)) {
        for (const pairedId of pairedStaffIds(document, candidate.instrument)) {
          if (candidateIds.has(pairedId)) {
            keep.add(pairedId);
          }
        }
      }
    }
  }

  return candidates.filter((c) => keep.has(c.staff.id));
}

function filterByViewMode(
  document: OrchestralScoreDocument,
  candidates: StaffCandidate[],
  options: OrchestralRenderOptions
): StaffCandidate[] {
  const mode =
    options.mode ?? document.layoutSettings.defaultView ?? "fullScore";

  if (mode === "fullScore") {
    return candidates;
  }

  if (mode === "selectedFamily") {
    const family = options.selectedFamily;
    if (!family) {
      return candidates;
    }

    const matched = candidates.filter((c) => c.instrument.family === family);
    const expanded = new Set<StaffId>();

    for (const candidate of matched) {
      expanded.add(candidate.staff.id);
      if (isTwoStaffInstrument(candidate.instrument)) {
        for (const pairedId of pairedStaffIds(document, candidate.instrument)) {
          expanded.add(pairedId);
        }
      }
    }

    return candidates.filter((c) => expanded.has(c.staff.id));
  }

  const instrumentId = options.selectedInstrumentId;
  const partMapping = options.selectedPartId
    ? document.staffTrackMappings.find((m) => m.partId === options.selectedPartId)
    : undefined;

  if (!instrumentId && !partMapping) {
    return candidates;
  }

  const targetInstrumentId = instrumentId ?? partMapping?.instrumentId;
  if (!targetInstrumentId) {
    return candidates;
  }

  const instrument = document.instruments.find((i) => i.id === targetInstrumentId);
  if (!instrument) {
    return candidates;
  }

  const allowed = new Set(pairedStaffIds(document, instrument));
  if (partMapping) {
    allowed.clear();
    allowed.add(partMapping.staffId);
    if (isTwoStaffInstrument(instrument)) {
      for (const pairedId of pairedStaffIds(document, instrument)) {
        allowed.add(pairedId);
      }
    }
  }

  return candidates.filter((c) => allowed.has(c.staff.id));
}

function toRenderStaff(
  candidate: StaffCandidate,
  noteIds: NoteId[]
): RenderStaff {
  return {
    staffId: candidate.staff.id,
    instrumentId: candidate.instrument.id,
    trackId: candidate.mappingTrackId,
    displayName: candidate.instrument.displayName,
    shortName: candidate.instrument.shortName,
    family: candidate.instrument.family,
    scoreOrder: candidate.instrument.scoreOrder,
    staffIndex: candidate.staff.staffIndex,
    clef: candidate.staff.defaultClef,
    visible: true,
    role: staffRole(candidate.instrument, candidate.staff),
    noteIds,
    transposition: resolveInstrumentTransposition(candidate.instrument),
    transpositionSource: resolveInstrumentTranspositionSource(candidate.instrument),
  };
}

export function resolveVisibleStaves(
  document: OrchestralScoreDocument,
  tracks: Tracks,
  options: OrchestralRenderOptions = {}
): RenderStaff[] {
  const notesForStaff = notesByStaffId(document, tracks);
  let candidates = buildStaffCandidates(document);
  candidates = filterByViewMode(document, candidates, options);
  candidates = applyHideEmptyStaves(document, candidates, notesForStaff);

  return candidates.map((candidate) =>
    toRenderStaff(candidate, notesForStaff.get(candidate.staff.id) ?? [])
  );
}

export function findInstrumentById(
  document: OrchestralScoreDocument,
  instrumentId: InstrumentId
): InstrumentDefinition | undefined {
  return document.instruments.find((i) => i.id === instrumentId);
}

export function findStaffDefinition(
  document: OrchestralScoreDocument,
  staffId: StaffId
): StaffDefinition | undefined {
  return document.staves.find((s) => s.id === staffId);
}

export function resolveFamilyForPart(
  document: OrchestralScoreDocument,
  partId: PartId
): InstrumentFamily | undefined {
  const mapping = document.staffTrackMappings.find((m) => m.partId === partId);
  if (!mapping) return undefined;
  return document.instruments.find((i) => i.id === mapping.instrumentId)?.family;
}
