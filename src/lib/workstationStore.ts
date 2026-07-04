let bottomPanelOpen = true;
let bottomPanelTab: import("@/types/compositionWorkstation").WorkstationBottomTab =
  "timeline";
let navTab: import("@/types/compositionWorkstation").WorkstationNavTab = "form";

const SERVER_BOTTOM_OPEN = true;
const SERVER_BOTTOM_TAB: import("@/types/compositionWorkstation").WorkstationBottomTab =
  "timeline";
const SERVER_NAV_TAB: import("@/types/compositionWorkstation").WorkstationNavTab =
  "form";

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function subscribeWorkstation(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getWorkstationBottomOpenSnapshot(): boolean {
  return bottomPanelOpen;
}

export function getWorkstationBottomOpenServerSnapshot(): boolean {
  return SERVER_BOTTOM_OPEN;
}

export function getWorkstationBottomTabSnapshot(): import("@/types/compositionWorkstation").WorkstationBottomTab {
  return bottomPanelTab;
}

export function getWorkstationBottomTabServerSnapshot(): import("@/types/compositionWorkstation").WorkstationBottomTab {
  return SERVER_BOTTOM_TAB;
}

export function getWorkstationNavTabSnapshot(): import("@/types/compositionWorkstation").WorkstationNavTab {
  return navTab;
}

export function getWorkstationNavTabServerSnapshot(): import("@/types/compositionWorkstation").WorkstationNavTab {
  return SERVER_NAV_TAB;
}

export function setWorkstationBottomOpen(open: boolean): void {
  bottomPanelOpen = open;
  emit();
}

export function toggleWorkstationBottomPanel(): void {
  bottomPanelOpen = !bottomPanelOpen;
  emit();
}

export function setWorkstationBottomTab(
  tab: import("@/types/compositionWorkstation").WorkstationBottomTab
): void {
  bottomPanelTab = tab;
  bottomPanelOpen = true;
  emit();
}

export function setWorkstationNavTab(
  tab: import("@/types/compositionWorkstation").WorkstationNavTab
): void {
  navTab = tab;
  emit();
}

export function openWorkstationAiConsole(): void {
  bottomPanelTab = "ai";
  bottomPanelOpen = true;
  emit();
}

export function openWorkstationMixer(): void {
  bottomPanelTab = "mixer";
  bottomPanelOpen = true;
  emit();
}

/** Test-only reset */
export function resetWorkstationPanelForTests(): void {
  bottomPanelOpen = true;
  bottomPanelTab = "timeline";
  navTab = "form";
  emit();
}
