/**
 * Phase 6.3 — Section playing mode (divisi / solo / a2 / tutti) interpretation.
 */

import type { InstrumentId, MeasureId } from "@/types/orchestralScore";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type {
  DivisiStructure,
  SectionPlayingMode,
} from "@/lib/instrumentTopology/divisiTypes";
import { normalizeSectionPlayingMode } from "@/lib/instrumentTopology/divisiTypes";
import { comparePositionsCanonical } from "@/lib/fullScoreGeneration/fingerprint";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { PlaybackDiagnostic } from "./diagnostics";

export function resolveSectionModeAtPosition(input: {
  instrumentId: InstrumentId;
  position: GlobalRationalPosition;
  divisiStructures?: readonly DivisiStructure[];
  measureOrder: readonly MeasureId[];
  diagnostics: PlaybackDiagnostic[];
}): SectionPlayingMode | undefined {
  if (!input.divisiStructures?.length) return undefined;

  let active: DivisiStructure | undefined;

  for (const structure of input.divisiStructures) {
    if (String(structure.instrumentId) !== String(input.instrumentId)) {
      continue;
    }
    const startCmp = comparePositionsCanonical(
      input.position,
      structure.start,
      input.measureOrder.map(String)
    );
    const endCmp = structure.end
      ? comparePositionsCanonical(
          input.position,
          structure.end,
          input.measureOrder.map(String)
        )
      : 1;
    if (startCmp < 0 || endCmp > 0) continue;

    if (
      !active ||
      comparePositionsCanonical(
        structure.start,
        active.start,
        input.measureOrder.map(String)
      ) >= 0
    ) {
      active = structure;
    }
  }

  return active ? normalizeSectionPlayingMode(active.mode) : undefined;
}

export function resolveExpressionTextTags(input: {
  expressiveMarks: ExpressiveMarkState | undefined;
  instrumentId: InstrumentId;
  globalStart: GlobalRationalPosition;
}): { techniqueTags: string[]; expressionTextTags: string[] } {
  const techniqueTags: string[] = [];
  const expressionTextTags: string[] = [];
  if (!input.expressiveMarks) {
    return { techniqueTags, expressionTextTags };
  }

  const notePos = normalizeRational(input.globalStart.position);

  for (const text of Object.values(input.expressiveMarks.expressionTexts)) {
    if (String(text.anchor.instrumentId) !== String(input.instrumentId)) {
      continue;
    }
    if (String(text.anchor.measureId) !== String(input.globalStart.measureId)) {
      continue;
    }
    const anchor = normalizeRational(text.anchor.position);
    if (
      anchor.numerator * notePos.denominator !==
      notePos.numerator * anchor.denominator
    ) {
      continue;
    }
    if (text.category === "technique") {
      techniqueTags.push(text.text);
    } else {
      expressionTextTags.push(text.text);
    }
  }

  techniqueTags.sort();
  expressionTextTags.sort();
  return { techniqueTags, expressionTextTags };
}
