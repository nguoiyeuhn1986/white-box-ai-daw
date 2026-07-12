/**
 * Phase 2F.3C — Multi-voice Current Part rendering preparation gate.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  buildDefaultVoicesForPartLayout,
  buildStableVoiceId,
  clearVoiceHitboxes,
  createEmptyVoiceHitboxRegistry,
  emptyVoiceRoutingState,
  preparePartMeasureVoices,
  rebuildVoiceHitboxesForPart,
  resolveVoiceStemPolicy,
  validateMeasureVoiceDurations,
  type VoiceRoutingState,
} from "@/lib/notation/voices";
import { useMusicStore } from "@/store/useMusicStore";

const projectId = asProjectId("multi-voice-2f3c");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function violinStaff() {
  return findStaffForLegacyInstrument(documentSlice, "violin1", 0)!;
}

const PIANO = asInstrumentId("piano");
const VIOLIN = asInstrumentId("violin1");
const UPPER = pianoStaff(0);
const LOWER = pianoStaff(1);
const VIOLIN_STAFF = violinStaff();

const pianoLayout = resolveLegacyPartStaffLayout({
  activeInstrument: "piano",
  orchestralDocument: {
    ...documentSlice,
    timeline: { measures: [] },
  } as never,
});

const violinLayout = resolveLegacyPartStaffLayout({
  activeInstrument: "violin1",
  orchestralDocument: {
    ...documentSlice,
    timeline: { measures: [] },
  } as never,
});

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: UPPER, role: "upper" },
      { staffId: LOWER, role: "lower" },
    ],
    additionalOrdinalsPerStaff: [2, 3, 4],
  });
}

function violinCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: VIOLIN,
    staves: [{ staffId: VIOLIN_STAFF, role: "main" }],
  });
}

function routeStaff(
  noteId: string,
  staffId: ReturnType<typeof asStaffId>,
  routing = emptyNoteRoutingState()
) {
  routing.assignments[noteId] = {
    noteId: asNoteId(noteId),
    staffId,
    origin: "explicit",
  };
  return routing;
}

function assignVoice(
  noteId: string,
  voiceId: ReturnType<typeof buildStableVoiceId>,
  routing: VoiceRoutingState = emptyVoiceRoutingState()
): VoiceRoutingState {
  return {
    assignments: {
      ...routing.assignments,
      [noteId]: {
        noteId: asNoteId(noteId),
        voiceId,
        origin: "explicit",
      },
    },
  };
}

describe("Phase 2F.3C — multi-voice Current Part rendering prep", () => {
  it("prepares Voice 1 and Voice 2 as independent simultaneous voices", () => {
    const catalog = pianoCatalog();
    const v1 = createNote({
      id: "v1",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const v2 = createNote({
      id: "v2",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const noteRouting = emptyNoteRoutingState();
    routeStaff(v1.id, UPPER, noteRouting);
    routeStaff(v2.id, UPPER, noteRouting);
    let voiceRouting = emptyVoiceRoutingState();
    voiceRouting = assignVoice(
      v1.id,
      buildStableVoiceId(PIANO, UPPER, 1),
      voiceRouting
    );
    voiceRouting = assignVoice(
      v2.id,
      buildStableVoiceId(PIANO, UPPER, 2),
      voiceRouting
    );

    const plan = preparePartMeasureVoices({
      notes: [v1, v2],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    const measure0 = plan.voices.filter((voice) => voice.measureIndex === 0);
    expect(measure0).toHaveLength(2);
    expect(measure0.map((voice) => voice.voiceOrdinal).sort()).toEqual([1, 2]);
    expect(new Set(measure0.map((voice) => String(voice.voiceId))).size).toBe(2);
    expect(measure0.every((voice) => String(voice.staffId) === String(UPPER))).toBe(
      true
    );
  });

  it("uses independent stem directions when two voices share a staff", () => {
    expect(
      resolveVoiceStemPolicy({
        ordinal: 1,
        stemPolicy: "auto",
        activeVoiceCountOnStaff: 2,
      }).direction
    ).toBe("up");
    expect(
      resolveVoiceStemPolicy({
        ordinal: 2,
        stemPolicy: "auto",
        activeVoiceCountOnStaff: 2,
      }).direction
    ).toBe("down");
    expect(
      resolveVoiceStemPolicy({
        ordinal: 1,
        stemPolicy: "auto",
        activeVoiceCountOnStaff: 1,
      }).direction
    ).toBe("auto");
  });

  it("keeps the same onset in two voices without merging", () => {
    const catalog = pianoCatalog();
    const a = createNote({
      id: "same-a",
      pitch: "G5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    });
    const b = createNote({
      id: "same-b",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    });
    const noteRouting = emptyNoteRoutingState();
    routeStaff(a.id, UPPER, noteRouting);
    routeStaff(b.id, UPPER, noteRouting);
    let voiceRouting = assignVoice(a.id, buildStableVoiceId(PIANO, UPPER, 1));
    voiceRouting = assignVoice(
      b.id,
      buildStableVoiceId(PIANO, UPPER, 2),
      voiceRouting
    );

    const plan = preparePartMeasureVoices({
      notes: [a, b],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    const voices = plan.voices.filter((voice) => voice.measureIndex === 0);
    expect(voices).toHaveLength(2);
    for (const voice of voices) {
      const notes = voice.tickables.filter((t) => t.kind === "note");
      expect(notes).toHaveLength(1);
      expect(notes[0]!.onsetInMeasure).toBeCloseTo(1, 5);
    }
  });

  it("preserves different rhythms across two voices", () => {
    const catalog = pianoCatalog();
    const half = createNote({
      id: "half",
      pitch: "C5",
      duration: 2,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "h",
    });
    const eights = [
      createNote({
        id: "e1",
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "e2",
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 0.5,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "e3",
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "e4",
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 1.5,
        instrument: "piano",
        writtenDuration: "8",
      }),
    ];
    const noteRouting = emptyNoteRoutingState();
    routeStaff(half.id, UPPER, noteRouting);
    for (const note of eights) routeStaff(note.id, UPPER, noteRouting);
    let voiceRouting = assignVoice(half.id, buildStableVoiceId(PIANO, UPPER, 1));
    for (const note of eights) {
      voiceRouting = assignVoice(
        note.id,
        buildStableVoiceId(PIANO, UPPER, 2),
        voiceRouting
      );
    }

    const plan = preparePartMeasureVoices({
      notes: [half, ...eights],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    const voice1 = plan.voices.find((voice) => voice.voiceOrdinal === 1)!;
    const voice2 = plan.voices.find((voice) => voice.voiceOrdinal === 2)!;
    expect(voice1.tickables.filter((t) => t.kind === "note")).toHaveLength(1);
    expect(voice2.tickables.filter((t) => t.kind === "note")).toHaveLength(4);
    expect(voice1.stemDirection).toBe("up");
    expect(voice2.stemDirection).toBe("down");
  });

  it("allows upper and lower Piano staffs to each contain multiple voices", () => {
    const catalog = pianoCatalog();
    const notes = [
      createNote({
        id: "u1",
        pitch: "C5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "u2",
        pitch: "E5",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "l1",
        pitch: "C3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "l2",
        pitch: "E3",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
    ];
    const noteRouting = emptyNoteRoutingState();
    routeStaff("u1", UPPER, noteRouting);
    routeStaff("u2", UPPER, noteRouting);
    routeStaff("l1", LOWER, noteRouting);
    routeStaff("l2", LOWER, noteRouting);
    let voiceRouting = emptyVoiceRoutingState();
    voiceRouting = assignVoice("u1", buildStableVoiceId(PIANO, UPPER, 1), voiceRouting);
    voiceRouting = assignVoice("u2", buildStableVoiceId(PIANO, UPPER, 2), voiceRouting);
    voiceRouting = assignVoice("l1", buildStableVoiceId(PIANO, LOWER, 1), voiceRouting);
    voiceRouting = assignVoice("l2", buildStableVoiceId(PIANO, LOWER, 2), voiceRouting);

    const plan = preparePartMeasureVoices({
      notes,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    const upper = plan.voices.filter((v) => String(v.staffId) === String(UPPER));
    const lower = plan.voices.filter((v) => String(v.staffId) === String(LOWER));
    expect(upper).toHaveLength(2);
    expect(lower).toHaveLength(2);
    expect(upper.every((v) => v.staffIndex === 0)).toBe(true);
    expect(lower.every((v) => v.staffIndex === 1)).toBe(true);
  });

  it("does not move notes between staffs when voice identity changes", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "sticky",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const noteRouting = routeStaff(note.id, UPPER);
    const voiceRouting = assignVoice(
      note.id,
      // Intentionally assign to a lower-staff Voice 2 — staff stays upper.
      buildStableVoiceId(PIANO, LOWER, 2)
    );

    const plan = preparePartMeasureVoices({
      notes: [note],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    expect(plan.voices).toHaveLength(1);
    expect(String(plan.voices[0]!.staffId)).toBe(String(UPPER));
    expect(plan.voices[0]!.staffIndex).toBe(0);
    expect(plan.voices[0]!.voiceOrdinal).toBe(2);
  });

  it("respects 6/8 voice durations", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "sixeight",
      pitch: "C5",
      duration: 1.5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
      dotted: true,
    });
    const noteRouting = routeStaff(note.id, UPPER);
    const voiceRouting = assignVoice(
      note.id,
      buildStableVoiceId(PIANO, UPPER, 1)
    );

    const plan = preparePartMeasureVoices({
      notes: [note],
      instrumentId: "piano",
      measureBeats: 3,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    const voice = plan.voices[0]!;
    const musical = voice.tickables.filter((t) => t.kind === "note");
    expect(musical).toHaveLength(1);
    expect(musical[0]!.dotted).toBe(true);
    // Dotted quarter (1.5) + generated rests fill 3/4-of-compound 6/8 (= 3 quarter beats).
    expect(voice.filledBeats).toBeCloseTo(3, 2);
    expect(
      voice.tickables.some((t) => t.kind === "rest" && t.generated)
    ).toBe(true);
  });

  it("keeps rendering rests out of persisted note / voiceRouting data", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "gap",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "q",
    });
    const noteRouting = routeStaff(note.id, UPPER);
    const voiceRoutingBefore = assignVoice(
      note.id,
      buildStableVoiceId(PIANO, UPPER, 1)
    );
    const tracksBefore = structuredClone({
      ...emptyTracks(),
      strings: [note],
    });
    const routingBefore = structuredClone(voiceRoutingBefore);

    const plan = preparePartMeasureVoices({
      notes: [note],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting: voiceRoutingBefore,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    const generated = plan.voices[0]!.tickables.filter(
      (t) => t.kind === "rest" && t.generated
    );
    expect(generated.length).toBeGreaterThan(0);
    expect(tracksBefore.strings).toEqual([note]);
    expect(voiceRoutingBefore).toEqual(routingBefore);
    expect(
      plan.voices[0]!.tickables
        .filter((t) => t.kind === "note")
        .every((t) => t.generated === false)
    ).toBe(true);
  });

  it("emits invalid duration diagnostics for underfull and overfull voices", () => {
    expect(
      validateMeasureVoiceDurations({
        filledBeats: 2,
        measureBeats: 4,
        voiceId: "v",
        measureIndex: 0,
      })?.code
    ).toBe("VOICE_DURATION_UNDERFULL");
    expect(
      validateMeasureVoiceDurations({
        filledBeats: 5,
        measureBeats: 4,
        voiceId: "v",
        measureIndex: 0,
      })?.code
    ).toBe("VOICE_DURATION_OVERFULL");

    const catalog = pianoCatalog();
    const over = createNote({
      id: "over",
      pitch: "C5",
      duration: 5,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "w",
    });
    // Force overfull by stacking two whole notes in one voice/measure.
    const over2 = createNote({
      id: "over2",
      pitch: "E5",
      duration: 4,
      velocity: 80,
      time: 1,
      instrument: "piano",
      writtenDuration: "w",
    });
    const noteRouting = emptyNoteRoutingState();
    routeStaff(over.id, UPPER, noteRouting);
    routeStaff(over2.id, UPPER, noteRouting);
    let voiceRouting = assignVoice(over.id, buildStableVoiceId(PIANO, UPPER, 1));
    voiceRouting = assignVoice(
      over2.id,
      buildStableVoiceId(PIANO, UPPER, 1),
      voiceRouting
    );

    const plan = preparePartMeasureVoices({
      notes: [over, over2],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    expect(
      plan.diagnostics.some((d) => d.code === "VOICE_DURATION_OVERFULL")
    ).toBe(true);
    // Overfull material is retained (not silently truncated).
    expect(
      plan.voices[0]!.tickables.filter((t) => t.kind === "note").length
    ).toBe(2);
  });

  it("emits VOICE_RENDER_ASSIGNMENT_MISSING when multi-voice staff lacks assignment", () => {
    const catalog = pianoCatalog();
    const note = createNote({
      id: "missing",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "q",
    });
    const noteRouting = routeStaff(note.id, UPPER);
    const plan = preparePartMeasureVoices({
      notes: [note],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: pianoLayout,
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });
    expect(
      plan.diagnostics.some((d) => d.code === "VOICE_RENDER_ASSIGNMENT_MISSING")
    ).toBe(true);
  });

  it("clears stale voice hitboxes on part switch", () => {
    const registry = createEmptyVoiceHitboxRegistry();
    rebuildVoiceHitboxesForPart({
      registry,
      instrumentId: "piano",
      voices: [
        {
          voiceId: "voice-a",
          staffId: String(UPPER),
          staffIndex: 0,
          measureIndex: 0,
          tickables: [
            {
              kind: "note",
              noteIds: ["stale-note"],
              onsetInMeasure: 0,
            },
          ],
        },
      ],
    });
    expect(registry.byNoteId.has("stale-note")).toBe(true);

    clearVoiceHitboxes(registry);
    expect(registry.byNoteId.size).toBe(0);
    expect(registry.instrumentId).toBeNull();

    rebuildVoiceHitboxesForPart({
      registry,
      instrumentId: "violin1",
      voices: [],
    });
    expect(registry.byNoteId.has("stale-note")).toBe(false);
    expect(registry.instrumentId).toBe("violin1");

    const store = useMusicStore;
    const before = store.getState();
    store.setState({
      tracks: emptyTracks(),
      activeInstrument: "piano",
      activeTrack: "strings",
      selectedNoteIds: ["stale-note"],
    });
    store.getState().setActiveInstrument("violin1");
    expect(store.getState().selectedNoteIds).toEqual([]);
    expect(store.getState().activeInstrument).toBe("violin1");
    store.setState(before);
  });

  it("leaves single-voice instruments as one auto-stem voice", () => {
    const catalog = violinCatalog();
    const note = createNote({
      id: "solo",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
      writtenDuration: "q",
    });
    const noteRouting = routeStaff(note.id, VIOLIN_STAFF);
    const plan = preparePartMeasureVoices({
      notes: [note],
      instrumentId: "violin1",
      measureBeats: 4,
      partStaffLayout: violinLayout,
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });

    expect(plan.voices).toHaveLength(1);
    expect(plan.voices[0]!.voiceOrdinal).toBe(1);
    expect(plan.voices[0]!.stemDirection).toBe("auto");
    expect(
      plan.diagnostics.filter((d) => d.code === "VOICE_RENDER_ASSIGNMENT_MISSING")
    ).toHaveLength(0);
    expect(plan.voices[0]!.tickables.filter((t) => t.kind === "note")).toHaveLength(
      1
    );
  });
});
