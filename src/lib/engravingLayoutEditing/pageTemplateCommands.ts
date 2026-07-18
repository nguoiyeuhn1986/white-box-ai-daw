/**
 * Phase 3J.8 — Page template / margin / header-footer command handlers.
 * Headless-safe. No React / Zustand / VexFlow. No PDF export.
 */

import {
  appliedEditResult,
  createEditCommandRegistry,
  registerEditCommandHandler,
  rejectedEditResult,
  type CommandBusHistoryState,
  type EditCommandEnvelope,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type EditCommandRegistry,
  type EditCommandDiagnostic,
} from "@/lib/editing/commandBus";
import {
  ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
  ENGRAVING_COMMAND_VERSION,
  REMOVE_HEADER_FOOTER_TEMPLATE_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  SET_PAGE_MARGINS_V1,
  SET_PAGE_ORIENTATION_V1,
  SET_PAGE_SIZE_V1,
  SET_PAGE_TEMPLATE_V1,
  type AssignPageTemplateToProfilePayloadV1,
  type RemoveHeaderFooterTemplatePayloadV1,
  type SetHeaderFooterTemplatePayloadV1,
  type SetPageMarginsPayloadV1,
  type SetPageOrientationPayloadV1,
  type SetPageSizePayloadV1,
  type SetPageTemplatePayloadV1,
} from "./commands";
import {
  planAssignPageTemplateToProfile,
  planRemoveHeaderFooterTemplate,
  planSetHeaderFooterTemplate,
  planSetPageMargins,
  planSetPageOrientation,
  planSetPageSize,
  planSetPageTemplate,
} from "./planPageTemplateDirectives";
import { applyEngravingDirectiveMutation } from "./applyBreakPlans";
import { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";
import type { EngravingDiagnostic } from "./diagnostics";

export type SetPageTemplateCommandV1 = EditCommandEnvelope<
  typeof SET_PAGE_TEMPLATE_V1,
  SetPageTemplatePayloadV1
>;
export type SetPageSizeCommandV1 = EditCommandEnvelope<
  typeof SET_PAGE_SIZE_V1,
  SetPageSizePayloadV1
>;
export type SetPageOrientationCommandV1 = EditCommandEnvelope<
  typeof SET_PAGE_ORIENTATION_V1,
  SetPageOrientationPayloadV1
>;
export type SetPageMarginsCommandV1 = EditCommandEnvelope<
  typeof SET_PAGE_MARGINS_V1,
  SetPageMarginsPayloadV1
>;
export type SetHeaderFooterTemplateCommandV1 = EditCommandEnvelope<
  typeof SET_HEADER_FOOTER_TEMPLATE_V1,
  SetHeaderFooterTemplatePayloadV1
>;
export type RemoveHeaderFooterTemplateCommandV1 = EditCommandEnvelope<
  typeof REMOVE_HEADER_FOOTER_TEMPLATE_V1,
  RemoveHeaderFooterTemplatePayloadV1
>;
export type AssignPageTemplateToProfileCommandV1 = EditCommandEnvelope<
  typeof ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
  AssignPageTemplateToProfilePayloadV1
>;

const CAPABILITIES: EditCommandHandlerCapabilities = {
  allowedSources: ["currentPart", "fullScore", "system", "import"],
  allowedSurfaces: ["headless", "fullScore", "currentPart"],
  requiresActiveInstrument: false,
  headlessSafe: true,
};

function toCommandDiagnostics(
  commandId: string,
  diagnostics: readonly EngravingDiagnostic[]
): EditCommandDiagnostic[] {
  return diagnostics.map((d) => ({
    code: d.code,
    severity: d.severity,
    commandId: commandId as EditCommandDiagnostic["commandId"],
    message: d.message,
    entityIds: d.entityIds ? [...d.entityIds] : undefined,
  }));
}

function applyPlan(
  state: CommandBusHistoryState,
  commandId: string,
  planned: ReturnType<typeof planSetPageTemplate>
) {
  if (!planned.ok || !planned.details || !planned.changeSet) {
    return rejectedEditResult(
      state,
      toCommandDiagnostics(commandId, planned.diagnostics)
    );
  }
  return appliedEditResult(
    applyEngravingDirectiveMutation(state, {
      directives: planned.details.nextDirectives,
      layoutProfiles: planned.details.layoutProfiles,
      pageTemplates: planned.details.pageTemplates,
    }),
    engravingChangeSetToEditChangeSet(planned.changeSet),
    toCommandDiagnostics(commandId, planned.diagnostics)
  );
}

export const setPageTemplateV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetPageTemplateCommandV1
> = {
  type: SET_PAGE_TEMPLATE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetPageTemplate({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    return applyPlan(
      state,
      String(command.id),
      planSetPageTemplate({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
        idFactory: context.idFactory,
      })
    );
  },
};

export const setPageSizeV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetPageSizeCommandV1
> = {
  type: SET_PAGE_SIZE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetPageSize({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    return applyPlan(
      state,
      String(command.id),
      planSetPageSize({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      })
    );
  },
};

export const setPageOrientationV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetPageOrientationCommandV1
> = {
  type: SET_PAGE_ORIENTATION_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetPageOrientation({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    return applyPlan(
      state,
      String(command.id),
      planSetPageOrientation({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      })
    );
  },
};

export const setPageMarginsV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetPageMarginsCommandV1
> = {
  type: SET_PAGE_MARGINS_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetPageMargins({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    return applyPlan(
      state,
      String(command.id),
      planSetPageMargins({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      })
    );
  },
};

export const setHeaderFooterTemplateV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  SetHeaderFooterTemplateCommandV1
> = {
  type: SET_HEADER_FOOTER_TEMPLATE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planSetHeaderFooterTemplate({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    return applyPlan(
      state,
      String(command.id),
      planSetHeaderFooterTemplate({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
        idFactory: context.idFactory,
      })
    );
  },
};

export const removeHeaderFooterTemplateV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  RemoveHeaderFooterTemplateCommandV1
> = {
  type: REMOVE_HEADER_FOOTER_TEMPLATE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planRemoveHeaderFooterTemplate({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    return applyPlan(
      state,
      String(command.id),
      planRemoveHeaderFooterTemplate({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      })
    );
  },
};

export const assignPageTemplateToProfileV1Handler: EditCommandHandler<
  CommandBusHistoryState,
  AssignPageTemplateToProfileCommandV1
> = {
  type: ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
  version: ENGRAVING_COMMAND_VERSION,
  capabilities: CAPABILITIES,
  validate(state, command, context) {
    return toCommandDiagnostics(
      String(command.id),
      planAssignPageTemplateToProfile({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
      }).diagnostics
    );
  },
  execute(state, command, context) {
    return applyPlan(
      state,
      String(command.id),
      planAssignPageTemplateToProfile({
        state,
        payload: command.payload,
        expectedRevision: Number(command.expectedRevision),
        currentRevision: Number(context.currentRevision),
        idFactory: context.idFactory,
      })
    );
  },
};

export function registerPageTemplateDirectiveHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerEditCommandHandler(registry, setPageTemplateV1Handler);
  registerEditCommandHandler(registry, setPageSizeV1Handler);
  registerEditCommandHandler(registry, setPageOrientationV1Handler);
  registerEditCommandHandler(registry, setPageMarginsV1Handler);
  registerEditCommandHandler(registry, setHeaderFooterTemplateV1Handler);
  registerEditCommandHandler(registry, removeHeaderFooterTemplateV1Handler);
  registerEditCommandHandler(registry, assignPageTemplateToProfileV1Handler);
}

export function createPageTemplateDirectiveRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerPageTemplateDirectiveHandlers(registry);
  return registry;
}
