// Only Orbit can request a parked arrival. Shared links still work as ordinary
// Streetahari links, including when they are opened outside the frame.
export function orbitParent(framed: boolean, query: string, referrer: string) {
  const arrival = new URLSearchParams(query).get('arrival');
  if (!framed || !referrer || (arrival !== 'orbit' && arrival !== 'flight')) return null;
  const { origin } = new URL(referrer);
  if (origin === 'https://apogee.lowkeybuilds.dev') return origin;
  // The Apogee project's own production Vercel domain (not team-suffixed).
  if (origin === 'https://apogee-theta-dusky.vercel.app') return origin;
  if (/^https:\/\/apogee(-[a-z0-9-]+)?-aayush-chettris-projects\.vercel\.app$/.test(origin))
    return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return origin;
  return null;
}

export function trackVisit() {
  const script = document.createElement('script');
  script.src = 'https://apogee.lowkeybuilds.dev/tracker.js';
  script.dataset.site = 'cr3zrd4ltgqyq33tj21hx1xpl';
  document.head.append(script);
}

// World reports ready only after warmUp and the first rendered city frame.
export function waitForOrbit(origin: string, descend: () => void, park?: () => void) {
  let started = false;
  let visited = false;
  const reply = (type: string) => window.parent.postMessage(type, origin);
  function receive(event: MessageEvent) {
    if (event.source !== window.parent || event.origin !== origin) return;
    if (event.data === 'orbit:check') {
      if (park) reply('itahari:reusable');
      reply('itahari:ready');
    }
    if (event.data === 'orbit:park' && park && started) {
      started = false;
      park();
      reply('itahari:ready');
    }
    if (event.data !== 'orbit:enter') return;
    if (!started) {
      started = true;
      descend();
      if (!visited) trackVisit();
      visited = true;
    }
    reply('itahari:entered');
  }
  window.addEventListener('message', receive);
  if (park) reply('itahari:reusable');
  reply('itahari:ready');
  return () => window.removeEventListener('message', receive);
}
