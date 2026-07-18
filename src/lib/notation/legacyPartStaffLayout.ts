import type { ClefType, InstrumentStaffTemplate, OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";
import { asNoteId } from "@/types/orchestralScore";
import { findInstrumentByLegacyId } from "@/lib/orchestralScore/selectors/documentSelectors";
import {
  TWO_STAFF_TEMPLATE_KEYS,
  grandStaffPair,
  singleStaff,
} from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import { pianoSplitStaffIndex } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { Note } from "@/types/music";
import {
  CURRENT_HEURISTIC_VERSION,
  type NoteRoutingState,
} from "@/types/noteRouting";

/** Clefs the legacy Current Part editor can draw / edit. */
export type LegacyPartClef = Extract<
  ClefType,
  "treble" | "bass" | "alto" | "tenor" | "percussion"
>;

export type LegacyPartStaffSlot = {
  staffIndex: number;
  clef: LegacyPartClef;
  role: "main" | "upper" | "lower" | "percussion";
  /** Absolute stave top Y in the NotationScore SVG. */
  y: number;
};

export type LegacyPartStaffLayout = {
  instrumentId: string;
  templateKey: string;
  staves: LegacyPartStaffSlot[];
  showBrace: boolean;
  isPaired: boolean;
  contentHeight: number;
};

/** Match NotationScore / notationUtils stave Y constants. */
export const LEGACY_PART_UPPER_STAVE_Y = 90;
export const LEGACY_PART_LOWER_STAVE_Y = 200;
const CONTENT_PAD = 110;

/** Fallback when orchestralDocument is missing — mirrors symphonyStandard seeds. */
const FALLBACK_TEMPLATES: Record<
  string,
  ReturnType<typeof singleStaff> | ReturnType<typeof grandStaffPair>
> = {
  violin1: singleStaff("treble"),
  violin2: singleStaff("treble"),
  viola: singleStaff("alto"),
  cello: singleStaff("bass"),
  contrabass: singleStaff("bass"),
  flute: singleStaff("treble"),
  oboe: singleStaff("treble"),
  clarinet: singleStaff("treble"),
  bassoon: singleStaff("bass"),
  horn: singleStaff("treble"),
  trumpet: singleStaff("treble"),
  trombone: singleStaff("bass"),
  tuba: singleStaff("bass"),
  timpani: singleStaff("percussion"),
  piano: grandStaffPair(),
  harp: grandStaffPair(),
  celesta: grandStaffPair(),
  organ: grandStaffPair(),
};

function toLegacyPartStaffRole(
  role: InstrumentStaffTemplate["role"]
): LegacyPartStaffSlot["role"] {
  if (role === "auxiliary" || role === "ossia" || role === "divisi") {
    return "main";
  }
  return role;
}

function asLegacyPartClef(clef: ClefType): LegacyPartClef {
  return clef;
}

function slotsFromTemplates(
  instrumentId: string,
  templateKey: string,
  templates: InstrumentStaffTemplate[]
): LegacyPartStaffLayout {
  const isPaired =
    templates.length === 2 &&
    (TWO_STAFF_TEMPLATE_KEYS.has(templateKey) ||
      (templates[0]?.role === "upper" && templates[1]?.role === "lower"));

  const staves: LegacyPartStaffSlot[] = templates.map((template, index) => {
    const clef = asLegacyPartClef(template.defaultClef);
    let y = LEGACY_PART_UPPER_STAVE_Y;
    if (isPaired) {
      y = index === 0 ? LEGACY_PART_UPPER_STAVE_Y : LEGACY_PART_LOWER_STAVE_Y;
    }
    return {
      staffIndex: template.staffIndex,
      clef,
      role: toLegacyPartStaffRole(template.role),
      y,
    };
  });

  const bottomY = staves[staves.length - 1]?.y ?? LEGACY_PART_UPPER_STAVE_Y;
  return {
    instrumentId,
    templateKey,
    staves,
    showBrace: isPaired,
    isPaired,
    contentHeight: bottomY + CONTENT_PAD,
  };
}

/**
 * Resolve how many staves / which clefs Current Part should show for an instrument.
 * Source of truth: orchestralDocument.staffTemplates when available; else fallback map.
 * Piano/Harp (and other TWO_STAFF keys) keep paired grand staff; strings stay single-staff.
 */
export function resolveLegacyPartStaffLayout(input: {
  activeInstrument: string;
  orchestralDocument?: OrchestralScoreDocument | null;
}): LegacyPartStaffLayout {
  const instrumentId = input.activeInstrument || "violin1";
  const document = input.orchestralDocument ?? null;

  if (document) {
    const instrument = findInstrumentByLegacyId(document, instrumentId);
    if (instrument && instrument.staffTemplates.length > 0) {
      return slotsFromTemplates(
        instrumentId,
        instrument.templateKey,
        instrument.staffTemplates
      );
    }
  }

  const fallback =
    FALLBACK_TEMPLATES[instrumentId] ??
    (TWO_STAFF_TEMPLATE_KEYS.has(instrumentId)
      ? grandStaffPair()
      : singleStaff("treble"));
  return slotsFromTemplates(instrumentId, instrumentId, fallback);
}

/** Optional routing context so Piano/Harp can honor NoteStaffAssignment + placements. */
export type PartNoteRoutingContext = {
  document: Pick<OrchestralScoreDocument, "staves">;
  routing: NoteRoutingState;
  crossStaffPlacements?: import("@/types/crossStaffPlacement").CrossStaffPlacementState | null;
};

function clefFromAssignedStaff(
  layout: LegacyPartStaffLayout,
  document: Pick<OrchestralScoreDocument, "staves">,
  staffId: StaffId
): LegacyPartClef | undefined {
  const staff = document.staves.find((slot) => slot.id === staffId);
  if (!staff) return undefined;
  return layout.staves.find((slot) => slot.staffIndex === staff.staffIndex)?.clef;
}

function isValidHeuristicAssignment(
  routing: NoteRoutingState,
  noteId: string
): boolean {
  const assignment = routing.assignments[noteId];
  if (!assignment || assignment.origin !== "heuristic") return false;
  if (assignment.heuristicVersion !== CURRENT_HEURISTIC_VERSION) return false;
  return !routing.staleHeuristicNoteIds.includes(asNoteId(noteId));
}

/**
 * Resolve the display staff clef from the Current Part topology.
 *
 * Piano/Harp order (must stay stable across re-renders):
 * 0. explicit CrossStaffPlacement (display override)
 * 1. explicit NoteStaffAssignment
 * 2. existing valid routing (heuristic assignment or note.staffClef)
 * 3. pitch-split heuristic — only when the note has no assignment yet
 * 4. primary staff fallback
 *
 * Pitch split must not move a note that already has an assignment or staffClef
 * just because pitch or the split threshold changed on a later render.
 */
export function resolveStaffClefForPartNote(
  note: Pick<Note, "id" | "pitch" | "velocity" | "staffClef"> | Pick<Note, "pitch" | "velocity" | "staffClef">,
  layout: LegacyPartStaffLayout,
  routingContext?: PartNoteRoutingContext | null
): LegacyPartClef {
  const primary = layout.staves[0]?.clef ?? "treble";
  if (!layout.isPaired) return primary;

  const noteId = "id" in note ? note.id : undefined;
  const routing = routingContext?.routing;
  const document = routingContext?.document;
  const placement =
    noteId && routingContext?.crossStaffPlacements
      ? routingContext.crossStaffPlacements.placements[noteId]
      : undefined;

  // 0. Explicit cross-staff display placement
  if (placement && document) {
    const clef = clefFromAssignedStaff(layout, document, placement.displayStaffId);
    if (clef) return clef;
  }

  const assignment = noteId && routing ? routing.assignments[noteId] : undefined;

  // 1. Explicit NoteStaffAssignment
  if (assignment?.origin === "explicit" && document) {
    const clef = clefFromAssignedStaff(layout, document, assignment.staffId);
    if (clef) return clef;
  }

  // 2. Existing valid routing
  if (noteId && routing && document && isValidHeuristicAssignment(routing, noteId)) {
    const clef = clefFromAssignedStaff(layout, document, routing.assignments[noteId]!.staffId);
    if (clef) return clef;
  }
  if (
    note.staffClef &&
    layout.staves.some((staff) => staff.clef === note.staffClef)
  ) {
    return note.staffClef;
  }

  // 3. Pitch-split heuristic — only when note has no assignment / sticky clef
  const splitClef = layout.staves[pianoSplitStaffIndex(note as Note)]?.clef;
  if (splitClef) return splitClef;

  // 4. Primary staff fallback
  return primary;
}

/** Pin a note onto the part's resolved staff clef. */
export function pinNoteClefForPartLayout(
  noteClef: string | undefined,
  layout: LegacyPartStaffLayout
): LegacyPartClef {
  return resolveStaffClefForPartNote(
    { pitch: "C4", velocity: 1, staffClef: noteClef as Note["staffClef"] },
    layout
  );
}
