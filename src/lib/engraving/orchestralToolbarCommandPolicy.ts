/**
 * Explicit enable/disable policy for Score Editor toolbars when the
 * orchestral Full Score renderer is active (read-only surface).
 *
 * Every control must be either fully wired or clearly disabled — never
 * silently inert while looking interactive.
 */

export type OrchestralCommandAvailability = "enabled" | "disabled";

export type OrchestralToolbarCommandName =
  | "key"
  | "tempo"
  | "meter"
  | "clef"
  | "rehearsal"
  | "noteEntry"
  | "durationPalette"
  | "articulations"
  | "dynamics"
  | "tuplets"
  | "editCommands"
  | "pageContinuous"
  | "pitchMode"
  | "transposedPitch"
  | "zoom"
  | "navigation";

export type OrchestralToolbarCommandPolicy = Record<
  OrchestralToolbarCommandName,
  OrchestralCommandAvailability
>;

export type OrchestralRenderSource = "live-score" | "fixture-override" | "legacy";

export type OrchestralToolbarCommandPolicyInput = {
  /** True when Full Score + orchestral renderer path is active (not Current Part). */
  orchestralFullScoreActive: boolean;
  /** What the canvas is actually drawing from. */
  renderSource: OrchestralRenderSource;
};

export type OrchestralToolbarCommandPolicyResult = {
  policy: OrchestralToolbarCommandPolicy;
  reasons: Partial<Record<OrchestralToolbarCommandName, string>>;
  renderSource: OrchestralRenderSource;
};

export const FIXTURE_OVERRIDE_DISABLED_REASON =
  "Disabled while fixture override is active";

export const READONLY_FULL_SCORE_REASON =
  "Not supported in read-only Full Score";

export const AVAILABLE_IN_CURRENT_PART_REASON =
  "Available in Current Part / editing mode";

export const TRANSPOSED_FULL_SCORE_UNSUPPORTED_REASON =
  "Transposed Full Score is not supported yet";

const ALL_ENABLED: OrchestralToolbarCommandPolicy = {
  key: "enabled",
  tempo: "enabled",
  meter: "enabled",
  clef: "enabled",
  rehearsal: "enabled",
  noteEntry: "enabled",
  durationPalette: "enabled",
  articulations: "enabled",
  dynamics: "enabled",
  tuplets: "enabled",
  editCommands: "enabled",
  pageContinuous: "enabled",
  pitchMode: "enabled",
  transposedPitch: "enabled",
  zoom: "enabled",
  navigation: "enabled",
};

/**
 * Resolves which toolbar commands may mutate / act in the current surface.
 *
 * - Legacy / Current Part: everything enabled (existing editor behavior).
 * - Live orchestral Full Score: score-level key/tempo/meter wired to canonical
 *   score events + render invalidation; note/edit palettes disabled.
 * - Fixture override: score-level controls disabled so UI cannot diverge from
 *   the fixed fixture snapshot; edit palettes also disabled.
 */
export function resolveOrchestralToolbarCommandPolicy(
  input: OrchestralToolbarCommandPolicyInput
): OrchestralToolbarCommandPolicyResult {
  if (!input.orchestralFullScoreActive || input.renderSource === "legacy") {
    return {
      policy: { ...ALL_ENABLED },
      reasons: {},
      renderSource: input.renderSource,
    };
  }

  const reasons: Partial<Record<OrchestralToolbarCommandName, string>> = {};
  const policy: OrchestralToolbarCommandPolicy = {
    ...ALL_ENABLED,
    pageContinuous: "enabled",
    pitchMode: "enabled",
    // Concert remains available; Transposed must not drop into legacy silently.
    transposedPitch: "disabled",
    zoom: "enabled",
    navigation: "enabled",
  };
  reasons.transposedPitch = TRANSPOSED_FULL_SCORE_UNSUPPORTED_REASON;

  const fixture = input.renderSource === "fixture-override";
  const scoreLevelReason = fixture
    ? FIXTURE_OVERRIDE_DISABLED_REASON
    : undefined;

  if (fixture) {
    policy.key = "disabled";
    policy.tempo = "disabled";
    policy.meter = "disabled";
    reasons.key = scoreLevelReason;
    reasons.tempo = scoreLevelReason;
    reasons.meter = scoreLevelReason;
  } else {
    // Live score: key / tempo / meter update score events → revision → redraw.
    policy.key = "enabled";
    policy.tempo = "enabled";
    policy.meter = "enabled";
  }

  // Mid-score clef/rehearsal entry is not a supported Full Score read-only workflow.
  policy.clef = "disabled";
  policy.rehearsal = "disabled";
  reasons.clef = fixture ? FIXTURE_OVERRIDE_DISABLED_REASON : READONLY_FULL_SCORE_REASON;
  reasons.rehearsal = fixture
    ? FIXTURE_OVERRIDE_DISABLED_REASON
    : READONLY_FULL_SCORE_REASON;

  const editReason = fixture
    ? FIXTURE_OVERRIDE_DISABLED_REASON
    : AVAILABLE_IN_CURRENT_PART_REASON;

  policy.noteEntry = "disabled";
  policy.durationPalette = "disabled";
  policy.articulations = "disabled";
  policy.dynamics = "disabled";
  policy.tuplets = "disabled";
  policy.editCommands = "disabled";
  reasons.noteEntry = editReason;
  reasons.durationPalette = editReason;
  reasons.articulations = editReason;
  reasons.dynamics = editReason;
  reasons.tuplets = editReason;
  reasons.editCommands = editReason;

  return { policy, reasons, renderSource: input.renderSource };
}

export function isCommandEnabled(
  policy: OrchestralToolbarCommandPolicy,
  name: OrchestralToolbarCommandName
): boolean {
  return policy[name] === "enabled";
}
