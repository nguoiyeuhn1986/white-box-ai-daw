import type { AsianTraditionId, HarmonyProfileDataset } from "../knowledgeTypes";

function asianProfile(
  id: AsianTraditionId,
  nameVi: string,
  nameEn: string,
  scale: HarmonyProfileDataset["scale"],
  chords: HarmonyProfileDataset["chords"],
  extra: Omit<
    HarmonyProfileDataset,
    "id" | "category" | "nameVi" | "nameEn" | "scale" | "chords"
  >
): HarmonyProfileDataset {
  return {
    id,
    category: "asian",
    nameVi,
    nameEn,
    scale,
    chords,
    ...extra,
  };
}

/** Thang In-sen (yo) — tham chiếu C = 0 */
const JAPANESE_INSEN = [0, 1, 5, 7, 8] as const;

/** Hệ ngũ cung Gong (Cung–Thương–Giác–Chỉ–Vũ) */
const CHINESE_GONG = [0, 2, 4, 7, 9] as const;

/** Ngũ công / ngũ cung dân ca Việt */
const VIETNAMESE_PENTA = [0, 2, 4, 7, 9] as const;

/** Raga Bhoopali / pentatonic Ấn — Sa Re Ga Pa Dha */
const INDIAN_BOOPALI = [0, 2, 4, 7, 9] as const;

/** Maqam Rast — thất âm với quãng 3/4 */
const ARABIC_RAST = [0, 2, 3, 5, 7, 9, 10] as const;

/** Dastgah Shur — thang Ba Tư truyền thống */
const PERSIAN_SHUR = [0, 1, 4, 5, 7, 8, 11] as const;

export const ASIAN_TRADITION_IDS: AsianTraditionId[] = [
  "japanese",
  "chinese",
  "vietnamese",
  "indian",
  "arabic",
  "persian",
];

export const ASIAN_PROFILES: Record<AsianTraditionId, HarmonyProfileDataset> = {
  japanese: asianProfile(
    "japanese",
    "Hòa âm Nhật Bản (Gagaku / Min'yō)",
    "Japanese Harmony",
    {
      intervals: [...JAPANESE_INSEN],
      pitchClasses: [...JAPANESE_INSEN],
      labelVi: "In-sen / yo — ngũ cung Nhật",
      labelEn: "In-sen / yo pentatonic",
    },
    [
      { symbol: "C", roman: "1", functionVi: "Chủ — nền shakuhachi", pitchClasses: [0, 4, 7] },
      { symbol: "Db", roman: "b2", functionVi: "In — nửa cung đặc trưng", pitchClasses: [1, 5, 8] },
      { symbol: "F", roman: "4", functionVi: "Màu tre / koto", pitchClasses: [5, 8, 0] },
      { symbol: "Ab", roman: "b6", functionVi: "Màu u tĩnh", pitchClasses: [8, 0, 3] },
      { symbol: "G", roman: "5", functionVi: "Ngự — pedal", pitchClasses: [7, 11, 2] },
    ],
    {
      characteristicIntervals: [
        { semitones: 1, nameVi: "b2 — In scale (nửa cung)", nameEn: "Half step (In)" },
        { semitones: 3, nameVi: "Khoảng 3 nửa cung liên tiếp", nameEn: "Minor third span" },
        { semitones: 7, nameVi: "Quãng 5 — pedal shō / biwa", nameEn: "Perfect fifth" },
      ],
      colorTones: [
        { semitones: 1, nameVi: "Db — gagaku, shakuhachi", nameEn: "Db color" },
        { semitones: 8, nameVi: "Ab — màu tĩnh lặng", nameEn: "Ab color" },
      ],
      cadences: [
        {
          id: "jp-open",
          labelVi: "Kết mở trên chủ (ma)",
          progression: ["F", "C"],
          descriptionVi:
            "Không cadence phương Tây — giải quyết mềm, để khoảng lặng (間 ma).",
        },
        {
          id: "jp-pedal",
          labelVi: "Pedal 5 → 1",
          progression: ["G", "C"],
          descriptionVi: "Ngự cố định, melody tự do trên nền.",
        },
      ],
      voiceLeadingRules: [
        "Khoảng lặng (ma) quan trọng như nốt nhạc.",
        "Tránh hòa âm phương Tây dày — ưu tiên ostinato và pedal.",
        "Melody độc tuyến: shakuhachi, koto, shamisen.",
        "Không leading-tone giải quyết kiểu CPP.",
        "Hòa âm mỏng: drone, octaves, fifths.",
      ],
      commonProgressions: [
        { id: "jp-1", labelVi: "1–b2–4–1", chords: ["C", "Db", "F", "C"], romans: ["1", "b2", "4", "1"] },
        { id: "jp-2", labelVi: "Pedal 5 — 1–4–5–1", chords: ["C", "F", "G", "C"] },
        { id: "jp-3", labelVi: "Min'yō — b2–4–1", chords: ["Db", "F", "C"] },
      ],
      emotionalProfileVi:
        "Tĩnh lặng, thiền, phong cảnh bốn mùa — khoảng trống (ma), nửa cung In-sen, không căng thẳng dominant phương Tây. Gợi gagaku, shakuhachi, min'yō.",
    }
  ),

  chinese: asianProfile(
    "chinese",
    "Hòa âm Trung Hoa (Ngũ cung / Cung điệu)",
    "Chinese Harmony",
    {
      intervals: [...CHINESE_GONG],
      pitchClasses: [...CHINESE_GONG],
      labelVi: "Ngũ cung Gong (Cung–Thương–Giác–Chỉ–Vũ)",
      labelEn: "Gong pentatonic system",
    },
    [
      { symbol: "C", roman: "Gong", functionVi: "Cung — chủ, ổn định", pitchClasses: [0, 4, 7] },
      { symbol: "D", roman: "Shang", functionVi: "Thương — lên", pitchClasses: [2, 5, 9] },
      { symbol: "E", roman: "Jue", functionVi: "Giác — sáng, mở", pitchClasses: [4, 7, 11] },
      { symbol: "G", roman: "Zhi", functionVi: "Chỉ — ngự, căng", pitchClasses: [7, 11, 2] },
      { symbol: "A", roman: "Yu", functionVi: "Vũ — thứ nhẹ, kết", pitchClasses: [9, 0, 4] },
      { symbol: "F", roman: "Bian", functionVi: "Biến cung (khi mở thất cung)", pitchClasses: [5, 9, 0] },
    ],
    {
      characteristicIntervals: [
        { semitones: 4, nameVi: "Quãng 3 trưởng trong tổ hợp", nameEn: "Major third" },
        { semitones: 5, nameVi: "Quãng 4 hoàn hảo — khoảng cách cung", nameEn: "Perfect fourth" },
        { semitones: 7, nameVi: "Quãng 5 — Zhi (Chỉ)", nameEn: "Perfect fifth" },
      ],
      colorTones: [
        { semitones: 10, nameVi: "Biến cung (变宫) — mở rộng thất cung", nameEn: "Variable seventh" },
        { semitones: 1, nameVi: "Biến chỉ (变徵) — màu Giác", nameEn: "Variable third" },
      ],
      cadences: [
        {
          id: "gong",
          labelVi: "Về Cung (Gong)",
          progression: ["G", "C"],
          descriptionVi: "Chỉ (Zhi) → Cung — giải quyết trong hệ ngũ cung.",
        },
        {
          id: "yu-gong",
          labelVi: "Vũ → Cung",
          progression: ["Am", "C"],
          descriptionVi: "Màu thứ nhẹ về chủ — cân bằng âm dương.",
        },
      ],
      voiceLeadingRules: [
        "Melody theo ngữ khí từng cung (Gong, Shang, Jue, Zhi, Yu).",
        "Hòa âm nhẹ — erhu, pipa, guzheng trộn tầng.",
        "Tránh voice-leading dày kiểu phương Tây.",
        "Nhịp và ornament (倚音) là phần không tách rời melody.",
        "Khi mở thất cung: dùng Biến cung / Biến chỉ có kiểm soát.",
      ],
      commonProgressions: [
        { id: "cn-1", labelVi: "Gong–Zhi–Yu–Gong", chords: ["C", "G", "Am", "C"] },
        { id: "cn-2", labelVi: "Gong–Shang–Jue–Zhi", chords: ["C", "D", "E", "G"] },
        { id: "cn-3", labelVi: "Cung điệu dân gian — Gong–Yu", chords: ["C", "Am", "C"] },
      ],
      emotionalProfileVi:
        "Thanh tao, gắn thiên nhiên, triết lý âm dương cân bằng — ngũ cung Gong, melody độc tuyến trên nền nhẹ. Gợi dân ca Jiangnan, nhạc cổ truyền.",
    }
  ),

  vietnamese: asianProfile(
    "vietnamese",
    "Hòa âm Việt Nam (Ngũ công / Dân ca)",
    "Vietnamese Harmony",
    {
      intervals: [...VIETNAMESE_PENTA],
      pitchClasses: [...VIETNAMESE_PENTA],
      labelVi: "Ngũ công — thang dân ca Việt",
      labelEn: "Vietnamese pentatonic / ngũ công",
    },
    [
      { symbol: "C", roman: "1", functionVi: "Chủ — nền đàn tranh", pitchClasses: [0, 4, 7] },
      { symbol: "F", roman: "4", functionVi: "Ngựa — hòa điệu quan họ", pitchClasses: [5, 9, 0] },
      { symbol: "G", roman: "5", functionVi: "Lên xuống quãng 5", pitchClasses: [7, 11, 2] },
      { symbol: "Am", roman: "6", functionVi: "Màu thứ dân gian", pitchClasses: [9, 0, 4] },
      { symbol: "D", roman: "2", functionVi: "Hòa âm đệm nhẹ", pitchClasses: [2, 5, 9] },
    ],
    {
      characteristicIntervals: [
        { semitones: 7, nameVi: "Quãng 5 — hòa ca, liền mạch", nameEn: "Perfect fifth" },
        { semitones: 2, nameVi: "Quãng 2 — luyến láy", nameEn: "Major second" },
        { semitones: 4, nameVi: "Quãng 3 trưởng — hòa bình", nameEn: "Major third" },
      ],
      colorTones: [
        { semitones: 6, nameVi: "F# — luyến / sáo trúc ornament", nameEn: "Ornament tone" },
        { semitones: 10, nameVi: "Bb — hạ giọng Nam Bộ", nameEn: "Southern regional color" },
        { semitones: 1, nameVi: "Db — nhồng nhịp / hòa Nam", nameEn: "Southern harmony color" },
      ],
      cadences: [
        {
          id: "vn-pent",
          labelVi: "Hạ giọng về chủ",
          progression: ["G", "C"],
          descriptionVi: "Kết đơn giản — xẩm, quan họ, lý trăng.",
        },
        {
          id: "vn-ly",
          labelVi: "Lý — treo rồi về",
          progression: ["F", "G", "C"],
          descriptionVi: "Chuỗi dân ca: subdominant → dominant mềm → chủ.",
        },
      ],
      voiceLeadingRules: [
        "Ưu tiên melody và luyến láy (nhồng, luyến, móc) hơn hòa âm dày.",
        "Đàn tranh / sáo trúc / nguyệt: drone và octaves.",
        "Giữ không gian cho giọng hát dân gian (quan họ, ca trù).",
        "Hòa âm đệm nhẹ — không che ornament.",
        "Nhịp lẻ và ngân (portamento) là đặc trưng, không ép về CPP.",
      ],
      commonProgressions: [
        { id: "vn-1", labelVi: "1–5–6–1", chords: ["C", "G", "Am", "C"] },
        { id: "vn-2", labelVi: "Dân ca Nam — 1–4–5", chords: ["C", "F", "G"] },
        { id: "vn-3", labelVi: "Quan họ — 1–4–1–5", chords: ["C", "F", "C", "G"] },
      ],
      emotionalProfileVi:
        "Gần gũi, đồng quê, hòa bình — quan họ, lý trăng, ca trù, hát xẩm. Ornament Việt (luyến, nhồng) quan trọng hơn cadence phương Tây.",
    }
  ),

  indian: asianProfile(
    "indian",
    "Hòa âm Ấn Độ (Raga / Drone)",
    "Indian Harmony",
    {
      intervals: [...INDIAN_BOOPALI],
      pitchClasses: [...INDIAN_BOOPALI],
      labelVi: "Raga Bhoopali — Sa Re Ga Pa Dha",
      labelEn: "Raga Bhoopali pentatonic",
    },
    [
      { symbol: "C", roman: "Sa", functionVi: "Shadja — chủ, drone", pitchClasses: [0, 4, 7] },
      { symbol: "D", roman: "Re", functionVi: "Rishabh — nền melody", pitchClasses: [2, 5, 9] },
      { symbol: "E", roman: "Ga", functionVi: "Gandhar — sáng", pitchClasses: [4, 7, 11] },
      { symbol: "G", roman: "Pa", functionVi: "Pancham — drone thứ hai", pitchClasses: [7, 11, 2] },
      { symbol: "A", roman: "Dha", functionVi: "Dhaivat — căng", pitchClasses: [9, 0, 4] },
    ],
    {
      characteristicIntervals: [
        { semitones: 7, nameVi: "Pa (Pancham) — drone Sa–Pa", nameEn: "Perfect fifth drone" },
        { semitones: 4, nameVi: "Ga — quãng 3 trưởng", nameEn: "Major third" },
        { semitones: 2, nameVi: "Re — bước ngắn trong alap", nameEn: "Major second" },
      ],
      colorTones: [
        { semitones: 1, nameVi: "Komal (b2) — raga khác (Bhairav)", nameEn: "Flat second" },
        { semitones: 8, nameVi: "Komal Ga — màu raga thứ", nameEn: "Minor third color" },
        { semitones: 10, nameVi: "Komal Ni — về Sa", nameEn: "Leading flat seventh" },
      ],
      cadences: [
        {
          id: "in-sa",
          labelVi: "Về Sa (Sam)",
          progression: ["G", "C"],
          descriptionVi: "Sam — điểm nghỉ trên Shadja, thường sau Pa.",
        },
        {
          id: "in-pa-sa",
          labelVi: "Pa → Sa drone",
          progression: ["G", "C"],
          descriptionVi: "Giải quyết về drone chủ — không hòa âm CPP.",
        },
      ],
      voiceLeadingRules: [
        "Drone (tambura / shruti) trên Sa và Pa là nền cố định.",
        "Melody (raga) độc tuyến — không hòa âm dày che alap / gat.",
        "Vakra (đường đi zigzag) và gamak (ornament) là bắt buộc.",
        "Tala (nhịp chu kỳ) quan trọng hơn chord progression.",
        "Tránh hợp âm tây phương — chỉ layer nhẹ khi fusion.",
      ],
      commonProgressions: [
        { id: "in-1", labelVi: "Drone Sa–Pa — melody tự do", chords: ["C", "G", "C"] },
        { id: "in-2", labelVi: "Sa–Re–Ga–Pa", chords: ["C", "D", "E", "G"] },
        { id: "in-3", labelVi: "Về Sam — Pa–Sa", chords: ["G", "C"] },
      ],
      emotionalProfileVi:
        "Tâm linh, trầm tĩnh, tập trung — drone Sa–Pa, raga Bhoopali sáng và thanh. Alap mở rộng, ornament (gamak) là linh hồn. Không cadence dominant phương Tây.",
    }
  ),

  arabic: asianProfile(
    "arabic",
    "Hòa âm Ả Rập (Maqam / Ajnas)",
    "Arabic Harmony",
    {
      intervals: [...ARABIC_RAST],
      pitchClasses: [...ARABIC_RAST],
      labelVi: "Maqam Rast — thất âm với quãng 3/4",
      labelEn: "Maqam Rast heptatonic",
    },
    [
      { symbol: "C", roman: "Rast", functionVi: "Duka — chủ maqam", pitchClasses: [0, 4, 7] },
      { symbol: "D", roman: "Duka", functionVi: "Jins Rast trên 2", pitchClasses: [2, 5, 9] },
      { symbol: "Eb", roman: "Sikah", functionVi: "Quãng 3/4 — đặc trưng", pitchClasses: [3, 7, 10] },
      { symbol: "F", roman: "Jaharkah", functionVi: "Jins trên 4", pitchClasses: [5, 9, 0] },
      { symbol: "G", roman: "Nawa", functionVi: "Ngự — 5", pitchClasses: [7, 11, 2] },
      { symbol: "A", roman: "Husayni", functionVi: "Jins trên 6", pitchClasses: [9, 0, 4] },
      { symbol: "Bb", roman: "Ajam", functionVi: "Màu major trên 7", pitchClasses: [10, 2, 5] },
    ],
    {
      characteristicIntervals: [
        { semitones: 3, nameVi: "Quãng 3/4 (sikah) — microtone", nameEn: "Three-quarter tone" },
        { semitones: 7, nameVi: "Quãng 5 — jins nawa", nameEn: "Perfect fifth" },
        { semitones: 10, nameVi: "Quãng 7 nhỏ — leading về Rast", nameEn: "Minor seventh" },
      ],
      colorTones: [
        { semitones: 3, nameVi: "Sikah — quãng 3/4 đặc trưng Maqam", nameEn: "Sikah interval" },
        { semitones: 1, nameVi: "Komal — jins bayati / hijaz", nameEn: "Half-flat color" },
        { semitones: 6, nameVi: "Tritone — jins hijaz", nameEn: "Augmented second region" },
      ],
      cadences: [
        {
          id: "ar-rast",
          labelVi: "Về Rast (tonic)",
          progression: ["G", "C"],
          descriptionVi: "Nawa → Duka — giải quyết maqam.",
        },
        {
          id: "ar-qfl",
          labelVi: "Qafala — kết maqam",
          progression: ["Bb", "C"],
          descriptionVi: "Chuỗi kết truyền thống về chủ.",
        },
      ],
      voiceLeadingRules: [
        "Maqam là melody + ajnas (tổ hợp 3–4 nốt), không phải chord stack.",
        "Microtone (quãng 3/4) chỉ trong melody — hòa âm phụ tối giản.",
        "Oud / qanun: arpeggio và unison hơn block chord.",
        "Iqa (nhịp) và taqsim (tự do) xen kẽ progression.",
        "Tránh hòa âm jazz/Western che sikah.",
      ],
      commonProgressions: [
        { id: "ar-1", labelVi: "Rast — Duka–Nawa–Rast", chords: ["C", "G", "C"] },
        { id: "ar-2", labelVi: "Jins Rast — C–D–Eb–F", chords: ["C", "D", "Eb", "F"] },
        { id: "ar-3", labelVi: "Muwashshah — về Rast", chords: ["G", "Bb", "C"] },
      ],
      emotionalProfileVi:
        "Uy nghi, trữ tình, địa Trung Đông — maqam Rast vui tươi nhưng sâu. Quãng 3/4 (sikah) là màu không có trong hệ 12-TET thuần. Oud, ney, qanun.",
    }
  ),

  persian: asianProfile(
    "persian",
    "Hòa âm Ba Tư (Dastgah / Gusheh)",
    "Persian Harmony",
    {
      intervals: [...PERSIAN_SHUR],
      pitchClasses: [...PERSIAN_SHUR],
      labelVi: "Dastgah Shur — thang Ba Tư truyền thống",
      labelEn: "Dastgah Shur scale",
    },
    [
      { symbol: "C", roman: "Shur", functionVi: "Shur — chủ dastgah", pitchClasses: [0, 4, 7] },
      { symbol: "Db", roman: "Koron", functionVi: "Koron (b2) — microtone", pitchClasses: [1, 5, 8] },
      { symbol: "F", roman: "Mahur", functionVi: "Jins trên 4", pitchClasses: [5, 9, 0] },
      { symbol: "G", roman: "Segah", functionVi: "Ngự — 5", pitchClasses: [7, 11, 2] },
      { symbol: "Ab", roman: "Dashti", functionVi: "Màu buồn dashti", pitchClasses: [8, 0, 3] },
      { symbol: "B", roman: "Homayun", functionVi: "Leading về Shur", pitchClasses: [11, 2, 5] },
    ],
    {
      characteristicIntervals: [
        { semitones: 1, nameVi: "Koron (b2) — nửa cung Ba Tư", nameEn: "Persian half-flat" },
        { semitones: 3, nameVi: "Quãng 3/4 trong Segah", nameEn: "Three-quarter tone" },
        { semitones: 8, nameVi: "b6 — màu dashti", nameEn: "Minor sixth color" },
      ],
      colorTones: [
        { semitones: 1, nameVi: "Db koron — đặc trưng Shur", nameEn: "Koron" },
        { semitones: 3, nameVi: "Eb sori — nửa thăng", nameEn: "Sori half-sharp" },
        { semitones: 6, nameVi: "F# — jins chahargah", nameEn: "Sharp fourth region" },
      ],
      cadences: [
        {
          id: "fa-shur",
          labelVi: "Về Shur",
          progression: ["G", "C"],
          descriptionVi: "Segah → Shur — kết dastgah.",
        },
        {
          id: "fa-foroud",
          labelVi: "Foroud — hạ từ gusheh",
          progression: ["B", "C"],
          descriptionVi: "Descent từ gusheh về chủ Shur.",
        },
      ],
      voiceLeadingRules: [
        "Dastgah là tập gusheh (đoạn melody) — không progression cố định.",
        "Santur / tar / setar: heterophony và drone.",
        "Koron và sori (microtone) chỉ trong melody.",
        "Radif: học thuộc đường melody trước khi hòa âm.",
        "Hòa âm phụ: fifths, octaves — tránh jazz voicing.",
      ],
      commonProgressions: [
        { id: "fa-1", labelVi: "Shur — chủ–ngự–chủ", chords: ["C", "G", "C"] },
        { id: "fa-2", labelVi: "Dashti — Ab–F–C", chords: ["Ab", "F", "C"] },
        { id: "fa-3", labelVi: "Foroud — B–G–C", chords: ["B", "G", "C"] },
      ],
      emotionalProfileVi:
        "Sâu lắng, hoài niệm, địa Ba Tư — dastgah Shur buồn man mác. Koron (b2) và gusheh dashti tạo màu đặc trưng. Santur, ney, avaz.",
    }
  ),
};
