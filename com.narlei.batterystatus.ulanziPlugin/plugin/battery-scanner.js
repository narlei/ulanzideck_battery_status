import { execFile } from 'child_process';
import { listLogitech, getLogitechState } from './logitech-scanner.js';

const EXEC_OPTS = { timeout: 8000, maxBuffer: 8 * 1024 * 1024 };

// Every button polls on its own timer, but they nearly always query the same
// source on the same tick. A short cache collapses N buttons into a single
// system_profiler / pmset / ioreg call per source.
const CACHE_TTL_MS = 2500;
const cache = new Map(); // key -> { at, promise }

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, EXEC_OPTS, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });
}

function cached(key, producer, { force = false } = {}) {
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.promise;

  const promise = producer().catch((e) => {
    // Drop the failed entry so the next poll retries instead of serving the
    // rejection for the whole TTL window.
    if (cache.get(key)?.promise === promise) cache.delete(key);
    throw e;
  });
  cache.set(key, { at: Date.now(), promise });
  return promise;
}

function clean(s) {
  return typeof s === 'string' ? s.trim() : '';
}

// "83%" / "83 %" / "0x53" fallbacks -> 83 (clamped to 0..100), or null.
function pct(value) {
  if (value == null) return null;
  const m = String(value).match(/(\d{1,3})/);
  if (!m) return null;
  return Math.max(0, Math.min(100, parseInt(m[1], 10)));
}

// The lowest cell is what actually strands the device, so that is the number a
// single button should headline. Earbuds report left/right/case separately.
function headline(parts) {
  const buds = [parts.left, parts.right].filter((n) => n != null);
  if (buds.length) return Math.min(...buds);
  const any = [parts.main, parts.single, parts.case].find((n) => n != null);
  return any == null ? null : any;
}

// --- bluetooth -------------------------------------------------------------

function btKind(minor, major) {
  const s = `${minor || ''} ${major || ''}`.toLowerCase();
  if (/airpod|headphone|headset|earbud|earphone|handsfree|audio|speaker/.test(s)) return 'headphones';
  if (/mouse|trackpad|pointing/.test(s)) return 'mouse';
  if (/keyboard|keypad/.test(s)) return 'keyboard';
  if (/gamepad|joystick|game/.test(s)) return 'gamepad';
  return 'generic';
}

function readBtBattery(info) {
  const parts = {
    single: pct(info?.device_batteryLevel),
    main: pct(info?.device_batteryLevelMain),
    left: pct(info?.device_batteryLevelLeft),
    right: pct(info?.device_batteryLevelRight),
    case: pct(info?.device_batteryLevelCase),
  };
  return { parts, battery: headline(parts) };
}

async function listBluetooth(opts) {
  const groups = await cached(
    'bt',
    () => run('system_profiler', ['-json', 'SPBluetoothDataType']).then((o) => JSON.parse(o || '{}').SPBluetoothDataType || []),
    opts
  );

  const out = [];
  const seen = new Set();

  for (const group of groups) {
    // A connected device reports a live level; a paired-but-away device (AirPods
    // resting in their case) keeps the last level macOS saw. Both are worth
    // showing — `present` records which bucket it came from.
    for (const [bucket, present] of [['device_connected', true], ['device_not_connected', false]]) {
      for (const entry of group?.[bucket] || []) {
        for (const [name, info] of Object.entries(entry || {})) {
          const address = clean(info?.device_address);
          const id = `bt:${address || name}`;
          if (seen.has(id)) continue;

          const { parts, battery } = readBtBattery(info);
          // A device that reports no battery at all (a plain BT dongle, or a
          // sleeping mouse) has nothing to show on a battery button.
          if (battery == null) continue;
          seen.add(id);

          const minor = clean(info?.device_minorType);
          const isBuds = parts.left != null || parts.right != null;
          out.push({
            id,
            source: 'bluetooth',
            kind: btKind(minor, info?.device_majorType),
            name: clean(name) || address,
            detail: isBuds ? 'Earbuds' : minor || 'Bluetooth',
            battery,
            parts,
            present,
          });
        }
      }
    }
  }
  return out;
}

// --- mac internal battery --------------------------------------------------

async function listMac(opts) {
  const out = await cached('mac', () => run('pmset', ['-g', 'batt']), opts);

  // Desktops answer with just "Now drawing from 'AC Power'" and no battery line.
  if (!/InternalBattery/.test(out)) return [];
  const level = pct((out.match(/(\d{1,3})%/) || [])[1]);
  if (level == null) return [];

  const status = clean((out.match(/\d{1,3}%;\s*([^;]+)/) || [])[1]).toLowerCase();
  const charging = /charg|ac attached|finishing/.test(status) && !/discharg/.test(status);

  return [
    {
      id: 'mac:internal',
      source: 'mac',
      kind: 'mac',
      name: 'This Mac',
      detail: charging ? 'Charging' : 'On battery',
      battery: level,
      parts: { single: level },
      charging,
      present: true,
    },
  ];
}

// --- magic mouse / keyboard / trackpad (ioreg fallback) --------------------
// Apple wireless peripherals sometimes report battery only through the HID
// service and not through SPBluetoothDataType. Best-effort: a parse failure
// just yields no extra entries.

async function listHid(opts) {
  let out;
  try {
    out = await cached('hid', () => run('ioreg', ['-r', '-l', '-c', 'AppleDeviceManagementHIDEventService']), opts);
  } catch {
    return [];
  }

  const result = [];
  const seen = new Set();
  // Each device is a node in the registry tree; split on the node marker so a
  // BatteryPercent is matched to the Product name of its own block.
  for (const block of out.split(/\+-o /).slice(1)) {
    const bp = block.match(/"BatteryPercent"\s*=\s*(\d{1,3})/);
    if (!bp) continue;
    const level = pct(bp[1]);
    if (level == null) continue;

    const name = clean((block.match(/"Product"\s*=\s*"([^"]+)"/) || [])[1]) || 'Bluetooth device';
    const id = `hid:${name}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const lower = name.toLowerCase();
    const kind = /mouse|trackpad/.test(lower) ? 'mouse' : /keyboard/.test(lower) ? 'keyboard' : 'generic';
    result.push({
      id,
      source: 'hid',
      kind,
      name,
      detail: 'Apple',
      battery: level,
      parts: { single: level },
      present: true,
    });
  }
  return result;
}

const LISTERS = {
  bluetooth: listBluetooth,
  mac: listMac,
  hid: listHid,
};

export function sourceOf(deviceId) {
  const prefix = String(deviceId || '').split(':')[0];
  if (prefix === 'bt') return 'bluetooth';
  if (prefix === 'mac') return 'mac';
  if (prefix === 'hid') return 'hid';
  if (prefix === 'logi') return 'logitech';
  return null;
}

// Lists every peripheral (and the Mac) that currently reports a battery level.
// A failing source is skipped rather than failing the whole list, so a Mac with
// no Bluetooth radio can still show its own battery.
export async function listDevices(opts = {}) {
  const [bt, mac, hid, logitech] = await Promise.all([
    listBluetooth(opts).catch(() => []),
    listMac(opts).catch(() => []),
    listHid(opts).catch(() => []),
    listLogitech(opts).catch(() => []),
  ]);

  // Magic devices can surface in both Bluetooth and HID; keep the Bluetooth
  // entry (richer detail) and only add HID devices not already seen by name.
  const names = new Set(bt.map((d) => d.name.toLowerCase()));
  const extraHid = hid.filter((d) => !names.has(d.name.toLowerCase()));
  return [...mac, ...bt, ...logitech, ...extraHid];
}

/**
 * Resolves the current battery state of one device. Only its own source is
 * scanned, so a button watching the Mac never pays for a Bluetooth query.
 *
 * @returns {Promise<{present: boolean, battery: number|null, device: object|null}>}
 */
export async function getDeviceState(deviceId, opts = {}) {
  const source = sourceOf(deviceId);
  if (!source) return { present: false, battery: null, device: null };

  // Logitech reads one device directly (no full receiver scan) — faster and
  // more reliable for the button's poll than filtering a full list.
  if (source === 'logitech') return getLogitechState(deviceId);

  const devices = await LISTERS[source](opts);
  const match = devices.find((d) => d.id === deviceId);
  if (!match) return { present: false, battery: null, device: null };
  return { present: match.present !== false, battery: match.battery, device: match };
}
