# Canonical Orchestral Semantics Model

**Status:** Phase 4.1 complete (model / validation / pure resolution).
**Module:** `src/lib/orchestralSemantics/`
**Gate:** `phase41CanonicalOrchestralSemanticsModel.test.ts`

---

## Instrument / player / staff / track / part

| Concept | Owner | Identity |
|---------|--------|----------|
| Registry instrument | `instrumentRegistry/canonicalInstruments.ts` | Canonical catalog id (`flute`, `piccolo`) |
| Project instrument | `InstrumentDefinition` | Opaque branded `InstrumentId` |
| Player | Same as project instrument in 4.1 | `PlayerId` = alias of `InstrumentId` |
| Staff | `StaffDefinition` | Opaque branded `StaffId`; owned by one instrument |
| Track | Document / workstation storage | `TrackId` / `legacyTrackId` — not semantic owner |
| Part | Topology `PartDescriptorId` + layout profile target | References project instrument; never owns notes |

These concepts are not aliases of each other. Semantics resolves **views** over
existing types; it does not invent a second instrument registry or move
canonical notes into this module.

---

## Canonical pitch ownership

- Stored pitch remains **concert**.
- Written pitch is a derived projection (transposing / octave instruments).
- `OrchestralInstrumentSemantics.pitchDomain` is always `"concert"`.
- Transposition descriptors never rewrite note content.

---

## Capability model

Capabilities are derived, not free-form UI flags:

- `transposing` / `octaveTransposing`
- `supportsInstrumentChange` / `supportsDivisi` / `supportsCue` / `supportsCondensing`
- `pitched` / `unpitched`
- `pairedStaff` (piano / harp)

Validation rejects pitched∧unpitched conflicts and unsupported
divisi/cue/condensing membership candidates.

---

## Stable IDs

Opaque branded (or aliased) identities:

- `InstrumentId` (project)
- `PlayerId` → `InstrumentId`
- `PartDefinitionId` → `PartDescriptorId`
- `InstrumentChangeId` → `InstrumentChangeEventId`
- `DivisiAssignmentId` → `DivisiStructureId`
- `CueDirectiveId`, `CondensingGroupId`, `PercussionMapId`, `PercussionSoundId`
  (placeholder brands for later phases)

Never use array index, display name, staff index, or MIDI program as identity.

---

## Derived orchestral projections

Pure helpers:

- `resolveInstrumentSemantics`
- `resolveInstrumentTransposition`
- `resolveStaffSemanticRole` / `resolveInstrumentStaffTopology`
- `validate*` family
- `normalizeOrchestralSemantics`

Outputs are frozen views. Inputs are not mutated. Collections normalize
deterministically by registry id then project id.

---

## Explicit Phase 4 exclusions (not in 4.1)

- Pitch-mode mutation / written↔concert note rewriting → **Phase 4.2** (complete)
- Instrument changes / player doubling → **Phase 4.3** (complete)
- Divisi / unison / solo / a2 / tutti editing → **Phase 4.4** (complete)
- Cue staff editing / cue extraction → **Phase 4.5** (complete)
- Canonical part definitions / projection → **Phase 4.6** (complete)
- Condensing eligibility / planning model → **Phase 4.7** (complete)
- Pitched / unpitched percussion mapping → **Phase 4.8** (complete)
- Orchestral semantics history / persistence / cache / surface activation → **Phase 4.9** (complete)
- Orchestral-specific features integration gate → **Phase 4.10** (complete; `orchestral-specific-features.md`)
- Part extraction / export
- Condensing graphical implementation
- Phase 5+
