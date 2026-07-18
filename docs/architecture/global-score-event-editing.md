# Global Score Event Editing

**Status:** Phase 3I.4 complete (tempo mark + tempo transition mutation).
**Module:** `src/lib/scoreEventEditing/`
**Gates:**
- `phase3i1CanonicalScoreEventCommandModel.test.ts`
- `phase3i2CanonicalTimeSignatureEditing.test.ts`
- `phase3i3CanonicalKeySignatureTonalityEditing.test.ts`
- `phase3i4CanonicalTempoMarkEditing.test.ts`

---

## Canonical event ownership

- **Owner:** `OrchestralScoreDocument.scoreEvents` (scoped `ScoreEvent[]`).
- Legacy `ScoreEventsState` arrays remain the **history write-path** mirror.
- Tonality is represented on **key-signature** events — no `TonalityContextEvent`.
- Gradual tempo spans use `TempoTransitionEvent` / `tempoTransition` — one canonical ID across systems.

---

## Time-signature editing (3I.2)

Commands: `SET_TIME_SIGNATURE_V1`, `REMOVE_TIME_SIGNATURE_V1` — see prior segment notes.

---

## Key signature and tonality editing (3I.3)

Commands:

- `SET_KEY_SIGNATURE_V1` / `REMOVE_KEY_SIGNATURE_V1` — engraved concert key (accidentals / keyless)
- `SET_TONALITY_CONTEXT_V1` / `REMOVE_TONALITY_CONTEXT_V1` — analytical mode/church-mode/custom scale on the **same** key timeline

Rules:

- Key changes never repitch notes or alter stored concert pitch / timing.
- Keyless/atonal is explicit (`keyless: true`) — never stored as C major.
- Modal context uses `mode: "modal"` + `churchMode` without forcing a new accidental signature.
- Enharmonic `spellingPolicy`: `preferSharps` | `preferFlats` | `preserve`.
- Mid-measure key events are rejected (renderers only show measure-start keys).
- Courtesy / cancellation signatures are **derived engraving only** — never persisted.
- Written keys for transposing instruments are derived at display time (`writtenKeyFromConcertKey`); no per-part key event copies.

---

## Tempo mark and tempo change editing (3I.4)

Commands:

- `SET_TEMPO_MARK_V1` / `UPDATE_TEMPO_MARK_V1` / `REMOVE_TEMPO_MARK_V1`
- `CREATE_TEMPO_TRANSITION_V1` / `UPDATE_TEMPO_TRANSITION_V1` / `REMOVE_TEMPO_TRANSITION_V1`

Tempo mark fields (metadata only):

- `measureId` + Rational position (mid-measure allowed)
- optional `bpm` (finite, conservative range 20–400)
- canonical `beatUnit` + optional `dotted`
- optional plain `text` (e.g. Allegro) — never invents a numeric BPM
- optional `visible` / `placement`
- stable event ID

Transition kinds: `accelerando` | `ritardando` | `rallentando` | `stringendo` | `targetBpm`.

Rules:

- Start must be strictly before end; overlapping contradictory transitions reject.
- Transition text / target BPM are metadata only — **no playback interpolation**, **no generated intermediate tempo marks**.
- Cross-system visual fragments map to **one** canonical transition ID.
- Removing a mark restores the preceding numeric tempo; text-only marks do not invent BPM.
- Same-anchor marks normalize via update-in-place (or reject under `duplicateAnchorPolicy: "reject"`).
- Ordering uses MeasureId + Rational (legacy write-path stores quarter-beat within measure).

---

## Stable event identity

Opaque `ScoreEventId`; in-place update keeps the same ID; `EditingIdFactory` for creates.

---

## Phase 3I exclusions

- React / Full Score allowlist surface activation
- Automatic note respelling
- Playback / MIDI tempo-map / export mutation
- Harmonic analysis engine changes
- Phase 3I.5+
