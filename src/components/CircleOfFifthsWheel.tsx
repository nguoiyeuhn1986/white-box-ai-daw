"use client";

import type { CircleOfFifthsSlot } from "@/types/harmonyTimelineFramework";

const SIZE = 128;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R_OUTER = 58;
const R_INNER = 34;
const R_LABEL = 46;

interface CircleOfFifthsWheelProps {
  slots: CircleOfFifthsSlot[];
  homeMode: "major" | "minor";
  onSelectKey: (key: string) => void;
}

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function wedgePath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number
): string {
  const s1 = polar(cx, cy, rOuter, startDeg);
  const s2 = polar(cx, cy, rOuter, endDeg);
  const e2 = polar(cx, cy, rInner, endDeg);
  const e1 = polar(cx, cy, rInner, startDeg);
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${s1.x} ${s1.y}`,
    `A ${rOuter} ${rOuter} 0 ${large} 1 ${s2.x} ${s2.y}`,
    `L ${e2.x} ${e2.y}`,
    `A ${rInner} ${rInner} 0 ${large} 0 ${e1.x} ${e1.y}`,
    "Z",
  ].join(" ");
}

export function CircleOfFifthsWheel({
  slots,
  homeMode,
  onSelectKey,
}: CircleOfFifthsWheelProps) {
  const step = 360 / 12;

  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="mx-auto h-32 w-32"
      role="img"
      aria-label="Circle of fifths"
    >
      {slots.map((slot) => {
        const start = slot.circleIndex * step - step / 2;
        const end = start + step;
        const mid = start + step / 2;
        const labelPos = polar(CX, CY, R_LABEL, mid);
        const displayKey =
          homeMode === "minor" ? slot.minorKey : slot.majorKey;

        let fill = "#1e1e1e";
        if (slot.isActive) fill = "#7c3aed";
        else if (slot.isSuggested) fill = "#2a2038";

        return (
          <g key={slot.circleIndex}>
            <path
              d={wedgePath(CX, CY, R_INNER, R_OUTER, start, end)}
              fill={fill}
              stroke="#333"
              strokeWidth={0.5}
              className="cursor-pointer transition-opacity hover:opacity-90"
              onClick={() => onSelectKey(displayKey)}
            />
            <text
              x={labelPos.x}
              y={labelPos.y}
              textAnchor="middle"
              dominantBaseline="middle"
              className="pointer-events-none select-none fill-[#ccc] text-[7px] font-mono"
            >
              {displayKey.replace("m", "")}
              {displayKey.endsWith("m") ? "m" : ""}
            </text>
          </g>
        );
      })}
      <circle cx={CX} cy={CY} r={R_INNER - 2} fill="#121212" stroke="#333" />
      <text
        x={CX}
        y={CY}
        textAnchor="middle"
        dominantBaseline="middle"
        className="fill-[#888] text-[8px] uppercase tracking-wider"
      >
        COF
      </text>
    </svg>
  );
}
