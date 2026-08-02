/**
 * Phase 3B.3–3B.4 — Pointer → selection policy (pure).
 *
 * Policy:
 * - notehead hit (detail 1) → select one note
 * - double-click note OR chord hit → select whole chord
 * - Shift-click → extend range from anchor (or create anchor if none)
 * - measure background click → whole-measure range
 * - staff background click → staff×measure range when measure known
 * - empty / system background → clear
 * - Ctrl/Cmd → toggle (note/chord)
 */

import type { FullScoreHitBox, FullScoreHitTestResult } from "./hitTestTypes";
import {
  clearFullScoreSelection,
  selectFullScoreChord,
  selectFullScoreEntity,
  toggleFullScoreEntity,
} from "./selectionActions";
import { buildFullScoreChordEntity } from "./chordIdentity";
import type {
  FullScoreEntityRef,
  FullScoreMusicalPosition,
  FullScoreSelectionState,
} from "./types";
import type { NoteId } from "@/types/orchestralScore";
import type { FullScoreRangeUniverse } from "./rangeSelection";
import {
  buildFullScoreWholeMeasureRange,
  extendFullScoreSelectionFromAnchor,
  normalizeFullScoreRangeSelection,
} from "./rangeSelection";

export type FullScorePointerModifiers = {
  /** Ctrl (Windows/Linux) or Cmd (macOS). */
  additive: boolean;
  /** Click count: 2+ prefers chord. */
  detail: number;
  /** Shift extends range from anchor. */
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
    ...(box.eventId !== undefined ? { eventId: box.eventId } : {}),
    noteId,
    instrumentId: box.instrumentId,
    staffId: box.staffId,
    measureId: box.measureId,
    systemId: box.systemId,
    ...(box.position !== undefined ? { position: box.position } : {}),
    ...(box.voiceId !== undefined ? { voiceId: box.voiceId } : {}),
  };
}

function hitBoxToRestEntity(
  box: FullScoreHitBox
): Extract<FullScoreEntityRef, { type: "rest" }> | null {
  if (
    box.entityType !== "rest" ||
    box.instrumentId === undefined ||
    box.staffId === undefined ||
    box.measureId === undefined ||
    box.position === undefined
  ) {
    return null;
  }
  return {
    type: "rest",
    eventId: box.eventId ?? box.entityId,
    ...(box.noteIds?.[0] !== undefined ? { noteId: box.noteIds[0] } : {}),
    instrumentId: box.instrumentId,
    staffId: box.staffId,
    measureId: box.measureId,
    systemId: box.systemId,
    position: box.position,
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

function hitToMusicalPosition(
  hit: FullScoreHitTestResult
): FullScoreMusicalPosition | null {
  const note = resolveNoteFromHit(hit);
  if (note) {
    return {
      instrumentId: note.instrumentId,
      staffId: note.staffId,
      measureId: note.measureId,
      systemId: note.systemId,
      position: note.position ?? { numerator: 0, denominator: 1 },
    };
  }
  const box = hit.box;
  if (
    box.instrumentId !== undefined &&
    box.staffId !== undefined &&
    box.measureId !== undefined
  ) {
    return {
      instrumentId: box.instrumentId,
      staffId: box.staffId,
      measureId: box.measureId,
      systemId: box.systemId,
      position: box.position ?? { numerator: 0, denominator: 1 },
    };
  }
  for (const candidate of hit.candidates) {
    if (
      candidate.instrumentId !== undefined &&
      candidate.staffId !== undefined &&
      candidate.measureId !== undefined
    ) {
      return {
        instrumentId: candidate.instrumentId,
        staffId: candidate.staffId,
        measureId: candidate.measureId,
        systemId: candidate.systemId,
        position: candidate.position ?? { numerator: 0, denominator: 1 },
      };
    }
  }
  return null;
}

export type ApplyFullScorePointerHitOptions = {
  universe?: FullScoreRangeUniverse;
};

/**
 * Map a pointer hit to the next selection state.
 */
export function applyFullScorePointerHit(
  state: Readonly<FullScoreSelectionState>,
  hit: FullScoreHitTestResult | null,
  modifiers: FullScorePointerModifiers,
  options: ApplyFullScorePointerHitOptions = {}
): FullScoreSelectionState {
  if (!hit) {
    return modifiers.additive
      ? (state as FullScoreSelectionState)
      : clearFullScoreSelection(state);
  }

  const universe = options.universe;

  // Shift-click range extension.
  if (modifiers.shiftKey && universe && !modifiers.additive) {
    const focus = hitToMusicalPosition(hit);
    if (focus) {
      const extended = extendFullScoreSelectionFromAnchor(
        state,
        focus,
        universe
      );
      if (extended) return extended;
      // No anchor: fall through to normal selection (creates anchor).
    }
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

  if (hit.box.entityType === "rest") {
    const rest = hitBoxToRestEntity(hit.box);
    if (rest) {
      return modifiers.additive
        ? toggleFullScoreEntity(state, rest)
        : selectFullScoreEntity(state, rest);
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

  // Whole measure when universe available.
  if (universe && !modifiers.additive) {
    if (hit.box.entityType === "measure" && hit.box.measureId) {
      const range = buildFullScoreWholeMeasureRange(
        { measureId: hit.box.measureId, systemId: hit.box.systemId },
        universe
      );
      if (range) return normalizeFullScoreRangeSelection(state, range, universe);
    }
    // Staff empty-space: clear selection (caret is set by the interaction store).
    if (hit.box.entityType === "staff") {
      return clearFullScoreSelection(state);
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

export function isFullScoreClearSelectionKey(event: {
  key: string;
}): boolean {
  return event.key === "Escape";
}

/**
 * Keys that must never mutate the score while Full Score is active.
 * Broader letter / mode shortcuts are gated via score-shortcut classification.
 * Phase 3E.9: Ctrl/Cmd+C/X/V are handled by the clipboard keyboard path.
 */
export function isFullScoreBlockedMutationKey(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): boolean {
  // Delete/Backspace are handled by the Full Score edit keyboard path (3D.7).
  // Cut / paste / copy are handled by clipboard surface activation (3E.9).
  void event;
  return false;
}

export function classifyFullScoreBlockedMutationKey(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
}): "delete" | "backspace" | "cut" | "paste" | null {
  if (event.key === "Delete") return "delete";
  if (event.key === "Backspace") return "backspace";
  // Cut/paste keys are no longer hard-blocked; classification retained for diagnostics.
  const meta = Boolean(event.ctrlKey || event.metaKey);
  if (meta && (event.key === "x" || event.key === "X")) return "cut";
  if (meta && (event.key === "v" || event.key === "V")) return "paste";
  return null;
}
