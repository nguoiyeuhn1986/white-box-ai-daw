/**
 * Phase 10.2 — OIDC bearer authentication for collaboration services.
 *
 * Uses jose for verification. Client actor identifiers are never trusted;
 * account, actor, and auth session mapping is always server-side.
 */

import * as jose from "jose";
import { asCollaborationActorId } from "@/lib/collaboration";
import { asCollaborationAccountId, asCollaborationAuthSessionId } from "./identity";
import type { CollaborationSessionRevocationStore } from "./sessionRevocation";
import {
  validateAuthenticatedCollaborationPrincipal,
  type CollaborationAuthenticationProvider,
  type CollaborationCredential,
} from "./auth";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationServerResult,
} from "./types";

export const OIDC_AUTHENTICATION_ERROR_CODES = {
  TOKEN_MALFORMED: "OIDC_TOKEN_MALFORMED",
  ALG_MISMATCH: "OIDC_ALG_MISMATCH",
  TOKEN_EXPIRED: "OIDC_TOKEN_EXPIRED",
  ISSUER_MISMATCH: "OIDC_ISSUER_MISMATCH",
  AUDIENCE_MISMATCH: "OIDC_AUDIENCE_MISMATCH",
  SUBJECT_MISSING: "OIDC_SUBJECT_MISSING",
  UNKNOWN_KID: "OIDC_UNKNOWN_KID",
  SUBJECT_UNMAPPED: "OIDC_SUBJECT_UNMAPPED",
  TOKEN_REVOKED: "OIDC_TOKEN_REVOKED",
  SESSION_REVOKED: "OIDC_SESSION_REVOKED",
} as const;

export type OidcSubjectMapping = Readonly<{
  accountId: ReturnType<typeof asCollaborationAccountId>;
  actorId: ReturnType<typeof asCollaborationActorId>;
  authSessionId: ReturnType<typeof asCollaborationAuthSessionId>;
  displayName: string;
}>;

export type OidcSubjectMapper = (input: Readonly<{
  subject: string;
  issuer: string;
  audience: string | string[];
  tokenId?: string;
  nowUnixMs: number;
}>) => CollaborationServerResult<OidcSubjectMapping>;

export type OidcCollaborationAuthenticationConfig = Readonly<{
  issuer: string;
  audience: string | string[];
  clockToleranceSeconds?: number;
  algorithms?: readonly string[];
  jwks: jose.JWTVerifyGetKey;
  mapSubject: OidcSubjectMapper;
  revocationStore?: CollaborationSessionRevocationStore;
  sessionTtlMs?: number;
}>;

const DEFAULT_CLOCK_TOLERANCE_SECONDS = 30;
const DEFAULT_SESSION_TTL_MS = 8 * 60 * 60 * 1_000;
const DEFAULT_ALLOWED_ALGORITHMS = ["RS256", "ES256"] as const;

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

function classifyOidcVerificationError(
  error: unknown
): CollaborationServerResult<never> {
  if (error instanceof jose.errors.JWTExpired) {
    return authError("AUTH_EXPIRED", "OIDC token has expired");
  }
  if (error instanceof jose.errors.JOSEAlgNotAllowed) {
    return authError("AUTH_REQUIRED", "OIDC token algorithm is not allowed");
  }
  if (error instanceof jose.errors.JWTClaimValidationFailed) {
    const claim = error.claim;
    if (claim === "iss") {
      return authError("AUTH_REQUIRED", "OIDC token issuer is invalid");
    }
    if (claim === "aud") {
      return authError("AUTH_REQUIRED", "OIDC token audience is invalid");
    }
    if (claim === "sub") {
      return authError("AUTH_REQUIRED", "OIDC token subject is invalid");
    }
    if (claim === "iat" || claim === "nbf") {
      return authError("AUTH_REQUIRED", "OIDC token issued-at claim is invalid");
    }
    return authError("AUTH_REQUIRED", "OIDC token claim validation failed");
  }
  if (error instanceof jose.errors.JWSSignatureVerificationFailed) {
    return authError("AUTH_REQUIRED", "OIDC token signature is invalid");
  }
  if (error instanceof jose.errors.JWKSNoMatchingKey) {
    return authError("AUTH_REQUIRED", "OIDC token signing key is unknown");
  }
  if (error instanceof jose.errors.JWSInvalid) {
    return authError("AUTH_REQUIRED", "OIDC token is malformed");
  }
  return authError("AUTH_REQUIRED", "OIDC token verification failed");
}

export async function verifyOidcBearerToken(input: {
  token: string;
  config: OidcCollaborationAuthenticationConfig;
  nowUnixMs: number;
}): Promise<CollaborationServerResult<AuthenticatedCollaborationPrincipal>> {
  const algorithms = input.config.algorithms ?? [...DEFAULT_ALLOWED_ALGORITHMS];

  let verified: jose.JWTVerifyResult;
  try {
    verified = await jose.jwtVerify(input.token, input.config.jwks, {
      issuer: input.config.issuer,
      audience: input.config.audience,
      algorithms: [...algorithms],
      clockTolerance:
        input.config.clockToleranceSeconds ?? DEFAULT_CLOCK_TOLERANCE_SECONDS,
      currentDate: new Date(input.nowUnixMs),
    });
  } catch (error) {
    return classifyOidcVerificationError(error);
  }

  const subject =
    typeof verified.payload.sub === "string" ? verified.payload.sub.trim() : "";
  if (!subject) {
    return authError("AUTH_REQUIRED", "OIDC token subject is required");
  }

  const toleranceMs =
    (input.config.clockToleranceSeconds ?? DEFAULT_CLOCK_TOLERANCE_SECONDS) *
    1_000;
  if (typeof verified.payload.iat === "number") {
    const issuedAtUnixMs = verified.payload.iat * 1_000;
    if (issuedAtUnixMs > input.nowUnixMs + toleranceMs) {
      return authError("AUTH_REQUIRED", "OIDC token issued-at claim is in the future");
    }
  } else {
    return authError("AUTH_REQUIRED", "OIDC token issued-at claim is required");
  }

  if (typeof verified.payload.exp !== "number") {
    return authError("AUTH_REQUIRED", "OIDC token expiration claim is required");
  }

  const tokenId =
    typeof verified.payload.jti === "string"
      ? verified.payload.jti.trim()
      : undefined;

  if (input.config.revocationStore && tokenId) {
    if (
      await input.config.revocationStore.isTokenRevoked({
        tokenId,
        nowUnixMs: input.nowUnixMs,
      })
    ) {
      return authError("AUTH_REQUIRED", "OIDC token has been revoked");
    }
  }

  const mapped = input.config.mapSubject({
    subject,
    issuer: input.config.issuer,
    audience: input.config.audience,
    tokenId,
    nowUnixMs: input.nowUnixMs,
  });
  if (!mapped.ok) {
    return mapped;
  }

  if (input.config.revocationStore) {
    if (
      await input.config.revocationStore.isAuthSessionRevoked({
        authSessionId: mapped.value.authSessionId,
        nowUnixMs: input.nowUnixMs,
      })
    ) {
      return authError("AUTH_REQUIRED", "OIDC authentication session has been revoked");
    }
  }

  const issuedAtUnixMs =
    typeof verified.payload.iat === "number"
      ? verified.payload.iat * 1_000
      : input.nowUnixMs;
  const expiresAtUnixMs =
    typeof verified.payload.exp === "number"
      ? verified.payload.exp * 1_000
      : input.nowUnixMs + (input.config.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS);

  const principal: AuthenticatedCollaborationPrincipal = Object.freeze({
    accountId: mapped.value.accountId,
    actorId: mapped.value.actorId,
    authSessionId: mapped.value.authSessionId,
    displayName: mapped.value.displayName,
    authenticatedAtUnixMs: issuedAtUnixMs,
    expiresAtUnixMs,
  });

  return validateAuthenticatedCollaborationPrincipal(principal, input.nowUnixMs);
}

export function createOidcCollaborationAuthenticationProvider(
  config: OidcCollaborationAuthenticationConfig
): CollaborationAuthenticationProvider {
  return Object.freeze({
    async verify(input: {
      credential: CollaborationCredential;
      nowUnixMs: number;
    }) {
      if (input.credential.scheme !== "bearer") {
        return authError("AUTH_REQUIRED", "OIDC authentication requires a bearer credential");
      }
      return verifyOidcBearerToken({
        token: input.credential.value,
        config,
        nowUnixMs: input.nowUnixMs,
      });
    },
    async revoke(input: {
      authSessionId: AuthenticatedCollaborationPrincipal["authSessionId"];
      nowUnixMs: number;
    }) {
      if (!config.revocationStore) return;
      await config.revocationStore.revokeAuthSession({
        authSessionId: input.authSessionId,
        expiresAtUnixMs: input.nowUnixMs + (config.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS),
        nowUnixMs: input.nowUnixMs,
      });
    },
  });
}

export function createSessionTicketCollaborationAuthenticationProvider(input: {
  keyRing: import("./sessionTickets").SessionTicketKeyRing;
  revocationStore: CollaborationSessionRevocationStore;
}): CollaborationAuthenticationProvider {
  return Object.freeze({
    async verify(verifyInput: {
      credential: CollaborationCredential;
      nowUnixMs: number;
    }) {
      if (verifyInput.credential.scheme !== "session") {
        return authError(
          "AUTH_REQUIRED",
          "Session ticket authentication requires a session credential"
        );
      }

      const verified = await input.keyRing.verifyTicket({
        ticket: verifyInput.credential.value,
        nowUnixMs: verifyInput.nowUnixMs,
      });
      if (!verified.ok) return verified;

      if (
        await input.revocationStore.isTokenRevoked({
          tokenId: verified.value.jti,
          nowUnixMs: verifyInput.nowUnixMs,
        })
      ) {
        return authError("AUTH_REQUIRED", "Session ticket has been revoked");
      }

      if (
        await input.revocationStore.isAuthSessionRevoked({
          authSessionId: verified.value.authSessionId,
          nowUnixMs: verifyInput.nowUnixMs,
        })
      ) {
        return authError("AUTH_REQUIRED", "Authentication session has been revoked");
      }

      const principal: AuthenticatedCollaborationPrincipal = Object.freeze({
        accountId: verified.value.accountId,
        actorId: verified.value.actorId,
        authSessionId: verified.value.authSessionId,
        displayName: verified.value.displayName,
        authenticatedAtUnixMs: verified.value.issuedAtUnixMs,
        expiresAtUnixMs: verified.value.expiresAtUnixMs,
      });

      return validateAuthenticatedCollaborationPrincipal(
        principal,
        verifyInput.nowUnixMs
      );
    },
    async revoke(revokeInput: {
      authSessionId: AuthenticatedCollaborationPrincipal["authSessionId"];
      nowUnixMs: number;
    }) {
      await input.revocationStore.revokeAuthSession({
        authSessionId: revokeInput.authSessionId,
        expiresAtUnixMs:
          revokeInput.nowUnixMs + DEFAULT_SESSION_TTL_MS,
        nowUnixMs: revokeInput.nowUnixMs,
      });
    },
  });
}

export async function createTestOidcJwks(input: {
  kid: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
}): Promise<{
  jwks: jose.JWTVerifyGetKey;
  signToken: (
    claims: Readonly<{
      subject: string;
      audience?: string | string[];
      issuer?: string;
      expiresInSeconds?: number;
      issuedAtSeconds?: number;
      tokenId?: string;
      algorithm?: "RS256" | "ES256" | "HS256";
      extraClaims?: Record<string, unknown>;
    }>
  ) => Promise<string>;
}> {
  const publicJwk = await jose.exportJWK(input.publicKey);
  const jwks = jose.createLocalJWKSet({
    keys: [
      {
        ...publicJwk,
        kid: input.kid,
        alg: "RS256",
        use: "sig",
      },
    ],
  });

  const signToken = async (claims: Readonly<{
    subject: string;
    audience?: string | string[];
    issuer?: string;
    expiresInSeconds?: number;
    issuedAtSeconds?: number;
    tokenId?: string;
    algorithm?: "RS256" | "ES256" | "HS256";
    extraClaims?: Record<string, unknown>;
  }>) => {
    const builder = new jose.SignJWT({
      ...(claims.extraClaims ?? {}),
    })
      .setProtectedHeader({
        alg: claims.algorithm ?? "RS256",
        kid: input.kid,
      })
      .setIssuer(claims.issuer ?? "https://issuer.example.com")
      .setAudience(claims.audience ?? "collaboration")
      .setSubject(claims.subject)
      .setIssuedAt(claims.issuedAtSeconds ?? Math.floor(Date.now() / 1_000))
      .setExpirationTime(
        (claims.issuedAtSeconds ?? Math.floor(Date.now() / 1_000)) +
          (claims.expiresInSeconds ?? 3_600)
      );

    if (claims.tokenId) {
      builder.setJti(claims.tokenId);
    }

    if (claims.algorithm === "HS256") {
      const secret = new TextEncoder().encode("phase102-test-secret");
      return builder.sign(secret);
    }

    return builder.sign(input.privateKey);
  };

  return { jwks, signToken };
}

export type { CollaborationCredential };
