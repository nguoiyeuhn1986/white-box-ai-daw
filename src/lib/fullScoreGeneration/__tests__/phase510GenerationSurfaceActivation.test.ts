/**
 * Phase 5.10 — Full Score generation surface activation.
 *
 * Allowlist exact APPLY only; Part disables initiation; focus guards.
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase510GenerationSurfaceActivation.test.ts
 */

import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FULL_SCORE_GENERATION_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
} from "@/lib/editing/commandBus";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
} from "@/lib/fullScoreMarkEditing/allowlist";
import {
  APPLY_FULL_SCORE_GENERATION_PLAN_V1,
  listFullScoreGenerationUiCommands,
  resetGenerationSessionForTests,
  resolveFullScoreGenerationCommands,
  shouldRouteFullScoreGenerationShortcut,
} from "@/lib/fullScoreGeneration";

const MENU_SRC = join(
  process.cwd(),
  "src/components/notation/FullScoreGenerationMenuSection.tsx"
);
const HOST_SRC = join(
  process.cwd(),
  "src/components/notation/ScoreVoiceContextMenuHost.tsx"
);

describe("Phase 5.10 — generation surface activation", () => {
  beforeEach(() => {
    resetGenerationSessionForTests();
  });

  it("1. Exact allowlist contains only APPLY_FULL_SCORE_GENERATION_PLAN_V1", () => {
    expect(FULL_SCORE_GENERATION_SURFACE_ALLOWLIST).toEqual([
      APPLY_FULL_SCORE_GENERATION_PLAN_V1,
    ]);
    expect(FULL_SCORE_GENERATION_SURFACE_ALLOWLIST).toEqual([
      "APPLY_FULL_SCORE_GENERATION_PLAN_V1",
    ]);
    expect(
      isFullScoreSurfaceMutationAllowed("APPLY_FULL_SCORE_GENERATION_PLAN_V1")
    ).toBe(true);
  });

  it("2. Planning UI actions are NOT in FULL_SCORE_SURFACE_MUTATION_ALLOWLIST", () => {
    const commands = listFullScoreGenerationUiCommands();
    for (const cmd of commands) {
      if (cmd.id === "applyApproved") {
        expect(cmd.commandType).toBe("APPLY_FULL_SCORE_GENERATION_PLAN_V1");
        expect(isFullScoreSurfaceMutationAllowed(cmd.commandType!)).toBe(true);
        continue;
      }
      expect(cmd.commandType === null || cmd.commandType.startsWith("SESSION_")).toBe(
        true
      );
      if (cmd.commandType) {
        expect(isFullScoreSurfaceMutationAllowed(cmd.commandType)).toBe(false);
        expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).not.toContain(
          cmd.commandType
        );
      }
    }
  });

  it("3. Full Score enables initiation; Part disables", () => {
    const full = resolveFullScoreGenerationCommands({
      layoutMode: "full",
      scoreEditorFocused: true,
      hasValidSource: true,
      hasValidDestination: true,
      revisionCurrent: true,
    });
    expect(full.canInitiateGeneration).toBe(true);
    expect(full.generateProposal.enabled).toBe(true);
    expect(full.anyEnabled).toBe(true);

    const part = resolveFullScoreGenerationCommands({
      layoutMode: "part",
      scoreEditorFocused: true,
      hasValidSource: true,
      hasValidDestination: true,
      revisionCurrent: true,
    });
    expect(part.canInitiateGeneration).toBe(false);
    expect(part.generateProposal.enabled).toBe(false);
    expect(part.anyEnabled).toBe(false);
    expect(part.canApply).toBe(false);
  });

  it("4. Focus guards disable generation commands", () => {
    const text = resolveFullScoreGenerationCommands({
      layoutMode: "full",
      scoreEditorFocused: true,
      textOrInspectorFocused: true,
      hasValidSource: true,
      hasValidDestination: true,
    });
    expect(text.anyEnabled).toBe(false);

    const palette = resolveFullScoreGenerationCommands({
      layoutMode: "full",
      scoreEditorFocused: true,
      commandPaletteInputFocused: true,
      hasValidSource: true,
      hasValidDestination: true,
    });
    expect(palette.anyEnabled).toBe(false);

    const modal = resolveFullScoreGenerationCommands({
      layoutMode: "full",
      scoreEditorFocused: true,
      incompatibleModalOwnsSelection: true,
      hasValidSource: true,
      hasValidDestination: true,
    });
    expect(modal.anyEnabled).toBe(false);
  });

  it("5. Keyboard routing false on Part and when focus guards trip", () => {
    expect(
      shouldRouteFullScoreGenerationShortcut({
        action: "generateProposal",
        layoutMode: "full",
        scoreEditorFocused: true,
      })
    ).toBe(true);
    expect(
      shouldRouteFullScoreGenerationShortcut({
        action: "generateProposal",
        layoutMode: "part",
        scoreEditorFocused: true,
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreGenerationShortcut({
        action: "generateProposal",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      })
    ).toBe(false);
    expect(
      shouldRouteFullScoreGenerationShortcut({
        action: "generateProposal",
        layoutMode: "full",
        scoreEditorFocused: false,
      })
    ).toBe(false);
  });

  it("6. No prefix matching — APPLY_FULL_SCORE_* does not allowlist siblings", () => {
    expect(
      isFullScoreSurfaceMutationAllowed("APPLY_FULL_SCORE_GENERATION_PLAN_V2")
    ).toBe(false);
    expect(
      isFullScoreSurfaceMutationAllowed("APPLY_FULL_SCORE_GENERATION")
    ).toBe(false);
    expect(
      isFullScoreSurfaceMutationAllowed("SESSION_GENERATION_GENERATE_PROPOSAL")
    ).toBe(false);
    const policySrc = readFileSync(
      join(process.cwd(), "src/lib/editing/commandBus/policy.ts"),
      "utf8"
    );
    expect(policySrc).toMatch(/\.includes\(/);
    expect(policySrc).not.toMatch(
      /FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.*startsWith/
    );
  });

  it("7. countFullScoreSurfaceAllowlistFromSlices includes generation slice", () => {
    expect(FULL_SCORE_GENERATION_SURFACE_ALLOWLIST.length).toBe(1);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toContain(
      "APPLY_FULL_SCORE_GENERATION_PLAN_V1"
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
    const check = assertFullScoreAllowlistMatchesSlices();
    expect(check.ok).toBe(true);
  });

  it("8. Menu and host wire generation data attributes", () => {
    const menu = readFileSync(MENU_SRC, "utf8");
    expect(menu).toContain('data-full-score-generation-context-menu="true"');
    expect(menu).toContain('data-score-generation-command-palette="true"');
    const host = readFileSync(HOST_SRC, "utf8");
    expect(host).toContain("FullScoreGenerationMenuSection");
    expect(host).toContain("data-full-score-generation-context-menu");
    expect(host).toContain("data-score-generation-command-palette");
  });

  it("9. Apply only when workflowApplyEnabled", () => {
    const blocked = resolveFullScoreGenerationCommands({
      layoutMode: "full",
      scoreEditorFocused: true,
      hasValidSource: true,
      hasValidDestination: true,
      workflowApplyEnabled: false,
    });
    expect(blocked.canApply).toBe(false);
    expect(blocked.applyApproved.enabled).toBe(false);

    const ok = resolveFullScoreGenerationCommands({
      layoutMode: "full",
      scoreEditorFocused: true,
      hasValidSource: true,
      hasValidDestination: true,
      workflowApplyEnabled: true,
    });
    expect(ok.canApply).toBe(true);
    expect(ok.applyApproved.enabled).toBe(true);
  });
});
