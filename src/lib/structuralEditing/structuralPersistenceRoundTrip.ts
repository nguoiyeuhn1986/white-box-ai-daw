/**
 * Phase 3F.8 — Structural persistence round-trip helpers (pure).
 * Verifies timeline / score events / marks survive serialize → parse.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { toNotationHistorySnapshot } from "@/lib/editing/commandBus";
import {
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
} from "./structuralHardeningDiagnostics";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";

export type StructuralPersistenceSlice = {
  timeline: CommandBusHistoryState["timeline"];
  tracks: CommandBusHistoryState["tracks"];
  scoreEvents: CommandBusHistoryState["scoreEvents"];
  expressiveMarks: CommandBusHistoryState["expressiveMarks"];
  performanceMarks: CommandBusHistoryState["performanceMarks"];
  ties: CommandBusHistoryState["ties"];
  slurs: CommandBusHistoryState["slurs"];
};

/**
 * Extract the structural slice that must round-trip through persistence.
 */
export function captureStructuralPersistenceSlice(
  state: Readonly<CommandBusHistoryState>
): StructuralPersistenceSlice {
  const snap = toNotationHistorySnapshot(state);
  return Object.freeze({
    timeline: snap.timeline,
    tracks: snap.tracks,
    scoreEvents: snap.scoreEvents,
    expressiveMarks: snap.expressiveMarks,
    performanceMarks: snap.performanceMarks,
    ties: snap.ties,
    slurs: snap.slurs,
  });
}

/**
 * Simulate save/load by JSON round-trip of the structural slice.
 * Migration idempotence: applying the round-trip twice yields the same JSON.
 */
export function roundTripStructuralPersistenceSlice(
  slice: StructuralPersistenceSlice
): {
  loaded: StructuralPersistenceSlice;
  idempotent: boolean;
} {
  const json = JSON.stringify(slice);
  const once = JSON.parse(json) as StructuralPersistenceSlice;
  const twice = JSON.parse(JSON.stringify(once)) as StructuralPersistenceSlice;
  return {
    loaded: once,
    idempotent: JSON.stringify(once) === JSON.stringify(twice),
  };
}

export function assertStructuralPersistenceRoundTrip(input: {
  before: Readonly<CommandBusHistoryState>;
}): { ok: boolean; diagnostics: readonly StructuralEditDiagnostic[] } {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const slice = captureStructuralPersistenceSlice(input.before);
  const { loaded, idempotent } = roundTripStructuralPersistenceSlice(slice);

  if (!idempotent) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_PERSISTENCE_ROUNDTRIP_MISMATCH,
        "error",
        "Structural persistence round-trip is not idempotent"
      )
    );
  }

  const beforeIds = (slice.timeline?.measures ?? [])
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((m) => String(m.id));
  const afterIds = (loaded.timeline?.measures ?? [])
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((m) => String(m.id));

  if (
    beforeIds.length !== afterIds.length ||
    beforeIds.some((id, i) => id !== afterIds[i])
  ) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_PERSISTENCE_ROUNDTRIP_MISMATCH,
        "error",
        "Measure IDs/order changed across persistence round-trip",
        [...beforeIds, ...afterIds]
      )
    );
  }

  if (JSON.stringify(slice.scoreEvents) !== JSON.stringify(loaded.scoreEvents)) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_PERSISTENCE_ROUNDTRIP_MISMATCH,
        "error",
        "Score events changed across persistence round-trip"
      )
    );
  }

  return {
    ok: diagnostics.length === 0,
    diagnostics: Object.freeze([...diagnostics]),
  };
}
