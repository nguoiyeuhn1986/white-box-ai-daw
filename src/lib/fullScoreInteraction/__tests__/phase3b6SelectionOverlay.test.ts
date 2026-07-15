/**
 * Phase 3B.6 — Full Score selection overlay geometry (cache-independent).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
} from "@/types/orchestralScore";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import {
  buildFullScoreLayoutRevision,
  buildFullScoreSystemHitIndex,
  countOffscreenSelectedNotes,
  createEmptyFullScoreSelection,
  createEmptyMountedHitIndexes,
  createFullScoreOverlayMetrics,
  createVisibleFullScoreCaret,
  mergeMountedSystemHitIndexes,
  normalizeFullScoreRangeSelection,
  getFullScoreInteractionSnapshot,
  publishFullScoreSystemHitIndex,
  removeFullScoreSystemHitIndex,
  resetFullScoreInteractionForTests,
  resolveFullScoreSelectionOverlay,
  selectFullScoreChord,
  selectFullScoreEntity,
  setFullScoreHitViewContext,
  type FullScoreMountedHitIndexes,
  type FullScorePaintGeometryRecord,
  type FullScoreRangeUniverse,
  type FullScoreSelectionState,
} from "@/lib/fullScoreInteraction";

const INST = asInstrumentId("piano");
const STAFF_U = asStaffId("staff-upper");
const STAFF_L = asStaffId("staff-lower");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");

function noteEntity(id: string, staffId = STAFF_U, systemId = SYS_A) {
  return {
    type: "note" as const,
    noteId: asNoteId(id),
    instrumentId: INST,
    staffId,
    measureId: M1,
    systemId,
  };
}

function paintRecords(systemId = SYS_A): FullScorePaintGeometryRecord[] {
  return [
    {
      entityType: "system",
      entityId: String(systemId),
      systemId,
      bounds: { x: 0, y: systemId === SYS_B ? 200 : 0, width: 400, height: 180 },
    },
    {
      entityType: "staff",
      entityId: String(STAFF_U),
      instrumentId: INST,
      staffId: STAFF_U,
      systemId,
      bounds: {
        x: 40,
        y: systemId === SYS_B ? 220 : 40,
        width: 320,
        height: 52,
      },
    },
    {
      entityType: "measure",
      entityId: String(M1),
      measureId: M1,
      systemId,
      bounds: {
        x: 40,
        y: systemId === SYS_B ? 200 : 0,
        width: 160,
        height: 180,
      },
    },
    {
      entityType: "note",
      entityId: "n1",
      noteIds: [asNoteId("n1")],
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M1,
      systemId,
      bounds: {
        x: 80,
        y: systemId === SYS_B ? 230 : 50,
        width: 16,
        height: 14,
      },
    },
    {
      entityType: "note",
      entityId: "n2",
      noteIds: [asNoteId("n2")],
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M1,
      systemId,
      bounds: {
        x: 80,
        y: systemId === SYS_B ? 244 : 64,
        width: 16,
        height: 14,
      },
    },
    {
      entityType: "chord",
      entityId: "chord:n1+n2",
      noteIds: [asNoteId("n1"), asNoteId("n2")],
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M1,
      systemId,
      bounds: {
        x: 78,
        y: systemId === SYS_B ? 228 : 48,
        width: 20,
        height: 32,
      },
    },
    {
      entityType: "note",
      entityId: "n-b",
      noteIds: [asNoteId("n-b")],
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M2,
      systemId,
      bounds: {
        x: 200,
        y: systemId === SYS_B ? 230 : 50,
        width: 16,
        height: 14,
      },
    },
  ];
}

function mountIndex(
  systemId = SYS_A,
  zoom = 1,
  viewMode: "page" | "continuous" = "continuous"
): FullScoreMountedHitIndexes {
  const layoutRevision = buildFullScoreLayoutRevision({
    systemId: String(systemId),
    contentHash: "c",
    layoutHash: "l",
    width: 400,
    zoom,
    viewMode,
  });
  const index = buildFullScoreSystemHitIndex({
    systemId,
    layoutRevision,
    records: paintRecords(systemId),
  });
  return mergeMountedSystemHitIndexes(
    createEmptyMountedHitIndexes({ viewMode, zoom }),
    index,
    { viewMode, zoom }
  );
}

function emptyUniverse(): FullScoreRangeUniverse {
  return {
    staffTopology: [
      {
        staffId: STAFF_U,
        instrumentId: INST,
        scoreOrder: 0,
        visible: true,
        role: "upper",
        displayName: "Piano",
      },
      {
        staffId: STAFF_L,
        instrumentId: INST,
        scoreOrder: 1,
        visible: true,
        role: "lower",
        displayName: "Piano",
      },
    ],
    notes: [],
    measureOrderById: new Map([
      [String(M1), 0],
      [String(M2), 1],
    ]),
  };
}

describe("Phase 3B.6 Full Score selection overlay", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
  });

  it("1. Note highlight geometry", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mountIndex(),
      expectedZoom: 1,
      expectedViewMode: "continuous",
    });
    expect(result.discardedStale).toBe(false);
    const note = result.items.find((i) => i.kind === "note");
    expect(note?.bounds).toEqual({ x: 80, y: 50, width: 16, height: 14 });
    expect(note?.entityId).toBe("n1");
  });

  it("2. Chord highlight geometry", () => {
    const selection = selectFullScoreChord(createEmptyFullScoreSelection(), {
      type: "chord",
      noteIds: [asNoteId("n2"), asNoteId("n1")],
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS_A,
    });
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mountIndex(),
    });
    const chord = result.items.find((i) => i.kind === "chord");
    expect(chord?.bounds.width).toBe(20);
    expect(chord?.bounds.height).toBe(32);
  });

  it("3. Multi-system range overlay", () => {
    let mounted = mountIndex(SYS_A);
    const indexB = buildFullScoreSystemHitIndex({
      systemId: SYS_B,
      layoutRevision: buildFullScoreLayoutRevision({
        systemId: String(SYS_B),
        width: 400,
        zoom: 1,
        viewMode: "continuous",
        contentHash: "c",
        layoutHash: "l",
      }),
      records: paintRecords(SYS_B),
    });
    mounted = mergeMountedSystemHitIndexes(mounted, indexB, {
      viewMode: "continuous",
      zoom: 1,
    });

    const rangeState = normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      {
        start: {
          instrumentId: INST,
          staffId: STAFF_U,
          measureId: M1,
          systemId: SYS_A,
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          instrumentId: INST,
          staffId: STAFF_U,
          measureId: M2,
          systemId: SYS_B,
          position: { numerator: 1, denominator: 1 },
        },
        instrumentIds: [INST],
        staffIds: [STAFF_U],
      },
      {
        ...emptyUniverse(),
        notes: [
          {
            noteId: asNoteId("n1"),
            instrumentId: INST,
            staffId: STAFF_U,
            measureId: M1,
            systemId: SYS_A,
            position: { numerator: 0, denominator: 1 },
          },
          {
            noteId: asNoteId("n-b"),
            instrumentId: INST,
            staffId: STAFF_U,
            measureId: M2,
            systemId: SYS_B,
            position: { numerator: 0, denominator: 1 },
          },
        ],
      }
    );

    const result = resolveFullScoreSelectionOverlay({
      selection: rangeState,
      mountedHits: mounted,
    });
    const systems = new Set(result.items.map((i) => String(i.systemId)));
    expect(systems.has(String(SYS_A))).toBe(true);
    expect(systems.has(String(SYS_B))).toBe(true);
    expect(result.items.some((i) => i.kind === "range")).toBe(true);
  });

  it("4. Caret geometry", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: INST,
      staffId: STAFF_U,
      measureId: M1,
      systemId: SYS_A,
      position: { numerator: 0, denominator: 1 },
    });
    const result = resolveFullScoreSelectionOverlay({
      selection: createEmptyFullScoreSelection(),
      caret,
      mountedHits: mountIndex(),
    });
    const mark = result.items.find((i) => i.kind === "caret");
    expect(mark).toBeDefined();
    expect(mark!.bounds.width).toBe(2);
    expect(mark!.bounds.height).toBeGreaterThan(0);
  });

  it("5. Page navigation cleanup", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    // Continuous geometry present.
    let result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mountIndex(SYS_A, 1, "continuous"),
      expectedZoom: 1,
      expectedViewMode: "page",
    });
    expect(result.discardedStale).toBe(true);
    expect(result.items).toEqual([]);

    // After page mount with matching context, highlights return.
    result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mountIndex(SYS_A, 1, "page"),
      expectedZoom: 1,
      expectedViewMode: "page",
    });
    expect(result.discardedStale).toBe(false);
    expect(result.items.some((i) => i.kind === "note")).toBe(true);
  });

  it("6. Continuous virtualization remount", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    publishFullScoreSystemHitIndex({
      systemId: SYS_A,
      layoutRevision: "rev-1",
      records: paintRecords(SYS_A),
    });
    removeFullScoreSystemHitIndex(SYS_A);
    // Semantic selection remains; no geometry while unmounted.
    expect(countOffscreenSelectedNotes(selection, createEmptyMountedHitIndexes({
      viewMode: "continuous",
      zoom: 1,
    }))).toBe(1);

    publishFullScoreSystemHitIndex({
      systemId: SYS_A,
      layoutRevision: "rev-2",
      records: paintRecords(SYS_A),
    });
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: getFullScoreInteractionSnapshot().mountedHits,
    });
    expect(result.items.some((i) => i.entityId === "n1")).toBe(true);
  });

  it("7. Zoom invalidates old overlay geometry", () => {
    const metrics = createFullScoreOverlayMetrics();
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mountIndex(SYS_A, 1, "continuous"),
      expectedZoom: 1.5,
      expectedViewMode: "continuous",
      metrics,
    });
    expect(result.discardedStale).toBe(true);
    expect(result.items).toHaveLength(0);
    expect(metrics.staleGeometryDiscardCount).toBe(1);
  });

  it("8. Fit Width alignment", () => {
    // Fit Width resolves a new zoom; overlay only uses matching revision.
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const fitZoom = 0.82;
    const mounted = mountIndex(SYS_A, fitZoom, "continuous");
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mounted,
      expectedZoom: fitZoom,
      expectedViewMode: "continuous",
    });
    expect(result.discardedStale).toBe(false);
    expect(result.items[0]?.layoutRevision).toContain(String(fitZoom));
  });

  it("9. Offscreen selection remains semantic", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const empty = createEmptyMountedHitIndexes({
      viewMode: "continuous",
      zoom: 1,
    });
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: empty,
    });
    expect(result.items).toHaveLength(0);
    expect(selection.selectedEntities).toHaveLength(1);
    expect(countOffscreenSelectedNotes(selection, empty)).toBe(1);
  });

  it("10. Pointer events pass through overlay", () => {
    const source = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/FullScoreSelectionOverlay.tsx"
      ),
      "utf8"
    );
    expect(source).toMatch(/pointer-events-none/);
    expect(source).toMatch(/pointerEvents=\"none\"/);
    expect(source).not.toMatch(/pointer-events:\s*auto/);
  });

  it("11. No duplicate overlays", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    // Publish the same note twice into one index — resolver dedupes by key.
    const records = [
      ...paintRecords(SYS_A),
      {
        entityType: "note" as const,
        entityId: "n1",
        noteIds: [asNoteId("n1")],
        instrumentId: INST,
        staffId: STAFF_U,
        measureId: M1,
        systemId: SYS_A,
        bounds: { x: 80, y: 50, width: 16, height: 14 },
      },
    ];
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS_A,
      layoutRevision: "rev-dup",
      records,
    });
    const mounted = mergeMountedSystemHitIndexes(
      createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
      index
    );
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mounted,
    });
    const noteItems = result.items.filter(
      (i) => i.kind === "note" && i.entityId === "n1"
    );
    expect(noteItems).toHaveLength(1);
  });

  it("12. No system cache invalidation", () => {
    const key = buildSystemRenderCacheKey({
      systemId: "sys-a",
      contentHash: "c1",
      layoutHash: "l1",
      scoreEventState: "e1",
      width: 1100,
      pitchMode: "concert",
    });
    resolveFullScoreSelectionOverlay({
      selection: selectFullScoreEntity(
        createEmptyFullScoreSelection(),
        noteEntity("n1")
      ),
      mountedHits: mountIndex(),
    });
    setFullScoreHitViewContext({ viewMode: "page", zoom: 1.2 });
    expect(
      buildSystemRenderCacheKey({
        systemId: "sys-a",
        contentHash: "c1",
        layoutHash: "l1",
        scoreEventState: "e1",
        width: 1100,
        pitchMode: "concert",
      })
    ).toBe(key);
  });

  it("13. No system content-hash change", () => {
    const overlaySource = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInteraction/overlayGeometry.ts"),
      "utf8"
    );
    expect(overlaySource).not.toMatch(
      /buildSystemContentHash|buildSystemRenderCacheKey|renderOrchestralSystemArtifact/
    );
    const artifactSource = readFileSync(
      join(
        process.cwd(),
        "src/lib/engraving/vexflow/orchestralSystemArtifact.ts"
      ),
      "utf8"
    );
    expect(artifactSource).not.toMatch(/overlay|FullScoreSelection/);
  });

  it("14. No render/paint loop", () => {
    const overlayUi = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/FullScoreSelectionOverlay.tsx"
      ),
      "utf8"
    );
    // No setState-in-effect clearing pattern; metrics via stable useState bag.
    expect(overlayUi).not.toMatch(/useEffect\s*\(/);
    expect(overlayUi).toMatch(/useMemo/);
    expect(overlayUi).toMatch(/useState\(createFullScoreOverlayMetrics\)/);
    expect(overlayUi).not.toMatch(/useRef/);

    const metrics = createFullScoreOverlayMetrics();
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const mounted = mountIndex();
    resolveFullScoreSelectionOverlay({ selection, mountedHits: mounted, metrics });
    resolveFullScoreSelectionOverlay({ selection, mountedHits: mounted, metrics });
    // Idempotent: no stale discard churn.
    expect(metrics.staleGeometryDiscardCount).toBe(0);
    expect(metrics.visibleOverlayItemCount).toBeGreaterThan(0);
  });

  it("15. Large 35+ staff fixture overlay preparation", () => {
    const records: FullScorePaintGeometryRecord[] = [];
    const selected: FullScoreSelectionState = {
      ...createEmptyFullScoreSelection(),
      mode: "note",
      selectedEntities: [],
      revision: 1,
    };
    const entities = [];
    for (let s = 0; s < 36; s++) {
      const staffId = asStaffId(`staff-${s}`);
      records.push({
        entityType: "staff",
        entityId: String(staffId),
        instrumentId: asInstrumentId(`inst-${s}`),
        staffId,
        systemId: SYS_A,
        bounds: { x: 40, y: s * 40, width: 800, height: 36 },
      });
      const noteId = asNoteId(`n-${s}`);
      records.push({
        entityType: "note",
        entityId: String(noteId),
        noteIds: [noteId],
        instrumentId: asInstrumentId(`inst-${s}`),
        staffId,
        measureId: M1,
        systemId: SYS_A,
        bounds: { x: 100, y: s * 40 + 10, width: 14, height: 12 },
      });
      if (s % 3 === 0) {
        entities.push({
          type: "note" as const,
          noteId,
          instrumentId: asInstrumentId(`inst-${s}`),
          staffId,
          measureId: M1,
          systemId: SYS_A,
        });
      }
    }
    const selection: FullScoreSelectionState = {
      ...selected,
      selectedEntities: entities,
    };
    const index = buildFullScoreSystemHitIndex({
      systemId: SYS_A,
      layoutRevision: "large",
      records,
    });
    const mounted = mergeMountedSystemHitIndexes(
      createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
      index
    );
    const metrics = createFullScoreOverlayMetrics();
    const result = resolveFullScoreSelectionOverlay({
      selection,
      mountedHits: mounted,
      metrics,
    });
    expect(result.items.length).toBe(entities.length);
    expect(metrics.lastResolveDurationMs).toBeGreaterThanOrEqual(0);
    expect(metrics.visibleOverlayItemCount).toBe(entities.length);
  });
});
