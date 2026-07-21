/**
 * Phase 6.7 — Serializable plugin host service (renderer-facing boundary).
 */

import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  sortPluginHostDiagnostics,
  type PluginHostDiagnostic,
} from "./diagnostics";
import {
  handlePluginHostCrash,
  requestPluginHostRestart,
} from "./crashIsolation";
import {
  createPluginHostRuntimeState,
  type PluginHostRuntimeState,
} from "./hostRuntimeState";
import {
  asPluginHostRequestId,
  asPluginHostSessionId,
  type PluginHostSessionId,
  type PluginInstanceId,
} from "./identity";
import {
  createMockPluginHostHandler,
  type MockPluginHostState,
} from "./mockPluginHost";
import {
  type PluginHostRequest,
  type PluginHostRequestEnvelope,
  type PluginHostResponseEnvelope,
} from "./protocol";
import {
  PLUGIN_HOST_PROTOCOL_VERSION,
  DEFAULT_PLUGIN_HOST_TIMEOUT_POLICY,
  DEFAULT_PLUGIN_SCAN_TIMEOUT_MS,
  type PluginHostInvocationContext,
  type PluginHostTimeoutPolicy,
} from "./policy";
import {
  createInProcessPluginHostTransport,
  type PluginHostTransport,
} from "./transport";
import { validatePluginHostRequestEnvelope, validatePluginHostResponseEnvelope } from "./validateHostMessage";

let requestCounter = 0;

function nextRequestId() {
  requestCounter += 1;
  return asPluginHostRequestId(`req-${requestCounter}`);
}

export function resetPluginHostServiceCounters(): void {
  requestCounter = 0;
}

function errorResponse(
  requestId: ReturnType<typeof nextRequestId>,
  code: string,
  message: string
): PluginHostResponseEnvelope {
  return Object.freeze({
    protocolVersion: PLUGIN_HOST_PROTOCOL_VERSION,
    response: Object.freeze({
      kind: "pluginHostError" as const,
      requestId,
      code,
      message,
      retryable: false,
    }),
  });
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("PLUGIN_REQUEST_TIMEOUT"));
    }, timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

export type PluginHostService = {
  readonly sessionId: PluginHostSessionId;
  readonly transport: PluginHostTransport;
  getRuntimeState(): PluginHostRuntimeState;
  send(
    request: PluginHostRequest,
    input?: {
      timeoutPolicy?: PluginHostTimeoutPolicy;
      invocationContext?: PluginHostInvocationContext;
      playbackConfiguration?: unknown;
    }
  ): Promise<{
    response: PluginHostResponseEnvelope;
    diagnostics: readonly PluginHostDiagnostic[];
  }>;
  simulateHostCrash(affectedInstanceIds: readonly PluginInstanceId[]): void;
  restartHost(): {
    ok: boolean;
    diagnostics: readonly PluginHostDiagnostic[];
  };
  dispose(): Promise<void>;
};

export function createPluginHostService(input: {
  transport: PluginHostTransport;
  sessionId?: PluginHostSessionId;
  suppressNativeUnavailableDiagnostic?: boolean;
  initialRuntimeState?: PluginHostRuntimeState;
}): PluginHostService {
  const sessionId =
    input.sessionId ?? asPluginHostSessionId(`host-session-${Date.now()}`);
  let runtime =
    input.initialRuntimeState ?? createPluginHostRuntimeState();

  return Object.freeze({
    sessionId,
    transport: input.transport,
    getRuntimeState() {
      return runtime;
    },
    async send(request, options) {
      const diagnostics: PluginHostDiagnostic[] = [];

      if (!runtime.available) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            "error",
            "Plugin host backend unavailable",
            []
          )
        );
        return Object.freeze({
          response: errorResponse(
            nextRequestId(),
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            "Plugin host backend unavailable"
          ),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        });
      }

      const envelope: PluginHostRequestEnvelope = Object.freeze({
        protocolVersion: PLUGIN_HOST_PROTOCOL_VERSION,
        requestId: nextRequestId(),
        hostSessionId: sessionId,
        timeoutPolicy:
          options?.timeoutPolicy ??
          (request.kind === "scanPlugins"
            ? Object.freeze({
                timeoutMs: DEFAULT_PLUGIN_SCAN_TIMEOUT_MS,
                abortOnTimeout: true,
              })
            : DEFAULT_PLUGIN_HOST_TIMEOUT_POLICY),
        request,
      });

      const validated = validatePluginHostRequestEnvelope(envelope);
      if (!validated.ok) {
        return Object.freeze({
          response: errorResponse(
            envelope.requestId,
            validated.diagnostics[0]?.code ??
              PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
            validated.diagnostics[0]?.message ?? "Invalid host message"
          ),
          diagnostics: sortPluginHostDiagnostics([
            ...diagnostics,
            ...validated.diagnostics,
          ]),
        });
      }

      if (!input.suppressNativeUnavailableDiagnostic) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
            "info",
            "Using mock/in-process plugin host transport",
            []
          )
        );
      }

      try {
        const response = await withTimeout(
          input.transport.send(validated.envelope, {
            invocationContext: options?.invocationContext,
          }),
          validated.envelope.timeoutPolicy.timeoutMs
        );

        const responseValidated = validatePluginHostResponseEnvelope(response);
        if (!responseValidated.ok) {
          return Object.freeze({
            response: errorResponse(
              envelope.requestId,
              PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PROTOCOL_MISMATCH,
              "Invalid host response"
            ),
            diagnostics: sortPluginHostDiagnostics([
              ...diagnostics,
              ...responseValidated.diagnostics,
            ]),
          });
        }

        if (options?.playbackConfiguration !== undefined) {
          runtime = Object.freeze({
            ...runtime,
            preservedPlaybackConfiguration: options.playbackConfiguration,
          });
        }

        return Object.freeze({
          response: responseValidated.envelope,
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        });
      } catch (error) {
        const isTimeout =
          error instanceof Error && error.message === "PLUGIN_REQUEST_TIMEOUT";
        const code = isTimeout
          ? request.kind === "scanPlugins"
            ? PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_SCAN_TIMEOUT
            : PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_REQUEST_TIMEOUT
          : PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE;
        diagnostics.push(
          pluginHostDiagnostic(
            code,
            "error",
            isTimeout ? "Host request timed out" : "Host transport failed",
            [envelope.requestId]
          )
        );
        return Object.freeze({
          response: errorResponse(envelope.requestId, code, diagnostics.at(-1)!.message),
          diagnostics: sortPluginHostDiagnostics(diagnostics),
        });
      }
    },
    simulateHostCrash(affectedInstanceIds) {
      const result = handlePluginHostCrash({
        state: runtime,
        affectedInstanceIds,
        playbackConfiguration: runtime.preservedPlaybackConfiguration,
      });
      runtime = result.state;
    },
    restartHost() {
      const result = requestPluginHostRestart({ state: runtime });
      runtime = result.state;
      return Object.freeze({
        ok: result.ok,
        diagnostics: result.diagnostics,
      });
    },
    async dispose() {
      await input.transport.dispose();
    },
  });
}

export type MockPluginHostService = PluginHostService & {
  readonly mock: ReturnType<typeof createMockPluginHostHandler>;
};

export function createMockPluginHostService(input?: {
  sessionId?: PluginHostSessionId;
  initialState?: MockPluginHostState;
}): MockPluginHostService {
  const sessionId =
    input?.sessionId ?? asPluginHostSessionId("mock-host-session");
  const mock = createMockPluginHostHandler({
    sessionId,
    initialState: input?.initialState,
  });

  const transport = createInProcessPluginHostTransport({
    handler: (envelope, options) =>
      mock.handle(envelope, options?.invocationContext ?? "userInitiated"),
  });

  const service = createPluginHostService({
    transport,
    sessionId,
    suppressNativeUnavailableDiagnostic: true,
  });

  return Object.freeze({
    ...service,
    mock,
  });
}
