/**
 * Phase 3I.9 — Full Score score-event command enable/disable.
 * Current Part mutations stay disabled (capability surfaces exclude currentPart).
 */

export type FullScoreScoreEventCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
  requiresContentPolicy?: boolean;
};

export type FullScoreScoreEventCommandAvailability = {
  setTimeSignature: FullScoreScoreEventCommandState;
  setKeySignature: FullScoreScoreEventCommandState;
  setTempoMark: FullScoreScoreEventCommandState;
  addClefChange: FullScoreScoreEventCommandState;
  addRehearsalMark: FullScoreScoreEventCommandState;
  setBarNumberPolicy: FullScoreScoreEventCommandState;
  addNavigationMark: FullScoreScoreEventCommandState;
  addScoreAnnotation: FullScoreScoreEventCommandState;
  setStaffMeterContext: FullScoreScoreEventCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  activeMeasureId: string | null;
  activeStaffId: string | null;
};

function disabled(
  tooltip: string,
  reason: string,
  extra?: Partial<FullScoreScoreEventCommandState>
): FullScoreScoreEventCommandState {
  return { enabled: false, tooltip, disabledReason: reason, ...extra };
}

function enabled(
  tooltip: string,
  extra?: Partial<FullScoreScoreEventCommandState>
): FullScoreScoreEventCommandState {
  return { enabled: true, tooltip, ...extra };
}

export function resolveFullScoreScoreEventCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  annotationTextFieldFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  activeMeasureId?: string | null;
  activeStaffId?: string | null;
  /** Meter change may require explicit reflow content policy. */
  meterChangeMayRequireReflow?: boolean;
}): FullScoreScoreEventCommandAvailability {
  const tips = {
    meter: "Set time signature",
    key: "Set key / tonality",
    tempo: "Set tempo mark",
    clef: "Add clef change",
    rehearsal: "Add rehearsal mark",
    barNumbers: "Set bar-number policy",
    navigation: "Add navigation mark",
    annotation: "Add score annotation",
    staffMeter: "Set staff meter context",
  } as const;

  const blocked =
    input.textOrInspectorFocused ||
    input.annotationTextFieldFocused ||
    input.commandPaletteInputFocused;

  if (input.layoutMode !== "full") {
    const reason = "Full Score score-event editing only";
    return emptyAvailability(tips, reason);
  }

  if (blocked) {
    return emptyAvailability(tips, "Editor text field focused");
  }

  const measureId = input.activeMeasureId ? String(input.activeMeasureId) : null;
  const staffId = input.activeStaffId ? String(input.activeStaffId) : null;

  const needsMeasure = (tip: string) =>
    measureId
      ? enabled(tip, {
          requiresContentPolicy: Boolean(input.meterChangeMayRequireReflow),
        })
      : disabled(tip, "No active measure");

  const setTimeSignature = needsMeasure(tips.meter);
  const setKeySignature = measureId
    ? enabled(tips.key)
    : disabled(tips.key, "No active measure");
  const setTempoMark = measureId
    ? enabled(tips.tempo)
    : disabled(tips.tempo, "No active measure");
  const addClefChange = measureId && staffId
    ? enabled(tips.clef)
    : disabled(tips.clef, staffId ? "No active measure" : "No active staff");
  const addRehearsalMark = measureId
    ? enabled(tips.rehearsal)
    : disabled(tips.rehearsal, "No active measure");
  const setBarNumberPolicy = enabled(tips.barNumbers);
  const addNavigationMark = measureId
    ? enabled(tips.navigation)
    : disabled(tips.navigation, "No active measure");
  const addScoreAnnotation = measureId
    ? enabled(tips.annotation)
    : disabled(tips.annotation, "No active measure");
  const setStaffMeterContext = measureId && staffId
    ? enabled(tips.staffMeter)
    : disabled(
        tips.staffMeter,
        staffId ? "No active measure" : "No active staff"
      );

  const states = [
    setTimeSignature,
    setKeySignature,
    setTempoMark,
    addClefChange,
    addRehearsalMark,
    setBarNumberPolicy,
    addNavigationMark,
    addScoreAnnotation,
    setStaffMeterContext,
  ];

  return {
    setTimeSignature,
    setKeySignature,
    setTempoMark,
    addClefChange,
    addRehearsalMark,
    setBarNumberPolicy,
    addNavigationMark,
    addScoreAnnotation,
    setStaffMeterContext,
    anyEnabled: states.some((s) => s.enabled),
    shortcutsEnabled:
      Boolean(input.scoreEditorFocused) && !blocked,
    activeMeasureId: measureId,
    activeStaffId: staffId,
  };
}

function emptyAvailability(
  tips: Record<string, string>,
  reason: string
): FullScoreScoreEventCommandAvailability {
  return {
    setTimeSignature: disabled(tips.meter, reason),
    setKeySignature: disabled(tips.key, reason),
    setTempoMark: disabled(tips.tempo, reason),
    addClefChange: disabled(tips.clef, reason),
    addRehearsalMark: disabled(tips.rehearsal, reason),
    setBarNumberPolicy: disabled(tips.barNumbers, reason),
    addNavigationMark: disabled(tips.navigation, reason),
    addScoreAnnotation: disabled(tips.annotation, reason),
    setStaffMeterContext: disabled(tips.staffMeter, reason),
    anyEnabled: false,
    shortcutsEnabled: false,
    activeMeasureId: null,
    activeStaffId: null,
  };
}
