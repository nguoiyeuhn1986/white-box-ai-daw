"use client";

import { useSyncExternalStore } from "react";
import {
  getFullScoreInteractionServerSnapshot,
  getFullScoreInteractionSnapshot,
  subscribeFullScoreInteraction,
} from "@/lib/fullScoreInteraction";
import { FULL_SCORE_LIMITED_INPUT_STATUS } from "@/lib/fullScoreInput/inputMode";
import {
  enterFullScoreInputMode,
  exitFullScoreInputMode,
  getFullScoreInputUiServerSnapshot,
  getFullScoreInputUiSnapshot,
  subscribeFullScoreInputUi,
} from "@/lib/fullScoreInput/inputSessionStore";
import { asVoiceId } from "@/types/orchestralScore";

/**
 * Restrained Full Score input-mode control.
 * Available only with a valid caret/session. Does not claim general editability.
 */
export function FullScoreInputModeControl() {
  const interaction = useSyncExternalStore(
    subscribeFullScoreInteraction,
    getFullScoreInteractionSnapshot,
    getFullScoreInteractionServerSnapshot
  );
  const inputUi = useSyncExternalStore(
    subscribeFullScoreInputUi,
    getFullScoreInputUiSnapshot,
    getFullScoreInputUiServerSnapshot
  );

  const caret = interaction.caret;
  const voiceId =
    inputUi.session.active && inputUi.session.voiceId
      ? inputUi.session.voiceId
      : asVoiceId("voice-1");

  const active = inputUi.interactionMode === "input";
  const canActivate = Boolean(caret?.visible) || active;

  if (!canActivate && !active) return null;

  return (
    <button
      type="button"
      className="shrink-0 rounded border px-2.5 py-1 text-[11px] font-bold tracking-wide"
      style={{
        borderColor: active ? "#2563eb" : "#444",
        backgroundColor: active ? "#172554" : "#1a1a1a",
        color: active ? "#93c5fd" : "#aaa",
      }}
      title={FULL_SCORE_LIMITED_INPUT_STATUS}
      data-full-score-input-mode={active ? "input" : "navigate"}
      aria-pressed={active}
      onClick={() => {
        if (active) {
          exitFullScoreInputMode();
          return;
        }
        enterFullScoreInputMode({ caret, voiceId, mode: "note" });
      }}
    >
      {active ? "FS Input" : "Note Input"}
    </button>
  );
}
