/**
 * Phase 11.4 — Rehearsal conductor transport control service.
 *
 * Enforces role-based conductor policy, lease generation guards, idempotent
 * control commands, and content-free audit metadata.
 */

import {
  collaborationFingerprint,
  deepFreezeCanonical,
  type CollaborationActorId,
  type CollaborationProjectId,
  type CollaborationRole,
} from "@/lib/collaboration";
import {
  asRehearsalCommandId,
  asRehearsalParticipantId,
  createRehearsalSession,
  normalizeRehearsalParticipantReadiness,
  validateRehearsalLoopRange,
  validateRehearsalMusicalAnchor,
  validateRehearsalSession,
  type CreateRehearsalSessionInput,
  type RehearsalCommandId,
  type RehearsalLoopRange,
  type RehearsalSessionState,
  type RehearsalTransportState,
} from "@/lib/collaboration/rehearsal";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import { authorizeCollaborationProjectAccess } from "../access";
import type { CollaborationDurableRepository } from "../repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationServerResult,
} from "../types";
import {
  DEFAULT_REHEARSAL_CONDUCTOR_LEASE_POLICY,
  type RehearsalConductorLease,
  type RehearsalConductorLeasePolicy,
  type RehearsalConductorLeaseStore,
} from "./conductorLease";
import {
  DEFAULT_REHEARSAL_SESSION_TTL_MS,
  type RehearsalCommandReceipt,
  type RehearsalLiveSessionRecord,
  type RehearsalSessionStore,
} from "./sessionStore";

export type RehearsalTransportControlKind =
  | "arm"
  | "start"
  | "pause"
  | "resume"
  | "stop"
  | "seek"
  | "setLoop"
  | "clearLoop"
  | "setCountIn"
  | "setRate"
  | "endSession";

export type RehearsalTransportControlCommand = Readonly<
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "arm";
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "start";
      countInMeasures?: number;
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "pause";
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "resume";
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "stop";
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "seek";
      position: GlobalRationalPosition;
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "setLoop";
      loopRange: RehearsalLoopRange;
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "clearLoop";
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "setCountIn";
      countInMeasures: number;
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "setRate";
      playbackRateMultiplier: number;
    }
  | {
      commandId: RehearsalCommandId;
      controlSequence: number;
      leaseGeneration: number;
      kind: "endSession";
    }
>;

export type RehearsalTransportAuditEvent = Readonly<{
  action: string;
  sessionId: string;
  actorId: CollaborationActorId;
  commandId?: RehearsalCommandId;
  controlSequence?: number;
  leaseGeneration?: number;
  transportGeneration?: number;
  occurredAtUnixMs: number;
}>;

export type RehearsalTransportControlResult = Readonly<{
  duplicate: boolean;
  session: RehearsalSessionState;
  lease?: RehearsalConductorLease;
  audit: RehearsalTransportAuditEvent;
}>;

export type RehearsalSessionService = Readonly<{
  createSession(input: {
    principal: AuthenticatedCollaborationPrincipal;
    session: CreateRehearsalSessionInput;
    nowUnixMs: number;
    sessionTtlMs?: number;
  }): Promise<CollaborationServerResult<RehearsalLiveSessionRecord>>;
  grantConductor(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    conductorActorId: CollaborationActorId;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
  revokeConductor(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease | undefined>>;
  requestConductor(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
  heartbeatConductor(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    expectedGeneration: number;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
  takeoverConductor(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<RehearsalConductorLease>>;
  reportReadiness(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    ready: boolean;
    nowUnixMs: number;
    deviceLatencyMs?: number;
  }): Promise<CollaborationServerResult<RehearsalSessionState>>;
  applyControlCommand(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    command: RehearsalTransportControlCommand;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<RehearsalTransportControlResult>>;
  getSession(input: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    sessionId: string;
    nowUnixMs: number;
  }): Promise<CollaborationServerResult<RehearsalLiveSessionRecord>>;
}>;

const TRANSPORT_CONTROL_ROLES = new Set<CollaborationRole>(["owner", "editor"]);

const CONTENT_FREE_AUDIT_KEYS = new Set([
  "action",
  "sessionId",
  "actorId",
  "commandId",
  "controlSequence",
  "leaseGeneration",
  "transportGeneration",
  "occurredAtUnixMs",
]);

function permissionDenied(message: string): CollaborationServerResult<never> {
  return {
    ok: false,
    error: {
      code: "PERMISSION_DENIED",
      retryable: false,
      message,
    },
  };
}

function sessionNotFound(): CollaborationServerResult<never> {
  return {
    ok: false,
    error: {
      code: "PROJECT_NOT_FOUND",
      retryable: false,
      message: "Rehearsal session was not found or has expired",
    },
  };
}

function commandFork(commandId: RehearsalCommandId): CollaborationServerResult<never> {
  return {
    ok: false,
    error: {
      code: "OPERATION_FORK",
      retryable: false,
      message: "Rehearsal command id was reused with divergent content",
      operationId: String(commandId),
    },
  };
}

function sequenceConflict(message: string): CollaborationServerResult<never> {
  return {
    ok: false,
    error: {
      code: "SEQUENCE_CONFLICT",
      retryable: false,
      message,
    },
  };
}

function staleLease(): CollaborationServerResult<never> {
  return sequenceConflict(
    "Rehearsal conductor lease generation does not match active lease"
  );
}

function notConductor(): CollaborationServerResult<never> {
  return permissionDenied(
    "Only the active rehearsal conductor may issue transport control commands"
  );
}

function transportStateForKind(
  kind: RehearsalTransportControlKind,
  current: RehearsalTransportState,
  countInMeasures?: number
): RehearsalTransportState {
  switch (kind) {
    case "arm":
      return "armed";
    case "start":
      return countInMeasures && countInMeasures > 0 ? "countingIn" : "playing";
    case "pause":
      return "paused";
    case "resume":
      return "playing";
    case "stop":
      return "stopped";
    case "endSession":
      return "ended";
    default:
      return current;
  }
}

function commandFingerprint(
  command: RehearsalTransportControlCommand
): string {
  const body = { ...command };
  delete (body as { commandId?: RehearsalCommandId }).commandId;
  return collaborationFingerprint(body);
}

function buildAudit(input: {
  action: string;
  sessionId: string;
  actorId: CollaborationActorId;
  command?: RehearsalTransportControlCommand;
  session: RehearsalSessionState;
  occurredAtUnixMs: number;
  leaseGeneration?: number;
}): RehearsalTransportAuditEvent {
  return deepFreezeCanonical({
    action: input.action,
    sessionId: input.sessionId,
    actorId: input.actorId,
    commandId: input.command?.commandId,
    controlSequence: input.command?.controlSequence,
    leaseGeneration: input.leaseGeneration ?? input.command?.leaseGeneration,
    transportGeneration: input.session.transportGeneration,
    occurredAtUnixMs: input.occurredAtUnixMs,
  });
}

function applyTransportMutation(
  session: RehearsalSessionState,
  command: RehearsalTransportControlCommand,
  nowUnixMs: number
): RehearsalSessionState {
  const nextTransport = transportStateForKind(
    command.kind,
    session.transportState,
    command.kind === "start" ? command.countInMeasures : undefined
  );
  const next: RehearsalSessionState = {
    ...session,
    transportState: nextTransport,
    serverCommandSequence: command.controlSequence,
    transportGeneration: session.transportGeneration + 1,
    updatedAtUnixMs: nowUnixMs,
  };

  switch (command.kind) {
    case "seek":
      return validateRehearsalSession({
        ...next,
        musicalAnchor: validateRehearsalMusicalAnchor(command.position),
      });
    case "setLoop":
      return validateRehearsalSession({
        ...next,
        loopRange: validateRehearsalLoopRange(command.loopRange),
      });
    case "clearLoop": {
      const withoutLoop: RehearsalSessionState = {
        ...next,
        loopRange: undefined,
      };
      return validateRehearsalSession(withoutLoop);
    }
    case "setCountIn":
      return validateRehearsalSession({
        ...next,
        countInMeasures: command.countInMeasures,
      });
    case "setRate":
      return validateRehearsalSession({
        ...next,
        playbackRateMultiplier: command.playbackRateMultiplier,
      });
    default:
      return validateRehearsalSession(next);
  }
}

function canControlTransport(role: CollaborationRole): boolean {
  return TRANSPORT_CONTROL_ROLES.has(role);
}

function canRequestConductor(
  role: CollaborationRole,
  policy: RehearsalConductorLeasePolicy
): boolean {
  if (role === "owner") return true;
  if (role === "editor") return policy.allowEditorRequest;
  return false;
}

const CONTENT_FORBIDDEN_AUDIT_KEYS = new Set([
  "rehearsalSession",
  "rehearsalEpochId",
  "rehearsalTransportState",
  "pinnedSourceRevision",
  "scoreFingerprint",
  "playbackProjectionFingerprint",
  "tempoMapFingerprint",
  "musicalAnchor",
  "loopRange",
  "deviceLatencyMs",
  "playbackRateMultiplier",
]);

export function rehearsalTransportAuditIsContentFree(
  audit: RehearsalTransportAuditEvent
): boolean {
  for (const key of Object.keys(audit)) {
    if (!CONTENT_FREE_AUDIT_KEYS.has(key)) return false;
  }
  for (const forbidden of CONTENT_FORBIDDEN_AUDIT_KEYS) {
    if (forbidden in audit) return false;
  }
  return true;
}

export function createRehearsalSessionService(input: {
  repository: CollaborationDurableRepository;
  sessionStore: RehearsalSessionStore;
  leaseStore: RehearsalConductorLeaseStore;
  leasePolicy?: RehearsalConductorLeasePolicy;
  sessionTtlMs?: number;
}): RehearsalSessionService {
  const leasePolicy =
    input.leasePolicy ?? DEFAULT_REHEARSAL_CONDUCTOR_LEASE_POLICY;
  const sessionTtlMs = input.sessionTtlMs ?? DEFAULT_REHEARSAL_SESSION_TTL_MS;

  async function loadSession(
    projectId: CollaborationProjectId,
    sessionId: string,
    nowUnixMs: number
  ): Promise<RehearsalLiveSessionRecord | undefined> {
    return input.sessionStore.get({ projectId, sessionId, nowUnixMs });
  }

  async function saveSession(
    record: RehearsalLiveSessionRecord
  ): Promise<void> {
    await input.sessionStore.put({ record });
  }

  async function authorizeRead(request: {
    principal: AuthenticatedCollaborationPrincipal;
    projectId: CollaborationProjectId;
    nowUnixMs: number;
  }) {
    return authorizeCollaborationProjectAccess({
      repository: input.repository,
      principal: request.principal,
      projectId: request.projectId,
      capability: "read",
      nowUnixMs: request.nowUnixMs,
    });
  }

  return Object.freeze({
    async createSession(request) {
      const access = await authorizeRead({
        principal: request.principal,
        projectId: request.session.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;

      const active = await input.sessionStore.getActiveForProject({
        projectId: request.session.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (active) {
        return {
          ok: false,
          error: {
            code: "CAPACITY_EXCEEDED",
            retryable: false,
            message: "Project already has an active rehearsal session",
          },
        };
      }

      const session = createRehearsalSession(request.session);
      const ttlMs = request.sessionTtlMs ?? sessionTtlMs;
      const record = deepFreezeCanonical({
        session,
        expiresAtUnixMs: request.nowUnixMs + ttlMs,
        commandReceipts: {},
        ended: false,
      });
      await saveSession(record);
      return { ok: true, value: record };
    },

    async grantConductor(request) {
      const access = await authorizeCollaborationProjectAccess({
        repository: input.repository,
        principal: request.principal,
        projectId: request.projectId,
        capability: "manageRoles",
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      if (access.value.member.role !== "owner") {
        return permissionDenied("Only project owners may grant rehearsal conductor");
      }
      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();

      return input.leaseStore.grant({
        projectId: request.projectId,
        sessionId: record.session.sessionId,
        conductorActorId: request.conductorActorId,
        nowUnixMs: request.nowUnixMs,
        ttlMs: leasePolicy.ttlMs,
      });
    },

    async revokeConductor(request) {
      const access = await authorizeCollaborationProjectAccess({
        repository: input.repository,
        principal: request.principal,
        projectId: request.projectId,
        capability: "manageRoles",
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      if (access.value.member.role !== "owner") {
        return permissionDenied("Only project owners may revoke rehearsal conductor");
      }
      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();
      return input.leaseStore.revoke({
        projectId: request.projectId,
        sessionId: record.session.sessionId,
      });
    },

    async requestConductor(request) {
      const access = await authorizeRead({
        principal: request.principal,
        projectId: request.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      if (
        !canRequestConductor(access.value.member.role, leasePolicy)
      ) {
        return permissionDenied(
          `${access.value.member.role} cannot request rehearsal conductor`
        );
      }
      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();
      return input.leaseStore.request({
        projectId: request.projectId,
        sessionId: record.session.sessionId,
        conductorActorId: request.principal.actorId,
        nowUnixMs: request.nowUnixMs,
        ttlMs: leasePolicy.ttlMs,
      });
    },

    async heartbeatConductor(request) {
      const access = await authorizeRead({
        principal: request.principal,
        projectId: request.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();
      return input.leaseStore.renew({
        projectId: request.projectId,
        sessionId: record.session.sessionId,
        conductorActorId: request.principal.actorId,
        expectedGeneration: request.expectedGeneration,
        nowUnixMs: request.nowUnixMs,
        ttlMs: leasePolicy.ttlMs,
      });
    },

    async takeoverConductor(request) {
      const access = await authorizeRead({
        principal: request.principal,
        projectId: request.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      if (!canRequestConductor(access.value.member.role, leasePolicy)) {
        return permissionDenied(
          `${access.value.member.role} cannot take over rehearsal conductor`
        );
      }
      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();
      return input.leaseStore.takeover({
        projectId: request.projectId,
        sessionId: record.session.sessionId,
        conductorActorId: request.principal.actorId,
        nowUnixMs: request.nowUnixMs,
        ttlMs: leasePolicy.ttlMs,
      });
    },

    async reportReadiness(request) {
      const access = await authorizeRead({
        principal: request.principal,
        projectId: request.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();

      const participantId = asRehearsalParticipantId(
        String(request.principal.actorId)
      );
      const readiness = normalizeRehearsalParticipantReadiness({
        participantId,
        ready: request.ready,
        reportedAtUnixMs: request.nowUnixMs,
        deviceLatencyMs: request.deviceLatencyMs,
      });
      const participants = [
        ...record.session.participants.filter(
          (item) => item.participantId !== participantId
        ),
        readiness,
      ];
      const session = validateRehearsalSession({
        ...record.session,
        participants,
        updatedAtUnixMs: request.nowUnixMs,
      });
      await saveSession({
        ...record,
        session,
        expiresAtUnixMs: request.nowUnixMs + sessionTtlMs,
      });
      return { ok: true, value: session };
    },

    async applyControlCommand(request) {
      const access = await authorizeRead({
        principal: request.principal,
        projectId: request.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      if (!canControlTransport(access.value.member.role)) {
        return permissionDenied(
          `${access.value.member.role} cannot control rehearsal transport`
        );
      }

      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();

      const lease = await input.leaseStore.get(request.projectId);
      if (
        !lease ||
        lease.sessionId !== record.session.sessionId ||
        lease.conductorActorId !== request.principal.actorId
      ) {
        return notConductor();
      }
      if (lease.generation !== request.command.leaseGeneration) {
        return staleLease();
      }

      const fingerprint = commandFingerprint(request.command);
      const existing = record.commandReceipts[String(request.command.commandId)];
      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          return commandFork(request.command.commandId);
        }
        const audit = buildAudit({
          action: `rehearsal.transport.${request.command.kind}`,
          sessionId: request.sessionId,
          actorId: request.principal.actorId,
          command: request.command,
          session: record.session,
          occurredAtUnixMs: request.nowUnixMs,
          leaseGeneration: lease.generation,
        });
        return {
          ok: true,
          value: {
            duplicate: true,
            session: record.session,
            lease,
            audit,
          },
        };
      }

      if (request.command.controlSequence !== record.session.serverCommandSequence + 1) {
        return sequenceConflict(
          "Rehearsal control sequence must increase monotonically"
        );
      }

      const nextSession = applyTransportMutation(
        record.session,
        request.command,
        request.nowUnixMs
      );
      const receipt: RehearsalCommandReceipt = deepFreezeCanonical({
        commandId: request.command.commandId,
        controlSequence: request.command.controlSequence,
        fingerprint,
        leaseGeneration: lease.generation,
        transportGeneration: nextSession.transportGeneration,
        serverCommandSequence: nextSession.serverCommandSequence,
        occurredAtUnixMs: request.nowUnixMs,
      });
      const nextRecord = deepFreezeCanonical({
        ...record,
        session: nextSession,
        expiresAtUnixMs: request.nowUnixMs + sessionTtlMs,
        ended: request.command.kind === "endSession" ? true : record.ended,
        commandReceipts: {
          ...record.commandReceipts,
          [String(request.command.commandId)]: receipt,
        },
      });
      await saveSession(nextRecord);
      const audit = buildAudit({
        action: `rehearsal.transport.${request.command.kind}`,
        sessionId: request.sessionId,
        actorId: request.principal.actorId,
        command: request.command,
        session: nextSession,
        occurredAtUnixMs: request.nowUnixMs,
        leaseGeneration: lease.generation,
      });
      return {
        ok: true,
        value: {
          duplicate: false,
          session: nextSession,
          lease,
          audit,
        },
      };
    },

    async getSession(request) {
      const access = await authorizeRead({
        principal: request.principal,
        projectId: request.projectId,
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      const record = await loadSession(
        request.projectId,
        request.sessionId,
        request.nowUnixMs
      );
      if (!record) return sessionNotFound();
      return { ok: true, value: record };
    },
  });
}

export function asRehearsalTransportCommandId(value: string): RehearsalCommandId {
  return asRehearsalCommandId(value);
}
