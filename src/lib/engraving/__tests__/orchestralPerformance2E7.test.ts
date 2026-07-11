import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildPerformanceDenseFixture,
  buildPerformanceLongFixture,
  PERFORMANCE_DENSE_MEASURE_COUNT,
  PERFORMANCE_LONG_MEASURE_COUNT,
} from "@/lib/engraving/fixtures/performanceScoreFixtures";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import { buildEngravedSystemPlans } from "@/lib/engraving/engravedSystemPlan";
import { buildContinuousViewLayout } from "@/lib/engraving/continuousViewLayout";
import {
  resolveVirtualSystemWindowFromPixels,
  sliceSystemsForWindow,
} from "@/lib/engraving/virtualSystemWindow";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  PERFORMANCE_DENSE_BUDGET,
  PERFORMANCE_LONG_BUDGET,
  OrchestralRenderPerformanceTracker,
  computeCacheHitRate,
  estimateOrchestralRenderMemoryBytes,
  evaluatePerformanceBudgets,
  formatPerformanceBadgeLines,
  metricsFromCacheStats,
} from "@/lib/engraving/orchestralRenderPerformance";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import { resolveDevOrchestralFixtureId } from "@/lib/engraving/devOrchestralRendererOverride";

const ENABLED = { useOrchestralScoreRenderer: true } as const;

function plansForFixture(fixtureId: "performance-long" | "performance-dense") {
  const fixture = getOrchestralFixture(fixtureId);
  const built = buildOrchestralRenderModel(fixture, ENABLED, {
    mode: "fullScore",
    pitchDisplay: "concert",
  });
  if (!built.ok) throw new Error("fixture model failed");
  const notesByStaff = resolveNotesForRender(
    {
      orchestralDocument: fixture.orchestralDocument,
      tracks: fixture.tracks,
    },
    built.model.staves
  );
  const systems = buildEngravedSystemPlans({
    measureCount: fixture.orchestralDocument.timeline.measures.length,
    measures: fixture.orchestralDocument.timeline.measures,
    allNotes: Array.from(notesByStaff.values()).flat(),
    measureBeats: 4,
    renderStaves: built.model.staves,
    groups: fixture.orchestralDocument.groups,
  });
  const layout = buildContinuousViewLayout({
    systemPlans: systems,
    viewportWidth: 1100,
    pageMargins: fixture.orchestralDocument.layoutSettings.pageMargins,
  });
  return { fixture, systems, layout };
}

function fakeArtifact(systemId: string, size = 2000): OrchestralSystemArtifact {
  return {
    systemId,
    width: 1100,
    height: 200,
    svgMarkup: `<svg>${"x".repeat(size)}</svg>`,
    noteCount: 1,
    diagnostics: null,
  };
}

describe("Phase 2E.7 — performance fixtures", () => {
  it("performance-long builds a long sparse score", () => {
    const fixture = buildPerformanceLongFixture();
    expect(fixture.fixtureId).toBe("performance-long");
    expect(fixture.orchestralDocument.timeline.measures.length).toBe(
      PERFORMANCE_LONG_MEASURE_COUNT
    );
  });

  it("performance-dense builds a high-density score", () => {
    const fixture = buildPerformanceDenseFixture();
    expect(fixture.fixtureId).toBe("performance-dense");
    expect(fixture.orchestralDocument.timeline.measures.length).toBe(
      PERFORMANCE_DENSE_MEASURE_COUNT
    );
  });

  it("URL fixture resolver accepts performance scenarios", () => {
    expect(
      resolveDevOrchestralFixtureId({
        nodeEnv: "development",
        search: "?orchestralRenderer=1&orchestralFixture=performance-long",
      })
    ).toBe("performance-long");
    expect(
      resolveDevOrchestralFixtureId({
        nodeEnv: "development",
        search: "?orchestralRenderer=1&orchestralFixture=performance-dense",
      })
    ).toBe("performance-dense");
  });
});

describe("Phase 2E.7 — virtualization budgets for long scores", () => {
  it("keeps mounted systems bounded on performance-long", () => {
    const { systems, layout } = plansForFixture("performance-long");
    expect(systems.length).toBeGreaterThanOrEqual(
      PERFORMANCE_LONG_BUDGET.minSystemCount
    );

    const window = resolveVirtualSystemWindowFromPixels({
      systems: layout.systems,
      scrollTopPx: layout.contentHeight * 0.4,
      viewportHeightPx: 720,
      zoom: 1,
      overscan: 1,
    });
    expect(window.empty).toBe(false);
    if (window.empty) return;

    const mounted = sliceSystemsForWindow(layout.systems, window);
    expect(mounted.length).toBeLessThanOrEqual(
      PERFORMANCE_LONG_BUDGET.maxMountedSystems
    );
    expect(mounted.length).toBeLessThan(systems.length);

    const metrics = metricsFromCacheStats(
      {
        hits: 0,
        misses: mounted.length,
        evictions: 0,
        entries: 0,
        bytes: 0,
        maxEntries: 64,
        byteBudget: 16 * 1024 * 1024,
      },
      {
        scenario: "performance-long",
        viewMode: "continuous",
        systemCount: systems.length,
        mountedSystemCount: mounted.length,
        lastPaintMs: 40,
        paintCount: 1,
      }
    );
    const evaluation = evaluatePerformanceBudgets(
      metrics,
      PERFORMANCE_LONG_BUDGET,
      { requireWarmHitRate: false }
    );
    expect(evaluation.ok).toBe(true);
  });

  it("keeps mounted systems bounded on performance-dense", () => {
    const { systems, layout } = plansForFixture("performance-dense");
    expect(systems.length).toBeGreaterThanOrEqual(
      PERFORMANCE_DENSE_BUDGET.minSystemCount
    );

    const window = resolveVirtualSystemWindowFromPixels({
      systems: layout.systems,
      scrollTopPx: 0,
      viewportHeightPx: 640,
      zoom: 1,
      overscan: 1,
    });
    expect(window.empty).toBe(false);
    if (window.empty) return;
    const mounted = sliceSystemsForWindow(layout.systems, window);
    expect(mounted.length).toBeLessThanOrEqual(
      PERFORMANCE_DENSE_BUDGET.maxMountedSystems
    );
  });
});

describe("Phase 2E.7 — cache hit rate + memory estimates", () => {
  it("computes hit rate and memory estimates", () => {
    expect(computeCacheHitRate(3, 1)).toBe(0.75);
    expect(computeCacheHitRate(0, 0)).toBe(0);
    const bytes = estimateOrchestralRenderMemoryBytes({
      cacheBytes: 2 * 1024 * 1024,
      mountedSystemCount: 4,
      mountedHostOverheadBytes: 48 * 1024,
    });
    expect(bytes).toBe(2 * 1024 * 1024 + 4 * 48 * 1024);
  });

  it("tracker records warm hit rate after repeated paints", () => {
    const cache = new SystemRenderCache();
    const key = "sys-art-v1|sys|c|l|e|1100|concert";
    cache.set(key, fakeArtifact("sys"));
    cache.get(key);
    cache.get(key);
    cache.get("missing");

    const tracker = new OrchestralRenderPerformanceTracker();
    tracker.setScenario("performance-long");
    const first = tracker.recordPaint({
      viewMode: "continuous",
      systemCount: 40,
      mountedSystemCount: 4,
      cacheStats: cache.getStats(),
      durationMs: 30,
    });
    const second = tracker.recordPaint({
      viewMode: "continuous",
      systemCount: 40,
      mountedSystemCount: 4,
      cacheStats: cache.getStats(),
      durationMs: 12,
    });

    expect(second.paintCount).toBe(2);
    expect(second.cacheHitRate).toBeGreaterThanOrEqual(
      PERFORMANCE_LONG_BUDGET.minWarmCacheHitRate
    );
    const evaluation = evaluatePerformanceBudgets(
      second,
      PERFORMANCE_LONG_BUDGET
    );
    expect(evaluation.ok).toBe(true);
    expect(formatPerformanceBadgeLines(first)[0]).toContain("sys 4/40");
  });

  it("flags budget violations when mounted count explodes", () => {
    const metrics = metricsFromCacheStats(
      {
        hits: 10,
        misses: 0,
        evictions: 0,
        entries: 10,
        bytes: 1000,
        maxEntries: 64,
        byteBudget: 16 * 1024 * 1024,
      },
      {
        scenario: "performance-long",
        viewMode: "continuous",
        systemCount: 40,
        mountedSystemCount: 40,
        lastPaintMs: 20,
        paintCount: 2,
      }
    );
    const evaluation = evaluatePerformanceBudgets(
      metrics,
      PERFORMANCE_LONG_BUDGET
    );
    expect(evaluation.ok).toBe(false);
    expect(evaluation.violations.some((v) => v.includes("mountedSystemCount"))).toBe(
      true
    );
  });
});

describe("Phase 2E.7 — wiring", () => {
  it("exposes perf badge + tracker wiring in host/surfaces", () => {
    const host = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/OrchestralScoreRendererHost.tsx"
      ),
      "utf8"
    );
    expect(host).toContain("data-orchestral-perf-badge");
    expect(host).toContain("onPerformanceSample");
    expect(host).toContain("performanceScenario");

    const continuous = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/VirtualizedContinuousScoreSurface.tsx"
      ),
      "utf8"
    );
    expect(continuous).toContain("performanceTracker");
    expect(continuous).toContain("metricsFromCacheStats");
  });
});
