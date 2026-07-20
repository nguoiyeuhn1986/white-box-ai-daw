/**
 * Phase 5.8 — Source immutability + topology guards for generation apply.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";

function allNoteIds(state: Readonly<CommandBusHistoryState>): Set<string> {
  const ids = new Set<string>();
  for (const notes of Object.values(state.tracks ?? {})) {
    for (const n of notes ?? []) {
      if (n?.id) ids.add(String(n.id));
    }
  }
  return ids;
}

function noteById(
  state: Readonly<CommandBusHistoryState>,
  noteId: string
): { id: string; pitch: string; time: number; duration: number } | null {
  for (const notes of Object.values(state.tracks ?? {})) {
    for (const n of notes ?? []) {
      if (n && String(n.id) === noteId) {
        return {
          id: String(n.id),
          pitch: String(n.pitch),
          time: Number(n.time),
          duration: Number(n.duration),
        };
      }
    }
  }
  return null;
}

/**
 * Capture a serializable fingerprint of source-protected slices before apply.
 * Destination marks may change; only source note content/routing + topology.
 */
export function captureSourceImmutabilitySnapshot(
  state: Readonly<CommandBusHistoryState>,
  plan: ApplyableFullScoreGenerationPlan
): string {
  const sourceIds = plan.sourceNoteSnapshots.map((s) => String(s.noteId)).sort();
  const notes = sourceIds.map((id) => noteById(state, id));
  const routing = sourceIds.map((id) => ({
    id,
    staff: state.noteRouting?.assignments?.[id] ?? null,
    voice: state.voiceRouting?.assignments?.[id] ?? null,
  }));
  return JSON.stringify({
    notes,
    routing,
    scoreTopology: state.scoreTopology ?? null,
    timeline: state.timeline ?? null,
  });
}

/**
 * True when source notes, their routing, and structural topology are unchanged.
 */
export function assertSourceImmutabilityPreserved(
  before: string,
  afterState: Readonly<CommandBusHistoryState>,
  plan: ApplyableFullScoreGenerationPlan
): boolean {
  const after = captureSourceImmutabilitySnapshot(afterState, plan);
  return before === after;
}

/**
 * Existing destination notes outside the generated set must remain untouched.
 */
export function assertUnrelatedNotesPreserved(
  beforeState: Readonly<CommandBusHistoryState>,
  afterState: Readonly<CommandBusHistoryState>,
  createdNoteIds: ReadonlySet<string>
): boolean {
  const beforeIds = allNoteIds(beforeState);
  for (const id of beforeIds) {
    if (createdNoteIds.has(id)) continue;
    const a = noteById(beforeState, id);
    const b = noteById(afterState, id);
    if (!a || !b) return false;
    if (
      a.pitch !== b.pitch ||
      a.time !== b.time ||
      a.duration !== b.duration
    ) {
      return false;
    }
    const staffBefore = beforeState.noteRouting?.assignments?.[id];
    const staffAfter = afterState.noteRouting?.assignments?.[id];
    if (JSON.stringify(staffBefore) !== JSON.stringify(staffAfter)) return false;
    const voiceBefore = beforeState.voiceRouting?.assignments?.[id];
    const voiceAfter = afterState.voiceRouting?.assignments?.[id];
    if (JSON.stringify(voiceBefore) !== JSON.stringify(voiceAfter)) return false;
  }
  return true;
}
