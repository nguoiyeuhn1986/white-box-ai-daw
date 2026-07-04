# Harmonic Similarity Engine

So sánh **hai tiến trình hòa âm**, **hai chủ đề**, hoặc **hai đoạn nhạc** — trả về điểm tương đồng và mức biến đổi để AI tránh lặp quá mức.

## Metrics

| Output | Ý nghĩa |
|--------|---------|
| **score** | Tương đồng 0–100 |
| **variation** | Biến đổi = 100 − score |
| **repetitionRisk** | `low` / `moderate` / `high` |
| **breakdown.harmonic** | Romans, transitions, cadence tail |
| **breakdown.melodic** | Pitch + interval contour |
| **breakdown.rhythmic** | Duration pattern |

## API

```typescript
import { HarmonicSimilarityEngine } from "@/harmony";

const engine = new HarmonicSimilarityEngine();

// Hai progression
engine.compareProgressions(
  { key: "C", measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" } },
  { key: "C", measureChords: { 0: "C", 1: "Am", 2: "Dm", 3: "G" } }
);

// Hai chủ đề (mảng Note)
engine.compareThemes({ notes: motifA }, { notes: motifB });

// Hai đoạn (melody + chords)
engine.compareSegments(
  { key: "C", notes: segmentA, measureChords: chordsA },
  { key: "C", notes: segmentB, measureChords: chordsB }
);

// So với thư viện theme
engine.compareThemeToLibrary({ notes: motif }, libraryEntries);
```

## Thuật toán (tóm tắt)

- **Progression**: LCS trên romans + Jaccard bigram chuyển hợp âm + bonus cadence tail
- **Theme**: Levenshtein pitch class + contour hướng interval + rhythm normalized
- **Segment**: 50% harmonic + 50% melodic (+ nhịp điệu phụ)

## Ngưỡng repetition risk

| Score | Risk |
|-------|------|
| ≥ 82 | `high` — nên đổi material |
| 55–81 | `moderate` — còn phát triển được |
| < 55 | `low` — đủ khác biệt |

## Tích hợp

| Consumer | Cách dùng |
|----------|-----------|
| `analyzeMusicIntelligence` | Thư viện theme + motif→phrase nội bộ |
| `MusicIntelligencePanel` | Rủi ro lặp, gợi ý biến đổi |
| `executeAiComposer` | CONTINUE / DEVELOP — cảnh báo similarity cao |

## Tests

```bash
npm test -- src/harmony/__tests__/harmonicSimilarity.test.ts
```
