/**
 * Phase 3J.9 — Idempotent engraving-layout persistence migration.
 * Never persists rendered pages/systems, pixels, SVG/DOM, or evaluated page numbers.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asLayoutProfileId, asPageTemplateId } from "@/types/orchestralScore";
import type {
  EngravingDirective,
  LayoutProfile,
  PageTemplate,
} from "@/lib/engravingLayoutEditing/types";
import { DEFAULT_PAGE_MARGINS_MM } from "@/lib/engravingLayoutEditing/resolvePageTemplate";

export type EngravingLayoutPersistenceBundle = {
  layoutProfiles: readonly LayoutProfile[];
  engravingDirectives: readonly EngravingDirective[];
  pageTemplates: readonly PageTemplate[];
};

const FORBIDDEN_PERSIST_KEYS = Object.freeze([
  "renderedPage",
  "renderedSystem",
  "pageIndex",
  "systemIndex",
  "svg",
  "dom",
  "vexflow",
  "pixelX",
  "pixelY",
  "pixelBounds",
  "cacheEntry",
  "virtualizedMount",
  "evaluatedPageNumber",
  "evaluatedPageCount",
  "renderedPageNumber",
  "multimeasureRestFragment",
]);

function dedupeById<T extends { id: unknown }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = String(item.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Normalize layout collections. Idempotent. Introduces no duplicate IDs.
 * Optionally seeds a default Full Score page template from legacy pageMargins.
 */
export function normalizeEngravingLayoutPersistence(input: {
  layoutProfiles?: readonly LayoutProfile[] | null;
  engravingDirectives?: readonly EngravingDirective[] | null;
  pageTemplates?: readonly PageTemplate[] | null;
  legacyPageMargins?: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
  } | null;
}): EngravingLayoutPersistenceBundle {
  let profiles = dedupeById([...(input.layoutProfiles ?? [])]);
  let templates = dedupeById([...(input.pageTemplates ?? [])]);
  const directives = dedupeById([...(input.engravingDirectives ?? [])]);

  if (templates.length === 0 && input.legacyPageMargins) {
    const m = input.legacyPageMargins;
    const seededId = asPageTemplateId("legacy-default-page");
    templates = [
      {
        id: seededId,
        name: "Default",
        pageSize: "A4",
        orientation: "portrait",
        margins: {
          topMm:
            typeof m.top === "number" && m.top >= 0
              ? m.top
              : DEFAULT_PAGE_MARGINS_MM.topMm,
          rightMm:
            typeof m.right === "number" && m.right >= 0
              ? m.right
              : DEFAULT_PAGE_MARGINS_MM.rightMm,
          bottomMm:
            typeof m.bottom === "number" && m.bottom >= 0
              ? m.bottom
              : DEFAULT_PAGE_MARGINS_MM.bottomMm,
          leftMm:
            typeof m.left === "number" && m.left >= 0
              ? m.left
              : DEFAULT_PAGE_MARGINS_MM.leftMm,
        },
        mirrorMargins: false,
        headerFooterSlots: [],
        unknownTokenPolicy: "reject",
      },
    ];
  }

  if (profiles.length === 0) {
    profiles = [
      {
        id: asLayoutProfileId("legacy-full-score"),
        kind: "fullScore",
        name: "Full Score",
        target: { type: "fullScore" },
        enabled: true,
        pageTemplateId: templates[0]?.id,
      },
    ];
  }

  // Assign missing pageTemplateId when a single template exists.
  if (templates.length === 1) {
    const tid = templates[0]!.id;
    profiles = profiles.map((p) =>
      p.pageTemplateId ? p : { ...p, pageTemplateId: tid }
    );
  }

  return {
    layoutProfiles: Object.freeze(profiles),
    engravingDirectives: Object.freeze(directives),
    pageTemplates: Object.freeze(templates),
  };
}

export function migrateEngravingLayoutFields(
  document: OrchestralScoreDocument
): OrchestralScoreDocument {
  const normalized = normalizeEngravingLayoutPersistence({
    layoutProfiles: document.layoutProfiles,
    engravingDirectives: document.engravingDirectives,
    pageTemplates: document.pageTemplates,
    legacyPageMargins: document.layoutSettings?.pageMargins,
  });
  return {
    ...document,
    layoutProfiles: [...normalized.layoutProfiles],
    engravingDirectives: [...normalized.engravingDirectives],
    pageTemplates: [...normalized.pageTemplates],
  };
}

export function isEngravingLayoutMigrationIdempotent(
  document: OrchestralScoreDocument
): boolean {
  const once = migrateEngravingLayoutFields(document);
  const twice = migrateEngravingLayoutFields(once);
  return (
    JSON.stringify({
      layoutProfiles: once.layoutProfiles,
      engravingDirectives: once.engravingDirectives,
      pageTemplates: once.pageTemplates,
    }) ===
    JSON.stringify({
      layoutProfiles: twice.layoutProfiles,
      engravingDirectives: twice.engravingDirectives,
      pageTemplates: twice.pageTemplates,
    })
  );
}

export function assertNoForbiddenPersistedLayoutArtifacts(
  serialized: string
): boolean {
  const lower = serialized.toLowerCase();
  for (const key of FORBIDDEN_PERSIST_KEYS) {
    if (lower.includes(`"${key.toLowerCase()}"`)) return false;
  }
  return true;
}
