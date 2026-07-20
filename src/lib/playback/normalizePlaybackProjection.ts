/**
 * Phase 6.1 — Normalize playback projection for stable ordering and immutability.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { sortPlaybackDiagnostics } from "./diagnostics";
import type { PlaybackPerformanceEvent, PlaybackProjection } from "./types";

function normalizeEvent(event: PlaybackPerformanceEvent): PlaybackPerformanceEvent {
  if (event.kind === "chord") {
    return Object.freeze({
      ...event,
      start: normalizeRational(event.start),
      duration: normalizeRational(event.duration),
      sourceNoteIds: Object.freeze([...event.sourceNoteIds]),
      notes: Object.freeze(
        event.notes.map((n) =>
          Object.freeze({
            ...n,
            articulationState: Object.freeze({
              kinds: Object.freeze([...n.articulationState.kinds]),
            }),
          })
        )
      ),
      expressionState: Object.freeze({ ...event.expressionState }),
    });
  }
  if (event.kind === "percussion") {
    return Object.freeze({
      ...event,
      start: normalizeRational(event.start),
      duration: normalizeRational(event.duration),
      articulationState: Object.freeze({
        kinds: Object.freeze([...event.articulationState.kinds]),
      }),
      expressionState: Object.freeze({ ...event.expressionState }),
      soundingPitch: event.soundingPitch
        ? Object.freeze({ ...event.soundingPitch })
        : undefined,
    });
  }
  return Object.freeze({
    ...event,
    start: normalizeRational(event.start),
    duration: normalizeRational(event.duration),
    soundingPitch: Object.freeze({ ...event.soundingPitch }),
    articulationState: Object.freeze({
      kinds: Object.freeze([...event.articulationState.kinds]),
    }),
    expressionState: Object.freeze({ ...event.expressionState }),
  });
}

export function normalizePlaybackProjection(
  projection: PlaybackProjection
): PlaybackProjection {
  const events = Object.freeze(
    [...projection.events]
      .map(normalizeEvent)
      .sort((a, b) => {
        const cmp =
          a.start.numerator * b.start.denominator -
          b.start.numerator * a.start.denominator;
        if (cmp !== 0) return cmp < 0 ? -1 : 1;
        const idCmp = String(a.id).localeCompare(String(b.id));
        if (idCmp !== 0) return idCmp;
        return a.kind.localeCompare(b.kind);
      })
  );

  const controlEvents = Object.freeze(
    [...projection.controlEvents].sort((a, b) => {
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
    })
  );

  return Object.freeze({
    ...projection,
    range: Object.freeze({
      ...projection.range,
      start: Object.freeze({
        ...projection.range.start,
        position: normalizeRational(projection.range.start.position),
      }),
      end: Object.freeze({
        ...projection.range.end,
        position: normalizeRational(projection.range.end.position),
      }),
      startOffset: normalizeRational(projection.range.startOffset),
      endOffset: normalizeRational(projection.range.endOffset),
    }),
    tempoIndex: Object.freeze(
      [...projection.tempoIndex].map((entry) =>
        Object.freeze({
          ...entry,
          offset: normalizeRational(entry.offset),
          position: Object.freeze({
            ...entry.position,
            position: normalizeRational(entry.position.position),
          }),
        })
      )
    ),
    events,
    controlEvents,
    routing: Object.freeze({
      ...projection.routing,
      assignments: Object.freeze([...projection.routing.assignments]),
      noteTargets: Object.freeze({ ...projection.routing.noteTargets }),
    }),
    diagnostics: sortPlaybackDiagnostics(projection.diagnostics),
  });
}
