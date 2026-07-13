/**
 * Phase 2F.5B — Command availability for explicit articulations (Current Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  SUPPORTED_ARTICULATION_KINDS,
  articulationTargetNoteIds,
  emptyExpressiveMarkState,
  type ArticulationKind,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";

export type ArticulationCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type ArticulationCommandsAvailability = {
  add: Record<ArticulationKind, ArticulationCommandState>;
  remove: ArticulationCommandState;
  removeKind: Record<ArticulationKind, ArticulationCommandState>;
  placement: Record<MarkPlacement, ArticulationCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

const ADD_TOOLTIPS: Record<ArticulationKind, string> = {
  staccato: "Add staccato",
  staccatissimo: "Add staccatissimo",
  tenuto: "Add tenuto",
  accent: "Add accent",
  marcato: "Add marcato",
  fermata: "Add fermata",
};

const REMOVE_TOOLTIP = "Remove articulations from selection";
const PLACEMENT_TOOLTIPS: Record<MarkPlacement, string> = {
  auto: "Articulation placement: Auto",
  above: "Articulation placement: Above",
  below: "Articulation placement: Below",
};

export type ResolveArticulationCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  expressiveMarks?: ExpressiveMarkState | null;
};

function disabled(tooltip: string, reason: string): ArticulationCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsArticulation(
  marks: ExpressiveMarkState,
  selectedNoteIds: readonly string[]
): boolean {
  const selected = new Set(selectedNoteIds.map(String));
  return Object.values(marks.articulations).some((mark) =>
    articulationTargetNoteIds(mark.target).some((id) => selected.has(id))
  );
}

function kindsOnSelection(
  marks: ExpressiveMarkState,
  selectedNoteIds: readonly string[]
): Set<ArticulationKind> {
  const selected = new Set(selectedNoteIds.map(String));
  const kinds = new Set<ArticulationKind>();
  for (const mark of Object.values(marks.articulations)) {
    if (
      articulationTargetNoteIds(mark.target).some((id) => selected.has(id))
    ) {
      kinds.add(mark.kind);
    }
  }
  return kinds;
}

export function resolveArticulationCommands(
  input: ResolveArticulationCommandsInput
): ArticulationCommandsAvailability {
  const marks =
    input.expressiveMarks ??
    input.orchestralDocument?.expressiveMarks ??
    emptyExpressiveMarkState();

  const makeAllDisabled = (reason: string): ArticulationCommandsAvailability => {
    const add = {} as Record<ArticulationKind, ArticulationCommandState>;
    const removeKind = {} as Record<ArticulationKind, ArticulationCommandState>;
    for (const kind of SUPPORTED_ARTICULATION_KINDS) {
      add[kind] = disabled(ADD_TOOLTIPS[kind], reason);
      removeKind[kind] = disabled(`Remove ${kind}`, reason);
    }
    return {
      add,
      remove: disabled(REMOVE_TOOLTIP, reason),
      removeKind,
      placement: {
        auto: disabled(PLACEMENT_TOOLTIPS.auto, reason),
        above: disabled(PLACEMENT_TOOLTIPS.above, reason),
        below: disabled(PLACEMENT_TOOLTIPS.below, reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  };

  if (input.layoutMode !== "part") {
    return makeAllDisabled("Not supported in read-only Full Score");
  }

  if (input.selectedNoteIds.length === 0) {
    return makeAllDisabled("Select notes to add or edit articulations");
  }

  const hasMarks = selectionIntersectsArticulation(
    marks,
    input.selectedNoteIds
  );
  const kindsPresent = kindsOnSelection(marks, input.selectedNoteIds);

  const add = {} as Record<ArticulationKind, ArticulationCommandState>;
  const removeKind = {} as Record<ArticulationKind, ArticulationCommandState>;
  for (const kind of SUPPORTED_ARTICULATION_KINDS) {
    add[kind] = { enabled: true, tooltip: ADD_TOOLTIPS[kind] };
    removeKind[kind] = kindsPresent.has(kind)
      ? { enabled: true, tooltip: `Remove ${kind}` }
      : disabled(`Remove ${kind}`, `Selection has no ${kind}`);
  }

  const remove: ArticulationCommandState = hasMarks
    ? { enabled: true, tooltip: REMOVE_TOOLTIP }
    : disabled(REMOVE_TOOLTIP, "Selection has no articulations");

  const placement: ArticulationCommandsAvailability["placement"] = {
    auto: hasMarks
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.auto }
      : disabled(PLACEMENT_TOOLTIPS.auto, "Selection has no articulations"),
    above: hasMarks
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.above }
      : disabled(PLACEMENT_TOOLTIPS.above, "Selection has no articulations"),
    below: hasMarks
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.below }
      : disabled(PLACEMENT_TOOLTIPS.below, "Selection has no articulations"),
  };

  const anyEnabled =
    Object.values(add).some((s) => s.enabled) ||
    remove.enabled ||
    Object.values(placement).some((s) => s.enabled);

  return {
    add,
    remove,
    removeKind,
    placement,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function listArticulationAddCommands(): {
  kind: ArticulationKind;
  label: string;
}[] {
  return SUPPORTED_ARTICULATION_KINDS.map((kind) => ({
    kind,
    label: kind.charAt(0).toUpperCase() + kind.slice(1),
  }));
}

export function listArticulationPlacementCommands(): {
  placement: MarkPlacement;
  label: string;
}[] {
  return [
    { placement: "auto", label: "Placement: Auto" },
    { placement: "above", label: "Placement: Above" },
    { placement: "below", label: "Placement: Below" },
  ];
}
