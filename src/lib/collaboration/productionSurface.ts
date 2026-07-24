/**
 * Phase 9.8 — UI-safe production collaboration projection.
 *
 * Components render this model; they never receive credentials, repository
 * handles, raw sockets, or score mutation callbacks.
 */

import { deepFreezeCanonical } from "./canonicalJson";
import type {
  CollaborationCommentThread,
  CollaborationParticipant,
  CollaborationPresence,
  CollaborationRole,
} from "./types";
import type { CollaborationSurfaceSnapshot } from "./surface";

export type CollaborationProjectSummary = Readonly<{
  id: string;
  name: string;
  role: CollaborationRole;
  status: "active" | "archived";
  updatedAtUnixMs: number;
}>;

export type CollaborationMemberSurfaceItem = Readonly<{
  actorId: string;
  displayName: string;
  color: string;
  role: CollaborationRole;
  online: boolean;
  activeMeasureId?: string;
}>;

export type CollaborationConflictSurfaceItem = Readonly<{
  operationId: string;
  code: string;
  message: string;
  entityIds: readonly string[];
  availableActions: readonly (
    | "discard"
    | "retryOnLatest"
    | "openManualEditor"
  )[];
}>;

export type ProductionCollaborationSurface = Readonly<{
  sync: CollaborationSurfaceSnapshot;
  members: readonly CollaborationMemberSurfaceItem[];
  openComments: readonly CollaborationCommentThread[];
  conflicts: readonly CollaborationConflictSurfaceItem[];
  canShare: boolean;
  canManageRoles: boolean;
  canResolveComments: boolean;
  announce: string;
}>;

function statusAnnouncement(sync: CollaborationSurfaceSnapshot): string {
  if (sync.syncStatus === "synced") {
    return "All collaboration changes are synced";
  }
  if (sync.syncStatus === "pending") {
    return `${String(
      sync.pendingOperationCount + sync.pendingRemoteApplicationCount
    )} collaboration changes pending`;
  }
  if (sync.syncStatus === "conflict") {
    return `${String(
      sync.quarantinedOperationCount
    )} collaboration conflicts require review`;
  }
  return sync.syncStatus === "offline"
    ? "Collaboration is offline"
    : "Collaboration status changed";
}

export function buildProductionCollaborationSurface(input: {
  sync: CollaborationSurfaceSnapshot;
  participants: readonly CollaborationParticipant[];
  presence: readonly CollaborationPresence[];
  comments: readonly CollaborationCommentThread[];
  conflicts: readonly Readonly<{
    operationId: string;
    code: string;
    message?: string;
    entityIds?: readonly string[];
  }>[];
  localRole: CollaborationRole;
}): ProductionCollaborationSurface {
  const presenceByActor = new Map(
    input.presence.map((item) => [String(item.actorId), item])
  );
  const members = input.participants
    .map((participant): CollaborationMemberSurfaceItem => {
      const live = presenceByActor.get(String(participant.actorId));
      return {
        actorId: String(participant.actorId),
        displayName: participant.displayName.trim().slice(0, 120),
        color: participant.color.trim().slice(0, 32),
        role: participant.role,
        online: !!live,
        ...(live?.activeMeasureId
          ? { activeMeasureId: live.activeMeasureId }
          : {}),
      };
    })
    .sort((left, right) => {
      if (left.online !== right.online) return left.online ? -1 : 1;
      return left.displayName.localeCompare(right.displayName);
    });
  const conflicts = input.conflicts.map(
    (conflict): CollaborationConflictSurfaceItem => ({
      operationId: conflict.operationId,
      code: conflict.code.slice(0, 120),
      message: (conflict.message ?? conflict.code).slice(0, 500),
      entityIds: [...new Set(conflict.entityIds ?? [])].sort(),
      availableActions: [
        "discard",
        "retryOnLatest",
        "openManualEditor",
      ],
    })
  );
  return deepFreezeCanonical({
    sync: input.sync,
    members,
    openComments: input.comments.filter(
      (comment) => comment.status === "open"
    ),
    conflicts,
    canShare: input.localRole === "owner",
    canManageRoles: input.localRole === "owner",
    canResolveComments:
      input.localRole === "owner" || input.localRole === "editor",
    announce: statusAnnouncement(input.sync),
  });
}
