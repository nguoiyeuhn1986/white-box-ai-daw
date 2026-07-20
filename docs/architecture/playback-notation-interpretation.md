# Phase 6.3 — Notation-to-Performance Interpretation

## Purpose

Phase 6.3 converts canonical notation semantics from Phase 6.1 projections into
**derived performance parameters** without mutating score notation, edit history,
or revision state.

No sample libraries, VST3 plugins, or audio devices are involved. Mixer/master
gain remains separate from musical expression dynamics.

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
  dynamicCurve,              // pppp…ffff → bounded normalized expression
  hairpinEndpointPolicy,     // fallback when hairpin endpoints lack dynamics
  articulationMappings,      // gate ratio, attack emphasis, release behavior
  timingPolicy,
  legatoPolicy,
  ornamentPolicy,            // tremolo, arpeggio spread cap, glissando support
}
```

Profiles must **not** contain VST key-switch numbers, plugin parameter IDs,
MIDI CC numbers, sample filenames, or device handles. Library mapping belongs
to Phase 6.5.

## Dynamics and hairpins

- Deterministic, configurable, bounded expression curve (`minExpression`…`maxExpression`).
- Staff-lane dynamics resolve deterministically (latest mark at/before offset).
- Hairpins produce **continuous derived expression automation** — no canonical
  automation points are persisted; sampling resolution is deferred to the audio
  backend.
- Crescendo/diminuendo remain semantic; start/end values resolve from surrounding
  dynamics where available, otherwise from `hairpinEndpointPolicy`.

## Supported notation semantics

| Notation | Interpretation output |
| --- | --- |
| Articulations | `gateRatio`, `attackEmphasis`, `releaseBehavior`, `durationScale` |
| Dynamics | `expression` (0–1), `velocity` (1–127) |
| Hairpins | Interpolated expression within span |
| Expression text | `expressionTextTags` |
| Technique text | Approved semantic values only → `techniqueTags` |
| Pedal | Semantic `pedal.kind` + `pedal.engaged` (no MIDI CC) |
| Ottava | Semantic marker only (`notationOnly: true`); concert pitch unchanged |
| Tremolo | `tremolo.mode`, `strokes`, `rateHz`, `measured` — no repeated canonical notes |
| Arpeggio | `attackOffsetsMs`, `direction`, bounded `spreadMs` |
| Glissando / portamento | `transitionIntent`, target pitch — no intermediate canonical notes |
| Ties | Duration combine on head; tail suppressed attack; pitch validation |
| Slurs | Legato overlap intent only — canonical notes not merged |
| Tuplets | `tuplet.actualNotes` / `normalNotes` |
| Divisi / solo / a2 / tutti | `sectionMode` |

## Ottava policy

Canonical stored pitch is **concert pitch**. Ottava notation must not transpose
playback pitch again. `assertOttavaNoDoubleTranspose()` blocks double transposition
with `PLAYBACK_OTTAVA_DOUBLE_TRANSPOSE_BLOCKED`.

## Technique text policy

Only approved semantic technique values recognized by the project are interpreted.
Unknown free text remains visual notation, produces no playback action, and must
not trigger string-matching heuristics.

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
| `PLAYBACK_DYNAMIC_MAPPING_MISSING` | Unmapped dynamic kind |
| `PLAYBACK_HAIRPIN_ENDPOINT_UNRESOLVED` | Hairpin endpoint used profile policy |
| `PLAYBACK_ARTICULATION_UNSUPPORTED` | Fallback timing policy used |
| `PLAYBACK_TIE_CHAIN_INVALID` | Tie pitch mismatch or broken chain |
| `PLAYBACK_LEGATO_MAPPING_UNSUPPORTED` | Slur/legato mapping unavailable |
| `PLAYBACK_PEDAL_STATE_INVALID` | Invalid pedal semantic state |
| `PLAYBACK_OTTAVA_DOUBLE_TRANSPOSE_BLOCKED` | Ottava would double-transpose concert pitch |
| `PLAYBACK_TREMOLO_MAPPING_UNSUPPORTED` | Tremolo cannot be mapped |
| `PLAYBACK_ARPEGGIO_SPREAD_INVALID` | Arpeggio spread exceeds profile bound |
| `PLAYBACK_GLISSANDO_UNSUPPORTED` | Glissando not supported by profile |
| `PLAYBACK_TECHNIQUE_UNKNOWN` | Unknown technique text ignored |
| `PLAYBACK_INTERPRETATION_PROFILE_INVALID` | Profile violates neutral constraints |
| `PLAYBACK_INTERPRETATION_RELATION_INVALID` | Invalid tie/slur/tuplet relation |
| `PLAYBACK_INTERPRETATION_MARK_INVALID` | Performance mark anchor invalid |
| `PLAYBACK_INTERPRETATION_SECTION_STATE_UNKNOWN` | Unknown section playing mode |

## Phase 6.3 exclusions

- No sample library or plugin connection
- No voice scheduling (Phase 6.4)
- No score mutation or edit bus integration
- No canonical note duplication for tremolo/arpeggio/glissando

## Verification

Gate tests: `src/lib/playback/__tests__/phase63NotationPerformanceInterpretation.test.ts`

Regression: Phase 6.1 projection + Phase 6.2 transport gates.
