import type { AiComposerGoal } from "@/types/aiComposer";
import type { AiChatMessage } from "@/types/aiComposerChat";
import type {
  ComposerChatRequest,
  ComposerChatResponse,
} from "@/types/composerChatApi";
import { formatScoreContextForPrompt } from "@/lib/composerChatContext";

const GOAL_PATTERNS: { goal: AiComposerGoal; pattern: RegExp }[] = [
  { goal: "ORCHESTRATE", pattern: /\borchestrat\w*/i },
  { goal: "REHARMONIZE", pattern: /\b(reharmon|hòa âm lại|re-harmon)\b/i },
  { goal: "HARMONIZE", pattern: /\b(harmoniz|hòa âm|hợp âm)\b/i },
  { goal: "SIMPLIFY", pattern: /\b(simplif|đơn giản|gọn|thin)\b/i },
  { goal: "CONTINUE", pattern: /\b(continue|tiếp tục|mở rộng đoạn|extend)\b/i },
  { goal: "DEVELOP", pattern: /\b(develop|phát triển|mở rộng|expand|mahler|biến tấu)\b/i },
  { goal: "MAKE_MORE_DRAMATIC", pattern: /\b(dramatic|kịch tính|dramatic)\b/i },
  { goal: "MAKE_MORE_EPIC", pattern: /\b(epic|hoành tráng)\b/i },
  { goal: "MAKE_MORE_EMOTIONAL", pattern: /\b(emotional|cảm xúc|emotional)\b/i },
  { goal: "COMPOSE", pattern: /\b(compose|viết|sáng tác|tạo|write)\b/i },
];

function conversationText(messages: ComposerChatRequest["messages"]): string {
  return messages.map((m) => m.content).join("\n");
}

function latestUserMessage(messages: ComposerChatRequest["messages"]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") return messages[i]!.content;
  }
  return "";
}

function inferGoal(text: string): AiComposerGoal | null {
  for (const { goal, pattern } of GOAL_PATTERNS) {
    if (pattern.test(text)) return goal;
  }
  return null;
}

function isExplainOnly(text: string): boolean {
  return /\b(explain|giải thích|tại sao|why|describe|mô tả score|phân tích)\b/i.test(
    text
  );
}

function isQuestionOnly(text: string): boolean {
  return /[?？]$/.test(text.trim()) && !/\b(compose|viết|orchestrat|phát triển)\b/i.test(text);
}

function pickStyleReference(history: string): string | null {
  const refs = [
    { name: "Mahler", pattern: /mahler/i },
    { name: "Dune", pattern: /dune/i },
    { name: "Romantic", pattern: /romantic|lãng mạn/i },
    { name: "Cinematic", pattern: /cinematic|điện ảnh/i },
  ];
  for (const ref of refs) {
    if (ref.pattern.test(history)) return ref.name;
  }
  return null;
}

function goalLabel(goal: AiComposerGoal): string {
  const labels: Record<AiComposerGoal, string> = {
    COMPOSE: "compose new material",
    CONTINUE: "continue the phrase",
    DEVELOP: "develop the theme",
    HARMONIZE: "harmonize the melody",
    REHARMONIZE: "reharmonize with fresh chords",
    ORCHESTRATE: "orchestrate for full ensemble",
    SIMPLIFY: "simplify the texture",
    MAKE_MORE_DRAMATIC: "heighten drama",
    MAKE_MORE_EPIC: "expand toward an epic climax",
    MAKE_MORE_EMOTIONAL: "deepen emotional expression",
  };
  return labels[goal];
}

export function runLocalComposerChat(
  request: ComposerChatRequest
): ComposerChatResponse {
  const latest = latestUserMessage(request.messages);
  const history = conversationText(request.messages);
  const ctx = request.scoreContext;
  const styleRef = pickStyleReference(history);
  const goal =
    inferGoal(latest) ?? inferGoal(history) ?? (ctx.noteCount === 0 ? "COMPOSE" : "DEVELOP");

  if (isExplainOnly(latest)) {
    return {
      reply: [
        `Score in ${ctx.key} @ ${ctx.tempo} BPM — ${ctx.noteCount} pitched notes across the orchestra.`,
        ctx.stringNotes > 0
          ? `Melodic/strings material: ${ctx.stringNotes} notes. Harmonic framework spans ${ctx.chordMeasures} measures.`
          : "Add melodic material or chords to unlock richer suggestions.",
        ctx.lastSummary ? `Latest pass: ${ctx.lastSummary}` : null,
        "Ask me to develop, orchestrate, or reharmonize when you're ready to change the score.",
      ]
        .filter(Boolean)
        .join("\n\n"),
      shouldCompose: false,
      goal: null,
      instruction: null,
      source: "local",
    };
  }

  if (isQuestionOnly(latest) && !inferGoal(latest)) {
    return {
      reply: [
        `You're working in ${ctx.key} at ${ctx.tempo} BPM (${ctx.timeSignature}).`,
        styleRef
          ? `I still have your ${styleRef} reference from earlier in this thread.`
          : "Tell me a style or composer reference to steer the next pass.",
        "I can compose, develop, orchestrate, or explain — just say what you want next.",
      ].join(" "),
      shouldCompose: false,
      goal: null,
      instruction: null,
      source: "local",
    };
  }

  const instruction = styleRef
    ? `${latest} (style reference: ${styleRef})`
    : latest;

  const reply = [
    styleRef
      ? `Understood — I'll ${goalLabel(goal)} with a ${styleRef}-influenced approach.`
      : `Got it — I'll ${goalLabel(goal)} based on our conversation.`,
    ctx.noteCount > 0
      ? `Using your current ${ctx.key} sketch (${ctx.noteCount} notes) as the foundation.`
      : "Starting fresh thematic material in the editor.",
  ].join(" ");

  return {
    reply,
    shouldCompose: true,
    goal,
    instruction,
    source: "local",
  };
}

export function toOpenAiMessages(
  request: ComposerChatRequest
): { role: "system" | "user" | "assistant"; content: string }[] {
  const system = `You are White Box AI Composer Copilot — a conversational assistant inside a DAW.
Current score context:
${formatScoreContextForPrompt(request.scoreContext)}

Respond ONLY with valid JSON:
{
  "reply": "natural language reply to the user, referencing prior turns when relevant",
  "shouldCompose": boolean,
  "goal": "COMPOSE"|"CONTINUE"|"DEVELOP"|"HARMONIZE"|"REHARMONIZE"|"ORCHESTRATE"|"SIMPLIFY"|"MAKE_MORE_DRAMATIC"|"MAKE_MORE_EPIC"|"MAKE_MORE_EMOTIONAL"|null,
  "instruction": "refined instruction for the composition engine when shouldCompose is true, else null"
}

Rules:
- Multi-turn: remember style references (e.g. Mahler) from earlier messages.
- shouldCompose=true when the user wants score changes; false for explain/questions only.
- Keep reply concise (2-4 sentences).`;

  const turns = request.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

  return [{ role: "system", content: system }, ...turns];
}

export function parseComposerChatJson(raw: string): ComposerChatResponse | null {
  try {
    const parsed = JSON.parse(raw) as Partial<ComposerChatResponse>;
    if (typeof parsed.reply !== "string") return null;
    return {
      reply: parsed.reply,
      shouldCompose: Boolean(parsed.shouldCompose),
      goal: parsed.goal ?? null,
      instruction: parsed.instruction ?? null,
      source: "openai",
    };
  } catch {
    return null;
  }
}
