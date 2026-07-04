export type SelectionType =
  | "none"
  | "note"
  | "rest"
  | "chord"
  | "measure"
  | "phrase"
  | "theme"
  | "movement"
  | "track"
  | "range";

export type ScoreSelection = {
  type: SelectionType;
  ids: string[];
  range?: {
    startMeasureId: string;
    endMeasureId: string;
  };
};

export function measureIdFromIndex(measure: number): string {
  return `m${measure}`;
}
