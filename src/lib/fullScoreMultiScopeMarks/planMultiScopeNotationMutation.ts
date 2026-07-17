/**
 * Phase 3G.8 — Pure planner for atomic multi-staff / multi-instrument mark ops.
 *
 * Reuses existing versioned mark commands. Never invents new mark types.
 * One invalid group rejects the entire plan (no partial envelopes).
 */

import {
  ADD_ARTICULATION_V1,
  ADD_DYNAMIC_V1,
  FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
  REMOVE_ARTICULATION_V1,
  REMOVE_DYNAMIC_V1,
} from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import {
  ADD_EXPRESSION_TEXT_V1,
  CREATE_HAIRPIN_V1,
  FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
  REMOVE_EXPRESSION_TEXT_V1,
  REMOVE_HAIRPIN_V1,
} from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import {
  ADD_SINGLE_EVENT_TREMOLO_V1,
  CREATE_OTTAVA_SPAN_V1,
  FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
  REMOVE_OTTAVA_SPAN_V1,
  REMOVE_SINGLE_EVENT_TREMOLO_V1,
} from "@/lib/editing/commandBus/fullScorePedalOttavaTremoloCommands";
import {
  createEditCommandEnvelope,
  createEditTransaction,
} from "@/lib/editing/commandBus";
import type { EditTransaction } from "@/lib/editing/commandBus/transaction";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import { asInstrumentId, asNoteId } from "@/types/orchestralScore";
import {
  articulationTargetNoteIds,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import {
  MULTI_SCOPE_MARK_DIAGNOSTIC_CODES,
  multiScopeMarkDiagnostic,
} from "./diagnostics";
import type {
  MultiScopeNotationGroupedScope,
  MultiScopeNotationPlanResult,
  MultiScopeNoteTarget,
  MultiScopeRangeAnchor,
  MultiScopeStaffAnchor,
  PlanMultiScopeNotationMutationInput,
} from "./types";

const AMBIGUOUS_CREATE_OPS = new Set([
  "createTie",
  "createSlur",
  "createTuplet",
  "createArpeggio",
  "createGlissando",
]);

type ScopeWithMarkId = MultiScopeNotationGroupedScope & { markId?: string };

function emptyResult(
  diagnostics: EditCommandDiagnostic[],
  groupedScopes: MultiScopeNotationGroupedScope[] = [],
  rejectedGroupKey?: string
): MultiScopeNotationPlanResult {
  return {
    groupedScopes,
    diagnostics,
    ...(rejectedGroupKey ? { rejectedGroupKey } : {}),
  };
}

function staffExists(
  document: PlanMultiScopeNotationMutationInput["context"]["scoreDocument"],
  staffId: string
): boolean {
  return document.staves.some((s) => String(s.id) === staffId);
}

function measureExists(
  document: PlanMultiScopeNotationMutationInput["context"]["scoreDocument"],
  measureId: string
): boolean {
  return document.timeline.measures.some((m) => String(m.id) === measureId);
}

function scopeKey(instrumentId: string, staffId?: string): string {
  return staffId ? `${instrumentId}::${staffId}` : instrumentId;
}

export function groupNoteTargetsByInstrument(
  noteTargets: readonly MultiScopeNoteTarget[]
): MultiScopeNotationGroupedScope[] {
  const order: string[] = [];
  const byInstrument = new Map<string, MultiScopeNoteTarget[]>();
  for (const target of noteTargets) {
    const key = String(target.instrumentId);
    if (!byInstrument.has(key)) {
      order.push(key);
      byInstrument.set(key, []);
    }
    byInstrument.get(key)!.push(target);
  }
  return order.map((instrumentKey) => {
    const targets = byInstrument.get(instrumentKey)!;
    const noteIds = [
      ...new Set(targets.map((t) => asNoteId(String(t.noteId)))),
    ];
    noteIds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return {
      key: scopeKey(instrumentKey),
      instrumentId: asInstrumentId(instrumentKey),
      noteIds,
    };
  });
}

export function groupStaffAnchorsByScope(
  anchors: readonly MultiScopeStaffAnchor[]
): MultiScopeNotationGroupedScope[] {
  const order: string[] = [];
  const map = new Map<string, MultiScopeStaffAnchor>();
  for (const anchor of anchors) {
    const key = scopeKey(String(anchor.instrumentId), String(anchor.staffId));
    if (!map.has(key)) {
      order.push(key);
      map.set(key, anchor);
    }
  }
  return order.map((key) => {
    const anchor = map.get(key)!;
    return {
      key,
      instrumentId: anchor.instrumentId,
      staffId: anchor.staffId,
      noteIds: [],
      staffAnchor: anchor,
    };
  });
}

export function groupRangeAnchorsByScope(
  ranges: readonly MultiScopeRangeAnchor[]
): MultiScopeNotationGroupedScope[] {
  const order: string[] = [];
  const map = new Map<string, MultiScopeRangeAnchor>();
  for (const range of ranges) {
    const key = scopeKey(String(range.instrumentId), String(range.staffId));
    if (!map.has(key)) {
      order.push(key);
      map.set(key, range);
    }
  }
  return order.map((key) => {
    const range = map.get(key)!;
    return {
      key,
      instrumentId: range.instrumentId,
      staffId: range.staffId,
      noteIds: [],
      rangeAnchor: range,
    };
  });
}

function validateStaffAndMeasure(
  scopes: readonly MultiScopeNotationGroupedScope[],
  document: PlanMultiScopeNotationMutationInput["context"]["scoreDocument"]
): { diagnostics: EditCommandDiagnostic[]; rejectedGroupKey?: string } {
  for (const scope of scopes) {
    if (scope.staffId && !staffExists(document, String(scope.staffId))) {
      return {
        diagnostics: [
          multiScopeMarkDiagnostic(
            MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_MISSING_STAFF,
            "error",
            `Staff ${String(scope.staffId)} does not exist`,
            [scope.key]
          ),
        ],
        rejectedGroupKey: scope.key,
      };
    }
    const measureIds: string[] = [];
    if (scope.staffAnchor) {
      measureIds.push(String(scope.staffAnchor.measureId));
    }
    if (scope.rangeAnchor) {
      measureIds.push(String(scope.rangeAnchor.start.measureId));
      measureIds.push(String(scope.rangeAnchor.end.measureId));
    }
    for (const measureId of measureIds) {
      if (!measureExists(document, measureId)) {
        return {
          diagnostics: [
            multiScopeMarkDiagnostic(
              MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_MISSING_MEASURE,
              "error",
              `Measure ${measureId} does not exist`,
              [scope.key]
            ),
          ],
          rejectedGroupKey: scope.key,
        };
      }
    }
  }
  return { diagnostics: [] };
}

function hasDuplicateArticulation(
  state: PlanMultiScopeNotationMutationInput["state"],
  noteIds: readonly string[],
  kind: string
): boolean {
  const marks = state.expressiveMarks ?? emptyExpressiveMarkState();
  const selected = new Set(noteIds.map(String));
  for (const mark of Object.values(marks.articulations)) {
    if (mark.kind !== kind) continue;
    if (articulationTargetNoteIds(mark.target).some((id) => selected.has(id))) {
      return true;
    }
  }
  return false;
}

function groupSelectedMarks(
  marks: PlanMultiScopeNotationMutationInput["normalizedSelection"]["selectedMarks"],
  family: string
): ScopeWithMarkId[] {
  const filtered = marks.filter((m) => m.family === family);
  const order: string[] = [];
  const map = new Map<
    string,
    { instrumentId: ReturnType<typeof asInstrumentId>; markId: string }
  >();
  for (const mark of filtered) {
    const key = `${mark.family}::${mark.markId}`;
    if (!map.has(key)) {
      order.push(key);
      map.set(key, {
        instrumentId: mark.instrumentId,
        markId: mark.markId,
      });
    }
  }
  return order.map((key) => {
    const entry = map.get(key)!;
    return {
      key,
      instrumentId: entry.instrumentId,
      noteIds: [],
      markId: entry.markId,
    };
  });
}

function removeEnvelopeForFamily(
  family: string,
  markId: string,
  idFactory: PlanMultiScopeNotationMutationInput["context"]["idFactory"]
) {
  switch (family) {
    case "articulation":
      return createEditCommandEnvelope({
        id: idFactory.nextCommandId(),
        type: REMOVE_ARTICULATION_V1,
        version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
        source: "fullScore",
        payload: { articulationId: markId },
      });
    case "dynamic":
      return createEditCommandEnvelope({
        id: idFactory.nextCommandId(),
        type: REMOVE_DYNAMIC_V1,
        version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
        source: "fullScore",
        payload: { dynamicMarkId: markId },
      });
    case "hairpin":
      return createEditCommandEnvelope({
        id: idFactory.nextCommandId(),
        type: REMOVE_HAIRPIN_V1,
        version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
        source: "fullScore",
        payload: { hairpinId: markId },
      });
    case "expressionText":
      return createEditCommandEnvelope({
        id: idFactory.nextCommandId(),
        type: REMOVE_EXPRESSION_TEXT_V1,
        version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
        source: "fullScore",
        payload: { expressionTextId: markId },
      });
    case "ottava":
      return createEditCommandEnvelope({
        id: idFactory.nextCommandId(),
        type: REMOVE_OTTAVA_SPAN_V1,
        version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
        source: "fullScore",
        payload: { ottavaId: markId },
      });
    case "tremolo":
      return createEditCommandEnvelope({
        id: idFactory.nextCommandId(),
        type: REMOVE_SINGLE_EVENT_TREMOLO_V1,
        version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
        source: "fullScore",
        payload: { tremoloId: markId },
      });
    default:
      return null;
  }
}

/**
 * Plan one atomic EditTransaction from a multi-scope mark selection.
 * Pure: no score mutation, no history, no allowlist expansion.
 */
export function planMultiScopeNotationMutation(
  input: PlanMultiScopeNotationMutationInput
): MultiScopeNotationPlanResult {
  const { state, normalizedSelection, operation, context } = input;

  if (context.textOrInspectorFocused) {
    return emptyResult([
      multiScopeMarkDiagnostic(
        MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_TEXT_FOCUS,
        "error",
        "Text focus blocks multi-scope mark commands"
      ),
    ]);
  }

  if (
    context.currentSelectionRevision !== undefined &&
    context.currentSelectionRevision !==
      normalizedSelection.sourceSelectionRevision
  ) {
    return emptyResult([
      multiScopeMarkDiagnostic(
        MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_STALE_SELECTION,
        "error",
        `Selection revision ${normalizedSelection.sourceSelectionRevision} is stale; current is ${context.currentSelectionRevision}`
      ),
    ]);
  }

  if (AMBIGUOUS_CREATE_OPS.has(operation.type)) {
    return emptyResult([
      multiScopeMarkDiagnostic(
        MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_AMBIGUOUS_RELATION,
        "error",
        `Ambiguous multi-instrument ${operation.type} rejected; explicit source/target grouping required`
      ),
    ]);
  }

  let groupedScopes: ScopeWithMarkId[] = [];

  switch (operation.type) {
    case "addArticulation":
    case "removeArticulation":
    case "addTremolo":
      groupedScopes = groupNoteTargetsByInstrument(
        normalizedSelection.noteTargets
      );
      break;
    case "addDynamic":
    case "addExpressionText":
      groupedScopes = groupStaffAnchorsByScope(
        normalizedSelection.staffAnchors
      );
      break;
    case "createHairpin":
    case "createOttava":
      groupedScopes = groupRangeAnchorsByScope(
        normalizedSelection.rangeAnchors
      );
      break;
    case "removeMarks":
      groupedScopes = groupSelectedMarks(
        normalizedSelection.selectedMarks,
        operation.family
      );
      break;
    default:
      return emptyResult([
        multiScopeMarkDiagnostic(
          MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_OPERATION_UNSUPPORTED,
          "error",
          `Unsupported multi-scope mark operation: ${String((operation as { type: string }).type)}`
        ),
      ]);
  }

  if (groupedScopes.length === 0) {
    return emptyResult([
      multiScopeMarkDiagnostic(
        MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_TARGET_EMPTY,
        "error",
        "Multi-scope mark selection produced no instrument/staff groups"
      ),
    ]);
  }

  const staffMeasure = validateStaffAndMeasure(
    groupedScopes,
    context.scoreDocument
  );
  if (staffMeasure.diagnostics.length > 0) {
    return emptyResult(
      staffMeasure.diagnostics,
      groupedScopes,
      staffMeasure.rejectedGroupKey
    );
  }

  if (
    context.requireExplicitMeasurePosition &&
    (operation.type === "addDynamic" ||
      operation.type === "addExpressionText" ||
      operation.type === "createHairpin" ||
      operation.type === "createOttava")
  ) {
    for (const scope of groupedScopes) {
      const positions: Array<{ measureId?: unknown; position?: unknown }> = [];
      if (scope.staffAnchor) positions.push(scope.staffAnchor);
      if (scope.rangeAnchor) {
        positions.push(scope.rangeAnchor.start, scope.rangeAnchor.end);
      }
      for (const p of positions) {
        const pos = p.position as { numerator?: number } | undefined;
        if (!p.measureId || typeof pos?.numerator !== "number") {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_MIXED_METER_UNALIGNED,
                "error",
                "Mixed meter requires explicit measureId + Rational position alignment",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
      }
    }
  }

  if (operation.type === "addArticulation") {
    for (const scope of groupedScopes) {
      if (
        hasDuplicateArticulation(
          state,
          scope.noteIds.map(String),
          operation.kind
        )
      ) {
        return emptyResult(
          [
            multiScopeMarkDiagnostic(
              MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_DUPLICATE,
              "error",
              `Duplicate ${operation.kind} articulation in group ${scope.key}`,
              [scope.key, ...scope.noteIds.map(String)]
            ),
          ],
          groupedScopes,
          scope.key
        );
      }
    }
  }

  const commands: EditTransaction["commands"] = [];
  const idFactory = context.idFactory;

  switch (operation.type) {
    case "addArticulation": {
      for (const scope of groupedScopes) {
        if (scope.noteIds.length === 0) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_GROUP_INVALID,
                "error",
                "Articulation group has no notes",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: ADD_ARTICULATION_V1,
            version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
            source: "fullScore",
            payload: {
              noteIds: [...scope.noteIds],
              instrumentId: scope.instrumentId,
              kind: operation.kind,
              placement: operation.placement,
            },
          })
        );
      }
      break;
    }
    case "removeArticulation": {
      for (const scope of groupedScopes) {
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: REMOVE_ARTICULATION_V1,
            version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
            source: "fullScore",
            payload: {
              noteIds: [...scope.noteIds],
              instrumentId: scope.instrumentId,
              kind: operation.kind,
            },
          })
        );
      }
      break;
    }
    case "addDynamic": {
      for (const scope of groupedScopes) {
        const anchor = scope.staffAnchor;
        if (!anchor) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_ANCHOR_INVALID,
                "error",
                "Dynamic group missing staff anchor",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: ADD_DYNAMIC_V1,
            version: FULL_SCORE_ARTICULATION_DYNAMIC_COMMAND_VERSION,
            source: "fullScore",
            payload: {
              kind: operation.kind,
              placement: operation.placement,
              caret: {
                instrumentId: String(anchor.instrumentId),
                staffId: String(anchor.staffId),
                measureId: String(anchor.measureId),
                position: anchor.position,
              },
            },
          })
        );
      }
      break;
    }
    case "createHairpin": {
      for (const scope of groupedScopes) {
        const range = scope.rangeAnchor;
        if (!range) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_ANCHOR_INVALID,
                "error",
                "Hairpin group missing range anchors",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: CREATE_HAIRPIN_V1,
            version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
            source: "fullScore",
            payload: {
              kind: operation.kind,
              placement: operation.placement,
              start: {
                instrumentId: String(range.instrumentId),
                staffId: String(range.staffId),
                measureId: String(range.start.measureId),
                position: range.start.position,
              },
              end: {
                instrumentId: String(range.instrumentId),
                staffId: String(range.staffId),
                measureId: String(range.end.measureId),
                position: range.end.position,
              },
            },
          })
        );
      }
      break;
    }
    case "addExpressionText": {
      for (const scope of groupedScopes) {
        const anchor = scope.staffAnchor;
        if (!anchor) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_ANCHOR_INVALID,
                "error",
                "Expression text group missing staff anchor",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: ADD_EXPRESSION_TEXT_V1,
            version: FULL_SCORE_HAIRPIN_EXPRESSION_COMMAND_VERSION,
            source: "fullScore",
            payload: {
              text: operation.text,
              category: operation.category,
              placement: operation.placement,
              textStyle: operation.textStyle,
              caret: {
                instrumentId: String(anchor.instrumentId),
                staffId: String(anchor.staffId),
                measureId: String(anchor.measureId),
                position: anchor.position,
              },
            },
          })
        );
      }
      break;
    }
    case "createOttava": {
      for (const scope of groupedScopes) {
        const range = scope.rangeAnchor;
        if (!range) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_ANCHOR_INVALID,
                "error",
                "Ottava group missing range anchors",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: CREATE_OTTAVA_SPAN_V1,
            version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
            source: "fullScore",
            payload: {
              kind: operation.kind,
              placement: operation.placement,
              text: operation.text,
              start: {
                instrumentId: String(range.instrumentId),
                staffId: String(range.staffId),
                measureId: String(range.start.measureId),
                position: range.start.position,
              },
              end: {
                instrumentId: String(range.instrumentId),
                staffId: String(range.staffId),
                measureId: String(range.end.measureId),
                position: range.end.position,
              },
            },
          })
        );
      }
      break;
    }
    case "addTremolo": {
      for (const scope of groupedScopes) {
        if (scope.noteIds.length === 0) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_GROUP_INVALID,
                "error",
                "Tremolo group has no notes",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        const voiceDefinitions =
          context.voiceDefinitionsByInstrument?.[String(scope.instrumentId)] ??
          [];
        commands.push(
          createEditCommandEnvelope({
            id: idFactory.nextCommandId(),
            type: ADD_SINGLE_EVENT_TREMOLO_V1,
            version: FULL_SCORE_PEDAL_OTTAVA_TREMOLO_COMMAND_VERSION,
            source: "fullScore",
            payload: {
              noteIds: scope.noteIds.map(String),
              instrumentId: String(scope.instrumentId),
              voiceDefinitions,
              measureBeats: context.measureBeats ?? 4,
              strokes: operation.strokes,
            },
          })
        );
      }
      break;
    }
    case "removeMarks": {
      for (const scope of groupedScopes) {
        if (!scope.markId) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_GROUP_INVALID,
                "error",
                "Remove-marks group missing markId",
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        const envelope = removeEnvelopeForFamily(
          operation.family,
          scope.markId,
          idFactory
        );
        if (!envelope) {
          return emptyResult(
            [
              multiScopeMarkDiagnostic(
                MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_OPERATION_UNSUPPORTED,
                "error",
                `Cannot batch-remove family ${operation.family}`,
                [scope.key]
              ),
            ],
            groupedScopes,
            scope.key
          );
        }
        commands.push(envelope);
      }
      break;
    }
  }

  if (commands.length === 0) {
    return emptyResult(
      [
        multiScopeMarkDiagnostic(
          MULTI_SCOPE_MARK_DIAGNOSTIC_CODES.MULTI_SCOPE_MARK_TARGET_EMPTY,
          "error",
          "Multi-scope mark plan produced no commands"
        ),
      ],
      groupedScopes
    );
  }

  const transaction = createEditTransaction({
    id: idFactory.nextTransactionId(),
    commands,
    expectedRevision: context.currentRevision,
    label: `multi-scope-mark:${operation.type}`,
  });

  return {
    transaction,
    groupedScopes,
    diagnostics: [],
  };
}

export function listSupportedMultiScopeMarkCommandTypes(): readonly string[] {
  return Object.freeze([
    ADD_ARTICULATION_V1,
    REMOVE_ARTICULATION_V1,
    ADD_DYNAMIC_V1,
    REMOVE_DYNAMIC_V1,
    CREATE_HAIRPIN_V1,
    REMOVE_HAIRPIN_V1,
    ADD_EXPRESSION_TEXT_V1,
    REMOVE_EXPRESSION_TEXT_V1,
    CREATE_OTTAVA_SPAN_V1,
    REMOVE_OTTAVA_SPAN_V1,
    ADD_SINGLE_EVENT_TREMOLO_V1,
    REMOVE_SINGLE_EVENT_TREMOLO_V1,
  ]);
}
