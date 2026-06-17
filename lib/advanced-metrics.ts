import type { VitalReading } from "@/stores/vitals-store";

// ─── HRV ─────────────────────────────────────────────────────────────────────
// Treats inter-beat interval as 60 000 / bpm (ms). Uses last 30 s of readings.

export interface HRVMetrics {
  sdnn:    number;  // ms — overall variability
  rmssd:   number;  // ms — parasympathetic tone
  samples: number;
}

export function computeHRV(buffer: VitalReading[]): HRVMetrics {
  const recent = buffer.slice(-30);
  if (recent.length < 5) return { sdnn: 0, rmssd: 0, samples: 0 };

  const ibis = recent.map(r => 60_000 / r.pulse.bpm);
  const mean = ibis.reduce((a, b) => a + b, 0) / ibis.length;
  const sdnn = Math.sqrt(ibis.reduce((a, b) => a + (b - mean) ** 2, 0) / ibis.length);

  let sumSq = 0;
  for (let i = 1; i < ibis.length; i++) sumSq += (ibis[i] - ibis[i - 1]) ** 2;
  const rmssd = Math.sqrt(sumSq / (ibis.length - 1));

  return { sdnn: Math.round(sdnn), rmssd: Math.round(rmssd), samples: ibis.length };
}

// ─── NEWS2 ────────────────────────────────────────────────────────────────────
// NHS National Early Warning Score 2. Returns 0–20.

export interface NEWS2Result {
  score:     number;
  level:     "low" | "medium" | "high" | "critical";
  breakdown: { vital: string; score: number; value: number; unit: string }[];
}

export function computeNEWS2(bpm: number, rr: number, temp: number): NEWS2Result {
  const b: NEWS2Result["breakdown"] = [];
  let total = 0;

  // Heart rate
  let hr = 0;
  if (bpm <= 40 || bpm >= 131) hr = 3;
  else if (bpm <= 50 || bpm >= 111) hr = 2;
  else if (bpm >= 91) hr = 1;
  b.push({ vital: "Heart Rate",  score: hr,   value: Math.round(bpm),          unit: "BPM"  });
  total += hr;

  // Respiratory rate
  let rrs = 0;
  if (rr <= 8 || rr >= 25) rrs = 3;
  else if (rr >= 21) rrs = 2;
  else if (rr <= 11) rrs = 1;
  b.push({ vital: "Resp Rate",   score: rrs,  value: Math.round(rr),           unit: "/min" });
  total += rrs;

  // Temperature
  let ts = 0;
  if (temp <= 35.0) ts = 3;
  else if (temp <= 36.0) ts = 1;
  else if (temp >= 39.1) ts = 2;
  else if (temp >= 38.1) ts = 1;
  b.push({ vital: "Temperature", score: ts,   value: parseFloat(temp.toFixed(1)), unit: "°C" });
  total += ts;

  let level: NEWS2Result["level"] = "low";
  if (total >= 7) level = "critical";
  else if (total >= 5) level = "high";
  else if (total >= 3) level = "medium";

  return { score: total, level, breakdown: b };
}

// ─── Trend detection ─────────────────────────────────────────────────────────
// Linear-regression slope over last 10 readings (10 s at 1 Hz).

export interface TrendResult {
  hrSlope:      number;
  rrSlope:      number;
  hrDirection:  "rising" | "stable" | "falling";
  rrDirection:  "rising" | "stable" | "falling";
}

function linSlope(vals: number[]): number {
  if (vals.length < 3) return 0;
  const n = vals.length;
  const meanX = (n - 1) / 2;
  const meanY = vals.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanX) * (vals[i] - meanY);
    den += (i - meanX) ** 2;
  }
  return den === 0 ? 0 : num / den;
}

function dir(s: number, thresh: number): "rising" | "stable" | "falling" {
  if (s >  thresh) return "rising";
  if (s < -thresh) return "falling";
  return "stable";
}

export function computeTrend(buffer: VitalReading[]): TrendResult {
  const recent = buffer.slice(-10);
  const hrSlope = linSlope(recent.map(r => r.pulse.bpm));
  const rrSlope = linSlope(recent.map(r => r.respiratory.rate));
  return {
    hrSlope:     parseFloat(hrSlope.toFixed(2)),
    rrSlope:     parseFloat(rrSlope.toFixed(2)),
    hrDirection: dir(hrSlope, 0.5),
    rrDirection: dir(rrSlope, 0.15),
  };
}

// ─── qSOFA ───────────────────────────────────────────────────────────────────
// Sepsis-3 quick SOFA. Three criteria — we proxy mental status via tachycardia
// and temperature (BP unavailable without additional hardware).
//
// Clinical note: true qSOFA uses systolic BP <100 mmHg for the third criterion.
// Until BP is available we substitute temperature SIRS criterion (≥38.3 or <36).

export interface QSOFAResult {
  score:     number;   // 0–3; ≥2 → sepsis concern
  rrFlag:    boolean;  // RR ≥ 22
  hrFlag:    boolean;  // HR ≥ 100 (proxy for mental status / perfusion)
  tempFlag:  boolean;  // Temp ≥ 38.3 or < 36.0 (SIRS criterion)
}

export function computeQSOFA(bpm: number, rr: number, temp: number): QSOFAResult {
  const rrFlag   = rr   >= 22;
  const hrFlag   = bpm  >= 100;
  const tempFlag = temp >= 38.3 || temp < 36.0;
  const score    = (rrFlag ? 1 : 0) + (hrFlag ? 1 : 0) + (tempFlag ? 1 : 0);
  return { score, rrFlag, hrFlag, tempFlag };
}

// ─── Fever metrics ────────────────────────────────────────────────────────────

export interface FeverMetrics {
  durationMin:       number;
  peakTemp:          number;
  currentlyFeverish: boolean;
}

export function computeFeverMetrics(buffer: VitalReading[]): FeverMetrics {
  const temps = buffer.slice(-120).map(r => r.temperature.celsius);
  const peakTemp = Math.max(...temps);
  const currentlyFeverish = (temps.at(-1) ?? 0) > 37.3;

  let durationMin = 0;
  for (let i = temps.length - 1; i >= 0; i--) {
    if (temps[i] > 37.3) durationMin++;
    else break;
  }

  return { durationMin, peakTemp: parseFloat(peakTemp.toFixed(1)), currentlyFeverish };
}

// ─── Composite deterioration score ───────────────────────────────────────────
// 0 = maximally stable, 100 = maximally unstable.

export interface DeteriorationScore {
  score: number;
  label: "Stable" | "Monitor" | "Concern" | "Urgent";
}

export function computeDeteriorationScore(
  news2:  NEWS2Result,
  hrv:    HRVMetrics,
  trend:  TrendResult,
): DeteriorationScore {
  let s = 0;

  // NEWS2 (0–20) → 0–50 pts
  s += (news2.score / 20) * 50;

  // Low HRV (normal SDNN ≈ 50 ms) → up to 25 pts
  if (hrv.samples >= 5) {
    s += Math.max(0, 1 - hrv.sdnn / 50) * 25;
  }

  // Sustained rising trend → up to 25 pts
  if (trend.hrDirection === "rising") s += 15;
  if (trend.rrDirection === "rising") s += 10;

  s = Math.min(100, Math.round(s));
  let label: DeteriorationScore["label"] = "Stable";
  if (s >= 70) label = "Urgent";
  else if (s >= 45) label = "Concern";
  else if (s >= 20) label = "Monitor";

  return { score: s, label };
}
