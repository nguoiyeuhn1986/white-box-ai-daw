# Phase H5: Key Signature Engine

Module **hóa biểu giá trị nốt** độc lập — tính thăng/giáng từ vòng cung quãng 5 (mod 12), không bảng tra.

## Nguyên tắc

| Khái niệm | Công thức |
|-----------|-----------|
| Vị trí vòng (major) | `circleIndex = (majorTonic × 7) mod 12` |
| Thăng | `circleIndex` (1…6) |
| Giáng | `12 − circleIndex` (1…6) |
| Thăng thứ n | `pc = (5 + (n−1)×7) mod 12` |
| Giáng thứ n | `pc = (10 − (n−1)×7) mod 12` |
| Thứ tự nhiên | Dùng thang relative major |

## API

```typescript
import { KeySignatureEngine } from "@/harmony";

const ks = new KeySignatureEngine();

ks.getSignature("G");           // KeySignatureInfo đầy đủ
ks.signatureCount("D");         // 2
ks.accidentals("F");             // ["Bb"]
ks.isDiatonic(6, "G");          // true (F#)
ks.diatonicStatus(5, "G");      // F — không diatonic
ks.compare("C", "Am");          // sameSignature: true
ks.keysWithSameSignature("G");  // ["G", "Em", ...]
ks.relativeWithSameSignature("C"); // "Am"
ks.labelVi("Eb");               // "Mi giáng trưởng (3 giáng)"
ks.toVexFlowKey("Bb");          // "Bb"
ks.allSignatures();             // 12 hóa biểu major đại diện
```

## Cấu trúc

```
src/harmony/keySignature/
  KeySignatureEngine.ts
  types.ts
src/harmony/__tests__/keySignature.test.ts
```

Phụ thuộc: `CircleOfFifthsEngine` (parse/format key), `getScaleNotes` (diatonic check).

## Giới hạn

- ❌ Không UI
- ✅ 24 key trưởng/thứ
- ✅ Nhãn tiếng Việt

## Kiểm thử

```bash
npm run test
```
