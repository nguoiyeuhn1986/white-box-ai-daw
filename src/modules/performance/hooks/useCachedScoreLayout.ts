"use client";

import { useMemo } from "react";
import { layoutScoreVoicesForRender } from "@/lib/notationUtils";
import type { Note } from "@/types/music";
import { fingerprintNotes, scoreLayoutCache } from "../layoutCache";

export function useCachedScoreLayout(
  notes: Note[],
  measureBeats: number,
  minMeasures = 8
) {
  return useMemo(() => {
    const key = fingerprintNotes(notes, measureBeats, minMeasures);
    const cached = scoreLayoutCache.get(key) as ReturnType<
      typeof layoutScoreVoicesForRender
    > | undefined;
    if (cached) return cached;
    const layout = layoutScoreVoicesForRender(notes, measureBeats, minMeasures);
    scoreLayoutCache.set(key, layout);
    return layout;
  }, [notes, measureBeats, minMeasures]);
}
