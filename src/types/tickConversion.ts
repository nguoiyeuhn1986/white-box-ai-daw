export const SCORE_PPQ = 480;
export const WHOLE_NOTE_TICKS = SCORE_PPQ * 4;

export type TickConversionResult =
  | { exact: true; ticks: number }
  | {
      exact: false;
      ticks: number;
      warning: "INEXACT_TUPLET" | "INEXACT_OFFSET";
      idealRational: import("@/types/scorePosition").Rational;
      errorTicks: number;
    };
