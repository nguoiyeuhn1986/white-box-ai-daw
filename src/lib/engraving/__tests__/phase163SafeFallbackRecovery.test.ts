import { describe, expect, it } from "vitest";
import { resolveFallbackGeometry } from "@/lib/engraving/fallbackGeometry";
import { resolveOrchestralRendererHostState } from "@/components/notation/orchestralRendererHostState";
import { buildStringOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";

describe("Phase 16.3 safe fallback recovery", () => {
  it("clamps malformed fallback dimensions to finite bounds", () => {
    const geometry = resolveFallbackGeometry({
      visibleInstrumentCount: Number.POSITIVE_INFINITY,
      barsPerPage: Number.NaN,
      staveWidth: -100,
      paddingLeft: Number.POSITIVE_INFINITY,
      heightPerInstrument: Number.POSITIVE_INFINITY,
      heightPadding: -10,
    });
    expect(geometry).toEqual({ width: 360, height: 200 });
    expect(Number.isFinite(geometry.width)).toBe(true);
    expect(Number.isFinite(geometry.height)).toBe(true);
  });

  it("keeps an empty valid score on the orchestral path", () => {
    const project = buildStringOrchestraFixture();
    project.tracks = { strings: [], woodwinds: [], brass: [], percussion: [] };
    const state = resolveOrchestralRendererHostState(project, {
      mode: "fullScore",
      pitchDisplay: "concert",
    });
    expect(state.mode).toBe("orchestral");
  });
});
