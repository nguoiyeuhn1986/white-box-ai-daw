/**
 * Phase 9.4 — Durable collaboration repository contract.
 *
 * The operation commit is intentionally a single repository call. Concrete SQL
 * adapters must make the project-head compare-and-swap, operation insert, and
 * audit insert one database transaction.
 */

import {
  cloneCanonicalJson,
  compareVectorClocks,
  deepFreezeCanonical,
  type CollaborationCheckpoint,
  type CollaborationOperation,
  type CollaborationProjectId,
} from "@/lib/collaboration";
import type {
  CollaborationAccountId,
  CollaborationAuditEventId,
  CollaborationInviteId,
  CollaborationServerResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationCheckpoint,
  DurableCollaborationInvite,
  DurableCollaborationMember,
  DurableCollaborationOperation,
  DurableCollaborationProject,
} from "./types";

export type CommitDurableOperationInput = Readonly<{
  expectedProjectVersion: number;
  expectedLastServerSequence: number;
  operation: DurableCollaborationOperation;
  nextProject: DurableCollaborationProject;
  auditEvent: DurableCollaborationAuditEvent;
}>;

export type CommitDurableCheckpointInput = Readonly<{
  expectedProjectVersion: number;
  checkpoint: DurableCollaborationCheckpoint;
  nextProject: DurableCollaborationProject;
  auditEvent: DurableCollaborationAuditEvent;
}>;

export interface CollaborationDurableRepository {
  createProject(input: {
    project: DurableCollaborationProject;
    owner: DurableCollaborationMember;
    auditEvent: DurableCollaborationAuditEvent;
  }): Promise<CollaborationServerResult<DurableCollaborationProject>>;
  getProject(
    projectId: CollaborationProjectId
  ): Promise<DurableCollaborationProject | undefined>;
  updateProject(input: {
    expectedVersion: number;
    project: DurableCollaborationProject;
    auditEvent: DurableCollaborationAuditEvent;
  }): Promise<CollaborationServerResult<DurableCollaborationProject>>;
  listProjectsForAccount(
    accountId: CollaborationAccountId
  ): Promise<readonly DurableCollaborationProject[]>;

  getMember(
    projectId: CollaborationProjectId,
    accountId: CollaborationAccountId
  ): Promise<DurableCollaborationMember | undefined>;
  getMemberByActor(
    projectId: CollaborationProjectId,
    actorId: string
  ): Promise<DurableCollaborationMember | undefined>;
  listMembers(
    projectId: CollaborationProjectId
  ): Promise<readonly DurableCollaborationMember[]>;
  upsertMember(input: {
    member: DurableCollaborationMember;
    auditEvent: DurableCollaborationAuditEvent;
  }): Promise<CollaborationServerResult<DurableCollaborationMember>>;
  removeMember(input: {
    projectId: CollaborationProjectId;
    accountId: CollaborationAccountId;
    auditEvent: DurableCollaborationAuditEvent;
  }): Promise<CollaborationServerResult<undefined>>;

  createInvite(input: {
    invite: DurableCollaborationInvite;
    auditEvent: DurableCollaborationAuditEvent;
    maxPendingInvites: number;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<DurableCollaborationInvite>>;
  getInvite(
    inviteId: CollaborationInviteId
  ): Promise<DurableCollaborationInvite | undefined>;
  findInviteByDigest(
    tokenDigest: string
  ): Promise<DurableCollaborationInvite | undefined>;
  listInvites(
    projectId: CollaborationProjectId
  ): Promise<readonly DurableCollaborationInvite[]>;
  updateInvite(input: {
    invite: DurableCollaborationInvite;
    auditEvent: DurableCollaborationAuditEvent;
  }): Promise<CollaborationServerResult<DurableCollaborationInvite>>;
  acceptInviteAtomic(input: {
    expectedInviteStatus: "pending";
    invite: DurableCollaborationInvite;
    member: DurableCollaborationMember;
    auditEvent: DurableCollaborationAuditEvent;
    maxMembers: number;
  }): Promise<CollaborationServerResult<DurableCollaborationMember>>;

  findOperationById(
    projectId: CollaborationProjectId,
    operationId: string
  ): Promise<DurableCollaborationOperation | undefined>;
  findOperationByActorSequence(
    projectId: CollaborationProjectId,
    actorId: string,
    clientSequence: number
  ): Promise<DurableCollaborationOperation | undefined>;
  listOperationsAfter(
    projectId: CollaborationProjectId,
    serverSequence: number,
    limit: number
  ): Promise<readonly DurableCollaborationOperation[]>;
  listConcurrentConflictCandidates(
    projectId: CollaborationProjectId,
    operation: CollaborationOperation,
    afterServerSequence: number,
    limit: number
  ): Promise<readonly DurableCollaborationOperation[]>;
  commitOperation(
    input: CommitDurableOperationInput
  ): Promise<CollaborationServerResult<DurableCollaborationOperation>>;

  latestCheckpoint(
    projectId: CollaborationProjectId
  ): Promise<DurableCollaborationCheckpoint | undefined>;
  commitCheckpoint(
    input: CommitDurableCheckpointInput
  ): Promise<CollaborationServerResult<DurableCollaborationCheckpoint>>;
  compactOperationsThrough(
    projectId: CollaborationProjectId,
    serverSequence: number
  ): Promise<number>;

  appendAuditEvent(event: DurableCollaborationAuditEvent): Promise<void>;
  listAuditEvents(
    projectId: CollaborationProjectId
  ): Promise<readonly DurableCollaborationAuditEvent[]>;
}

type MutableRepositoryState = {
  projects: Map<string, DurableCollaborationProject>;
  members: Map<string, DurableCollaborationMember>;
  invites: Map<string, DurableCollaborationInvite>;
  operations: Map<string, DurableCollaborationOperation[]>;
  checkpoints: Map<string, DurableCollaborationCheckpoint[]>;
  audits: Map<string, DurableCollaborationAuditEvent[]>;
};

function immutable<T>(value: T): T {
  return deepFreezeCanonical(cloneCanonicalJson(value)) as T;
}

function memberKey(projectId: CollaborationProjectId, accountId: string) {
  return `${String(projectId)}\u0000${accountId}`;
}

function projectNotFound<T>(): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "PROJECT_NOT_FOUND",
      retryable: false,
      message: "Collaboration project was not found",
    },
  };
}

function sequenceConflict<T>(message: string): CollaborationServerResult<T> {
  return {
    ok: false,
    error: {
      code: "SEQUENCE_CONFLICT",
      retryable: true,
      message,
    },
  };
}

export type InMemoryCollaborationRepositoryHarness = Readonly<{
  repository: CollaborationDurableRepository;
  snapshot(): Readonly<{
    projects: readonly DurableCollaborationProject[];
    members: readonly DurableCollaborationMember[];
    invites: readonly DurableCollaborationInvite[];
    operations: readonly DurableCollaborationOperation[];
    checkpoints: readonly DurableCollaborationCheckpoint[];
    audits: readonly DurableCollaborationAuditEvent[];
  }>;
}>;

/**
 * Deterministic transactional reference repository used by tests and local
 * development. It models SQL uniqueness and compare-and-swap semantics; it is
 * not advertised as process-restart durable storage.
 */
export function createInMemoryCollaborationDurableRepository(): InMemoryCollaborationRepositoryHarness {
  const state: MutableRepositoryState = {
    projects: new Map(),
    members: new Map(),
    invites: new Map(),
    operations: new Map(),
    checkpoints: new Map(),
    audits: new Map(),
  };

  const appendAudit = (event: DurableCollaborationAuditEvent) => {
    const key = String(event.projectId);
    const current = state.audits.get(key) ?? [];
    if (current.some((candidate) => candidate.id === event.id)) return;
    state.audits.set(key, [...current, immutable(event)]);
  };

  const repository: CollaborationDurableRepository = {
    async createProject(input) {
      const key = String(input.project.id);
      if (state.projects.has(key)) {
        return sequenceConflict("Project id already exists");
      }
      if (
        input.owner.projectId !== input.project.id ||
        input.owner.accountId !== input.project.ownerAccountId ||
        input.owner.role !== "owner"
      ) {
        return {
          ok: false,
          error: {
            code: "OWNER_INVARIANT",
            retryable: false,
            message: "Project creator must be its owner member",
          },
        };
      }
      const project = immutable(input.project);
      state.projects.set(key, project);
      state.members.set(
        memberKey(project.id, input.owner.accountId),
        immutable(input.owner)
      );
      appendAudit(input.auditEvent);
      return { ok: true, value: project };
    },

    async getProject(projectId) {
      const project = state.projects.get(String(projectId));
      return project ? immutable(project) : undefined;
    },

    async updateProject(input) {
      const key = String(input.project.id);
      const current = state.projects.get(key);
      if (!current) return projectNotFound();
      if (
        current.version !== input.expectedVersion ||
        input.project.version !== current.version + 1
      ) {
        return sequenceConflict("Project version compare-and-swap failed");
      }
      if (input.project.ownerAccountId !== current.ownerAccountId) {
        return {
          ok: false,
          error: {
            code: "OWNER_INVARIANT",
            retryable: false,
            message: "Project ownership cannot change through generic update",
          },
        };
      }
      const project = immutable(input.project);
      state.projects.set(key, project);
      appendAudit(input.auditEvent);
      return { ok: true, value: project };
    },

    async listProjectsForAccount(accountId) {
      const projectIds = new Set(
        [...state.members.values()]
          .filter((member) => member.accountId === accountId)
          .map((member) => String(member.projectId))
      );
      return [...state.projects.values()]
        .filter((project) => projectIds.has(String(project.id)))
        .sort((left, right) => left.name.localeCompare(right.name))
        .map(immutable);
    },

    async getMember(projectId, accountId) {
      const member = state.members.get(memberKey(projectId, accountId));
      return member ? immutable(member) : undefined;
    },

    async getMemberByActor(projectId, actorId) {
      const member = [...state.members.values()].find(
        (candidate) =>
          candidate.projectId === projectId &&
          String(candidate.actorId) === actorId
      );
      return member ? immutable(member) : undefined;
    },

    async listMembers(projectId) {
      return [...state.members.values()]
        .filter((member) => member.projectId === projectId)
        .sort((left, right) =>
          String(left.accountId).localeCompare(String(right.accountId))
        )
        .map(immutable);
    },

    async upsertMember(input) {
      const project = state.projects.get(String(input.member.projectId));
      if (!project) {
        return projectNotFound();
      }
      if (
        input.member.role === "owner" &&
        input.member.accountId !== project.ownerAccountId
      ) {
        return {
          ok: false,
          error: {
            code: "OWNER_INVARIANT",
            retryable: false,
            message: "Owner role requires explicit ownership transfer",
          },
        };
      }
      const members = [...state.members.values()].filter(
        (member) => member.projectId === input.member.projectId
      );
      const current = state.members.get(
        memberKey(input.member.projectId, input.member.accountId)
      );
      if (
        current?.role === "owner" &&
        input.member.role !== "owner" &&
        members.filter((member) => member.role === "owner").length === 1
      ) {
        return {
          ok: false,
          error: {
            code: "OWNER_INVARIANT",
            retryable: false,
            message: "The final owner cannot be demoted",
          },
        };
      }
      const member = immutable(input.member);
      state.members.set(
        memberKey(member.projectId, member.accountId),
        member
      );
      appendAudit(input.auditEvent);
      return { ok: true, value: member };
    },

    async removeMember(input) {
      const key = memberKey(input.projectId, input.accountId);
      const current = state.members.get(key);
      if (!current) return { ok: true, value: undefined };
      if (current.role === "owner") {
        const owners = [...state.members.values()].filter(
          (member) =>
            member.projectId === input.projectId && member.role === "owner"
        );
        if (owners.length === 1) {
          return {
            ok: false,
            error: {
              code: "OWNER_INVARIANT",
              retryable: false,
              message: "The final owner cannot be removed",
            },
          };
        }
      }
      state.members.delete(key);
      appendAudit(input.auditEvent);
      return { ok: true, value: undefined };
    },

    async createInvite(input) {
      if (!state.projects.has(String(input.invite.projectId))) {
        return projectNotFound();
      }
      if (
        state.invites.has(String(input.invite.id)) ||
        [...state.invites.values()].some(
          (candidate) => candidate.tokenDigest === input.invite.tokenDigest
        )
      ) {
        return sequenceConflict("Invite id or token digest already exists");
      }
      const activePending = [...state.invites.values()].filter(
        (candidate) =>
          candidate.projectId === input.invite.projectId &&
          candidate.status === "pending" &&
          candidate.expiresAtUnixMs > input.nowUnixMs
      ).length;
      if (activePending >= input.maxPendingInvites) {
        return {
          ok: false,
          error: {
            code: "CAPACITY_EXCEEDED",
            retryable: false,
            message: "Project pending invite capacity has been reached",
          },
        };
      }
      const invite = immutable(input.invite);
      state.invites.set(String(invite.id), invite);
      appendAudit(input.auditEvent);
      return { ok: true, value: invite };
    },

    async getInvite(inviteId) {
      const invite = state.invites.get(String(inviteId));
      return invite ? immutable(invite) : undefined;
    },

    async findInviteByDigest(tokenDigest) {
      const invite = [...state.invites.values()].find(
        (candidate) => candidate.tokenDigest === tokenDigest
      );
      return invite ? immutable(invite) : undefined;
    },

    async listInvites(projectId) {
      return [...state.invites.values()]
        .filter((invite) => invite.projectId === projectId)
        .sort((left, right) => left.createdAtUnixMs - right.createdAtUnixMs)
        .map(immutable);
    },

    async updateInvite(input) {
      if (!state.invites.has(String(input.invite.id))) {
        return {
          ok: false,
          error: {
            code: "INVITE_INVALID",
            retryable: false,
            message: "Invite was not found",
          },
        };
      }
      const invite = immutable(input.invite);
      state.invites.set(String(invite.id), invite);
      appendAudit(input.auditEvent);
      return { ok: true, value: invite };
    },

    async acceptInviteAtomic(input) {
      const current = state.invites.get(String(input.invite.id));
      if (!current || current.status !== input.expectedInviteStatus) {
        return {
          ok: false,
          error: {
            code: "INVITE_INVALID",
            retryable: false,
            message: "Invite is no longer pending",
          },
        };
      }
      if (
        input.invite.status !== "accepted" ||
        input.invite.projectId !== input.member.projectId
      ) {
        return {
          ok: false,
          error: {
            code: "INVITE_INVALID",
            retryable: false,
            message: "Accepted invite and member do not match",
          },
        };
      }
      const memberCount = [...state.members.values()].filter(
        (candidate) => candidate.projectId === input.member.projectId
      ).length;
      if (
        !state.members.has(
          memberKey(input.member.projectId, input.member.accountId)
        ) &&
        memberCount >= input.maxMembers
      ) {
        return {
          ok: false,
          error: {
            code: "CAPACITY_EXCEEDED",
            retryable: false,
            message: "Project member capacity has been reached",
          },
        };
      }
      const invite = immutable(input.invite);
      const member = immutable(input.member);
      state.invites.set(String(invite.id), invite);
      state.members.set(
        memberKey(member.projectId, member.accountId),
        member
      );
      appendAudit(input.auditEvent);
      return { ok: true, value: member };
    },

    async findOperationById(projectId, operationId) {
      const operation = (state.operations.get(String(projectId)) ?? []).find(
        (candidate) => String(candidate.operation.id) === operationId
      );
      return operation ? immutable(operation) : undefined;
    },

    async findOperationByActorSequence(projectId, actorId, clientSequence) {
      const operation = (state.operations.get(String(projectId)) ?? []).find(
        (candidate) =>
          String(candidate.operation.actorId) === actorId &&
          candidate.operation.clientSequence === clientSequence
      );
      return operation ? immutable(operation) : undefined;
    },

    async listOperationsAfter(projectId, serverSequence, limit) {
      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new TypeError("Operation replay limit must be positive");
      }
      return (state.operations.get(String(projectId)) ?? [])
        .filter((operation) => operation.serverSequence > serverSequence)
        .sort((left, right) => left.serverSequence - right.serverSequence)
        .slice(0, limit)
        .map(immutable);
    },

    async listConcurrentConflictCandidates(
      projectId,
      operation,
      afterServerSequence,
      limit
    ) {
      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new TypeError("Conflict candidate limit must be positive");
      }
      return (state.operations.get(String(projectId)) ?? [])
        .filter(
          (record) =>
            record.serverSequence > afterServerSequence &&
            compareVectorClocks(
              record.operation.vectorClock,
              operation.vectorClock
            ) === "concurrent"
        )
        .slice(-limit)
        .map(immutable);
    },

    async commitOperation(input) {
      const key = String(input.operation.projectId);
      const current = state.projects.get(key);
      if (!current) return projectNotFound();
      if (
        current.version !== input.expectedProjectVersion ||
        current.lastServerSequence !== input.expectedLastServerSequence ||
        input.operation.serverSequence !== current.lastServerSequence + 1 ||
        input.nextProject.lastServerSequence !==
          input.operation.serverSequence ||
        input.nextProject.version !== current.version + 1
      ) {
        return sequenceConflict("Atomic operation commit compare-and-swap failed");
      }
      const operations = state.operations.get(key) ?? [];
      if (
        operations.some(
          (candidate) =>
            candidate.serverSequence === input.operation.serverSequence ||
            candidate.operation.id === input.operation.operation.id
        )
      ) {
        return {
          ok: false,
          error: {
            code: "OPERATION_FORK",
            retryable: false,
            message: "Operation id or server sequence already exists",
            operationId: String(input.operation.operation.id),
          },
        };
      }
      const operation = immutable(input.operation);
      state.operations.set(key, [...operations, operation]);
      state.projects.set(key, immutable(input.nextProject));
      appendAudit(input.auditEvent);
      return { ok: true, value: operation };
    },

    async latestCheckpoint(projectId) {
      const checkpoints = state.checkpoints.get(String(projectId)) ?? [];
      const checkpoint = checkpoints.at(-1);
      return checkpoint ? immutable(checkpoint) : undefined;
    },

    async commitCheckpoint(input) {
      const key = String(input.checkpoint.projectId);
      const current = state.projects.get(key);
      if (!current) return projectNotFound();
      if (
        current.version !== input.expectedProjectVersion ||
        input.nextProject.version !== current.version + 1 ||
        input.checkpoint.serverSequence > current.lastServerSequence ||
        input.nextProject.checkpointServerSequence !==
          input.checkpoint.serverSequence
      ) {
        return sequenceConflict(
          "Atomic checkpoint commit compare-and-swap failed"
        );
      }
      const checkpoints = state.checkpoints.get(key) ?? [];
      if (
        checkpoints.some(
          (candidate) =>
            candidate.checkpoint.id === input.checkpoint.checkpoint.id
        )
      ) {
        return {
          ok: false,
          error: {
            code: "CHECKPOINT_INVALID",
            retryable: false,
            message: "Checkpoint id already exists",
          },
        };
      }
      const checkpoint = immutable(input.checkpoint);
      state.checkpoints.set(key, [...checkpoints, checkpoint]);
      state.projects.set(key, immutable(input.nextProject));
      appendAudit(input.auditEvent);
      return { ok: true, value: checkpoint };
    },

    async compactOperationsThrough(projectId, serverSequence) {
      const key = String(projectId);
      const operations = state.operations.get(key) ?? [];
      const retained = operations.filter(
        (operation) => operation.serverSequence > serverSequence
      );
      state.operations.set(key, retained);
      return operations.length - retained.length;
    },

    async appendAuditEvent(event) {
      appendAudit(event);
    },

    async listAuditEvents(projectId) {
      return (state.audits.get(String(projectId)) ?? [])
        .sort((left, right) => left.occurredAtUnixMs - right.occurredAtUnixMs)
        .map(immutable);
    },
  };

  return {
    repository,
    snapshot() {
      return immutable({
        projects: [...state.projects.values()],
        members: [...state.members.values()],
        invites: [...state.invites.values()],
        operations: [...state.operations.values()].flat(),
        checkpoints: [...state.checkpoints.values()].flat(),
        audits: [...state.audits.values()].flat(),
      });
    },
  };
}

export function durableOperationFrom(
  projectId: CollaborationProjectId,
  serverSequence: number,
  operation: CollaborationOperation,
  input: {
    disposition: DurableCollaborationOperation["disposition"];
    resultingRevision: number;
    resultingFingerprint: string;
    committedAtUnixMs: number;
  }
): DurableCollaborationOperation {
  return immutable({
    projectId,
    serverSequence,
    operation,
    ...input,
  });
}

export function durableCheckpointFrom(
  checkpoint: CollaborationCheckpoint,
  committedAtUnixMs: number
): DurableCollaborationCheckpoint {
  return immutable({
    projectId: checkpoint.projectId,
    serverSequence: checkpoint.serverSequence,
    checkpoint,
    committedAtUnixMs,
  });
}

export function auditEventExists(
  events: readonly DurableCollaborationAuditEvent[],
  id: CollaborationAuditEventId
): boolean {
  return events.some((event) => event.id === id);
}
