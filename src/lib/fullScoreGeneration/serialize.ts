/**
 * Phase 5.1 — Deterministic serialization helpers.
 *
 * No Date.now, Math.random, or unstable key order.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type {
  FullScoreGenerationPlan,
  FullScoreGenerationRequest,
} from "./types";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

/** Recursively sort object keys for stable JSON. */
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

export function serializeGenerationRequest(
  request: FullScoreGenerationRequest
): string {
  return serializeCanonical(request);
}

export function serializeGenerationPlan(
  plan: FullScoreGenerationPlan
): string {
  return serializeCanonical(plan);
}

/** Stable non-crypto fingerprint string from ordered parts. */
export function stableFingerprint(parts: readonly string[]): string {
  let hash = 5381;
  const joined = parts.join("\u0001");
  for (let i = 0; i < joined.length; i += 1) {
    hash = ((hash << 5) + hash) ^ joined.charCodeAt(i);
  }
  return `gfp_${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
