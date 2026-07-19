/**
 * Phase 2F.2F — Piano/Harp Editing Integration Gate.
 *
 * Automated regression for all Phase 2F.2 behavior. No new product features.
 * Run: npx vitest run src/lib/engraving/__tests__/phase2f2fIntegrationGate.test.ts
 */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { CROSS_STAFF_SUPPORTED } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  insertStaffAwareChordNotes,
} from "@/lib/notation/partStaffAwareInput";
import { resolvePartStaffMoveCommands } from "@/lib/notation/partStaffMoveCommandPolicy";
import { allowsNoteEntry } from "@/lib/scoreEditMode";
import {
  resolveScoreEditorRendererDecision,
  scoreScopeFromLayoutMode,
} from "@/components/notation/scoreEditorRendererDecision";
import { resolveOrchestralViewState } from "@/lib/engraving/orchestralViewResolver";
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
import { emptySystemEngravingMetaMaps } from "@/lib/engraving/systemEngravingMeta";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
  setScorePitchMode,
  getScoreEditorViewSnapshot,
} from "@/lib/scoreEditorViewStore";
import { useMusicStore } from "@/store/useMusicStore";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";

const TOPOLOGY = [
  { id: "violin1", clef: "treble", paired: false, staves: 1 },
  { id: "viola", clef: "alto", paired: false, staves: 1 },
  { id: "cello", clef: "bass", paired: false, staves: 1 },
  { id: "contrabass", clef: "bass", paired: false, staves: 1 },
  { id: "timpani", clef: "percussion", paired: false, staves: 1 },
  { id: "piano", clef: "treble", paired: true, staves: 2 },
  { id: "harp", clef: "treble", paired: true, staves: 2 },
] as const;

const PART_SWITCH = ["piano", "violin1", "harp", "cello", "piano"] as const;

function pianoOrHarpStaff(
  document: NonNullable<
    ReturnType<typeof useMusicStore.getState>["orchestralDocument"]
  >,
  instrumentId: "piano" | "harp",
  index: 0 | 1
) {
  return findStaffForLegacyInstrument(document, instrumentId, index)!;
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

function model(): OrchestralRenderModel {
  return {
    mode: "fullScore",
    pitchDisplay: "concert",
    timeline: { measures: [] },
    staves: [],
    groups: [],
    scoreEvents: [],
    revision: "rev-2f2f",
    warnings: [],
    systemEngravingMeta: emptySystemEngravingMetaMaps(),
  };
}

function epochFromNotesByStaff(
  notesByStaff: Map<ReturnType<typeof asStaffId>, Note[]>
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

describe("Phase 2F.2F — Piano/Harp editing integration gate", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScorePitchMode("concert");
  });

  afterEach(() => {
    resetScoreEditorViewForTests();
  });

  it("preserves single-staff and paired-staff topology for all gate instruments", () => {
    for (const part of TOPOLOGY) {
      const layout = resolveLegacyPartStaffLayout({ activeInstrument: part.id });
      expect(layout.isPaired).toBe(part.paired);
      expect(layout.staves).toHaveLength(part.staves);
      expect(layout.staves[0]?.clef).toBe(part.clef);
      if (part.paired) {
        expect(layout.staves.map((slot) => slot.clef)).toEqual(["treble", "bass"]);
      }
    }
  });

  it("keeps Full Score read-only, written Full Score on orchestral, Current Part editable", () => {
    expect(scoreScopeFromLayoutMode("full")).toBe("fullScore");
    expect(scoreScopeFromLayoutMode("part")).toBe("currentPart");

    const fullConcert = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    expect(fullConcert.renderer).toBe("orchestral");
    expect(fullConcert.readOnly).toBe(true);

    const fullWritten = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "written",
      layoutMode: "fullScore",
    });
    expect(fullWritten.renderer).toBe("orchestral");
    expect(fullWritten.readOnly).toBe(true);
    expect(fullWritten.diagnostic?.code).toBeUndefined();

    const store = useMusicStore.getState();
    const doc = store.orchestralDocument!;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project: {
        tracks: store.tracks,
        orchestralDocument: {
          ...doc,
          layoutSettings: {
            ...doc.layoutSettings,
            hideEmptyStaves: false,
            useOrchestralScoreRenderer: true,
          },
        },
      },
      devOrchestralRendererOverride: true,
    });
    expect(decision.useOrchestral).toBe(true);
    expect(decision.scope).toBe("fullScore");

    const partDecision = resolveScoreEditorRendererDecision({
      layoutMode: "part",
      pitchMode: "concert",
      project: {
        tracks: store.tracks,
        orchestralDocument: store.orchestralDocument,
      },
      devOrchestralRendererOverride: true,
    });
    expect(partDecision.useOrchestral).toBe(false);
    expect(partDecision.scope).toBe("currentPart");

    expect(allowsNoteEntry("noteInput")).toBe(true);
    expect(allowsNoteEntry("select")).toBe(false);
    // Chord entry is a dedicated Current Part path (not Full Score).
    expect(typeof useMusicStore.getState().insertStaffAwareChord).toBe("function");
    expect(typeof useMusicStore.getState().moveSelectedNotesToPartStaff).toBe(
      "function"
    );

    const moveBlocked = resolvePartStaffMoveCommands({
      layoutMode: "full",
      activeInstrument: "piano",
      selectedNoteIds: ["n1"],
      scoreEditorFocused: true,
      orchestralDocument: store.orchestralDocument,
    });
    expect(moveBlocked.anyEnabled).toBe(false);
    expect(moveBlocked.upper.disabledReason).toMatch(/read-only Full Score/i);
  });

  it("Piano: sticky staff input, move, undo/redo, repitch, chords, no cross-staff beam", () => {
    expect(CROSS_STAFF_SUPPORTED).toBe(false);

    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(doc).toBeTruthy();
    const upper = pianoOrHarpStaff(doc!, "piano", 0);
    const lower = pianoOrHarpStaff(doc!, "piano", 1);

    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "piano",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      selectedNoteIds: [],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: { ...emptyNoteRoutingState(), assignments: {} },
      },
    });

    // Low note on upper staff stays upper.
    store.getState().addNotationAt(0, "C3", false, "treble", 0, upper);
    const lowOnUpper = store.getState().tracks.strings[0]!;
    expect(lowOnUpper.staffClef).toBe("treble");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[lowOnUpper.id]
        ?.staffId
    ).toBe(upper);

    // High note on lower staff stays lower.
    store.getState().addNotationAt(0, "C6", false, "bass", 1, lower);
    const highOnLower = store.getState().tracks.strings[1]!;
    expect(highOnLower.staffClef).toBe("bass");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[highOnLower.id]
        ?.staffId
    ).toBe(lower);

    // Move selected + undo/redo.
    store.setState({ selectedNoteIds: [lowOnUpper.id] });
    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[lowOnUpper.id]
        ?.staffId
    ).toBe(lower);
    store.getState().undoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[lowOnUpper.id]
        ?.staffId
    ).toBe(upper);
    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[lowOnUpper.id]
        ?.staffId
    ).toBe(lower);

    // Re-pitch across threshold keeps explicit staff.
    store.setState({ selectedNoteIds: [highOnLower.id] });
    store.getState().repitchNote("strings", highOnLower.id, "C6");
    // already C6 — no-op; force a crossing repitch from bass-assigned note
    const bassNote = store.getState().tracks.strings.find((n) => n.id === highOnLower.id)!;
    store.getState().updateNote("strings", bassNote.id, { pitch: "C3" });
    // reset history then repitch up across middle C
    store.setState({ historyPast: [], historyFuture: [] });
    store.getState().repitchNote("strings", bassNote.id, "C6");
    expect(store.getState().tracks.strings.find((n) => n.id === bassNote.id)?.staffClef).toBe(
      "bass"
    );
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[bassNote.id]?.staffId
    ).toBe(lower);

    // Upper-staff chord + split-staff chord without cross-staff beam metadata.
    const upperChord = insertStaffAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1, targetStaffId: upper },
        { pitch: "E5", duration: 1, targetStaffId: upper },
        { pitch: "G5", duration: 1, targetStaffId: upper },
      ],
      onsetTime: 4,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      layout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: doc,
      }),
      document: doc,
    });
    expect(upperChord.ok).toBe(true);
    if (upperChord.ok) {
      expect(upperChord.createdNotes.every((n) => n.staffClef === "treble")).toBe(true);
    }

    const splitChord = insertStaffAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1, targetStaffId: upper },
        { pitch: "C3", duration: 1, targetStaffId: lower },
      ],
      onsetTime: 8,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      layout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: doc,
      }),
      document: doc,
    });
    expect(splitChord.ok).toBe(true);
    if (splitChord.ok) {
      for (const note of splitChord.createdNotes) {
        expect(note).not.toHaveProperty("beam");
        expect(note).not.toHaveProperty("beamGroupId");
        expect(note).not.toHaveProperty("crossStaff");
      }
      expect(splitChord.createdNotes.map((n) => n.staffClef).sort()).toEqual([
        "bass",
        "treble",
      ]);
    }

    store.setState(before);
  });

  it("Harp: sticky staff input, move, pitch edit, undo/redo", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(doc).toBeTruthy();
    const upper = pianoOrHarpStaff(doc!, "harp", 0);
    const lower = pianoOrHarpStaff(doc!, "harp", 1);

    store.setState({
      tracks: emptyTracks(),
      activeTrack: "strings",
      activeInstrument: "harp",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      selectedNoteIds: [],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: { ...emptyNoteRoutingState(), assignments: {} },
      },
    });

    store.getState().addNotationAt(0, "C3", false, "treble", 0, upper);
    const low = store.getState().tracks.strings[0]!;
    expect(low.instrument).toBe("harp");
    expect(low.staffClef).toBe("treble");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[low.id]?.staffId
    ).toBe(upper);

    store.getState().addNotationAt(0, "A5", false, "bass", 1, lower);
    const high = store.getState().tracks.strings[1]!;
    expect(high.staffClef).toBe("bass");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[high.id]?.staffId
    ).toBe(lower);

    store.setState({ selectedNoteIds: [low.id] });
    store.getState().moveSelectedNotesToPartStaff("lower");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[low.id]?.staffId
    ).toBe(lower);
    store.getState().undoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[low.id]?.staffId
    ).toBe(upper);
    store.getState().redoNotation();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[low.id]?.staffId
    ).toBe(lower);

    store.getState().repitchNote("strings", high.id, "C6");
    expect(store.getState().tracks.strings.find((n) => n.id === high.id)?.staffClef).toBe(
      "bass"
    );
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[high.id]?.staffId
    ).toBe(lower);

    store.setState(before);
  });

  it("part switch Piano→Violin→Harp→Cello→Piano clears selection and resets caret staff identity", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument!;

    store.setState({
      tracks: {
        ...emptyTracks(),
        strings: [
          createNote({
            id: "stale-sel",
            pitch: "C4",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "piano",
            track: "strings",
            staffClef: "treble",
          }),
        ],
      },
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: ["stale-sel"],
      inputCaret: {
        measure: 3,
        beatInMeasure: 2,
        clef: "bass",
        pitch: "C3",
        voice: 1,
        staffId: pianoOrHarpStaff(doc, "piano", 1),
        staffIndex: 1,
        instrumentId: "piano",
      },
    });

    const expectedClefs: Record<(typeof PART_SWITCH)[number], string> = {
      piano: "treble",
      violin1: "treble",
      harp: "treble",
      cello: "bass",
    };

    for (const instrumentId of PART_SWITCH) {
      store.getState().setActiveInstrument(instrumentId);
      const state = store.getState();
      expect(state.activeInstrument).toBe(instrumentId);
      expect(state.selectedNoteIds).toEqual([]);
      expect(state.inputCaret.instrumentId).toBe(instrumentId);
      expect(state.inputCaret.clef).toBe(expectedClefs[instrumentId]);
      expect(state.inputCaret.staffIndex).toBe(0);
      expect(state.inputCaret.measure).toBe(0);
      expect(state.inputCaret.beatInMeasure).toBe(0);
      // Hitbox / staff identity must belong to the new part primary staff.
      if (instrumentId === "piano" || instrumentId === "harp") {
        expect(state.inputCaret.staffId).toBe(
          pianoOrHarpStaff(doc, instrumentId, 0)
        );
      } else {
        expect(state.inputCaret.staffId).toBe(
          findStaffForLegacyInstrument(doc, instrumentId, 0)
        );
      }
    }

    store.setState(before);
  });

  it("Full Score staff move invalidates affected system cache; Current Part open keeps shared cache", () => {
    const upper = asStaffId("staff-upper");
    const lower = asStaffId("staff-lower");
    const moved = createNote({
      id: "fs-move",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const other = createNote({
      id: "fs-other",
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
    expect(sys0Prev.contentHash).not.toBe(sys0Next.contentHash);

    const planInv = planSystemCacheInvalidation(prev, next);
    expect(planInv.clearAll).toBe(false);
    expect(planInv.invalidateSystemIds).toContain("sys-m0-1");
    expect(planInv.reusableSystemIds).toContain("sys-m2-3");

    const cache = new SystemRenderCache();
    cache.set(sys0Prev.cacheKey, artifact("sys-m0-1"));
    cache.set(sys1Prev.cacheKey, artifact("sys-m2-3"));
    applySystemCacheInvalidationPlan(cache, planInv);
    expect(cache.get(sys0Prev.cacheKey)).toBeUndefined();
    expect(cache.get(sys1Prev.cacheKey)).toBeDefined();

    const shared = new SystemRenderCache();
    setSharedOrchestralSystemRenderCacheForTests(shared);
    const key = "2f2f-shared-keep";
    shared.set(key, artifact("keep"));
    setScoreLayoutMode("full");
    setScorePitchMode("concert");
    setScoreLayoutMode("part");
    expect(getScoreEditorViewSnapshot().layoutMode).toBe("part");
    expect(getSharedOrchestralSystemRenderCache().get(key)).toBeDefined();
    expect(getSharedOrchestralSystemRenderCache()).toBe(shared);
    shared.clear();
    setSharedOrchestralSystemRenderCacheForTests(null);
  });

  it("store history restores Piano staffId + staffClef together after delete", () => {
    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    const upper = pianoOrHarpStaff(doc!, "piano", 0);
    const note = createNote({
      id: "gate-del",
      pitch: "D5",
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
    store.getState().undoNotation();
    expect(store.getState().tracks.strings[0]?.staffClef).toBe("treble");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(upper);

    store.setState(before);
  });
});
