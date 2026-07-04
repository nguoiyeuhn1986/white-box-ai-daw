# Phase H7: Universal Transposition Engine

Module **chuyển giọng toàn cục** — một API `changeKey(oldKey, newKey)` cập nhật toàn bộ musical model.

## Nguyên tắc

| Quy tắc | Chi tiết |
|---------|----------|
| Một lệnh | `changeKey(oldKey, newKey, model)` |
| Dữ liệu âm nhạc | pitch, key, chords, romans, harmony, voice leading, cadences, progressions |
| Không notation | Giữ `writtenDuration`, `staffClef`, `dotted`, `dynamic`, `time`, `duration`, `id` |
| Enharmonic | `KeySignatureEngine` + `CircleOfFifthsEngine.pitchClassToName` |
| Roman-first | Hợp âm: phân tích roman ở key cũ → resolve symbol ở key mới |

## API

```typescript
import { UniversalTranspositionEngine } from "@/harmony";
import type { MusicalModel } from "@/harmony";

const tx = new UniversalTranspositionEngine();

const result = tx.changeKey("C", "G", {
  key: "C",
  tracks,
  measureChords: { 0: "C", 1: "F" },
  progression: { romans: ["I", "IV", "V", "I"], chords: [...], length: 4 },
  cadence: { type: "authentic", label: "...", degrees: ["V", "I"], chords: ["V", "I"] },
  harmonization,
  voiceLeading: { voices, hints },
  harmonicTimeline,
  clipboard,
});

// result.model — musical model đã cập nhật
// result.meta — scale, signature, diatonicTable, semitoneShift, resolved symbols
```

### Phương thức bổ sung

| Hàm | Mô tả |
|-----|--------|
| `semitoneShift(oldKey, newKey)` | Khoảng cách nửa cung theo tonic |
| `transposePitch(pitch, semitones, key)` | Pitch + spelling theo key đích |
| `transposeChordSymbol(symbol, oldKey, newKey)` | Roman-first hoặc root+fallback |
| `transposeTracks` / `transposeNote` | Giữ notation metadata |
| `transposeHarmonization` | SATB + romans |
| `transposeProgression` | Román giữ, chords resolve |
| `transposeHarmonicTimeline` | Cells + homeKey |

## Cấu trúc

```
src/harmony/transposition/
  UniversalTranspositionEngine.ts
  types.ts
```

Phụ thuộc: `CircleOfFifthsEngine`, `KeySignatureEngine`, `RomanNumeralEngine`.

## Giới hạn

- ❌ Không rebuild VexFlow / layout notation
- ❌ Không UI (store integration là bước sau)
- ✅ Percussion không pitchable (`kick`, `snare`) — giữ nguyên
- ✅ Major / minor keys, extensions hợp âm phổ biến

## Kiểm thử

```bash
npm run test
```

Coverage: `npm run test:coverage` — 100% functions, ≥97% lines trên `UniversalTranspositionEngine.ts`.
