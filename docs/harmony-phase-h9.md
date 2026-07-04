# Phase H9: Voice Leading After Transposition

Module **voice leading sau chuyển giọng** — phân tích và sửa SATB sau H7/H8.

## Vấn đề

H7 `changeKey` chỉ transpose pitch SATB theo nửa cung — **không** kiểm tra:
- Quãng 5 / quãng 8 song song
- Bè chéo nhau (voice crossing)
- Nhảy quãng lớn ở bè nội bộ
- Tiến âm dẫn đi xuống ở V → I
- Vùng khuyến nghị từng giọng

## API chính

```typescript
import { VoiceLeadingAfterTranspositionEngine } from "@/harmony";

const vl = new VoiceLeadingAfterTranspositionEngine();

const result = vl.repairAfterTransposition("C", "G", {
  voices: harmonization,
  hints: ["..."],
});

// result.voices     — SATB đã sửa
// result.analysis   — issues, score 0–100, hints
// result.repaired   — có áp dụng sửa không
// result.fixesApplied
```

### Phương thức bổ sung

| Hàm | Mô tả |
|-----|--------|
| `analyze(voices, key)` | Chỉ phân tích, không sửa |
| `applyToModel(oldKey, newKey, model)` | Cập nhật `harmonization` + `voiceLeading` trên `MusicalModel` |

### Pipeline H7 + H9

```typescript
const tx = new UniversalTranspositionEngine();
const vl = new VoiceLeadingAfterTranspositionEngine();

const { model } = tx.changeKey("C", "G", musicalModel);
const repaired = vl.applyToModel("C", "G", model);
```

## Quy tắc kiểm tra

| Issue | Mức |
|-------|-----|
| `parallel_fifth` | error |
| `parallel_octave` | error |
| `voice_crossing` | error |
| `leading_tone_down` | error |
| `large_leap` | warning |
| `range_violation` | warning |

Sửa: dịch octave bè nội bộ, giữ notation metadata (`writtenDuration`, `staffClef`, `dynamic`).

## Cấu trúc

```
src/harmony/voiceLeadingAfterTransposition/
  VoiceLeadingAfterTranspositionEngine.ts
  types.ts
```

Phụ thuộc: `UniversalTranspositionEngine`, `RomanNumeralEngine`, `KeySignatureEngine`.

## Giới hạn

- ❌ Không UI / store
- ❌ Không rebuild notation layout
- ✅ SATB (soprano, alto, tenor, bass)
- ✅ Respell enharmonic theo key đích

## Kiểm thử

```bash
npm run test
```
