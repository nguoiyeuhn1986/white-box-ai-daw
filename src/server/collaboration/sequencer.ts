/**
 * Phase 9.5 — Authenticated, idempotent, authoritative operation sequencing.
 */

import {
  authorizeCollaborationOperation,
  cloneCanonicalJson,
  deepFreezeCanonical,
  resolveCollaborationConflict,
  validateCollaborationOperation,
  type CollaborationDiagnostic,
  type CollaborationOperation,
  type CollaborationProjectId,
} from "@/lib/collaboration";
import { authorizeCollaborationProjectAccess } from "./access";
import type { AuthoritativeCollaborationProjection } from "./projection";
import {
  durableOperationFrom,
  type CollaborationDurableRepository,
} from "./repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerPolicy,
  CollaborationServerResult,
  DurableCollaborationAuditEvent,
  DurableCollaborationOperation,
  DurableCollaborationProject,
  DurableEncryptedCollaborationOperation,
  DurableEncryptedCollaborationCheckpoint,
} from "./types";
import { DEFAULT_COLLABORATION_SERVER_POLICY } from "./types";
import {
  evaluateSemanticMergeForSequencer,
  type SemanticMergeSequencerContext,
} from "./semanticMerge/sequencerIntegration";
import type { ServerSemanticMergeService } from "./semanticMerge/service";
import type { SemanticMergeBranchSnapshot } from "@/lib/collaboration";
import {
  isVerifiedDeviceOperationFor,
  type VerifiedDeviceOperation,
} from "./deviceTrust/enforcement";
import type { EncryptedOperationEnvelope } from "@/lib/collaboration/e2ee/encryptedOperationPipeline";

export type SequenceCollaborationOperationResult = Readonly<{
  record: DurableCollaborationOperation;
  duplicate: boolean;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

function sameOperation(
  left: CollaborationOperation,
  right: CollaborationOperation
): boolean {
  return (
    left.id === right.id &&
    left.actorId === right.actorId &&
    left.clientSequence === right.clientSequence &&
    left.contentFingerprint === right.contentFingerprint
  );
}

function operationAudit(input: {
  id: CollaborationAuditEventId;
  principal: AuthenticatedCollaborationPrincipal;
  projectId: CollaborationProjectId;
  operation: CollaborationOperation;
  nowUnixMs: number;
  disposition: DurableCollaborationOperation["disposition"];
}): DurableCollaborationAuditEvent {
  return deepFreezeCanonical({
    id: input.id,
    projectId: input.projectId,
    actorAccountId: input.principal.accountId,
    action: "operation.committed",
    occurredAtUnixMs: input.nowUnixMs,
    targetId: String(input.operation.id),
    metadata: {
      kind: input.operation.kind,
      clientSequence: input.operation.clientSequence,
      disposition: input.disposition,
    },
  });
}

function invalidOperation(
  operation: CollaborationOperation,
  diagnostics: readonly CollaborationDiagnostic[]
): CollaborationServerResult<SequenceCollaborationOperationResult> {
  return {
    ok: false,
    error: {
      code: "OPERATION_INVALID",
      retryable: false,
      operationId: String(operation.id),
      message: diagnostics
        .map((diagnostic) => diagnostic.message ?? diagnostic.code)
        .join("; "),
    },
  };
}

function createProjectSerialExecutor() {
  const tails = new Map<string, Promise<void>>();
  return async function run<T>(projectId: CollaborationProjectId, task: () => Promise<T>) {
    const key = String(projectId);
    const previous = tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    tails.set(key, tail);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}

export function createAuthoritativeCollaborationSequencer(input: {
  repository: CollaborationDurableRepository;
  projection: AuthoritativeCollaborationProjection;
  policy?: CollaborationServerPolicy;
  mergeService?: ServerSemanticMergeService;
  buildMergeSnapshots?: (input: {
    project: DurableCollaborationProject;
    operation: CollaborationOperation;
  }) => Promise<
    CollaborationServerResult<{
      head: SemanticMergeBranchSnapshot;
      base: SemanticMergeBranchSnapshot;
    }>
  >;
  semanticMergeEnabled?: boolean;
}) {
  const policy = input.policy ?? DEFAULT_COLLABORATION_SERVER_POLICY;
  const serialize = createProjectSerialExecutor();

  const service = {
    sequence(request: {
      principal: AuthenticatedCollaborationPrincipal;
      operation: CollaborationOperation;
      nowUnixMs: number;
      auditEventId: CollaborationAuditEventId;
    }): Promise<CollaborationServerResult<SequenceCollaborationOperationResult>> {
      return serialize(request.operation.projectId, async () => {
        const diagnostics = validateCollaborationOperation(request.operation);
        if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
          return invalidOperation(request.operation, diagnostics);
        }
        if (request.operation.actorId !== request.principal.actorId) {
          return {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              retryable: false,
              operationId: String(request.operation.id),
              message:
                "Operation actor does not match authenticated principal",
            },
          };
        }

        const access = await authorizeCollaborationProjectAccess({
          repository: input.repository,
          principal: request.principal,
          projectId: request.operation.projectId,
          capability: "read",
          nowUnixMs: request.nowUnixMs,
          allowArchived: true,
        });
        if (!access.ok) return access;

        const existingById = await input.repository.findOperationById(
          request.operation.projectId,
          String(request.operation.id)
        );
        if (existingById) {
          if (!sameOperation(existingById.operation, request.operation)) {
            return {
                ok: false,
                error: {
                  code: "OPERATION_FORK",
                  retryable: false,
                  operationId: String(request.operation.id),
                  message:
                    "Operation id was reused with divergent durable content",
                },
              };
          }
          const projectionHead = await input.projection.head(
            request.operation.projectId
          );
          if (
            !projectionHead ||
            projectionHead.revision !== access.value.project.headRevision ||
            projectionHead.fingerprint !==
              access.value.project.headFingerprint
          ) {
            return {
              ok: false,
              error: {
                code: "INTERNAL_ERROR",
                retryable: true,
                operationId: String(request.operation.id),
                message:
                  "Durable operation exists but authoritative projection recovery is required",
              },
            };
          }
          return {
            ok: true,
            value: {
              record: existingById,
              duplicate: true,
              diagnostics: [],
            },
          };
        }
        if (access.value.project.status === "archived") {
          return {
            ok: false,
            error: {
              code: "PROJECT_ARCHIVED",
              retryable: false,
              operationId: String(request.operation.id),
              message: "Collaboration project is archived",
            },
          };
        }
        const permissionDiagnostics = authorizeCollaborationOperation(
          access.value.member.role,
          request.operation
        );
        if (
          permissionDiagnostics.some(
            (diagnostic) => diagnostic.severity === "error"
          )
        ) {
          return invalidOperation(request.operation, permissionDiagnostics);
        }
        const existingByActorSequence =
          await input.repository.findOperationByActorSequence(
            request.operation.projectId,
            String(request.operation.actorId),
            request.operation.clientSequence
          );
        if (existingByActorSequence) {
          return {
            ok: false,
            error: {
              code: "OPERATION_FORK",
              retryable: false,
              operationId: String(request.operation.id),
              message:
                "Actor client sequence already belongs to another operation",
            },
          };
        }

        const project = access.value.project;
        if (request.operation.baseRevision > project.headRevision) {
          return {
            ok: false,
            error: {
              code: "OPERATION_INVALID",
              retryable: false,
              operationId: String(request.operation.id),
              message: "Operation base revision is ahead of project head",
            },
          };
        }

        const recent =
          await input.repository.listConcurrentConflictCandidates(
            project.id,
            request.operation,
            project.checkpointServerSequence,
            policy.maxReplayOperations + 1
          );
        if (recent.length > policy.maxReplayOperations) {
          return {
            ok: false,
            error: {
              code: "REPLAY_LIMIT_EXCEEDED",
              retryable: false,
              operationId: String(request.operation.id),
              message:
                "Concurrent conflict candidate range exceeds configured bound",
            },
          };
        }
        const conflictDiagnostics: CollaborationDiagnostic[] = [];
        let disposition: DurableCollaborationOperation["disposition"] =
          "applied";
        if (input.mergeService && input.buildMergeSnapshots) {
          const snapshots = await input.buildMergeSnapshots({
            project,
            operation: request.operation,
          });
          if (!snapshots.ok) return snapshots;
          const mergeDecision = await evaluateSemanticMergeForSequencer({
            service: input.mergeService,
            repository: input.repository,
            context: {
              principal: request.principal,
              operation: request.operation,
              project,
              recent,
              headSnapshot: snapshots.value.head,
              baseSnapshot: snapshots.value.base,
              nowUnixMs: request.nowUnixMs,
              auditEventId: request.auditEventId,
              semanticMergeEnabled: input.semanticMergeEnabled ?? false,
            } satisfies SemanticMergeSequencerContext,
          });
          if (!mergeDecision.ok) return mergeDecision;
          if (mergeDecision.value.action === "conflict") {
            return {
              ok: false,
              error: {
                code: mergeDecision.value.code,
                retryable: false,
                operationId: String(request.operation.id),
                message: mergeDecision.value.message,
                ...(mergeDecision.value.mergeSessionId
                  ? { mergeSessionId: mergeDecision.value.mergeSessionId }
                  : {}),
              },
            };
          }
          if (mergeDecision.value.action === "duplicate") {
            const existing = await input.repository.findOperationById(
              request.operation.projectId,
              String(request.operation.id)
            );
            if (existing) {
              return {
                ok: true,
                value: {
                  record: existing,
                  duplicate: true,
                  diagnostics: [],
                },
              };
            }
          }
        } else {
          for (const record of recent) {
            const resolution = resolveCollaborationConflict(
              record.operation,
              request.operation
            );
            conflictDiagnostics.push(...resolution.diagnostics);
            if (resolution.relation === "manual") {
              return {
                ok: false,
                error: {
                  code: "OPERATION_CONFLICT",
                  retryable: false,
                  operationId: String(request.operation.id),
                  message:
                    "Concurrent structural/topology operation requires review",
                },
              };
            }
            if (
              resolution.relation === "winner" &&
              resolution.loserId === request.operation.id
            ) {
              disposition = "superseded";
            }
          }
        }
        if (input.mergeService && input.buildMergeSnapshots) {
          for (const record of recent) {
            const resolution = resolveCollaborationConflict(
              record.operation,
              request.operation
            );
            conflictDiagnostics.push(...resolution.diagnostics);
            if (
              resolution.relation === "winner" &&
              resolution.loserId === request.operation.id
            ) {
              disposition = "superseded";
            }
          }
        }

        let resultingRevision = project.headRevision;
        let resultingFingerprint = project.headFingerprint;
        let commitProjection = () => {};
        if (
          disposition !== "superseded" &&
          request.operation.kind === "edit"
        ) {
          const projected = await input.projection.evaluate({
            projectId: project.id,
            operation: request.operation,
            actorRole: access.value.member.role,
            expectedRevision: project.headRevision,
            expectedFingerprint: project.headFingerprint,
          });
          if (!projected.ok) return projected;
          disposition = projected.value.disposition;
          resultingRevision = projected.value.resultingRevision;
          resultingFingerprint = projected.value.resultingFingerprint;
          commitProjection = projected.value.commit;
        }

        const serverSequence = project.lastServerSequence + 1;
        const record = durableOperationFrom(
          project.id,
          serverSequence,
          cloneCanonicalJson(request.operation),
          {
            disposition,
            resultingRevision,
            resultingFingerprint,
            committedAtUnixMs: request.nowUnixMs,
          }
        );
        const nextProject = deepFreezeCanonical({
          ...project,
          headRevision: resultingRevision,
          headFingerprint: resultingFingerprint,
          lastServerSequence: serverSequence,
          updatedAtUnixMs: request.nowUnixMs,
          version: project.version + 1,
        });
        const committed = await input.repository.commitOperation({
          expectedProjectVersion: project.version,
          expectedLastServerSequence: project.lastServerSequence,
          operation: record,
          nextProject,
          auditEvent: operationAudit({
            id: request.auditEventId,
            principal: request.principal,
            projectId: project.id,
            operation: request.operation,
            nowUnixMs: request.nowUnixMs,
            disposition,
          }),
        });
        if (!committed.ok) return committed;
        try {
          commitProjection();
        } catch {
          return {
            ok: false,
            error: {
              code: "INTERNAL_ERROR",
              retryable: true,
              operationId: String(request.operation.id),
              message:
                "Operation is durable but projection recovery is required",
            },
          };
        }
        return {
          ok: true,
          value: {
            record: committed.value.operation,
            duplicate: false,
            diagnostics: conflictDiagnostics,
          },
        };
      });
    },

    async replay(request: {
      principal: AuthenticatedCollaborationPrincipal;
      projectId: CollaborationProjectId;
      afterServerSequence: number;
      nowUnixMs: number;
    }): Promise<
      CollaborationServerResult<readonly DurableCollaborationOperation[]>
    > {
      if (
        !Number.isSafeInteger(request.afterServerSequence) ||
        request.afterServerSequence < 0
      ) {
        return {
          ok: false,
          error: {
            code: "OPERATION_INVALID",
            retryable: false,
            message: "Replay sequence must be a non-negative safe integer",
          },
        };
      }
      const access = await authorizeCollaborationProjectAccess({
        repository: input.repository,
        principal: request.principal,
        projectId: request.projectId,
        capability: "read",
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      const count =
        access.value.project.lastServerSequence -
        request.afterServerSequence;
      if (count > policy.maxReplayOperations) {
        return {
          ok: false,
          error: {
            code: "REPLAY_LIMIT_EXCEEDED",
            retryable: false,
            message: "Replay range requires a checkpoint snapshot",
          },
        };
      }
      return {
        ok: true,
        value: await input.repository.listOperationsAfter(
          request.projectId,
          request.afterServerSequence,
          policy.maxReplayOperations
        ),
      };
    },
  };
  return Object.freeze({
    ...service,
    sequenceVerified(request: {
      principal: AuthenticatedCollaborationPrincipal;
      operation: CollaborationOperation;
      verifiedOperation: VerifiedDeviceOperation;
      nowUnixMs: number;
      auditEventId: CollaborationAuditEventId;
    }): Promise<CollaborationServerResult<SequenceCollaborationOperationResult>> {
      if (
        !isVerifiedDeviceOperationFor(
          request.verifiedOperation,
          request.principal,
          request.operation
        )
      ) {
        return Promise.resolve({
          ok: false,
          error: {
            code: request.verifiedOperation
              ? "DEVICE_SIGNATURE_INVALID"
              : "DEVICE_SIGNATURE_REQUIRED",
            retryable: false,
            operationId: String(request.operation.id),
            message: "A valid verified-operation capability is required",
          },
        });
      }
      return service.sequence(request);
    },
  });
}

export type AuthoritativeCollaborationSequencer = ReturnType<
  typeof createAuthoritativeCollaborationSequencer
>;

export type SequenceEncryptedOperationResult = Readonly<{
  record: DurableEncryptedCollaborationOperation;
  duplicate: boolean;
}>;

function sameEncryptedEnvelope(
  left: EncryptedOperationEnvelope,
  right: EncryptedOperationEnvelope
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * E2EE sequencing deliberately has no projection or semantic-merge dependency.
 * Authorization and cryptographic envelope validation happen in the gateway.
 */
export function createBlindEncryptedCollaborationSequencer(input?: {
  commit?(
    record: DurableEncryptedCollaborationOperation
  ): Promise<void> | void;
}) {
  const byProject = new Map<
    string,
    {
      nextServerSequence: number;
      byOperationId: Map<string, DurableEncryptedCollaborationOperation>;
      byActorSequence: Map<string, DurableEncryptedCollaborationOperation>;
    }
  >();
  const serialize = createProjectSerialExecutor();

  return Object.freeze({
    sequence(request: {
      envelope: EncryptedOperationEnvelope;
      nowUnixMs: number;
    }): Promise<
      CollaborationServerResult<SequenceEncryptedOperationResult>
    > {
      const { routing } = request.envelope;
      return serialize(routing.projectId, async () => {
        const projectKey = String(routing.projectId);
        const state = byProject.get(projectKey) ?? {
          nextServerSequence: 1,
          byOperationId: new Map(),
          byActorSequence: new Map(),
        };
        byProject.set(projectKey, state);
        const existing = state.byOperationId.get(routing.operationId);
        if (existing) {
          if (!sameEncryptedEnvelope(existing.envelope, request.envelope)) {
            return {
              ok: false,
              error: {
                code: "OPERATION_FORK",
                retryable: false,
                operationId: routing.operationId,
                message: "Encrypted operation id has conflicting ciphertext",
              },
            };
          }
          return {
            ok: true,
            value: { record: existing, duplicate: true },
          };
        }
        const actorSequenceKey = `${routing.actorId}:${String(
          routing.clientSequence
        )}`;
        if (state.byActorSequence.has(actorSequenceKey)) {
          return {
            ok: false,
            error: {
              code: "OPERATION_FORK",
              retryable: false,
              operationId: routing.operationId,
              message: "Encrypted actor sequence was already committed",
            },
          };
        }
        for (const record of state.byActorSequence.values()) {
          if (
            record.envelope.routing.actorId === routing.actorId &&
            record.envelope.routing.clientSequence > routing.clientSequence
          ) {
            return {
              ok: false,
              error: {
                code: "OPERATION_FORK",
                retryable: false,
                operationId: routing.operationId,
                message: "Encrypted operation replay is out of order",
              },
            };
          }
        }
        const record = Object.freeze({
          projectId: routing.projectId,
          serverSequence: state.nextServerSequence,
          envelope: request.envelope,
          committedAtUnixMs: request.nowUnixMs,
        });
        await input?.commit?.(record);
        state.nextServerSequence += 1;
        state.byOperationId.set(routing.operationId, record);
        state.byActorSequence.set(actorSequenceKey, record);
        return {
          ok: true,
          value: { record, duplicate: false },
        };
      });
    },

    records(projectId: CollaborationProjectId) {
      const state = byProject.get(String(projectId));
      return Object.freeze(
        [...(state?.byOperationId.values() ?? [])].sort(
          (left, right) => left.serverSequence - right.serverSequence
        )
      );
    },
  });
}

export type BlindEncryptedCollaborationSequencer = ReturnType<
  typeof createBlindEncryptedCollaborationSequencer
>;

export function createBlindEncryptedCheckpointStore() {
  const checkpoints = new Map<
    string,
    DurableEncryptedCollaborationCheckpoint
  >();
  return Object.freeze({
    store(request: {
      envelope: EncryptedOperationEnvelope;
      serverSequence: number;
      nowUnixMs: number;
    }): DurableEncryptedCollaborationCheckpoint {
      if (
        request.envelope.routing.contentType !== "checkpoint" ||
        !Number.isSafeInteger(request.serverSequence) ||
        request.serverSequence < 0
      ) {
        throw new Error("ENCRYPTED_CHECKPOINT_INVALID");
      }
      const record = Object.freeze({
        projectId: request.envelope.routing.projectId,
        serverSequence: request.serverSequence,
        envelope: request.envelope,
        committedAtUnixMs: request.nowUnixMs,
      });
      checkpoints.set(String(record.projectId), record);
      return record;
    },
    load(
      projectId: CollaborationProjectId
    ): DurableEncryptedCollaborationCheckpoint | undefined {
      return checkpoints.get(String(projectId));
    },
  });
}
