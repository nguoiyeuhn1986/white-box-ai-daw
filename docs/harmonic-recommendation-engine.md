# Harmonic Recommendation Engine — Harmony Copilot

Engine **Copilot hòa âm** — gợi ý có giải thích và patch áp dụng được.

## Danh mục gợi ý

| Category | Nội dung |
|----------|----------|
| **next_chord** | Hợp âm tiếp theo theo chức năng (I→IV, IV→V, V→I, …) |
| **cadence** | PAC, deceptive, plagal |
| **modulation** | Dominant, relative, mediant — kèm `planModulation` |
| **reharmonization** | Secondary dominant, borrow iv, tritone sub (jazz), ii–V7–I |
| **voice_leading** | Phân tích SATB (H9) + nguyên tắc sửa |

Mỗi gợi ý có:
- `titleEn` / `titleVi`
- `reasonEn` / `reasonVi` — **vì sao phù hợp**
- `priority` 0–100
- `patch` — áp dụng lên `measureChords` hoặc `modulate`

## API

```typescript
import { HarmonicRecommendationEngine } from "@/harmony";

const engine = new HarmonicRecommendationEngine();

const snap = engine.recommend({
  key: "C",
  harmonySystemId: "classical_common_practice",
  measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
  tracks,
  activeMeasure: 2,
});

snap.byCategory.next_chord;
snap.byCategory.cadence;
snap.recommendations; // sorted by priority
```

## Áp dụng

```typescript
import { applyHarmonicRecommendation } from "@/lib/applyHarmonicRecommendation";

// Store: applyHarmonicRecommendation(rec)
// — set_chord / set_progression_tail → measureChords
// — modulate → modulateScoreTo
// — info_only → ghi explanation
```

## Tích hợp

| Consumer | Vai trò |
|----------|---------|
| `HarmonyTimelineFrameworkPanel` | UI **Harmony Copilot** + nút Apply |
| `useMusicStore.applyHarmonicRecommendation` | Áp dụng patch |
| `buildHarmonyTimelineFrameworkSnapshot` | `copilot` trên snapshot H10 |

## Phụ thuộc

- H6 Roman Numeral — function & chord symbols
- H8 Modulation — plan & path
- Harmonic Tension — boost dominant gợi ý khi cần climax
- H9 Voice Leading — analyze SATB
- H1 CadenceEngine — profile cadence hệ

## Tests

```bash
npm test -- src/harmony/__tests__/harmonicRecommendation.test.ts
```
