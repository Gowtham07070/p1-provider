#!/usr/bin/env node
/**
 * Draws the chat background tiles in assets/chat/ (run by hand only when the design changes; the app just repeats the images):
 *
 *   node scripts/chat-wallpaper.mjs
 *
 * A WhatsApp-style doodle wallpaper with an event theme: a seamless 360-point square, densely and evenly filled with line doodles
 * (cakes, rings, balloons, diyas, gifts, music…) and small fillers between them, all in one soft colour and the same line weight,
 * whatever their size. Light and dark versions, at 1×, 2× and 3×. Rendering uses the installed Google Chrome in headless mode.
 *
 * Placement is an even scatter on a wrap-around square (a doodle near an edge also counts on the opposite side), so doodles never
 * touch, gaps stay even, and tiles join without a seam. A fixed seed makes every run draw the same pattern.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'ui/iconPaths.ts'), 'utf8');
const ICONS = Object.fromEntries([...source.matchAll(/^\s+([a-z]+): '([^']+)',?$/gm)].map(m => [m[1], m[2]]));

/** Event doodles drawn for the wallpaper (24-point grid, like the app's icons). */
const DOODLES = {
  balloon: 'M7 9a5 6 0 1 0 10 0a5 6 0 1 0-10 0zM12 15l-1.2 1.6h2.4zM12 16.6c-1.6 1.5 1.6 2.9 0 4.4',
  diya: 'M3.5 13.5c1.5 4.5 15.5 4.5 17 0zM12 4.5c-1.8 2.4-1.8 4.6 0 6 1.8-1.4 1.8-3.6 0-6zM8 13.5v-.5M16 13.5v-.5',
  candle: 'M9 10h6v11H9zM12 10V8.5M12 4c-1.1 1.4-1.1 3 0 3.6 1.1-.6 1.1-2.2 0-3.6z',
  glass: 'M8 3h8l-.8 5.5a3.2 3.2 0 0 1-6.4 0zM12 11.6V20M9 20.5h6',
  bunting: 'M2 6.5c6 3 14 3 20 0M5 7.8l1.5 5 2.1-4.4M11 8.6l1 5 1.4-5M17 8l1.3 4.9 1.8-5.4',
  flower: 'M12 9.8a2.2 2.2 0 1 0 .01 0zM12 3.2c1.8 1.8 1.8 3.8 0 5.6-1.8-1.8-1.8-3.8 0-5.6zM12 15.2c1.8 1.8 1.8 3.8 0 5.6-1.8-1.8-1.8-3.8 0-5.6zM3.2 12c1.8-1.8 3.8-1.8 5.6 0-1.8 1.8-3.8 1.8-5.6 0zM15.2 12c1.8-1.8 3.8-1.8 5.6 0-1.8 1.8-3.8 1.8-5.6 0z',
  crown: 'M4 18h16l1-10-5 4-4-6.5L8 12 3 8zM4 21h16',
  lantern: 'M9 4h6M12 2v2M8 6h8l1.2 3v7L16 19H8l-1.2-3V9zM7 12.5h10M10 19v2h4v-2',
  confetti: 'M5 5l2 2M17 4l-1.5 2.5M19 15l-2.5.5M6 17l2-1M12 3v2M11 19l1 2',
  swirl: 'M12 12a1.5 1.5 0 1 1 1.5 1.5A3.5 3.5 0 1 1 15.5 10a5.5 5.5 0 1 1-7 7',
  envelope: 'M3.5 6.5h17v11h-17zM3.5 7l8.5 6.5L20.5 7',
  cupcake: 'M6 12h12l-1.5 8h-9zM6.5 12a5.5 4 0 0 1 11 0M12 5.5v2',
};
/** Small fillers that sit in the gaps, as WhatsApp's do. */
const FILLERS = {
  dot: 'M12 10.6a1.4 1.4 0 1 0 .01 0z',
  circle: 'M12 9.2a2.8 2.8 0 1 0 .01 0z',
  plus: 'M12 9v6M9 12h6',
  wave: 'M6 12c1-1.6 2-1.6 3 0s2 1.6 3 0 2-1.6 3 0 2 1.6 3 0',
  spark: 'M12 8v8M8 12h8M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2',
};
const MAIN = ['cake', 'ring', 'music', 'gift', 'camera', 'decor', 'heart', 'food', 'makeup', 'venue', 'calendar', 'star', 'sparkle', 'flag', 'chat',
  'balloon', 'diya', 'candle', 'glass', 'bunting', 'flower', 'crown', 'lantern', 'confetti', 'swirl', 'envelope', 'cupcake'];
const PATH = name => DOODLES[name] ?? FILLERS[name] ?? ICONS[name];

const TILE = 360;
const THEMES = {
  // WhatsApp's look: one soft colour a shade off the ground, never a bright one.
  light: { ground: '#F3EEE6', ink: '#DCD2C3' },
  dark: { ground: '#0D1112', ink: '#1D2528' },
};

/** A fixed-seed random sequence, so the pattern is the same every time the script runs. */
function random(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

/** Distance between two points on the wrap-around square. */
function apart(a, b) {
  const dx = Math.min(Math.abs(a.x - b.x), TILE - Math.abs(a.x - b.x));
  const dy = Math.min(Math.abs(a.y - b.y), TILE - Math.abs(a.y - b.y));
  return Math.hypot(dx, dy);
}

/**
 * Even scatter: try many random spots, keep one only if it clears every doodle already placed by both their radii plus a gap.
 * Big doodles first, then fillers into what is left. Doodles near each other are never the same picture.
 */
function scatter() {
  const next = random(20261216);
  const placed = [];
  const fits = (x, y, r, gap) => placed.every(p => apart(p, { x, y }) >= p.r + r + gap);
  for (let attempt = 0; attempt < 60000; attempt += 1) {
    const size = 22 + next() * 6, r = size / 2, x = next() * TILE, y = next() * TILE;
    if (!fits(x, y, r, 9)) continue;
    const near = placed.filter(p => apart(p, { x, y }) < 80).map(p => p.name);
    let name, tries = 0;
    do name = MAIN[Math.floor(next() * MAIN.length)]; while (near.includes(name) && ++tries < 40);
    placed.push({ name, x, y, r, size, turn: Math.round(next() * 44 - 22) });
  }
  const fillers = Object.keys(FILLERS);
  for (let attempt = 0; attempt < 60000; attempt += 1) {
    const size = 9 + next() * 4, r = size / 2, x = next() * TILE, y = next() * TILE;
    if (!fits(x, y, r, 6)) continue;
    placed.push({ name: fillers[Math.floor(next() * fillers.length)], x, y, r, size, turn: Math.round(next() * 90) });
  }
  return placed;
}

function tileSvg({ ground, ink }, placed) {
  const shapes = [];
  for (const { name, x, y, size, turn } of placed) {
    const d = PATH(name);
    if (!d) throw new Error(`No doodle called ${name}`);
    const scale = size / 24;
    // Drawn again one tile over wherever it crosses an edge, so the tiles join seamlessly.
    for (const dx of [-TILE, 0, TILE]) for (const dy of [-TILE, 0, TILE]) {
      const cx = x + dx, cy = y + dy;
      if (cx < -size || cy < -size || cx > TILE + size || cy > TILE + size) continue;
      // non-scaling-stroke: every doodle gets the same line weight, whatever its size.
      shapes.push(`<path vector-effect="non-scaling-stroke" transform="translate(${(cx - size / 2).toFixed(2)} ${(cy - size / 2).toFixed(2)}) rotate(${turn} ${size / 2} ${size / 2}) scale(${scale.toFixed(4)})" d="${d}"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}" viewBox="0 0 ${TILE} ${TILE}">
<rect width="${TILE}" height="${TILE}" fill="${ground}"/>
<g fill="none" stroke="${ink}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round">${shapes.join('')}</g></svg>`;
}

const placed = scatter();
const chrome = process.env.CHROME ?? 'google-chrome';
const out = join(root, 'assets/chat');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'chat-wallpaper-'));
try {
  console.log(`${placed.length} doodles in a ${TILE}-point tile`);
  for (const [theme, colors] of Object.entries(THEMES)) {
    const page = join(work, `${theme}.html`);
    writeFileSync(page, `<!doctype html><html><body style="margin:0;overflow:hidden">${tileSvg(colors, placed)}</body></html>`);
    for (const scale of [1, 2, 3]) {
      const file = join(out, `wallpaper-${theme}${scale === 1 ? '' : `@${scale}x`}.png`);
      execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--force-device-scale-factor=${scale}`,
        `--window-size=${TILE},${TILE}`, `--screenshot=${file}`, `file://${page}`], { stdio: 'ignore' });
      console.log(`${file.slice(root.length + 1)}  ${(statSync(file).size / 1024).toFixed(1)} KB`);
    }
  }
} finally { rmSync(work, { recursive: true, force: true }); }
