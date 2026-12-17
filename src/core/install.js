/**
 * Installed-app plumbing for the web version: store the game on the phone so
 * it opens without a connection, and once it's installed, ask the browser not
 * to clear her save when the phone runs low on space.
 *
 * Skipped wherever it doesn't apply:
 *   - while developing (`npm run dev` has no sw.js),
 *   - in the single-file build (scripts/build-standalone.mjs), which is
 *     dropped into other people's pages and has no manifest or sw.js beside it,
 *   - inside the Android app (android/), where the game is already on the
 *     phone and `window.SofiaApp` is the app's bridge.
 */

const INSTALLED = '(display-mode: fullscreen), (display-mode: standalone)';

export function setUpInstalledApp() {
  if (window.SofiaApp || window.__SOFIA_SINGLE_FILE) return;

  if (window.matchMedia?.(INSTALLED).matches) {
    navigator.storage?.persist?.().catch(() => {});
  }

  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;
  if (!document.querySelector('link[rel="manifest"]')) return;
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .catch((error) => console.warn('Offline copy not set up:', error));
}
