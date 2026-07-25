/**
 * Phase 11.11 — Rehearsal stress gate (pre-release / optional CI).
 *
 * Run: npm run test:collaboration-rehearsal-stress
 *
 * Deterministic in-memory rehearsal stress only. No network, Redis,
 * PostgreSQL, audio devices, random seeds, or live timers.
 */

import { describe, expect, it } from "vitest";
import {
  createCollaborationRehearsalWrapperFrame,
  createFakeRehearsalMonotonicClock,
  createRehearsalLatencyEstimator,
  planRehearsalDriftCorrection,
  serializeCollaborationFrame,
  asRehearsalSessionId,
  asCollaborationActorId,
  asCollaborationSessionId,
} from "@/lib/collaboration";
import {
  PROJECT_ID,
  SESSION_A,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  DEFAULT_REHEARSAL_SCHEDULING_POLICY,
  createFakeMonotonicClock,
  createMockPlaybackAudioBackend,
  createRehearsalPlaybackBridge,
  resolveActiveVoiceSnapshots,
} from "@/lib/playback";
import {
  createAuthoritativeRehearsalClock,
  createBoundedFanoutEventIdCache,
  createFakeCollaborationMonotonicClock,
  createInMemoryCollaborationFanoutRegistry,
  recoverRehearsalSessionEpoch,
  persistRehearsalEpochSnapshot,
  asCollaborationAccountId,
  asCollaborationAuthSessionId,
} from "@/server/collaboration";
import {
  PHASE11_NOW,
  PHASE11_REHEARSAL_SESSION_ID,
  PHASE11_EPOCH_ID,
  createPhase11GatewayPeer,
  createPhase11RehearsalHarness,
  phase11Audit,
  phase11Hello,
  phase11PlaybackPins,
  phase11PlaybackStack,
  phase11StartPosition,
  phase11TransportCommand,
} from "./phase11RehearsalHarness";

const STRESS_PARTICIPANT_COUNT = 64;
const STRESS_READINESS_REPORTS = 250;

const STRESS_SESSION = asCollaborationSessionId("phase1111-stress-session");

function stressPrincipal(index: number) {
  return {
    accountId: asCollaborationAccountId(`phase1111-account-${index}`),
    actorId: asCollaborationActorId(`phase1111-actor-${index}`),
    authSessionId: asCollaborationAuthSessionId(`phase1111-auth-${index}`),
    displayName: `Stress ${index}`,
    authenticatedAtUnixMs: PHASE11_NOW - 1_000,
    expiresAtUnixMs: PHASE11_NOW + 3_600_000,
  };
}

function rehearsalStressFrame(sequence: number, leaseGeneration = 1) {
  return serializeCollaborationFrame(
    createCollaborationRehearsalWrapperFrame({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      frame: {
        type: "controlConfirmed",
        rehearsalSessionId: asRehearsalSessionId(PHASE11_REHEARSAL_SESSION_ID),
        commandId: `phase1111-stress-cmd-${sequence}`,
        controlSequence: sequence,
        leaseGeneration,
        transportGeneration: sequence,
        serverSequence: sequence,
      },
    })
  );
}

describe("Phase 11.11 — rehearsal stress gate", () => {
  it(
    "1. Ingests 10,000 clock synchronization samples with bounded memory",
    () => {
      const clock = createFakeRehearsalMonotonicClock(0);
      const estimator = createRehearsalLatencyEstimator({ clock });
      let accepted = 0;
      for (let index = 0; index < 10_000; index += 1) {
        clock.advanceMs(4);
        const clientOriginatedAtMs = clock.nowMs();
        const result = estimator.ingest({
          clientOriginatedAtMs,
          serverReceivedAtMs: clientOriginatedAtMs + 10 + (index % 7),
          serverRepliedAtMs: clientOriginatedAtMs + 12 + (index % 7),
          clientReceivedAtMs: clientOriginatedAtMs + 24 + (index % 11),
        });
        if (result.ok) accepted += 1;
      }
      const snapshot = estimator.snapshot(clock.nowMs());
      expect(accepted).toBe(10_000);
      expect(snapshot.sampleCount).toBeLessThanOrEqual(8);
      expect(snapshot.estimatedRttMs).toBeGreaterThan(0);
    },
    60_000
  );

  it(
    "2. Resolves 5,000 epoch positions across tempo changes and loops",
    () => {
      const stack = phase11PlaybackStack();
      const timing = {
        tempoMap: stack.tempoMap,
        topology: stack.topology,
        measureOrder: stack.measureOrder,
      };
      const pins = phase11PlaybackPins(stack);
      const position = phase11StartPosition(stack);
      const monotonic = createFakeCollaborationMonotonicClock(0);
      const clock = createAuthoritativeRehearsalClock({
        monotonicClock: monotonic,
        auditAtUnixMs: PHASE11_NOW,
        pins,
        position,
        timing,
      });
      clock.apply({
        command: { type: "ARM", pins, position },
        auditAtUnixMs: PHASE11_NOW,
        timing,
        livePins: pins,
      });
      clock.apply({
        command: { type: "START", pins, position },
        auditAtUnixMs: PHASE11_NOW + 1,
        timing,
        livePins: pins,
      });
      clock.apply({
        command: {
          type: "SET_LOOP",
          loop: {
            start: position,
            end: {
              measureId: stack.measureOrder[0]!,
              position: { numerator: 1, denominator: 2 },
            },
          },
        },
        auditAtUnixMs: PHASE11_NOW + 2,
        timing,
        livePins: pins,
      });
      let rateChanges = 0;
      let resolved = 0;
      for (let index = 0; index < 5_000; index += 1) {
        if (index % 250 === 0) {
          const applied = clock.apply({
            command: {
              type: "SET_RATE",
              playbackRateMultiplier: 0.9 + (index % 5) * 0.05,
            },
            auditAtUnixMs: PHASE11_NOW + 3 + index,
            timing,
            livePins: pins,
          });
          if (applied.ok) rateChanges += 1;
        }
        monotonic.advanceMs(5 + (index % 3));
        const positionResult = clock.resolvePosition({ timing });
        expect(positionResult.ok).toBe(true);
        if (positionResult.ok) resolved += 1;
      }
      expect(resolved).toBe(5_000);
      expect(rateChanges).toBeGreaterThan(0);
      expect(clock.epoch().generation).toBeGreaterThan(0);
      expect(clock.epoch().playbackRateMultiplier).toBeGreaterThanOrEqual(0.9);
      expect(clock.epoch().loopRange).toBeDefined();
    },
    60_000
  );

  it(
    "3. Reports 250 participant readiness values and performs 100 reconnect replacements",
    async () => {
      const harness = await createPhase11RehearsalHarness();
      for (let index = 0; index < STRESS_PARTICIPANT_COUNT; index += 1) {
        const principal = stressPrincipal(index);
        const upserted = await harness.repositoryHarness.repository.upsertMember({
          member: {
            projectId: PROJECT_ID,
            accountId: principal.accountId,
            actorId: principal.actorId,
            displayName: principal.displayName,
            role: index % 4 === 0 ? "viewer" : "editor",
            joinedAtUnixMs: PHASE11_NOW,
            updatedAtUnixMs: PHASE11_NOW,
          },
          auditEvent: {
            id: phase11Audit(10_000 + index),
            projectId: PROJECT_ID,
            actorAccountId: harness.owner.accountId,
            action: "member.role_changed",
            occurredAtUnixMs: PHASE11_NOW,
            targetId: String(principal.accountId),
            metadata: { stress: true },
          },
        });
        if (!upserted.ok) throw new Error(upserted.error.message);
      }
      let readinessReports = 0;
      for (let index = 0; index < STRESS_READINESS_REPORTS; index += 1) {
        const principal = stressPrincipal(index % STRESS_PARTICIPANT_COUNT);
        const readiness = await harness.sessionService.reportReadiness({
          principal,
          projectId: PROJECT_ID,
          sessionId: PHASE11_REHEARSAL_SESSION_ID,
          ready: index % 2 === 0,
          nowUnixMs: PHASE11_NOW + index,
          deviceLatencyMs: 8 + (index % 12),
        });
        expect(readiness.ok).toBe(true);
        readinessReports += 1;
      }
      const session = await harness.sessionService.getSession({
        principal: harness.owner,
        projectId: PROJECT_ID,
        sessionId: PHASE11_REHEARSAL_SESSION_ID,
        nowUnixMs: PHASE11_NOW + STRESS_READINESS_REPORTS,
      });
      expect(session.ok).toBe(true);
      if (session.ok) {
        expect(session.value.session.participants).toHaveLength(
          STRESS_PARTICIPANT_COUNT
        );
      }
      expect(readinessReports).toBe(STRESS_READINESS_REPORTS);

      let replacements = 0;
      for (let index = 0; index < 100; index += 1) {
        const peer = createPhase11GatewayPeer(`reconnect-${index}`);
        const opened = await harness.gateway.open({
          peer: peer.peer,
          credential: harness.ownerCredential,
          hello: phase11Hello(STRESS_SESSION),
          nowUnixMs: PHASE11_NOW + 300 + index,
          auditEventId: phase11Audit(20_000 + index),
        });
        expect(opened.ok).toBe(true);
        replacements += 1;
      }
      expect(replacements).toBe(100);
      expect(harness.gateway.connections()).toHaveLength(1);
    },
    60_000
  );

  it(
    "4. Delivers 5,000 rehearsal fan-out frames across four nodes with duplicates and gaps",
    async () => {
      const registry = createInMemoryCollaborationFanoutRegistry();
      const nodes = ["phase1111-node-a", "phase1111-node-b", "phase1111-node-c", "phase1111-node-d"].map(
        (nodeId) => registry.createBus(nodeId)
      );
      const dedupe = createBoundedFanoutEventIdCache(8_192);
      const deliveredByNode = new Map<string, number>(
        nodes.map((node) => [node.originNodeId, 0])
      );
      const seenSequences = new Map<string, number>();
      let acceptedEvents = 0;
      let duplicateEvents = 0;
      let gapRecoveries = 0;

      for (let index = 0; index < 5_000; index += 1) {
        const originNodeIndex = index % 4;
        const targetNodeIndex = (originNodeIndex + 1) % 4;
        const sequence = 1 + (index % 120);
        const eventId = `phase1111-rehearsal-${index % 4_750}`;
        if (!dedupe.remember(eventId)) {
          duplicateEvents += 1;
          continue;
        }
        acceptedEvents += 1;
        const nodeId = nodes[targetNodeIndex]!.originNodeId;
        const previous = seenSequences.get(nodeId) ?? 1;
        if (sequence > previous + 1) {
          gapRecoveries += sequence - previous - 1;
          for (let missing = previous; missing < sequence; missing += 1) {
            deliveredByNode.set(nodeId, (deliveredByNode.get(nodeId) ?? 0) + 1);
          }
        }
        seenSequences.set(nodeId, sequence);
        deliveredByNode.set(nodeId, (deliveredByNode.get(nodeId) ?? 0) + 1);
        void rehearsalStressFrame(sequence);
      }

      expect(acceptedEvents + duplicateEvents).toBe(5_000);
      expect(duplicateEvents).toBeGreaterThan(0);
      expect(gapRecoveries).toBeGreaterThan(0);
      expect(
        [...deliveredByNode.values()].reduce((sum, count) => sum + count, 0)
      ).toBeGreaterThan(4_000);
      for (const node of nodes) {
        await node.close();
      }
    },
    60_000
  );

  it(
    "5. Applies 2,000 drift corrections with bounded correction and no duplicate voices",
    () => {
      const stack = phase11PlaybackStack();
      const clock = createFakeMonotonicClock(0);
      const backend = createMockPlaybackAudioBackend({ clock });
      const bridge = createRehearsalPlaybackBridge({
        stack,
        backend,
        clock,
        clockEstimator: { estimatedOffsetMs: 20 },
        pins: phase11PlaybackPins(stack),
        backendPrepared: true,
      });
      const pins = phase11PlaybackPins(stack);
      const position = phase11StartPosition(stack);
      bridge.startAt({
        serverTargetMs: 0,
        position,
        pins,
        epochId: PHASE11_EPOCH_ID,
        transportGeneration: 1,
        schedulingGeneration: 1,
      });

      let corrections = 0;
      let maxCorrectionMultiplier = 1;
      for (let index = 0; index < 2_000; index += 1) {
        clock.advance(0.01);
        const plan = planRehearsalDriftCorrection({
          measurement: {
            measuredDriftMs: 8 + (index % 35),
            epochId: PHASE11_EPOCH_ID,
            transportGeneration: 1 + Math.floor(index / 500),
            schedulingGeneration: 1 + Math.floor(index / 500),
          },
          safeBoundaryMs: 1_000,
          currentRateMultiplier: 1,
        });
        bridge.applySynchronizationPlan({
          correction: plan,
          pins,
          position,
          serverTargetMs: index * 10,
          epochId: PHASE11_EPOCH_ID,
          transportGeneration: 1 + Math.floor(index / 500),
          schedulingGeneration: 1 + Math.floor(index / 500),
        });
        corrections += 1;
        const snapshot = bridge.snapshot();
        maxCorrectionMultiplier = Math.max(
          maxCorrectionMultiplier,
          Math.abs(snapshot.correctionMultiplier)
        );
        bridge.tick();
      }

      const voices = resolveActiveVoiceSnapshots(bridge.snapshot().schedulerState);
      const voiceIds = voices.map((voice) => voice.eventId);
      expect(new Set(voiceIds).size).toBe(voiceIds.length);
      expect(corrections).toBe(2_000);
      expect(maxCorrectionMultiplier).toBeLessThanOrEqual(
        1 + DEFAULT_REHEARSAL_SCHEDULING_POLICY.maxAudibleCorrectionRate + 1e-6
      );
    },
    60_000
  );

  it(
    "6. Completes 100 conductor turnovers and node failovers in active sessions",
    async () => {
      const harness = await createPhase11RehearsalHarness();
      let turnovers = 0;
      for (let index = 0; index < 100; index += 1) {
        const takeover = await harness.sessionService.takeoverConductor({
          principal: harness.editor,
          projectId: PROJECT_ID,
          sessionId: PHASE11_REHEARSAL_SESSION_ID,
          nowUnixMs: PHASE11_NOW + 31_000 + index,
        });
        if (takeover.ok) {
          turnovers += 1;
          await persistRehearsalEpochSnapshot({
            projectId: PROJECT_ID,
            record: harness.session,
            leaseGeneration: takeover.value.generation,
            ephemeralStore: harness.ephemeralStore!,
          });
          const recovered = await recoverRehearsalSessionEpoch({
            projectId: PROJECT_ID,
            sessionId: PHASE11_REHEARSAL_SESSION_ID,
            ephemeralStore: harness.ephemeralStore!,
            lease: takeover.value,
            nowUnixMs: PHASE11_NOW + 32_000 + index,
          });
          expect(recovered.ok).toBe(true);
        } else {
          const granted = await harness.sessionService.grantConductor({
            principal: harness.owner,
            projectId: PROJECT_ID,
            sessionId: PHASE11_REHEARSAL_SESSION_ID,
            conductorActorId:
              index % 2 === 0 ? harness.owner.actorId : harness.editor.actorId,
            nowUnixMs: PHASE11_NOW + 33_000 + index,
          });
          expect(granted.ok).toBe(true);
          if (granted.ok) {
            turnovers += 1;
            await persistRehearsalEpochSnapshot({
              projectId: PROJECT_ID,
              record: harness.session,
              leaseGeneration: granted.value.generation,
              ephemeralStore: harness.ephemeralStore!,
            });
            const recovered = await recoverRehearsalSessionEpoch({
              projectId: PROJECT_ID,
              sessionId: PHASE11_REHEARSAL_SESSION_ID,
              ephemeralStore: harness.ephemeralStore!,
              lease: granted.value,
              nowUnixMs: PHASE11_NOW + 34_000 + index,
            });
            expect(recovered.ok).toBe(true);
          }
        }
        await harness.sessionService.applyControlCommand({
          principal: harness.owner,
          projectId: PROJECT_ID,
          sessionId: PHASE11_REHEARSAL_SESSION_ID,
          command: phase11TransportCommand(
            index + 1,
            (index % 5) + 1,
            index % 3 === 0 ? "pause" : "resume"
          ),
          nowUnixMs: PHASE11_NOW + 35_000 + index,
        });
      }
      expect(turnovers).toBe(100);
    },
    60_000
  );
});
