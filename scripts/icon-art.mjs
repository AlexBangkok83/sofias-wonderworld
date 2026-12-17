/**
 * The app icon, drawn with the same kit as everything else in the game: Sofia
 * (the default character) in front of a little house, under the moon.
 *
 * Two versions:
 *   full — fills a rounded square; for browser tabs, the iPhone home screen
 *          and Android's older square launcher icons.
 *   safe — the same picture with everything important pulled into the middle,
 *          for launchers that cut the icon into a circle or a squircle
 *          (Android adaptive icons, "maskable" web app icons). Whatever shape
 *          the phone cuts, Sofia's face and the house stay whole.
 *
 * No DOM in here: scripts/build-icons.mjs turns these strings into PNGs.
 */

import { INK, rr, circ, path, line, flat, g, starPath, shade } from '../src/art/kit.js';
import { drawPerson, DEFAULT_CHARACTER } from '../src/art/person.js';

export const ICON_BG_TOP = '#b79ce0';     // --lilac-bright
export const ICON_BG_BOTTOM = '#f6c9d4';
/** Android draws this behind the icon's foreground layer. */
export const ICON_BACKGROUND = '#d7b4dd';

function sky(size) {
  return `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0" stop-color="${ICON_BG_TOP}"/><stop offset="1" stop-color="${ICON_BG_BOTTOM}"/>`
    + `</linearGradient></defs>`
    + `<rect width="${size}" height="${size}" fill="url(#sky)"/>`;
}

/** A crescent moon, opening to the right, centred on (cx, cy). */
function moon(cx, cy, r) {
  const d = `M${cx} ${cy - r}`
    + `A${r} ${r} 0 1 0 ${cx} ${cy + r}`
    + `A${r * 1.25} ${r * 1.25} 0 0 1 ${cx} ${cy - r}Z`;
  return path(d, '#f7d25e', { sw: 6 });
}

/** The little house behind her: plaster walls, a rose roof, a lit window. */
function house(x, y, w, h) {
  const roofH = h * 0.55;
  const wall = rr(x, y, w, h, 10, '#f6ead3', { sw: 7 });
  const roof = path(
    `M${x - w * 0.1} ${y + 6}L${x + w / 2} ${y - roofH}L${x + w * 1.1} ${y + 6}Z`,
    '#e2554f',
    { sw: 7 },
  );
  const winW = w * 0.26;
  const win = rr(x + w * 0.62, y + h * 0.2, winW, winW, 6, '#f7d25e', { sw: 6 })
    + line(`M${x + w * 0.62 + winW / 2} ${y + h * 0.2}V${y + h * 0.2 + winW}`, INK, 5);
  const door = rr(x + w * 0.14, y + h * 0.34, w * 0.26, h * 0.66, 12, '#946a43', { sw: 6 })
    + circ(x + w * 0.34, y + h * 0.68, 4, INK, flat);
  return roof + wall + win + door;
}

/**
 * Sofia, from the waist up. drawPerson draws her standing with her feet at
 * (0, 0) and the top of her head about 175 units up; this frames that so the
 * head is big and the bottom edge cuts across her dress.
 */
function sofia(cx, bottom, headScale) {
  const person = drawPerson(DEFAULT_CHARACTER)
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>$/, '');
  // In her own units, y = -70 is about her waist.
  return g(person, `translate(${cx} ${bottom}) scale(${headScale}) translate(0 70)`);
}

function sparkle(cx, cy, r) {
  return path(starPath(cx, cy, r, r * 0.45), '#fff7e0', flat);
}

/**
 * The picture, on a 512 square. `zoom` < 1 pulls the moon, the house and
 * Sofia towards the middle (for the safe versions); the sky and the grass
 * still run edge to edge so nothing looks cut off.
 */
function scene(zoom) {
  const z = zoom;
  const toward = (inner) => g(inner, `translate(${256 - 256 * z} ${256 - 256 * z}) scale(${z})`);
  const grassTop = 256 + (470 - 256) * z;
  return toward(
    moon(392, 112, 52)
    + sparkle(110, 96, 16) + sparkle(168, 52, 10) + sparkle(300, 70, 9)
    + house(258, 232, 178, 150),
  )
    + rr(-20, grassTop, 552, 600, 0, '#7cc46a', { sw: 7 })
    + rr(-20, grassTop + 4, 552, 12 * z, 0, shade('#7cc46a', 0.25), flat)
    + toward(sofia(196, 478, 2.25));
}

/** Full-bleed square icon. Phones round the corners themselves. */
export function iconFull(size = 512) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">`
    + `${sky(512)}${scene(1)}</svg>`;
}

/** The same picture pulled into the middle 72%, for circle and squircle masks. */
export function iconSafe(size = 512) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">`
    + `${sky(512)}${scene(0.72)}</svg>`;
}

/**
 * Android adaptive icon foreground. Every launcher shows at least the middle
 * 66/108 of this square, and some shift it around a little for effect, so the
 * picture is opaque right to the edges with the part that matters in the
 * middle.
 */
export function iconForeground(size = 432) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}">`
    + `${sky(512)}${scene(0.6)}</svg>`;
}
