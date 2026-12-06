export function promptFeedback(currentAttempt: boolean, connected: boolean, copied: boolean,
  canSelect: boolean) {
  if (!currentAttempt || !connected) return;
  if (copied) return 'copied';
  return canSelect ? 'select' : 'manual';
}
