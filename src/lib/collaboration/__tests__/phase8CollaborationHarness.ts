import {
  HISTORY_APPLY_TYPE,
  HISTORY_COMMAND_VERSION,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  registerHistoryTestHandlers,
  type CommandBusHistoryState,
  type EditTransaction,
} from "@/lib/editing/commandBus";
import {
  asCollaborationActorId,
  asCollaborationProjectId,
  asCollaborationSessionId,
  createCollaborationClock,
  createCollaborationOperation,
  createCollaborationSession,
  tickCollaborationClock,
  type CollaborationActorId,
  type CollaborationOperation,
  type CollaborationParticipant,
  type CollaborationScope,
  type CollaborationSessionState,
  type CollaborationVectorClock,
} from "@/lib/collaboration";

export const PROJECT_ID = asCollaborationProjectId("project-phase8");
export const SESSION_A = asCollaborationSessionId("session-a");
export const SESSION_B = asCollaborationSessionId("session-b");
export const ACTOR_A = asCollaborationActorId("actor-a");
export const ACTOR_B = asCollaborationActorId("actor-b");
export const ACTOR_C = asCollaborationActorId("actor-c");

export function participant(
  actorId: CollaborationActorId,
  role: CollaborationParticipant["role"] = "editor"
): CollaborationParticipant {
  return {
    actorId,
    role,
    displayName: `User ${String(actorId).slice(-1).toUpperCase()}`,
    color: actorId === ACTOR_A ? "#3366ff" : "#ff6633",
  };
}
export const NOTE_SCOPE_A: CollaborationScope = {
  kind: "note",
  entityIds: ["note-a"],
  measureIds: ["measure-1"],
  mutation: "update",
};

export const NOTE_SCOPE_B: CollaborationScope = {
  kind: "note",
  entityIds: ["note-b"],
  measureIds: ["measure-2"],
  mutation: "update",
};

export function editTransaction(
  suffix = "1",
  expectedRevision?: number
): EditTransaction {
  return createEditTransaction({
    id: asEditTransactionId(`tx-${suffix}`),
    commands: [
      createEditCommandEnvelope({
        id: asEditCommandId(`cmd-${suffix}`),
        type: HISTORY_APPLY_TYPE,
        version: HISTORY_COMMAND_VERSION,
        source: "currentPart",
        payload: { noteId: `note-${suffix}`, label: `remote-${suffix}` },
        ...(expectedRevision !== undefined
          ? { expectedRevision: asEditRevision(expectedRevision) }
          : {}),
      }),
    ],
    ...(expectedRevision !== undefined
      ? { expectedRevision: asEditRevision(expectedRevision) }
      : {}),
    label: `edit-${suffix}`,
  });
}

export function operation(input: {
  actorId?: CollaborationActorId;
  sessionId?: typeof SESSION_A | typeof SESSION_B;
  sequence?: number;
  vectorClock?: CollaborationVectorClock;
  lamport?: number;
  baseRevision?: number;
  scope?: CollaborationScope;
  transaction?: EditTransaction;
  createdAtUnixMs?: number;
} = {}): CollaborationOperation {
  const actorId = input.actorId ?? ACTOR_A;
  const sequence = input.sequence ?? 1;
  return createCollaborationOperation({
    projectId: PROJECT_ID,
    sessionId:
      input.sessionId ?? (actorId === ACTOR_A ? SESSION_A : SESSION_B),
    actorId,
    clientSequence: sequence,
    baseRevision: input.baseRevision ?? 0,
    lamport: input.lamport ?? sequence,
    vectorClock: input.vectorClock ?? { [String(actorId)]: sequence },
    kind: "edit",
    scope: input.scope ?? NOTE_SCOPE_A,
    transaction: input.transaction ?? editTransaction(`${String(actorId)}-${sequence}`),
    createdAtUnixMs: input.createdAtUnixMs ?? 1_700_000_000_000 + sequence,
  });
}

export function session(
  localActorId: CollaborationActorId = ACTOR_A,
  role: CollaborationParticipant["role"] = "editor"
): CollaborationSessionState {
  const local = participant(localActorId, role);
  return createCollaborationSession({
    projectId: PROJECT_ID,
    sessionId: localActorId === ACTOR_A ? SESSION_A : SESSION_B,
    localParticipant: local,
    participants: [
      local,
      participant(
        localActorId === ACTOR_A ? ACTOR_B : ACTOR_A,
        "editor"
      ),
      participant(ACTOR_C, "commenter"),
    ],
  });
}

export function clockedOperations(count: number): CollaborationOperation[] {
  let clock = createCollaborationClock(ACTOR_A);
  const operations: CollaborationOperation[] = [];
  for (let index = 1; index <= count; index += 1) {
    clock = tickCollaborationClock(clock);
    operations.push(
      operation({
        sequence: index,
        lamport: clock.lamport,
        vectorClock: clock.vector,
        scope: {
          kind: "note",
          entityIds: [`note-${index}`],
          measureIds: [`measure-${Math.ceil(index / 4)}`],
          mutation: "update",
        },
        transaction: editTransaction(`stress-${index}`),
      })
    );
  }
  return operations;
}

export function commandBridgeFixture() {
  const state = createEmptyCommandBusHistoryState(asEditRevision(0));
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerHistoryTestHandlers(registry);
  const historyAdapter = createInMemoryEditHistoryAdapter();
  const context = createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(0),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "phase8" }),
  });
  return { state, registry, historyAdapter, context };
}
