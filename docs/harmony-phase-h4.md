# Phase H4: Circle of Fifths Engine

Engine vòng cung quãng 5 — **mọi quan hệ tính bằng số học mod 12**, không dùng bảng tra vòng.

## Nguyên tắc toán học

| Khái niệm | Công thức |
|-----------|-----------|
| Bước cung quãng 5 | `+7` semitones (mod 12) |
| Bước cung quãng 4 | `+5` semitones |
| Dominant | `tonic + 7` |
| Subdominant | `tonic + 5` |
| Relative minor (từ major) | `tonic + 9` |
| Relative major (từ minor) | `tonic + 3` |
| Vị trí vòng | `circleIndex = (majorTonic × 7) mod 12` |
| Khoảng cách | `min(|i−j|, 12−|i−j|)` trên vòng |

Key thứ dùng **tonic của relative major** để đặt vị trí trên vòng (Am cùng vị trí với C).

## API

```typescript
import { CircleOfFifthsEngine } from "@/harmony";

const cof = new CircleOfFifthsEngine();

cof.dominant("C");           // "G"
cof.subdominant("C");        // "F"
cof.relativeMinor("C");      // "Am"
cof.relativeMajor("Am");       // "C"
cof.distance("C", "G");      // 1
cof.modulationPath("C", "E");  // ["C","G","D","A","E"]
cof.closestKey("C", ["F","E"]); // "F"
cof.borrowedChordSource("C"); // parallel, relative, dom/sub regions
cof.allMajorKeys();            // 12 key trưởng
cof.allMinorKeys();            // 12 key thứ
```

## Cấu trúc tệp

```
src/harmony/circleOfFifths/
  CircleOfFifthsEngine.ts
  types.ts
src/harmony/__tests__/circleOfFifths.test.ts
```

## Giới hạn

- ❌ Không UI
- ❌ Không transposition engine (Phase sau)
- ✅ Hỗ trợ mọi key trưởng/thứ (12+12)

## Kiểm thử

```bash
npm run test
```

`circleOfFifths.test.ts` — dominant/subdominant, relative, distance, path, closest, borrowed, round-trip 24 key.
