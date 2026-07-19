# Instrument Changes and Player Doubling

**Status:** Phase 4.3 complete  
**Extends:** Phase 3H.6 doubling / change events (`src/lib/instrumentTopology/`)  
**Gate:** `src/lib/instrumentTopology/__tests__/phase43InstrumentChangesPlayerDoubling.test.ts`

---

## Canonical model

Timed instrument changes are **timeline semantic events** on a stable project player:

| Field | Meaning |
|-------|---------|
| `projectInstrumentId` | Stable player (`PlayerId` ≡ project `InstrumentId`) |
| `fromRegistryInstrumentId` / `toRegistryInstrumentId` | Registry sounding/display identities |
| `measureId` + `position` | Anchor (never rendered coordinates) |
| `displayPolicy` | Optional `{ label?, showAtSystemStart?, cautionary? }` |

Phase 4.3 view (`InstrumentChangeView`) maps:

- `sourceInstrumentId` / `playerId` → project player  
- `destinationInstrumentId` → **registry** destination (not a new project instrument)

Changes must **not**:

- copy notes or tracks  
- create a new score document  
- rewrite previous notes  
- change `StaffId` without an explicit topology command  
- persist rendered labels or coordinates  
- infer destination from text such as “to Picc.”

---

## Commands

Versioned topology commands (EditTransaction + EditingIdFactory):

- `ADD_INSTRUMENT_CHANGE_V1`
- `UPDATE_INSTRUMENT_CHANGE_V1`
- `REMOVE_INSTRUMENT_CHANGE_V1`

Plus existing `SET_INSTRUMENT_DOUBLING_V1` for allowed registry instruments on one player.

---

## Effective resolution (pure)

| Helper | Role |
|--------|------|
| `resolveEffectiveInstrumentAtPosition` | Active registry instrument at anchor |
| `resolveInstrumentChangeSequence` | Deterministic ordered sequence |
| `validateInstrumentChangeTimeline` | Anchors, continuity, staff topology |
| `resolveChangeDisplayLabel` / `resolveChangeDisplayPolicy` | Label policy |
| `resolveEffectiveTranspositionAtPosition` | Written transposition at position |
| `resolveEffectiveRangeAtPosition` | Approximate playable range |
| `buildEffectiveNoteTranspositionResolver` | Per-note onset → transposition |

Written pitch uses concert storage + effective transposition at each note onset
(`projectNotesForPitchDisplay` + optional `transpositionForNote`).

---

## Part / player policy

A doubling part references:

- one player (project instrument)  
- multiple allowed registry instruments  
- one canonical musical source timeline  

No separate copied parts per change segment.

---

## Structural remaps

Anchors remap through Phase 3F policies:

- measure split / join  
- measure deletion (`reject` | `remapSafely` | `remove`)  

Ambiguous deletion rejects when policy is `reject`.

---

## Explicit exclusions (not Phase 4.3)

- Divisi / cue notes → later  
- Phase 4.4+  
- MIDI / sample switching on change  
- Text-based destination inference  
