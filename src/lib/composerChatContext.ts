import type { ComposerChatScoreContext } from "@/types/composerChatApi";
import { useMusicStore } from "@/store/useMusicStore";

export function buildComposerChatScoreContext(): ComposerChatScoreContext {
  const state = useMusicStore.getState();
  const tracks = state.tracks;
  const pitched = [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);

  return {
    key: state.globalSettings.key,
    tempo: state.globalSettings.tempo,
    timeSignature: state.timeSignature,
    step: state.step,
    leitmotif: state.leitmotif,
    noteCount: pitched.length,
    stringNotes: tracks.strings.filter((n) => n.velocity > 0).length,
    chordMeasures: Object.values(state.measureChords).filter(Boolean).length,
    lastSummary: state.aiLastSummary,
  };
}

export function formatScoreContextForPrompt(ctx: ComposerChatScoreContext): string {
  return [
    `Key: ${ctx.key}`,
    `Tempo: ${ctx.tempo} BPM`,
    `Time: ${ctx.timeSignature}`,
    `Workflow step: ${ctx.step}`,
    ctx.leitmotif ? `Leitmotif: ${ctx.leitmotif}` : null,
    `Pitched notes: ${ctx.noteCount} (strings: ${ctx.stringNotes})`,
    `Chord measures: ${ctx.chordMeasures}`,
    ctx.lastSummary ? `Last AI summary: ${ctx.lastSummary}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}
