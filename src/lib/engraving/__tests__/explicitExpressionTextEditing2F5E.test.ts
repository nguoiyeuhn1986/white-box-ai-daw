/**
 * Phase 2F.5E — Expression and technique text editing gate.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asProjectId,
  asStaffId,
} from "@/types/orchestralScore";
import {
  EXPRESSION_TEXT_MAX_LENGTH,
  defaultExpressionTextPlacement,
  defaultExpressionTextStyle,
  emptyExpressiveMarkState,
  type ExpressionTextMark,
} from "@/types/expressiveMarks";
import {
  addExpressionText,
  updateExpressionText,
  removeExpressionText,
  setExpressionTextPlacement,
  setExpressionTextStyle,
  sanitizeExpressionPlainText,
} from "@/lib/notation/expressive/expressionTextCommands";
import { resolveExpressionTextCommands } from "@/lib/notation/expressive/expressionTextCommandPolicy";
import {
  prepareExpressionTextsFromState,
  resolveExpressionTextSide,
  resolveExpressionTextRenderStyle,
} from "@/lib/notation/expressive/expressionTextRender";
import { preparePartMeasureVoices } from "@/lib/notation/voices/preparePartMeasureVoices";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { useMusicStore } from "@/store/useMusicStore";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { buildSystemEngravingMetaMaps } from "@/lib/engraving/systemEngravingMeta";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";

const PIANO = asInstrumentId("piano");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");

function seedPianoDocument() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("2f5e-expression-text"),
    title: "2F.5E",
  });
  return migrated.project.orchestralDocument!;
}

function pianoCatalog() {
  return buildDefaultVoicesForPartLayout({
    instrumentId: PIANO,
    staves: [
      { staffId: UPPER, role: "upper" },
      { staffId: LOWER, role: "lower" },
    ],
  });
}

function caretFor(
  document: ReturnType<typeof seedPianoDocument>,
  staffId: string,
  measureIndex: number,
  beatInMeasure: number
) {
  return {
    instrumentId: "piano",
    staffId,
    measureIndex,
    beatInMeasure,
  };
}

function firstText(state: {
  expressionTexts: Record<string, ExpressionTextMark>;
}): ExpressionTextMark {
  return Object.values(state.expressionTexts)[0]!;
}

describe("Phase 2F.5E — expression and technique text", () => {
  beforeEach(() => {
    useMusicStore.setState({
      tracks: emptyTracks(),
      selectedNoteIds: [],
      selectedDynamicMarkId: null,
      selectedHairpinId: null,
      selectedExpressionTextId: null,
      hairpinRangeStart: null,
      historyPast: [],
      historyFuture: [],
      orchestralDocument: null,
      activeInstrument: "piano",
      activeTrack: "strings",
      timeSignature: "4/4",
      inputCaret: {
        measure: 0,
        beatInMeasure: 0,
        clef: "treble",
        pitch: "B4",
        voice: 1,
      },
    });
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
  });

  it("1. add expression text", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = addExpressionText({
      category: "expression",
      text: "dolce",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstText(result.expressiveMarks);
    expect(mark.category).toBe("expression");
    expect(mark.text).toBe("dolce");
    expect(mark.origin).toBe("explicit");
  });

  it("2. add technique text", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = addExpressionText({
      category: "technique",
      text: "pizz.",
      caret: caretFor(document, upper, 0, 1),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    const mark = firstText(result.expressiveMarks);
    expect(mark.category).toBe("technique");
    expect(mark.text).toBe("pizz.");
  });

  it("3. edit text while preserving ID", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = addExpressionText({
      category: "expression",
      text: "espressivo",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const id = String(firstText(created.expressiveMarks).id);
    const updated = updateExpressionText({
      expressionTextId: id,
      text: "cantabile",
      expressiveMarks: created.expressiveMarks,
    });
    expect(updated.changed).toBe(true);
    const mark = firstText(updated.expressiveMarks);
    expect(String(mark.id)).toBe(id);
    expect(mark.text).toBe("cantabile");
  });

  it("4. remove text", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = addExpressionText({
      category: "expression",
      text: "con moto",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const removed = removeExpressionText({
      expressionTextId: String(firstText(created.expressiveMarks).id),
      expressiveMarks: created.expressiveMarks,
    });
    expect(removed.changed).toBe(true);
    expect(Object.keys(removed.expressiveMarks.expressionTexts)).toHaveLength(0);
  });

  it("5. default category styles", () => {
    expect(defaultExpressionTextPlacement("expression")).toBe("below");
    expect(defaultExpressionTextStyle("expression")).toBe("italic");
    expect(defaultExpressionTextPlacement("technique")).toBe("above");
    expect(defaultExpressionTextStyle("technique")).toBe("roman");
    expect(resolveExpressionTextSide("auto", "expression")).toBe("below");
    expect(resolveExpressionTextSide("auto", "technique")).toBe("above");
    expect(resolveExpressionTextRenderStyle("italic", "technique")).toBe(
      "italic"
    );

    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const expression = addExpressionText({
      category: "expression",
      text: "poco a poco",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(firstText(expression.expressiveMarks).placement).toBe("below");
    expect(firstText(expression.expressiveMarks).textStyle).toBe("italic");

    const technique = addExpressionText({
      category: "technique",
      text: "arco",
      caret: caretFor(document, upper, 0, 2),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(firstText(technique.expressiveMarks).placement).toBe("above");
    expect(firstText(technique.expressiveMarks).textStyle).toBe("roman");
  });

  it("6. placement Auto / Above / Below", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = addExpressionText({
      category: "expression",
      text: "dolce",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const id = String(firstText(created.expressiveMarks).id);
    expect(
      setExpressionTextPlacement({
        expressionTextId: id,
        placement: "above",
        expressiveMarks: created.expressiveMarks,
      }).expressiveMarks.expressionTexts[id]!.placement
    ).toBe("above");
    expect(
      setExpressionTextPlacement({
        expressionTextId: id,
        placement: "below",
        expressiveMarks: created.expressiveMarks,
      }).expressiveMarks.expressionTexts[id]!.placement
    ).toBe("below");
    expect(
      setExpressionTextPlacement({
        expressionTextId: id,
        placement: "auto",
        expressiveMarks: created.expressiveMarks,
      }).expressiveMarks.expressionTexts[id]!.placement
    ).toBe("auto");
  });

  it("7. style Italic / Roman / Bold", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = addExpressionText({
      category: "technique",
      text: "sul pont.",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const id = String(firstText(created.expressiveMarks).id);
    for (const style of ["italic", "roman", "bold"] as const) {
      const result = setExpressionTextStyle({
        expressionTextId: id,
        textStyle: style,
        expressiveMarks: created.expressiveMarks,
      });
      expect(result.expressiveMarks.expressionTexts[id]!.textStyle).toBe(style);
    }
  });

  it("8. empty text rejection", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = addExpressionText({
      category: "expression",
      text: "   ",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "EXPRESSION_TEXT_EMPTY")
    ).toBe(true);
  });

  it("9. HTML/markup handling", () => {
    expect(
      sanitizeExpressionPlainText("<b>dolce</b>").diagnostics[0]?.code
    ).toBe("EXPRESSION_TEXT_MARKUP_REJECTED");
    expect(sanitizeExpressionPlainText("dolce &amp;").diagnostics[0]?.code).toBe(
      "EXPRESSION_TEXT_MARKUP_REJECTED"
    );
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = addExpressionText({
      category: "expression",
      text: "<script>x</script>",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "EXPRESSION_TEXT_MARKUP_REJECTED")
    ).toBe(true);
  });

  it("10. anchor without note onset", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const result = addExpressionText({
      category: "expression",
      text: "dolce",
      caret: caretFor(document, upper, 0, 1.5),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(true);
    expect(
      rationalToBeatInMeasure(firstText(result.expressiveMarks).anchor.position)
    ).toBeCloseTo(1.5, 5);
  });

  it("11. Piano upper/lower staff distinction", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const lower = String(document.staves.find((s) => s.staffIndex === 1)!.id);
    const a = addExpressionText({
      category: "expression",
      text: "dolce",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const b = addExpressionText({
      category: "expression",
      text: "dolce",
      caret: caretFor(document, lower, 0, 0),
      expressiveMarks: a.expressiveMarks,
      document,
    });
    expect(Object.keys(b.expressiveMarks.expressionTexts)).toHaveLength(2);
    const staffIds = Object.values(b.expressiveMarks.expressionTexts).map((m) =>
      String(m.anchor.staffId)
    );
    expect(new Set(staffIds).size).toBe(2);
  });

  it("12. long text fails safely", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const long = "a".repeat(EXPRESSION_TEXT_MAX_LENGTH + 5);
    const result = addExpressionText({
      category: "expression",
      text: long,
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    expect(result.changed).toBe(false);
    expect(
      result.diagnostics.some((d) => d.code === "EXPRESSION_TEXT_TOO_LONG")
    ).toBe(true);

    const prepared = prepareExpressionTextsFromState({
      ...emptyExpressiveMarkState(),
      expressionTexts: {
        long: {
          mark: "expressionText",
          id: "long" as never,
          category: "expression",
          text: long,
          placement: "auto",
          textStyle: "italic",
          origin: "explicit",
          anchor: {
            instrumentId: PIANO,
            staffId: UPPER,
            measureId: document.timeline.measures[0]!.id,
            position: { numerator: 0, denominator: 1 },
          },
        },
      },
    });
    expect(prepared.prepared[0]!.text.length).toBeLessThanOrEqual(
      EXPRESSION_TEXT_MAX_LENGTH
    );
    expect(
      prepared.diagnostics.some((d) => d.code === "EXPRESSION_TEXT_TOO_LONG")
    ).toBe(true);
  });

  it("13. Full Score renders read-only", () => {
    setScoreLayoutMode("full");
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const blocked = resolveExpressionTextCommands({
      layoutMode: "full",
      caret: caretFor(document, upper, 0, 0),
      scoreEditorFocused: true,
      orchestralDocument: document,
    });
    expect(blocked.anyEnabled).toBe(false);

    useMusicStore.setState({
      orchestralDocument: document,
      inputCaret: {
        measure: 0,
        beatInMeasure: 0,
        clef: "treble",
        pitch: "B4",
        voice: 1,
        staffId: upper as never,
        staffIndex: 0,
        instrumentId: "piano",
      },
      activeInstrument: "piano",
    });
    useMusicStore.getState().addExpressionText("expression", "dolce");
    expect(
      Object.keys(
        useMusicStore.getState().orchestralDocument?.expressiveMarks
          ?.expressionTexts ?? {}
      )
    ).toHaveLength(0);

    const prepared = prepareExpressionTextsFromState(
      addExpressionText({
        category: "expression",
        text: "dolce",
        caret: caretFor(document, upper, 0, 0),
        expressiveMarks: emptyExpressiveMarkState(),
        document,
      }).expressiveMarks,
      {
        measureOrderById: new Map(
          document.timeline.measures.map((m) => [String(m.id), m.order])
        ),
      }
    );
    expect(prepared.prepared).toHaveLength(1);
  });

  it("14. no playback or MIDI changes", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    const created = addExpressionText({
      category: "technique",
      text: "pizz.",
      caret: caretFor(document, upper, 0, 0),
      expressiveMarks: emptyExpressiveMarkState(),
      document,
    });
    const serialized = JSON.stringify(created.expressiveMarks);
    expect(serialized).not.toMatch(
      /midi|playback|automation|sampler|soundfont|cc11/i
    );
    const meta = buildSystemEngravingMetaMaps({
      ...document,
      expressiveMarks: created.expressiveMarks,
    });
    expect(meta.expressionTextStamps.length).toBe(1);

    const layout = resolveLegacyPartStaffLayout({
      activeInstrument: "piano",
      orchestralDocument: document,
    });
    const plan = preparePartMeasureVoices({
      notes: [],
      instrumentId: "piano",
      measureBeats: 4,
      partStaffLayout: layout,
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: pianoCatalog().voices,
      expressiveMarks: created.expressiveMarks,
      document,
    });
    expect(plan.expressionTexts).toHaveLength(1);
  });

  it("15. Undo/Redo restores exact text and ID", () => {
    const document = seedPianoDocument();
    const upper = String(document.staves.find((s) => s.staffIndex === 0)!.id);
    useMusicStore.setState({
      orchestralDocument: document,
      inputCaret: {
        measure: 0,
        beatInMeasure: 0,
        clef: "treble",
        pitch: "B4",
        voice: 1,
        staffId: upper as never,
        staffIndex: 0,
        instrumentId: "piano",
      },
      activeInstrument: "piano",
      historyPast: [],
      historyFuture: [],
    });
    useMusicStore.getState().addExpressionText("expression", "dolce");
    const after = firstText(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    const snapshot = { id: String(after.id), text: after.text };
    useMusicStore.getState().setSelectedExpressionTextId(snapshot.id);
    useMusicStore.getState().updateExpressionText("espressivo");
    expect(
      firstText(
        useMusicStore.getState().orchestralDocument!.expressiveMarks!
      ).text
    ).toBe("espressivo");
    expect(
      String(
        firstText(
          useMusicStore.getState().orchestralDocument!.expressiveMarks!
        ).id
      )
    ).toBe(snapshot.id);

    useMusicStore.getState().undoNotation();
    const undone = firstText(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    expect(String(undone.id)).toBe(snapshot.id);
    expect(undone.text).toBe("dolce");

    useMusicStore.getState().redoNotation();
    const redone = firstText(
      useMusicStore.getState().orchestralDocument!.expressiveMarks!
    );
    expect(String(redone.id)).toBe(snapshot.id);
    expect(redone.text).toBe("espressivo");
  });
});
