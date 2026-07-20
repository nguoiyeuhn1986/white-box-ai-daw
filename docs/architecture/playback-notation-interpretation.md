# Phase 6.3 — Notation-to-Performance Interpretation

## Purpose

Phase 6.3 converts canonical notation semantics from Phase 6.1 projections into
**derived performance parameters** without mutating score notation, edit history,
or revision state.

No sample libraries, VST3 plugins, or audio devices are involved.

## Layer model

```text
Phase 6.1 — PlaybackProjection (canonical events + control events)
        ↓
Phase 6.3 — PlaybackInterpretation (performance parameters per note)
        ↓
[Future Phase 6.4] — Voice scheduling / engine bridge
```

## Interpretation profile

Provider-neutral semantic policy:

```typescript
PlaybackInterpretationProfile {
  id, name,
  dynamicCurve,           // pppp…ffff → normalized expression
  articulationMappings,   // staccato, tenuto, accent, …
  timingPolicy,           // staccato ratios, tuplet strictness
  legatoPolicy,           // tie sustain, slur overlap
  ornamentPolicy,         // tremolo rate, arpeggio spread, glissando curve
}
```

Profiles must **not** contain VST key-switch numbers, plugin parameter IDs,
sample filenames, or device handles. Library mapping belongs to Phase 6.5.

## Supported notation semantics

| Notation | Interpretation output |
| --- | --- |
| Articulations | `durationScale`, `attackDelayRatio`, `accentGain` |
| Dynamics | `expression` (0–1), `velocity` (1–127) |
| Hairpins | Interpolated expression within span |
| Expression text | `expressionTextTags` |
| Technique text | `techniqueTags` |
| Pedal | `pedal.engaged`, `pedal.kind` |
| Ottava | Pitch displacement (+/− octave) |
| Tremolo | `tremolo.strokes`, `tremolo.rateHz` |
| Arpeggio | `arpeggio.direction`, `arpeggio.spreadMs` |
| Glissando / portamento | `glissando.targetPitch`, curve |
| Ties | `tiedFromPrevious`, suppressed attack |
| Slurs | `legatoToNext`, `releaseTrimRatio` |
| Tuplets | `tuplet.actualNotes` / `normalNotes` |
| Divisi / solo / a2 / tutti | `sectionMode` |

## Entry point

```typescript
buildPlaybackInterpretation({
  projection,       // Phase 6.1 artifact
  profile,          // PlaybackInterpretationProfile
  topology,
  measureOrder,
  expressiveMarks?,
  performanceMarks?,
  tieState?,
  slurState?,
  tupletState?,
  divisiStructures?,
}) → PlaybackInterpretation
```

## Diagnostics

| Code | Meaning |
| --- | --- |
| `PLAYBACK_INTERPRETATION_PROFILE_INVALID` | Profile violates neutral constraints |
| `PLAYBACK_INTERPRETATION_DYNAMIC_UNKNOWN` | Unmapped dynamic kind |
| `PLAYBACK_INTERPRETATION_ARTICULATION_UNSUPPORTED` | Fallback timing policy used |
| `PLAYBACK_INTERPRETATION_RELATION_INVALID` | Invalid tie/slur/tuplet relation |
| `PLAYBACK_INTERPRETATION_MARK_INVALID` | Performance mark anchor invalid |
| `PLAYBACK_INTERPRETATION_SECTION_STATE_UNKNOWN` | Unknown section playing mode |

## Phase 6.3 exclusions

- No sample library or plugin connection
- No voice scheduling (Phase 6.4)
- No score mutation or edit bus integration

## Verification

Gate tests: `src/lib/playback/__tests__/phase63NotationPerformanceInterpretation.test.ts`

Regression: Phase 6.1 projection + Phase 6.2 transport gates.
