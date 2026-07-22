/**
 * Phase 7.9 — Full Score / Current Part export surface policy.
 */

import type { ScoreExportScope } from "@/lib/export/types";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import type { ExportSurfaceMode } from "./types";

export type ExportScopePolicyResult =
  | { readonly allowed: true; readonly scope: ScoreExportScope }
  | { readonly allowed: false; readonly reason: string };

export function resolveExportScopeForSurface(input: {
  surfaceMode: ExportSurfaceMode;
  activePartDefinitionId: PartDefinitionId | null;
  requestedScope: ScoreExportScope;
}): ExportScopePolicyResult {
  if (input.surfaceMode === "fullScore") {
    return { allowed: true, scope: input.requestedScope };
  }

  if (input.requestedScope.type === "partSet") {
    return {
      allowed: false,
      reason: "Switch to Full Score surface to export a part set",
    };
  }

  if (input.requestedScope.type === "fullScore") {
    if (!input.activePartDefinitionId) {
      return {
        allowed: false,
        reason: "No active part is selected for Current Part export",
      };
    }
    return {
      allowed: true,
      scope: {
        type: "currentPart",
        partDefinitionId: input.activePartDefinitionId,
      },
    };
  }

  if (input.requestedScope.type === "currentPart") {
    if (!input.activePartDefinitionId) {
      return {
        allowed: false,
        reason: "No active part is selected for Current Part export",
      };
    }
    return {
      allowed: true,
      scope: {
        type: "currentPart",
        partDefinitionId: input.activePartDefinitionId,
      },
    };
  }

  if (input.requestedScope.type === "measureRange") {
    if (input.requestedScope.surface.type === "fullScore") {
      return {
        allowed: false,
        reason: "Current Part surface cannot export a full-score measure range",
      };
    }
    if (!input.activePartDefinitionId) {
      return {
        allowed: false,
        reason: "No active part is selected for range export",
      };
    }
    return {
      allowed: true,
      scope: {
        ...input.requestedScope,
        surface: {
          type: "part",
          partDefinitionId: input.activePartDefinitionId,
        },
      },
    };
  }

  return { allowed: true, scope: input.requestedScope };
}

export function canExportPublicationPackage(surfaceMode: ExportSurfaceMode): boolean {
  return surfaceMode === "fullScore";
}
