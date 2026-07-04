import type {
  ComposerChatRequest,
  ComposerChatResponse,
} from "@/types/composerChatApi";
import {
  parseComposerChatJson,
  runLocalComposerChat,
  toOpenAiMessages,
} from "@/lib/composerChatLocal";
import { COMPOSER_CHAT_GOALS } from "@/types/composerChatApi";
import type { AiComposerGoal } from "@/types/aiComposer";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

function isValidGoal(goal: unknown): goal is AiComposerGoal {
  return (
    typeof goal === "string" &&
    (COMPOSER_CHAT_GOALS as readonly string[]).includes(goal)
  );
}

async function callOpenAi(
  request: ComposerChatRequest
): Promise<ComposerChatResponse | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";

  const response = await fetch(OPENAI_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.6,
      response_format: { type: "json_object" },
      messages: toOpenAiMessages(request),
    }),
  });

  if (!response.ok) return null;

  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) return null;

  const parsed = parseComposerChatJson(content);
  if (!parsed) return null;

  return {
    ...parsed,
    goal: isValidGoal(parsed.goal) ? parsed.goal : null,
    source: "openai",
  };
}

export async function resolveComposerChatTurn(
  request: ComposerChatRequest
): Promise<ComposerChatResponse> {
  try {
    const fromOpenAi = await callOpenAi(request);
    if (fromOpenAi) return fromOpenAi;
  } catch {
    // fall through to local
  }
  return runLocalComposerChat(request);
}
