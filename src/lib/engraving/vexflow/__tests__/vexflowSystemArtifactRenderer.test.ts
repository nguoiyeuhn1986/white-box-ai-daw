import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildStringOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import { buildEngravedSystemPlans } from "@/lib/engraving/engravedSystemPlan";
import { buildContinuousViewLayout } from "@/lib/engraving/continuousViewLayout";
import {
  renderOrchestralSystemArtifact,
  type RenderOrchestralSystemArtifactInput,
} from "@/lib/engraving/vexflow/vexflowSystemArtifactRenderer";
import { isSafeOrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";

const ENABLED = { useOrchestralScoreRenderer: true } as const;

vi.mock("vexflow", () => ({
  Renderer: class {
    static Backends = { SVG: "svg" };

    constructor(host: { svgMarkup?: string }) {
      host.svgMarkup = '<svg width="1100" height="320"></svg>';
    }

    resize() {}

    getContext() {
      return {
        setFillStyle() {},
        setStrokeStyle() {},
      };
    }
  },
}));

vi.mock("@/lib/engraving/vexflow/vexflowSystemRenderer", () => ({
  renderOrchestralSystem: () => ({
    height: 320,
    staffYs: [],
    diagnostic: null,
  }),
}));

vi.mock("@/lib/engraving/vexflow/vexflowPageRenderer", () => ({
  resolveOrchestralTimeSignature: () => "4/4",
}));

beforeAll(() => {
  Object.assign(globalThis, {
    document: {
      createElement: () => {
        const host: {
          innerHTML: string;
          svgMarkup?: string;
          querySelector: (selector: string) => { outerHTML: string } | null;
        } = {
          innerHTML: "",
          querySelector: (selector) =>
            selector === "svg" && host.svgMarkup
              ? { outerHTML: host.svgMarkup }
              : null,
        };
        return host;
      },
    },
  });
});

function buildInput(): RenderOrchestralSystemArtifactInput {
  const fixture = buildStringOrchestraFixture();
  const built = buildOrchestralRenderModel(fixture, ENABLED, {
    mode: "fullScore",
    pitchDisplay: "concert",
  });
  if (!built.ok) throw new Error("fixture render model failed");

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
  const engraved = systems[0];
  const placement = layout.systems[0];
  if (!engraved || !placement) throw new Error("fixture system plan missing");

  return {
    engraved,
    placement,
    model: built.model,
    notesByStaff,
    documentMeasures: fixture.orchestralDocument.timeline.measures,
    layoutWidth: layout.width,
    timeSignature: "4/4",
  };
}

describe("renderOrchestralSystemArtifact", () => {
  it("returns an isolated, serializable SVG artifact", () => {
    const artifact = renderOrchestralSystemArtifact(buildInput());

    expect(artifact.svgMarkup).toContain("<svg");
    expect(artifact.diagnostics).toBeNull();
    expect(artifact.noteCount).toBeGreaterThanOrEqual(0);
    expect(Object.keys(artifact).sort()).toEqual([
      "diagnostics",
      "height",
      "noteCount",
      "svgMarkup",
      "systemId",
      "width",
    ]);
    expect("nodeType" in artifact).toBe(false);
    expect(isSafeOrchestralSystemArtifact(artifact)).toBe(true);
    expect(JSON.parse(JSON.stringify(artifact))).toEqual(artifact);
  });

  it("returns diagnostics without rendering for an empty model", () => {
    const input = buildInput();
    const artifact = renderOrchestralSystemArtifact({
      ...input,
      model: { ...input.model, staves: [] },
    });

    expect(artifact.svgMarkup).toBe("");
    expect(artifact.noteCount).toBe(0);
    expect(artifact.diagnostics?.code).toBe("INVALID_RENDER_MODEL");
    expect(isSafeOrchestralSystemArtifact(artifact)).toBe(true);
  });
});
