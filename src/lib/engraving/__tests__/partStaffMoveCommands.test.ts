import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { asNoteId, asProjectId } from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  moveNotesToPartStaff,
  type MoveNotesToPartStaffInput,
} from "@/lib/notation/partStaffMoveCommands";

const projectId = asProjectId("part-staff-move-2f2a");
const template = buildSymphonyStandardTemplate(projectId);
const document = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(document, "piano", index)!;
}

function harpStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(document, "harp", index)!;
}

function violinStaff() {
  return findStaffForLegacyInstrument(document, "violin1", 0)!;
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function baseInput(
  overrides: Partial<MoveNotesToPartStaffInput> &
    Pick<MoveNotesToPartStaffInput, "noteIds" | "instrumentId" | "targetStaffId" | "tracks">
): MoveNotesToPartStaffInput {
  return {
    noteRouting: emptyNoteRoutingState(),
    document,
    ...overrides,
  };
}

describe("moveNotesToPartStaff — Phase 2F.2A", () => {
  it("moves a piano note from upper to lower staff", () => {
    const note = createNote({
      id: "p-upper",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
      writtenDuration: "q",
      dotted: false,
      dynamic: "mf",
      accent: true,
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const routing = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };

    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "piano",
        targetStaffId: lower,
        tracks,
        noteRouting: routing,
      })
    );

    expect(result.changed).toBe(true);
    expect(result.movedNoteIds).toEqual([note.id]);
    expect(result.diagnostics).toEqual([]);
    expect(result.noteRouting.assignments[note.id]).toEqual({
      noteId: asNoteId(note.id),
      staffId: lower,
      origin: "explicit",
    });
    expect(result.tracks.strings[0]?.staffClef).toBe("bass");
    expect(result.tracks.strings[0]).toMatchObject({
      pitch: "C5",
      time: 0,
      duration: 1,
      writtenDuration: "q",
      dotted: false,
      dynamic: "mf",
      accent: true,
      velocity: 80,
      instrument: "piano",
    });
  });

  it("moves a piano note from lower to upper staff", () => {
    const note = createNote({
      id: "p-lower",
      pitch: "C3",
      duration: 2,
      velocity: 70,
      time: 1,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);

    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "piano",
        targetStaffId: upper,
        tracks,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              staffId: lower,
              origin: "explicit",
            },
          },
        },
      })
    );

    expect(result.changed).toBe(true);
    expect(result.noteRouting.assignments[note.id]?.staffId).toBe(upper);
    expect(result.tracks.strings[0]?.staffClef).toBe("treble");
  });

  it("moves harp notes between upper and lower staves", () => {
    const upperNote = createNote({
      id: "hp-u",
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "harp",
      track: "strings",
      staffClef: "treble",
    });
    const lowerNote = createNote({
      id: "hp-l",
      pitch: "G2",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "harp",
      track: "strings",
      staffClef: "bass",
    });
    const tracks = { ...emptyTracks(), strings: [upperNote, lowerNote] };
    const upper = harpStaff(0);
    const lower = harpStaff(1);

    const down = moveNotesToPartStaff(
      baseInput({
        noteIds: [upperNote.id],
        instrumentId: "harp",
        targetStaffId: lower,
        tracks,
        noteRouting: emptyNoteRoutingState(),
      })
    );
    expect(down.noteRouting.assignments[upperNote.id]?.staffId).toBe(lower);
    expect(down.tracks.strings.find((n) => n.id === upperNote.id)?.staffClef).toBe(
      "bass"
    );

    const up = moveNotesToPartStaff(
      baseInput({
        noteIds: [lowerNote.id],
        instrumentId: "harp",
        targetStaffId: upper,
        tracks: down.tracks,
        noteRouting: down.noteRouting,
      })
    );
    expect(up.noteRouting.assignments[lowerNote.id]?.staffId).toBe(upper);
    expect(up.tracks.strings.find((n) => n.id === lowerNote.id)?.staffClef).toBe(
      "treble"
    );
  });

  it("writes an explicit NoteStaffAssignment for the target staff", () => {
    const note = createNote({
      id: "p-heuristic",
      pitch: "E4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const lower = pianoStaff(1);
    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "piano",
        targetStaffId: lower,
        tracks: { ...emptyTracks(), strings: [note] },
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              staffId: pianoStaff(0),
              origin: "heuristic",
              heuristicVersion: 1,
            },
          },
          staleHeuristicNoteIds: [asNoteId(note.id)],
        },
      })
    );

    expect(result.noteRouting.assignments[note.id]).toEqual({
      noteId: asNoteId(note.id),
      staffId: lower,
      origin: "explicit",
    });
    expect(result.noteRouting.staleHeuristicNoteIds).toEqual([]);
  });

  it("preserves pitch, time, duration, articulation, and dynamics", () => {
    const note = createNote({
      id: "preserve",
      pitch: "A3",
      duration: 1.5,
      velocity: 64,
      time: 3.25,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
      writtenDuration: "h",
      dotted: true,
      dynamic: "pp",
      accent: true,
    });
    const before = structuredClone(note);
    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "piano",
        targetStaffId: pianoStaff(0),
        tracks: { ...emptyTracks(), strings: [note] },
      })
    );
    const after = result.tracks.strings[0]!;
    expect(after.pitch).toBe(before.pitch);
    expect(after.time).toBe(before.time);
    expect(after.duration).toBe(before.duration);
    expect(after.writtenDuration).toBe(before.writtenDuration);
    expect(after.dotted).toBe(before.dotted);
    expect(after.dynamic).toBe(before.dynamic);
    expect(after.accent).toBe(before.accent);
    expect(after.velocity).toBe(before.velocity);
    expect(after.staffClef).toBe("treble");
  });

  it("is a no-op when the note is already on the target staff", () => {
    const note = createNote({
      id: "noop",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const upper = pianoStaff(0);
    const routing = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };

    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "piano",
        targetStaffId: upper,
        tracks,
        noteRouting: routing,
      })
    );

    expect(result.changed).toBe(false);
    expect(result.movedNoteIds).toEqual([]);
    expect(result.tracks).toBe(tracks);
    expect(result.noteRouting).toBe(routing);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "STAFF_MOVE_ALREADY_ASSIGNED",
        noteId: note.id,
      }),
    ]);
  });

  it("rejects single-staff instruments", () => {
    const note = createNote({
      id: "vln",
      pitch: "A4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
      track: "strings",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "violin1",
        targetStaffId: violinStaff(),
        tracks,
      })
    );

    expect(result.changed).toBe(false);
    expect(result.tracks).toBe(tracks);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: "STAFF_MOVE_UNSUPPORTED_INSTRUMENT" }),
    ]);
  });

  it("rejects notes that belong to another instrument", () => {
    const note = createNote({
      id: "wrong",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "harp",
      track: "strings",
      staffClef: "treble",
    });
    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "piano",
        targetStaffId: pianoStaff(1),
        tracks: { ...emptyTracks(), strings: [note] },
      })
    );

    expect(result.changed).toBe(false);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        code: "STAFF_MOVE_WRONG_INSTRUMENT",
        noteId: note.id,
      }),
    ]);
  });

  it("reports missing notes and invalid targets without throwing", () => {
    const missing = moveNotesToPartStaff(
      baseInput({
        noteIds: ["missing-note"],
        instrumentId: "piano",
        targetStaffId: pianoStaff(1),
        tracks: emptyTracks(),
      })
    );
    expect(missing.changed).toBe(false);
    expect(missing.diagnostics[0]?.code).toBe("STAFF_MOVE_NOTE_NOT_FOUND");

    const badTarget = moveNotesToPartStaff(
      baseInput({
        noteIds: ["n1"],
        instrumentId: "piano",
        targetStaffId: violinStaff(),
        tracks: emptyTracks(),
      })
    );
    expect(badTarget.diagnostics[0]?.code).toBe("STAFF_MOVE_TARGET_NOT_FOUND");
  });

  it("never mutates input tracks or noteRouting", () => {
    const note = createNote({
      id: "immutable",
      pitch: "D4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = freezeDeep({ ...emptyTracks(), strings: [note] });
    const noteRouting = freezeDeep({
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: pianoStaff(0),
          origin: "explicit" as const,
        },
      },
    });
    const snapshotTracks = structuredClone(tracks);
    const snapshotRouting = structuredClone(noteRouting);

    const result = moveNotesToPartStaff(
      baseInput({
        noteIds: [note.id],
        instrumentId: "piano",
        targetStaffId: pianoStaff(1),
        tracks,
        noteRouting,
      })
    );

    expect(result.changed).toBe(true);
    expect(tracks).toEqual(snapshotTracks);
    expect(noteRouting).toEqual(snapshotRouting);
    expect(result.tracks).not.toBe(tracks);
    expect(result.noteRouting).not.toBe(noteRouting);
  });

  it("produces deterministic output for the same input", () => {
    const note = createNote({
      id: "det",
      pitch: "F3",
      duration: 1,
      velocity: 80,
      time: 2,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
      dynamic: "f",
    });
    const input = baseInput({
      noteIds: [note.id],
      instrumentId: "piano",
      targetStaffId: pianoStaff(0),
      tracks: { ...emptyTracks(), strings: [note] },
      noteRouting: emptyNoteRoutingState(),
    });

    const a = moveNotesToPartStaff(input);
    const b = moveNotesToPartStaff(input);
    expect(a).toEqual(b);
  });
});
