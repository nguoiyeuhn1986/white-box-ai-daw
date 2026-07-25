/**
 * Phase 11.4 — Rehearsal conductor lease and transport control gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase114ConductorControl.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  asCollaborationActorId,
  buildCollaborationBootstrapSnapshot,
} from "@/lib/collaboration";
import { PROJECT_ID } from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import { createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import type { MeasureId } from "@/types/orchestralScore";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  createDurableCollaborationProject,
  createInMemoryCollaborationDurableRepository,
  createInMemoryRehearsalConductorLeaseStore,
  createInMemoryRehearsalSessionStore,
  createRehearsalSessionService,
  rehearsalTransportAuditIsContentFree,
  asRehearsalTransportCommandId,
  type AuthenticatedCollaborationPrincipal,
  type RehearsalTransportControlCommand,
} from "@/server/collaboration";

const NOW = 1_881_000_000_000;
const SESSION_ID = "phase114-session";
const EPOCH_ID = "phase114-epoch";
const MEASURE_ID = "measure-1" as MeasureId;

const ACCOUNT_OWNER = asCollaborationAccountId("phase114-owner-account");
const ACCOUNT_EDITOR = asCollaborationAccountId("phase114-editor-account");
const ACCOUNT_COMMENTER = asCollaborationAccountId("phase114-commenter-account");
const ACCOUNT_VIEWER = asCollaborationAccountId("phase114-viewer-account");

const ACTOR_OWNER = asCollaborationActorId("phase114-owner");
const ACTOR_EDITOR = asCollaborationActorId("phase114-editor");
const ACTOR_COMMENTER = asCollaborationActorId("phase114-commenter");
const ACTOR_VIEWER = asCollaborationActorId("phase114-viewer");

function audit(index: number) {
  return asCollaborationAuditEventId(`phase114-audit-${index}`);
}

function principal(
  accountId: typeof ACCOUNT_OWNER,
  actorId: typeof ACTOR_OWNER,
  suffix: string
): AuthenticatedCollaborationPrincipal {
  return {
    accountId,
    actorId,
    authSessionId: asCollaborationAuthSessionId(`phase114-auth-${suffix}`),
    displayName: `Phase 114 ${suffix}`,
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs: NOW + 3_600_000,
  };
}

function sessionInput(projectId = PROJECT_ID) {
  return {
    sessionId: SESSION_ID,
    epochId: EPOCH_ID,
    projectId,
    pinnedSourceRevision: 1,
    scoreFingerprint: "score-fp-abcdef12",
    playbackProjectionFingerprint: "projection-fp-abcdef12",
    tempoMapFingerprint: "tempo-fp-abcdef12",
    musicalAnchor: {
      measureId: MEASURE_ID,
      position: { numerator: 0, denominator: 1 },
    },
    updatedAtUnixMs: NOW,
  };
}

function transportCommand(
  sequence: number,
  leaseGeneration: number,
  kind: RehearsalTransportControlCommand["kind"],
  commandSuffix = String(sequence)
): RehearsalTransportControlCommand {
  const base = {
    commandId: asRehearsalTransportCommandId(`phase114-cmd-${commandSuffix}`),
    controlSequence: sequence,
    leaseGeneration,
  };
  switch (kind) {
    case "arm":
      return { ...base, kind: "arm" };
    case "start":
      return { ...base, kind: "start" };
    case "pause":
      return { ...base, kind: "pause" };
    case "resume":
      return { ...base, kind: "resume" };
    case "stop":
      return { ...base, kind: "stop" };
    case "seek":
      return {
        ...base,
        kind: "seek",
        position: {
          measureId: MEASURE_ID,
          position: { numerator: 1, denominator: 2 },
        },
      };
    case "setLoop":
      return {
        ...base,
        kind: "setLoop",
        loopRange: {
          start: {
            measureId: MEASURE_ID,
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            measureId: MEASURE_ID,
            position: { numerator: 1, denominator: 1 },
          },
        },
      };
    case "clearLoop":
      return { ...base, kind: "clearLoop" };
    case "setCountIn":
      return { ...base, kind: "setCountIn", countInMeasures: 2 };
    case "setRate":
      return { ...base, kind: "setRate", playbackRateMultiplier: 1.25 };
    case "endSession":
      return { ...base, kind: "endSession" };
    default:
      return { ...base, kind: "arm" };
  }
}

async function fixture(input: {
  allowEditorRequest?: boolean;
  sessionTtlMs?: number;
} = {}) {
  const repositoryHarness = createInMemoryCollaborationDurableRepository();
  const owner = principal(ACCOUNT_OWNER, ACTOR_OWNER, "owner");
  const editor = principal(ACCOUNT_EDITOR, ACTOR_EDITOR, "editor");
  const commenter = principal(ACCOUNT_COMMENTER, ACTOR_COMMENTER, "commenter");
  const viewer = principal(ACCOUNT_VIEWER, ACTOR_VIEWER, "viewer");
  const fingerprint = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: createEmptyCommandBusHistoryState(),
  }).sourceFingerprint;
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 11.4",
    initialFingerprint: fingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
  });
  if (!created.ok) throw new Error(created.error.message);

  for (const [member, role, index] of [
    [editor, "editor", 2],
    [commenter, "commenter", 3],
    [viewer, "viewer", 4],
  ] as const) {
    const upserted = await repositoryHarness.repository.upsertMember({
      member: {
        projectId: PROJECT_ID,
        accountId: member.accountId,
        actorId: member.actorId,
        displayName: member.displayName,
        role,
        joinedAtUnixMs: NOW,
        updatedAtUnixMs: NOW,
      },
      auditEvent: {
        id: audit(index),
        projectId: PROJECT_ID,
        actorAccountId: owner.accountId,
        action: "member.role_changed",
        occurredAtUnixMs: NOW,
        targetId: String(member.accountId),
        metadata: { role },
      },
    });
    if (!upserted.ok) throw new Error(upserted.error.message);
  }

  const sessionStore = createInMemoryRehearsalSessionStore();
  const leaseStore = createInMemoryRehearsalConductorLeaseStore();
  const service = createRehearsalSessionService({
    repository: repositoryHarness.repository,
    sessionStore,
    leaseStore,
    leasePolicy: {
      allowEditorRequest: input.allowEditorRequest ?? true,
      ttlMs: 30_000,
    },
    sessionTtlMs: input.sessionTtlMs,
  });

  const session = await service.createSession({
    principal: owner,
    session: sessionInput(),
    nowUnixMs: NOW,
  });
  if (!session.ok) throw new Error(session.error.message);

  return {
    repositoryHarness,
    sessionStore,
    leaseStore,
    service,
    owner,
    editor,
    commenter,
    viewer,
    session: session.value,
  };
}

describe("Phase 11.4 — rehearsal conductor lease and transport control", () => {
  it("1. Allows only one active conductor lease per project", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    const blocked = await fx.service.requestConductor({
      principal: fx.editor,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW + 1,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error.code).toBe("LEASE_HELD");
  });

  it("2. Lets project owners grant conductor control", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_EDITOR,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    if (granted.ok) {
      expect(granted.value.conductorActorId).toBe(ACTOR_EDITOR);
      expect(granted.value.generation).toBe(1);
    }
  });

  it("3. Lets project owners revoke conductor control", async () => {
    const fx = await fixture();
    await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_EDITOR,
      nowUnixMs: NOW,
    });
    const revoked = await fx.service.revokeConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW + 1,
    });
    expect(revoked.ok).toBe(true);
    const lease = await fx.leaseStore.get(PROJECT_ID);
    expect(lease).toBeUndefined();
  });

  it("4. Lets editors request conductor when policy allows", async () => {
    const fx = await fixture({ allowEditorRequest: true });
    const requested = await fx.service.requestConductor({
      principal: fx.editor,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW,
    });
    expect(requested.ok).toBe(true);
    if (requested.ok) {
      expect(requested.value.conductorActorId).toBe(ACTOR_EDITOR);
    }
  });

  it("5. Rejects editor conductor requests when policy disallows", async () => {
    const fx = await fixture({ allowEditorRequest: false });
    const requested = await fx.service.requestConductor({
      principal: fx.editor,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW,
    });
    expect(requested.ok).toBe(false);
    if (!requested.ok) expect(requested.error.code).toBe("PERMISSION_DENIED");
  });

  it("6. Rejects transport control from commenters", async () => {
    const fx = await fixture();
    await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_COMMENTER,
      nowUnixMs: NOW,
    });
    const result = await fx.service.applyControlCommand({
      principal: fx.commenter,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(1, 1, "arm"),
      nowUnixMs: NOW + 1,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("PERMISSION_DENIED");
  });

  it("7. Lets viewers report readiness but not control transport", async () => {
    const fx = await fixture();
    const readiness = await fx.service.reportReadiness({
      principal: fx.viewer,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      ready: true,
      nowUnixMs: NOW,
      deviceLatencyMs: 12,
    });
    expect(readiness.ok).toBe(true);
    const control = await fx.service.applyControlCommand({
      principal: fx.viewer,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(1, 1, "arm"),
      nowUnixMs: NOW + 1,
    });
    expect(control.ok).toBe(false);
    if (!control.ok) expect(control.error.code).toBe("PERMISSION_DENIED");
  });

  it("8. Renews conductor lease with compare-and-swap generation", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;
    const renewed = await fx.service.heartbeatConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      expectedGeneration: granted.value.generation,
      nowUnixMs: NOW + 5_000,
    });
    expect(renewed.ok).toBe(true);
    if (renewed.ok) {
      expect(renewed.value.generation).toBe(granted.value.generation);
      expect(renewed.value.expiresAtUnixMs).toBeGreaterThan(
        granted.value.expiresAtUnixMs
      );
    }
  });

  it("9. Rejects lease renewal with stale generation", async () => {
    const fx = await fixture();
    await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    const renewed = await fx.service.heartbeatConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      expectedGeneration: 99,
      nowUnixMs: NOW + 1,
    });
    expect(renewed.ok).toBe(false);
    if (!renewed.ok) expect(renewed.error.code).toBe("SEQUENCE_CONFLICT");
  });

  it("10. Allows safe takeover after lease expiry", async () => {
    const fx = await fixture();
    await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    const takeover = await fx.service.takeoverConductor({
      principal: fx.editor,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW + 31_000,
    });
    expect(takeover.ok).toBe(true);
    if (takeover.ok) {
      expect(takeover.value.conductorActorId).toBe(ACTOR_EDITOR);
      expect(takeover.value.generation).toBe(2);
    }
  });

  it("11. Rejects old conductor commands after takeover", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;
    const takeover = await fx.service.takeoverConductor({
      principal: fx.editor,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW + 31_000,
    });
    expect(takeover.ok).toBe(true);
    const stale = await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(1, granted.value.generation, "arm"),
      nowUnixMs: NOW + 32_000,
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.error.code).toBe("PERMISSION_DENIED");
    }
  });

  it("12. Assigns monotonically increasing control sequences", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;
    const first = await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(1, granted.value.generation, "arm"),
      nowUnixMs: NOW + 1,
    });
    const second = await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(2, granted.value.generation, "start"),
      nowUnixMs: NOW + 2,
    });
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.value.session.serverCommandSequence).toBe(1);
      expect(second.value.session.serverCommandSequence).toBe(2);
      expect(second.value.session.transportState).toBe("playing");
    }
  });

  it("13. Returns exact transport command retries idempotently", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;
    const command = transportCommand(1, granted.value.generation, "pause");
    const first = await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command,
      nowUnixMs: NOW + 1,
    });
    const retry = await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command,
      nowUnixMs: NOW + 2,
    });
    expect(first.ok && retry.ok).toBe(true);
    if (first.ok && retry.ok) {
      expect(retry.value.duplicate).toBe(true);
      expect(retry.value.session.transportState).toBe("paused");
      expect(retry.value.session.serverCommandSequence).toBe(1);
    }
  });

  it("14. Rejects divergent reuse of a command id", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;
    await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(1, granted.value.generation, "arm"),
      nowUnixMs: NOW + 1,
    });
    const fork = await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(2, granted.value.generation, "stop", "1"),
      nowUnixMs: NOW + 2,
    });
    expect(fork.ok).toBe(false);
    if (!fork.ok) expect(fork.error.code).toBe("OPERATION_FORK");
  });

  it("15. Expires live rehearsal sessions by TTL without durable persistence", async () => {
    const fx = await fixture({ sessionTtlMs: 1_000 });
    const before = await fx.service.getSession({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW + 500,
    });
    expect(before.ok).toBe(true);
    const after = await fx.service.getSession({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      nowUnixMs: NOW + 2_000,
    });
    expect(after.ok).toBe(false);
    expect(fx.repositoryHarness.snapshot().projects).toHaveLength(1);
    expect(JSON.stringify(fx.repositoryHarness.snapshot())).not.toContain(
      SESSION_ID
    );
  });

  it("16. Emits content-free rehearsal transport audit metadata", async () => {
    const fx = await fixture();
    const granted = await fx.service.grantConductor({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      conductorActorId: ACTOR_OWNER,
      nowUnixMs: NOW,
    });
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;
    const result = await fx.service.applyControlCommand({
      principal: fx.owner,
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      command: transportCommand(1, granted.value.generation, "setRate"),
      nowUnixMs: NOW + 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rehearsalTransportAuditIsContentFree(result.value.audit)).toBe(true);
    expect(result.value.audit.action).toBe("rehearsal.transport.setRate");
    expect("scoreFingerprint" in result.value.audit).toBe(false);
    expect("musicalAnchor" in result.value.audit).toBe(false);
  });
});
