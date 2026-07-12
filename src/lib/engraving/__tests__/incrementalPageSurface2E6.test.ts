import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  isPageMounted,
  isPagePrefetchTarget,
  resolvePageMountWindow,
} from "@/lib/engraving/pageMountWindow";
import { buildPageViewSystemLayout } from "@/lib/engraving/pageSystemLayout";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";
import type { EngravedPagePlan, EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import { RenderGenerationClock } from "@/lib/engraving/renderGenerationToken";
import { warmPageSystemsIntoCache } from "@/lib/engraving/warmPageSystemsCache";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import {
  getSharedOrchestralSystemRenderCache,
  setSharedOrchestralSystemRenderCacheForTests,
} from "@/lib/engraving/sharedSystemRenderCache";

vi.mock("@/lib/engraving/vexflow/vexflowSystemArtifactRenderer", () => ({
  renderOrchestralSystemArtifact: ({
    engraved,
    layoutWidth,
  }: {
    engraved: EngravedSystemPlan;
    layoutWidth: number;
  }) => ({
    systemId: engraved.systemId,
    width: layoutWidth,
    height: engraved.contentHeight,
    svgMarkup: `<svg data-system="${engraved.systemId}"></svg>`,
    noteCount: 0,
    diagnostics: null,
  }),
}));

function systemPlan(
  systemId: string,
  measures: number[],
  height = 120
): EngravedSystemPlan {
  return {
    systemId,
    systemIndex: measures[0] ?? 0,
    startMeasureIndex: measures[0] ?? 0,
    endMeasureIndex: measures[measures.length - 1] ?? 0,
    measureIds: measures.map((order) => asMeasureId(`m${order}`)),
    measureIndices: measures,
    staffLayout: {
      systemIndex: 0,
      nameKind: "full",
      staves: [
        {
          staffId: asStaffId("staff-1"),
          instrumentId: asInstrumentId("inst-1"),
          staffIndex: 0,
          scoreOrder: 0,
          systemStaffIndex: 0,
          clef: "treble",
          label: "Violin I",
          labelKind: "full",
          family: "strings",
          role: "main",
          isFirstStaffOfInstrument: true,
          isLastStaffOfInstrument: true,
          isPairedStaff: false,
        },
      ],
      connectors: [],
      groupBarlineSpans: [],
      validation: { valid: true, warnings: [] },
    },
    contentHeight: height,
    topPadding: 8,
    bottomPadding: 8,
    eventDensity: 0,
    isExplicitPageBreakBefore: false,
    isFirstSystemInScore: measures[0] === 0,
  };
}

describe("Phase 2E.6 — page mount window", () => {
  it("mounts only the current page and prefetches adjacent pages", () => {
    const window = resolvePageMountWindow(2, 6);
    expect(window.mountedPageIndex).toBe(2);
    expect(window.prefetchPageIndices).toEqual([1, 3]);
    expect(isPageMounted(2, window)).toBe(true);
    expect(isPageMounted(1, window)).toBe(false);
    expect(isPagePrefetchTarget(1, window)).toBe(true);
    expect(isPagePrefetchTarget(4, window)).toBe(false);
  });

  it("omits missing neighbors at the ends", () => {
    expect(resolvePageMountWindow(0, 3).prefetchPageIndices).toEqual([1]);
    expect(resolvePageMountWindow(2, 3).prefetchPageIndices).toEqual([1]);
  });
});

describe("Phase 2E.6 — page system layout", () => {
  it("stacks systems and marks the first system on the page", () => {
    const page: EngravedPagePlan = {
      pageIndex: 1,
      systems: [
        systemPlan("sys-a", [4, 5], 100),
        systemPlan("sys-b", [6, 7], 140),
      ],
    };
    const layout = buildPageViewSystemLayout({
      page,
      includeTitleBlock: true,
    });
    expect(layout.titleBlockHeight).toBe(0); // title only on page 0
    expect(layout.systems).toHaveLength(2);
    expect(layout.systems[0]?.isFirstSystemOnPage).toBe(true);
    expect(layout.systems[1]?.isFirstSystemOnPage).toBe(false);
    expect(layout.systems[1]!.y).toBeGreaterThan(layout.systems[0]!.y);
  });
});

describe("Phase 2E.6 — prefetch cancel + shared cache", () => {
  it("aborts warmPageSystemsIntoCache when generation goes stale", () => {
    const cache = new SystemRenderCache();
    const clock = new RenderGenerationClock();
    const generation = clock.beginPass();
    clock.beginPass(); // obsolete the prefetch

    const page: EngravedPagePlan = {
      pageIndex: 0,
      systems: [systemPlan("sys-m0-1", [0, 1])],
    };
    const model: OrchestralRenderModel = {
      mode: "fullScore",
      pitchDisplay: "concert",
      timeline: { measures: [] },
      staves: [],
      groups: [],
      scoreEvents: [],
      revision: "rev",
      warnings: [],
      systemEngravingMeta: {
        voiceIdByNoteId: {},
        displayStaffIdByNoteId: {},
        beamGroupIdByNoteId: {},
        stemPolicyByNoteId: {},
      },
    };

    const result = warmPageSystemsIntoCache({
      page,
      model,
      notesByStaff: new Map(),
      documentMeasures: [],
      cache,
      generation,
      clock,
      layoutWidth: 1100,
    });

    expect(result.stale).toBe(true);
    expect(result.completed).toBe(false);
    expect(cache.getStats().entries).toBe(0);
  });

  it("shares one SystemRenderCache singleton across views", () => {
    const local = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(local);
    expect(getSharedOrchestralSystemRenderCache()).toBe(local);
    setSharedOrchestralSystemRenderCacheForTests(null);
    const again = getSharedOrchestralSystemRenderCache();
    expect(again).toBeInstanceOf(SystemRenderCache);
    expect(again).not.toBe(local);
  });
});

describe("Phase 2E.6 — wiring", () => {
  it("Page View uses IncrementalPageScoreSurface with shared cache + prefetch cancel", () => {
    const renderer = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(renderer).toContain("IncrementalPageScoreSurface");
    expect(renderer).toContain("getSharedOrchestralSystemRenderCache");
    expect(renderer).toContain("systemCache={sharedSystemCacheRef.current}");
    expect(renderer).not.toContain("renderOrchestralScorePage");

    const surface = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/IncrementalPageScoreSurface.tsx"
      ),
      "utf8"
    );
    expect(surface).toContain("resolvePageMountWindow");
    expect(surface).toContain("warmPageSystemsIntoCache");
    expect(surface).toContain("prefetchClockRef");
    expect(surface).toContain('data-incremental-page="true"');
    expect(surface).toContain("data-prefetch-pages");
  });
});
