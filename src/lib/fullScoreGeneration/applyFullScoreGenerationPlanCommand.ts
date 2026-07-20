/**
 * Phase 5.8 — APPLY_FULL_SCORE_GENERATION_PLAN_V1 command handler.
 *
 * One generation command executes compiled child handlers sequentially without
 * nested transactions. Reject restores the original state reference.
 */

import {
  createEditCommandRegistry,
  mergeEditChangeSets,
  normalizeEditChangeSet,
  registerEditCommandHandler,
  resolveEditCommandHandler,
  appliedEditResult,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandEnvelope,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type EditCommandRegistry,
  type EditChangeSet,
  type EditCommandDiagnostic,
} from "@/lib/editing/commandBus";
import { registerFullScoreInsertHandlers } from "@/lib/editing/commandBus/fullScoreInsertCommands";
import { registerFullScoreArticulationDynamicHandlers } from "@/lib/editing/commandBus/fullScoreArticulationDynamicCommands";
import { registerFullScoreHairpinExpressionHandlers } from "@/lib/editing/commandBus/fullScoreHairpinExpressionCommands";
import { registerSectionModeSpanHandlers } from "@/lib/instrumentTopology/sectionModeSpanCommands";
import { EMPTY_EDIT_CHANGE_SET } from "@/lib/editing/commandBus/changeSet";
import { asEditCommandId } from "@/lib/editing/commandBus/ids";
import type { ApplyFullScoreGenerationPlanPayloadV1 } from "./applyTypes";
import {
  FULL_SCORE_GENERATION_GENERATOR_VERSION,
  type AppliedGenerationProvenance,
} from "./applyTypes";
import { compileGenerationApplyCommands } from "./compileGenerationApplyCommands";
import {
  assertSourceImmutabilityPreserved,
  assertUnrelatedNotesPreserved,
  captureSourceImmutabilitySnapshot,
} from "./applyImmutability";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
} from "./diagnostics";
import { preflightGenerationApply } from "./preflightGenerationApply";
import { asGenerationLocalId } from "./identity";

export const APPLY_FULL_SCORE_GENERATION_PLAN_V1 =
  "APPLY_FULL_SCORE_GENERATION_PLAN_V1" as const;
export const FULL_SCORE_GENERATION_APPLY_COMMAND_VERSION = 1 as const;

export const FULL_SCORE_GENERATION_APPLY_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["fullScore", "system", "ai"],
    allowedSurfaces: ["headless", "fullScore", "currentPart"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };

export type ApplyFullScoreGenerationPlanCommandV1 = EditCommandEnvelope<
  typeof APPLY_FULL_SCORE_GENERATION_PLAN_V1,
  ApplyFullScoreGenerationPlanPayloadV1
>;

let childRegistry: EditCommandRegistry<CommandBusHistoryState> | null = null;

function getChildRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  if (childRegistry) return childRegistry;
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerFullScoreInsertHandlers(registry);
  registerFullScoreArticulationDynamicHandlers(registry);
  registerFullScoreHairpinExpressionHandlers(registry);
  registerSectionModeSpanHandlers(registry);
  childRegistry = registry;
  return registry;
}

function toEditDiagnostics(
  commandId: string,
  generationDiags: ReturnType<typeof generationDiagnostic>[]
): EditCommandDiagnostic[] {
  return generationDiags.map((d) => ({
    code: d.code,
    // EditCommandDiagnostic only supports info|warning|error; map Phase 5.9
    // fatal/repairRequired onto error for the command-bus boundary.
    severity:
      d.severity === "warning" || d.severity === "info"
        ? d.severity
        : ("error" as const),
    commandId: asEditCommandId(commandId),
    message: d.message,
    entityIds: [...d.entityIds],
  }));
}

function buildProvenance(
  payload: ApplyFullScoreGenerationPlanPayloadV1,
  noteLocalIds: readonly string[]
): AppliedGenerationProvenance {
  const refs = noteLocalIds.flatMap((localId) => {
    const note = payload.plan.projection.notes.find(
      (n) => String(n.localId) === localId
    );
    return note ? [...note.sourceRefs] : [];
  });
  const seen = new Set<string>();
  const sourceRefs = refs.filter((r) => {
    const key = JSON.stringify(r);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return Object.freeze({
    planId: payload.plan.planId,
    requestId: payload.plan.requestId,
    sourceFingerprint: payload.sourceFingerprint,
    sourceRefs: Object.freeze(sourceRefs),
    generatorVersion: FULL_SCORE_GENERATION_GENERATOR_VERSION,
  });
}

function isMarkCommandType(type: string): boolean {
  return (
    type === "ADD_ARTICULATION_V1" ||
    type === "ADD_DYNAMIC_V1" ||
    type === "CREATE_HAIRPIN_V1" ||
    type === "ADD_EXPRESSION_TEXT_V1" ||
    type === "CREATE_SECTION_MODE_SPAN_V1"
  );
}

export const applyFullScoreGenerationPlanV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  ApplyFullScoreGenerationPlanCommandV1
> = {
  type: APPLY_FULL_SCORE_GENERATION_PLAN_V1,
  version: FULL_SCORE_GENERATION_APPLY_COMMAND_VERSION,
  capabilities: FULL_SCORE_GENERATION_APPLY_HANDLER_CAPABILITIES,

  validate(state, command, context) {
    const payload = command.payload;
    const liveFingerprints: Record<string, string> = {};
    for (const snap of payload.plan.sourceNoteSnapshots) {
      liveFingerprints[String(snap.noteId)] = snap.contentFingerprint;
    }
    const preflight = preflightGenerationApply(payload, {
      currentRevision: Number(context.currentRevision),
      liveSourceFingerprint: payload.sourceFingerprint,
      liveSourceNoteFingerprints: liveFingerprints,
      state,
      editContext: context,
    });
    return toEditDiagnostics(String(command.id), [...preflight.diagnostics]);
  },

  execute(state, command, context) {
    const payload = command.payload;
    const liveFingerprints: Record<string, string> = {};
    for (const snap of payload.plan.sourceNoteSnapshots) {
      liveFingerprints[String(snap.noteId)] = snap.contentFingerprint;
    }

    const preflight = preflightGenerationApply(payload, {
      currentRevision: Number(context.currentRevision),
      liveSourceFingerprint: payload.sourceFingerprint,
      liveSourceNoteFingerprints: liveFingerprints,
      state,
      editContext: context,
    });
    if (!preflight.ok) {
      return rejectedEditResult(
        state,
        toEditDiagnostics(String(command.id), [...preflight.diagnostics])
      );
    }

    const sourceGuard = captureSourceImmutabilitySnapshot(state, payload.plan);

    const compiled = compileGenerationApplyCommands({
      plan: payload.plan,
      idFactory: context.idFactory,
      source: command.source,
    });
    if (!compiled.ok) {
      return rejectedEditResult(
        state,
        toEditDiagnostics(String(command.id), [
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_ID_MINT_FAILED,
            "error",
            "Failed to mint/compile generation apply commands",
            []
          ),
          ...compiled.diagnostics,
        ])
      );
    }

    const registry = getChildRegistry();
    let working: CommandBusHistoryState = state;
    const changeSets: EditChangeSet[] = [];
    const canonicalIdMap: Record<string, string> = {
      ...compiled.canonicalIdMap,
    };
    const markLocalIds = compiled.markCommandLocalIds.map(String);
    let markCursor = 0;
    let sawSectionMode = false;

    const rejectAtomic = (
      childDiags: EditCommandDiagnostic[],
      message: string
    ) =>
      rejectedEditResult(state, [
        {
          code: GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_ATOMIC_ROLLBACK,
          severity: "error",
          commandId: command.id,
          message,
          entityIds: [],
        },
        {
          code: GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_COMMAND_REJECTED,
          severity: "error",
          commandId: command.id,
          message,
          entityIds: childDiags.flatMap((d) => d.entityIds ?? []),
        },
        ...childDiags,
      ]);

    for (const child of compiled.commands) {
      if (
        child.type === "CREATE_SECTION_MODE_SPAN_V1" &&
        working.scoreTopology === undefined
      ) {
        return rejectAtomic(
          [
            {
              code: GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_COMMAND_REJECTED,
              severity: "error",
              commandId: command.id,
              message: "Section-mode apply requires scoreTopology on state",
              entityIds: [child.type],
            },
          ],
          "Child command rejected during generation apply"
        );
      }

      const resolved = resolveEditCommandHandler(
        registry,
        child.type,
        child.version
      );
      if (!resolved.ok || !resolved.handler) {
        return rejectAtomic(
          [
            {
              code: GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_COMMAND_REJECTED,
              severity: "error",
              commandId: command.id,
              message: `Child handler missing: ${child.type}@${child.version}`,
              entityIds: [child.type],
            },
          ],
          "Child command rejected during generation apply"
        );
      }

      const childContext = {
        ...context,
        activeInstrumentId:
          (child.payload as { instrumentId?: typeof context.activeInstrumentId })
            .instrumentId ?? context.activeInstrumentId,
      };

      const vDiags = resolved.handler.validate(working, child, childContext);
      if (vDiags.some((d) => d.severity === "error")) {
        return rejectAtomic(vDiags, `Child validate failed: ${child.type}`);
      }

      const result = resolved.handler.execute(working, child, childContext);
      if (result.status === "rejected") {
        return rejectAtomic(
          [...result.diagnostics],
          `Child execute failed: ${child.type}`
        );
      }
      if (result.status === "applied") {
        working = result.state;
        changeSets.push(result.changeSet);
        if (child.type === "CREATE_SECTION_MODE_SPAN_V1") {
          sawSectionMode = true;
        }
        if (isMarkCommandType(child.type) && markCursor < markLocalIds.length) {
          const localId = markLocalIds[markCursor]!;
          markCursor += 1;
          const markIds = [
            ...result.changeSet.engravingMarkIds,
            ...result.changeSet.relationIds,
          ];
          if (markIds[0]) {
            canonicalIdMap[localId] = String(markIds[0]);
          }
        }
      }
    }

    const createdNoteIds = new Set(
      Object.entries(canonicalIdMap)
        .filter(([k]) =>
          payload.plan.projection.notes.some((n) => String(n.localId) === k)
        )
        .map(([, v]) => v)
    );

    if (
      !assertSourceImmutabilityPreserved(sourceGuard, working, payload.plan)
    ) {
      return rejectedEditResult(state, [
        {
          code: GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_ATOMIC_ROLLBACK,
          severity: "error",
          commandId: command.id,
          message: "Source immutability violated; rolling back apply",
          entityIds: [],
        },
      ]);
    }

    if (!assertUnrelatedNotesPreserved(state, working, createdNoteIds)) {
      return rejectedEditResult(state, [
        {
          code: GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_ATOMIC_ROLLBACK,
          severity: "error",
          commandId: command.id,
          message: "Unrelated destination content mutated; rolling back apply",
          entityIds: [],
        },
      ]);
    }

    const provenance = buildProvenance(
      payload,
      payload.plan.projection.notes.map((n) => String(n.localId))
    );
    if (
      !provenance.planId ||
      !provenance.requestId ||
      !provenance.sourceFingerprint ||
      !provenance.generatorVersion
    ) {
      return rejectedEditResult(state, [
        {
          code: GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_PROVENANCE_INVALID,
          severity: "error",
          commandId: command.id,
          message: "Applied generation provenance is incomplete",
          entityIds: [],
        },
      ]);
    }

    const nextProvenance: Record<string, AppliedGenerationProvenance> = {
      ...(working.appliedGenerationProvenance ?? {}),
    };
    for (const noteId of createdNoteIds) {
      nextProvenance[noteId] = provenance;
    }

    working = {
      ...working,
      appliedGenerationProvenance: Object.freeze(nextProvenance),
    };

    const baseChangeSet =
      changeSets.length === 0
        ? EMPTY_EDIT_CHANGE_SET
        : mergeEditChangeSets(...changeSets);

    const changeSet = mergeEditChangeSets(
      baseChangeSet,
      normalizeEditChangeSet({
        structuralChange: false,
        orchestralSemantics: {
          pitchSpellingOrKeyChanged: false,
          staffLabelsChanged: false,
          partProjectionChanged: true,
          cueProjectionChanged: false,
          condensingEligibilityChanged: false,
          percussionGlyphMappingChanged: false,
          scoreGeometryChanged: true,
          effectiveTranspositionChanged: false,
          instrumentChangeTimelineChanged: false,
          sectionDivisiSpansChanged: sawSectionMode,
        },
      })
    );

    const mapDiag: EditCommandDiagnostic = {
      code: "GENERATION_APPLY_CANONICAL_ID_MAP",
      severity: "info",
      commandId: command.id,
      message: JSON.stringify(
        Object.fromEntries(
          Object.entries(canonicalIdMap).map(([k, v]) => [
            String(asGenerationLocalId(k)),
            v,
          ])
        )
      ),
      entityIds: Object.keys(canonicalIdMap).sort(),
    };

    return appliedEditResult(working, changeSet, [mapDiag]);
  },
};

export function registerFullScoreGenerationApplyHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): { ok: boolean } {
  return registerEditCommandHandler(
    registry,
    applyFullScoreGenerationPlanV1Handler
  );
}
