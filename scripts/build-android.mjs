#!/usr/bin/env node
/**
 * Build the Android app: android/ wrapped around the web build, signed, as
 * one .apk file to download onto a phone and install.
 *
 *   npm run android          (builds the game first)
 *
 * Output: android/build/sofias-village.apk, also copied to
 * docs/sofias-village.apk so it can be downloaded from GitHub.
 *
 * Needs a JDK (17 or newer) and the Android SDK with one platform and one
 * build-tools version installed — no Gradle, no Android Studio:
 *
 *   sdkmanager "platforms;android-36" "build-tools;37.0.0"
 *
 * The SDK is found from ANDROID_HOME (or ANDROID_SDK_ROOT, or the usual
 * install places); the newest platform and build-tools in it are used.
 *
 * Signing: Android only installs an update over the app if it's signed with
 * the same key as before. The key lives in android/release.keystore, which is
 * NOT committed (see .gitignore). If it isn't there, a new one is made — fine
 * the first time, but after that an app signed with a new key won't install
 * over the old one, and uninstalling the old one deletes her save. Keep the
 * file somewhere safe, and put it back before building an update.
 *
 *   ANDROID_KEYSTORE            path to the key (default android/release.keystore)
 *   ANDROID_KEYSTORE_PASSWORD   its password (default below)
 *   ANDROID_VERSION_CODE        override the version number Android compares
 */

import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, copyFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'android');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(APP, 'build');
const FINAL = path.join(OUT, 'sofias-village.apk');
const PUBLISHED = path.join(ROOT, 'docs', 'sofias-village.apk');

const MIN_SDK = 24;   // Android 7
const KEYSTORE = process.env.ANDROID_KEYSTORE || path.join(APP, 'release.keystore');
const KEY_ALIAS = 'sofias-village';
const KEY_PASSWORD = process.env.ANDROID_KEYSTORE_PASSWORD || 'sofias-village';

const WINDOWS = process.platform === 'win32';

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: WINDOWS, ...opts }).toString();
}

function step(text) {
  console.log(`  · ${text}`);
}

function findSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
  ].filter(Boolean);
  const sdk = candidates.find((dir) => existsSync(path.join(dir, 'build-tools')));
  if (!sdk) {
    throw new Error('No Android SDK found. Set ANDROID_HOME to it '
      + '(it needs a platform and build-tools: sdkmanager "platforms;android-36" "build-tools;37.0.0").');
  }
  return sdk;
}

/** Newest entry of an SDK folder, comparing the numbers in the names. */
async function newest(dir, pattern) {
  const names = (await readdir(dir)).filter((n) => pattern.test(n));
  const key = (n) => (n.match(/\d+/g) || []).map(Number);
  names.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
      if ((ka[i] ?? 0) !== (kb[i] ?? 0)) return (ka[i] ?? 0) - (kb[i] ?? 0);
    }
    return 0;
  });
  if (!names.length) throw new Error(`Nothing in ${dir} — install one with sdkmanager.`);
  return names[names.length - 1];
}

async function listFiles(dir, test) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(full, test));
    else if (test(full)) out.push(full);
  }
  return out;
}

function hasCommand(cmd) {
  try {
    execFileSync(WINDOWS ? 'where' : 'which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (!existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('No dist/ — run `npm run build` first (or use `npm run android`).');
  }

  const sdk = findSdk();
  const tools = path.join(sdk, 'build-tools', await newest(path.join(sdk, 'build-tools'), /^\d/));
  const platformName = process.env.ANDROID_PLATFORM || await newest(path.join(sdk, 'platforms'), /^android-\d/);
  const androidJar = path.join(sdk, 'platforms', platformName, 'android.jar');
  const targetSdk = Number(platformName.match(/\d+/)[0]);
  const tool = (name, ext = '.exe') => path.join(tools, WINDOWS ? `${name}${ext}` : name);
  const aapt2 = tool('aapt2');
  const d8 = tool('d8', '.bat');
  const zipalign = tool('zipalign');
  const apksigner = tool('apksigner', '.bat');

  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  let commit = 'dev';
  try { commit = run('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).trim(); } catch { /* not a checkout */ }
  // Android installs an update only if this number went up. Minutes since
  // 1970 always does, whichever machine builds it.
  const versionCode = Number(process.env.ANDROID_VERSION_CODE) || Math.floor(Date.now() / 60000);
  const versionName = `${pkg.version} (${commit})`;

  console.log(`\n  Building Sofia's Village for Android ${versionName}`);
  console.log(`    SDK ${sdk}\n    ${path.basename(tools)} build-tools, ${platformName} (target ${targetSdk}, min ${MIN_SDK})\n`);

  await rm(OUT, { recursive: true, force: true });
  const gen = (p) => path.join(OUT, p);
  await mkdir(gen('classes'), { recursive: true });
  await mkdir(gen('dex'), { recursive: true });

  step('the game: dist/ → assets/www');
  await cp(DIST, gen('assets/www'), {
    recursive: true,
    // The app serves the game itself; the offline service worker is for the web.
    filter: (src) => !src.endsWith('.map') && !src.endsWith('.md') && path.basename(src) !== 'sw.js',
  });

  step('resources and manifest (aapt2)');
  run(aapt2, ['compile', '--dir', path.join(APP, 'res'), '-o', gen('res.zip')]);
  run(aapt2, [
    'link', '-o', gen('unsigned.apk'),
    '-I', androidJar,
    '--manifest', path.join(APP, 'AndroidManifest.xml'),
    '-A', gen('assets'),
    '--min-sdk-version', String(MIN_SDK),
    '--target-sdk-version', String(targetSdk),
    '--version-code', String(versionCode),
    '--version-name', versionName,
    gen('res.zip'),
  ]);

  step('code (javac, d8)');
  const sources = await listFiles(path.join(APP, 'java'), (f) => f.endsWith('.java'));
  run('javac', [
    '--release', '11', '-Xlint:-options', '-encoding', 'UTF-8',
    '-classpath', androidJar, '-d', gen('classes'), ...sources,
  ]);
  const classes = await listFiles(gen('classes'), (f) => f.endsWith('.class'));
  run(d8, ['--release', '--min-api', String(MIN_SDK), '--lib', androidJar, '--output', gen('dex'), ...classes]);

  step('package, align and sign');
  // classes.dex goes in at the top of the archive, beside resources.arsc.
  if (hasCommand('zip')) {
    run('zip', ['-q', '-j', gen('unsigned.apk'), gen('dex/classes.dex')]);
  } else {
    run(tool('aapt'), ['add', gen('unsigned.apk'), 'classes.dex'], { cwd: gen('dex') });
  }
  run(zipalign, ['-p', '-f', '4', gen('unsigned.apk'), gen('aligned.apk')]);

  if (!existsSync(KEYSTORE)) {
    run('keytool', [
      '-genkeypair', '-keystore', KEYSTORE, '-storetype', 'PKCS12',
      '-alias', KEY_ALIAS, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '36500',
      '-storepass', KEY_PASSWORD, '-keypass', KEY_PASSWORD,
      '-dname', 'CN=Sofias Village',
    ]);
    console.log(`\n  ⚠ Made a NEW signing key: ${path.relative(ROOT, KEYSTORE)}`);
    console.log('    Keep this file. Updates must be signed with it, or they won\'t install over this');
    console.log('    version without uninstalling it first, which deletes the save.\n');
  }
  run(apksigner, [
    'sign', '--ks', KEYSTORE, '--ks-key-alias', KEY_ALIAS,
    '--ks-pass', `pass:${KEY_PASSWORD}`, '--key-pass', `pass:${KEY_PASSWORD}`,
    '--out', FINAL, gen('aligned.apk'),
  ]);

  step('check');
  const verified = run(apksigner, ['verify', '--verbose', FINAL]);
  if (!/^Verifies/m.test(verified)) throw new Error(`apksigner did not verify the app:\n${verified}`);
  const schemes = verified.split('\n').filter((l) => /using v\d.* scheme.*: true/.test(l))
    .map((l) => l.match(/v[\d.]+/)[0]);
  const badging = run(aapt2, ['dump', 'badging', FINAL]);
  // The label can have an apostrophe in it ("Sofia's Village"): read to the line's end.
  const label = badging.match(/^application-label:'(.*)'$/m)?.[1];
  const id = badging.match(/package: name='([^']*)'/)?.[1];

  await copyFile(FINAL, PUBLISHED);
  const kb = ((await stat(FINAL)).size / 1024).toFixed(0);
  console.log(`\n  ✓ ${path.relative(ROOT, FINAL)} — ${kb} KB, "${label}" (${id}), version ${versionCode}, signed ${schemes.join('+')}`);
  console.log(`    copied to ${path.relative(ROOT, PUBLISHED)}\n`);
}

main().catch((error) => {
  const detail = error.stderr?.toString().trim();
  console.error(`\n  ✗ ${error.message.split('\n')[0]}${detail ? `\n${detail}` : ''}\n`);
  process.exit(1);
});
