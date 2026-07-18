/**
 * Phase 3H.4 — Analyze auxiliary staff removal impact.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { Note } from "@/types/music";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";

export type AuxiliaryStaffRemovalAnalysis = {
  staff: StaffDefinition;
  instrument: InstrumentDefinition;
  ownedNoteIds: readonly string[];
  ownedNotes: readonly Note[];
  noteRoutingIds: readonly string[];
  staffScopedMarkIds: readonly string[];
  relationConflictIds: readonly string[];
  hasCanonicalContent: boolean;
  hasStaffScopedMarks: boolean;
  hasUnsafeCrossStaffRelations: boolean;
  isRemovableAuxiliary: boolean;
};

const AUX_TEMPLATE_ROLES = new Set(["auxiliary", "ossia", "percussion"]);

function allNotes(state: CommandBusHistoryState): Note[] {
  const tracks = state.tracks;
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function collectStaffScopedMarkIds(
  state: CommandBusHistoryState,
  staffId: string
): string[] {
  const ids: string[] = [];
  const expressive = state.expressiveMarks;
  if (expressive) {
    for (const [id, dyn] of Object.entries(expressive.dynamics ?? {})) {
      if (String(dyn.anchor?.staffId ?? "") === staffId) ids.push(id);
    }
    for (const [id, hp] of Object.entries(expressive.hairpins ?? {})) {
      if (
        String(hp.staffId ?? "") === staffId ||
        String(hp.start?.staffId ?? "") === staffId ||
        String(hp.end?.staffId ?? "") === staffId
      ) {
        ids.push(id);
      }
    }
    for (const [id, txt] of Object.entries(expressive.expressionTexts ?? {})) {
      if (String(txt.anchor?.staffId ?? "") === staffId) ids.push(id);
    }
  }
  const perf = state.performanceMarks;
  if (perf) {
    for (const [id, pedal] of Object.entries(perf.pedals ?? {})) {
      if (
        String(pedal.staffId ?? "") === staffId ||
        String(pedal.start?.staffId ?? "") === staffId ||
        String(pedal.end?.staffId ?? "") === staffId
      ) {
        ids.push(id);
      }
    }
    for (const [id, ott] of Object.entries(perf.ottavas ?? {})) {
      if (
        String(ott.staffId ?? "") === staffId ||
        String(ott.start?.staffId ?? "") === staffId ||
        String(ott.end?.staffId ?? "") === staffId
      ) {
        ids.push(id);
      }
    }
  }
  return ids;
}

function collectUnsafeCrossStaffRelationIds(
  state: CommandBusHistoryState,
  staffId: string,
  noteIdSet: ReadonlySet<string>
): string[] {
  const ids: string[] = [];
  for (const [id, group] of Object.entries(state.crossStaffBeams?.groups ?? {})) {
    if (String(group.homeStaffId) === staffId) {
      ids.push(id);
      continue;
    }
    const members = (group.noteIds ?? []).map(String);
    if (members.some((n) => noteIdSet.has(n))) ids.push(id);
  }
  for (const [id, placement] of Object.entries(
    state.crossStaffPlacements?.placements ?? {}
  )) {
    if (
      String(placement.homeStaffId) === staffId ||
      String(placement.displayStaffId) === staffId
    ) {
      ids.push(id);
    }
  }
  for (const [id, arp] of Object.entries(state.performanceMarks?.arpeggios ?? {})) {
    if (!arp.spansStaves) continue;
    const targets = (arp.targetNoteIds ?? []).map(String);
    if (targets.some((n) => noteIdSet.has(n))) ids.push(id);
  }
  return ids;
}

export function isRemovableAuxiliaryStaffRole(
  instrument: InstrumentDefinition,
  staff: StaffDefinition
): boolean {
  const template =
    instrument.staffTemplates.find((t) => t.staffIndex === staff.staffIndex) ??
    instrument.staffTemplates[staff.staffIndex];
  const role = template?.role;
  if (!role || !AUX_TEMPLATE_ROLES.has(role)) return false;
  // Never remove the instrument's first physical staff slot by index 0
  // when it still carries a primary role.
  if (staff.staffIndex === 0 && (role === "main" || role === "upper")) {
    return false;
  }
  return true;
}

export function analyzeAuxiliaryStaffRemoval(input: {
  topology: ScoreTopologySnapshot;
  state: CommandBusHistoryState;
  staffId: StaffId;
}): AuxiliaryStaffRemovalAnalysis | null {
  const staff = input.topology.staves.find(
    (s) => String(s.id) === String(input.staffId)
  );
  if (!staff) return null;
  const instrument = input.topology.instruments.find(
    (i) => String(i.id) === String(staff.instrumentId)
  );
  if (!instrument) return null;

  const staffKey = String(staff.id);
  const noteRoutingIds: string[] = [];
  for (const [noteId, assignment] of Object.entries(
    input.state.noteRouting?.assignments ?? {}
  )) {
    if (assignment && String(assignment.staffId) === staffKey) {
      noteRoutingIds.push(noteId);
    }
  }
  const noteIdSet = new Set(noteRoutingIds);
  const ownedNotes = allNotes(input.state).filter((n) =>
    noteIdSet.has(String(n.id))
  );
  const staffScopedMarkIds = collectStaffScopedMarkIds(input.state, staffKey);
  const relationConflictIds = collectUnsafeCrossStaffRelationIds(
    input.state,
    staffKey,
    noteIdSet
  );

  return {
    staff,
    instrument,
    ownedNoteIds: noteRoutingIds,
    ownedNotes,
    noteRoutingIds,
    staffScopedMarkIds,
    relationConflictIds,
    hasCanonicalContent: ownedNotes.length > 0 || noteRoutingIds.length > 0,
    hasStaffScopedMarks: staffScopedMarkIds.length > 0,
    hasUnsafeCrossStaffRelations: relationConflictIds.length > 0,
    isRemovableAuxiliary: isRemovableAuxiliaryStaffRole(instrument, staff),
  };
}
