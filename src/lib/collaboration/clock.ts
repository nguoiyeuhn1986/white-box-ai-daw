/**
 * Phase 8.3 — Immutable Lamport and vector-clock operations.
 */

import { deepFreezeCanonical } from "./canonicalJson";
import type {
  CollaborationActorId,
  CollaborationVectorClock,
} from "./types";

export type CollaborationClock = Readonly<{
  actorId: CollaborationActorId;
  lamport: number;
  vector: CollaborationVectorClock;
}>;

function validCounter(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}
export function normalizeVectorClock(
  clock: Readonly<Record<string, number>>
): CollaborationVectorClock {
  const normalized: Record<string, number> = {};
  for (const actorId of Object.keys(clock).sort()) {
    const counter = clock[actorId];
    if (!validCounter(counter)) {
      throw new TypeError(`Invalid vector-clock counter for ${actorId}`);
    }
    if (counter > 0) {
      normalized[actorId] = counter;
    }
  }
  return deepFreezeCanonical(normalized);
}

export function createCollaborationClock(
  actorId: CollaborationActorId,
  initial?: Readonly<Record<string, number>>
): CollaborationClock {
  const vector = normalizeVectorClock(initial ?? {});
  return deepFreezeCanonical({
    actorId,
    lamport: Math.max(0, ...Object.values(vector)),
    vector,
  });
}

export function tickCollaborationClock(
  clock: CollaborationClock
): CollaborationClock {
  const nextCounter = (clock.vector[String(clock.actorId)] ?? 0) + 1;
  const vector = normalizeVectorClock({
    ...clock.vector,
    [String(clock.actorId)]: nextCounter,
  });
  return deepFreezeCanonical({
    actorId: clock.actorId,
    lamport: Math.max(clock.lamport + 1, nextCounter),
    vector,
  });
}

export function observeCollaborationClock(
  clock: CollaborationClock,
  remoteLamport: number,
  remoteVector: CollaborationVectorClock
): CollaborationClock {
  if (!validCounter(remoteLamport)) {
    throw new TypeError("remoteLamport must be a non-negative safe integer");
  }
  const actorIds = new Set([
    ...Object.keys(clock.vector),
    ...Object.keys(remoteVector),
  ]);
  const vector: Record<string, number> = {};
  for (const actorId of [...actorIds].sort()) {
    vector[actorId] = Math.max(
      clock.vector[actorId] ?? 0,
      remoteVector[actorId] ?? 0
    );
  }
  return deepFreezeCanonical({
    actorId: clock.actorId,
    lamport: Math.max(clock.lamport, remoteLamport) + 1,
    vector: normalizeVectorClock(vector),
  });
}

export type VectorClockRelation =
  | "equal"
  | "before"
  | "after"
  | "concurrent";

export function compareVectorClocks(
  left: CollaborationVectorClock,
  right: CollaborationVectorClock
): VectorClockRelation {
  let leftLess = false;
  let leftGreater = false;
  const actorIds = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const actorId of actorIds) {
    const a = left[actorId] ?? 0;
    const b = right[actorId] ?? 0;
    if (a < b) leftLess = true;
    if (a > b) leftGreater = true;
  }
  if (!leftLess && !leftGreater) return "equal";
  if (leftLess && !leftGreater) return "before";
  if (!leftLess && leftGreater) return "after";
  return "concurrent";
}

export function vectorClockDominates(
  left: CollaborationVectorClock,
  right: CollaborationVectorClock
): boolean {
  const relation = compareVectorClocks(left, right);
  return relation === "after" || relation === "equal";
}
