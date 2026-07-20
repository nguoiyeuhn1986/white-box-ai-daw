/**
 * Phase 6.3 — Validate interpretation profile (provider-neutral constraints).
 */

import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { PlaybackInterpretationProfile } from "./interpretationTypes";

export function validateInterpretationProfile(
  profile: PlaybackInterpretationProfile
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];

  if (!profile.id || !profile.name) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_PROFILE_INVALID,
        "error",
        "Interpretation profile requires id and name",
        [String(profile.id)]
      )
    );
  }

  const forbiddenKeys = [
    "keySwitch",
    "pluginParameter",
    "sampleFilename",
    "deviceHandle",
    "vst",
  ];
  const serialized = JSON.stringify(profile).toLowerCase();
  for (const key of forbiddenKeys) {
    if (serialized.includes(key)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_PROFILE_INVALID,
          "error",
          `Profile must not contain library-specific key "${key}"`,
          [String(profile.id)]
        )
      );
    }
  }

  const {
    timingPolicy,
    legatoPolicy,
    ornamentPolicy,
    hairpinEndpointPolicy,
    dynamicCurve,
  } = profile;

  if (
    dynamicCurve.minExpression < 0 ||
    dynamicCurve.maxExpression > 1 ||
    dynamicCurve.minExpression >= dynamicCurve.maxExpression
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_PROFILE_INVALID,
        "error",
        "Dynamic curve bounds must satisfy 0 <= min < max <= 1",
        [String(profile.id)]
      )
    );
  }

  if (
    hairpinEndpointPolicy.missingStartExpression < 0 ||
    hairpinEndpointPolicy.missingStartExpression > 1 ||
    hairpinEndpointPolicy.missingEndExpression < 0 ||
    hairpinEndpointPolicy.missingEndExpression > 1
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_PROFILE_INVALID,
        "error",
        "Hairpin endpoint policy expressions must be in [0, 1]",
        [String(profile.id)]
      )
    );
  }

  if (
    timingPolicy.staccatoDurationRatio <= 0 ||
    timingPolicy.staccatoDurationRatio > 1 ||
    timingPolicy.staccatissimoDurationRatio <= 0 ||
    timingPolicy.staccatissimoDurationRatio > 1
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_PROFILE_INVALID,
        "error",
        "Timing policy duration ratios must be in (0, 1]",
        [String(profile.id)]
      )
    );
  }

  if (
    legatoPolicy.slurOverlapRatio < 0 ||
    legatoPolicy.slurOverlapRatio > 0.5
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_PROFILE_INVALID,
        "error",
        "Slur overlap ratio must be in [0, 0.5]",
        [String(profile.id)]
      )
    );
  }

  if (
    ornamentPolicy.tremoloRateHz <= 0 ||
    ornamentPolicy.arpeggioSpreadMs < 0 ||
    ornamentPolicy.arpeggioMaxSpreadMs <= 0
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_PROFILE_INVALID,
        "error",
        "Ornament policy rates must be positive",
        [String(profile.id)]
      )
    );
  }

  return diagnostics;
}

export function interpretationProfileIsProviderNeutral(
  profile: PlaybackInterpretationProfile
): boolean {
  return validateInterpretationProfile(profile).every((d) => d.severity !== "error");
}
