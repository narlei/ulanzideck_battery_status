let settings = {};
let loaded = false;
let devices = [];
// The last deviceId this PI itself sent via setSettings — lets us recognize the
// deck echoing our own save back through didReceiveSettings and skip
// re-populating from it (an echo mid-edit would otherwise clobber the select).
let lastSent = null;

const deviceEl = document.getElementById('deviceId');
const labelEl = document.getElementById('customLabel');
const refreshBtn = document.getElementById('refreshBtn');

// Grouped by peripheral kind, in the order they appear in the picker.
const GROUPS = [
  ['mac', 'This Mac'],
  ['headphones', 'Headphones & Earbuds'],
  ['mouse', 'Mice & Trackpads'],
  ['keyboard', 'Keyboards'],
  ['gamepad', 'Controllers'],
  ['generic', 'Other'],
];

function optionLabel(d) {
  const parts = [];
  if (typeof d.battery === 'number') parts.push(`${d.battery}%`);
  if (d.detail && d.detail !== 'Earbuds') parts.push(d.detail);
  if (d.present === false) parts.push('not connected');
  return parts.length ? `${d.name} — ${parts.join(' · ')}` : d.name;
}

function renderOptions() {
  const current = settings.deviceId || '';
  deviceEl.innerHTML = '';

  if (!devices.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No devices with a battery found';
    deviceEl.appendChild(opt);
    return;
  }

  // If the saved selection isn't in the list at all (e.g. a device that is
  // currently off) keep it visible and selected, otherwise the picker would
  // silently switch the button to a different device.
  const known = devices.some((d) => d.id === current);
  if (current && !known) {
    const opt = document.createElement('option');
    opt.value = current;
    opt.textContent = `${settings.deviceName || current} (unavailable)`;
    deviceEl.appendChild(opt);
  }

  for (const [key, title] of GROUPS) {
    const inGroup = devices.filter((d) => d.kind === key);
    if (!inGroup.length) continue;
    const group = document.createElement('optgroup');
    group.label = title;
    for (const d of inGroup) {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = optionLabel(d);
      group.appendChild(opt);
    }
    deviceEl.appendChild(group);
  }

  deviceEl.value = current || '';
}

function requestDevices() {
  deviceEl.innerHTML = '<option value="">Loading devices…</option>';
  $UD.sendToPlugin({ type: 'listDevices' });
}

function save() {
  if (!loaded) return;
  const id = deviceEl.value;
  const device = devices.find((d) => d.id === id);
  settings = {
    ...settings,
    deviceId: id,
    deviceName: device ? device.name : settings.deviceName || '',
    customLabel: labelEl.value.trim(),
  };
  lastSent = settings.deviceId;
  $UD.setSettings(settings);
}

$UD.connect();

$UD.onConnected(() => {
  $UD.getSettings();
  requestDevices();
  // Fallback: if the deck never answers (brand-new button with no saved
  // settings), unblock saving so a user pick still persists.
  setTimeout(() => { loaded = true; }, 600);
  document.querySelector('.udpi-wrapper').classList.remove('hidden');
});

$UD.onDidReceiveSettings((msg) => {
  const p = msg && (msg.param || msg.settings);
  if (p && 'deviceId' in p) {
    const isSelfEcho = loaded && lastSent !== null && (p.deviceId || '') === lastSent;
    settings = p;
    loaded = true;
    if (!isSelfEcho) {
      labelEl.value = p.customLabel || '';
      renderOptions();
    }
  } else {
    loaded = true;
  }
});

$UD.onSendToPropertyInspector((msg) => {
  const payload = msg && msg.payload;
  if (!payload || payload.type !== 'devices') return;
  devices = Array.isArray(payload.devices) ? payload.devices : [];
  renderOptions();
});

deviceEl.addEventListener('change', save);
labelEl.addEventListener('change', save);
labelEl.addEventListener('blur', save);
refreshBtn.addEventListener('click', requestDevices);
