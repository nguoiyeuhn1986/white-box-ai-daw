/**
 * Phase 3G.6 — Full Score pedal / ottava / tremolo command availability.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  SUPPORTED_OTTAVA_KINDS,
  SUPPORTED_PEDAL_KINDS,
  SUPPORTED_PEDAL_STYLES,
  SUPPORTED_TREMOLO_STROKES,
  emptyPerformanceMarkState,
  type OttavaKind,
  type OttavaPlacement,
  type PedalKind,
  type PedalStyle,
  type TremoloStrokes,
} from "@/types/performanceMarks";
import { documentInstrumentSupportsPedalNotation } from "@/lib/notation/performance/pedalCapability";
import type { Tracks } from "@/types/music";
import type { SpanAnchorInput } from "./resolveFullScorePedalOttavaTremoloTarget";
import { resolveFullScorePedalOttavaTremoloTarget } from "./resolveFullScorePedalOttavaTremoloTarget";

export type FullScorePedalOttavaTremoloCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScorePedalCommandAvailability = {
  add: Record<PedalKind, FullScorePedalOttavaTremoloCommandState>;
  remove: FullScorePedalOttavaTremoloCommandState;
  style: Record<PedalStyle, FullScorePedalOttavaTremoloCommandState>;
  addChange: FullScorePedalOttavaTremoloCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  rangeValid: boolean;
  hasSelectedPedal: boolean;
  instrumentSupported: boolean;
};

export type FullScoreOttavaCommandAvailability = {
  add: Record<OttavaKind, FullScorePedalOttavaTremoloCommandState>;
  remove: FullScorePedalOttavaTremoloCommandState;
  placement: Record<OttavaPlacement, FullScorePedalOttavaTremoloCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  rangeValid: boolean;
  hasSelectedOttava: boolean;
};

export type FullScoreTremoloCommandAvailability = {
  addSingle: Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
  createBetween: Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
  remove: FullScorePedalOttavaTremoloCommandState;
  setStrokes: Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  hasSelectedTremolo: boolean;
  singleAvailable: boolean;
  betweenAvailable: boolean;
};

function disabled(
  tooltip: string,
  reason: string
): FullScorePedalOttavaTremoloCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScorePedalOttavaTremoloCommandState {
  return { enabled: true, tooltip };
}

const PEDAL_ADD_TOOLTIP: Record<PedalKind, string> = {
  sustain: "Add sustain pedal",
  sostenuto: "Add sostenuto pedal",
  unaCorda: "Add una corda",
};

const OTTAVA_ADD_TOOLTIP: Record<OttavaKind, string> = {
  "8va": "Add 8va",
  "8vb": "Add 8vb",
  "15ma": "Add 15ma",
  "15mb": "Add 15mb",
};

const ADD_SINGLE_TOOLTIP: Record<TremoloStrokes, string> = {
  1: "Add tremolo 1",
  2: "Add tremolo 2",
  3: "Add tremolo 3",
  4: "Add tremolo 4",
};

const CREATE_BETWEEN_TOOLTIP: Record<TremoloStrokes, string> = {
  1: "Between tremolo 1",
  2: "Between tremolo 2",
  3: "Between tremolo 3",
  4: "Between tremolo 4",
};

const SET_STROKES_TOOLTIP: Record<TremoloStrokes, string> = {
  1: "Set tremolo strokes: 1",
  2: "Set tremolo strokes: 2",
  3: "Set tremolo strokes: 3",
  4: "Set tremolo strokes: 4",
};

export function resolveFullScorePedalCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  selectedPedalId?: string | null;
  pedalRangeStart?: SpanAnchorInput | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScorePedalCommandAvailability {
  const marks =
    input.orchestralDocument?.performanceMarks ?? emptyPerformanceMarkState();

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    const add = {} as Record<PedalKind, FullScorePedalOttavaTremoloCommandState>;
    for (const kind of SUPPORTED_PEDAL_KINDS) {
      add[kind] = disabled(PEDAL_ADD_TOOLTIP[kind], reason);
    }
    const style = {} as Record<PedalStyle, FullScorePedalOttavaTremoloCommandState>;
    for (const pedalStyle of SUPPORTED_PEDAL_STYLES) {
      style[pedalStyle] = disabled(`Pedal style: ${pedalStyle}`, reason);
    }
    return {
      add,
      remove: disabled("Remove pedal", reason),
      style,
      addChange: disabled("Add pedal change", reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      rangeValid: false,
      hasSelectedPedal: false,
      instrumentSupported: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks pedal commands";
    const add = {} as Record<PedalKind, FullScorePedalOttavaTremoloCommandState>;
    for (const kind of SUPPORTED_PEDAL_KINDS) {
      add[kind] = disabled(PEDAL_ADD_TOOLTIP[kind], reason);
    }
    const style = {} as Record<PedalStyle, FullScorePedalOttavaTremoloCommandState>;
    for (const pedalStyle of SUPPORTED_PEDAL_STYLES) {
      style[pedalStyle] = disabled(`Pedal style: ${pedalStyle}`, reason);
    }
    return {
      add,
      remove: disabled("Remove pedal", reason),
      style,
      addChange: disabled("Add pedal change", reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      rangeValid: false,
      hasSelectedPedal: false,
      instrumentSupported: false,
    };
  }

  const target = resolveFullScorePedalOttavaTremoloTarget({
    interaction: input.interaction,
    tracks: input.tracks,
    document: input.orchestralDocument,
    pedalRangeStart: input.pedalRangeStart,
  });

  const instrumentId =
    target.spanStart?.instrumentId ??
    target.instrumentId ??
    input.orchestralDocument?.instruments[0]?.id ??
    null;
  const instrumentSupported = instrumentId
    ? documentInstrumentSupportsPedalNotation(
        input.orchestralDocument,
        String(instrumentId)
      )
    : false;

  const hasPedalSelection =
    target.selectedPerformanceMark?.markType === "pedal" ||
    (input.selectedPedalId != null &&
      Boolean(marks.pedals[String(input.selectedPedalId)]));

  const mixedReason = "Pedal requires one staff on one instrument";
  const canCreate =
    target.pedalRangeValid &&
    instrumentSupported &&
    !target.mixedStaff &&
    !target.mixedInstrument;

  const add = {} as Record<PedalKind, FullScorePedalOttavaTremoloCommandState>;
  for (const kind of SUPPORTED_PEDAL_KINDS) {
    if (!instrumentSupported) {
      add[kind] = disabled(
        PEDAL_ADD_TOOLTIP[kind],
        "Instrument does not support pedal notation"
      );
    } else if (canCreate) {
      add[kind] = enabled(PEDAL_ADD_TOOLTIP[kind]);
    } else {
      add[kind] = disabled(
        PEDAL_ADD_TOOLTIP[kind],
        target.mixedStaff || target.mixedInstrument
          ? mixedReason
          : "Select a valid pedal range on one staff"
      );
    }
  }

  const remove = hasPedalSelection
    ? enabled("Remove selected pedal")
    : disabled("Remove pedal", "No pedal selected");

  const style = {} as Record<PedalStyle, FullScorePedalOttavaTremoloCommandState>;
  for (const pedalStyle of SUPPORTED_PEDAL_STYLES) {
    style[pedalStyle] = hasPedalSelection
      ? enabled(`Pedal style: ${pedalStyle}`)
      : disabled(`Pedal style: ${pedalStyle}`, "No pedal selected");
  }

  const addChange = hasPedalSelection
    ? target.caretValid
      ? enabled("Add pedal change at caret")
      : disabled("Add pedal change", "Place the caret inside the pedal span")
    : disabled("Add pedal change", "No pedal selected");

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    remove.enabled ||
    Object.values(style).some((c) => c.enabled) ||
    addChange.enabled;

  return {
    add,
    remove,
    style,
    addChange,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    rangeValid: target.pedalRangeValid && instrumentSupported,
    hasSelectedPedal: hasPedalSelection,
    instrumentSupported,
  };
}

export function resolveFullScoreOttavaCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  selectedOttavaId?: string | null;
  ottavaRangeStart?: SpanAnchorInput | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreOttavaCommandAvailability {
  const marks =
    input.orchestralDocument?.performanceMarks ?? emptyPerformanceMarkState();

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    const add = {} as Record<OttavaKind, FullScorePedalOttavaTremoloCommandState>;
    for (const kind of SUPPORTED_OTTAVA_KINDS) {
      add[kind] = disabled(OTTAVA_ADD_TOOLTIP[kind], reason);
    }
    return {
      add,
      remove: disabled("Remove ottava", reason),
      placement: {
        auto: disabled("Ottava placement: Auto", reason),
        above: disabled("Ottava placement: Above", reason),
        below: disabled("Ottava placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      rangeValid: false,
      hasSelectedOttava: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks ottava commands";
    const add = {} as Record<OttavaKind, FullScorePedalOttavaTremoloCommandState>;
    for (const kind of SUPPORTED_OTTAVA_KINDS) {
      add[kind] = disabled(OTTAVA_ADD_TOOLTIP[kind], reason);
    }
    return {
      add,
      remove: disabled("Remove ottava", reason),
      placement: {
        auto: disabled("Ottava placement: Auto", reason),
        above: disabled("Ottava placement: Above", reason),
        below: disabled("Ottava placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      rangeValid: false,
      hasSelectedOttava: false,
    };
  }

  const target = resolveFullScorePedalOttavaTremoloTarget({
    interaction: input.interaction,
    tracks: input.tracks,
    document: input.orchestralDocument,
    ottavaRangeStart: input.ottavaRangeStart,
  });

  const hasOttavaSelection =
    target.selectedPerformanceMark?.markType === "ottava" ||
    (input.selectedOttavaId != null &&
      Boolean(marks.ottavas[String(input.selectedOttavaId)]));

  const mixedReason = "Ottava requires one staff on one instrument";
  const canCreate =
    target.ottavaRangeValid && !target.mixedStaff && !target.mixedInstrument;

  const add = {} as Record<OttavaKind, FullScorePedalOttavaTremoloCommandState>;
  for (const kind of SUPPORTED_OTTAVA_KINDS) {
    add[kind] = canCreate
      ? enabled(OTTAVA_ADD_TOOLTIP[kind])
      : disabled(
          OTTAVA_ADD_TOOLTIP[kind],
          target.mixedStaff || target.mixedInstrument
            ? mixedReason
            : "Select a valid ottava range on one staff"
        );
  }

  const remove = hasOttavaSelection
    ? enabled("Remove selected ottava")
    : disabled("Remove ottava", "No ottava selected");

  const placementEnabled = hasOttavaSelection;
  const placement: FullScoreOttavaCommandAvailability["placement"] = {
    auto: placementEnabled
      ? enabled("Ottava placement: Auto")
      : disabled("Ottava placement: Auto", "No ottava selected"),
    above: placementEnabled
      ? enabled("Ottava placement: Above")
      : disabled("Ottava placement: Above", "No ottava selected"),
    below: placementEnabled
      ? enabled("Ottava placement: Below")
      : disabled("Ottava placement: Below", "No ottava selected"),
  };

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    remove.enabled ||
    placement.auto.enabled;

  return {
    add,
    remove,
    placement,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    rangeValid: target.ottavaRangeValid,
    hasSelectedOttava: hasOttavaSelection,
  };
}

export function resolveFullScoreTremoloCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  selectedTremoloId?: string | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreTremoloCommandAvailability {
  const marks =
    input.orchestralDocument?.performanceMarks ?? emptyPerformanceMarkState();

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    const addSingle = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
    const createBetween = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
    const setStrokes = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
    for (const strokes of SUPPORTED_TREMOLO_STROKES) {
      addSingle[strokes] = disabled(ADD_SINGLE_TOOLTIP[strokes], reason);
      createBetween[strokes] = disabled(CREATE_BETWEEN_TOOLTIP[strokes], reason);
      setStrokes[strokes] = disabled(SET_STROKES_TOOLTIP[strokes], reason);
    }
    return {
      addSingle,
      createBetween,
      remove: disabled("Remove tremolo", reason),
      setStrokes,
      anyEnabled: false,
      shortcutsEnabled: false,
      hasSelectedTremolo: false,
      singleAvailable: false,
      betweenAvailable: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks tremolo commands";
    const addSingle = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
    const createBetween = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
    const setStrokes = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
    for (const strokes of SUPPORTED_TREMOLO_STROKES) {
      addSingle[strokes] = disabled(ADD_SINGLE_TOOLTIP[strokes], reason);
      createBetween[strokes] = disabled(CREATE_BETWEEN_TOOLTIP[strokes], reason);
      setStrokes[strokes] = disabled(SET_STROKES_TOOLTIP[strokes], reason);
    }
    return {
      addSingle,
      createBetween,
      remove: disabled("Remove tremolo", reason),
      setStrokes,
      anyEnabled: false,
      shortcutsEnabled: false,
      hasSelectedTremolo: false,
      singleAvailable: false,
      betweenAvailable: false,
    };
  }

  const target = resolveFullScorePedalOttavaTremoloTarget({
    interaction: input.interaction,
    document: input.orchestralDocument,
  });

  const hasTremoloSelection =
    target.selectedPerformanceMark?.markType === "tremolo" ||
    (input.selectedTremoloId != null &&
      Boolean(marks.tremolos[String(input.selectedTremoloId)]));

  const singleAvailable =
    target.noteIds.length >= 1 &&
    !target.mixedInstrument &&
    Boolean(target.instrumentId);
  const betweenAvailable =
    target.noteIds.length >= 2 &&
    !target.mixedInstrument &&
    Boolean(target.instrumentId);

  const addSingle = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
  for (const strokes of SUPPORTED_TREMOLO_STROKES) {
    addSingle[strokes] = singleAvailable
      ? enabled(ADD_SINGLE_TOOLTIP[strokes])
      : disabled(
          ADD_SINGLE_TOOLTIP[strokes],
          target.mixedInstrument
            ? "Tremolo requires one instrument"
            : "Select note(s) for tremolo"
        );
  }

  const createBetween = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
  for (const strokes of SUPPORTED_TREMOLO_STROKES) {
    createBetween[strokes] = betweenAvailable
      ? enabled(CREATE_BETWEEN_TOOLTIP[strokes])
      : disabled(
          CREATE_BETWEEN_TOOLTIP[strokes],
          target.mixedInstrument
            ? "Tremolo requires one instrument"
            : "Select two ordered notes for between tremolo"
        );
  }

  const setStrokes = {} as Record<TremoloStrokes, FullScorePedalOttavaTremoloCommandState>;
  for (const strokes of SUPPORTED_TREMOLO_STROKES) {
    setStrokes[strokes] = hasTremoloSelection
      ? enabled(SET_STROKES_TOOLTIP[strokes])
      : disabled(SET_STROKES_TOOLTIP[strokes], "No tremolo selected");
  }

  const remove = hasTremoloSelection
    ? enabled("Remove selected tremolo")
    : singleAvailable || betweenAvailable
      ? enabled("Remove tremolo on selection")
      : disabled("Remove tremolo", "No tremolo selected");

  const anyEnabled =
    Object.values(addSingle).some((c) => c.enabled) ||
    Object.values(createBetween).some((c) => c.enabled) ||
    remove.enabled ||
    Object.values(setStrokes).some((c) => c.enabled);

  return {
    addSingle,
    createBetween,
    remove,
    setStrokes,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    hasSelectedTremolo: hasTremoloSelection,
    singleAvailable,
    betweenAvailable,
  };
}
