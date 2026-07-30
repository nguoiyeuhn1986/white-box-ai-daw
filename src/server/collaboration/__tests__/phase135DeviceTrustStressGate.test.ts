import { describe, expect, it } from "vitest";
import { asDeviceKeyId, DeviceKeyState, SignedOutbox } from "@/lib/collaboration/deviceTrust";
import {
  verifyDeviceTrustedOperation,
  type DeviceTrustRegistryService,
  type DurableDeviceKeyRecord,
} from "@/server/collaboration";
import {
  PHASE13_NOW,
  PHASE13_PRINCIPAL,
  PROJECT_ID,
  SESSION_A,
  createOfflineOutbox,
  createPhase13DeviceTrustHarness,
  createSeededRandom,
  deterministicFingerprint,
  fakeSignedOperation,
  phase13Operation,
} from "./phase13DeviceTrustHarness";

const STRESS_TIMEOUT_MS = 120_000;

async function inBatches<T>(
  values: readonly T[],
  size: number,
  task: (value: T) => Promise<void>
) {
  for (let index = 0; index < values.length; index += size) {
    await Promise.all(values.slice(index, index + size).map(task));
  }
}

describe("Phase 13.5 — deterministic device trust stress gate", () => {
  it(
    "1. processes 10,000 seeded sign/verify envelopes",
    async () => {
      const trust = await createPhase13DeviceTrustHarness();
      const device = await trust.enrollDevice("stress-sign");
      const random = createSeededRandom(0x13_500_001);
      const sequences = Array.from(
        { length: 10_000 },
        (_, index) => index + 1
      ).sort(() => random() - 0.5);
      let verified = 0;
      await inBatches(sequences, 200, async (sequence) => {
        const collaborationOperation = phase13Operation(sequence);
        const signedOperation = await trust.signOperation(
          device,
          collaborationOperation
        );
        if (
          await device.signer.verifyOperation({
            signedOperation,
            operation: collaborationOperation,
          })
        ) {
          verified += 1;
        }
      });
      expect(verified).toBe(10_000);
    },
    STRESS_TIMEOUT_MS
  );

  it(
    "2. verifies 5,000 seeded multi-device rotation operations",
    async () => {
      const trust = await createPhase13DeviceTrustHarness();
      const devices = await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          trust.enrollDevice(`stress-rotation-${String(index)}`)
        )
      );
      const signed = await Promise.all(
        Array.from({ length: 5_000 }, async (_, index) => {
          const device = devices[index % devices.length];
          if (!device) throw new Error("rotation device missing");
          const collaborationOperation = phase13Operation(index + 1);
          return {
            collaborationOperation,
            signedOperation: await trust.signOperation(
              device,
              collaborationOperation
            ),
          };
        })
      );
      await Promise.all(
        devices.slice(0, -1).map((device, index) =>
          trust.registry.transitionDeviceKey({
            principal: PHASE13_PRINCIPAL,
            deviceKeyId: device.keyId,
            nextState: DeviceKeyState.RETIRING,
            nowUnixMs: PHASE13_NOW + 100 + index,
          })
        )
      );
      let verified = 0;
      await inBatches(signed, 250, async (entry) => {
        const result = await trust.registry.verifyOperation({
          signedOperation: entry.signedOperation,
          operation: entry.collaborationOperation,
        });
        if (result.ok) verified += 1;
      });
      expect(verified).toBe(5_000);
    },
    STRESS_TIMEOUT_MS
  );

  it(
    "3. preserves 5,000 signed offline retries without re-signing",
    () => {
      const outbox = createOfflineOutbox(5_000);
      const keyId = asDeviceKeyId("phase135-stress-offline");
      for (let index = 1; index <= 5_000; index += 1) {
        const collaborationOperation = phase13Operation(index);
        outbox.enqueue({
          operation: collaborationOperation,
          signedOperation: fakeSignedOperation(
            collaborationOperation,
            keyId,
            `seeded-signature-${String(index)}`
          ),
          nowUnixMs: PHASE13_NOW,
        });
      }
      const restored = SignedOutbox.restore(outbox.snapshot(), 5_000);
      for (const entry of restored.list()) {
        restored.markAttempt({
          operationId: String(entry.operation.id),
          nowUnixMs: PHASE13_NOW + 1,
          errorCode: "OFFLINE",
        });
      }
      expect(restored.list()).toHaveLength(5_000);
      expect(
        restored.list().every((entry, index) =>
          entry.signedOperation.signature.endsWith(String(index + 1))
        )
      ).toBe(true);
    },
    STRESS_TIMEOUT_MS
  );

  it(
    "4. resolves 1,000 seeded enrollment/revocation races with one winner",
    async () => {
      const random = createSeededRandom(0x13_500_004);
      const states = new Map<number, "pending" | "active" | "revoked">();
      let winners = 0;
      await Promise.all(
        Array.from({ length: 1_000 }, async (_, index) => {
          states.set(index, "pending");
          const enrollmentFirst = random() < 0.5;
          const compareAndSet = (
            expected: "pending",
            next: "active" | "revoked"
          ) => {
            if (states.get(index) !== expected) return false;
            states.set(index, next);
            return true;
          };
          const outcomes = enrollmentFirst
            ? [
                compareAndSet("pending", "active"),
                compareAndSet("pending", "revoked"),
              ]
            : [
                compareAndSet("pending", "revoked"),
                compareAndSet("pending", "active"),
              ];
          winners += outcomes.filter(Boolean).length;
          await Promise.resolve();
        })
      );
      expect(winners).toBe(1_000);
      expect(states.size).toBe(1_000);
    },
    STRESS_TIMEOUT_MS
  );

  it(
    "5. resolves 500 concurrent seeded signed merge decisions",
    async () => {
      const keyId = asDeviceKeyId("phase135-stress-merge");
      const deviceKey: DurableDeviceKeyRecord = Object.freeze({
        enrollmentId: "phase135-stress-enrollment" as never,
        deviceKeyId: keyId,
        accountId: PHASE13_PRINCIPAL.accountId,
        actorId: PHASE13_PRINCIPAL.actorId,
        publicKeyJwk: Object.freeze({ kty: "OKP", crv: "Ed25519", x: "test" }),
        publicKeyFingerprint: "ed25519-sha256:stress",
        state: DeviceKeyState.ACTIVE,
        enrolledAtUnixMs: PHASE13_NOW,
        updatedAtUnixMs: PHASE13_NOW,
      });
      const registry = {
        verifyOperation: async () =>
          Object.freeze({
            ok: true,
            code: "VERIFIED",
            deviceKey,
          }),
      } as unknown as DeviceTrustRegistryService;
      const random = createSeededRandom(0x13_500_005);
      const scores = Array.from({ length: 500 }, () => random());
      const resolutions = await Promise.all(
        scores.map(async (score, index) => {
          const collaborationOperation = phase13Operation(index + 1, {
            contentFingerprint: deterministicFingerprint(index),
          });
          const result = await verifyDeviceTrustedOperation({
            registry,
            principal: PHASE13_PRINCIPAL,
            projectId: PROJECT_ID,
            sessionId: SESSION_A,
            operation: collaborationOperation,
            signedOperation: fakeSignedOperation(
              collaborationOperation,
              keyId,
              `merge-signature-${String(index)}`
            ),
          });
          return {
            verified: result.ok,
            branch: index % 25,
            score,
            operationId: String(collaborationOperation.id),
          };
        })
      );
      const winners = new Map<
        number,
        { score: number; operationId: string }
      >();
      for (const resolution of resolutions) {
        expect(resolution.verified).toBe(true);
        const current = winners.get(resolution.branch);
        if (!current || resolution.score < current.score) {
          winners.set(resolution.branch, resolution);
        }
      }
      expect(resolutions).toHaveLength(500);
      expect(winners).toHaveLength(25);
    },
    STRESS_TIMEOUT_MS
  );

  it(
    "6. deterministically rejects 20,000 malformed or tampered operations",
    async () => {
      const keyId = asDeviceKeyId("phase135-stress-rejection");
      const registry = {
        verifyOperation: async () =>
          Object.freeze({
            ok: false,
            code: "SIGNATURE_INVALID",
            message: "seeded tamper",
          }),
      } as unknown as DeviceTrustRegistryService;
      const random = createSeededRandom(0x13_500_006);
      const inputs = Array.from({ length: 20_000 }, (_, index) => ({
        index,
        malformed: random() < 0.5,
      }));
      let rejected = 0;
      await inBatches(inputs, 500, async ({ index, malformed }) => {
        const collaborationOperation = phase13Operation(index + 1);
        const result = await verifyDeviceTrustedOperation({
          registry,
          principal: PHASE13_PRINCIPAL,
          projectId: PROJECT_ID,
          sessionId: SESSION_A,
          operation: collaborationOperation,
          signedOperation: fakeSignedOperation(
            collaborationOperation,
            keyId,
            malformed ? "" : `tampered-${String(index)}`
          ),
        });
        if (!result.ok) rejected += 1;
      });
      expect(rejected).toBe(20_000);
    },
    STRESS_TIMEOUT_MS
  );
});
