import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveVirtualSystemWindowFromPixels } from "@/lib/engraving/virtualSystemWindow";
import type { VirtualSystemPlacement } from "@/lib/engraving/virtualizationTypes";

describe("Phase 2E.2 — virtualized continuous surface wiring", () => {
  it("live Continuous path uses VirtualizedContinuousScoreSurface (no giant SVG entry)", () => {
    const renderer = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(renderer).toContain("VirtualizedContinuousScoreSurface");
    expect(renderer).toContain("IncrementalPageScoreSurface");
    expect(renderer).not.toContain("renderOrchestralContinuousScore");
    expect(renderer).not.toContain("renderOrchestralScorePage");

    const pageSurface = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/IncrementalPageScoreSurface.tsx"
      ),
      "utf8"
    );
    expect(pageSurface).toContain('data-orchestral-surface="page"');
  });

  it("per-system Continuous draw helper applies an isolated artifact", () => {
    const systemRenderer = readFileSync(
      join(
        process.cwd(),
        "src/lib/engraving/vexflow/vexflowContinuousSystemRenderer.ts"
      ),
      "utf8"
    );
    expect(systemRenderer).toContain("renderOrchestralContinuousSystem");
    expect(systemRenderer).toContain("renderOrchestralSystemArtifact");
    expect(systemRenderer).toContain("applyOrchestralSystemArtifact");
  });

  it("surface uses passive scroll + rAF + virtual window + absolute slots", () => {
    const surface = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/VirtualizedContinuousScoreSurface.tsx"
      ),
      "utf8"
    );
    expect(surface).toContain("passive: true");
    expect(surface).toContain("requestAnimationFrame");
    expect(surface).toContain("resolveVirtualSystemWindowFromPixels");
    expect(surface).toContain('data-virtual-system-slot="true"');
    expect(surface).toContain("position: \"absolute\"");
    expect(surface).toContain("data-virtualized-continuous");
  });

  it("virtual window still resolves overscan mounts for continuous scroll math", () => {
    const systems: VirtualSystemPlacement[] = Array.from(
      { length: 8 },
      (_, i) => ({
        systemId: `sys-${i}`,
        systemIndex: i,
        y: i * 200,
        height: 180,
      })
    );
    const window = resolveVirtualSystemWindowFromPixels({
      systems,
      scrollTopPx: 400,
      viewportHeightPx: 300,
      zoom: 1,
      overscan: 1,
    });
    expect(window.empty).toBe(false);
    if (window.empty) return;
    expect(window.visibleStartIndex).toBeGreaterThanOrEqual(1);
    expect(window.startIndex).toBeLessThanOrEqual(window.visibleStartIndex);
    expect(window.endIndex).toBeGreaterThanOrEqual(window.visibleEndIndex);
  });
});
