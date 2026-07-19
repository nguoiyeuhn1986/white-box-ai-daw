/**
 * Phase 4.5 — Validate cue directives (pure).
 */

import type { InstrumentDefinition, StaffDefinition } from "@/types/orchestralScore";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cueRangeIsOrdered,
  type CueDirective,
} from "./cueDirectiveTypes";
import { cueRangesDurationCompatible } from "./resolveCueProjection";

export function validateCueDirective(input: {
  directive: Pick<
    CueDirective,
    | "destinationInstrumentId"
    | "destinationStaffId"
    | "destinationRange"
    | "source"
    | "display"
  > & { id?: string; destinationPartId?: CueDirective["destinationPartId"] };
  instruments: readonly InstrumentDefinition[];
  staves: readonly StaffDefinition[];
  existingCues?: readonly CueDirective[];
  measureOrder?: ReadonlyMap<string, number>;
  excludeCueId?: string;
}): { ok: boolean; diagnostics: TopologyDiagnostic[] } {
  const diagnostics: TopologyDiagnostic[] = [];
  const d = input.directive;

  const destInst = input.instruments.find(
    (i) => String(i.id) === String(d.destinationInstrumentId)
  );
  if (!destInst) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Destination instrument not found`,
        [String(d.destinationInstrumentId)]
      )
    );
  }

  const srcInst = input.instruments.find(
    (i) => String(i.id) === String(d.source.instrumentId)
  );
  if (!srcInst) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_SOURCE_INVALID,
        "error",
        `Source instrument not found`,
        [String(d.source.instrumentId)]
      )
    );
  }

  const destStaff = input.staves.find(
    (s) => String(s.id) === String(d.destinationStaffId)
  );
  if (
    !destStaff ||
    String(destStaff.instrumentId) !== String(d.destinationInstrumentId)
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_OWNERSHIP_INVALID,
        "error",
        `Destination staff must belong to destination instrument`,
        [String(d.destinationStaffId)]
      )
    );
  }

  if (d.source.staffId) {
    const srcStaff = input.staves.find(
      (s) => String(s.id) === String(d.source.staffId)
    );
    if (
      !srcStaff ||
      String(srcStaff.instrumentId) !== String(d.source.instrumentId)
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_SOURCE_INVALID,
          "error",
          `Source staff must belong to source instrument`,
          [String(d.source.staffId)]
        )
      );
    }
  }

  if (!cueRangeIsOrdered(d.source.sourceRange, input.measureOrder)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_RANGE_INVALID,
        "error",
        `Source range start must precede end`
      )
    );
  }
  if (!cueRangeIsOrdered(d.destinationRange, input.measureOrder)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_RANGE_INVALID,
        "error",
        `Destination range start must precede end`
      )
    );
  }

  if (
    String(d.source.instrumentId) === String(d.destinationInstrumentId) &&
    (!d.source.staffId ||
      String(d.source.staffId) === String(d.destinationStaffId))
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_RECURSIVE,
        "error",
        `Cue source must not be the same destination instrument/staff loop`
      )
    );
  }

  // No recursive cue-of-cue: source instrument must not itself be only a cue destination
  // for this destination (simple cycle detection on instrument pair).
  for (const other of input.existingCues ?? []) {
    if (
      input.excludeCueId &&
      String(other.id) === String(input.excludeCueId)
    ) {
      continue;
    }
    if (
      String(other.source.instrumentId) === String(d.destinationInstrumentId) &&
      String(other.destinationInstrumentId) === String(d.source.instrumentId)
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_RECURSIVE,
          "error",
          `Recursive cue reference between instruments`,
          [String(other.id)]
        )
      );
    }
  }

  if (d.display.labelPolicy === "custom" && !d.display.customLabel?.trim()) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_DISPLAY_INVALID,
        "error",
        `Custom cue label required when labelPolicy is custom`
      )
    );
  }

  const draft: CueDirective = {
    id: (d.id as CueDirective["id"]) ?? ("" as CueDirective["id"]),
    destinationInstrumentId: d.destinationInstrumentId,
    destinationStaffId: d.destinationStaffId,
    destinationRange: d.destinationRange,
    source: d.source,
    display: d.display,
  };
  if (!cueRangesDurationCompatible(draft, input.measureOrder)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CUE_RANGE_INVALID,
        "error",
        `Cue range duration policy failed`
      )
    );
  }

  return { ok: diagnostics.length === 0, diagnostics };
}
