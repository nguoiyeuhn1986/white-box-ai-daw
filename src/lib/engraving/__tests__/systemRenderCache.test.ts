import { describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";
import type { Note } from "@/types/music";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import {
  SystemRenderCache,
  estimateOrchestralSystemArtifactBytes,
} from "@/lib/engraving/systemRenderCache";
import {
  buildScoreEventStateHash,
  buildSystemContentHash,
  buildSystemLayoutHash,
  buildSystemRenderCacheKey,
  buildSystemRenderCacheKeyFromInputs,
  parseSystemRenderCacheKey,
} from "@/lib/engraving/systemRenderCacheKey";

function note(partial: Partial<Note> & Pick<Note, "id" | "time" | "pitch">): Note {
  return {
    duration: 1,
    velocity: 80,
    instrument: "violin",
    ...partial,
  };
}

function minimalPlan(overrides?: Partial<EngravedSystemPlan>): EngravedSystemPlan {
  return {
    systemId: "sys-m0-1",
    systemIndex: 0,
    startMeasureIndex: 0,
    endMeasureIndex: 1,
    measureIds: [asMeasureId("m0"), asMeasureId("m1")],
    measureIndices: [0, 1],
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
    isFirstSystemInScore: true,
    ...overrides,
  };
}

function artifact(
  overrides?: Partial<OrchestralSystemArtifact>
): OrchestralSystemArtifact {
  return {
    systemId: "sys-m0-1",
    width: 1100,
    height: 320,
    svgMarkup: "<svg></svg>",
    noteCount: 0,
    diagnostics: null,
    ...overrides,
  };
}

describe("systemRenderCacheKey", () => {
  it("builds deterministic keys from content/layout/score-event/width/pitch", () => {
    const notes = [note({ id: "n1", time: 0, pitch: "C4" })];
    const plan = minimalPlan();
    const keyA = buildSystemRenderCacheKeyFromInputs({
      systemId: plan.systemId,
      content: {
        systemId: plan.systemId,
        measureIndices: plan.measureIndices,
        notes,
        measureBeats: 4,
      },
      layout: { engraved: plan },
      scoreEvents: { scoreEvents: [], scoreEventsRevision: "rev-1" },
      width: 1100.4,
      pitchMode: "concert",
    });
    const keyB = buildSystemRenderCacheKeyFromInputs({
      systemId: plan.systemId,
      content: {
        systemId: plan.systemId,
        measureIndices: plan.measureIndices,
        notes: [...notes],
        measureBeats: 4,
      },
      layout: { engraved: plan },
      scoreEvents: { scoreEvents: [], scoreEventsRevision: "rev-1" },
      width: 1100.4,
      pitchMode: "concert",
    });

    expect(keyA).toBe(keyB);
    const parsed = parseSystemRenderCacheKey(keyA);
    expect(parsed).toMatchObject({
      systemId: "sys-m0-1",
      width: 1100,
      pitchMode: "concert",
    });
    expect(parsed?.contentHash).toMatch(/^h[0-9a-f]{8}$/);
    expect(parsed?.layoutHash).toMatch(/^h[0-9a-f]{8}$/);
    expect(parsed?.scoreEventState).toMatch(/^h[0-9a-f]{8}$/);
  });

  it("changes content hash when notes change", () => {
    const base = {
      systemId: "sys-m0-1",
      measureIndices: [0, 1],
      measureBeats: 4,
    };
    const a = buildSystemContentHash({
      ...base,
      notes: [note({ id: "n1", time: 0, pitch: "C4" })],
    });
    const b = buildSystemContentHash({
      ...base,
      notes: [note({ id: "n1", time: 0, pitch: "D4" })],
    });
    expect(a).not.toBe(b);
  });

  it("changes layout hash when staff layout changes", () => {
    const a = buildSystemLayoutHash({ engraved: minimalPlan() });
    const b = buildSystemLayoutHash({
      engraved: minimalPlan({
        staffLayout: {
          ...minimalPlan().staffLayout,
          staves: [
            {
              ...minimalPlan().staffLayout.staves[0]!,
              clef: "bass",
            },
          ],
        },
      }),
    });
    expect(a).not.toBe(b);
  });

  it("changes score-event state hash when revision changes", () => {
    const a = buildScoreEventStateHash({
      scoreEvents: [],
      scoreEventsRevision: "a",
    });
    const b = buildScoreEventStateHash({
      scoreEvents: [],
      scoreEventsRevision: "b",
    });
    expect(a).not.toBe(b);
  });

  it("includes pitch mode and width in the composite key", () => {
    const parts = {
      systemId: "sys-m0-1",
      contentHash: "hcontent1",
      layoutHash: "hlayout1",
      scoreEventState: "hevents1",
      width: 1000,
      pitchMode: "concert" as const,
    };
    const concert = buildSystemRenderCacheKey(parts);
    const transposed = buildSystemRenderCacheKey({
      ...parts,
      pitchMode: "transposed",
    });
    const wider = buildSystemRenderCacheKey({ ...parts, width: 1200 });
    expect(concert).not.toBe(transposed);
    expect(concert).not.toBe(wider);
  });
});

describe("SystemRenderCache LRU", () => {
  it("tracks hit/miss statistics", () => {
    const cache = new SystemRenderCache({ maxEntries: 4, byteBudget: 1024 * 1024 });
    const key = "sys-art-v1|sys|c|l|e|1100|concert";
    expect(cache.get(key)).toBeUndefined();
    expect(cache.getStats().misses).toBe(1);

    cache.set(key, artifact({ svgMarkup: "<svg>a</svg>" }));
    expect(cache.get(key)?.svgMarkup).toBe("<svg>a</svg>");
    expect(cache.getStats()).toMatchObject({ hits: 1, misses: 1, entries: 1 });
  });

  it("evicts least-recently-used entries when over maxEntries", () => {
    const cache = new SystemRenderCache({ maxEntries: 2, byteBudget: 1024 * 1024 });
    cache.set("k1", artifact({ systemId: "1", svgMarkup: "<svg>1</svg>" }));
    cache.set("k2", artifact({ systemId: "2", svgMarkup: "<svg>2</svg>" }));
    // Touch k1 so k2 becomes LRU.
    expect(cache.get("k1")?.systemId).toBe("1");
    cache.set("k3", artifact({ systemId: "3", svgMarkup: "<svg>3</svg>" }));

    expect(cache.has("k2")).toBe(false);
    expect(cache.has("k1")).toBe(true);
    expect(cache.has("k3")).toBe(true);
    expect(cache.getStats().evictions).toBe(1);
  });

  it("evicts by byte budget", () => {
    const cache = new SystemRenderCache({ maxEntries: 10, byteBudget: 800 });
    const large = artifact({
      svgMarkup: "x".repeat(200),
    });
    const bytes = estimateOrchestralSystemArtifactBytes(large);
    expect(bytes).toBeGreaterThan(300);

    cache.set("a", large);
    cache.set("b", large);
    cache.set("c", large);

    const stats = cache.getStats();
    expect(stats.bytes).toBeLessThanOrEqual(stats.byteBudget);
    expect(stats.evictions).toBeGreaterThan(0);
    expect(stats.entries).toBeLessThan(3);
  });

  it("rejects a single entry larger than the byte budget", () => {
    const cache = new SystemRenderCache({ maxEntries: 4, byteBudget: 200 });
    const huge = artifact({ svgMarkup: "z".repeat(5000) });
    expect(cache.set("huge", huge)).toBe(false);
    expect(cache.has("huge")).toBe(false);
    expect(cache.getStats().entries).toBe(0);
  });
});
