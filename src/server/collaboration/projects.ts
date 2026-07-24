/**
 * Phase 9.3 — Project workspace and membership lifecycle.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
  type CollaborationProjectId,
  type CollaborationRole,
} from "@/lib/collaboration";
import { validateAuthenticatedCollaborationPrincipal } from "./auth";
import {
  authorizeCollaborationProjectAccess,
  authorizeProjectOwner,
} from "./access";
import type { CollaborationDurableRepository } from "./repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerPolicy,
  CollaborationServerResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationMember,
  DurableCollaborationProject,
} from "./types";
import { DEFAULT_COLLABORATION_SERVER_POLICY } from "./types";

function normalizeProjectName(name: string, maxLength: number): string {
  const normalized = name.trim().replace(/\s+/g, " ").slice(0, maxLength);
  if (!normalized) throw new TypeError("Project name is required");
  return normalized;
}

function audit(input: {
  id: CollaborationAuditEventId;
  projectId: CollaborationProjectId;
  principal: AuthenticatedCollaborationPrincipal;
  action: DurableCollaborationAuditEvent["action"];
  nowUnixMs: number;
  targetId?: string;
  metadata?: DurableCollaborationAuditEvent["metadata"];
}): DurableCollaborationAuditEvent {
  return deepFreezeCanonical(
    cloneCanonicalJson({
      id: input.id,
      projectId: input.projectId,
      actorAccountId: input.principal.accountId,
      action: input.action,
      occurredAtUnixMs: input.nowUnixMs,
      ...(input.targetId ? { targetId: input.targetId } : {}),
      metadata: input.metadata ?? {},
    })
  );
}

export async function createDurableCollaborationProject(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  name: string;
  initialFingerprint: string;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
  policy?: CollaborationServerPolicy;
}): Promise<CollaborationServerResult<DurableCollaborationProject>> {
  const authenticated = validateAuthenticatedCollaborationPrincipal(
    input.principal,
    input.nowUnixMs
  );
  if (!authenticated.ok) return authenticated;
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  let name: string;
  try {
    name = normalizeProjectName(input.name, policy.maxProjectNameLength);
  } catch {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        message: "Project name is required",
      },
    };
  }
  if (
    !/^col[a-z]?_[0-9a-f]{16}$/i.test(input.initialFingerprint) &&
    !/^col[a-z]?_[A-Za-z0-9_-]{8,128}$/.test(input.initialFingerprint)
  ) {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        message: "Initial project fingerprint is invalid",
      },
    };
  }
  const project: DurableCollaborationProject = deepFreezeCanonical({
    id: input.projectId,
    name,
    ownerAccountId: authenticated.value.accountId,
    status: "active",
    headRevision: 0,
    headFingerprint: input.initialFingerprint,
    lastServerSequence: 0,
    checkpointServerSequence: 0,
    createdAtUnixMs: input.nowUnixMs,
    updatedAtUnixMs: input.nowUnixMs,
    version: 1,
  });
  const owner: DurableCollaborationMember = deepFreezeCanonical({
    projectId: project.id,
    accountId: authenticated.value.accountId,
    actorId: authenticated.value.actorId,
    displayName: authenticated.value.displayName,
    role: "owner",
    joinedAtUnixMs: input.nowUnixMs,
    updatedAtUnixMs: input.nowUnixMs,
  });
  return input.repository.createProject({
    project,
    owner,
    auditEvent: audit({
      id: input.auditEventId,
      projectId: project.id,
      principal: authenticated.value,
      action: "project.created",
      nowUnixMs: input.nowUnixMs,
    }),
  });
}

async function updateProjectMetadata(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
  action:
    | "project.renamed"
    | "project.archived"
    | "project.restored";
  mutate(project: DurableCollaborationProject): DurableCollaborationProject;
  allowArchived?: boolean;
}): Promise<CollaborationServerResult<DurableCollaborationProject>> {
  const access = await authorizeProjectOwner({
    repository: input.repository,
    principal: input.principal,
    projectId: input.projectId,
    nowUnixMs: input.nowUnixMs,
    allowArchived: input.allowArchived,
  });
  if (!access.ok) return access;
  const next = input.mutate(access.value.project);
  return input.repository.updateProject({
    expectedVersion: access.value.project.version,
    project: next,
    auditEvent: audit({
      id: input.auditEventId,
      projectId: input.projectId,
      principal: input.principal,
      action: input.action,
      nowUnixMs: input.nowUnixMs,
    }),
  });
}

export async function renameDurableCollaborationProject(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  name: string;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
  policy?: CollaborationServerPolicy;
}) {
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  let name: string;
  try {
    name = normalizeProjectName(input.name, policy.maxProjectNameLength);
  } catch {
    return {
      ok: false,
      error: {
        code: "OPERATION_INVALID",
        retryable: false,
        message: "Project name is required",
      },
    } satisfies CollaborationServerResult<DurableCollaborationProject>;
  }
  return updateProjectMetadata({
    ...input,
    action: "project.renamed",
    mutate: (project) =>
      deepFreezeCanonical({
        ...project,
        name,
        updatedAtUnixMs: input.nowUnixMs,
        version: project.version + 1,
      }),
  });
}

export async function archiveDurableCollaborationProject(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
}) {
  return updateProjectMetadata({
    ...input,
    action: "project.archived",
    mutate: (project) =>
      deepFreezeCanonical({
        ...project,
        status: "archived" as const,
        archivedAtUnixMs: input.nowUnixMs,
        updatedAtUnixMs: input.nowUnixMs,
        version: project.version + 1,
      }),
  });
}

export async function restoreDurableCollaborationProject(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
}) {
  return updateProjectMetadata({
    ...input,
    action: "project.restored",
    allowArchived: true,
    mutate: (project) =>
      deepFreezeCanonical({
        id: project.id,
        name: project.name,
        ownerAccountId: project.ownerAccountId,
        status: "active" as const,
        headRevision: project.headRevision,
        headFingerprint: project.headFingerprint,
        lastServerSequence: project.lastServerSequence,
        checkpointServerSequence: project.checkpointServerSequence,
        createdAtUnixMs: project.createdAtUnixMs,
        updatedAtUnixMs: input.nowUnixMs,
        version: project.version + 1,
      }),
  });
}

export async function changeDurableCollaborationMemberRole(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  accountId: DurableCollaborationMember["accountId"];
  role: CollaborationRole;
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
}) {
  const access = await authorizeProjectOwner({
    repository: input.repository,
    principal: input.principal,
    projectId: input.projectId,
    nowUnixMs: input.nowUnixMs,
  });
  if (!access.ok) return access;
  const member = await input.repository.getMember(
    input.projectId,
    input.accountId
  );
  if (!member) {
    return {
      ok: false,
      error: {
        code: "MEMBERSHIP_REQUIRED",
        retryable: false,
        message: "Target account is not a project member",
      },
    } satisfies CollaborationServerResult<DurableCollaborationMember>;
  }
  if (member.role === "owner" && input.role !== "owner") {
    return {
      ok: false,
      error: {
        code: "OWNER_INVARIANT",
        retryable: false,
        message: "Owner transfer requires an explicit ownership workflow",
      },
    };
  }
  if (member.role !== "owner" && input.role === "owner") {
    return {
      ok: false,
      error: {
        code: "OWNER_INVARIANT",
        retryable: false,
        message: "Owner transfer requires an explicit ownership workflow",
      },
    };
  }
  const next = deepFreezeCanonical({
    ...member,
    role: input.role,
    updatedAtUnixMs: input.nowUnixMs,
  });
  return input.repository.upsertMember({
    member: next,
    auditEvent: audit({
      id: input.auditEventId,
      projectId: input.projectId,
      principal: input.principal,
      action: "member.role_changed",
      targetId: String(member.accountId),
      metadata: { previousRole: member.role, nextRole: input.role },
      nowUnixMs: input.nowUnixMs,
    }),
  });
}

export async function removeDurableCollaborationMember(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  accountId: DurableCollaborationMember["accountId"];
  nowUnixMs: number;
  auditEventId: CollaborationAuditEventId;
}) {
  const access = await authorizeProjectOwner({
    repository: input.repository,
    principal: input.principal,
    projectId: input.projectId,
    nowUnixMs: input.nowUnixMs,
  });
  if (!access.ok) return access;
  return input.repository.removeMember({
    projectId: input.projectId,
    accountId: input.accountId,
    auditEvent: audit({
      id: input.auditEventId,
      projectId: input.projectId,
      principal: input.principal,
      action: "member.removed",
      targetId: String(input.accountId),
      nowUnixMs: input.nowUnixMs,
    }),
  });
}

export async function listAuthorizedCollaborationProjects(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  nowUnixMs: number;
}): Promise<CollaborationServerResult<readonly DurableCollaborationProject[]>> {
  const auth = validateAuthenticatedCollaborationPrincipal(
    input.principal,
    input.nowUnixMs
  );
  if (!auth.ok) return auth;
  return {
    ok: true,
    value: await input.repository.listProjectsForAccount(
      auth.value.accountId
    ),
  };
}

export async function readAuthorizedCollaborationProject(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  nowUnixMs: number;
}) {
  return authorizeCollaborationProjectAccess({
    ...input,
    capability: "read",
  });
}
