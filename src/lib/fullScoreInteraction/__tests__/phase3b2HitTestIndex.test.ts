/**
 * Phase 3B.2 — Full Score system-local hit-test geometry index.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  buildSystemRenderCacheKey,
  type SystemRenderCacheKeyParts,
} from "@/lib/engraving/systemRenderCacheKey";
import {
  FULL_SCORE_HIT_DIAGNOSTIC_CODES,
  FULL_SCORE_HIT_PRIORITY,
  buildFullScoreLayoutRevision,
  buildFullScoreSystemHitIndex,
  createEmptyMountedHitIndexes,
  createFullScoreHitIndexMetrics,
  fullScoreHitDataAttributes,
  hitTestFullScorePoint,
  mergeMountedSystemHitIndexes,
  removeUnmountedSystemHitIndex,
  validateFullScoreHitIndex,
  type FullScorePaintGeometryRecord,
  type FullScoreSystemHitIndex,
} from "@/lib/fullScoreInteraction";

const SYS = asSystemId("sys-m0-1");
const INST = asInstrumentId("piano");
const STAFF_U = asStaffId("staff-upper");
const STAFF_L = asStaffId("staff-lower");
const M1 = asMeasureId("m1");

function layoutRev(overrides: Partial<Parameters<typeof buildFullScoreLayoutRevision>[0]> = {}) {
  return buildFullScoreLayoutRevision({
    systemId: String(SYS),
    contentHash: "content-a",
    layoutHash: "layout-a",
    width: 800,
    zoom: 1,
    viewMode: "continuous",
    ...overrides,
  });
}

function box(
  partial: FullScorePaintGeometryRecord
): FullScorePaintGeometryRecord {
  return partial;
}

function pianoSystemRecords(): FullScorePaintGeometryRecord[] {
  return [
    box({
      entityType: "system",
      entityId: String(SYS),
      systemId: SYS,
      bounds: { x: 0, y: 0, width: 800, height: 240 },
    }),
    box({
      entityType: "measure",
      entityId: "measure:m1",
      systemId: SYS,
      measureId: M1,
      bounds: { x: 40, y: 0, width: 360, height: 240 },
    }),
    box({
      entityType: "staff",
      entityId: "staff:upper",
      systemId: SYS,
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M1,
      bounds: { x: 40, y: 20, width: 720, height: 80 },
    }),
    box({
      entityType: "staff",
      entityId: "staff:lower",
      systemId: SYS,
      instrumentId: INST,
      staffId: STAFF_L,
      measureId: M1,
      bounds: { x: 40, y: 140, width: 720, height: 80 },
    }),
    box({
      entityType: "note",
      entityId: "n-upper",
      noteIds: [asNoteId("n-upper")],
      systemId: SYS,
      instrumentId: INST,
      staffId: STAFF_U,
      voiceId: asVoiceId("v1"),
      measureId: M1,
      bounds: { x: 120, y: 40, width: 12, height: 12 },
    }),
    box({
      entityType: "note",
      entityId: "n-lower",
      noteIds: [asNoteId("n-lower")],
      systemId: SYS,
      instrumentId: INST,
      staffId: STAFF_L,
      measureId: M1,
      bounds: { x: 120, y: 160, width: 12, height: 12 },
    }),
    box({
      entityType: "chord",
      entityId: "chord-u",
      noteIds: [asNoteId("c2"), asNoteId("c1")],
      systemId: SYS,
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M1,
      bounds: { x: 200, y: 36, width: 14, height: 28 },
    }),
  ];
}

describe("Phase 3B.2 Full Score hit-test geometry index", () => {
  it("1. Note hit wins over staff hit", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records: pianoSystemRecords(),
    });
    const hit = hitTestFullScorePoint(index, 126, 46);
    expect(hit?.box.entityType).toBe("note");
    expect(hit?.box.entityId).toBe("n-upper");
    expect(hit?.candidates[0]?.priority).toBe(FULL_SCORE_HIT_PRIORITY.note);
  });

  it("2. Staff hit wins over measure background", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records: pianoSystemRecords(),
    });
    // On upper staff, away from noteheads.
    const hit = hitTestFullScorePoint(index, 400, 50);
    expect(hit?.box.entityType).toBe("staff");
    expect(hit?.box.staffId).toBe(STAFF_U);
  });

  it("3. Upper/lower Piano staff separation", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records: pianoSystemRecords(),
    });
    expect(hitTestFullScorePoint(index, 400, 50)?.box.staffId).toBe(STAFF_U);
    expect(hitTestFullScorePoint(index, 400, 170)?.box.staffId).toBe(STAFF_L);
  });

  it("4. Same X on different staffs resolves by Y", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records: pianoSystemRecords(),
    });
    const upper = hitTestFullScorePoint(index, 126, 46);
    const lower = hitTestFullScorePoint(index, 126, 166);
    expect(upper?.box.entityId).toBe("n-upper");
    expect(lower?.box.entityId).toBe("n-lower");
  });

  it("5. Stale layout revision is rejected", () => {
    const current = layoutRev({ zoom: 1 });
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: current,
      records: pianoSystemRecords(),
    });
    const stale = layoutRev({ zoom: 1.5 });
    expect(
      hitTestFullScorePoint(index, 126, 46, {
        expectedLayoutRevision: stale,
      })
    ).toBeNull();
    const diagnostics = validateFullScoreHitIndex(index, {
      expectedLayoutRevision: stale,
    });
    expect(
      diagnostics.some(
        (d) => d.code === FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_LAYOUT_STALE
      )
    ).toBe(true);
  });

  it("6. System rerender replaces old index", () => {
    const metrics = createFullScoreHitIndexMetrics();
    let mounted = createEmptyMountedHitIndexes({
      viewMode: "continuous",
      zoom: 1,
    });
    const first = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev({ contentHash: "v1" }),
      records: pianoSystemRecords().slice(0, 3),
    });
    mounted = mergeMountedSystemHitIndexes(mounted, first, { metrics });
    expect(mounted.bySystemId[String(SYS)]?.boxes).toHaveLength(3);

    const second = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev({ contentHash: "v2" }),
      records: pianoSystemRecords(),
    });
    mounted = mergeMountedSystemHitIndexes(mounted, second, { metrics });
    expect(mounted.bySystemId[String(SYS)]?.boxes).toHaveLength(
      pianoSystemRecords().length
    );
    expect(mounted.bySystemId[String(SYS)]?.layoutRevision).toContain("v2");
    expect(metrics.staleIndexReplacementCount).toBe(1);
  });

  it("7. Virtualized unmount removes index", () => {
    let mounted = createEmptyMountedHitIndexes({
      viewMode: "continuous",
      zoom: 1,
    });
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records: pianoSystemRecords(),
    });
    mounted = mergeMountedSystemHitIndexes(mounted, index);
    expect(mounted.bySystemId[String(SYS)]).toBeTruthy();
    mounted = removeUnmountedSystemHitIndex(mounted, SYS);
    expect(mounted.bySystemId[String(SYS)]).toBeUndefined();
  });

  it("8. Page/Continuous geometry separation", () => {
    const pageRev = layoutRev({ viewMode: "page" });
    const continuousRev = layoutRev({ viewMode: "continuous" });
    expect(pageRev).not.toBe(continuousRev);

    const pageIndex = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: pageRev,
      records: pianoSystemRecords(),
    });
    expect(
      hitTestFullScorePoint(pageIndex, 126, 46, {
        expectedLayoutRevision: continuousRev,
      })
    ).toBeNull();
    expect(
      hitTestFullScorePoint(pageIndex, 126, 46, {
        expectedLayoutRevision: pageRev,
      })?.box.entityId
    ).toBe("n-upper");
  });

  it("9. Zoom invalidates old geometry", () => {
    const atOne = layoutRev({ zoom: 1 });
    const atTwo = layoutRev({ zoom: 2 });
    expect(atOne).not.toBe(atTwo);
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: atOne,
      records: pianoSystemRecords(),
    });
    expect(
      hitTestFullScorePoint(index, 126, 46, { expectedLayoutRevision: atTwo })
    ).toBeNull();
  });

  it("10. No DOM/VexFlow objects in index", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records: pianoSystemRecords(),
    });
    const json = JSON.parse(JSON.stringify(index)) as FullScoreSystemHitIndex;
    expect(json).toEqual(index);
    for (const box of index.boxes) {
      expect(Object.keys(box)).not.toContain("element");
      expect(Object.keys(box)).not.toContain("staveNote");
      expect(Object.keys(box.bounds).sort()).toEqual([
        "height",
        "width",
        "x",
        "y",
      ]);
    }
    const attrs = fullScoreHitDataAttributes(index.boxes.find((b) => b.entityType === "note")!);
    expect(attrs["data-note-id"]).toBe("n-upper");
    expect(attrs["data-system-id"]).toBe(String(SYS));
    expect(attrs["data-staff-id"]).toBe(String(STAFF_U));
  });

  it("11. Deterministic overlapping-box resolution", () => {
    const records: FullScorePaintGeometryRecord[] = [
      box({
        entityType: "note",
        entityId: "n-b",
        noteIds: [asNoteId("n-b")],
        systemId: SYS,
        staffId: STAFF_U,
        bounds: { x: 10, y: 10, width: 20, height: 20 },
      }),
      box({
        entityType: "note",
        entityId: "n-a",
        noteIds: [asNoteId("n-a")],
        systemId: SYS,
        staffId: STAFF_U,
        bounds: { x: 10, y: 10, width: 20, height: 20 },
      }),
    ];
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records,
    });
    const a = hitTestFullScorePoint(index, 15, 15);
    const b = hitTestFullScorePoint(index, 15, 15);
    expect(a?.box.entityId).toBe("n-a");
    expect(b?.box.entityId).toBe(a?.box.entityId);
  });

  it("12. Large 35+ staff fixture index preparation", () => {
    const records: FullScorePaintGeometryRecord[] = [
      box({
        entityType: "system",
        entityId: String(SYS),
        systemId: SYS,
        bounds: { x: 0, y: 0, width: 800, height: 40 * 40 },
      }),
    ];
    for (let i = 0; i < 40; i += 1) {
      const staffId = asStaffId(`staff-${i}`);
      records.push(
        box({
          entityType: "staff",
          entityId: `staff:${i}`,
          systemId: SYS,
          instrumentId: asInstrumentId(`inst-${i}`),
          staffId,
          bounds: { x: 40, y: i * 40, width: 720, height: 36 },
        }),
        box({
          entityType: "note",
          entityId: `note-${i}`,
          noteIds: [asNoteId(`note-${i}`)],
          systemId: SYS,
          staffId,
          bounds: { x: 100, y: i * 40 + 10, width: 10, height: 10 },
        })
      );
    }
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records,
    });
    expect(index.boxes.length).toBeGreaterThanOrEqual(81);
    const hit = hitTestFullScorePoint(index, 105, 40 * 37 + 15);
    expect(hit?.box.entityId).toBe("note-37");
    const diagnostics = validateFullScoreHitIndex(index);
    expect(
      diagnostics.filter((d) => d.severity === "error")
    ).toHaveLength(0);
  });

  it("13. Pointer lookup does not mutate render state", () => {
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS,
      layoutRevision: layoutRev(),
      records: pianoSystemRecords(),
    });
    const before = JSON.stringify(index);
    hitTestFullScorePoint(index, 126, 46);
    hitTestFullScorePoint(index, 400, 170);
    expect(JSON.stringify(index)).toBe(before);
  });

  it("14. Engraving cache identity remains unchanged", () => {
    // Hit-index layout revision is separate from engraving cache keys.
    const parts: SystemRenderCacheKeyParts = {
      systemId: String(SYS),
      contentHash: "content-a",
      layoutHash: "layout-a",
      scoreEventState: "events-a",
      width: 800,
      pitchMode: "concert",
    };
    const keyBefore = buildSystemRenderCacheKey(parts);
    const hitRev1 = layoutRev({ zoom: 1 });
    const hitRev2 = layoutRev({ zoom: 2 });
    expect(hitRev1).not.toBe(hitRev2);
    // Zoom changes hit revision but not engraving cache key material.
    expect(buildSystemRenderCacheKey(parts)).toBe(keyBefore);
    expect(keyBefore).not.toContain("zoom");
    expect(keyBefore).not.toContain("fs-hit");

    // Artifact contract keys unchanged (no hit geometry field).
    const artifactSource = readFileSync(
      join(
        process.cwd(),
        "src/lib/engraving/vexflow/orchestralSystemArtifact.ts"
      ),
      "utf8"
    );
    expect(artifactSource).toMatch(
      /const ARTIFACT_KEYS = \[\s*"systemId",\s*"width",\s*"height",\s*"svgMarkup",\s*"noteCount",\s*"diagnostics"/
    );
    expect(artifactSource).not.toMatch(/hitIndex|hitBoxes|hitGeometry/);

    const hitIndexSource = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInteraction/hitIndex.ts"),
      "utf8"
    );
    expect(hitIndexSource).not.toMatch(/buildSystemRenderCacheKey|SystemRenderCache/);
    expect(hitIndexSource).not.toMatch(/contentHash\s*\+/);
  });
});
