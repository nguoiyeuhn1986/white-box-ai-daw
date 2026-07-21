/**
 * Phase 7.1 — Deterministic export serialization helpers.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { CanonicalExportSnapshot } from "./types";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeysDeep(value[key]);
    }
    return out;
  }
  return value;
}

export function serializeCanonical(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

export function serializeRational(r: Rational): string {
  const n = normalizeRational(r);
  return `${n.numerator}/${n.denominator}`;
}

export function serializeGlobalPosition(p: GlobalRationalPosition): string {
  return `${String(p.measureId)}@${serializeRational(p.position)}`;
}

export function stableExportFingerprint(parts: readonly string[]): string {
  let hash = 5381;
  const joined = parts.join("\u0001");
  for (let i = 0; i < joined.length; i += 1) {
    hash = ((hash << 5) + hash) ^ joined.charCodeAt(i);
  }
  return `exf_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function serializeCanonicalExportSnapshot(
  snapshot: CanonicalExportSnapshot
): string {
  return serializeCanonical(snapshot);
}

export function parseSerializedCanonicalExportSnapshot(
  json: string
): CanonicalExportSnapshot {
  return JSON.parse(json) as CanonicalExportSnapshot;
}
