/**
 * Phase 2F.3A — Canonical multi-voice data model gate.
 * Pure TypeScript only — no UI / VexFlow.
 */
import { describe, expect, it } from "vitest";
import { createNote } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  MAX_VOICES_PER_STAFF,
  buildDefaultVoicesForPartLayout,
  buildStableVoiceId,
  emptyVoiceRoutingState,
  migrateLegacyVoiceRouting,
  resolveNoteVoice,
  validateVoiceRouting,
  type NotationVoiceDefinition,
  type VoiceRoutingState,
} from "@/lib/notation/voices";

const PIANO = asInstrumentId("piano");
const VIOLIN = asInstrumentId("violin1");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");
const SINGLE = asStaffId("staff-violin-main");

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
}

describe("Phase 2F.3A — canonical multi-voice model", () => {
  it("builds deterministic default voices for a single-staff part", () => {
    const a = buildDefaultVoicesForPartLayout({
      instrumentId: VIOLIN,
      staves: [{ staffId: SINGLE, role: "main" }],
    });
    const b = buildDefaultVoicesForPartLayout({
      instrumentId: VIOLIN,
      staves: [{ staffId: SINGLE, role: "main" }],
    });

    expect(a.voices).toHaveLength(1);
    expect(a.voices[0]).toMatchObject({
      instrumentId: VIOLIN,
      homeStaffId: SINGLE,
      ordinal: 1,
      stemPolicy: "auto",
      enabled: true,
    });
    expect(a.voices[0]!.id).toBe(buildStableVoiceId(VIOLIN, SINGLE, 1));
    expect(a).toEqual(b);
  });

  it("builds one default Voice 1 per physical staff for paired layouts", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [
        { staffId: UPPER, role: "upper" },
        { staffId: LOWER, role: "lower" },
      ],
    });

    expect(catalog.voices).toHaveLength(2);
    expect(catalog.voices.map((v) => v.homeStaffId)).toEqual([UPPER, LOWER]);
    expect(catalog.voices.every((v) => v.ordinal === 1)).toBe(true);
    expect(catalog.voices[0]!.id).not.toBe(catalog.voices[1]!.id);
    expect(catalog.voices[0]!.id).toBe(buildStableVoiceId(PIANO, UPPER, 1));
    expect(catalog.voices[1]!.id).toBe(buildStableVoiceId(PIANO, LOWER, 1));
  });

  it("does not derive voice ids from mutable array indices", () => {
    const shuffledStaffOrder = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [
        { staffId: LOWER, role: "lower" },
        { staffId: UPPER, role: "upper" },
      ],
    });
    // IDs still keyed by homeStaffId + ordinal, not position in the array.
    expect(
      shuffledStaffOrder.voices.find((v) => v.homeStaffId === UPPER)?.id
    ).toBe(buildStableVoiceId(PIANO, UPPER, 1));
    expect(
      shuffledStaffOrder.voices.find((v) => v.homeStaffId === LOWER)?.id
    ).toBe(buildStableVoiceId(PIANO, LOWER, 1));
  });

  it("defaults a legacy note with no assignment to Voice 1 (fallback)", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: VIOLIN,
      staves: [{ staffId: SINGLE }],
    });
    const note = createNote({
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });

    const resolved = resolveNoteVoice({
      noteId: note.id,
      voiceRouting: emptyVoiceRoutingState(),
      voices: catalog.voices,
      preferredHomeStaffId: SINGLE,
    });

    expect(resolved).not.toBeNull();
    expect(resolved!.synthesized).toBe(true);
    expect(resolved!.assignment.origin).toBe("fallback");
    expect(resolved!.voice.ordinal).toBe(1);
    expect(resolved!.voice.id).toBe(catalog.voices[0]!.id);
    // Note object untouched — no voice field injected.
    expect(note).not.toHaveProperty("voiceId");
    expect(Object.keys(note).includes("voice")).toBe(false);
  });

  it("lets explicit assignment win over fallback", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [
        { staffId: UPPER, role: "upper" },
        { staffId: LOWER, role: "lower" },
      ],
      additionalOrdinalsPerStaff: [2],
    });
    const upperV2 = catalog.voices.find(
      (v) => v.homeStaffId === UPPER && v.ordinal === 2
    )!;
    const noteId = asNoteId("n-explicit");
    const routing: VoiceRoutingState = {
      assignments: {
        [noteId]: {
          noteId,
          voiceId: upperV2.id,
          origin: "explicit",
        },
      },
    };

    const resolved = resolveNoteVoice({
      noteId,
      voiceRouting: routing,
      voices: catalog.voices,
      preferredHomeStaffId: UPPER,
    });

    expect(resolved!.synthesized).toBe(false);
    expect(resolved!.assignment.origin).toBe("explicit");
    expect(resolved!.voice.id).toBe(upperV2.id);
    expect(resolved!.voice.ordinal).toBe(2);
  });

  it("keeps voice assignment independent of staff assignment", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [
        { staffId: UPPER, role: "upper" },
        { staffId: LOWER, role: "lower" },
      ],
    });
    const upperV1 = catalog.voices.find((v) => v.homeStaffId === UPPER)!;
    const noteId = asNoteId("cross-staff-candidate");

    // Note is engraved on LOWER staff (staff routing) but remains upper Voice 1.
    const voiceRouting: VoiceRoutingState = {
      assignments: {
        [noteId]: {
          noteId,
          voiceId: upperV1.id,
          origin: "explicit",
        },
      },
    };
    const staffAssignment = {
      noteId,
      staffId: LOWER,
      origin: "explicit" as const,
    };

    const resolved = resolveNoteVoice({
      noteId,
      voiceRouting,
      voices: catalog.voices,
      preferredHomeStaffId: LOWER,
    });

    expect(resolved!.voice.id).toBe(upperV1.id);
    expect(resolved!.voice.homeStaffId).toBe(UPPER);
    expect(staffAssignment.staffId).toBe(LOWER);
    expect(resolved!.voice.homeStaffId).not.toBe(staffAssignment.staffId);
  });

  it("detects invalid instrument and missing home staff", () => {
    const harp = asInstrumentId("harp");
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [{ staffId: UPPER }],
    });
    const foreign: NotationVoiceDefinition = {
      ...catalog.voices[0]!,
      id: asVoiceId("foreign-voice"),
      instrumentId: harp,
      homeStaffId: asStaffId("missing-staff"),
    };

    const issues = validateVoiceRouting({
      voices: [...catalog.voices, foreign],
      voiceRouting: emptyVoiceRoutingState(),
      knownStaffIds: [UPPER],
      expectedInstrumentId: PIANO,
    });

    expect(issues.some((i) => i.code === "VOICE_INSTRUMENT_MISMATCH")).toBe(
      true
    );
    expect(issues.some((i) => i.code === "VOICE_HOME_STAFF_MISSING")).toBe(
      true
    );
  });

  it("enforces maximum four voices per physical staff", () => {
    const base = buildDefaultVoicesForPartLayout({
      instrumentId: VIOLIN,
      staves: [{ staffId: SINGLE }],
      additionalOrdinalsPerStaff: [2, 3, 4],
    });
    expect(base.voices).toHaveLength(MAX_VOICES_PER_STAFF);

    const overflow: NotationVoiceDefinition = {
      id: asVoiceId("overflow-voice"),
      instrumentId: VIOLIN,
      homeStaffId: SINGLE,
      ordinal: 1, // also duplicate — but count fires first path
      stemPolicy: "auto",
      enabled: true,
    };
    // Force a fifth definition with a distinct ordinal cast for count check
    const fifth: NotationVoiceDefinition = {
      ...overflow,
      id: asVoiceId("fifth-voice"),
      ordinal: 1,
    };

    const issues = validateVoiceRouting({
      voices: [
        ...base.voices,
        { ...fifth, ordinal: 1 }, // duplicate ordinal + 5th voice
      ],
      voiceRouting: emptyVoiceRoutingState(),
      knownStaffIds: [SINGLE],
      expectedInstrumentId: VIOLIN,
    });

    expect(issues.some((i) => i.code === "TOO_MANY_VOICES_PER_STAFF")).toBe(
      true
    );
    expect(issues.some((i) => i.code === "DUPLICATE_VOICE_ORDINAL")).toBe(true);
  });

  it("flags missing note / missing voice on assignments", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: VIOLIN,
      staves: [{ staffId: SINGLE }],
    });
    const ghostNote = asNoteId("ghost");
    const routing: VoiceRoutingState = {
      assignments: {
        [ghostNote]: {
          noteId: ghostNote,
          voiceId: asVoiceId("no-such-voice"),
          origin: "explicit",
        },
      },
    };

    const issues = validateVoiceRouting({
      voices: catalog.voices,
      voiceRouting: routing,
      knownNoteIds: [asNoteId("real-note")],
      knownStaffIds: [SINGLE],
      expectedInstrumentId: VIOLIN,
    });

    expect(issues.some((i) => i.code === "VOICE_ASSIGNMENT_NOTE_MISSING")).toBe(
      true
    );
    expect(issues.some((i) => i.code === "VOICE_ASSIGNMENT_VOICE_MISSING")).toBe(
      true
    );
  });

  it("does not mutate frozen inputs when building, resolving, validating, or migrating", () => {
    const staves = freezeDeep([
      { staffId: UPPER, role: "upper" as const },
      { staffId: LOWER, role: "lower" as const },
    ]);
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves,
    });
    const voices = freezeDeep(catalog.voices);
    const routing = freezeDeep(emptyVoiceRoutingState());
    const note = freezeDeep(
      createNote({
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const notesSnapshot = JSON.stringify(note);

    expect(() =>
      resolveNoteVoice({
        noteId: note.id,
        voiceRouting: routing,
        voices,
        preferredHomeStaffId: UPPER,
      })
    ).not.toThrow();

    expect(() =>
      validateVoiceRouting({
        voices,
        voiceRouting: routing,
        knownNoteIds: [note.id],
        knownStaffIds: [UPPER, LOWER],
        expectedInstrumentId: PIANO,
      })
    ).not.toThrow();

    const migrated = migrateLegacyVoiceRouting({
      voices,
      notes: freezeDeep([{ noteId: note.id, preferredHomeStaffId: UPPER }]),
      existing: routing,
    });

    expect(JSON.stringify(note)).toBe(notesSnapshot);
    expect(routing.assignments).toEqual({});
    expect(migrated.assignments[note.id]?.origin).toBe("migration");
    expect(migrated).not.toBe(routing);
  });

  it("migrates legacy notes deterministically to Voice 1", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [
        { staffId: UPPER, role: "upper" },
        { staffId: LOWER, role: "lower" },
      ],
    });
    const hints = [
      { noteId: "n-b", preferredHomeStaffId: LOWER },
      { noteId: "n-a", preferredHomeStaffId: UPPER },
    ];

    const first = migrateLegacyVoiceRouting({
      voices: catalog.voices,
      notes: hints,
    });
    const second = migrateLegacyVoiceRouting({
      voices: catalog.voices,
      notes: [...hints].reverse(),
    });

    expect(first).toEqual(second);
    expect(first.assignments["n-a"]?.voiceId).toBe(
      buildStableVoiceId(PIANO, UPPER, 1)
    );
    expect(first.assignments["n-b"]?.voiceId).toBe(
      buildStableVoiceId(PIANO, LOWER, 1)
    );
    expect(first.assignments["n-a"]?.origin).toBe("migration");
  });

  it("preserves known legacyVoiceId during migration and keeps explicit assignments", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: PIANO,
      staves: [
        { staffId: UPPER, role: "upper" },
        { staffId: LOWER, role: "lower" },
      ],
      additionalOrdinalsPerStaff: [2],
    });
    const lowerV2 = catalog.voices.find(
      (v) => v.homeStaffId === LOWER && v.ordinal === 2
    )!;
    const upperV1 = catalog.voices.find(
      (v) => v.homeStaffId === UPPER && v.ordinal === 1
    )!;
    const explicitId = asNoteId("kept-explicit");
    const legacyId = asNoteId("from-legacy-field");

    const existing: VoiceRoutingState = {
      assignments: {
        [explicitId]: {
          noteId: explicitId,
          voiceId: upperV1.id,
          origin: "explicit",
        },
      },
    };

    const migrated = migrateLegacyVoiceRouting({
      voices: catalog.voices,
      existing,
      notes: [
        {
          noteId: explicitId,
          preferredHomeStaffId: LOWER, // would change if migration overwrote
        },
        {
          noteId: legacyId,
          legacyVoiceId: lowerV2.id,
          preferredHomeStaffId: UPPER,
        },
      ],
    });

    expect(migrated.assignments[explicitId]?.origin).toBe("explicit");
    expect(migrated.assignments[explicitId]?.voiceId).toBe(upperV1.id);
    expect(migrated.assignments[legacyId]?.voiceId).toBe(lowerV2.id);
    expect(migrated.assignments[legacyId]?.origin).toBe("migration");
  });

  it("never mutates Note objects merely to assign a voice", () => {
    const catalog = buildDefaultVoicesForPartLayout({
      instrumentId: VIOLIN,
      staves: [{ staffId: SINGLE }],
    });
    const note = createNote({
      pitch: "E5",
      duration: 0.5,
      velocity: 0, // rest-shaped note
      time: 1,
      instrument: "violin1",
    });
    const before = { ...note };

    migrateLegacyVoiceRouting({
      voices: catalog.voices,
      notes: [{ noteId: note.id, preferredHomeStaffId: SINGLE }],
    });
    resolveNoteVoice({
      noteId: note.id,
      voiceRouting: emptyVoiceRoutingState(),
      voices: catalog.voices,
    });

    expect(note).toEqual(before);
  });
});
