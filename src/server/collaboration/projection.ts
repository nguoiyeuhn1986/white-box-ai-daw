/**
 * Phase 9.5 — Authoritative headless command-bus projection.
 *
 * Evaluation uses an isolated history adapter and does not mutate the
 * authoritative state. The candidate is installed only after the durable
 * repository commit succeeds.
 */

import {
  applyCollaborationEditOperation,
  buildCollaborationBootstrapSnapshot,
  cloneCanonicalJson,
  deepFreezeCanonical,
  type CollaborationOperation,
  type CollaborationProjectId,
  type CollaborationRole,
  type CollaborationBootstrapSnapshot,
} from "@/lib/collaboration";
import {
  createInMemoryEditHistoryAdapter,
  type CommandBusHistoryState,
  type EditCommandContext,
  type EditCommandRegistry,
} from "@/lib/editing/commandBus";
import type {
  CollaborationServerError,
  CollaborationServerErrorCode,
  CollaborationServerResult,
  DurableOperationDisposition,
} from "./types";

export type AuthoritativeProjectionHead = Readonly<{
  revision: number;
  fingerprint: string;
}>;

export type AuthoritativeProjectionCandidate = Readonly<{
  disposition: DurableOperationDisposition;
  resultingRevision: number;
  resultingFingerprint: string;
  commit(): void;
}>;

export interface AuthoritativeCollaborationProjection {
  head(
    projectId: CollaborationProjectId
  ): Promise<AuthoritativeProjectionHead | undefined>;
  snapshot(
    projectId: CollaborationProjectId
  ): Promise<CollaborationBootstrapSnapshot | undefined>;
  evaluate(input: {
    projectId: CollaborationProjectId;
    operation: CollaborationOperation;
    actorRole: CollaborationRole;
    expectedRevision: number;
    expectedFingerprint: string;
  }): Promise<CollaborationServerResult<AuthoritativeProjectionCandidate>>;
}

export type HeadlessProjectionProject = Readonly<{
  projectId: CollaborationProjectId;
  state: CommandBusHistoryState;
}>;

function projectionError(
  code: CollaborationServerErrorCode,
  message: string,
  retryable = false,
  operationId?: string
): CollaborationServerError {
  return {
    code,
    message,
    retryable,
    ...(operationId ? { operationId } : {}),
  };
}

/**
 * Production hosts supply the complete command registry. The adapter keeps no
 * renderer/store reference and computes the durable head from canonical
 * collaboration snapshots only.
 */
export function createHeadlessCommandBusCollaborationProjection(input: {
  projects: readonly HeadlessProjectionProject[];
  registry: EditCommandRegistry<CommandBusHistoryState>;
  contextFor(input: {
    projectId: CollaborationProjectId;
    state: CommandBusHistoryState;
  }): EditCommandContext;
}): AuthoritativeCollaborationProjection & {
  state(projectId: CollaborationProjectId): CommandBusHistoryState | undefined;
} {
  const states = new Map<string, CommandBusHistoryState>(
    input.projects.map((project) => [
      String(project.projectId),
      cloneCanonicalJson(project.state),
    ])
  );

  const headFor = (
    projectId: CollaborationProjectId,
    state: CommandBusHistoryState
  ) => {
    const snapshot = buildCollaborationBootstrapSnapshot({ projectId, state });
    return {
      revision: snapshot.sourceRevision,
      fingerprint: snapshot.sourceFingerprint,
    };
  };

  return {
    async head(projectId) {
      const state = states.get(String(projectId));
      return state ? deepFreezeCanonical(headFor(projectId, state)) : undefined;
    },

    async snapshot(projectId) {
      const state = states.get(String(projectId));
      return state
        ? buildCollaborationBootstrapSnapshot({ projectId, state })
        : undefined;
    },

    async evaluate(request) {
      const current = states.get(String(request.projectId));
      if (!current) {
        return {
          ok: false,
          error: projectionError(
            "PROJECT_NOT_FOUND",
            "Authoritative score projection was not found"
          ),
        };
      }
      const currentHead = headFor(request.projectId, current);
      if (
        currentHead.revision !== request.expectedRevision ||
        currentHead.fingerprint !== request.expectedFingerprint
      ) {
        return {
          ok: false,
          error: projectionError(
            "SEQUENCE_CONFLICT",
            "Repository and authoritative score projection heads diverged",
            true,
            String(request.operation.id)
          ),
        };
      }
      const execution = applyCollaborationEditOperation({
        expectedProjectId: request.projectId,
        operation: request.operation,
        actorRole: request.actorRole,
        currentState: current,
        context: input.contextFor({
          projectId: request.projectId,
          state: current,
        }),
        registry: input.registry,
        historyAdapter: createInMemoryEditHistoryAdapter(),
      });
      if (execution.status === "rejected") {
        return {
          ok: false,
          error: projectionError(
            "OPERATION_INVALID",
            execution.diagnostics
              .map((diagnostic) => diagnostic.message ?? diagnostic.code)
              .join("; "),
            false,
            String(request.operation.id)
          ),
        };
      }
      const nextState = cloneCanonicalJson(execution.state);
      const nextHead = headFor(request.projectId, nextState);
      let committed = false;
      return {
        ok: true,
        value: {
          disposition: execution.status === "applied" ? "applied" : "noop",
          resultingRevision: nextHead.revision,
          resultingFingerprint: nextHead.fingerprint,
          commit() {
            if (committed) return;
            const latest = states.get(String(request.projectId));
            if (!latest) {
              throw new Error("Authoritative projection disappeared");
            }
            const latestHead = headFor(request.projectId, latest);
            if (
              latestHead.revision !== currentHead.revision ||
              latestHead.fingerprint !== currentHead.fingerprint
            ) {
              throw new Error(
                "Authoritative projection changed before durable commit"
              );
            }
            states.set(String(request.projectId), nextState);
            committed = true;
          },
        },
      };
    },

    state(projectId) {
      const state = states.get(String(projectId));
      return state ? cloneCanonicalJson(state) : undefined;
    },
  };
}
