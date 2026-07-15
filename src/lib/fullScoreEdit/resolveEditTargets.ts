/**
 * Phase 3D.7 — Resolve explicit staff/voice targets for Full Score edits.
 *
 * Builds per-instrument maps required by reassignment commands.
 * Multi-instrument selections must resolve unambiguously or callers disable UI.
 */

import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import type { VoiceOrdinal } from "@/lib/notation/voices/types";
import type {
  InstrumentId,
  OrchestralScoreDocument,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { FullScoreEntityRef, FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";
import { deriveFullScoreCommandTarget } from "@/lib/fullScoreInteraction/commandTarget";

export type FullScoreStaffMoveDirection = "upper" | "lower";

export type ResolveFullScoreStaffTargetsResult =
  | {
      ok: true;
      targetStaffByInstrumentId: Readonly<Record<string, StaffId>>;
    }
  | {
      ok: false;
      reason: string;
    };

export type ResolveFullScoreVoiceTargetsResult =
  | {
      ok: true;
      targetVoiceByInstrumentId: Readonly<Record<string, VoiceId>>;
    }
  | {
      ok: false;
      reason: string;
    };

function instrumentIdsFromSelection(
  selection: FullScoreSelectionState
): InstrumentId[] {
  return deriveFullScoreCommandTarget(selection).instrumentIds;
}

function entityInstrumentId(entity: FullScoreEntityRef): string {
  return String(entity.instrumentId);
}

/**
 * Resolve upper/lower physical staff IDs for every instrument in the selection.
 * Rejects when any instrument is unpaired or staff cannot be found.
 */
export function resolveFullScoreStaffTargetsByDirection(input: {
  selection: FullScoreSelectionState;
  document: OrchestralScoreDocument;
  direction: FullScoreStaffMoveDirection;
}): ResolveFullScoreStaffTargetsResult {
  const instrumentIds = instrumentIdsFromSelection(input.selection);
  if (instrumentIds.length === 0) {
    return { ok: false, reason: "Select one or more notes to move between staves" };
  }

  const staffIndex = input.direction === "upper" ? 0 : 1;
  const map: Record<string, StaffId> = {};

  for (const instrumentId of instrumentIds) {
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: String(instrumentId),
      orchestralDocument: input.document,
    });
    if (!layout.isPaired) {
      return {
        ok: false,
        reason: "Staff move requires paired-staff instruments only",
      };
    }
    const staffId = findStaffForLegacyInstrument(
      input.document,
      String(instrumentId),
      staffIndex
    );
    if (!staffId) {
      return {
        ok: false,
        reason: `Could not resolve ${input.direction} staff for ${String(instrumentId)}`,
      };
    }
    map[String(instrumentId)] = staffId;
  }

  return { ok: true, targetStaffByInstrumentId: Object.freeze(map) };
}

/**
 * Resolve Voice 1–4 IDs per instrument using each note's current physical staff
 * (home staff of the entity). Staff ownership is unchanged by voice reassignment.
 */
export function resolveFullScoreVoiceTargetsByOrdinal(input: {
  selection: FullScoreSelectionState;
  document: OrchestralScoreDocument;
  ordinal: VoiceOrdinal;
}): ResolveFullScoreVoiceTargetsResult {
  const instrumentIds = instrumentIdsFromSelection(input.selection);
  if (instrumentIds.length === 0) {
    return { ok: false, reason: "Select one or more notes to assign a voice" };
  }

  const map: Record<string, VoiceId> = {};

  for (const instrumentId of instrumentIds) {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: String(instrumentId),
      orchestralDocument: input.document,
    });
    if (!catalog) {
      return {
        ok: false,
        reason: `No voice catalog for ${String(instrumentId)}`,
      };
    }

    const staffIds = new Set<string>();
    for (const entity of input.selection.selectedEntities) {
      if (entityInstrumentId(entity) !== String(instrumentId)) continue;
      staffIds.add(String(entity.staffId));
    }
    if (staffIds.size === 0) {
      return {
        ok: false,
        reason: `Could not resolve staff for ${String(instrumentId)}`,
      };
    }
    if (staffIds.size > 1) {
      // Ambiguous: same instrument on multiple physical staves with one ordinal.
      // Resolve only when every staff has the same ordinal VoiceId mapping
      // would still need distinct VoiceIds — reject multi-staff same-instrument.
      return {
        ok: false,
        reason: "Voice assignment needs a single staff per instrument",
      };
    }

    const staffId = [...staffIds][0]!;
    const voice = catalog.voices.find(
      (v) =>
        v.ordinal === input.ordinal &&
        String(v.homeStaffId) === staffId
    );
    if (!voice) {
      return {
        ok: false,
        reason: `Voice ${input.ordinal} unavailable for ${String(instrumentId)}`,
      };
    }
    map[String(instrumentId)] = voice.id;
  }

  return { ok: true, targetVoiceByInstrumentId: Object.freeze(map) };
}

export function selectionHasFullScoreNotes(
  selection: FullScoreSelectionState
): boolean {
  return deriveFullScoreCommandTarget(selection).noteIds.length > 0;
}

/** Relation / mark-only selections must not drive note deletion. */
export function selectionIsNoteOrChordEdit(
  selection: FullScoreSelectionState
): boolean {
  if (selection.mode === "none") return false;
  if (selection.mode === "staff" || selection.mode === "measure") {
    return selectionHasFullScoreNotes(selection);
  }
  return (
    selection.mode === "note" ||
    selection.mode === "chord" ||
    selection.mode === "range"
  ) && selectionHasFullScoreNotes(selection);
}
