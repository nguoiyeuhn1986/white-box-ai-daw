/**
 * Phase 6.3 — Default provider-neutral interpretation profile.
 */

import type { ArticulationKind } from "@/types/expressiveMarks";
import { asPlaybackInterpretationProfileId } from "./interpretationIdentity";
import type {
  ArticulationInterpretationMap,
  ArticulationPerformanceParams,
  PlaybackInterpretationProfile,
  PlaybackLegatoPolicy,
  PlaybackOrnamentPolicy,
  PlaybackTimingPolicy,
} from "./interpretationTypes";
import { createDefaultDynamicResponseCurve } from "./dynamicInterpretation";

function art(
  params: ArticulationPerformanceParams
): ArticulationPerformanceParams {
  return Object.freeze(params);
}

const DEFAULT_ARTICULATION_MAPPINGS: ArticulationInterpretationMap =
  Object.freeze({
    staccato: art({
      durationScale: 0.5,
      attackDelayRatio: 0,
      sustainHold: 0.2,
      accentGain: 1,
    }),
    staccatissimo: art({
      durationScale: 0.25,
      attackDelayRatio: 0,
      sustainHold: 0.1,
      accentGain: 1,
    }),
    tenuto: art({
      durationScale: 1,
      attackDelayRatio: 0,
      sustainHold: 1,
      accentGain: 1,
    }),
    accent: art({
      durationScale: 0.9,
      attackDelayRatio: 0,
      sustainHold: 0.85,
      accentGain: 1.25,
    }),
    marcato: art({
      durationScale: 0.75,
      attackDelayRatio: 0,
      sustainHold: 0.7,
      accentGain: 1.4,
    }),
    fermata: art({
      durationScale: 1.5,
      attackDelayRatio: 0,
      sustainHold: 1,
      accentGain: 1,
    }),
  });

export const DEFAULT_TIMING_POLICY: PlaybackTimingPolicy = Object.freeze({
  staccatoDurationRatio: 0.5,
  staccatissimoDurationRatio: 0.25,
  fermataHoldRatio: 1.5,
  tupletStrict: true,
});

export const DEFAULT_LEGATO_POLICY: PlaybackLegatoPolicy = Object.freeze({
  tieSustain: true,
  slurOverlapRatio: 0.05,
  slurPortamento: false,
});

export const DEFAULT_ORNAMENT_POLICY: PlaybackOrnamentPolicy = Object.freeze({
  tremoloRateHz: 8,
  arpeggioSpreadMs: 40,
  glissandoCurve: "linear",
});

export function createDefaultInterpretationProfile(): PlaybackInterpretationProfile {
  return Object.freeze({
    id: asPlaybackInterpretationProfileId("default-neutral"),
    name: "Default Neutral",
    dynamicCurve: createDefaultDynamicResponseCurve(),
    articulationMappings: DEFAULT_ARTICULATION_MAPPINGS,
    timingPolicy: DEFAULT_TIMING_POLICY,
    legatoPolicy: DEFAULT_LEGATO_POLICY,
    ornamentPolicy: DEFAULT_ORNAMENT_POLICY,
  });
}

export function applyArticulationMappings(
  kinds: readonly ArticulationKind[],
  mappings: ArticulationInterpretationMap,
  timingPolicy: PlaybackTimingPolicy
): {
  durationScale: number;
  attackDelayRatio: number;
  sustainHold: number;
  accentGain: number;
} {
  let durationScale = 1;
  let attackDelayRatio = 0;
  let sustainHold = 1;
  let accentGain = 1;

  for (const kind of kinds) {
    const mapped = mappings[kind];
    if (!mapped) {
      if (kind === "staccato") durationScale = Math.min(durationScale, timingPolicy.staccatoDurationRatio);
      else if (kind === "staccatissimo")
        durationScale = Math.min(durationScale, timingPolicy.staccatissimoDurationRatio);
      else if (kind === "fermata")
        durationScale = Math.max(durationScale, timingPolicy.fermataHoldRatio);
      continue;
    }
    durationScale = Math.min(durationScale, mapped.durationScale);
    attackDelayRatio = Math.max(attackDelayRatio, mapped.attackDelayRatio);
    sustainHold = Math.min(sustainHold, mapped.sustainHold);
    accentGain = Math.max(accentGain, mapped.accentGain);
  }

  return Object.freeze({
    durationScale,
    attackDelayRatio,
    sustainHold,
    accentGain,
  });
}
