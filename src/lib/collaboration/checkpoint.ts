/**
 * Phase 8.8 — Verifiable collaboration checkpoints.
 */

import {
  cloneCanonicalJson,
  collaborationFingerprint,
  deepFreezeCanonical,
} from "./canonicalJson";
import type { CollaborationCommentState } from "./comments";
import type { CollaborationOperationLog } from "./operationLog";
import type { CollaborationBootstrapSnapshot } from "./snapshot";
import {
  validateCollaborationBootstrapSnapshot,
} from "./snapshot";
import type {
  CollaborationActorId,
  CollaborationCheckpointId,
  CollaborationDiagnostic,
  CollaborationProjectId,
  CollaborationVectorClock,
} from "./types";
import { COLLABORATION_PROTOCOL_VERSION } from "./types";
import { normalizeVectorClock } from "./clock";

export type CollaborationCheckpoint = Readonly<{
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  id: CollaborationCheckpointId;
  projectId: CollaborationProjectId;
  createdBy: CollaborationActorId;
  createdAtUnixMs: number;
  serverSequence: number;
  acknowledgedVector: CollaborationVectorClock;
  snapshot: CollaborationBootstrapSnapshot;
  comments: CollaborationCommentState;
  contentFingerprint: string;
}>;

function checkpointFingerprintInput(
  checkpoint: Omit<CollaborationCheckpoint, "contentFingerprint">
) {
  return {
    protocolVersion: checkpoint.protocolVersion,
    id: checkpoint.id,
    projectId: checkpoint.projectId,
    createdBy: checkpoint.createdBy,
    createdAtUnixMs: checkpoint.createdAtUnixMs,
    serverSequence: checkpoint.serverSequence,
    acknowledgedVector: checkpoint.acknowledgedVector,
    snapshot: checkpoint.snapshot,
    comments: checkpoint.comments,
  };
}

export function buildCollaborationCheckpoint(input: {
  id: CollaborationCheckpointId;
  projectId: CollaborationProjectId;
  createdBy: CollaborationActorId;
  createdAtUnixMs: number;
  log: CollaborationOperationLog;
  acknowledgedVector: CollaborationVectorClock;
  snapshot: CollaborationBootstrapSnapshot;
  comments: CollaborationCommentState;
}): CollaborationCheckpoint {
  if (input.snapshot.projectId !== input.projectId) {
    throw new TypeError("Checkpoint snapshot project mismatch");
  }
  const withoutFingerprint: Omit<
    CollaborationCheckpoint,
    "contentFingerprint"
  > = {
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    id: input.id,
    projectId: input.projectId,
    createdBy: input.createdBy,
    createdAtUnixMs: input.createdAtUnixMs,
    serverSequence: input.log.lastServerSequence,
    acknowledgedVector: normalizeVectorClock(input.acknowledgedVector),
    snapshot: cloneCanonicalJson(input.snapshot),
    comments: cloneCanonicalJson(input.comments),
  };
  return deepFreezeCanonical({
    ...withoutFingerprint,
    contentFingerprint: collaborationFingerprint(
      checkpointFingerprintInput(withoutFingerprint),
      "colc"
    ),
  });
}

export function validateCollaborationCheckpoint(
  checkpoint: CollaborationCheckpoint
): CollaborationDiagnostic[] {
  const diagnostics = [
    ...validateCollaborationBootstrapSnapshot(checkpoint.snapshot),
  ];
  if (checkpoint.projectId !== checkpoint.snapshot.projectId) {
    diagnostics.push({
      code: "COLLAB_CHECKPOINT_PROJECT_MISMATCH",
      severity: "error",
      message: "Checkpoint project does not match snapshot project",
    });
  }
  if (
    !Number.isSafeInteger(checkpoint.serverSequence) ||
    checkpoint.serverSequence < 0 ||
    !Number.isSafeInteger(checkpoint.createdAtUnixMs) ||
    checkpoint.createdAtUnixMs < 0
  ) {
    diagnostics.push({
      code: "COLLAB_CHECKPOINT_COUNTER_INVALID",
      severity: "error",
      message: "Checkpoint sequence/timestamp is invalid",
    });
  }
  const expected = collaborationFingerprint(
    checkpointFingerprintInput(checkpoint),
    "colc"
  );
  if (checkpoint.contentFingerprint !== expected) {
    diagnostics.push({
      code: "COLLAB_CHECKPOINT_FINGERPRINT_MISMATCH",
      severity: "error",
      message: "Checkpoint fingerprint does not match its contents",
    });
  }
  return diagnostics;
}

export function checkpointCoversOperationLog(
  checkpoint: CollaborationCheckpoint,
  log: CollaborationOperationLog
): boolean {
  return checkpoint.serverSequence >= log.compactedThroughServerSequence;
}
