import { openAiCommandCenter } from "@/lib/aiCommandCenterStore";
import { previewAiCommand } from "@/lib/aiCommandCenter";
import { openWorkstationAiConsole } from "@/lib/workstationStore";
import { useMusicStore } from "@/store/useMusicStore";
import type { InspectorContextKind } from "@/types/compositionInspector";
import type { AiCommandId } from "@/types/aiCommandCenter";

const EXPLAIN_PROMPTS: Record<InspectorContextKind, string> = {
  note: "Explain the selected note in harmonic and voice-leading context.",
  chord: "Explain this chord's function, inversion, and resolution options.",
  phrase: "Explain the phrase structure, cadence, and motivic development.",
  theme: "Explain this theme's type, transformations, and development map.",
  movement: "Explain this movement's form, tempo map, and key areas.",
  section: "Explain this section's role in the larger form.",
  symphony: "Explain the symphony-level structure and orchestration balance.",
};

const IMPROVE_COMMANDS: Partial<Record<InspectorContextKind, AiCommandId>> = {
  note: "generate-harmony",
  chord: "reharmonize",
  phrase: "develop-motif",
  theme: "generate-variation",
  movement: "generate-orchestration",
  section: "generate-harmony",
  symphony: "generate-orchestration",
};

export function runInspectorExplain(contextKind: InspectorContextKind, title: string): void {
  const store = useMusicStore.getState();
  const prompt = `${EXPLAIN_PROMPTS[contextKind]} Focus: ${title}`;
  store.setAiPrompt(prompt);
  store.explainAiResult();
  openWorkstationAiConsole();
}

export async function runInspectorImprove(contextKind: InspectorContextKind): Promise<void> {
  const commandId = IMPROVE_COMMANDS[contextKind];
  if (!commandId) {
    const store = useMusicStore.getState();
    store.setAiGoal("CONTINUE");
    await store.runAiComposer();
    openWorkstationAiConsole();
    return;
  }
  openAiCommandCenter(commandId);
  await previewAiCommand(commandId, 1);
}
