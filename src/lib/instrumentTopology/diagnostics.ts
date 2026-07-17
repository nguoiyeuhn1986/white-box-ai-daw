/**
 * Phase 3H.1 — Topology diagnostic codes (stable strings; no stack traces).
 */

export const TOPOLOGY_DIAGNOSTIC_CODES = {
  TOPOLOGY_INSTRUMENT_NOT_FOUND: "TOPOLOGY_INSTRUMENT_NOT_FOUND",
  TOPOLOGY_STAFF_NOT_FOUND: "TOPOLOGY_STAFF_NOT_FOUND",
  TOPOLOGY_DUPLICATE_INSTRUMENT_ID: "TOPOLOGY_DUPLICATE_INSTRUMENT_ID",
  TOPOLOGY_DUPLICATE_STAFF_ID: "TOPOLOGY_DUPLICATE_STAFF_ID",
  TOPOLOGY_STAFF_OWNERSHIP_INVALID: "TOPOLOGY_STAFF_OWNERSHIP_INVALID",
  TOPOLOGY_ORDER_INVALID: "TOPOLOGY_ORDER_INVALID",
  TOPOLOGY_REGISTRY_INSTRUMENT_UNKNOWN: "TOPOLOGY_REGISTRY_INSTRUMENT_UNKNOWN",
  TOPOLOGY_SCORE_FAMILY_INVALID: "TOPOLOGY_SCORE_FAMILY_INVALID",
  TOPOLOGY_PRIMARY_STAFF_MISSING: "TOPOLOGY_PRIMARY_STAFF_MISSING",
  TOPOLOGY_COMMAND_SCOPE_INVALID: "TOPOLOGY_COMMAND_SCOPE_INVALID",
} as const;

export type TopologyDiagnosticCode =
  (typeof TOPOLOGY_DIAGNOSTIC_CODES)[keyof typeof TOPOLOGY_DIAGNOSTIC_CODES];

export type TopologyDiagnosticSeverity = "error" | "warning" | "info";

export type TopologyDiagnostic = {
  code: TopologyDiagnosticCode;
  severity: TopologyDiagnosticSeverity;
  message: string;
  entityIds?: readonly string[];
};

export function topologyDiagnostic(
  code: TopologyDiagnosticCode,
  severity: TopologyDiagnosticSeverity,
  message: string,
  entityIds?: readonly string[]
): TopologyDiagnostic {
  const d: TopologyDiagnostic = { code, severity, message };
  if (entityIds && entityIds.length > 0) {
    d.entityIds = Object.freeze([...entityIds]);
  }
  return Object.freeze(d);
}
