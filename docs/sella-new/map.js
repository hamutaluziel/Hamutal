// The whole area on one map: real relief, and the temperature of every place where it stands.
import { PLACES } from './places.js?v=18';

const Z = 12; const N = 256 * 2 ** Z;
const BOX = { w: 11.604, e: 11.966, n: 46.642, s: 46.446 };
const mx = (lon) => ((lon + 180) / 360) * N;
const my = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N; };
const X0 = Math.floor(mx(BOX.w)); const Y0 = Math.floor(my(BOX.n));
const PW = Math.floor(mx(BOX.e)) - X0; const PH = Math.floor(my(BOX.s)) - Y0;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MAX = 5;

// Whose name goes first when there is no room for all of them.
const FIRST = ['selva', 'corvara', 'canazei', 'arabba', 'ortisei', 'seceda', 'alpedisiusi', 'passosella', 'badia', 'portavescovo', 'cristina', 'sancassiano', 'pordoi', 'lavilla', 'boe', 'colfosco', 'campitello', 'campolongo'];
const PEAKS = [['Sella', 46.514, 11.829], ['Sassolungo', 46.523, 11.734]];

async function relief(canvas) {
  canvas.width = PW; canvas.height = PH;
  const read = document.createElement('canvas'); read.width = PW; read.height = PH;
  const c = read.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let ty = Math.floor(Y0 / 256); ty * 256 < Y0 + PH; ty += 1) for (let tx = Math.floor(X0 / 256); tx * 256 < X0 + PW; tx += 1) {
    jobs.push(new Promise((ok, no) => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { c.drawImage(img, tx * 256 - X0, ty * 256 - Y0); ok(); };
      img.onerror = () => no(new Error('elevation'));
      img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`;
    }));
  }
  await Promise.all(jobs);
  const d = c.getImageData(0, 0, PW, PH).data;
  const e = new Float32Array(PW * PH);
  for (let i = 0; i < e.length; i += 1) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  const m = 2 * (40075017 * Math.cos((46.54 * Math.PI) / 180)) / N;
  const px = new Uint8ClampedArray(PW * PH * 4);
  for (let y = 0; y < PH; y += 1) for (let x = 0; x < PW; x += 1) {
    const i = y * PW + x;
    const gx = (e[y * PW + Math.min(PW - 1, x + 1)] - e[y * PW + Math.max(0, x - 1)]) / m;
    const gy = (e[Math.min(PH - 1, y + 1) * PW + x] - e[Math.max(0, y - 1) * PW + x]) / m;
    const light = clamp((0.62 + gx * 0.5 + gy * 0.5) / Math.hypot(gx, gy, 1), 0, 1) / 0.88; // sun from the north-west
    const shade = clamp(1 - light, 0, 1) ** 0.9 * 0.85;
    const low = clamp((1900 - e[i]) / 700, 0, 1); // the valleys are a little green
    const f = (hi, lo, dark) => (hi + (lo - hi) * low) * (1 - shade) + dark * shade;
    px[i * 4] = f(250, 214, 92); px[i * 4 + 1] = f(252, 230, 120); px[i * 4 + 2] = f(251, 220, 112); px[i * 4 + 3] = 255;
  }
  canvas.getContext('2d').putImageData(new ImageData(px, PW, PH), 0, 0);
}

export function createMap(root, { onPick, onLeft }) {
  const el = (tag, cls, text = '') => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n; };
  const canvas = el('canvas', 'land'); canvas.setAttribute('aria-hidden', 'true');
  const layer = el('div', 'marks');
  root.prepend(canvas, layer);
  root.style.aspectRatio = `${PW} / ${PH}`;
  relief(canvas).then(() => canvas.classList.add('drawn'), () => {});

  const marks = PLACES.map((p) => {
    const a = el('a', 'temp'); a.href = `#${p.id}`; a.draggable = false;
    const name = el('span', 'spot', p.name); name.setAttribute('aria-hidden', 'true');
    layer.append(name, a);
    return { p, a, name, u: (mx(p.lon) - X0) / PW, v: (my(p.lat) - Y0) / PH, w: 34, h: 24 };
  });
  const peaks = PEAKS.map(([t, lat, lon]) => { const n = el('span', 'spot peak', t); n.setAttribute('aria-hidden', 'true'); layer.append(n); return { n, u: (mx(lon) - X0) / PW, v: (my(lat) - Y0) / PH }; });
  const order = [...marks].sort((a, b) => (FIRST.indexOf(a.p.id) + 1 || 99) - (FIRST.indexOf(b.p.id) + 1 || 99));

  let W = 0; let H = 0; let k = 1; let tx = 0; let ty = 0;
  const hit = (a, b, g = 3) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;

  // Every number stands at its true place and carries its name. What has no room waits for a closer look.
  function arrange() {
    const w = W * k; const h = H * k; const taken = [];
    const free = (r) => r.x > 4 && r.y > 4 && r.x + r.w < w - 4 && r.y + r.h < h - 4 && !taken.some((t) => hit(r, t));
    let left = 0;
    order.forEach((m) => {
      m.x = m.u * w; m.y = m.v * h;
      const chip = { x: m.x - m.w / 2, y: m.y - m.h / 2, w: m.w, h: m.h };
      const name = free(chip) && [[m.x - m.nw / 2, m.y + m.h / 2], [m.x + m.w / 2 + 2, m.y - 8], [m.x - m.w / 2 - m.nw - 2, m.y - 8], [m.x - m.nw / 2, m.y - m.h / 2 - 17]]
        .map(([x, y]) => ({ x, y, w: m.nw, h: 17 })).find(free);
      m.on = Boolean(name); m.a.hidden = !name; m.name.hidden = !name;
      if (!name) { left += 1; return; }
      taken.push(chip, name);
      m.a.style.transform = `translate(${chip.x}px, ${chip.y}px)`; m.name.style.transform = `translate(${name.x}px, ${name.y}px)`;
    });
    peaks.forEach((q) => { const r = { x: q.u * w - q.w / 2, y: q.v * h - 9, w: q.w, h: 18 }; q.n.hidden = !free(r); q.n.style.transform = `translate(${r.x}px, ${r.y}px)`; });
    onLeft(left);
  }
  function place() {
    tx = clamp(tx, W - W * k, 0); ty = clamp(ty, H - H * k, 0);
    canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`;
    layer.style.transform = `translate(${tx}px, ${ty}px)`;
    root.classList.toggle('near', k > 1);
    root.querySelector('.out').disabled = k <= 1; root.querySelector('.in').disabled = k >= MAX;
  }
  function zoom(to, cx = W / 2, cy = H / 2) {
    const n = clamp(to, 1, MAX);
    tx = cx - ((cx - tx) * n) / k; ty = cy - ((cy - ty) * n) / k; k = n;
    arrange(); place();
  }
  function measure() {
    if (!root.clientWidth) return;
    const kx = W ? tx / W : 0; const ky = H ? ty / H : 0;
    W = root.clientWidth; H = root.clientHeight; tx = kx * W; ty = ky * H;
    [...marks.flatMap((m) => [m.name, m.a]), ...peaks.map((q) => q.n)].forEach((n) => { n.hidden = false; });
    marks.forEach((m) => { m.nw = m.name.offsetWidth; m.w = m.a.offsetWidth; m.h = m.a.offsetHeight; }); peaks.forEach((q) => { q.w = q.n.offsetWidth; });
    arrange(); place();
  }
  new ResizeObserver(measure).observe(root);
  document.fonts?.ready.then(measure);
  root.querySelector('.in').addEventListener('click', () => zoom(k * 1.8));
  root.querySelector('.out').addEventListener('click', () => zoom(k / 1.8 < 1.1 ? 1 : k / 1.8));

  // One finger moves a map that is zoomed in, two fingers zoom. At full size one finger still scrolls the page.
  const at = new Map(); let far = 0; let travel = 0;
  const spot = (e) => { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const gap = () => { const [a, b] = [...at.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; if (!at.size) travel = 0; at.set(e.pointerId, spot(e)); if (at.size === 2) { far = gap(); travel = 99; } });
  addEventListener('pointermove', (e) => {
    const was = at.get(e.pointerId); if (!was) return;
    const p = spot(e); at.set(e.pointerId, p);
    if (at.size === 2) { const g = gap(); tx += g.x - far.x; ty += g.y - far.y; zoom((k * g.d) / Math.max(1, far.d), g.x, g.y); far = g; return; }
    travel += Math.hypot(p.x - was.x, p.y - was.y);
    if (k > 1) { tx += p.x - was.x; ty += p.y - was.y; place(); }
  });
  ['pointerup', 'pointercancel'].forEach((t) => addEventListener(t, (e) => at.delete(e.pointerId)));
  root.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); const p = spot(e); zoom(k * Math.exp(-e.deltaY / 120), p.x, p.y); }, { passive: false });
  root.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (travel > 8) return;
    if (e.detail === 0) { const m = marks.find((q) => q.a === e.target); if (m) onPick(m.p.id); return; } // keyboard
    const p = spot(e);
    const [best] = marks.filter((m) => m.on).map((m) => ({ m, d: Math.hypot(m.x + tx - p.x, m.y + ty - p.y) })).sort((a, b) => a.d - b.d);
    if (best.d < 34) onPick(best.m.p.id);
  });

  return (read) => {
    marks.forEach((m) => { const { text, frost, label } = read(m.p.id); m.a.textContent = text; m.a.classList.toggle('thaw', !frost); m.a.setAttribute('aria-label', label); });
    root.classList.add('ready'); measure();
  };
}
