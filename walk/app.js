'use strict';
const APP_VERSION = '11';
// Never fail silently: show any unexpected error on screen.
window.addEventListener('error', e => { try { errorToast('Error: ' + (e.message || e)); } catch {} });
window.addEventListener('unhandledrejection', e => { try { errorToast('Error: ' + ((e.reason && e.reason.message) || e.reason)); } catch {} });
function fetchT(url, init = {}, ms = 20000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...init, signal: c.signal }).finally(() => clearTimeout(t));
}
/* Walking-route builder: distance-targeted foot routes that prefer quiet/green ways
   and avoid streets walked recently. Routing: OpenRouteService (foot-walking). */

// ---------- storage ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('walk.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('walk.' + k, JSON.stringify(v)); } catch (e) { console.warn(e); } },
};
const settings = Object.assign({ orsKey: '', home: null, km: 8, green: 1, shelters: false }, store.get('settings', {}));
const saveSettings = () => store.set('settings', settings);
let history = store.get('history', []); // [{t, km, pts:[[lat,lng],...]}]
const HIST_MAX = 40;

// ---------- geometry ----------
const LAT0 = 32.11, LNG0 = 34.80;
const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110540;
const toXY = p => ({ x: (p.lng - LNG0) * KX, y: (p.lat - LAT0) * KY });
const toLL = q => ({ lat: q.y / KY + LAT0, lng: q.x / KX + LNG0 });
const dXY = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const dist = (a, b) => dXY(toXY(a), toXY(b));
const polyLen = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; };

function resample(pts, step) {
  const out = [];
  if (!pts.length) return out;
  const xy = pts.map(toXY);
  out.push(xy[0]);
  let carry = 0;
  for (let i = 1; i < xy.length; i++) {
    const a = xy[i - 1], b = xy[i], L = dXY(a, b);
    let t = step - carry;
    while (t <= L) { out.push({ x: a.x + (b.x - a.x) * t / L, y: a.y + (b.y - a.y) * t / L }); t += step; }
    carry = L - (t - step);
  }
  return out;
}
const CELL = 25;
const cellKey = q => Math.floor(q.x / CELL) + ',' + Math.floor(q.y / CELL);
function cellsNear(q) {
  const cx = Math.floor(q.x / CELL), cy = Math.floor(q.y / CELL), r = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) r.push((cx + i) + ',' + (cy + j));
  return r;
}
function cellSet(ptsList) {
  const s = new Set();
  for (const pts of ptsList) for (const q of resample(pts, 15)) s.add(cellKey(q));
  return s;
}
function overlapWith(samples, set) {
  if (!samples.length || !set.size) return 0;
  let hit = 0;
  for (const q of samples) if (cellsNear(q).some(k => set.has(k))) hit++;
  return hit / samples.length;
}
function selfOverlap(samples) {
  // share of the route that walks over a part of itself walked >150 m earlier (out-and-back spurs)
  const seen = new Map(); let hit = 0;
  samples.forEach((q, i) => {
    if (cellsNear(q).some(k => seen.has(k) && i - seen.get(k) > 8)) hit++;
    const k = cellKey(q); if (!seen.has(k)) seen.set(k, i);
  });
  return samples.length ? hit / samples.length : 0;
}

// seeded random, so each candidate keeps its shape across distance-correction passes
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

/* Waypoints for one candidate shape whose straight-line polyline (S → wps → E) is about `target` m.
   Loop (S≈E): an ellipse through S. Otherwise: a circular arc from S to E bulging to one side. */
function shapeWaypoints(S, E, target, shape) {
  const s = toXY(S), e = toXY(E);
  const c = dXY(s, e);
  const r = rng(shape.seed);
  const jit = Array.from({ length: shape.m }, () => ({ a: r() * Math.PI * 2, f: r() * shape.jitter }));
  const build = (param) => {
    let wps;
    if (c < 120) {
      const R = param, u = { x: Math.cos(shape.angle), y: Math.sin(shape.angle) }, v = { x: -u.y, y: u.x };
      const a = R, b = R * shape.aspect;
      const C = { x: s.x + a * u.x, y: s.y + a * u.y };
      wps = [];
      for (let k = 1; k <= shape.m; k++) {
        const th = Math.PI + shape.dir * k * 2 * Math.PI / (shape.m + 1);
        wps.push({ x: C.x + a * Math.cos(th) * u.x + b * Math.sin(th) * v.x, y: C.y + a * Math.cos(th) * u.y + b * Math.sin(th) * v.y });
      }
      wps = wps.map((w, i) => ({ x: w.x + Math.cos(jit[i].a) * jit[i].f * R, y: w.y + Math.sin(jit[i].a) * jit[i].f * R }));
      if (shape.wobble) wps = wps.map((w, i) => { const f = 1 + shape.wobble * (i % 2 ? 1 : -1); return { x: C.x + (w.x - C.x) * f, y: C.y + (w.y - C.y) * f }; });
    } else {
      const t = param; // signed offset of the circle centre from the chord midpoint
      const M = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
      const n = { x: -(e.y - s.y) / c * shape.side, y: (e.x - s.x) / c * shape.side };
      const C = { x: M.x + n.x * t, y: M.y + n.y * t };
      const R = Math.hypot(c / 2, t);
      const aS = Math.atan2(s.y - C.y, s.x - C.x), aE = Math.atan2(e.y - C.y, e.x - C.x), aM = Math.atan2(n.y, n.x);
      const norm = x => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const dM = norm(aM - aS), dE = norm(aE - aS);
      const sweep = dM < dE ? dE : -(2 * Math.PI - dE);
      wps = [];
      for (let k = 1; k <= shape.m; k++) {
        const a = aS + sweep * k / (shape.m + 1);
        wps.push({ x: C.x + R * Math.cos(a), y: C.y + R * Math.sin(a) });
      }
      const amp = Math.min(R, R + t + c * 0.15); // wobble relative to how far the arc bulges, not the (possibly huge) radius
      wps = wps.map((w, i) => ({ x: w.x + Math.cos(jit[i].a) * jit[i].f * amp, y: w.y + Math.sin(jit[i].a) * jit[i].f * amp }));
      if (shape.wobble) wps = wps.map((w, i) => {
        // push alternate points toward and away from the chord, so the route zigzags through blocks
        const f = shape.wobble * (i % 2 ? 1 : -1) * Math.min(amp, c * 0.6);
        return { x: w.x + n.x * f, y: w.y + n.y * f };
      });
    }
    return wps;
  };
  const lenOf = p => { const w = build(p); const all = [s, ...w, e]; let L = 0; for (let i = 1; i < all.length; i++) L += dXY(all[i - 1], all[i]); return L; };
  let lo, hi;
  if (c < 120) { lo = 1; hi = target; } else { lo = -50 * c; hi = c; while (lenOf(hi) < target && hi < 1e6) hi *= 2; }
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (lenOf(mid) < target) lo = mid; else hi = mid; }
  return build((lo + hi) / 2).map(toLL);
}

// ---------- OpenRouteService ----------
// The service moved to api.heigit.org/openrouteservice; the old host is kept as a fallback.
const ORS_BASES = ['https://api.heigit.org/openrouteservice']; // api.openrouteservice.org now answers 410 Gone
let orsBase = ORS_BASES[0];
async function orsFetch(path, init) {
  const order = [orsBase, ...ORS_BASES.filter(b => b !== orsBase)];
  let lastErr;
  for (const b of order) {
    try {
      let r = await fetchT(b + path, init);
      if ((r.status === 401 || r.status === 403) && settings.orsKey && !/[?&]api_key=/.test(path)) {
        // the gateway also takes the key as a query parameter; try that before giving up
        const r2 = await fetchT(b + path + (path.includes('?') ? '&' : '?') + 'api_key=' + encodeURIComponent(settings.orsKey), init);
        if (r2.ok || (r2.status !== 401 && r2.status !== 403)) r = r2;
      }
      if (r.status === 404) { lastErr = r; continue; }
      if (b !== orsBase) { orsBase = b; store.set('orsBase', b); }
      return r;
    } catch (e) { lastErr = e; }
  }
  if (lastErr instanceof Response) return lastErr;
  throw lastErr;
}
let orsLite = false; // set if the account rejects weightings / extra_info
class UserError extends Error {}

async function orsRoute(pts, bigRadius) {
  if (!settings.orsKey) throw new UserError('Add your OpenRouteService key in Settings first.');
  const body = {
    coordinates: pts.map(p => [+p.lng.toFixed(6), +p.lat.toFixed(6)]),
    instructions: false, preference: 'recommended',
    radiuses: pts.map((_, i) => (i === 0 || i === pts.length - 1) ? 300 : (bigRadius ? 1500 : 400)),
  };
  if (!orsLite) {
    body.extra_info = ['waytype', 'green', 'noise'];
    if (settings.green > 0) body.options = { profile_params: { weightings: { green: settings.green, quiet: settings.green } } };
  }
  let res;
  try {
    res = await orsFetch('/v2/directions/foot-walking/geojson', {
      method: 'POST',
      headers: { 'Authorization': settings.orsKey, 'Content-Type': 'application/json', 'Accept': 'application/geo+json, application/json' },
      body: JSON.stringify(body),
    });
  } catch { throw new UserError('Can’t reach the routing service. Check your connection.'); }
  if (res.ok) {
    const j = await res.json();
    const f = j.features[0];
    return { coords: f.geometry.coordinates.map(c => ({ lat: c[1], lng: c[0] })), dist: f.properties.summary.distance, extras: f.properties.extras || {} };
  }
  const err = await res.json().catch(() => ({}));
  const code = err.error && err.error.code;
  if (res.status === 401 || res.status === 403) throw new UserError('The routing service rejected your key. Open Settings, delete the key, and paste it again from your HeiGIT page (copy icon next to Basic Key).');
  if (res.status === 429) throw new UserError('Routing limit reached for now. Try again in a minute.');
  if (code === 2010 && !bigRadius) return orsRoute(pts, true);
  if (!orsLite && res.status === 400 && code !== 2010 && code !== 2004) { orsLite = true; return orsRoute(pts, bigRadius); }
  const e = new Error((err.error && err.error.message) || ('ORS ' + res.status)); e.code = code; throw e;
}

// ---------- geocoding ----------
const TA_VIEWBOX = '34.74,32.16,34.90,32.03';
async function geocode(q, near) {
  // 1) the municipal Tel Aviv-Yafo address list (offline, tolerant of spelling and word order)
  try {
    await AddressSearch.load('addresses.json?v=' + APP_VERSION);
    const local = AddressSearch.search(q, 6);
    if (local.length) return local;
  } catch (e) { console.warn('address list unavailable', e); }
  // 2) OpenStreetMap / openrouteservice, for places outside the municipal list
  const num = (q.match(/\d+/) || [])[0];
  const tryNominatim = async (text) => {
    const u = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=8&countrycodes=il&accept-language=en&viewbox=' + TA_VIEWBOX + '&q=' + encodeURIComponent(text);
    const r = await fetchT(u, {}, 12000); if (!r.ok) return [];
    return (await r.json()).map(x => {
      const a = x.address || {};
      const street = a.road || a.pedestrian || a.footway || x.name || x.display_name.split(',')[0];
      const area = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.city || '';
      const label = (a.house_number ? a.house_number + ' ' : '') + street + (area ? ', ' + area : '');
      return { label, lat: +x.lat, lng: +x.lon, hn: a.house_number || null };
    });
  };
  const tryOrs = async (text) => {
    if (!settings.orsKey) return [];
    const f = near || { lat: 32.115, lng: 34.815 };
    const u = '/geocode/search?api_key=' + encodeURIComponent(settings.orsKey) + '&size=8&boundary.country=IL&focus.point.lat=' + f.lat + '&focus.point.lon=' + f.lng + '&text=' + encodeURIComponent(text);
    const r = await orsFetch(u); if (!r.ok) return [];
    return (await r.json()).features.map(x => ({ label: x.properties.label, lat: x.geometry.coordinates[1], lng: x.geometry.coordinates[0], hn: x.properties.housenumber || null }));
  };
  const hasCity = /תל.?אביב|tel.?aviv|רמת.?גן|הרצליה|גבעתיים|בני.?ברק|רמת.?השרון/i.test(q);
  const text = hasCity ? q : q + ', Tel Aviv';
  const safe = p => p.catch(e => { console.warn(e); return []; });
  let res = (await Promise.all([safe(tryNominatim(text)), safe(tryOrs(text))])).flat();
  if (!res.length) res = await safe(tryNominatim(q));
  // exact house number first, then any house number, then streets; drop near-duplicates
  const rank = r => (num && r.hn === num) ? 0 : r.hn ? 1 : 2;
  res.sort((a, b) => rank(a) - rank(b));
  const out = [];
  for (const r of res) if (!out.some(o => dist(o, r) < 25 && (o.hn || '') === (r.hn || ''))) out.push(r);
  return out.slice(0, 6);
}

// ---------- route building ----------
function extrasSummary(extras, key, valueMap) {
  const s = extras[key] && extras[key].summary; if (!s) return null;
  let tot = 0, w = 0;
  for (const it of s) { const v = valueMap ? valueMap(it.value) : it.value; tot += v * it.amount; w += it.amount; }
  return w ? tot / w : null;
}
const PATH_TYPES = new Set([4, 5, 6, 7, 8]); // path, track, cycleway, footway, steps

function scoreRoute(r, target, histSet, shownSet) {
  const samples = resample(r.coords, 20);
  r.samples = samples;
  r.newShare = 1 - overlapWith(samples, histSet);
  r.shownShare = overlapWith(samples, shownSet);
  if (r.local) {
    // built on the phone: quality was already scored by the router (turns, parks, no repeats, straightness)
    r.green = r.metrics.green * 10; r.paths = r.metrics.paths;
    r.score = r.base + r.shownShare * 2 + (1 - r.newShare) * 0.6;
    return r;
  }
  r.spur = selfOverlap(samples);
  r.green = extrasSummary(r.extras, 'green');            // 0..10
  r.noise = extrasSummary(r.extras, 'noise');            // 0..10
  r.paths = extrasSummary(r.extras, 'waytype', v => PATH_TYPES.has(v) ? 1 : 0); // 0..1
  const err = Math.abs(r.dist - target) / target;
  r.score = err * 6 + (1 - r.newShare) * 1.2 + r.shownShare * 1.5 + r.spur * 1.0
    - (r.green != null ? r.green / 10 * 0.35 : 0) + (r.noise != null ? r.noise / 10 * 0.25 : 0) - (r.paths != null ? r.paths * 0.3 : 0);
  return r;
}

function makeShapes(S, E, n, salt) {
  const loop = dist(S, E) < 120, shapes = [];
  const base = Math.random() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const seed = (Date.now() + i * 7919 + salt * 104729) & 0x7fffffff;
    shapes.push({
      seed, m: loop ? 4 : 2 + (i % 3), jitter: 0.12 + Math.random() * 0.12,
      angle: base + i * 2 * Math.PI / n + (Math.random() - 0.5) * 0.6,
      aspect: 0.55 + Math.random() * 0.45, dir: Math.random() < 0.5 ? 1 : -1,
      side: i % 2 ? 1 : -1,
      wobble: i % 3 === 0 ? 0 : 0.2 + Math.random() * 0.25,
    });
  }
  return shapes;
}

async function buildCandidate(S, E, target, shape) {
  let factor = store.get('factor', 1.3);
  let best = null;
  for (let pass = 0; pass < 3; pass++) {
    const straight = target / factor;
    const wps = shapeWaypoints(S, E, straight, shape);
    let r;
    try { r = await orsRoute([S, ...wps, E]); } catch (e) { if (e instanceof UserError) throw e; console.warn(e); break; }
    r.wps = wps;
    const err = Math.abs(r.dist - target) / target;
    if (!best || err < best.err) { best = r; best.err = err; }
    if (err < 0.03) break;
    const polyStraight = polyLen([S, ...wps, E]);
    factor = Math.min(2.2, Math.max(1.0, r.dist / polyStraight));
  }
  if (best) { const f = store.get('factor', 1.3); store.set('factor', f * 0.8 + Math.min(2, Math.max(1, best.dist / polyLen([S, ...best.wps, E]))) * 0.2); }
  return best;
}

async function poolMap(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

const plan = { S: null, E: null, target: 0, queue: [], shown: [], current: null, batches: 0, mode: 'plan' };

const GRAPH_URL = 'graph.json?v=' + APP_VERSION;
// Public shelters from the Tel Aviv-Yafo municipal GIS (see make_shelters.py)
let shelterData = null, shelterLoading = null;
function loadShelters() {
  if (shelterData) return Promise.resolve(shelterData);
  if (!shelterLoading) shelterLoading = fetch('shelters.json?v=' + APP_VERSION).then(r => { if (!r.ok) throw new Error('shelters ' + r.status); return r.json(); }).then(j => {
    const list = j.shelters.map(a => ({ lat: a[0], lng: a[1], type: a[2], label: j.types[a[2]], addr: a[3], addrEn: a[4], name: a[5], hours: a[6], notes: a[7], accessible: !!a[8] }));
    shelterData = { list, source: j.source, updated: j.updated };
    Router.setShelters(list);
    return shelterData;
  }).catch(e => { shelterLoading = null; throw e; });
  return shelterLoading;
}
async function ensureShelters() {
  const d = await loadShelters();
  if (!Router.hasShelters || (Router.ready && !Router.sheltersSnapped)) Router.setShelters(d.list);
  return d;
}
let graphFailed = false;
async function localBatch(S, E, target) {
  if (graphFailed) return null;
  try { if (!Router.ready) { setBusy(true, 'Loading the path map…'); await Router.load(GRAPH_URL); } }
  catch (e) { console.warn('path map unavailable', e); graphFailed = true; return null; }
  if (!Router.covers(S) || !Router.covers(E)) return null;
  if (dist(S, E) >= 120) {
    const d = Router.direct(S, E);
    if (d && d.dist >= target * 0.95) { d.direct = true; return [d]; }
  }
  if (settings.shelters) {
    try { await ensureShelters(); } catch (e) { throw new UserError('Couldn’t load the shelter list. Check your connection, or turn off “Shelter every 500–700 m”.'); }
  }
  setBusy(true, settings.shelters ? 'Finding a route past public shelters…' : 'Finding a winding route through parks and paths…');
  await new Promise(r => setTimeout(r, 30));
  const res = await Router.build(S, E, target, {
    shapeWaypoints, makeShapes, count: 9, shelters: !!settings.shelters, salt: plan.batches++, factor: store.get('factorLocal', 1.35),
    histEdgesFrom: () => history.length ? Router.edgesNear(history.map(h => h.pts)) : null,
  });
  if (res && res.length) store.set('factorLocal', store.get('factorLocal', 1.35) * 0.7 + res[0].factor * 0.3);
  return res && res.length ? res.slice(0, 4) : null;
}

async function generateBatch() {
  const { S, E, target } = plan;
  const local = await localBatch(S, E, target);
  if (local) return local;
  if (!settings.orsKey) throw new UserError('This area is outside the built-in path map. Add an OpenRouteService key in Settings to route here.');
  const direct = dist(S, E);
  if (direct >= 120) {
    // if the target is not longer than the shortest walk, the shortest walk is the answer
    const d = await orsRoute([S, E]);
    if (d.dist >= target * 0.95) {
      d.direct = true;
      return [d];
    }
  }
  const shapes = makeShapes(S, E, 4, plan.batches++);
  setBusy(true, 'Comparing a few options…');
  const res = await poolMap(shapes, 2, sh => buildCandidate(S, E, target, sh));
  return res.filter(Boolean);
}

function histCells() { return cellSet(history.map(h => h.pts.map(p => ({ lat: p[0], lng: p[1] })))); }

async function nextRoute(fresh) {
  const target = plan.target;
  const hist = histCells();
  const shown = cellSet(plan.shown.map(r => r.coords));
  if (fresh || !plan.queue.length || plan.queue.every(r => scoreRoute(r, target, hist, shown).shownShare > 0.6)) {
    const batch = await generateBatch();
    if (!batch.length) throw new UserError('Couldn’t build a route here. Try another distance or starting point.');
    plan.queue.push(...batch);
  }
  plan.queue.forEach(r => scoreRoute(r, target, hist, shown));
  plan.queue.sort((a, b) => a.score - b.score);
  const r = plan.queue.shift();
  plan.shown.push(r);
  plan.current = r;
  return r;
}

// ---------- map ----------
const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([32.117, 34.818], 14);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, className: 'tiles-mono',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> | routes: openrouteservice',
}).addTo(map);
const layers = { route: null, pins: L.layerGroup().addTo(map), hist: L.layerGroup().addTo(map), done: null };
let meMarker = null, meCircle = null, lastPos = null;

function pin(p, cls, txt) { return L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html: `<div class="pin ${cls}">${txt}</div>`, iconSize: [16, 16], iconAnchor: [8, 8] }) }); }

function showRoute(r) {
  if (layers.route) map.removeLayer(layers.route);
  if (layers.done) { map.removeLayer(layers.done); layers.done = null; }
  layers.pins.clearLayers();
  const ll = r.coords.map(p => [p.lat, p.lng]);
  layers.route = L.layerGroup([
    L.polyline(ll, { color: '#fff', weight: 8, opacity: 1, lineCap: 'round', lineJoin: 'round' }),
    L.polyline(ll, { color: '#111', weight: 4, opacity: 1, lineCap: 'round', lineJoin: 'round' }),
  ]).addTo(map);
  const s = r.coords[0], e = r.coords[r.coords.length - 1];
  if (dist(s, e) < 60) pin(s, 's', '').addTo(layers.pins);
  else { pin(s, 's', '').addTo(layers.pins); pin(e, 'e', '').addTo(layers.pins); }
  if (settings.shelters && r.shelters) for (const o of r.shelters.onRoute) shelterMarker(o.shelter).addTo(layers.pins);
  map.fitBounds(L.latLngBounds(ll), { paddingTopLeft: [20, 70], paddingBottomRight: [20, sheetH() + 20], animate: false });
}
const esc = t => String(t || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function shelterMarker(sh, faint) {
  const html = `<b>${esc(sh.label)}${sh.accessible ? ' · accessible' : ''}</b>` +
    (sh.addrEn ? esc(sh.addrEn) : '') +
    `<div class="he">${esc(sh.name ? sh.name + ', ' : '')}${esc(sh.addr)}</div>` +
    (sh.hours ? `<div class="he">${esc(sh.hours)}</div>` : '') +
    (sh.notes ? `<div class="he">${esc(sh.notes)}</div>` : '');
  return L.marker([sh.lat, sh.lng], { icon: L.divIcon({ className: '', html: `<div class="shel${faint ? ' faint' : ''}">S</div>`, iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: faint ? 400 : 500 }).bindPopup(html, { maxWidth: 260 });
}
const sheetH = () => document.getElementById('sheet').offsetHeight;

function showHistory(on) {
  layers.hist.clearLayers();
  if (!on) return;
  for (const h of history) L.polyline(h.pts, { color: '#111', weight: 2, opacity: 0.25, dashArray: '2 6', lineCap: 'round' }).addTo(layers.hist);
}

function updateMe(pos) {
  const ll = [pos.lat, pos.lng];
  if (!meMarker) {
    meMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }), zIndexOffset: 1000 }).addTo(map);
    meCircle = L.circle(ll, { radius: pos.acc || 20, color: '#2f6fed', weight: 0, fillOpacity: 0.1 }).addTo(map);
  } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll).setRadius(pos.acc || 20); }
}

// ---------- location ----------
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new UserError('Location isn’t available on this device.'));
    navigator.geolocation.getCurrentPosition(
      p => { lastPos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; updateMe(lastPos); resolve(lastPos); },
      err => reject(new UserError(err.code === 1 ? 'Location access is off. On iPhone: Settings › Privacy & Security › Location Services › Safari Websites › While Using.' : 'Couldn’t get your location. Try again in a moment.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
  });
}

// ---------- UI helpers ----------
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const fmtKm = m => (m / 1000).toFixed(m < 10000 ? 2 : 1);
let toastT;
function toast(msg, ms = 4000) { const t = $('#toast'); t.classList.remove('err'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); }
// Errors stay on screen until tapped, so they can't be missed.
function errorToast(msg) { const t = $('#toast'); clearTimeout(toastT); t.classList.add('err'); t.textContent = msg; t.hidden = false; }
document.getElementById('toast').addEventListener('click', () => { $('#toast').hidden = true; });
function setBusy(on, msg) { $('#busy').hidden = !on; if (msg) $('#busyMsg').textContent = msg; }
function view(name) { for (const v of ['Plan', 'Result', 'Live']) $('#view' + v).hidden = v !== name; $('#sheet').classList.toggle('compact', name === 'Live'); }

function stepper(el, value, onChange) {
  const step = +el.dataset.step, min = +el.dataset.min, max = +el.dataset.max;
  el.innerHTML = '<button type="button">−</button><input inputmode="decimal"><span>km</span><button type="button">+</button>';
  const [minus, plus] = el.querySelectorAll('button'), inp = el.querySelector('input');
  const dec = 1;
  const set = v => { v = Math.min(max, Math.max(min, Math.round(v / step) * step)); inp.value = v.toFixed(dec); onChange && onChange(v); };
  minus.onclick = () => set(parseFloat(inp.value) - step);
  plus.onclick = () => set(parseFloat(inp.value) + step);
  inp.onchange = () => set(parseFloat(String(inp.value).replace(',', '.')) || min);
  set(value);
  return { get: () => parseFloat(inp.value) };
}

function segmented(el, onChange) {
  const btns = [...el.querySelectorAll('button')];
  let val = (btns.find(b => b.classList.contains('on')) || btns[0]).dataset.v;
  btns.forEach(b => b.onclick = () => { val = b.dataset.v; btns.forEach(x => x.classList.toggle('on', x === b)); onChange && onChange(val); });
  return { get: () => val };
}

let pickTarget = null;
function addrBox(el, onPick) {
  el.innerHTML = '<div class="addrRow"><input type="search" placeholder="Street and number" enterkeyhint="search"><button type="button" data-a="go">Search</button><button type="button" data-a="map">Map</button></div><div class="chosen"></div><div class="alts"></div>';
  const inp = el.querySelector('input'), alts = el.querySelector('.alts'), chosen = el.querySelector('.chosen');
  let value = null, lastQ = null;
  const choose = v => { value = v; chosen.textContent = v ? v.label : ''; onPick && onPick(v); };
  // Search and take the best match straight away; other matches are offered underneath.
  const search = async () => {
    const q = inp.value.trim(); if (!q) return null;
    inp.blur(); lastQ = q;
    alts.innerHTML = '<div class="muted">Searching…</div>';
    const res = await geocode(q, lastPos);
    alts.innerHTML = '';
    if (!res.length) { choose(null); alts.innerHTML = '<div class="muted">No match. Try different wording, or tap Map and pick the spot.</div>'; return null; }
    choose(res[0]);
    if (res.length > 1) {
      const h = document.createElement('div'); h.className = 'altsHead'; h.textContent = 'Not this one? Tap the right one:'; alts.appendChild(h);
      res.forEach((r, k) => {
        const d = document.createElement('button'); d.type = 'button'; d.className = 'alt' + (k === 0 ? ' on' : ''); d.textContent = r.label;
        d.onclick = () => { choose(r); alts.querySelectorAll('.alt').forEach(x => x.classList.toggle('on', x === d)); };
        alts.appendChild(d);
      });
    }
    return value;
  };
  // Used before building a route or closing Settings: a typed but unsearched address is searched now.
  const ensure = async () => {
    if (value && (lastQ === null || lastQ === inp.value.trim() || !inp.value.trim())) return value;
    if (!inp.value.trim()) return value;
    setBusy(true, 'Finding the address…');
    try { return await search(); } finally { setBusy(false); }
  };
  inp.addEventListener('input', () => { if (lastQ !== null && inp.value.trim() !== lastQ) { alts.innerHTML = ''; } });
  el.querySelector('[data-a=go]').onclick = () => run(search);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run(search); } });
  el.querySelector('[data-a=map]').onclick = () => {
    const inSettings = !!el.closest('#settings');
    if (inSettings) $('#settings').hidden = true; // the sheet covers the map
    toast('Tap the map to choose the spot', 3000);
    pickTarget = p => {
      inp.value = ''; lastQ = null; alts.innerHTML = '';
      choose({ label: 'Map point (' + p.lat.toFixed(4) + ', ' + p.lng.toFixed(4) + ')', lat: p.lat, lng: p.lng });
      if (inSettings) $('#settings').hidden = false;
    };
  };
  return { get: () => value, ensure, set: v => { if (v) { inp.value = v.label.split(',')[0]; lastQ = inp.value; } value = v; chosen.textContent = v ? v.label : ''; } };
}
map.on('click', e => { if (pickTarget) { const f = pickTarget; pickTarget = null; f({ lat: e.latlng.lat, lng: e.latlng.lng }); } });

// ---------- planning UI ----------
const startSeg = segmented($('#startSeg'), v => $('#startAddr').hidden = v !== 'addr');
const endSeg = segmented($('#endSeg'), v => $('#endAddr').hidden = v !== 'addr');
const finishSeg = segmented($('#finishSeg'), v => $('#finishAddr').hidden = v !== 'addr');
const startAddr = addrBox($('#startAddr'));
const endAddr = addrBox($('#endAddr'));
const finishAddr = addrBox($('#finishAddr'));
const planKm = stepper($('#planKm'), settings.km);
const finishKm = stepper($('#finishKm'), 2);

function renderSwitches() { $$('.switch[data-switch=shelters]').forEach(b => b.setAttribute('aria-pressed', settings.shelters ? 'true' : 'false')); }
$$('.switch[data-switch=shelters]').forEach(b => b.onclick = () => { settings.shelters = !settings.shelters; saveSettings(); renderSwitches(); });
renderSwitches();
$$('.tabs button').forEach(b => b.onclick = () => {
  $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  $('#tabPlan').hidden = b.dataset.tab !== 'plan';
  $('#tabFinish').hidden = b.dataset.tab !== 'finish';
});

async function needHome() {
  if (!settings.home) await homeBox.ensure();
  if (settings.home) return settings.home;
  openSettings();
  throw new UserError('Type your home address under Home and tap Search.');
}

async function resolvePoint(kind, box) {
  if (kind === 'gps') { setBusy(true, 'Finding your location…'); return getPosition(); }
  if (kind === 'home') return needHome();
  if (kind === 'addr') { const v = await box.ensure(); if (!v) throw new UserError('Type an address and tap Search.'); return v; }
}

async function run(fn) {
  try { await fn(); }
  catch (e) {
    console.error(e);
    const msg = e instanceof UserError ? e.message : 'Something went wrong: ' + e.message;
    if (!$('#settings').hidden) { const w = $('#welcome'); w.textContent = msg; w.hidden = false; w.classList.add('alert'); $('#settings .card').scrollTop = 0; }
    else errorToast(msg);
  }
  finally { setBusy(false); }
}

async function startPlanning(S, E, targetM, mode) {
  Object.assign(plan, { S, E, target: targetM, queue: [], shown: [], current: null, batches: 0, mode });
  setBusy(true, 'Building route…');
  const r = await nextRoute(true);
  presentRoute(r);
}

$('#btnBuildPlan').onclick = () => run(async () => {
  const S = await resolvePoint(startSeg.get(), startAddr);
  const E = endSeg.get() === 'loop' ? S : await resolvePoint(endSeg.get(), endAddr);
  await startPlanning(S, E, planKm.get() * 1000, 'plan');
});

$('#btnBuildFinish').onclick = () => run(async () => {
  const E = await resolvePoint(finishSeg.get(), finishAddr);
  const S = await resolvePoint('gps');
  await startPlanning(S, E, finishKm.get() * 1000, 'finish');
});

function presentRoute(r) {
  if (settings.shelters && !r.shelters && Router.hasShelters) r.shelters = Router.shelterGaps(r.coords);
  const sh = settings.shelters ? r.shelters : null;
  const cells = sh ? [
    [fmtKm(r.dist), 'km'],
    [String(sh.count), 'shelters'],
    [Math.round(sh.maxGap) + '<small>m</small>', 'longest gap'],
    [r.paths != null ? Math.round(r.paths * 100) + '%' : '–', 'paths'],
  ] : [
    [fmtKm(r.dist), 'km'],
    [Math.round(r.newShare * 100) + '%', 'new'],
    [r.paths != null ? Math.round(r.paths * 100) + '%' : '–', 'paths'],
    [r.green != null ? Math.round(r.green * 10) + '%' : '–', 'green'],
  ];
  $('#resStats').innerHTML = cells.map(c => `<div><b>${c[0]}</b><span>${c[1]}</span></div>`).join('');
  const target = plan.target;
  let note = '';
  if (r.direct && r.dist > target * 1.05) note = `The shortest way there is already ${fmtKm(r.dist)} km, more than you asked for, so this is it.`;
  else if (r.direct) note = 'This is the direct way there.';
  else if (Math.abs(r.dist - target) / target > 0.08) note = `Came out at ${fmtKm(r.dist)} km instead of ${fmtKm(target)}. Try “Another route”.`;
  if (sh) {
    const endsOnly = sh.count >= 2 && sh.inner <= 720 && Math.max(sh.firstGap, sh.lastGap) === sh.maxGap;
    if (sh.maxGap > 720 && endsOnly) note += (note ? ' ' : '') + `The nearest public shelter is ${Math.round(sh.firstGap)} m from the start${sh.lastGap > 720 ? ` and ${Math.round(sh.lastGap)} m from the finish` : ''}. Between those, there’s one at least every ${Math.round(sh.inner)} m.`;
    else if (sh.maxGap > 720) note += (note ? ' ' : '') + `Longest stretch without a shelter: ${Math.round(sh.maxGap)} m. There are few public shelters around here; try “Another route”, a shorter distance, or starting closer to Neve Dan, Neve Sharet or Tzahala.`;
    else note += (note ? ' ' : '') + `A public shelter at least every ${Math.round(sh.maxGap)} m. Tap a shelter for its address and how to get in.`;
    note += ' Walk it with “Start walking” to see every shelter and the nearest one; Google Maps can only show up to 9 of them, as stops.';
  } else if (settings.shelters) note += (note ? ' ' : '') + 'Shelter info isn’t available for this route.';
  else if (!history.length) note += (note ? ' ' : '') + 'Routes you start are remembered, so future ones favour streets you haven’t walked.';
  $('#resNote').textContent = note;
  $('#resNote').classList.toggle('warn', !!(sh && sh.maxGap > 720));
  if (sh) $('#resStats').classList.add('shelterStats'); else $('#resStats').classList.remove('shelterStats');
  view('Result');
  showRoute(r);
}

$('#btnAnother').onclick = () => run(async () => {
  if (plan.current && plan.current.direct) throw new UserError('There’s only one sensible way for this distance. Try a longer one.');
  setBusy(true, 'Finding another route…');
  presentRoute(await nextRoute(false));
});
$('#btnBack').onclick = () => { stopLive(); view('Plan'); };

// ---------- Google Maps ----------
// Google Maps takes at most 9 stops (3 when opened in a phone browser) and can't show shelters on its own,
// so in shelter mode the stops are the shelters themselves, evenly spread along the route
function gmapsUrl(coords, from, shelterStops) {
  const pts = coords;
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  const at = f => { const d = total * f; let i = cum.findIndex(c => c >= d); if (i < 0) i = pts.length - 1; return pts[i]; };
  const s = from || pts[0], e = pts[pts.length - 1];
  let wps = [0.25, 0.5, 0.75].map(at);
  if (shelterStops && shelterStops.length) {
    const cand = shelterStops.filter(o => dist(o.shelter, s) > 80 && dist(o.shelter, e) > 80);
    const n = Math.min(9, cand.length);
    wps = Array.from({ length: n }, (_, i) => cand[Math.round(i * (cand.length - 1) / Math.max(1, n - 1))].shelter);
    wps = wps.filter((p, i) => i === 0 || p !== wps[i - 1]);
  }
  const f = p => p.lat.toFixed(6) + ',' + p.lng.toFixed(6);
  return 'https://www.google.com/maps/dir/?api=1&travelmode=walking&origin=' + f(s) + '&destination=' + f(e) + '&waypoints=' + encodeURIComponent(wps.map(f).join('|'));
}
function openGmaps(coords, from, stops) {
  if (settings.shelters && stops && stops.length) toast('In Google Maps the stops are shelters (up to 9). To see every shelter, walk with “Start walking” in this app.', 6000);
  window.open(gmapsUrl(coords, from, settings.shelters ? stops : null), '_blank');
}
$('#btnGmaps').onclick = () => { const r = plan.current; if (r) openGmaps(r.coords, null, r.shelters && r.shelters.onRoute); };
$('#btnGmapsLive').onclick = () => {
  if (!live.route) return;
  const rest = live.route.coords.slice(Math.max(0, live.idx));
  const stops = live.route.shelters ? live.route.shelters.onRoute.filter(o => o.along > live.progress + 30) : null;
  openGmaps(rest.length > 1 ? rest : live.route.coords, lastPos, stops);
};

// ---------- live tracking ----------
const live = { route: null, cum: null, xy: null, watch: null, progress: 0, idx: 0, off: 0, follow: true, wake: null };

function prepLive(r) {
  live.route = r;
  live.xy = r.coords.map(toXY);
  live.cum = [0];
  for (let i = 1; i < live.xy.length; i++) live.cum.push(live.cum[i - 1] + dXY(live.xy[i - 1], live.xy[i]));
  const k = live.cum[live.cum.length - 1] ? r.dist / live.cum[live.cum.length - 1] : 1; // match the router's official distance
  live.cum = live.cum.map(c => c * k);
  live.progress = 0; live.idx = 0; live.off = 0; live.lastT = 0;
}

function projectOnRoute(p) {
  const q = toXY(p), xy = live.xy, cum = live.cum;
  const cands = [];
  let minD = Infinity;
  for (let i = 1; i < xy.length; i++) {
    const a = xy[i - 1], b = xy[i], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2)) : 0;
    const d = Math.hypot(a.x + dx * t - q.x, a.y + dy * t - q.y);
    cands.push({ d, along: cum[i - 1] + (cum[i] - cum[i - 1]) * t, i: i - 1 });
    if (d < minD) minD = d;
  }
  // Only move forward a plausible amount since the last fix; a big jump (e.g. a loop passing
  // near its own start) is accepted only when we are clearly on that later part.
  const now = Date.now(), secs = live.lastT ? (now - live.lastT) / 1000 : 0;
  const maxJump = 300 + secs * 6;
  const win = cands.filter(c => c.along >= live.progress - 150 && c.along <= live.progress + maxJump);
  let pick = win.reduce((a, c) => (!a || c.d < a.d) ? c : a, null);
  if (!pick || pick.d > 45) {
    const g = cands.reduce((a, c) => (!a || c.d < a.d) ? c : a, null);
    if (g.d < 20 && (!pick || g.d < pick.d - 15)) pick = g;
  }
  return pick || { d: minD, along: live.progress, i: live.idx };
}

function onLivePos(p) {
  lastPos = p; updateMe(p);
  if (!live.route) return;
  const pr = projectOnRoute(p);
  const total = live.cum[live.cum.length - 1];
  live.lastT = Date.now();
  if (pr.d < 45) { live.progress = Math.max(live.progress, pr.along); live.idx = pr.i; live.off = 0; }
  else if (p.acc < 60) live.off++;
  $('#offRoute').hidden = live.off < 2;
  updateLiveShelter(p);
  $('#liveLeft').textContent = fmtKm(Math.max(0, total - live.progress));
  $('#liveDone').textContent = fmtKm(live.progress);
  $('#liveTo').textContent = fmtKm(dist(p, live.route.coords[live.route.coords.length - 1]));
  const done = live.route.coords.slice(0, live.idx + 1).map(c => [c.lat, c.lng]);
  if (layers.done) layers.done.setLatLngs(done); else layers.done = L.polyline(done, { color: '#bdbdbd', weight: 4, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(map);
  if (live.follow) map.panTo([p.lat, p.lng], { animate: true });
  if (total - live.progress < 40 && !live.arrived) { live.arrived = true; toast('You’ve arrived. Nice work.', 6000); }
}

async function wakeLock(on) {
  try {
    if (on && 'wakeLock' in navigator) live.wake = await navigator.wakeLock.request('screen');
    else if (!on && live.wake) { await live.wake.release(); live.wake = null; }
  } catch { /* not supported, fine */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && live.watch != null) wakeLock(true); });

let liveShelterTarget = null;
function updateLiveShelter(p) {
  const el = $('#liveShelter');
  if (!shelterData || !Router.hasShelters) { el.hidden = true; return; }
  const n = Router.nearestShelter(p);
  if (!n) { el.hidden = true; return; }
  liveShelterTarget = n.shelter;
  el.innerHTML = `Nearest shelter · ${Math.round(n.dist / 10) * 10} m<small>${esc(n.shelter.label)} · ${esc(n.shelter.addrEn || n.shelter.addr)} · tap for walking directions</small>`;
  el.hidden = false;
}
document.getElementById('liveShelter').addEventListener('click', () => {
  const t = liveShelterTarget; if (!t) return;
  const from = lastPos ? '&origin=' + lastPos.lat.toFixed(6) + ',' + lastPos.lng.toFixed(6) : '';
  window.open('https://www.google.com/maps/dir/?api=1&travelmode=walking' + from + '&destination=' + t.lat.toFixed(6) + ',' + t.lng.toFixed(6), '_blank');
});
function showNearbyShelters(r) {
  if (!shelterData) return;
  if (!layers.nearSh) layers.nearSh = L.layerGroup().addTo(map);
  layers.nearSh.clearLayers();
  const onRoute = new Set((r.shelters ? r.shelters.onRoute : []).map(o => o.shelter));
  const samples = resample(r.coords, 100).map(toLL);
  for (const sh of shelterData.list) {
    if (onRoute.has(sh) && settings.shelters) continue;            // already drawn, bold
    if (samples.some(p => dist(p, sh) < 350)) shelterMarker(sh, true).addTo(layers.nearSh);
  }
}
function startLive(r) {
  ensureShelters().then(() => { if (lastPos) updateLiveShelter(lastPos); showNearbyShelters(r); }).catch(() => {});
  prepLive(r); live.arrived = false;
  view('Live');
  if (live.watch != null) navigator.geolocation.clearWatch(live.watch);
  live.watch = navigator.geolocation.watchPosition(
    p => onLivePos({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
    () => toast('No GPS signal right now'), { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
  wakeLock(true);
  $('#liveLeft').textContent = fmtKm(r.dist); $('#liveDone').textContent = '0.00'; $('#liveTo').textContent = '–';
}
function stopLive() {
  if (layers.nearSh) layers.nearSh.clearLayers();
  if (live.watch != null) navigator.geolocation.clearWatch(live.watch);
  live.watch = null; live.route = null; wakeLock(false);
}

function saveToHistory(r) {
  const pts = resample(r.coords, 30).map(toLL).map(p => [+p.lat.toFixed(5), +p.lng.toFixed(5)]);
  history.unshift({ t: Date.now(), km: +(r.dist / 1000).toFixed(2), pts });
  history = history.slice(0, HIST_MAX);
  store.set('history', history);
}

$('#btnStart').onclick = () => {
  const r = plan.current; if (!r) return;
  saveToHistory(r);
  startLive(r);
};
$('#btnStop').onclick = () => { stopLive(); if (layers.done) { map.removeLayer(layers.done); layers.done = null; } view('Plan'); };
$('#btnFollow').onclick = e => { live.follow = !live.follow; e.target.classList.toggle('on', live.follow); };
map.on('dragstart', () => { if (live.watch != null && live.follow) { live.follow = false; $('#btnFollow').classList.remove('on'); } });

$('#btnReroute').onclick = () => run(async () => {
  if (!live.route) return;
  const total = live.cum[live.cum.length - 1];
  const left = Math.max(200, total - live.progress);
  const E = live.route.coords[live.route.coords.length - 1];
  const kmStr = prompt('How many km are left until you finish?', (left / 1000).toFixed(1));
  if (kmStr == null) return;
  const km = parseFloat(kmStr.replace(',', '.'));
  if (!(km > 0)) throw new UserError('That isn’t a valid number.');
  setBusy(true, 'Finding your location…');
  const S = await getPosition();
  stopLive();
  await startPlanning(S, E, km * 1000, 'finish');
});

$('#btnLocate').onclick = () => run(async () => { const p = await getPosition(); map.setView([p.lat, p.lng], 16); });

// ---------- settings ----------
$('#btnHomeHere').onclick = () => run(async () => {
  setBusy(true, 'Finding your location…');
  const p = await getPosition();
  let label = 'My location';
  try { await AddressSearch.load('addresses.json?v=' + APP_VERSION); const n = AddressSearch.nearest(p.lat, p.lng); if (n && n.dist < 80) label = 'My location, near ' + n.label; } catch {}
  homeBox.set({ label, lat: p.lat, lng: p.lng });
  settings.home = { label, lat: p.lat, lng: p.lng }; saveSettings();
  $('#homeNow').textContent = 'Saved: ' + label;
  map.setView([p.lat, p.lng], 16);
});
const homeBox = addrBox($('#homeAddr'), v => { if (v) { settings.home = { label: v.label, lat: v.lat, lng: v.lng }; saveSettings(); $('#homeNow').textContent = 'Saved: ' + v.label; } });
const setKm = stepper($('#setKm'), settings.km, v => { settings.km = v; saveSettings(); });
let histShown = false;
function renderSettings() {
  $('#setKey').value = settings.orsKey || '';
  $('#setGreen').value = settings.green;
  $('#homeNow').textContent = settings.home ? 'Saved: ' + settings.home.label : 'No home address saved yet.';
  $('#histInfo').textContent = history.length
    ? `${history.length} routes saved, ${history.reduce((s, h) => s + h.km, 0).toFixed(1)} km in total. New routes steer away from them.`
    : 'No routes saved yet.';
}
$('#setKey').addEventListener('input', () => { settings.orsKey = $('#setKey').value.trim(); saveSettings(); });
function openSettings() {
  $('#ver').textContent = 'Version ' + APP_VERSION;
  loadShelters().then(d => { $('#shelterSrc').textContent = `Shelters: ${d.list.length} public shelters from the ${d.source}${d.updated ? ', updated ' + d.updated.split(' ')[0] : ''}. Check the municipality or Home Front Command in an emergency.`; }).catch(() => {}); renderSettings(); $('#settings').hidden = false; }
$('#btnSettings').onclick = openSettings;
$('#btnCloseSettings').onclick = () => run(async () => {
  await homeBox.ensure();
  settings.orsKey = $('#setKey').value.trim();
  settings.green = +$('#setGreen').value;
  saveSettings(); orsLite = false;
  $('#settings').hidden = true;
});
$('#settings').addEventListener('click', e => { if (e.target.id === 'settings') $('#btnCloseSettings').click(); });
$('#btnShowHist').onclick = () => { histShown = !histShown; showHistory(histShown); $('#btnShowHist').textContent = histShown ? 'Hide past routes' : 'Show past routes'; $('#settings').hidden = true; };
$('#btnClearHist').onclick = () => { if (confirm('Delete all saved routes?')) { history = []; store.set('history', history); showHistory(false); renderSettings(); } };

// ---------- boot ----------
if (!settings.home) {
  $('#welcome').hidden = false;
  openSettings();
}
if (navigator.geolocation) navigator.geolocation.getCurrentPosition(
  p => { lastPos = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; updateMe(lastPos); if (!layers.route) map.setView([lastPos.lat, lastPos.lng], 15); },
  () => {}, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
if (settings.home) homeBox.set(settings.home);
