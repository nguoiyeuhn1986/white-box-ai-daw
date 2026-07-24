/**
 * Phase 8.1 — Immutable bootstrap snapshot.
 *
 * A collaboration snapshot is a transfer/checkpoint artifact, not a second
 * mutable score store. All edits still execute through the canonical command
 * bus after bootstrap.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { toNotationHistorySnapshot } from "@/lib/editing/commandBus";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import {
  cloneCanonicalJson,
  collaborationFingerprint,
  deepFreezeCanonical,
} from "./canonicalJson";
import type {
  CollaborationDiagnostic,
  CollaborationProjectId,
} from "./types";
import { COLLABORATION_PROTOCOL_VERSION } from "./types";

export type CollaborationBootstrapSnapshot = Readonly<{
  protocolVersion: typeof COLLABORATION_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  sourceRevision: number;
  sourceFingerprint: string;
  notation: NotationHistorySnapshot;
}>;

function fingerprintInput(input: {
  projectId: CollaborationProjectId;
  sourceRevision: number;
  notation: NotationHistorySnapshot;
}) {
  return {
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: input.projectId,
    sourceRevision: input.sourceRevision,
    notation: input.notation,
  };
}
export function buildCollaborationBootstrapSnapshot(input: {
  projectId: CollaborationProjectId;
  state: Readonly<CommandBusHistoryState>;
}): CollaborationBootstrapSnapshot {
  const notation = cloneCanonicalJson(toNotationHistorySnapshot(input.state));
  const sourceRevision = Number(input.state.editRevision);
  const sourceFingerprint = collaborationFingerprint(
    fingerprintInput({
      projectId: input.projectId,
      sourceRevision,
      notation,
    }),
    "cols"
  );
  return deepFreezeCanonical({
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: input.projectId,
    sourceRevision,
    sourceFingerprint,
    notation,
  });
}

export function validateCollaborationBootstrapSnapshot(
  snapshot: CollaborationBootstrapSnapshot
): CollaborationDiagnostic[] {
  const diagnostics: CollaborationDiagnostic[] = [];
  if (snapshot.protocolVersion !== COLLABORATION_PROTOCOL_VERSION) {
    diagnostics.push({
      code: "COLLAB_SNAPSHOT_VERSION_UNSUPPORTED",
      severity: "error",
      message: `Unsupported snapshot version ${String(
        snapshot.protocolVersion
      )}`,
    });
  }
  if (
    !Number.isSafeInteger(snapshot.sourceRevision) ||
    snapshot.sourceRevision < 0
  ) {
    diagnostics.push({
      code: "COLLAB_SNAPSHOT_REVISION_INVALID",
      severity: "error",
      message: "Snapshot revision must be a non-negative safe integer",
    });
  }
  const expected = collaborationFingerprint(
    fingerprintInput({
      projectId: snapshot.projectId,
      sourceRevision: snapshot.sourceRevision,
      notation: snapshot.notation,
    }),
    "cols"
  );
  if (snapshot.sourceFingerprint !== expected) {
    diagnostics.push({
      code: "COLLAB_SNAPSHOT_FINGERPRINT_MISMATCH",
      severity: "error",
      message: "Snapshot fingerprint does not match canonical notation",
    });
  }
  return diagnostics;
}

export function collaborationSnapshotUnchanged(
  snapshot: CollaborationBootstrapSnapshot,
  state: Readonly<CommandBusHistoryState>
): boolean {
  const rebuilt = buildCollaborationBootstrapSnapshot({
    projectId: snapshot.projectId,
    state,
  });
  return (
    rebuilt.sourceRevision === snapshot.sourceRevision &&
    rebuilt.sourceFingerprint === snapshot.sourceFingerprint
  );
}
