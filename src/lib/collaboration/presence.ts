/**
 * Phase 8.7 — Ephemeral collaborator presence.
 *
 * Presence never enters canonical score history, edit revision, checkpoints,
 * or persisted project data.
 */

import { deepFreezeCanonical } from "./canonicalJson";
import type {
  CollaborationDiagnostic,
  CollaborationPresence,
  CollaborationSessionPolicy,
} from "./types";
import { DEFAULT_COLLABORATION_SESSION_POLICY } from "./types";

export type CollaborationPresenceState = Readonly<{
  records: readonly CollaborationPresence[];
}>;

export type PresenceMutationResult = Readonly<{
  state: CollaborationPresenceState;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

export function createCollaborationPresenceState(): CollaborationPresenceState {
  return deepFreezeCanonical({ records: [] });
}

function uniqueSorted(values: readonly string[], maximum: number): string[] {
  return [...new Set(values.filter(Boolean))].sort().slice(0, maximum);
}

export function normalizeCollaborationPresence(
  presence: CollaborationPresence,
  policy: CollaborationSessionPolicy = DEFAULT_COLLABORATION_SESSION_POLICY
): CollaborationPresence {
  if (
    !Number.isSafeInteger(presence.heartbeatAtUnixMs) ||
    !Number.isSafeInteger(presence.expiresAtUnixMs) ||
    presence.heartbeatAtUnixMs < 0 ||
    presence.expiresAtUnixMs <= presence.heartbeatAtUnixMs
  ) {
    throw new TypeError("Presence heartbeat/expiry timestamps are invalid");
  }
  if (
    presence.expiresAtUnixMs - presence.heartbeatAtUnixMs >
    policy.presenceTtlMs
  ) {
    throw new TypeError("Presence expiry exceeds configured TTL");
  }
  if (
    presence.cursor &&
    (!Number.isSafeInteger(presence.cursor.offsetNumerator) ||
      !Number.isSafeInteger(presence.cursor.offsetDenominator) ||
      presence.cursor.offsetDenominator <= 0)
  ) {
    throw new TypeError("Presence cursor must use a finite rational offset");
  }
  const selection = {
    noteIds: uniqueSorted(
      presence.selection.noteIds,
      policy.maxPresenceSelections
    ),
    measureIds: uniqueSorted(
      presence.selection.measureIds,
      policy.maxPresenceSelections
    ),
    staffIds: uniqueSorted(
      presence.selection.staffIds,
      policy.maxPresenceSelections
    ),
  };
  return deepFreezeCanonical({
    ...presence,
    displayName: presence.displayName.trim().slice(0, 120),
    color: presence.color.trim().slice(0, 32),
    selection,
  });
}

export function upsertCollaborationPresence(input: {
  state: CollaborationPresenceState;
  presence: CollaborationPresence;
  nowUnixMs: number;
  policy?: CollaborationSessionPolicy;
}): PresenceMutationResult {
  let normalized: CollaborationPresence;
  try {
    normalized = normalizeCollaborationPresence(
      input.presence,
      input.policy ?? DEFAULT_COLLABORATION_SESSION_POLICY
    );
  } catch (error) {
    return {
      state: input.state,
      diagnostics: [
        {
          code: "COLLAB_PRESENCE_INVALID",
          severity: "error",
          message:
            error instanceof Error ? error.message : "Presence is invalid",
        },
      ],
    };
  }
  if (normalized.expiresAtUnixMs <= input.nowUnixMs) {
    return {
      state: input.state,
      diagnostics: [
        {
          code: "COLLAB_PRESENCE_ALREADY_EXPIRED",
          severity: "warning",
          message: "Expired presence update was ignored",
        },
      ],
    };
  }

  const existing = input.state.records.find(
    (record) => record.actorId === normalized.actorId
  );
  if (
    existing &&
    existing.heartbeatAtUnixMs >= normalized.heartbeatAtUnixMs
  ) {
    return {
      state: input.state,
      diagnostics: [
        {
          code: "COLLAB_PRESENCE_STALE",
          severity: "info",
          message: "Stale presence update was ignored",
        },
      ],
    };
  }
  const records = input.state.records
    .filter((record) => record.actorId !== normalized.actorId)
    .concat(normalized)
    .sort((a, b) => String(a.actorId).localeCompare(String(b.actorId)));
  return {
    state: deepFreezeCanonical({ records }),
    diagnostics: [],
  };
}

export function pruneExpiredCollaborationPresence(
  state: CollaborationPresenceState,
  nowUnixMs: number
): CollaborationPresenceState {
  const records = state.records.filter(
    (record) => record.expiresAtUnixMs > nowUnixMs
  );
  return records.length === state.records.length
    ? state
    : deepFreezeCanonical({ records });
}

export function removeCollaborationPresence(
  state: CollaborationPresenceState,
  actorId: string
): CollaborationPresenceState {
  const records = state.records.filter(
    (record) => String(record.actorId) !== actorId
  );
  return records.length === state.records.length
    ? state
    : deepFreezeCanonical({ records });
}
