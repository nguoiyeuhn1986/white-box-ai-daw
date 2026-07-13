/**
 * Phase 2F.5A — Canonical expressive mark model gate.
 * Pure TypeScript only — no UI / VexFlow / edit commands / rendering.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  asArticulationId,
  asDynamicMarkId,
  asExpressionTextId,
  asHairpinId,
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
  normalizeArticulationTarget,
  pruneExpressiveMarksForNotes,
  type ArticulationAttachment,
  type DynamicMark,
  type ExpressionTextMark,
  type ExpressiveMarkState,
  type HairpinSpan,
} from "@/types/expressiveMarks";
import {
  buildStableArticulationId,
  buildStableDynamicMarkId,
  buildStableExpressionTextId,
  buildStableHairpinId,
  findDuplicateExpressiveMarkIds,
  validateArticulationAttachment,
  validateDynamicMark,
  validateExpressiveMarkState,
  validateExpressionTextMark,
  validateHairpinSpan,
  type ExpressiveMarkContext,
} from "@/lib/notation/expressive";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import type { PersistedScoreProject } from "@/types/persistedScoreProject";

const PIANO = asInstrumentId("piano");
const VIOLIN = asInstrumentId("violin1");
const STAFF = asStaffId("staff-piano-upper");
const STAFF_B = asStaffId("staff-piano-lower");
const VOICE = asVoiceId("voice-piano-upper-1");
const VOICE_B = asVoiceId("voice-piano-upper-2");
const N1 = asNoteId("note-a");
const N2 = asNoteId("note-b");
const N3 = asNoteId("note-c");
const M0 = asMeasureId("m0");
const M1 = asMeasureId("m1");

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
}

function pianoContext(
  overrides?: Partial<ExpressiveMarkContext>
): ExpressiveMarkContext {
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
          pitch: "E4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
      [
        String(N3),
        createNote({
          id: String(N3),
          pitch: "G4",
          duration: 1,
          velocity: 80,
          time: 0,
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
    measureOrderById: new Map([
      [String(M0), 0],
      [String(M1), 1],
    ]),
    ...overrides,
  };
}

function sampleArticulation(
  overrides?: Partial<ArticulationAttachment>
): ArticulationAttachment {
  return {
    mark: "articulation",
    id: asArticulationId("art-sample"),
    instrumentId: PIANO,
    voiceId: VOICE,
    target: { type: "note", noteId: N1 },
    kind: "staccato",
    placement: "auto",
    origin: "explicit",
    ...overrides,
  };
}

function sampleDynamic(overrides?: Partial<DynamicMark>): DynamicMark {
  return {
    mark: "dynamic",
    id: asDynamicMarkId("dyn-sample"),
    anchor: {
      instrumentId: PIANO,
      staffId: STAFF,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
    },
    kind: "mf",
    placement: "below",
    origin: "explicit",
    ...overrides,
  };
}

function sampleHairpin(overrides?: Partial<HairpinSpan>): HairpinSpan {
  return {
    mark: "hairpin",
    id: asHairpinId("hair-sample"),
    instrumentId: PIANO,
    staffId: STAFF,
    start: {
      instrumentId: PIANO,
      staffId: STAFF,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
    },
    end: {
      instrumentId: PIANO,
      staffId: STAFF,
      measureId: M0,
      position: { numerator: 1, denominator: 2 },
    },
    kind: "crescendo",
    placement: "below",
    origin: "explicit",
    ...overrides,
  };
}

function sampleExpression(
  overrides?: Partial<ExpressionTextMark>
): ExpressionTextMark {
  return {
    mark: "expressionText",
    id: asExpressionTextId("expr-sample"),
    anchor: {
      instrumentId: PIANO,
      staffId: STAFF,
      measureId: M0,
      position: { numerator: 1, denominator: 4 },
    },
    category: "expression",
    text: "dolce",
    placement: "above",
    textStyle: "italic",
    origin: "explicit",
    ...overrides,
  };
}

describe("Phase 2F.5A — canonical expressive mark model", () => {
  it("defaults empty expressive marks on legacy migration", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: EMPTY_SCORE_EVENTS,
      timeSignature: "4/4",
      projectId: asProjectId("2f5a-empty"),
    });
    expect(migrated.project.orchestralDocument?.expressiveMarks).toEqual(
      emptyExpressiveMarkState()
    );
  });

  it("preserves expressive marks idempotently across remigration", () => {
    const first = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: EMPTY_SCORE_EVENTS,
      timeSignature: "4/4",
      projectId: asProjectId("2f5a-mig"),
    });
    const seeded = structuredClone(first.project) as PersistedScoreProject;
    const artId = buildStableArticulationId(PIANO, VOICE, {
      type: "note",
      noteId: N1,
    }, "accent");
    seeded.orchestralDocument!.expressiveMarks = {
      articulations: {
        [artId]: sampleArticulation({
          id: artId,
          kind: "accent",
        }),
      },
      dynamics: {
        d1: sampleDynamic({ id: asDynamicMarkId("d1") }),
      },
      hairpins: {},
      expressionTexts: {},
    };
    (seeded.orchestralDocument as Record<string, unknown>).futureMarkHint =
      "keep-me";

    const changedTracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "mig-n",
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
    };
    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeSignature: "4/4",
        projectId: asProjectId("2f5a-mig"),
      },
      seeded
    );
    expect(remigrated.project.orchestralDocument?.expressiveMarks).toEqual(
      seeded.orchestralDocument!.expressiveMarks
    );

    const again = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeSignature: "4/4",
        projectId: asProjectId("2f5a-mig"),
      },
      remigrated.project
    );
    expect(again.project.orchestralDocument?.expressiveMarks).toEqual(
      remigrated.project.orchestralDocument?.expressiveMarks
    );
  });

  it("builds stable deterministic IDs independent of selection order", () => {
    const a = buildStableArticulationId(
      PIANO,
      VOICE,
      { type: "chord", noteIds: [N3, N1, N2] },
      "marcato"
    );
    const b = buildStableArticulationId(
      PIANO,
      VOICE,
      { type: "chord", noteIds: [N1, N2, N3] },
      "marcato"
    );
    expect(a).toBe(b);

    const dynA = buildStableDynamicMarkId(
      PIANO,
      STAFF,
      M0,
      { numerator: 1, denominator: 2 },
      "f"
    );
    const dynB = buildStableDynamicMarkId(
      PIANO,
      STAFF,
      M0,
      { numerator: 2, denominator: 4 },
      "f"
    );
    expect(dynA).toBe(dynB);

    const hair = buildStableHairpinId(
      PIANO,
      STAFF,
      M0,
      { numerator: 0, denominator: 1 },
      M1,
      { numerator: 0, denominator: 1 },
      "diminuendo"
    );
    expect(String(hair).length).toBeGreaterThan(8);

    const text = buildStableExpressionTextId(
      PIANO,
      STAFF,
      M0,
      { numerator: 0, denominator: 1 },
      "technique",
      "pizz."
    );
    expect(String(text).length).toBeGreaterThan(8);
  });

  it("validates note articulation targets, instrument and voice", () => {
    const ok = validateArticulationAttachment(
      sampleArticulation(),
      pianoContext()
    );
    expect(ok).toEqual([]);

    const missing = validateArticulationAttachment(
      sampleArticulation({ target: { type: "note", noteId: asNoteId("gone") } }),
      pianoContext()
    );
    expect(missing.some((d) => d.code === "ARTICULATION_TARGET_MISSING")).toBe(
      true
    );

    const instrument = validateArticulationAttachment(
      sampleArticulation({ instrumentId: VIOLIN }),
      pianoContext()
    );
    expect(
      instrument.some((d) => d.code === "ARTICULATION_INSTRUMENT_MISMATCH")
    ).toBe(true);

    const voice = validateArticulationAttachment(
      sampleArticulation({ voiceId: VOICE_B }),
      pianoContext()
    );
    expect(voice.some((d) => d.code === "ARTICULATION_VOICE_MISMATCH")).toBe(
      true
    );
  });

  it("normalizes chord articulation note IDs deterministically", () => {
    const normalized = normalizeArticulationTarget({
      type: "chord",
      noteIds: [N3, N1, N2],
    });
    expect(normalized).toEqual({
      type: "chord",
      noteIds: [N1, N2, N3],
    });

    const input: { type: "chord"; noteIds: typeof N3[] } = {
      type: "chord",
      noteIds: [N3, N1],
    };
    freezeDeep(input);
    const again = normalizeArticulationTarget(input);
    expect(again.type).toBe("chord");
    if (again.type === "chord") {
      expect(again.noteIds).toEqual([N1, N3]);
    }
    expect(input.noteIds).toEqual([N3, N1]);
  });

  it("rejects duplicate articulations on the same target", () => {
    const state: ExpressiveMarkState = {
      articulations: {
        a1: sampleArticulation({
          id: asArticulationId("a1"),
          kind: "tenuto",
        }),
        a2: sampleArticulation({
          id: asArticulationId("a2"),
          kind: "tenuto",
        }),
      },
      dynamics: {},
      hairpins: {},
      expressionTexts: {},
    };
    const diagnostics = validateExpressiveMarkState(state, pianoContext());
    expect(diagnostics.some((d) => d.code === "ARTICULATION_DUPLICATE")).toBe(
      true
    );
  });

  it("validates dynamic anchors and duplicate positions", () => {
    expect(validateDynamicMark(sampleDynamic())).toEqual([]);
    expect(
      validateDynamicMark(
        sampleDynamic({
          anchor: {
            instrumentId: PIANO,
            staffId: STAFF,
            measureId: M0,
            position: { numerator: 1, denominator: 0 },
          },
        })
      ).some((d) => d.code === "DYNAMIC_ANCHOR_INVALID")
    ).toBe(true);

    const state: ExpressiveMarkState = {
      articulations: {},
      dynamics: {
        d1: sampleDynamic({ id: asDynamicMarkId("d1"), kind: "p" }),
        d2: sampleDynamic({ id: asDynamicMarkId("d2"), kind: "p" }),
      },
      hairpins: {},
      expressionTexts: {},
    };
    expect(
      validateExpressiveMarkState(state).some(
        (d) => d.code === "DYNAMIC_DUPLICATE_POSITION"
      )
    ).toBe(true);
  });

  it("validates hairpin start-before-end and staff mismatch", () => {
    expect(validateHairpinSpan(sampleHairpin(), pianoContext())).toEqual([]);

    const reversed = validateHairpinSpan(
      sampleHairpin({
        start: {
          instrumentId: PIANO,
          staffId: STAFF,
          measureId: M0,
          position: { numerator: 3, denominator: 4 },
        },
        end: {
          instrumentId: PIANO,
          staffId: STAFF,
          measureId: M0,
          position: { numerator: 1, denominator: 4 },
        },
      }),
      pianoContext()
    );
    expect(reversed.some((d) => d.code === "HAIRPIN_RANGE_REVERSED")).toBe(true);

    const staffMismatch = validateHairpinSpan(
      sampleHairpin({
        end: {
          instrumentId: PIANO,
          staffId: STAFF_B,
          measureId: M0,
          position: { numerator: 1, denominator: 2 },
        },
      }),
      pianoContext()
    );
    expect(
      staffMismatch.some((d) => d.code === "HAIRPIN_STAFF_MISMATCH")
    ).toBe(true);
  });

  it("rejects empty expression text and invalid anchors", () => {
    expect(validateExpressionTextMark(sampleExpression())).toEqual([]);
    expect(
      validateExpressionTextMark(sampleExpression({ text: "   " })).some(
        (d) => d.code === "EXPRESSION_TEXT_EMPTY"
      )
    ).toBe(true);
    expect(
      validateExpressionTextMark(
        sampleExpression({
          anchor: {
            instrumentId: PIANO,
            staffId: STAFF,
            measureId: M0,
            position: { numerator: -1, denominator: 4 },
          },
        })
      ).some((d) => d.code === "EXPRESSION_TEXT_ANCHOR_INVALID")
    ).toBe(true);
  });

  it("detects duplicate mark IDs across collections; clone does not mutate input", () => {
    const state: ExpressiveMarkState = {
      articulations: {
        shared: sampleArticulation({ id: asArticulationId("shared") }),
      },
      dynamics: {
        shared: sampleDynamic({ id: asDynamicMarkId("shared") }),
      },
      hairpins: {},
      expressionTexts: {},
    };
    expect(findDuplicateExpressiveMarkIds(state)).toEqual(["shared"]);
    expect(
      validateExpressiveMarkState(state).some(
        (d) => d.code === "EXPRESSIVE_MARK_ID_DUPLICATE"
      )
    ).toBe(true);

    const frozen = freezeDeep(
      structuredClone({
        articulations: {
          a1: sampleArticulation(),
        },
        dynamics: {},
        hairpins: {},
        expressionTexts: {},
      })
    );
    const cloned = cloneExpressiveMarkState(frozen);
    cloned.articulations.a1 = sampleArticulation({ kind: "fermata" });
    expect(frozen.articulations.a1.kind).toBe("staccato");
  });

  it("prunes articulations for deleted notes without dangling references", () => {
    const state: ExpressiveMarkState = {
      articulations: {
        a1: sampleArticulation({
          id: asArticulationId("a1"),
          target: { type: "note", noteId: N1 },
        }),
        a2: sampleArticulation({
          id: asArticulationId("a2"),
          target: { type: "chord", noteIds: [N1, N2, N3] },
          kind: "accent",
        }),
      },
      dynamics: {
        d1: sampleDynamic(),
      },
      hairpins: {},
      expressionTexts: {},
    };
    const pruned = pruneExpressiveMarksForNotes(state, [String(N1)]);
    expect(pruned.articulations.a1).toBeUndefined();
    expect(pruned.articulations.a2?.target).toEqual({
      type: "chord",
      noteIds: [N2, N3],
    });
    expect(pruned.dynamics.d1).toBeDefined();
  });

  it("does not persist VexFlow/SVG objects; voice and staff remain independent; expressive marks participate via stamps", () => {
    const state = emptyExpressiveMarkState();
    state.articulations.a1 = sampleArticulation();
    state.dynamics.d1 = sampleDynamic();
    state.hairpins.h1 = sampleHairpin();
    state.expressionTexts.e1 = sampleExpression();
    const serialized = JSON.stringify(state);
    expect(serialized).not.toMatch(/vexflow|getTicks|svgMarkup|visualBounds|DOM/i);
    expect(serialized).not.toMatch(/@ts-ignore/);

    // Voice ownership and physical staff are independent fields on marks.
    const art = sampleArticulation({ voiceId: VOICE_B });
    const dyn = sampleDynamic({
      anchor: { ...sampleDynamic().anchor, staffId: STAFF_B },
    });
    expect(String(art.voiceId)).not.toBe(String(dyn.anchor.staffId));

    const metaSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/systemEngravingMeta.ts"),
      "utf8"
    );
    expect(metaSource).not.toMatch(
      /dynamicIdByNoteId|hairpinIdByNoteId|expressionTextIdByNoteId/
    );
    // 2F.5G — articulations are note-bound stamps; dynamics/hairpins/text are staff stamps.
    expect(metaSource).toContain("articulationStampByNoteId");
    expect(metaSource).toContain("dynamicMarkStamps");
    expect(metaSource).toContain("hairpinMarkStamps");
    expect(metaSource).toContain("expressionTextStamps");
  });
});
