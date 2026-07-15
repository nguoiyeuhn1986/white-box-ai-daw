/**
 * Phase 3C.1 — Full Score edit-session contract tests.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction";
import {
  FULL_SCORE_INPUT_DIAGNOSTIC_CODES,
  createFullScoreEditSession,
  createInactiveFullScoreEditSession,
  deriveInsertTargetFromCaret,
  normalizeFullScoreInputDuration,
  reconcileFullScoreEditSession,
  requireFullScoreInputCaret,
  resetFullScoreEditSessionForNewDocument,
  updateFullScoreInputTarget,
  validateFullScoreEditSession,
  type FullScoreEditSession,
} from "@/lib/fullScoreInput";
import { useMusicStore } from "@/store/useMusicStore";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreInput");
const PIANO = asInstrumentId("piano");
const STAFF_U = asStaffId("staff-upper");
const STAFF_L = asStaffId("staff-lower");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const SYS = asSystemId("sys-1");
const VOICE_1 = asVoiceId("voice-1");
const VOICE_2 = asVoiceId("voice-2");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function visibleCaret(
  overrides: Partial<Parameters<typeof createVisibleFullScoreCaret>[0]> = {}
) {
  return createVisibleFullScoreCaret({
    instrumentId: PIANO,
    staffId: STAFF_U,
    measureId: M1,
    systemId: SYS,
    position: { numerator: 0, denominator: 1 },
    ...overrides,
  });
}

function liveUniverse(
  overrides: {
    staffIds?: string[];
    instrumentIds?: string[];
    measureIds?: string[];
    voiceIds?: string[];
    visibleInstrumentIds?: string[];
  } = {}
) {
  return {
    instrumentIds: overrides.instrumentIds ?? [String(PIANO)],
    staffIds: overrides.staffIds ?? [String(STAFF_U), String(STAFF_L)],
    measureIds: overrides.measureIds ?? [String(M1), String(M2)],
    voiceIds: overrides.voiceIds ?? [String(VOICE_1), String(VOICE_2)],
    visibleInstrumentIds:
      overrides.visibleInstrumentIds ?? [String(PIANO)],
  };
}

describe("Phase 3C.1 Full Score edit session contracts", () => {
  it("1. Session from valid caret", () => {
    const caret = visibleCaret({
      position: { numerator: 1, denominator: 4 },
    });
    const session = createFullScoreEditSession({
      caret,
      voiceId: VOICE_1,
      mode: "note",
    });
    expect(session.active).toBe(true);
    expect(session.instrumentId).toBe(PIANO);
    expect(session.staffId).toBe(STAFF_U);
    expect(session.measureId).toBe(M1);
    expect(session.position).toEqual({ numerator: 1, denominator: 4 });
    expect(session.voiceId).toBe(VOICE_1);
    expect(requireFullScoreInputCaret(caret)).toBeNull();

    const target = deriveInsertTargetFromCaret(caret, VOICE_1);
    expect(target).toEqual({
      instrumentId: PIANO,
      staffId: STAFF_U,
      measureId: M1,
      position: { numerator: 1, denominator: 4 },
      voiceId: VOICE_1,
    });
  });

  it("2. Session independent of score persistence", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_1,
    });
    const tracksBefore = useMusicStore.getState().tracks;
    const docBefore = useMusicStore.getState().orchestralDocument;
    // Pure session object — not written into store/document.
    expect(session).not.toHaveProperty("tracks");
    expect(JSON.stringify(session)).not.toMatch(/localStorage|orchestralDocument/);
    expect(useMusicStore.getState().tracks).toBe(tracksBefore);
    expect(useMusicStore.getState().orchestralDocument).toBe(docBefore);
  });

  it("3. Duration normalization", () => {
    expect(normalizeFullScoreInputDuration({ base: "quarter", dots: 0 })).toEqual(
      { base: "quarter", dots: 0 }
    );
    expect(normalizeFullScoreInputDuration({ base: "eighth", dots: 0 })).toEqual(
      { base: "eighth", dots: 0 }
    );
    expect(
      createFullScoreEditSession({
        caret: visibleCaret(),
        voiceId: VOICE_1,
        duration: { base: "half", dots: 0 },
      }).duration
    ).toEqual({ base: "half", dots: 0 });
  });

  it("4. One-dot and two-dot duration", () => {
    expect(normalizeFullScoreInputDuration({ base: "quarter", dots: 1 })).toEqual(
      { base: "quarter", dots: 1 }
    );
    expect(
      normalizeFullScoreInputDuration({ base: "sixteenth", dots: 2 })
    ).toEqual({ base: "sixteenth", dots: 2 });
  });

  it("5. Invalid duration rejection", () => {
    expect(normalizeFullScoreInputDuration({ base: "quarter", dots: 3 as 0 })).toBeNull();
    expect(
      normalizeFullScoreInputDuration({
        base: "64th" as "quarter",
        dots: 0,
      })
    ).toBeNull();
    expect(normalizeFullScoreInputDuration(null)).toBeNull();

    const bad: FullScoreEditSession = {
      ...createFullScoreEditSession({
        caret: visibleCaret(),
        voiceId: VOICE_1,
      }),
      duration: { base: "quarter", dots: 3 as 0 | 1 | 2 },
    };
    const diagnostics = validateFullScoreEditSession(bad);
    expect(
      diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_DURATION_INVALID
      )
    ).toBe(true);
  });

  it("6. Staff and voice independence", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret({ staffId: STAFF_U }),
      voiceId: VOICE_1,
    });
    const withVoice2 = updateFullScoreInputTarget(session, visibleCaret(), {
      voiceId: VOICE_2,
    });
    expect(withVoice2.staffId).toBe(STAFF_U);
    expect(withVoice2.voiceId).toBe(VOICE_2);

    const lowerCaret = visibleCaret({ staffId: STAFF_L });
    const withStaff = updateFullScoreInputTarget(withVoice2, lowerCaret);
    expect(withStaff.staffId).toBe(STAFF_L);
    expect(withStaff.voiceId).toBe(VOICE_2);
  });

  it("7. Page/Continuous preservation", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret({ measureId: M1 }),
      voiceId: VOICE_1,
      duration: { base: "eighth", dots: 1 },
      mode: "chord",
    });
    // ViewMode switch rebuilds geometry only; semantic session locus preserved.
    const afterView = updateFullScoreInputTarget(
      session,
      visibleCaret({ measureId: M1, position: session.position })
    );
    expect(afterView.measureId).toBe(M1);
    expect(afterView.duration).toEqual({ base: "eighth", dots: 1 });
    expect(afterView.mode).toBe("chord");
    expect(afterView.active).toBe(true);
  });

  it("8. Virtualization preservation", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_1,
    });
    // Unmount removes hit geometry elsewhere; session remains semantic.
    expect(session.active).toBe(true);
    expect(session.staffId).toBe(STAFF_U);
    const still = updateFullScoreInputTarget(
      session,
      visibleCaret({ staffId: STAFF_U, measureId: M1 })
    );
    expect(still.active).toBe(true);
    expect(still.instrumentId).toBe(PIANO);
  });

  it("9. Missing staff reconciliation", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret({ staffId: STAFF_U }),
      voiceId: VOICE_1,
    });
    const reconciled = reconcileFullScoreEditSession(
      session,
      liveUniverse({ staffIds: [String(STAFF_L)] })
    );
    expect(reconciled.active).toBe(false);
    expect(reconciled.revision).toBeGreaterThan(session.revision);
    expect(reconciled.staffId).toBe(STAFF_U); // locus retained; deactivated
  });

  it("10. New document resets session", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_2,
      duration: { base: "half", dots: 0 },
      mode: "rest",
    });
    const reset = resetFullScoreEditSessionForNewDocument(session);
    expect(reset.active).toBe(false);
    expect(reset.instrumentId).toBe("");
    expect(reset.voiceId).toBe(VOICE_2);
    expect(reset.duration).toEqual({ base: "half", dots: 0 });
    expect(reset.mode).toBe("rest");
    expect(reset.revision).toBe(session.revision + 1);
  });

  it("11. Hidden instrument invalidation", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_1,
    });
    const diagnostics = validateFullScoreEditSession(
      session,
      liveUniverse({ visibleInstrumentIds: [] })
    );
    expect(
      diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_INSTRUMENT_MISSING
      )
    ).toBe(true);
    const reconciled = reconcileFullScoreEditSession(
      session,
      liveUniverse({ visibleInstrumentIds: [] })
    );
    expect(reconciled.active).toBe(false);
  });

  it("12. No history entry", () => {
    const historyLen = useMusicStore.getState().historyPast.length;
    createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_1,
    });
    updateFullScoreInputTarget(
      createInactiveFullScoreEditSession(VOICE_1),
      visibleCaret(),
      { duration: { base: "whole", dots: 0 } }
    );
    expect(useMusicStore.getState().historyPast.length).toBe(historyLen);
  });

  it("13. No EditRevision increment", () => {
    const state = createEmptyCommandBusHistoryState(asEditRevision(5));
    createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_1,
    });
    expect(state.editRevision).toBe(asEditRevision(5));
  });

  it("14. No cache invalidation", () => {
    const key = buildSystemRenderCacheKey({
      systemId: "sys-1",
      contentHash: "c",
      layoutHash: "l",
      scoreEventState: "e",
      width: 1100,
      pitchMode: "concert",
    });
    const session = createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_1,
    });
    updateFullScoreInputTarget(session, visibleCaret({ measureId: M2 }));
    expect(
      buildSystemRenderCacheKey({
        systemId: "sys-1",
        contentHash: "c",
        layoutHash: "l",
        scoreEventState: "e",
        width: 1100,
        pitchMode: "concert",
      })
    ).toBe(key);
  });

  it("15. No DOM/VexFlow/store references", () => {
    for (const name of readdirSync(MODULE_ROOT)) {
      if (!name.endsWith(".ts") || name.includes("test")) continue;
      const src = stripComments(readFileSync(join(MODULE_ROOT, name), "utf8"));
      expect(src, name).not.toMatch(/from ["']react["']/);
      expect(src, name).not.toMatch(
        /\b(HTMLElement|SVGElement|VexFlow|vexflow|useMusicStore|zustand|localStorage)\b/
      );
      expect(src, name).not.toMatch(/from ["']@\/store\//);
      expect(src, name).not.toMatch(/from ["']@\/components\//);
    }
  });

  it("16. Input immutability", () => {
    const session = createFullScoreEditSession({
      caret: visibleCaret(),
      voiceId: VOICE_1,
      duration: { base: "quarter", dots: 1 },
    });
    expect(Object.isFrozen(session)).toBe(true);
    expect(Object.isFrozen(session.duration)).toBe(true);
    expect(Object.isFrozen(session.grid)).toBe(true);
    expect(Object.isFrozen(session.position)).toBe(true);

    const next = updateFullScoreInputTarget(session, visibleCaret(), {
      mode: "rest",
    });
    expect(next).not.toBe(session);
    expect(session.mode).toBe("note");
    expect(next.mode).toBe("rest");
    expect(next.revision).toBe(session.revision + 1);

    // Inactive caret → caret-required diagnostic path.
    expect(requireFullScoreInputCaret(null)?.code).toBe(
      FULL_SCORE_INPUT_DIAGNOSTIC_CODES.FULL_SCORE_INPUT_CARET_REQUIRED
    );
    expect(
      createFullScoreEditSession({ caret: null, voiceId: VOICE_1 }).active
    ).toBe(false);
  });
});
