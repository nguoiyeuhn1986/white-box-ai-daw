import type { HarmonyProfileDataset } from "../knowledgeTypes";

const MODE_INTERVALS: Record<string, number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
};

function modeChords(scale: number[], romans: string[], symbols: string[]): HarmonyProfileDataset["chords"] {
  return scale.map((root, i) => ({
    symbol: symbols[i],
    roman: romans[i],
    functionVi: `Bậc ${i + 1} — ${romans[i]}`,
    pitchClasses: [root, scale[(i + 2) % 7], scale[(i + 4) % 7]],
  }));
}

export const CHURCH_MODE_PROFILES: Record<string, HarmonyProfileDataset> = {
  ionian: {
    id: "ionian",
    category: "church_mode",
    nameVi: "Ionian (giáo điệu trưởng)",
    nameEn: "Ionian",
    scale: {
      intervals: MODE_INTERVALS.ionian,
      pitchClasses: MODE_INTERVALS.ionian,
      labelVi: "Trùng thang trưởng — sáng, ổn định",
      labelEn: "Major scale",
    },
    chords: modeChords(
      MODE_INTERVALS.ionian,
      ["I", "ii", "iii", "IV", "V", "vi", "vii°"],
      ["C", "Dm", "Em", "F", "G", "Am", "Bdim"]
    ),
    characteristicIntervals: [
      { semitones: 7, nameVi: "Quãng 5 hoàn hảo", nameEn: "P5" },
      { semitones: 4, nameVi: "Quãng 3 trưởng", nameEn: "M3" },
    ],
    colorTones: [{ semitones: 11, nameVi: "Si dẫn", nameEn: "Leading tone" }],
    cadences: [
      {
        id: "authentic",
        labelVi: "V → I xác lập",
        progression: ["G", "C"],
        descriptionVi: "Cadence trưởng chuẩn.",
      },
    ],
    voiceLeadingRules: [
      "Giống hòa âm trưởng cổ điển.",
      "Lề dẫn đi lên về chủ âm.",
    ],
    commonProgressions: [
      { id: "ionian-1", labelVi: "I–V–vi–IV", chords: ["C", "G", "Am", "F"] },
    ],
    emotionalProfileVi: "Tươi sáng, vui, ổn định — nền tảng pop và thánh ca trưởng.",
  },

  dorian: {
    id: "dorian",
    category: "church_mode",
    nameVi: "Dorian",
    nameEn: "Dorian",
    scale: {
      intervals: MODE_INTERVALS.dorian,
      pitchClasses: MODE_INTERVALS.dorian,
      labelVi: "Thứ với La trưởng (nốt 6)",
      labelEn: "Minor with major 6th",
    },
    chords: modeChords(
      MODE_INTERVALS.dorian,
      ["i", "ii", "bIII", "IV", "v", "vi°", "bVII"],
      ["Cm", "Dm", "Eb", "F", "Gm", "Adim", "Bb"]
    ),
    characteristicIntervals: [
      { semitones: 9, nameVi: "La trưởng (M6)", nameEn: "Major sixth" },
      { semitones: 3, nameVi: "Quãng 3 thứ", nameEn: "m3" },
    ],
    colorTones: [{ semitones: 9, nameVi: "M6 — không u ám như Aeolian", nameEn: "Bright 6" }],
    cadences: [
      {
        id: "modal",
        labelVi: "i → IV (không V–I)",
        progression: ["Cm", "F"],
        descriptionVi: "Cadence modal, treo trên IV.",
      },
    ],
    voiceLeadingRules: [
      "Tránh leading tone cổ điển; ưu tiên groove.",
      "IV trưởng là màu đặc trưng.",
    ],
    commonProgressions: [
      { id: "dorian-1", labelVi: "i–IV–i–v", chords: ["Cm", "F", "Cm", "Gm"] },
    ],
    emotionalProfileVi: "Funk, jazz nhẹ, cool — vừa thứ vừa sáng.",
  },

  phrygian: {
    id: "phrygian",
    category: "church_mode",
    nameVi: "Phrygian",
    nameEn: "Phrygian",
    scale: {
      intervals: MODE_INTERVALS.phrygian,
      pitchClasses: MODE_INTERVALS.phrygian,
      labelVi: "Thứ với Si giáng (b2)",
      labelEn: "Minor with flat second",
    },
    chords: modeChords(
      MODE_INTERVALS.phrygian,
      ["i", "bII", "bIII", "iv", "v°", "bVI", "bvii"],
      ["Cm", "Db", "Eb", "Fm", "Gdim", "Ab", "Bb"]
    ),
    characteristicIntervals: [
      { semitones: 1, nameVi: "b2 — màu Tây Ban Nha / Ả Rập", nameEn: "Flat second" },
      { semitones: 3, nameVi: "Quãng 3 thứ", nameEn: "m3" },
    ],
    colorTones: [{ semitones: 1, nameVi: "Db vào C — half-step bass", nameEn: "Phrygian cadence" }],
    cadences: [
      {
        id: "phrygian-cadence",
        labelVi: "bII → i",
        progression: ["Db", "Cm"],
        descriptionVi: "Cadence Phrygian kinh điển.",
      },
    ],
    voiceLeadingRules: [
      "Bass bII → i thường là nửa cung.",
      "Tránh hướng V trưởng cổ điển.",
    ],
    commonProgressions: [
      { id: "phrygian-1", labelVi: "i–bII–bIII", chords: ["Cm", "Db", "Eb"] },
    ],
    emotionalProfileVi: "U ám, exotic, flamenco — căng từ b2.",
  },

  lydian: {
    id: "lydian",
    category: "church_mode",
    nameVi: "Lydian",
    nameEn: "Lydian",
    scale: {
      intervals: MODE_INTERVALS.lydian,
      pitchClasses: MODE_INTERVALS.lydian,
      labelVi: "Trưởng với Fa thăng (#4)",
      labelEn: "Major with sharp fourth",
    },
    chords: modeChords(
      MODE_INTERVALS.lydian,
      ["I", "II", "iii", "#iv°", "V", "vi", "vii"],
      ["C", "D", "Em", "F#dim", "G", "Am", "B"]
    ),
    characteristicIntervals: [
      { semitones: 6, nameVi: "#4 / b5 — sáng, bay", nameEn: "Augmented fourth" },
      { semitones: 4, nameVi: "Quãng 3 trưởng", nameEn: "M3" },
    ],
    colorTones: [{ semitones: 6, nameVi: "F# — màu ấn tượng / sci-fi", nameEn: "#4" }],
    cadences: [
      {
        id: "lydian-open",
        labelVi: "V → I mở",
        progression: ["G", "C"],
        descriptionVi: "Ít trọng cadence xác lập.",
      },
    ],
    voiceLeadingRules: [
      "Giữ #4 trên melody để duy trì màu.",
      "Hợp âm maj7#11 phổ biến.",
    ],
    commonProgressions: [
      { id: "lydian-1", labelVi: "I–II–I", chords: ["C", "D", "C"] },
    ],
    emotionalProfileVi: "Bay bổng, kỳ ảo, cinematic — thiếu trọng lực xuống.",
  },

  mixolydian: {
    id: "mixolydian",
    category: "church_mode",
    nameVi: "Mixolydian",
    nameEn: "Mixolydian",
    scale: {
      intervals: MODE_INTERVALS.mixolydian,
      pitchClasses: MODE_INTERVALS.mixolydian,
      labelVi: "Trưởng với Si giáng (b7)",
      labelEn: "Major with flat seventh",
    },
    chords: modeChords(
      MODE_INTERVALS.mixolydian,
      ["I", "ii", "iii°", "IV", "v", "vi", "bVII"],
      ["C", "Dm", "Edim", "F", "Gm", "Am", "Bb"]
    ),
    characteristicIntervals: [
      { semitones: 10, nameVi: "b7 — blues / rock", nameEn: "Flat seventh" },
      { semitones: 7, nameVi: "Quãng 5", nameEn: "P5" },
    ],
    colorTones: [{ semitones: 10, nameVi: "Bb trên C — dominant 7 ảo", nameEn: "b7 color" }],
    cadences: [
      {
        id: "mix-bVII-I",
        labelVi: "bVII → I",
        progression: ["Bb", "C"],
        descriptionVi: "Cadence rock modal.",
      },
    ],
    voiceLeadingRules: [
      "V thường là hợp âm thứ (v) không có leading tone.",
      "bVII–I là chuyển mạnh.",
    ],
    commonProgressions: [
      { id: "mix-1", labelVi: "I–bVII–IV", chords: ["C", "Bb", "F"] },
    ],
    emotionalProfileVi: "Rock, folk, blues trưởng — vui nhưng không ‘sạch’ như Ionian.",
  },

  aeolian: {
    id: "aeolian",
    category: "church_mode",
    nameVi: "Aeolian (giáo điệu thứ)",
    nameEn: "Aeolian",
    scale: {
      intervals: MODE_INTERVALS.aeolian,
      pitchClasses: MODE_INTERVALS.aeolian,
      labelVi: "Thang thứ tự nhiên",
      labelEn: "Natural minor",
    },
    chords: modeChords(
      MODE_INTERVALS.aeolian,
      ["i", "ii°", "bIII", "iv", "v", "bVI", "bVII"],
      ["Cm", "Ddim", "Eb", "Fm", "Gm", "Ab", "Bb"]
    ),
    characteristicIntervals: [
      { semitones: 3, nameVi: "Quãng 3 thứ", nameEn: "m3" },
      { semitones: 8, nameVi: "Quãng 6 thứ", nameEn: "m6" },
    ],
    colorTones: [{ semitones: 8, nameVi: "Ab — màu u buồn", nameEn: "bVI" }],
    cadences: [
      {
        id: "aeolian-v-i",
        labelVi: "v → i (yếu hơn V–I)",
        progression: ["Gm", "Cm"],
        descriptionVi: "Cadence thứ tự nhiên.",
      },
    ],
    voiceLeadingRules: [
      "v thay V — leading tone yếu.",
      "bVI–bVII–i phổ biến trong metal/pop thứ.",
    ],
    commonProgressions: [
      { id: "aeolian-1", labelVi: "i–bVI–bVII", chords: ["Cm", "Ab", "Bb"] },
    ],
    emotionalProfileVi: "Buồn, introspective — thứ tự nhiên mặc định.",
  },

  locrian: {
    id: "locrian",
    category: "church_mode",
    nameVi: "Locrian",
    nameEn: "Locrian",
    scale: {
      intervals: MODE_INTERVALS.locrian,
      pitchClasses: MODE_INTERVALS.locrian,
      labelVi: "Thứ với quãng 5 giảm (b5)",
      labelEn: "Diminished fifth",
    },
    chords: modeChords(
      MODE_INTERVALS.locrian,
      ["i°", "bII", "biii", "iv", "bV", "bVI", "bvii"],
      ["Cdim", "Db", "Eb", "Fm", "Gb", "Ab", "Bb"]
    ),
    characteristicIntervals: [
      { semitones: 6, nameVi: "b5 — không ổn định", nameEn: "Diminished fifth" },
      { semitones: 1, nameVi: "b2", nameEn: "b2" },
    ],
    colorTones: [{ semitones: 6, nameVi: "Gb — tritone trên chủ âm", nameEn: "Unstable" }],
    cadences: [
      {
        id: "locrian-none",
        labelVi: "Không cadence xác lập",
        progression: ["Cdim", "Db"],
        descriptionVi: "i° không cho cảm giác ‘về nhà’.",
      },
    ],
    voiceLeadingRules: [
      "Hiếm làm tonal center lâu dài.",
      "Thích hợp passing / half-dim trên V.",
    ],
    commonProgressions: [
      { id: "locrian-1", labelVi: "i°–bII", chords: ["Cdim", "Db"] },
    ],
    emotionalProfileVi: "Căng, không ổn định, hiếm dùng làm tonal center.",
  },
};
