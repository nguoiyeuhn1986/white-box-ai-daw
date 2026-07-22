/**
 * Phase 7.8 — Validation check helpers.
 */

import type { ExportValidationCheck } from "./types";

export function validationCheck(input: {
  id: string;
  name: string;
  passed: boolean;
  severity?: "error" | "warning" | "info";
  message: string;
  entityIds?: readonly string[];
}): ExportValidationCheck {
  return Object.freeze({
    id: input.id,
    name: input.name,
    passed: input.passed,
    severity: input.passed ? "info" : input.severity ?? "error",
    message: input.message,
    entityIds: Object.freeze([...(input.entityIds ?? [])]),
  });
}

export function deriveValidationStatus(
  checks: readonly ExportValidationCheck[]
): "valid" | "warnings" | "invalid" {
  if (checks.some((check) => !check.passed && check.severity === "error")) {
    return "invalid";
  }
  if (checks.some((check) => !check.passed && check.severity === "warning")) {
    return "warnings";
  }
  return "valid";
}
