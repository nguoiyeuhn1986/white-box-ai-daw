import { generateHarmonization } from "@/lib/generateHarmonization";
import type { Note, Tracks } from "@/types/music";
import { getDefaultHarmonyContainer } from "../container";
import { CircleOfFifthsEngine } from "../circleOfFifths/CircleOfFifthsEngine";
import { HarmonicTensionEngine } from "../harmonicTension/HarmonicTensionEngine";
import { KeySignatureEngine } from "../keySignature/KeySignatureEngine";
import { ModulationEngine } from "../modulation/ModulationEngine";
import { RomanNumeralEngine } from "../romanNumeral/RomanNumeralEngine";
import { VoiceLeadingAfterTranspositionEngine } from "../voiceLeadingAfterTransposition/VoiceLeadingAfterTranspositionEngine";
import type { KeyRelationship } from "../modulation/types";
import type { HarmonySystemId } from "../types";
import type {
  HarmonicRecommendation,
  HarmonicRecommendationCategory,
  HarmonicRecommendationInput,
  HarmonicRecommendationSnapshot,
} from "./types";

interface NextRomanRule {
  roman: string;
  priority: number;
  reasonEn: string;
  reasonVi: string;
}

const NEXT_AFTER: Record<string, NextRomanRule[]> = {
  I: [
    {
      roman: "IV",
      priority: 92,
      reasonEn: "Subdominant after tonic opens phrase space (I → IV).",
      reasonVi: "Subdominant sau chủ âm mở không gian câu (I → IV).",
    },
    {
      roman: "V",
      priority: 88,
      reasonEn: "Dominant from tonic creates forward motion (I → V).",
      reasonVi: "Dominant từ chủ âm tạo xung lực tiến (I → V).",
    },
    {
      roman: "vi",
      priority: 74,
      reasonEn: "Relative minor adds color without leaving the key.",
      reasonVi: "Giọng thứ tương đối thêm màu mà vẫn trong giọng.",
    },
    {
      roman: "ii",
      priority: 70,
      reasonEn: "Supertonic prepares a ii–V cadence chain.",
      reasonVi: "Siêu chủ âm chuẩn bị chuỗi ii–V.",
    },
  ],
  IV: [
    {
      roman: "V",
      priority: 94,
      reasonEn: "Classic subdominant → dominant preparation (IV → V).",
      reasonVi: "Chuẩn bị dominant cổ điển (IV → V).",
    },
    {
      roman: "I",
      priority: 78,
      reasonEn: "Plagal return IV → I softens the phrase ending.",
      reasonVi: "Plagal IV → I làm mềm kết câu.",
    },
    {
      roman: "ii",
      priority: 72,
      reasonEn: "ii bridges subdominant area toward dominant.",
      reasonVi: "ii nối vùng subdominant hướng dominant.",
    },
  ],
  V: [
    {
      roman: "I",
      priority: 96,
      reasonEn: "Authentic resolution — leading tone resolves up to tonic.",
      reasonVi: "Giải quyết chính thống — leading tone về chủ âm.",
    },
    {
      roman: "vi",
      priority: 82,
      reasonEn: "Deceptive cadence delays resolution for surprise.",
      reasonVi: "Cadence deceptive trì hoãn giải quyết, gây bất ngờ.",
    },
  ],
  ii: [
    {
      roman: "V",
      priority: 95,
      reasonEn: "ii → V is the strongest pre-dominant motion in CPP.",
      reasonVi: "ii → V là chuyển động pre-dominant mạnh nhất trong CPP.",
    },
    {
      roman: "V7",
      priority: 90,
      reasonEn: "Dominant seventh intensifies cadential pull.",
      reasonVi: "Dominant 7 tăng lực hút cadence.",
    },
  ],
  vi: [
    {
      roman: "IV",
      priority: 80,
      reasonEn: "vi → IV restores major brightness in a minor-colored zone.",
      reasonVi: "vi → IV đưa sắc trưởng trở lại sau vùng thứ.",
    },
    {
      roman: "ii",
      priority: 76,
      reasonEn: "vi → ii sets up a full ii–V–I cadence.",
      reasonVi: "vi → ii dựng chuỗi ii–V–I đầy đủ.",
    },
  ],
  iii: [
    {
      roman: "vi",
      priority: 75,
      reasonEn: "Mediant to submediant keeps smooth stepwise bass.",
      reasonVi: "Mediant → submediant giữ bass bước mượt.",
    },
    {
      roman: "IV",
      priority: 72,
      reasonEn: "iii → IV is a common pop/classical pivot.",
      reasonVi: "iii → IV là pivot phổ biến pop/cổ điển.",
    },
  ],
};

/**
 * Harmonic Recommendation Engine — Copilot hòa âm.
 * Gợi ý hợp âm tiếp theo, cadence, modulation, reharm, voice leading + giải thích.
 */
export class HarmonicRecommendationEngine {
  private readonly cof = new CircleOfFifthsEngine();
  private readonly ks = new KeySignatureEngine();
  private readonly rn = new RomanNumeralEngine();
  private readonly mod = new ModulationEngine();
  private readonly tension = new HarmonicTensionEngine();
  private readonly vl = new VoiceLeadingAfterTranspositionEngine();

  recommend(input: HarmonicRecommendationInput): HarmonicRecommendationSnapshot {
    const key = this.cof.formatKey(this.cof.parseKey(input.key));
    const systemId = input.harmonySystemId ?? "classical_common_practice";
    const measures = this.sortedMeasures(input.measureChords);
    const lastMeasure = measures[measures.length - 1] ?? -1;
    const activeMeasure = input.activeMeasure ?? lastMeasure;
    const nextMeasure =
      activeMeasure >= 0 ? activeMeasure + 1 : lastMeasure + 1;

    const romans = measures.map((m) =>
      this.romanCore(
        this.rn.analyzeChordSymbol(input.measureChords[m]!, key).roman
      )
    );
    const lastRoman = romans[romans.length - 1] ?? "I";

    const all: HarmonicRecommendation[] = [
      ...this.nextChordRecommendations(key, lastRoman, nextMeasure, systemId),
      ...this.cadenceRecommendations(key, input.measureChords, measures, romans),
      ...this.modulationRecommendations(key, input.measureChords),
      ...this.reharmonizationRecommendations(key, romans, measures, systemId),
      ...this.voiceLeadingRecommendations(key, input.tracks),
    ];

    all.sort((a, b) => b.priority - a.priority);

    const byCategory = this.groupByCategory(all);

    return {
      key,
      activeMeasure: input.activeMeasure ?? null,
      nextMeasure,
      recommendations: all,
      byCategory,
      summaryEn: `${all.length} harmony copilot ideas — top: ${all[0]?.titleEn ?? "none"}`,
      summaryVi: `${all.length} gợi ý Copilot — ưu tiên: ${all[0]?.titleVi ?? "không có"}`,
    };
  }

  private nextChordRecommendations(
    key: string,
    lastRoman: string,
    nextMeasure: number,
    systemId: HarmonySystemId
  ): HarmonicRecommendation[] {
    const rules = NEXT_AFTER[lastRoman] ?? NEXT_AFTER.I ?? [];
    const tension = this.tension.analyze({ key, measureChords: {} });

    return rules.slice(0, 4).map((rule, i) => {
      const chord = this.rn.chordSymbol(rule.roman, key);
      let priority = rule.priority;
      if (/^V/i.test(rule.roman) && tension.climax.shouldBuildClimax) {
        priority = Math.min(100, priority + 6);
      }
      if (systemId === "jazz" && rule.roman === "V7") {
        priority = Math.min(100, priority + 5);
      }

      return {
        id: `next_${rule.roman}_${i}`,
        category: "next_chord" as const,
        titleEn: `Next: ${rule.roman} (${chord})`,
        titleVi: `Tiếp theo: ${rule.roman} (${chord})`,
        chord,
        roman: rule.roman,
        measure: nextMeasure,
        priority,
        reasonEn: rule.reasonEn,
        reasonVi: rule.reasonVi,
        patch: {
          action: "set_chord",
          measureChords: { [nextMeasure]: chord },
        },
      };
    });
  }

  private cadenceRecommendations(
    key: string,
    measureChords: Record<number, string>,
    measures: number[],
    romans: string[]
  ): HarmonicRecommendation[] {
    const out: HarmonicRecommendation[] = [];
    const cadence = getDefaultHarmonyContainer().engine.generateCadence({ key });
    const V = this.rn.chordSymbol("V", key);
    const I = this.rn.chordSymbol("I", key);
    const vi = this.rn.chordSymbol("vi", key);

    const tail = romans.slice(-2);
    const hasPac =
      /^V/i.test(tail[0] ?? "") && /^I$/i.test(tail[1] ?? "");

    const lastM = measures[measures.length - 1] ?? 3;
    const penult = measures[measures.length - 2] ?? Math.max(0, lastM - 1);

    if (!hasPac && measures.length >= 1) {
      out.push({
        id: "cadence_pac",
        category: "cadence",
        titleEn: `Authentic cadence (PAC): ${V} → ${I}`,
        titleVi: `Cadence chính thống (PAC): ${V} → ${I}`,
        chord: I,
        roman: "I",
        measure: lastM,
        priority: 93,
        reasonEn:
          "Perfect authentic cadence (V→I) gives the strongest tonal closure in common practice.",
        reasonVi:
          "PAC (V→I) cho cảm giác kết thúc rõ nhất trong hòa âm cổ điển.",
        patch: {
          action: "set_progression_tail",
          measureChords: { [penult]: V, [lastM]: I },
        },
      });
    }

    out.push({
      id: "cadence_deceptive",
      category: "cadence",
      titleEn: `Deceptive cadence: ${V} → ${vi}`,
      titleVi: `Cadence deceptive: ${V} → ${vi}`,
      chord: vi,
      roman: "vi",
      measure: lastM,
      priority: hasPac ? 68 : 80,
      reasonEn:
        "Deceptive motion avoids immediate tonic — useful before a final PAC or extension.",
      reasonVi:
        "Deceptive tránh về tonic ngay — hữu ích trước PAC thật hoặc mở rộng câu.",
      patch: {
        action: "set_progression_tail",
        measureChords: { [penult]: V, [lastM]: vi },
      },
    });

    const plagalIV = this.rn.chordSymbol("IV", key);
    out.push({
      id: "cadence_plagal",
      category: "cadence",
      titleEn: `Plagal cadence: ${plagalIV} → ${I}`,
      titleVi: `Cadence plagal: ${plagalIV} → ${I}`,
      chord: I,
      roman: "I",
      measure: lastM,
      priority: 72,
      reasonEn: cadence.type === "plagal"
        ? "System cadence profile favors plagal color — 'Amen' ending."
        : "Plagal IV→I adds warmth after a dominant-heavy phrase.",
      reasonVi:
        "Plagal IV→I thêm ấm áp sau câu nhiều dominant.",
      patch: {
        action: "set_progression_tail",
        measureChords: { [penult]: plagalIV, [lastM]: I },
      },
    });

    return out;
  }

  private modulationRecommendations(
    key: string,
    measureChords: Record<number, string>
  ): HarmonicRecommendation[] {
    const candidates: { targetKey: string; relationship: KeyRelationship }[] =
      [];

    const dominant = this.cof.dominant(key);
    candidates.push({
      targetKey: dominant,
      relationship: this.mod.classifyRelationship(key, dominant),
    });

    const parsed = this.cof.parseKey(key);
    if (parsed.mode === "major") {
      candidates.push({
        targetKey: this.cof.relativeMinor(key),
        relationship: "relative",
      });
      const iiiKey = this.cof.formatKey({
        tonic: this.rn.rootPitchClass("iii", key),
        mode: "minor",
      });
      candidates.push({
        targetKey: iiiKey,
        relationship: this.mod.classifyRelationship(key, iiiKey),
      });
    } else {
      candidates.push({
        targetKey: this.cof.relativeMajor(key),
        relationship: "relative",
      });
    }

    const seen = new Set<string>();
    return candidates
      .filter((c) => {
        if (c.targetKey === key || seen.has(c.targetKey)) return false;
        seen.add(c.targetKey);
        return true;
      })
      .map((c, i) => {
        const plan = this.mod.planModulation(key, c.targetKey);
        const label = this.ks.getSignature(c.targetKey).labelEn;
        return {
          id: `mod_${c.targetKey}_${i}`,
          category: "modulation" as const,
          titleEn: `Modulate to ${label}`,
          titleVi: `Modulation sang ${label}`,
          targetKey: c.targetKey,
          priority:
            c.relationship === "dominant"
              ? 85
              : c.relationship === "relative"
                ? 82
                : 70,
          reasonEn: `${plan.labelVi} — ${plan.recommendedTechnique} via ${plan.path.join(" → ")}.`,
          reasonVi: `${plan.labelVi} — kỹ thuật ${plan.recommendedTechnique}, đường đi ${plan.path.join(" → ")}.`,
          patch: {
            action: "modulate",
            modulateToKey: c.targetKey,
          },
        };
      });
  }

  private reharmonizationRecommendations(
    key: string,
    romans: string[],
    measures: number[],
    systemId: HarmonySystemId
  ): HarmonicRecommendation[] {
    const out: HarmonicRecommendation[] = [];
    const parsed = this.cof.parseKey(key);
    const parallel =
      parsed.mode === "major"
        ? this.cof.formatKey({ tonic: parsed.tonic, mode: "minor" })
        : this.cof.formatKey({ tonic: parsed.tonic, mode: "major" });

    const cores = romans.map((r) => this.romanCore(r));
    const hasV = cores.some((r) => /^V/i.test(r));
    const insertAt = measures[measures.length - 2] ?? 1;

    if (!cores.some((r) => /^V\/V/i.test(r)) && hasV) {
      const VofV = this.secondaryDominantSymbol("V", key);
      out.push({
        id: "reharm_secondary_dominant",
        category: "reharmonization",
        titleEn: `Secondary dominant: ${VofV} (V/V)`,
        titleVi: `Dominant phụ: ${VofV} (V/V)`,
        chord: VofV,
        roman: "V/V",
        measure: insertAt,
        priority: 88,
        reasonEn:
          "Secondary dominant tonicizes the approaching V — heightens cadential tension.",
        reasonVi:
          "Dominant phụ hóa trưởng V sắp tới — tăng căng thẳng cadence.",
        patch: {
          action: "insert_chord",
          measureChords: { [insertAt]: VofV },
        },
      });
    }

    if (parsed.mode === "major" && !cores.includes("iv")) {
      const iv = this.borrowedMinorSymbol("IV", key);
      out.push({
        id: "reharm_borrow_iv",
        category: "reharmonization",
        titleEn: `Borrowed iv from ${parallel}`,
        titleVi: `Mượn iv từ ${parallel}`,
        chord: iv,
        roman: "iv",
        measure: insertAt,
        priority: 84,
        reasonEn:
          "Modal interchange — minor iv before V adds pathos without leaving the key.",
        reasonVi:
          "Modal interchange — iv thứ trước V thêm sắc thái buồn mà vẫn trong giọng.",
        patch: {
          action: "insert_chord",
          measureChords: { [insertAt]: iv },
        },
      });
    }

    if (systemId === "jazz") {
      const tritone = this.tritoneSubSymbol(key);
      out.push({
        id: "reharm_tritone",
        category: "reharmonization",
        titleEn: `Tritone substitution: ${tritone}`,
        titleVi: `Thế chỗ tritone: ${tritone}`,
        chord: tritone,
        roman: "bII7",
        measure: insertAt,
        priority: 79,
        reasonEn:
          "Jazz tritone sub shares guide tones with V7 — smooth chromatic bass.",
        reasonVi:
          "Tritone sub jazz chia guide tones với V7 — bass chromatic mượt.",
        patch: {
          action: "insert_chord",
          measureChords: { [insertAt]: tritone },
        },
      });
    }

    const ii = this.rn.chordSymbol("ii", key);
    const V7 = this.rn.chordSymbol("V7", key);
    const I = this.rn.chordSymbol("I", key);
    out.push({
      id: "reharm_ii_v_i",
      category: "reharmonization",
      titleEn: `ii–V7–I turnaround: ${ii} → ${V7} → ${I}`,
      titleVi: `Turnaround ii–V7–I: ${ii} → ${V7} → ${I}`,
      chord: V7,
      roman: "V7",
      measure: measures[measures.length - 1] ?? 3,
      priority: 81,
      reasonEn:
        "Standard turnaround reharmonizes the tail for jazz and classical extensions.",
      reasonVi:
        "Turnaround chuẩn tái hòa âm đuôi progression cho jazz và mở rộng cổ điển.",
      patch: {
        action: "set_progression_tail",
        measureChords: {
          [insertAt]: ii,
          [insertAt + 1]: V7,
          [insertAt + 2]: I,
        },
      },
    });

    return out;
  }

  private voiceLeadingRecommendations(
    key: string,
    tracks: Tracks
  ): HarmonicRecommendation[] {
    const melody = this.melodyNotes(tracks);
    if (melody.length < 2) {
      return [
        {
          id: "vl_need_melody",
          category: "voice_leading",
          titleEn: "Add melody for voice-leading analysis",
          titleVi: "Thêm giai điệu để phân tích voice leading",
          priority: 40,
          reasonEn:
            "SATB voice-leading checks need at least two melody notes on the strings track.",
          reasonVi:
            "Kiểm tra SATB cần ít nhất hai nốt giai điệu trên bè dây.",
          patch: { action: "info_only" },
        },
      ];
    }

    const harm = generateHarmonization(melody, key);
    const analysis = this.vl.analyze(harm, key);
    const out: HarmonicRecommendation[] = [];

    if (analysis.score < 85) {
      const topIssue = analysis.issues[0];
      out.push({
        id: "vl_repair_satb",
        category: "voice_leading",
        titleEn: `Improve voice leading (score ${analysis.score}/100)`,
        titleVi: `Cải thiện voice leading (điểm ${analysis.score}/100)`,
        priority: 90,
        reasonEn: topIssue
          ? `${topIssue.messageVi} — run repair to resolve parallels and crossings.`
          : "Inner voices have spacing issues — prefer stepwise motion and avoid parallel 5ths.",
        reasonVi: topIssue
          ? `${topIssue.messageVi} — chạy sửa để giải quyết song song và crossing.`
          : "Các bè nội bộ cần khoảng cách tốt hơn — ưu tiên bước nguyên âm, tránh quãng 5 song song.",
        patch: { action: "info_only" },
      });
    }

    for (const hint of analysis.hints.slice(0, 2)) {
      out.push({
        id: `vl_hint_${out.length}`,
        category: "voice_leading",
        titleEn: "Voice-leading guideline",
        titleVi: "Nguyên tắc voice leading",
        priority: 65,
        reasonEn: hint,
        reasonVi: hint,
        patch: { action: "info_only" },
      });
    }

    if (out.length === 0) {
      out.push({
        id: "vl_good",
        category: "voice_leading",
        titleEn: `Voice leading is solid (${analysis.score}/100)`,
        titleVi: `Voice leading tốt (${analysis.score}/100)`,
        priority: 55,
        reasonEn: "Current SATB spacing follows common-practice norms.",
        reasonVi: "Khoảng cách SATB hiện tại phù hợp chuẩn cổ điển.",
        patch: { action: "info_only" },
      });
    }

    return out;
  }

  private groupByCategory(
    all: HarmonicRecommendation[]
  ): Record<HarmonicRecommendationCategory, HarmonicRecommendation[]> {
    const empty = (): Record<
      HarmonicRecommendationCategory,
      HarmonicRecommendation[]
    > => ({
      next_chord: [],
      cadence: [],
      modulation: [],
      reharmonization: [],
      voice_leading: [],
    });
    const grouped = empty();
    for (const rec of all) {
      grouped[rec.category].push(rec);
    }
    return grouped;
  }

  private melodyNotes(tracks: Tracks): Note[] {
    return [...tracks.strings]
      .filter((n) => n.velocity > 0)
      .sort((a, b) => a.time - b.time);
  }

  private sortedMeasures(chords: Record<number, string>): number[] {
    return Object.keys(chords)
      .map(Number)
      .filter((n) => !Number.isNaN(n) && chords[n]?.trim())
      .sort((a, b) => a - b);
  }

  private romanCore(roman: string): string {
    return roman.replace(/(maj7|m7|dim7|hdim7|°7|7|Δ|sus4|sus2).*$/i, "").trim();
  }

  private secondaryDominantSymbol(targetRoman: string, key: string): string {
    const core = targetRoman.replace(/7$/i, "");
    const targetRoot = this.rn.rootPitchClass(core, key);
    const secRoot = this.cof.addSemitones(targetRoot, 7);
    return this.rn.analyzeRoot(secRoot, key, undefined, "major", "7").chordSymbol;
  }

  private borrowedMinorSymbol(majorRoman: string, key: string): string {
    const root = this.rn.rootPitchClass(majorRoman, key);
    return this.rn.analyzeRoot(root, key, undefined, "minor").chordSymbol;
  }

  private tritoneSubSymbol(key: string): string {
    const vRoot = this.rn.rootPitchClass("V", key);
    const subRoot = this.cof.addSemitones(vRoot, 6);
    return this.rn.analyzeRoot(subRoot, key, undefined, "major", "7").chordSymbol;
  }
}
