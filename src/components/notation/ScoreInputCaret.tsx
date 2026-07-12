"use client";

import { caretDisplayPosition } from "@/lib/scoreInputCaret";
import { stemGoesUp } from "@/lib/notationUtils";
import type { NotationDuration } from "@/types/music";
import { SCORE_EDIT_MODE_LABELS, type ScoreInputCaret } from "@/types/scoreEditMode";

const DURATION_GLYPH: Record<NotationDuration, string> = {
  w: "𝅝",
  h: "𝅗𝅥",
  q: "♩",
  "8": "♪",
  "16": "♬",
  "32": "♬",
};

export function ScoreInputCaretOverlay({
  caret,
  duration,
  dotted,
  measureBeats,
  paddingLeft,
  measureWidths,
  contentHeight,
  staveY,
}: {
  caret: ScoreInputCaret;
  duration: NotationDuration;
  dotted: boolean;
  measureBeats: number;
  paddingLeft: number;
  measureWidths: number[];
  contentHeight: number;
  staveY?: number;
}) {
  const { x, y } = caretDisplayPosition(
    caret,
    measureBeats,
    paddingLeft,
    measureWidths,
    staveY
  );
  const stemUp = stemGoesUp(y, caret.clef, staveY);
  const stemLen = 32;
  const headRx = 8;
  const headRy = 6;
  const stemX = x + headRx - 1;
  const stemY1 = stemUp ? y - headRy : y + headRy;
  const stemY2 = stemUp ? stemY1 - stemLen : stemY1 + stemLen;

  return (
    <g pointerEvents="none" aria-label="Note input caret">
      <line
        x1={x}
        y1={24}
        x2={x}
        y2={contentHeight - 16}
        stroke="#2563eb"
        strokeWidth={1.5}
        strokeDasharray="4 3"
        opacity={0.55}
      />
      <ellipse
        cx={x}
        cy={y}
        rx={headRx}
        ry={headRy}
        fill="#2563eb"
        fillOpacity={0.35}
        stroke="#1d4ed8"
        strokeWidth={2}
      />
      <line
        x1={stemX}
        y1={stemY1}
        x2={stemX}
        y2={stemY2}
        stroke="#1d4ed8"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <rect
        x={x + 10}
        y={y - 28}
        width={108}
        height={22}
        rx={4}
        fill="#1e3a5f"
        fillOpacity={0.92}
      />
      <text x={x + 16} y={y - 14} fill="#dbeafe" fontSize={10} fontFamily="monospace">
        {SCORE_EDIT_MODE_LABELS.noteInput} · m{caret.measure + 1} · b
        {(caret.beatInMeasure + 1).toFixed(2)} · {caret.clef} · v{caret.voice}
      </text>
      <text x={x + 16} y={y + 36} fill="#1d4ed8" fontSize={14} fontWeight="bold">
        {DURATION_GLYPH[duration]}
        {dotted ? "·" : ""}
      </text>
    </g>
  );
}
