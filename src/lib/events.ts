// Lightweight in-app event bus to notify Admin Analytics & Queue views immediately after mutations
const ANALYTICS_EVENT = 'civicresolve:data-updated';

export function emitDataUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ANALYTICS_EVENT));
  }
}

export function subscribeDataUpdated(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = () => handler();
  window.addEventListener(ANALYTICS_EVENT, listener);
  return () => window.removeEventListener(ANALYTICS_EVENT, listener);
}
