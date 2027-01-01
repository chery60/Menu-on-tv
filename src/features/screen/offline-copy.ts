/** Has the service worker (public/sw.js) keep this page, its assets and `urls`, for when the TV has no network. */
export function keepForOffline(urls: readonly string[] = []): void {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register('/sw.js', { scope: '/s/' })
    .then(() => navigator.serviceWorker.ready)
    .then((registration) => {
      // The standalone player's script, styles and fonts, or the Next.js chunks when it runs inside the site.
      const assets = performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((url) => url.startsWith(window.location.origin) && /\/(_next\/static|player|fonts)\//.test(new URL(url).pathname));
      registration.active?.postMessage({ type: 'cache', urls: [window.location.pathname, ...urls, ...assets] });
    })
    .catch(() => undefined);
}
