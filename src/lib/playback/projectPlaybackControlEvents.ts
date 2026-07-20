/**
 * Phase 6.1 — Control-event projection (dynamics, hairpins, pedal, techniques, changes).
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  convertGlobalPositionToAbsoluteRational,
} from "@/lib/structuralEditing/timelineRemap";
import { comparePositionsCanonical } from "@/lib/fullScoreGeneration/fingerprint";
import {
  asPlaybackControlEventId,
} from "./identity";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type {
  PlaybackControlEvent,
  PlaybackDocumentSnapshot,
  ResolvedPlaybackRange,
} from "./types";

function anchorToGlobal(
  anchor: {
    measureId: MeasureId;
    position: import("@/types/scorePosition").Rational;
  }
): GlobalRationalPosition {
  return {
    measureId: anchor.measureId,
    position: normalizeRational(anchor.position),
  };
}

function offsetFor(
  position: GlobalRationalPosition,
  topology: TimelineDurationTopology
): import("@/types/scorePosition").Rational | null {
  const abs = convertGlobalPositionToAbsoluteRational(position, topology);
  return abs.ok ? normalizeRational(abs.absolute.absolute) : null;
}

function withinRange(
  position: GlobalRationalPosition,
  range: ResolvedPlaybackRange,
  topology: TimelineDurationTopology,
  measureOrder: readonly MeasureId[]
): boolean {
  const startCmp = comparePositionsCanonical(
    position,
    range.start,
    measureOrder.map(String)
  );
  const endCmp = comparePositionsCanonical(
    position,
    range.end,
    measureOrder.map(String)
  );
  return startCmp >= 0 && endCmp <= 0;
}

export function projectPlaybackControlEvents(input: {
  snapshot: PlaybackDocumentSnapshot;
  topology: TimelineDurationTopology;
  resolvedRange: ResolvedPlaybackRange;
  measureOrder: readonly MeasureId[];
}): {
  controlEvents: readonly PlaybackControlEvent[];
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const events: PlaybackControlEvent[] = [];
  const expressive = input.snapshot.expressiveMarks;
  const performance = input.snapshot.performanceMarks;
  const changes = input.snapshot.instrumentChanges ?? [];

  if (expressive) {
    for (const dyn of Object.values(expressive.dynamics).sort((a, b) =>
      String(a.id).localeCompare(String(b.id))
    )) {
      const anchor = anchorToGlobal(dyn.anchor);
      if (
        !withinRange(
          anchor,
          input.resolvedRange,
          input.topology,
          input.measureOrder
        )
      ) {
        continue;
      }
      const off = offsetFor(anchor, input.topology);
      if (!off) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONTROL_EVENT_INVALID,
            "warning",
            `Dynamic "${String(dyn.id)}" anchor invalid`,
            [String(dyn.id)]
          )
        );
        continue;
      }
      events.push(
        Object.freeze({
          controlKind: "dynamic" as const,
          id: asPlaybackControlEventId(`pb-ctrl-dyn-${String(dyn.id)}`),
          instrumentId: dyn.anchor.instrumentId,
          staffId: dyn.anchor.staffId,
          anchor,
          offset: off,
          kind: dyn.kind,
        })
      );
    }

    for (const hp of Object.values(expressive.hairpins).sort((a, b) =>
      String(a.id).localeCompare(String(b.id))
    )) {
      const start = anchorToGlobal(hp.start);
      const end = anchorToGlobal(hp.end);
      const startOff = offsetFor(start, input.topology);
      const endOff = offsetFor(end, input.topology);
      if (!startOff || !endOff) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONTROL_EVENT_INVALID,
            "warning",
            `Hairpin "${String(hp.id)}" span invalid`,
            [String(hp.id)]
          )
        );
        continue;
      }
      if (
        comparePositionsCanonical(end, start, input.measureOrder.map(String)) <=
        0
      ) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONTROL_EVENT_INVALID,
            "warning",
            `Hairpin "${String(hp.id)}" end precedes start`,
            [String(hp.id)]
          )
        );
        continue;
      }
      events.push(
        Object.freeze({
          controlKind: "hairpin" as const,
          id: asPlaybackControlEventId(`pb-ctrl-hp-${String(hp.id)}`),
          instrumentId: hp.instrumentId,
          staffId: hp.staffId,
          kind: hp.kind,
          start,
          end,
          startOffset: startOff,
          endOffset: endOff,
        })
      );
    }

    for (const text of Object.values(expressive.expressionTexts).sort((a, b) =>
      String(a.id).localeCompare(String(b.id))
    )) {
      if (text.category !== "technique") continue;
      const anchor = anchorToGlobal(text.anchor);
      if (
        !withinRange(
          anchor,
          input.resolvedRange,
          input.topology,
          input.measureOrder
        )
      ) {
        continue;
      }
      const off = offsetFor(anchor, input.topology);
      if (!off) continue;
      events.push(
        Object.freeze({
          controlKind: "technique" as const,
          id: asPlaybackControlEventId(`pb-ctrl-tech-${String(text.id)}`),
          instrumentId: text.anchor.instrumentId,
          staffId: text.anchor.staffId,
          anchor,
          offset: off,
          text: text.text,
        })
      );
    }
  }

  if (performance) {
    for (const pedal of Object.values(performance.pedals).sort((a, b) =>
      String(a.id).localeCompare(String(b.id))
    )) {
      const start = anchorToGlobal(pedal.start);
      const end = anchorToGlobal(pedal.end);
      const startOff = offsetFor(start, input.topology);
      const endOff = offsetFor(end, input.topology);
      if (!startOff || !endOff) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CONTROL_EVENT_INVALID,
            "warning",
            `Pedal span "${String(pedal.id)}" invalid`,
            [String(pedal.id)]
          )
        );
        continue;
      }
      events.push(
        Object.freeze({
          controlKind: "pedal" as const,
          id: asPlaybackControlEventId(`pb-ctrl-ped-${String(pedal.id)}`),
          instrumentId: pedal.instrumentId,
          staffId: pedal.staffId,
          kind: pedal.kind,
          start,
          end,
          startOffset: startOff,
          endOffset: endOff,
        })
      );
    }

    for (const mark of [
      ...Object.values(performance.tremolos),
      ...Object.values(performance.arpeggios),
      ...Object.values(performance.glissandos),
      ...Object.values(performance.ottavas),
    ]) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_FEATURE_UNSUPPORTED,
          "info",
          `Performance mark "${String((mark as { id: string }).id)}" not projected in Phase 6.1`,
          [String((mark as { id: string }).id)]
        )
      );
    }
  }

  for (const change of [...changes].sort((a, b) =>
    String(a.id).localeCompare(String(b.id))
  )) {
    const anchor: GlobalRationalPosition = {
      measureId: change.measureId,
      position: normalizeRational(change.position),
    };
    if (
      !withinRange(
        anchor,
        input.resolvedRange,
        input.topology,
        input.measureOrder
      )
    ) {
      continue;
    }
    const off = offsetFor(anchor, input.topology);
    if (!off) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INSTRUMENT_CHANGE_INVALID,
          "warning",
          `Instrument change "${String(change.id)}" anchor invalid`,
          [String(change.id)]
        )
      );
      continue;
    }
    events.push(
      Object.freeze({
        controlKind: "instrumentChange" as const,
        id: asPlaybackControlEventId(`pb-ctrl-ic-${String(change.id)}`),
        projectInstrumentId: change.projectInstrumentId,
        anchor,
        offset: off,
        fromRegistryInstrumentId: String(change.fromRegistryInstrumentId),
        toRegistryInstrumentId: String(change.toRegistryInstrumentId),
        sourceChangeEventId: String(change.id),
      })
    );
  }

  const sorted = [...events].sort((a, b) => {
    const ao =
      "offset" in a
        ? a.offset
        : "startOffset" in a
          ? a.startOffset
          : { numerator: 0, denominator: 1 };
    const bo =
      "offset" in b
        ? b.offset
        : "startOffset" in b
          ? b.startOffset
          : { numerator: 0, denominator: 1 };
    const cmp =
      ao.numerator * bo.denominator - bo.numerator * ao.denominator;
    if (cmp !== 0) return cmp < 0 ? -1 : 1;
    return String(a.id).localeCompare(String(b.id));
  });

  return {
    controlEvents: Object.freeze(sorted),
    diagnostics,
  };
}
