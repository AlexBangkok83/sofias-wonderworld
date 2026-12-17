#!/usr/bin/env node
/**
 * Check that docs/ — what GitHub Pages serves — is an app Chrome on Android
 * will offer to install, and that once opened it plays with no connection.
 *
 *   npm run pages && node scripts/check-pwa.mjs
 *
 * docs/ is served under /sofias-wonderworld/, the way Pages serves a project
 * site, so a path that only works from the root of a domain fails here too.
 * On a phone-sized screen with touch, this:
 *   - asks Chrome itself whether the manifest parses and the page is
 *     installable (the same checks that decide whether "Install app" shows),
 *   - checks every icon the manifest names loads at the size it claims,
 *   - waits for the service worker to store the game,
 *   - then goes offline, reopens the app, and checks the village still opens
 *     and a save made offline is still there after another reopen.
 */

import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const SHOTS = path.join(ROOT, 'shots');
const PORT = 4323;
const BASE = '/sofias-wonderworld/';
const ORIGIN = `http://localhost:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const problems = [];
const fail = (message) => problems.push(message);

function serve() {
  const server = createServer(async (req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (!url.startsWith(BASE)) {
      res.writeHead(404).end('not here');
      return;
    }
    let rel = url.slice(BASE.length) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(DOCS, rel);
    if (!file.startsWith(DOCS) || !existsSync(file)) {
      res.writeHead(404).end('missing');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  });
  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

/** Wait for the game to finish booting and draw a few frames. */
async function booted(page) {
  await page.waitForFunction(() => !!window.__game, null, { timeout: 60000 });
  await page.evaluate(() => new Promise((res) => {
    let i = 0;
    const t = () => (++i >= 6 ? res() : requestAnimationFrame(t));
    requestAnimationFrame(t);
  }));
  return page.evaluate(() => window.__game.placeId());
}

async function main() {
  if (!existsSync(path.join(DOCS, 'sw.js'))) {
    console.error('  ✗ No docs/sw.js — run `npm run pages` first.');
    process.exit(1);
  }
  await mkdir(SHOTS, { recursive: true });
  const server = await serve();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({
    viewport: { width: 412, height: 860 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => fail(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) fail(`console: ${m.text()}`);
  });

  console.log('\n  Checking the installable web app in docs/…');
  await page.goto(`${ORIGIN}${BASE}`, { waitUntil: 'load' });
  const firstPlace = await booted(page);
  // A first visit starts in the cottage, where Sofia lives (START_PLACE).
  if (firstPlace !== 'cottage') fail(`a first visit opened at "${firstPlace}", not the cottage`);

  // 1. What Chrome itself thinks of the manifest and installability.
  const cdp = await context.newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  if (!manifest.url) fail('Chrome found no manifest');
  for (const e of manifest.errors || []) fail(`manifest: ${e.message}`);
  const parsed = JSON.parse(manifest.data || '{}');
  console.log(`    manifest: "${parsed.name}", display ${parsed.display}, ${parsed.icons?.length} icons`);

  // 2. Every icon loads, at the size the manifest says.
  for (const icon of parsed.icons || []) {
    const url = new URL(icon.src, manifest.url).href;
    const size = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      try { await img.decode(); } catch { return null; }
      return `${img.naturalWidth}x${img.naturalHeight}`;
    }, url);
    if (size !== icon.sizes) fail(`icon ${icon.src} is ${size ?? 'missing'}, manifest says ${icon.sizes}`);
  }
  const touchIcon = await page.evaluate(() => document.querySelector('link[rel="apple-touch-icon"]')?.href);
  const touchOk = touchIcon && (await page.request.get(touchIcon)).ok();
  if (!touchOk) fail('the home-screen icon link is missing or broken');

  // 3. The service worker stores the game and takes over the page.
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((res) => navigator.serviceWorker.addEventListener('controllerchange', res, { once: true }));
    }
    const names = await caches.keys();
    const cache = await caches.open(names.find((n) => n.startsWith('sofias-village-')));
    return { scope: reg.scope, stored: (await cache.keys()).length };
  });
  console.log(`    service worker: scope ${sw.scope.replace(ORIGIN, '')}, ${sw.stored} files stored`);
  if (!sw.scope.endsWith(BASE)) fail(`service worker scope is ${sw.scope}`);
  if (sw.stored < 8) fail(`only ${sw.stored} files stored for offline`);

  const installability = await cdp.send('Page.getInstallabilityErrors');
  const reported = (installability.installabilityErrors || []).map((e) => e.errorId);
  const blocking = (installability.installabilityErrors || [])
    // Headless test browsers aren't "real" profiles; Chrome says so but it
    // isn't about the app.
    .filter((e) => !/in-incognito|not-from-secure-origin-ignored/.test(e.errorId));
  for (const e of blocking) fail(`not installable: ${e.errorId}`);
  console.log(`    installable: ${blocking.length ? 'no' : 'yes'}`
    + `${reported.length ? ` (Chrome also noted: ${reported.join(', ')})` : ''}`);

  // 4. Offline: reopen the app, play, save, reopen again.
  await context.setOffline(true);
  await page.goto(`${ORIGIN}${BASE}`, { waitUntil: 'load' });
  const offlinePlace = await booted(page);
  console.log(`    offline: opens at "${offlinePlace}"`);
  if (!offlinePlace) fail('the game did not open offline');

  await page.evaluate(() => window.__game.go('bakery'));
  await page.evaluate(() => window.__game.saveNow());
  await page.reload({ waitUntil: 'load' });
  const afterReload = await booted(page);
  console.log(`    offline, reopened: back at "${afterReload}"`);
  if (afterReload !== 'bakery') fail(`after reopening offline it was at "${afterReload}", not the bakery`);
  await page.screenshot({ path: path.join(SHOTS, '40-installed-offline-phone.png') });
  console.log('  📸 40-installed-offline-phone');

  await context.setOffline(false);
  await browser.close();
  server.close();

  if (problems.length) {
    console.error(`\n  ✗ ${problems.length} problem(s):`);
    for (const p of problems) console.error(`      • ${p}`);
    console.error('');
    process.exit(1);
  }
  console.log('\n  ✓ Installable, and plays offline.\n');
}

main().catch((e) => {
  console.error('\n  ✗ Web app check crashed:', e);
  process.exit(1);
});
