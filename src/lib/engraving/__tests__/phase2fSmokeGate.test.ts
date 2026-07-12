/**
 * Phase 2F pre-commit smoke: part topology, routing order, undo/redo, percussion.
 * Run: npx vitest run src/lib/engraving/__tests__/phase2fSmokeGate.test.ts
 */
import { describe, expect, it } from "vitest";
import {
  resolveLegacyPartStaffLayout,
  resolveStaffClefForPartNote,
} from "@/lib/notation/legacyPartStaffLayout";
import { layoutScoreVoicesForPart } from "@/lib/notationUtils";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import type { OrchestralSystemArtifact } from "@/lib/engraving/vexflow/orchestralSystemArtifact";
import { CURRENT_HEURISTIC_VERSION } from "@/types/noteRouting";
import { createNote, emptyTracks } from "@/types/music";
import { asNoteId } from "@/types/orchestralScore";
import { useMusicStore } from "@/store/useMusicStore";
import { resolveProjectPartInstruments } from "@/lib/instrumentRegistry/projectPartInstruments";

const PART_SEQUENCE = [
  { id: "violin1", clef: "treble", paired: false },
  { id: "viola", clef: "alto", paired: false },
  { id: "cello", clef: "bass", paired: false },
  { id: "piano", clef: "treble", paired: true },
  { id: "timpani", clef: "percussion", paired: false },
  { id: "violin1", clef: "treble", paired: false },
] as const;

describe("Phase 2F smoke gate", () => {
  it("switches part topology clefs along Violin→Viola→Cello→Piano→Percussion→Violin", () => {
    for (const part of PART_SEQUENCE) {
      const layout = resolveLegacyPartStaffLayout({ activeInstrument: part.id });
      expect(layout.isPaired).toBe(part.paired);
      expect(layout.staves[0]?.clef).toBe(part.clef);
      if (part.paired) {
        expect(layout.staves.map((s) => s.clef)).toEqual(["treble", "bass"]);
      } else {
        expect(layout.staves).toHaveLength(1);
      }
    }
  });

  it("adds / undo / redo on each part keeping instrument, staffClef, and noteRouting", () => {
    const store = useMusicStore;
    const before = store.getState();
    const baseDoc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(baseDoc).toBeTruthy();

    for (const part of PART_SEQUENCE.slice(0, -1)) {
      store.setState({
        tracks: emptyTracks(),
        activeTrack: part.id === "timpani" ? "percussion" : "strings",
        activeInstrument: part.id,
        scoreEditMode: "noteInput",
        notationTool: "pen",
        historyPast: [],
        historyFuture: [],
        orchestralDocument: baseDoc
          ? {
              ...structuredClone(baseDoc),
              noteRouting: {
                ...baseDoc.noteRouting,
                assignments: {},
              },
            }
          : null,
      });

      const pitch = part.id === "piano" ? "C3" : "C4";
      store.getState().addNotationAt(0, pitch);
      const note = store.getState().tracks[
        part.id === "timpani" ? "percussion" : "strings"
      ][0]!;
      expect(note.instrument).toBe(part.id);
      if (part.id === "piano") {
        expect(note.staffClef).toBe("bass");
      } else if (part.id === "timpani") {
        expect(note.staffClef).toBe("percussion");
      } else {
        expect(note.staffClef).toBe(part.clef);
      }

      const assignment =
        store.getState().orchestralDocument?.noteRouting.assignments[note.id];
      expect(assignment?.origin).toBe("explicit");
      const staffId = assignment?.staffId;

      store.getState().undoNotation();
      expect(
        store.getState().tracks[part.id === "timpani" ? "percussion" : "strings"]
      ).toHaveLength(0);
      expect(
        store.getState().orchestralDocument?.noteRouting.assignments[note.id]
      ).toBeUndefined();

      store.getState().redoNotation();
      const restored =
        store.getState().tracks[part.id === "timpani" ? "percussion" : "strings"][0]!;
      expect(restored).toMatchObject({
        instrument: part.id,
        staffClef: note.staffClef,
        pitch,
      });
      expect(
        store.getState().orchestralDocument?.noteRouting.assignments[restored.id]
      ).toMatchObject({ origin: "explicit", staffId });
    }

    store.setState(before);
  });

  it("Piano: unassigned pitch-split, explicit + valid heuristic stick", () => {
    const store = useMusicStore;
    const before = store.getState();
    const document = structuredClone(before.orchestralDocument!);
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument: document,
    });

    const high = createNote({
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const low = createNote({
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const unassigned = layoutScoreVoicesForPart([high, low], 4, layout, 1);
    expect(unassigned.byStaff[0]?.[0]?.map((n) => n.pitch)).toEqual(["C5"]);
    expect(unassigned.byStaff[1]?.[0]?.map((n) => n.pitch)).toEqual(["C3"]);

    const lowerStaffId = findStaffForLegacyInstrument(document, "piano", 1)!;
    const explicit = createNote({
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    document.noteRouting.assignments[explicit.id] = {
      noteId: asNoteId(explicit.id),
      staffId: lowerStaffId,
      origin: "explicit",
    };
    expect(
      resolveStaffClefForPartNote(explicit, layout, {
        document,
        routing: document.noteRouting,
      })
    ).toBe("bass");
    expect(
      resolveStaffClefForPartNote({ ...explicit, pitch: "C6" }, layout, {
        document,
        routing: document.noteRouting,
      })
    ).toBe("bass");

    const heuristic = createNote({
      pitch: "C3",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const upperStaffId = findStaffForLegacyInstrument(document, "piano", 0)!;
    document.noteRouting.assignments[heuristic.id] = {
      noteId: asNoteId(heuristic.id),
      staffId: upperStaffId,
      origin: "heuristic",
      heuristicVersion: CURRENT_HEURISTIC_VERSION,
    };
    expect(
      resolveStaffClefForPartNote({ ...heuristic, pitch: "C2" }, layout, {
        document,
        routing: document.noteRouting,
      })
    ).toBe("treble");

    store.setState(before);
  });

  it("Percussion stays on percussion clef / instrument", () => {
    const layout = resolveLegacyPartStaffLayout({ activeInstrument: "timpani" });
    expect(layout.staves[0]?.clef).toBe("percussion");
    expect(layout.staves[0]?.clef).not.toBe("treble");
    expect(layout.staves[0]?.clef).not.toBe("bass");

    const store = useMusicStore;
    const before = store.getState();
    store.setState({
      tracks: emptyTracks(),
      activeTrack: "percussion",
      activeInstrument: "timpani",
      scoreEditMode: "noteInput",
      notationTool: "pen",
      historyPast: [],
      historyFuture: [],
    });
    store.getState().addNotationAt(0, "C4");
    const note = store.getState().tracks.percussion[0]!;
    expect(note.instrument).toBe("timpani");
    expect(note.staffClef).toBe("percussion");
    store.setState(before);
  });

  it("shared orchestral system cache accepts and hits an entry", () => {
    const cache = getSharedOrchestralSystemRenderCache();
    const key = "phase2f-smoke-cache-key";
    cache.clear();
    expect(cache.get(key)).toBeUndefined();
    const artifact: OrchestralSystemArtifact = {
      systemId: "smoke",
      width: 200,
      height: 100,
      svgMarkup: "<svg data-smoke='1'/>",
      noteCount: 0,
      diagnostics: null,
    };
    cache.set(key, artifact);
    expect(cache.get(key)?.svgMarkup).toContain("data-smoke");
    expect(cache.get(key)?.svgMarkup).toContain("data-smoke");
    cache.clear();
  });

  it("Piano Current Part availability is non-empty and grand-staff", () => {
    const store = useMusicStore;
    const before = store.getState();
    store.setState({
      activeTrack: "strings",
      activeInstrument: "piano",
    });
    const { activeTrack, activeInstrument, orchestralDocument } = store.getState();
    const visible = resolveProjectPartInstruments({
      activeTrack,
      activeInstrument,
      orchestralDocument,
      partMode: true,
    });
    expect(visible.map((instrument) => instrument.id)).toEqual(["piano"]);
    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument,
    });
    expect(layout.isPaired).toBe(true);
    store.setState(before);
  });
});
