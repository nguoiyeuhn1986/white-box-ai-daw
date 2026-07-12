import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";
import type { Note } from "@/types/music";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  RenderGenerationClock,
  commitIfCurrentGeneration,
  runWithGenerationGuard,
} from "@/lib/engraving/renderGenerationToken";
import {
  applySystemCacheInvalidationPlan,
  buildScoreRenderEpoch,
  planSystemCacheInvalidation,
  type ScoreRenderEpoch,
} from "@/lib/engraving/systemRenderInvalidation";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";

function note(partial: Partial<Note> & Pick<Note, "id" | "time" | "pitch">): Note {
  return {
    duration: 1,
    velocity: 80,
    instrument: "violin",
    ...partial,
  };
}

function plan(systemId: string, measures: number[]): EngravedSystemPlan {
  return {
    systemId,
    systemIndex: measures[0] ?? 0,
    startMeasureIndex: measures[0] ?? 0,
    endMeasureIndex: measures[measures.length - 1] ?? 0,
    measureIds: measures.map((index) => asMeasureId(`m${index}`)),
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
    contentHeight: 120,
    topPadding: 8,
    bottomPadding: 8,
    eventDensity: 0,
    isExplicitPageBreakBefore: false,
    isFirstSystemInScore: measures[0] === 0,
  };
}

function model(overrides?: Partial<OrchestralRenderModel>): OrchestralRenderModel {
  return {
    mode: "fullScore",
    pitchDisplay: "concert",
    timeline: { measures: [] },
    staves: [],
    groups: [],
    scoreEvents: [],
    revision: "rev-a",
    warnings: [],
    systemEngravingMeta: {
      voiceIdByNoteId: {},
      displayStaffIdByNoteId: {},
      beamGroupIdByNoteId: {},
      stemPolicyByNoteId: {},
    },
    ...overrides,
  };
}

function epochFrom(input: {
  notes: Note[];
  width?: number;
  zoom?: number;
  revision?: string;
  pitchMode?: "concert" | "transposed";
  systems?: EngravedSystemPlan[];
}): ScoreRenderEpoch {
  const systems = input.systems ?? [
    plan("sys-m0-1", [0, 1]),
    plan("sys-m2-3", [2, 3]),
  ];
  const notesByStaff = new Map([[asStaffId("staff-1"), input.notes]]);
  return buildScoreRenderEpoch({
    systemPlans: systems,
    model: model({
      revision: input.revision ?? "rev-a",
      pitchDisplay: input.pitchMode ?? "concert",
    }),
    notesByStaff,
    documentMeasures: systems.flatMap((system) =>
      system.measureIndices.map((order) => ({
        id: asMeasureId(`m${order}`),
        order,
        implicit: false,
      }))
    ),
    layoutWidth: input.width ?? 1100,
    zoom: input.zoom ?? 1,
    timeSignature: "4/4",
    scoreEventsRevision: input.revision ?? "rev-a",
    measureBeats: 4,
  });
}

function artifact(systemId: string, markup = "<svg />"): OrchestralSystemArtifact {
  return {
    systemId,
    width: 1100,
    height: 100,
    svgMarkup: markup,
    noteCount: 0,
    diagnostics: null,
  };
}

describe("Phase 2E.5 — render generation token", () => {
  it("discards stale output after a newer pass begins", () => {
    const clock = new RenderGenerationClock();
    const pass = clock.beginPass();
    clock.beginPass();
    const result = commitIfCurrentGeneration(clock, pass, { svg: "old" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("stale");
  });

  it("keeps output when generation is still current", () => {
    const clock = new RenderGenerationClock();
    const pass = clock.beginPass();
    const result = runWithGenerationGuard(clock, pass, () => "fresh");
    expect(result).toEqual({ ok: true, value: "fresh", generation: pass });
  });
});

describe("Phase 2E.5 — incremental invalidation", () => {
  it("reuses all systems on zoom-only changes", () => {
    const prev = epochFrom({
      notes: [note({ id: "n1", time: 0, pitch: "C4" })],
      zoom: 1,
    });
    const next = epochFrom({
      notes: [note({ id: "n1", time: 0, pitch: "C4" })],
      zoom: 1.5,
    });
    const plan = planSystemCacheInvalidation(prev, next);
    expect(plan.zoomOnly).toBe(true);
    expect(plan.clearAll).toBe(false);
    expect(plan.invalidateSystemIds).toEqual([]);
    expect(plan.reusableSystemIds).toEqual(["sys-m0-1", "sys-m2-3"]);
  });

  it("invalidates on width changes", () => {
    const prev = epochFrom({
      notes: [note({ id: "n1", time: 0, pitch: "C4" })],
      width: 1100,
    });
    const next = epochFrom({
      notes: [note({ id: "n1", time: 0, pitch: "C4" })],
      width: 1400,
    });
    const plan = planSystemCacheInvalidation(prev, next);
    expect(plan.clearAll).toBe(true);
    expect(plan.reasons).toContain("width");
  });

  it("invalidates only systems affected by note changes", () => {
    const prev = epochFrom({
      notes: [
        note({ id: "n1", time: 0, pitch: "C4" }),
        note({ id: "n2", time: 8, pitch: "E4" }),
      ],
    });
    const next = epochFrom({
      notes: [
        note({ id: "n1", time: 0, pitch: "C4" }),
        note({ id: "n2", time: 8, pitch: "F4" }),
      ],
    });
    const plan = planSystemCacheInvalidation(prev, next);
    expect(plan.clearAll).toBe(false);
    expect(plan.reasons).toContain("notes");
    expect(plan.invalidateSystemIds).toEqual(["sys-m2-3"]);
    expect(plan.reusableSystemIds).toEqual(["sys-m0-1"]);
  });

  it("preserves unaffected cache entries when applying the plan", () => {
    const cache = new SystemRenderCache();
    const prev = epochFrom({
      notes: [
        note({ id: "n1", time: 0, pitch: "C4" }),
        note({ id: "n2", time: 8, pitch: "E4" }),
      ],
    });
    const next = epochFrom({
      notes: [
        note({ id: "n1", time: 0, pitch: "C4" }),
        note({ id: "n2", time: 8, pitch: "G4" }),
      ],
    });

    const keepKey = prev.systems[0]!.cacheKey;
    const dropKey = prev.systems[1]!.cacheKey;
    cache.set(keepKey, artifact("sys-m0-1", "<svg>keep</svg>"));
    cache.set(dropKey, artifact("sys-m2-3", "<svg>drop</svg>"));

    const plan = planSystemCacheInvalidation(prev, next);
    applySystemCacheInvalidationPlan(cache, plan);

    expect(cache.get(keepKey)?.svgMarkup).toBe("<svg>keep</svg>");
    expect(cache.get(dropKey)).toBeUndefined();
  });

  it("falls back to clearAll when stamps change but fingerprints do not", () => {
    const base = epochFrom({
      notes: [note({ id: "n1", time: 0, pitch: "C4" })],
    });
    const spoofed: ScoreRenderEpoch = {
      ...base,
      notesStamp: "h-different-notes-stamp",
      systems: base.systems.map((system) => ({ ...system })),
    };
    const plan = planSystemCacheInvalidation(base, spoofed);
    expect(plan.clearAll).toBe(true);
    expect(plan.reasons.length).toBeGreaterThan(0);
  });
});

describe("Phase 2E.5 — continuous surface wiring", () => {
  it("wires generation guard + cache invalidation into the virtualized surface", () => {
    const surface = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/VirtualizedContinuousScoreSurface.tsx"
      ),
      "utf8"
    );
    expect(surface).toContain("RenderGenerationClock");
    expect(surface).toContain("planSystemCacheInvalidation");
    expect(surface).toContain("commitIfCurrentGeneration");
    expect(surface).toContain("SystemRenderCache");
    expect(surface).toContain("STALE_VIEW_RENDER");
    expect(surface).toContain("renderOrchestralSystemArtifact");
    // Zoom must not drive VexFlow re-engrave dependency alone.
    expect(surface).toContain("CSS zoom-only reuse");
  });
});
