/**
 * Phase 3H.2 — Analyze instrument removal impact before planning.
 */

import type { Tracks, Note } from "@/types/music";
import type {
  InstrumentDefinition,
  InstrumentId,
  StaffId,
} from "@/types/orchestralScore";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  orderedInstruments,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";

export type InstrumentRemovalAnalysis = {
  instrumentId: InstrumentId;
  ownedStaffIds: readonly StaffId[];
  ownedNoteIds: readonly string[];
  ownedNotes: readonly Note[];
  noteRoutingIds: readonly string[];
  voiceRoutingIds: readonly string[];
  relationTargetIds: readonly string[];
  expressiveMarkIds: readonly string[];
  performanceMarkIds: readonly string[];
  instrumentChangeRefs: readonly string[];
  doublingRefs: readonly string[];
  isActiveCurrentPart: boolean;
  extractedPartAvailable: boolean;
  visibleSiblingCount: number;
  systemTopologyImpact: {
    removedStaffCount: number;
    affectedGroupIds: readonly string[];
    remainingInstrumentCount: number;
  };
  hasCanonicalContent: boolean;
  hasDependentMetadata: boolean;
};

function allNotes(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function staffIdsOwnedBy(
  topology: ScoreTopologySnapshot,
  instrumentId: InstrumentId
): StaffId[] {
  return topology.staves
    .filter((s) => String(s.instrumentId) === String(instrumentId))
    .map((s) => s.id);
}

function noteMatchesInstrument(
  note: Note,
  instrument: InstrumentDefinition
): boolean {
  const raw = (note.instrument ?? "").toLowerCase();
  if (!raw) return false;
  const template = resolveCanonicalInstrumentId(instrument.templateKey).toLowerCase();
  const legacy = resolveCanonicalInstrumentId(
    instrument.legacyTrackId ?? instrument.templateKey
  ).toLowerCase();
  const id = String(instrument.id).toLowerCase();
  return (
    raw === template ||
    raw === legacy ||
    raw === id ||
    raw === instrument.displayName.toLowerCase()
  );
}

function collectRelationIdsTouchingNotes(
  state: CommandBusHistoryState,
  noteIdSet: ReadonlySet<string>
): string[] {
  const ids: string[] = [];
  for (const [id, tie] of Object.entries(state.ties?.ties ?? {})) {
    if (
      noteIdSet.has(String(tie.fromNoteId)) ||
      noteIdSet.has(String(tie.toNoteId))
    ) {
      ids.push(id);
    }
  }
  for (const [id, slur] of Object.entries(state.slurs?.slurs ?? {})) {
    if (
      noteIdSet.has(String(slur.startNoteId)) ||
      noteIdSet.has(String(slur.endNoteId))
    ) {
      ids.push(id);
    }
  }
  for (const [id, tuplet] of Object.entries(state.tuplets?.tuplets ?? {})) {
    const members = (tuplet.noteIds ?? []).map(String);
    if (members.some((n: string) => noteIdSet.has(n))) ids.push(id);
  }
  for (const [id, beam] of Object.entries(state.beamOverrides?.overrides ?? {})) {
    const members = (beam.noteIds ?? []).map(String);
    if (members.some((n: string) => noteIdSet.has(n))) ids.push(id);
  }
  for (const [id, group] of Object.entries(state.crossStaffBeams?.groups ?? {})) {
    const members = (group.noteIds ?? []).map(String);
    if (members.some((n: string) => noteIdSet.has(n))) ids.push(id);
  }
  return ids;
}

function collectExpressiveIds(
  state: CommandBusHistoryState,
  noteIdSet: ReadonlySet<string>,
  staffIdSet: ReadonlySet<string>
): string[] {
  const ids: string[] = [];
  const expressive = state.expressiveMarks;
  if (!expressive) return ids;
  for (const [id, art] of Object.entries(expressive.articulations ?? {})) {
    const target = art.target;
    if (target?.type === "note" && noteIdSet.has(String(target.noteId))) {
      ids.push(id);
    } else if (target?.type === "chord") {
      if ((target.noteIds ?? []).some((n) => noteIdSet.has(String(n)))) {
        ids.push(id);
      }
    }
  }
  for (const [id, dyn] of Object.entries(expressive.dynamics ?? {})) {
    if (staffIdSet.has(String(dyn.anchor?.staffId ?? ""))) ids.push(id);
  }
  for (const [id, hp] of Object.entries(expressive.hairpins ?? {})) {
    if (staffIdSet.has(String(hp.staffId ?? ""))) ids.push(id);
  }
  for (const [id, txt] of Object.entries(expressive.expressionTexts ?? {})) {
    if (staffIdSet.has(String(txt.anchor?.staffId ?? ""))) ids.push(id);
  }
  return ids;
}

function pitchedTargetTouches(
  target: { type: string; noteId?: unknown; noteIds?: readonly unknown[] } | undefined,
  noteIdSet: ReadonlySet<string>
): boolean {
  if (!target) return false;
  if (target.type === "note") return noteIdSet.has(String(target.noteId));
  if (target.type === "chord") {
    return (target.noteIds ?? []).some((n) => noteIdSet.has(String(n)));
  }
  return false;
}

function collectPerformanceIds(
  state: CommandBusHistoryState,
  noteIdSet: ReadonlySet<string>,
  staffIdSet: ReadonlySet<string>
): string[] {
  const ids: string[] = [];
  const perf = state.performanceMarks;
  if (!perf) return ids;
  for (const [id, pedal] of Object.entries(perf.pedals ?? {})) {
    if (staffIdSet.has(String(pedal.staffId ?? ""))) ids.push(id);
  }
  for (const [id, ott] of Object.entries(perf.ottavas ?? {})) {
    if (staffIdSet.has(String(ott.staffId ?? ""))) ids.push(id);
  }
  for (const [id, trem] of Object.entries(perf.tremolos ?? {})) {
    if (trem.mark === "singleTremolo") {
      if (pitchedTargetTouches(trem.target, noteIdSet)) ids.push(id);
    } else if (trem.mark === "betweenTremolo") {
      if (
        pitchedTargetTouches(trem.firstTarget, noteIdSet) ||
        pitchedTargetTouches(trem.secondTarget, noteIdSet)
      ) {
        ids.push(id);
      }
    }
  }
  for (const [id, arp] of Object.entries(perf.arpeggios ?? {})) {
    if ((arp.targetNoteIds ?? []).some((n) => noteIdSet.has(String(n)))) {
      ids.push(id);
    }
  }
  for (const [id, gliss] of Object.entries(perf.glissandos ?? {})) {
    if (
      noteIdSet.has(String(gliss.fromNoteId)) ||
      noteIdSet.has(String(gliss.toNoteId))
    ) {
      ids.push(id);
    }
  }
  return ids;
}

export function analyzeInstrumentRemoval(input: {
  topology: Readonly<ScoreTopologySnapshot>;
  state: CommandBusHistoryState;
  instrumentId: InstrumentId;
  activeInstrumentId?: string | null;
  activeTrack?: string | null;
}): InstrumentRemovalAnalysis | null {
  const instrument = input.topology.instruments.find(
    (i) => String(i.id) === String(input.instrumentId)
  );
  if (!instrument) return null;

  const ownedStaffIds = staffIdsOwnedBy(input.topology, input.instrumentId);
  const staffIdSet = new Set(ownedStaffIds.map(String));

  const routing: NoteRoutingState =
    input.state.noteRouting ?? { assignments: {} };
  const notesByRouting: Note[] = [];
  const notesByLegacy: Note[] = [];
  const all = allNotes(input.state.tracks);

  for (const note of all) {
    const assignment = routing.assignments?.[String(note.id)];
    if (assignment && staffIdSet.has(String(assignment.staffId))) {
      notesByRouting.push(note);
      continue;
    }
    if (noteMatchesInstrument(note, instrument)) {
      notesByLegacy.push(note);
    }
  }

  const ownedNotes = [...notesByRouting, ...notesByLegacy];
  const ownedNoteIds = [
    ...new Set(ownedNotes.map((n) => String(n.id))),
  ];
  const noteIdSet = new Set(ownedNoteIds);

  const noteRoutingIds = Object.keys(routing.assignments ?? {}).filter((id) => {
    const a = routing.assignments![id];
    return noteIdSet.has(id) || (a && staffIdSet.has(String(a.staffId)));
  });

  const voiceRoutingIds = Object.keys(
    input.state.voiceRouting?.assignments ?? {}
  ).filter((id) => noteIdSet.has(id));

  const relationTargetIds = collectRelationIdsTouchingNotes(
    input.state,
    noteIdSet
  );
  const expressiveMarkIds = collectExpressiveIds(
    input.state,
    noteIdSet,
    staffIdSet
  );
  const performanceMarkIds = collectPerformanceIds(
    input.state,
    noteIdSet,
    staffIdSet
  );

  const affectedGroupIds = input.topology.groups
    .filter((g) =>
      g.staffIds.some((sid) => staffIdSet.has(String(sid)))
    )
    .map((g) => String(g.id));

  const ordered = orderedInstruments(input.topology);
  const visibleSiblingCount = ordered.filter(
    (i) => i.visible && String(i.id) !== String(input.instrumentId)
  ).length;

  const activeCanon = resolveCanonicalInstrumentId(
    String(input.activeInstrumentId ?? input.activeTrack ?? "")
  );
  const isActiveCurrentPart =
    String(input.activeInstrumentId ?? "") === String(input.instrumentId) ||
    activeCanon === resolveCanonicalInstrumentId(instrument.templateKey) ||
    activeCanon ===
      resolveCanonicalInstrumentId(instrument.legacyTrackId ?? "") ||
    String(input.activeTrack ?? "") === String(instrument.legacyTrackId) ||
    String(input.activeTrack ?? "") === instrument.templateKey;

  const hasCanonicalContent = ownedNoteIds.length > 0;
  const hasDependentMetadata =
    noteRoutingIds.length > 0 ||
    voiceRoutingIds.length > 0 ||
    relationTargetIds.length > 0 ||
    expressiveMarkIds.length > 0 ||
    performanceMarkIds.length > 0;

  return {
    instrumentId: input.instrumentId,
    ownedStaffIds,
    ownedNoteIds,
    ownedNotes,
    noteRoutingIds,
    voiceRoutingIds,
    relationTargetIds,
    expressiveMarkIds,
    performanceMarkIds,
    instrumentChangeRefs: [],
    doublingRefs: [],
    isActiveCurrentPart,
    extractedPartAvailable: instrument.visible,
    visibleSiblingCount,
    systemTopologyImpact: {
      removedStaffCount: ownedStaffIds.length,
      affectedGroupIds,
      remainingInstrumentCount: ordered.length - 1,
    },
    hasCanonicalContent,
    hasDependentMetadata,
  };
}
