const SIZE = 200;
const TEXT = '#ffffff';
const MUTED = '#9a9aa2';
const SHADOW = 'rgba(0,0,0,0.85)';

// Battery-level palette. The button should read at a glance from across the
// desk, so the background, the fill and the bottom band all shift with it.
const LEVELS = {
  high: { bg: '#122a1c', band: '#35c759', fill: '#35c759' },
  mid: { bg: '#2a2213', band: '#e3b341', fill: '#e3b341' },
  low: { bg: '#2a1418', band: '#e3434c', fill: '#e3434c' },
};
const IDLE = { bg: '#1f1f23', band: '#4a4a52', fill: '#6d6d78' };
const WARN = { bg: '#2a2213', band: '#e3b341', fill: '#e3b341' };

function levelStyle(pct) {
  if (pct >= 50) return LEVELS.high;
  if (pct >= 20) return LEVELS.mid;
  return LEVELS.low;
}

function escapeXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function toDataUrl(svg) {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function svgDoc(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}">${body}</svg>`;
}

function text(str, x, y, fontSize, { weight = '700', fill = TEXT, anchor = 'middle' } = {}) {
  const t = escapeXml(str);
  const font = '-apple-system,Helvetica,Arial,sans-serif';
  const attrs = `font-family="${font}" font-size="${fontSize}" font-weight="${weight}" text-anchor="${anchor}"`;
  return (
    `<text x="${x + 1}" y="${y + 1}" ${attrs} fill="${SHADOW}">${t}</text>` +
    `<text x="${x}" y="${y}" ${attrs} fill="${fill}">${t}</text>`
  );
}

// Truncates so the rendered string never exceeds maxWidth px at fontSize.
function fitText(str, fontSize, maxWidth = SIZE - 16) {
  if (!str) return '';
  const maxChars = Math.max(1, Math.floor(maxWidth / (fontSize * 0.58)));
  return str.length > maxChars ? `${str.slice(0, Math.max(1, maxChars - 1))}…` : str;
}

function fitsWidth(str, size, maxWidth) {
  return str.length * size * 0.58 <= maxWidth;
}

// Lays the device name out large and across up to two lines, so "MX Mechanical
// Mini" reads as a name rather than a truncated blur. Picks the biggest font
// that fits on one line, else the biggest that fits split into two balanced
// lines, else the smallest size with an ellipsis.
function fitName(str, maxWidth = SIZE - 18) {
  const name = str || 'Battery';
  const sizes = [28, 25, 22, 20];
  const bestSplit = (size, key) => {
    const words = name.split(/\s+/).filter(Boolean);
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' ');
      const b = words.slice(i).join(' ');
      if (key === 'fit' && !(fitsWidth(a, size, maxWidth) && fitsWidth(b, size, maxWidth))) continue;
      const score = key === 'fit' ? Math.abs(a.length - b.length) : Math.max(a.length, b.length);
      if (!best || score < best.score) best = { a, b, score };
    }
    return best;
  };

  for (const size of sizes) {
    if (fitsWidth(name, size, maxWidth)) return { lines: [name], size };
    const split = bestSplit(size, 'fit');
    if (split) return { lines: [split.a, split.b], size };
  }

  const size = sizes[sizes.length - 1];
  const split = bestSplit(size, 'any');
  if (split) return { lines: [fitText(split.a, size, maxWidth), fitText(split.b, size, maxWidth)], size };
  return { lines: [fitText(name, size, maxWidth)], size };
}

// Renders the name block (1 or 2 centred lines) sitting above the battery.
function nameBlock(str) {
  const { lines, size } = fitName(str);
  if (lines.length === 1) return text(lines[0], SIZE / 2, 46, size);
  const y1 = 32;
  return text(lines[0], SIZE / 2, y1, size) + text(lines[1], SIZE / 2, y1 + size + 2, size);
}

// --- battery glyph ---------------------------------------------------------
// A horizontal battery whose fill tracks the level. Drawn in absolute coords so
// the percentage text can be overlaid dead-centre.

const BODY = { x: 32, y: 88, w: 120, h: 58, r: 12 };
const NUB = { w: 9, h: 24 };
const PAD = 7;

function batteryGlyph(pct, fillColor, { outlineOnly = false } = {}) {
  const outline = outlineOnly ? MUTED : '#d9d9de';
  const nubX = BODY.x + BODY.w + 2;
  const nubY = BODY.y + (BODY.h - NUB.h) / 2;

  let parts =
    `<rect x="${BODY.x}" y="${BODY.y}" width="${BODY.w}" height="${BODY.h}" rx="${BODY.r}" ` +
    `fill="none" stroke="${outline}" stroke-width="4"/>` +
    `<rect x="${nubX}" y="${nubY}" width="${NUB.w}" height="${NUB.h}" rx="3" fill="${outline}"/>`;

  if (!outlineOnly && pct != null) {
    const innerW = BODY.w - PAD * 2;
    const fillW = Math.max(4, Math.round((innerW * Math.max(0, Math.min(100, pct))) / 100));
    parts +=
      `<rect x="${BODY.x + PAD}" y="${BODY.y + PAD}" width="${fillW}" height="${BODY.h - PAD * 2}" ` +
      `rx="${Math.max(2, BODY.r - PAD)}" fill="${fillColor}"/>`;
  }
  return parts;
}

// A lightning bolt centred at (cx, cy), shown just before the percentage when a
// device is charging.
function boltGlyph(cx, cy, color) {
  return (
    `<path d="M ${cx + 3} ${cy - 13} L ${cx - 6} ${cy + 2} L ${cx} ${cy + 2} L ${cx - 3} ${cy + 13} ` +
    `L ${cx + 6} ${cy - 2} L ${cx} ${cy - 2} Z" fill="${color}" stroke="${SHADOW}" stroke-width="1.5" stroke-linejoin="round"/>`
  );
}

function frame(style, body) {
  return toDataUrl(
    svgDoc(
      `<rect x="0" y="0" width="${SIZE}" height="${SIZE}" fill="${style.bg}"/>` +
        body +
        `<rect x="0" y="${SIZE - 8}" width="${SIZE}" height="8" fill="${style.band}"/>`
    )
  );
}

/**
 * The main button face: device name, battery gauge, percentage and a status
 * line (Charging / not connected / earbud split).
 */
export function renderBattery({ name, battery, present = true, charging = false, subtitle }) {
  if (battery == null) {
    return renderNeutral(WARN, { name, line: 'no reading' });
  }
  const style = charging ? LEVELS.high : levelStyle(battery);
  const cx = SIZE / 2;

  const pct = `${battery}%`;
  const midY = BODY.y + BODY.h / 2;
  // Sits comfortably inside the battery — a touch smaller, and smaller still for
  // the wider "100%" so it never crowds the outline.
  const pctSize = pct.length >= 4 ? 28 : 32;
  const pctY = midY + pctSize * 0.35;

  // The percentage stays centred; when charging, a bolt tucks against the inner
  // left edge of the battery.
  const body =
    nameBlock(name) +
    batteryGlyph(battery, present ? style.fill : MUTED, { outlineOnly: false }) +
    (charging ? boltGlyph(BODY.x + PAD + 10, midY, '#ffffff') : '') +
    text(pct, cx, pctY, pctSize, { weight: '800' }) +
    text(fitText(subtitle || (present ? '' : 'not connected'), 18), cx, 180, 18, {
      weight: '600',
      fill: present ? MUTED : LEVELS.low.band,
    });

  return frame(present ? style : { ...style, band: MUTED }, body);
}

function renderNeutral(style, { name, line }) {
  const body =
    nameBlock(name || 'Battery Status') +
    batteryGlyph(null, style.fill, { outlineOnly: true }) +
    text(fitText(line, 18), SIZE / 2, BODY.y + BODY.h / 2 + 7, 18, { weight: '600', fill: MUTED });
  return frame(style, body);
}

export function renderNoSelection() {
  return renderNeutral(IDLE, { name: 'Battery Status', line: 'Pick a device' });
}

export function renderLoading({ name }) {
  return renderNeutral(IDLE, { name: name || 'Battery Status', line: 'checking…' });
}

export function renderError({ name, msg }) {
  return renderNeutral(WARN, { name: name || 'Battery Status', line: msg || 'error' });
}
