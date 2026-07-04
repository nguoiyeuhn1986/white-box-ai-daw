import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { asProjectId } from "@/types/orchestralScore";
import {
  pianoSplitStaffIndex,
  resolveStaffForNote,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { CROSS_STAFF_SUPPORTED } from "@/lib/orchestralScore/routing/noteStaffRouting";

const projectId = asProjectId("routing-test");

describe("note-to-staff routing", () => {
  const template = buildSymphonyStandardTemplate(projectId);
  const document = {
    instruments: template.instruments,
    staves: template.staves,
    staffTrackMappings: template.mappings,
  };

  it("routes single-staff violin to primary staff", () => {
    const note = createNote({
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin1",
    });
    const staffId = resolveStaffForNote(note, document, emptyNoteRoutingState());
    expect(staffId).toBeTruthy();
    const staff = template.staves.find((s) => s.id === staffId);
    expect(staff?.staffIndex).toBe(0);
  });

  it("splits piano by MIDI threshold", () => {
    expect(pianoSplitStaffIndex(createNote({
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    }))).toBe(0);
    expect(pianoSplitStaffIndex(createNote({
      pitch: "B3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    }))).toBe(1);
  });

  it("respects explicit assignment over heuristic", () => {
    const note = createNote({
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const explicitStaff = template.staves.find(
      (s) => s.staffIndex === 1 && template.instruments.find((i) => i.id === s.instrumentId)?.templateKey === "piano"
    )!.id;
    const routing = {
      assignments: {
        [note.id]: {
          noteId: note.id as never,
          staffId: explicitStaff,
          origin: "explicit" as const,
        },
      },
      contentFingerprint: "fp",
      staleHeuristicNoteIds: [],
    };
    const staffId = resolveStaffForNote(note, document, routing);
    expect(staffId).toBe(explicitStaff);
  });

  it("marks cross-staff unsupported", () => {
    expect(CROSS_STAFF_SUPPORTED).toBe(false);
  });
});
