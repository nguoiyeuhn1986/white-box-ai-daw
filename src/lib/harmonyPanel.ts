import {
  getDefaultHarmonyContainer,
  HARMONY_TOKENS,
  type HarmonyKnowledgeBase,
  type HarmonySystemId,
} from "@/harmony";
import { ASIAN_TRADITION_IDS } from "@/harmony/knowledge/datasets/asian";
import { asianSystemIdFromTradition } from "@/harmony/systems/AsianHarmonySystem";
import type {
  AsianTraditionId,
  HarmonyKnowledgeCategory,
  HarmonyProfileDataset,
  HarmonyProfileId,
} from "@/harmony/knowledge/knowledgeTypes";

export type HarmonyPanelFilter =
  | "all"
  | "western"
  | "church_mode"
  | "pentatonic"
  | "asian";

export const HARMONY_FILTER_LABELS: Record<HarmonyPanelFilter, string> = {
  all: "Tất cả",
  western: "Phương Tây",
  church_mode: "Giáo điệu",
  pentatonic: "Ngũ cung",
  asian: "Châu Á",
};

/** Hồ sơ tri thức → hệ runtime (nếu có) */
export const PROFILE_TO_RUNTIME: Partial<
  Record<HarmonyProfileId, HarmonySystemId>
> = {
  classical: "classical_common_practice",
  functional: "functional",
  jazz: "jazz",
  japanese: "asian_japanese",
  chinese: "asian_chinese",
  vietnamese: "asian_vietnamese",
  indian: "asian_indian",
  arabic: "asian_arabic",
  persian: "asian_persian",
};

export const RUNTIME_SYSTEM_LABELS: Record<HarmonySystemId, string> = {
  classical_common_practice: "Cổ điển (CPP)",
  functional: "Hòa âm chức năng",
  modal: "Giáo điệu (Modal)",
  jazz: "Jazz",
  asian_japanese: "Nhật Bản",
  asian_chinese: "Trung Hoa",
  asian_vietnamese: "Việt Nam",
  asian_indian: "Ấn Độ",
  asian_arabic: "Ả Rập",
  asian_persian: "Ba Tư",
};

export interface HarmonyPanelItem {
  profile: HarmonyProfileDataset;
  runtimeSystemId?: HarmonySystemId;
  selectable: boolean;
}

export interface HarmonyPanelDetail {
  profile: HarmonyProfileDataset;
  runtimeSystemId?: HarmonySystemId;
  progressionPreview: string[];
  cadenceLabel: string;
  scaleLabel: string;
}

function resolveRuntime(profileId: HarmonyProfileId): HarmonySystemId | undefined {
  const direct = PROFILE_TO_RUNTIME[profileId];
  if (direct) return direct;
  if ((ASIAN_TRADITION_IDS as readonly string[]).includes(profileId)) {
    return asianSystemIdFromTradition(profileId as AsianTraditionId);
  }
  return undefined;
}

export function listHarmonyPanelItems(
  filter: HarmonyPanelFilter = "all"
): HarmonyPanelItem[] {
  const kb = getDefaultHarmonyContainer().resolve<HarmonyKnowledgeBase>(
    HARMONY_TOKENS.KnowledgeBase
  );
  const profiles = kb.listAllProfiles();
  const filtered =
    filter === "all"
      ? profiles
      : profiles.filter((p) => p.category === filter);

  return filtered.map((profile) => {
    const runtimeSystemId = resolveRuntime(profile.id as HarmonyProfileId);
    return {
      profile,
      runtimeSystemId,
      selectable: runtimeSystemId !== undefined,
    };
  });
}

export function getHarmonyPanelDetail(
  profileId: HarmonyProfileId,
  key: string
): HarmonyPanelDetail | null {
  const container = getDefaultHarmonyContainer();
  const kb = container.resolve<HarmonyKnowledgeBase>(HARMONY_TOKENS.KnowledgeBase);
  const engine = container.engine;

  let profile: HarmonyProfileDataset;
  try {
    profile = kb.getProfile(profileId);
  } catch {
    return null;
  }

  const runtimeSystemId = resolveRuntime(profileId);
  let progressionPreview: string[] = profile.commonProgressions[0]?.chords ?? [];
  let cadenceLabel = profile.cadences[0]?.labelVi ?? "—";

  if (runtimeSystemId) {
    const system = engine.createSystem(runtimeSystemId);
    const ctx = { key };
    progressionPreview = system.generateProgression(ctx).chords.slice(0, 6);
    cadenceLabel = system.generateCadence(ctx).label;
  }

  return {
    profile,
    runtimeSystemId,
    progressionPreview,
    cadenceLabel,
    scaleLabel: profile.scale.labelVi,
  };
}

export function profileIdForSystem(
  systemId: HarmonySystemId
): HarmonyProfileId | undefined {
  for (const [profileId, runtimeId] of Object.entries(PROFILE_TO_RUNTIME)) {
    if (runtimeId === systemId) return profileId as HarmonyProfileId;
  }
  if (systemId === "modal") return "dorian";
  if (systemId === "classical_common_practice") return "classical";
  return undefined;
}

export function categoryBadge(category: HarmonyKnowledgeCategory): string {
  switch (category) {
    case "western":
      return "Tây";
    case "church_mode":
      return "Giáo điệu";
    case "pentatonic":
      return "Ngũ cung";
    case "asian":
      return "Châu Á";
    default:
      return category;
  }
}
