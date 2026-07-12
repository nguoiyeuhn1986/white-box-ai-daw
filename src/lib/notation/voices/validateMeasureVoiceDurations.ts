import type { VoiceId } from "@/types/orchestralScore";
import type { VoiceRenderDiagnostic } from "@/lib/notation/voices/partVoiceRenderTypes";

const EPS = 0.05;

export type ValidateMeasureVoiceDurationsInput = {
  filledBeats: number;
  measureBeats: number;
  voiceId: VoiceId | string;
  measureIndex: number;
  staffId?: string;
};

/**
 * Validate that a prepared voice fills the measure without silent truncation.
 */
export function validateMeasureVoiceDurations(
  input: ValidateMeasureVoiceDurationsInput
): VoiceRenderDiagnostic | null {
  const { filledBeats, measureBeats } = input;
  if (filledBeats < measureBeats - EPS) {
    return {
      code: "VOICE_DURATION_UNDERFULL",
      message: `Voice ${input.voiceId} underfills measure ${input.measureIndex + 1}: ${filledBeats.toFixed(3)} / ${measureBeats}`,
      voiceId: String(input.voiceId),
      measureIndex: input.measureIndex,
      staffId: input.staffId,
      filledBeats,
      measureBeats,
    };
  }
  if (filledBeats > measureBeats + EPS) {
    return {
      code: "VOICE_DURATION_OVERFULL",
      message: `Voice ${input.voiceId} overfills measure ${input.measureIndex + 1}: ${filledBeats.toFixed(3)} / ${measureBeats}`,
      voiceId: String(input.voiceId),
      measureIndex: input.measureIndex,
      staffId: input.staffId,
      filledBeats,
      measureBeats,
    };
  }
  return null;
}
