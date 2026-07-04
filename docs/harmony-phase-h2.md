# Phase H2: Global Harmony Knowledge Base

Mở rộng `HarmonyKnowledgeBase` thành **kho tri thức hòa âm toàn cục** — dữ liệu tĩnh, mô tả bằng **tiếng Việt**, không chuyển giọng (transposition) và không modulation.

## Tổng quan

| Danh mục | Số hồ sơ | IDs |
|----------|----------|-----|
| **Phương Tây** | 6 | `classical`, `functional`, `romantic`, `impressionism`, `contemporary`, `jazz` |
| **Giáo điệu giáo hội** | 7 | `ionian` … `locrian` |
| **Ngũ cung (phổ quát)** | 3 | `major`, `minor`, `korean` |
| **Tổng H2** | **16** | |

> Japanese, Chinese, Vietnamese chuyển sang **Phase H3 — Asian Harmony Framework**.

## Sơ đồ kiến trúc

```mermaid
flowchart TB
  subgraph H2["Phase H2 — Knowledge Layer"]
    KB["HarmonyKnowledgeBase"]
    WP["WESTERN_PROFILES"]
    CM["CHURCH_MODE_PROFILES"]
    PP["PENTATONIC_PROFILES"]
  end

  subgraph Profile["HarmonyProfileDataset (mỗi hệ thống)"]
    S["scale"]
    C["chords"]
    CI["characteristicIntervals"]
    CT["colorTones"]
    CAD["cadences"]
    VL["voiceLeadingRules"]
    PR["commonProgressions"]
    EM["emotionalProfileVi"]
  end

  subgraph H1["Phase H1 — Runtime (không đổi)"]
    HE["HarmonyEngine"]
    F["HarmonySystemFactory"]
  end

  KB --> WP & CM & PP
  WP & CM & PP --> Profile
  KB -->|"getProfileForSystem()"| F
  F --> HE
```

## Trường dữ liệu mỗi hồ sơ

```typescript
interface HarmonyProfileDataset {
  id: string;
  category: "western" | "church_mode" | "pentatonic";
  nameVi: string;           // Tên tiếng Việt
  nameEn: string;
  scale: ScaleDefinition;   // intervals, pitchClasses (tham chiếu C=0)
  chords: ChordEntry[];
  characteristicIntervals: IntervalSpec[];
  colorTones: IntervalSpec[];
  cadences: CadenceEntry[];
  voiceLeadingRules: string[];      // Quy tắc voice-leading (VI)
  commonProgressions: ProgressionEntry[];
  emotionalProfileVi: string;     // Hồ sơ cảm xúc (VI)
}
```

## API mới

```typescript
const kb = new HarmonyKnowledgeBase();

// Phương Tây
kb.getWesternProfile("romantic");
kb.listWesternStyles();

// Giáo điệu
kb.getChurchModeProfile("dorian");
kb.listChurchModes();

// Ngũ cung
kb.getPentatonicProfile("vietnamese");
kb.listPentatonicScales();

// Tra cứu chung
kb.getProfile("jazz");
kb.listAllProfiles();
kb.getKnowledgeStats(); // { western: 6, churchModes: 7, pentatonic: 6, total: 19 }

// Liên kết Phase H1
kb.getProfileForSystem("classical_common_practice");

// Kiểm tra đầy đủ dữ liệu
kb.validateAllProfiles();
```

## Cấu trúc tệp

```
src/harmony/knowledge/
  HarmonyKnowledgeBase.ts      ← mở rộng Phase H2
  knowledgeTypes.ts            ← kiểu HarmonyProfileDataset
  datasets/
    helpers.ts
    western.ts                   ← 6 phong cách phương Tây
    churchModes.ts               ← 7 giáo điệu
    pentatonic.ts                ← 6 ngũ cung
```

## Giới hạn Phase H2 (theo yêu cầu)

- ❌ Không UI
- ❌ Không transposition / modulation
- ✅ API Phase H1 (`generateHarmonization`, `HarmonyEngine`) **không đổi**

## Kiểm thử

```bash
npm run test
```

- `harmonyKnowledgeH2.test.ts` — 19 hồ sơ, validation, tiếng Việt
- `harmonyFramework.test.ts` — Phase H1 regression

## Phase H3 (đề xuất)

- Gắn `HarmonyProfileDataset` vào `IHarmonySystem` implementations
- Chọn hệ thống từ store / AI Composer
- Transposition engine (tách riêng)
