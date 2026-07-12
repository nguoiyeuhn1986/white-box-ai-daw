import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  cloneTracksForHistory,
  verifyExplicitRoutingPreserved,
  verifyFullScoreStaffCacheInvalidated,
  verifyStaffRoutingHistoryRestore,
} from "@/lib/engraving/partStaffHistoryDiagnostics";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { Note } from "@/types/music";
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
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { useMusicStore } from "@/store/useMusicStore";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";

function pianoStaff(
  document: NonNullable<ReturnType<typeof useMusicStore.getState>["orchestralDocument"]>,
  index: 0 | 1
) {
  return findStaffForLegacyInstrument(document, "piano", index)!;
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

function model(overrides?: Partial<OrchestralRenderModel>): OrchestralRenderModel {
  return {
    mode: "fullScore",
    pitchDisplay: "concert",
    timeline: { measures: [] },
    staves: [],
    groups: [],
    scoreEvents: [],
    revision: "rev-stable",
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

function epochFromNotesByStaff(
  notesByStaff: Map<ReturnType<typeof asStaffId>, Note[]>,
  systems = [plan("sys-m0-1", [0, 1]), plan("sys-m2-3", [2, 3])]
) {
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
  });
}

function artifact(systemId: string): OrchestralSystemArtifact {
  return {
    systemId,
    width: 1100,
    height: 100,
    svgMarkup: `<svg data-system="${systemId}"/>`,
    noteCount: 1,
    diagnostics: null,
  };
}

describe("Phase 2F.2E — paired-staff history + Full Score invalidation", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
  });

  afterEach(() => {
    resetScoreEditorViewForTests();
  });

  it("undo/redo restores one-note move exactly (staffClef + staffId)", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(doc).toBeTruthy();
    const upper = pianoStaff(doc!, 0);
    const lower = pianoStaff(doc!, 1);
    const note = createNote({
      id: "one-move",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [note.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              staffId: upper,
              origin: "explicit",
            },
          },
        },
      },
    });

    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("bass");

    store.getState().undoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(upper);
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("treble");
    expect(store.getState().tracks.strings[0]?.pitch).toBe("E5");

    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("bass");
    // Redo restores explicit target assignment — does not re-run pitch split.
    expect(store.getState().tracks.strings[0]?.pitch).toBe("E5");

    store.setState(before);
  });

  it("undo/redo multi-note move is one history entry and restores all assignments", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const upper = pianoStaff(doc!, 0);
    const lower = pianoStaff(doc!, 1);
    const a = createNote({
      id: "multi-a",
      pitch: "G5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const b = createNote({
      id: "multi-b",
      pitch: "B5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    store.setState({
      tracks: { ...emptyTracks(), strings: [a, b] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [a.id, b.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [a.id]: {
              noteId: asNoteId(a.id),
              staffId: upper,
              origin: "explicit",
            },
            [b.id]: {
              noteId: asNoteId(b.id),
              staffId: upper,
              origin: "explicit",
            },
          },
        },
      },
    });

    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(store.getState().historyPast).toHaveLength(1);

    store.getState().undoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[a.id]?.staffId
    ).toBe(upper);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[b.id]?.staffId
    ).toBe(upper);
    expect(store.getState().historyPast).toHaveLength(0);
    expect(store.getState().historyFuture).toHaveLength(1);

    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[a.id]?.staffId
    ).toBe(lower);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[b.id]?.staffId
    ).toBe(lower);

    store.setState(before);
  });

  it("restores chord routing and preserves unrelated assignments", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const upper = pianoStaff(doc!, 0);
    const lower = pianoStaff(doc!, 1);
    const chordHigh = createNote({
      id: "chord-hi",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const chordLow = createNote({
      id: "chord-lo",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const unrelated = createNote({
      id: "unrelated-route",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 4,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    store.setState({
      tracks: { ...emptyTracks(), strings: [chordHigh, chordLow, unrelated] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [chordHigh.id, chordLow.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          contentFingerprint: "chord-fp",
          assignments: {
            [chordHigh.id]: {
              noteId: asNoteId(chordHigh.id),
              staffId: upper,
              origin: "explicit",
            },
            [chordLow.id]: {
              noteId: asNoteId(chordLow.id),
              staffId: lower,
              origin: "explicit",
            },
            [unrelated.id]: {
              noteId: asNoteId(unrelated.id),
              staffId: upper,
              origin: "explicit",
            },
          },
        },
      },
    });

    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[unrelated.id]
        ?.staffId
    ).toBe(upper);

    store.getState().undoNotation();
    const routing = store.getState().orchestralDocument!.noteRouting;
    expect(routing.assignments[chordHigh.id]?.staffId).toBe(upper);
    expect(routing.assignments[chordLow.id]?.staffId).toBe(lower);
    expect(routing.assignments[unrelated.id]?.staffId).toBe(upper);
    expect(routing.assignments[chordHigh.id]?.origin).toBe("explicit");
    expect(routing.assignments[chordLow.id]?.origin).toBe("explicit");

    const diagnostics = verifyStaffRoutingHistoryRestore({
      expected: {
        ...emptyNoteRoutingState(),
        contentFingerprint: "chord-fp",
        assignments: {
          [chordHigh.id]: {
            noteId: asNoteId(chordHigh.id),
            staffId: upper,
            origin: "explicit",
          },
          [chordLow.id]: {
            noteId: asNoteId(chordLow.id),
            staffId: lower,
            origin: "explicit",
          },
          [unrelated.id]: {
            noteId: asNoteId(unrelated.id),
            staffId: upper,
            origin: "explicit",
          },
        },
      },
      actual: routing,
      noteIds: [chordHigh.id, chordLow.id, unrelated.id],
    });
    expect(diagnostics).toEqual([]);

    store.setState(before);
  });

  it("delete/restore prunes and restores routing with notes", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const upper = pianoStaff(doc!, 0);
    const note = createNote({
      id: "delete-route",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [note.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              staffId: upper,
              origin: "explicit",
            },
          },
        },
      },
    });

    store.getState().deleteSelectedMaterial();
    expect(store.getState().tracks.strings).toHaveLength(0);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]
    ).toBeUndefined();

    store.getState().undoNotation();
    expect(store.getState().tracks.strings[0]?.id).toBe(note.id);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(upper);
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("treble");

    store.setState(before);
  });

  it("repitch pushes history and does not overwrite explicit routing", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const lower = pianoStaff(doc!, 1);
    const note = createNote({
      id: "repitch-hist",
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const assignment = {
      noteId: asNoteId(note.id),
      staffId: lower,
      origin: "explicit" as const,
    };

    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeTrack: "strings",
      activeInstrument: "piano",
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: { [note.id]: assignment },
        },
      },
    });

    store.getState().repitchNote("strings", note.id, "C6");
    expect(store.getState().historyPast).toHaveLength(1);
    expect(store.getState().tracks.strings[0]?.pitch).toBe("C6");
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("bass");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);
    expect(
      verifyExplicitRoutingPreserved({
        before: assignment,
        after: store.getState().orchestralDocument!.noteRouting.assignments[note.id],
        noteId: note.id,
      })
    ).toBeNull();

    store.getState().undoNotation();
    expect(store.getState().tracks.strings[0]?.pitch).toBe("C3");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);

    store.setState(before);
  });

  it("history snapshots deep-clone tracks so later mutations cannot corrupt undo", () => {
    const tracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "mut",
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
          track: "strings",
          staffClef: "treble",
        }),
      ],
    };
    const snap = cloneTracksForHistory(tracks);
    tracks.strings[0]!.pitch = "G9";
    tracks.strings[0]!.staffClef = "bass";
    expect(snap.strings[0]?.pitch).toBe("C4");
    expect(snap.strings[0]?.staffClef).toBe("treble");
  });

  it("staff assignment change alters affected system hash and cache entry", () => {
    const upper = asStaffId("staff-upper");
    const lower = asStaffId("staff-lower");
    const moved = createNote({
      id: "hash-move",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const other = createNote({
      id: "hash-other",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 8,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    const prev = epochFromNotesByStaff(
      new Map([
        [upper, [moved]],
        [lower, [other]],
      ])
    );
    const next = epochFromNotesByStaff(
      new Map([
        [upper, []],
        [lower, [{ ...moved, staffClef: "bass" }, other]],
      ])
    );

    const sys0Prev = prev.systems.find((s) => s.systemId === "sys-m0-1")!;
    const sys0Next = next.systems.find((s) => s.systemId === "sys-m0-1")!;
    const sys1Prev = prev.systems.find((s) => s.systemId === "sys-m2-3")!;
    const sys1Next = next.systems.find((s) => s.systemId === "sys-m2-3")!;

    expect(sys0Prev.contentHash).not.toBe(sys0Next.contentHash);
    expect(sys1Prev.contentHash).toBe(sys1Next.contentHash);

    const plan = planSystemCacheInvalidation(prev, next);
    expect(plan.clearAll).toBe(false);
    expect(plan.invalidateSystemIds).toContain("sys-m0-1");
    expect(plan.reusableSystemIds).toContain("sys-m2-3");

    const cache = new SystemRenderCache();
    cache.set(sys0Prev.cacheKey, artifact("sys-m0-1"));
    cache.set(sys1Prev.cacheKey, artifact("sys-m2-3"));
    expect(cache.get(sys0Prev.cacheKey)).toBeDefined();

    applySystemCacheInvalidationPlan(cache, plan);
    expect(cache.get(sys0Prev.cacheKey)).toBeUndefined();
    expect(cache.get(sys1Prev.cacheKey)).toBeDefined();

    expect(
      verifyFullScoreStaffCacheInvalidated({
        systemId: "sys-m0-1",
        contentHashBefore: sys0Prev.contentHash,
        contentHashAfter: sys0Next.contentHash,
        cacheHadEntryBefore: true,
        cacheHasEntryAfter: false,
      })
    ).toBeNull();
  });

  it("opening Current Part does not clear the shared Full Score cache", () => {
    const local = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(local);
    const key = "2f2e-shared-keep";
    local.set(key, artifact("keep"));
    expect(getSharedOrchestralSystemRenderCache().get(key)).toBeDefined();

    setScoreLayoutMode("full");
    setScoreLayoutMode("part");
    expect(getSharedOrchestralSystemRenderCache().get(key)).toBeDefined();
    expect(getSharedOrchestralSystemRenderCache()).toBe(local);

    local.clear();
    setSharedOrchestralSystemRenderCacheForTests(null);
  });
});
