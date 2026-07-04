# Phase H1: Harmony Framework Foundation

Production-ready modular harmony layer for **white-box-ai-daw**. Refactors the legacy harmonization pipeline into pluggable systems without breaking existing APIs.

## Goals

- Support **multiple harmony systems** behind one façade
- **Open/Closed**: add systems via factory registration
- **Dependency Injection** via `HarmonyDependencyContainer`
- **Preserve** `generateHarmonization(melody, key)` behavior
- **No transposition / modulation** in Phase H1

## Architecture Diagram

```mermaid
flowchart TB
  subgraph PublicAPI["Public API (unchanged)"]
    GH["generateHarmonization()"]
  end

  subgraph DI["Dependency Injection"]
    C["HarmonyDependencyContainer"]
  end

  subgraph Facade["Facade"]
    HE["HarmonyEngine"]
  end

  subgraph Core["Core Modules"]
    HG["HarmonyGenerator"]
    HA["HarmonyAnalyzer"]
    PE["ProgressionEngine"]
    CE["CadenceEngine"]
    KB["HarmonyKnowledgeBase"]
    F["HarmonySystemFactory"]
  end

  subgraph Systems["IHarmonySystem implementations"]
    CPP["Classical Common Practice"]
    FH["Functional Harmony"]
    MH["Modal Harmony"]
    JH["Jazz Harmony"]
  end

  GH --> C
  C --> HE
  HE --> HG
  HE --> HA
  HE --> PE
  HE --> CE
  HG --> F
  HA --> F
  PE --> F
  CE --> F
  F --> KB
  F --> CPP
  F --> FH
  F --> MH
  F --> JH
```

## Module Responsibilities

| Module | Responsibility |
|--------|----------------|
| **HarmonyEngine** | Façade: scale, chords, cadence, progression, analyze, score, harmonize |
| **HarmonyKnowledgeBase** | Shared theory data (scales, roman maps, cadence templates) |
| **HarmonyAnalyzer** | Multi-system analysis and scoring |
| **HarmonyGenerator** | SATB voice-leading (legacy-compatible) |
| **ProgressionEngine** | Chord progression generation per system |
| **CadenceEngine** | Cadence planning per system |
| **HarmonySystemFactory** | Creates / registers `IHarmonySystem` instances |

## IHarmonySystem Contract

```typescript
interface IHarmonySystem {
  readonly id: HarmonySystemId;
  readonly name: string;
  generateScale(context: HarmonyContext): ScaleResult;
  generateChords(context: HarmonyContext): ChordDefinition[];
  generateCadence(context: HarmonyContext): CadenceResult;
  generateProgression(context: HarmonyContext): ProgressionResult;
  analyze(context: HarmonyContext): HarmonyAnalysisResult;
  score(context: HarmonyContext): number;
}
```

## Registered Systems (Phase H1)

| ID | Name | Character |
|----|------|-----------|
| `classical_common_practice` | Classical Common Practice | Default; legacy `generateHarmonization` |
| `functional` | Functional Harmony | T–S–D–T functional cycles |
| `modal` | Modal Harmony | Dorian-oriented color, no leading-tone cadence |
| `jazz` | Jazz Harmony | ii–V–I, seventh chords |

## Usage

### Legacy API (unchanged)

```typescript
import { generateHarmonization } from "@/lib/generateHarmonization";

const result = generateHarmonization(melody, "C");
// { soprano, alto, tenor, bass, chords }
```

### Framework API

```typescript
import { getDefaultHarmonyContainer } from "@/harmony";

const engine = getDefaultHarmonyContainer().engine;

// Classical (default)
engine.harmonize(melody, "C");

// Explicit system
engine.harmonize(melody, "C", { systemId: "jazz" });

engine.analyze({ key: "C", melody });
engine.generateCadence({ key: "C" }, "functional");
```

### Dependency Injection

```typescript
import { createHarmonyContainer, HARMONY_TOKENS } from "@/harmony";

const container = createHarmonyContainer();
const analyzer = container.resolve(HARMONY_TOKENS.Analyzer);
```

### Extending with a New System

```typescript
class MyCustomSystem extends AbstractHarmonySystem { /* ... */ }

const container = createHarmonyContainer();
const factory = container.resolve<HarmonySystemFactory>(HARMONY_TOKENS.Factory);
factory.register("classical_common_practice", (kb) => new MyCustomSystem(kb));
// Prefer a new HarmonySystemId in Phase H2 when types are extended
```

## File Layout

```
src/harmony/
  IHarmonySystem.ts
  types.ts
  HarmonyEngine.ts
  HarmonyGenerator.ts
  HarmonyAnalyzer.ts
  HarmonySystemFactory.ts
  ProgressionEngine.ts
  CadenceEngine.ts
  container.ts
  index.ts
  knowledge/
    HarmonyKnowledgeBase.ts
    knowledgeTypes.ts
    datasets/
      western.ts
      churchModes.ts
      pentatonic.ts
      helpers.ts
  systems/*.ts
  utils/voiceLeading.ts
  __tests__/harmonyFramework.test.ts
  __tests__/harmonyKnowledgeH2.test.ts
src/lib/generateHarmonization.ts   ← thin legacy wrapper
docs/harmony-framework.md
docs/harmony-phase-h2.md           ← Phase H2 knowledge base
```

## Tests

```bash
npm run test
```

Covers factory registration, all `IHarmonySystem` methods, legacy harmonization golden path, multi-system analysis, and **Phase H2** knowledge base validation (19 profiles).

## Phase H2 — Global Harmony Knowledge Base ✅

Xem chi tiết: [harmony-phase-h2.md](./harmony-phase-h2.md)

- **16 hồ sơ phổ quát**: 6 phương Tây, 7 giáo điệu, 3 ngũ cung (major/minor/korean)
- Mỗi hồ sơ: thang, hợp âm, quãng, color tones, cadence, voice-leading, progression, cảm xúc (VI)

## Phase H3 — Asian Harmony Framework ✅

Xem chi tiết: [harmony-phase-h3.md](./harmony-phase-h3.md)

- **6 truyền thống châu Á**: Japanese, Chinese, Vietnamese, Indian, Arabic, Persian
- **6 hệ runtime**: `asian_japanese` … `asian_persian`
- Tách khỏi ngũ cung phổ quát — tổng knowledge **22 hồ sơ**

## Phase H4 — Circle of Fifths Engine ✅

Xem chi tiết: [harmony-phase-h4.md](./harmony-phase-h4.md)

- `CircleOfFifthsEngine` — toán học mod 12, không bảng tra
- dominant, subdominant, relative, modulationPath, distance, closestKey, borrowedChordSource
- 24 key trưởng/thứ + unit tests đầy đủ

## Phase H5 — Key Signature Engine ✅

Xem chi tiết: [harmony-phase-h5.md](./harmony-phase-h5.md)

- `KeySignatureEngine` — module riêng, hóa biểu tính từ vòng cung quãng 5
- Thăng/giáng, diatonic, so sánh, relative, VexFlow key, nhãn Việt

## Phase H6 — Roman Numeral Engine ✅

Xem chi tiết: [harmony-phase-h6.md](./harmony-phase-h6.md)

- `RomanNumeralEngine` — module riêng, số La Mã theo giá trị nốt (không cố định C)
- Phân tích / sinh hợp âm, T–S–D, progression, tương thích legacy harmonization

## Phase H7 — Universal Transposition Engine ✅

Xem chi tiết: [harmony-phase-h7.md](./harmony-phase-h7.md)

- `UniversalTranspositionEngine` — `changeKey(oldKey, newKey, model)` cập nhật toàn bộ musical model
- Scale, chords, romans, accidentals, enharmonic, harmony, voice leading, cadences, progressions
- Không rebuild notation — chỉ dữ liệu âm nhạc

## Phase H8 — Modulation Engine ✅

Xem chi tiết: [harmony-phase-h8.md](./harmony-phase-h8.md)

- `ModulationEngine` — `modulate(fromKey, toKey, model)` với plan, pivot, sections, events
- Phân loại quan hệ key, pivot chords, sequential path, phân tích modulation
- Không rebuild notation — chỉ musical data

## Phase H9 — Voice Leading After Transposition ✅

Xem chi tiết: [harmony-phase-h9.md](./harmony-phase-h9.md)

- `VoiceLeadingAfterTranspositionEngine` — `repairAfterTransposition(oldKey, newKey, input)`
- Phân tích parallel 5ths/8ves, crossing, leaps, leading tone; sửa SATB sau H7/H8
- `applyToModel` — cập nhật harmonization + voiceLeading trên MusicalModel

## Phase H10 — Harmony Timeline UI ✅

Xem chi tiết: [harmony-phase-h10.md](./harmony-phase-h10.md)

- `HarmonyTimelineFrameworkPanel` — Key, hệ hòa âm, timeline romans, cadence, modulation, vòng COF, voice leading, AI suggestions
- `buildHarmonyTimelineFrameworkSnapshot` — gom H4–H9 cho UI
- `changeScoreKey` / `modulateScoreTo` trên `useMusicStore` (H7 + H8 + H9)

## Harmonic Tension Engine ✅

Xem chi tiết: [harmonic-tension-engine.md](./harmonic-tension-engine.md)

- `HarmonicTensionEngine` — tension, tonal gravity, cadence strength, instability, release
- `climax.shouldBuildClimax` — AI biết khi nào tạo cao trào
- Tích hợp H10 panel, Music Intelligence, AI Composer

## Harmonic Similarity Engine ✅

Xem chi tiết: [harmonic-similarity-engine.md](./harmonic-similarity-engine.md)

- `HarmonicSimilarityEngine` — so sánh progression, theme, segment
- `score` / `variation` / `repetitionRisk` — tránh lặp, đánh giá biến đổi
- Tích hợp Music Intelligence + AI Composer (CONTINUE / DEVELOP)

## Harmonic Recommendation Engine (Copilot) ✅

Xem chi tiết: [harmonic-recommendation-engine.md](./harmonic-recommendation-engine.md)

- `HarmonicRecommendationEngine` — next chord, cadence, modulation, reharm, voice leading + lý do
- `applyHarmonicRecommendation` — áp dụng từ H10 Harmony Copilot UI
