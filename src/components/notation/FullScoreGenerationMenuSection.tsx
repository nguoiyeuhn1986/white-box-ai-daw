"use client";

/**
 * Phase 5.10 — Compact Full Score generation workflow menu.
 * Session start uses generationSessionAdapter — no invented mutation commands.
 */

import {
  listFullScoreGenerationUiCommands,
  resolveFullScoreGenerationCommands,
  type FullScoreGenerationCommandAvailability,
  type GenerationUiActionId,
  cancelActiveGenerationPreview,
  getActiveGenerationSession,
} from "@/lib/fullScoreGeneration";

export type { FullScoreGenerationCommandAvailability };

export function resolveFullScoreGenerationMenuAvailability(input: {
  layoutMode?: "part" | "full" | string;
  scoreEditorFocused?: boolean;
  textOrInspectorFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  hasValidSource?: boolean;
  hasValidDestination?: boolean;
  revisionCurrent?: boolean;
  incompatibleModalOwnsSelection?: boolean;
}): FullScoreGenerationCommandAvailability {
  const session = getActiveGenerationSession();
  return resolveFullScoreGenerationCommands({
    layoutMode: input.layoutMode ?? "full",
    scoreEditorFocused: input.scoreEditorFocused ?? true,
    textOrInspectorFocused: input.textOrInspectorFocused,
    commandPaletteInputFocused: input.commandPaletteInputFocused,
    hasValidSource: input.hasValidSource,
    hasValidDestination: input.hasValidDestination,
    revisionCurrent: input.revisionCurrent,
    incompatibleModalOwnsSelection: input.incompatibleModalOwnsSelection,
    hasActiveSession: Boolean(session),
    hasRepairs: Boolean(session && session.repairs.length > 0),
    hasPreview: Boolean(session?.preview),
    workflowApplyEnabled: Boolean(
      session?.approved && session.preview?.applyEnabled && !session.stale
    ),
  });
}

function runGenerationUiAction(id: GenerationUiActionId): void {
  switch (id) {
    case "cancelPreview":
      cancelActiveGenerationPreview();
      break;
    case "generateProposal":
    case "inspectDiagnostics":
    case "acceptRepair":
    case "rejectRepair":
    case "regenerateRepaired":
    case "approvePlan":
    case "applyApproved":
      // Compact menu exposes generate / cancel / apply; remaining session ops
      // are driven by the generation panel / workflow host via the adapter.
      break;
  }
}

export function FullScoreGenerationMenuSection(props: {
  availability: FullScoreGenerationCommandAvailability;
  onAfterAction?: () => void;
  /** When set, Generate proposal invokes this instead of a silent no-op. */
  onGenerateProposal?: () => void;
  onApplyApproved?: () => void;
}): React.ReactNode {
  const { availability, onAfterAction, onGenerateProposal, onApplyApproved } =
    props;

  if (!availability.anyEnabled && !availability.canInitiateGeneration) {
    return null;
  }

  const compactIds = new Set<GenerationUiActionId>([
    "generateProposal",
    "cancelPreview",
    "applyApproved",
  ]);

  return (
    <>
      <div
        className="px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
        data-full-score-generation-context-menu="true"
        data-score-generation-command-palette="true"
      >
        Generation
      </div>
      {listFullScoreGenerationUiCommands()
        .filter((command) => compactIds.has(command.id))
        .map((command) => {
          const state =
            command.id === "generateProposal"
              ? availability.generateProposal
              : command.id === "cancelPreview"
                ? availability.cancelPreview
                : availability.applyApproved;
          return (
            <button
              key={command.id}
              type="button"
              role="menuitem"
              disabled={!state.enabled}
              title={state.enabled ? state.tooltip : state.disabledReason}
              data-command-name={`full-score-generation-${command.id}`}
              data-command-type={command.commandType ?? ""}
              className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => {
                if (command.id === "generateProposal" && onGenerateProposal) {
                  onGenerateProposal();
                } else if (
                  command.id === "applyApproved" &&
                  onApplyApproved
                ) {
                  onApplyApproved();
                } else {
                  runGenerationUiAction(command.id);
                }
                onAfterAction?.();
              }}
            >
              <span>{command.label}</span>
            </button>
          );
        })}
      <div className="my-1 border-t border-[#2a2a2a]" />
    </>
  );
}
