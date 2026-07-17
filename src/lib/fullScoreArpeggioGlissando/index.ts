/** Phase 3G.7 — Full Score arpeggio / glissando / portamento editing surface. */

export {
  resolveFullScoreArpeggioGlissandoTarget,
  tracksUnchanged,
  type FullScoreArpeggioGlissandoTarget,
  type FullScoreSelectedArpeggioGlissandoMark,
} from "./resolveFullScoreArpeggioGlissandoTarget";

export {
  resolveFullScoreArpeggioCommands,
  resolveFullScoreGlissandoCommands,
  type FullScoreArpeggioCommandAvailability,
  type FullScoreGlissandoCommandAvailability,
  type FullScoreArpeggioGlissandoCommandState,
} from "./arpeggioGlissandoCommandPolicy";

export {
  shouldRouteFullScoreArpeggioGlissandoShortcut,
  type ShouldRouteFullScoreArpeggioGlissandoShortcutInput,
} from "./arpeggioGlissandoKeyboardPolicy";

export type { CommitFullScoreArpeggioGlissandoResult } from "./applyFullScoreArpeggioGlissandoToStore";

export {
  applyFullScoreAddArpeggioViaStore,
  applyFullScoreRemoveArpeggioViaStore,
  setFullScoreArpeggioDirectionViaStore,
  setFullScoreArpeggioStyleViaStore,
  setFullScoreArpeggioSpansStavesViaStore,
  applyFullScoreCreateGlissandoViaStore,
  applyFullScoreRemoveGlissandoViaStore,
  setFullScoreGlissandoKindViaStore,
  setFullScoreGlissandoLineStyleViaStore,
  setFullScoreGlissandoTextViaStore,
  deleteFullScoreSelectedArpeggioGlissandoViaStore,
} from "./applyFullScoreArpeggioGlissandoToStore";
