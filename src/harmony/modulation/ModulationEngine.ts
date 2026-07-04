import { getMeasureCount } from "@/lib/notationUtils";
import type { Note, Tracks } from "@/types/music";
import type { HarmonicTimelineEvent } from "@/types/harmonicTimeline";
import { CircleOfFifthsEngine } from "../circleOfFifths/CircleOfFifthsEngine";
import type { ModulationPathOptions } from "../circleOfFifths/types";
import { KeySignatureEngine } from "../keySignature/KeySignatureEngine";
import { RomanNumeralEngine } from "../romanNumeral/RomanNumeralEngine";
import { UniversalTranspositionEngine } from "../transposition/UniversalTranspositionEngine";
import type { MusicalModel } from "../transposition/types";
import type {
  KeyRelationship,
  ModulationAnalysis,
  ModulationEvent,
  ModulationOptions,
  ModulationPlan,
  ModulationResult,
  ModulationSection,
  ModulationStep,
  ModulationTechnique,
  PivotChordCandidate,
  PlanModulationOptions,
} from "./types";

const TECHNIQUE_VI: Record<ModulationTechnique, string> = {
  direct: "Chuyển giọng trực tiếp",
  pivot_chord: "Qua hợp âm pivot",
  common_tone: "Qua nốt chung (common tone)",
  relative: "Giọng tương đối",
  parallel: "Giọng song hành (parallel)",
  dominant: "Qua dominant (cung quãng 5)",
  subdominant: "Qua subdominant (cung quãng 4)",
  sequential: "Modulation tuần tự trên vòng cung quãng 5",
};

const RELATIONSHIP_VI: Record<KeyRelationship, string> = {
  same: "Cùng giá trị nốt",
  relative: "Tương đối (cùng hóa biểu)",
  parallel: "Song hành (cùng tonic, khác mode)",
  dominant: "Dominant (lên cung quãng 5)",
  subdominant: "Subdominant (xuống cung quãng 4)",
  chromatic: "Chromatic / xa trên vòng",
};

/**
 * Modulation Engine — Phase H8.
 * Lập kế hoạch và áp dụng modulation lên musical model (không rebuild notation).
 * Một API: `modulate(fromKey, toKey, model)`.
 */
export class ModulationEngine {
  private readonly cof = new CircleOfFifthsEngine();
  private readonly ks = new KeySignatureEngine();
  private readonly rn = new RomanNumeralEngine();
  private readonly tx = new UniversalTranspositionEngine();

  /** Khoảng cách ngắn nhất trên vòng cung quãng 5. */
  distance(fromKey: string, toKey: string): number {
    return this.cof.distance(fromKey, toKey);
  }

  /** Đường đi modulation ngắn nhất. */
  modulationPath(
    fromKey: string,
    toKey: string,
    options?: ModulationPathOptions
  ): string[] {
    return this.cof.modulationPath(fromKey, toKey, options);
  }

  normalizeKey(key: string): string {
    return this.cof.formatKey(this.cof.parseKey(key));
  }

  /** Phân loại quan hệ giữa hai key. */
  classifyRelationship(fromKey: string, toKey: string): KeyRelationship {
    const from = this.normalizeKey(fromKey);
    const to = this.normalizeKey(toKey);
    const fromP = this.cof.parseKey(from);
    const toP = this.cof.parseKey(to);

    if (fromP.tonic === toP.tonic && fromP.mode === toP.mode) {
      return "same";
    }
    if (fromP.tonic === toP.tonic && fromP.mode !== toP.mode) {
      return "parallel";
    }
    if (this.ks.compare(from, to).sameSignature) {
      return "relative";
    }
    if (this.normalizeKey(this.cof.dominant(from)) === to) {
      return "dominant";
    }
    if (this.normalizeKey(this.cof.subdominant(from)) === to) {
      return "subdominant";
    }
    return "chromatic";
  }

  /** Tìm hợp âm pivot chung (cùng root PC) giữa hai key. */
  findPivotChords(fromKey: string, toKey: string): PivotChordCandidate[] {
    const from = this.normalizeKey(fromKey);
    const to = this.normalizeKey(toKey);
    const fromTable = this.rn.diatonicTable(from);
    const toTable = this.rn.diatonicTable(to);
    const candidates: PivotChordCandidate[] = [];

    for (const a of fromTable) {
      for (const b of toTable) {
        if (a.rootPitchClass !== b.rootPitchClass) continue;
        if (a.quality !== b.quality) continue;

        const score = this.pivotScore(
          a.roman,
          b.roman,
          a.functionVi,
          b.functionVi
        );
        candidates.push({
          symbol: a.chordSymbol,
          romanFrom: a.roman,
          romanTo: b.roman,
          functionFrom: a.functionVi,
          functionTo: b.functionVi,
          score,
          labelVi: `${a.chordSymbol}: ${a.roman} (${from}) → ${b.roman} (${to})`,
        });
      }
    }

    return candidates.sort((x, y) => y.score - x.score);
  }

  /** Lập kế hoạch modulation (path, pivot, technique). */
  planModulation(
    fromKey: string,
    toKey: string,
    options: PlanModulationOptions = {}
  ): ModulationPlan {
    const from = this.normalizeKey(fromKey);
    const to = this.normalizeKey(toKey);
    const relationship = this.classifyRelationship(from, to);
    const dist = this.distance(from, to);
    const path = this.modulationPath(from, to, {
      preserveMode: options.preserveMode ?? true,
    });
    const pivotChords = this.findPivotChords(from, to);
    const bestPivot = pivotChords[0] ?? null;
    const recommendedTechnique = this.recommendTechnique(
      relationship,
      dist,
      path.length
    );

    const steps: ModulationStep[] = [];
    for (let i = 0; i < path.length - 1; i++) {
      const stepFrom = path[i];
      const stepTo = path[i + 1];
      const stepRel = this.classifyRelationship(stepFrom, stepTo);
      const stepTechnique = this.recommendTechnique(
        stepRel,
        this.distance(stepFrom, stepTo),
        2
      );
      steps.push({
        fromKey: stepFrom,
        toKey: stepTo,
        technique: stepTechnique,
        distance: this.distance(stepFrom, stepTo),
        pivotChord: this.findPivotChords(stepFrom, stepTo)[0]?.symbol,
        labelVi: `${stepFrom} → ${stepTo}: ${TECHNIQUE_VI[stepTechnique]}`,
      });
    }

    return {
      fromKey: from,
      toKey: to,
      relationship,
      recommendedTechnique,
      path,
      steps,
      pivotChords,
      bestPivot,
      distance: dist,
      labelVi: `${from} → ${to}: ${RELATIONSHIP_VI[relationship]}, ${TECHNIQUE_VI[recommendedTechnique]}`,
    };
  }

  /**
   * API chính — modulation toàn bộ musical model.
   * Không rebuild notation; cập nhật pitch/harmony theo technique.
   */
  modulate(
    fromKey: string,
    toKey: string,
    model: MusicalModel,
    options: ModulationOptions = {}
  ): ModulationResult {
    const from = this.normalizeKey(fromKey);
    const to = this.normalizeKey(toKey);
    const plan = this.planModulation(from, to, {
      preserveMode: options.preserveMode,
    });

    const technique =
      !options.technique || options.technique === "auto"
        ? plan.recommendedTechnique
        : options.technique;

    const measureBeats = options.measureBeats ?? 4;
    const pivotMeasure =
      options.pivotMeasure ?? this.inferPivotMeasure(model, measureBeats);
    const pivotChord =
      options.pivotChord ?? plan.bestPivot?.symbol ?? undefined;

    let updated: MusicalModel;

    switch (technique) {
      case "relative":
      case "parallel":
      case "common_tone":
        updated = this.reharmonizeModel(model, to);
        break;
      case "pivot_chord":
        updated = this.applyPivotModulation(
          from,
          to,
          model,
          pivotMeasure,
          measureBeats
        );
        break;
      case "sequential":
        updated = this.applySequentialModulation(
          from,
          to,
          model,
          plan,
          measureBeats
        );
        break;
      default:
        updated = this.tx.changeKey(from, to, model).model;
    }

    updated.key = to;
    const sections = this.buildSections(
      updated,
      plan,
      technique,
      pivotMeasure,
      measureBeats
    );
    const events = this.buildEvents(
      plan,
      sections,
      technique,
      pivotMeasure,
      pivotChord
    );
    updated = this.mergeTimeline(updated, events, to);

    return { model: updated, plan, sections, events };
  }

  /** Phát hiện modulation từ measureChords. */
  analyzeModulations(
    model: MusicalModel,
    measureBeats = 4
  ): ModulationAnalysis[] {
    const chords = model.measureChords;
    if (!chords || Object.keys(chords).length === 0) return [];

    const home = this.normalizeKey(model.key);
    const measures = Object.keys(chords)
      .map(Number)
      .sort((a, b) => a - b);

    const analyses: ModulationAnalysis[] = [];
    let currentKey = home;

    for (const measure of measures) {
      const symbol = chords[measure]?.trim();
      if (!symbol) continue;

      const analysis = this.rn.analyzeChordSymbol(symbol, currentKey);
      if (analysis.isDiatonic) continue;

      const implied = this.impliedKeyFromChord(symbol);
      if (implied === currentKey) continue;

      const rel = this.classifyRelationship(currentKey, implied);
      const technique = this.recommendTechnique(
        rel,
        this.distance(currentKey, implied),
        this.modulationPath(currentKey, implied).length
      );
      const pivot = this.findPivotChords(currentKey, implied)[0];

      analyses.push({
        measure,
        fromKey: currentKey,
        toKey: implied,
        chord: symbol,
        technique,
        pivotChord: pivot?.symbol,
        labelVi: `Ô ${measure}: ${currentKey} → ${implied} (${symbol})`,
      });

      currentKey = implied;
    }

    return analyses;
  }

  private applyPivotModulation(
    fromKey: string,
    toKey: string,
    model: MusicalModel,
    pivotMeasure: number,
    measureBeats: number
  ): MusicalModel {
    const shift = this.tx.semitoneShift(fromKey, toKey);
    if (shift === 0) {
      return this.tx.changeKey(fromKey, toKey, model).model;
    }

    const tracks = this.transposeTracksFromMeasure(
      model.tracks,
      pivotMeasure,
      measureBeats,
      shift,
      toKey
    );

    const measureChords = model.measureChords
      ? this.transposeMeasureChordsFromPivot(
          model.measureChords,
          pivotMeasure,
          fromKey,
          toKey
        )
      : undefined;

    return this.reharmonizeModel({
      ...model,
      tracks,
      measureChords,
    }, toKey);
  }

  private applySequentialModulation(
    fromKey: string,
    toKey: string,
    model: MusicalModel,
    plan: ModulationPlan,
    measureBeats: number
  ): MusicalModel {
    const path = plan.path;
    if (path.length <= 2) {
      return this.tx.changeKey(fromKey, toKey, model).model;
    }

    const measureCount = this.measureCount(model, measureBeats);
    const sectionSize = Math.max(1, Math.ceil(measureCount / (path.length - 1)));

    const working = { ...model, tracks: this.cloneTracks(model.tracks) };
    let cumulativeKey = fromKey;

    for (let i = 1; i < path.length; i++) {
      const sectionStart = (i - 1) * sectionSize;
      const stepTo = path[i];
      const stepShift = this.tx.semitoneShift(cumulativeKey, stepTo);

      if (stepShift !== 0) {
        working.tracks = this.transposeTracksFromMeasure(
          working.tracks,
          sectionStart,
          measureBeats,
          stepShift,
          stepTo,
          true
        );
      }

      if (working.measureChords) {
        working.measureChords = this.transposeMeasureChordsFromPivot(
          working.measureChords,
          sectionStart,
          cumulativeKey,
          stepTo
        );
      }

      cumulativeKey = stepTo;
    }

    return this.reharmonizeModel(working, toKey);
  }

  private transposeTracksFromMeasure(
    tracks: Tracks,
    fromMeasure: number,
    measureBeats: number,
    semitones: number,
    key: string,
    cumulative = false
  ): Tracks {
    const startBeat = fromMeasure * measureBeats;
    const mapNotes = (notes: Note[]) =>
      notes.map((note) => {
        const inRange = cumulative
          ? note.time >= startBeat - 0.001
          : note.time >= startBeat - 0.001;
        if (!inRange || !this.tx.isPitchable(note.pitch)) return note;
        return this.tx.transposeNote(note, semitones, key);
      });

    return {
      strings: mapNotes(tracks.strings),
      woodwinds: mapNotes(tracks.woodwinds),
      brass: mapNotes(tracks.brass),
      percussion: tracks.percussion.map((n) =>
        this.tx.isPitchable(n.pitch) && n.time >= startBeat - 0.001
          ? this.tx.transposeNote(n, semitones, key)
          : n
      ),
    };
  }

  private transposeMeasureChordsFromPivot(
    measureChords: Record<number, string>,
    fromMeasure: number,
    oldKey: string,
    newKey: string
  ): Record<number, string> {
    const out: Record<number, string> = {};
    for (const [m, symbol] of Object.entries(measureChords)) {
      const measure = Number(m);
      out[measure] =
        measure >= fromMeasure
          ? this.tx.transposeChordSymbol(symbol, oldKey, newKey)
          : symbol;
    }
    return out;
  }

  private buildSections(
    model: MusicalModel,
    plan: ModulationPlan,
    technique: ModulationTechnique,
    pivotMeasure: number,
    measureBeats: number
  ): ModulationSection[] {
    const measureCount = this.measureCount(model, measureBeats);

    if (technique === "sequential" && plan.path.length > 2) {
      const sectionSize = Math.max(
        1,
        Math.ceil(measureCount / (plan.path.length - 1))
      );
      return plan.path.slice(0, -1).map((key, i) => ({
        startMeasure: i * sectionSize,
        endMeasure: Math.min(measureCount - 1, (i + 1) * sectionSize - 1),
        key,
        labelVi: `${key} (ô ${i * sectionSize}–${Math.min(measureCount - 1, (i + 1) * sectionSize - 1)})`,
      }));
    }

    if (technique === "pivot_chord" && pivotMeasure > 0) {
      return [
        {
          startMeasure: 0,
          endMeasure: Math.max(0, pivotMeasure - 1),
          key: plan.fromKey,
          labelVi: `${plan.fromKey} (trước pivot)`,
        },
        {
          startMeasure: pivotMeasure,
          endMeasure: Math.max(pivotMeasure, measureCount - 1),
          key: plan.toKey,
          labelVi: `${plan.toKey} (sau pivot)`,
        },
      ];
    }

    return [
      {
        startMeasure: 0,
        endMeasure: Math.max(0, measureCount - 1),
        key: plan.toKey,
        labelVi: plan.toKey,
      },
    ];
  }

  private buildEvents(
    plan: ModulationPlan,
    sections: ModulationSection[],
    technique: ModulationTechnique,
    pivotMeasure: number,
    pivotChord?: string
  ): ModulationEvent[] {
    if (plan.relationship === "same") return [];

    const events: ModulationEvent[] = [];

    if (technique === "pivot_chord") {
      events.push({
        measure: pivotMeasure,
        type: "modulation",
        fromKey: plan.fromKey,
        toKey: plan.toKey,
        technique,
        pivotChord,
        label: TECHNIQUE_VI.pivot_chord,
        detail: pivotChord
          ? `Pivot ${pivotChord}: ${plan.fromKey} → ${plan.toKey}`
          : `${plan.fromKey} → ${plan.toKey}`,
      });
      return events;
    }

    if (technique === "sequential" && sections.length > 1) {
      for (let i = 1; i < sections.length; i++) {
        const prev = sections[i - 1];
        const curr = sections[i];
        events.push({
          measure: curr.startMeasure,
          type: "modulation",
          fromKey: prev.key,
          toKey: curr.key,
          technique,
          label: TECHNIQUE_VI.sequential,
          detail: `${prev.key} → ${curr.key}`,
        });
      }
      return events;
    }

    events.push({
      measure: 0,
      type: "key_change",
      fromKey: plan.fromKey,
      toKey: plan.toKey,
      technique,
      pivotChord,
      label: TECHNIQUE_VI[technique],
      detail: plan.labelVi,
    });

    return events;
  }

  private mergeTimeline(
    model: MusicalModel,
    events: ModulationEvent[],
    homeKey: string
  ): MusicalModel {
    if (events.length === 0) return model;

    const timelineEvents: HarmonicTimelineEvent[] = events.map((e) => ({
      measure: e.measure,
      type: e.type,
      label: e.label,
      detail: e.detail,
    }));

    const existing = model.harmonicTimeline;
    if (existing) {
      return {
        ...model,
        harmonicTimeline: {
          ...existing,
          homeKey,
          events: [...existing.events, ...timelineEvents],
        },
      };
    }

    return {
      ...model,
      harmonicTimeline: {
        homeKey,
        measureCount: Math.max(
          ...events.map((e) => e.measure + 1),
          1
        ),
        cells: [],
        events: timelineEvents,
      },
    };
  }

  private recommendTechnique(
    relationship: KeyRelationship,
    distance: number,
    pathLength: number
  ): ModulationTechnique {
    switch (relationship) {
      case "same":
        return "direct";
      case "relative":
        return "relative";
      case "parallel":
        return "parallel";
      case "dominant":
        return distance === 1 ? "pivot_chord" : "dominant";
      case "subdominant":
        return distance === 1 ? "pivot_chord" : "subdominant";
      default:
        return pathLength > 2 ? "sequential" : "direct";
    }
  }

  private pivotScore(
    romanFrom: string,
    romanTo: string,
    fnFrom: string,
    fnTo: string
  ): number {
    let score = 10;
    if (romanFrom === "V" || romanTo === "I") score += 30;
    if (romanFrom === "IV" || romanTo === "I") score += 20;
    if (romanFrom === "ii" || romanTo === "V") score += 15;
    if (fnFrom.includes("Chủ âm") || fnTo.includes("Chủ âm")) score += 10;
    if (romanFrom === romanTo) score += 5;
    return score;
  }

  private impliedKeyFromChord(symbol: string): string {
    const trimmed = symbol.trim();
    const rootMatch = trimmed.match(/^([A-G](?:#|b)?)/i);
    if (!rootMatch) return "C";

    const rootToken = rootMatch[1];
    const rootName =
      rootToken.charAt(0).toUpperCase() +
      (rootToken.length > 1 ? rootToken.slice(1).replace("B", "b") : "");
    const suffix = trimmed.slice(rootToken.length).toLowerCase();
    const isMinor =
      (suffix.startsWith("m") && !suffix.startsWith("maj")) ||
      suffix.startsWith("min");

    return isMinor ? `${rootName}m` : rootName;
  }

  private reharmonizeModel(model: MusicalModel, newKey: string): MusicalModel {
    const diatonicTable = this.rn.diatonicTable(newKey);
    return {
      ...model,
      key: newKey,
      scale: this.tx.buildScale(newKey),
      chords: diatonicTable.map((entry) => ({
        symbol: entry.chordSymbol,
        roman: entry.roman,
        root: entry.rootPitchClass,
        pitchClasses: this.triadPitchClasses(
          entry.rootPitchClass,
          entry.quality
        ),
      })),
      romans: diatonicTable.map((e) => e.roman),
      progression: model.progression
        ? this.tx.transposeProgression(model.progression, newKey)
        : undefined,
      cadence: model.cadence
        ? this.tx.transposeCadence(model.cadence, newKey)
        : undefined,
      harmonization: model.harmonization,
      voiceLeading: model.voiceLeading,
    };
  }

  private inferPivotMeasure(model: MusicalModel, measureBeats: number): number {
    const count = this.measureCount(model, measureBeats);
    return Math.max(1, Math.floor(count / 2));
  }

  private measureCount(model: MusicalModel, measureBeats: number): number {
    const notes = this.allPitchedNotes(model.tracks);
    const fromChords = model.measureChords
      ? Math.max(...Object.keys(model.measureChords).map(Number), -1) + 1
      : 0;
    return Math.max(
      getMeasureCount(notes, measureBeats, 4),
      fromChords,
      4
    );
  }

  private allPitchedNotes(tracks: Tracks): Note[] {
    return [
      ...tracks.strings,
      ...tracks.woodwinds,
      ...tracks.brass,
      ...tracks.percussion,
    ].filter((n) => n.velocity > 0);
  }

  private cloneTracks(tracks: Tracks): Tracks {
    return {
      strings: tracks.strings.map((n) => ({ ...n })),
      woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
      brass: tracks.brass.map((n) => ({ ...n })),
      percussion: tracks.percussion.map((n) => ({ ...n })),
    };
  }

  private triadPitchClasses(root: number, quality: string): number[] {
    const intervals: Record<string, number[]> = {
      major: [0, 4, 7],
      minor: [0, 3, 7],
      diminished: [0, 3, 6],
      augmented: [0, 4, 8],
    };
    const steps = intervals[quality] ?? intervals.major;
    return steps.map((i) => this.cof.mod12(root + i));
  }
}
