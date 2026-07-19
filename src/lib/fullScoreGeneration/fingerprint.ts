/**
 * Phase 5.1 — Source fingerprint (scope identity only — no analysis).
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { GenerationSourceScope } from "./types";
import {
  serializeGlobalPosition,
  serializeRational,
  stableFingerprint,
} from "./serialize";

/**
 * Deterministic fingerprint of generation source scope.
 * Same scope identity → same fingerprint (no Date / random).
 */
export function computeGenerationSourceFingerprint(
  source: GenerationSourceScope,
  extras: { documentId: string; expectedRevision: number; seed: string }
): string {
  const parts: string[] = [
    extras.documentId,
    String(extras.expectedRevision),
    extras.seed,
    source.type,
  ];

  if (source.type === "selectedNotes") {
    parts.push(
      ...[...source.noteIds.map(String)].sort()
    );
  } else if (source.type === "measureRange") {
    parts.push(String(source.startMeasureId), String(source.endMeasureId));
    if (source.instrumentIds) {
      parts.push(...[...source.instrumentIds.map(String)].sort());
    }
  } else {
    parts.push(...[...source.trackIds.map(String)].sort());
    parts.push(serializeGlobalPosition(source.start));
    parts.push(serializeGlobalPosition(source.end));
  }

  return stableFingerprint(parts);
}

export function comparePositionsCanonical(
  a: { measureId: string; position: { numerator: number; denominator: number } },
  b: { measureId: string; position: { numerator: number; denominator: number } },
  measureOrder: readonly string[]
): number {
  const ai = measureOrder.indexOf(String(a.measureId));
  const bi = measureOrder.indexOf(String(b.measureId));
  if (ai !== bi) {
    if (ai < 0 && bi < 0) {
      return String(a.measureId).localeCompare(String(b.measureId));
    }
    if (ai < 0) return 1;
    if (bi < 0) return -1;
    return ai - bi;
  }
  const cmp =
    normalizeRational(a.position).numerator *
      normalizeRational(b.position).denominator -
    normalizeRational(b.position).numerator *
      normalizeRational(a.position).denominator;
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

export function slotKey(
  instrumentId: string,
  measureId: string,
  position: { numerator: number; denominator: number }
): string {
  return `${instrumentId}|${measureId}|${serializeRational(position)}`;
}
