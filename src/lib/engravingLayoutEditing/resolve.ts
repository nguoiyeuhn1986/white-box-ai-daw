/**
 * Phase 3J.1 — Resolve layout profile for Full Score / Current Part surfaces.
 */

import type { InstrumentId, LayoutProfileId } from "@/types/orchestralScore";
import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import type { LayoutProfile, LayoutSurfaceKind } from "./types";

export type ResolveLayoutProfileResult = {
  ok: boolean;
  profile: LayoutProfile | null;
  diagnostics: readonly EngravingDiagnostic[];
};

/**
 * Full Score uses the enabled fullScore profile.
 * Current Part uses the enabled part profile for the active project instrument.
 * Never invents a parallel musical document.
 */
export function resolveLayoutProfileForSurface(input: {
  profiles: readonly LayoutProfile[];
  surface: LayoutSurfaceKind;
  projectInstrumentId?: InstrumentId;
  preferredProfileId?: LayoutProfileId;
}): ResolveLayoutProfileResult {
  const enabled = input.profiles.filter((p) => p.enabled);
  if (input.preferredProfileId) {
    const preferred = enabled.find(
      (p) => String(p.id) === String(input.preferredProfileId)
    );
    if (preferred) {
      return {
        ok: true,
        profile: preferred,
        diagnostics: Object.freeze([]),
      };
    }
  }

  if (input.surface === "fullScore") {
    const profile =
      enabled.find(
        (p) => p.kind === "fullScore" && p.target.type === "fullScore"
      ) ?? null;
    if (!profile) {
      // A schema-compatible document may predate persisted layout profiles.
      // Use an ephemeral deterministic default for export/render resolution;
      // this does not write to the canonical document or musical history.
      if (input.profiles.length === 0) {
        return {
          ok: true,
          profile: {
            id: "default-full-score" as LayoutProfileId,
            kind: "fullScore",
            name: "Default Full Score",
            target: { type: "fullScore" },
            enabled: true,
          },
          diagnostics: Object.freeze([]),
        };
      }
      return {
        ok: false,
        profile: null,
        diagnostics: Object.freeze([
          engravingDiagnostic(
            ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_NOT_FOUND,
            "error",
            "No enabled fullScore layout profile"
          ),
        ]),
      };
    }
    return { ok: true, profile, diagnostics: Object.freeze([]) };
  }

  if (!input.projectInstrumentId) {
    return {
      ok: false,
      profile: null,
      diagnostics: Object.freeze([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_TARGET_INVALID,
          "error",
          "Current Part layout resolution requires projectInstrumentId"
        ),
      ]),
    };
  }

  const profile =
    enabled.find(
      (p) =>
        p.kind === "part" &&
        p.target.type === "part" &&
        String(p.target.projectInstrumentId) ===
          String(input.projectInstrumentId)
    ) ?? null;

  if (!profile) {
    return {
      ok: false,
      profile: null,
      diagnostics: Object.freeze([
        engravingDiagnostic(
          ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PROFILE_NOT_FOUND,
          "error",
          "No enabled part layout profile for instrument",
          [String(input.projectInstrumentId)]
        ),
      ]),
    };
  }

  return { ok: true, profile, diagnostics: Object.freeze([]) };
}
