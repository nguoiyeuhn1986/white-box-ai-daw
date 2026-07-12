import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SCORE_POINTER_LAYER,
  aiChromeContainerPointerClassName,
  aiChromeInteractivePointerClassName,
  isIllegalScorePointerBlocker,
} from "@/lib/engraving/scorePointerOverlayPolicy";

const root = join(process.cwd(), "src");

describe("Phase 2F.2G — canvas interaction overlay cleanup", () => {
  it("flags transparent full-screen blockers as illegal when open", () => {
    expect(
      isIllegalScorePointerBlocker({
        position: "fixed",
        pointerEvents: "auto",
        coversViewport: true,
        opacity: 0,
        open: true,
      })
    ).toBe(true);
    expect(
      isIllegalScorePointerBlocker({
        position: "fixed",
        pointerEvents: "none",
        coversViewport: true,
        opacity: 0,
        open: true,
      })
    ).toBe(false);
    expect(
      isIllegalScorePointerBlocker({
        position: "fixed",
        pointerEvents: "auto",
        coversViewport: true,
        opacity: 0.4,
        open: true,
      })
    ).toBe(false);
  });

  it("keeps AI chrome container pointer-events none with interactive children opt-in", () => {
    expect(aiChromeContainerPointerClassName()).toContain("pointer-events-none");
    expect(aiChromeContainerPointerClassName()).toContain("overflow-hidden");
    expect(aiChromeInteractivePointerClassName()).toContain("pointer-events-auto");
  });

  it("wires ScoreHarmonySuggestions to AI chrome pointer policy", () => {
    const source = readFileSync(
      join(root, "components/notation/ScoreHarmonySuggestions.tsx"),
      "utf8"
    );
    expect(source).toContain("SCORE_POINTER_LAYER.aiChrome");
    expect(source).toContain("aiChromeContainerPointerClassName");
    expect(source).toContain("aiChromeInteractivePointerClassName");
    expect(source).toContain("overflow-x-hidden");
    expect(aiChromeContainerPointerClassName()).toContain("overflow-hidden");
  });

  it("removes transparent fixed inset-0 menu catchers from TopBar and timeline More menu", () => {
    const topBar = readFileSync(join(root, "components/TopBar.tsx"), "utf8");
    expect(topBar).not.toMatch(/fixed inset-0 z-40/);
    expect(topBar).toContain("pointerdown");

    const grid = readFileSync(
      join(root, "components/workstation/WorkspaceLayoutGrid.tsx"),
      "utf8"
    );
    expect(grid).not.toMatch(/fixed inset-0 z-40/);
    expect(grid).toContain('data-app-ready="true"');
    expect(grid).toContain('data-app-ready="false"');
    expect(grid).toContain("pointer-events-none");
  });

  it("marks NotationScore hit-target and NotationEditor isolation layers", () => {
    const score = readFileSync(
      join(root, "components/notation/NotationScore.tsx"),
      "utf8"
    );
    expect(score).toContain(`data-score-pointer-layer="hit-target"`);

    const editor = readFileSync(
      join(root, "components/notation/NotationEditor.tsx"),
      "utf8"
    );
    expect(editor).toContain("isolate");
    expect(editor).toContain("relative z-0");
    expect(editor).toContain("relative z-20");
  });

  it("defers matchMedia / localStorage hydration away from first paint", () => {
    const moduleProvider = readFileSync(
      join(root, "modules/core/ModuleProvider.tsx"),
      "utf8"
    );
    expect(moduleProvider).toContain("useState(false)");
    expect(moduleProvider).toContain("matchMedia");
    expect(moduleProvider).not.toMatch(
      /useMemo\(\(\)\s*=>\s*\{\s*if \(typeof window/
    );

    const scoreView = readFileSync(
      join(root, "lib/scoreEditorViewStore.ts"),
      "utf8"
    );
    expect(scoreView).toContain("hydrateScoreEditorViewFromStorage");
    expect(scoreView).toMatch(
      /let state: ScoreEditorViewState = \{ \.\.\.DEFAULT_STATE \}/
    );

    const focus = readFileSync(join(root, "lib/composerFocusStore.ts"), "utf8");
    expect(focus).toContain("hydrateComposerFocusFromStorage");
    expect(focus).not.toMatch(
      /if \(typeof localStorage !== "undefined" && readActive\(\)\) \{\s*active = true/
    );

    const panel = readFileSync(join(root, "lib/panelLayoutStore.ts"), "utf8");
    expect(panel).toContain("hydratePanelLayoutFromStorage");
    expect(panel).not.toMatch(
      /if \(typeof localStorage !== "undefined"\) \{\s*layout = readLayout\(\);\s*\}/
    );

    const workspaceView = readFileSync(
      join(root, "lib/workspaceViewStore.ts"),
      "utf8"
    );
    expect(workspaceView).toContain("hydrateWorkspaceViewFromStorage");
    expect(workspaceView).not.toMatch(
      /if \(typeof localStorage !== "undefined"\) \{\s*mode = readMode\(\);\s*\}/
    );
  });

  it("keeps orchestral QA badge off the toolbar (bottom-right, pointer-events none)", () => {
    const host = readFileSync(
      join(root, "components/notation/OrchestralScoreRendererHost.tsx"),
      "utf8"
    );
    expect(host).toContain("data-renderer-qa-badge");
    expect(host).toContain("pointer-events-none");
    expect(host).toContain("absolute bottom-2 right-2");
    expect(host).not.toMatch(/absolute right-2 top-2 z-50/);

    const boundary = readFileSync(
      join(root, "components/notation/ScoreEditorRendererBoundary.tsx"),
      "utf8"
    );
    expect(boundary).toContain("absolute bottom-2 right-2");
    expect(boundary).not.toMatch(/absolute right-2 top-2 z-50/);
  });

  it("exports stable pointer layer tokens", () => {
    expect(SCORE_POINTER_LAYER.hitTarget).toBe("hit-target");
    expect(SCORE_POINTER_LAYER.aiChrome).toBe("ai-chrome");
    expect(SCORE_POINTER_LAYER.appReady).toBe("app-ready");
  });
});
