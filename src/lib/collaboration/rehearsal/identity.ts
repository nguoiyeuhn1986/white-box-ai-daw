/**
 * Phase 11.1 — Validated rehearsal identities.
 */

import type {
  RehearsalCommandId,
  RehearsalEpochId,
  RehearsalParticipantId,
  RehearsalSessionId,
} from "./types";

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function asSafeId<T extends string>(value: string, label: string): T {
  if (!SAFE_ID.test(value)) {
    throw new TypeError(
      `${label} must be 1-128 safe ASCII identifier characters`
    );
  }
  return value as T;
}

export function asRehearsalSessionId(value: string): RehearsalSessionId {
  return asSafeId<RehearsalSessionId>(value, "rehearsalSessionId");
}

export function asRehearsalEpochId(value: string): RehearsalEpochId {
  return asSafeId<RehearsalEpochId>(value, "rehearsalEpochId");
}

export function asRehearsalCommandId(value: string): RehearsalCommandId {
  return asSafeId<RehearsalCommandId>(value, "rehearsalCommandId");
}

export function asRehearsalParticipantId(
  value: string
): RehearsalParticipantId {
  return asSafeId<RehearsalParticipantId>(value, "rehearsalParticipantId");
}
