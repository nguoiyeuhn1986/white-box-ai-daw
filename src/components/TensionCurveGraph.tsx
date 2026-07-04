"use client";

import type { TensionCurveAnalysis, TensionMarkerKind } from "@/types/tensionCurve";
import { TIMELINE_MEASURE_WIDTH } from "@/lib/timelineLayout";

const GRAPH_HEIGHT = 88;
const PAD_TOP = 18;
const PAD_BOTTOM = 8;

const MARKER_STYLES: Record<
  TensionMarkerKind,
  { color: string; label: string; short: string }
> = {
  build_up: { color: "#ffd166", label: "Build-up", short: "▲" },
  climax: { color: "#ff764d", label: "Climax", short: "★" },
  release: { color: "#6ecbf5", label: "Release", short: "▼" },
  cadence: { color: "#7c3aed", label: "Cadence", short: "◆" },
};

interface TensionCurveGraphProps {
  analysis: TensionCurveAnalysis;
  measureWidth?: number;
  activeMeasure: number | null;
  onSelectMeasure: (measure: number) => void;
  onRegenerateMeasure?: (measure: number) => void;
}

export function TensionCurveGraph({
  analysis,
  measureWidth = TIMELINE_MEASURE_WIDTH,
  activeMeasure,
  onSelectMeasure,
  onRegenerateMeasure,
}: TensionCurveGraphProps) {
  const { points, measureCount } = analysis;
  const gap = 2;
  const colWidth = measureWidth + gap;
  const width = measureCount * colWidth + 12;
  const plotH = GRAPH_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const xAt = (measure: number) => measure * colWidth + colWidth / 2 + 6;

  const yAt = (tension: number) =>
    PAD_TOP + plotH - (tension / 100) * plotH;

  const linePath =
    points.length > 0
      ? points
          .map((p, i) => {
            const cmd = i === 0 ? "M" : "L";
            return `${cmd} ${xAt(p.measure)} ${yAt(p.musicalTension)}`;
          })
          .join(" ")
      : "";

  const areaPath =
    points.length > 0
      ? `${linePath} L ${xAt(points[points.length - 1]!.measure)} ${PAD_TOP + plotH} L ${xAt(points[0]!.measure)} ${PAD_TOP + plotH} Z`
      : "";

  return (
    <div style={{ width, minWidth: "100%" }}>
      <svg
        width={width}
        height={GRAPH_HEIGHT}
        className="block"
        role="img"
        aria-label="Musical tension curve"
      >
        <defs>
          <linearGradient id="tensionFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff764d" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        {[25, 50, 75].map((tick) => (
          <line
            key={tick}
            x1={6}
            y1={yAt(tick)}
            x2={width}
            y2={yAt(tick)}
            stroke="#2a2a2a"
            strokeWidth={1}
            strokeDasharray="4 4"
          />
        ))}

        {areaPath && <path d={areaPath} fill="url(#tensionFill)" />}

        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#ff764d"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}

        {points.map((p) => {
          const x = xAt(p.measure);
          const y = yAt(p.musicalTension);
          const selected = activeMeasure === p.measure;
          const primaryMarker = p.markers[0];

          return (
            <g key={p.measure}>
              <circle
                cx={x}
                cy={y}
                r={selected ? 5 : p.isWeak ? 4 : 3}
                fill={p.isWeak ? "#444" : "#ff764d"}
                stroke={
                  selected
                    ? "#fff"
                    : p.isWeak
                      ? "#ffd166"
                      : primaryMarker
                        ? MARKER_STYLES[primaryMarker].color
                        : "#333"
                }
                strokeWidth={selected ? 2 : 1.5}
                className="cursor-pointer"
                onClick={() => onSelectMeasure(p.measure)}
                onDoubleClick={() => {
                  if (p.isWeak && onRegenerateMeasure) {
                    onRegenerateMeasure(p.measure);
                  }
                }}
              />
              {primaryMarker && (
                <text
                  x={x}
                  y={PAD_TOP - 4}
                  textAnchor="middle"
                  className="pointer-events-none select-none text-[7px] font-semibold"
                  fill={MARKER_STYLES[primaryMarker].color}
                >
                  {MARKER_STYLES[primaryMarker].short}
                </text>
              )}
              {p.isWeak && onRegenerateMeasure && (
                <title>
                  {`Weak — double-click to regenerate measure ${p.measure + 1}`}
                </title>
              )}
            </g>
          );
        })}
      </svg>

      <div className="mb-1 flex flex-wrap gap-2 px-1 text-[8px] text-[#666]">
        {(
          Object.entries(MARKER_STYLES) as [
            TensionMarkerKind,
            (typeof MARKER_STYLES)[TensionMarkerKind],
          ][]
        ).map(([kind, style]) => (
          <span key={kind} style={{ color: style.color }}>
            {style.short} {style.label}
          </span>
        ))}
        <span className="text-[#555]">· dashed = tension level</span>
      </div>
    </div>
  );
}
