import { getOrchestraInstrument, ORCHESTRA_BY_FAMILY } from "@/lib/orchestraInstruments";
import { parseTimeSignature } from "@/lib/notationUtils";
import { parsePitch } from "@/lib/pitchUtils";
import type {
  InstrumentHeatmapCell,
  OrchestrationHeatmapAnalysis,
  OrchestrationSection,
  RegisterBand,
} from "@/types/orchestrationHeatmap";
import type { Note, Tracks } from "@/types/music";

const OVERUSE_SHARE_THRESHOLD = 28;
const OVERUSE_ACTIVITY_THRESHOLD = 72;
const OVERUSE_DENSITY_THRESHOLD = 68;

export interface BuildOrchestrationHeatmapInput {
  tracks: Tracks;
  timeSignature: string;
  section?: OrchestrationSection;
}

export function allPitchedNotes(tracks: Tracks): Note[] {
  return (Object.keys(tracks) as (keyof Tracks)[])
    .flatMap((family) => tracks[family])
    .filter((n) => n.velocity > 0);
}

export function collectNotesForInstrument(
  tracks: Tracks,
  instrumentId: string
): Note[] {
  return notesForInstrument(allPitchedNotes(tracks), instrumentId);
}

function notesForInstrument(allNotes: Note[], instrumentId: string): Note[] {
  const def = getOrchestraInstrument(instrumentId);
  if (!def) return [];

  return allNotes.filter((n) => {
    const inst = (n.instrument ?? "").toLowerCase();
    if (!inst) return false;
    if (inst === instrumentId.toLowerCase()) return true;
    if (inst === def.sample.toLowerCase()) {
      if (instrumentId === "violin1" || instrumentId === "violin2") {
        return inst === instrumentId.toLowerCase();
      }
      return true;
    }
    if (instrumentId === "violin1") {
      return inst === "violin1" || inst === "violin";
    }
    if (instrumentId === "violin2") {
      return inst === "violin2";
    }
    if (instrumentId === "trumpet2") {
      return inst === "trumpet2";
    }
    return inst.includes(instrumentId.toLowerCase());
  });
}

function scoreSpan(notes: Note[]): number {
  if (notes.length === 0) return 1;
  const start = Math.min(...notes.map((n) => n.time));
  const end = Math.max(...notes.map((n) => n.time + n.duration));
  return Math.max(end - start, 0.25);
}

function activityScore(notes: Note[], span: number): number {
  if (notes.length === 0 || span <= 0) return 0;
  const covered = notes.reduce((s, n) => s + n.duration, 0);
  const ratio = Math.min(1, covered / span);
  const countBoost = Math.min(40, notes.length * 3);
  return Math.round(Math.min(100, ratio * 60 + countBoost));
}

function densityScore(notes: Note[]): number {
  if (notes.length === 0) return 0;

  const events: { time: number; delta: number }[] = [];
  for (const n of notes) {
    events.push({ time: n.time, delta: 1 });
    events.push({ time: n.time + n.duration, delta: -1 });
  }
  events.sort((a, b) => a.time - b.time || b.delta - a.delta);

  let current = 0;
  let peak = 0;
  for (const e of events) {
    current += e.delta;
    peak = Math.max(peak, current);
  }

  const notesPerBeat =
    notes.length /
    Math.max(
      0.25,
      Math.max(...notes.map((n) => n.time + n.duration)) -
        Math.min(...notes.map((n) => n.time))
    );

  return Math.round(
    Math.min(100, peak * 22 + notesPerBeat * 18)
  );
}

function registerBand(avgMidi: number): RegisterBand {
  if (avgMidi < 55) return "low";
  if (avgMidi < 67) return "mid";
  return "high";
}

function registerScore(avgMidi: number): number {
  return Math.round(Math.min(100, Math.max(0, ((avgMidi - 36) / 60) * 100)));
}

function dynamicsScore(notes: Note[]): number {
  if (notes.length === 0) return 0;
  const avg = notes.reduce((s, n) => s + n.velocity, 0) / notes.length;
  return Math.round(Math.min(100, (avg / 127) * 100));
}

function instrumentList(section: OrchestrationSection) {
  if (section === "all") {
    return Object.values(ORCHESTRA_BY_FAMILY).flat();
  }
  return ORCHESTRA_BY_FAMILY[section];
}

/** Phân tích heatmap orchestration cho từng nhạc cụ. */
export function buildOrchestrationHeatmap(
  input: BuildOrchestrationHeatmapInput
): OrchestrationHeatmapAnalysis {
  const section = input.section ?? "all";
  const allNotes = allPitchedNotes(input.tracks);
  const span = scoreSpan(allNotes);
  const totalNotes = allNotes.length;
  const instruments = instrumentList(section);

  const cells: InstrumentHeatmapCell[] = instruments.map((def) => {
    const notes = notesForInstrument(allNotes, def.id);
    const noteCount = notes.length;
    const sharePercent =
      totalNotes > 0 ? Math.round((noteCount / totalNotes) * 100) : 0;

    const midis =
      notes.length > 0 ? notes.map((n) => parsePitch(n.pitch)) : [];
    const avgMidi =
      midis.length > 0
        ? midis.reduce((a, b) => a + b, 0) / midis.length
        : 60;

    const activity = activityScore(notes, span);
    const density = densityScore(notes);
    const register = notes.length > 0 ? registerBand(avgMidi) : "—";
    const regScore = notes.length > 0 ? registerScore(avgMidi) : 0;
    const dynamics = dynamicsScore(notes);

    const activeCount = instruments.filter(
      (i) => notesForInstrument(allNotes, i.id).length > 0
    ).length;
    const fairShare = activeCount > 0 ? 100 / activeCount : 100;

    const isOverused =
      noteCount > 0 &&
      (sharePercent >= OVERUSE_SHARE_THRESHOLD ||
        (activity >= OVERUSE_ACTIVITY_THRESHOLD &&
          density >= OVERUSE_DENSITY_THRESHOLD) ||
        sharePercent >= fairShare * 2.2);

    let warningEn: string | null = null;
    let warningVi: string | null = null;
    if (isOverused) {
      warningEn = `${def.label} carries ${sharePercent}% of notes — consider thinning or redistributing.`;
      warningVi = `${def.label} chiếm ${sharePercent}% nốt — nên giảm hoặc phân bổ lại.`;
    }

    return {
      instrumentId: def.id,
      label: def.label,
      family: def.family,
      icon: def.icon,
      noteCount,
      activity,
      density,
      register,
      registerScore: regScore,
      dynamics,
      sharePercent,
      isOverused,
      warningVi,
      warningEn,
    };
  });

  cells.sort((a, b) => b.noteCount - a.noteCount);

  const overused = cells.filter((c) => c.isOverused);
  const { measureBeats } = parseTimeSignature(input.timeSignature);

  return {
    instruments: cells,
    overused,
    totalNotes,
    scoreSpanBeats: span,
    summaryEn:
      overused.length > 0
        ? `${overused.length} overused · ${totalNotes} notes · ${span.toFixed(1)} beats`
        : `${totalNotes} notes · balanced orchestration`,
    summaryVi:
      overused.length > 0
        ? `${overused.length} nhạc cụ lạm dụng · ${totalNotes} nốt`
        : `${totalNotes} nốt · orchestration cân bằng`,
  };
}

/** Màu heatmap theo intensity 0–100. */
export function heatmapColor(
  value: number,
  overused = false
): string {
  if (value <= 0) return "#1a1a1a";
  if (overused) return `rgba(255, 100, 80, ${0.35 + (value / 100) * 0.55})`;
  const t = value / 100;
  const r = Math.round(40 + t * 180);
  const g = Math.round(60 + (1 - t) * 100);
  const b = Math.round(80 + (1 - t) * 60);
  return `rgba(${r}, ${g}, ${b}, ${0.45 + t * 0.45})`;
}
