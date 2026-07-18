/**
 * Phase 3D.1 — Full Score mutation selection contract tests.
 *
 * Contracts only: no score mutation, no allowlist expansion, no React wiring.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  INSERT_FULL_SCORE_CHORD_V1,
  INSERT_FULL_SCORE_NOTE_V1,
} from "@/lib/editing/commandBus";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
} from "@/lib/fullScoreMarkEditing/allowlist";
import {
  createEmptyFullScoreSelection,
  type FullScoreEntityRef,
  type FullScoreSelectionState,
} from "@/lib/fullScoreInteraction";
import {
  FULL_SCORE_MUTATION_DIAGNOSTIC_CODES,
  analyzeFullScoreMutationScope,
  deriveFullScoreMutationTarget,
  normalizeFullScoreMutationTarget,
  reconcileMutationTargetWithDocument,
  validateMutationSelectionRevision,
  type FullScoreMutationTarget,
} from "@/lib/fullScoreEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreEditing");

const PIANO = asInstrumentId("piano");
const VIOLIN = asInstrumentId("violin1");
const STAFF_U = asStaffId("staff-u");
const STAFF_L = asStaffId("staff-l");
const STAFF_V = asStaffId("staff-v");
const VOICE_1 = asVoiceId("voice-1");
const VOICE_2 = asVoiceId("voice-2");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function noteRef(
  noteId: string,
  overrides: Partial<Extract<FullScoreEntityRef, { type: "note" }>> = {}
): FullScoreEntityRef {
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: PIANO,
    staffId: STAFF_U,
    voiceId: VOICE_1,
    measureId: M0,
    systemId: SYS_A,
    ...overrides,
  };
}

function chordRef(
  noteIds: string[],
  overrides: Partial<Extract<FullScoreEntityRef, { type: "chord" }>> = {}
): FullScoreEntityRef {
  return {
    type: "chord",
    noteIds: noteIds.map((id) => asNoteId(id)),
    instrumentId: PIANO,
    staffId: STAFF_U,
    measureId: M0,
    systemId: SYS_A,
    ...overrides,
  };
}

function selectionOf(
  entities: FullScoreEntityRef[],
  revision = 1
): FullScoreSelectionState {
  return Object.freeze({
    mode:
      entities.length === 0
        ? "none"
        : entities.length === 1 && entities[0]?.type === "chord"
          ? "chord"
          : entities.length === 1
            ? "note"
            : "range",
    selectedEntities: Object.freeze([...entities]) as readonly FullScoreEntityRef[],
    revision,
  });
}

describe("Phase 3D.1 Full Score mutation selection contracts", () => {
  it("1. Single-note mutation target", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([noteRef("n1")])
    );
    expect(plan.target.noteIds).toEqual([asNoteId("n1")]);
    expect(plan.target.entities).toHaveLength(1);
    expect(plan.target.entities[0]).toMatchObject({
      type: "note",
      noteId: asNoteId("n1"),
      staffId: STAFF_U,
      voiceId: VOICE_1,
    });
    expect(plan.scope.singleInstrument).toBe(true);
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_TARGET_EMPTY
      )
    ).toBe(false);
  });

  it("2. Chord target normalization", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([chordRef(["c2", "c1", "c2"])])
    );
    expect(plan.target.entities).toHaveLength(1);
    expect(plan.target.entities[0]).toMatchObject({
      type: "chord",
      noteIds: [asNoteId("c1"), asNoteId("c2")],
    });
    expect(plan.target.noteIds).toEqual([asNoteId("c1"), asNoteId("c2")]);
  });

  it("3. Note + chord duplicate removal", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([chordRef(["a", "b"]), noteRef("a"), noteRef("c")])
    );
    expect(plan.target.noteIds).toEqual([
      asNoteId("a"),
      asNoteId("b"),
      asNoteId("c"),
    ]);
    const noteEntities = plan.target.entities.filter((e) => e.type === "note");
    expect(noteEntities.map((e) => (e.type === "note" ? e.noteId : null))).toEqual(
      [asNoteId("c")]
    );
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_DUPLICATE_NOTE
      )
    ).toBe(true);
  });

  it("4. Multi-staff target", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([
        noteRef("u", { staffId: STAFF_U }),
        noteRef("l", { staffId: STAFF_L, voiceId: VOICE_2 }),
      ])
    );
    expect(plan.target.staffIds).toEqual([STAFF_L, STAFF_U].sort());
    expect(plan.scope.singleStaff).toBe(false);
  });

  it("5. Multi-instrument target", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([
        noteRef("p"),
        noteRef("v", {
          instrumentId: VIOLIN,
          staffId: STAFF_V,
        }),
      ])
    );
    expect(plan.target.instrumentIds).toEqual([PIANO, VIOLIN].sort());
    expect(plan.scope.singleInstrument).toBe(false);
  });

  it("6. Multi-measure target", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([
        noteRef("m0", { measureId: M0 }),
        noteRef("m1", { measureId: M1, systemId: SYS_B }),
      ])
    );
    expect(plan.target.measureIds).toEqual([M0, M1].sort());
    expect(plan.scope.singleMeasure).toBe(false);
    expect(plan.scope.crossesSystems).toBe(true);
  });

  it("7. Missing-note pruning", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([noteRef("keep"), noteRef("gone")])
    );
    const reconciled = reconcileMutationTargetWithDocument(plan.target, {
      noteIds: ["keep"],
      staffByNoteId: { keep: STAFF_U },
      voiceByNoteId: { keep: VOICE_1 },
      instrumentByNoteId: { keep: PIANO },
      measureByNoteId: { keep: M0 },
    });
    expect(reconciled.target.noteIds).toEqual([asNoteId("keep")]);
    expect(
      reconciled.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_NOTE_MISSING
      )
    ).toBe(true);
  });

  it("8. Empty target rejection", () => {
    const plan = deriveFullScoreMutationTarget(createEmptyFullScoreSelection());
    expect(plan.target.noteIds).toEqual([]);
    expect(
      plan.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_TARGET_EMPTY
      )
    ).toBe(true);
  });

  it("9. Stale selection revision", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([noteRef("n1")], 3)
    );
    expect(plan.target.sourceSelectionRevision).toBe(3);
    const stale = validateMutationSelectionRevision(
      plan.target.sourceSelectionRevision,
      4
    );
    expect(stale).toHaveLength(1);
    expect(stale[0]?.code).toBe(
      FULL_SCORE_MUTATION_DIAGNOSTIC_CODES.FULL_SCORE_MUTATION_SELECTION_STALE
    );
    expect(validateMutationSelectionRevision(3, 3)).toEqual([]);
  });

  it("10. Deterministic note ordering", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([noteRef("z"), noteRef("a"), noteRef("m")])
    );
    expect(plan.target.noteIds).toEqual([
      asNoteId("a"),
      asNoteId("m"),
      asNoteId("z"),
    ]);
    const again = normalizeFullScoreMutationTarget(plan.target);
    expect(again.target.noteIds).toEqual(plan.target.noteIds);
  });

  it("11. Scope analysis", () => {
    const target: FullScoreMutationTarget = {
      entities: [
        {
          type: "note",
          noteId: asNoteId("n1"),
          instrumentId: PIANO,
          staffId: STAFF_U,
          voiceId: VOICE_1,
          measureId: M0,
        },
        {
          type: "note",
          noteId: asNoteId("n2"),
          instrumentId: VIOLIN,
          staffId: STAFF_V,
          voiceId: VOICE_2,
          measureId: M1,
        },
      ],
      noteIds: [asNoteId("n1"), asNoteId("n2")],
      instrumentIds: [PIANO, VIOLIN],
      staffIds: [STAFF_U, STAFF_V],
      measureIds: [M0, M1],
      sourceSelectionRevision: 0,
    };
    const scope = analyzeFullScoreMutationScope(target, {
      systemIds: [SYS_A, SYS_B],
      voiceIds: [VOICE_1, VOICE_2],
    });
    expect(scope).toEqual({
      singleInstrument: false,
      singleStaff: false,
      singleVoice: false,
      singleMeasure: false,
      crossesSystems: true,
    });
  });

  it("12. Current Part selection independence", () => {
    const plan = deriveFullScoreMutationTarget(
      selectionOf([noteRef("fs-only")])
    );
    expect(plan.target.noteIds).toEqual([asNoteId("fs-only")]);
    const src = stripComments(
      readFileSync(join(MODULE_ROOT, "mutationTarget.ts"), "utf8")
    );
    expect(src).not.toMatch(/selectedNoteIds|activeTrack|useMusicStore/);
    expect(src).not.toMatch(/from ["']@\/store\//);
  });

  it("13. No document persistence", () => {
    const types = stripComments(
      readFileSync(join(MODULE_ROOT, "types.ts"), "utf8")
    );
    expect(types).toMatch(/FullScoreMutationTarget/);
    expect(types).not.toMatch(/OrchestralScoreDocument|pushHistory|EditRevision/);
    for (const name of readdirSync(MODULE_ROOT)) {
      if (!name.endsWith(".ts") || name === "index.ts") continue;
      if (name.startsWith("__")) continue;
      const src = stripComments(readFileSync(join(MODULE_ROOT, name), "utf8"));
      expect(src).not.toMatch(/localStorage|quickSaveScore|persist/);
    }
  });

  it("14. No history/revision/cache change", () => {
    const before = asEditRevision(0);
    deriveFullScoreMutationTarget(selectionOf([noteRef("n1")]));
    expect(before).toBe(asEditRevision(0));
    const src = stripComments(
      readFileSync(join(MODULE_ROOT, "mutationTarget.ts"), "utf8")
    );
    expect(src).not.toMatch(
      /pushHistory|SystemRenderCache|getSharedOrchestralSystemRenderCache|setCurrentPartPilotEditRevision/
    );
  });

  it("15. No DOM/VexFlow/React objects", () => {
    for (const name of readdirSync(MODULE_ROOT)) {
      if (!name.endsWith(".ts")) continue;
      const src = stripComments(readFileSync(join(MODULE_ROOT, name), "utf8"));
      expect(src).not.toMatch(
        /\b(window|HTMLElement|SVGElement|VexFlow|vexflow|React\.|useState|useEffect)\b/
      );
      expect(src).not.toMatch(/\bdocument\.(getElementById|querySelector|body)\b/);
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/from ["']@\/components\//);
    }
  });

  it("16. Input immutability", () => {
    const selection = selectionOf([noteRef("n1"), noteRef("n2")]);
    const frozenEntities = selection.selectedEntities;
    const plan = deriveFullScoreMutationTarget(selection);
    expect(selection.selectedEntities).toBe(frozenEntities);
    expect(selection.revision).toBe(1);
    const normalized = normalizeFullScoreMutationTarget(plan.target);
    expect(normalized.target).not.toBe(plan.target);
    expect(plan.target.noteIds).toEqual([asNoteId("n1"), asNoteId("n2")]);
  });

  it("allowlist includes insert + Phase 3D.7 edit + Phase 3E.9 clipboard + Phase 3F.9 structural + Phase 3G.2 relation + Phase 3I.9 score-event commands", () => {
    expect(assertFullScoreAllowlistMatchesSlices().ok).toBe(true);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST).toEqual(
      expect.arrayContaining([
        INSERT_FULL_SCORE_NOTE_V1,
        INSERT_FULL_SCORE_CHORD_V1,
        ...FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
        ...FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
      ])
    );
  });
});
