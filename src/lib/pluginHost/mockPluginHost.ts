/**
 * Phase 6.7 — Deterministic mock native plugin host (no VST3 SDK).
 */

import {
  BUILTIN_MOCK_VST3_DESCRIPTORS,
  MOCK_CRASHING_VST3_DESCRIPTOR_ID,
} from "./builtinMockPlugins";
import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  sortPluginHostDiagnostics,
  type PluginHostDiagnostic,
} from "./diagnostics";
import { derivedAudioPluginDescriptorId } from "./descriptorId";
import {
  asPluginInstanceId,
  type AudioPluginDescriptorId,
  type PluginHostSessionId,
  type PluginInstanceId,
} from "./identity";
import { transitionPluginInstancePhase } from "./instanceLifecycle";
import {
  type PluginHostRequestEnvelope,
  type PluginHostResponse,
  type PluginHostResponseEnvelope,
} from "./protocol";
import {
  PLUGIN_HOST_PROTOCOL_VERSION,
  assertPluginScanAllowed,
  DEFAULT_PLUGIN_SCAN_TIMEOUT_MS,
  type PluginHostInvocationContext,
} from "./policy";
import { createPluginQuarantineRegistry } from "./quarantine";
import { createPluginScanCache } from "./scanCache";
import type { AudioPluginDescriptor, PluginInstanceState } from "./types";

export type MockPluginHostState = {
  readonly sessionId: PluginHostSessionId;
  readonly instances: Readonly<Record<string, PluginInstanceState>>;
  readonly scanCache: ReturnType<typeof createPluginScanCache>;
  readonly quarantine: ReturnType<typeof createPluginQuarantineRegistry>;
  readonly scheduledEventCount: number;
  readonly diagnostics: readonly PluginHostDiagnostic[];
};

let mockInstanceCounter = 0;

function nextMockInstanceId(): PluginInstanceId {
  mockInstanceCounter += 1;
  return asPluginInstanceId(`mock-instance-${mockInstanceCounter}`);
}

function responseEnvelope(
  response: PluginHostResponse
): PluginHostResponseEnvelope {
  return Object.freeze({
    protocolVersion: PLUGIN_HOST_PROTOCOL_VERSION,
    response: Object.freeze(response),
  });
}

function findDescriptor(
  descriptorId: AudioPluginDescriptorId
): AudioPluginDescriptor | undefined {
  if (descriptorId === MOCK_CRASHING_VST3_DESCRIPTOR_ID) {
    return Object.freeze({
      id: MOCK_CRASHING_VST3_DESCRIPTOR_ID,
      format: "vst3" as const,
      vendor: "WhiteBox",
      name: "CrashPlugin",
      classId: "DEADBEEF-0000-0000-0000-000000000001",
      audioInputs: Object.freeze([]),
      audioOutputs: Object.freeze([Object.freeze({ name: "Main", channelCount: 2 })]),
      eventInputs: Object.freeze([
        Object.freeze({ name: "EventIn", supportsMidi: true }),
      ]),
      reportedLatencySamples: 0,
    });
  }
  return BUILTIN_MOCK_VST3_DESCRIPTORS.find((d) => d.id === descriptorId);
}

export function createMockPluginHostState(input: {
  sessionId: PluginHostSessionId;
}): MockPluginHostState {
  return Object.freeze({
    sessionId: input.sessionId,
    instances: Object.freeze({}),
    scanCache: createPluginScanCache(),
    quarantine: createPluginQuarantineRegistry(),
    scheduledEventCount: 0,
    diagnostics: Object.freeze([]),
  });
}

export function handleMockPluginHostRequest(input: {
  state: MockPluginHostState;
  envelope: PluginHostRequestEnvelope;
  invocationContext: PluginHostInvocationContext;
  nowMs?: number;
}): { state: MockPluginHostState; envelope: PluginHostResponseEnvelope; diagnostics: readonly PluginHostDiagnostic[] } {
  const diagnostics: PluginHostDiagnostic[] = [];
  const nowMs = input.nowMs ?? Date.now();
  let state = input.state;
  const { envelope } = input;

  if (envelope.protocolVersion !== PLUGIN_HOST_PROTOCOL_VERSION) {
    return {
      state,
      envelope: responseEnvelope({
        kind: "pluginHostError",
        requestId: envelope.requestId,
        code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PROTOCOL_MISMATCH,
        message: `Unsupported protocol version ${envelope.protocolVersion}`,
        retryable: false,
      }),
      diagnostics: sortPluginHostDiagnostics([
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PROTOCOL_MISMATCH,
          "error",
          "Unsupported protocol version",
          [String(envelope.protocolVersion)]
        ),
      ]),
    };
  }

  if (envelope.hostSessionId !== state.sessionId) {
    return {
      state,
      envelope: responseEnvelope({
        kind: "pluginHostError",
        requestId: envelope.requestId,
        code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
        message: "Host session mismatch",
        retryable: false,
      }),
      diagnostics: Object.freeze([]),
    };
  }

  const { request } = envelope;

  switch (request.kind) {
    case "scanPlugins": {
      try {
        assertPluginScanAllowed(input.invocationContext);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_SCAN_IN_FORBIDDEN_CONTEXT,
            "error",
            message,
            []
          )
        );
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_SCAN_IN_FORBIDDEN_CONTEXT,
            message,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      if (
        envelope.timeoutPolicy.timeoutMs > 0 &&
        envelope.timeoutPolicy.timeoutMs < DEFAULT_PLUGIN_SCAN_TIMEOUT_MS / 10
      ) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_SCAN_TIMEOUT,
            "warning",
            "Scan exceeded timeout policy",
            []
          )
        );
      }

      if (!request.forceRefresh) {
        const cached = state.scanCache.get();
        if (cached) {
          return {
            state,
            envelope: responseEnvelope({
              kind: "pluginScanResult",
              requestId: envelope.requestId,
              descriptors: cached.descriptors,
              installations: cached.installations,
              quarantinedDescriptorIds: cached.quarantinedDescriptorIds,
              fromCache: true,
            }),
            diagnostics: sortPluginHostDiagnostics(diagnostics),
          };
        }
      }

      const quarantined = [MOCK_CRASHING_VST3_DESCRIPTOR_ID];
      const quarantine = state.quarantine.add(
        MOCK_CRASHING_VST3_DESCRIPTOR_ID,
        "Simulated scan crash"
      );
      diagnostics.push(
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_SCAN_CRASHED,
          "warning",
          "Plugin scan crashed — quarantining",
          [String(MOCK_CRASHING_VST3_DESCRIPTOR_ID)]
        )
      );
      diagnostics.push(
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_QUARANTINED,
          "warning",
          "Plugin quarantined after scan crash",
          [String(MOCK_CRASHING_VST3_DESCRIPTOR_ID)]
        )
      );

      const descriptors = BUILTIN_MOCK_VST3_DESCRIPTORS;
      const installations = descriptors.map((descriptor) =>
        Object.freeze({
          descriptorId: descriptor.id,
          filesystemPath: `/mock/vst3/${descriptor.name}.vst3`,
          platform: "unknown" as const,
          lastScannedAtMs: nowMs,
        })
      );

      const scanCache = state.scanCache.set(
        Object.freeze({
          scannedAtMs: nowMs,
          descriptors,
          installations,
          quarantinedDescriptorIds: quarantined,
        })
      );

      state = Object.freeze({
        ...state,
        scanCache,
        quarantine,
        diagnostics: Object.freeze([...state.diagnostics, ...diagnostics]),
      });

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginScanResult",
          requestId: envelope.requestId,
          descriptors,
          installations,
          quarantinedDescriptorIds: quarantined,
          fromCache: false,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "createPluginInstance": {
      if (state.quarantine.has(request.descriptorId)) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_INSTANCE_CREATE_FAILED,
            "error",
            "Cannot create instance for quarantined plugin",
            [String(request.descriptorId)]
          )
        );
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_INSTANCE_CREATE_FAILED,
            message: "Plugin is quarantined",
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      const descriptor = findDescriptor(request.descriptorId);
      if (!descriptor) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_NOT_FOUND,
            "error",
            "Plugin descriptor not found",
            [String(request.descriptorId)]
          )
        );
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_NOT_FOUND,
            message: "Descriptor not found",
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      const instanceId = nextMockInstanceId();
      const creating: PluginInstanceState = Object.freeze({
        instanceId,
        descriptorId: descriptor.id,
        phase: "creating",
        sampleRate: request.sampleRate,
        maxBlockSize: request.maxBlockSize,
        reportedLatencySamples: descriptor.reportedLatencySamples,
      });

      const ready = Object.freeze({ ...creating, phase: "ready" as const });
      state = Object.freeze({
        ...state,
        instances: Object.freeze({
          ...state.instances,
          [String(instanceId)]: ready,
        }),
      });

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginInstanceCreated",
          requestId: envelope.requestId,
          instanceId,
          descriptorId: descriptor.id,
          reportedLatencySamples: descriptor.reportedLatencySamples,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "destroyPluginInstance": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing) {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      const transition = transitionPluginInstancePhase({
        from: existing.phase,
        to: "destroying",
        instanceId: String(request.instanceId),
      });
      if (!transition.ok) {
        diagnostics.push(transition.diagnostic);
      }

      const destroyed: PluginInstanceState = Object.freeze({
        ...existing,
        phase: "destroyed",
      });
      const instances = { ...state.instances };
      instances[String(request.instanceId)] = destroyed;

      state = Object.freeze({
        ...state,
        instances: Object.freeze(instances),
      });

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginHostAck",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "loadPluginPreset": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing || existing.phase === "destroyed" || existing.phase === "destroying") {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      if (request.preset.reference === "invalid") {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_PRESET_LOAD_FAILED,
            "error",
            "Preset load failed",
            [String(request.instanceId)]
          )
        );
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_PRESET_LOAD_FAILED,
            message: "Preset load failed",
            instanceId: request.instanceId,
            retryable: true,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginPresetLoaded",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "configurePluginBus": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing) {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      if (request.configuration.audioOutputs.length === 0) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_BUS_CONFIGURATION_INVALID,
            "error",
            "At least one audio output required",
            [String(request.instanceId)]
          )
        );
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_BUS_CONFIGURATION_INVALID,
            message: "Invalid bus configuration",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginHostAck",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "schedulePluginEvents": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing) {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      let phase = existing.phase;
      if (phase === "ready") {
        const t = transitionPluginInstancePhase({
          from: phase,
          to: "active",
          instanceId: String(request.instanceId),
        });
        if (t.ok) phase = t.phase;
      }

      state = Object.freeze({
        ...state,
        scheduledEventCount: state.scheduledEventCount + request.events.length,
        instances: Object.freeze({
          ...state.instances,
          [String(request.instanceId)]: Object.freeze({ ...existing, phase }),
        }),
      });

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginHostAck",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "setPluginParameter": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing) {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginHostAck",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "queryPluginLatency": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing) {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginLatencyResult",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
          latencySamples: existing.reportedLatencySamples,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "resetPlugin": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing) {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      const reset = Object.freeze({
        ...existing,
        phase: "ready" as const,
      });
      state = Object.freeze({
        ...state,
        instances: Object.freeze({
          ...state.instances,
          [String(request.instanceId)]: reset,
        }),
      });

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginHostAck",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    case "renderPluginOffline": {
      const existing = state.instances[String(request.instanceId)];
      if (!existing) {
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            message: "Instance not found",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      if (request.render.durationSeconds <= 0) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_RENDER_FAILED,
            "error",
            "Invalid offline render duration",
            [String(request.instanceId)]
          )
        );
        return {
          state,
          envelope: responseEnvelope({
            kind: "pluginHostError",
            requestId: envelope.requestId,
            code: PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_RENDER_FAILED,
            message: "Invalid render duration",
            instanceId: request.instanceId,
            retryable: false,
          }),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        };
      }

      const frameCount = Math.ceil(
        request.render.durationSeconds * request.render.sampleRate
      );

      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginRenderResult",
          requestId: envelope.requestId,
          instanceId: request.instanceId,
          result: Object.freeze({
            frameCount,
            channelCount: 2,
            sampleRate: request.render.sampleRate,
          }),
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }

    default: {
      const _exhaustive: never = request;
      void _exhaustive;
      return {
        state,
        envelope: responseEnvelope({
          kind: "pluginHostError",
          requestId: envelope.requestId,
          code: "PLUGIN_HOST_UNKNOWN_REQUEST",
          message: "Unknown request kind",
          retryable: false,
        }),
        diagnostics: sortPluginHostDiagnostics(diagnostics),
      };
    }
  }
}

export function createMockPluginHostHandler(input: {
  sessionId: PluginHostSessionId;
  initialState?: MockPluginHostState;
}): {
  getState(): MockPluginHostState;
  handle(
    envelope: PluginHostRequestEnvelope,
    context?: PluginHostInvocationContext
  ): Promise<PluginHostResponseEnvelope>;
} {
  let state =
    input.initialState ??
    createMockPluginHostState({ sessionId: input.sessionId });

  return Object.freeze({
    getState() {
      return state;
    },
    async handle(
      envelope: PluginHostRequestEnvelope,
      context: PluginHostInvocationContext = "userInitiated"
    ) {
      const result = handleMockPluginHostRequest({
        state,
        envelope,
        invocationContext: context,
      });
      state = result.state;
      return result.envelope;
    },
  });
}

/** Reset counter for deterministic tests. */
export function resetMockPluginHostCounters(): void {
  mockInstanceCounter = 0;
}

/** Verify descriptor IDs are path-independent. */
export function descriptorIdIgnoresPath(input: {
  vendor: string;
  name: string;
  classId: string;
}): AudioPluginDescriptorId {
  return derivedAudioPluginDescriptorId({
    format: "vst3",
    vendor: input.vendor,
    name: input.name,
    classId: input.classId,
  });
}
