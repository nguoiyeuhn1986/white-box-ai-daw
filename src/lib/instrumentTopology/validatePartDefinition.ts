/**
 * Phase 4.6 — Validate part definitions (pure).
 */

import type {
  InstrumentDefinition,
  StaffDefinition,
} from "@/types/orchestralScore";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import type { PartDefinition } from "./partDefinitionTypes";

export function validatePartDefinition(input: {
  part: Pick<
    PartDefinition,
    | "id"
    | "name"
    | "instrumentIds"
    | "staffSelection"
    | "pitchMode"
    | "layoutProfileId"
    | "ordering"
  >;
  instruments: readonly InstrumentDefinition[];
  staves: readonly StaffDefinition[];
  existingParts?: readonly PartDefinition[];
  excludePartId?: string;
}): { ok: boolean; diagnostics: TopologyDiagnostic[] } {
  const diagnostics: TopologyDiagnostic[] = [];
  const part = input.part;

  if (!String(part.id ?? "").trim()) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_INVALID,
        "error",
        "PartDefinition id is required"
      )
    );
  }

  if (!String(part.name ?? "").trim()) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_INVALID,
        "error",
        "PartDefinition name is required",
        [String(part.id)]
      )
    );
  }

  if (!part.instrumentIds?.length) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_INVALID,
        "error",
        "PartDefinition requires at least one instrumentId",
        [String(part.id)]
      )
    );
  }

  const live = new Set(input.instruments.map((i) => String(i.id)));
  for (const id of part.instrumentIds ?? []) {
    if (!live.has(String(id))) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
          "error",
          `Part instrument not found: ${String(id)}`,
          [String(id)]
        )
      );
    }
  }

  if (part.pitchMode !== "written" && part.pitchMode !== "concert") {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_INVALID,
        "error",
        `Invalid pitchMode: ${String(part.pitchMode)}`,
        [String(part.id)]
      )
    );
  }

  if (!String(part.layoutProfileId ?? "").trim()) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_INVALID,
        "error",
        "layoutProfileId is required",
        [String(part.id)]
      )
    );
  }

  if (typeof part.ordering !== "number" || !Number.isFinite(part.ordering)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_INVALID,
        "error",
        "ordering must be a finite number",
        [String(part.id)]
      )
    );
  }

  if (part.staffSelection?.kind === "explicit") {
    const owned = new Set(
      input.staves
        .filter((s) =>
          (part.instrumentIds ?? []).some(
            (id) => String(s.instrumentId) === String(id)
          )
        )
        .map((s) => String(s.id))
    );
    for (const staffId of part.staffSelection.staffIds) {
      if (!owned.has(String(staffId))) {
        diagnostics.push(
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_OWNERSHIP_INVALID,
            "error",
            `Staff ${String(staffId)} is not owned by part instruments`,
            [String(staffId)]
          )
        );
      }
    }
  }

  const duplicates = (input.existingParts ?? []).filter(
    (p) =>
      String(p.id) === String(part.id) &&
      String(p.id) !== String(input.excludePartId ?? "")
  );
  if (duplicates.length > 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_CONFLICT,
        "error",
        `Duplicate PartDefinitionId: ${String(part.id)}`,
        [String(part.id)]
      )
    );
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics,
  };
}
