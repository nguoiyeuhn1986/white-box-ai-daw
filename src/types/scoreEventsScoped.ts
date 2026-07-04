import type {
  ClefType,
  ScoreEventId,
  StaffId,
} from "@/types/orchestralScore";
import type { ScorePosition } from "@/types/scorePosition";

export type TempoPayload = { bpm: number; text?: string };
export type KeySignaturePayload = {
  key: string;
  fifths: number;
  mode: "major" | "minor" | "modal";
};
export type TimeSignaturePayload = { numerator: number; denominator: number };
export type ClefPayload = { clef: ClefType };
export type RehearsalMarkPayload = { label: string };

type ScoreEventBase = {
  id: ScoreEventId;
  position: ScorePosition;
  createdAt: string;
  updatedAt: string;
};

export type TempoScoreEvent = ScoreEventBase & {
  type: "tempo";
  scope: "global" | "system";
  payload: TempoPayload;
};

export type KeySignatureScoreEvent = ScoreEventBase & {
  type: "keySignature";
  scope: "global" | "system";
  payload: KeySignaturePayload;
};

export type TimeSignatureScoreEvent = ScoreEventBase & {
  type: "timeSignature";
  scope: "global" | "system";
  payload: TimeSignaturePayload;
};

export type ClefScoreEvent = ScoreEventBase & {
  type: "clef";
  scope: "staff";
  staffId: StaffId;
  payload: ClefPayload;
};

export type RehearsalMarkScoreEvent = ScoreEventBase & {
  type: "rehearsalMark";
  scope: "global" | "system";
  payload: RehearsalMarkPayload;
};

export type ScoreEvent =
  | TempoScoreEvent
  | KeySignatureScoreEvent
  | TimeSignatureScoreEvent
  | ClefScoreEvent
  | RehearsalMarkScoreEvent;

export type ValidationResult =
  | { valid: true }
  | { valid: false; errors: string[] };

export function validateScoreEvent(event: ScoreEvent): ValidationResult {
  const errors: string[] = [];
  if (event.type === "clef") {
    if (event.scope !== "staff") {
      errors.push("Clef events require staff scope");
    }
    if (!event.staffId) {
      errors.push("Clef events require staffId");
    }
  } else if (event.type === "tempo" || event.type === "keySignature" || event.type === "timeSignature" || event.type === "rehearsalMark") {
    if (event.scope !== "global" && event.scope !== "system") {
      errors.push(`${event.type} events must be global or system scoped`);
    }
  }
  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}
