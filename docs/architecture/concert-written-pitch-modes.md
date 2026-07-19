# Concert / Written Pitch Modes

**Status:** Phase 4.2 complete  
**Canonical pitch:** stored notes remain **concert**  
**Modes:** `ScorePitchMode = "concert" | "written"` (legacy alias `"transposed"` → `"written"`)

---

## Invariants

1. Canonical stored pitch is always concert (sounding).
2. Written pitch is a derived projection using instrument `Transposition`
   (`chromaticSemitones` + `diatonicSteps` — never semitones alone for spelling).
3. Switching pitch mode never mutates note data, never creates musical history,
   and does not bump musical revision. Cache / layout invalidation may clear
   engraved glyphs keyed by pitch mode.
4. Editing in Written mode inverse-transposes entered pitches before storage
   (`concertPitchInputFromDisplayInput` / insert & repitch store adapters).
5. Score key events stay concert; written keys are resolved per staff at paint
   time (`resolveDisplayedKeySignature`). No per-instrument key events.

---

## Modules

| Concern | Location |
|---------|----------|
| Mode normalize / alias | `src/lib/orchestralScore/transposition/pitchMode.ts` |
| Spelling-aware pitch strings | `…/pitchDisplay.ts` |
| Note projection (render) | `…/projectNotesForPitchDisplay.ts` |
| Edit inverse-transpose | `…/editPitchAdapter.ts` |
| Document save/load mirror | `…/pitchModePersistence.ts` |
| Presets (Bb/A clarinet, trumpet, horn, alto sax, piccolo, bass, contrabassoon, guitar) | `…/presets.ts` |
| View store | `src/lib/scoreEditorViewStore.ts` |
| Render projection + keys | `vexflowMeasureRenderer`, `vexflowStaffRenderer`, `systemStartKeySignaturePolicy` |

---

## Surfaces

- **Full Score:** orchestral renderer accepts concert and written.
- **Current Part:** legacy NotationScore; transposition materialization syncs
  `InstrumentDefinition.transposition` for consistent written derivation.
- **Clipboard / range transpose:** remain canonical concert; destination display
  re-projects with the target instrument’s transposition.

---

## Gate

`src/lib/orchestralScore/__tests__/phase42ConcertWrittenPitchModes.test.ts`

---

## Explicit exclusions (not Phase 4.2)

- Instrument changes / player doubling → **Phase 4.3** (see [instrument-changes-player-doubling.md](./instrument-changes-player-doubling.md))
- Divisi / cue / condensing editing
