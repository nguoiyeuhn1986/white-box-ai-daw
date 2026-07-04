import { describe, expect, it } from "vitest";
import { emptyTracks } from "@/types/music";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { asProjectId } from "@/types/orchestralScore";
import {
  DEFAULT_UNISON_TRANSPOSITION,
  isImplicitConcertPitchInstrument,
  resolveInstrumentTransposition,
  resolveInstrumentTranspositionSource,
} from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import {
  BB_CLARINET_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
} from "@/lib/orchestralScore/transposition/presets";
import { canUseOrchestralScoreRenderer } from "@/lib/engraving/renderEligibility";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import type { OrchestralRenderProject } from "@/lib/engraving/orchestralRenderModel";

const projectId = asProjectId("concert-pitch-fix-test");

function buildProject(): OrchestralRenderProject {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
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
  }

  return project;
}

function instrumentByTemplate(
  project: OrchestralRenderProject,
  templateKey: string
) {
  return project.orchestralDocument!.instruments.find(
    (instrument) => instrument.templateKey === templateKey
  )!;
}

function stripTransposition(
  project: OrchestralRenderProject,
  templateKey: string
) {
  const instrument = instrumentByTemplate(project, templateKey);
  delete instrument.transposition;
  return instrument;
}

describe("resolveInstrumentTransposition", () => {
  it("violin I without transposition metadata resolves to concert unison", () => {
    const project = buildProject();
    const violin = stripTransposition(project, "violin1");
    expect(resolveInstrumentTransposition(violin)).toEqual(DEFAULT_UNISON_TRANSPOSITION);
    expect(resolveInstrumentTranspositionSource(violin)).toBe("defaultConcert");
    expect(isImplicitConcertPitchInstrument(violin)).toBe(true);
  });

  it("piano without transposition metadata resolves to concert unison", () => {
    const project = buildProject();
    const piano = stripTransposition(project, "piano");
    expect(resolveInstrumentTransposition(piano)).toEqual(DEFAULT_UNISON_TRANSPOSITION);
  });

  it("trombone and tuba resolve to concert unison", () => {
    const project = buildProject();
    const trombone = stripTransposition(project, "trombone");
    const tuba = stripTransposition(project, "tuba");
    expect(resolveInstrumentTransposition(trombone)).toEqual(DEFAULT_UNISON_TRANSPOSITION);
    expect(resolveInstrumentTransposition(tuba)).toEqual(DEFAULT_UNISON_TRANSPOSITION);
  });

  it("Bb Clarinet uses -2 semitones", () => {
    const project = buildProject();
    const clarinet = instrumentByTemplate(project, "clarinet");
    expect(resolveInstrumentTransposition(clarinet).chromaticSemitones).toBe(
      BB_CLARINET_TRANSPOSITION.chromaticSemitones
    );
    expect(resolveInstrumentTransposition(clarinet).chromaticSemitones).toBe(-2);
    expect(resolveInstrumentTranspositionSource(clarinet)).toBe("explicit");
  });

  it("horn in F uses -7 semitones", () => {
    const project = buildProject();
    const horn = instrumentByTemplate(project, "horn");
    expect(resolveInstrumentTransposition(horn).chromaticSemitones).toBe(
      HORN_IN_F_TRANSPOSITION.chromaticSemitones
    );
    expect(resolveInstrumentTransposition(horn).chromaticSemitones).toBe(-7);
  });

  it("does not mutate the input instrument definition", () => {
    const project = buildProject();
    const violin = stripTransposition(project, "violin1");
    const before = JSON.stringify(violin);
    resolveInstrumentTransposition(violin);
    resolveInstrumentTranspositionSource(violin);
    expect(JSON.stringify(violin)).toBe(before);
  });
});

describe("transposed pitch eligibility", () => {
  it("full orchestra with strings plus Bb clarinet remains eligible in transposed pitch mode", () => {
    const project = buildProject();
    const eligibility = canUseOrchestralScoreRenderer(
      project,
      { useOrchestralScoreRenderer: true },
      { pitchDisplay: "transposed" }
    );
    expect(eligibility.eligible).toBe(true);
  });

  it("invalid transposition metadata still returns UNSUPPORTED_PITCH_CONVENTION", () => {
    const project = buildProject();
    const clarinet = instrumentByTemplate(project, "clarinet");
    clarinet.transposition = {
      direction: "writtenToConcert",
      chromaticSemitones: Number.NaN,
      diatonicSteps: 0,
      displayName: "Broken",
      keySignatureFifthsOffset: 0,
    };

    const eligibility = canUseOrchestralScoreRenderer(
      project,
      { useOrchestralScoreRenderer: true },
      { pitchDisplay: "transposed" }
    );

    expect(eligibility.eligible).toBe(false);
    if (!eligibility.eligible) {
      expect(eligibility.reason).toBe("UNSUPPORTED_PITCH_CONVENTION");
    }
  });
});

describe("render staff transposition metadata", () => {
  it("exposes explicit versus default concert transposition on RenderStaff", () => {
    const project = buildProject();
    const document = project.orchestralDocument!;
    stripTransposition(project, "violin1");

    const staves = resolveVisibleStaves(document, project.tracks);
    const violinStaff = staves.find(
      (staff) =>
        document.instruments.find((i) => i.id === staff.instrumentId)?.templateKey ===
        "violin1"
    );
    const clarinetStaff = staves.find(
      (staff) =>
        document.instruments.find((i) => i.id === staff.instrumentId)?.templateKey ===
        "clarinet"
    );

    expect(violinStaff?.transpositionSource).toBe("defaultConcert");
    expect(violinStaff?.transposition.displayName).toBe("Concert Pitch");
    expect(clarinetStaff?.transpositionSource).toBe("explicit");
    expect(clarinetStaff?.transposition.chromaticSemitones).toBe(-2);
  });
});
