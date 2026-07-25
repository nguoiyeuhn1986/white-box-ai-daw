/**
 * Phase 10.2 — OIDC authentication, rotating session tickets, and revocation gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase102AuthenticationTrust.test.ts
 */

import * as jose from "jose";
import { describe, expect, it } from "vitest";
import { asCollaborationActorId } from "@/lib/collaboration";
import {
  asCollaborationAccountId,
  asCollaborationAuthSessionId,
  createInMemoryCollaborationSessionRevocationStore,
  createOidcCollaborationAuthenticationProvider,
  createSessionTicketCollaborationAuthenticationProvider,
  createCollaborationSessionTicketKeyRing,
  createTestOidcJwks,
  generateSessionTicketKeyPair,
  OIDC_AUTHENTICATION_ERROR_CODES,
  principalFromSessionTicketClaims,
  SESSION_TICKET_CLAIMS,
  verifyOidcBearerToken,
  type AuthenticatedCollaborationPrincipal,
  type OidcSubjectMapper,
} from "@/server/collaboration";

const ISSUER = "https://issuer.example.com";
const AUDIENCE = "collaboration";
const NOW = 1_800_000_000_000;
const ACCOUNT = asCollaborationAccountId("phase102-account");
const ACTOR = asCollaborationActorId("phase102-actor");
const AUTH_SESSION = asCollaborationAuthSessionId("phase102-auth-session");

function subjectMapper(
  overrides: Partial<{
    accountId: ReturnType<typeof asCollaborationAccountId>;
    actorId: ReturnType<typeof asCollaborationActorId>;
    authSessionId: ReturnType<typeof asCollaborationAuthSessionId>;
    displayName: string;
  }> = {}
): OidcSubjectMapper {
  return ({ subject }) => ({
    ok: true,
    value: {
      accountId: overrides.accountId ?? ACCOUNT,
      actorId: overrides.actorId ?? ACTOR,
      authSessionId: overrides.authSessionId ?? AUTH_SESSION,
      displayName: overrides.displayName ?? `Mapped ${subject}`,
    },
  });
}

function principal(now = NOW): AuthenticatedCollaborationPrincipal {
  return {
    accountId: ACCOUNT,
    actorId: ACTOR,
    authSessionId: AUTH_SESSION,
    displayName: "Phase 102",
    authenticatedAtUnixMs: now - 1_000,
    expiresAtUnixMs: now + 60_000,
  };
}

async function oidcFixture(kid = "oidc-key-1") {
  const { privateKey, publicKey } = await jose.generateKeyPair("RS256");
  const { jwks, signToken } = await createTestOidcJwks({
    kid,
    privateKey,
    publicKey,
  });
  return { privateKey, publicKey, jwks, signToken, kid };
}

async function ticketKeyRing(kid = "ticket-key-1") {
  const { privateKey, publicKey } = await generateSessionTicketKeyPair();
  return createCollaborationSessionTicketKeyRing({
    keys: [{ kid, state: "active", privateKey, publicKey }],
  });
}

describe("Phase 10.2 — OIDC authentication, rotating session tickets, and revocation", () => {
  it("1. Verifies a valid OIDC bearer token and maps subject server-side", async () => {
    const { jwks, signToken } = await oidcFixture();
    const token = await signToken({
      subject: "oidc-subject-1",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
      tokenId: "oidc-token-1",
    });

    const result = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper(),
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.accountId).toBe(ACCOUNT);
    expect(result.value.actorId).toBe(ACTOR);
    expect(result.value.authSessionId).toBe(AUTH_SESSION);
    expect(result.value.displayName).toBe("Mapped oidc-subject-1");
  });

  it("2. Ignores client-supplied actor claims during OIDC subject mapping", async () => {
    const { jwks, signToken } = await oidcFixture();
    const token = await signToken({
      subject: "oidc-subject-2",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
      extraClaims: {
        [SESSION_TICKET_CLAIMS.ACTOR_ID]: "client-actor-should-not-trust",
      },
    });

    const result = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper({ actorId: ACTOR }),
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.actorId).toBe(ACTOR);
    expect(result.value.actorId).not.toBe("client-actor-should-not-trust");
  });

  it("3. Rejects malformed OIDC tokens", async () => {
    const { jwks } = await oidcFixture();
    const result = await verifyOidcBearerToken({
      token: "not-a-jwt",
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper(),
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("AUTH_REQUIRED");
  });

  it("4. Rejects algorithm mismatches", async () => {
    const { jwks, signToken } = await oidcFixture();
    const token = await signToken({
      subject: "oidc-subject-3",
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithm: "HS256",
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
    });

    const result = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        algorithms: ["RS256"],
        mapSubject: subjectMapper(),
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/algorithm/i);
  });

  it("5. Rejects expired OIDC tokens", async () => {
    const { jwks, signToken } = await oidcFixture();
    const issuedAtSeconds = Math.floor((NOW - 10_000) / 1_000);
    const token = await signToken({
      subject: "oidc-subject-4",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds,
      expiresInSeconds: 1,
    });

    const result = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper(),
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("AUTH_EXPIRED");
  });

  it("6. Rejects wrong issuer and audience", async () => {
    const { jwks, signToken } = await oidcFixture();
    const token = await signToken({
      subject: "oidc-subject-5",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
    });

    const wrongIssuer = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: "https://wrong.example.com",
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper(),
      },
    });
    const wrongAudience = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: "wrong-audience",
        jwks,
        mapSubject: subjectMapper(),
      },
    });

    expect(wrongIssuer.ok).toBe(false);
    expect(wrongAudience.ok).toBe(false);
  });

  it("7. Applies clock tolerance to iat and exp validation", async () => {
    const { jwks, signToken } = await oidcFixture();
    const issuedAtSeconds = Math.floor((NOW + 20_000) / 1_000);
    const token = await signToken({
      subject: "oidc-subject-6",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds,
      expiresInSeconds: 3_600,
    });

    const rejected = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        clockToleranceSeconds: 5,
        mapSubject: subjectMapper(),
      },
    });
    const accepted = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        clockToleranceSeconds: 30,
        mapSubject: subjectMapper(),
      },
    });

    expect(rejected.ok).toBe(false);
    expect(accepted.ok).toBe(true);
  });

  it("8. Rejects unknown signing kids during OIDC verification", async () => {
    const { jwks, signToken } = await oidcFixture("known-kid");
    const token = await signToken({
      subject: "oidc-subject-7",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
    });

    const otherKey = await jose.generateKeyPair("RS256");
    const otherJwks = jose.createLocalJWKSet({
      keys: [
        {
          ...(await jose.exportJWK(otherKey.publicKey)),
          kid: "different-kid",
          alg: "RS256",
          use: "sig",
        },
      ],
    });

    const signedWithUnknownKid = await new jose.SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "missing-kid" })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject("oidc-subject-7")
      .setIssuedAt(Math.floor(NOW / 1_000))
      .setExpirationTime(Math.floor(NOW / 1_000) + 3_600)
      .sign(otherKey.privateKey);

    const knownResult = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper(),
      },
    });
    const unknownResult = await verifyOidcBearerToken({
      token: signedWithUnknownKid,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks: otherJwks,
        mapSubject: subjectMapper(),
      },
    });

    expect(knownResult.ok).toBe(true);
    expect(unknownResult.ok).toBe(false);
    if (unknownResult.ok) return;
    expect(unknownResult.error.message).toMatch(/unknown/i);
  });

  it("9. Issues short-lived session tickets with the active key kid", async () => {
    const keyRing = await ticketKeyRing("ticket-active-1");
    const issued = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "ticket-1",
      ttlMs: 60_000,
    });

    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const header = jose.decodeProtectedHeader(issued.value);
    expect(header.kid).toBe("ticket-active-1");
    expect(header.alg).toBe("RS256");
  });

  it("10. Verifies session tickets without embedding roles", async () => {
    const keyRing = await ticketKeyRing("ticket-active-2");
    const issued = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "ticket-2",
      ttlMs: 60_000,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const verified = await keyRing.verifyTicket({
      ticket: issued.value,
      nowUnixMs: NOW + 1_000,
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;

    const payload = jose.decodeJwt(issued.value);
    expect(payload.role).toBeUndefined();
    expect(payload.collab_role).toBeUndefined();
    expect(verified.value.actorId).toBe(ACTOR);
    expect(principalFromSessionTicketClaims(verified.value).displayName).toBe(
      "Phase 102"
    );
  });

  it("11. Retiring keys verify existing tickets but cannot sign new ones", async () => {
    const first = await generateSessionTicketKeyPair();
    const keyRing = await createCollaborationSessionTicketKeyRing({
      keys: [
        {
          kid: "ticket-retiring",
          state: "active",
          privateKey: first.privateKey,
          publicKey: first.publicKey,
        },
      ],
    });

    const existing = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "ticket-retiring-1",
      ttlMs: 60_000,
    });
    expect(existing.ok).toBe(true);
    if (!existing.ok) return;

    const second = await generateSessionTicketKeyPair();
    await keyRing.rotateKey({
      kid: "ticket-active-2",
      privateKey: second.privateKey,
      publicKey: second.publicKey,
      nowUnixMs: NOW,
    });

    const retiredVerify = await keyRing.verifyTicket({
      ticket: existing.value,
      nowUnixMs: NOW + 1_000,
    });
    const blockedSign = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "ticket-retiring-2",
      ttlMs: 60_000,
    });

    expect(keyRing.listKeys().map((entry) => entry.state)).toEqual([
      "active",
      "retiring",
    ]);
    expect(retiredVerify.ok).toBe(true);
    expect(blockedSign.ok).toBe(true);
    if (!blockedSign.ok) return;
    expect(jose.decodeProtectedHeader(blockedSign.value).kid).toBe(
      "ticket-active-2"
    );
  });

  it("12. Revoked keys reject verification", async () => {
    const keyRing = await ticketKeyRing("ticket-revoked");
    const issued = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "ticket-revoked-1",
      ttlMs: 60_000,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    await keyRing.revokeKey({ kid: "ticket-revoked", nowUnixMs: NOW });
    const verified = await keyRing.verifyTicket({
      ticket: issued.value,
      nowUnixMs: NOW + 1_000,
    });

    expect(verified.ok).toBe(false);
  });

  it("13. Revokes individual session tickets by token id", async () => {
    const keyRing = await ticketKeyRing("ticket-revoke-token");
    const revocationStore = createInMemoryCollaborationSessionRevocationStore();
    const provider = createSessionTicketCollaborationAuthenticationProvider({
      keyRing,
      revocationStore,
    });

    const issued = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "ticket-revoke-token-1",
      ttlMs: 60_000,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    await revocationStore.revokeToken({
      tokenId: "ticket-revoke-token-1",
      expiresAtUnixMs: NOW + 60_000,
      nowUnixMs: NOW,
    });

    const rejected = await provider.verify({
      credential: { scheme: "session", value: issued.value },
      nowUnixMs: NOW + 1_000,
    });
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.error.message).toMatch(/revoked/i);
  });

  it("14. Revokes authentication sessions by auth session id", async () => {
    const keyRing = await ticketKeyRing("ticket-revoke-session");
    const revocationStore = createInMemoryCollaborationSessionRevocationStore();
    const provider = createSessionTicketCollaborationAuthenticationProvider({
      keyRing,
      revocationStore,
    });

    const issued = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "ticket-revoke-session-1",
      ttlMs: 60_000,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    await revocationStore.revokeAuthSession({
      authSessionId: AUTH_SESSION,
      expiresAtUnixMs: NOW + 60_000,
      nowUnixMs: NOW,
    });

    const rejected = await provider.verify({
      credential: { scheme: "session", value: issued.value },
      nowUnixMs: NOW + 1_000,
    });
    expect(rejected.ok).toBe(false);
    if (rejected.ok) return;
    expect(rejected.error.message).toMatch(/session/i);
  });

  it("15. Supports key rotation with continued verification of prior tickets", async () => {
    const first = await generateSessionTicketKeyPair();
    const keyRing = await createCollaborationSessionTicketKeyRing({
      keys: [
        {
          kid: "rotation-1",
          state: "active",
          privateKey: first.privateKey,
          publicKey: first.publicKey,
        },
      ],
    });

    const oldTicket = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "rotation-ticket-1",
      ttlMs: 60_000,
    });
    expect(oldTicket.ok).toBe(true);
    if (!oldTicket.ok) return;

    const second = await generateSessionTicketKeyPair();
    await keyRing.rotateKey({
      kid: "rotation-2",
      privateKey: second.privateKey,
      publicKey: second.publicKey,
      nowUnixMs: NOW,
    });

    const newTicket = await keyRing.issueTicket({
      principal: principal(),
      nowUnixMs: NOW,
      tokenId: "rotation-ticket-2",
      ttlMs: 60_000,
    });
    expect(newTicket.ok).toBe(true);
    if (!newTicket.ok) return;

    const oldVerified = await keyRing.verifyTicket({
      ticket: oldTicket.value,
      nowUnixMs: NOW + 1_000,
    });
    const newVerified = await keyRing.verifyTicket({
      ticket: newTicket.value,
      nowUnixMs: NOW + 1_000,
    });

    expect(jose.decodeProtectedHeader(oldTicket.value).kid).toBe("rotation-1");
    expect(jose.decodeProtectedHeader(newTicket.value).kid).toBe("rotation-2");
    expect(oldVerified.ok).toBe(true);
    expect(newVerified.ok).toBe(true);
  });

  it("16. In-memory revocation store is deterministic and prunes expired entries", async () => {
    const store = createInMemoryCollaborationSessionRevocationStore();
    await store.revokeToken({
      tokenId: "token-a",
      expiresAtUnixMs: NOW + 1_000,
      nowUnixMs: NOW,
    });
    await store.revokeAuthSession({
      authSessionId: AUTH_SESSION,
      expiresAtUnixMs: NOW + 2_000,
      nowUnixMs: NOW,
    });

    expect(await store.isTokenRevoked({ tokenId: "token-a", nowUnixMs: NOW })).toBe(
      true
    );
    expect(
      await store.isAuthSessionRevoked({
        authSessionId: AUTH_SESSION,
        nowUnixMs: NOW,
      })
    ).toBe(true);
    expect(store.listRevocations()).toEqual([
      {
        kind: "authSession",
        id: String(AUTH_SESSION),
        revokedAtUnixMs: NOW,
        expiresAtUnixMs: NOW + 2_000,
      },
      {
        kind: "token",
        id: "token-a",
        revokedAtUnixMs: NOW,
        expiresAtUnixMs: NOW + 1_000,
      },
    ]);

    expect(
      await store.isTokenRevoked({ tokenId: "token-a", nowUnixMs: NOW + 2_000 })
    ).toBe(false);
    expect(store.listRevocations()).toEqual([]);
  });

  it("17. Exposes async revocation store methods for Redis-compatible adapters", async () => {
    const store = createInMemoryCollaborationSessionRevocationStore();
    expect(store.isTokenRevoked.constructor.name).toBe("AsyncFunction");
    expect(store.revokeAuthSession.constructor.name).toBe("AsyncFunction");
  });

  it("18. OIDC provider verifies bearer credentials without retaining raw tokens", async () => {
    const { jwks, signToken } = await oidcFixture();
    const token = await signToken({
      subject: "oidc-subject-8",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
      tokenId: "oidc-token-8",
    });
    const provider = createOidcCollaborationAuthenticationProvider({
      issuer: ISSUER,
      audience: AUDIENCE,
      jwks,
      mapSubject: subjectMapper(),
    });

    const verified = await provider.verify({
      credential: { scheme: "bearer", value: token },
      nowUnixMs: NOW,
    });

    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(JSON.stringify(verified.value)).not.toContain(token);
    expect(Object.keys(verified.value)).not.toContain("token");
  });

  it("19. Rejects revoked OIDC token ids and auth sessions", async () => {
    const { jwks, signToken } = await oidcFixture();
    const revocationStore = createInMemoryCollaborationSessionRevocationStore();
    const token = await signToken({
      subject: "oidc-subject-9",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
      tokenId: "oidc-token-9",
    });

    await revocationStore.revokeToken({
      tokenId: "oidc-token-9",
      expiresAtUnixMs: NOW + 60_000,
      nowUnixMs: NOW,
    });

    const revokedToken = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper(),
        revocationStore,
      },
    });
    expect(revokedToken.ok).toBe(false);

    const freshToken = await signToken({
      subject: "oidc-subject-10",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
      tokenId: "oidc-token-10",
    });
    await revocationStore.revokeAuthSession({
      authSessionId: AUTH_SESSION,
      expiresAtUnixMs: NOW + 60_000,
      nowUnixMs: NOW,
    });

    const revokedSession = await verifyOidcBearerToken({
      token: freshToken,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: subjectMapper(),
        revocationStore,
      },
    });
    expect(revokedSession.ok).toBe(false);
  });

  it("20. Surfaces stable OIDC authentication error codes for unmapped subjects", async () => {
    const { jwks, signToken } = await oidcFixture();
    const token = await signToken({
      subject: "oidc-subject-unmapped",
      issuer: ISSUER,
      audience: AUDIENCE,
      issuedAtSeconds: Math.floor(NOW / 1_000),
      expiresInSeconds: 3_600,
    });

    const result = await verifyOidcBearerToken({
      token,
      nowUnixMs: NOW,
      config: {
        issuer: ISSUER,
        audience: AUDIENCE,
        jwks,
        mapSubject: () => ({
          ok: false,
          error: {
            code: "AUTH_REQUIRED",
            retryable: false,
            message: OIDC_AUTHENTICATION_ERROR_CODES.SUBJECT_UNMAPPED,
          },
        }),
      },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toBe(
      OIDC_AUTHENTICATION_ERROR_CODES.SUBJECT_UNMAPPED
    );
  });
});
