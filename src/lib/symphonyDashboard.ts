import { analyzeTheme } from "@/lib/analyzeTheme";
import { findProjectNode } from "@/lib/projectExplorerTree";
import { parseTimeSignature } from "@/lib/notationUtils";
import { analyzeMusicIntelligence } from "@/lib/musicIntelligence";
import { generateHarmonization } from "@/lib/generateHarmonization";
import { buildOrchestrationHeatmap } from "@/lib/orchestrationHeatmap";
import {
  computeDurationBeats,
  extractMotifNotes,
  extractPhraseNotes,
} from "@/lib/themeLibrary";
import { evaluateWorkflow, stageCompletion } from "@/lib/workflowProgress";
import { VoiceLeadingAfterTranspositionEngine } from "@/harmony";
import { HarmonicTensionEngine } from "@/harmony";
import type { ProjectNode } from "@/types/projectExplorer";
import type {
  CompositionStageStatus,
  QualityMetricId,
  QualityMetricView,
  QualityMetricsSnapshot,
  SymphonyDashboardSnapshot,
} from "@/types/symphonyDashboard";
import { QUALITY_METRIC_IDS, QUALITY_METRIC_LABELS } from "@/types/symphonyDashboard";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";
import type { RegisterBand } from "@/types/orchestrationHeatmap";
import type {
  GlobalSettings,
  Tracks,
  ValidationIssue,
  WorkflowStep,
} from "@/types/music";
import type { TempoWord } from "@/lib/tempoOptions";
import { tempoWordFromBpm } from "@/lib/tempoOptions";
import type { HarmonySystemId } from "@/harmony/types";

export interface SymphonyDashboardInput {
  projectTree: ProjectNode;
  selectedProjectNodeId: string | null;
  tracks: Tracks;
  globalSettings: GlobalSettings;
  measureChords: Record<number, string>;
  timeSignature: string;
  tempoWord: TempoWord;
  leitmotif: string | null;
  themeLibrary: ThemeLibraryEntry[];
  harmonySystemId?: HarmonySystemId;
  aiPrompt: string;
  step: WorkflowStep;
  validationIssues: ValidationIssue[];
}

function countNodesByType(root: ProjectNode, type: ProjectNode["type"]): number {
  let count = root.type === type ? 1 : 0;
  for (const child of root.children) {
    count += countNodesByType(child, type);
  }
  return count;
}

function countThemeSections(root: ProjectNode): number {
  let count = 0;
  const walk = (node: ProjectNode) => {
    if (node.type === "section" && /theme/i.test(node.name)) count++;
    for (const child of node.children) walk(child);
  };
  walk(root);
  return count;
}

export function formatScoreDuration(beats: number, timeSignature: string): string {
  return formatDuration(beats, timeSignature);
}

function uniqueInstruments(tracks: Tracks): number {
  const ids = new Set<string>();
  for (const family of Object.values(tracks)) {
    for (const note of family) {
      if (note.velocity > 0 && note.instrument) {
        ids.add(note.instrument.toLowerCase());
      }
    }
  }
  return ids.size;
}

function stringsPitched(tracks: Tracks) {
  return tracks.strings.filter((n) => n.velocity > 0);
}

function formatDuration(beats: number, timeSignature: string): string {
  if (beats <= 0) return "—";
  const { measureBeats } = parseTimeSignature(timeSignature);
  const measures = Math.floor(beats / measureBeats);
  const remainder = Math.round((beats % measureBeats) * 10) / 10;
  if (measures === 0) return `${remainder} beats`;
  return remainder > 0 ? `${measures}m ${remainder}b` : `${measures} bars`;
}

function statusFromProgress(
  progress: number,
  complete: boolean
): CompositionStageStatus {
  if (complete || progress >= 100) return "complete";
  if (progress > 0) return "in_progress";
  return "pending";
}

function statusLabel(status: CompositionStageStatus, progress: number): string {
  if (status === "complete") return "Complete";
  if (status === "in_progress") return `In progress (${progress}%)`;
  return "Pending";
}

function stageStatus(
  step: WorkflowStep,
  input: SymphonyDashboardInput
): { status: CompositionStageStatus; progress: number; label: string } {
  const { complete, progress, requirement } = stageCompletion(step, {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });
  const status = statusFromProgress(progress, complete);
  return {
    status,
    progress,
    label: complete ? statusLabel(status, progress) : requirement || statusLabel(status, progress),
  };
}

function clampScore(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)));
}

function familyNoteCounts(tracks: Tracks) {
  return {
    strings: tracks.strings.filter((n) => n.velocity > 0).length,
    woodwinds: tracks.woodwinds.filter((n) => n.velocity > 0).length,
    brass: tracks.brass.filter((n) => n.velocity > 0).length,
    percussion: tracks.percussion.filter((n) => n.velocity > 0).length,
  };
}

function computeCompositionScore(input: SymphonyDashboardInput): {
  score: number;
  hint: string;
} {
  const motif = stageCompletion("MOTIF", {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });
  const phrase = stageCompletion("PHRASE", {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });
  const theme = stageCompletion("THEME", {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });

  const score = clampScore(
    motif.progress * 0.3 + phrase.progress * 0.3 + theme.progress * 0.4
  );

  const hint =
    score >= 85
      ? "Motif, phrase, and theme layers are well developed"
      : !motif.complete
        ? "Develop a clear motif on the staff"
        : !phrase.complete
          ? "Expand the motif into a full phrase"
          : "Shape the phrase into a complete theme";

  return { score, hint };
}

function computeHarmonyScore(
  input: SymphonyDashboardInput,
  key: string,
  harmonyProgress: number
): { score: number; hint: string } {
  const chordMeasures = Object.keys(input.measureChords).filter(
    (m) => input.measureChords[Number(m)]
  ).length;
  const durationBeats = computeDurationBeats(input.tracks);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const totalMeasures = Math.max(1, Math.ceil(durationBeats / measureBeats));
  const coverage = clampScore((chordMeasures / totalMeasures) * 100);

  let tensionBonus = 0;
  if (chordMeasures > 0) {
    const tension = new HarmonicTensionEngine().analyze({
      key,
      measureChords: input.measureChords,
      harmonySystemId: input.harmonySystemId,
    });
    const gravity = tension.tonalGravity;
    const instability = tension.instability;
    tensionBonus = clampScore(gravity * 0.4 + Math.max(0, 100 - instability) * 0.2);
  }

  const score = clampScore(
    harmonyProgress * 0.55 + coverage * 0.25 + tensionBonus * 0.2
  );

  const hint =
    score >= 85
      ? "Harmonic progression supports the melody well"
      : chordMeasures === 0
        ? "Add chord symbols per measure"
        : coverage < 50
          ? "Extend harmony across more measures"
          : "Refine cadences and tonal gravity";

  return { score, hint };
}

function computeCounterpointScore(
  input: SymphonyDashboardInput,
  counterpointProgress: number
): { score: number; hint: string } {
  const families = familyNoteCounts(input.tracks);
  const activeFamilies = Object.values(families).filter((c) => c > 0).length;
  const interplay =
    families.strings > 0 && families.woodwinds > 0
      ? clampScore(
          Math.min(families.strings, families.woodwinds) * 8 + activeFamilies * 10
        )
      : activeFamilies > 1
        ? 45
        : 0;

  const score = clampScore(counterpointProgress * 0.65 + interplay * 0.35);

  const hint =
    score >= 85
      ? "Independent voices interact across families"
      : counterpointProgress < 40
        ? "Add call-and-response between instrument families"
        : activeFamilies < 2
          ? "Layer a second family against the melody"
          : "Increase rhythmic independence between voices";

  return { score, hint };
}

function computeOrchestrationScore(
  input: SymphonyDashboardInput,
  orchestrationProgress: number
): { score: number; hint: string } {
  const heatmap = buildOrchestrationHeatmap({
    tracks: input.tracks,
    timeSignature: input.timeSignature,
  });
  const overuseCount = heatmap.overused.length;
  const activeInstruments = heatmap.instruments.filter((c) => c.activity > 0).length;
  const registerSpread = heatmap.instruments
    .filter((c) => c.activity > 0)
    .reduce((set, c) => set.add(c.register), new Set<RegisterBand>()).size;
  const coverage = clampScore(
    activeInstruments * 12 - overuseCount * 8 + registerSpread * 10
  );

  const score = clampScore(orchestrationProgress * 0.6 + coverage * 0.4);

  const hint =
    score >= 85
      ? "Orchestration uses the ensemble effectively"
      : activeInstruments < 3
        ? "Assign themes to more instruments"
        : overuseCount > 0
          ? "Rebalance overused instruments in the heatmap"
          : "Spread material across register and families";

  return { score, hint };
}

function computeVoiceLeadingScore(
  input: SymphonyDashboardInput,
  key: string
): { score: number; hint: string } {
  const melody = [...input.tracks.strings]
    .filter((n) => n.velocity > 0)
    .sort((a, b) => a.time - b.time);

  if (melody.length < 2) {
    return {
      score: melody.length === 1 ? 35 : 0,
      hint: "Add more melodic notes to evaluate voice leading",
    };
  }

  const harm = generateHarmonization(melody, key);
  const vl = new VoiceLeadingAfterTranspositionEngine();
  const analysis = vl.analyze(harm, key);
  const issuePenalty = Math.min(30, analysis.issues.length * 6);
  const score = clampScore(analysis.score - issuePenalty);

  const hint =
    score >= 85
      ? "Voice leading moves smoothly between chords"
      : analysis.issues.some((i) => i.kind === "parallel_fifth")
        ? "Resolve parallel fifths in inner voices"
        : analysis.issues.some((i) => i.kind === "large_leap")
          ? "Reduce large leaps in accompanying voices"
          : "Check spacing and contrary motion in harmonization";

  return { score, hint };
}

function computeOriginalityScore(
  intelligence: ReturnType<typeof analyzeMusicIntelligence>
): { score: number; hint: string } {
  const uniqueness = clampScore(100 - intelligence.similarity * 0.85);
  const complexityBoost = clampScore(intelligence.complexity * 0.15);
  const repetitionPenalty =
    intelligence.repetitionRisk.includes("Cao")
      ? 18
      : intelligence.repetitionRisk.includes("Vừa")
        ? 8
        : 0;

  const score = clampScore(uniqueness + complexityBoost - repetitionPenalty);

  const hint =
    score >= 85
      ? "Material feels distinctive from library themes"
      : intelligence.similarity > 60
        ? "Vary the motif rhythm or interval pattern"
        : intelligence.repetitionRisk.includes("Cao")
          ? "Introduce contrasting secondary themes"
          : "Develop more variation in phrase structure";

  return { score, hint };
}

function computeBalanceScore(input: SymphonyDashboardInput): {
  score: number;
  hint: string;
} {
  const counts = Object.values(familyNoteCounts(input.tracks));
  const total = counts.reduce((a, b) => a + b, 0);
  if (total === 0) {
    return { score: 0, hint: "Distribute notes across orchestral families" };
  }

  const shares = counts.map((c) => c / total);
  const activeShares = shares.filter((s) => s > 0);
  const mean = 1 / activeShares.length;
  const variance =
    activeShares.reduce((s, x) => s + (x - mean) ** 2, 0) / activeShares.length;
  const evenness = Math.max(0, 1 - Math.sqrt(variance) * 2.5);
  const familyBonus = Math.min(30, activeShares.length * 8);
  const dominant = Math.max(...shares);
  const dominancePenalty = dominant > 0.7 ? (dominant - 0.7) * 100 : 0;

  const score = clampScore(evenness * 70 + familyBonus - dominancePenalty);

  const hint =
    score >= 85
      ? "Families are balanced across the score"
      : activeShares.length < 2
        ? "Add woodwinds, brass, or percussion layers"
        : dominant > 0.7
          ? "Reduce dominance of one family in the mix"
          : "Spread activity more evenly between sections";

  return { score, hint };
}

function computeFormScore(input: SymphonyDashboardInput): {
  score: number;
  hint: string;
} {
  const movementCount = countNodesByType(input.projectTree, "movement");
  const sectionCount = countNodesByType(input.projectTree, "section");
  const durationBeats = computeDurationBeats(input.tracks);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const measures = Math.ceil(durationBeats / measureBeats);

  const movement = stageCompletion("MOVEMENT", {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });
  const symphony = stageCompletion("SYMPHONY", {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });

  let structure = 0;
  if (movementCount >= 1) structure += 20;
  if (sectionCount >= 1) structure += 15;
  if (measures >= 8) structure += 20;
  if (measures >= 16) structure += 10;

  const score = clampScore(
    structure + movement.progress * 0.25 + symphony.progress * 0.25
  );

  const hint =
    score >= 85
      ? "Formal hierarchy spans motif through symphony"
      : measures < 8
        ? "Extend material to support longer form"
        : sectionCount === 0
          ? "Define sections in the project tree"
          : "Develop movement-level arcs across measures";

  return { score, hint };
}

function computeQualityMetrics(
  input: SymphonyDashboardInput,
  intelligence: ReturnType<typeof analyzeMusicIntelligence>,
  key: string,
  harmonyProgress: number,
  counterpointProgress: number,
  orchestrationProgress: number
): QualityMetricsSnapshot {
  const builders: Record<
    QualityMetricId,
    () => { score: number; hint: string }
  > = {
    composition: () => computeCompositionScore(input),
    harmony: () => computeHarmonyScore(input, key, harmonyProgress),
    counterpoint: () =>
      computeCounterpointScore(input, counterpointProgress),
    orchestration: () =>
      computeOrchestrationScore(input, orchestrationProgress),
    voice_leading: () => computeVoiceLeadingScore(input, key),
    originality: () => computeOriginalityScore(intelligence),
    balance: () => computeBalanceScore(input),
    form: () => computeFormScore(input),
  };

  const metrics: QualityMetricView[] = QUALITY_METRIC_IDS.map((id) => {
    const { score, hint } = builders[id]();
    return {
      id,
      label: QUALITY_METRIC_LABELS[id],
      score,
      hint,
    };
  });

  const overallScore = clampScore(
    metrics.reduce((sum, m) => sum + m.score, 0) / metrics.length -
      Math.min(8, input.validationIssues.length * 2)
  );

  return { metrics, overallScore };
}

export function buildSymphonyDashboard(
  input: SymphonyDashboardInput
): SymphonyDashboardSnapshot {
  const strings = stringsPitched(input.tracks);
  const motifNotes = extractMotifNotes(strings);
  const phraseNotes = extractPhraseNotes(strings);

  const scoreMotif = motifNotes.length > 0 ? 1 : 0;
  const scorePhrase = phraseNotes.length >= 3 ? 1 : 0;
  const themeComplete = stageCompletion("THEME", {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  }).complete;
  const scoreTheme = themeComplete ? 1 : 0;

  const libraryMotifs = input.themeLibrary.filter(
    (e) => e.sourceMotif.length > 0
  ).length;
  const libraryPhrases = input.themeLibrary.filter(
    (e) => e.sourcePhrase.length > 0
  ).length;

  const selectedNode = input.selectedProjectNodeId
    ? findProjectNode(input.projectTree, input.selectedProjectNodeId)
    : null;
  const projectName = selectedNode?.name ?? input.projectTree.name;

  const durationBeats = computeDurationBeats(input.tracks);
  const analysis = analyzeTheme(strings.length ? strings : []);
  const intelligence = analyzeMusicIntelligence({
    tracks: input.tracks,
    globalSettings: input.globalSettings,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    tempoWord: input.tempoWord,
    leitmotif: input.leitmotif,
    themeLibrary: input.themeLibrary,
    harmonySystemId: input.harmonySystemId,
  });

  const workflow = evaluateWorkflow({
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });

  const harmony = stageStatus("HARMONY", input);
  const counterpoint = stageStatus("COUNTERPOINT", input);
  const orchestration = stageStatus("ORCHESTRATION", input);

  const tempo = input.globalSettings.tempo || analysis.suggestedTempo;
  const word = input.tempoWord || tempoWordFromBpm(tempo);

  const qualityMetrics = computeQualityMetrics(
    input,
    intelligence,
    input.globalSettings.key || analysis.suggestedKey,
    harmony.progress,
    counterpoint.progress,
    orchestration.progress
  );

  return {
    projectName,
    movementCount: countNodesByType(input.projectTree, "movement"),
    motifCount:
      countNodesByType(input.projectTree, "phrase") +
      libraryMotifs +
      scoreMotif,
    phraseCount:
      countNodesByType(input.projectTree, "phrase") + libraryPhrases + scorePhrase,
    themeCount: countThemeSections(input.projectTree) + input.themeLibrary.length + scoreTheme,
    instrumentCount: uniqueInstruments(input.tracks),
    durationLabel: formatDuration(durationBeats, input.timeSignature),
    durationBeats,
    currentKey: input.globalSettings.key || analysis.suggestedKey,
    currentTempo: tempo,
    tempoLabel: `${tempo} BPM · ${word}`,
    harmonyStatus: harmony.status,
    harmonyProgress: harmony.progress,
    harmonyLabel: harmony.label,
    counterpointStatus: counterpoint.status,
    counterpointProgress: counterpoint.progress,
    counterpointLabel: counterpoint.label,
    orchestrationStatus: orchestration.status,
    orchestrationProgress: orchestration.progress,
    orchestrationLabel: orchestration.label,
    qualityMetrics,
    aiQualityScore: qualityMetrics.overallScore,
    overallProgress: workflow.overallProgress,
  };
}
