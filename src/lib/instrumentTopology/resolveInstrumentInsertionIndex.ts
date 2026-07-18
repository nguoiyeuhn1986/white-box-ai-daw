/**
 * Phase 3H.2 — Resolve ADD_INSTRUMENT_V1 insertionPoint to an order index.
 */

import type { InstrumentDefinition } from "@/types/orchestralScore";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import type { InstrumentInsertionPoint } from "./commands";
import { orderedInstruments } from "./scoreTopologySnapshot";
import type { ScoreTopologySnapshot } from "./scoreTopologySnapshot";

export type ResolveInsertionIndexResult =
  | { ok: true; index: number; diagnostics: readonly TopologyDiagnostic[] }
  | { ok: false; diagnostics: readonly TopologyDiagnostic[] };

export function resolveInstrumentInsertionIndex(input: {
  topology: Readonly<ScoreTopologySnapshot>;
  insertionPoint: InstrumentInsertionPoint;
}): ResolveInsertionIndexResult {
  const ordered = orderedInstruments(input.topology);
  const point = input.insertionPoint;

  if ("scoreEnd" in point && point.scoreEnd === true) {
    return { ok: true, index: ordered.length, diagnostics: [] };
  }

  if ("beforeInstrumentId" in point) {
    const index = ordered.findIndex(
      (i) => String(i.id) === String(point.beforeInstrumentId)
    );
    if (index < 0) {
      return {
        ok: false,
        diagnostics: [
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSERTION_POINT_INVALID,
            "error",
            `beforeInstrumentId not found: "${String(point.beforeInstrumentId)}"`,
            [String(point.beforeInstrumentId)]
          ),
        ],
      };
    }
    return { ok: true, index, diagnostics: [] };
  }

  if ("afterInstrumentId" in point) {
    const index = ordered.findIndex(
      (i) => String(i.id) === String(point.afterInstrumentId)
    );
    if (index < 0) {
      return {
        ok: false,
        diagnostics: [
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSERTION_POINT_INVALID,
            "error",
            `afterInstrumentId not found: "${String(point.afterInstrumentId)}"`,
            [String(point.afterInstrumentId)]
          ),
        ],
      };
    }
    return { ok: true, index: index + 1, diagnostics: [] };
  }

  if ("familyEnd" in point) {
    const family = point.familyEnd;
    let lastFamilyIndex = -1;
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i]!.family === family) lastFamilyIndex = i;
    }
    if (lastFamilyIndex >= 0) {
      return { ok: true, index: lastFamilyIndex + 1, diagnostics: [] };
    }
    // Empty family → append at score end (semantic family region deferred).
    return { ok: true, index: ordered.length, diagnostics: [] };
  }

  return {
    ok: false,
    diagnostics: [
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSERTION_POINT_INVALID,
        "error",
        "Unrecognized insertionPoint"
      ),
    ],
  };
}

export function insertInstrumentAt(
  ordered: readonly InstrumentDefinition[],
  index: number,
  instrument: InstrumentDefinition
): InstrumentDefinition[] {
  const next = [...ordered];
  const clamped = Math.max(0, Math.min(index, next.length));
  next.splice(clamped, 0, instrument);
  return next;
}
