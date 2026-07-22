/**
 * Phase 7.6 — Deterministic print specification (no OS print dialog).
 */

import type { ScoreExportRequest } from "@/lib/export/types";
import type { PrintSpecification } from "./types";

export function buildPrintSpecification(
  request: ScoreExportRequest
): PrintSpecification {
  const duplex =
    request.scope.type === "currentPart" ||
    (request.scope.type === "measureRange" &&
      request.scope.surface.type === "part")
      ? "duplex"
      : "simplex";

  return Object.freeze({
    pageOrder: "ascending",
    duplex,
    bindingSide: "left",
    blankPagePolicy: "none",
    bookletSignatureMode: "none",
    cropBleedMm: 0,
    scalePolicy: "fitContentArea",
  });
}
