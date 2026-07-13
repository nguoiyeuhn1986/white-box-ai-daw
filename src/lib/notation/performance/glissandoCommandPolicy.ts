/**
 * Phase 2F.6F — Command availability for explicit glissando / portamento notation.
 * Current Part only; Full Score remains read-only.
 */

import type { Tracks } from "@/types/music";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  emptyPerformanceMarkState,
  SUPPORTED_GLISSANDO_KINDS,
  SUPPORTED_GLISSANDO_LINE_STYLES,
  SUPPORTED_GLISSANDO_TEXTS,
  type GlissandoKind,
  type GlissandoLineStyle,
  type GlissandoText,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type GlissandoCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type GlissandoCommandsAvailability = {
  addGlissando: GlissandoCommandState;
  addPortamento: GlissandoCommandState;
  remove: GlissandoCommandState;
  lineStyle: Record<GlissandoLineStyle, GlissandoCommandState>;
  text: Record<GlissandoText, GlissandoCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  hasSelectedGlissando: boolean;
  pairAvailable: boolean;
};

export type ResolveGlissandoCommandsInput = {
  layoutMode: ScoreLayoutMode;
  selectedNoteIds: readonly string[];
  selectedGlissandoId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  performanceMarks?: PerformanceMarkState | null;
  tracks?: Tracks | null;
  activeInstrument?: string | null;
};

function disabled(tooltip: string, reason: string): GlissandoCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsGlissando(
  marks: PerformanceMarkState,
  selectedNoteIds: readonly string[]
): boolean {
  if (selectedNoteIds.length === 0) return false;
  const selected = new Set(selectedNoteIds.map(String));
  for (const mark of Object.values(marks.glissandos)) {
    if (
      selected.has(String(mark.fromNoteId)) ||
      selected.has(String(mark.toNoteId))
    ) {
      return true;
    }
  }
  return false;
}

export function resolveGlissandoCommands(
  input: ResolveGlissandoCommandsInput
): GlissandoCommandsAvailability {
  const marks =
    input.performanceMarks ??
    input.orchestralDocument?.performanceMarks ??
    emptyPerformanceMarkState();
  const selectedId = input.selectedGlissandoId
    ? String(input.selectedGlissandoId)
    : null;
  const hasSelectedGlissando = Boolean(
    selectedId && marks.glissandos[selectedId]
  );
  const partEditable =
    input.layoutMode === "part" && input.scoreEditorFocused;

  const makeAllDisabled = (reason: string): GlissandoCommandsAvailability => {
    const lineStyle = {} as Record<GlissandoLineStyle, GlissandoCommandState>;
    const text = {} as Record<GlissandoText, GlissandoCommandState>;
    for (const entry of SUPPORTED_GLISSANDO_LINE_STYLES) {
      lineStyle[entry] = disabled(`Line style: ${entry}`, reason);
    }
    for (const entry of SUPPORTED_GLISSANDO_TEXTS) {
      text[entry] = disabled(`Text: ${entry}`, reason);
    }
    return {
      addGlissando: disabled("Add glissando", reason),
      addPortamento: disabled("Add portamento", reason),
      remove: disabled("Remove glissando", reason),
      lineStyle,
      text,
      anyEnabled: false,
      shortcutsEnabled: false,
      hasSelectedGlissando,
      pairAvailable: false,
    };
  };

  if (!partEditable) {
    return makeAllDisabled(
      input.layoutMode === "full"
        ? "Full Score is read-only"
        : "Score editor is not focused"
    );
  }

  const selectionCount = new Set(input.selectedNoteIds.map(String)).size;
  const pairAvailable = selectionCount === 2;
  const hasIntersecting = selectionIntersectsGlissando(
    marks,
    input.selectedNoteIds
  );
  const canMutate = hasSelectedGlissando || hasIntersecting;

  const lineStyle = {} as Record<GlissandoLineStyle, GlissandoCommandState>;
  for (const entry of SUPPORTED_GLISSANDO_LINE_STYLES) {
    lineStyle[entry] = canMutate
      ? { enabled: true, tooltip: `Line style: ${entry}` }
      : disabled(
          `Line style: ${entry}`,
          "Select a glissando or its endpoints to change line style"
        );
  }

  const text = {} as Record<GlissandoText, GlissandoCommandState>;
  for (const entry of SUPPORTED_GLISSANDO_TEXTS) {
    text[entry] = canMutate
      ? { enabled: true, tooltip: `Text: ${entry}` }
      : disabled(
          `Text: ${entry}`,
          "Select a glissando or its endpoints to change text"
        );
  }

  const addGlissando = pairAvailable
    ? { enabled: true, tooltip: "Add glissando" }
    : disabled(
        "Add glissando",
        "Select exactly two notes to add a glissando"
      );
  const addPortamento = pairAvailable
    ? { enabled: true, tooltip: "Add portamento" }
    : disabled(
        "Add portamento",
        "Select exactly two notes to add a portamento"
      );
  const remove: GlissandoCommandState = canMutate
    ? { enabled: true, tooltip: "Remove glissando" }
    : disabled(
        "Remove glissando",
        "Select a glissando or its endpoints to remove"
      );

  const anyEnabled =
    addGlissando.enabled ||
    addPortamento.enabled ||
    remove.enabled ||
    Object.values(lineStyle).some((entry) => entry.enabled) ||
    Object.values(text).some((entry) => entry.enabled);

  return {
    addGlissando,
    addPortamento,
    remove,
    lineStyle,
    text,
    anyEnabled,
    shortcutsEnabled: partEditable && anyEnabled,
    hasSelectedGlissando,
    pairAvailable,
  };
}

export function listGlissandoInsertCommands(): {
  kind: GlissandoKind;
  label: string;
}[] {
  return SUPPORTED_GLISSANDO_KINDS.map((kind) => ({
    kind,
    label: kind === "glissando" ? "Add Glissando" : "Add Portamento",
  }));
}

export function listGlissandoLineStyleCommands(): {
  lineStyle: GlissandoLineStyle;
  label: string;
}[] {
  return SUPPORTED_GLISSANDO_LINE_STYLES.map((lineStyle) => ({
    lineStyle,
    label: lineStyle === "straight" ? "Style Straight" : "Style Wavy",
  }));
}

export function listGlissandoTextCommands(): {
  text: GlissandoText;
  label: string;
}[] {
  return SUPPORTED_GLISSANDO_TEXTS.map((text) => ({
    text,
    label:
      text === "none"
        ? "Text None"
        : text === "gliss."
          ? "Text gliss."
          : "Text port.",
  }));
}
