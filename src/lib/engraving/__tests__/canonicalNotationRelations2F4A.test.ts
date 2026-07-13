/**
 * Phase 2F.4A — Canonical notation relation model gate.
 * Pure TypeScript only — no UI / VexFlow / edit commands.
 */
import { describe, expect, it } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asNoteId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  asTieRelationId,
  cloneTieRelationState,
  emptyTieRelationState,
  pruneTieRelations,
  type TieRelation,
} from "@/types/notationTie";
import {
  asSlurRelationId,
  cloneSlurRelationState,
  emptySlurRelationState,
  pruneSlurRelations,
  type SlurRelation,
} from "@/types/notationSlur";
import {
  asTupletGroupId,
  emptyTupletGroupState,
  pruneTupletGroups,
  type TupletGroup,
} from "@/types/notationTuplet";
import {
  asBeamOverrideId,
  BEAM_OVERRIDES_SUPPORTED,
  emptyBeamOverrideState,
  pruneBeamOverrides,
  type BeamOverride,
} from "@/types/beamOverride";
import {
  buildStableBeamOverrideId,
  buildStableSlurRelationId,
  buildStableTieRelationId,
  buildStableTupletGroupId,
  findDuplicateRelationIds,
  tiesAndSlursAreDistinctModels,
  validateBeamOverride,
  validateSlurRelation,
  validateTieRelation,
  validateTieRelationState,
  validateTupletGroup,
  type NoteRelationContext,
} from "@/lib/notation/relations";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import type { PersistedScoreProject } from "@/types/persistedScoreProject";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PIANO = asInstrumentId("piano");
const VIOLIN = asInstrumentId("violin1");
const VOICE = asVoiceId("voice-piano-upper-1");
const VOICE_B = asVoiceId("voice-piano-upper-2");
const N1 = asNoteId("note-a");
const N2 = asNoteId("note-b");
const N3 = asNoteId("note-c");

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
}

function sampleTie(overrides?: Partial<TieRelation>): TieRelation {
  return {
    relation: "tie",
    id: asTieRelationId("tie-sample"),
    instrumentId: PIANO,
    voiceId: VOICE,
    fromNoteId: N1,
    toNoteId: N2,
    placement: "auto",
    origin: "explicit",
    ...overrides,
  };
}

function sampleSlur(overrides?: Partial<SlurRelation>): SlurRelation {
  return {
    relation: "slur",
    id: asSlurRelationId("slur-sample"),
    instrumentId: PIANO,
    voiceId: VOICE,
    startNoteId: N1,
    endNoteId: N3,
    placement: "above",
    origin: "explicit",
    ...overrides,
  };
}

function sampleTuplet(overrides?: Partial<TupletGroup>): TupletGroup {
  return {
    relation: "tuplet",
    id: asTupletGroupId("tuplet-sample"),
    instrumentId: PIANO,
    voiceId: VOICE,
    noteIds: [N1, N2, N3],
    actualNotes: 3,
    normalNotes: 2,
    bracket: "auto",
    numberDisplay: "number",
    origin: "explicit",
    ...overrides,
  };
}

function sampleBeam(overrides?: Partial<BeamOverride>): BeamOverride {
  return {
    relation: "beamOverride",
    id: asBeamOverrideId("beam-sample"),
    instrumentId: PIANO,
    voiceId: VOICE,
    noteIds: [N1, N2],
    mode: "beam",
    origin: "explicit",
    ...overrides,
  };
}

function pianoContext(
  extras?: Partial<NoteRelationContext>
): NoteRelationContext {
  return {
    notesById: new Map([
      [
        String(N1),
        createNote({
          id: String(N1),
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
      [
        String(N2),
        createNote({
          id: String(N2),
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 1,
          instrument: "piano",
        }),
      ],
      [
        String(N3),
        createNote({
          id: String(N3),
          pitch: "E4",
          duration: 0.5,
          velocity: 80,
          time: 2,
          instrument: "piano",
        }),
      ],
    ]),
    voiceIdByNoteId: new Map([
      [String(N1), VOICE],
      [String(N2), VOICE],
      [String(N3), VOICE],
    ]),
    instrumentIdByNoteId: new Map([
      [String(N1), PIANO],
      [String(N2), PIANO],
      [String(N3), PIANO],
    ]),
    ...extras,
  };
}

describe("Phase 2F.4A — canonical notation relation model", () => {
  it("keeps Tie and Slur as distinct relation models", () => {
    const tie = sampleTie();
    const slur = sampleSlur();
    expect(tiesAndSlursAreDistinctModels(tie, slur)).toBe(true);
    expect(tie.relation).toBe("tie");
    expect(slur.relation).toBe("slur");
    expect("fromNoteId" in tie).toBe(true);
    expect("startNoteId" in slur).toBe(true);
    expect("ties" in emptyTieRelationState()).toBe(true);
    expect("slurs" in emptySlurRelationState()).toBe(true);
    expect("ties" in emptySlurRelationState()).toBe(false);
  });

  it("builds deterministic Tie / Slur / Tuplet / BeamOverride ids independent of order", () => {
    expect(buildStableTieRelationId(PIANO, VOICE, N2, N1)).toBe(
      buildStableTieRelationId(PIANO, VOICE, N1, N2)
    );
    expect(buildStableSlurRelationId(PIANO, VOICE, N3, N1)).toBe(
      buildStableSlurRelationId(PIANO, VOICE, N1, N3)
    );
    expect(buildStableTupletGroupId(PIANO, VOICE, [N2, N1, N3], 3, 2)).toBe(
      buildStableTupletGroupId(PIANO, VOICE, [N1, N2, N3], 3, 2)
    );
    expect(buildStableBeamOverrideId(PIANO, VOICE, [N2, N1], "break")).toBe(
      buildStableBeamOverrideId(PIANO, VOICE, [N1, N2], "break")
    );
    expect(buildStableTieRelationId(PIANO, VOICE, N1, N2)).not.toBe(
      buildStableSlurRelationId(PIANO, VOICE, N1, N2) as unknown as string
    );
  });

  it("flags missing note references", () => {
    const ctx = pianoContext({
      notesById: new Map([
        [
          String(N1),
          createNote({
            id: String(N1),
            pitch: "C4",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "piano",
          }),
        ],
      ]),
    });
    expect(
      validateTieRelation(sampleTie(), ctx).some(
        (d) => d.code === "TIE_MISSING_NOTE"
      )
    ).toBe(true);
    expect(
      validateSlurRelation(sampleSlur(), ctx).some(
        (d) => d.code === "SLUR_MISSING_NOTE"
      )
    ).toBe(true);
    expect(
      validateTupletGroup(sampleTuplet(), ctx).some(
        (d) => d.code === "TUPLET_MISSING_NOTE"
      )
    ).toBe(true);
    expect(
      validateBeamOverride(sampleBeam(), ctx).some(
        (d) => d.code === "BEAM_OVERRIDE_MISSING_NOTE"
      )
    ).toBe(true);
  });

  it("flags instrument and voice mismatches", () => {
    const ctx = pianoContext({
      voiceIdByNoteId: new Map([
        [String(N1), VOICE_B],
        [String(N2), VOICE],
        [String(N3), VOICE],
      ]),
      instrumentIdByNoteId: new Map([
        [String(N1), VIOLIN],
        [String(N2), PIANO],
        [String(N3), PIANO],
      ]),
    });
    const tieIssues = validateTieRelation(sampleTie(), ctx);
    expect(tieIssues.some((d) => d.code === "TIE_VOICE_MISMATCH")).toBe(true);
    expect(tieIssues.some((d) => d.code === "TIE_INSTRUMENT_MISMATCH")).toBe(
      true
    );
    const slurIssues = validateSlurRelation(sampleSlur(), ctx);
    expect(slurIssues.some((d) => d.code === "SLUR_VOICE_MISMATCH")).toBe(true);
    expect(slurIssues.some((d) => d.code === "SLUR_INSTRUMENT_MISMATCH")).toBe(
      true
    );
  });

  it("flags duplicate relation ids and map-key mismatches", () => {
    expect(findDuplicateRelationIds(["a", "b", "a"])).toEqual(["a"]);
    const state = {
      ties: {
        "wrong-key": sampleTie({ id: asTieRelationId("tie-real") }),
      },
    };
    expect(
      validateTieRelationState(state).some((d) => d.code === "TIE_DUPLICATE_ID")
    ).toBe(true);
  });

  it("rejects invalid tuplet ratio and invalid beam membership", () => {
    expect(
      validateTupletGroup(
        sampleTuplet({ actualNotes: 1, normalNotes: 1 })
      ).some((d) => d.code === "TUPLET_RATIO_INVALID")
    ).toBe(true);
    expect(
      validateBeamOverride(sampleBeam({ noteIds: [N1] })).some(
        (d) => d.code === "BEAM_OVERRIDE_TOO_FEW_NOTES"
      )
    ).toBe(true);
    expect(
      validateBeamOverride(sampleBeam({ noteIds: [N1, N1] })).some(
        (d) => d.code === "BEAM_OVERRIDE_DUPLICATE_NOTE"
      )
    ).toBe(true);
    expect(BEAM_OVERRIDES_SUPPORTED).toBe(true);
  });

  it("prunes relation membership without mutating frozen inputs", () => {
    const ties = freezeDeep(
      cloneTieRelationState({
        ties: { [String(sampleTie().id)]: sampleTie() },
      })
    );
    const slurs = freezeDeep(
      cloneSlurRelationState({
        slurs: { [String(sampleSlur().id)]: sampleSlur() },
      })
    );
    const tuplets = freezeDeep({
      tuplets: { [String(sampleTuplet().id)]: sampleTuplet() },
    });
    const beams = freezeDeep({
      overrides: { [String(sampleBeam().id)]: sampleBeam() },
    });

    const nextTies = pruneTieRelations(ties, [String(N1)]);
    const nextSlurs = pruneSlurRelations(slurs, [String(N3)]);
    const nextTuplets = pruneTupletGroups(tuplets, [String(N1), String(N2)]);
    const nextBeams = pruneBeamOverrides(beams, [String(N1)]);

    expect(Object.keys(nextTies.ties)).toHaveLength(0);
    expect(Object.keys(nextSlurs.slurs)).toHaveLength(0);
    expect(Object.keys(nextTuplets.tuplets)).toHaveLength(0);
    expect(Object.keys(nextBeams.overrides)).toHaveLength(0);
    expect(Object.keys(ties.ties)).toHaveLength(1);
    expect(Object.keys(slurs.slurs)).toHaveLength(1);
  });

  it("defaults empty 2F.4A maps on legacy migration and preserves them idempotently", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "rel-n1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
      })
    );
    const first = migrateLegacyToPersistedProject({
      tracks,
      scoreEvents: EMPTY_SCORE_EVENTS,
      timeSignature: "4/4",
      title: "2F.4A",
    });

    expect(first.project.orchestralDocument?.ties).toEqual(
      emptyTieRelationState()
    );
    expect(first.project.orchestralDocument?.slurs).toEqual(
      emptySlurRelationState()
    );
    expect(first.project.orchestralDocument?.tuplets).toEqual(
      emptyTupletGroupState()
    );
    expect(first.project.orchestralDocument?.beamOverrides).toEqual(
      emptyBeamOverrideState()
    );

    const seeded: PersistedScoreProject = structuredClone(first.project);
    const tie = sampleTie({
      id: buildStableTieRelationId(PIANO, VOICE, N1, N2),
    });
    const slur = sampleSlur({
      id: buildStableSlurRelationId(PIANO, VOICE, N1, N3),
    });
    const tuplet = sampleTuplet({
      id: buildStableTupletGroupId(PIANO, VOICE, [N1, N2, N3], 3, 2),
    });
    const beam = sampleBeam({
      id: buildStableBeamOverrideId(PIANO, VOICE, [N1, N2], "beam"),
    });
    seeded.orchestralDocument!.ties = { ties: { [String(tie.id)]: tie } };
    seeded.orchestralDocument!.slurs = { slurs: { [String(slur.id)]: slur } };
    seeded.orchestralDocument!.tuplets = {
      tuplets: { [String(tuplet.id)]: tuplet },
    };
    seeded.orchestralDocument!.beamOverrides = {
      overrides: { [String(beam.id)]: beam },
    };

    const changedTracks = emptyTracks();
    changedTracks.strings.push(
      ...tracks.strings,
      createNote({
        id: "rel-n2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
      })
    );

    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeSignature: "4/4",
        title: "2F.4A",
      },
      seeded
    );

    expect(remigrated.project.orchestralDocument?.ties).toEqual(
      seeded.orchestralDocument!.ties
    );
    expect(remigrated.project.orchestralDocument?.slurs).toEqual(
      seeded.orchestralDocument!.slurs
    );
    expect(remigrated.project.orchestralDocument?.tuplets).toEqual(
      seeded.orchestralDocument!.tuplets
    );
    expect(remigrated.project.orchestralDocument?.beamOverrides).toEqual(
      seeded.orchestralDocument!.beamOverrides
    );

    const again = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeSignature: "4/4",
        title: "2F.4A",
      },
      remigrated.project
    );
    expect(again.project.orchestralDocument?.ties).toEqual(
      remigrated.project.orchestralDocument?.ties
    );
    expect(again.project.orchestralDocument?.slurs).toEqual(
      remigrated.project.orchestralDocument?.slurs
    );
    expect(again.project.orchestralDocument?.beamOverrides).toEqual(
      remigrated.project.orchestralDocument?.beamOverrides
    );
  });

  it("does not place relation membership on Note and does not rewrite CrossStaffBeamGroup", () => {
    const note = createNote({
      pitch: "E4",
      duration: 0.5,
      velocity: 70,
      time: 0,
      instrument: "piano",
    });
    expect(Object.keys(note).some((k) => /tie|slur|tuplet|beam/i.test(k))).toBe(
      false
    );

    const beamSource = readFileSync(
      join(process.cwd(), "src/types/crossStaffBeam.ts"),
      "utf8"
    );
    expect(beamSource).toContain("CrossStaffBeamGroup");
    expect(beamSource).toContain('CrossStaffBeamOrigin = "explicit"');
    expect(beamSource).toContain("origin: CrossStaffBeamOrigin");

    const metaSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/systemEngravingMeta.ts"),
      "utf8"
    );
    // 2F.4G — geometry-affecting relations feed Full Score system meta / content hash.
    expect(metaSource).toMatch(/tieIdByNoteId/);
    expect(metaSource).toMatch(/slurIdByNoteId/);
    expect(metaSource).toMatch(/tupletIdByNoteId/);
    expect(metaSource).toMatch(/beamOverrideIdByNoteId/);
  });

  it("validates tie pitch continuity when notes differ", () => {
    const ctx = pianoContext({
      notesById: new Map([
        [
          String(N1),
          createNote({
            id: String(N1),
            pitch: "C4",
            duration: 1,
            velocity: 80,
            time: 0,
            instrument: "piano",
          }),
        ],
        [
          String(N2),
          createNote({
            id: String(N2),
            pitch: "D4",
            duration: 1,
            velocity: 80,
            time: 1,
            instrument: "piano",
          }),
        ],
      ]),
    });
    expect(
      validateTieRelation(sampleTie(), ctx).some(
        (d) => d.code === "TIE_PITCH_MISMATCH"
      )
    ).toBe(true);
  });
});
