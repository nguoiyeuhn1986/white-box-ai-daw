import type { SystemRenderCacheStats } from "@/lib/engraving/systemRenderCache";

/** Named QA scenarios for long / dense score validation. */
export type OrchestralPerfScenarioId =
  | "performance-long"
  | "performance-dense"
  | "unspecified";

export type OrchestralRenderPerformanceMetrics = {
  scenario: OrchestralPerfScenarioId;
  viewMode: "page" | "continuous";
  /** Total systems in the score layout. */
  systemCount: number;
  /** Systems currently mounted in the DOM. */
  mountedSystemCount: number;
  cacheHits: number;
  cacheMisses: number;
  /** hits / (hits + misses), or 0 when no lookups yet. */
  cacheHitRate: number;
  cacheEntries: number;
  cacheBytes: number;
  /** Cache bytes + mounted-host overhead estimate. */
  estimatedMemoryBytes: number;
  /** Last paint / warm pass duration in ms. */
  lastPaintMs: number;
  paintCount: number;
  recordedAt: number;
};

export type PerformanceBudget = {
  id: OrchestralPerfScenarioId | "default";
  /** Virtualization must keep mounted systems bounded. */
  maxMountedSystems: number;
  /** Soft ceiling for a mounted-window paint (ms). */
  maxPaintMs: number;
  /** After a warm second pass over the same window. */
  minWarmCacheHitRate: number;
  /** Estimated artifact + host memory. */
  maxEstimatedMemoryBytes: number;
  /** Fixture / layout must be large enough to stress virtualization. */
  minSystemCount: number;
};

export type PerformanceBudgetEvaluation = {
  ok: boolean;
  budgetId: PerformanceBudget["id"];
  violations: string[];
};

export const DEFAULT_ORCHESTRAL_PERFORMANCE_BUDGET: PerformanceBudget = {
  id: "default",
  maxMountedSystems: 12,
  maxPaintMs: 500,
  minWarmCacheHitRate: 0.5,
  maxEstimatedMemoryBytes: 32 * 1024 * 1024,
  minSystemCount: 1,
};

/** Long sparse score: many systems, few notes per system. */
export const PERFORMANCE_LONG_BUDGET: PerformanceBudget = {
  id: "performance-long",
  maxMountedSystems: 10,
  maxPaintMs: 450,
  minWarmCacheHitRate: 0.6,
  maxEstimatedMemoryBytes: 28 * 1024 * 1024,
  minSystemCount: 24,
};

/** Dense score: high note density forces 1 measure/system. */
export const PERFORMANCE_DENSE_BUDGET: PerformanceBudget = {
  id: "performance-dense",
  maxMountedSystems: 10,
  maxPaintMs: 550,
  minWarmCacheHitRate: 0.55,
  maxEstimatedMemoryBytes: 32 * 1024 * 1024,
  minSystemCount: 16,
};

export function budgetForScenario(
  scenario: OrchestralPerfScenarioId
): PerformanceBudget {
  if (scenario === "performance-long") return PERFORMANCE_LONG_BUDGET;
  if (scenario === "performance-dense") return PERFORMANCE_DENSE_BUDGET;
  return DEFAULT_ORCHESTRAL_PERFORMANCE_BUDGET;
}

export function computeCacheHitRate(hits: number, misses: number): number {
  const total = Math.max(0, hits) + Math.max(0, misses);
  if (total === 0) return 0;
  return hits / total;
}

/**
 * Rough memory estimate for QA — not a heap profiler.
 * Includes retained cache bytes plus a per-mounted-slot DOM/SVG overhead.
 */
export function estimateOrchestralRenderMemoryBytes(input: {
  cacheBytes: number;
  mountedSystemCount: number;
  mountedHostOverheadBytes?: number;
}): number {
  const overhead = input.mountedHostOverheadBytes ?? 48 * 1024;
  return (
    Math.max(0, input.cacheBytes) +
    Math.max(0, input.mountedSystemCount) * overhead
  );
}

export function evaluatePerformanceBudgets(
  metrics: Pick<
    OrchestralRenderPerformanceMetrics,
    | "systemCount"
    | "mountedSystemCount"
    | "lastPaintMs"
    | "cacheHitRate"
    | "estimatedMemoryBytes"
    | "paintCount"
  >,
  budget: PerformanceBudget,
  options: { requireWarmHitRate?: boolean } = {}
): PerformanceBudgetEvaluation {
  const violations: string[] = [];

  if (metrics.systemCount < budget.minSystemCount) {
    violations.push(
      `systemCount ${metrics.systemCount} < min ${budget.minSystemCount}`
    );
  }
  if (metrics.mountedSystemCount > budget.maxMountedSystems) {
    violations.push(
      `mountedSystemCount ${metrics.mountedSystemCount} > max ${budget.maxMountedSystems}`
    );
  }
  if (metrics.lastPaintMs > budget.maxPaintMs) {
    violations.push(
      `lastPaintMs ${metrics.lastPaintMs.toFixed(1)} > max ${budget.maxPaintMs}`
    );
  }
  if (metrics.estimatedMemoryBytes > budget.maxEstimatedMemoryBytes) {
    violations.push(
      `estimatedMemoryBytes ${metrics.estimatedMemoryBytes} > max ${budget.maxEstimatedMemoryBytes}`
    );
  }
  const requireWarm =
    options.requireWarmHitRate ?? metrics.paintCount >= 2;
  if (requireWarm && metrics.cacheHitRate < budget.minWarmCacheHitRate) {
    violations.push(
      `cacheHitRate ${metrics.cacheHitRate.toFixed(2)} < min ${budget.minWarmCacheHitRate}`
    );
  }

  return {
    ok: violations.length === 0,
    budgetId: budget.id,
    violations,
  };
}

export function metricsFromCacheStats(
  stats: SystemRenderCacheStats,
  extras: {
    scenario?: OrchestralPerfScenarioId;
    viewMode: "page" | "continuous";
    systemCount: number;
    mountedSystemCount: number;
    lastPaintMs: number;
    paintCount: number;
  }
): OrchestralRenderPerformanceMetrics {
  const cacheHitRate = computeCacheHitRate(stats.hits, stats.misses);
  const estimatedMemoryBytes = estimateOrchestralRenderMemoryBytes({
    cacheBytes: stats.bytes,
    mountedSystemCount: extras.mountedSystemCount,
  });
  return {
    scenario: extras.scenario ?? "unspecified",
    viewMode: extras.viewMode,
    systemCount: extras.systemCount,
    mountedSystemCount: extras.mountedSystemCount,
    cacheHits: stats.hits,
    cacheMisses: stats.misses,
    cacheHitRate,
    cacheEntries: stats.entries,
    cacheBytes: stats.bytes,
    estimatedMemoryBytes,
    lastPaintMs: extras.lastPaintMs,
    paintCount: extras.paintCount,
    recordedAt: Date.now(),
  };
}

/** Mutable sampler used by Continuous / Page surfaces. */
export class OrchestralRenderPerformanceTracker {
  private paintCount = 0;
  private lastSnapshot: OrchestralRenderPerformanceMetrics | null = null;
  private scenario: OrchestralPerfScenarioId = "unspecified";

  setScenario(scenario: OrchestralPerfScenarioId): void {
    this.scenario = scenario;
  }

  getScenario(): OrchestralPerfScenarioId {
    return this.scenario;
  }

  recordPaint(input: {
    viewMode: "page" | "continuous";
    systemCount: number;
    mountedSystemCount: number;
    cacheStats: SystemRenderCacheStats;
    durationMs: number;
  }): OrchestralRenderPerformanceMetrics {
    this.paintCount += 1;
    this.lastSnapshot = metricsFromCacheStats(input.cacheStats, {
      scenario: this.scenario,
      viewMode: input.viewMode,
      systemCount: input.systemCount,
      mountedSystemCount: input.mountedSystemCount,
      lastPaintMs: input.durationMs,
      paintCount: this.paintCount,
    });
    return this.lastSnapshot;
  }

  getSnapshot(): OrchestralRenderPerformanceMetrics | null {
    return this.lastSnapshot;
  }

  reset(): void {
    this.paintCount = 0;
    this.lastSnapshot = null;
  }
}

export function formatPerformanceBadgeLines(
  metrics: OrchestralRenderPerformanceMetrics
): string[] {
  const hitPct = Math.round(metrics.cacheHitRate * 100);
  const memMb = (metrics.estimatedMemoryBytes / (1024 * 1024)).toFixed(1);
  return [
    `sys ${metrics.mountedSystemCount}/${metrics.systemCount} · paint ${metrics.lastPaintMs.toFixed(0)}ms`,
    `cache ${hitPct}% hit · ${metrics.cacheEntries} ent · ~${memMb}MB`,
  ];
}
