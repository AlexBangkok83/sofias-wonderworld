#!/usr/bin/env node
/**
 * Check the game the way the Android app runs it, without a phone.
 *
 *   npm run android && node scripts/check-android-web.mjs
 *
 * The page is served from android/build/assets/www — the exact files inside
 * the .apk — at the same made-up https address the app uses, with every
 * other address refused like the app refuses it. Like Android's WebView,
 * the browser gets no SpeechSynthesis, and `window.SofiaApp` stands in for
 * the app's bridge (android/java/.../MainActivity.java). Then this checks:
 *   - the game opens, and doesn't try to install a service worker,
 *   - villagers talk through the app's text-to-speech, with their own pitch
 *     and speed, and a line still finishes when the app says it's done,
 *   - the back button: nothing to close on the title screen (so the app
 *     leaves), opens the pause menu while playing, and leaves from there,
 *   - Esc on a keyboard still works the old way,
 *   - nothing asks for any address outside the app.
 * It can't check the Java side; that needs a phone.
 */

import { chromium } from 'playwright';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WWW = path.join(ROOT, 'android', 'build', 'assets', 'www');
const SHOTS = path.join(ROOT, 'shots');
const HOST = 'appassets.androidplatform.net';   // as in MainActivity.java

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};

const problems = [];
const check = (ok, message) => { if (!ok) problems.push(message); };

async function main() {
  if (!existsSync(path.join(WWW, 'index.html'))) {
    console.error('  ✗ No android/build/assets/www — run `npm run android` first.');
    process.exit(1);
  }
  await mkdir(SHOTS, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    // Every request is answered below; the browser has no reason to look up
    // the app's made-up address on a real network.
    args: ['--no-proxy-server'],
  });
  const context = await browser.newContext({
    viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
  });

  // Serve the app's files the way MainActivity does; refuse everything else.
  const outside = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== HOST) {
      outside.push(url.href);
      await route.fulfill({ status: 404, body: '' });
      return;
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = path.join(WWW, rel);
    if (!file.startsWith(WWW) || !existsSync(file)) {
      await route.fulfill({ status: 404, body: '' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: MIME[path.extname(file)] || 'application/octet-stream',
      body: await readFile(file),
    });
  });

  // What the WebView gives the page: no speech of its own, and the app's bridge.
  await context.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: undefined, configurable: true });
    window.__spoken = [];
    window.__stopped = 0;
    window.SofiaApp = {
      speak(text, pitch, rate, id) {
        window.__spoken.push({ text, pitch, rate, id, done: false });
        // The phone's TTS takes a moment, then the app reports the line done.
        setTimeout(() => {
          const line = window.__spoken.find((l) => l.id === id);
          if (line) line.done = true;
          window.__sofiaSpeechDone(id);
        }, 500);
      },
      stopSpeaking() { window.__stopped++; },
    };
  });

  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });

  console.log('\n  Checking the game as the Android app runs it…');
  await page.goto(`https://${HOST}/index.html`, { waitUntil: 'load' });
  await page.waitForSelector('#title:not([hidden])', { timeout: 30000 });
  await page.waitForFunction(() => !!window.__game);
  await page.waitForTimeout(300);

  const workers = await page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations?.() ?? []).length);
  console.log(`    service workers: ${workers}`);
  check(workers === 0, 'the app tried to install a service worker');

  // --- Back button ---
  const back = () => page.evaluate(() => window.__sofiaBack());
  const pauseOpen = () => page.evaluate(() => !window.__game.ui.pauseMenu.hidden);
  const onTitle = await back();
  console.log(`    back on the title screen: ${onTitle ? 'stays' : 'leaves the app'}`);
  check(onTitle === false, 'back on the title screen should leave the app');

  await page.tap('#title .btn');
  await page.waitForTimeout(300);
  const place = await page.evaluate(() => window.__game.placeId());
  check(place === 'cottage', `started in "${place}", not the cottage`);

  const whilePlaying = await back();
  const pausedNow = await pauseOpen();
  console.log(`    back while playing: ${whilePlaying ? 'handled' : 'leaves'}, pause menu ${pausedNow ? 'open' : 'closed'}`);
  check(whilePlaying === true && pausedNow, 'back while playing should open the pause menu');

  const fromPause = await back();
  console.log(`    back from the pause menu: ${fromPause ? 'handled' : 'leaves the app'}`);
  check(fromPause === false && await pauseOpen(), 'back from the pause menu should leave the app, leaving the menu as it was');

  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check(!(await pauseOpen()), 'Esc on a keyboard should still close the pause menu');

  // --- Villager voices ---
  // Slide the view to wherever Mila is standing: a phone shows less of the room.
  await page.evaluate(() => window.__game.look(window.__game.person('mila').spot.x));
  await page.waitForTimeout(150);
  const tapMila = async () => {
    const at = await page.evaluate(() => window.__game.personOnScreen('mila'));
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(60);
  };
  await tapMila();
  const bubble = await page.evaluate(() => document.querySelector('.pop-speech')?.textContent || null);
  let spoken = await page.evaluate(() => window.__spoken);
  console.log(`    Mila says "${bubble}", spoken: ${JSON.stringify(spoken[0]?.text)} at pitch ${spoken[0]?.pitch}, speed ${spoken[0]?.rate}`);
  check(spoken.length === 1, `expected one spoken line, got ${spoken.length}`);
  check(spoken[0]?.text === bubble, 'the spoken line isn\'t the one in her speech bubble');
  check(typeof spoken[0]?.pitch === 'number' && typeof spoken[0]?.rate === 'number', 'no pitch/speed passed to the phone');

  // Tap her again before she's finished: the first line is cut off, the next is said.
  await tapMila();
  spoken = await page.evaluate(() => window.__spoken);
  const stopped = await page.evaluate(() => window.__stopped);
  console.log(`    tapped again mid-line: ${spoken.length} lines asked for, ${stopped} stop`);
  check(spoken.length === 2 && spoken[1].text !== spoken[0].text, 'tapping again should say her next line');
  check(stopped >= 1, 'tapping again mid-line should stop the first line');
  await page.waitForTimeout(800);
  const settled = await page.evaluate(() => window.__game && window.__spoken.every((l) => l.done));
  check(settled, 'a line never finished');

  await page.screenshot({ path: path.join(SHOTS, '41-android-app.png') });
  console.log('  📸 41-android-app');

  check(outside.length === 0, `asked for addresses outside the app: ${outside.slice(0, 3).join(', ')}`);
  console.log(`    requests outside the app: ${outside.length}`);

  await browser.close();
  if (problems.length) {
    console.error(`\n  ✗ ${problems.length} problem(s):`);
    for (const p of problems) console.error(`      • ${p}`);
    console.error('');
    process.exit(1);
  }
  console.log('\n  ✓ The game behaves as the Android app needs it to.\n');
}

main().catch((e) => {
  console.error('\n  ✗ Android check crashed:', e);
  process.exit(1);
});
