/**
 * Phase 12.4 — Durable server semantic merge service.
 */

import {
  applyManualResolutionsToPlan,
  cloneCanonicalJson,
  createManualMergeResolution,
  deepFreezeCanonical,
  planSemanticThreeWayMerge,
  revalidateManualMergeResolutionBeforeApply,
  roleHasCapability,
  type CollaborationOperation,
  type ManualMergeResolutionKind,
  type SemanticMergeBranchSnapshot,
  type SemanticMergePlan,
  type SemanticMergeRequest,
} from "@/lib/collaboration";
import { authorizeCollaborationProjectAccess } from "../access";
import type { AuthoritativeCollaborationProjection } from "../projection";
import { durableOperationFrom, type CollaborationDurableRepository } from "../repository";
import type {
  AuthenticatedCollaborationPrincipal,
  CollaborationAuditEventId,
  CollaborationServerResult,
  DurableCollaborationMember,
  DurableCollaborationOperation,
  DurableCollaborationProject,
} from "../types";
import {
  mergeResolutionCommittedAudit,
  mergeSessionAbortedAudit,
  mergeSessionOpenedAudit,
  mergeSessionResolvedAudit,
} from "./audit";
import {
  asCollaborationMergeSessionId,
  type CollaborationMergeRepository,
  type CollaborationMergeSessionId,
  type DurableCollaborationMergeConflict,
  type DurableCollaborationMergeSession,
  type MergeConflictClassification,
} from "./repository";
import { buildMergeReviewSurface, type MergeReviewSurfaceAccess } from "./reviewSurface";

export type SemanticMergeServerPolicy = Readonly<{
  allowEditorNonStructuralMergeResolution: boolean;
}>;

export const DEFAULT_SEMANTIC_MERGE_SERVER_POLICY: SemanticMergeServerPolicy =
  Object.freeze({
    allowEditorNonStructuralMergeResolution: true,
  });

export type SemanticMergeEvaluationResult =
  | Readonly<{
      action: "commit";
      planStatus: "auto" | "noop";
      request: SemanticMergeRequest;
      plan: SemanticMergePlan;
    }>
  | Readonly<{
      action: "review";
      session: DurableCollaborationMergeSession;
      classification: MergeConflictClassification;
    }>
  | Readonly<{
      action: "duplicate";
      session: DurableCollaborationMergeSession;
    }>;

export type SemanticMergeResolutionResult = Readonly<{
  session: DurableCollaborationMergeSession;
  operation?: DurableCollaborationOperation;
  duplicate: boolean;
  rehearsalStaleSource: boolean;
  resultingRevision: number;
  resultingFingerprint: string;
}>;

function mergeRepository(
  repository: CollaborationDurableRepository
): CollaborationMergeRepository {
  return repository as CollaborationDurableRepository & CollaborationMergeRepository;
}

function classifyConflict(relation: string): MergeConflictClassification {
  if (relation === "topology") return "topology";
  if (relation === "structural") return "structural";
  return "manual";
}

function scopeLabelFromRelation(relation: string): string {
  if (relation === "topology") return "topology";
  if (relation === "structural") return "measure";
  return "note";
}

function canResolveConflict(input: {
  member: DurableCollaborationMember;
  classification: MergeConflictClassification;
  policy: SemanticMergeServerPolicy;
}): boolean {
  if (!roleHasCapability(input.member.role, "read")) return false;
  if (input.member.role === "commenter" || input.member.role === "viewer") {
    return false;
  }
  if (
    input.classification === "topology" ||
    input.classification === "structural"
  ) {
    return (
      input.member.role === "owner" ||
      roleHasCapability(input.member.role, "manageResolution")
    );
  }
  if (input.member.role === "editor") {
    return input.policy.allowEditorNonStructuralMergeResolution;
  }
  return input.member.role === "owner";
}

function reviewAccessForMember(input: {
  member: DurableCollaborationMember;
  classification: MergeConflictClassification;
  policy: SemanticMergeServerPolicy;
}): MergeReviewSurfaceAccess {
  return canResolveConflict({
    member: input.member,
    classification: input.classification,
    policy: input.policy,
  })
    ? "resolve"
    : "readOnly";
}

function createProjectSerialExecutor() {
  const tails = new Map<string, Promise<void>>();
  return async function run<T>(projectId: string, task: () => Promise<T>) {
    const previous = tails.get(projectId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    tails.set(projectId, tail);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (tails.get(projectId) === tail) tails.delete(projectId);
    }
  };
}

export function createServerSemanticMergeService(input: {
  repository: CollaborationDurableRepository;
  mergeRepository?: CollaborationMergeRepository;
  projection: AuthoritativeCollaborationProjection;
  policy?: SemanticMergeServerPolicy;
}) {
  const policy = input.policy ?? DEFAULT_SEMANTIC_MERGE_SERVER_POLICY;
  const mergeStore = input.mergeRepository ?? mergeRepository(input.repository);
  const serialize = createProjectSerialExecutor();

  return {
    canResolveConflict,
    reviewAccessForMember,

    async evaluateIncomingOperation(request: {
      principal: AuthenticatedCollaborationPrincipal;
      project: DurableCollaborationProject;
      headSnapshot: SemanticMergeBranchSnapshot;
      baseSnapshot: SemanticMergeBranchSnapshot;
      incomingOperation: CollaborationOperation;
      nowUnixMs: number;
      auditEventId: CollaborationAuditEventId;
      mergeSessionId?: string;
    }): Promise<CollaborationServerResult<SemanticMergeEvaluationResult>> {
      const existing = await mergeStore.findMergeSessionByIncomingOperationId(
        request.project.id,
        String(request.incomingOperation.id)
      );
      if (existing) {
        return {
          ok: true,
          value: { action: "duplicate", session: existing },
        };
      }

      const mergeResult = planSemanticThreeWayMerge({
        requestId: `merge-request:${String(request.incomingOperation.id)}`,
        planId: `merge-plan:${String(request.incomingOperation.id)}`,
        base: request.baseSnapshot,
        head: request.headSnapshot,
        incomingOperation: request.incomingOperation,
      });

      if (mergeResult.status === "auto" || mergeResult.status === "noop") {
        return {
          ok: true,
          value: {
            action: "commit",
            planStatus: mergeResult.status,
            request: mergeResult.request,
            plan: mergeResult.plan,
          },
        };
      }

      const proof = mergeResult.proofs[0];
      const classification = classifyConflict(proof?.relation ?? "manual");
      const sessionId = asCollaborationMergeSessionId(
        request.mergeSessionId ??
          `merge-session:${String(request.incomingOperation.id)}`
      );
      const session = deepFreezeCanonical({
        id: sessionId,
        projectId: request.project.id,
        status: "open" as const,
        incomingOperationId: String(request.incomingOperation.id),
        incomingOperationFingerprint:
          request.incomingOperation.contentFingerprint,
        baseRevision: request.baseSnapshot.revision,
        baseFingerprint: request.baseSnapshot.fingerprint,
        headRevision: request.headSnapshot.revision,
        headFingerprint: request.headSnapshot.fingerprint,
        planFingerprint: mergeResult.plan.planFingerprint,
        requestFingerprint: mergeResult.request.requestFingerprint,
        submitterAccountId: request.principal.accountId,
        submitterActorId: request.principal.actorId,
        submitterDisplayName: request.principal.displayName,
        classification,
        createdAtUnixMs: request.nowUnixMs,
        updatedAtUnixMs: request.nowUnixMs,
        version: 1,
      });
      const conflicts: DurableCollaborationMergeConflict[] =
        mergeResult.plan.resolutions.map((resolution) => {
          const node = mergeResult.request.conflictGraph.nodes.find(
            (candidate) => String(candidate.id) === String(resolution.conflictId)
          );
          return deepFreezeCanonical({
            sessionId,
            projectId: request.project.id,
            conflictId: String(resolution.conflictId),
            relation: resolution.relation,
            disposition: resolution.disposition,
            scopeLabel: scopeLabelFromRelation(resolution.relation),
            entityLabel: node?.affectedEntityIds[0] ?? "entity",
            classification,
            candidateDispositions: Object.freeze([
              "keepHead",
              "applyIncoming",
              "manualReview",
              "reject",
            ]),
            headOperationFingerprint:
              node?.headOperationFingerprint ?? request.headSnapshot.fingerprint,
            incomingOperationFingerprint:
              node?.incomingOperationFingerprint ??
              request.incomingOperation.contentFingerprint,
            resolutionState: "pending" as const,
          });
        });

      const opened = await mergeStore.openMergeSession({
        session,
        conflicts,
        auditEvent: mergeSessionOpenedAudit({
          id: request.auditEventId,
          projectId: request.project.id,
          principal: request.principal,
          mergeSessionId: sessionId,
          incomingOperationId: String(request.incomingOperation.id),
          classification,
          nowUnixMs: request.nowUnixMs,
        }),
      });
      if (!opened.ok) return opened;
      return {
        ok: true,
        value: {
          action: "review",
          session: opened.value,
          classification,
        },
      };
    },

    async getReviewSurface(request: {
      principal: AuthenticatedCollaborationPrincipal;
      projectId: DurableCollaborationProject["id"];
      mergeSessionId: CollaborationMergeSessionId;
      nowUnixMs: number;
    }) {
      const access = await authorizeCollaborationProjectAccess({
        repository: input.repository,
        principal: request.principal,
        projectId: request.projectId,
        capability: "read",
        nowUnixMs: request.nowUnixMs,
      });
      if (!access.ok) return access;
      const session = await mergeStore.getMergeSession(
        request.projectId,
        request.mergeSessionId
      );
      if (!session) {
        return {
          ok: false as const,
          error: {
            code: "MERGE_SESSION_NOT_FOUND" as const,
            retryable: false,
            message: "Merge session was not found",
          },
        };
      }
      const conflicts = await mergeStore.listMergeConflicts(
        request.projectId,
        request.mergeSessionId
      );
      const surface = buildMergeReviewSurface({
        session,
        conflicts,
        projectVersion: access.value.project.version,
        access: reviewAccessForMember({
          member: access.value.member,
          classification: session.classification,
          policy,
        }),
      });
      return { ok: true as const, value: surface };
    },

    async submitResolution(request: {
      principal: AuthenticatedCollaborationPrincipal;
      projectId: DurableCollaborationProject["id"];
      mergeSessionId: CollaborationMergeSessionId;
      conflictId: string;
      kind: ManualMergeResolutionKind;
      expectedProjectVersion: number;
      expectedHeadFingerprint: string;
      explicitReplacementFingerprint?: string;
      remapTargetAnchorId?: string;
      incomingOperation: CollaborationOperation;
      headSnapshot: SemanticMergeBranchSnapshot;
      baseSnapshot: SemanticMergeBranchSnapshot;
      nowUnixMs: number;
      auditEventId: CollaborationAuditEventId;
      resolutionAuditEventId: CollaborationAuditEventId;
      resolvedAuditEventId: CollaborationAuditEventId;
    }): Promise<CollaborationServerResult<SemanticMergeResolutionResult>> {
      return serialize(String(request.projectId), async () => {
        const access = await authorizeCollaborationProjectAccess({
          repository: input.repository,
          principal: request.principal,
          projectId: request.projectId,
          capability: "read",
          nowUnixMs: request.nowUnixMs,
        });
        if (!access.ok) return access;

        const session = await mergeStore.getMergeSession(
          request.projectId,
          request.mergeSessionId
        );
        if (!session || session.status !== "open") {
          return {
            ok: false,
            error: {
              code: "MERGE_SESSION_NOT_FOUND",
              retryable: false,
              message: "Merge session is not open",
            },
          };
        }
        if (
          access.value.project.version !== request.expectedProjectVersion ||
          access.value.project.headFingerprint !==
            request.expectedHeadFingerprint
        ) {
          return {
            ok: false,
            error: {
              code: "MERGE_STALE_HEAD",
              retryable: true,
              message: "Merge resolution targets a stale project head",
            },
          };
        }
        if (
          !canResolveConflict({
            member: access.value.member,
            classification: session.classification,
            policy,
          })
        ) {
          return {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              retryable: false,
              message: "Member cannot resolve this merge conflict",
            },
          };
        }

        const manualResolution = createManualMergeResolution({
          kind: request.kind,
          conflictId: request.conflictId,
          expectedProjectVersion: request.expectedProjectVersion,
          expectedHeadFingerprint: request.expectedHeadFingerprint,
          actorId: request.principal.actorId,
          accountId: String(request.principal.accountId),
          ...(request.explicitReplacementFingerprint !== undefined
            ? {
                explicitReplacementFingerprint:
                  request.explicitReplacementFingerprint,
              }
            : {}),
          ...(request.remapTargetAnchorId !== undefined
            ? { remapTargetAnchorId: request.remapTargetAnchorId }
            : {}),
        });
        revalidateManualMergeResolutionBeforeApply({
          resolution: manualResolution,
          projectVersion: access.value.project.version,
          headFingerprint: access.value.project.headFingerprint,
          conflictId: request.conflictId,
        });

        const mergePlan = planSemanticThreeWayMerge({
          requestId: `merge-request:${session.incomingOperationId}`,
          planId: `merge-plan:${session.incomingOperationId}`,
          base: request.baseSnapshot,
          head: request.headSnapshot,
          incomingOperation: request.incomingOperation,
        });
        const updatedPlan = applyManualResolutionsToPlan({
          plan: mergePlan.plan,
          request: mergePlan.request,
          resolutions: [manualResolution],
          projectVersion: access.value.project.version,
          headFingerprint: access.value.project.headFingerprint,
        });
        if (request.kind === "abortMerge") {
          const abortedSession = deepFreezeCanonical({
            ...session,
            status: "aborted" as const,
            updatedAtUnixMs: request.nowUnixMs,
            resolvedAtUnixMs: request.nowUnixMs,
            version: session.version + 1,
          });
          const committed = await mergeStore.commitMergeTransaction({
            expectedProjectVersion: access.value.project.version,
            expectedLastServerSequence:
              access.value.project.lastServerSequence,
            expectedMergeSessionVersion: session.version,
            session: abortedSession,
            conflicts: (await mergeStore.listMergeConflicts(
              request.projectId,
              request.mergeSessionId
            )).map((conflict) =>
              deepFreezeCanonical({
                ...conflict,
                resolutionState: "aborted" as const,
              })
            ),
            nextProject: access.value.project,
            auditEvents: [
              mergeSessionAbortedAudit({
                id: request.resolvedAuditEventId,
                projectId: request.projectId,
                principal: request.principal,
                mergeSessionId: request.mergeSessionId,
                nowUnixMs: request.nowUnixMs,
              }),
            ],
          });
          if (!committed.ok) return committed;
          return {
            ok: true,
            value: {
              session: committed.value.session,
              duplicate: false,
              rehearsalStaleSource: false,
              resultingRevision: access.value.project.headRevision,
              resultingFingerprint: access.value.project.headFingerprint,
            },
          };
        }

        const projected = await input.projection.evaluate({
          projectId: request.projectId,
          operation: cloneCanonicalJson(request.incomingOperation),
          actorRole: access.value.member.role,
          expectedRevision: access.value.project.headRevision,
          expectedFingerprint: access.value.project.headFingerprint,
        });
        if (!projected.ok) return projected;

        const serverSequence = access.value.project.lastServerSequence + 1;
        const record = durableOperationFrom(
          request.projectId,
          serverSequence,
          cloneCanonicalJson(request.incomingOperation),
          {
            disposition: projected.value.disposition,
            resultingRevision: projected.value.resultingRevision,
            resultingFingerprint: projected.value.resultingFingerprint,
            committedAtUnixMs: request.nowUnixMs,
          }
        );
        const nextProject = deepFreezeCanonical({
          ...access.value.project,
          headRevision: projected.value.resultingRevision,
          headFingerprint: projected.value.resultingFingerprint,
          lastServerSequence: serverSequence,
          updatedAtUnixMs: request.nowUnixMs,
          version: access.value.project.version + 1,
        });
        const resolvedSession = deepFreezeCanonical({
          ...session,
          status: "resolved" as const,
          headRevision: projected.value.resultingRevision,
          headFingerprint: projected.value.resultingFingerprint,
          updatedAtUnixMs: request.nowUnixMs,
          resolvedAtUnixMs: request.nowUnixMs,
          version: session.version + 1,
        });
        const conflicts = (await mergeStore.listMergeConflicts(
          request.projectId,
          request.mergeSessionId
        )).map((conflict) =>
          deepFreezeCanonical({
            ...conflict,
            resolutionState:
              conflict.conflictId === request.conflictId
                ? ("resolved" as const)
                : conflict.resolutionState,
          })
        );
        const committed = await mergeStore.commitMergeTransaction({
          expectedProjectVersion: access.value.project.version,
          expectedLastServerSequence: access.value.project.lastServerSequence,
          expectedMergeSessionVersion: session.version,
          session: resolvedSession,
          conflicts,
          resolution: deepFreezeCanonical({
            sessionId: request.mergeSessionId,
            projectId: request.projectId,
            conflictId: request.conflictId,
            kind: request.kind,
            resolutionFingerprint: manualResolution.resolutionFingerprint,
            resolvedByAccountId: request.principal.accountId,
            resolvedByActorId: request.principal.actorId,
            expectedProjectVersion: request.expectedProjectVersion,
            expectedHeadFingerprint: request.expectedHeadFingerprint,
            resolvedAtUnixMs: request.nowUnixMs,
          }),
          operation: record,
          nextProject,
          lineage: deepFreezeCanonical({
            projectId: request.projectId,
            operationId: String(request.incomingOperation.id),
            mergeSessionId: request.mergeSessionId,
            planFingerprint: updatedPlan.planFingerprint,
          }),
          auditEvents: [
            mergeResolutionCommittedAudit({
              id: request.resolutionAuditEventId,
              projectId: request.projectId,
              principal: request.principal,
              mergeSessionId: request.mergeSessionId,
              conflictId: request.conflictId,
              resolutionKind: request.kind,
              nowUnixMs: request.nowUnixMs,
            }),
            mergeSessionResolvedAudit({
              id: request.resolvedAuditEventId,
              projectId: request.projectId,
              principal: request.principal,
              mergeSessionId: request.mergeSessionId,
              nowUnixMs: request.nowUnixMs,
            }),
          ],
        });
        if (!committed.ok) return committed;
        try {
          projected.value.commit();
        } catch {
          return {
            ok: false,
            error: {
              code: "INTERNAL_ERROR",
              retryable: true,
              operationId: String(request.incomingOperation.id),
              message:
                "Merge resolution is durable but projection recovery is required",
            },
          };
        }
        return {
          ok: true,
          value: {
            session: committed.value.session,
            operation: committed.value.operation?.operation,
            duplicate: false,
            rehearsalStaleSource:
              projected.value.resultingRevision !==
              access.value.project.headRevision,
            resultingRevision: projected.value.resultingRevision,
            resultingFingerprint: projected.value.resultingFingerprint,
          },
        };
      });
    },
  };
}

export type ServerSemanticMergeService = ReturnType<
  typeof createServerSemanticMergeService
>;
