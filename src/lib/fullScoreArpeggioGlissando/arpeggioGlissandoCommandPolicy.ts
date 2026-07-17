/**
 * Phase 3G.7 — Full Score arpeggio / glissando command availability.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  SUPPORTED_ARPEGGIO_DIRECTIONS,
  SUPPORTED_ARPEGGIO_STYLES,
  SUPPORTED_GLISSANDO_KINDS,
  SUPPORTED_GLISSANDO_LINE_STYLES,
  SUPPORTED_GLISSANDO_TEXTS,
  emptyPerformanceMarkState,
  type ArpeggioDirection,
  type ArpeggioStyle,
  type GlissandoKind,
  type GlissandoLineStyle,
  type GlissandoText,
} from "@/types/performanceMarks";
import type { Tracks } from "@/types/music";
import { resolveFullScoreArpeggioGlissandoTarget } from "./resolveFullScoreArpeggioGlissandoTarget";

export type FullScoreArpeggioGlissandoCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreArpeggioCommandAvailability = {
  add: Record<ArpeggioStyle, FullScoreArpeggioGlissandoCommandState>;
  remove: FullScoreArpeggioGlissandoCommandState;
  direction: Record<ArpeggioDirection, FullScoreArpeggioGlissandoCommandState>;
  style: Record<ArpeggioStyle, FullScoreArpeggioGlissandoCommandState>;
  spansStaves: FullScoreArpeggioGlissandoCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  hasSelectedArpeggio: boolean;
  chordAvailable: boolean;
};

export type FullScoreGlissandoCommandAvailability = {
  add: Record<GlissandoKind, FullScoreArpeggioGlissandoCommandState>;
  remove: FullScoreArpeggioGlissandoCommandState;
  lineStyle: Record<GlissandoLineStyle, FullScoreArpeggioGlissandoCommandState>;
  text: Record<GlissandoText, FullScoreArpeggioGlissandoCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  hasSelectedGlissando: boolean;
  pairAvailable: boolean;
};

function disabled(
  tooltip: string,
  reason: string
): FullScoreArpeggioGlissandoCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreArpeggioGlissandoCommandState {
  return { enabled: true, tooltip };
}

export function resolveFullScoreArpeggioCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  selectedArpeggioId?: string | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreArpeggioCommandAvailability {
  const marks =
    input.orchestralDocument?.performanceMarks ?? emptyPerformanceMarkState();

  const makeDisabled = (reason: string): FullScoreArpeggioCommandAvailability => {
    const add = {} as Record<ArpeggioStyle, FullScoreArpeggioGlissandoCommandState>;
    const direction = {} as Record<
      ArpeggioDirection,
      FullScoreArpeggioGlissandoCommandState
    >;
    const style = {} as Record<ArpeggioStyle, FullScoreArpeggioGlissandoCommandState>;
    for (const entry of SUPPORTED_ARPEGGIO_STYLES) {
      add[entry] = disabled(
        entry === "normal" ? "Add arpeggio" : "Add rolled chord",
        reason
      );
      style[entry] = disabled(`Style: ${entry}`, reason);
    }
    for (const entry of SUPPORTED_ARPEGGIO_DIRECTIONS) {
      direction[entry] = disabled(`Direction: ${entry}`, reason);
    }
    return {
      add,
      remove: disabled("Remove arpeggio", reason),
      direction,
      style,
      spansStaves: disabled("Span paired staves", reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      hasSelectedArpeggio: false,
      chordAvailable: false,
    };
  };

  if (input.layoutMode !== "full") return makeDisabled("Full Score only");
  if (input.textOrInspectorFocused) {
    return makeDisabled("Text focus blocks arpeggio commands");
  }

  const target = resolveFullScoreArpeggioGlissandoTarget({
    interaction: input.interaction,
    tracks: input.tracks,
    document: input.orchestralDocument,
  });

  const hasArpeggioSelection =
    target.selectedPerformanceMark?.markType === "arpeggio" ||
    (input.selectedArpeggioId != null &&
      Boolean(marks.arpeggios[String(input.selectedArpeggioId)]));

  const intersecting =
    target.noteIds.length > 0 &&
    Object.values(marks.arpeggios).some((mark) =>
      mark.targetNoteIds.some((id) =>
        target.noteIds.some((n) => String(n) === String(id))
      )
    );
  const canMutate = hasArpeggioSelection || intersecting;

  const add = {} as Record<ArpeggioStyle, FullScoreArpeggioGlissandoCommandState>;
  for (const entry of SUPPORTED_ARPEGGIO_STYLES) {
    const tooltip = entry === "normal" ? "Add arpeggio" : "Add rolled chord";
    add[entry] = target.arpeggioAvailable
      ? enabled(tooltip)
      : disabled(
          tooltip,
          target.mixedInstrument
            ? "Arpeggio requires one instrument"
            : "Select a same-onset chord (≥2 notes)"
        );
  }

  const direction = {} as Record<
    ArpeggioDirection,
    FullScoreArpeggioGlissandoCommandState
  >;
  for (const entry of SUPPORTED_ARPEGGIO_DIRECTIONS) {
    direction[entry] = canMutate
      ? enabled(`Direction: ${entry}`)
      : disabled(`Direction: ${entry}`, "No arpeggio selected");
  }

  const style = {} as Record<ArpeggioStyle, FullScoreArpeggioGlissandoCommandState>;
  for (const entry of SUPPORTED_ARPEGGIO_STYLES) {
    style[entry] = canMutate
      ? enabled(`Style: ${entry}`)
      : disabled(`Style: ${entry}`, "No arpeggio selected");
  }

  const remove = canMutate
    ? enabled("Remove selected arpeggio")
    : disabled("Remove arpeggio", "No arpeggio selected");

  const spansStaves = canMutate
    ? enabled("Span paired staves")
    : disabled("Span paired staves", "No arpeggio selected");

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    remove.enabled ||
    Object.values(direction).some((c) => c.enabled) ||
    Object.values(style).some((c) => c.enabled) ||
    spansStaves.enabled;

  return {
    add,
    remove,
    direction,
    style,
    spansStaves,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    hasSelectedArpeggio: hasArpeggioSelection,
    chordAvailable: target.arpeggioAvailable,
  };
}

export function resolveFullScoreGlissandoCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  selectedGlissandoId?: string | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreGlissandoCommandAvailability {
  const marks =
    input.orchestralDocument?.performanceMarks ?? emptyPerformanceMarkState();

  const makeDisabled = (
    reason: string
  ): FullScoreGlissandoCommandAvailability => {
    const add = {} as Record<GlissandoKind, FullScoreArpeggioGlissandoCommandState>;
    const lineStyle = {} as Record<
      GlissandoLineStyle,
      FullScoreArpeggioGlissandoCommandState
    >;
    const text = {} as Record<GlissandoText, FullScoreArpeggioGlissandoCommandState>;
    for (const kind of SUPPORTED_GLISSANDO_KINDS) {
      add[kind] = disabled(
        kind === "glissando" ? "Add glissando" : "Add portamento",
        reason
      );
    }
    for (const entry of SUPPORTED_GLISSANDO_LINE_STYLES) {
      lineStyle[entry] = disabled(`Line style: ${entry}`, reason);
    }
    for (const entry of SUPPORTED_GLISSANDO_TEXTS) {
      text[entry] = disabled(`Text: ${entry}`, reason);
    }
    return {
      add,
      remove: disabled("Remove glissando", reason),
      lineStyle,
      text,
      anyEnabled: false,
      shortcutsEnabled: false,
      hasSelectedGlissando: false,
      pairAvailable: false,
    };
  };

  if (input.layoutMode !== "full") return makeDisabled("Full Score only");
  if (input.textOrInspectorFocused) {
    return makeDisabled("Text focus blocks glissando commands");
  }

  const target = resolveFullScoreArpeggioGlissandoTarget({
    interaction: input.interaction,
    tracks: input.tracks,
    document: input.orchestralDocument,
  });

  const hasGlissandoSelection =
    target.selectedPerformanceMark?.markType === "glissando" ||
    (input.selectedGlissandoId != null &&
      Boolean(marks.glissandos[String(input.selectedGlissandoId)]));

  const intersecting =
    target.noteIds.length > 0 &&
    Object.values(marks.glissandos).some(
      (mark) =>
        target.noteIds.some((n) => String(n) === String(mark.fromNoteId)) ||
        target.noteIds.some((n) => String(n) === String(mark.toNoteId))
    );
  const canMutate = hasGlissandoSelection || intersecting;

  const add = {} as Record<GlissandoKind, FullScoreArpeggioGlissandoCommandState>;
  for (const kind of SUPPORTED_GLISSANDO_KINDS) {
    const tooltip = kind === "glissando" ? "Add glissando" : "Add portamento";
    add[kind] = target.glissandoAvailable
      ? enabled(tooltip)
      : disabled(
          tooltip,
          target.mixedInstrument
            ? "Glissando requires one instrument"
            : "Select exactly two ordered notes"
        );
  }

  const lineStyle = {} as Record<
    GlissandoLineStyle,
    FullScoreArpeggioGlissandoCommandState
  >;
  for (const entry of SUPPORTED_GLISSANDO_LINE_STYLES) {
    lineStyle[entry] = canMutate
      ? enabled(`Line style: ${entry}`)
      : disabled(`Line style: ${entry}`, "No glissando selected");
  }

  const text = {} as Record<GlissandoText, FullScoreArpeggioGlissandoCommandState>;
  for (const entry of SUPPORTED_GLISSANDO_TEXTS) {
    text[entry] = canMutate
      ? enabled(`Text: ${entry}`)
      : disabled(`Text: ${entry}`, "No glissando selected");
  }

  const remove = canMutate
    ? enabled("Remove selected glissando")
    : disabled("Remove glissando", "No glissando selected");

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    remove.enabled ||
    Object.values(lineStyle).some((c) => c.enabled) ||
    Object.values(text).some((c) => c.enabled);

  return {
    add,
    remove,
    lineStyle,
    text,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    hasSelectedGlissando: hasGlissandoSelection,
    pairAvailable: target.glissandoAvailable,
  };
}
