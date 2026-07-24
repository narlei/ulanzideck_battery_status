// Generates the three store art assets (cover + two banners) as self-contained
// SVGs, embedding the plugin's REAL button renders so the mockups are
// authentic. Rasterize with tools/rasterize.sh afterwards.
// Run: node tools/gen-banners.mjs
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { renderBattery, renderNoSelection } from '../plugin/renderer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, '..', '..', 'resources');
const ICON_PATH = path.join(__dirname, '..', 'resources', 'icon.png');

const ICON_URL = `data:image/png;base64,${readFileSync(ICON_PATH).toString('base64')}`;

// ---- shared palette / helpers -------------------------------------------------
const BG0 = '#0a0e1a';
const BG1 = '#0d1117';
const WHITE = '#ffffff';
const MUTED = '#8b93a7';
const CARD = '#15181f';
const CARD_BORDER = 'rgba(255,255,255,0.07)';
const KEY_BG = '#0e0e12';

let uid = 0;
const nextId = () => `id${uid++}`;

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function txt(s, x, y, size, { fill = WHITE, weight = 700, anchor = 'start', spacing = 0, family } = {}) {
  const ls = spacing ? ` letter-spacing="${spacing}"` : '';
  const ff = family || 'Helvetica Neue, Helvetica, Arial, sans-serif';
  return `<text x="${x}" y="${y}" font-family="${ff}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${ls}>${esc(s)}</text>`;
}

// A rounded button "key" cell containing a rendered button image (or empty).
function keyCell(x, y, size, imgUrl, radius = 22) {
  const clip = nextId();
  const frame = `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="${KEY_BG}" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>`;
  if (!imgUrl) return frame;
  const pad = Math.round(size * 0.06);
  const inner = size - pad * 2;
  return (
    `<defs><clipPath id="${clip}"><rect x="${x + pad}" y="${y + pad}" width="${inner}" height="${inner}" rx="${radius - 6}"/></clipPath></defs>` +
    frame +
    `<image href="${imgUrl}" x="${x + pad}" y="${y + pad}" width="${inner}" height="${inner}" clip-path="url(#${clip})"/>`
  );
}

// App icon in a rounded, glowing square.
function appIcon(x, y, size) {
  const clip = nextId();
  const glow = nextId();
  return (
    `<defs>` +
    `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.24}"/></clipPath>` +
    `<filter id="${glow}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18" result="b"/><feColorMatrix in="b" type="matrix" values="0 0 0 0 0.24  0 0 0 0 0.81  0 0 0 0 0.42  0 0 0 0.5 0"/></filter>` +
    `</defs>` +
    `<rect x="${x - 4}" y="${y - 4}" width="${size + 8}" height="${size + 8}" rx="${size * 0.28}" filter="url(#${glow})" fill="#3ecf6b" opacity="0.6"/>` +
    `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.24}" fill="#191c22"/>` +
    `<image href="${ICON_URL}" x="${x}" y="${y}" width="${size}" height="${size}" clip-path="url(#${clip})"/>`
  );
}

function pillRow(x, y, labels, size = 30, gap = 20) {
  let cx = x;
  let out = '';
  for (const l of labels) {
    const padX = Math.round(size * 0.9);
    const w = Math.round(l.length * size * 0.56 + padX * 2);
    const h = Math.round(size * 1.9);
    out +=
      `<rect x="${cx}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.10)" stroke-width="1"/>` +
      txt(l, cx + w / 2, y + h / 2 + size * 0.34, size, { fill: '#d3d8e3', weight: 600, anchor: 'middle' });
    cx += w + gap;
  }
  return out;
}

function checkItem(x, y, label, size = 40, accent = '#3ecf6b') {
  const box = size * 1.1;
  const by = y - box * 0.75;
  return (
    `<rect x="${x}" y="${by}" width="${box}" height="${box}" rx="${box * 0.28}" fill="${accent}22" stroke="${accent}" stroke-width="2"/>` +
    `<path d="M ${x + box * 0.25} ${by + box * 0.52} L ${x + box * 0.44} ${by + box * 0.7} L ${x + box * 0.76} ${by + box * 0.3}" fill="none" stroke="${accent}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>` +
    txt(label, x + box + size * 0.5, y, size, { fill: '#e6e9f0', weight: 600 })
  );
}

function bgLayer(w, h) {
  const g = nextId();
  const glow = nextId();
  return (
    `<defs>` +
    `<linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${BG0}"/><stop offset="1" stop-color="${BG1}"/></linearGradient>` +
    `<radialGradient id="${glow}" cx="0.14" cy="0.1" r="0.5"><stop offset="0" stop-color="rgba(46,86,170,0.38)"/><stop offset="1" stop-color="rgba(46,86,170,0)"/></radialGradient>` +
    `</defs>` +
    `<rect width="${w}" height="${h}" fill="url(#${g})"/>` +
    `<rect width="${w}" height="${h}" fill="url(#${glow})"/>`
  );
}

// Shared gradient for headline second line
function headlineGradientDef(id) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3ecf6b"/><stop offset="0.55" stop-color="#22d3ee"/><stop offset="1" stop-color="#4772fa"/></linearGradient>`;
}

function svg(w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
}

// ---- button renders reused across banners ------------------------------------
const B = {
  airpods: renderBattery({ name: 'AirPods Pro', battery: 54, present: true, subtitle: 'L54 · R60 · C83' }),
  mxMouse: renderBattery({ name: 'MX Master 4', battery: 70, present: true }),
  mxKb: renderBattery({ name: 'MX Mechanical Mini', battery: 80, present: true, charging: true }),
  macChg: renderBattery({ name: 'This Mac', battery: 65, present: true, charging: true, subtitle: 'Charging' }),
  kbLow: renderBattery({ name: 'K380 Keyboard', battery: 9, present: true }),
  headsetAway: renderBattery({ name: 'WH-1000XM4', battery: 45, present: false }),
  none: renderNoSelection(),
};

// An "app icon + label" key, matching the plugin's own tile in Ulanzi Studio.
function ICON_KEY() {
  const inner = svg(200, 200,
    `<rect width="200" height="200" fill="#1f1f23"/>` +
    `<image href="${ICON_URL}" x="46" y="26" width="108" height="108"/>` +
    `<text x="100" y="176" font-family="Helvetica Neue, Arial, sans-serif" font-size="26" font-weight="700" fill="#ffffff" text-anchor="middle">Battery</text>`
  );
  return `data:image/svg+xml;base64,${Buffer.from(inner).toString('base64')}`;
}

// ================================ COVER (1600x800) ============================
function buildCover() {
  const W = 1600, H = 800;
  const gid = nextId();
  let s = bgLayer(W, H);
  s += `<defs>${headlineGradientDef(gid)}</defs>`;

  // Header: icon + title
  s += appIcon(90, 150, 120);
  s += txt('Battery Status', 240, 210, 60, { weight: 800 });
  s += txt('UlanziDeck · macOS', 242, 250, 26, { fill: MUTED, weight: 600 });

  // Headline
  s += txt('Every battery.', 90, 400, 88, { weight: 800 });
  s += txt('One glance.', 90, 500, 88, { weight: 800, fill: `url(#${gid})` });

  // Sub
  s += txt('Headphones, mouse, keyboard, Mac — live on your deck.', 92, 560, 32, { fill: '#aeb6c6', weight: 500 });

  // Pills
  s += pillRow(90, 610, ['Bluetooth', 'Logitech', 'Apple Magic', 'Your Mac'], 28, 16);

  // Deck mockup panel
  const px = 900, py = 190, pw = 610, ph = 430;
  s += `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="34" fill="#141414" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>`;
  s += txt('U · STUDIO', px + pw / 2, py + 60, 26, { fill: '#6b7180', weight: 700, anchor: 'middle', spacing: 8 });

  const keySize = 118, gap = 24;
  const gx = px + 40, gy = py + 90;
  const row0 = [B.mxKb, B.airpods, B.mxMouse, ICON_KEY()];
  const row1 = [B.macChg, B.kbLow, B.headsetAway, null];
  for (let i = 0; i < 4; i++) s += keyCell(gx + i * (keySize + gap), gy, keySize, row0[i]);
  for (let i = 0; i < 4; i++) s += keyCell(gx + i * (keySize + gap), gy + keySize + gap, keySize, row1[i]);

  return svg(W, H, s);
}

// ============================== BANNER 1 (2400x1600) =========================
// "Every battery. One glance." — a grid of button states.
function buildBanner1() {
  const W = 2400, H = 1600;
  const gid = nextId();
  let s = bgLayer(W, H);
  s += `<defs>${headlineGradientDef(gid)}</defs>`;

  const lx = 130;
  s += `<circle cx="${lx + 8}" cy="335" r="9" fill="#3ecf6b"/>`;
  s += txt('BATTERY AT A GLANCE', lx + 34, 345, 32, { fill: '#9aa2b4', weight: 700, spacing: 6 });
  s += txt('Every battery.', lx, 500, 118, { weight: 800 });
  s += txt('One glance.', lx, 630, 118, { weight: 800, fill: `url(#${gid})` });
  s += txt('One button per device, with a gauge that shifts', lx, 770, 42, { fill: '#aeb6c6', weight: 500 });
  s += txt('from green to amber to red as it drains —', lx, 828, 42, { fill: '#aeb6c6', weight: 500 });
  s += txt('and a bolt the moment it is charging.', lx, 886, 42, { fill: '#aeb6c6', weight: 500 });

  s += checkItem(lx, 1010, 'Colour tells you the level from across the desk', 40);
  s += checkItem(lx, 1110, 'A bolt marks whatever is charging', 40);
  s += checkItem(lx, 1210, 'Updates on its own, and the moment you press', 40);

  const cards = [
    { img: B.mxKb, accent: '#3ecf6b', title: 'MX Mechanical', sub: '80% · charging' },
    { img: B.mxMouse, accent: '#3ecf6b', title: 'MX Master 4', sub: '70%' },
    { img: B.airpods, accent: '#3ecf6b', title: 'AirPods Pro', sub: 'L · R · case' },
    { img: B.macChg, accent: '#3ecf6b', title: 'This Mac', sub: 'charging' },
    { img: B.kbLow, accent: '#e3434c', title: 'K380 Keyboard', sub: '9% · running low' },
    { img: B.none, accent: '#4772fa', title: 'Idle', sub: 'pick a device' },
  ];
  const cols = 3, cw = 360, ch = 500, gapx = 44, gapy = 60;
  const x0 = 1120, y0 = 300;
  for (let i = 0; i < cards.length; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    const cx = x0 + col * (cw + gapx);
    const cy = y0 + row * (ch + gapy);
    const c = cards[i];
    s += `<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="30" fill="${CARD}" stroke="${CARD_BORDER}" stroke-width="1"/>`;
    s += `<rect x="${cx + 24}" y="${cy}" width="${cw - 48}" height="6" rx="3" fill="${c.accent}"/>`;
    const bsize = 236;
    s += keyCell(cx + (cw - bsize) / 2, cy + 46, bsize, c.img, 26);
    s += txt(c.title, cx + cw / 2, cy + 380, 36, { weight: 800, anchor: 'middle' });
    s += txt(c.sub, cx + cw / 2, cy + 428, 30, { fill: MUTED, weight: 600, anchor: 'middle' });
  }
  return svg(W, H, s);
}

// ============================== BANNER 2 (2400x1600) =========================
// "Even the ones macOS can't see." — Logitech over Logi Bolt in the picker.
function buildBanner2() {
  const W = 2400, H = 1600;
  const gid = nextId();
  let s = bgLayer(W, H);
  s += `<defs>${headlineGradientDef(gid)}</defs>`;

  const lx = 130;
  s += `<circle cx="${lx + 8}" cy="335" r="9" fill="#22d3ee"/>`;
  s += txt('CHOOSE YOUR DEVICE', lx + 34, 345, 32, { fill: '#9aa2b4', weight: 700, spacing: 6 });
  s += txt('Even the ones', lx, 500, 118, { weight: 800 });
  s += txt("macOS can't see.", lx, 630, 118, { weight: 800, fill: `url(#${gid})` });
  s += txt('Bluetooth headphones, Apple Magic accessories', lx, 770, 42, { fill: '#aeb6c6', weight: 500 });
  s += txt('and Logitech devices on a Logi Bolt receiver —', lx, 828, 42, { fill: '#aeb6c6', weight: 500 });
  s += txt('grouped in one list, plus your Mac.', lx, 886, 42, { fill: '#aeb6c6', weight: 500 });

  s += checkItem(lx, 1010, 'Logitech over Logi Bolt — no Bluetooth needed', 40, '#22d3ee');
  s += checkItem(lx, 1110, 'Works with Logi Options+ running', 40, '#22d3ee');
  s += checkItem(lx, 1210, 'Read locally on your Mac — no network', 40, '#22d3ee');

  // Property Inspector panel (dark macOS-style)
  const px = 1150, py = 330, pw = 1120, ph = 940;
  s += `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="26" fill="#1e1f22" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`;
  s += `<rect x="${px}" y="${py}" width="${pw}" height="70" rx="26" fill="#26272b"/>`;
  s += `<rect x="${px}" y="${py + 40}" width="${pw}" height="30" fill="#26272b"/>`;
  s += `<circle cx="${px + 34}" cy="${py + 35}" r="9" fill="#ff5f57"/><circle cx="${px + 64}" cy="${py + 35}" r="9" fill="#febc2e"/><circle cx="${px + 94}" cy="${py + 35}" r="9" fill="#28c840"/>`;
  s += txt('Battery Status', px + pw / 2, py + 44, 28, { fill: '#c9cdd6', weight: 600, anchor: 'middle' });

  // "Device" label + select (selected: the Logitech keyboard)
  const fy = py + 140;
  s += txt('Device', px + 60, fy + 6, 30, { fill: '#c9cdd6', weight: 600 });
  const selX = px + 320, selW = pw - 380, selH = 64;
  s += `<rect x="${selX}" y="${fy - 40}" width="${selW}" height="${selH}" rx="10" fill="#18191b" stroke="#3ecf6b" stroke-width="2"/>`;
  s += txt('MX Mechanical Mini — 80% · Logi Bolt', selX + 24, fy + 3, 28, { fill: '#ffffff', weight: 600 });
  s += `<path d="M ${selX + selW - 44} ${fy - 16} l 14 16 l 14 -16" fill="none" stroke="#8b93a7" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;

  // open dropdown list, grouped exactly like the real <optgroup> picker
  const dy = fy + 44;
  const rows = [
    { t: 'This Mac', group: true },
    { t: 'This Mac — 65% · Charging', sel: false },
    { t: 'Headphones & Earbuds', group: true },
    { t: 'AirPods Pro — 54% · Earbuds', sel: false },
    { t: 'Mice & Trackpads', group: true },
    { t: 'MX Master 4 — 70% · Logi Bolt', sel: false },
    { t: 'Keyboards', group: true },
    { t: 'MX Mechanical Mini — 80% · Logi Bolt', sel: true },
  ];
  const rowH = 62;
  s += `<rect x="${selX}" y="${dy}" width="${selW}" height="${rows.length * rowH + 20}" rx="12" fill="#0f1012" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`;
  rows.forEach((r, i) => {
    const ry = dy + 10 + i * rowH;
    if (r.group) {
      s += txt(r.t.toUpperCase(), selX + 26, ry + rowH / 2 + 6, 24, { fill: '#6b7180', weight: 800, spacing: 3 });
      return;
    }
    if (r.sel) s += `<rect x="${selX + 8}" y="${ry}" width="${selW - 16}" height="${rowH - 8}" rx="8" fill="rgba(62,207,107,0.16)"/>`;
    s += txt(r.t, selX + 48, ry + rowH / 2 + 6, 27, { fill: r.sel ? '#e6ffe9' : '#cfd4e0', weight: r.sel ? 700 : 500 });
    if (r.sel) s += `<path d="M ${selX + selW - 60} ${ry + rowH / 2 - 2} l 12 12 l 22 -24" fill="none" stroke="#3ecf6b" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  });

  // "Button name" field + Refresh button
  const ny = dy + rows.length * rowH + 92;
  s += txt('Button name', px + 60, ny + 6, 30, { fill: '#c9cdd6', weight: 600 });
  s += `<rect x="${selX}" y="${ny - 40}" width="${selW}" height="${selH}" rx="10" fill="#18191b" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>`;
  s += txt('Keyboard', selX + 24, ny + 3, 28, { fill: '#ffffff', weight: 600 });

  const by = ny + 66;
  const bw = 260, bh = 62;
  const bx = selX + selW - bw;
  s += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="10" fill="none" stroke="#00ffe6" stroke-width="1.5"/>`;
  s += txt('Refresh list', bx + bw / 2, by + bh / 2 + 10, 28, { fill: '#00ffe6', weight: 600, anchor: 'middle' });

  return svg(W, H, s);
}

// ---- write files --------------------------------------------------------------
writeFileSync(path.join(OUT, 'cover.svg'), buildCover());
writeFileSync(path.join(OUT, 'banner1.svg'), buildBanner1());
writeFileSync(path.join(OUT, 'banner2.svg'), buildBanner2());
console.log('wrote cover.svg, banner1.svg, banner2.svg to', OUT);
