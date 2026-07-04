"use client";

import { memo } from "react";
import { CompactHarmonyTimeline } from "./CompactHarmonyTimeline";
import { useScoreHarmonySuggestions } from "./ScoreHarmonySuggestions";
import type { Note } from "@/types/music";

interface ScoreHarmonyLaneProps {
  measureCount: number;
  measureWidths: number[];
  measureBeats: number;
  measureChords: Record<number, string>;
  notes: Note[];
  homeKey: string;
  activeMeasure: number | null;
  onMeasureClick: (measure: number) => void;
  onMeasureDoubleClick: (measure: number) => void;
}

function ScoreHarmonyLaneInner(props: ScoreHarmonyLaneProps) {
  const linkedSuggestions = useScoreHarmonySuggestions();
  return <CompactHarmonyTimeline {...props} linkedSuggestions={linkedSuggestions} />;
}

export const ScoreHarmonyLane = memo(ScoreHarmonyLaneInner);
