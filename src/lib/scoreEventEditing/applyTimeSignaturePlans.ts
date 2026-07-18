/**
 * Phase 3I.2 — Apply time-signature set/remove plans to CommandBusHistoryState.
 * Pure relative to Zustand; mutates via immutable copies only.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import type { TimeSignatureChangePlanDetails } from "./planTimeSignatureChange";
import type { RemoveTimeSignaturePlanDetails } from "./planRemoveTimeSignature";

function cloneTracks(
  tracks: CommandBusHistoryState["tracks"]
): CommandBusHistoryState["tracks"] {
  return {
    strings: tracks.strings.map((n) => ({ ...n })),
    woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
    brass: tracks.brass.map((n) => ({ ...n })),
    percussion: tracks.percussion.map((n) => ({ ...n })),
  };
}

export function applyTimeSignatureChangePlan(
  state: CommandBusHistoryState,
  details: TimeSignatureChangePlanDetails
): CommandBusHistoryState {
  let timeSignatureEvents = state.scoreEvents.timeSignatureEvents.map((e) => ({
    ...e,
    position: { ...e.position },
    additiveGrouping: e.additiveGrouping ? [...e.additiveGrouping] : undefined,
    beatGrouping: e.beatGrouping ? [...e.beatGrouping] : undefined,
  }));

  for (const mutation of details.meterMutations) {
    if (mutation.kind === "remove") {
      timeSignatureEvents = timeSignatureEvents.filter(
        (e) => e.id !== String(mutation.eventId)
      );
      continue;
    }
    if (mutation.kind === "update") {
      timeSignatureEvents = timeSignatureEvents.map((e) =>
        e.id === String(mutation.eventId)
          ? {
              ...e,
              position: {
                measureId: mutation.legacyMeasureId,
                beat: 0,
              },
              numerator: mutation.numerator,
              denominator: mutation.denominator,
              additiveGrouping: mutation.additiveGrouping
                ? [...mutation.additiveGrouping]
                : undefined,
              beatGrouping: mutation.beatGrouping
                ? [...mutation.beatGrouping]
                : undefined,
            }
          : e
      );
      continue;
    }
    // create
    timeSignatureEvents = [
      ...timeSignatureEvents,
      {
        id: String(mutation.eventId),
        position: { measureId: mutation.legacyMeasureId, beat: 0 },
        numerator: mutation.numerator,
        denominator: mutation.denominator,
        additiveGrouping: mutation.additiveGrouping
          ? [...mutation.additiveGrouping]
          : undefined,
        beatGrouping: mutation.beatGrouping
          ? [...mutation.beatGrouping]
          : undefined,
      },
    ];
  }

  // Sort by legacy measure index then beat
  timeSignatureEvents = [...timeSignatureEvents].sort((a, b) => {
    const ma = Number(String(a.position.measureId).replace(/^m/, "")) || 0;
    const mb = Number(String(b.position.measureId).replace(/^m/, "")) || 0;
    if (ma !== mb) return ma - mb;
    return a.position.beat - b.position.beat;
  });

  const tracks = cloneTracks(state.tracks);
  for (const remap of details.noteRemaps) {
    const list = tracks[remap.track];
    const idx = list.findIndex((n) => n.id === remap.noteId);
    if (idx >= 0) {
      list[idx] = { ...list[idx]!, time: remap.toTime };
    }
  }

  let expressiveMarks = state.expressiveMarks;
  if (details.anchorRemaps.length > 0) {
    const next = {
      ...(state.expressiveMarks ?? emptyExpressiveMarkState()),
      articulations: {
        ...(state.expressiveMarks ?? emptyExpressiveMarkState()).articulations,
      },
      dynamics: {
        ...(state.expressiveMarks ?? emptyExpressiveMarkState()).dynamics,
      },
      hairpins: {
        ...(state.expressiveMarks ?? emptyExpressiveMarkState()).hairpins,
      },
      expressionTexts: {
        ...(state.expressiveMarks ?? emptyExpressiveMarkState()).expressionTexts,
      },
    };
    for (const remap of details.anchorRemaps) {
      if (remap.entityType === "dynamic") {
        const mark = next.dynamics[remap.entityId];
        if (mark) {
          next.dynamics[remap.entityId] = {
            ...mark,
            anchor: {
              ...mark.anchor,
              measureId: remap.to.measureId,
              position: { ...remap.to.position },
            },
          };
        }
      } else if (remap.entityType === "expressionText") {
        const mark = next.expressionTexts[remap.entityId];
        if (mark) {
          next.expressionTexts[remap.entityId] = {
            ...mark,
            anchor: {
              ...mark.anchor,
              measureId: remap.to.measureId,
              position: { ...remap.to.position },
            },
          };
        }
      } else if (remap.entityType === "hairpin") {
        const span = next.hairpins[remap.entityId];
        if (span && remap.field === "start") {
          next.hairpins[remap.entityId] = {
            ...span,
            start: {
              ...span.start,
              measureId: remap.to.measureId,
              position: { ...remap.to.position },
            },
          };
        } else if (span && remap.field === "end") {
          next.hairpins[remap.entityId] = {
            ...span,
            end: {
              ...span.end,
              measureId: remap.to.measureId,
              position: { ...remap.to.position },
            },
          };
        }
      }
    }
    expressiveMarks = next;
  }

  // Sync timeline measure timeSignature fields from events (no measure create/delete).
  let timeline = state.timeline;
  if (timeline) {
    const meterMap = buildEffectiveMeterMap(
      timeline,
      { ...state.scoreEvents, timeSignatureEvents },
      "4/4"
    );
    timeline = {
      measures: timeline.measures.map((m) => {
        const ts = meterMap.get(m.id);
        if (!ts) return m;
        // Preserve implicit pickup measures' structural role; still update
        // displayed timeSignature metadata when present.
        return {
          ...m,
          timeSignature: {
            numerator: ts.numerator,
            denominator: ts.denominator,
          },
        };
      }),
    };
  }

  const nextState: CommandBusHistoryState = {
    ...state,
    tracks,
    timeline,
    scoreEvents: {
      ...state.scoreEvents,
      timeSignatureEvents,
    },
    expressiveMarks,
    // Beam overrides / tuplet metadata preserved by reference (no rewrite).
  };
  nextState.engravingMetaFingerprint =
    computeEngravingMetaFingerprint(nextState);
  return nextState;
}

export function applyRemoveTimeSignaturePlan(
  state: CommandBusHistoryState,
  details: RemoveTimeSignaturePlanDetails
): CommandBusHistoryState {
  const timeSignatureEvents = state.scoreEvents.timeSignatureEvents.filter(
    (e) => e.id !== String(details.removedEventId)
  );

  let timeline = state.timeline;
  if (timeline) {
    const meterMap = buildEffectiveMeterMap(
      timeline,
      { ...state.scoreEvents, timeSignatureEvents },
      "4/4"
    );
    timeline = {
      measures: timeline.measures.map((m) => {
        const ts = meterMap.get(m.id);
        if (!ts) return m;
        return {
          ...m,
          timeSignature: {
            numerator: ts.numerator,
            denominator: ts.denominator,
          },
        };
      }),
    };
  }

  const nextState: CommandBusHistoryState = {
    ...state,
    timeline,
    scoreEvents: {
      ...state.scoreEvents,
      timeSignatureEvents,
    },
  };
  nextState.engravingMetaFingerprint =
    computeEngravingMetaFingerprint(nextState);
  return nextState;
}
