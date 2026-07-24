import UlanziApi from './plugin-common-node/index.js';
import { listDevices, getDeviceState } from './battery-scanner.js';
import { renderBattery, renderLoading, renderNoSelection, renderError } from './renderer.js';

const PLUGIN_UUID = 'com.narlei.batterystatus.plugin';
const POLL_INTERVAL_MS = 30000;

const $UD = new UlanziApi();
const INSTANCES = new Map();

function log(...args) {
  console.log('[battery-status]', ...args);
}

function deviceIdFor(inst) {
  return inst.settings?.deviceId || '';
}

function displayName(inst) {
  const custom = (inst.settings?.customLabel || '').trim();
  return custom || inst.settings?.deviceName || inst.lastResult?.device?.name || 'Battery';
}

// The small line under the percentage: charge state for the Mac, the earbud
// split for AirPods, otherwise left to the renderer's default.
function subtitleFor(device) {
  if (!device) return undefined;
  if (device.source === 'mac') return device.detail;
  const p = device.parts || {};
  if (p.left != null || p.right != null) {
    const bits = [];
    if (p.left != null) bits.push(`L${p.left}`);
    if (p.right != null) bits.push(`R${p.right}`);
    if (p.case != null) bits.push(`C${p.case}`);
    return bits.join(' · ');
  }
  return undefined;
}

function renderForInstance(inst) {
  const { context, lastResult } = inst;

  if (!deviceIdFor(inst)) {
    $UD.setBaseDataIcon(context, renderNoSelection());
    return;
  }
  if (!lastResult) {
    $UD.setBaseDataIcon(context, renderLoading({ name: displayName(inst) }));
    return;
  }
  if (!lastResult.ok) {
    $UD.setBaseDataIcon(context, renderError({ name: displayName(inst), msg: lastResult.message }));
    return;
  }

  const device = lastResult.device;
  $UD.setBaseDataIcon(
    context,
    renderBattery({
      name: displayName(inst),
      battery: lastResult.battery,
      present: lastResult.present,
      charging: !!device?.charging,
      subtitle: subtitleFor(device),
    })
  );
}

async function refresh(inst, { force = false } = {}) {
  const deviceId = deviceIdFor(inst);
  if (!deviceId) {
    inst.lastResult = null;
    renderForInstance(inst);
    return;
  }
  if (inst.inflight) return;
  inst.inflight = true;
  try {
    const { present, battery, device } = await getDeviceState(deviceId, { force });
    inst.lastResult = { ok: true, present, battery, device };
    // Keep the saved name in sync in case the device was renamed while paired.
    if (device && inst.settings && device.name !== inst.settings.deviceName) {
      inst.settings = { ...inst.settings, deviceName: device.name };
    }
  } catch (e) {
    log('refresh failed', e?.message);
    inst.lastResult = { ok: false, message: e?.message || 'unknown error' };
  } finally {
    inst.inflight = false;
    renderForInstance(inst);
  }
}

function startPolling(inst) {
  stopPolling(inst);
  // Spread the first tick of each button so a deck full of these doesn't fire
  // every scan on the same millisecond.
  const jitter = Math.floor(Math.random() * 1500);
  inst.startTimer = setTimeout(() => {
    refresh(inst);
    inst.timer = setInterval(() => refresh(inst), POLL_INTERVAL_MS);
  }, jitter);
}

function stopPolling(inst) {
  if (inst.startTimer) { clearTimeout(inst.startTimer); inst.startTimer = null; }
  if (inst.timer) { clearInterval(inst.timer); inst.timer = null; }
}

function ensureInstance(context, settings) {
  let inst = INSTANCES.get(context);
  if (!inst) {
    inst = {
      context,
      settings: settings || {},
      lastResult: null,
      inflight: false,
      timer: null,
      startTimer: null,
      active: true,
    };
    INSTANCES.set(context, inst);
    renderForInstance(inst);
    startPolling(inst);
    return inst;
  }

  if (settings && Object.keys(settings).length) {
    const prevId = deviceIdFor(inst);
    const prevLabel = inst.settings?.customLabel || '';
    inst.settings = settings;
    if (prevId !== (settings.deviceId || '')) {
      inst.lastResult = null;
      renderForInstance(inst);
      refresh(inst);
    } else if (prevLabel !== (settings.customLabel || '')) {
      renderForInstance(inst);
    }
  }
  return inst;
}

$UD.connect(PLUGIN_UUID);

$UD.onConnected(() => log('connected'));

$UD.onAdd((msg) => {
  log('add', msg.context);
  ensureInstance(msg.context, msg.param || {});
});

$UD.onParamFromApp((msg) => {
  renderForInstance(ensureInstance(msg.context, msg.param || {}));
});

$UD.onParamFromPlugin((msg) => {
  renderForInstance(ensureInstance(msg.context, msg.param || {}));
});

// The Property Inspector's setSettings() call is delivered here — without this
// listener, picking a different device in the PI never reaches the running
// instance on this side.
$UD.onDidReceiveSettings((msg) => {
  const settings = msg.settings || msg.param || {};
  log('didReceiveSettings', msg.context, settings.deviceId);
  ensureInstance(msg.context, settings);
});

$UD.onRun((msg) => {
  const inst = INSTANCES.get(msg.context);
  if (!inst) {
    ensureInstance(msg.context, msg.param || {});
    return;
  }
  log('click -> force refresh', msg.context);
  refresh(inst, { force: true });
});

$UD.onSetActive((msg) => {
  const inst = INSTANCES.get(msg.context);
  if (!inst) return;
  inst.active = !!msg.active;
  if (inst.active) {
    renderForInstance(inst);
    if (!inst.timer && !inst.startTimer) startPolling(inst);
  } else {
    stopPolling(inst);
  }
});

$UD.onClear((msg) => {
  for (const item of msg.param || []) {
    const inst = INSTANCES.get(item.context);
    if (inst) {
      stopPolling(inst);
      INSTANCES.delete(item.context);
      log('clear', item.context);
    }
  }
});

// The Property Inspector is a webview and cannot run system_profiler itself, so
// it asks the Node side (here) to enumerate devices on its behalf.
$UD.onSendToPlugin(async (msg) => {
  const payload = msg.payload || {};
  if (payload.type !== 'listDevices') return;
  try {
    const devices = await listDevices({ force: true });
    $UD.sendToPropertyInspector({ type: 'devices', devices }, msg.context);
  } catch (e) {
    log('listDevices failed', e?.message);
    $UD.sendToPropertyInspector(
      { type: 'devices', devices: [], error: e?.message || 'unknown error' },
      msg.context
    );
  }
});

$UD.onError((err) => log('socket error', err));
$UD.onClose(() => log('socket closed'));
