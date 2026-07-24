/**
 * Phase 9.11 — Optional pre-release collaboration provider stress gate.
 */

import { describe, expect, it } from "vitest";
import {
  createCollaborationOperation,
  asCollaborationCheckpointId,
  asCollaborationSessionId,
  createCollaborationCommentState,
  createDurableCollaborationOutboxRecord,
  createInMemoryCollaborationDurableOutbox,
} from "@/lib/collaboration";
import {
  HISTORY_COMMAND_VERSION,
  HISTORY_NOOP_TYPE,
  asEditCommandId,
  asEditTransactionId,
  createEditCommandEnvelope,
  createEditTransaction,
} from "@/lib/editing/commandBus";
import {
  buildCollaborationRecoveryPlan,
  createCollaborationFixedWindowRateLimiter,
  createDurableCollaborationCheckpoint,
  type CollaborationServerPolicy,
} from "@/server/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  SESSION_A,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  PHASE9_NOW,
  createPhase9GatewayPeer,
  createPhase9ServerHarness,
  phase9Audit,
} from "./phase9ServerHarness";

const STRESS_POLICY: CollaborationServerPolicy = {
  maxProjectNameLength: 160,
  maxMembersPerProject: 200,
  maxPendingInvitesPerProject: 100,
  inviteTtlMs: 7 * 24 * 60 * 60 * 1_000,
  maxReplayOperations: 20_000,
  maxConnectionsPerAccount: 100,
  maxConnectionsPerProject: 200,
  maxOperationsPerWindow: 20_000,
  operationRateWindowMs: 60_000,
  maxFrameBytes: 1024 * 1024,
};

function noopOperation(sequence: number) {
  return createCollaborationOperation({
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    actorId: ACTOR_A,
    clientSequence: sequence,
    baseRevision: 0,
    lamport: sequence,
    vectorClock: { [String(ACTOR_A)]: sequence },
    kind: "edit",
    scope: {
      kind: "note",
      entityIds: [`stress-note-${String(sequence)}`],
      measureIds: [`stress-measure-${String(Math.ceil(sequence / 4))}`],
      mutation: "update",
    },
    transaction: createEditTransaction({
      id: asEditTransactionId(`stress-noop-tx-${String(sequence)}`),
      commands: [
        createEditCommandEnvelope({
          id: asEditCommandId(`stress-noop-cmd-${String(sequence)}`),
          type: HISTORY_NOOP_TYPE,
          version: HISTORY_COMMAND_VERSION,
          source: "currentPart",
          payload: {},
        }),
      ],
    }),
    createdAtUnixMs: PHASE9_NOW + sequence,
  });
}

describe("Phase 9.11 — collaboration provider stress", () => {
  it(
    "1. sequences 1,000 canonical operations without a gap",
    async () => {
      const harness = await createPhase9ServerHarness({
        policy: STRESS_POLICY,
      });
      for (let index = 1; index <= 1_000; index += 1) {
        const sequenced = await harness.sequencer.sequence({
          principal: harness.owner,
          operation: noopOperation(index),
          nowUnixMs: PHASE9_NOW + index,
          auditEventId: phase9Audit(10_000 + index),
        });
        expect(sequenced.ok).toBe(true);
      }
      const records = harness.repositoryHarness.snapshot().operations;
      expect(records).toHaveLength(1_000);
      expect(records[0]?.serverSequence).toBe(1);
      expect(records.at(-1)?.serverSequence).toBe(1_000);
      expect(
        records.every(
          (record, index) => record.serverSequence === index + 1
        )
      ).toBe(true);
    },
    30_000
  );

  it(
    "2. serializes 250 concurrent submissions through one project head",
    async () => {
      const harness = await createPhase9ServerHarness({
        policy: STRESS_POLICY,
      });
      const results = await Promise.all(
        Array.from({ length: 250 }, (_, offset) => {
          const sequence = offset + 1;
          return harness.sequencer.sequence({
            principal: harness.owner,
            operation: noopOperation(sequence),
            nowUnixMs: PHASE9_NOW + sequence,
            auditEventId: phase9Audit(20_000 + sequence),
          });
        })
      );
      expect(results.every((result) => result.ok)).toBe(true);
      expect(
        harness.repositoryHarness.snapshot().operations.map(
          (record) => record.serverSequence
        )
      ).toEqual(Array.from({ length: 250 }, (_, index) => index + 1));
    },
    20_000
  );

  it("3. maintains 50 authenticated realtime sessions", async () => {
    const harness = await createPhase9ServerHarness({
      policy: STRESS_POLICY,
    });
    for (let index = 0; index < 50; index += 1) {
      const opened = await harness.gateway.open({
        peer: createPhase9GatewayPeer(`stress-peer-${String(index)}`).peer,
        credential: { scheme: "bearer", value: "phase9-token-a" },
        hello: {
          ...harness.helloA,
          sessionId: asCollaborationSessionId(
            `phase9-stress-session-${String(index)}`
          ),
        },
        nowUnixMs: PHASE9_NOW,
        auditEventId: phase9Audit(30_000 + index),
      });
      expect(opened.ok).toBe(true);
    }
    expect(harness.gateway.connections()).toHaveLength(50);
  });

  it(
    "4. recovers a checkpoint plus 100 later operations",
    async () => {
      const harness = await createPhase9ServerHarness({
        policy: STRESS_POLICY,
      });
      for (let index = 1; index <= 500; index += 1) {
        await harness.sequencer.sequence({
          principal: harness.owner,
          operation: noopOperation(index),
          nowUnixMs: PHASE9_NOW + index,
          auditEventId: phase9Audit(40_000 + index),
        });
      }
      const checkpoint = await createDurableCollaborationCheckpoint({
        repository: harness.repositoryHarness.repository,
        projection: harness.projection,
        principal: harness.owner,
        projectId: PROJECT_ID,
        checkpointId: asCollaborationCheckpointId(
          "phase9-stress-checkpoint"
        ),
        comments: createCollaborationCommentState(),
        nowUnixMs: PHASE9_NOW + 501,
        auditEventId: phase9Audit(40_501),
      });
      expect(checkpoint.ok).toBe(true);
      for (let index = 501; index <= 600; index += 1) {
        await harness.sequencer.sequence({
          principal: harness.owner,
          operation: noopOperation(index),
          nowUnixMs: PHASE9_NOW + index,
          auditEventId: phase9Audit(40_000 + index),
        });
      }
      const recovery = await buildCollaborationRecoveryPlan({
        repository: harness.repositoryHarness.repository,
        principal: harness.owner,
        projectId: PROJECT_ID,
        afterServerSequence: 0,
        nowUnixMs: PHASE9_NOW + 601,
        policy: STRESS_POLICY,
      });
      expect(recovery.ok).toBe(true);
      if (recovery.ok) {
        expect(recovery.value.checkpoint?.serverSequence).toBe(500);
        expect(recovery.value.operations).toHaveLength(100);
        expect(recovery.value.operations.at(-1)?.serverSequence).toBe(600);
      }
    },
    30_000
  );

  it("5. persists and clears 5,000 credential-free outbox records", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox(6_000);
    for (let index = 1; index <= 5_000; index += 1) {
      await outbox.put(
        createDurableCollaborationOutboxRecord({
          operation: noopOperation(index),
          enqueuedAtUnixMs: PHASE9_NOW + index,
        })
      );
    }
    expect(
      await outbox.list({ projectId: PROJECT_ID, actorId: ACTOR_A })
    ).toHaveLength(5_000);
    expect(await outbox.clearActor(ACTOR_A)).toBe(5_000);
  });

  it("6. applies 20,000 rate-limit decisions with a strict bound", () => {
    const limiter = createCollaborationFixedWindowRateLimiter();
    let accepted = 0;
    for (let index = 0; index < 20_000; index += 1) {
      if (
        limiter.consume({
          key: "stress-key",
          nowUnixMs: PHASE9_NOW + index,
          limit: 10_000,
          windowMs: 60_000,
        }).allowed
      ) {
        accepted += 1;
      }
    }
    expect(accepted).toBe(10_000);
  });
});
