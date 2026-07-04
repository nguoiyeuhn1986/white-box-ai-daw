import { VoiceLeadingAfterTranspositionEngine } from "@/harmony";
import { analyzeConductorIssues } from "@/lib/aiConductor";
import { generateAiSuggestions } from "@/lib/aiSuggestions";
import { analyzeTheme } from "@/lib/analyzeTheme";
import { generateHarmonization } from "@/lib/generateHarmonization";
import { buildHarmonyTimelineModel } from "@/lib/harmonyTimelineView";
import { validateOrchestration } from "@/lib/instrumentConstraints";
import { parseTimeSignature } from "@/lib/notationUtils";
import { buildOrchestrationHeatmap } from "@/lib/orchestrationHeatmap";
import { buildTensionCurve } from "@/lib/tensionCurve";
import type { HarmonySystemId } from "@/harmony/types";
import type {
  CompositionTask,
  TaskCenterSnapshot,
  TaskCategory,
  TaskKind,
  TaskSeverity,
} from "@/types/taskCenter";
import type {
  GlobalSettings,
  MixerLevels,
  Note,
  Tracks,
  ValidationIssue,
} from "@/types/music";
import type { HarmonizationResult } from "@/types/music";

const DOMINANT_BY_TONIC: Record<string, string> = {
  C: "G",
  G: "D",
  D: "A",
  A: "E",
  E: "B",
  B: "F#",
  F: "C",
  Bb: "F",
  Eb: "Bb",
  Ab: "Eb",
  Am: "E",
  Em: "B",
  Bm: "F#",
  Dm: "A",
  Gm: "D",
  Cm: "G",
};

export interface BuildTaskCenterInput {
  tracks: Tracks;
  measureChords: Record<number, string>;
  timeSignature: string;
  globalSettings: GlobalSettings;
  mixerLevels: MixerLevels;
  harmonySystemId: HarmonySystemId;
  validationIssues?: ValidationIssue[];
}

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function familyCount(tracks: Tracks, family: keyof Tracks): number {
  return tracks[family].filter((n) => n.velocity > 0).length;
}

function chordEntries(measureChords: Record<number, string>) {
  return Object.entries(measureChords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord)
    .sort((a, b) => a.measure - b.measure);
}

function pushTask(
  tasks: CompositionTask[],
  task: Omit<CompositionTask, "id"> & { id?: string }
): void {
  const id = task.id ?? `${task.kind}-${task.measure ?? "global"}-${tasks.length}`;
  if (tasks.some((t) => t.id === id)) return;
  tasks.push({ ...task, id });
}

function stepToMeasure(
  harm: HarmonizationResult,
  step: number,
  measureBeats: number
): number {
  const note = harm.soprano[step];
  if (!note) return 0;
  return Math.max(0, Math.floor(note.time / measureBeats));
}

function findMissingDominantTasks(
  measureChords: Record<number, string>,
  key: string
): CompositionTask[] {
  const tasks: CompositionTask[] = [];
  const dominant = DOMINANT_BY_TONIC[key] ?? DOMINANT_BY_TONIC[key.replace("m", "")] ?? "G";
  const tonic = key.replace("m", "");
  const entries = chordEntries(measureChords);

  for (let i = 0; i < entries.length - 1; i++) {
    const curr = entries[i]!;
    const next = entries[i + 1]!;
    const resolvesToTonic = next.chord.toUpperCase().startsWith(tonic.toUpperCase());
    const hasDominant =
      curr.chord.toUpperCase().startsWith(dominant.toUpperCase()) ||
      /V|7|dom/i.test(curr.chord);

    if (resolvesToTonic && !hasDominant) {
      pushTask(tasks, {
        kind: "missing_dominant",
        category: "harmony",
        title: "Missing dominant",
        detail: `Measure ${curr.measure + 1} moves to tonic without a dominant (expected ${dominant} or V).`,
        severity: "warning",
        measure: curr.measure,
        fix: { type: "jump" },
      });
    }
  }

  return tasks;
}

function voiceLeadingTasks(
  tracks: Tracks,
  key: string,
  measureBeats: number
): CompositionTask[] {
  const tasks: CompositionTask[] = [];
  const melody = [...tracks.strings]
    .filter((n) => n.velocity > 0)
    .sort((a, b) => a.time - b.time);

  if (melody.length < 2) return tasks;

  const harm = generateHarmonization(melody, key);
  const vl = new VoiceLeadingAfterTranspositionEngine();
  const analysis = vl.analyze(harm, key);

  for (const issue of analysis.issues) {
    const measure = stepToMeasure(harm, issue.step, measureBeats);
    let kind: TaskKind = "counterpoint_warning";
    let title = "Counterpoint warning";
    let category: TaskCategory = "counterpoint";

    switch (issue.kind) {
      case "parallel_fifth":
        kind = "parallel_fifth";
        title = "Parallel fifth";
        break;
      case "parallel_octave":
        kind = "parallel_octave";
        title = "Parallel octave";
        break;
      case "leading_tone_down":
        kind = "unresolved_leading_tone";
        title = "Unresolved leading tone";
        category = "harmony";
        break;
      default:
        kind = "counterpoint_warning";
        title = "Counterpoint warning";
        break;
    }

    pushTask(tasks, {
      kind,
      category,
      title,
      detail: `${issue.voiceA}${issue.voiceB ? ` / ${issue.voiceB}` : ""} · ${issue.messageVi}`,
      severity: issue.severity === "error" ? "error" : "warning",
      measure,
      fix: { type: "jump" },
    });
  }

  if (analysis.score < 60 && analysis.issues.length === 0) {
    pushTask(tasks, {
      kind: "counterpoint_warning",
      category: "counterpoint",
      title: "Counterpoint warning",
      detail: `Voice-leading score ${Math.round(analysis.score)} — review spacing and motion.`,
      severity: "warning",
      measure: 0,
      fix: { type: "jump" },
    });
  }

  return tasks;
}

function orchestrationTasks(
  tracks: Tracks,
  timeSignature: string
): CompositionTask[] {
  const tasks: CompositionTask[] = [];
  const pitched = allPitched(tracks);
  if (pitched.length === 0) return tasks;

  const activeFamilies = (
    ["strings", "woodwinds", "brass", "percussion"] as const
  ).filter((f) => familyCount(tracks, f) > 0).length;

  const heatmap = buildOrchestrationHeatmap({ tracks, timeSignature });
  const activeInstruments = heatmap.instruments.filter((c) => c.activity > 0).length;

  if (activeFamilies < 2 || activeInstruments < 3) {
    pushTask(tasks, {
      kind: "incomplete_orchestration",
      category: "orchestration",
      title: "Incomplete orchestration",
      detail: `${activeFamilies} active families · ${activeInstruments} instruments — assign more parts.`,
      severity: "warning",
      measure: 0,
      fix: { type: "jump" },
    });
  }

  for (const cell of heatmap.overused.slice(0, 3)) {
    pushTask(tasks, {
      kind: "incomplete_orchestration",
      category: "orchestration",
      title: "Incomplete orchestration",
      detail: cell.warningEn ?? `${cell.label} overused (${cell.sharePercent}% share)`,
      severity: "info",
      measure: 0,
      fix: { type: "jump" },
    });
  }

  return tasks;
}

function validationTasks(
  issues: ValidationIssue[],
  tracks: Tracks,
  measureBeats: number
): CompositionTask[] {
  const findMeasure = (noteId: string): number => {
    for (const family of ["strings", "woodwinds", "brass", "percussion"] as const) {
      const note = tracks[family].find((n) => n.id === noteId);
      if (note) return Math.max(0, Math.floor(note.time / measureBeats));
    }
    return 0;
  };

  return issues.map((issue, index) => ({
    id: `validation-${issue.noteId}-${index}`,
    kind: "validation" as const,
    category: "orchestration" as const,
    title: "Range violation",
    detail: issue.message,
    severity: "error" as TaskSeverity,
    measure: findMeasure(issue.noteId),
    noteId: issue.noteId,
    fix: { type: "fix_note" as const, noteId: issue.noteId },
  }));
}

export function buildTaskCenter(input: BuildTaskCenterInput): TaskCenterSnapshot {
  const tasks: CompositionTask[] = [];
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const pitched = allPitched(input.tracks);
  const key = input.globalSettings.key;

  if (pitched.length > 0) {
    const analysis = analyzeTheme(pitched);
    const detectedKey = analysis.suggestedKey;

    tasks.push(...findMissingDominantTasks(input.measureChords, detectedKey));
    tasks.push(...voiceLeadingTasks(input.tracks, detectedKey, measureBeats));
    tasks.push(...orchestrationTasks(input.tracks, input.timeSignature));

    const conductorInput = {
      tracks: input.tracks,
      globalSettings: input.globalSettings,
      measureChords: input.measureChords,
      timeSignature: input.timeSignature,
      mixerLevels: input.mixerLevels,
    };

    for (const issue of analyzeConductorIssues(conductorInput)) {
      if (issue.id === "cadence_weak") {
        const entries = chordEntries(input.measureChords);
        const measure = entries.length >= 2 ? entries[entries.length - 2]!.measure : 0;
        pushTask(tasks, {
          kind: "weak_cadence",
          category: "harmony",
          title: "Weak cadence",
          detail: issue.reason,
          severity: "warning",
          measure,
          fix: { type: "apply_conductor_fix", kind: issue.fixKind },
        });
      } else if (
        issue.id === "brass_too_loud" ||
        issue.id === "woodwinds_covered" ||
        issue.id === "strings_overloaded"
      ) {
        pushTask(tasks, {
          kind: "weak_balance",
          category: "balance",
          title: "Weak balance",
          detail: issue.problem,
          severity: "warning",
          measure: 0,
          fix: { type: "apply_conductor_fix", kind: issue.fixKind },
        });
      }
    }

    const harmonyModel = buildHarmonyTimelineModel({
      tracks: input.tracks,
      measureChords: input.measureChords,
      timeSignature: input.timeSignature,
      homeKey: key,
      harmonySystemId: input.harmonySystemId,
    });

    for (const cell of harmonyModel.cells) {
      if (cell.cadence === "HC" || cell.warnings.includes("Weak tension")) {
        if (cell.cadence === "HC") {
          pushTask(tasks, {
            kind: "weak_cadence",
            category: "harmony",
            title: "Weak cadence",
            detail: `Half cadence on dominant at measure ${cell.measure + 1}.`,
            severity: "info",
            measure: cell.measure,
            fix: { type: "jump" },
          });
        }
      }
      if (cell.parallelMotion === "Parallel motion detected") {
        pushTask(tasks, {
          kind: "counterpoint_warning",
          category: "counterpoint",
          title: "Counterpoint warning",
          detail: `Parallel motion in melody at measure ${cell.measure + 1}.`,
          severity: "warning",
          measure: cell.measure,
          fix: { type: "jump" },
        });
      }
    }

    const tension = buildTensionCurve({
      tracks: input.tracks,
      measureChords: input.measureChords,
      timeSignature: input.timeSignature,
      homeKey: key,
    });

    for (const measure of tension.weakMeasures.slice(0, 6)) {
      pushTask(tasks, {
        kind: "weak_tension",
        category: "harmony",
        title: "Weak tension",
        detail: `Musical tension sags at measure ${measure + 1}.`,
        severity: "info",
        measure,
        fix: { type: "regenerate_tension", measure },
      });
    }

    for (const suggestion of generateAiSuggestions(conductorInput).slice(0, 6)) {
      pushTask(tasks, {
        kind: "ai_recommendation",
        category: "ai",
        title: "AI recommendation",
        detail: `${suggestion.title}: ${suggestion.explain}`,
        severity: "info",
        measure:
          suggestion.kind === "improve_cadence"
            ? (chordEntries(input.measureChords).at(-2)?.measure ?? 0)
            : 0,
        fix: { type: "apply_ai_suggestion", kind: suggestion.kind },
      });
    }
  }

  const validation = input.validationIssues ?? validateOrchestration(input.tracks);
  tasks.push(...validationTasks(validation, input.tracks, measureBeats));

  const severityRank: Record<TaskSeverity, number> = {
    error: 0,
    warning: 1,
    info: 2,
  };

  tasks.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] ||
      (a.measure ?? 999) - (b.measure ?? 999)
  );

  return {
    tasks,
    errorCount: tasks.filter((t) => t.severity === "error").length,
    warningCount: tasks.filter((t) => t.severity === "warning").length,
    infoCount: tasks.filter((t) => t.severity === "info").length,
  };
}
