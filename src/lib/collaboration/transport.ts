/**
 * Phase 8.9 — Provider-neutral transport boundary.
 *
 * No WebSocket, fetch, cloud URL, credential storage, or reconnection timer is
 * owned here. Providers implement this interface and keep credentials private.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
} from "./canonicalJson";
import type {
  CollaborationConnectionStatus,
  CollaborationDiagnostic,
  CollaborationProjectId,
  CollaborationSessionId,
} from "./types";
import type { CollaborationFrame } from "./protocol";

export type CollaborationTransportConnectRequest = Readonly<{
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  lastServerSequence: number;
  authContext?: unknown;
  extensions?: readonly import("./rehearsal/protocol").CollaborationProtocolExtension[];
}>;

export type CollaborationTransportEvent =
  | Readonly<{ type: "status"; status: CollaborationConnectionStatus }>
  | Readonly<{ type: "frame"; frame: CollaborationFrame }>
  | Readonly<{
      type: "diagnostic";
      diagnostic: CollaborationDiagnostic;
    }>;

export interface CollaborationTransportAdapter {
  getStatus(): CollaborationConnectionStatus;
  connect(request: CollaborationTransportConnectRequest): Promise<void>;
  send(frame: CollaborationFrame): Promise<void>;
  close(): Promise<void>;
  subscribe(listener: (event: CollaborationTransportEvent) => void): () => void;
}

export type InMemoryCollaborationTransportHarness = Readonly<{
  adapter: CollaborationTransportAdapter;
  sentFrames(): readonly CollaborationFrame[];
  deliver(frame: CollaborationFrame): void;
  fail(code: string, message: string): void;
}>;

/**
 * Deterministic test/headless adapter. `authContext` is deliberately discarded.
 */
export function createInMemoryCollaborationTransport(): InMemoryCollaborationTransportHarness {
  let status: CollaborationConnectionStatus = "offline";
  let sent: CollaborationFrame[] = [];
  const listeners = new Set<(event: CollaborationTransportEvent) => void>();
  const emit = (event: CollaborationTransportEvent): void => {
    for (const listener of listeners) listener(event);
  };
  const adapter: CollaborationTransportAdapter = {
    getStatus: () => status,
    async connect() {
      status = "connecting";
      emit({ type: "status", status });
      status = "online";
      emit({ type: "status", status });
    },
    async send(frame) {
      if (status !== "online") {
        throw new Error("Collaboration transport is not online");
      }
      sent = [
        ...sent,
        deepFreezeCanonical(cloneCanonicalJson(frame)),
      ];
    },
    async close() {
      status = "closed";
      emit({ type: "status", status });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    adapter,
    sentFrames: () => [...sent],
    deliver(frame) {
      emit({
        type: "frame",
        frame: deepFreezeCanonical(cloneCanonicalJson(frame)),
      });
    },
    fail(code, message) {
      emit({
        type: "diagnostic",
        diagnostic: { code, message, severity: "error" },
      });
    },
  };
}
