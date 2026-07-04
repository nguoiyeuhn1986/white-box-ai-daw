export interface HarmonyPreviewOverlay {
  suggestionId: string;
  measureRange: [number, number];
  /** Ghost chord symbols per measure (non-destructive preview only) */
  ghostChords: Record<number, string>;
  label: string;
}

let overlay: HarmonyPreviewOverlay | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((l) => l());
}

export function getHarmonyPreviewOverlay(): HarmonyPreviewOverlay | null {
  return overlay;
}

export function getHarmonyPreviewOverlayServerSnapshot(): HarmonyPreviewOverlay | null {
  return null;
}

export function subscribeHarmonyPreviewOverlay(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setHarmonyPreviewOverlay(next: HarmonyPreviewOverlay | null): void {
  overlay = next;
  emit();
}

export function clearHarmonyPreviewOverlay(): void {
  if (!overlay) return;
  overlay = null;
  emit();
}

export function resetHarmonyPreviewOverlayForTests(): void {
  overlay = null;
  emit();
}
