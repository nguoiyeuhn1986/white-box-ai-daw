import type { ClefType, OrchestralScoreDocument } from "@/types/orchestralScore";
import { findInstrumentByLegacyId } from "@/lib/orchestralScore/selectors/documentSelectors";
import {
  TWO_STAFF_TEMPLATE_KEYS,
  grandStaffPair,
  singleStaff,
} from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import { pianoSplitStaffIndex } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { Note } from "@/types/music";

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

function asLegacyPartClef(clef: ClefType): LegacyPartClef {
  return clef;
}

function slotsFromTemplates(
  instrumentId: string,
  templateKey: string,
  templates: {
    staffIndex: number;
    defaultClef: ClefType;
    role: LegacyPartStaffSlot["role"];
  }[]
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
      role: template.role,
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

/**
 * Resolve the display staff from the Current Part topology.
 * Explicit grand-staff clefs take precedence; legacy notes without one use the
 * same pitch split as orchestral note-routing.
 */
export function resolveStaffClefForPartNote(
  note: Pick<Note, "pitch" | "velocity" | "staffClef">,
  layout: LegacyPartStaffLayout
): LegacyPartClef {
  const primary = layout.staves[0]?.clef ?? "treble";
  if (!layout.isPaired) return primary;

  if (note.staffClef === "treble" || note.staffClef === "bass") {
    return note.staffClef;
  }
  return layout.staves[pianoSplitStaffIndex(note as Note)]?.clef ?? primary;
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
