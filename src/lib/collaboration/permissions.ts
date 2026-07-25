/**
 * Phase 8.2 — Role/capability policy. Authentication and invitation delivery
 * stay outside this pure authorization layer.
 */

import type {
  CollaborationCapability,
  CollaborationDiagnostic,
  CollaborationOperation,
  CollaborationRole,
} from "./types";

const ROLE_CAPABILITIES = {
  owner: [
    "read",
    "edit",
    "comment",
    "manageComments",
    "invite",
    "manageRoles",
    "checkpoint",
    "manageResolution",
  ],
  editor: [
    "read",
    "edit",
    "comment",
    "manageComments",
    "checkpoint",
  ],
  commenter: ["read", "comment"],
  viewer: ["read"],
} as const satisfies Readonly<
  Record<CollaborationRole, readonly CollaborationCapability[]>
>;

export function capabilitiesForRole(
  role: CollaborationRole
): readonly CollaborationCapability[] {
  return ROLE_CAPABILITIES[role];
}

export function roleHasCapability(
  role: CollaborationRole,
  capability: CollaborationCapability
): boolean {
  return (
    ROLE_CAPABILITIES[role] as readonly CollaborationCapability[]
  ).includes(capability);
}

export function requiredCapabilityForOperation(
  operation: Pick<CollaborationOperation, "kind">
): CollaborationCapability {
  if (operation.kind === "edit") return "edit";
  if (operation.kind === "commentResolution") return "manageComments";
  return "comment";
}

export function authorizeCollaborationOperation(
  role: CollaborationRole,
  operation: Pick<CollaborationOperation, "id" | "kind">
): CollaborationDiagnostic[] {
  const capability = requiredCapabilityForOperation(operation);
  if (roleHasCapability(role, capability)) return [];
  return [
    {
      code: "COLLAB_PERMISSION_DENIED",
      severity: "error",
      message: `Role ${role} lacks ${capability} capability`,
      operationId: operation.id,
    },
  ];
}

export function canAssignCollaborationRole(
  actingRole: CollaborationRole,
  currentRole: CollaborationRole,
  nextRole: CollaborationRole
): boolean {
  if (actingRole !== "owner") return false;
  if (currentRole === "owner" && nextRole !== "owner") return false;
  return true;
}
