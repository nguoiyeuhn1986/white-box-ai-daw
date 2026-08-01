# Orchestral-Specific Features

**Status:** Phase 16 production score surface activation complete (building on Phase 4)
**Gate:** `src/lib/instrumentTopology/__tests__/phase410OrchestralSpecificFeaturesIntegrationGate.test.ts`
**Lint baseline:** Phase 4.11 restored project ESLint to **≤104 warnings** (0 errors) by removing unused imports introduced in 4.2 (`0a40bb9`) and 4.9 (`f9f2319`).

---

## Canonical orchestral semantic layer

Phase 4 separates:

| Concept | Identity | Owns notes? |
|---------|----------|-------------|
| Registry instrument | Catalog id (`flute`, `piccolo`) | No |
| Project instrument | Branded `InstrumentId` | No (routing only) |
| Staff | Branded `StaffId` | No (routing only) |
| Track / storage family | Workstation storage | Storage bucket |
| Part | `PartDefinitionId` | No — projection only |
| Player | Alias of project instrument | No |

Canonical musical notes remain **single-source** on document tracks. Orchestral semantics never invent a second note store or duplicate registry.

---

## Transposition and pitch modes

- Stored pitch is **concert**.
- Written pitch is a **derived projection**.
- Concert / Written mode is a view policy (`setScorePitchMode`) — it does not mutate notes and does not create musical history.
- Covered families include Bb, A, Eb, F, piccolo octave, and double-bass octave instruments.
- Written-mode insertion and repitch inverse-transpose into concert storage.
- Clipboard and ties use sounding (concert) pitch; enharmonic spelling is preserved through round-trips.

---

## Instrument changes and doubling

- Doubling definitions declare available registry instruments for a player.
- Instrument changes are **timeline events** with stable IDs.
- Effective instrument / transposition resolves along the continuous change sequence.
- Changes must not remint note IDs or duplicate tracks.

---

## Divisi / section semantics

Section-playing modes (`divisi`, `unison`, `solo`, `tutti`, `a2`, …) are explicit spans.

- Lane assignment is explicit.
- Spans do **not** automatically redistribute notes.
- Semantics-only spans do **not** create or delete staves (staff minting remains the older explicit divisi path when required).

---

## Cue projection

- Cue directives reference source content by identity and range.
- Engraving cue notes are **derived projections** (`playback: false`).
- Source edits update projections; directives never copy canonical notes.
- Source-deletion policy is explicit (`invalidate` | `remove`).
- Optional written-pitch projection to destination transposition.

---

## Part definitions

- Default catalog projects one part per project instrument (plus paired-staff / doubling naming rules).
- Parts reference instruments/staves and layout/MMR/cue/instrument-change policies.
- Current Part edits mutate the **canonical** document — never a copied part score.
- Removing a part definition never deletes music.

---

## Condensing planning boundary

- Condensing groups + eligibility plans only.
- Compatible pairs may be eligible; transposition, divisi, cues, instrument changes, and independent dynamics block conservatively.
- Derived lanes reference source note IDs only.
- No canonical condensed notes and no Full Score renderer substitution.

---

## Percussion mapping

- `PercussionMap` / `PercussionSoundDefinition` own notation identity (staff line, notehead).
- Pitched percussion retains canonical pitch; unpitched uses map position.
- Never persist rendered y, glyph IDs, SVG, samples, or MIDI drum maps as semantic identity.

---

## History / persistence / cache

- One orchestral mutation → one `EditTransaction` → one history entry → one `EditRevision`.
- Undo/Redo restores exact stable IDs (no remint / re-infer).
- Persistence stores semantic IDs and policies only — not projections, condensed notes, or geometry.
- Migration is idempotent.
- Cache keys include pitch mode, effective instrument segment, part, cues, percussion maps, condensing identity, and layout profile.

---

## Surface policies

- Full Score may edit Phase 4 topology/orchestral semantics (exact allowlist, length **36**).
- Current Part may edit canonical notes and display derived semantics; it must not mutate global part catalog or condensing groups by default.
- UI path: command construction → surface policy → transaction → history → ChangeSet → invalidation. No direct store mutation.
- Input-focus shortcut guards remain in force.

## Phase 16 production score surface

- The orchestral renderer is enabled by the production feature default.
- Full Score routes through the canonical `OrchestralScoreRenderer` projection
  when the document is eligible; Current Part continues to use the legacy
  editing surface until its projection is explicitly activated.
- A persisted `layoutSettings.useOrchestralScoreRenderer` value is retained for
  schema compatibility but is not a production activation gate. Renderer
  capability is global and runtime-only; changing the view policy never edits
  notes, creates musical history, changes `EditRevision`, or changes undo/redo.
- Schema-1 loaders accept `true`, `false`, absent, and malformed legacy values.
  New project saves omit the deprecated field through a narrow compatibility
  adapter; no other score-document field is rewritten by that omission.
- Renderer diagnostics, viewport mode, zoom, and recovery state are runtime
  state only. They are not serialized into the canonical score.
- Playback and export continue to consume canonical tracks/document events;
  renderer selection does not become a playback dependency.
- Existing schema-1 projects remain valid regardless of their persisted
  renderer setting; reload routes eligible Full Score documents through the
  global production capability.

---

## Deferred functionality (not Phase 4)

- Graphical condensed Full Score rendering
- Part extraction / export packages
- MIDI drum maps / sample libraries as semantic owners
- Aggressive automatic condensing
- Collaboration sync protocols
- Phase 5+ product surfaces
