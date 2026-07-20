/**
 * Phase 5.6 — Deterministic density and family-balance targets by texture profile.
 */

import type { GenerationTextureProfile } from "./types";
import type {
  FamilyBalanceTarget,
  OrchestrationTextureType,
} from "./textureTypes";
import { textureAssignmentBudget } from "./textureAssignmentPolicy";

export type TextureDensityPolicy = {
  profile: GenerationTextureProfile;
  /** Target independent active lines (not raw note count). */
  defaultDensityTarget: number;
  minDensity: number;
  maxDensity: number;
  familyBalance: FamilyBalanceTarget;
  defaultTextureType: OrchestrationTextureType;
  maxChurnDefault: number;
};

const FAMILY: Record<GenerationTextureProfile, FamilyBalanceTarget> = {
  transparent: Object.freeze({
    woodwinds: 0.35,
    brass: 0,
    percussion: 0,
    keyboards: 0,
    harp: 0,
    strings: 0.65,
    choir: 0,
  }),
  chamber: Object.freeze({
    woodwinds: 0.4,
    brass: 0.05,
    percussion: 0,
    keyboards: 0.05,
    harp: 0.05,
    strings: 0.45,
    choir: 0,
  }),
  balanced: Object.freeze({
    woodwinds: 0.25,
    brass: 0.15,
    percussion: 0.05,
    keyboards: 0.05,
    harp: 0.05,
    strings: 0.45,
    choir: 0,
  }),
  symphonic: Object.freeze({
    woodwinds: 0.2,
    brass: 0.2,
    percussion: 0.05,
    keyboards: 0.05,
    harp: 0.05,
    strings: 0.45,
    choir: 0,
  }),
  tutti: Object.freeze({
    woodwinds: 0.2,
    brass: 0.2,
    percussion: 0.1,
    keyboards: 0.05,
    harp: 0.05,
    strings: 0.35,
    choir: 0.05,
  }),
};

const DEFAULT_TYPE: Record<GenerationTextureProfile, OrchestrationTextureType> =
  {
    transparent: "monody",
    chamber: "melodyAccompaniment",
    balanced: "homophonic",
    symphonic: "polyphonic",
    tutti: "tutti",
  };

export function resolveTextureDensityPolicy(
  profile: GenerationTextureProfile,
  opts?: { choirSupported?: boolean; sourcePeakLines?: number }
): TextureDensityPolicy {
  const budget = textureAssignmentBudget(profile);
  const family = { ...FAMILY[profile] };
  if (!opts?.choirSupported) {
    family.choir = 0;
  }
  const sourcePeak = opts?.sourcePeakLines ?? 1;
  const minDensity = profile === "transparent" ? 1 : Math.min(2, sourcePeak);
  const maxDensity = Math.min(
    budget.maxInstruments,
    Math.max(minDensity, sourcePeak + (profile === "tutti" ? 4 : 2))
  );
  let defaultDensityTarget = Math.min(
    budget.maxInstruments,
    Math.max(minDensity, Math.round((minDensity + maxDensity) / 2))
  );
  if (profile === "transparent") defaultDensityTarget = Math.min(2, maxDensity);
  if (profile === "chamber") defaultDensityTarget = Math.min(4, maxDensity);
  if (profile === "balanced") defaultDensityTarget = Math.min(6, maxDensity);
  if (profile === "symphonic") defaultDensityTarget = Math.min(10, maxDensity);
  if (profile === "tutti") defaultDensityTarget = maxDensity;

  return Object.freeze({
    profile,
    defaultDensityTarget,
    minDensity,
    maxDensity,
    familyBalance: Object.freeze(family),
    defaultTextureType: DEFAULT_TYPE[profile],
    maxChurnDefault:
      profile === "transparent" || profile === "chamber"
        ? 2
        : profile === "balanced"
          ? 3
          : 4,
  });
}

export function mapSourceKindToTextureType(
  kind: SourceTextureKind | undefined,
  fallback: OrchestrationTextureType
): OrchestrationTextureType {
  switch (kind) {
    case "monophonic":
      return "monody";
    case "melodyAccompaniment":
      return "melodyAccompaniment";
    case "homophonic":
      return "homophonic";
    case "polyphonic":
      return "polyphonic";
    case "mixed":
      return fallback;
    default:
      return fallback;
  }
}

type SourceTextureKind =
  | "monophonic"
  | "melodyAccompaniment"
  | "homophonic"
  | "polyphonic"
  | "mixed";

/** Stable family key used for balance planning (harp folded into keyboards bucket when absent). */
export function familyBalanceKey(
  family: string
): keyof FamilyBalanceTarget | null {
  switch (family) {
    case "woodwinds":
      return "woodwinds";
    case "brass":
      return "brass";
    case "percussion":
      return "percussion";
    case "keyboard":
      return "keyboards";
    case "harp":
      return "harp";
    case "strings":
      return "strings";
    case "choir":
      return "choir";
    default:
      return null;
  }
}
