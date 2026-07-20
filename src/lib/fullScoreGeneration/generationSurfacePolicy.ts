/**
 * Phase 5.10 — Enable/disable Full Score generation workflow commands.
 * Current Part (layoutMode !== "full") never initiates generation by default.
 */

export type FullScoreGenerationCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreGenerationCommandAvailability = {
  generateProposal: FullScoreGenerationCommandState;
  inspectDiagnostics: FullScoreGenerationCommandState;
  acceptRepair: FullScoreGenerationCommandState;
  rejectRepair: FullScoreGenerationCommandState;
  regenerateRepaired: FullScoreGenerationCommandState;
  approvePlan: FullScoreGenerationCommandState;
  cancelPreview: FullScoreGenerationCommandState;
  applyApproved: FullScoreGenerationCommandState;
  anyEnabled: boolean;
  /** True when Generate proposal may start a new workflow session. */
  canInitiateGeneration: boolean;
  /** True when Apply is enabled (approved workflow + apply flag). */
  canApply: boolean;
  shortcutsEnabled: boolean;
};

function disabled(
  tooltip: string,
  reason: string
): FullScoreGenerationCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreGenerationCommandState {
  return { enabled: true, tooltip };
}

function allDisabled(
  reason: string,
  tips: Record<string, string>
): FullScoreGenerationCommandAvailability {
  return {
    generateProposal: disabled(tips.generateProposal, reason),
    inspectDiagnostics: disabled(tips.inspectDiagnostics, reason),
    acceptRepair: disabled(tips.acceptRepair, reason),
    rejectRepair: disabled(tips.rejectRepair, reason),
    regenerateRepaired: disabled(tips.regenerateRepaired, reason),
    approvePlan: disabled(tips.approvePlan, reason),
    cancelPreview: disabled(tips.cancelPreview, reason),
    applyApproved: disabled(tips.applyApproved, reason),
    anyEnabled: false,
    canInitiateGeneration: false,
    canApply: false,
    shortcutsEnabled: false,
  };
}

export function resolveFullScoreGenerationCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  hasValidSource?: boolean;
  hasValidDestination?: boolean;
  revisionCurrent?: boolean;
  incompatibleModalOwnsSelection?: boolean;
  /** Separate flag: workflow session is approved and preview applyEnabled. */
  workflowApplyEnabled?: boolean;
  hasActiveSession?: boolean;
  hasRepairs?: boolean;
  hasPreview?: boolean;
}): FullScoreGenerationCommandAvailability {
  const tips = {
    generateProposal: "Generate proposal",
    inspectDiagnostics: "Inspect diagnostics",
    acceptRepair: "Accept repair",
    rejectRepair: "Reject repair",
    regenerateRepaired: "Regenerate repaired plan",
    approvePlan: "Approve plan",
    cancelPreview: "Cancel preview",
    applyApproved: "Apply approved plan",
  };

  if (input.layoutMode !== "full") {
    return allDisabled("Full Score generation only", tips);
  }

  if (input.textOrInspectorFocused || input.commandPaletteInputFocused) {
    return allDisabled("Editor text field focused", tips);
  }

  if (input.incompatibleModalOwnsSelection) {
    return allDisabled("Incompatible modal owns selection", tips);
  }

  const sourceOk = input.hasValidSource !== false;
  const destOk = input.hasValidDestination !== false;
  const revisionOk = input.revisionCurrent !== false;
  const canInitiate = sourceOk && destOk && revisionOk;

  const generateProposal = canInitiate
    ? enabled(tips.generateProposal)
    : disabled(
        tips.generateProposal,
        !sourceOk
          ? "Select a valid generation source"
          : !destOk
            ? "Select a valid generation destination"
            : "Document revision is stale"
      );

  const hasSession = Boolean(input.hasActiveSession);
  const inspectDiagnostics = hasSession
    ? enabled(tips.inspectDiagnostics)
    : disabled(tips.inspectDiagnostics, "No active generation session");

  const hasRepairs = Boolean(input.hasRepairs);
  const acceptRepair = hasRepairs
    ? enabled(tips.acceptRepair)
    : disabled(tips.acceptRepair, "No repair proposals");
  const rejectRepair = hasRepairs
    ? enabled(tips.rejectRepair)
    : disabled(tips.rejectRepair, "No repair proposals");
  const regenerateRepaired = hasRepairs
    ? enabled(tips.regenerateRepaired)
    : disabled(tips.regenerateRepaired, "No repair proposals");

  const hasPreview = Boolean(input.hasPreview);
  const approvePlan = hasPreview
    ? enabled(tips.approvePlan)
    : disabled(tips.approvePlan, "No generation preview");
  const cancelPreview = hasPreview || hasSession
    ? enabled(tips.cancelPreview)
    : disabled(tips.cancelPreview, "No generation preview");

  const canApply = Boolean(input.workflowApplyEnabled);
  const applyApproved = canApply
    ? enabled(tips.applyApproved)
    : disabled(tips.applyApproved, "Approve a valid generation plan first");

  const anyEnabled =
    generateProposal.enabled ||
    inspectDiagnostics.enabled ||
    acceptRepair.enabled ||
    rejectRepair.enabled ||
    regenerateRepaired.enabled ||
    approvePlan.enabled ||
    cancelPreview.enabled ||
    applyApproved.enabled;

  return {
    generateProposal,
    inspectDiagnostics,
    acceptRepair,
    rejectRepair,
    regenerateRepaired,
    approvePlan,
    cancelPreview,
    applyApproved,
    anyEnabled,
    canInitiateGeneration: generateProposal.enabled,
    canApply,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}
