// The camera viewer: look around, zoom, and turn the hours back on cameras that keep their frames.
const API = 'https://api.panomax.com/1.0/cams/';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const pad = (s) => String(s).padStart(2, '0');

export const romeToday = (shift = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + shift * 86400e3));
const bucket = () => Math.floor(Date.now() / 300e3); // a new picture address every 5 minutes

const frameUrl = (cam, f, size) => `https://panodata${f.storage}.panomax.com/cams/${cam.pano}/${f.date.replace(/-/g, '/')}/${f.time.replace(/:/g, '-')}_${size}.jpg`;

// The frame list is the only honest clock: Panomax's short "recent" address can hand out an old picture.
const seqs = new Map();
function frames(cam) {
  const kept = seqs.get(cam.id);
  if (kept && Date.now() - kept.at < 240e3) return kept.list;
  const list = (async () => {
    const res = await fetch(`${API}${cam.pano}/images/sequence`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { days = [] } = await res.json();
    const all = days.slice(-2).flatMap((d) => (d.images || []).filter((i) => i.available)
      .map((i) => ({ date: d.date, time: i.time, storage: d.storage, ms: Date.parse(`${d.date}T${i.time}Z`) })));
    if (!all.length) throw new Error('no frames');
    return all.filter((f) => all.at(-1).ms - f.ms <= 86400e3);
  })();
  seqs.set(cam.id, { at: Date.now(), list });
  list.catch(() => seqs.delete(cam.id));
  return list;
}
const labelOf = (f) => {
  const day = f.date === romeToday() ? '' : f.date === romeToday(-1) ? 'Yesterday ' : `${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${f.date}T12:00Z`))} `;
  return `${day}${f.time.slice(0, 5)}`;
};
// The newest picture of a camera in a small size, with its time where the camera tells it.
export async function newest(cam, size = 'small') {
  if (cam.kind !== 'round') return { src: `${cam.src}?t=${bucket()}`, time: '' };
  const f = (await frames(cam)).at(-1);
  return { src: frameUrl(cam, f, size === 'tile' ? 'reduced' : 'optimized'), time: labelOf(f) };
}

const loadImg = (src) => new Promise((ok, no) => {
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.onload = () => ok(img);
  img.onerror = () => no(new Error('picture'));
  img.src = src;
});

// One frame an hour over the last day, newest first.
export async function hourly(cam) {
  const seen = new Set();
  const all = await frames(cam);
  const now = all.at(-1);
  const same = (f) => f.date === now.date && f.time.slice(0, 2) === now.time.slice(0, 2);
  return all.filter((f) => f === now || !same(f)).filter((f) => { const k = f.date + f.time.slice(0, 2); if (seen.has(k)) return false; seen.add(k); return true; })
    .reverse().slice(0, 24).map((f) => ({ ms: f.ms, hour: f.time.slice(0, 2), label: labelOf(f), src: frameUrl(cam, f, 'optimized') }));
}

export function createViewer(root, { onFull }) {
  const $ = (s) => root.querySelector(s);
  const stage = $('.stage');
  const range = $('#hours');
  const timeOut = $('#frame-time');
  const play = $('#play');
  const live = $('#live');
  const status = $('#cam-status');
  const zoomBtn = $('#zoom');

  let cam = null;
  let list = [];
  let layer = null;
  let ratio = 1;
  let x = 0; let y = 0; let z = 1; let w = 0; let h = 0;
  let turn = 0; // guards against late answers
  let playing = false;

  const box = () => ({ W: stage.clientWidth, H: stage.clientHeight });
  function size() {
    const { W, H } = box();
    h = Math.max(H, W / ratio) * z;
    w = h * ratio;
  }
  function place() {
    if (!layer) return;
    const { W, H } = box();
    if (cam.kind === 'round') x = ((x % w) + w) % w; else x = Math.min(Math.max(x, 0), Math.max(0, w - W));
    y = Math.min(Math.max(y, 0), Math.max(0, h - H));
    layer.style.height = `${h}px`;
    layer.style.transform = `translate3d(${-x}px,${-y}px,0)`;
  }
  function lookAt(f) { size(); x = f * w - box().W / 2; y = (h - box().H) / 2; place(); }

  function put(img, soft) {
    const next = document.createElement('div');
    next.className = 'layer';
    const r = img.naturalWidth / img.naturalHeight;
    const same = layer && Math.abs(r - ratio) < 0.02;
    next.append(img);
    if (cam.kind === 'round') { const twin = img.cloneNode(); twin.alt = ''; next.append(twin); }
    img.alt = '';
    const old = layer;
    layer = next;
    ratio = r;
    stage.append(next);
    if (same) { size(); place(); } else lookAt(cam.look);
    if (soft && old && !calm.matches) {
      next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: 'ease-out' }).finished.finally(() => old.remove());
    } else old?.remove();
    stage.classList.remove('waiting');
  }

  function tellTime() {
    const f = list[+range.value];
    if (!f) return;
    const label = labelOf(f);
    const end = +range.value === list.length - 1;
    timeOut.textContent = label;
    range.setAttribute('aria-valuetext', label);
    range.style.setProperty('--at', `${(range.value / Math.max(1, list.length - 1)) * 100}%`);
    live.hidden = end;
  }

  function ticks() {
    const el = $('.ticks');
    el.replaceChildren();
    if (!list.length) return;
    const every = el.clientWidth < 520 ? 6 : 3;
    list.forEach((f, i) => {
      const hour = +f.time.slice(0, 2);
      if (hour % every || (i && list[i - 1].time.slice(0, 2) === f.time.slice(0, 2))) return;
      const at = (i / (list.length - 1)) * 100;
      if (at < 3 || at > 97) return;
      const s = document.createElement('span');
      s.textContent = `${pad(hour)}:00`;
      s.style.left = `${at}%`;
      el.append(s);
    });
  }

  // How old the newest picture is, in words. A frame's ms is the clock in Rome, read as if it were UTC.
  const fresh = document.querySelector('#fresh');
  function tellFresh() {
    if (!fresh || !cam) return;
    const f = list.at(-1);
    if (!f) { fresh.textContent = 'Live camera. It does not say when the picture was taken.'; return; }
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date()).map((q) => [q.type, +q.value]));
    const min = Math.max(0, Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - f.ms) / 60e3));
    fresh.textContent = `Live camera. The newest picture is ${min < 90 ? `${min} minute${min === 1 ? '' : 's'}` : `${Math.round(min / 60)} hours`} old.`;
  }
  setInterval(tellFresh, 60e3);
  let settle;
  async function showFrame(i, sharp = true) {
    const f = list[i];
    if (!f) return;
    range.value = i;
    tellTime();
    const mine = ++turn;
    clearTimeout(settle);
    try {
      const img = await loadImg(frameUrl(cam, f, 'optimized'));
      if (mine !== turn) return;
      put(img, false);
    } catch { /* a missing frame: keep the one before it */ }
    if (sharp) {
      settle = setTimeout(async () => {
        try { const img = await loadImg(frameUrl(cam, f, 'default')); if (mine === turn) put(img, false); } catch { /* the small one stays */ }
      }, 350);
    }
  }

  function stop() { playing = false; play.setAttribute('aria-label', 'Play the last 24 hours'); play.classList.remove('on'); }
  async function run() {
    if (playing) { stop(); showFrame(+range.value); return; }
    playing = true;
    play.classList.add('on');
    play.setAttribute('aria-label', 'Stop');
    const who = cam;
    const step = Math.max(1, Math.round(list.length / 60));
    let i = +range.value >= list.length - 1 ? 0 : +range.value;
    while (playing && cam === who) {
      const wait = new Promise((r) => { setTimeout(r, calm.matches ? 700 : 170); });
      await Promise.all([showFrame(i, false), wait]);
      if (i >= list.length - 1) break;
      i = Math.min(list.length - 1, i + step);
    }
    if (cam === who && playing) { stop(); showFrame(+range.value); }
  }

  async function setCam(next, ms) {
    stop();
    cam = next;
    list = [];
    const mine = ++turn;
    clearTimeout(settle);
    z = 1; zoomBtn.setAttribute('aria-pressed', 'false');
    root.dataset.history = 'no';
    timeOut.textContent = 'Newest picture';
    live.hidden = true;
    status.textContent = '';
    if (fresh) fresh.textContent = '';
    stage.classList.add('waiting');
    stage.setAttribute('aria-label', `Live picture from ${cam.title}. Use the arrow keys to look around.`);

    try {
      if (cam.kind === 'round') {
        const l = await frames(cam);
        if (mine !== turn) return;
        adopt(l);
        tellFresh();
        const want = ms ? l.findIndex((q) => q.ms === ms) : -1;
        if (want >= 0) { range.value = want; tellTime(); }
        const f = l[+range.value];
        const quick = await loadImg(frameUrl(cam, f, 'optimized'));
        if (mine !== turn) return;
        put(quick, true);
        const sharp = await loadImg(frameUrl(cam, f, 'default'));
        if (mine !== turn) return;
        put(sharp, false);
        // Show at once that this is a camera: the last 24 hours run by, up to the newest picture.
        if (!ms && l.length > 20 && !calm.matches && !document.hidden) run();
      } else {
        const img = await loadImg(`${cam.src}?t=${bucket()}`);
        if (mine === turn) { put(img, true); tellFresh(); }
      }
    } catch {
      if (mine !== turn || !stage.classList.contains('waiting')) return;
      layer?.remove(); layer = null;
      stage.classList.remove('waiting');
      root.dataset.history = 'no';
      status.textContent = 'This camera is not answering right now. Try the next one, or open its own site.';
    }
  }
  function adopt(l) {
    list = l;
    range.max = l.length - 1;
    range.value = l.length - 1;
    root.dataset.history = l.length > 5 ? 'yes' : 'no';
    tellTime();
    ticks();
  }

  // A newer picture, without moving the view. Skipped while someone is looking at an earlier hour.
  async function refresh() {
    if (!cam || playing || (list.length && +range.value < list.length - 1)) return;
    const mine = ++turn;
    try {
      if (cam.kind === 'round') {
        const l = await frames(cam);
        if (mine !== turn || l.at(-1).ms === list.at(-1)?.ms) return;
        const img = await loadImg(frameUrl(cam, l.at(-1), 'default'));
        if (mine === turn) { put(img, true); adopt(l); }
      } else {
        const img = await loadImg(`${cam.src}?t=${bucket()}`);
        if (mine === turn) { put(img, true); tellFresh(); }
      }
    } catch { /* keep the picture we have */ }
  }

  // Looking around
  let drag = null;
  let glide = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (!layer || e.button) return;
    cancelAnimationFrame(glide);
    drag = { px: e.clientX, py: e.clientY, v: 0, t: e.timeStamp };
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('held');
    root.classList.add('moved');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.px;
    const dt = Math.max(1, e.timeStamp - drag.t);
    drag.v = 0.7 * drag.v + 0.3 * (dx / dt);
    x -= dx; y -= e.clientY - drag.py;
    drag.px = e.clientX; drag.py = e.clientY; drag.t = e.timeStamp;
    place();
  });
  const drop = (e) => {
    if (!drag) return;
    let v = e.timeStamp - drag.t > 80 ? 0 : drag.v * 16;
    drag = null;
    stage.classList.remove('held');
    if (calm.matches) return;
    const go = () => { if (Math.abs(v) < 0.3) return; x -= v; v *= 0.94; place(); glide = requestAnimationFrame(go); };
    go();
  };
  stage.addEventListener('pointerup', drop);
  stage.addEventListener('pointercancel', drop);
  stage.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-120, 0], ArrowRight: [120, 0], ArrowUp: [0, -80], ArrowDown: [0, 80] }[e.key];
    if (!step || !layer || (step[1] && z === 1)) return;
    e.preventDefault();
    x += step[0]; y += step[1];
    root.classList.add('moved');
    place();
  });
  zoomBtn.addEventListener('click', () => {
    if (!layer) return;
    const { W, H } = box();
    const cx = (x + W / 2) / w; const cy = (y + H / 2) / h;
    z = z === 1 ? 2.2 : 1;
    zoomBtn.setAttribute('aria-pressed', String(z > 1));
    stage.classList.toggle('zoomed', z > 1);
    size(); x = cx * w - W / 2; y = cy * h - H / 2; place();
  });

  range.addEventListener('input', () => { if (playing) stop(); showFrame(+range.value); });
  play.addEventListener('click', run);
  live.addEventListener('click', () => { stop(); showFrame(list.length - 1); range.focus(); });
  new ResizeObserver(() => {
    if (!layer) return;
    const f = (x + box().W / 2) / w;
    size(); x = f * w - box().W / 2; place(); ticks();
  }).observe(stage);

  // Full screen is the page's own, because iPhones have none for pictures.
  let opener = null;
  const isFull = () => root.classList.contains('full');
  function full(on, from) {
    if (on === isFull()) return;
    if (on) { opener = from || document.activeElement; history.pushState({ full: true }, ''); } else stop();
    root.classList.toggle('full', on);
    document.documentElement.classList.toggle('locked', on);
    document.querySelectorAll('[data-behind]').forEach((el) => { el.inert = on; });
    onFull(on);
    if (on) $('#full').focus({ preventScroll: true }); else opener?.focus({ preventScroll: true });
  }
  const leave = () => { if (history.state?.full) history.back(); else full(false); };
  addEventListener('popstate', () => { if (isFull()) full(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isFull()) leave(); });
  $('#full').addEventListener('click', (e) => (isFull() ? leave() : full(true, e.currentTarget)));

  return { setCam, refresh, openFull: (from) => full(true, from), get cam() { return cam; } };
}
