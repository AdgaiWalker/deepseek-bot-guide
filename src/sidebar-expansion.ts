let revision = 0;
const listeners = new Set<() => void>();

export function subscribeToSidebarReset(listener: () => void) {
  listeners.add(listener);
  return () => {listeners.delete(listener);};
}

export function sidebarRevision() {
  return revision;
}

export function resetSidebarExpansion() {
  revision++;
  listeners.forEach(listener => listener());
}
