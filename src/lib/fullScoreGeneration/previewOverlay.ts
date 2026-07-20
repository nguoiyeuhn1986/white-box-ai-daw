/**
 * Phase 5.9 — View-invariant preview projection (no DOM/SVG/geometry).
 *
 * Zoom / layoutMode must not drop additions or change localIds.
 */

import type { GenerationLocalId } from "./types";
import type { GenerationPreview, GenerationPreviewAddition } from "./workflowTypes";

export type GenerationPreviewViewContext = {
  zoom: number;
  layoutMode: "page" | "continuous";
};

export type GenerationPreviewViewProjection = {
  /** Selection keys keyed by plan-local id — never canonical NoteId. */
  selectionKeyByLocalId: Readonly<Record<string, string>>;
  additions: readonly GenerationPreviewAddition[];
  view: GenerationPreviewViewContext;
};

/**
 * Project preview for a view. Structurally preserves all additions + localIds.
 */
export function projectPreviewForView(
  preview: GenerationPreview,
  view: GenerationPreviewViewContext
): GenerationPreviewViewProjection {
  const selectionKeyByLocalId: Record<string, string> = {};
  for (const addition of preview.additions) {
    const localId = String(addition.localId) as GenerationLocalId;
    selectionKeyByLocalId[String(localId)] = `preview:${localId}`;
  }
  return Object.freeze({
    selectionKeyByLocalId: Object.freeze(selectionKeyByLocalId),
    additions: preview.additions,
    view: Object.freeze({ ...view }),
  });
}
