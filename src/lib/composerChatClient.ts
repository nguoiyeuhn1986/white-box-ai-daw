import type {
  ComposerChatRequest,
  ComposerChatResponse,
} from "@/types/composerChatApi";
import type { AiChatMessage } from "@/types/aiComposerChat";

export async function fetchComposerChatTurn(
  messages: AiChatMessage[],
  scoreContext: ComposerChatRequest["scoreContext"]
): Promise<ComposerChatResponse> {
  const payload: ComposerChatRequest = {
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    scoreContext,
  };

  const response = await fetch("/api/composer-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Composer chat failed (${response.status})`);
  }

  return (await response.json()) as ComposerChatResponse;
}
