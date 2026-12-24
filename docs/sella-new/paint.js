// Paints the ski map: real heights, seen from the east with the mountains standing up. Runs beside the page.
// The heights, runs and lifts are real. The trees, rock and roofs are drawn by height and steepness.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const step = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rnd = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (u, v) => { const i = Math.floor(u); const j = Math.floor(v); const a = u - i; const b = v - j; const p = a * a * (3 - 2 * a); const q = b * b * (3 - 2 * b);
  return (rnd(i, j) * (1 - p) + rnd(i + 1, j) * p) * (1 - q) + (rnd(i, j + 1) * (1 - p) + rnd(i + 1, j + 1) * p) * q; };

async function heights({ z, x0, y0, sw, sh, w, h }) {
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  c.imageSmoothingEnabled = false; c.setTransform(0, 1, -1, 0, sh, 0); // west goes to the back
  const jobs = [];
  for (let ty = Math.floor(y0 / 256); ty * 256 < y0 + sh; ty += 1) for (let tx = Math.floor(x0 / 256); tx * 256 < x0 + sw; tx += 1) {
    jobs.push((async () => {
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`);
      if (!r.ok) throw new Error('elevation');
      c.drawImage(await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), tx * 256 - x0, ty * 256 - y0);
    })());
  }
  await Promise.all(jobs);
  const d = c.getImageData(0, 0, w, h).data; const e = new Float32Array(w * h);
  for (let i = 0; i < e.length; i += 1) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return e;
}

// Where nobody planted a tree: on the runs, under the lifts, in the villages. All in source pixels.
function clearings({ w, h, runs, lifts, towns, m }) {
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#fff';
  const draw = (list, metres) => { c.lineWidth = Math.max(1.5, metres / m); c.beginPath(); list.forEach((l) => l.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))); c.stroke(); };
  draw(runs, 75); draw(lifts, 28);
  towns.forEach(([x, y]) => { const r = 650 / m; const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); });
  const d = c.getImageData(0, 0, w, h).data; const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i += 1) out[i] = d[i * 4 + 3];
  return out;
}

onmessage = async ({ data: a }) => {
  try {
    const { w, h, top, outH, rise, m, G } = a; // top: room above the map in pixels. rise: pixels a metre lifts the ground
    const e = await heights(a);
    const open = clearings(a);
    const lift = (x, y) => { const i = clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1); return top + G[clamp(Math.round(y), 0, h - 1)] - (e[i] - 1200) * rise; };
    const S = 26 / m; const big = S > 1.5; // 1 at the coarse size, 2 at the fine one

    // Real shadows: the sun stands in the south, and every ridge throws its shadow north.
    const cast = new Float32Array(w * h); const drop = 0.5 * m;
    for (let y = 0; y < h; y += 1) { let sh = -1; for (let x = 0; x < w; x += 1) { const i = y * w + x; sh = Math.max(sh - drop, e[i]); cast[i] = step(4, 70, sh - e[i]); } }
    // How high the ground stands over what is around it: hollows go darker, crests lighter.
    const R = Math.round(420 / m); const wide = new Float32Array(w * h); const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y += 1) { let q = 0; for (let x = -R; x < w; x += 1) { q += e[y * w + Math.min(w - 1, x + R)] - (x - R - 1 >= -R ? e[y * w + Math.max(0, x - R - 1)] : 0); if (x >= 0) tmp[y * w + x] = q / Math.min(2 * R + 1, x + R + R + 1); } }
    for (let x = 0; x < w; x += 1) { const P = new Float64Array(h + 1); for (let y = 0; y < h; y += 1) P[y + 1] = P[y] + tmp[y * w + x]; for (let y = 0; y < h; y += 1) { const p = Math.max(0, y - R); const q = Math.min(h, y + R + 1); wide[y * w + x] = (P[q] - P[p]) / (q - p); } }

    const col = new Float32Array(w * h * 3); const tree = new Uint8Array(w * h);
    const air = (y) => step(0.42, 0.02, y / h) * 0.55;
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const i = y * w + x; const z = e[i];
      const n1 = big ? 2 : 1;
      const gx = (e[y * w + Math.min(w - 1, x + n1)] - e[y * w + Math.max(0, x - n1)]) / (2 * n1 * m);
      const gy = (e[Math.min(h - 1, y + n1) * w + x] - e[Math.max(0, y - n1) * w + x]) / (2 * n1 * m);
      const slope = Math.hypot(gx, gy);
      const u = x / S; const v = y / S;
      const grain = noise(u / 3, v / 3);
      const stand = clamp((z - wide[i]) / 260, -1, 1);
      let lit = clamp((gx * 0.9 - gy * 0.5 + 0.66) / Math.hypot(gx * 1.2, gy * 1.2, 1), 0, 1);
      lit = clamp(lit * (1 - 0.6 * cast[i]) + stand * 0.1 + (grain - 0.5) * 0.05, 0, 1);
      const t = step(0.02, 0.8, lit);
      // snow: clear blue in the shade, a little warm in the sun
      let r = 104 + 151 * t; let g = 146 + 107 * t; let b = 205 + 43 * t;
      // dolomite: terracotta in the sun, plum in the shade, with ledges that hold snow
      const streak = noise(u / 1.6, z / 90) * 0.6 + noise(u / 5, z / 160) * 0.4; const bed = noise(u / 24, z / 26);
      const rock = step(0.7, 1.15, slope + (streak - 0.5) * 0.4 + (bed - 0.5) * 0.3) * step(1750, 2000, z);
      if (rock > 0) {
        const q = 0.8 + 0.3 * streak + 0.18 * (bed - 0.5); const k = rock * 0.96;
        r += ((104 + 118 * t) * q - r) * k; g += ((66 + 78 * t) * q - g) * k; b += ((74 + 36 * t) * q - b) * k;
      }
      const clump = noise(u / 14, v / 14) * 0.6 + noise(u / 5, v / 5) * 0.4;
      const wood = (1 - step(1800, 2060, z + (clump - 0.5) * 340)) * step(0.14, 0.32, slope + (clump - 0.5) * 0.45) * (1 - step(0.95, 1.3, slope)) * (1 - open[i] / 255);
      tree[i] = wood * 255;
      const under = wood * 0.4; r += (128 - r) * under; g += (158 - g) * under; b += (190 - b) * under;
      const far = air(y); r += (150 - r) * far; g += (190 - g) * far; b += (226 - b) * far;
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
    }

    const px = new Uint8ClampedArray(w * outH * 4);
    // A winter sky: deep blue above, pale at the horizon, with a thin veil of cloud.
    const line = top * 0.78;
    for (let y = 0; y < outH; y += 1) { const q = clamp(y / line, 0, 1); const k = q * q * (0.55 + 0.45 * q); for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4; const veil = step(0.52, 0.95, noise(x / S / 130 + 3, y / S / 13) * 0.6 + noise(x / S / 42, y / S / 7) * 0.4) * step(0.15, 0.6, q) * 0.22;
      const c = [11 + 172 * k, 79 + 140 * k, 148 + 90 * k]; for (let n = 0; n < 3; n += 1) px[i + n] = c[n] + ([232, 239, 245][n] - c[n]) * veil + (rnd(x, y) - 0.5) * 2; px[i + 3] = 255; } }
    const seen = new Uint8Array(w * h);
    for (let x = 0; x < w; x += 1) {
      let best = Infinity; let last = -1;
      for (let y = h - 1; y >= 0; y -= 1) {
        const i = y * w + x; const oy = top + G[y] - (e[i] - 1200) * rise;
        if (oy >= best) { last = i; continue; }
        seen[i] = 1;
        const from = Math.max(0, Math.ceil(oy)); const to = Math.min(outH, best === Infinity ? outH : Math.ceil(best)); const span = Math.max(1, best - oy);
        for (let q = from; q < to; q += 1) {
          const k = last < 0 || best === Infinity ? 0 : clamp((q - oy) / span, 0, 1); const o = (q * w + x) * 4;
          for (let n = 0; n < 3; n += 1) px[o + n] = col[i * 3 + n] * (1 - k) + (last < 0 ? 0 : col[last * 3 + n]) * k;
        }
        best = oy; last = i;
      }
    }

    // Small firs, back to front, each with a lit side and a shaded side.
    const gap = 2; const tall = big ? 7 : 4;
    const dot = (x, y, r, g, b, f) => { if (x < 0 || y < 0 || x >= w || y >= outH) return; const o = (y * w + x) * 4; px[o] += (r - px[o]) * f; px[o + 1] += (g - px[o + 1]) * f; px[o + 2] += (b - px[o + 2]) * f; };
    const towns = a.towns.map(([x, y]) => ({ x, y, r: 560 / m }));
    for (let j = 0; j < h; j += gap) for (let i = 0; i < w; i += gap) {
      const x = clamp(Math.floor(i + rnd(i, j) * gap), 0, w - 1); const y = clamp(Math.floor(j + rnd(j, i) * gap), 0, h - 1); const at = y * w + x;
      if (!seen[at]) continue;
      const oy = Math.round(lift(x, y)); const far = air(y);
      const near = towns.find((q) => Math.hypot(q.x - x, q.y - y) < q.r);
      if (near) { // a few roofs where the valley floor is flat
        const d = Math.hypot(near.x - x, near.y - y) / near.r; const flat = Math.abs(e[at] - e[Math.min(h - 1, y + 2) * w + x]) / (2 * m);
        if (flat < 0.3 && rnd(x * 3, y * 5) < (1 - d) * (big ? 0.12 : 0.3)) { const n = big ? 3 : 2; for (let q = 0; q < n; q += 1) for (let s = 0; s < n; s += 1) { const c = q === 0 ? [236, 236, 236] : s < n - 1 ? [168, 122, 84] : [104, 74, 60]; dot(x + s, oy - n + q, ...c, 0.95); } continue; }
      }
      if (tree[at] / 255 < 0.2 + rnd(i + 7, j + 3) * (big ? 1.0 : 0.95)) continue;
      const H = tall - 1 + Math.floor(rnd(x, y) * 3); const sun = 1 - cast[at] * 0.35; const v = (0.82 + rnd(y, x) * 0.36) * sun;
      for (let q = 0; q < H; q += 1) { const half = (q / H) * H * 0.27; for (let s = -Math.ceil(half); s <= Math.ceil(half); s += 1) {
        const f = clamp(half + 0.5 - Math.abs(s), 0, 1) * 0.9; if (!f) continue; const c = s < 0 ? [122, 146, 156] : [58, 88, 110];
        dot(x + s, oy - H + 1 + q, c[0] * v + (160 - c[0] * v) * far, c[1] * v + (184 - c[1] * v) * far, c[2] * v + (208 - c[2] * v) * far, f); } }
    }

    const lines = (list) => list.map((l) => { const out = [];
      l.forEach((p, i) => { if (!i) { out.push([p[0], lift(p[0], p[1])]); return; } const o = l[i - 1]; const n = Math.max(1, Math.ceil(Math.hypot(p[0] - o[0], p[1] - o[1]) / (90 / m))); for (let q = 1; q <= n; q += 1) { const x = o[0] + ((p[0] - o[0]) * q) / n; const y = o[1] + ((p[1] - o[1]) * q) / n; out.push([x, lift(x, y)]); } });
      return out; });
    // A summit's name belongs on the highest ground near it.
    const summit = ([x, y]) => { const r = Math.ceil(700 / m); let hi = -1; let sx = x; let sy = y; for (let j = Math.max(0, Math.round(y - r)); j <= Math.min(h - 1, y + r); j += 1) for (let i = Math.max(0, Math.round(x - r)); i <= Math.min(w - 1, x + r); i += 1) if (e[j * w + i] > hi) { hi = e[j * w + i]; sx = i; sy = j; } return [sx, lift(sx, sy)]; };
    const bitmap = await createImageBitmap(new ImageData(px, w, outH));
    postMessage({ bitmap, groups: a.groups.map(lines), lifts: a.lifts.map((l) => l.map(([x, y]) => [x, lift(x, y)])), spots: a.spots.map(([x, y]) => [x, lift(x, y)]), peaks: a.peaks.map(summit) }, [bitmap]);
  } catch (err) { postMessage({ error: String(err) }); }
};
