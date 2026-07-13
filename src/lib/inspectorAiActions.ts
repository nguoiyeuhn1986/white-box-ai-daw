import { openAiCommandCenter } from "@/lib/aiCommandCenterStore";
import { previewAiCommand } from "@/lib/aiCommandCenter";
import { openWorkstationAiConsole } from "@/lib/workstationStore";
import { useMusicStore } from "@/store/useMusicStore";
import type { InspectorContextKind } from "@/types/compositionInspector";
import type { AiCommandId } from "@/types/aiCommandCenter";

const EXPLAIN_PROMPTS: Record<InspectorContextKind, string> = {
  none: "Describe what can be inspected in this score project.",
  note: "Explain the selected note in harmonic and voice-leading context.",
  rest: "Explain the role of this rest in the phrase rhythm and meter.",
  chord: "Explain this chord's function, inversion, and resolution options.",
  measure: "Explain the measure's tempo, key, meter, and harmonic context.",
  phrase: "Explain the phrase structure, cadence, and motivic development.",
  theme: "Explain this theme's type, transformations, and development map.",
  movement: "Explain this movement's form, tempo map, and key areas.",
  track: "Explain orchestration and voice distribution on this track.",
  range: "Explain the harmonic and contrapuntal characteristics of this range.",
  section: "Explain this section's role in the larger form.",
  symphony: "Explain the symphony-level structure and orchestration balance.",
  tie: "Explain the selected tie relation and its placement.",
  slur: "Explain the selected slur phrase marking.",
  tuplet: "Explain the selected tuplet ratio and display options.",
  beam: "Explain the selected explicit beam override.",
  articulationMark: "Explain the selected articulation mark.",
  dynamicMark: "Explain the selected dynamic mark.",
  hairpin: "Explain the selected hairpin span.",
  expressionText: "Explain the selected expression or technique text.",
  pedalMark: "Explain the selected pedal span.",
  ottavaMark: "Explain the selected ottava span.",
  tremoloMark: "Explain the selected tremolo mark.",
  arpeggioMark: "Explain the selected arpeggio mark.",
  glissandoMark: "Explain the selected glissando relation.",
};

const IMPROVE_COMMANDS: Partial<Record<InspectorContextKind, AiCommandId>> = {
  note: "generate-harmony",
  rest: "generate-harmony",
  chord: "reharmonize",
  measure: "reharmonize",
  phrase: "develop-motif",
  theme: "generate-variation",
  movement: "generate-orchestration",
  range: "generate-harmony",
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
