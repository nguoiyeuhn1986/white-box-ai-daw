/**
 * Phase 9.2 / 9.3 — Server-authoritative project access.
 */

import {
  roleHasCapability,
  type CollaborationCapability,
  type CollaborationProjectId,
} from "@/lib/collaboration";
import { validateAuthenticatedCollaborationPrincipal } from "./auth";
import type { CollaborationDurableRepository } from "./repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationServerResult,
  DurableCollaborationMember,
  DurableCollaborationProject,
} from "./types";

export type AuthorizedCollaborationProjectAccess = Readonly<{
  project: DurableCollaborationProject;
  member: DurableCollaborationMember;
}>;

export async function authorizeCollaborationProjectAccess(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  capability: CollaborationCapability;
  nowUnixMs: number;
  allowArchived?: boolean;
}): Promise<CollaborationServerResult<AuthorizedCollaborationProjectAccess>> {
  const auth = validateAuthenticatedCollaborationPrincipal(
    input.principal,
    input.nowUnixMs
  );
  if (!auth.ok) return auth;

  const project = await input.repository.getProject(input.projectId);
  if (!project) {
    return {
      ok: false,
      error: {
        code: "PROJECT_NOT_FOUND",
        retryable: false,
        message: "Collaboration project was not found",
      },
    };
  }
  if (project.status === "archived" && !input.allowArchived) {
    return {
      ok: false,
      error: {
        code: "PROJECT_ARCHIVED",
        retryable: false,
        message: "Collaboration project is archived",
      },
    };
  }
  const member = await input.repository.getMember(
    project.id,
    auth.value.accountId
  );
  if (
    !member ||
    member.actorId !== auth.value.actorId ||
    member.accountId !== auth.value.accountId
  ) {
    return {
      ok: false,
      error: {
        code: "MEMBERSHIP_REQUIRED",
        retryable: false,
        message: "Authenticated account is not a project member",
      },
    };
  }
  if (!roleHasCapability(member.role, input.capability)) {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        retryable: false,
        message: `Role ${member.role} lacks ${input.capability} capability`,
      },
    };
  }
  return { ok: true, value: { project, member } };
}

export async function authorizeProjectOwner(input: {
  repository: CollaborationDurableRepository;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  nowUnixMs: number;
  allowArchived?: boolean;
}): Promise<CollaborationServerResult<AuthorizedCollaborationProjectAccess>> {
  const access = await authorizeCollaborationProjectAccess({
    ...input,
    capability: "manageRoles",
  });
  if (!access.ok) return access;
  if (access.value.member.role !== "owner") {
    return {
      ok: false,
      error: {
        code: "PERMISSION_DENIED",
        retryable: false,
        message: "Only a project owner may perform this action",
      },
    };
  }
  return access;
}
