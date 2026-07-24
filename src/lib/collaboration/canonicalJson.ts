/**
 * Phase 8.1 — Browser-safe canonical JSON and deterministic fingerprints.
 *
 * Collaboration protocol data must be portable across browser, worker, and
 * provider boundaries. This module intentionally avoids Node crypto and never
 * accepts runtime handles, functions, symbols, bigint values, or cycles.
 */

export type CanonicalJsonPrimitive = string | number | boolean | null;
export type CanonicalJsonValue =
  | CanonicalJsonPrimitive
  | readonly CanonicalJsonValue[]
  | { readonly [key: string]: CanonicalJsonValue };

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function canonicalize(
  value: unknown,
  ancestors: Set<object>,
  path: string
): CanonicalJsonValue | undefined {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError(`Non-finite number at ${path}`);
    }
    return Object.is(value, -0) ? 0 : value;
  }

  if (value === undefined) {
    return undefined;
  }

  if (
    typeof value === "function" ||
    typeof value === "symbol" ||
    typeof value === "bigint"
  ) {
    throw new TypeError(`Non-JSON value at ${path}`);
  }

  if (typeof value !== "object") {
    throw new TypeError(`Unsupported value at ${path}`);
  }

  if (ancestors.has(value)) {
    throw new TypeError(`Cyclic value at ${path}`);
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item, index) => {
        const normalized = canonicalize(item, ancestors, `${path}[${index}]`);
        return normalized === undefined ? null : normalized;
      });
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(`Non-plain object at ${path}`);
    }

    const record = value as Record<string, unknown>;
    const normalized: Record<string, CanonicalJsonValue> = {};
    for (const key of Object.keys(record).sort()) {
      if (FORBIDDEN_KEYS.has(key)) {
        throw new TypeError(`Forbidden object key at ${path}.${key}`);
      }
      const item = canonicalize(record[key], ancestors, `${path}.${key}`);
      if (item !== undefined) {
        normalized[key] = item;
      }
    }
    return normalized;
  } finally {
    ancestors.delete(value);
  }
}

export function toCanonicalJsonValue(value: unknown): CanonicalJsonValue {
  const normalized = canonicalize(value, new Set(), "$");
  if (normalized === undefined) {
    throw new TypeError("Top-level undefined is not canonical JSON");
  }
  return normalized;
}

export function stableJsonStringify(value: unknown): string {
  return JSON.stringify(toCanonicalJsonValue(value));
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function cloneCanonicalJson<T>(value: T): T {
  return JSON.parse(stableJsonStringify(value)) as T;
}

export function deepFreezeCanonical<T>(value: T): Readonly<T> {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  for (const item of Object.values(value as Record<string, unknown>)) {
    deepFreezeCanonical(item);
  }
  return value;
}

function hash32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
    hash ^= hash >>> 13;
  }
  return hash >>> 0;
}

function hex32(value: number): string {
  return value.toString(16).padStart(8, "0");
}

/**
 * Stable non-cryptographic content identity.
 *
 * Authentication remains a provider responsibility; this fingerprint detects
 * accidental corruption, divergent retries, and deterministic protocol forks.
 */
export function collaborationFingerprint(
  value: unknown,
  prefix = "colf"
): string {
  const json = stableJsonStringify(value);
  return `${prefix}_${hex32(hash32(json, 0x811c9dc5))}${hex32(
    hash32(json, 0x9e3779b9)
  )}`;
}
