/**
 * Phase 7.9 — Export Center public surface.
 */

export {
  openExportCenter,
  closeExportCenter,
  setExportCenterStep,
  setExportSurfaceMode,
  setExportFormat,
  setExportScope,
  setExportMetadataOverrides,
  acknowledgeExportWarnings,
  setExportDestinationFilenameHint,
  bindExportCenterContext,
  setExportCenterDiagnostics,
  attachActiveExportJob,
  getActiveExportJobSnapshot,
  subscribeExportCenter,
  getExportCenterSnapshot,
  getExportCenterServerSnapshot,
  resetExportCenterForTests,
} from "./exportCenterStore";

export { buildExportCenterView } from "./buildExportCenter";
export { startExportFromCenter } from "./startExportFromCenter";
export { buildExportDocumentInput, type ExportDocumentSource } from "./buildExportDocumentInput";
export {
  canExportPublicationPackage,
  resolveExportScopeForSurface,
  type ExportScopePolicyResult,
} from "./exportScopePolicy";
export {
  EXPORT_CENTER_SHORTCUT_KEYS,
  isExportShortcutTextEntryFocused,
  shouldRouteExportShortcut,
} from "./exportKeyboardPolicy";
export {
  EXPORT_PREFERENCES_STORAGE_KEY,
  FORBIDDEN_EXPORT_PERSISTENCE_KEYS,
  loadExportPreferences,
  mergeExportPreferences,
  persistedExportPreferenceKeys,
  saveExportPreferences,
} from "./exportPreferencesStorage";
export type {
  ExportCenterSnapshot,
  ExportCenterStep,
  ExportSurfaceMode,
  PersistedExportPreferences,
} from "./types";
