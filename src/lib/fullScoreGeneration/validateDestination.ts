/**
 * Phase 5.1 — Destination validation (requireEmpty only).
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
  type GenerationDiagnostic,
} from "./diagnostics";
import { comparePositionsCanonical, slotKey } from "./fingerprint";
import type {
  GenerationDestinationScope,
  SerializableGenerationContext,
  ValidateRequestResult,
} from "./types";

function isPositionInRange(
  slot: { measureId: string; position: { numerator: number; denominator: number } },
  start: GenerationDestinationScope["start"],
  end: GenerationDestinationScope["end"],
  measureOrder: readonly string[]
): boolean {
  const afterStart =
    comparePositionsCanonical(slot, start, measureOrder) >= 0;
  const beforeEnd = comparePositionsCanonical(slot, end, measureOrder) < 0;
  return afterStart && beforeEnd;
}

export function validateGenerationDestination(
  destination: GenerationDestinationScope,
  context: SerializableGenerationContext
): ValidateRequestResult {
  const diagnostics: GenerationDiagnostic[] = [];
  const knownInstruments = new Set(context.instrumentIds.map(String));
  const measureOrder = context.measureIds.map(String);

  if (destination.existingContentPolicy !== "requireEmpty") {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_FEATURE_UNSUPPORTED,
        "error",
        "Only existingContentPolicy requireEmpty is supported in Phase 5.1",
        [String(destination.existingContentPolicy)]
      )
    );
  }

  if (!destination.instrumentIds || destination.instrumentIds.length === 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_INVALID,
        "error",
        "Destination instrumentIds must be non-empty",
        []
      )
    );
  }

  for (const id of destination.instrumentIds ?? []) {
    if (!knownInstruments.has(String(id))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_INVALID,
          "error",
          "Destination instrument is unknown in context",
          [String(id)]
        )
      );
    }
  }

  if (
    !measureOrder.includes(String(destination.start.measureId)) ||
    !measureOrder.includes(String(destination.end.measureId))
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_INVALID,
        "error",
        "Destination start/end measureId not found in timeline",
        [
          String(destination.start.measureId),
          String(destination.end.measureId),
        ]
      )
    );
  }

  if (
    comparePositionsCanonical(
      destination.start,
      destination.end,
      measureOrder
    ) >= 0
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_INVALID,
        "error",
        "Destination range must have start strictly before end",
        [
          String(destination.start.measureId),
          String(destination.end.measureId),
        ]
      )
    );
  }

  // Normalize rational shapes for comparison (side-effect free).
  void normalizeRational(destination.start.position);
  void normalizeRational(destination.end.position);

  if (destination.existingContentPolicy === "requireEmpty") {
    const destInstruments = new Set(
      (destination.instrumentIds ?? []).map(String)
    );
    const conflicts: string[] = [];
    for (const slot of context.occupiedSlots) {
      if (!destInstruments.has(String(slot.instrumentId))) continue;
      if (
        isPositionInRange(
          {
            measureId: String(slot.measureId),
            position: slot.position,
          },
          destination.start,
          destination.end,
          measureOrder
        )
      ) {
        conflicts.push(
          slotKey(
            String(slot.instrumentId),
            String(slot.measureId),
            slot.position
          )
        );
      }
    }
    if (conflicts.length > 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_NOT_EMPTY,
          "error",
          "Destination range contains existing content (requireEmpty)",
          conflicts.sort()
        )
      );
    }
  }

  const sorted = sortGenerationDiagnostics(diagnostics);
  return {
    ok: sorted.every((d) => d.severity !== "error"),
    diagnostics: sorted,
  };
}
