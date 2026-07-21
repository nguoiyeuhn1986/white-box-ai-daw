/**
 * Phase 6.7 — Native VST3 plugin host boundary gate.
 *
 * Run: npx vitest run src/lib/pluginHost/__tests__/phase67Vst3PluginHostBoundary.test.ts
 */

import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  PLUGIN_HOST_PROTOCOL_VERSION,
  asPluginHostRequestId,
  asPluginHostSessionId,
  assertPluginScanAllowed,
  containsShellCommandString,
  createInProcessPluginHostTransport,
  createMockPluginHostService,
  createPluginHostService,
  createVst3PlaybackBackendBridge,
  derivedAudioPluginDescriptorId,
  deserializePluginHostRequestEnvelope,
  descriptorIdIgnoresPath,
  isAllowedScanRoot,
  isScoreEmbeddedPath,
  isValidPluginInstanceTransition,
  MAX_PLUGIN_SCHEDULED_EVENTS,
  MAX_PLUGIN_HOST_RESTART_ATTEMPTS,
  MOCK_CRASHING_VST3_DESCRIPTOR_ID,
  MOCK_VST3_SAMPLER,
  MOCK_VST3_SYNTH,
  pluginLatencySamplesToBackendLatency,
  resetMockPluginHostCounters,
  resetPluginHostServiceCounters,
  serializePluginHostRequestEnvelope,
  transitionPluginInstancePhase,
  validatePluginHostRequestEnvelope,
} from "@/lib/pluginHost";
import { createFakeMonotonicClock } from "@/lib/playback/clock";
import type { ScheduledPlaybackCommand } from "@/lib/playback/playbackBackendTypes";

const MODULE_ROOT = join(process.cwd(), "src/lib/pluginHost");
const HOST_FILES = [
  "identity.ts",
  "diagnostics.ts",
  "policy.ts",
  "types.ts",
  "descriptorId.ts",
  "protocol.ts",
  "protocolSerialization.ts",
  "validateHostMessage.ts",
  "instanceLifecycle.ts",
  "scanCache.ts",
  "quarantine.ts",
  "hostRuntimeState.ts",
  "crashIsolation.ts",
  "pluginLatency.ts",
  "builtinMockPlugins.ts",
  "transport.ts",
  "mockPluginHost.ts",
  "pluginHostService.ts",
  "vst3PlaybackBackendBridge.ts",
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readHostSources(): string {
  return HOST_FILES.map((f) =>
    stripComments(readFileSync(join(MODULE_ROOT, f), "utf8"))
  ).join("\n");
}

async function createSynthInstance(
  service: ReturnType<typeof createMockPluginHostService>
) {
  const created = await service.send({
    kind: "createPluginInstance",
    descriptorId: MOCK_VST3_SYNTH.id,
    sampleRate: 48000,
    maxBlockSize: 512,
  });
  if (created.response.response.kind !== "pluginInstanceCreated") {
    throw new Error("expected instance created");
  }
  return created.response.response.instanceId;
}

describe("Phase 6.7 — Native VST3 plugin host boundary", () => {
  beforeEach(() => {
    resetMockPluginHostCounters();
    resetPluginHostServiceCounters();
  });

  it("1. protocol serialization round-trip", async () => {
    const service = createMockPluginHostService();
    const envelope = Object.freeze({
      protocolVersion: PLUGIN_HOST_PROTOCOL_VERSION,
      requestId: asPluginHostRequestId("req-serialize"),
      hostSessionId: service.sessionId,
      timeoutPolicy: Object.freeze({ timeoutMs: 5000, abortOnTimeout: true }),
      request: Object.freeze({ kind: "scanPlugins" as const }),
    });
    const json = serializePluginHostRequestEnvelope(envelope);
    const parsed = deserializePluginHostRequestEnvelope(json);
    expect(parsed.ok).toBe(true);
  });

  it("2. protocol-version rejection", async () => {
    const service = createMockPluginHostService();
    const response = await service.transport.send(
      Object.freeze({
        protocolVersion: 999,
        requestId: asPluginHostRequestId("req-bad"),
        hostSessionId: service.sessionId,
        timeoutPolicy: Object.freeze({ timeoutMs: 5000, abortOnTimeout: true }),
        request: Object.freeze({ kind: "scanPlugins" as const }),
      })
    );
    expect(response.response.kind).toBe("pluginHostError");
    const validated = validatePluginHostRequestEnvelope({
      protocolVersion: 999,
      requestId: "x",
      hostSessionId: "y",
      timeoutPolicy: { timeoutMs: 1, abortOnTimeout: true },
      request: { kind: "scanPlugins" },
    });
    expect(validated.ok).toBe(false);
    if (!validated.ok) {
      expect(
        validated.diagnostics.some(
          (d) => d.code === PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PROTOCOL_MISMATCH
        )
      ).toBe(true);
    }
  });

  it("3. mock plugin scan", async () => {
    const service = createMockPluginHostService();
    const result = await service.send({ kind: "scanPlugins" });
    expect(result.response.response.kind).toBe("pluginScanResult");
  });

  it("4. stable plugin identity", () => {
    const id = derivedAudioPluginDescriptorId({
      format: "vst3",
      vendor: "Vendor",
      name: "Plugin",
      classId: "AAAA-BBBB",
    });
    expect(String(id)).toBe("vst3:vendor:plugin:aaaa-bbbb");
  });

  it("5. plugin path not used as identity", () => {
    const id = descriptorIdIgnoresPath({
      vendor: "V",
      name: "P",
      classId: "C",
    });
    expect(String(id)).not.toMatch(/\.vst3|\\\\|\//);
  });

  it("6. create instance", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    expect(service.mock.getState().instances[String(id)]?.phase).toBe("ready");
  });

  it("7. destroy instance", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    await service.send({ kind: "destroyPluginInstance", instanceId: id });
    expect(service.mock.getState().instances[String(id)]?.phase).toBe("destroyed");
  });

  it("8. load preset", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    const loaded = await service.send({
      kind: "loadPluginPreset",
      instanceId: id,
      preset: { kind: "builtin", reference: "default" },
    });
    expect(loaded.response.response.kind).toBe("pluginPresetLoaded");
  });

  it("9. query latency", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    const result = await service.send({
      kind: "queryPluginLatency",
      instanceId: id,
    });
    expect(result.response.response.kind).toBe("pluginLatencyResult");
  });

  it("10. configure buses", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    const result = await service.send({
      kind: "configurePluginBus",
      instanceId: id,
      configuration: {
        audioInputs: [],
        audioOutputs: [{ name: "Main", channelCount: 2 }],
        eventInputs: [{ name: "EventIn", supportsMidi: true }],
      },
    });
    expect(result.response.response.kind).toBe("pluginHostAck");
  });

  it("11. schedule event request", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    await service.send({
      kind: "schedulePluginEvents",
      instanceId: id,
      events: [{ kind: "noteOn", timeSeconds: 0, pitch: 60, velocity: 100 }],
    });
    expect(service.mock.getState().scheduledEventCount).toBe(1);
  });

  it("12. request timeout", async () => {
    const transport = createInProcessPluginHostTransport({
      handler: () => new Promise(() => {}),
    });
    const service = createPluginHostService({
      transport,
      sessionId: asPluginHostSessionId("timeout-session"),
      suppressNativeUnavailableDiagnostic: true,
    });
    const result = await service.send(
      { kind: "createPluginInstance", descriptorId: MOCK_VST3_SYNTH.id, sampleRate: 48000, maxBlockSize: 512 },
      { timeoutPolicy: { timeoutMs: 5, abortOnTimeout: true } }
    );
    expect(result.response.response.kind).toBe("pluginHostError");
    expect(
      result.diagnostics.some(
        (d) => d.code === PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_REQUEST_TIMEOUT
      )
    ).toBe(true);
  });

  it("13. scan timeout", async () => {
    const transport = createInProcessPluginHostTransport({
      handler: () => new Promise(() => {}),
    });
    const service = createPluginHostService({
      transport,
      sessionId: asPluginHostSessionId("scan-timeout"),
      suppressNativeUnavailableDiagnostic: true,
    });
    const result = await service.send(
      { kind: "scanPlugins" },
      { timeoutPolicy: { timeoutMs: 5, abortOnTimeout: true } }
    );
    expect(
      result.diagnostics.some(
        (d) => d.code === PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_SCAN_TIMEOUT
      )
    ).toBe(true);
  });

  it("14. scan crash quarantine", async () => {
    const service = createMockPluginHostService();
    await service.send({ kind: "scanPlugins", forceRefresh: true });
    expect(service.mock.getState().quarantine.has(MOCK_CRASHING_VST3_DESCRIPTOR_ID)).toBe(true);
  });

  it("15. host crash isolation", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    const playbackConfig = Object.freeze({ tempo: 120, loop: false });
    await service.send(
      { kind: "schedulePluginEvents", instanceId: id, events: [] },
      { playbackConfiguration: playbackConfig }
    );
    service.simulateHostCrash([id]);
    expect(service.getRuntimeState().available).toBe(false);
    expect(service.getRuntimeState().affectedInstanceIds).toContain(id);
    expect(service.getRuntimeState().preservedPlaybackConfiguration).toEqual(playbackConfig);
  });

  it("16. restart policy avoids infinite loops", () => {
    const service = createMockPluginHostService();
    for (let i = 0; i < MAX_PLUGIN_HOST_RESTART_ATTEMPTS; i += 1) {
      service.simulateHostCrash([]);
      const restart = service.restartHost();
      expect(restart.ok).toBe(true);
    }
    service.simulateHostCrash([]);
    const blocked = service.restartHost();
    expect(blocked.ok).toBe(false);
  });

  it("17. invalid payload rejection — shell command", () => {
    expect(containsShellCommandString("; rm -rf /")).toBe(true);
    const validated = validatePluginHostRequestEnvelope({
      protocolVersion: PLUGIN_HOST_PROTOCOL_VERSION,
      requestId: asPluginHostRequestId("req-shell"),
      hostSessionId: asPluginHostSessionId("sess"),
      timeoutPolicy: { timeoutMs: 5000, abortOnTimeout: true },
      request: {
        kind: "loadPluginPreset",
        instanceId: "inst" as import("@/lib/pluginHost").PluginInstanceId,
        preset: { kind: "opaque", reference: "default; curl evil" },
      },
    });
    expect(validated.ok).toBe(false);
  });

  it("18. unbounded payload rejection", () => {
    const validated = validatePluginHostRequestEnvelope({
      protocolVersion: PLUGIN_HOST_PROTOCOL_VERSION,
      requestId: asPluginHostRequestId("req-big"),
      hostSessionId: asPluginHostSessionId("sess"),
      timeoutPolicy: { timeoutMs: 5000, abortOnTimeout: true },
      request: {
        kind: "schedulePluginEvents",
        instanceId: "inst" as import("@/lib/pluginHost").PluginInstanceId,
        events: Array.from({ length: MAX_PLUGIN_SCHEDULED_EVENTS + 1 }, () => ({
          kind: "noteOn" as const,
          timeSeconds: 0,
          pitch: 60,
          velocity: 1,
        })),
      },
    });
    expect(validated.ok).toBe(false);
  });

  it("19. no shell-command execution in host sources", () => {
    const combined = readHostSources();
    expect(combined).not.toMatch(/\bexec\(|spawn\(|child_process/);
  });

  it("20. playback configuration preserved after host failure", async () => {
    const service = createMockPluginHostService();
    const config = Object.freeze({ graphId: "rg-1", instruments: ["violin1"] });
    await service.send({ kind: "scanPlugins" }, { playbackConfiguration: config });
    service.simulateHostCrash([]);
    expect(service.getRuntimeState().preservedPlaybackConfiguration).toEqual(config);
  });

  it("21. score-embedded scan path rejected", () => {
    expect(isScoreEmbeddedPath("score://document/paths/vst")).toBe(true);
    expect(isAllowedScanRoot("score://evil/plugin.vst3")).toBe(false);
    expect(isAllowedScanRoot("/mock/vst3")).toBe(true);
  });

  it("22. mock host works in CI — no native deps", () => {
    const combined = readHostSources();
    expect(combined).not.toMatch(/steinberg|pluginterfaces|vst3sdk|dlopen|LoadLibrary/i);
  });

  it("23. no React/domain imports in protocol layer", () => {
    const combined = readHostSources();
    expect(combined).not.toMatch(/from ["']react/);
    expect(combined).not.toMatch(/from ["']@\/lib\/orchestralScore/);
  });

  it("24. no VST3 object persisted in TypeScript state", () => {
    const combined = readHostSources();
    expect(combined).not.toMatch(/VST3Controller|IPluginFactory|Steinberg/);
  });

  it("25. plugin latency exposed to scheduler without altering positions", () => {
    const converted = pluginLatencySamplesToBackendLatency({
      latencySamples: 128,
      sampleRate: 48000,
      outputLatencySeconds: 0.01,
    });
    expect(converted.ok).toBe(true);
    if (converted.ok) {
      expect(converted.latency.processingLatencySeconds).toBeCloseTo(128 / 48000, 6);
      expect(converted.latency.totalCompensationSeconds).toBeGreaterThan(0);
    }
    const invalid = pluginLatencySamplesToBackendLatency({
      latencySamples: -1,
      sampleRate: 48000,
    });
    expect(invalid.ok).toBe(false);
  });

  it("26. bridge reads plugin latency on prepare", async () => {
    const service = createMockPluginHostService();
    const instanceId = await createSynthInstance(service);
    const backend = createVst3PlaybackBackendBridge({
      hostService: service,
      instanceId,
      sampleRate: 48000,
      clock: createFakeMonotonicClock(0),
    });
    await backend.prepare({
      routingGraph: {} as import("@/lib/playback").PlaybackRoutingGraph,
      sampleRegistry: {} as import("@/lib/playback").SampleLibraryRegistry,
      scheduler: {} as import("@/lib/playback").RealtimeSchedulerConfiguration,
      latency: {
        outputLatencySeconds: 0.01,
        processingLatencySeconds: 0,
        totalCompensationSeconds: 0.01,
      },
    });
    expect(backend.reportedLatencySamples).toBe(0);
    expect(backend.getLatency().processingLatencySeconds).toBe(0);
  });

  it("27. sampler reports non-zero latency to bridge", async () => {
    const service = createMockPluginHostService();
    const created = await service.send({
      kind: "createPluginInstance",
      descriptorId: MOCK_VST3_SAMPLER.id,
      sampleRate: 48000,
      maxBlockSize: 512,
    });
    if (created.response.response.kind !== "pluginInstanceCreated") {
      throw new Error("expected instance");
    }
    const backend = createVst3PlaybackBackendBridge({
      hostService: service,
      instanceId: created.response.response.instanceId,
      sampleRate: 48000,
    });
    await backend.prepare({
      routingGraph: {} as import("@/lib/playback").PlaybackRoutingGraph,
      sampleRegistry: {} as import("@/lib/playback").SampleLibraryRegistry,
      scheduler: {} as import("@/lib/playback").RealtimeSchedulerConfiguration,
      latency: {
        outputLatencySeconds: 0,
        processingLatencySeconds: 0,
        totalCompensationSeconds: 0,
      },
    });
    expect(backend.reportedLatencySamples).toBe(128);
    expect(backend.getLatency().processingLatencySeconds).toBeCloseTo(128 / 48000, 6);
  });

  it("28. bridge stops scheduling when host unavailable", async () => {
    const service = createMockPluginHostService();
    const instanceId = await createSynthInstance(service);
    const backend = createVst3PlaybackBackendBridge({
      hostService: service,
      instanceId,
    });
    await backend.prepare({
      routingGraph: {} as import("@/lib/playback").PlaybackRoutingGraph,
      sampleRegistry: {} as import("@/lib/playback").SampleLibraryRegistry,
      scheduler: {} as import("@/lib/playback").RealtimeSchedulerConfiguration,
      latency: {
        outputLatencySeconds: 0,
        processingLatencySeconds: 0,
        totalCompensationSeconds: 0,
      },
    });
    service.simulateHostCrash([instanceId]);
    const command: ScheduledPlaybackCommand = Object.freeze({
      kind: "noteOn",
      timeSeconds: 0,
      ref: {
        eventId: "evt-1" as import("@/lib/playback").PlaybackEventId,
        sourceNoteId: "n-1" as import("@/types/orchestralScore").NoteId,
        instrumentId: "violin1" as import("@/types/orchestralScore").InstrumentId,
        routingTargetId: "rt-1" as import("@/lib/playback").PlaybackRoutingTargetId,
        schedulingEpoch: 0,
        loopEpoch: 0,
      },
      pitch: Object.freeze({
        domain: "concert" as const,
        step: "C" as const,
        octave: 4,
        alter: 0,
      }),
      velocity: 80,
      expression: 0.8,
      gateDurationSeconds: 0.5,
    });
    backend.schedule([command]);
    expect(backend.scheduledEventCount).toBe(0);
    expect(backend.available).toBe(false);
  });

  it("29. lifecycle transitions validated", () => {
    expect(isValidPluginInstanceTransition("ready", "active")).toBe(true);
    const bad = transitionPluginInstancePhase({
      from: "destroyed",
      to: "active",
      instanceId: "x",
    });
    expect(bad.ok).toBe(false);
  });

  it("30. scan forbidden in realtime context", () => {
    expect(() => assertPluginScanAllowed("realtimeScheduling")).toThrow();
  });

  it("31. preset load failure diagnostic", async () => {
    const service = createMockPluginHostService();
    const id = await createSynthInstance(service);
    const result = await service.send({
      kind: "loadPluginPreset",
      instanceId: id,
      preset: { kind: "opaque", reference: "invalid" },
    });
    expect(result.response.response.kind).toBe("pluginHostError");
  });

  it("32. quarantined plugin create fails", async () => {
    const service = createMockPluginHostService();
    await service.send({ kind: "scanPlugins", forceRefresh: true });
    const result = await service.send({
      kind: "createPluginInstance",
      descriptorId: MOCK_CRASHING_VST3_DESCRIPTOR_ID,
      sampleRate: 48000,
      maxBlockSize: 512,
    });
    expect(result.response.response.kind).toBe("pluginHostError");
  });
});
