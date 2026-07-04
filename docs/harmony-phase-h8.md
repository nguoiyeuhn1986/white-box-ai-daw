# Phase H8: Modulation Engine

Module **modulation** độc lập — lập kế hoạch và áp dụng chuyển giọng lên musical model.

## Khác với H7 (Transposition)

| H7 Transposition | H8 Modulation |
|------------------|---------------|
| `changeKey` — chuyển toàn cục theo nửa cung | `modulate` — có **kế hoạch**, pivot, path |
| Một bước | Direct, pivot, sequential, relative, parallel |
| Interval cố định | Quan hệ trên vòng cung quãng 5 |

## API chính

```typescript
import { ModulationEngine } from "@/harmony";
import type { MusicalModel } from "@/harmony";

const mod = new ModulationEngine();

const { model, plan, sections, events } = mod.modulate("C", "G", musicalModel);

// plan.path          — ["C", "G"]
// plan.bestPivot     — { symbol: "G", romanFrom: "V", romanTo: "I", ... }
// plan.recommendedTechnique — "pivot_chord"
// sections           — vùng key theo ô nhịp
// events             — modulation / key_change cho Harmonic Timeline
```

### Phương thức bổ sung

| Hàm | Mô tả |
|-----|--------|
| `planModulation(from, to)` | Path, pivot chords, technique đề xuất |
| `findPivotChords(from, to)` | Hợp âm pivot chung (cùng root PC) |
| `classifyRelationship(from, to)` | same / relative / parallel / dominant / subdominant / chromatic |
| `analyzeModulations(model)` | Phát hiện modulation từ `measureChords` |
| `modulationPath` / `distance` | Delegate `CircleOfFifthsEngine` |

### Techniques

| Technique | Khi nào |
|-----------|---------|
| `relative` | C ↔ Am (cùng hóa biểu) |
| `parallel` | C ↔ Cm (cùng tonic) |
| `pivot_chord` | Dominant/subdominant kề (C→G) |
| `sequential` | Path dài trên vòng (C→E) |
| `direct` | Chuyển trực tiếp qua H7 `changeKey` |

## Cấu trúc

```
src/harmony/modulation/
  ModulationEngine.ts
  types.ts
```

Phụ thuộc: `CircleOfFifthsEngine`, `KeySignatureEngine`, `RomanNumeralEngine`, `UniversalTranspositionEngine`.

## Giới hạn

- ❌ Không UI / store integration (H9)
- ❌ Không rebuild notation
- ✅ Pivot measure mặc định = giữa bài
- ✅ Percussion không pitchable — giữ nguyên

## Kiểm thử

```bash
npm run test
```
