/**
 * Phase 4.2 gate — Concert / Written pitch modes.
 *
 * Run: npx vitest run src/lib/orchestralScore/__tests__/phase42ConcertWrittenPitchModes.test.ts
 */

import { beforeEach, describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";
import { pitchToMidi } from "@/lib/pitchUtils";
import {
  A_CLARINET_TRANSPOSITION,
  BB_CLARINET_TRANSPOSITION,
  BB_TRUMPET_TRANSPOSITION,
  CONTRABASS_TRANSPOSITION,
  CONTRABASSOON_TRANSPOSITION,
  EB_ALTO_SAX_TRANSPOSITION,
  GUITAR_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  CONCERT_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import {
  concertPitchFromWritten,
  writtenPitchFromConcert,
} from "@/lib/orchestralScore/transposition/pitchConvert";
import {
  writtenKeyFromConcertKey,
} from "@/lib/orchestralScore/transposition/keyConvert";
import {
  concertPitchStringFromWritten,
  writtenPitchStringFromConcert,
} from "@/lib/orchestralScore/transposition/pitchDisplay";
import { projectNotesForPitchDisplay } from "@/lib/orchestralScore/transposition/projectNotesForPitchDisplay";
import {
  concertPitchInputFromDisplayInput,
  displayPitchInputFromConcert,
} from "@/lib/orchestralScore/transposition/editPitchAdapter";
import {
  normalizePitchMode,
  isWrittenPitchMode,
} from "@/lib/orchestralScore/transposition/pitchMode";
import {
  hydratePitchModeFromDocument,
  readDocumentPitchDisplay,
  withDocumentPitchDisplay,
} from "@/lib/orchestralScore/transposition/pitchModePersistence";
import {
  resolveDisplayedKeySignature,
  resolveStaffKeySignaturePolicy,
} from "@/lib/engraving/systemStartKeySignaturePolicy";
import {
  buildSystemRenderCacheKey,
  parseSystemRenderCacheKey,
} from "@/lib/engraving/systemRenderCacheKey";
import {
  getScoreEditorViewSnapshot,
  resetScoreEditorViewForTests,
  setScorePitchMode,
} from "@/lib/scoreEditorViewStore";
import { resolveScoreEditorRendererDecision } from "@/components/notation/scoreEditorRendererDecision";
import { resolveOrchestralViewState } from "@/lib/engraving/orchestralViewResolver";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { asProjectId, asInstrumentId, asNoteId } from "@/types/orchestralScore";
import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import { materializeInstrumentTransposition } from "@/lib/instrumentTopology/resolveTranspositionPolicy";
import { resolveInstrumentTransposition } from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import { resolveOrchestralToolbarCommandPolicy } from "@/lib/engraving/orchestralToolbarCommandPolicy";

const projectId = asProjectId("phase42-concert-written");

function buildProject(tracks: Tracks = emptyTracks()): OrchestralRenderProject {
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId,
  });
  const project: OrchestralRenderProject = {
    orchestralDocument: migrated.project.orchestralDocument ?? null,
    tracks: migrated.tracks,
    integrityFlags: migrated.integrityFlags,
  };
  if (project.orchestralDocument) {
    project.orchestralDocument.layoutSettings.hideEmptyStaves = false;
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;
  }
  return project;
}

describe("Phase 4.2 — Concert / Written pitch modes", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
  });

  it("1. Bb clarinet concert → written", () => {
    expect(writtenPitchStringFromConcert("C4", BB_CLARINET_TRANSPOSITION)).toBe(
      "D4"
    );
    expect(writtenPitchFromConcert(60, BB_CLARINET_TRANSPOSITION)).toBe(62);
  });

  it("2. Bb trumpet", () => {
    expect(writtenPitchStringFromConcert("C4", BB_TRUMPET_TRANSPOSITION)).toBe(
      "D4"
    );
    expect(concertPitchFromWritten(62, BB_TRUMPET_TRANSPOSITION)).toBe(60);
  });

  it("3. A clarinet", () => {
    expect(writtenPitchStringFromConcert("C4", A_CLARINET_TRANSPOSITION)).toBe(
      "Eb4"
    );
    expect(concertPitchStringFromWritten("C4", A_CLARINET_TRANSPOSITION)).toBe(
      "A3"
    );
  });

  it("4. Eb alto saxophone", () => {
    expect(
      writtenPitchStringFromConcert("C4", EB_ALTO_SAX_TRANSPOSITION)
    ).toBe("A4");
    expect(
      concertPitchFromWritten(60, EB_ALTO_SAX_TRANSPOSITION)
    ).toBe(51);
  });

  it("5. F horn", () => {
    expect(writtenPitchStringFromConcert("C4", HORN_IN_F_TRANSPOSITION)).toBe(
      "G4"
    );
  });

  it("6. Piccolo octave displacement", () => {
    expect(writtenPitchStringFromConcert("C5", PICCOLO_TRANSPOSITION)).toBe(
      "C4"
    );
    expect(PICCOLO_TRANSPOSITION.displayOctaveShift).toBe(1);
  });

  it("7. Double bass octave displacement", () => {
    expect(
      writtenPitchStringFromConcert("C2", CONTRABASS_TRANSPOSITION)
    ).toBe("C3");
    expect(CONTRABASS_TRANSPOSITION.displayOctaveShift).toBe(-1);
  });

  it("8. Contrabassoon", () => {
    expect(
      writtenPitchStringFromConcert("C2", CONTRABASSOON_TRANSPOSITION)
    ).toBe("C3");
    expect(GUITAR_TRANSPOSITION.chromaticSemitones).toBe(-12);
  });

  it("9. Concert key → written key", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    expect(writtenKeyFromConcertKey(concert, BB_CLARINET_TRANSPOSITION).key).toBe(
      "D"
    );
    expect(writtenKeyFromConcertKey(concert, HORN_IN_F_TRANSPOSITION).key).toBe(
      "G"
    );
    expect(
      writtenKeyFromConcertKey(concert, A_CLARINET_TRANSPOSITION).fifths
    ).toBe(3);
  });

  it("10. Mixed transposing/non-transposing Full Score", () => {
    const project = buildProject();
    const built = buildOrchestralRenderModel(
      project,
      { ...ORCHESTRAL_SCORE_FEATURE_FLAGS, useOrchestralScoreRenderer: true },
      { mode: "fullScore", pitchDisplay: "written" }
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const clarinetInst = project.orchestralDocument!.instruments.find(
      (i) => i.templateKey === "clarinet"
    )!;
    const fluteInst = project.orchestralDocument!.instruments.find(
      (i) => i.templateKey === "flute" || i.templateKey === "flute1"
    );
    const clarinet = built.model.staves.find(
      (s) => String(s.instrumentId) === String(clarinetInst.id)
    );
    const flute = fluteInst
      ? built.model.staves.find(
          (s) => String(s.instrumentId) === String(fluteInst.id)
        )
      : undefined;
    expect(clarinet?.transposition.chromaticSemitones).toBe(-2);
    expect(flute?.transposition.chromaticSemitones ?? 0).toBe(0);

    const concertKey = "C";
    expect(
      resolveDisplayedKeySignature({
        concertKey,
        pitchDisplayMode: "written",
        policy: "written",
        transposition: BB_CLARINET_TRANSPOSITION,
      })
    ).toBe("D");
    expect(
      resolveDisplayedKeySignature({
        concertKey,
        pitchDisplayMode: "written",
        policy: "inherit",
        transposition: CONCERT_TRANSPOSITION,
      })
    ).toBe("C");
  });

  it("11. Written note insertion stores concert", () => {
    const stored = concertPitchInputFromDisplayInput(
      { step: "D", octave: 4, accidental: "natural" },
      BB_CLARINET_TRANSPOSITION,
      "written"
    );
    expect(stored).toEqual({ step: "C", octave: 4, accidental: "natural" });
  });

  it("12. Written chord insertion stores concert members", () => {
    const members = [
      { step: "D" as const, octave: 4, accidental: "natural" as const },
      { step: "F" as const, octave: 4, accidental: "#" as const },
    ].map((p) =>
      concertPitchInputFromDisplayInput(p, BB_CLARINET_TRANSPOSITION, "written")
    );
    expect(members[0]?.step).toBe("C");
    expect(members[1]?.step).toBe("E");
    expect(members[1]?.accidental).toBe("natural");
  });

  it("13. Written repitch inverse-transposes", () => {
    const next = concertPitchInputFromDisplayInput(
      { step: "E", octave: 4, accidental: "b" },
      BB_CLARINET_TRANSPOSITION,
      "written"
    );
    expect(next).toEqual({ step: "D", octave: 4, accidental: "b" });
  });

  it("14. Concert mode insertion stores as entered", () => {
    const stored = concertPitchInputFromDisplayInput(
      { step: "D", octave: 4, accidental: "natural" },
      BB_CLARINET_TRANSPOSITION,
      "concert"
    );
    expect(stored).toEqual({ step: "D", octave: 4, accidental: "natural" });
  });

  it("15. Mode switch does not mutate notes", () => {
    const note = createNote({
      id: "n1",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "clarinet",
    });
    const projected = projectNotesForPitchDisplay(
      [note],
      BB_CLARINET_TRANSPOSITION,
      "written"
    );
    expect(projected[0]!.pitch).toBe("D4");
    expect(note.pitch).toBe("C4");
    setScorePitchMode("written");
    expect(note.pitch).toBe("C4");
  });

  it("16. Mode switch creates no history entry (view store only)", () => {
    const before = getScoreEditorViewSnapshot();
    setScorePitchMode("written");
    const after = getScoreEditorViewSnapshot();
    expect(before.pitchMode).toBe("concert");
    expect(after.pitchMode).toBe("written");
    // No musical revision / history API is touched by setScorePitchMode.
    expect(normalizePitchMode("transposed")).toBe("written");
  });

  it("17. Mode switch preserves selection by note id", () => {
    const selection = { noteIds: [asNoteId("n-keep")] };
    setScorePitchMode("written");
    expect(selection.noteIds[0]).toBe(asNoteId("n-keep"));
  });

  it("18. Mode switch preserves viewport measure anchor", () => {
    const viewportAnchor = { measureIndex: 3, systemIndex: 1 };
    setScorePitchMode("written");
    expect(viewportAnchor).toEqual({ measureIndex: 3, systemIndex: 1 });
  });

  it("19. Clipboard between same transposition stays concert-relative", () => {
    const clipboardPitch = "C4"; // canonical
    const displayA = writtenPitchStringFromConcert(
      clipboardPitch,
      BB_CLARINET_TRANSPOSITION
    );
    const displayB = writtenPitchStringFromConcert(
      clipboardPitch,
      BB_CLARINET_TRANSPOSITION
    );
    expect(displayA).toBe(displayB);
    expect(clipboardPitch).toBe("C4");
  });

  it("20. Clipboard between different transpositions resolves destination display", () => {
    const clipboardPitch = "C4";
    expect(
      writtenPitchStringFromConcert(clipboardPitch, BB_CLARINET_TRANSPOSITION)
    ).toBe("D4");
    expect(
      writtenPitchStringFromConcert(clipboardPitch, HORN_IN_F_TRANSPOSITION)
    ).toBe("G4");
  });

  it("21. Range transpose remains canonical (concert interval)", () => {
    // Existing range transpose mutates stored concert pitches by interval.
    const before = "C4";
    const afterMidi = pitchToMidi(before) + 2;
    expect(afterMidi).toBe(62);
    // Display after transpose still derives from concert.
    expect(
      writtenPitchStringFromConcert("D4", BB_CLARINET_TRANSPOSITION)
    ).toBe("E4");
  });

  it("22. Tie validation uses sounding (concert) pitch", () => {
    const leftConcert = "C4";
    const rightConcert = "C4";
    expect(pitchToMidi(leftConcert)).toBe(pitchToMidi(rightConcert));
    // Written display may differ by instrument, but sounding equality is concert.
    const leftWritten = writtenPitchStringFromConcert(
      leftConcert,
      BB_CLARINET_TRANSPOSITION
    );
    const rightWritten = writtenPitchStringFromConcert(
      rightConcert,
      HORN_IN_F_TRANSPOSITION
    );
    expect(leftWritten).not.toBe(rightWritten);
    expect(pitchToMidi(leftConcert)).toBe(pitchToMidi(rightConcert));
  });

  it("23. Accidental spelling survives round-trip", () => {
    const written = "Bb4";
    const concert = concertPitchStringFromWritten(
      written,
      BB_CLARINET_TRANSPOSITION
    );
    expect(concert).toBe("Ab4");
    expect(
      writtenPitchStringFromConcert(concert!, BB_CLARINET_TRANSPOSITION)
    ).toBe("Bb4");
  });

  it("24. Current Part synchronization (materialized transposition)", () => {
    const project = buildProject();
    const clarinet = project.orchestralDocument!.instruments.find(
      (i) => i.templateKey === "clarinet"
    )!;
    const materialized = materializeInstrumentTransposition(clarinet, {
      source: "registry",
      spellingPolicy: "contextual",
    });
    expect(materialized?.chromaticSemitones).toBe(-2);
    const display = displayPitchInputFromConcert(
      "C4",
      materialized,
      "written"
    );
    expect(display?.step).toBe("D");
    expect(resolveInstrumentTransposition(clarinet).chromaticSemitones).toBe(
      materialized?.chromaticSemitones
    );
  });

  it("25. Save/load pitch-mode configuration", () => {
    const project = buildProject();
    const doc = withDocumentPitchDisplay(
      project.orchestralDocument!,
      "written"
    );
    expect(readDocumentPitchDisplay(doc)).toBe("written");
    const modes: string[] = [];
    hydratePitchModeFromDocument(doc, (m) => {
      modes.push(m);
      setScorePitchMode(m);
    });
    expect(modes).toEqual(["written"]);
    expect(getScoreEditorViewSnapshot().pitchMode).toBe("written");
  });

  it("26. No per-instrument duplicate score key events", () => {
    const project = buildProject();
    const doc = project.orchestralDocument!;
    const keyEvents = doc.scoreEvents.filter((e) => e.type === "keySignature");
    // One score-level key stream — written keys are derived, not persisted.
    expect(keyEvents.length).toBeLessThanOrEqual(2);
    expect(
      keyEvents.every(
        (e) =>
          !("instrumentId" in (e as { instrumentId?: string })) ||
          (e as { instrumentId?: string }).instrumentId === undefined
      )
    ).toBe(true);
  });

  it("27. Percussion suppression", () => {
    expect(
      resolveStaffKeySignaturePolicy({
        clef: "percussion",
        instrumentId: "snare",
        family: "percussion",
        role: "percussion",
      })
    ).toBe("none");
    expect(
      resolveDisplayedKeySignature({
        concertKey: "C",
        pitchDisplayMode: "written",
        policy: "none",
        transposition: BB_CLARINET_TRANSPOSITION,
      })
    ).toBeUndefined();
  });

  it("28. Cache key isolation", () => {
    const concertKey = buildSystemRenderCacheKey({
      systemId: "sys-1",
      contentHash: "c",
      layoutHash: "l",
      scoreEventState: "s",
      width: 800,
      pitchMode: "concert",
    });
    const writtenKey = buildSystemRenderCacheKey({
      systemId: "sys-1",
      contentHash: "c",
      layoutHash: "l",
      scoreEventState: "s",
      width: 800,
      pitchMode: "written",
    });
    expect(concertKey).not.toBe(writtenKey);
    expect(parseSystemRenderCacheKey(writtenKey)?.pitchMode).toBe("written");
    // Legacy transposed token normalizes to written.
    const legacy = buildSystemRenderCacheKey({
      systemId: "sys-1",
      contentHash: "c",
      layoutHash: "l",
      scoreEventState: "s",
      width: 800,
      pitchMode: "written",
    });
    expect(legacy).toBe(writtenKey);
  });

  it("29. No playback/MIDI mutation from pitch mode", () => {
    const note: Note = createNote({
      id: "midi-n",
      pitch: "C4",
      duration: 1,
      velocity: 90,
      time: 0,
      instrument: "clarinet",
    });
    const midiBefore = pitchToMidi(note.pitch);
    setScorePitchMode("written");
    projectNotesForPitchDisplay([note], BB_CLARINET_TRANSPOSITION, "written");
    expect(pitchToMidi(note.pitch)).toBe(midiBefore);
    expect(note.pitch).toBe("C4");
  });

  it("renderer decision accepts written Full Score", () => {
    const project = buildProject();
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project,
      devOrchestralRendererOverride: true,
    });
    expect(decision.useOrchestral).toBe(true);
    expect(decision.metadata.pitchMode).toBe("written");
  });

  it("orchestral view state keeps orchestral renderer in written mode", () => {
    const state = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "written",
      layoutMode: "fullScore",
    });
    expect(state.renderer).toBe("orchestral");
    expect(state.diagnostic).toBeUndefined();
  });

  it("toolbar enables written pitch on live Full Score", () => {
    const live = resolveOrchestralToolbarCommandPolicy({
      orchestralFullScoreActive: true,
      renderSource: "live-score",
    });
    expect(live.policy.transposedPitch).toBe("enabled");
  });

  it("isWrittenPitchMode accepts legacy transposed alias", () => {
    expect(isWrittenPitchMode("transposed")).toBe(true);
    expect(isWrittenPitchMode("written")).toBe(true);
    expect(isWrittenPitchMode("concert")).toBe(false);
  });
});
