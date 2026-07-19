/**
 * Phase 3J.9 — Engraving layout cache key material (never raw object identity).
 */

import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import type { LayoutProfileId, PageTemplateId } from "@/types/orchestralScore";
import type {
  EngravingDirective,
  LayoutProfile,
  PageTemplate,
} from "@/lib/engravingLayoutEditing";

export type EngravingLayoutCacheKeyInput = {
  layoutProfileId: LayoutProfileId | string;
  directiveCollectionHash: string;
  pageTemplateId: PageTemplateId | string | null;
  visibilityPolicyHash: string;
  spacingPolicyHash: string;
  horizontalWidthPolicyHash: string;
  groupBarlinePolicyHash: string;
  multimeasureRestPolicyHash: string;
  musicalContentRevision: string;
  scoreEventContextRevision: string;
  instrumentTopologyRevision: string;
  /** Phase 4.9 — orchestral semantics derived context (optional). */
  orchestralSemanticsContextHash?: string;
};

export function hashEngravingDirectiveCollection(
  directives: readonly EngravingDirective[] | undefined
): string {
  const normalized = [...(directives ?? [])]
    .map((d) => ({
      id: String(d.id),
      profile: String(d.layoutProfileId),
      family: d.family,
      enabled: d.enabled,
      scope: d.scope,
      payload: d.payload ?? null,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return contentHash(JSON.stringify(normalized));
}

export function hashPageTemplate(
  template: PageTemplate | null | undefined
): string {
  if (!template) return "none";
  return contentHash(
    JSON.stringify({
      id: String(template.id),
      pageSize: template.pageSize,
      orientation: template.orientation,
      margins: template.margins,
      mirrorMargins: template.mirrorMargins,
      headerFooterSlots: template.headerFooterSlots ?? [],
      firstPagePolicy: template.firstPagePolicy ?? null,
    })
  );
}

export function hashLayoutProfile(
  profile: LayoutProfile | null | undefined
): string {
  if (!profile) return "none";
  return contentHash(
    JSON.stringify({
      id: String(profile.id),
      kind: profile.kind,
      target: profile.target,
      pageTemplateId: profile.pageTemplateId
        ? String(profile.pageTemplateId)
        : null,
      enabled: profile.enabled,
    })
  );
}

/**
 * Deterministic layout/cache key string — never uses object identity alone.
 */
export function buildEngravingLayoutCacheKey(
  input: EngravingLayoutCacheKeyInput
): string {
  return contentHash(
    JSON.stringify({
      layoutProfileId: String(input.layoutProfileId),
      directiveCollectionHash: input.directiveCollectionHash,
      pageTemplateId: input.pageTemplateId
        ? String(input.pageTemplateId)
        : null,
      visibilityPolicyHash: input.visibilityPolicyHash,
      spacingPolicyHash: input.spacingPolicyHash,
      horizontalWidthPolicyHash: input.horizontalWidthPolicyHash,
      groupBarlinePolicyHash: input.groupBarlinePolicyHash,
      multimeasureRestPolicyHash: input.multimeasureRestPolicyHash,
      musicalContentRevision: input.musicalContentRevision,
      scoreEventContextRevision: input.scoreEventContextRevision,
      instrumentTopologyRevision: input.instrumentTopologyRevision,
      orchestralSemanticsContextHash:
        input.orchestralSemanticsContextHash ?? null,
    })
  );
}

export function familyPolicyHash(
  directives: readonly EngravingDirective[] | undefined,
  family: EngravingDirective["family"]
): string {
  return hashEngravingDirectiveCollection(
    (directives ?? []).filter((d) => d.family === family)
  );
}
