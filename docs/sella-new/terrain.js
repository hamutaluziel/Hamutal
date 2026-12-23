// The Sella group as a relief model, built from open elevation tiles (Mapzen terrarium, on AWS).
// Plain WebGL 2, drawn only when something changes.
const Z = 12;
const N = 2 ** Z;
const BOX = { w: 11.612, e: 11.958, n: 46.632, s: 46.452 };
const RISE = 1.35;
const FOV = (28 * Math.PI) / 180;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const mx = (lon) => ((lon + 180) / 360) * N * 256;
const my = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N * 256; };
const X0 = Math.floor(mx(BOX.w)); const Y0 = Math.floor(my(BOX.n));
const PW = Math.floor(mx(BOX.e)) - X0; const PH = Math.floor(my(BOX.s)) - Y0;
const KM = (40075.017 * Math.cos((46.54 * Math.PI) / 180)) / (N * 256); // one pixel, in km

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

async function heights() {
  const cv = document.createElement('canvas');
  cv.width = PW; cv.height = PH;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let ty = Math.floor(Y0 / 256); ty * 256 < Y0 + PH; ty += 1) {
    for (let tx = Math.floor(X0 / 256); tx * 256 < X0 + PW; tx += 1) {
      jobs.push(new Promise((ok, no) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => { c.drawImage(img, tx * 256 - X0, ty * 256 - Y0); ok(); };
        img.onerror = () => no(new Error('elevation'));
        img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`;
      }));
    }
  }
  await Promise.all(jobs);
  const d = c.getImageData(0, 0, PW, PH).data;
  const e = new Float32Array(PW * PH);
  for (let i = 0; i < e.length; i += 1) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return e;
}

// Snow, pale dolomite rock on the steep faces, snowy forest lower down. An illustration, not a snow map.
function paint(e) {
  const px = new Uint8ClampedArray(PW * PH * 4);
  const rnd = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (u, v) => {
    const i = Math.floor(u); const j = Math.floor(v); const a = u - i; const b = v - j;
    return (rnd(i, j) * (1 - a) + rnd(i + 1, j) * a) * (1 - b) + (rnd(i, j + 1) * (1 - a) + rnd(i + 1, j + 1) * a) * b;
  };
  const L = [-0.56, 0.62, -0.55];
  const m = KM * 1000;
  for (let y = 0; y < PH; y += 1) {
    for (let x = 0; x < PW; x += 1) {
      const i = y * PW + x;
      const gx = (e[y * PW + Math.min(PW - 1, x + 1)] - e[y * PW + Math.max(0, x - 1)]) / (2 * m);
      const gy = (e[Math.min(PH - 1, y + 1) * PW + x] - e[Math.max(0, y - 1) * PW + x]) / (2 * m);
      const slope = Math.hypot(gx, gy);
      const k = 1 / Math.hypot(gx * 1.3, gy * 1.3, 1);
      const light = clamp((-gx * 1.3 * L[0] + L[1] - gy * 1.3 * L[2]) * k, 0, 1);
      const t = smooth(0.12, 0.82, light);
      let r = 118 + t * 137; let g = 142 + t * 113; let b = 190 + t * 65;
      const trees = (1 - smooth(1880, 2120, e[i])) * smooth(0.12, 0.3, slope) * smooth(0.32, 0.55, noise(x / 9, y / 9) * 0.6 + noise(x / 3, y / 3) * 0.4) * 0.82;
      r += (62 + t * 62 - r) * trees; g += (86 + t * 62 - g) * trees; b += (112 + t * 48 - b) * trees;
      const rock = smooth(0.95, 1.6, slope) * smooth(1700, 2000, e[i]) * 0.92;
      r += (104 + t * 126 - r) * rock; g += (92 + t * 104 - g) * rock; b += (108 + t * 78 - b) * rock;
      px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = 255;
    }
  }
  return new ImageData(px, PW, PH);
}

const VS = `#version 300 es
in vec3 p; in vec2 uv; in float side; uniform mat4 m; uniform float dot_; out vec2 v; out float s;
void main(){ gl_Position = m * vec4(p,1.); gl_PointSize = dot_; v = uv; s = side; }`;
const FS = `#version 300 es
precision highp float; in vec2 v; in float s; uniform sampler2D t; uniform vec3 tint; uniform vec4 flat_; uniform vec3 wall; out vec4 o;
void main(){
  if (flat_.a > 0.) { vec2 q = gl_PointCoord - .5; if (dot(q,q) > .25) discard; o = vec4(flat_.rgb,1.); return; }
  vec3 c = texture(t, v).rgb; o = vec4(mix(c * tint, wall, step(.001, s) * (.55 + .45 * s)), 1.);
}`;

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };

// Without WebGL the same ground is shown from straight above.
function createFlat({ canvas, pins, places, tour, onPick }, e) {
  const g = canvas.getContext('2d');
  const art = document.createElement('canvas');
  art.width = PW; art.height = PH;
  art.getContext('2d').putImageData(paint(e), 0, 0);
  const spots = makePins(pins, places, onPick, (p) => [mx(p.lon) - X0, my(p.lat) - Y0]);
  const mid = { x: PW / 2, y: PH / 2 };
  let at = { ...mid }; let zoom = 1; let night = false; let selected = null; let queued = false;
  function draw() {
    queued = false;
    const W = canvas.clientWidth; const H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    const k = Math.min(W / PW, H / PH) * zoom;
    const hx = Math.min(PW / 2, W / 2 / k); const hy = Math.min(PH / 2, H / 2 / k);
    at = { x: clamp(at.x, hx, PW - hx), y: clamp(at.y, hy, PH - hy) };
    const to = ([x, y]) => [(x - at.x) * k + W / 2, (y - at.y) * k + H / 2];
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingQuality = 'high';
    const [ox, oy] = to([0, 0]);
    g.drawImage(art, ox, oy, PW * k, PH * k);
    if (night) { g.globalCompositeOperation = 'multiply'; g.fillStyle = '#8096d6'; g.fillRect(ox, oy, PW * k, PH * k); g.globalCompositeOperation = 'source-over'; }
    g.beginPath();
    tour.forEach((p, i) => { const q = to([mx(p.lon) - X0, my(p.lat) - Y0]); if (i) g.lineTo(...q); else g.moveTo(...q); });
    g.closePath(); g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = night ? '#ffb27d' : '#db5c1f'; g.stroke();
    layPins(spots, (s) => to(s.pos), W, H, selected);
  }
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  let held = null;
  canvas.addEventListener('pointerdown', (ev) => { held = [ev.clientX, ev.clientY]; canvas.setPointerCapture(ev.pointerId); });
  canvas.addEventListener('pointermove', (ev) => {
    if (!held) return;
    const k = Math.min(canvas.clientWidth / PW, canvas.clientHeight / PH) * zoom;
    at.x -= (ev.clientX - held[0]) / k; at.y -= (ev.clientY - held[1]) / k;
    held = [ev.clientX, ev.clientY]; ask();
  });
  ['pointerup', 'pointercancel'].forEach((n) => canvas.addEventListener(n, () => { held = null; }));
  new ResizeObserver(ask).observe(canvas);
  document.fonts?.ready.then(ask);
  const go = () => { const s = spots.find((q) => q.p.id === selected); if (s && zoom > 1) at = { x: s.pos[0], y: s.pos[1] }; ask(); };
  return {
    flat: true,
    set(v) { fillPins(spots, v, selected); ask(); },
    select(id) { selected = id; pressPins(spots, id); go(); },
    turn() {}, reset() { zoom = 1; at = { ...mid }; ask(); },
    zoom(k) { zoom = clamp(zoom * k, 1, 3.4); go(); },
    night(on) { night = on; ask(); },
    arrive() {},
  };
}

// Pins are ordinary buttons laid over the model.
function makePins(pins, places, onPick, pos) {
  return places.map((p) => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'pin';
    el.innerHTML = '<b></b><span></span>';
    el.addEventListener('click', () => onPick(p.id));
    pins.append(el);
    return { p, el, pos: pos(p), rank: 0 };
  });
}
function fillPins(spots, { values, tones, ranks }, selected) {
  spots.forEach((s) => {
    s.el.querySelector('b').textContent = values[s.p.id];
    s.el.querySelector('span').textContent = s.p.name;
    s.el.dataset.tone = tones[s.p.id];
    s.rank = ranks[s.p.id] + (s.p.id === selected ? 1000 : 0);
  });
}
function pressPins(spots, id) {
  spots.forEach((s) => { const on = s.p.id === id; s.el.setAttribute('aria-pressed', String(on)); s.rank = (s.rank % 1000) + (on ? 1000 : 0); });
}
// The most telling pins first. One that would cover another waits for a closer look.
function layPins(spots, to, W, H, selected) {
  const taken = [];
  [...spots].sort((a, b) => b.rank - a.rank).forEach((s) => {
    const [x, y] = to(s);
    const wide = s.el.offsetWidth || 60; const high = 44;
    const r = [x - wide / 2 - 2, y - high - 14, x + wide / 2 + 2, y - 10];
    const out = r[0] < 0 || r[2] > W || r[1] < 0 || r[3] > H;
    const hit = taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
    const show = !out && (!hit || s.p.id === selected);
    s.el.classList.toggle('off', !show);
    s.el.tabIndex = show ? 0 : -1;
    s.el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    if (show) taken.push(r);
  });
}

export async function createTerrain({ canvas, pins, places, tour, onPick }) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
  const e = await heights();
  if (!gl) return createFlat({ canvas, pins, places, tour, onPick }, e);
  const base = 0.9 * RISE;
  const cx = PW / 2; const cy = PH / 2;
  const hAt = (x, y) => e[clamp(Math.round(y), 0, PH - 1) * PW + clamp(Math.round(x), 0, PW - 1)] / 1000;
  const at = (lat, lon, up = 0) => { const x = mx(lon) - X0; const y = my(lat) - Y0; return [(x - cx) * KM, hAt(x, y) * RISE + up, (y - cy) * KM]; };

  // The surface, then four walls so it reads as a cut block.
  const S = 3; const gw = Math.floor((PW - 1) / S) + 1; const gh = Math.floor((PH - 1) / S) + 1;
  const v = []; const idx = [];
  for (let j = 0; j < gh; j += 1) for (let i = 0; i < gw; i += 1) { const x = i * S; const y = j * S; v.push((x - cx) * KM, hAt(x, y) * RISE, (y - cy) * KM, (x + 0.5) / PW, (y + 0.5) / PH, 0); }
  for (let j = 0; j < gh - 1; j += 1) for (let i = 0; i < gw - 1; i += 1) { const a = j * gw + i; idx.push(a, a + gw, a + 1, a + 1, a + gw, a + gw + 1); }
  const wall = (cells, shade) => {
    let prev = -1;
    cells.forEach(([i, j]) => {
      const x = i * S; const y = j * S; const n = v.length / 6;
      v.push((x - cx) * KM, hAt(x, y) * RISE, (y - cy) * KM, 0, 0, shade, (x - cx) * KM, base, (y - cy) * KM, 0, 0, shade);
      if (prev >= 0) idx.push(prev, prev + 1, n, n, prev + 1, n + 1);
      prev = n;
    });
  };
  const col = [...Array(gw).keys()]; const row = [...Array(gh).keys()];
  wall(col.map((i) => [i, gh - 1]), 1); wall(col.map((i) => [i, 0]), 1);
  wall(row.map((j) => [0, j]), 0.6); wall(row.map((j) => [gw - 1, j]), 0.6);
  const count = idx.length;

  // The tour, laid over the ground from stop to stop.
  const line = [];
  tour.forEach((p, k) => {
    const q = tour[(k + 1) % tour.length];
    const steps = Math.ceil(Math.hypot((q.lat - p.lat) * 111, (q.lon - p.lon) * 76) / 0.09);
    for (let s = 0; s < steps; s += 1) { const f = s / steps; line.push(...at(p.lat + (q.lat - p.lat) * f, p.lon + (q.lon - p.lon) * f, 0.05), 0, 0, 0); }
  });

  const prog = gl.createProgram();
  [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(([type, src]) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  });
  gl.linkProgram(prog); gl.useProgram(prog);
  const U = Object.fromEntries(['m', 'tint', 'flat_', 'wall', 'dot_'].map((n) => [n, gl.getUniformLocation(prog, n)]));
  const vao = (data, index) => {
    const a = gl.createVertexArray(); gl.bindVertexArray(a);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    [['p', 3, 0], ['uv', 2, 12], ['side', 1, 20]].forEach(([n, c, o]) => { const l = gl.getAttribLocation(prog, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, c, gl.FLOAT, false, 24, o); });
    if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW); }
    return a;
  };
  const land = vao(v, idx); const path = vao(line);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paint(e));
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  gl.enable(gl.DEPTH_TEST);

  const home = { yaw: -0.32, pitch: 0.86, zoom: 1, tx: 0.6, tz: 0.3 };
  const cam = { ...home };
  let night = false; let queued = false; let selected = null;

  const spots = makePins(pins, places, onPick, (p) => at(p.lat, p.lon, 0.12));

  function draw() {
    queued = false;
    const W = canvas.clientWidth; const H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    const aspect = W / H; const f = 1 / Math.tan(FOV / 2);
    const dist = Math.max((15.4 * f) / aspect, 9.8 * f) / cam.zoom;
    const near = 1; const far = 200;
    const P = new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
    const sy = Math.sin(cam.yaw); const cyw = Math.cos(cam.yaw); const sp = Math.sin(cam.pitch); const cp = Math.cos(cam.pitch);
    const rot = new Float32Array([cyw, sp * sy, -cp * sy, 0, 0, cp, sp, 0, sy, -sp * cyw, cp * cyw, 0, 0, 0, 0, 1]);
    const T1 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -cam.tx, -2.1 * RISE, -cam.tz, 1]);
    const T2 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -dist, 1]);
    const M = mul(P, mul(T2, mul(rot, T1)));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(U.m, false, M);
    gl.uniform3fv(U.tint, night ? [0.5, 0.59, 0.84] : [1, 1, 1]);
    gl.uniform3fv(U.wall, night ? [0.17, 0.23, 0.38] : [0.66, 0.74, 0.86]);
    gl.uniform4f(U.flat_, 0, 0, 0, 0);
    gl.bindVertexArray(land); gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    gl.uniform4f(U.flat_, ...(night ? [1, 0.7, 0.49] : [0.86, 0.36, 0.12]), 1);
    gl.uniform1f(U.dot_, 3.2 * dpr * Math.min(1.6, cam.zoom));
    gl.bindVertexArray(path); gl.drawArrays(gl.POINTS, 0, line.length / 6);

    layPins(spots, ({ pos: [a, b, c] }) => {
      const q = [0, 1, 3].map((n) => M[n] * a + M[4 + n] * b + M[8 + n] * c + M[12 + n]);
      return [(q[0] / q[2] * 0.5 + 0.5) * W, (0.5 - q[1] / q[2] * 0.5) * H];
    }, W, H, selected);
  }
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };

  let anim = 0;
  function ease(to, ms = 700) {
    cancelAnimationFrame(anim);
    if (calm.matches) { Object.assign(cam, to); ask(); return; }
    const from = { ...cam }; const t0 = performance.now();
    const step = (t) => {
      const k = clamp((t - t0) / ms, 0, 1); const q = 1 - (1 - k) ** 3;
      Object.keys(to).forEach((n) => { cam[n] = from[n] + (to[n] - from[n]) * q; });
      draw();
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  let held = null;
  canvas.addEventListener('pointerdown', (ev) => { cancelAnimationFrame(anim); held = [ev.clientX, ev.clientY]; canvas.setPointerCapture(ev.pointerId); });
  canvas.addEventListener('pointermove', (ev) => {
    if (!held) return;
    cam.yaw += (ev.clientX - held[0]) * 0.006;
    if (ev.pointerType === 'mouse') cam.pitch = clamp(cam.pitch + (ev.clientY - held[1]) * 0.004, 0.42, 1.35);
    held = [ev.clientX, ev.clientY]; ask();
  });
  ['pointerup', 'pointercancel'].forEach((n) => canvas.addEventListener(n, () => { held = null; }));
  new ResizeObserver(ask).observe(canvas);
  document.fonts?.ready.then(ask);
  ask();

  return {
    set(v) { fillPins(spots, v, selected); ask(); },
    select(id) {
      selected = id;
      pressPins(spots, id);
      const s = spots.find((q) => q.p.id === id);
      if (s && cam.zoom > 1.05) ease({ tx: s.pos[0], tz: s.pos[2] }); else ask();
    },
    turn: (d) => ease({ yaw: cam.yaw + d }, 450),
    zoom(k) {
      const zoom = clamp(cam.zoom * k, 1, 3.4);
      const s = spots.find((q) => q.p.id === selected);
      ease(zoom <= 1.05 ? { zoom: 1, tx: home.tx, tz: home.tz } : { zoom, ...(s ? { tx: s.pos[0], tz: s.pos[2] } : {}) }, 450);
    },
    reset: () => ease({ ...home }),
    night(on) { night = on; ask(); },
    arrive() { if (!calm.matches) { cam.yaw = home.yaw + 0.7; ease({ yaw: home.yaw }, 1600); } },
  };
}
