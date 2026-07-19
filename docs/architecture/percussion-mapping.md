# Percussion Mapping

**Status:** Phase 4.8 complete  
**Module:** `src/lib/instrumentTopology/` (`percussionMapTypes`, `resolvePercussionMap`, `planPercussionMap`, map commands)  
**Gate:** `src/lib/instrumentTopology/__tests__/phase48PitchedUnpitchedPercussionMapping.test.ts`

---

## What this phase is

Canonical **notation** mappings for pitched and unpitched orchestral percussion.

It is **not** audio playback, MIDI drum maps, or sample-library behavior.

---

## Separated concerns

| Concern | Owner |
|---------|--------|
| Semantic percussion sound identity | `PercussionSoundId` / `PercussionSoundDefinition` |
| Notation staff position | `display.staffLine` on the map |
| Rendered y-coordinate | Derived at engraving time only — **never persisted** |
| Playback / MIDI | Out of scope (existing separate MIDI mapping only if already owned elsewhere) |

Notes may reference `percussionSoundId` (and optional `percussionNotehead` override).  
Do not overload MIDI pitch as the sole semantic identity.

---

## Model

```ts
type PercussionSoundDefinition = {
  id: PercussionSoundId;
  instrumentId: InstrumentId;
  name: string;
  shortName?: string;
  pitched: boolean;
  display: {
    staffLine?: number;
    notehead: PercussionNoteheadKind;
    stemDirection?: "auto" | "up" | "down";
    label?: string;
  };
};

type PercussionMap = {
  id: PercussionMapId;
  instrumentId: InstrumentId;
  staffLineCount: number;
  sounds: PercussionSoundDefinition[];
};
```

- **Unpitched:** staff position comes from the map; no fake tonal pitch semantics.
- **Pitched (timpani, glockenspiel, …):** keep canonical musical pitch; normal transposition/range rules apply.
- A map must not mix pitched and unpitched sounds.

Derived `PercussionNotationProjection` supplies staff line, notehead, label, and instrument-change text helpers. It never stores glyph IDs, SVG paths, y-coordinates, sample names, or MIDI numbers.

---

## Commands

- `CREATE_PERCUSSION_MAP_V1`
- `UPDATE_PERCUSSION_MAP_V1`
- `REMOVE_PERCUSSION_MAP_V1`
- `SET_PERCUSSION_SOUND_V1`
- `SET_PERCUSSION_NOTEHEAD_V1`

Topology allowlist length: **36** (was 31 after Phase 4.7).

Instrument-change display integrates with Phase 4.3 via
`resolvePercussionInstrumentChangeText` + existing `ADD_INSTRUMENT_CHANGE_V1`.

Sound removal policy:

- `clearReferences` (default) — clear `percussionSoundId` on notes
- `rejectIfReferenced` — reject the update/remove

Removing a project instrument cleans its percussion maps.

---

## Explicit exclusions (not Phase 4.8)

- Audio playback / sample libraries  
- MIDI drum maps as semantic identity  
- Persisted y-coordinates, glyph IDs, or SVG paths  
- Phase 4.9 history / persistence / cache / surface activation → **complete** (`orchestral-semantics-history-persistence-cache.md`)
- Phase 4.10 orchestral-specific integration gate → **complete** (`orchestral-specific-features.md`)
