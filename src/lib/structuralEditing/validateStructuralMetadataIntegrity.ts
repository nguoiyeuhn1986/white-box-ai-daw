/**
 * Phase 3F.7 — Post-edit integrity checks for notation metadata.
 * Pure: reports dangling note/measure refs; never invents repairs here.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { Note, Tracks } from "@/types/music";
import {
  METADATA_REMAP_DIAGNOSTIC_CODES,
} from "./metadataRemapDiagnostics";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";
import { classifyStructuralDependencies } from "./classifyStructuralDependencies";

function allNoteIds(tracks: Tracks): Set<string> {
  const ids = new Set<string>();
  const add = (notes: Note[]) => {
    for (const n of notes) ids.add(String(n.id));
  };
  add(tracks.strings);
  add(tracks.woodwinds);
  add(tracks.brass);
  add(tracks.percussion);
  return ids;
}

function liveMeasureIds(
  state: Readonly<Pick<CommandBusHistoryState, "timeline">>
): Set<string> {
  return new Set(
    (state.timeline?.measures ?? []).map((m) => String(m.id))
  );
}

/**
 * Detect dangling note-ID / measure-ID references after a structural edit.
 */
export function validateNoDanglingStructuralMetadata(
  state: Readonly<CommandBusHistoryState>
): {
  ok: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
} {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const noteIds = allNoteIds(state.tracks);
  const measureIds = liveMeasureIds(state);
  // Also accept legacy score-event measure ids (m0, m1, …).
  const legacyOk = (id: string) => /^m\d+$/.test(id);

  const inventory = classifyStructuralDependencies(state);

  for (const dep of inventory.noteIdBased) {
    for (const noteId of dep.noteIds ?? []) {
      if (!noteIds.has(String(noteId))) {
        diagnostics.push(
          structuralDiagnostic(
            METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_RELATION_DANGLING,
            "error",
            `${dep.kind} "${dep.entityId}" references missing note "${noteId}"`,
            [dep.entityId, String(noteId)]
          )
        );
      }
    }
  }

  for (const dep of [...inventory.pointAnchors, ...inventory.spans]) {
    for (const measureId of dep.measureIds ?? []) {
      const key = String(measureId);
      if (!measureIds.has(key) && !legacyOk(key)) {
        diagnostics.push(
          structuralDiagnostic(
            METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_RELATION_DANGLING,
            "error",
            `${dep.kind} "${dep.entityId}" references missing measure "${key}"`,
            [dep.entityId, key]
          )
        );
      }
    }
  }

  return {
    ok: diagnostics.length === 0,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

/**
 * Ensure no render-fragment / ephemeral SVG fields leaked into history state.
 * Structural edits must never persist hitboxes or fragment caches.
 */
export function assertNoPersistedRenderFragments(
  state: Readonly<CommandBusHistoryState>
): {
  ok: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
} {
  const json = JSON.stringify(state);
  const forbidden = [
    "hitbox",
    "hitBox",
    "svgFragment",
    "renderFragment",
    "staleHit",
  ];
  const diagnostics: StructuralEditDiagnostic[] = [];
  for (const key of forbidden) {
    if (json.includes(`"${key}"`)) {
      diagnostics.push(
        structuralDiagnostic(
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_EVENT_REPAIR_FAILED,
          "error",
          `History state contains forbidden render-fragment field "${key}"`
        )
      );
    }
  }
  return {
    ok: diagnostics.length === 0,
    diagnostics: Object.freeze([...diagnostics]),
  };
}
