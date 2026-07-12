import type { AiChatMessage, AiQuickActionId } from "@/types/aiComposerChat";

const STORAGE_KEY = "white-box-ai-composer-chat";
const MAX_MESSAGES = 40;

let messages: AiChatMessage[] = [];
let chatPending = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function readMessages(): AiChatMessage[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AiChatMessage[];
    return Array.isArray(parsed) ? parsed.slice(-MAX_MESSAGES) : [];
  } catch {
    return [];
  }
}

function persist() {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_MESSAGES)));
  } catch {
    // ignore
  }
}

// Do not read localStorage at module load — hydrate after mount.

export function getAiChatSnapshot(): AiChatMessage[] {
  return messages;
}

export function hydrateAiChatFromStorage(): void {
  const next = readMessages();
  if (
    next.length === messages.length &&
    next.every((msg, i) => msg.id === messages[i]?.id)
  ) {
    return;
  }
  messages = next;
  emit();
}

export function getChatPendingSnapshot(): boolean {
  return chatPending;
}

export function getChatPendingServerSnapshot(): boolean {
  return false;
}

export function getAiChatServerSnapshot(): AiChatMessage[] {
  return [];
}

export function subscribeAiChat(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function appendAiChatMessage(
  input: Omit<AiChatMessage, "id" | "timestamp"> & {
    id?: string;
    timestamp?: number;
  }
): AiChatMessage {
  const message: AiChatMessage = {
    id: input.id ?? crypto.randomUUID(),
    role: input.role,
    content: input.content,
    timestamp: input.timestamp ?? Date.now(),
    actionId: input.actionId,
    source: input.source,
  };
  messages = [...messages, message].slice(-MAX_MESSAGES);
  persist();
  emit();
  return message;
}

export function setChatPending(pending: boolean): void {
  if (pending === chatPending) return;
  chatPending = pending;
  emit();
}

export function appendAiChatAssistant(
  content: string,
  source?: AiChatMessage["source"]
): void {
  if (!content.trim()) return;
  appendAiChatMessage({ role: "assistant", content: content.trim(), source });
}

export function clearAiChat(): void {
  messages = [];
  persist();
  emit();
}

export function appendAiChatUserPrompt(
  content: string,
  actionId?: AiQuickActionId
): void {
  appendAiChatMessage({ role: "user", content, actionId });
}
