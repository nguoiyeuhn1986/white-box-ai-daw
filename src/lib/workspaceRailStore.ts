let leftRailExpanded = false;
let rightRailExpanded = false;

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function getLeftRailExpanded(): boolean {
  return leftRailExpanded;
}

export function getRightRailExpanded(): boolean {
  return rightRailExpanded;
}

export function subscribeWorkspaceRails(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLeftRailExpanded(expanded: boolean): void {
  if (expanded === leftRailExpanded) return;
  leftRailExpanded = expanded;
  emit();
}

export function setRightRailExpanded(expanded: boolean): void {
  if (expanded === rightRailExpanded) return;
  rightRailExpanded = expanded;
  emit();
}

export function toggleLeftRail(): void {
  setLeftRailExpanded(!leftRailExpanded);
}

export function toggleRightRail(): void {
  setRightRailExpanded(!rightRailExpanded);
}

export function collapseWorkspaceRails(): void {
  leftRailExpanded = false;
  rightRailExpanded = false;
  emit();
}

/** Open AI Suggestions rail after a successful generate (compose / focus modes). */
export function openAiSuggestionsRailAfterGenerate(): void {
  setRightRailExpanded(true);
}
