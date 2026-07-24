/**
 * Phase 8.9 — UI-facing collaboration status projection.
 *
 * React surfaces subscribe to this controller and dispatch transport/session
 * actions elsewhere. The controller contains no notation or network logic.
 */

import { deepFreezeCanonical } from "./canonicalJson";
import {
  localCollaborationParticipant,
  type CollaborationSessionState,
} from "./session";
import { roleHasCapability } from "./permissions";
import type { CollaborationConnectionStatus } from "./types";

export type CollaborationSurfaceSnapshot = Readonly<{
  connectionStatus: CollaborationConnectionStatus;
  syncStatus: "offline" | "synced" | "pending" | "conflict";
  participantCount: number;
  activePresenceCount: number;
  pendingOperationCount: number;
  pendingRemoteApplicationCount: number;
  quarantinedOperationCount: number;
  openCommentCount: number;
  lastServerSequence: number;
  canEdit: boolean;
  canComment: boolean;
}>;

export function projectCollaborationSurfaceSnapshot(
  state: CollaborationSessionState
): CollaborationSurfaceSnapshot {
  const local = localCollaborationParticipant(state);
  const pendingOperationCount = state.offlineQueue.pending.length;
  const pendingRemoteApplicationCount = state.remoteApplications.length;
  const quarantinedOperationCount = state.offlineQueue.quarantined.length;
  const syncStatus =
    quarantinedOperationCount > 0
      ? "conflict"
      : pendingOperationCount > 0 || pendingRemoteApplicationCount > 0
        ? "pending"
        : state.connectionStatus === "online"
          ? "synced"
          : "offline";
  return deepFreezeCanonical({
    connectionStatus: state.connectionStatus,
    syncStatus,
    participantCount: state.participants.length,
    activePresenceCount: state.presence.records.length,
    pendingOperationCount,
    pendingRemoteApplicationCount,
    quarantinedOperationCount,
    openCommentCount: state.comments.threads.filter(
      (thread) => thread.status === "open"
    ).length,
    lastServerSequence: state.operationLog.lastServerSequence,
    canEdit: roleHasCapability(local.role, "edit"),
    canComment: roleHasCapability(local.role, "comment"),
  });
}

export interface CollaborationSurfaceController {
  getSnapshot(): CollaborationSurfaceSnapshot;
  getServerSnapshot(): CollaborationSurfaceSnapshot;
  subscribe(listener: () => void): () => void;
  publish(state: CollaborationSessionState): void;
}

export function createCollaborationSurfaceController(
  initialState: CollaborationSessionState
): CollaborationSurfaceController {
  let snapshot = projectCollaborationSurfaceSnapshot(initialState);
  const serverSnapshot = deepFreezeCanonical({
    ...snapshot,
    connectionStatus: "offline" as const,
    syncStatus: "offline" as const,
    activePresenceCount: 0,
  });
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => serverSnapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publish(state) {
      const next = projectCollaborationSurfaceSnapshot(state);
      if (JSON.stringify(next) === JSON.stringify(snapshot)) return;
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}
