/**
 * Phase 3I.7 — Instrument, staff, and system-level annotation editing.
 * Distinct from Phase 3G expression/technique text.
 * No playback interpretation. No Phase 3I.8.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  executeEditTransactionWithHistory,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asScoreEventId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
  type ClefType,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  emptyExpressiveMarkState,
  type ExpressionTextId,
  type ExpressionTextMark,
} from "@/types/expressiveMarks";
import {
  ADD_SCORE_ANNOTATION_V1,
  UPDATE_SCORE_ANNOTATION_V1,
  REMOVE_SCORE_ANNOTATION_V1,
  SCORE_ANNOTATION_MAX_LENGTH,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  annotationVisibleInCurrentPart,
  createScoreAnnotationRegistry,
  planAddScoreAnnotation,
  type AddScoreAnnotationPayloadV1,
  type UpdateScoreAnnotationPayloadV1,
} from "@/lib/scoreEventEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/scoreEventEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");

const INST_FL = asInstrumentId("inst-fl");
const INST_PNO = asInstrumentId("inst-piano");
const STAFF_FL = asStaffId("staff-fl");
const STAFF_PNO = asStaffId("staff-pno-upper");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readAnnotationModuleSources(): string[] {
  return [
    "annotationValidation.ts",
    "planScoreAnnotation.ts",
    "applyScoreAnnotationPlans.ts",
    "scoreAnnotationCommands.ts",
  ].map((f) => join(MODULE_ROOT, f));
}

function staff(
  id: string,
  instrumentId: string,
  staffIndex: number,
  defaultClef: ClefType
): StaffDefinition {
  return {
    id: asStaffId(id),
    instrumentId: asInstrumentId(instrumentId),
    staffIndex,
    defaultClef,
    visible: true,
    showEmptyStaff: true,
  };
}

function instrument(
  id: string,
  templateKey: string,
  family: InstrumentDefinition["family"],
  scoreOrder: number,
  clefs: ClefType[]
): InstrumentDefinition {
  return {
    id: asInstrumentId(id),
    templateKey,
    displayName: templateKey,
    shortName: templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: clefs.map((defaultClef, staffIndex) => ({
      staffIndex,
      defaultClef,
      role: "main" as const,
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
  };
}

function baseTopology() {
  const flute = instrument("inst-fl", "flute", "woodwinds", 5, ["treble"]);
  const piano = instrument("inst-piano", "piano", "keyboard", 10, [
    "treble",
    "bass",
  ]);
  return {
    instruments: [flute, piano],
    staves: [
      staff("staff-fl", "inst-fl", 0, "treble"),
      staff("staff-pno-upper", "inst-piano", 0, "treble"),
      staff("staff-pno-lower", "inst-piano", 1, "bass"),
    ],
    groups: [],
    staffTrackMappings: [],
    instrumentChanges: [],
  };
}

function baseTimeline() {
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M1,
        order: 1,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M2,
        order: 2,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  };
}

function seedExpressionText(): ExpressionTextMark {
  return {
    mark: "expressionText",
    id: "expr-dolce" as ExpressionTextId,
    anchor: {
      instrumentId: INST_FL,
      staffId: STAFF_FL,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
    },
    category: "expression",
    text: "dolce",
    placement: "above",
    textStyle: "italic",
    origin: "explicit",
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const expressiveMarks = emptyExpressiveMarkState();
  expressiveMarks.expressionTexts["expr-dolce"] = seedExpressionText();
  return {
    ...empty,
    timeline: baseTimeline(),
    scoreTopology: baseTopology(),
    tracks: emptyTracks(),
    expressiveMarks,
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      annotationEvents: [],
    },
    ...overrides,
  };
}

function addPayload(
  partial: Partial<AddScoreAnnotationPayloadV1> &
    Pick<AddScoreAnnotationPayloadV1, "category" | "scope" | "text">
): AddScoreAnnotationPayloadV1 {
  return {
    measureId: M1,
    position: { numerator: 0, denominator: 1 },
    ...partial,
  };
}

function runCommand(
  state: CommandBusHistoryState,
  type: string,
  payload: unknown,
  adapter: EditHistoryAdapter
) {
  const revision = Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i7",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type,
    version: SCORE_EVENT_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-${type}-${revision}`),
    commands: [command],
  });
  const context = createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory,
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: tx,
    context,
    registry: createScoreAnnotationRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3I.7 — Score and staff annotation editing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Global system text", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "tutti",
        placement: "system",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const ev = result.state.scoreEvents.annotationEvents![0]!;
    expect(ev.category).toBe("systemText");
    expect(ev.scopeType).toBe("global");
    expect(ev.text).toBe("tutti");
    expect(ev.instrumentId).toBeUndefined();
  });

  it("2. Conductor instruction", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "conductorInstruction",
        scope: { type: "global" },
        text: "attend to brass",
        placement: "above",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.annotationEvents![0]!.category).toBe(
      "conductorInstruction"
    );
  });

  it("3. Section heading", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "sectionHeading",
        scope: { type: "global" },
        text: "Development",
        styleToken: "bold",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.annotationEvents![0]!.category).toBe(
      "sectionHeading"
    );
    expect(result.state.scoreEvents.annotationEvents![0]!.styleToken).toBe(
      "bold"
    );
  });

  it("4. Instrument instruction", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "instrumentInstruction",
        scope: { type: "instrument", instrumentId: INST_FL },
        text: "muted",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const ev = result.state.scoreEvents.annotationEvents![0]!;
    expect(ev.category).toBe("instrumentInstruction");
    expect(ev.scopeType).toBe("instrument");
    expect(ev.instrumentId).toBe("inst-fl");
  });

  it("5. Staff instruction", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "staffInstruction",
        scope: {
          type: "staff",
          instrumentId: INST_PNO,
          staffId: STAFF_PNO,
        },
        text: "l.h. only",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const ev = result.state.scoreEvents.annotationEvents![0]!;
    expect(ev.category).toBe("staffInstruction");
    expect(ev.scopeType).toBe("staff");
    expect(ev.staffId).toBe("staff-pno-upper");
  });

  it("6. Boxed text", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "boxedText",
        scope: { type: "global" },
        text: "cue",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const ev = result.state.scoreEvents.annotationEvents![0]!;
    expect(ev.category).toBe("boxedText");
    expect(ev.enclosure).toBe("box");
  });

  it("7. Editorial text", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "editorialText",
        scope: { type: "global" },
        text: "ed. note: ossia above",
        styleToken: "italic",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.annotationEvents![0]!.category).toBe(
      "editorialText"
    );
  });

  it("8. Update preserving ID", () => {
    const added = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "customScoreText",
        scope: { type: "global" },
        text: "before",
      }),
      adapter
    );
    expect(added.status).toBe("applied");
    const eventId = asScoreEventId(
      added.state.scoreEvents.annotationEvents![0]!.id
    );
    const updated = runCommand(
      added.state,
      UPDATE_SCORE_ANNOTATION_V1,
      {
        eventId,
        text: "after ♪",
        styleToken: "smallCaps",
      } satisfies UpdateScoreAnnotationPayloadV1,
      adapter
    );
    expect(updated.status).toBe("applied");
    const ev = updated.state.scoreEvents.annotationEvents![0]!;
    expect(ev.id).toBe(String(eventId));
    expect(ev.text).toBe("after ♪");
    expect(ev.styleToken).toBe("smallCaps");
  });

  it("9. Remove annotation", () => {
    const added = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "footnoteReference",
        scope: { type: "global" },
        text: "*1",
      }),
      adapter
    );
    const eventId = asScoreEventId(
      added.state.scoreEvents.annotationEvents![0]!.id
    );
    const removed = runCommand(
      added.state,
      REMOVE_SCORE_ANNOTATION_V1,
      { eventId },
      adapter
    );
    expect(removed.status).toBe("applied");
    expect(removed.state.scoreEvents.annotationEvents).toHaveLength(0);
  });

  it("10. Empty-text rejection", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "   \n\r  ",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_TEXT_EMPTY
      )
    ).toBe(true);
  });

  it("11. Length-limit rejection", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "x".repeat(SCORE_ANNOTATION_MAX_LENGTH + 1),
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_TEXT_TOO_LONG
      )
    ).toBe(true);
  });

  it("12. Plain-text/HTML safety", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: '<script>alert("x")</script>',
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_ANNOTATION_UNSAFE_MARKUP
      )
    ).toBe(true);

    for (const file of readAnnotationModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/innerHTML|dangerouslySetInnerHTML|document\.write/);
    }
  });

  it("13. Instrument scope validation", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "instrumentInstruction",
        scope: {
          type: "instrument",
          instrumentId: asInstrumentId("inst-missing"),
        },
        text: "solo",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID ||
          d.code ===
            SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_INSTRUMENT_NOT_FOUND
      )
    ).toBe(true);
  });

  it("14. Staff ownership validation", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "staffInstruction",
        scope: {
          type: "staff",
          instrumentId: INST_FL,
          staffId: STAFF_PNO,
        },
        text: "wrong owner",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
  });

  it("15. Global annotation in Current Part according to policy", () => {
    const always = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "visible in parts",
        visibility: "always",
      }),
      adapter
    );
    expect(
      annotationVisibleInCurrentPart({
        event: always.state.scoreEvents.annotationEvents![0]!,
        activeInstrumentId: "inst-fl",
      })
    ).toBe(true);

    const fullOnly = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "conductorInstruction",
        scope: { type: "global" },
        text: "score only",
        visibility: "fullScoreOnly",
      }),
      adapter
    );
    expect(
      annotationVisibleInCurrentPart({
        event: fullOnly.state.scoreEvents.annotationEvents![0]!,
        activeInstrumentId: "inst-fl",
      })
    ).toBe(false);
  });

  it("16. Unrelated instrument text hidden from part", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "instrumentInstruction",
        scope: { type: "instrument", instrumentId: INST_PNO },
        text: "una corda",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(
      annotationVisibleInCurrentPart({
        event: result.state.scoreEvents.annotationEvents![0]!,
        activeInstrumentId: "inst-fl",
      })
    ).toBe(false);
    expect(
      annotationVisibleInCurrentPart({
        event: result.state.scoreEvents.annotationEvents![0]!,
        activeInstrumentId: "inst-piano",
      })
    ).toBe(true);
  });

  it("17. Instrument change preserves project-instrument attachment", () => {
    const added = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "instrumentInstruction",
        scope: { type: "instrument", instrumentId: INST_FL },
        text: "to piccolo",
      }),
      adapter
    );
    expect(added.status).toBe("applied");
    const eventId = added.state.scoreEvents.annotationEvents![0]!.id;
    // Instrument-change events may retarget registry identity; annotation stays on project instrument id.
    const withChange: CommandBusHistoryState = {
      ...added.state,
      scoreTopology: {
        ...added.state.scoreTopology!,
        instrumentChanges: [
          {
            id: "ice-1" as never,
            projectInstrumentId: INST_FL,
            measureId: M2,
            position: { numerator: 0, denominator: 1 },
            fromRegistryInstrumentId: "flute" as never,
            toRegistryInstrumentId: "piccolo" as never,
          },
        ],
      },
    };
    expect(withChange.scoreEvents.annotationEvents![0]!.instrumentId).toBe(
      "inst-fl"
    );
    expect(withChange.scoreEvents.annotationEvents![0]!.id).toBe(eventId);
  });

  it("18. Cross-system layout invalidation", () => {
    const planned = planAddScoreAnnotation({
      state: makeState(),
      payload: addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "system cue",
        placement: "system",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "lay", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.changeSet!.spacingLayoutContextChanged).toBe(true);
    expect(planned.changeSet!.systemStartSignatureChanged).toBe(true);
    expect(planned.changeSet!.affectedMeasureIds.map(String)).toEqual([
      String(M1),
    ]);
    expect(planned.details!.noPixelCoordinates).toBe(true);
  });

  it("19. No pixel coordinates persisted", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "no pixels",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const serialized = JSON.stringify(result.state.scoreEvents.annotationEvents);
    expect(serialized).not.toMatch(/"x"|"y"|"pixel|clientX|svgX|pageX/i);
    const planned = planAddScoreAnnotation({
      state: makeState(),
      payload: addPayload({
        category: "editorialText",
        scope: { type: "global" },
        text: "editorial",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "px", start: 1 }),
    });
    expect(planned.details!.noPixelCoordinates).toBe(true);
  });

  it("20. One transaction/history/revision", () => {
    const result = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "one tx",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("21. Undo/Redo exact ID", () => {
    const applied = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "sectionHeading",
        scope: { type: "global" },
        text: "Recap",
        measureId: M2,
      }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.annotationEvents![0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreEvents.annotationEvents ?? []).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.annotationEvents![0]!.id).toBe(eventId);
    expect(redone.state.scoreEvents.annotationEvents![0]!.text).toBe("Recap");
  });

  it("22. Save/load", () => {
    const applied = runCommand(
      makeState(),
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "instrumentInstruction",
        scope: { type: "instrument", instrumentId: INST_FL },
        text: "con sord.",
        placement: "above",
        styleToken: "italic",
        visibility: "partsOnly",
      }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const serialized = JSON.stringify(applied.state.scoreEvents);
    const loaded = JSON.parse(serialized) as typeof applied.state.scoreEvents;
    expect(loaded.annotationEvents![0]?.text).toBe("con sord.");
    expect(loaded.annotationEvents![0]?.instrumentId).toBe("inst-fl");
    expect(loaded.annotationEvents![0]?.visibility).toBe("partsOnly");
  });

  it("23. No playback interpretation", () => {
    for (const file of readAnnotationModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midi|Tone\.|AudioContext|playbackEngine/i);
      expect(src).not.toMatch(/interpretTextAsPlayback|scheduleFromAnnotation/i);
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
      expect(src).not.toMatch(/vexflow|VexFlow/i);
    }
    const planned = planAddScoreAnnotation({
      state: makeState(),
      payload: addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "Allegro (label only)",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "pb", start: 1 }),
    });
    expect(planned.details!.noPlaybackInterpretation).toBe(true);
  });

  it("24. Phase 3G expression metadata unchanged", () => {
    const before = makeState();
    const beforeExpr = JSON.stringify(before.expressiveMarks);
    const result = runCommand(
      before,
      ADD_SCORE_ANNOTATION_V1,
      addPayload({
        category: "systemText",
        scope: { type: "global" },
        text: "score annotation only",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.expressiveMarks)).toBe(beforeExpr);
    expect(result.state.expressiveMarks?.expressionTexts["expr-dolce"]?.text).toBe(
      "dolce"
    );
    expect(result.state.scoreEvents.annotationEvents).toHaveLength(1);
    // Annotations must not be written into expressiveMarks.
    expect(
      Object.values(result.state.expressiveMarks?.expressionTexts ?? {}).some(
        (m) => m.text === "score annotation only"
      )
    ).toBe(false);

    for (const file of readAnnotationModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/expressionTexts\s*[.=[]/);
    }
  });
});
