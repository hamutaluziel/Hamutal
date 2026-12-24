// The ski map: the painted land, the runs and lifts on it, and the temperature of every place where it stands.
import { PLACES } from './places.js?v=25';
import { RUNS, LIFTS } from './runs.js?v=25';

const BOX = { w: 11.55, e: 12.0, n: 46.641, s: 46.43 };
const RISE = 1.9; // how far the mountains stand up
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MAX = 6;
const FIRST = ['selva', 'corvara', 'canazei', 'arabba', 'ortisei', 'seceda', 'alpedisiusi', 'passosella', 'badia', 'portavescovo', 'cristina', 'sancassiano', 'pordoi', 'lavilla', 'boe', 'colfosco', 'campitello', 'campolongo'];
const PEAKS = [['Sassolungo', 46.5247, 11.7336], ['Sella', 46.5089, 11.8281], ['Odle', 46.6094, 11.7664], ['Sassongher', 46.5726, 11.8603], ['Marmolada', 46.4347, 11.8506]];
const INK = { easy: '#0f6fb5', medium: '#c4182b', hard: '#14181d' };

// Seen from Alta Badia towards the west, as on the painted maps: south is left, north is right, and the far west is the horizon.
// z 12 is about 26 m to a pixel, z 13 about 13 m.
function frame(z) {
  const N = 256 * 2 ** z;
  const mx = (lon) => ((lon + 180) / 360) * N;
  const my = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N; };
  const x0 = Math.floor(mx(BOX.w)); const y0 = Math.floor(my(BOX.n));
  const sw = Math.floor(mx(BOX.e)) - x0; const sh = Math.floor(my(BOX.s)) - y0; // on the globe
  const w = sh; const h = sw; // turned
  const m = (40075017 * Math.cos((46.54 * Math.PI) / 180)) / N; const rise = RISE / m; const top = Math.round(2650 * rise);
  // The near ground is seen from above and the far ranges close up towards the horizon.
  const G = new Float32Array(h + 1);
  for (let y = 0; y < h; y += 1) { const t = clamp(y / h / 0.6, 0, 1); G[y + 1] = G[y] + 0.17 + 0.83 * t * t * (3 - 2 * t); }
  return { z, x0, y0, sw, sh, w, h, m, rise, top, G, outH: Math.round(G[h] + top - 1900 * rise), at: ([lon, lat]) => [sh - (my(lat) - y0), mx(lon) - x0] };
}
const F = frame(12);

export function createMap(root, { onPick, onLeft }) {
  const el = (tag, cls, text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
  const land = el('canvas', 'land'); const net = el('canvas', 'net'); const layer = el('div', 'marks');
  [land, net].forEach((c) => c.setAttribute('aria-hidden', 'true'));
  root.prepend(land, net, layer);
  const btn = (c) => root.querySelector(`button.${c}`);
  root.style.aspectRatio = `${F.w} / ${F.outH}`;

  const flat = (at, elev) => { const [x, y] = F.at(at); return { u: x / F.w, v: (F.top + F.G[clamp(Math.round(y), 0, F.h)] - (elev - 1200) * F.rise) / F.outH }; };
  const marks = PLACES.map((p) => {
    const a = el('a', 'temp'); a.href = `#${p.id}`; a.draggable = false;
    const name = el('span', 'spot', p.name); name.setAttribute('aria-hidden', 'true');
    layer.append(name, a);
    return { p, a, name, ...flat([p.lon, p.lat], p.elev), w: 34, h: 24 };
  });
  const peaks = PEAKS.map(([t, lat, lon]) => { const n = el('span', 'spot peak', t); n.setAttribute('aria-hidden', 'true'); layer.append(n); return { n, ...flat([lon, lat], 3000) }; });
  const order = [...marks].sort((a, b) => (FIRST.indexOf(a.p.id) + 1 || 99) - (FIRST.indexOf(b.p.id) + 1 || 99));

  // ---------- The painting ----------
  let paths = null; let done = 0;
  function paint(z) {
    if (done >= z) return;
    const before = done; done = z;
    const f = frame(z); const all = (l) => l.map((r) => r.map(f.at));
    const groups = Object.values(RUNS).map(all); const { at, ...plain } = f;
    const job = new Worker(new URL('./paint.js?v=25', import.meta.url));
    job.onerror = () => { done = before; };
    job.onmessage = ({ data }) => {
      job.terminate();
      if (data.error) { done = before; return; }
      if (z < done) return;
      land.width = f.w; land.height = f.outH;
      land.getContext('2d').drawImage(data.bitmap, 0, 0); data.bitmap.close(); land.classList.add('drawn');
      const curve = (list) => { const p = new Path2D(); list.forEach((l) => { const q = l.map(([x, y]) => [x / f.w, y / f.w]); p.moveTo(...q[0]); for (let i = 1; i < q.length - 1; i += 1) p.quadraticCurveTo(...q[i], (q[i][0] + q[i + 1][0]) / 2, (q[i][1] + q[i + 1][1]) / 2); p.lineTo(...q.at(-1)); }); return p; };
      paths = { runs: Object.keys(RUNS).map((k, i) => [INK[k], curve(data.groups[i])]), lifts: curve(data.lifts), ends: data.lifts.flat().map(([x, y]) => [x / f.w, y / f.w]) };
      marks.forEach((q, i) => { q.u = data.spots[i][0] / f.w; q.v = data.spots[i][1] / f.outH; });
      peaks.forEach((q, i) => { q.u = data.peaks[i][0] / f.w; q.v = data.peaks[i][1] / f.outH; });
      arrange(); place();
    };
    job.postMessage({ ...plain, groups, runs: groups.flat(), lifts: all(LIFTS), towns: PLACES.filter((p) => p.kind === 'village').map((p) => at([p.lon, p.lat])), spots: PLACES.map((p) => at([p.lon, p.lat])), peaks: PEAKS.map(([, lat, lon]) => at([lon, lat])) });
  }

  // ---------- The view ----------
  let VW = 0; let VH = 0; let W = 0; let H = 0; let k = 1; let least = 1; let tx = 0; let ty = 0; let queued = false;
  const hit = (a, b, g = 3) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;

  // Every number stands at its true place and carries its name. What has no room waits for a closer look.
  function arrange() {
    const w = W * k; const h = H * k; const taken = [];
    const free = (r) => r.x > 4 && r.y > 4 && r.x + r.w < w - 4 && r.y + r.h < h - 4 && !taken.some((t) => hit(r, t));
    const summits = () => peaks.forEach((q) => { const r = { x: q.u * w - q.w / 2, y: q.v * h - 22, w: q.w, h: 18 }; q.n.hidden = !free(r); q.n.style.transform = `translate(${r.x}px, ${r.y}px)`; if (!q.n.hidden) taken.push(r); });
    let left = 0;
    order.forEach((m, n) => {
      if (n === 8) summits();
      m.x = m.u * w; m.y = m.v * h;
      const chip = { x: m.x - m.w / 2, y: m.y - m.h / 2, w: m.w, h: m.h };
      const name = free(chip) && [[m.x - m.nw / 2, m.y + m.h / 2], [m.x + m.w / 2 + 2, m.y - 8], [m.x - m.w / 2 - m.nw - 2, m.y - 8], [m.x - m.nw / 2, m.y - m.h / 2 - 17]]
        .map(([x, y]) => ({ x, y, w: m.nw, h: 17 })).find(free);
      m.on = Boolean(name); m.a.hidden = !name; m.name.hidden = !name;
      if (!name) { left += 1; return; }
      taken.push(chip, name);
      m.a.style.transform = `translate(${chip.x}px, ${chip.y}px)`; m.name.style.transform = `translate(${name.x}px, ${name.y}px)`;
    });
    onLeft(left);
  }
  function drawNet() {
    queued = false;
    const d = Math.min(3, devicePixelRatio || 1);
    if (net.width !== Math.round(VW * d) || net.height !== Math.round(VH * d)) { net.width = Math.round(VW * d); net.height = Math.round(VH * d); }
    const c = net.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, net.width, net.height);
    if (!paths) return;
    const s = W * k; const fine = clamp(0.85 + (s / 1000) * 0.85, 1.15, 3.6);
    c.setTransform(s * d, 0, 0, s * d, tx * d, ty * d); c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = (fine + Math.min(2, fine)) / s; paths.runs.forEach(([, p]) => c.stroke(p));
    c.lineWidth = fine / s; paths.runs.forEach(([ink, p]) => { c.strokeStyle = ink; c.stroke(p); });
    c.strokeStyle = '#2b2f36'; c.lineWidth = Math.max(0.6, fine * 0.5) / s; c.stroke(paths.lifts);
    if (s > 900) { const r = (fine * 1.5) / s; c.lineWidth = (fine * 0.6) / s; c.fillStyle = '#fff'; paths.ends.forEach(([x, y]) => { c.beginPath(); c.rect(x - r, y - r, 2 * r, 2 * r); c.fill(); c.stroke(); }); }
  }
  function place() {
    tx = clamp(tx, VW - W * k, 0); ty = clamp(ty, Math.min(0, VH - H * k), 0);
    land.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`;
    layer.style.transform = `translate(${tx}px, ${ty}px)`;
    root.classList.toggle('near', k > least + 0.01);
    btn('out').disabled = k <= least + 0.01; btn('in').disabled = k >= MAX * least;
    if (W * k * (devicePixelRatio || 1) > 2000) paint(13);
    if (!queued) { queued = true; requestAnimationFrame(drawNet); }
  }
  function zoom(to, cx = VW / 2, cy = VH / 2) {
    const n = clamp(to, least, MAX * least);
    tx = cx - ((cx - tx) * n) / k; ty = cy - ((cy - ty) * n) / k; k = n;
    arrange(); place();
  }
  function measure() {
    if (!root.clientWidth) return;
    const cx = W ? (VW / 2 - tx) / (W * k) : 0.5; const cy = H ? (VH / 2 - ty) / (H * k) : 0.5; const was = k / least;
    VW = root.clientWidth; VH = root.clientHeight; W = VW; H = (W * F.outH) / F.w;
    least = Math.max(1, VH / H - 0.005); k = least * was; tx = VW / 2 - cx * W * k; ty = VH / 2 - cy * H * k;
    land.style.width = `${W}px`; land.style.height = `${H}px`;
    [...marks.flatMap((m) => [m.name, m.a]), ...peaks.map((q) => q.n)].forEach((n) => { n.hidden = false; });
    marks.forEach((m) => { m.nw = m.name.offsetWidth; m.w = m.a.offsetWidth; m.h = m.a.offsetHeight; }); peaks.forEach((q) => { q.w = q.n.offsetWidth; });
    arrange(); paint(12); place();
  }
  new ResizeObserver(measure).observe(root);
  document.fonts?.ready.then(measure);
  btn('in').addEventListener('click', () => zoom(k * 1.8));
  btn('out').addEventListener('click', () => zoom(k / 1.8 < least * 1.1 ? least : k / 1.8));
  const full = (on) => { root.classList.toggle('full', on); document.documentElement.classList.toggle('locked', on); btn('wide').setAttribute('aria-label', on ? 'Close full screen' : 'Full screen'); measure(); };
  btn('wide').addEventListener('click', () => full(!root.classList.contains('full')));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && root.classList.contains('full')) full(false); });

  // One finger moves a map that is zoomed in, two fingers zoom. At full size one finger still scrolls the page.
  const at = new Map(); let far = null; let travel = 0;
  const spot = (e) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const gap = () => { const [a, b] = [...at.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; if (!at.size) travel = 0; at.set(e.pointerId, spot(e)); if (at.size === 2) { far = gap(); travel = 99; } });
  addEventListener('pointermove', (e) => {
    const was = at.get(e.pointerId); if (!was) return;
    const p = spot(e); at.set(e.pointerId, p);
    if (at.size === 2) { const g = gap(); tx += g.x - far.x; ty += g.y - far.y; zoom((k * g.d) / Math.max(1, far.d), g.x, g.y); far = g; return; }
    travel += Math.hypot(p.x - was.x, p.y - was.y);
    if (k > least || root.classList.contains('full')) { tx += p.x - was.x; ty += p.y - was.y; place(); }
  });
  ['pointerup', 'pointercancel'].forEach((t) => addEventListener(t, (e) => at.delete(e.pointerId)));
  root.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); const p = spot(e); zoom(k * Math.exp(-e.deltaY / 120), p.x, p.y); }, { passive: false });
  root.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (travel > 8 && e.detail) return;
    let id;
    if (e.detail === 0) id = marks.find((q) => q.a === e.target)?.p.id; // keyboard
    else { const p = spot(e); const [best] = marks.filter((m) => m.on).map((m) => ({ m, d: Math.hypot(m.x + tx - p.x, m.y + ty - p.y) })).sort((a, b) => a.d - b.d); if (best?.d < 34) id = best.m.p.id; }
    if (id) { if (root.classList.contains('full')) full(false); onPick(id); }
  });

  return (read) => {
    marks.forEach((m) => { const { text, frost, label } = read(m.p.id); m.a.textContent = text; m.a.classList.toggle('thaw', !frost); m.a.setAttribute('aria-label', label); });
    root.classList.add('ready'); measure();
  };
}
