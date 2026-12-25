/**
 * Once the city stands, keep its files for the next visit (sw.template.js). Not before: the
 * first visit should not share its connection or its processor with this.
 */
export function keepForNextTime() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.setTimeout(() => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((err: unknown) => {
      console.warn('the city is not kept for the next visit', err);
    });
  }, 5000);
}
