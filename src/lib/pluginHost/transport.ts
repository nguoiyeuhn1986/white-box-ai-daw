/**
 * Phase 6.7 — In-process transport adapter for mock plugin host.
 *
 * Future native hosts replace this with IPC (stdio, pipe, WebSocket).
 */

import type { PluginHostInvocationContext } from "./policy";
import type {
  PluginHostRequestEnvelope,
  PluginHostResponseEnvelope,
} from "./protocol";

export interface PluginHostTransport {
  send(
    envelope: PluginHostRequestEnvelope,
    options?: { invocationContext?: PluginHostInvocationContext }
  ): Promise<PluginHostResponseEnvelope>;
  dispose(): Promise<void>;
}

export type PluginHostTransportHandler = (
  envelope: PluginHostRequestEnvelope,
  options?: { invocationContext?: PluginHostInvocationContext }
) => Promise<PluginHostResponseEnvelope>;

export function createInProcessPluginHostTransport(input: {
  handler: PluginHostTransportHandler;
}): PluginHostTransport {
  let disposed = false;

  return Object.freeze({
    async send(
      envelope: PluginHostRequestEnvelope,
      options?: { invocationContext?: PluginHostInvocationContext }
    ) {
      if (disposed) {
        throw new Error("Plugin host transport disposed");
      }
      return input.handler(envelope, options);
    },
    async dispose() {
      disposed = true;
    },
  });
}
