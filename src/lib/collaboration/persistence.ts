/**
 * Phase 8.8 / 8.9 — Narrow project persistence boundary.
 *
 * Persisted: project identity, enablement policy, review comments, checkpoint
 * fingerprint. Excluded: auth, transport, presence, pending/retry queues,
 * participant heartbeats, sockets, and runtime clocks.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
  stableJsonStringify,
} from "./canonicalJson";
import {
  createCollaborationCommentState,
  type CollaborationCommentState,
} from "./comments";
import type {
  CollaborationDiagnostic,
  CollaborationProjectId,
} from "./types";

export type PersistedCollaborationProjectState = Readonly<{
  schemaVersion: 1;
  enabled: boolean;
  projectId: CollaborationProjectId;
  comments: CollaborationCommentState;
  lastCheckpointFingerprint?: string;
}>;

export type ParsePersistedCollaborationStateResult =
  | Readonly<{
      ok: true;
      state: PersistedCollaborationProjectState;
      diagnostics: readonly CollaborationDiagnostic[];
    }>
  | Readonly<{
      ok: false;
      diagnostics: readonly CollaborationDiagnostic[];
    }>;

export function createPersistedCollaborationProjectState(input: {
  enabled: boolean;
  projectId: CollaborationProjectId;
  comments?: CollaborationCommentState;
  lastCheckpointFingerprint?: string;
}): PersistedCollaborationProjectState {
  return deepFreezeCanonical({
    schemaVersion: 1 as const,
    enabled: input.enabled,
    projectId: input.projectId,
    comments: createCollaborationCommentState(input.comments?.threads ?? []),
    ...(input.lastCheckpointFingerprint
      ? { lastCheckpointFingerprint: input.lastCheckpointFingerprint }
      : {}),
  });
}

export function serializePersistedCollaborationProjectState(
  state: PersistedCollaborationProjectState
): string {
  return stableJsonStringify(state);
}

export function parsePersistedCollaborationProjectState(
  serialized: string
): ParsePersistedCollaborationStateResult {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    return {
      ok: false,
      diagnostics: [
        {
          code: "COLLAB_PERSISTENCE_JSON_INVALID",
          severity: "error",
          message: "Persisted collaboration state is not valid JSON",
        },
      ],
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "COLLAB_PERSISTENCE_SHAPE_INVALID",
          severity: "error",
          message: "Persisted collaboration state must be an object",
        },
      ],
    };
  }
  const record = value as Record<string, unknown>;
  if (
    record.schemaVersion !== 1 ||
    typeof record.enabled !== "boolean" ||
    typeof record.projectId !== "string" ||
    !record.comments ||
    typeof record.comments !== "object"
  ) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "COLLAB_PERSISTENCE_VERSION_OR_FIELDS_INVALID",
          severity: "error",
          message: "Unsupported collaboration persistence schema",
        },
      ],
    };
  }
  const forbiddenRuntimeFields = [
    "authToken",
    "authContext",
    "presence",
    "pending",
    "offlineQueue",
    "remoteApplications",
    "transport",
    "socket",
    "vectorClock",
  ].filter((key) => key in record);
  if (forbiddenRuntimeFields.length > 0) {
    return {
      ok: false,
      diagnostics: [
        {
          code: "COLLAB_PERSISTENCE_RUNTIME_FIELD_FORBIDDEN",
          severity: "error",
          message: "Runtime collaboration fields cannot be persisted",
          entityIds: forbiddenRuntimeFields,
        },
      ],
    };
  }
  const state = cloneCanonicalJson(
    value
  ) as PersistedCollaborationProjectState;
  return { ok: true, state: deepFreezeCanonical(state), diagnostics: [] };
}
