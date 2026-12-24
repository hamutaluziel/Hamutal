// Paints the ski map: real heights, seen from the south with the mountains standing up. Runs beside the page.
// The heights, runs and lifts are real. The trees and rock are drawn by height and steepness.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const step = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rnd = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (u, v) => { const i = Math.floor(u); const j = Math.floor(v); const a = u - i; const b = v - j; const p = a * a * (3 - 2 * a); const q = b * b * (3 - 2 * b);
  return (rnd(i, j) * (1 - p) + rnd(i + 1, j) * p) * (1 - q) + (rnd(i, j + 1) * (1 - p) + rnd(i + 1, j + 1) * p) * q; };

async function heights({ z, x0, y0, w, h }) {
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let ty = Math.floor(y0 / 256); ty * 256 < y0 + h; ty += 1) for (let tx = Math.floor(x0 / 256); tx * 256 < x0 + w; tx += 1) {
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
    const { w, h, top, outH, rise, m } = a; // top: room above the map in pixels. rise: pixels a metre lifts the ground
    const e = await heights(a);
    const open = clearings(a);
    const lift = (x, y) => { const i = clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1); return top + y - (e[i] - 1200) * rise; };
    const S = 26 / m; // 1 at the coarse size, 2 at the fine one

    const col = new Float32Array(w * h * 3);
    const tree = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      const i = y * w + x; const z = e[i];
      const gx = (e[y * w + Math.min(w - 1, x + 1)] - e[y * w + Math.max(0, x - 1)]) / (2 * m);
      const gy = (e[Math.min(h - 1, y + 1) * w + x] - e[Math.max(0, y - 1) * w + x]) / (2 * m);
      const slope = Math.hypot(gx, gy);
      const lit = clamp((gx * 0.72 * 1.35 - gy * 0.3 * 1.35 + 0.62) / Math.hypot(gx * 1.35, gy * 1.35, 1), 0, 1); // sun low in the west
      const u = x / S; const v = y / S;
      const grain = noise(u / 2.2, v / 2.2);
      const t = step(0.1, 0.78, lit + (grain - 0.5) * 0.06);
      let r = 112 + (255 - 112) * t; let g = 150 + (254 - 150) * t; let b = 205 + (250 - 205) * t; // blue shade to white snow
      // bare rock where it is too steep for snow to lie
      const rock = step(0.85, 1.35, slope + (noise(u / 3, z / 28) - 0.5) * 0.7) * step(1750, 2050, z);
      if (rock > 0) {
        const bed = 0.86 + 0.28 * noise(u / 14, z / 16); const q = (0.42 + 0.68 * t) * bed;
        r += (212 * q - r) * rock * 0.88; g += (192 * q - g) * rock * 0.88; b += ((172 + 34 * (1 - t)) * q - b) * rock * 0.88;
      }
      const clump = noise(u / 9, v / 9) * 0.6 + noise(u / 3.5, v / 3.5) * 0.4;
      const wood = (1 - step(1880, 2120, z + (clump - 0.5) * 260)) * step(0.1, 0.24, slope + (clump - 0.5) * 0.22) * (1 - step(0.95, 1.25, slope)) * (1 - open[i] / 255);
      tree[i] = wood * 255;
      const under = wood * 0.42; r += (96 - r) * under; g += (128 - g) * under; b += (142 - b) * under;
      const far = step(0.45, 0, y / h) * 0.24; r += (203 - r) * far; g += (225 - g) * far; b += (246 - b) * far; // air
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
    }

    const px = new Uint8ClampedArray(w * outH * 4);
    for (let y = 0; y < outH; y += 1) { const s = clamp(y / (top * 1.3), 0, 1); for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; px[i] = 122 + 98 * s; px[i + 1] = 182 + 54 * s; px[i + 2] = 232 + 19 * s; px[i + 3] = 255; } }
    const seen = new Uint8Array(w * h);
    for (let x = 0; x < w; x += 1) {
      let best = Infinity; let last = -1;
      for (let y = h - 1; y >= 0; y -= 1) {
        const i = y * w + x; const oy = top + y - (e[i] - 1200) * rise;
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
    const gap = S > 1.5 ? 3 : 2; const tall = S > 1.5 ? 9 : 5;
    const dot = (x, y, r, g, b, f) => { if (x < 0 || y < 0 || x >= w || y >= outH) return; const o = (y * w + x) * 4; px[o] += (r - px[o]) * f; px[o + 1] += (g - px[o + 1]) * f; px[o + 2] += (b - px[o + 2]) * f; };
    for (let j = 0; j < h; j += gap) for (let i = 0; i < w; i += gap) {
      const x = clamp(Math.floor(i + rnd(i, j) * gap), 0, w - 1); const y = clamp(Math.floor(j + rnd(j, i) * gap), 0, h - 1); const at = y * w + x;
      if (!seen[at] || tree[at] / 255 < 0.22 + rnd(i + 7, j + 3) * 0.62) continue;
      const oy = Math.round(lift(x, y)); const H = tall - 1 + Math.floor(rnd(x, y) * 3); const v = 0.85 + rnd(y, x) * 0.3; const far = step(0.45, 0, y / h) * 0.3;
      for (let q = 0; q < H; q += 1) { const half = (q / H) * (H * 0.3); for (let s = -Math.ceil(half); s <= Math.ceil(half); s += 1) { const f = clamp(half + 0.55 - Math.abs(s), 0, 1) * 0.92; if (!f) continue; const l = s < 0; const c = l ? [84, 122, 122] : [38, 66, 80]; dot(x + s, oy - H + 1 + q, (c[0] * v) + (190 - c[0] * v) * far, c[1] * v + (212 - c[1] * v) * far, c[2] * v + (232 - c[2] * v) * far, f); } }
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
