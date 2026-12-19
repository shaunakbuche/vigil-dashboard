# Vigil Dashboard

[![build](https://github.com/shaunakbuche/vigil-dashboard/actions/workflows/build.yml/badge.svg)](https://github.com/shaunakbuche/vigil-dashboard/actions/workflows/build.yml)

Live vital-sign dashboard for the Vigil monitoring headband. A Feather nRF52840 Sense streams sensor data over Bluetooth Low Energy, and this web app shows it in real time in the browser, with no install and no backend.

This is the bench and demo dashboard for Vigil Systems. It is a development tool, not a medical device, and nothing here is cleared for clinical use.

![Vigil dashboard showing pulse waveform, heart rate trend, respiratory rate and temperature for a demo patient](docs/dashboard.png)

<sub>The dashboard with its built-in demo patients (simulated data). A connected Feather board appears as its own "BLE Device" entry with live readings.</sub>

**Live demo:** https://vigil-dashboard-six.vercel.app (connect a board from Chrome or Edge)

## How it works

```
Feather nRF52840 Sense ──BLE (Nordic UART, JSON @ 10 Hz)──▶ Web Bluetooth ──▶ React store ──▶ charts
```

- **Firmware** (`firmware/vigil_feather/`): Arduino sketch that reads the board's sensors (SHT31 temperature and humidity, BMP280 pressure, LSM6DS33 motion, LIS3MDL magnetometer, APDS9960 proximity and light), derives respiratory rate and activity from motion, and sends newline-terminated JSON over the Nordic UART Service. It re-initialises the SHT31 automatically if a read returns NaN.
- **BLE client** (`lib/ble-client.ts`): connects with the Web Bluetooth API, reassembles the newline-delimited packets, parses each reading and reports connection status.
- **Store** (`stores/vitals-store.tsx`): keeps a rolling window of readings for the charts.
- **UI** (`app/`, `components/`): Next.js + Tailwind + Recharts dashboard with animated vitals cards.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Use Chrome or Edge on desktop or Android. Safari and Firefox do not support Web Bluetooth.

To flash the board, open `firmware/vigil_feather/vigil_feather.ino` in the Arduino IDE, install the libraries listed at the top of the sketch, select **Adafruit Feather nRF52840 Sense**, and upload.

## Stack

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Recharts · Web Bluetooth · Arduino (nRF52840)

## Status

Working prototype used for bench testing and demos. Related hardware: [VIGIL_Headband_v1.0](https://github.com/shaunakbuche/vigil-headband).

## Team

Built by the Vigil Systems founding team. I'm a co-founder and CEO.
