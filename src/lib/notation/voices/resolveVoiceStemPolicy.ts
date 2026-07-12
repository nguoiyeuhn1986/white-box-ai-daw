import type { VoiceOrdinal, VoiceStemPolicy } from "@/lib/notation/voices/types";
import type {
  VoiceRenderDiagnostic,
  VoiceRenderStemDirection,
} from "@/lib/notation/voices/partVoiceRenderTypes";

export type ResolveVoiceStemPolicyInput = {
  ordinal: VoiceOrdinal;
  stemPolicy: VoiceStemPolicy;
  /** How many distinct voices have content on this staff/measure. */
  activeVoiceCountOnStaff: number;
  voiceId?: string;
  staffId?: string;
  measureIndex?: number;
};

export type ResolveVoiceStemPolicyResult = {
  direction: VoiceRenderStemDirection;
  diagnostic?: VoiceRenderDiagnostic;
};

/**
 * Resolve engraved stem direction for a notation voice.
 * - Explicit up/down wins.
 * - Single active voice → auto (VexFlow pitch-based).
 * - Multiple voices → Voice 1/3 up, Voice 2/4 down (conservative).
 */
export function resolveVoiceStemPolicy(
  input: ResolveVoiceStemPolicyInput
): ResolveVoiceStemPolicyResult {
  if (input.stemPolicy === "up" || input.stemPolicy === "down") {
    return { direction: input.stemPolicy };
  }

  if (input.activeVoiceCountOnStaff <= 1) {
    return { direction: "auto" };
  }

  const direction: VoiceRenderStemDirection =
    input.ordinal === 1 || input.ordinal === 3 ? "up" : "down";

  return { direction };
}

/**
 * Flag conflicting explicit stem policies among simultaneous voices on one staff.
 */
export function detectStemPolicyConflicts(input: {
  voices: readonly {
    voiceId: string;
    ordinal: VoiceOrdinal;
    stemPolicy: VoiceStemPolicy;
    staffId: string;
    measureIndex: number;
  }[];
}): VoiceRenderDiagnostic[] {
  const diagnostics: VoiceRenderDiagnostic[] = [];
  type VoiceMeta = (typeof input.voices)[number];
  const byStaffMeasure = new Map<string, VoiceMeta[]>();

  for (const voice of input.voices) {
    const key = `${voice.staffId}::${voice.measureIndex}`;
    const list = byStaffMeasure.get(key) ?? [];
    list.push(voice);
    byStaffMeasure.set(key, list);
  }

  for (const group of byStaffMeasure.values()) {
    if (group.length < 2) continue;
    const explicit = group.filter(
      (voice) => voice.stemPolicy === "up" || voice.stemPolicy === "down"
    );
    if (explicit.length < 2) continue;
    const ups = explicit.filter((voice) => voice.stemPolicy === "up").length;
    if (ups === explicit.length || ups === 0) {
      diagnostics.push({
        code: "VOICE_STEM_POLICY_CONFLICT",
        message: `Multiple voices on staff share the same explicit stem direction`,
        staffId: group[0]?.staffId,
        measureIndex: group[0]?.measureIndex,
      });
    }
  }

  return diagnostics;
}
