#!/usr/bin/env node
/**
 * Copy the production build into docs/, which GitHub Pages serves.
 *
 *   npm run pages        (builds first)
 *
 * The copy is the full installable web app: the page, its script and styles,
 * the manifest, the icons and the offline service worker. Sourcemaps stay
 * behind. docs/README.md and the Android app (docs/*.apk, written by
 * `npm run android`) are kept; everything else in docs/ is replaced, so no
 * stale files from an older build linger there.
 */

import { cp, readdir, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DOCS = path.join(ROOT, 'docs');

const KEEP = (name) => name === 'README.md' || name.endsWith('.apk');

async function main() {
  if (!existsSync(path.join(DIST, 'sw.js'))) {
    throw new Error('No dist/sw.js — run `npm run build` first.');
  }
  for (const name of await readdir(DOCS)) {
    if (!KEEP(name)) await rm(path.join(DOCS, name), { recursive: true, force: true });
  }
  await cp(DIST, DOCS, {
    recursive: true,
    filter: (src) => !src.endsWith('.map') && !path.basename(src).endsWith('.md'),
  });

  let count = 0;
  let bytes = 0;
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (!KEEP(entry.name)) { count++; bytes += (await stat(full)).size; }
    }
  };
  await walk(DOCS);
  console.log(`\n  ✓ docs/ — ${count} files, ${(bytes / 1024).toFixed(0)} KB. Commit it and GitHub Pages serves it.\n`);
}

main().catch((error) => {
  console.error(`\n  ✗ ${error.message}\n`);
  process.exit(1);
});
