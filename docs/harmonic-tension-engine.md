# Harmonic Tension Engine

Engine phân tích **căng thẳng hòa âm** để AI biết khi nào nên tạo cao trào (climax).

## Metrics (0–100)

| Metric | Ý nghĩa |
|--------|---------|
| **harmonicTension** | Căng thẳng tổng thể tại ô nhịp (dominant ↑, tonic ↓) |
| **tonalGravity** | Hấp dẫn về chủ âm — cao = ổn định |
| **cadenceStrength** | Sức mạnh chuyển động cadential (V→I = mạnh) |
| **instability** | Chromatic, borrowed, modulation |
| **release** | Mức giải quyết so với ô trước |

## API

```typescript
import { HarmonicTensionEngine } from "@/harmony";

const engine = new HarmonicTensionEngine();

const analysis = engine.analyze({
  key: "C",
  measureChords: { 0: "C", 1: "F", 2: "G", 3: "C" },
});

// AI climax timing
analysis.climax.shouldBuildClimax;      // true nếu còn dư tension trước cadence
analysis.climax.recommendedMeasure;     // ô gợi ý đặt cao trào
analysis.climax.climaxReadiness;        // 0–100
analysis.guidanceVi / analysis.guidanceEn;

// Chỉnh progression cho cao trào
engine.suggestClimaxChords(measureChords, "C", 2);
// → ii – V7 – I quanh ô đích
```

## Tích hợp

| Consumer | Cách dùng |
|----------|-----------|
| `HarmonyTimelineFrameworkPanel` | Hiển thị 5 thanh tension + gợi ý climax |
| `analyzeMusicIntelligence` | `tension`, `climaxHint` cho AI panel |
| `executeAiComposer` | `MAKE_MORE_DRAMATIC`, `MAKE_MORE_EPIC`, `HARMONIZE`, `REHARMONIZE` — tự `suggestClimaxChords` khi `shouldBuildClimax` |
| `useMusicStore.runAiComposer` | Truyền `measureChords`, áp dụng kết quả tension |

## Phụ thuộc

- `RomanNumeralEngine` — function T/S/D, diatonic
- `ModulationEngine.analyzeModulations` — spike instability
- `CircleOfFifthsEngine` — chuẩn hóa key

## Tests

```bash
npm test -- src/harmony/__tests__/harmonicTension.test.ts
```
