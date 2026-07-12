/**
 * Phase 2F.3D — Voice-aware Current Part note / chord input gate.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import {
  CROSS_STAFF_SUPPORTED,
  findStaffForLegacyInstrument,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { noteUpdatesForPartRepitch } from "@/lib/notation/partStaffAwareRepitch";
import {
  buildStableVoiceId,
  createVoiceAwarePartNote,
  emptyVoiceRoutingState,
  insertVoiceAwareChordNotes,
  listValidVoiceOrdinalsForStaff,
  reconcileVoiceOrdinalForStaff,
  resolvePartVoiceCatalog,
  resolvePartVoiceInputContext,
} from "@/lib/notation/voices";
import { useMusicStore } from "@/store/useMusicStore";
import { setScoreLayoutMode, resetScoreEditorViewForTests } from "@/lib/scoreEditorViewStore";

const projectId = asProjectId("voice-aware-2f3d");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

const UPPER = pianoStaff(0);
const LOWER = pianoStaff(1);

const pianoLayout = resolveLegacyPartStaffLayout({
  activeInstrument: "piano",
  orchestralDocument: {
    ...documentSlice,
    timeline: { measures: [] },
  } as never,
});

function pianoCatalog() {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: {
      ...documentSlice,
      timeline: { measures: [] },
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

describe("Phase 2F.3D — voice-aware note and chord input", () => {
  it("creates notes in Voice 1 and Voice 2 with explicit staff + voice assignments", () => {
    const catalog = pianoCatalog();
    const v1 = createVoiceAwarePartNote({
      pitch: "C5",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      targetStaffId: UPPER,
      layout: pianoLayout,
      document: documentSlice,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 1,
    });
    const v2 = createVoiceAwarePartNote({
      pitch: "E4",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      targetStaffId: UPPER,
      layout: pianoLayout,
      document: documentSlice,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 2,
    });

    expect(v1.ok && v2.ok).toBe(true);
    if (!v1.ok || !v2.ok) return;
    expect(v1.noteRouting.assignments[v1.note.id]?.staffId).toBe(UPPER);
    expect(v2.noteRouting.assignments[v2.note.id]?.staffId).toBe(UPPER);
    expect(v1.voiceRouting.assignments[v1.note.id]).toMatchObject({
      voiceId: buildStableVoiceId(
        catalog.voices[0]!.instrumentId,
        UPPER,
        1
      ),
      origin: "inputContext",
    });
    expect(v2.voiceRouting.assignments[v2.note.id]).toMatchObject({
      voiceId: buildStableVoiceId(
        catalog.voices[0]!.instrumentId,
        UPPER,
        2
      ),
      origin: "inputContext",
    });
    expect(v1.context?.voiceId).not.toBe(v2.context?.voiceId);
  });

  it("keeps active voice independent of upper/lower staff", () => {
    const catalog = pianoCatalog();
    const upperVoice2 = resolvePartVoiceInputContext({
      instrumentId: "piano",
      staffId: UPPER,
      voiceOrdinal: 2,
      voiceDefinitions: catalog.voices,
    });
    const lowerVoice2 = resolvePartVoiceInputContext({
      instrumentId: "piano",
      staffId: LOWER,
      voiceOrdinal: 2,
      voiceDefinitions: catalog.voices,
    });
    expect(upperVoice2.ok && lowerVoice2.ok).toBe(true);
    if (!upperVoice2.ok || !lowerVoice2.ok) return;
    expect(upperVoice2.context.staffId).toBe(UPPER);
    expect(lowerVoice2.context.staffId).toBe(LOWER);
    expect(upperVoice2.context.voiceId).not.toBe(lowerVoice2.context.voiceId);
    expect(reconcileVoiceOrdinalForStaff({
      ordinal: 2,
      staffId: LOWER,
      voiceDefinitions: catalog.voices,
    })).toBe(2);
  });

  it("assigns chord members to the active voice by default", () => {
    const catalog = pianoCatalog();
    const result = insertVoiceAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1 },
        { pitch: "E5", duration: 1 },
        { pitch: "G5", duration: 1 },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: UPPER,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 2,
      layout: pianoLayout,
      document: documentSlice,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const voice2 = buildStableVoiceId(
      catalog.voices[0]!.instrumentId,
      UPPER,
      2
    );
    for (const id of result.createdNoteIds) {
      expect(result.voiceRouting.assignments[id]?.voiceId).toBe(voice2);
      expect(result.voiceRouting.assignments[id]?.origin).toBe("inputContext");
      expect(result.noteRouting.assignments[id]?.staffId).toBe(UPPER);
    }
  });

  it("allows simultaneous chords in different voices at the same onset", () => {
    const catalog = pianoCatalog();
    const first = insertVoiceAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1 },
        { pitch: "E5", duration: 1 },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: UPPER,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 1,
      layout: pianoLayout,
      document: documentSlice,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = insertVoiceAwareChordNotes({
      notes: [
        { pitch: "D4", duration: 1 },
        { pitch: "F4", duration: 1 },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: UPPER,
      tracks: first.tracks,
      noteRouting: first.noteRouting,
      voiceRouting: first.voiceRouting,
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 2,
      layout: pianoLayout,
      document: documentSlice,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.createdNotes.every((note) => note.time === 0)).toBe(true);
    expect(first.createdNotes.every((note) => note.time === 0)).toBe(true);
    const v1 = buildStableVoiceId(catalog.voices[0]!.instrumentId, UPPER, 1);
    const v2 = buildStableVoiceId(catalog.voices[0]!.instrumentId, UPPER, 2);
    for (const id of first.createdNoteIds) {
      expect(second.voiceRouting.assignments[id]?.voiceId).toBe(v1);
    }
    for (const id of second.createdNoteIds) {
      expect(second.voiceRouting.assignments[id]?.voiceId).toBe(v2);
    }
  });

  it("allows per-note explicit voice override within a chord", () => {
    const catalog = pianoCatalog();
    const result = insertVoiceAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1 },
        {
          pitch: "E5",
          duration: 1,
          targetVoiceOrdinal: 3,
        },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      chordDefaultStaffId: UPPER,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 1,
      layout: pianoLayout,
      document: documentSlice,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [a, b] = result.createdNoteIds;
    expect(result.voiceRouting.assignments[a!]?.voiceId).toBe(
      buildStableVoiceId(catalog.voices[0]!.instrumentId, UPPER, 1)
    );
    expect(result.voiceRouting.assignments[b!]?.voiceId).toBe(
      buildStableVoiceId(catalog.voices[0]!.instrumentId, UPPER, 3)
    );
  });

  it("preserves voiceId and staffId on re-pitch", () => {
    const catalog = pianoCatalog();
    const created = createVoiceAwarePartNote({
      pitch: "C5",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      targetStaffId: UPPER,
      layout: pianoLayout,
      document: documentSlice,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 2,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const beforeVoice = created.voiceRouting.assignments[created.note.id];
    const beforeStaff = created.noteRouting.assignments[created.note.id];
    const { notePatch, noteRouting } = noteUpdatesForPartRepitch({
      note: created.note,
      nextPitch: "D5",
      noteRouting: created.noteRouting,
    });
    expect(notePatch).toEqual({ pitch: "D5" });
    expect(noteRouting.assignments[created.note.id]).toEqual(beforeStaff);
    expect(created.voiceRouting.assignments[created.note.id]).toEqual(beforeVoice);
  });

  it("preserves voice routing when clef events change (store path)", () => {
    const store = useMusicStore;
    const before = store.getState();
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    const doc = structuredClone(before.orchestralDocument);
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    store.setState({
      tracks: emptyTracks(),
      activeInstrument: "piano",
      activeTrack: "strings",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
      orchestralDocument: doc,
      inputCaret: {
        ...before.inputCaret,
        voice: 2,
        staffId: upper,
        staffIndex: 0,
        clef: "treble",
        instrumentId: "piano",
        measure: 0,
        beatInMeasure: 0,
        pitch: "C5",
      },
    });

    store.getState().addNotationAt(0, "C5", false, "treble", 0, upper);
    const note = store.getState().tracks.strings[0]!;
    const voiceBefore =
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id];
    const staffBefore =
      store.getState().orchestralDocument?.noteRouting.assignments[note.id];
    expect(voiceBefore?.origin).toBe("inputContext");

    store.getState().addScoreEventAtMeasure(1, {
      kind: "clef",
      clef: "bass",
    });

    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]
    ).toEqual(voiceBefore);
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]
    ).toEqual(staffBefore);
    expect(store.getState().inputCaret.voice).toBe(2);

    store.setState(before);
    resetScoreEditorViewForTests();
  });

  it("commits note + staff + voice in one atomic history transaction", () => {
    const store = useMusicStore;
    const before = store.getState();
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    const doc = structuredClone(before.orchestralDocument);
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    store.setState({
      tracks: emptyTracks(),
      activeInstrument: "piano",
      activeTrack: "strings",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
      orchestralDocument: doc,
      inputCaret: {
        ...before.inputCaret,
        voice: 2,
        staffId: upper,
        staffIndex: 0,
        clef: "treble",
        instrumentId: "piano",
        measure: 0,
        beatInMeasure: 0,
        pitch: "G4",
      },
    });

    store.getState().addNotationAt(0, "G4", false, "treble", 0, upper);
    expect(store.getState().historyPast).toHaveLength(1);
    const note = store.getState().tracks.strings[0]!;
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(upper);
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]?.origin
    ).toBe("inputContext");

    store.getState().undoNotation();
    expect(store.getState().tracks.strings).toHaveLength(0);
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[note.id]
    ).toBeUndefined();
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]
    ).toBeUndefined();

    store.getState().redoNotation();
    expect(store.getState().tracks.strings).toHaveLength(1);
    const restored = store.getState().tracks.strings[0]!;
    expect(
      store.getState().orchestralDocument?.voiceRouting?.assignments[restored.id]
        ?.origin
    ).toBe("inputContext");

    store.setState(before);
    resetScoreEditorViewForTests();
  });

  it("resets to Voice 1 on the primary staff on part switch", () => {
    const store = useMusicStore;
    const before = store.getState();
    store.setState({
      tracks: emptyTracks(),
      activeInstrument: "piano",
      activeTrack: "strings",
      inputCaret: {
        measure: 2,
        beatInMeasure: 1,
        clef: "bass",
        pitch: "C3",
        voice: 3,
        staffId: LOWER,
        staffIndex: 1,
        instrumentId: "piano",
      },
      selectedNoteIds: ["x"],
    });
    store.getState().setActiveInstrument("violin1");
    expect(store.getState().inputCaret.voice).toBe(1);
    expect(store.getState().inputCaret.staffIndex).toBe(0);
    expect(store.getState().inputCaret.clef).toBe("treble");
    expect(store.getState().selectedNoteIds).toEqual([]);
    store.setState(before);
  });

  it("does not create cross-staff beam metadata", () => {
    expect(CROSS_STAFF_SUPPORTED).toBe(false);
    const catalog = pianoCatalog();
    const result = insertVoiceAwareChordNotes({
      notes: [
        { pitch: "C5", duration: 1, targetStaffId: UPPER },
        { pitch: "C3", duration: 1, targetStaffId: LOWER },
      ],
      onsetTime: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      voiceOrdinal: 1,
      layout: pianoLayout,
      document: documentSlice,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const note of result.createdNotes) {
      expect(note).not.toHaveProperty("crossStaffBeam");
      expect(note).not.toHaveProperty("beamGroupId");
    }
    const source = JSON.stringify(result);
    expect(source).not.toMatch(/crossStaffBeam|beamGroup/i);
  });

  it("lists only valid voices for the active staff", () => {
    const catalog = pianoCatalog();
    expect(
      listValidVoiceOrdinalsForStaff({
        staffId: UPPER,
        voiceDefinitions: catalog.voices,
      })
    ).toEqual([1, 2, 3, 4]);
  });

  it("store setInputVoice changes voice without moving staff", () => {
    const store = useMusicStore;
    const before = store.getState();
    const upper = findStaffForLegacyInstrument(
      before.orchestralDocument!,
      "piano",
      0
    )!;
    store.setState({
      activeInstrument: "piano",
      orchestralDocument: before.orchestralDocument,
      inputCaret: {
        measure: 0,
        beatInMeasure: 0,
        clef: "treble",
        pitch: "C5",
        voice: 1,
        staffId: upper,
        staffIndex: 0,
        instrumentId: "piano",
      },
    });
    store.getState().setInputVoice(2);
    expect(store.getState().inputCaret.voice).toBe(2);
    expect(store.getState().inputCaret.staffId).toBe(upper);
    expect(store.getState().inputCaret.clef).toBe("treble");
    store.setState(before);
  });

  it("failed voice routing leaves no orphan note", () => {
    const created = createVoiceAwarePartNote({
      pitch: "C5",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      targetStaffId: UPPER,
      layout: pianoLayout,
      document: documentSlice,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: [], // no catalog → staff-only success path
      voiceOrdinal: 1,
    });
    // Empty definitions is a soft skip (staff-only), not an orphan failure.
    expect(created.ok).toBe(true);

    const failed = createVoiceAwarePartNote({
      pitch: "C5",
      duration: 1,
      time: 0,
      instrumentId: "piano",
      track: "strings",
      velocity: 80,
      targetStaffId: UPPER,
      layout: pianoLayout,
      document: documentSlice,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      voiceOrdinal: 1,
      targetVoiceId: asStaffId("missing-voice") as never,
    });
    expect(failed.ok).toBe(false);
  });
});
