// Snow and weather from Open-Meteo, for all places in one request.
// The last good answer is kept on the device, so a failed request never empties the page.
import { PLACES } from './places.js?v=31';

const KEY = 'sella.weather.v9';
const FRESH = 25 * 60e3;
const URL_ = 'https://api.open-meteo.com/v1/forecast'
  + `?latitude=${PLACES.map((p) => p.lat)}&longitude=${PLACES.map((p) => p.lon)}&elevation=${PLACES.map((p) => p.elev)}`
  + '&current=temperature_2m,weather_code,snowfall,snow_depth,is_day&hourly=snowfall,temperature_2m'
  + '&minutely_15=temperature_2m&past_minutely_15=4&forecast_minutely_15=24'
  + '&daily=rain_sum,snowfall_sum,temperature_2m_max,temperature_2m_min&past_days=3&forecast_days=10&timezone=Europe%2FRome';

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };
// The forecast has a temperature every 15 minutes. This is the one for the minute it is now.
export function tempNow(w, t = Date.now()) {
  const q = w.quarters; const i = q ? (t - q.from) / 900e3 : -1;
  if (!(i >= 0 && i < q.t.length - 1)) return w.temp;
  const a = q.t[Math.floor(i)]; const b = q.t[Math.floor(i) + 1];
  return a == null || b == null ? w.temp : a + (b - a) * (i % 1);
}
// Any hour of the ten days: the temperature, and the snow falling in cm an hour.
export function hourAt(w, ms) {
  const i = (ms - w.line.from) / 3600e3; const k = Math.max(0, Math.min(w.line.t.length - 1, Math.floor(i))); const n = Math.min(w.line.t.length - 1, k + 1); const f = Math.max(0, Math.min(1, i - k));
  const a = w.line.t[k] ?? w.temp; const b = w.line.t[n] ?? a;
  return { t: a + (b - a) * f, s: w.line.s[n] }; // an hourly value is the snow of the hour before it
}
const isSnow = (code) => (code >= 71 && code <= 77) || code === 85 || code === 86;
const sum = (a) => a.reduce((x, y) => x + (y || 0), 0);

export const SKY = (c) => (c <= 1 ? 'clear' : c <= 3 ? 'cloudy' : c === 45 || c === 48 ? 'foggy' : isSnow(c) ? 'snowing' : c >= 95 ? 'stormy' : 'raining');

function shape(raw) {
  const out = {};
  raw.forEach((loc, i) => {
    const now = loc.current.time;
    const today = now.slice(0, 10);
    const h = loc.hourly.time;
    const fall = loc.hourly.snowfall;
    const at = h.indexOf(`${now.slice(0, 13)}:00`);
    const d0 = loc.daily.time.indexOf(today);
    const days = loc.daily.time.slice(d0, d0 + 10).map((date, k) => ({
      date,
      snow: loc.daily.snowfall_sum[d0 + k] || 0,
      rain: loc.daily.rain_sum[d0 + k] || 0,
      max: loc.daily.temperature_2m_max[d0 + k],
      min: loc.daily.temperature_2m_min[d0 + k],
    }));
    // An hourly value is the snow of the hour before it.
    let next = null;
    for (let k = at + 1; k < h.length; k += 1) if (fall[k] >= 0.1) { next = h[k - 1]; break; }
    const snowing = isSnow(loc.current.weather_code) || loc.current.snowfall > 0;
    let until = null;
    if (snowing) for (let k = at + 1; k < h.length; k += 1) if (!(fall[k] > 0)) { until = h[k - 1]; break; }
    if (until && until <= now) until = h[at + 1]; // it stops within this hour
    out[PLACES[i].id] = {
      temp: loc.current.temperature_2m,
      quarters: loc.minutely_15 && { from: Date.parse(`${loc.minutely_15.time[0]}Z`) - loc.utc_offset_seconds * 1000, t: loc.minutely_15.temperature_2m },
      code: loc.current.weather_code,
      isDay: loc.current.is_day === 1,
      snowing, until, next,
      depth: typeof loc.current.snow_depth === 'number' ? loc.current.snow_depth * 100 : null,
      days,
      line: { from: Date.parse(`${h[d0 * 24]}Z`) - loc.utc_offset_seconds * 1000, t: loc.hourly.temperature_2m.slice(d0 * 24).map((v) => (v == null ? null : Math.round(v * 10) / 10)), s: fall.slice(d0 * 24).map((v) => v || 0) },
      from: h[at],
      hours: fall.slice(at + 1, at + 49).map((v) => v || 0),
      sum: sum(days.map((d) => d.snow)),
      last24: sum(fall.slice(Math.max(0, at - 23), at + 1)),
      last72: sum(fall.slice(Math.max(0, at - 71), at + 1)),
    };
  });
  return out;
}

export async function loadWeather({ force = false } = {}) {
  const kept = read();
  if (!force && kept && Date.now() - kept.at < FRESH) return { at: kept.at, places: kept.places, stale: false };
  try {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 15000);
    const res = await fetch(URL_, { signal: stop.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.json();
    if (!Array.isArray(raw) || raw.length !== PLACES.length) throw new Error('unexpected answer');
    const v = { at: Date.now(), places: shape(raw) };
    write(v);
    return { ...v, stale: false };
  } catch (e) {
    // Older than a day is no longer a forecast worth showing.
    if (kept && Date.now() - kept.at < 86400e3) return { at: kept.at, places: kept.places, stale: true };
    throw e;
  }
}
