#!/usr/bin/env node
/**
 * Render the app icon (scripts/icon-art.mjs) to every PNG a phone asks for.
 *
 *   npm run icons
 *
 * The PNGs are committed, so building the game or the Android app never needs
 * a browser; re-run this only after changing the icon's drawing.
 *
 *   public/icons/          the installable web app (manifest, iPhone, tab)
 *   android/res/mipmap-*   the Android app's launcher icons
 *
 * On a machine where Playwright's own browser isn't installed, pass one:
 * CHROMIUM_PATH=/path/to/chrome npm run icons
 */

import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iconFull, iconSafe, iconForeground } from './icon-art.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'public', 'icons');
const RES = path.join(ROOT, 'android', 'res');

// Android launcher icon sizes, in pixels, per screen density.
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const LEGACY_DP = 48;       // the square icon older launchers show
const ADAPTIVE_DP = 108;    // an adaptive icon layer, of which ~72dp shows

/** A picture's SVG at `size`, cut to `shape` ('square' or 'circle'). */
function page(svgText, size, shape = 'square') {
  const sized = svgText.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`);
  const clip = shape === 'circle' ? 'border-radius:50%;overflow:hidden;' : '';
  return `<!doctype html><html><head><style>html,body{margin:0;background:transparent}`
    + `#i{width:${size}px;height:${size}px;${clip}}#i svg{display:block}</style></head>`
    + `<body><div id="i">${sized}</div></body></html>`;
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const tab = await browser.newPage({ deviceScaleFactor: 1 });

  const render = async (file, svgText, size, shape) => {
    await mkdir(path.dirname(file), { recursive: true });
    await tab.setViewportSize({ width: size, height: size });
    await tab.setContent(page(svgText, size, shape));
    const png = await tab.locator('#i').screenshot({ omitBackground: true });
    await writeFile(file, png);
    console.log(`  ${path.relative(ROOT, file)}  ${size}×${size}`);
  };

  console.log('\n  Web app icons');
  await mkdir(WEB, { recursive: true });
  await writeFile(path.join(WEB, 'icon.svg'), iconFull(512));
  await render(path.join(WEB, 'icon-192.png'), iconFull(), 192);
  await render(path.join(WEB, 'icon-512.png'), iconFull(), 512);
  await render(path.join(WEB, 'icon-maskable-512.png'), iconSafe(), 512);
  await render(path.join(WEB, 'apple-touch-icon.png'), iconFull(), 180);

  console.log('\n  Android launcher icons');
  for (const [density, k] of Object.entries(DENSITIES)) {
    const dir = path.join(RES, `mipmap-${density}`);
    await render(path.join(dir, 'ic_launcher.png'), iconFull(), Math.round(LEGACY_DP * k));
    await render(path.join(dir, 'ic_launcher_round.png'), iconSafe(), Math.round(LEGACY_DP * k), 'circle');
    await render(path.join(dir, 'ic_launcher_foreground.png'), iconForeground(), Math.round(ADAPTIVE_DP * k));
  }

  await browser.close();
  console.log('\n  ✓ Icons rendered.\n');
}

main().catch((error) => {
  console.error('\n  ✗ Icon rendering failed:', error);
  process.exit(1);
});
