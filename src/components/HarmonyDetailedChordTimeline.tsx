"use client";

import { useMemo } from "react";
import { ChordTimeline } from "@/components/notation/ChordTimeline";
import {
  getDisplayNotationNotes,
  measureStaveWidthsForScore,
  parseTimeSignature,
  SCORE_PADDING_LEFT,
} from "@/lib/notationUtils";
import { useCachedScoreLayout } from "@/modules/performance";
import { useMusicStore } from "@/store/useMusicStore";

/** Detailed chord cards for Harmony Analysis workspace mode. */
export function HarmonyDetailedChordTimeline() {
  const tracks = useMusicStore((s) => s.tracks);
  const activeTrack = useMusicStore((s) => s.activeTrack);
  const measureChords = useMusicStore((s) => s.measureChords);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const globalSettings = useMusicStore((s) => s.globalSettings);
  const activeMeasure = useMusicStore((s) => s.activeMeasure);
  const jumpToMeasure = useMusicStore((s) => s.jumpToMeasure);
  const setMeasureChord = useMusicStore((s) => s.setMeasureChord);

  const notes = tracks[activeTrack];
  const { measureBeats } = parseTimeSignature(timeSignature);
  const displayNotes = useMemo(
    () => getDisplayNotationNotes(notes, measureBeats),
    [notes, measureBeats]
  );
  const scoreLayout = useCachedScoreLayout(displayNotes, measureBeats, 8);
  const measureCount = scoreLayout.measureCount;
  const measureWidths = useMemo(
    () =>
      measureStaveWidthsForScore(
        scoreLayout.treble,
        scoreLayout.bass,
        measureBeats
      ),
    [scoreLayout, measureBeats]
  );
  const totalWidth =
    SCORE_PADDING_LEFT + measureWidths.reduce((sum, w) => sum + w, 0) + 40;

  const handleAddChord = (measure: number) => {
    setMeasureChord(measure, globalSettings.key || "C");
    jumpToMeasure(measure);
  };

  return (
    <ChordTimeline
      measureCount={measureCount}
      measureWidths={measureWidths}
      measureBeats={measureBeats}
      timeSignature={timeSignature}
      totalWidth={totalWidth}
      measureChords={measureChords}
      notes={displayNotes}
      homeKey={globalSettings.key}
      activeMeasure={activeMeasure}
      showMeasureNumbers
      onMeasureClick={jumpToMeasure}
      onMeasureDoubleClick={jumpToMeasure}
      onAddChord={handleAddChord}
    />
  );
}
