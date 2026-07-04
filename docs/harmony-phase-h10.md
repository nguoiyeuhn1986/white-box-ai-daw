# Phase H10 — Harmony Timeline UI

Giao diện **Harmony Framework** tích hợp các engine H4–H9 vào Orchestra Inspector và `useMusicStore`.

## Mục tiêu

- Panel **Harmony Timeline UI** theo mockup: Key, hệ hòa âm, timeline số La Mã, cadence, modulation, vòng cung quãng 5 tương tác, voice leading, gợi ý AI
- Store actions: `changeScoreKey` (H7), `modulateScoreTo` (H8 + H9)
- Snapshot builder thuần logic (testable) — không rebuild notation

## Kiến trúc

```mermaid
flowchart LR
  Store["useMusicStore"]
  Snap["buildHarmonyTimelineFrameworkSnapshot"]
  UI["HarmonyTimelineFrameworkPanel"]
  H4["CircleOfFifthsEngine"]
  H5["KeySignatureEngine"]
  H6["RomanNumeralEngine"]
  H7["UniversalTranspositionEngine"]
  H8["ModulationEngine"]
  H9["VoiceLeadingAfterTranspositionEngine"]

  Store --> Snap
  Snap --> H4
  Snap --> H5
  Snap --> H6
  Snap --> H9
  Snap --> UI
  UI -->|click key| Store
  Store --> H7
  Store --> H8
  Store --> H9
```

## Files

| File | Vai trò |
|------|---------|
| `src/types/harmonyTimelineFramework.ts` | Types snapshot UI |
| `src/lib/harmonyTimelineFramework.ts` | `buildHarmonyTimelineFrameworkSnapshot`, cadence, suggestions |
| `src/lib/buildMusicalModel.ts` | `buildMusicalModelFromStore` |
| `src/components/HarmonyTimelineFrameworkPanel.tsx` | Panel H10 |
| `src/components/CircleOfFifthsWheel.tsx` | Vòng cung quãng 5 SVG clickable |
| `src/store/useMusicStore.ts` | `changeScoreKey`, `modulateScoreTo` |

## Store API

### `changeScoreKey(newKey)`

Transpose toàn bộ score bằng `UniversalTranspositionEngine.changeKey` — cập nhật tracks, measure chords, clipboard, `globalSettings.key`.

### `modulateScoreTo(newKey)`

1. `ModulationEngine.modulate` với kế hoạch pivot/relative/direct
2. `VoiceLeadingAfterTranspositionEngine.applyToModel` nếu có harmonization từ melody strings
3. Cập nhật store tương tự H7

## UI sections (mockup)

- **Key** — `KeySignatureEngine.labelEn`
- **Current Harmony System** — `harmonySystemId` → Classical / Jazz / …
- **Alternative Systems** — chuyển `harmonySystemId`
- **Harmony Timeline** — romans từ `measureChords` hoặc `I → IV → V → I`
- **Cadence** — PAC / Plagal / Deceptive / Half
- **Current Modulation** — từ `buildHarmonicTimeline` events
- **Suggested Modulations** — dominant, relative, mediant (iii)
- **Circle of Fifths** — click → `modulateScoreTo`
- **Roman Numerals** — chuỗi romans
- **Voice Leading** — H9 score trên harmonization melody strings
- **AI Harmony Suggestions** — secondary dominant, modal interchange, borrow iv, delay cadence

## Tests

```bash
npm test -- src/harmony/__tests__/harmonyTimelineFramework.test.ts
```

## Liên kết

- [harmony-framework.md](./harmony-framework.md) — roadmap tổng
- [harmony-phase-h9.md](./harmony-phase-h9.md) — voice leading sau transpose
