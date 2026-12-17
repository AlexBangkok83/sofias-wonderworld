/**
 * Vite plugin: after a build, write dist/sw.js from src/pwa/sw.js with the
 * list of every file the build produced, so the installed web app can store
 * the whole game on the phone and open without a connection.
 *
 * The version is a hash of those files' contents, so the service worker only
 * changes — and phones only fetch anything new — when the game itself changed.
 */

import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'pwa', 'sw.js');

/** Not part of the game: sourcemaps, notes, and the worker itself. */
const SKIP = (file) => file.endsWith('.map') || file.endsWith('.md') || file === 'sw.js';

async function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

export function offline() {
  let outDir = 'dist';
  return {
    name: 'sofias-village-offline',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async writeBundle() {
      const files = (await listFiles(outDir)).filter((f) => !SKIP(f)).sort();
      const hash = createHash('sha256');
      for (const file of files) {
        hash.update(file);
        hash.update(await readFile(path.join(outDir, file)));
      }
      const version = hash.digest('hex').slice(0, 12);
      const urls = files.map((f) => `./${f}`);
      const sw = (await readFile(TEMPLATE, 'utf8'))
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace('__FILES__', JSON.stringify(urls, null, 2));
      await writeFile(path.join(outDir, 'sw.js'), sw);
      this.info?.(`sw.js: ${files.length} files, version ${version}`);
    },
  };
}
