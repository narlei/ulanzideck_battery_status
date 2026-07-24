// Reads battery from Logitech devices attached through a Logi Bolt / Unifying
// USB receiver. These speak the vendor HID++ 2.0 protocol, not Bluetooth, so
// macOS exposes nothing about them — we talk to the receiver directly with
// node-hid. This coexists with Logi Options+ running (verified): we only send
// short bursts and read the replies the device sends back.
//
// node-hid is a native module. If it can't load (unsupported platform, missing
// prebuild) the whole Logitech source disables itself and the plugin still
// works for Bluetooth and the Mac.

let HID = null;
let hidLoadError = null;
try {
  HID = (await import('node-hid')).default;
} catch (e) {
  hidLoadError = e?.message || String(e);
}

const LOGITECH_VID = 0x046d;
const SW = 0x0a; // our HID++ software id (low nibble of the function byte)
const CACHE_TTL_MS = 20000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cache = null; // { at, devices }
const meta = new Map(); // id -> { name, kind } learned from full scans
let queue = Promise.resolve(); // serialize all receiver access in this process

// Run HID work one-at-a-time — two conversations on the same receiver at once
// corrupt each other's replies.
function serialize(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

function listReceivers() {
  if (!HID) return [];
  const seen = new Set();
  const out = [];
  for (const d of HID.devices()) {
    if (d.vendorId !== LOGITECH_VID || d.usagePage !== 0xff00) continue;
    if (seen.has(d.path)) continue;
    seen.add(d.path);
    out.push({ path: d.path, productId: d.productId });
  }
  return out;
}

// A tiny HID++ request/reply bus over one open receiver handle. Replies are
// matched to the (deviceIndex, featureIndex, softwareId) of the request.
function makeBus(dev) {
  const waiters = [];
  const onData = (data) => {
    const b = [...data];
    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i];
      if (b[1] !== w.idx) continue;
      if (b[2] === 0x8f && (b[4] & 0x0f) === SW) { waiters.splice(i, 1); w.resolve({ error: b[5] }); continue; }
      if (b[2] === w.feat && (b[3] & 0x0f) === SW) { waiters.splice(i, 1); w.resolve({ payload: b.slice(4) }); }
    }
  };
  dev.on('data', onData);
  dev.on('error', () => {});

  const req = (idx, feat, fn, params = [], ms = 300) =>
    new Promise((resolve) => {
      const w = { idx, feat, resolve: (v) => { clearTimeout(t); resolve(v); } };
      const t = setTimeout(() => { const k = waiters.indexOf(w); if (k >= 0) waiters.splice(k, 1); resolve({ timeout: true }); }, ms);
      waiters.push(w);
      const buf = [0x10, idx, feat, (fn << 4) | SW, 0, 0, 0];
      for (let i = 0; i < params.length && i < 3; i++) buf[4 + i] = params[i];
      try { dev.write(buf); } catch { resolve({ writeError: true }); }
    });

  // Wireless devices sleep; the first requests fail with error 0x04 until they
  // wake, so retry through those. A real "unsupported" (any other error) stops.
  const robust = async (idx, feat, fn, params = [], tries = 6) => {
    for (let i = 0; i < tries; i++) {
      const r = await req(idx, feat, fn, params);
      if (r.payload) return r;
      if (r.error && r.error !== 0x04) return r;
      await sleep(130);
    }
    return { timeout: true };
  };

  return { req, robust, dispose: () => dev.removeListener('data', onData) };
}

// 'awake' — device answered; 'empty' — nothing paired here (0x09); 'timeout' —
// present but wouldn't wake in time.
async function wake(bus, idx, tries = 12) {
  for (let i = 0; i < tries; i++) {
    const r = await bus.req(idx, 0x00, 0x01, [0, 0, 0x5a], 220); // root ping
    if (r.payload && r.payload[2] === 0x5a) return 'awake';
    if (r.error === 0x09) return 'empty';
    await sleep(110);
  }
  return 'timeout';
}

async function getFeatureIndex(bus, idx, featureId) {
  const r = await bus.robust(idx, 0x00, 0x00, [(featureId >> 8) & 0xff, featureId & 0xff, 0]);
  return r.payload && r.payload[0] ? r.payload[0] : 0;
}

async function getName(bus, idx) {
  const fi = await getFeatureIndex(bus, idx, 0x0005); // DEVICE_NAME_TYPE
  if (!fi) return '';
  const cnt = await bus.robust(idx, fi, 0x00);
  if (!cnt.payload) return '';
  const len = Math.min(cnt.payload[0], 50);
  let name = '';
  for (let off = 0; off < len; off += 3) {
    const r = await bus.robust(idx, fi, 0x01, [off, 0, 0]);
    if (!r.payload) break;
    for (const c of r.payload.slice(0, Math.min(3, len - off))) {
      if (c >= 32 && c < 127) name += String.fromCharCode(c);
    }
  }
  return name.trim();
}

// 0x1004 UnifiedBattery chargingStatus byte: 0 discharging, 1 charging,
// 2 charged/almost-full, 3 slow charging.
function isCharging(byte) {
  return byte === 1 || byte === 2 || byte === 3;
}

async function readBattery(bus, idx) {
  const uni = await getFeatureIndex(bus, idx, 0x1004);
  if (uni) {
    const r = await bus.robust(idx, uni, 0x01); // get_status
    if (r.payload && r.payload[0] > 0) {
      return { percent: r.payload[0], charging: isCharging(r.payload[2]) };
    }
  }
  const bs = await getFeatureIndex(bus, idx, 0x1000);
  if (bs) {
    const r = await bus.robust(idx, bs, 0x00); // getBatteryLevelStatus
    if (r.payload && r.payload[0] > 0) {
      // byte2: 0 discharging, 1 recharging, 2 almost full, 3 full...
      return { percent: r.payload[0], charging: r.payload[2] >= 1 && r.payload[2] <= 3 };
    }
  }
  return null;
}

function kindFromName(name) {
  const s = (name || '').toLowerCase();
  if (/key|mechanical|craft|k\d{2}|mx keys/.test(s)) return 'keyboard';
  if (/mouse|master|anywhere|pebble|lift|ergo|m\d{3}|marathon|click/.test(s)) return 'mouse';
  return 'generic';
}

function entryFor(productId, idx, name, bat) {
  const id = `logi:${productId.toString(16)}:${idx}`;
  const nm = name || meta.get(id)?.name || 'Logitech device';
  const kind = name ? kindFromName(name) : meta.get(id)?.kind || 'generic';
  if (name) meta.set(id, { name: nm, kind });
  return {
    id,
    source: 'logitech',
    kind,
    name: nm,
    detail: 'Logi Bolt',
    battery: bat.percent,
    parts: { single: bat.percent },
    charging: bat.charging,
    present: true,
  };
}

// Opening a HID device right after closing it fails on macOS (the OS hasn't
// released it yet), so retry the open a few times before giving up.
async function openWithRetry(path, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try { return new HID.HID(path); }
    catch { await sleep(90); }
  }
  return null;
}

// Opens a receiver, runs `body(bus)`, and always closes. A short settle delay
// after close keeps the next open (a different button polling) from racing the
// OS releasing the handle.
async function withReceiver(path, body) {
  const dev = await openWithRetry(path);
  if (!dev) return null;
  const bus = makeBus(dev);
  try { return await body(bus); }
  finally { bus.dispose(); try { dev.close(); } catch {} await sleep(40); }
}

// Wakes and reads one index, retrying through the transient sleep failures.
// Returns a device entry or null. `withName` reads the (slower) device name
// only when we don't already have it cached.
async function readIndex(bus, productId, idx, { attempts = 3, withName = true } = {}) {
  const id = `logi:${productId.toString(16)}:${idx}`;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const state = await wake(bus, idx);
    if (state === 'empty') return null; // nothing paired at this index
    if (state === 'awake') {
      const bat = await readBattery(bus, idx);
      if (bat) {
        const name = withName && !meta.has(id) ? await getName(bus, idx) : '';
        return entryFor(productId, idx, name, bat);
      }
    }
    await sleep(150);
  }
  return null;
}

// Reads every Logitech device on the given receiver.
async function scanReceiver({ path, productId }) {
  return (
    (await withReceiver(path, async (bus) => {
      const out = [];
      for (let idx = 1; idx <= 6; idx++) {
        const entry = await readIndex(bus, productId, idx, { attempts: 3 });
        if (entry) out.push(entry);
      }
      return out;
    })) || []
  );
}

// Reads a single device by (receiver pid, index) — the hot path the button
// polls every 30s.
async function readOne(productId, idx) {
  const rec = listReceivers().find((r) => r.productId === productId);
  if (!rec) return null;
  return withReceiver(rec.path, (bus) => readIndex(bus, productId, idx, { attempts: 4 }));
}

export function logitechAvailable() {
  return { ok: !!HID, error: hidLoadError };
}

export async function listLogitech({ force = false } = {}) {
  if (!HID) return [];
  if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.devices;

  return serialize(async () => {
    if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.devices;
    const devices = [];
    for (const rec of listReceivers()) {
      try {
        devices.push(...(await scanReceiver(rec)));
      } catch {
        // one bad receiver shouldn't sink the rest
      }
    }
    cache = { at: Date.now(), devices };
    return devices;
  });
}

export async function getLogitechState(deviceId) {
  if (!HID) return { present: false, battery: null, device: null };
  const m = /^logi:([0-9a-f]+):(\d)$/.exec(deviceId);
  if (!m) return { present: false, battery: null, device: null };
  const productId = parseInt(m[1], 16);
  const idx = parseInt(m[2], 10);

  const device = await serialize(() => readOne(productId, idx));
  if (!device) return { present: false, battery: null, device: null };
  return { present: true, battery: device.battery, device };
}
