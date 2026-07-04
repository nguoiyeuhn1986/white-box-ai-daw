# Phase H3: Asian Harmony Framework

Framework hòa âm châu Á — tách **Japanese, Chinese, Vietnamese, Indian, Arabic, Persian** khỏi ngũ cung phổ quát (Phase H2), đưa vào lớp tri thức và runtime riêng.

## Tổng quan

| Danh mục | Số hồ sơ | IDs |
|----------|----------|-----|
| **Châu Á (Phase H3)** | 6 | `japanese`, `chinese`, `vietnamese`, `indian`, `arabic`, `persian` |
| **Hệ runtime** | 6 | `asian_japanese` … `asian_persian` |

## Thay đổi so với Phase H2

- **Ngũ cung phổ quát** (`pentatonic`) chỉ còn: `major`, `minor`, `korean`
- **Japanese / Chinese / Vietnamese** chuyển sang `category: "asian"` với dữ liệu phong phú hơn
- **Indian, Arabic, Persian** mới — không có trong H2

## Sơ đồ

```mermaid
flowchart TB
  subgraph H3["Phase H3 — Asian Layer"]
    AS["ASIAN_PROFILES"]
    AHS["AsianHarmonySystem × 6"]
    F["HarmonySystemFactory"]
  end

  subgraph Traditions["6 truyền thống"]
    JP["japanese — In-sen / gagaku"]
    CN["chinese — Gong ngũ cung"]
    VN["vietnamese — ngũ công dân ca"]
    IN["indian — raga / drone"]
    AR["arabic — maqam Rast"]
    FA["persian — dastgah Shur"]
  end

  AS --> Traditions
  F --> AHS
  AHS --> AS
```

## Mỗi hồ sơ châu Á gồm

- `scale` — thang tham chiếu (C = 0, không chuyển giọng trong knowledge)
- `chords` — hợp âm / jins / drone
- `characteristicIntervals` — quãng đặc trưng (kể cả 3/4, koron)
- `colorTones` — nốt màu, ornament
- `cadences` — kết không kiểu CPP
- `voiceLeadingRules` — quy tắc (tiếng Việt)
- `commonProgressions` — progression mẫu
- `emotionalProfileVi` — hồ sơ cảm xúc

## API

```typescript
const kb = new HarmonyKnowledgeBase();

kb.getAsianProfile("vietnamese");
kb.listAsianTraditions();
kb.getProfileForSystem("asian_indian");

const factory = new HarmonySystemFactory(kb);
const vn = factory.create("asian_vietnamese");
vn.generateScale({ key: "C" });
vn.generateProgression({ key: "C" });
```

## Cấu trúc tệp

```
src/harmony/
  knowledge/datasets/asian.ts
  systems/AsianHarmonySystem.ts
  __tests__/harmonyKnowledgeH3.test.ts
docs/harmony-phase-h3.md
```

## Giới hạn

- ❌ Không UI
- ❌ Không transposition engine (symbol hợp âm vẫn tham chiếu C)
- ✅ `generateHarmonization` mặc định vẫn classical — không đổi

## Kiểm thử

```bash
npm run test
```

- `harmonyKnowledgeH3.test.ts` — 6 truyền thống, 10 hệ runtime, tách khỏi pentatonic
- Tổng knowledge: **22 hồ sơ** (6 + 7 + 3 + 6)
