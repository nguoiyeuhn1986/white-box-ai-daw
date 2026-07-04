import {
  appendAiChatAssistant,
  appendAiChatUserPrompt,
  getAiChatSnapshot,
  setChatPending,
} from "@/lib/aiComposerChatStore";
import { buildComposerChatScoreContext } from "@/lib/composerChatContext";
import { fetchComposerChatTurn } from "@/lib/composerChatClient";
import { notifyGenerateComplete } from "@/lib/notifyGenerateComplete";
import { setWorkspaceView } from "@/lib/workspaceViewStore";
import { useMusicStore } from "@/store/useMusicStore";
import {
  AI_QUICK_ACTION_GOALS,
  AI_QUICK_ACTION_LABELS,
  type AiQuickActionId,
} from "@/types/aiComposerChat";

const DOMINANT_KEY: Record<string, string> = {
  C: "G",
  G: "D",
  D: "A",
  A: "E",
  E: "B",
  B: "F#",
  "F#": "C#",
  "C#": "G#",
  F: "C",
  Bb: "F",
  Eb: "Bb",
  Ab: "Eb",
  Am: "Em",
  Em: "Bm",
  Dm: "Am",
  Gm: "Dm",
  Cm: "Gm",
};

function dominantKeyOf(key: string): string {
  return DOMINANT_KEY[key] ?? "G";
}

async function runComposerChatTurn(): Promise<void> {
  const messages = getAiChatSnapshot();
  const scoreContext = buildComposerChatScoreContext();
  const turn = await fetchComposerChatTurn(messages, scoreContext);

  let reply = turn.reply;
  const store = useMusicStore.getState();

  if (turn.shouldCompose && turn.goal) {
    store.setAiGoal(turn.goal);
    if (turn.instruction?.trim()) {
      store.setAiPrompt(turn.instruction.trim());
    }
    await store.runAiComposer();
    notifyGenerateComplete();
    const summary = useMusicStore.getState().aiLastSummary;
    const explanation = useMusicStore.getState().aiLastExplanation;
    const extras = [summary, explanation].filter(Boolean);
    if (extras.length > 0) {
      reply = `${reply}\n\n✓ ${extras.join("\n")}`;
    }
  }

  appendAiChatAssistant(reply, turn.source);
}

export async function submitAiChatMessage(text: string): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;

  appendAiChatUserPrompt(trimmed);
  setChatPending(true);
  try {
    await runComposerChatTurn();
  } finally {
    setChatPending(false);
  }
}

export async function runAiQuickAction(actionId: AiQuickActionId): Promise<void> {
  const store = useMusicStore.getState();
  const label = AI_QUICK_ACTION_LABELS[actionId];

  switch (actionId) {
    case "explain": {
      appendAiChatUserPrompt(label, actionId);
      setChatPending(true);
      try {
        await runComposerChatTurn();
      } finally {
        setChatPending(false);
      }
      return;
    }
    case "analyze": {
      appendAiChatUserPrompt(label, actionId);
      setWorkspaceView("analysis");
      appendAiChatAssistant(
        "Analysis mode — Harmony, Counterpoint, Timeline, and ranked AI Suggestions.",
        "local"
      );
      return;
    }
    case "modulate": {
      appendAiChatUserPrompt(label, actionId);
      const current = store.globalSettings.key;
      const target = dominantKeyOf(current);
      store.modulateScoreTo(target);
      appendAiChatAssistant(`Modulated from ${current} → ${target}.`, "local");
      return;
    }
    default: {
      appendAiChatUserPrompt(label, actionId);
      setChatPending(true);
      try {
        const goal = AI_QUICK_ACTION_GOALS[actionId];
        if (goal) store.setAiGoal(goal);
        await runComposerChatTurn();
      } finally {
        setChatPending(false);
      }
    }
  }
}
