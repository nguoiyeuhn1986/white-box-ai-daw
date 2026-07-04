import type { ScorePosition } from "@/types/scorePosition";

export type ScoreEndPosition = {
  kind: "scoreEnd";
};

export type CanonicalScorePosition = ScorePosition | ScoreEndPosition;

export function isScoreEndPosition(
  pos: CanonicalScorePosition
): pos is ScoreEndPosition {
  return "kind" in pos && pos.kind === "scoreEnd";
}
