/**
 * Phase 9.1–9.4 — Server trust, identity, workspace, invitation, and storage.
 */

import { describe, expect, it } from "vitest";
import {
  asCollaborationActorId,
  asCollaborationProjectId,
  buildCollaborationBootstrapSnapshot,
} from "@/lib/collaboration";
import { createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  COLLABORATION_POSTGRES_DOWN_MIGRATION,
  COLLABORATION_POSTGRES_UP_MIGRATION,
  acceptDurableCollaborationInvite,
  archiveDurableCollaborationProject,
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  asCollaborationInviteId,
  authorizeCollaborationProjectAccess,
  changeDurableCollaborationMemberRole,
  createDurableCollaborationInvite,
  createDurableCollaborationProject,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  listAuthorizedCollaborationProjects,
  readAuthorizedCollaborationProject,
  removeDurableCollaborationMember,
  renameDurableCollaborationProject,
  restoreDurableCollaborationProject,
  revokeDurableCollaborationInvite,
  validateAuthenticatedCollaborationPrincipal,
  validateCollaborationPostgresMigration,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationInviteSecretAdapter,
  type CollaborationServerPolicy,
} from "@/server/collaboration";

const PROJECT = asCollaborationProjectId("phase9-project");
const ACTOR_A = asCollaborationActorId("phase9-actor-a");
const ACTOR_B = asCollaborationActorId("phase9-actor-b");
const ACCOUNT_A = asCollaborationAccountId("phase9-account-a");
const ACCOUNT_B = asCollaborationAccountId("phase9-account-b");
const NOW = 1_800_000_000_000;

function principal(
  accountId = ACCOUNT_A,
  actorId = ACTOR_A,
  suffix = "a"
): AuthenticatedCollaborationPrincipal {
  return {
    accountId,
    actorId,
    authSessionId: asCollaborationAuthSessionId(`phase9-auth-${suffix}`),
    displayName: ` User ${suffix.toUpperCase()} `,
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs: NOW + 60_000,
  };
}

function audit(index: number) {
  return asCollaborationAuditEventId(`phase9-audit-${index}`);
}

function initialFingerprint() {
  return buildCollaborationBootstrapSnapshot({
    projectId: PROJECT,
    state: createEmptyCommandBusHistoryState(),
  }).sourceFingerprint;
}

async function projectFixture() {
  const harness = createInMemoryCollaborationDurableRepository();
  const owner = principal();
  const created = await createDurableCollaborationProject({
    repository: harness.repository,
    principal: owner,
    projectId: PROJECT,
    name: "  Phase   Nine  ",
    initialFingerprint: initialFingerprint(),
    nowUnixMs: NOW,
    auditEventId: audit(1),
  });
  if (!created.ok) throw new Error(created.error.message);
  return { harness, owner, project: created.value };
}

const secrets: CollaborationInviteSecretAdapter = {
  createSecret: () => "deterministic-phase9-invite-secret-0001",
  digestSecret: (secret) =>
    `digest:${String(secret.length)}:${secret.slice(-4)}`,
  equalDigest: (left, right) => left === right,
};

describe("Phase 9.1 — server identity and trust boundary", () => {
  it("1. validates account identifiers", () => {
    expect(String(asCollaborationAccountId("account:1"))).toBe("account:1");
    expect(() => asCollaborationAccountId("../unsafe")).toThrow();
  });

  it("2. validates invite, audit, and auth-session identifiers", () => {
    expect(String(asCollaborationInviteId("invite:1"))).toBe("invite:1");
    expect(String(asCollaborationAuditEventId("audit:1"))).toBe("audit:1");
    expect(String(asCollaborationAuthSessionId("session:1"))).toBe(
      "session:1"
    );
  });

  it("3. returns a credential-free normalized principal", () => {
    const validated = validateAuthenticatedCollaborationPrincipal(
      principal(),
      NOW
    );
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.value.displayName).toBe("User A");
      expect(JSON.stringify(validated.value)).not.toMatch(
        /credential|token|cookie|password/i
      );
      expect(Object.isFrozen(validated.value)).toBe(true);
    }
  });

  it("4. rejects expired principals", () => {
    const expired = validateAuthenticatedCollaborationPrincipal(
      principal(),
      NOW + 60_000
    );
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error.code).toBe("AUTH_EXPIRED");
  });

  it("5. in-memory authentication verifies exact credentials", async () => {
    const provider = createInMemoryCollaborationAuthenticationProvider([
      {
        credential: { scheme: "bearer", value: "valid-token" },
        principal: principal(),
      },
    ]);
    expect(
      (
        await provider.verify({
          credential: { scheme: "bearer", value: "valid-token" },
          nowUnixMs: NOW,
        })
      ).ok
    ).toBe(true);
    expect(
      (
        await provider.verify({
          credential: { scheme: "bearer", value: "wrong" },
          nowUnixMs: NOW,
        })
      ).ok
    ).toBe(false);
  });

  it("6. revoked authentication sessions stop verifying", async () => {
    const item = principal();
    const provider = createInMemoryCollaborationAuthenticationProvider([
      {
        credential: { scheme: "session", value: "session-cookie" },
        principal: item,
      },
    ]);
    await provider.revoke?.({
      authSessionId: item.authSessionId,
      nowUnixMs: NOW,
    });
    expect(
      (
        await provider.verify({
          credential: { scheme: "session", value: "session-cookie" },
          nowUnixMs: NOW,
        })
      ).ok
    ).toBe(false);
  });
});

describe("Phase 9.3 — project workspace and ACL", () => {
  it("7. creates a project and its owner atomically", async () => {
    const { harness, project } = await projectFixture();
    expect(project.name).toBe("Phase Nine");
    expect(project.version).toBe(1);
    expect(project.lastServerSequence).toBe(0);
    expect((await harness.repository.listMembers(PROJECT))[0]?.role).toBe(
      "owner"
    );
    expect(harness.snapshot().audits[0]?.action).toBe("project.created");
  });

  it("8. rejects duplicate project identity", async () => {
    const { harness, owner } = await projectFixture();
    const duplicate = await createDurableCollaborationProject({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      name: "Duplicate",
      initialFingerprint: initialFingerprint(),
      nowUnixMs: NOW,
      auditEventId: audit(2),
    });
    expect(duplicate.ok).toBe(false);
  });

  it("9. authorizes owner read/edit/invite capabilities", async () => {
    const { harness, owner } = await projectFixture();
    for (const capability of ["read", "edit", "invite"] as const) {
      expect(
        (
          await authorizeCollaborationProjectAccess({
            repository: harness.repository,
            principal: owner,
            projectId: PROJECT,
            capability,
            nowUnixMs: NOW,
          })
        ).ok
      ).toBe(true);
    }
  });

  it("10. does not trust an actor without matching account membership", async () => {
    const { harness } = await projectFixture();
    const forged = principal(ACCOUNT_B, ACTOR_A, "forged");
    const access = await readAuthorizedCollaborationProject({
      repository: harness.repository,
      principal: forged,
      projectId: PROJECT,
      nowUnixMs: NOW,
    });
    expect(access.ok).toBe(false);
    if (!access.ok) expect(access.error.code).toBe("MEMBERSHIP_REQUIRED");
  });

  it("11. renames with whitespace normalization and CAS versioning", async () => {
    const { harness, owner } = await projectFixture();
    const renamed = await renameDurableCollaborationProject({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      name: "  Orchestral   Workspace  ",
      nowUnixMs: NOW + 1,
      auditEventId: audit(2),
    });
    expect(renamed.ok).toBe(true);
    if (renamed.ok) {
      expect(renamed.value.name).toBe("Orchestral Workspace");
      expect(renamed.value.version).toBe(2);
    }
  });

  it("12. archives and blocks normal project access", async () => {
    const { harness, owner } = await projectFixture();
    const archived = await archiveDurableCollaborationProject({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      nowUnixMs: NOW + 1,
      auditEventId: audit(2),
    });
    expect(archived.ok && archived.value.status).toBe("archived");
    const read = await readAuthorizedCollaborationProject({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      nowUnixMs: NOW + 2,
    });
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.code).toBe("PROJECT_ARCHIVED");
  });

  it("13. restores archived projects through owner-only workflow", async () => {
    const { harness, owner } = await projectFixture();
    await archiveDurableCollaborationProject({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      nowUnixMs: NOW + 1,
      auditEventId: audit(2),
    });
    const restored = await restoreDurableCollaborationProject({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      nowUnixMs: NOW + 2,
      auditEventId: audit(3),
    });
    expect(restored.ok && restored.value.status).toBe("active");
    if (restored.ok) expect(restored.value.archivedAtUnixMs).toBeUndefined();
  });

  it("14. lists only projects visible to the account", async () => {
    const { harness, owner } = await projectFixture();
    const listed = await listAuthorizedCollaborationProjects({
      repository: harness.repository,
      principal: owner,
      nowUnixMs: NOW,
    });
    expect(listed.ok && listed.value.map((project) => project.id)).toEqual([
      PROJECT,
    ]);
  });

  it("15. refuses generic owner demotion", async () => {
    const { harness, owner } = await projectFixture();
    const changed = await changeDurableCollaborationMemberRole({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      accountId: ACCOUNT_A,
      role: "editor",
      nowUnixMs: NOW + 1,
      auditEventId: audit(2),
    });
    expect(changed.ok).toBe(false);
    if (!changed.ok) expect(changed.error.code).toBe("OWNER_INVARIANT");
  });

  it("16. refuses removal of the final owner", async () => {
    const { harness, owner } = await projectFixture();
    const removed = await removeDurableCollaborationMember({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      accountId: ACCOUNT_A,
      nowUnixMs: NOW + 1,
      auditEventId: audit(2),
    });
    expect(removed.ok).toBe(false);
    if (!removed.ok) expect(removed.error.code).toBe("OWNER_INVARIANT");
    const promoted = await harness.repository.upsertMember({
      member: {
        projectId: PROJECT,
        accountId: ACCOUNT_B,
        actorId: ACTOR_B,
        displayName: "User B",
        role: "owner",
        joinedAtUnixMs: NOW + 1,
        updatedAtUnixMs: NOW + 1,
      },
      auditEvent: {
        id: audit(3),
        projectId: PROJECT,
        actorAccountId: ACCOUNT_A,
        action: "member.role_changed",
        occurredAtUnixMs: NOW + 1,
        targetId: String(ACCOUNT_B),
        metadata: { nextRole: "owner" },
      },
    });
    expect(promoted.ok).toBe(false);
  });
});

describe("Phase 9.3 — one-time invitations", () => {
  it("17. stores only a digest and returns the secret once", async () => {
    const { harness, owner } = await projectFixture();
    const created = await createDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      inviteId: asCollaborationInviteId("phase9-invite-1"),
      role: "editor",
      emailHint: "  USER@EXAMPLE.COM ",
      nowUnixMs: NOW,
      auditEventId: audit(2),
      secretAdapter: secrets,
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.value.secret).toContain("deterministic");
      expect(created.value.invite.tokenDigest).toContain("digest:");
      expect(created.value.invite.emailHint).toBe("user@example.com");
      expect(JSON.stringify(harness.snapshot())).not.toContain(
        created.value.secret
      );
    }
  });

  it("18. accepts an invite atomically as a project member", async () => {
    const { harness, owner } = await projectFixture();
    const created = await createDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      inviteId: asCollaborationInviteId("phase9-invite-2"),
      role: "commenter",
      nowUnixMs: NOW,
      auditEventId: audit(2),
      secretAdapter: secrets,
    });
    if (!created.ok) throw new Error(created.error.message);
    const accepted = await acceptDurableCollaborationInvite({
      repository: harness.repository,
      principal: principal(ACCOUNT_B, ACTOR_B, "b"),
      secret: created.value.secret,
      nowUnixMs: NOW + 1,
      auditEventId: audit(3),
      secretAdapter: secrets,
    });
    expect(accepted.ok && accepted.value.role).toBe("commenter");
    expect((await harness.repository.listMembers(PROJECT))).toHaveLength(2);
  });

  it("19. rejects reuse of an accepted invitation", async () => {
    const { harness, owner } = await projectFixture();
    const created = await createDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      inviteId: asCollaborationInviteId("phase9-invite-3"),
      role: "viewer",
      nowUnixMs: NOW,
      auditEventId: audit(2),
      secretAdapter: secrets,
    });
    if (!created.ok) throw new Error(created.error.message);
    const userB = principal(ACCOUNT_B, ACTOR_B, "b");
    await acceptDurableCollaborationInvite({
      repository: harness.repository,
      principal: userB,
      secret: created.value.secret,
      nowUnixMs: NOW + 1,
      auditEventId: audit(3),
      secretAdapter: secrets,
    });
    const replay = await acceptDurableCollaborationInvite({
      repository: harness.repository,
      principal: userB,
      secret: created.value.secret,
      nowUnixMs: NOW + 2,
      auditEventId: audit(4),
      secretAdapter: secrets,
    });
    expect(replay.ok).toBe(false);
  });

  it("20. rejects expired invitations", async () => {
    const { harness, owner } = await projectFixture();
    const policy: CollaborationServerPolicy = {
      maxProjectNameLength: 160,
      maxMembersPerProject: 200,
      maxPendingInvitesPerProject: 100,
      inviteTtlMs: 10,
      maxReplayOperations: 20_000,
      maxConnectionsPerAccount: 8,
      maxConnectionsPerProject: 200,
      maxOperationsPerWindow: 240,
      operationRateWindowMs: 60_000,
      maxFrameBytes: 1024 * 1024,
    };
    const created = await createDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      inviteId: asCollaborationInviteId("phase9-invite-4"),
      role: "viewer",
      nowUnixMs: NOW,
      auditEventId: audit(2),
      secretAdapter: secrets,
      policy,
    });
    if (!created.ok) throw new Error(created.error.message);
    const expired = await acceptDurableCollaborationInvite({
      repository: harness.repository,
      principal: principal(ACCOUNT_B, ACTOR_B, "b"),
      secret: created.value.secret,
      nowUnixMs: NOW + 10,
      auditEventId: audit(3),
      secretAdapter: secrets,
      policy,
    });
    expect(expired.ok).toBe(false);
    if (!expired.ok) expect(expired.error.code).toBe("INVITE_EXPIRED");
  });

  it("21. revokes a pending invitation", async () => {
    const { harness, owner } = await projectFixture();
    const created = await createDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      inviteId: asCollaborationInviteId("phase9-invite-5"),
      role: "viewer",
      nowUnixMs: NOW,
      auditEventId: audit(2),
      secretAdapter: secrets,
    });
    if (!created.ok) throw new Error(created.error.message);
    const revoked = await revokeDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      inviteId: created.value.invite.id,
      nowUnixMs: NOW + 1,
      auditEventId: audit(3),
    });
    expect(revoked.ok && revoked.value.status).toBe("revoked");
  });

  it("22. enforces pending invitation capacity", async () => {
    const { harness, owner } = await projectFixture();
    const policy: CollaborationServerPolicy = {
      maxProjectNameLength: 160,
      maxMembersPerProject: 200,
      maxPendingInvitesPerProject: 1,
      inviteTtlMs: 1_000,
      maxReplayOperations: 20_000,
      maxConnectionsPerAccount: 8,
      maxConnectionsPerProject: 200,
      maxOperationsPerWindow: 240,
      operationRateWindowMs: 60_000,
      maxFrameBytes: 1024 * 1024,
    };
    await createDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      inviteId: asCollaborationInviteId("phase9-invite-6"),
      role: "viewer",
      nowUnixMs: NOW,
      auditEventId: audit(2),
      secretAdapter: secrets,
      policy,
    });
    const second = await createDurableCollaborationInvite({
      repository: harness.repository,
      principal: owner,
      projectId: PROJECT,
      inviteId: asCollaborationInviteId("phase9-invite-7"),
      role: "viewer",
      nowUnixMs: NOW,
      auditEventId: audit(3),
      secretAdapter: {
        ...secrets,
        createSecret: () =>
          "deterministic-phase9-invite-secret-0002",
      },
      policy,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe("CAPACITY_EXCEEDED");
  });
});

describe("Phase 9.4 — durable schema contract", () => {
  it("23. reference migration contains every required durable table", () => {
    expect(validateCollaborationPostgresMigration()).toEqual([]);
  });

  it("24. schema owns operation id and actor sequence uniqueness", () => {
    expect(COLLABORATION_POSTGRES_UP_MIGRATION).toContain(
      "UNIQUE (project_id, operation_id)"
    );
    expect(COLLABORATION_POSTGRES_UP_MIGRATION).toContain(
      "UNIQUE (project_id, actor_id, client_sequence)"
    );
  });

  it("25. schema excludes credentials and presence", () => {
    expect(COLLABORATION_POSTGRES_UP_MIGRATION).not.toMatch(
      /auth_token|access_token|refresh_token|password|presence_json/i
    );
  });

  it("26. down migration removes tables in dependency order", () => {
    expect(
      COLLABORATION_POSTGRES_DOWN_MIGRATION.indexOf(
        "collaboration_operations"
      )
    ).toBeLessThan(
      COLLABORATION_POSTGRES_DOWN_MIGRATION.indexOf(
        "collaboration_projects"
      )
    );
  });
});
