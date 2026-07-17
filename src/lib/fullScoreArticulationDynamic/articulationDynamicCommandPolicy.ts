/**
 * Phase 3G.4 — Full Score articulation/dynamic command availability.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  SUPPORTED_ARTICULATION_KINDS,
  SUPPORTED_DYNAMIC_KINDS,
  articulationTargetNoteIds,
  emptyExpressiveMarkState,
  type ArticulationKind,
  type DynamicKind,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import {
  findDynamicAtAnchor,
  resolveDynamicAnchorFromCaret,
} from "@/lib/notation/expressive/dynamicCommands";
import { resolveFullScoreArticulationDynamicTarget } from "./resolveFullScoreArticulationDynamicTarget";

export type FullScoreExpressiveCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreArticulationCommandAvailability = {
  add: Record<ArticulationKind, FullScoreExpressiveCommandState>;
  remove: FullScoreExpressiveCommandState;
  removeKind: Record<ArticulationKind, FullScoreExpressiveCommandState>;
  placement: Record<MarkPlacement, FullScoreExpressiveCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export type FullScoreDynamicCommandAvailability = {
  add: Record<DynamicKind, FullScoreExpressiveCommandState>;
  replace: Record<DynamicKind, FullScoreExpressiveCommandState>;
  remove: FullScoreExpressiveCommandState;
  placement: Record<MarkPlacement, FullScoreExpressiveCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  caretValid: boolean;
  hasDynamicAtCaret: boolean;
};

function disabled(
  tooltip: string,
  reason: string
): FullScoreExpressiveCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreExpressiveCommandState {
  return { enabled: true, tooltip };
}

function selectionIntersectsArticulation(
  marks: NonNullable<OrchestralScoreDocument["expressiveMarks"]>,
  noteIds: readonly string[]
): boolean {
  const selected = new Set(noteIds.map(String));
  return Object.values(marks.articulations).some((mark) =>
    articulationTargetNoteIds(mark.target).some((id) => selected.has(String(id)))
  );
}

export function resolveFullScoreArticulationCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreArticulationCommandAvailability {
  const marks =
    input.orchestralDocument?.expressiveMarks ?? emptyExpressiveMarkState();
  const addTooltips: Record<ArticulationKind, string> = {
    staccato: "Add staccato",
    staccatissimo: "Add staccatissimo",
    tenuto: "Add tenuto",
    accent: "Add accent",
    marcato: "Add marcato",
    fermata: "Add fermata",
  };

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    const add = {} as Record<ArticulationKind, FullScoreExpressiveCommandState>;
    const removeKind = {} as Record<
      ArticulationKind,
      FullScoreExpressiveCommandState
    >;
    for (const kind of SUPPORTED_ARTICULATION_KINDS) {
      add[kind] = disabled(addTooltips[kind], reason);
      removeKind[kind] = disabled(`Remove ${kind}`, reason);
    }
    return {
      add,
      remove: disabled("Remove articulations", reason),
      removeKind,
      placement: {
        auto: disabled("Articulation placement: Auto", reason),
        above: disabled("Articulation placement: Above", reason),
        below: disabled("Articulation placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks articulation commands";
    const add = {} as Record<ArticulationKind, FullScoreExpressiveCommandState>;
    const removeKind = {} as Record<
      ArticulationKind,
      FullScoreExpressiveCommandState
    >;
    for (const kind of SUPPORTED_ARTICULATION_KINDS) {
      add[kind] = disabled(addTooltips[kind], reason);
      removeKind[kind] = disabled(`Remove ${kind}`, reason);
    }
    return {
      add,
      remove: disabled("Remove articulations", reason),
      removeKind,
      placement: {
        auto: disabled("Articulation placement: Auto", reason),
        above: disabled("Articulation placement: Above", reason),
        below: disabled("Articulation placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const target = resolveFullScoreArticulationDynamicTarget(input.interaction);
  const noteIds = target.noteIds.map(String);
  const hasSelection = noteIds.length > 0;
  const hasArticulationSelection =
    target.selectedExpressiveMark?.markType === "articulation";
  const inArticulation =
    hasArticulationSelection ||
    (hasSelection && selectionIntersectsArticulation(marks, noteIds));

  const mixedReason = "Articulation requires notes on one instrument";
  const canCreate =
    !target.mixedInstrument &&
    hasSelection &&
    target.instrumentId != null;

  const add = {} as Record<ArticulationKind, FullScoreExpressiveCommandState>;
  const removeKind = {} as Record<
    ArticulationKind,
    FullScoreExpressiveCommandState
  >;
  for (const kind of SUPPORTED_ARTICULATION_KINDS) {
    add[kind] = canCreate
      ? enabled(addTooltips[kind])
      : disabled(
          addTooltips[kind],
          target.mixedInstrument
            ? mixedReason
            : "Select notes on one instrument to add an articulation"
        );
    removeKind[kind] = inArticulation
      ? enabled(`Remove ${kind}`)
      : disabled(`Remove ${kind}`, "Selection has no articulation to remove");
  }

  const remove =
    inArticulation || hasArticulationSelection
      ? enabled("Remove articulations from selection")
      : disabled("Remove articulations", "Selection has no articulation to remove");

  const placementEnabled = inArticulation || hasArticulationSelection;
  const placement: FullScoreArticulationCommandAvailability["placement"] = {
    auto: placementEnabled
      ? enabled("Articulation placement: Auto")
      : disabled(
          "Articulation placement: Auto",
          "Selection has no articulation to edit"
        ),
    above: placementEnabled
      ? enabled("Articulation placement: Above")
      : disabled(
          "Articulation placement: Above",
          "Selection has no articulation to edit"
        ),
    below: placementEnabled
      ? enabled("Articulation placement: Below")
      : disabled(
          "Articulation placement: Below",
          "Selection has no articulation to edit"
        ),
  };

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    remove.enabled ||
    placement.auto.enabled;

  return {
    add,
    remove,
    removeKind,
    placement,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
  };
}

export function resolveFullScoreDynamicCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  selectedDynamicMarkId?: string | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreDynamicCommandAvailability {
  const marks =
    input.orchestralDocument?.expressiveMarks ?? emptyExpressiveMarkState();
  const addTip = (kind: DynamicKind) => `Insert ${kind} at caret`;
  const replaceTip = (kind: DynamicKind) => `Replace dynamic with ${kind}`;

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    const add = {} as Record<DynamicKind, FullScoreExpressiveCommandState>;
    const replace = {} as Record<DynamicKind, FullScoreExpressiveCommandState>;
    for (const kind of SUPPORTED_DYNAMIC_KINDS) {
      add[kind] = disabled(addTip(kind), reason);
      replace[kind] = disabled(replaceTip(kind), reason);
    }
    return {
      add,
      replace,
      remove: disabled("Remove selected dynamic", reason),
      placement: {
        auto: disabled("Dynamic placement: Auto", reason),
        above: disabled("Dynamic placement: Above", reason),
        below: disabled("Dynamic placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      caretValid: false,
      hasDynamicAtCaret: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks dynamic commands";
    const add = {} as Record<DynamicKind, FullScoreExpressiveCommandState>;
    const replace = {} as Record<DynamicKind, FullScoreExpressiveCommandState>;
    for (const kind of SUPPORTED_DYNAMIC_KINDS) {
      add[kind] = disabled(addTip(kind), reason);
      replace[kind] = disabled(replaceTip(kind), reason);
    }
    return {
      add,
      replace,
      remove: disabled("Remove selected dynamic", reason),
      placement: {
        auto: disabled("Dynamic placement: Auto", reason),
        above: disabled("Dynamic placement: Above", reason),
        below: disabled("Dynamic placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      caretValid: false,
      hasDynamicAtCaret: false,
    };
  }

  const target = resolveFullScoreArticulationDynamicTarget(input.interaction);
  const caret = target.dynamicCaret ?? {};
  const { anchor, diagnostics } = resolveDynamicAnchorFromCaret(
    caret,
    input.orchestralDocument ?? undefined
  );
  const caretValid = target.caretValid && diagnostics.length === 0;
  const atCaret = anchor ? findDynamicAtAnchor(marks, anchor) : null;
  const selectedDynamic =
    input.selectedDynamicMarkId != null
      ? marks.dynamics[String(input.selectedDynamicMarkId)] ?? null
      : null;
  const hasDynamicSelection =
    target.selectedExpressiveMark?.markType === "dynamic" || selectedDynamic;

  const add = {} as Record<DynamicKind, FullScoreExpressiveCommandState>;
  const replace = {} as Record<DynamicKind, FullScoreExpressiveCommandState>;
  for (const kind of SUPPORTED_DYNAMIC_KINDS) {
    add[kind] =
      caretValid && !atCaret
        ? enabled(addTip(kind))
        : disabled(
            addTip(kind),
            !caretValid
              ? "Place the caret on a valid staff position"
              : "A dynamic already exists at the caret; use replace"
          );
    replace[kind] =
      hasDynamicSelection || atCaret
        ? enabled(replaceTip(kind))
        : disabled(
            replaceTip(kind),
            "Select a dynamic or place the caret on one"
          );
  }

  const remove =
    hasDynamicSelection || atCaret
      ? enabled("Remove selected dynamic")
      : disabled("Remove selected dynamic", "No dynamic selected at caret");

  const placementEnabled = hasDynamicSelection || atCaret;
  const placement: FullScoreDynamicCommandAvailability["placement"] = {
    auto: placementEnabled
      ? enabled("Dynamic placement: Auto")
      : disabled("Dynamic placement: Auto", "No dynamic selected at caret"),
    above: placementEnabled
      ? enabled("Dynamic placement: Above")
      : disabled("Dynamic placement: Above", "No dynamic selected at caret"),
    below: placementEnabled
      ? enabled("Dynamic placement: Below")
      : disabled("Dynamic placement: Below", "No dynamic selected at caret"),
  };

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    Object.values(replace).some((c) => c.enabled) ||
    remove.enabled ||
    placement.auto.enabled;

  return {
    add,
    replace,
    remove,
    placement,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    caretValid,
    hasDynamicAtCaret: atCaret != null,
  };
}
