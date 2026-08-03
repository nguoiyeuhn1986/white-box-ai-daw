"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import {
  createFullScoreOverlayMetrics,
  getFullScoreInteractionServerSnapshot,
  getFullScoreInteractionSnapshot,
  resolveFullScoreSelectionOverlay,
  subscribeFullScoreInteraction,
  type FullScoreOverlayItem,
} from "@/lib/fullScoreInteraction";

const KIND_STYLE: Record<
  FullScoreOverlayItem["kind"],
  { fill: string; fillOpacity: number; stroke: string; strokeWidth: number; rx: number }
> = {
  note: {
    fill: "#555",
    fillOpacity: 0.15,
    stroke: "#333",
    strokeWidth: 1.5,
    rx: 4,
  },
  rest: {
    fill: "#555",
    fillOpacity: 0.12,
    stroke: "#333",
    strokeWidth: 1.5,
    rx: 3,
  },
  chord: {
    fill: "#555",
    fillOpacity: 0.12,
    stroke: "#333",
    strokeWidth: 1.5,
    rx: 4,
  },
  range: {
    fill: "#555",
    fillOpacity: 0.1,
    stroke: "#444",
    strokeWidth: 1,
    rx: 3,
  },
  caret: {
    fill: "#2563eb",
    fillOpacity: 0.9,
    stroke: "#1e3a5f",
    strokeWidth: 0,
    rx: 1,
  },
  anchor: {
    fill: "#555",
    fillOpacity: 0.08,
    stroke: "#2563eb",
    strokeWidth: 1.5,
    rx: 4,
  },
  focus: {
    fill: "#555",
    fillOpacity: 0.08,
    stroke: "#1e3a5f",
    strokeWidth: 1.5,
    rx: 4,
  },
};

type FullScoreSelectionOverlayProps = {
  /** Content-space size (pre-CSS-zoom), matching system surface. */
  width: number;
  height: number;
  /** Layout-stamped zoom — stale when mountedHits.zoom differs. */
  zoom: number;
  viewMode: "page" | "continuous";
};

/**
 * Cache-independent selection / caret overlay.
 * Sibling to orchestral surfaces under the CSS scale wrapper.
 * pointer-events: none — never blocks hit testing.
 */
export function FullScoreSelectionOverlay({
  width,
  height,
  zoom,
  viewMode,
}: FullScoreSelectionOverlayProps) {
  const snapshot = useSyncExternalStore(
    subscribeFullScoreInteraction,
    getFullScoreInteractionSnapshot,
    getFullScoreInteractionServerSnapshot
  );

  // Stable mutable bag for dev metrics — never setState; no setState-in-effect.
  const [metrics] = useState(createFullScoreOverlayMetrics);

  const resolved = useMemo(
    () =>
      resolveFullScoreSelectionOverlay({
        selection: snapshot.selection,
        caret: snapshot.caret,
        mountedHits: snapshot.mountedHits,
        expectedZoom: zoom,
        expectedViewMode: viewMode,
        metrics,
      }),
    [
      snapshot.selection,
      snapshot.caret,
      snapshot.mountedHits,
      zoom,
      viewMode,
      metrics,
    ]
  );

  const eventTargets = useMemo(
    () =>
      Object.values(snapshot.mountedHits.bySystemId)
        .flatMap((index) => index.boxes)
        .filter((box) => box.entityType === "note" || box.entityType === "rest"),
    [snapshot.mountedHits]
  );

  return (
    <svg
      aria-hidden
      data-full-score-selection-overlay="true"
      data-overlay-empty={resolved.items.length === 0 ? "true" : "false"}
      data-overlay-stale={resolved.discardedStale ? "true" : "false"}
      data-overlay-item-count={String(resolved.items.length)}
      data-semantic-hit-target-count={String(eventTargets.length)}
      data-range-universe-staff-ids={snapshot.rangeUniverse?.staffTopology
        .map((staff) => String(staff.staffId))
        .join(",")}
      className="pointer-events-none absolute left-0 top-0 z-[5]"
      width={Math.max(1, width)}
      height={Math.max(1, height)}
      style={{ overflow: "visible" }}
    >
      {eventTargets.map((box) => (
        <rect
          key={`hit:${box.systemId}:${box.entityType}:${box.eventId ?? box.entityId}`}
          data-full-score-hit-target="true"
          data-entity-type={box.entityType}
          data-event-id={box.eventId ?? box.entityId}
          data-note-id={box.noteIds?.[0] ? String(box.noteIds[0]) : undefined}
          data-staff-id={box.staffId ? String(box.staffId) : undefined}
          data-instrument-id={box.instrumentId ? String(box.instrumentId) : undefined}
          data-voice-id={box.voiceId ? String(box.voiceId) : undefined}
          data-measure-id={box.measureId ? String(box.measureId) : undefined}
          data-position={box.position ? `${box.position.numerator}/${box.position.denominator}` : undefined}
          x={box.bounds.x}
          y={box.bounds.y}
          width={Math.max(0, box.bounds.width)}
          height={Math.max(0, box.bounds.height)}
          fill="transparent"
          pointerEvents="none"
        />
      ))}
      {resolved.items.map((item) => {
        const style = KIND_STYLE[item.kind];
        return (
          <rect
            key={item.key}
            data-overlay-kind={item.kind}
            data-overlay-system-id={String(item.systemId)}
            data-overlay-layout-revision={item.layoutRevision}
            data-overlay-entity-id={item.entityId}
            x={item.bounds.x}
            y={item.bounds.y}
            width={Math.max(0, item.bounds.width)}
            height={Math.max(0, item.bounds.height)}
            rx={style.rx}
            fill={style.fill}
            fillOpacity={style.fillOpacity}
            stroke={style.stroke}
            strokeWidth={style.strokeWidth}
            pointerEvents="none"
          />
        );
      })}
    </svg>
  );
}
