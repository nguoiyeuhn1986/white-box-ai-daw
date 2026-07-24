/**
 * Phase 9.2 — Authentication provider boundary.
 *
 * Credentials are accepted only by the provider. A successful verification
 * returns a credential-free principal that is safe to pass to server services.
 */

import { cloneCanonicalJson, deepFreezeCanonical } from "@/lib/collaboration";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationServerResult,
} from "./types";

export type CollaborationCredential = Readonly<{
  scheme: "bearer" | "session";
  value: string;
}>;

export interface CollaborationAuthenticationProvider {
  verify(input: {
    credential: CollaborationCredential;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<AuthenticatedCollaborationPrincipal>>;
  revoke?(input: {
    authSessionId: AuthenticatedCollaborationPrincipal["authSessionId"];
    nowUnixMs: number;
  }): Promise<void>;
}

export function validateAuthenticatedCollaborationPrincipal(
  principal: AuthenticatedCollaborationPrincipal,
  nowUnixMs: number
): CollaborationServerResult<AuthenticatedCollaborationPrincipal> {
  if (
    !Number.isSafeInteger(nowUnixMs) ||
    nowUnixMs < 0 ||
    !Number.isSafeInteger(principal.authenticatedAtUnixMs) ||
    !Number.isSafeInteger(principal.expiresAtUnixMs) ||
    principal.authenticatedAtUnixMs < 0 ||
    principal.expiresAtUnixMs <= principal.authenticatedAtUnixMs
  ) {
    return {
      ok: false,
      error: {
        code: "AUTH_REQUIRED",
        retryable: false,
        message: "Authentication principal timestamps are invalid",
      },
    };
  }
  if (principal.expiresAtUnixMs <= nowUnixMs) {
    return {
      ok: false,
      error: {
        code: "AUTH_EXPIRED",
        retryable: false,
        message: "Authentication session has expired",
      },
    };
  }
  const displayName = principal.displayName.trim().slice(0, 120);
  if (!displayName) {
    return {
      ok: false,
      error: {
        code: "AUTH_REQUIRED",
        retryable: false,
        message: "Authenticated display name is required",
      },
    };
  }
  return {
    ok: true,
    value: deepFreezeCanonical(
      cloneCanonicalJson({ ...principal, displayName })
    ),
  };
}

export type InMemoryAuthenticationRecord = Readonly<{
  credential: CollaborationCredential;
  principal: AuthenticatedCollaborationPrincipal;
  revoked?: boolean;
}>;

/**
 * Deterministic test/development provider. Production providers must validate
 * signed sessions externally and must never construct trust from client actor
 * fields.
 */
export function createInMemoryCollaborationAuthenticationProvider(
  records: readonly InMemoryAuthenticationRecord[]
): CollaborationAuthenticationProvider {
  const state = records.map((record) => ({
    credential: { ...record.credential },
    principal: cloneCanonicalJson(record.principal),
    revoked: record.revoked ?? false,
  }));
  return {
    async verify(input) {
      const record = state.find(
        (candidate) =>
          !candidate.revoked &&
          candidate.credential.scheme === input.credential.scheme &&
          candidate.credential.value === input.credential.value
      );
      if (!record) {
        return {
          ok: false,
          error: {
            code: "AUTH_REQUIRED",
            retryable: false,
            message: "Credential is invalid or revoked",
          },
        };
      }
      return validateAuthenticatedCollaborationPrincipal(
        record.principal,
        input.nowUnixMs
      );
    },
    async revoke(input) {
      const record = state.find(
        (candidate) =>
          candidate.principal.authSessionId === input.authSessionId
      );
      if (record) record.revoked = true;
    },
  };
}
