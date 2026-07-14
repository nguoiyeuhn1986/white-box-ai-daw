/**
 * Phase 3A.1 — Canonical editing command bus identifiers.
 *
 * Opaque branded IDs only. Pure handlers must never mint wall-clock or
 * random IDs; callers obtain IDs from EditingIdFactory on context.
 */

export type EditCommandId = string & { readonly __brand: "EditCommandId" };
export type EditTransactionId = string & { readonly __brand: "EditTransactionId" };
/**
 * Monotonic command-bus score revision for optimistic concurrency.
 * Distinct from derived Full Score render fingerprints.
 */
export type EditRevision = number & { readonly __brand: "EditRevision" };

export function asEditCommandId(id: string): EditCommandId {
  return id as EditCommandId;
}

export function asEditTransactionId(id: string): EditTransactionId {
  return id as EditTransactionId;
}

export function asEditRevision(revision: number): EditRevision {
  return revision as EditRevision;
}
