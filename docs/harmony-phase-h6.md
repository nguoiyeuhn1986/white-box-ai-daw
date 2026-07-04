# Phase H6: Roman Numeral Engine

Module **số La Mã hòa âm** độc lập — tính bậc, chất lượng và chức năng từ thang (mod 12), **không bảng tra cố định theo C**.

## Nguyên tắc

| Khái niệm | Công thức |
|-----------|-----------|
| Thang trưởng | `[0,2,4,5,7,9,11] + tonic` |
| Thang thứ tự nhiên | `[0,2,3,5,7,8,10] + tonic` |
| Thang thứ hòa âm | thứ tự nhiên + nâng bậc 7 → 11 |
| Chất lượng tam hợp | so sánh quãng 3 & 5 từ 3 nốt thang |
| Chức năng T–S–D | theo chỉ số bậc trong thang |

## API

```typescript
import { RomanNumeralEngine } from "@/harmony";

const rn = new RomanNumeralEngine();

rn.diatonicRomans("C");              // ["I","ii","iii","IV","V","vi","vii°"]
rn.analyzeChordSymbol("G", "C");     // { roman: "V", function: "D", ... }
rn.chordSymbol("V", "C");            // "G"
rn.parseRoman("bVI");                // { degree: 6, alteration: -1, ... }
rn.harmonicFunction("IV", "C");    // "S"
rn.analyzeProgression(["I","IV","V","I"], "C");
rn.romanForMelodyPitch("E4", "C");   // "iii" (legacy path)
```

## Cấu trúc

```
src/harmony/romanNumeral/
  RomanNumeralEngine.ts
  types.ts
```

Phụ thuộc: `CircleOfFifthsEngine`, `KeySignatureEngine`.

## Giới hạn

- ❌ Không UI
- ✅ Major, natural minor, harmonic minor
- ✅ Borrowed (`bVI`, `#iv°`, extensions `7`, `maj7`)
- ✅ Nhãn chức năng tiếng Việt

## Kiểm thử

```bash
npm run test
```
