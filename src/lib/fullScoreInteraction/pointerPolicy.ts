/**
 * Phase 3B.3 — Pointer → selection policy (pure).
 *
 * Policy:
 * - notehead hit (detail 1) → select one note
 * - double-click note OR chord hit → select whole chord
 * - empty / non-entity background → clear
 * - Ctrl/Cmd → toggle
 * - Shift range reserved for Phase 3B.4 (ignored here)
 */

import type { FullScoreHitBox, FullScoreHitTestResult } from "./hitTestTypes";
import {
  clearFullScoreSelection,
  selectFullScoreChord,
  selectFullScoreEntity,
  toggleFullScoreEntity,
} from "./selectionActions";
import { buildFullScoreChordEntity } from "./chordIdentity";
import type { FullScoreEntityRef, FullScoreSelectionState } from "./types";
import type { NoteId } from "@/types/orchestralScore";

export type FullScorePointerModifiers = {
  /** Ctrl (Windows/Linux) or Cmd (macOS). */
  additive: boolean;
  /** Click count: 2+ prefers chord. */
  detail: number;
  /** Reserved — range selection is Phase 3B.4. */
  shiftKey?: boolean;
};

function hitBoxToNoteEntity(
  box: FullScoreHitBox
): Extract<FullScoreEntityRef, { type: "note" }> | null {
  if (
    box.instrumentId === undefined ||
    box.staffId === undefined ||
    box.measureId === undefined
  ) {
    return null;
  }
  const noteId =
    box.entityType === "note"
      ? (box.entityId as NoteId)
      : box.noteIds?.[0];
  if (!noteId) return null;
  return {
    type: "note",
    noteId,
    instrumentId: box.instrumentId,
    staffId: box.staffId,
    measureId: box.measureId,
    systemId: box.systemId,
    ...(box.voiceId !== undefined ? { voiceId: box.voiceId } : {}),
  };
}

function hitBoxToChordEntity(
  box: FullScoreHitBox
): Extract<FullScoreEntityRef, { type: "chord" }> | null {
  if (
    box.instrumentId === undefined ||
    box.staffId === undefined ||
    box.measureId === undefined
  ) {
    return null;
  }
  const noteIds =
    box.noteIds && box.noteIds.length > 0
      ? box.noteIds
      : box.entityType === "chord"
        ? ([box.entityId] as NoteId[])
        : undefined;
  if (!noteIds || noteIds.length < 2) return null;
  return buildFullScoreChordEntity({
    noteIds,
    instrumentId: box.instrumentId,
    staffId: box.staffId,
    measureId: box.measureId,
    systemId: box.systemId,
  });
}

function resolveChordFromHit(
  hit: FullScoreHitTestResult
): Extract<FullScoreEntityRef, { type: "chord" }> | null {
  const direct = hitBoxToChordEntity(hit.box);
  if (direct) return direct;
  for (const candidate of hit.candidates) {
    if (candidate.entityType !== "chord") continue;
    const chord = hitBoxToChordEntity(candidate);
    if (chord) return chord;
  }
  // Note hit with sibling noteIds on the winning box.
  if (hit.box.noteIds && hit.box.noteIds.length >= 2) {
    return hitBoxToChordEntity({ ...hit.box, entityType: "chord" });
  }
  return null;
}

function resolveNoteFromHit(
  hit: FullScoreHitTestResult
): Extract<FullScoreEntityRef, { type: "note" }> | null {
  if (hit.box.entityType === "note") {
    return hitBoxToNoteEntity(hit.box);
  }
  for (const candidate of hit.candidates) {
    if (candidate.entityType === "note") {
      return hitBoxToNoteEntity(candidate);
    }
  }
  return null;
}

/**
 * Map a pointer hit to the next selection state.
 * Shift is intentionally ignored (Phase 3B.4).
 */
export function applyFullScorePointerHit(
  state: Readonly<FullScoreSelectionState>,
  hit: FullScoreHitTestResult | null,
  modifiers: FullScorePointerModifiers
): FullScoreSelectionState {
  if (!hit) {
    return modifiers.additive ? (state as FullScoreSelectionState) : clearFullScoreSelection(state);
  }

  const preferChord =
    modifiers.detail >= 2 || hit.box.entityType === "chord";

  if (preferChord) {
    const chord = resolveChordFromHit(hit);
    if (chord) {
      return modifiers.additive
        ? toggleFullScoreEntity(state, chord)
        : selectFullScoreChord(state, chord);
    }
  }

  if (hit.box.entityType === "note" || hit.box.entityType === "chord") {
    const note = resolveNoteFromHit(hit);
    if (note) {
      return modifiers.additive
        ? toggleFullScoreEntity(state, note)
        : selectFullScoreEntity(state, note);
    }
    const chord = resolveChordFromHit(hit);
    if (chord) {
      return modifiers.additive
        ? toggleFullScoreEntity(state, chord)
        : selectFullScoreChord(state, chord);
    }
  }

  // Staff / measure / system background → clear (empty score click).
  if (
    hit.box.entityType === "staff" ||
    hit.box.entityType === "measure" ||
    hit.box.entityType === "system"
  ) {
    return modifiers.additive
      ? (state as FullScoreSelectionState)
      : clearFullScoreSelection(state);
  }

  return modifiers.additive
    ? (state as FullScoreSelectionState)
    : clearFullScoreSelection(state);
}

/**
 * Whether a keyboard event should clear selection (Escape).
 */
export function isFullScoreClearSelectionKey(event: {
  key: string;
}): boolean {
  return event.key === "Escape";
}

/**
 * Mutation keys that must be swallowed in Full Score (read-only).
 */
export function isFullScoreBlockedMutationKey(event: {
  key: string;
}): boolean {
  return event.key === "Delete" || event.key === "Backspace";
}
