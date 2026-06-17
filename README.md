# Vigil Dashboard

A real-time patient vitals monitoring dashboard built with Next.js 15 / React 19. It displays live physiological data for multiple patients, supports automated alerting, and can ingest live sensor data from an Adafruit Feather nRF52840 Sense over Bluetooth Low Energy (Web Bluetooth API).

---

## What It Does

Vigil is a clinical-style monitoring dashboard with two data modes:

1. **Mock patients** — five simulated patients with realistic, noisy vital signs updated every second by an in-browser ticker.
2. **BLE patient ("Feather Headband")** — a sixth patient slot that receives live sensor streams from the hardware device over BLE UART.

The UI shows vitals per-patient: pulse waveform, heart rate trend, respiratory rate, temperature, and (for BLE) raw IMU / motion data. Alerts escalate automatically (normal → warning → critical) based on threshold rules, and nurses can acknowledge active alerts.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router), React 19 |
| Language | TypeScript 5 |
| Styling | Tailwind CSS v4 |
| Animation | Framer Motion 12 |
| Charts | Recharts 2 |
| Icons | Lucide React |
| BLE | Web Bluetooth API (Chrome / Edge only) |
| Hardware firmware | Arduino C++ (Adafruit nRF52 BSP) |

---

## Project Structure

```
vigil-dashboard/
├── app/
│   ├── layout.tsx              Root layout — wraps everything in VitalsProvider
│   ├── page.tsx                Landing page (redirects to /dashboard)
│   ├── globals.css             Global CSS / Tailwind base
│   └── dashboard/
│       └── page.tsx            Main dashboard — ALL UI lives here (~1 000 lines)
│
├── stores/
│   └── vitals-store.tsx        Global state via React Context + useReducer
│
├── lib/
│   ├── ble-client.ts           Web Bluetooth singleton (connect / parse / emit)
│   └── animated-number.tsx     Framer Motion number counter component
│
├── components/
│   ├── ui/
│   │   ├── vital-card.tsx      Wrapper card used by every vital widget
│   │   ├── ble-connect.tsx     BLE connect/disconnect button with status UI
│   │   ├── background-paths.tsx  Decorative animated SVG background
│   │   └── shader-background.tsx Canvas-based animated gradient background
│   └── vitals/
│       ├── pulse-waveform.tsx  Dual-channel ECG canvas (rAF, Catmull-Rom spline)
│       ├── heart-rate-trend.tsx  Recharts line chart of recent BPM history
│       ├── respiratory-rate.tsx  Animated RR gauge
│       ├── temperature-gauge.tsx Thermometer-style temperature display
│       └── motion-card.tsx     IMU visualiser — accel history + gyro sphere (BLE only)
│
└── firmware/
    └── vigil_feather/
        └── vigil_feather.ino   Arduino sketch for Adafruit Feather nRF52840 Sense
```

---

## State Management (`stores/vitals-store.tsx`)

The entire app state lives in a single React context (`VitalsProvider`) backed by `useReducer`. Key types:

- **`Patient`** — id, name, bed, demographics, `vitalsBuffer` (last 120 readings), `alertHistory`, `alertState`, `deviceType` (`"mock"` | `"ble"`)
- **`VitalReading`** — timestamp, `pulse` (bpm + raw ch1/ch2 arrays), `respiratory.rate`, `temperature.celsius`
- **`AlertState`** — `"normal"` | `"warning"` | `"critical"` | `"acknowledged"`

### Alert thresholds (`computeAlert`)

| Vital | Warning | Critical |
|---|---|---|
| Heart rate | <60 or >100 BPM | <50 or >120 BPM |
| Respiratory rate | <12 or >20 /min | <10 or >25 /min |
| Temperature | <36.1 or >37.3 °C | <35.5 or >38.5 °C |

### Mock data ticker

A `setInterval` running at 1 Hz generates a new `VitalReading` for each mock patient. Values do a mean-reverting random walk toward each patient's "base" vitals, so the numbers drift naturally without diverging.

### Actions

| Action | Effect |
|---|---|
| `VITAL_UPDATE` | Appends reading to a patient's buffer, recomputes alert state, appends to alert history on escalation |
| `BLE_READING` | Same as above but targets the `"feather-ble"` patient |
| `SELECT_PATIENT` | Changes the main view to a different patient |
| `ACKNOWLEDGE` | Sets a patient's alert state to `"acknowledged"` (suppresses further escalation) |
| `SET_TIME_RANGE` | Changes the analytics time window (30m / 2h / 8h / 24h) |
| `TOGGLE_SIDEBAR` | Collapses / expands the patient list sidebar |

---

## Dashboard UI (`app/dashboard/page.tsx`)

Four tabs across the top nav:

### Vitals tab (default)
- **Sidebar** — scrollable patient list with colored status dots (pinging animation for critical). Click to select.
- **Main panel** — grid of vital cards for the selected patient:
  - `PulseWaveform` — canvas-rendered dual-channel ECG with Catmull-Rom smoothing and glow effect, running at 200 samples/sec visually
  - `HeartRateTrend` — Recharts line chart of the last N readings (respects time range selector)
  - `RespiratoryRate` — animated gauge
  - `TemperatureGauge` — thermometer visual
  - `MotionCard` — shown only for the BLE patient; displays accelerometer rolling chart, gyro orientation sphere, raw axis values

### Patients tab
- Grid of patient cards with demographic info, current vitals snapshot, alert history timeline

### Analytics tab
- Multi-patient overlay chart comparing BPM across all patients over the selected time range

### Alerts tab
- Unified alert log across all patients, newest first, with severity badges and acknowledge actions

---

## BLE Integration (`lib/ble-client.ts`)

The `BLEClient` singleton wraps the Web Bluetooth API:

- Scans for a device named `"VIGIL-Feather"` advertising the Nordic UART Service (NUS) UUID `6e400001-...`
- Subscribes to the TX characteristic (`6e400003-...`) for device→browser notifications
- Receives newline-delimited JSON packets at 10 Hz and parses them into `FeatherReading` objects
- Emits parsed readings to all `onData` subscribers
- Status lifecycle: `idle` → `connecting` → `connected` / `error` / `disconnected`

**Browser compatibility:** Chrome and Edge (desktop) only. Safari and Firefox do not implement Web Bluetooth.

### BLE JSON packet format (from firmware)
```json
{
  "t": 36.8,    "h": 52.1,    "p": 1013.2,  "alt": 12.3,
  "ax": 0.12,   "ay": -0.03,  "az": 9.81,
  "gx": 0.001,  "gy": 0.002,  "gz": 0.000,
  "mx": 23.1,   "my": -8.4,   "mz": 41.2,
  "prox": 18,   "light": 320, "rr": 15.2,   "act": 0.14
}
```

The dashboard maps these fields into a `VitalReading` for the `"feather-ble"` patient:
- `t` → temperature (°C)
- `rr` → respiratory rate (breaths/min, firmware-derived via zero-crossing on Z-axis accel)
- `act` → activity level (m/s², exponentially smoothed accel magnitude minus gravity)
- All IMU axes are displayed raw in the `MotionCard`

There is **no heart rate (BPM) from the hardware** — the Feather does not include a PPG sensor, so the BLE patient's BPM display uses the last mock value unless extended.

---

## Hardware Firmware (`firmware/vigil_feather/vigil_feather.ino`)

Target board: **Adafruit Feather nRF52840 Sense**

### Sensors read

| Sensor | Data |
|---|---|
| SHT31-D | Temperature (°C), Humidity (%) |
| BMP280 | Barometric pressure (hPa), Altitude (m) |
| LSM6DS33 | 3-axis accelerometer (m/s²), 3-axis gyroscope (rad/s) |
| LIS3MDL | 3-axis magnetometer (µT) |
| APDS9960 | Proximity (0–255), Ambient light (raw clear channel) |

### Respiratory rate algorithm

Z-axis acceleration is high-pass filtered (subtract ~1g gravity), stored in a 300-sample rolling buffer (30 s at 10 Hz). Every 10 seconds, zero-crossings are counted; each breath cycle produces 2 crossings, so `RR = (crossings / 2) × (60 / 30)`. The result is clamped to 8–35 /min and exponentially smoothed (α = 0.3).

### NeoPixel status LED

| Color | Meaning |
|---|---|
| Purple | Booting |
| Blue | Advertising (not connected) |
| Green | BLE connected |
| Flashing green | Connected + transmitting |

---

## Running Locally

```bash
node --version   # requires Node 20+ (see .nvmrc)
npm install
npm run dev      # http://localhost:3000
```

Open in Chrome or Edge. Navigate to `/dashboard`. To use the BLE device, click **Connect Feather** in the top nav and select `VIGIL-Feather` from the browser's device picker.

---

## Key Design Decisions

- **No backend / no database** — all state is in-memory in the browser. Refreshing loses history. Intended as a real-time monitoring display, not a records system.
- **Mock patients always run** — the 1 Hz ticker runs regardless of BLE state so the dashboard is always visually active for demo/development.
- **BLE patient is separate** — `deviceType: "ble"` on the Feather patient tells the mock ticker to skip it so live data isn't overwritten.
- **Singleton BLE client** — `bleClient` is a module-level singleton exported from `lib/ble-client.ts` so any component can subscribe without prop drilling.
- **Context + useReducer over Zustand/Redux** — keeps the dependency count low and makes the data flow explicit for a relatively small store.
