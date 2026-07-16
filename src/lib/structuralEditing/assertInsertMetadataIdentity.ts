/**
 * Phase 3F.7 — Insert must preserve metadata identity (note-ID + measure-ID anchors).
 * Pure comparison helper for planners/tests — insert apply does not rewrite metadata.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { classifyStructuralDependencies } from "./classifyStructuralDependencies";

export type MetadataIdentitySnapshot = {
  noteIdEntityKeys: readonly string[];
  pointAnchorKeys: readonly string[];
  spanKeys: readonly string[];
  structuralEventIds: readonly string[];
};

function snapshot(
  state: Readonly<CommandBusHistoryState>
): MetadataIdentitySnapshot {
  const inv = classifyStructuralDependencies(state);
  const noteIdEntityKeys = inv.noteIdBased.map(
    (d) => `${d.kind}:${d.entityId}:${(d.noteIds ?? []).map(String).join(",")}`
  );
  const pointAnchorKeys = inv.pointAnchors.map(
    (d) =>
      `${d.kind}:${d.entityId}:${(d.measureIds ?? []).map(String).join(",")}`
  );
  const spanKeys = inv.spans.map(
    (d) =>
      `${d.kind}:${d.entityId}:${(d.measureIds ?? []).map(String).join(",")}`
  );
  const structuralEventIds = inv.structuralEvents.map((d) => d.entityId);
  return Object.freeze({
    noteIdEntityKeys: Object.freeze([...noteIdEntityKeys].sort()),
    pointAnchorKeys: Object.freeze([...pointAnchorKeys].sort()),
    spanKeys: Object.freeze([...spanKeys].sort()),
    structuralEventIds: Object.freeze([...structuralEventIds].sort()),
  });
}

/**
 * After insert / insert-range, note-ID relations and measure-anchored marks
 * must keep the same entity IDs and measure attachments (no duplication).
 * Structural score events may gain restore/inserted meter events — those IDs
 * are allowed to grow; pre-existing IDs must remain.
 */
export function assertInsertMetadataIdentityPreserved(input: {
  before: Readonly<CommandBusHistoryState>;
  after: Readonly<CommandBusHistoryState>;
}): { ok: boolean; message?: string } {
  const a = snapshot(input.before);
  const b = snapshot(input.after);

  const same = (x: readonly string[], y: readonly string[]) =>
    x.length === y.length && x.every((v, i) => v === y[i]);

  if (!same(a.noteIdEntityKeys, b.noteIdEntityKeys)) {
    return {
      ok: false,
      message: "Insert mutated note-ID based metadata identity",
    };
  }
  if (!same(a.pointAnchorKeys, b.pointAnchorKeys)) {
    return {
      ok: false,
      message: "Insert mutated point-anchor measure attachments",
    };
  }
  if (!same(a.spanKeys, b.spanKeys)) {
    return {
      ok: false,
      message: "Insert mutated span measure attachments",
    };
  }
  for (const id of a.structuralEventIds) {
    if (!b.structuralEventIds.includes(id)) {
      return {
        ok: false,
        message: `Insert dropped structural event "${id}"`,
      };
    }
  }
  return { ok: true };
}

export function freezeMetadataIdentitySnapshot(
  state: Readonly<CommandBusHistoryState>
): MetadataIdentitySnapshot {
  return snapshot(state);
}
