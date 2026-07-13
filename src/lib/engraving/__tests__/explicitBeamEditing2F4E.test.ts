/**
 * Phase 2F.4E — Explicit beam join / break editing gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asProjectId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  emptyBeamOverrideState,
  type BeamOverride,
} from "@/types/beamOverride";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import {
  createBeamBreak,
  createBeamJoin,
  removeBeamOverridesForNotes,
  restoreAutomaticBeaming,
} from "@/lib/notation/beamOverrideCommands";
import { createTripletGroup } from "@/lib/notation/tupletCommands";
import { createCrossStaffBeam } from "@/lib/notation/crossStaffBeamCommands";
import { listBeamOverrideCommands } from "@/lib/notation/beamOverrideCommandPolicy";
import { preparePartMeasureVoices } from "@/lib/notation/voices/preparePartMeasureVoices";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
}

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: UPPER, role: "upper" },
      { staffId: asStaffId("staff-piano-lower"), role: "lower" },
    ],
  });
}

function voiceIdUpper(ordinal: 1 | 2 = 1) {
  return buildStableVoiceId(PIANO, UPPER, ordinal);
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f4e-beam"),
    title: "2F.4E",
  }).project.orchestralDocument!;
}

function fourEighths(prefix: string) {
  return [0, 1, 2, 3].map((i) =>
    createNote({
      id: `${prefix}${i + 1}`,
      pitch: "C4",
      duration: 0.5,
      velocity: 80,
      time: i * 0.5,
      instrument: "piano",
      writtenDuration: "8",
    })
  );
}

describe("Phase 2F.4E — explicit beam join and break", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: null,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
  });

  it("creates an explicit normal beam without mutating note content", () => {
    const catalog = pianoCatalog();
    const notes = fourEighths("b");
    const tracks = emptyTracks();
    tracks.strings.push(...notes);
    const document = seedDocument();
    const frozen = freezeDeep(structuredClone(tracks));

    const result = createBeamJoin({
      noteIds: ["b2", "b1", "b3", "b4"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
      measureBeats: 4,
    });

    expect(result.changed).toBe(true);
    const override = Object.values(result.beamOverrides.overrides)[0]!;
    expect(override.relation).toBe("beamOverride");
    expect(override.mode).toBe("beam");
    expect(override.noteIds.map(String)).toEqual(["b1", "b2", "b3", "b4"]);
    expect(tracks).toEqual(frozen);
    expect(notes.every((note) => note.duration === 0.5)).toBe(true);
  });

  it("creates a beam break and restores automatic beaming", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(...fourEighths("k"));
    const document = seedDocument();

    const joined = createBeamJoin({
      noteIds: ["k1", "k2", "k3", "k4"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
      measureBeats: 4,
    });
    expect(joined.changed).toBe(true);

    // Break conflicts with an existing join on the same notes.
    const blocked = createBeamBreak({
      noteIds: ["k3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: joined.beamOverrides,
      document,
      measureBeats: 4,
    });
    expect(blocked.changed).toBe(false);
    expect(
      blocked.diagnostics.some((d) => d.code === "BEAM_OVERRIDE_CONFLICT")
    ).toBe(true);

    const cleared = restoreAutomaticBeaming({
      noteIds: ["k1"],
      beamOverrides: joined.beamOverrides,
    });
    expect(cleared.changed).toBe(true);
    expect(Object.keys(cleared.beamOverrides.overrides)).toHaveLength(0);

    const broken = createBeamBreak({
      noteIds: ["k3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: cleared.beamOverrides,
      document,
      measureBeats: 4,
    });
    expect(broken.changed).toBe(true);
    const brk = Object.values(broken.beamOverrides.overrides)[0]!;
    expect(brk.mode).toBe("break");
    expect(brk.noteIds.map(String)).toEqual(["k3"]);

    const removed = removeBeamOverridesForNotes({
      noteIds: ["k3"],
      beamOverrides: broken.beamOverrides,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.beamOverrides.overrides)).toHaveLength(0);
  });

  it("rejects different voices and non-beamable durations", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "v1",
        pitch: "C4",
        duration: 0.5,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "v2",
        pitch: "D4",
        duration: 0.5,
        velocity: 80,
        time: 0.5,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "q1",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "q2",
        pitch: "F4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const document = seedDocument();
    const voiceA = voiceIdUpper(1);
    const voiceB = voiceIdUpper(2);
    const voices = [
      ...catalog.voices,
      {
        id: voiceB,
        instrumentId: PIANO,
        homeStaffId: UPPER,
        ordinal: 2 as const,
        stemPolicy: "auto" as const,
        enabled: true,
      },
    ];

    const mismatch = createBeamJoin({
      noteIds: ["v1", "v2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: {
        assignments: {
          v1: { noteId: asNoteId("v1"), voiceId: voiceA, origin: "explicit" },
          v2: { noteId: asNoteId("v2"), voiceId: voiceB, origin: "explicit" },
        },
      },
      voiceDefinitions: voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
      measureBeats: 4,
    });
    expect(mismatch.changed).toBe(false);
    expect(
      mismatch.diagnostics.some((d) => d.code === "BEAM_VOICE_MISMATCH")
    ).toBe(true);

    const notBeamable = createBeamJoin({
      noteIds: ["q1", "q2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
      measureBeats: 4,
    });
    expect(notBeamable.changed).toBe(false);
    expect(
      notBeamable.diagnostics.some((d) => d.code === "BEAM_NOTE_NOT_BEAMABLE")
    ).toBe(true);
  });

  it("keeps meter-based auto beam as default and applies explicit override precedence", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(...fourEighths("a"));
    const document = seedDocument();
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument: document,
    });

    const autoPlan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
    });
    expect(autoPlan.beamOverrides).toEqual([]);

    const joined = createBeamJoin({
      noteIds: ["a1", "a2", "a3", "a4"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
      measureBeats: 4,
    });
    const overridePlan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: joined.beamOverrides,
      document,
    });
    expect(overridePlan.beamOverrides).toHaveLength(1);
    expect(overridePlan.beamOverrides[0]!.mode).toBe("beam");

    const meterSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/meterBasedBeams.ts"),
      "utf8"
    );
    expect(meterSource).toContain("generateBeams");
    expect(meterSource).toContain("getDefaultBeamGroups");
  });

  it("stays compatible with cross-staff beams and never auto-creates them", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(...fourEighths("c"));
    const document = seedDocument();

    const cross = createCrossStaffBeam({
      noteIds: ["c1", "c2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: document.crossStaffPlacements ?? {
        placements: {},
      },
      crossStaffBeams: emptyCrossStaffBeamState(),
      document,
      measureBeats: 4,
    });
    expect(cross.changed).toBe(true);

    const conflict = createBeamJoin({
      noteIds: ["c1", "c2"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      crossStaffBeams: cross.crossStaffBeams,
      document,
      measureBeats: 4,
    });
    expect(conflict.changed).toBe(false);
    expect(
      conflict.diagnostics.some((d) => d.code === "BEAM_OVERRIDE_CONFLICT")
    ).toBe(true);

    const commands = readFileSync(
      join(process.cwd(), "src/lib/notation/crossStaffBeamCommands.ts"),
      "utf8"
    );
    expect(commands).not.toContain("generateBeams");
    expect(commands).not.toContain("createMeterBasedBeams");
  });

  it("remains compatible with tuplet groups", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    for (let i = 0; i < 3; i += 1) {
      tracks.strings.push(
        createNote({
          id: `t${i + 1}`,
          pitch: "C4",
          duration: 1 / 3,
          velocity: 80,
          time: i / 3,
          instrument: "piano",
          writtenDuration: "8",
        })
      );
    }
    const document = seedDocument();
    const tuplet = createTripletGroup({
      noteIds: ["t1", "t2", "t3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });
    expect(tuplet.changed).toBe(true);

    const beamed = createBeamJoin({
      noteIds: ["t1", "t2", "t3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
      measureBeats: 4,
    });
    expect(beamed.changed).toBe(true);

    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: document,
      }),
      noteRouting: document.noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      tuplets: tuplet.tuplets,
      beamOverrides: beamed.beamOverrides,
      document,
    });
    expect(plan.tuplets).toHaveLength(1);
    expect(plan.beamOverrides).toHaveLength(1);
  });

  it("store command and shortcuts work; metadata is not VexFlow objects", () => {
    const document = seedDocument();
    const notes = fourEighths("s");
    useMusicStore.setState({
      tracks: { ...emptyTracks(), strings: notes },
      selectedNoteIds: ["s1", "s2", "s3", "s4"],
      orchestralDocument: document,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
    });

    expect(
      matchScoreShortcut(
        {
          key: "j",
          ctrlKey: true,
          altKey: true,
          shiftKey: false,
          metaKey: false,
          code: "KeyJ",
        } as KeyboardEvent,
        "select"
      )?.action
    ).toBe("beamJoin");

    useMusicStore.getState().applyBeamOverrideCommand("join");
    const overrides =
      useMusicStore.getState().orchestralDocument?.beamOverrides?.overrides ??
      {};
    expect(Object.keys(overrides)).toHaveLength(1);
    const serialized = JSON.stringify(Object.values(overrides)[0]);
    expect(serialized).not.toMatch(/vexflow|getTicks|txtCanvas/i);
    expect(Object.keys(Object.values(overrides)[0] as BeamOverride).sort()).toEqual(
      [
        "id",
        "instrumentId",
        "mode",
        "noteIds",
        "origin",
        "relation",
        "voiceId",
      ].sort()
    );

    useMusicStore.getState().applyBeamOverrideCommand("restoreAuto");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.beamOverrides?.overrides ??
          {}
      )
    ).toHaveLength(0);

    expect(listBeamOverrideCommands().some((c) => c.kind === "join")).toBe(
      true
    );
  });

  it("renders without inventing cross-staff beams from auto path", () => {
    const catalog = pianoCatalog();
    const tracks = emptyTracks();
    tracks.strings.push(...fourEighths("r"));
    const document = seedDocument();
    const plan = preparePartMeasureVoices({
      notes: tracks.strings,
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: resolveLegacyPartStaffLayout({
        activeInstrument: "piano",
        orchestralDocument: document,
      }),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      beamOverrides: emptyBeamOverrideState(),
      document,
    });
    expect(plan.crossStaffBeams).toEqual([]);
    expect(plan.beamOverrides).toEqual([]);

    const vexSource = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/partVoiceVexflow.ts"),
      "utf8"
    );
    expect(vexSource).toContain("createMeterBasedBeams");
    expect(vexSource).toContain("coveredByHigherPrecedence");
    expect(vexSource).not.toContain("Beam.generate");
  });
});
