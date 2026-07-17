/**
 * Phase 3G.9 — Full Score mark surface activation (allowlist + UI wiring).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
} from "@/lib/editing/commandBus";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
  BLOCKED_AMBIGUOUS_MULTI_INSTRUMENT_MARK_OPS,
} from "@/lib/fullScoreMarkEditing";
import { CREATE_TIE_V1, CREATE_SLUR_V1 } from "@/lib/editing/commandBus/fullScoreRelationCommands";
import { ADD_DYNAMIC_V1 } from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import { CREATE_HAIRPIN_V1 } from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import { CREATE_PEDAL_SPAN_V1 } from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloCommands";
import { ADD_ARPEGGIO_V1 } from "@/lib/editing/commandBus/fullScoreArpeggioGlissandoCommands";

describe("Phase 3G.9 mark surface activation", () => {
  it("allowlist matches repository slices (no hardcoded total)", () => {
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
  });

  it("activates relation, expressive, and performance command families", () => {
    for (const cmd of [
      CREATE_TIE_V1,
      CREATE_SLUR_V1,
      ADD_DYNAMIC_V1,
      CREATE_HAIRPIN_V1,
      CREATE_PEDAL_SPAN_V1,
      ADD_ARPEGGIO_V1,
    ]) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("keeps ambiguous multi-instrument create ops listed as blocked", () => {
    expect([...BLOCKED_AMBIGUOUS_MULTI_INSTRUMENT_MARK_OPS]).toEqual([
      "createTie",
      "createSlur",
      "createTuplet",
      "createArpeggio",
      "createGlissando",
    ]);
  });

  it("context menu hosts Full Score mark section via store actions", () => {
    const host = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreVoiceContextMenuHost.tsx"),
      "utf8"
    );
    expect(host).toMatch(/FullScoreMarkMenuSection/);
    expect(host).toMatch(/data-full-score-mark-context-menu/);
    expect(host).toMatch(/data-score-mark-command-palette/);

    const menu = readFileSync(
      join(process.cwd(), "src/components/notation/FullScoreMarkMenuSection.tsx"),
      "utf8"
    );
    expect(menu).toMatch(/store\.applyTieCommand/);
    expect(menu).toMatch(/store\.addDynamicMark/);
    expect(menu).toMatch(/store\.createHairpin/);
    expect(menu).toMatch(/store\.createPedal/);
    expect(menu).not.toMatch(/setScoreState\s*\(/);
  });
});
