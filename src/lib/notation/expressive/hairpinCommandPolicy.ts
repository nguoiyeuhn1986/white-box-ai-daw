/**
 * Phase 2F.5D — Command availability for explicit crescendo / diminuendo hairpins.
 * Current Part only; Full Score remains read-only.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  SUPPORTED_HAIRPIN_KINDS,
  emptyExpressiveMarkState,
  type ExpressiveMarkState,
  type HairpinKind,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import {
  compareHairpinAnchors,
  resolveHairpinAnchor,
  type HairpinAnchorInput,
} from "@/lib/notation/expressive/hairpinCommands";

export type HairpinCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type HairpinCommandsAvailability = {
  add: Record<HairpinKind, HairpinCommandState>;
  remove: HairpinCommandState;
  placement: Record<MarkPlacement, HairpinCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  rangeValid: boolean;
  hasSelectedHairpin: boolean;
};

const ADD_TOOLTIP: Record<HairpinKind, string> = {
  crescendo: "Add crescendo hairpin",
  diminuendo: "Add diminuendo hairpin",
};
const REMOVE_TOOLTIP = "Remove selected hairpin";
const PLACEMENT_TOOLTIPS: Record<MarkPlacement, string> = {
  auto: "Hairpin placement: Auto",
  above: "Hairpin placement: Above",
  below: "Hairpin placement: Below",
};

export type ResolveHairpinCommandsInput = {
  layoutMode: ScoreLayoutMode;
  /** Explicit start/end caret anchors (preferred when both present). */
  start?: HairpinAnchorInput | null;
  end?: HairpinAnchorInput | null;
  /** Selected notes forming a musical range (≥2). */
  selectedNoteIds?: readonly string[];
  tracks?: Tracks | null;
  selectedHairpinId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  expressiveMarks?: ExpressiveMarkState | null;
  measureBeats?: number;
};

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

function disabled(tooltip: string, reason: string): HairpinCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function findNote(tracks: Tracks, noteId: string): Note | null {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return null;
}

/**
 * True when either explicit start/end anchors order correctly, or ≥2 notes
 * share a staff and form a non-zero time range.
 */
export function resolveHairpinRangeValidity(input: {
  start?: HairpinAnchorInput | null;
  end?: HairpinAnchorInput | null;
  selectedNoteIds?: readonly string[];
  tracks?: Tracks | null;
  document?: OrchestralScoreDocument | null;
  measureBeats?: number;
}): { valid: boolean; reason?: string } {
  const document = input.document ?? null;
  if (input.start && input.end) {
    const start = resolveHairpinAnchor(input.start, document);
    const end = resolveHairpinAnchor(input.end, document);
    if (!start.anchor || !end.anchor) {
      return { valid: false, reason: "Hairpin start/end anchors are incomplete" };
    }
    if (String(start.anchor.instrumentId) !== String(end.anchor.instrumentId)) {
      return { valid: false, reason: "Hairpin must stay on one instrument" };
    }
    if (String(start.anchor.staffId) !== String(end.anchor.staffId)) {
      return { valid: false, reason: "Hairpin must stay on one staff" };
    }
    const order = compareHairpinAnchors(start.anchor, end.anchor, document);
    if (order == null) {
      return { valid: false, reason: "Hairpin range cannot be ordered" };
    }
    if (order === 0) {
      return { valid: false, reason: "Hairpin duration must be non-zero" };
    }
    if (order > 0) {
      return { valid: false, reason: "Hairpin start must be before end" };
    }
    return { valid: true };
  }

  const ids = [...new Set((input.selectedNoteIds ?? []).map(String))];
  if (ids.length < 2 || !input.tracks) {
    return {
      valid: false,
      reason: "Select a musical range or set start and end caret anchors",
    };
  }

  const notes = ids
    .map((id) => findNote(input.tracks!, id))
    .filter((note): note is Note => note != null)
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  if (notes.length < 2) {
    return { valid: false, reason: "Select at least two notes for a hairpin range" };
  }
  const first = notes[0]!;
  const last = notes[notes.length - 1]!;
  if (!(last.time > first.time)) {
    return { valid: false, reason: "Hairpin duration must be non-zero" };
  }
  return { valid: true };
}

export function resolveHairpinCommands(
  input: ResolveHairpinCommandsInput
): HairpinCommandsAvailability {
  const marks =
    input.expressiveMarks ??
    input.orchestralDocument?.expressiveMarks ??
    emptyExpressiveMarkState();

  const makeAllDisabled = (
    reason: string,
    rangeValid = false,
    hasSelectedHairpin = false
  ): HairpinCommandsAvailability => {
    const add = {} as Record<HairpinKind, HairpinCommandState>;
    for (const kind of SUPPORTED_HAIRPIN_KINDS) {
      add[kind] = disabled(ADD_TOOLTIP[kind], reason);
    }
    return {
      add,
      remove: disabled(REMOVE_TOOLTIP, reason),
      placement: {
        auto: disabled(PLACEMENT_TOOLTIPS.auto, reason),
        above: disabled(PLACEMENT_TOOLTIPS.above, reason),
        below: disabled(PLACEMENT_TOOLTIPS.below, reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      rangeValid,
      hasSelectedHairpin,
    };
  };

  if (input.layoutMode !== "part") {
    return makeAllDisabled("Not supported in read-only Full Score");
  }

  const selected =
    input.selectedHairpinId != null
      ? marks.hairpins[String(input.selectedHairpinId)] ?? null
      : null;
  const hasSelectedHairpin = selected != null;

  const range = resolveHairpinRangeValidity({
    start: input.start,
    end: input.end,
    selectedNoteIds: input.selectedNoteIds,
    tracks: input.tracks,
    document: input.orchestralDocument,
    measureBeats: input.measureBeats,
  });

  const add = {} as Record<HairpinKind, HairpinCommandState>;
  for (const kind of SUPPORTED_HAIRPIN_KINDS) {
    add[kind] = range.valid
      ? { enabled: true, tooltip: ADD_TOOLTIP[kind] }
      : disabled(ADD_TOOLTIP[kind], range.reason ?? "Invalid hairpin range");
  }

  const remove: HairpinCommandState = hasSelectedHairpin
    ? { enabled: true, tooltip: REMOVE_TOOLTIP }
    : disabled(REMOVE_TOOLTIP, "No hairpin selected");

  const placementEnabled = hasSelectedHairpin;
  const placement: HairpinCommandsAvailability["placement"] = {
    auto: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.auto }
      : disabled(PLACEMENT_TOOLTIPS.auto, "No hairpin selected"),
    above: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.above }
      : disabled(PLACEMENT_TOOLTIPS.above, "No hairpin selected"),
    below: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.below }
      : disabled(PLACEMENT_TOOLTIPS.below, "No hairpin selected"),
  };

  const anyEnabled =
    Object.values(add).some((s) => s.enabled) ||
    remove.enabled ||
    Object.values(placement).some((s) => s.enabled);

  return {
    add,
    remove,
    placement,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
    rangeValid: range.valid,
    hasSelectedHairpin,
  };
}

export function listHairpinInsertCommands(): {
  kind: HairpinKind;
  label: string;
}[] {
  return [
    { kind: "crescendo", label: "Add Crescendo" },
    { kind: "diminuendo", label: "Add Diminuendo" },
  ];
}

export function listHairpinPlacementCommands(): {
  placement: MarkPlacement;
  label: string;
}[] {
  return [
    { placement: "auto", label: "Hairpin Placement: Auto" },
    { placement: "above", label: "Hairpin Placement: Above" },
    { placement: "below", label: "Hairpin Placement: Below" },
  ];
}
