"use client";

import { TIMELINE_MEASURE_WIDTH } from "@/lib/timelineLayout";
import type { HarmonyTimelineMeasureCell } from "@/types/harmonyTimeline";

const GRAPH_HEIGHT = 72;
const PAD_TOP = 14;
const PAD_BOTTOM = 6;

interface VoiceLeadingGraphProps {
  cells: HarmonyTimelineMeasureCell[];
  measureWidth?: number;
  activeMeasure: number | null;
  onSelectMeasure: (measure: number) => void;
}

function scoreColor(score: number): string {
  if (score >= 75) return "#4ade80";
  if (score >= 60) return "#fbbf24";
  return "#f87171";
}

export function VoiceLeadingGraph({
  cells,
  measureWidth = TIMELINE_MEASURE_WIDTH,
  activeMeasure,
  onSelectMeasure,
}: VoiceLeadingGraphProps) {
  const gap = 2;
  const colWidth = measureWidth + gap;
  const width = cells.length * colWidth + 12;
  const plotH = GRAPH_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const xAt = (measure: number) => measure * colWidth + colWidth / 2 + 6;
  const yAt = (score: number) => PAD_TOP + plotH - (score / 100) * plotH;

  const linePath =
    cells.length > 0
      ? cells
          .map((c, i) => {
            const cmd = i === 0 ? "M" : "L";
            return `${cmd} ${xAt(c.measure)} ${yAt(c.voiceLeadingScore)}`;
          })
          .join(" ")
      : "";

  return (
    <div style={{ width, minWidth: "100%" }}>
      <svg
        width={width}
        height={GRAPH_HEIGHT}
        className="block"
        role="img"
        aria-label="Voice leading quality by measure"
      >
        {[50, 75].map((tick) => (
          <line
            key={tick}
            x1={6}
            y1={yAt(tick)}
            x2={width}
            y2={yAt(tick)}
            stroke="#2a2a2a"
            strokeWidth={1}
            strokeDasharray="3 4"
          />
        ))}

        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#6ecbf5"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}

        {cells.map((c) => {
          const x = xAt(c.measure);
          const y = yAt(c.voiceLeadingScore);
          const selected = activeMeasure === c.measure;
          const color = scoreColor(c.voiceLeadingScore);

          return (
            <g key={c.measure}>
              <rect
                x={x - colWidth / 2 + 4}
                y={PAD_TOP}
                width={colWidth - 8}
                height={plotH}
                fill={color}
                fillOpacity={0.08}
                className="cursor-pointer"
                onClick={() => onSelectMeasure(c.measure)}
              />
              <circle
                cx={x}
                cy={y}
                r={selected ? 5 : 3.5}
                fill={color}
                stroke={selected ? "#fff" : "#1a1a1a"}
                strokeWidth={selected ? 2 : 1}
                className="cursor-pointer"
                onClick={() => onSelectMeasure(c.measure)}
              />
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-2 px-1 text-[8px] text-[#666]">
        <span style={{ color: "#4ade80" }}>● Good (75+)</span>
        <span style={{ color: "#fbbf24" }}>● Fair</span>
        <span style={{ color: "#f87171" }}>● Poor</span>
      </div>
    </div>
  );
}
