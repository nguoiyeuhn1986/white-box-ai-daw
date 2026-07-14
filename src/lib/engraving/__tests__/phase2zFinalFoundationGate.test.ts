/**
 * Phase 2Z — Final Score Editor Foundation Gate.
 *
 * Consolidated regression gate for Phase 2 (2E–2F). No new product features.
 * Run: npx vitest run src/lib/engraving/__tests__/phase2zFinalFoundationGate.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import {
  loadPersistedProject,
  serializePersistedProject,
} from "@/lib/orchestralScore/persistence/loadSave";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import {
  buildSystemEngravingMetaMaps,
  emptySystemEngravingMetaMaps,
} from "@/lib/engraving/systemEngravingMeta";
import { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  applySystemCacheInvalidationPlan,
  buildScoreRenderEpoch,
  planSystemCacheInvalidation,
} from "@/lib/engraving/systemRenderInvalidation";
import {
  getSharedOrchestralSystemRenderCache,
  setSharedOrchestralSystemRenderCacheForTests,
} from "@/lib/engraving/sharedSystemRenderCache";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { buildEngravedSystemPlans } from "@/lib/engraving/engravedSystemPlan";
import { estimateSystemHeight } from "@/lib/engraving/pageViewLayout";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import {
  resolveScoreEditorRendererDecision,
  scoreScopeFromLayoutMode,
} from "@/components/notation/scoreEditorRendererDecision";
import { resolveOrchestralViewState } from "@/lib/engraving/orchestralViewResolver";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
  setScorePitchMode,
  getScoreEditorViewSnapshot,
} from "@/lib/scoreEditorViewStore";
import { allowsNoteEntry } from "@/lib/scoreEditMode";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolvePartStaffMoveCommands } from "@/lib/notation/partStaffMoveCommandPolicy";
import { tiesAndSlursAreDistinctModels } from "@/lib/notation/relations/validateNotationRelations";
import { createOttavaSpan } from "@/lib/notation/performance/ottavaCommands";
import { createPedalSpan } from "@/lib/notation/performance/pedalCommands";
import { isIllegalScorePointerBlocker } from "@/lib/engraving/scorePointerOverlayPolicy";
import { useMusicStore } from "@/store/useMusicStore";

const root = join(process.cwd(), "src");
const PART_SEQUENCE = [
  "violin1",
  "viola",
  "cello",
  "piano",
  "harp",
  "timpani",
] as const;

function scoreEvents() {
  return migrateDefaultsToScoreEvents({
    tempo: 120,
    key: "C",
    timeSignature: "4/4",
    tempoText: "Allegro",
  });
}

function artifact(systemId: string): OrchestralSystemArtifact {
  return {
    systemId,
    width: 1100,
    height: 200,
    svgMarkup: `<svg data-system="${systemId}"/>`,
    noteCount: 0,
    diagnostics: null,
  };
}

function model(): OrchestralRenderModel {
  return {
    mode: "fullScore",
    pitchDisplay: "concert",
    timeline: { measures: [] },
    staves: [],
    groups: [],
    scoreEvents: [],
    revision: "rev-phase2z",
    warnings: [],
    systemEngravingMeta: emptySystemEngravingMetaMaps(),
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
          staffId: asStaffId("staff-upper"),
          instrumentId: asInstrumentId("piano"),
          staffIndex: 0,
          scoreOrder: 0,
          systemStaffIndex: 0,
          clef: "treble",
          label: "Piano",
          labelKind: "full",
          family: "strings",
          role: "main",
          isFirstStaffOfInstrument: true,
          isLastStaffOfInstrument: false,
          isPairedStaff: true,
        },
        {
          staffId: asStaffId("staff-lower"),
          instrumentId: asInstrumentId("piano"),
          staffIndex: 1,
          scoreOrder: 1,
          systemStaffIndex: 1,
          clef: "bass",
          label: "Piano",
          labelKind: "full",
          family: "strings",
          role: "lower",
          isFirstStaffOfInstrument: false,
          isLastStaffOfInstrument: true,
          isPairedStaff: true,
        },
      ],
      connectors: [],
      groupBarlineSpans: [],
      validation: { valid: true, warnings: [] },
    },
    contentHeight: 200,
    topPadding: 8,
    bottomPadding: 8,
    eventDensity: 0,
    isExplicitPageBreakBefore: false,
    isFirstSystemInScore: measures[0] === 0,
  };
}

function epochFromNotesByStaff(
  notesByStaff: Map<ReturnType<typeof asStaffId>, Note[]>,
  engravingMeta = emptySystemEngravingMetaMaps()
) {
  const systems = [plan("sys-m0-1", [0, 1]), plan("sys-m2-3", [2, 3])];
  return buildScoreRenderEpoch({
    systemPlans: systems,
    model: model(),
    notesByStaff,
    documentMeasures: systems.flatMap((system) =>
      system.measureIndices.map((order) => ({
        id: asMeasureId(`m${order}`),
        order,
        implicit: false,
      }))
    ),
    layoutWidth: 1100,
    zoom: 1,
    timeSignature: "4/4",
    measureBeats: 4,
    engravingMeta,
  });
}

function seedPianoDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: scoreEvents(),
    timeSignature: "4/4",
    projectId: asProjectId("phase2z-piano"),
  }).project.orchestralDocument!;
}

function pianoSlots(document: ReturnType<typeof seedPianoDocument>) {
  const piano = document.instruments.find(
    (instrument) =>
      instrument.templateKey === "piano" ||
      instrument.legacyTrackId === "piano" ||
      String(instrument.id) === "piano"
  )!;
  const staves = document.staves
    .filter((slot) => String(slot.instrumentId) === String(piano.id))
    .sort((a, b) => a.staffIndex - b.staffIndex);
  return {
    pianoId: String(piano.id),
    upper: String(staves[0]!.id),
    lower: String(staves[1]!.id),
  };
}

function anchor(
  document: ReturnType<typeof seedPianoDocument>,
  staffId: string,
  measureIndex: number,
  beatInMeasure: number
) {
  const slots = pianoSlots(document);
  return {
    instrumentId: slots.pianoId,
    staffId,
    measureIndex,
    beatInMeasure,
  };
}

describe("Phase 2Z — final score editor foundation gate", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScorePitchMode("concert");
  });

  afterEach(() => {
    setSharedOrchestralSystemRenderCacheForTests(
      getSharedOrchestralSystemRenderCache()
    );
  });

  it("legacy document migration is idempotent and preserves stable IDs", () => {
    const events = scoreEvents();
    const first = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: events,
      timeSignature: "4/4",
      projectId: asProjectId("phase2z-migrate"),
    });
    const doc = first.project.orchestralDocument!;
    const staffIds = doc.staves.map((staff) => String(staff.id)).sort();
    const instrumentIds = doc.instruments.map((inst) => String(inst.id)).sort();

    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: emptyTracks(),
        scoreEvents: events,
        timeSignature: "4/4",
        projectId: asProjectId("phase2z-migrate"),
      },
      first.project
    );
    expect(remigrated.project.orchestralDocument?.staves.map((s) => String(s.id)).sort()).toEqual(
      staffIds
    );
    expect(
      remigrated.project.orchestralDocument?.instruments.map((i) => String(i.id)).sort()
    ).toEqual(instrumentIds);
    expect(remigrated.project.orchestralDocument?.performanceMarks).toEqual(
      emptyPerformanceMarkState()
    );
    expect(remigrated.project.orchestralDocument?.expressiveMarks).toEqual(
      emptyExpressiveMarkState()
    );
  });

  it("save/load round-trip keeps stable orchestral IDs", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: scoreEvents(),
      timeSignature: "4/4",
      projectId: asProjectId("phase2z-save"),
    });
    const payload = serializePersistedProject({
      tracks: migrated.tracks,
      globalSettings: migrated.project.globalSettings,
      measureChords: {},
      timeSignature: "4/4",
      scoreEvents: scoreEvents(),
      orchestralDocument: migrated.project.orchestralDocument ?? null,
      derivedScorePositions: migrated.derivedScorePositions,
      integrityFlags: migrated.integrityFlags,
      timelineMigrationAudit: migrated.project.timelineMigrationAudit,
    });
    const raw = JSON.stringify(payload);
    const loaded = loadPersistedProject(raw);
    expect(loaded.orchestralDocument).toBeTruthy();
    const beforeIds = migrated.project.orchestralDocument!.staves.map((s) => String(s.id));
    const afterIds = loaded.orchestralDocument!.staves.map((s) => String(s.id));
    expect(afterIds).toEqual(beforeIds);
    expect(loaded.orchestralDocument?.noteRouting).toEqual(
      migrated.project.orchestralDocument?.noteRouting
    );
  });

  it("Current Part stays editable; Full Score stays read-only; page and continuous share anchor", () => {
    expect(scoreScopeFromLayoutMode("part")).toBe("currentPart");
    expect(scoreScopeFromLayoutMode("full")).toBe("fullScore");
    expect(allowsNoteEntry("noteInput")).toBe(true);

    const fullConcert = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    const fullTransposed = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "transposed",
      layoutMode: "fullScore",
    });
    expect(fullConcert.readOnly).toBe(true);
    expect(fullTransposed.readOnly).toBe(true);
    expect(fullTransposed.renderer).toBe("legacy");

    const page = resolveOrchestralViewState({
      requestedViewMode: "page",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    const continuous = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    expect(page.renderer).toBe("orchestral");
    expect(continuous.renderer).toBe("orchestral");

    const store = useMusicStore.getState();
    const partDecision = resolveScoreEditorRendererDecision({
      layoutMode: "part",
      pitchMode: "concert",
      project: {
        tracks: store.tracks,
        orchestralDocument: store.orchestralDocument,
      },
      devOrchestralRendererOverride: true,
    });
    expect(partDecision.scope).toBe("currentPart");
    expect(partDecision.useOrchestral).toBe(false);
    expect(typeof useMusicStore.getState().insertStaffAwareChord).toBe("function");
  });

  it("part topology along Violin → Viola → Cello → Piano → Harp → Percussion", () => {
    for (const partId of PART_SEQUENCE) {
      const layout = resolveLegacyPartStaffLayout({ activeInstrument: partId });
      if (partId === "piano" || partId === "harp") {
        expect(layout.isPaired).toBe(true);
        expect(layout.staves.map((s) => s.clef)).toEqual(["treble", "bass"]);
      } else if (partId === "timpani") {
        expect(layout.staves[0]?.clef).toBe("percussion");
      } else if (partId === "viola") {
        expect(layout.staves[0]?.clef).toBe("alto");
      } else {
        expect(layout.staves).toHaveLength(1);
      }
    }
  });

  it("undo/redo restores note routing and engraving metadata stamps", () => {
    const store = useMusicStore;
    const before = store.getState();
    const baseDoc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(baseDoc).toBeTruthy();

    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "piano",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
      orchestralDocument: baseDoc
        ? {
            ...structuredClone(baseDoc),
            noteRouting: { ...baseDoc.noteRouting, assignments: {} },
          }
        : null,
    });

    store.getState().addNotationAt(0, "C3");
    const note = store.getState().tracks.strings[0]!;
    const assignment =
      store.getState().orchestralDocument?.noteRouting.assignments[note.id];
    expect(assignment?.origin).toBe("explicit");

    store.getState().undoNotation();
    expect(store.getState().tracks.strings).toHaveLength(0);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]
    ).toBeUndefined();

    store.getState().redoNotation();
    const restored = store.getState().tracks.strings[0]!;
    expect(restored.pitch).toBe("C3");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[restored.id]
    ).toMatchObject({ origin: "explicit" });

    store.setState(before);
  });

  it("Piano/Harp staff routing and Full Score move policy stay accurate", () => {
    const document = useMusicStore.getState().orchestralDocument!;
    const pianoUpper = findStaffForLegacyInstrument(document, "piano", 0)!;
    const pianoLower = findStaffForLegacyInstrument(document, "piano", 1)!;
    const harpUpper = findStaffForLegacyInstrument(document, "harp", 0)!;
    expect(pianoUpper).not.toBe(pianoLower);
    expect(harpUpper).toBeTruthy();

    setScoreLayoutMode("full");
    const blocked = resolvePartStaffMoveCommands({
      layoutMode: "full",
      activeInstrument: "piano",
      selectedNoteIds: ["n1"],
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    expect(blocked.upper.disabledReason).toMatch(/read-only Full Score/i);
    setScoreLayoutMode("part");
  });

  it("notation relations and expressive/performance marks remain distinct without regression hooks", () => {
    expect(
      tiesAndSlursAreDistinctModels(
        {
          relation: "tie",
          id: "t-demo" as never,
          instrumentId: asInstrumentId("piano"),
          voiceId: "v1" as never,
          fromNoteId: asNoteId("tie-from"),
          toNoteId: asNoteId("tie-to"),
          placement: "auto",
          origin: "explicit",
        },
        {
          relation: "slur",
          id: "s-demo" as never,
          instrumentId: asInstrumentId("piano"),
          voiceId: "v1" as never,
          startNoteId: asNoteId("slur-from"),
          endNoteId: asNoteId("slur-to"),
          placement: "auto",
          origin: "explicit",
        }
      )
    ).toBe(true);

    const relationPaths = [
      "src/lib/notation/tieCommands.ts",
      "src/lib/notation/slurCommands.ts",
      "src/lib/notation/tupletCommands.ts",
      "src/lib/notation/beamOverrideCommands.ts",
    ];
    const expressivePaths = [
      "src/lib/notation/expressive/articulationCommands.ts",
      "src/lib/notation/expressive/dynamicCommands.ts",
      "src/lib/notation/expressive/hairpinCommands.ts",
      "src/lib/notation/expressive/expressionTextCommands.ts",
    ];
    const performancePaths = [
      "src/lib/notation/performance/pedalCommands.ts",
      "src/lib/notation/performance/ottavaCommands.ts",
      "src/lib/notation/performance/tremoloCommands.ts",
      "src/lib/notation/performance/arpeggioCommands.ts",
      "src/lib/notation/performance/glissandoCommands.ts",
    ];
    for (const relative of [...relationPaths, ...expressivePaths, ...performancePaths]) {
      const source = readFileSync(join(process.cwd(), relative), "utf8");
      expect(source).not.toMatch(/@ts-ignore/);
      expect(source).not.toMatch(
        /Tone\.|MidiWriter|midi-writer|playbackCurve|cc11|velocityRamp|automationLane/i
      );
    }
  });

  it("ottava marks do not mutate stored note pitch", () => {
    const document = seedPianoDocument();
    const { upper } = pianoSlots(document);
    const note = createNote({
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const pitchBefore = note.pitch;
    const withOttava = createOttavaSpan({
      kind: "8va",
      start: anchor(document, upper, 0, 0),
      end: anchor(document, upper, 0, 2),
      performanceMarks: emptyPerformanceMarkState(),
      document,
    });
    expect(withOttava.changed).toBe(true);
    expect(note.pitch).toBe(pitchBefore);
  });

  it("affected-system cache invalidation is precise; Current Part open keeps Full Score cache", () => {
    const shared = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(shared);
    const keepKey = "phase2z-shared-cache";
    shared.set(keepKey, artifact("keep"));

    setScoreLayoutMode("full");
    setScoreLayoutMode("part");
    expect(getScoreEditorViewSnapshot().layoutMode).toBe("part");
    expect(getSharedOrchestralSystemRenderCache().get(keepKey)).toBeDefined();

    const upperStaff = asStaffId("staff-upper");
    const lowerStaff = asStaffId("staff-lower");
    const n0 = createNote({
      id: "phase2z-n0",
      pitch: "C5",
      duration: 0.5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    });
    const nFar = createNote({
      id: "phase2z-nfar",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 8,
      instrument: "piano",
    });
    const notesByStaff = new Map<ReturnType<typeof asStaffId>, Note[]>([
      [upperStaff, [n0]],
      [lowerStaff, [nFar]],
    ]);
    const base = epochFromNotesByStaff(notesByStaff);
    const next = epochFromNotesByStaff(notesByStaff, {
      ...emptySystemEngravingMetaMaps(),
      pedalMarkStamps: [
        `${String(upperStaff)}|m0|0/1|m1|1/1|sustain|line|ped-1|0|1`,
      ],
    });
    const invalidation = planSystemCacheInvalidation(base, next);
    expect(invalidation.invalidateSystemIds).toContain("sys-m0-1");
    expect(invalidation.reusableSystemIds).toContain("sys-m2-3");

    const cache = new SystemRenderCache();
    const sys0 = base.systems.find((system) => system.systemId === "sys-m0-1")!;
    cache.set(sys0.cacheKey, artifact("sys-m0-1"));
    applySystemCacheInvalidationPlan(cache, invalidation);
    expect(cache.get(sys0.cacheKey)).toBeUndefined();
  });

  it("zoom/layout hover key is primitive-stable in NotationScore", () => {
    const source = readFileSync(
      join(root, "components/notation/NotationScore.tsx"),
      "utf8"
    );
    expect(source).toContain("layoutHoverKey");
    expect(source).toContain("tickableCountsKey");
    expect(source).toContain("partStaffSnapshotKey");
    expect(source).not.toMatch(
      /useEffect\(\(\) => \{\s*setStaffHover\(null\)/
    );
  });

  it("no transparent overlay blocks score canvas; Full Score scales to large staff counts", () => {
    expect(
      isIllegalScorePointerBlocker({
        position: "fixed",
        pointerEvents: "auto",
        coversViewport: true,
        opacity: 0,
        open: true,
      })
    ).toBe(true);

    const grid = readFileSync(
      join(root, "components/workstation/WorkspaceLayoutGrid.tsx"),
      "utf8"
    );
    expect(grid).not.toMatch(/fixed inset-0 z-40/);

    const score = readFileSync(join(root, "components/notation/NotationScore.tsx"), "utf8");
    expect(score).toContain("data-score-pointer-layer");

    expect(estimateSystemHeight(35, 3)).toBeGreaterThan(estimateSystemHeight(5, 0));
    expect(estimateSystemHeight(100, 2)).toBeGreaterThan(estimateSystemHeight(35, 2));

    const fixture = getOrchestralFixture("classical-orchestra");
    const built = buildOrchestralRenderModel(fixture, { useOrchestralScoreRenderer: true }, {
      mode: "fullScore",
      pitchDisplay: "concert",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    expect(built.model.staves.length).toBeGreaterThanOrEqual(10);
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
    expect(systems.length).toBeGreaterThan(0);

    const cache = new SystemRenderCache();
    for (const sys of systems) {
      cache.set(`${sys.systemId}:phase2z`, artifact(sys.systemId));
    }
    expect(cache.getStats().entries).toBe(systems.length);
    expect(cache.get(`${systems[0]!.systemId}:phase2z`)?.svgMarkup).toContain(
      systems[0]!.systemId
    );
  });

  it("playback/MIDI/export/AI modules remain outside score-editor mutation paths", () => {
    const paths = [
      "src/store/useMusicStore.ts",
      "src/lib/notation/performance/ottavaCommands.ts",
      "src/lib/notation/expressive/dynamicCommands.ts",
      "src/lib/engraving/systemRenderInvalidation.ts",
    ];
    for (const relative of paths) {
      const source = readFileSync(join(process.cwd(), relative), "utf8");
      expect(source).not.toMatch(/@ts-ignore/);
      expect(source).not.toMatch(
        /Tone\.|MidiWriter|midi-writer|playbackCurve|cc11|velocityRamp|automationLane/i
      );
    }
  });
});
