# Battery Status - Ulanzi Deck Plugin

**How much is left? Answer it with a glance, not a menu.**

A live battery gauge for any peripheral on your Mac — AirPods, wireless headphones, mouse, keyboard, Apple Magic accessories, Logitech devices on a Logi Bolt receiver — and the Mac itself, on one physical key.

![Battery Status on an Ulanzi Deck](resources/cover.png)

[![Ulanzi Community Store](https://raw.githubusercontent.com/narlei/ulanzicommunitystore/main/docs/badges/ulanzi-community-store-shield.svg)](https://ulanzicommunitystore.narlei.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS-lightgrey.svg)]()
[![No network](https://img.shields.io/badge/network-none-3ecf6b.svg)]()
[![Zero config](https://img.shields.io/badge/setup-zero%20config-4772FA.svg)]()

---

## Why this exists

You reach for the headphones and they're dead. The mouse quits mid-task. You never saw it coming because the battery lives three menus deep — if the device even surfaces it at all.

Battery Status puts the answer on a key: **a gauge that goes green → amber → red as the charge drops.** One button per device, so your whole desk is visible at once before you sit down.

---

## What it shows

- **Bluetooth headphones & earbuds** — AirPods and the like. For earbuds the lower of left/right is shown (the one that strands you first), with the full `L · R · C` split underneath.
- **Wireless mice & keyboards** — anything that reports a battery over Bluetooth.
- **Apple Magic accessories** — Magic Mouse, Keyboard and Trackpad.
- **Logitech on a Logi Bolt / Unifying receiver** — MX Master, MX Keys, MX Mechanical and friends. These use Logitech's own wireless protocol and never appear in macOS, so the plugin talks to the receiver directly. It works with Logi Options+ running.
- **Your Mac** — the built-in battery, with a bolt badge while charging.

A paired device that has stepped away (AirPods resting in the case) keeps its last known level and is marked *not connected*. Devices with no battery to report are simply left out of the picker.

---

## Install

**From the Ulanzi Community Store (recommended)**

Open the [Ulanzi Community Store](https://ulanzicommunitystore.narlei.com), search for **Battery Status**, and install. Ulanzi Studio picks it up automatically.

**Manual**

Download the latest `com.narlei.batterystatus.ulanziPlugin.zip` from [Releases](https://github.com/narlei/ulanzideck_battery_status/releases), unzip it into your Ulanzi plugins folder, and restart Ulanzi Studio:

```
~/Library/Application Support/Ulanzi/UlanziDeck/Plugins/
```

> **Requirements:** macOS 10.15+ · [Ulanzi Studio](https://www.ulanzi.com/pages/download) 3.0.11+. UlanziDeck ships its own Node, so there's nothing else to install.

---

## Usage

1. Drag **Battery Status** onto a key.
2. Open the Property Inspector and pick the device that key should watch.
3. Optionally rename the button. Leave the name empty to use the device's own name.

The gauge updates every 30 seconds and the instant you press the key.

---

## How it works

Everything is read locally on your Mac — `system_profiler` for Bluetooth battery levels, `pmset` for the Mac's own battery, `ioreg` for Apple Magic accessories, and the HID++ 2.0 protocol (via `node-hid`) to ask a Logi Bolt / Unifying receiver for its devices' battery. No accounts, no network, no telemetry.

---

## Development

```bash
make install   # symlink into Ulanzi Studio and restart it
make package   # build the distributable .zip
```

## License

MIT — see [LICENSE](LICENSE).
