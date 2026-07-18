/**
 * Phase 3J.9 — Current Part layout profile resolution (no musical content copy).
 */

import type { InstrumentId, LayoutProfileId } from "@/types/orchestralScore";
import type {
  EngravingDirective,
  LayoutProfile,
  PageTemplate,
} from "@/lib/engravingLayoutEditing";
import { resolveLayoutProfileForSurface } from "@/lib/engravingLayoutEditing";

export type CurrentPartLayoutView = {
  layoutProfile: LayoutProfile | null;
  layoutProfileId: LayoutProfileId | null;
  pageTemplate: PageTemplate | null;
  profileDirectives: readonly EngravingDirective[];
  noCopiedMusicalContent: true;
  isolatedFromFullScore: true;
};

export function resolveCurrentPartLayoutView(input: {
  layoutProfiles: readonly LayoutProfile[] | undefined;
  engravingDirectives: readonly EngravingDirective[] | undefined;
  pageTemplates: readonly PageTemplate[] | undefined;
  projectInstrumentId: InstrumentId;
}): CurrentPartLayoutView {
  const resolved = resolveLayoutProfileForSurface({
    profiles: input.layoutProfiles ?? [],
    surface: "currentPart",
    projectInstrumentId: input.projectInstrumentId,
  });
  const profile = resolved.ok ? resolved.profile ?? null : null;
  const profileId = profile?.id ?? null;
  const pageTemplate =
    profile?.pageTemplateId && input.pageTemplates
      ? (input.pageTemplates.find(
          (t) => String(t.id) === String(profile.pageTemplateId)
        ) ?? null)
      : null;
  const profileDirectives = profileId
    ? (input.engravingDirectives ?? []).filter(
        (d) => String(d.layoutProfileId) === String(profileId)
      )
    : [];

  return {
    layoutProfile: profile,
    layoutProfileId: profileId,
    pageTemplate,
    profileDirectives,
    noCopiedMusicalContent: true,
    isolatedFromFullScore: true,
  };
}

/**
 * Drop or disable part profiles whose project instrument was removed.
 * Does not remint IDs; does not copy musical content.
 */
export function cleanupPartProfilesForRemovedInstrument(input: {
  layoutProfiles: readonly LayoutProfile[];
  engravingDirectives: readonly EngravingDirective[];
  removedInstrumentId: InstrumentId;
}): {
  layoutProfiles: LayoutProfile[];
  engravingDirectives: EngravingDirective[];
  removedProfileIds: string[];
} {
  const removedProfileIds: string[] = [];
  const layoutProfiles = input.layoutProfiles.filter((p) => {
    if (
      p.target.type === "part" &&
      String(p.target.projectInstrumentId) ===
        String(input.removedInstrumentId)
    ) {
      removedProfileIds.push(String(p.id));
      return false;
    }
    return true;
  });
  const removed = new Set(removedProfileIds);
  const engravingDirectives = input.engravingDirectives.filter(
    (d) => !removed.has(String(d.layoutProfileId))
  );
  return { layoutProfiles, engravingDirectives, removedProfileIds };
}
