/**
 * Phase 10.2 — Short-lived rotating collaboration session tickets.
 *
 * Tickets are signed JWTs with a key id. Roles are intentionally absent;
 * authorization always reads durable membership at request time.
 */

import * as jose from "jose";
import { asCollaborationActorId } from "@/lib/collaboration";
import { asCollaborationAccountId, asCollaborationAuthSessionId } from "./identity";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationServerResult,
} from "./types";

export type SessionTicketKeyState = "active" | "retiring" | "revoked";

export const SESSION_TICKET_CLAIMS = {
  ACTOR_ID: "collab_actor",
  AUTH_SESSION_ID: "collab_auth_session",
  DISPLAY_NAME: "collab_display_name",
} as const;

export type SessionTicketClaims = Readonly<{
  jti: string;
  accountId: ReturnType<typeof asCollaborationAccountId>;
  actorId: ReturnType<typeof asCollaborationActorId>;
  authSessionId: ReturnType<typeof asCollaborationAuthSessionId>;
  displayName: string;
  issuedAtUnixMs: number;
  expiresAtUnixMs: number;
}>;

export type SessionTicketKeyDescriptor = Readonly<{
  kid: string;
  state: SessionTicketKeyState;
}>;

type InternalSessionTicketKey = Readonly<{
  kid: string;
  state: SessionTicketKeyState;
  privateKey?: CryptoKey;
  publicKey: CryptoKey;
}>;

export type SessionTicketKeyRing = Readonly<{
  listKeys: () => readonly SessionTicketKeyDescriptor[];
  getActiveKeyId: () => string | null;
  rotateKey: (input: {
    kid: string;
    privateKey: CryptoKey;
    publicKey: CryptoKey;
    nowUnixMs: number;
  }) => Promise<void>;
  retireActiveKey: (input: { nowUnixMs: number }) => Promise<void>;
  revokeKey: (input: { kid: string; nowUnixMs: number }) => Promise<void>;
  issueTicket: (input: {
    principal: AuthenticatedCollaborationPrincipal;
    nowUnixMs: number;
    ttlMs?: number;
    tokenId?: string;
  }) => Promise<CollaborationServerResult<string>>;
  verifyTicket: (input: {
    ticket: string;
    nowUnixMs: number;
    clockToleranceSeconds?: number;
  }) => Promise<CollaborationServerResult<SessionTicketClaims>>;
}>;

const DEFAULT_SESSION_TICKET_TTL_MS = 15 * 60 * 1_000;
const DEFAULT_CLOCK_TOLERANCE_SECONDS = 30;
const ALLOWED_SIGNING_ALGORITHMS = ["RS256", "ES256"] as const;

function authError(
  code: "AUTH_REQUIRED" | "AUTH_EXPIRED",
  message: string
): CollaborationServerResult<never> {
  return {
    ok: false,
    error: {
      code,
      message,
      retryable: code === "AUTH_EXPIRED",
    },
  };
}

function freezeClaims(claims: SessionTicketClaims): SessionTicketClaims {
  return Object.freeze({ ...claims });
}

function claimsFromPayload(
  payload: jose.JWTPayload
): CollaborationServerResult<SessionTicketClaims> {
  const subject = typeof payload.sub === "string" ? payload.sub.trim() : "";
  const actorIdRaw = payload[SESSION_TICKET_CLAIMS.ACTOR_ID];
  const authSessionIdRaw = payload[SESSION_TICKET_CLAIMS.AUTH_SESSION_ID];
  const displayNameRaw = payload[SESSION_TICKET_CLAIMS.DISPLAY_NAME];
  const jti = typeof payload.jti === "string" ? payload.jti.trim() : "";

  if (
    !subject ||
    typeof actorIdRaw !== "string" ||
    typeof authSessionIdRaw !== "string" ||
    typeof displayNameRaw !== "string" ||
    !jti ||
    typeof payload.iat !== "number" ||
    typeof payload.exp !== "number"
  ) {
    return authError("AUTH_REQUIRED", "Session ticket claims are incomplete");
  }

  const displayName = displayNameRaw.trim().slice(0, 120);
  if (!displayName) {
    return authError("AUTH_REQUIRED", "Session ticket display name is required");
  }

  return {
    ok: true,
    value: freezeClaims({
      jti,
      accountId: asCollaborationAccountId(subject),
      actorId: asCollaborationActorId(actorIdRaw),
      authSessionId: asCollaborationAuthSessionId(authSessionIdRaw),
      displayName,
      issuedAtUnixMs: payload.iat * 1_000,
      expiresAtUnixMs: payload.exp * 1_000,
    }),
  };
}

function verifyKeysForState(
  keys: ReadonlyMap<string, InternalSessionTicketKey>
): CryptoKey[] {
  return [...keys.values()]
    .filter((entry) => entry.state === "active" || entry.state === "retiring")
    .map((entry) => entry.publicKey);
}

export async function createCollaborationSessionTicketKeyRing(input: {
  keys: ReadonlyArray<{
    kid: string;
    state: SessionTicketKeyState;
    privateKey?: CryptoKey;
    publicKey: CryptoKey;
  }>;
}): Promise<SessionTicketKeyRing> {
  const keys = new Map<string, InternalSessionTicketKey>();
  for (const entry of input.keys) {
    if (entry.state === "active" && !entry.privateKey) {
      throw new TypeError("Active session ticket keys require a private key");
    }
    if (entry.state !== "active" && entry.privateKey) {
      throw new TypeError("Only active session ticket keys may include a private key");
    }
    keys.set(entry.kid, Object.freeze({ ...entry }));
  }

  const listKeys = () =>
    Object.freeze(
      [...keys.values()]
        .map((entry) =>
          Object.freeze({
            kid: entry.kid,
            state: entry.state,
          })
        )
        .sort((left, right) => left.kid.localeCompare(right.kid))
    );

  const getActiveKeyId = () => {
    const active = [...keys.values()].find((entry) => entry.state === "active");
    return active?.kid ?? null;
  };

  const rotateKey = async (rotateInput: {
    kid: string;
    privateKey: CryptoKey;
    publicKey: CryptoKey;
    nowUnixMs: number;
  }) => {
    void rotateInput.nowUnixMs;
    for (const entry of keys.values()) {
      if (entry.state === "active") {
        keys.set(entry.kid, Object.freeze({
          kid: entry.kid,
          state: "retiring",
          publicKey: entry.publicKey,
        }));
      }
    }
    keys.set(
      rotateInput.kid,
      Object.freeze({
        kid: rotateInput.kid,
        state: "active",
        privateKey: rotateInput.privateKey,
        publicKey: rotateInput.publicKey,
      })
    );
  };

  const retireActiveKey = async (retireInput: { nowUnixMs: number }) => {
    void retireInput.nowUnixMs;
    for (const entry of keys.values()) {
      if (entry.state === "active") {
        keys.set(entry.kid, Object.freeze({
          kid: entry.kid,
          state: "retiring",
          publicKey: entry.publicKey,
        }));
      }
    }
  };

  const revokeKey = async (revokeInput: { kid: string; nowUnixMs: number }) => {
    void revokeInput.nowUnixMs;
    const entry = keys.get(revokeInput.kid);
    if (!entry) return;
    keys.set(
      revokeInput.kid,
      Object.freeze({
        kid: entry.kid,
        state: "revoked",
        publicKey: entry.publicKey,
      })
    );
  };

  const issueTicket = async (issueInput: {
    principal: AuthenticatedCollaborationPrincipal;
    nowUnixMs: number;
    ttlMs?: number;
    tokenId?: string;
  }): Promise<CollaborationServerResult<string>> => {
    const active = [...keys.values()].find((entry) => entry.state === "active");
    if (!active?.privateKey) {
      return authError(
        "AUTH_REQUIRED",
        "No active session ticket signing key is available"
      );
    }

    const ttlMs = issueInput.ttlMs ?? DEFAULT_SESSION_TICKET_TTL_MS;
    const tokenId = issueInput.tokenId ?? `ticket-${issueInput.nowUnixMs}`;
    const expiresAtUnixMs = issueInput.nowUnixMs + ttlMs;

    const ticket = await new jose.SignJWT({
      [SESSION_TICKET_CLAIMS.ACTOR_ID]: String(issueInput.principal.actorId),
      [SESSION_TICKET_CLAIMS.AUTH_SESSION_ID]: String(
        issueInput.principal.authSessionId
      ),
      [SESSION_TICKET_CLAIMS.DISPLAY_NAME]: issueInput.principal.displayName,
    })
      .setProtectedHeader({ alg: "RS256", kid: active.kid })
      .setIssuer("collaboration-session-ticket")
      .setSubject(String(issueInput.principal.accountId))
      .setJti(tokenId)
      .setIssuedAt(Math.floor(issueInput.nowUnixMs / 1_000))
      .setExpirationTime(Math.floor(expiresAtUnixMs / 1_000))
      .sign(active.privateKey);

    return { ok: true, value: ticket };
  };

  const verifyTicket = async (verifyInput: {
    ticket: string;
    nowUnixMs: number;
    clockToleranceSeconds?: number;
  }): Promise<CollaborationServerResult<SessionTicketClaims>> => {
    const verifyKeys = verifyKeysForState(keys);
    if (verifyKeys.length === 0) {
      return authError("AUTH_REQUIRED", "No session ticket verification keys are available");
    }

    const jwks = jose.createLocalJWKSet({
      keys: await Promise.all(
        [...keys.values()]
          .filter(
            (entry) => entry.state === "active" || entry.state === "retiring"
          )
          .map(async (entry) => {
            const jwk = await jose.exportJWK(entry.publicKey);
            return {
              ...jwk,
              kid: entry.kid,
              alg: "RS256",
              use: "sig",
            };
          })
      ),
    });

    try {
      const verified = await jose.jwtVerify(verifyInput.ticket, jwks, {
        issuer: "collaboration-session-ticket",
        algorithms: [...ALLOWED_SIGNING_ALGORITHMS],
        clockTolerance:
          verifyInput.clockToleranceSeconds ?? DEFAULT_CLOCK_TOLERANCE_SECONDS,
        currentDate: new Date(verifyInput.nowUnixMs),
      });

      const kid = verified.protectedHeader.kid;
      const key = typeof kid === "string" ? keys.get(kid) : undefined;
      if (!key || key.state === "revoked") {
        return authError("AUTH_REQUIRED", "Session ticket signing key is revoked or unknown");
      }

      return claimsFromPayload(verified.payload);
    } catch (error) {
      if (error instanceof jose.errors.JWTExpired) {
        return authError("AUTH_EXPIRED", "Session ticket has expired");
      }
      if (error instanceof jose.errors.JOSEAlgNotAllowed) {
        return authError("AUTH_REQUIRED", "Session ticket algorithm is not allowed");
      }
      if (error instanceof jose.errors.JWSSignatureVerificationFailed) {
        return authError("AUTH_REQUIRED", "Session ticket signature is invalid");
      }
      return authError("AUTH_REQUIRED", "Session ticket is malformed");
    }
  };

  return Object.freeze({
    listKeys,
    getActiveKeyId,
    rotateKey,
    retireActiveKey,
    revokeKey,
    issueTicket,
    verifyTicket,
  });
}

export async function generateSessionTicketKeyPair(): Promise<{
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}> {
  return jose.generateKeyPair("RS256");
}

export function principalFromSessionTicketClaims(
  claims: SessionTicketClaims
): AuthenticatedCollaborationPrincipal {
  return Object.freeze({
    accountId: claims.accountId,
    actorId: claims.actorId,
    authSessionId: claims.authSessionId,
    displayName: claims.displayName,
    authenticatedAtUnixMs: claims.issuedAtUnixMs,
    expiresAtUnixMs: claims.expiresAtUnixMs,
  });
}
