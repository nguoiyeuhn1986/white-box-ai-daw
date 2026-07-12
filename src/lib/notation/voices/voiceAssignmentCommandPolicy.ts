import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import type { VoiceOrdinal, NotationVoiceDefinition } from "@/lib/notation/voices/types";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices/partVoiceCatalog";

export type VoiceAssignmentCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
  ordinal: VoiceOrdinal;
};

export type VoiceAssignmentCommandsAvailability = {
  byOrdinal: Record<VoiceOrdinal, VoiceAssignmentCommandState>;
  anyEnabled: boolean;
  /** Shortcuts require UI-enabled + score editor focused. */
  shortcutsEnabled: boolean;
};

export const ASSIGN_VOICE_TOOLTIPS: Record<VoiceOrdinal, string> = {
  1: "Assign selected notes to Voice 1",
  2: "Assign selected notes to Voice 2",
  3: "Assign selected notes to Voice 3",
  4: "Assign selected notes to Voice 4",
};

export type ResolveVoiceAssignmentCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
};

function buildDisabled(
  ordinal: VoiceOrdinal,
  reason: string
): VoiceAssignmentCommandState {
  return {
    enabled: false,
    ordinal,
    tooltip: ASSIGN_VOICE_TOOLTIPS[ordinal],
    disabledReason: reason,
  };
}

function buildEnabled(ordinal: VoiceOrdinal): VoiceAssignmentCommandState {
  return {
    enabled: true,
    ordinal,
    tooltip: ASSIGN_VOICE_TOOLTIPS[ordinal],
  };
}

/**
 * Availability for Current Part Voice 1–4 assignment commands (Phase 2F.3B).
 */
export function resolveVoiceAssignmentCommands(
  input: ResolveVoiceAssignmentCommandsInput
): VoiceAssignmentCommandsAvailability {
  const ordinals: VoiceOrdinal[] = [1, 2, 3, 4];

  if (input.layoutMode !== "part") {
    const reason = "Not supported in read-only Full Score";
    const byOrdinal = Object.fromEntries(
      ordinals.map((ordinal) => [ordinal, buildDisabled(ordinal, reason)])
    ) as Record<VoiceOrdinal, VoiceAssignmentCommandState>;
    return { byOrdinal, anyEnabled: false, shortcutsEnabled: false };
  }

  const catalog = resolvePartVoiceCatalog({
    instrumentId: input.activeInstrument,
    orchestralDocument: input.orchestralDocument,
  });
  if (!catalog || catalog.voices.length === 0) {
    const reason = "Voice catalog unavailable for this part";
    const byOrdinal = Object.fromEntries(
      ordinals.map((ordinal) => [ordinal, buildDisabled(ordinal, reason)])
    ) as Record<VoiceOrdinal, VoiceAssignmentCommandState>;
    return { byOrdinal, anyEnabled: false, shortcutsEnabled: false };
  }

  if (input.selectedNoteIds.length === 0) {
    const reason = "Select one or more notes to assign a voice";
    const byOrdinal = Object.fromEntries(
      ordinals.map((ordinal) => [ordinal, buildDisabled(ordinal, reason)])
    ) as Record<VoiceOrdinal, VoiceAssignmentCommandState>;
    return { byOrdinal, anyEnabled: false, shortcutsEnabled: false };
  }

  const byOrdinal = Object.fromEntries(
    ordinals.map((ordinal) => {
      const available = catalog.voices.some(
        (voice: NotationVoiceDefinition) =>
          voice.enabled && voice.ordinal === ordinal
      );
      if (!available) {
        return [
          ordinal,
          buildDisabled(ordinal, `Voice ${ordinal} is unavailable`),
        ];
      }
      return [ordinal, buildEnabled(ordinal)];
    })
  ) as Record<VoiceOrdinal, VoiceAssignmentCommandState>;

  const anyEnabled = ordinals.some((ordinal) => byOrdinal[ordinal].enabled);
  return {
    byOrdinal,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

/** Compact command-palette descriptors for Voice 1–4. */
export type ScoreVoiceCommandDescriptor = {
  id: `assign-voice-${VoiceOrdinal}`;
  label: string;
  ordinal: VoiceOrdinal;
  shortcutHint: string;
};

export function listScoreVoiceCommands(): ScoreVoiceCommandDescriptor[] {
  return ([1, 2, 3, 4] as const).map((ordinal) => ({
    id: `assign-voice-${ordinal}`,
    label: `Assign to Voice ${ordinal}`,
    ordinal,
    shortcutHint: `Ctrl+Alt+${ordinal}`,
  }));
}
