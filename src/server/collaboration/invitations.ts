/**
 * Phase 9.3 — One-time, hashed invitation lifecycle.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  deepFreezeCanonical,
  type CollaborationProjectId,
  type CollaborationRole,
} from "@/lib/collaboration";
import { authorizeProjectOwner } from "./access";
import type { CollaborationDurableRepository } from "./repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationInviteId,
  CollaborationServerPolicy,
  CollaborationServerResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationInvite,
  DurableCollaborationMember,
} from "./types";
import { DEFAULT_COLLABORATION_SERVER_POLICY } from "./types";
import { validateAuthenticatedCollaborationPrincipal } from "./auth";

export type CollaborationInviteSecretAdapter = Readonly<{
  createSecret(): string;
  digestSecret(secret: string): string;
  equalDigest(left: string, right: string): boolean;
}>;

export const NODE_COLLABORATION_INVITE_SECRETS: CollaborationInviteSecretAdapter =
  Object.freeze({
    createSecret: () => randomBytes(32).toString("base64url"),
    digestSecret: (secret) =>
      createHash("sha256").update(secret, "utf8").digest("hex"),
    equalDigest(left, right) {
      if (left.length !== right.length) return false;
      return timingSafeEqual(
        Buffer.from(left, "utf8"),
        Buffer.from(right, "utf8")
      );
    },
  });

function inviteAudit(input: {
  id: CollaborationAuditEventId;
  projectId: CollaborationProjectId;
  principal: AuthenticatedCollaborationPrincipal;
  action: DurableCollaborationAuditEvent["action"];
  inviteId: CollaborationInviteId;
  nowUnixMs: number;
  role?: CollaborationRole;
}): DurableCollaborationAuditEvent {
  const metadata: DurableCollaborationAuditEvent["metadata"] = input.role
    ? { role: input.role }
    : {};
  return deepFreezeCanonical({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: input.action,
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.inviteId),
    metadata,
  });
}

export type CreateDurableCollaborationInviteResult =
  CollaborationServerResult<
    Readonly<{
      invite: DurableCollaborationInvite;
      secret: string;
    }>
  >;

export async function createDurableCollaborationInvite(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  inviteId: CollaborationInviteId;
  role: Exclude<CollaborationRole, "owner">;
  emailHint?: string;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
  secretAdapter?: CollaborationInviteSecretAdapter;
  policy?: CollaborationServerPolicy;
}): Promise<CreateDurableCollaborationInviteResult> {
  const access = await authorizeProjectOwner({
    repository: input.repository,
    principal: input.principal,
    projectId: input.projectId,
    nowUnixMs: input.nowUnixMs,
  });
  if (!access.ok) return access;
  if (input.role === ("owner" as CollaborationRole)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        retryable: false,
        message: "Invitations cannot grant owner role",
      },
    };
  }
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  const invites = await input.repository.listInvites(input.projectId);
  const pendingCount = invites.filter(
    (invite) =>
      invite.status === "pending" && invite.expiresAtUnixMs > input.nowUnixMs
  ).length;
  if (pendingCount >= policy.maxPendingInvitesPerProject) {
    return {
      ok: false,
      error: {
        code: "CAPACITY_EXCEEDED",
        retryable: false,
        message: "Project pending invite capacity has been reached",
      },
    };
  }
  const adapter = input.secretAdapter ?? NODE_COLLABORATION_INVITE_SECRETS;
  const secret = adapter.createSecret();
  if (secret.length < 32 || secret.length > 512) {
    throw new TypeError("Invite secret adapter returned an unsafe secret");
  }
  const tokenDigest = adapter.digestSecret(secret);
  const emailHint = input.emailHint
    ?.trim()
    .toLowerCase()
    .replace(/[\r\n\t]/g, "")
    .slice(0, 254);
  const invite: DurableCollaborationInvite = deepFreezeCanonical({
    id: input.inviteId,
    projectId: input.projectId,
    invitedByAccountId: input.principal.accountId,
    role: input.role,
    tokenDigest,
    ...(emailHint ? { emailHint } : {}),
    status: "pending",
    createdAtUnixMs: input.nowUnixMs,
    expiresAtUnixMs: input.nowUnixMs + policy.inviteTtlMs,
  });
  const created = await input.repository.createInvite({
    invite,
    auditEvent: inviteAudit({
      id: input.auditEventId,
      projectId: input.projectId,
      principal: input.principal,
      action: "invite.created",
      inviteId: input.inviteId,
      nowUnixMs: input.nowUnixMs,
      role: input.role,
    }),
    maxPendingInvites: policy.maxPendingInvitesPerProject,
    nowUnixMs: input.nowUnixMs,
  });
  return created.ok
    ? { ok: true, value: { invite: created.value, secret } }
    : created;
}

export async function acceptDurableCollaborationInvite(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  secret: string;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
  secretAdapter?: CollaborationInviteSecretAdapter;
  policy?: CollaborationServerPolicy;
}): Promise<CollaborationServerResult<DurableCollaborationMember>> {
  const auth = validateAuthenticatedCollaborationPrincipal(
    input.principal,
    input.nowUnixMs
  );
  if (!auth.ok) return auth;
  const adapter = input.secretAdapter ?? NODE_COLLABORATION_INVITE_SECRETS;
  const digest = adapter.digestSecret(input.secret);
  const invite = await input.repository.findInviteByDigest(digest);
  if (!invite || !adapter.equalDigest(invite.tokenDigest, digest)) {
    return {
      ok: false,
      error: {
        code: "INVITE_INVALID",
        retryable: false,
        message: "Invitation token is invalid",
      },
    };
  }
  if (invite.status === "revoked") {
    return {
      ok: false,
      error: {
        code: "INVITE_REVOKED",
        retryable: false,
        message: "Invitation was revoked",
      },
    };
  }
  if (
    invite.status !== "pending" ||
    invite.expiresAtUnixMs <= input.nowUnixMs
  ) {
    return {
      ok: false,
      error: {
        code:
          invite.expiresAtUnixMs <= input.nowUnixMs
            ? "INVITE_EXPIRED"
            : "INVITE_INVALID",
        retryable: false,
        message: "Invitation is expired or already used",
      },
    };
  }
  const project = await input.repository.getProject(invite.projectId);
  if (!project) {
    return {
      ok: false,
      error: {
        code: "PROJECT_NOT_FOUND",
        retryable: false,
        message: "Invitation project no longer exists",
      },
    };
  }
  if (project.status !== "active") {
    return {
      ok: false,
      error: {
        code: "PROJECT_ARCHIVED",
        retryable: false,
        message: "Invitation project is archived",
      },
    };
  }
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  const members = await input.repository.listMembers(invite.projectId);
  if (members.length >= policy.maxMembersPerProject) {
    return {
      ok: false,
      error: {
        code: "CAPACITY_EXCEEDED",
        retryable: false,
        message: "Project member capacity has been reached",
      },
    };
  }
  const existing = await input.repository.getMember(
    invite.projectId,
    auth.value.accountId
  );
  if (existing) {
    return {
      ok: false,
      error: {
        code: "INVITE_INVALID",
        retryable: false,
        message: "Account is already a project member",
      },
    };
  }
  const accepted: DurableCollaborationInvite = deepFreezeCanonical({
    ...invite,
    status: "accepted",
    acceptedByAccountId: auth.value.accountId,
    acceptedAtUnixMs: input.nowUnixMs,
  });
  const member: DurableCollaborationMember = deepFreezeCanonical({
    projectId: invite.projectId,
    accountId: auth.value.accountId,
    actorId: auth.value.actorId,
    displayName: auth.value.displayName,
    role: invite.role,
    joinedAtUnixMs: input.nowUnixMs,
    updatedAtUnixMs: input.nowUnixMs,
  });
  return input.repository.acceptInviteAtomic({
    expectedInviteStatus: "pending",
    invite: accepted,
    member,
    auditEvent: inviteAudit({
      id: input.auditEventId,
      projectId: invite.projectId,
      principal: auth.value,
      action: "invite.accepted",
      inviteId: invite.id,
      nowUnixMs: input.nowUnixMs,
      role: invite.role,
    }),
    maxMembers: policy.maxMembersPerProject,
  });
}

export async function revokeDurableCollaborationInvite(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  inviteId: CollaborationInviteId;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
}): Promise<CollaborationServerResult<DurableCollaborationInvite>> {
  const invite = await input.repository.getInvite(input.inviteId);
  if (!invite) {
    return {
      ok: false,
      error: {
        code: "INVITE_INVALID",
        retryable: false,
        message: "Invitation was not found",
      },
    };
  }
  const access = await authorizeProjectOwner({
    repository: input.repository,
    principal: input.principal,
    projectId: invite.projectId,
    nowUnixMs: input.nowUnixMs,
  });
  if (!access.ok) return access;
  if (invite.status !== "pending") {
    return {
      ok: false,
      error: {
        code: "INVITE_INVALID",
        retryable: false,
        message: "Only pending invitations can be revoked",
      },
    };
  }
  const revoked: DurableCollaborationInvite = deepFreezeCanonical({
    ...invite,
    status: "revoked",
    revokedAtUnixMs: input.nowUnixMs,
  });
  return input.repository.updateInvite({
    invite: revoked,
    auditEvent: inviteAudit({
      id: input.auditEventId,
      projectId: invite.projectId,
      principal: input.principal,
      action: "invite.revoked",
      inviteId: invite.id,
      nowUnixMs: input.nowUnixMs,
    }),
  });
}
