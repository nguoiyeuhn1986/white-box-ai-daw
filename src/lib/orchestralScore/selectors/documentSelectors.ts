import type { OrchestralScoreDocument } from "@/types/orchestralScore";

export function countVisibleInstruments(document: OrchestralScoreDocument): number {
  return document.instruments.filter((i) => i.visible).length;
}

export function findInstrumentByLegacyId(
  document: OrchestralScoreDocument,
  legacyInstrumentId: string
) {
  return document.instruments.find(
    (i) =>
      i.legacyTrackId === legacyInstrumentId || i.templateKey === legacyInstrumentId
  );
}

export function getStaffsForInstrument(
  document: OrchestralScoreDocument,
  instrumentId: OrchestralScoreDocument["instruments"][number]["id"]
) {
  return document.staves.filter((s) => s.instrumentId === instrumentId);
}
