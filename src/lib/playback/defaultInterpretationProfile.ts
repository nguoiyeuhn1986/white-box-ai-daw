/**
 * Phase 6.3 — Default provider-neutral interpretation profile.
 */

import type { ArticulationKind } from "@/types/expressiveMarks";
import { asPlaybackInterpretationProfileId } from "./interpretationIdentity";
import type {
  ArticulationInterpretationMap,
  ArticulationPerformanceParams,
  HairpinEndpointPolicy,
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
      category: "staccato",
      gateRatio: 0.5,
      attackEmphasis: 1,
      releaseBehavior: "cut",
      durationScale: 0.5,
      attackDelayRatio: 0,
      sustainHold: 0.2,
      accentGain: 1,
      preferredCapability: "detached",
    }),
    staccatissimo: art({
      category: "staccatissimo",
      gateRatio: 0.25,
      attackEmphasis: 1,
      releaseBehavior: "cut",
      durationScale: 0.25,
      attackDelayRatio: 0,
      sustainHold: 0.1,
      accentGain: 1,
      preferredCapability: "detached",
    }),
    tenuto: art({
      category: "tenuto",
      gateRatio: 1,
      attackEmphasis: 1,
      releaseBehavior: "sustain",
      durationScale: 1,
      attackDelayRatio: 0,
      sustainHold: 1,
      accentGain: 1,
      preferredCapability: "sustain",
    }),
    accent: art({
      category: "accent",
      gateRatio: 0.9,
      attackEmphasis: 1.25,
      releaseBehavior: "normal",
      durationScale: 0.9,
      attackDelayRatio: 0,
      sustainHold: 0.85,
      accentGain: 1.25,
      preferredCapability: "accent",
    }),
    marcato: art({
      category: "marcato",
      gateRatio: 0.75,
      attackEmphasis: 1.4,
      releaseBehavior: "cut",
      durationScale: 0.75,
      attackDelayRatio: 0,
      sustainHold: 0.7,
      accentGain: 1.4,
      preferredCapability: "marcato",
    }),
    fermata: art({
      category: "fermata",
      gateRatio: 1.5,
      attackEmphasis: 1,
      releaseBehavior: "sustain",
      durationScale: 1.5,
      attackDelayRatio: 0,
      sustainHold: 1,
      accentGain: 1,
      preferredCapability: "fermata",
    }),
  });

export const DEFAULT_HAIRPIN_ENDPOINT_POLICY: HairpinEndpointPolicy =
  Object.freeze({
    missingStartExpression: 0.35,
    missingEndExpression: 0.75,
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
  arpeggioMaxSpreadMs: 120,
  glissandoCurve: "linear",
  glissandoSupported: true,
});

export function createDefaultInterpretationProfile(): PlaybackInterpretationProfile {
  return Object.freeze({
    id: asPlaybackInterpretationProfileId("default-neutral"),
    name: "Default Neutral",
    dynamicCurve: createDefaultDynamicResponseCurve(),
    hairpinEndpointPolicy: DEFAULT_HAIRPIN_ENDPOINT_POLICY,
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
): ArticulationPerformanceParams {
  let result: ArticulationPerformanceParams = art({
    category: "normal",
    gateRatio: 1,
    attackEmphasis: 1,
    releaseBehavior: "normal",
    durationScale: 1,
    attackDelayRatio: 0,
    sustainHold: 1,
    accentGain: 1,
  });

  for (const kind of kinds) {
    const mapped = mappings[kind];
    if (!mapped) {
      if (kind === "staccato")
        result = {
          ...result,
          gateRatio: Math.min(result.gateRatio, timingPolicy.staccatoDurationRatio),
          durationScale: Math.min(result.durationScale, timingPolicy.staccatoDurationRatio),
        };
      else if (kind === "staccatissimo")
        result = {
          ...result,
          gateRatio: Math.min(
            result.gateRatio,
            timingPolicy.staccatissimoDurationRatio
          ),
          durationScale: Math.min(
            result.durationScale,
            timingPolicy.staccatissimoDurationRatio
          ),
        };
      else if (kind === "fermata")
        result = {
          ...result,
          gateRatio: Math.max(result.gateRatio, timingPolicy.fermataHoldRatio),
          durationScale: Math.max(result.durationScale, timingPolicy.fermataHoldRatio),
        };
      continue;
    }
    result = art({
      category: mapped.category,
      gateRatio: Math.min(result.gateRatio, mapped.gateRatio),
      attackEmphasis: Math.max(result.attackEmphasis, mapped.attackEmphasis),
      releaseBehavior: mapped.releaseBehavior,
      durationScale: Math.min(result.durationScale, mapped.durationScale),
      attackDelayRatio: Math.max(result.attackDelayRatio, mapped.attackDelayRatio),
      sustainHold: Math.min(result.sustainHold, mapped.sustainHold),
      accentGain: Math.max(result.accentGain, mapped.accentGain),
      preferredCapability: mapped.preferredCapability,
    });
  }

  return result;
}
