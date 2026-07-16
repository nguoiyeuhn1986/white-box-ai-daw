/**
 * Phase 3F.8 — Exact structural history restore assertions (pure).
 * Redo must restore snapshot IDs — never re-run structural planners.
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

function orderedMeasureIds(
  state: Readonly<CommandBusHistoryState>
): string[] {
  return [...(state.timeline?.measures ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((m) => String(m.id));
}

/**
 * Compare two structural topology snapshots for exact restore (undo/redo).
 */
export function assertExactStructuralTopologyRestore(input: {
  expected: Readonly<CommandBusHistoryState>;
  actual: Readonly<CommandBusHistoryState>;
}): { ok: boolean; diagnostics: readonly StructuralEditDiagnostic[] } {
  const diagnostics: StructuralEditDiagnostic[] = [];
  const expectedIds = orderedMeasureIds(input.expected);
  const actualIds = orderedMeasureIds(input.actual);
  if (expectedIds.length !== actualIds.length) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_HISTORY_SNAPSHOT_MISMATCH,
        "error",
        `Measure count mismatch: expected ${expectedIds.length}, got ${actualIds.length}`
      )
    );
  }
  for (let i = 0; i < Math.max(expectedIds.length, actualIds.length); i += 1) {
    if (expectedIds[i] !== actualIds[i]) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_HISTORY_SNAPSHOT_MISMATCH,
          "error",
          `Measure order/ID mismatch at index ${i}: expected "${expectedIds[i] ?? ""}", got "${actualIds[i] ?? ""}"`,
          [expectedIds[i] ?? "", actualIds[i] ?? ""].filter(Boolean)
        )
      );
    }
  }

  const expectedSnap = JSON.stringify(toNotationHistorySnapshot(input.expected));
  const actualSnap = JSON.stringify(toNotationHistorySnapshot(input.actual));
  if (expectedSnap !== actualSnap) {
    diagnostics.push(
      structuralDiagnostic(
        STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_HISTORY_SNAPSHOT_MISMATCH,
        "error",
        "Notation history snapshot mismatch after structural undo/redo"
      )
    );
  }

  return {
    ok: diagnostics.length === 0,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

/**
 * Capture measure IDs created by an applied structural edit.
 */
export function collectCreatedMeasureIds(input: {
  before: Readonly<CommandBusHistoryState>;
  after: Readonly<CommandBusHistoryState>;
}): readonly string[] {
  const before = new Set(orderedMeasureIds(input.before));
  return Object.freeze(
    orderedMeasureIds(input.after).filter((id) => !before.has(id))
  );
}

/**
 * True when redo restored the exact created measure IDs from the applied state
 * (snapshot restore — no heuristic remint).
 */
export function assertRedoRestoredExactMeasureIds(input: {
  appliedCreatedIds: readonly string[];
  redone: Readonly<CommandBusHistoryState>;
  baselineBefore: Readonly<CommandBusHistoryState>;
}): { ok: boolean; diagnostics: readonly StructuralEditDiagnostic[] } {
  const redoneCreated = collectCreatedMeasureIds({
    before: input.baselineBefore,
    after: input.redone,
  });
  const expected = [...input.appliedCreatedIds].sort();
  const actual = [...redoneCreated].sort();
  if (
    expected.length !== actual.length ||
    expected.some((id, i) => id !== actual[i])
  ) {
    return {
      ok: false,
      diagnostics: Object.freeze([
        structuralDiagnostic(
          STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_REDO_HEURISTIC_RERUN,
          "error",
          `Redo reminted measure IDs (expected [${expected.join(", ")}], got [${actual.join(", ")}])`,
          [...expected, ...actual]
        ),
      ]),
    };
  }
  return { ok: true, diagnostics: Object.freeze([]) };
}
