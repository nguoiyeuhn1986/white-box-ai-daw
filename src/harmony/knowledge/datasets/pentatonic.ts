import type { HarmonyProfileDataset } from "../knowledgeTypes";

function pentProfile(
  id: string,
  nameVi: string,
  nameEn: string,
  intervals: number[],
  chords: HarmonyProfileDataset["chords"],
  extra: Partial<HarmonyProfileDataset>
): HarmonyProfileDataset {
  return {
    id,
    category: "pentatonic",
    nameVi,
    nameEn,
    scale: {
      intervals,
      pitchClasses: intervals,
      labelVi: extra.scale?.labelVi ?? nameVi,
      labelEn: extra.scale?.labelEn ?? nameEn,
    },
    chords,
    characteristicIntervals: extra.characteristicIntervals ?? [],
    colorTones: extra.colorTones ?? [],
    cadences: extra.cadences ?? [],
    voiceLeadingRules: extra.voiceLeadingRules ?? [],
    commonProgressions: extra.commonProgressions ?? [],
    emotionalProfileVi: extra.emotionalProfileVi ?? "",
  };
}

export const PENTATONIC_PROFILES: Record<string, HarmonyProfileDataset> = {
  major: pentProfile(
    "major",
    "Ngũ cung trưởng",
    "Major Pentatonic",
    [0, 2, 4, 7, 9],
    [
      { symbol: "C", roman: "1", functionVi: "Chủ", pitchClasses: [0, 4, 7] },
      { symbol: "F", roman: "4", functionVi: "Dưới chủ", pitchClasses: [5, 9, 0] },
      { symbol: "G", roman: "5", functionVi: "Ngự", pitchClasses: [7, 11, 2] },
      { symbol: "Am", roman: "6", functionVi: "Tương đối", pitchClasses: [9, 0, 4] },
    ],
    {
      characteristicIntervals: [
        { semitones: 4, nameVi: "Quãng 3 trưởng (đầy đủ khi thêm)", nameEn: "M3" },
        { semitones: 7, nameVi: "Quãng 5 hoàn hảo", nameEn: "P5" },
      ],
      colorTones: [
        { semitones: 11, nameVi: "Si (ngoài thang) — màu dẫn", nameEn: "Leading tone outside" },
      ],
      cadences: [
        {
          id: "pent-major",
          labelVi: "5 → 1 (ngũ cung)",
          progression: ["G", "C"],
          descriptionVi: "Giải quyết đơn giản trong phạm vi ngũ cung.",
        },
      ],
      voiceLeadingRules: [
        "Tránh nốt ngoài thang trừ khi ornament.",
        "Melody thường bước ngắn hoặc nhảy quãng 5.",
        "Hòa âm tối giản — drone hoặc bốn hợp âm chính.",
      ],
      commonProgressions: [
        { id: "p-maj-1", labelVi: "1–4–1–5", chords: ["C", "F", "C", "G"] },
      ],
      emotionalProfileVi:
        "Sáng, trong, an lành — folk, country, thiếu nhi. Ít căng thẳng hòa âm.",
    }
  ),

  minor: pentProfile(
    "minor",
    "Ngũ cung thứ",
    "Minor Pentatonic",
    [0, 3, 5, 7, 10],
    [
      { symbol: "Cm", roman: "1", functionVi: "Chủ thứ", pitchClasses: [0, 3, 7] },
      { symbol: "Fm", roman: "4", functionVi: "Dưới chủ", pitchClasses: [5, 8, 0] },
      { symbol: "Gm", roman: "5", functionVi: "Ngự", pitchClasses: [7, 10, 2] },
      { symbol: "Eb", roman: "b3", functionVi: "Màu thứ", pitchClasses: [3, 7, 10] },
    ],
    {
      characteristicIntervals: [
        { semitones: 3, nameVi: "Quãng 3 thứ", nameEn: "m3" },
        { semitones: 10, nameVi: "Quãng 7 thứ (blue note)", nameEn: "m7" },
      ],
      colorTones: [
        { semitones: 8, nameVi: "b5 / blue note khi bend", nameEn: "Blue note" },
      ],
      cadences: [
        {
          id: "pent-minor",
          labelVi: "5 → 1 thứ",
          progression: ["Gm", "Cm"],
          descriptionVi: "Kết blues / rock thứ.",
        },
      ],
      voiceLeadingRules: [
        "Bend và slide chấp nhận được trên guitar.",
        "Tránh leading tone trưởng cổ điển.",
      ],
      commonProgressions: [
        { id: "p-min-1", labelVi: "1–b3–4–5", chords: ["Cm", "Eb", "Fm", "Gm"] },
      ],
      emotionalProfileVi:
        "Blues, rock, soul — u ám nhưng groove mạnh.",
    }
  ),

  korean: pentProfile(
    "korean",
    "Ngũ cung Hàn Quốc (Kyemyonjo / Pyeongjo)",
    "Korean Pentatonic",
    [0, 3, 5, 7, 10],
    [
      { symbol: "Cm", roman: "1", functionVi: "Kyemyonjo — thứ", pitchClasses: [0, 3, 7] },
      { symbol: "Fm", roman: "4", functionVi: "Dưới chủ", pitchClasses: [5, 8, 0] },
      { symbol: "Gm", roman: "5", functionVi: "Ngự", pitchClasses: [7, 10, 2] },
      { symbol: "Eb", roman: "b3", functionVi: "Màu thứ", pitchClasses: [3, 7, 10] },
    ],
    {
      characteristicIntervals: [
        { semitones: 3, nameVi: "Quãng 3 thứ", nameEn: "m3" },
        { semitones: 1, nameVi: "Semitone ornament (sigimsae)", nameEn: "Ornament" },
      ],
      colorTones: [
        { semitones: 1, nameVi: "Db — sigimsae / nửa cung trang trí", nameEn: "Sigimsae" },
        { semitones: 8, nameVi: "Ab — màu u buồn pansori", nameEn: "Pansori" },
      ],
      cadences: [
        {
          id: "kr-pent",
          labelVi: "Kết pansori",
          progression: ["Gm", "Cm"],
          descriptionVi: "Giải quyết thứ, cảm xúc kịch tính.",
        },
      ],
      voiceLeadingRules: [
        "Sigimsae (ornament) là phần không tách rời melody.",
        "Pansori: giọng hát dẫn, hòa âm tối giản.",
        "Tránh hòa âm phương Tây che melody.",
      ],
      commonProgressions: [
        { id: "kr-1", labelVi: "Kyemyonjo 1–4–5", chords: ["Cm", "Fm", "Gm"] },
      ],
      emotionalProfileVi:
        "Buồn man mác (Han), pansori — thứ ngũ cung với ornament đặc trưng Hàn.",
    }
  ),
};
