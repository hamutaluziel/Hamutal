import { PLACES, placeById, VALLEYS, TOUR, CAMS, camById, ELSEWHERE } from './places.js?v=9';
import { loadWeather, SKY } from './weather.js?v=9';
import { createViewer, newest, hourly, romeToday } from './viewer.js?v=9';

const $ = (s) => document.querySelector(s);
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

const cmNum = (v) => (v <= 0.04 ? '0' : v < 1 ? '<1' : String(Math.round(v)));
const cm = (v) => (v == null ? 'No data' : `${cmNum(v)} cm`);
const deg = (t) => `${Math.round(t) < 0 ? '−' : ''}${Math.abs(Math.round(t))}°`;
const metres = (m) => `${m.toLocaleString('en-US')} m`;
const say = (iso, o) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T12:00Z`));
const dayName = (iso) => { const d = iso.slice(0, 10); return d === romeToday() ? 'today' : d === romeToday(1) ? 'tomorrow' : say(d, { weekday: 'long' }); };
const clockOf = (ms) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(ms);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const HIGH = PLACES.filter((p) => p.high);
const LOW = PLACES.filter((p) => !p.high);

// The one color of the page. The first is the default.
const INKS = { orange: ['#ff6a1a', 'Orange'], pink: ['#ff8fc7', 'Pink'], green: ['#00c46a', 'Green'], ice: ['#7cc8ff', 'Ice'], lilac: ['#b39bff', 'Lilac'], blue: ['#1a2bff', 'Blue'] };
const inkNow = () => (INKS[document.documentElement.dataset.ink] ? document.documentElement.dataset.ink : Object.keys(INKS)[0]);

// One place and one day are chosen for the whole page. Every chart shows them, and every chart can change them.
let wx = null;
let who = 'high';
let day = null;
const groupOf = (id) => (id === 'high' ? HIGH : id === 'low' ? LOW : [placeById[id]]);
const whoText = () => (who === 'high' ? 'on the mountain' : who === 'low' ? 'in the villages' : `at ${placeById[who].name}`);
function daysOf(id) {
  const ps = groupOf(id);
  return wx.places[ps[0].id].days.map((d, i) => { const all = ps.map((p) => wx.places[p.id].days[i]); return { date: d.date, snow: mean(all.map((x) => x.snow)), max: mean(all.map((x) => x.max)), min: mean(all.map((x) => x.min)) }; });
}
const biggest = (days) => days.reduce((b, d, i) => (d.snow > days[b].snow ? i : b), 0);
function choose({ place, at }) {
  if (place && place !== who) { who = place; if (at == null) day = null; }
  if (at != null) day = at;
  if (day == null && wx) day = biggest(daysOf(who));
  if (placeById[who] && place) { try { history.replaceState(history.state, '', `#${who}`); } catch { /* sandboxed */ } }
  $('#source').value = who;
  if (wx) { drawHero(); drawPiles(); drawProfile(); drawTemps(); }
  const c = place && camOf(place);
  if (c && viewer.cam?.place !== place) showCam(c.id);
}

// ---------- 1. The number ----------
(function sources() {
  const s = $('#source');
  s.append(new Option('Mountain average', 'high'), new Option('Village average', 'low'));
  VALLEYS.forEach((v) => { const g = make('optgroup', { label: v }); PLACES.filter((p) => p.valley === v).forEach((p) => g.append(new Option(`${p.name}, ${metres(p.elev)}`, p.id))); s.append(g); });
  s.addEventListener('change', () => choose({ place: s.value }));
}());
function drawHero() {
  const days = daysOf(who);
  const d = days[day];
  const top = Math.max(10, ...days.map((x) => x.snow));
  $('#say').textContent = `New snow ${dayName(d.date)}, ${whoText()}`;
  $('#huge').replaceChildren(cmNum(d.snow), make('small', { textContent: 'cm' }));
  const box = $('#bars');
  if (!box.children.length) {
    days.forEach((_, i) => {
      const b = make('button', { type: 'button' }, make('span', { className: 'col' }, make('b'), make('i')), make('span', { className: 'd' }));
      b.addEventListener('click', () => choose({ at: i }));
      box.append(b);
    });
  }
  days.forEach((x, i) => {
    const b = box.children[i];
    b.style.setProperty('--h', `${(x.snow / top) * 82}%`);
    b.querySelector('b').textContent = x.snow > 0.04 ? cmNum(x.snow) : '';
    b.querySelector('.d').replaceChildren(say(x.date, { weekday: 'short' }), make('br'), say(x.date, { day: 'numeric' }));
    b.setAttribute('aria-pressed', String(i === day));
    b.setAttribute('aria-label', `${say(x.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${cm(x.snow)} of new snow`);
  });
}

// ---------- 2. Falling now ----------
function drawNow() {
  const all = PLACES.map((p) => ({ p, w: wx.places[p.id] }));
  const falling = all.filter((o) => o.w.snowing).sort((a, b) => b.w.days[0].snow - a.w.days[0].snow);
  const due = all.filter((o) => o.w.next).sort((a, b) => a.w.next.localeCompare(b.w.next) || b.w.sum - a.w.sum);
  let list;
  $('#flash').hidden = !falling.length;
  $('#flash').textContent = `Snowing now at ${falling.length} ${falling.length === 1 ? 'place' : 'places'}`;
  if (falling.length) {
    $('#now-title').textContent = `Snowing now at ${falling.length} ${falling.length === 1 ? 'place' : 'places'}`;
    list = falling.slice(0, 9).map(({ p, w }) => [p, cmNum(w.days[0].snow), w.until ? `to ${w.until.slice(11, 16)}` : 'on and on', 'today']);
  } else if (due.length) {
    const h = Math.max(1, Math.round((Date.parse(`${due[0].w.next}Z`) - Date.parse(`${new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).replace(' ', 'T')}Z`)) / 3600e3));
    $('#now-title').textContent = h < 48 ? `Snow in ${h} ${h === 1 ? 'hour' : 'hours'}` : `Snow in ${Math.round(h / 24)} days`;
    list = due.slice(0, 6).map(({ p, w }) => [p, cmNum(w.days.find((d) => d.date === w.next.slice(0, 10))?.snow ?? 0), `${say(w.next, { weekday: 'short' })} ${w.next.slice(11, 16)}`, 'that day']);
  } else { $('#now-title').textContent = 'No snow for ten days'; list = []; }
  $('#falls').replaceChildren(...list.map(([p, n, t, tail]) => {
    const b = make('button', { type: 'button' }, make('b', { textContent: `${n} cm` }), make('span', { textContent: p.name }), make('span', { textContent: t }));
    b.setAttribute('aria-label', `${p.name}: ${n} cm ${tail}, ${t}`);
    b.addEventListener('click', () => { choose({ place: p.id }); $('#snow').scrollIntoView(); });
    return make('li', {}, b);
  }));
}

// ---------- 4. The pile: every snowy day is a block, at one scale for all columns ----------
function drawPiles() {
  const box = $('#piles');
  // A chosen place stands beside the average of its own height.
  const one = placeById[who];
  const pair = !one ? [['high', 'Mountain'], ['low', 'Villages']] : [[who, one.name], one.high ? ['high', 'Mountain'] : ['low', 'Villages']];
  const cols = pair.map(([id, name]) => {
    const days = daysOf(id);
    return { id, name, days, sum: days.reduce((n, d) => n + d.snow, 0) };
  });
  const tall = innerWidth < 700 ? 430 : 520;
  const px = Math.min(16, tall / Math.max(6, ...cols.map((c) => c.sum)));
  box.replaceChildren(...cols.map((c) => {
    const col = make('div', { className: 'pile' }, make('b', { className: 'sum' }, cmNum(c.sum), make('small', { textContent: 'cm' })));
    const blocks = c.days.map((d, i) => ({ d, i })).filter(({ d }) => d.snow >= 0.5).reverse();
    col.append(...blocks.map(({ d, i }) => {
      const h = Math.max(6, d.snow * px);
      const b = make('button', { type: 'button', className: 'block' });
      b.style.height = `${h}px`;
      b.style.fontSize = `${Math.min(h * 0.72, 72)}px`;
      if (h >= 21) b.append(make('small', { textContent: say(d.date, { weekday: 'short' }) }), cmNum(d.snow));
      b.setAttribute('aria-pressed', String(i === day));
      b.setAttribute('aria-label', `${c.name}, ${say(d.date, { weekday: 'long', day: 'numeric' })}: ${cm(d.snow)}`);
      b.addEventListener('click', () => choose({ at: i }));
      return b;
    }), make('span', { className: 'foot', textContent: c.name }));
    return col;
  }));
  const best = [...PLACES].sort((p, q) => wx.places[q.id].sum - wx.places[p.id].sum).slice(0, 3);
  $('#top').replaceChildren(...best.map((p) => {
    const b = make('button', { type: 'button' }, make('b', { textContent: cmNum(wx.places[p.id].sum) }), make('span', { textContent: p.name }));
    b.setAttribute('aria-pressed', String(p.id === who));
    b.setAttribute('aria-label', `${p.name}, ${cm(wx.places[p.id].sum)} in ten days`);
    b.addEventListener('click', () => choose({ place: p.id, at: day }));
    return make('li', {}, b);
  }));
}

// ---------- 6. The tour as a cut through the mountains ----------
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, at = {}, ...kids) => { const el = document.createElementNS(NS, tag); Object.entries(at).forEach(([k, v]) => el.setAttribute(k, v)); el.append(...kids); return el; };
function pickable(g, label, fn) {
  g.setAttribute('role', 'button'); g.setAttribute('tabindex', '0'); g.setAttribute('aria-label', label);
  g.addEventListener('click', fn); g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } });
  return g;
}
function drawProfile() {
  const box = $('#profile');
  const W = box.clientWidth; if (!W) return;
  const phone = W < 700;
  const H = phone ? 470 : 600; const base = H - (phone ? 0 : 0);
  const step = W / TOUR.length; const fs = phone ? 15 : 20;
  const y = (m) => base - 150 - ((m - 1350) / 1150) * (phone ? 170 : 270);
  const k = phone ? 0.75 : 0.95; // px of snow per cm
  const pts = TOUR.map((id, i) => { const p = placeById[id]; return { p, x: step * (i + 0.5), y: y(p.elev), d: wx.places[id].depth ?? 0 }; });
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'group', 'aria-label': 'Height and lying snow at each stop of the tour' });
  pts.forEach((q) => {
    const n = svg('text', { x: q.x, y: q.y - q.d * k - 9, 'text-anchor': 'middle', class: 'n', 'font-size': phone ? 16 : 30 }); n.textContent = cmNum(q.d);
    const t = svg('text', { transform: `translate(${q.x + fs * 0.34} ${H - 14}) rotate(-90)`, 'font-size': fs, class: q.p.id === who ? 'on' : 'white' }); t.textContent = q.p.name.replace('Passo ', phone ? 'P. ' : 'Passo ');
    const g = svg('g', { class: q.p.id === who ? 'sel' : '' }, svg('rect', { class: 'hit', x: q.x - step / 2, y: 0, width: step, height: H }),
      svg('rect', { x: q.x - step / 2, y: q.y, width: step + 0.5, height: H, class: q.p.id === who ? 'snow' : 'rock' }),
      svg('rect', { x: q.x - step / 2, y: q.y - q.d * k, width: step + 0.5, height: q.d * k - 3, class: 'snow' }), n, t);
    s.append(pickable(g, `${q.p.name}, ${metres(q.p.elev)}, ${Math.round(q.d)} cm of snow`, () => choose({ place: q.p.id, at: day })));
  });
  const u = svg('text', { x: 16, y: 20, 'font-size': 16 }); u.textContent = 'cm'; s.append(u);
  box.replaceChildren(s);
}

// ---------- 7. Temperature: ten bands, from black for the coldest day to full color for the warmest ----------
const rgb = (c) => c.match(/[0-9a-f]{2}/gi).map((x) => parseInt(x, 16));
const lum = (c) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
function drawTemps() {
  const days = daysOf(who);
  const ink = rgb(INKS[inkNow()][0]);
  const tops = days.map((d) => d.max); const lo = Math.min(...tops); const hi = Math.max(...tops);
  $('#cold-who').textContent = `Lowest and highest each day, ${whoText()}`;
  $('#temps').replaceChildren(...days.map((d, i) => {
    const t = hi - lo < 1 ? 1 : (d.max - lo) / (hi - lo);
    const c = ink.map((v) => Math.round(v * t ** 0.8));
    const b = make('button', { type: 'button', className: 'band' }, make('span', { textContent: say(d.date, { weekday: 'short' }) }), make('i', { textContent: deg(d.min) }), make('b', { textContent: deg(d.max) }));
    b.style.background = `rgb(${c})`;
    b.style.color = lum(c) > 0.179 ? '#000' : '#fff';
    b.setAttribute('aria-pressed', String(i === day));
    b.setAttribute('aria-label', `${say(d.date, { weekday: 'long' })}: lowest ${deg(d.min)}, highest ${deg(d.max)}`);
    b.addEventListener('click', () => choose({ at: i }));
    return b;
  }));
}

// ---------- Color ----------
function drawInks() {
  $('#inks').replaceChildren(...Object.entries(INKS).map(([k, [c, name]]) => {
    const b = make('button', { type: 'button' });
    b.style.background = c;
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', String(k === inkNow()));
    b.addEventListener('click', () => {
      document.documentElement.dataset.ink = k;
      try { localStorage.setItem('sella.ink', k); } catch { /* private mode */ }
      drawInks(); if (wx) drawTemps();
    });
    return b;
  }));
  document.querySelector('meta[name="theme-color"]').content = INKS[inkNow()][0];
}
let wide = innerWidth;
addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; if (wx) { drawProfile(); drawPiles(); } } });

// ---------- 3. Viewer ----------
let saved = read('sella.saved', []).filter((id) => camById[id]);
const viewer = createViewer($('#viewer'), { onFull: (on) => $('#full').setAttribute('aria-label', on ? 'Close full screen' : 'Full screen') });
function camFacts() {
  const cam = viewer.cam; if (!cam) return;
  const p = placeById[cam.place]; const w = wx?.places[p.id];
  $('#cam-facts').textContent = w ? `${deg(w.temp)}, ${SKY(w.code)}. ${cm(w.depth)} of snow at ${p.name}.` : p.name;
}
function showCam(id, ms) {
  viewer.setCam(camById[id], ms);
  $('#cam-title').textContent = camById[id].title;
  $('#cam-page').href = camById[id].page;
  camFacts(); markSaved();
}
const SHARP = CAMS.filter((c) => c.kind === 'round' || c.id === 'sassolungo' || c.id === 'cristina');
const REST = CAMS.filter((c) => !SHARP.includes(c));
const step = (d) => { const o = [...new Set([...saved, ...SHARP.map((c) => c.id), ...REST.map((c) => c.id)])]; showCam(o[(o.indexOf(viewer.cam.id) + d + o.length) % o.length]); };
$('#prev').addEventListener('click', () => step(-1));
$('#next').addEventListener('click', () => step(1));
$('#star').addEventListener('click', () => { const id = viewer.cam.id; saved = saved.includes(id) ? saved.filter((s) => s !== id) : [...saved, id]; save('sella.saved', saved); markSaved(); });
function markSaved() {
  const on = saved.includes(viewer.cam?.id);
  $('#star').setAttribute('aria-pressed', String(on));
  $('#star').setAttribute('aria-label', on ? 'Remove from saved cameras' : 'Save this camera, it then opens first');
}
const openCam = (id, from, ms) => { showCam(id, ms); viewer.openFull(from); };
const camOf = (placeId) => SHARP.find((c) => c.place === placeId) || CAMS.find((c) => c.place === placeId);

// ---------- 5. Contact sheet ----------
const rounds = CAMS.filter((c) => c.kind === 'round');
rounds.forEach((c) => $('#sheet-cam').append(new Option(c.title, c.id)));
$('#sheet-cam').value = 'seceda360';
let sheetSeen = false;
async function drawSheet() {
  if (!sheetSeen) return;
  const cam = camById[$('#sheet-cam').value];
  let list = [];
  try { list = await hourly(cam); } catch { /* shown as empty below */ }
  if (cam.id !== $('#sheet-cam').value) return;
  $('#tiles').replaceChildren(...list.map((f) => {
    const img = make('img', { src: f.src, alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
    img.style.objectPosition = `${cam.look * 100}% 50%`;
    img.onerror = () => img.remove();
    const b = make('button', { type: 'button' }, img, make('b', { textContent: f.hour }));
    b.setAttribute('aria-label', `${cam.title} at ${f.label}`);
    b.addEventListener('click', () => openCam(cam.id, b, f.ms));
    return make('li', {}, b);
  }));
  if (!list.length) $('#tiles').replaceChildren(make('li', { textContent: 'This camera is not answering. Choose another one.', style: 'grid-column:1/-1;padding:0 16px 32px' }));
}
$('#sheet-cam').addEventListener('change', drawSheet);
new IntersectionObserver(([e], io) => { if (e.isIntersecting) { io.disconnect(); sheetSeen = true; drawSheet(); } }, { rootMargin: '700px' }).observe($('#hours-sheet'));

// ---------- 8. Table ----------
let sort = ['sum', -1];
function drawTable() {
  const val = (p) => (sort[0] === 'name' ? p.name : wx.places[p.id][sort[0]] ?? -1);
  $('#rows').replaceChildren(...[...PLACES].sort((a, b) => { const x = val(a); const y = val(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort[1]; }).map((p) => {
    const w = wx.places[p.id];
    const b = make('button', { type: 'button' }, p.name);
    b.addEventListener('click', () => { choose({ place: p.id, at: day }); $('#when').scrollIntoView(); });
    return make('tr', {}, make('td', {}, b), make('td', { textContent: cm(w.depth) }), make('td', { textContent: cm(w.sum) }), make('td', { textContent: deg(w.temp) }));
  }));
  document.querySelectorAll('thead th').forEach((th) => th.setAttribute('aria-sort', th.firstElementChild.dataset.sort !== sort[0] ? 'none' : sort[1] < 0 ? 'descending' : 'ascending'));
}
document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.sort; sort = [k, sort[0] === k ? -sort[1] : k === 'name' ? 1 : -1]; drawTable(); }));

// ---------- 9. Camera wall: the sharp ones first ----------
const SHORT = { sassolungo: 'Passo Sella', cristina: 'Santa Cristina', siusi360: 'Compaccio', bullaccia: 'Bullaccia' };
const tile = (c) => {
  const img = make('img', { alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
  img.style.objectPosition = `${c.look * 100}% 50%`;
  const info = make('small');
  const b = make('button', { type: 'button' }, img, make('span', { className: 'tag' }, make('b', { textContent: SHORT[c.id] || c.title }), info));
  const li = make('li', {}, b);
  img.onerror = () => li.classList.add('gone'); img.onload = () => li.classList.remove('gone');
  b.addEventListener('click', () => openCam(c.id, b));
  return { c, li, img, info };
};
const tiles = [...SHARP, ...REST].map(tile);
const front = tiles.slice(0, SHARP.length);
$('#wall').append(...front.map((t) => t.li));
$('#more').textContent = `${REST.length} smaller cameras`;
$('#more').addEventListener('click', () => { $('#wall').append(...tiles.slice(SHARP.length).map((t) => t.li)); $('#more').hidden = true; pictures(); $('#wall').children[SHARP.length].querySelector('button').focus({ preventScroll: true }); });
function pictures() {
  tiles.filter((t) => t.li.isConnected).forEach(async (t) => {
    try { const n = await newest(t.c, 'tile'); if (t.img.src !== n.src) t.img.src = n.src; t.time = n.time; facts(t); } catch { t.li.classList.add('gone'); }
  });
}
function facts(t) { const w = wx?.places[t.c.place]; t.info.replaceChildren(make('span', { textContent: t.time || 'Newest' }), w ? deg(w.temp) : ''); }
ELSEWHERE.forEach(([n, u], i) => { if (i) $('#elsewhere').append(', '); $('#elsewhere').append(make('a', { href: u, target: '_blank', rel: 'noopener', textContent: n })); });

// ---------- Data and time ----------
async function weather(force) {
  try {
    wx = await loadWeather({ force });
    $('#notice').hidden = !wx.stale;
    if (wx.stale) $('#notice span').textContent = `New data did not arrive. This is from ${clockOf(wx.at)}.`;
    $('#table').hidden = false;
    choose({}); drawNow(); drawTable(); tiles.forEach(facts); camFacts();
  } catch {
    if (wx) return;
    $('#say').textContent = 'The snow data is not in yet';
    $('#huge').textContent = '?';
    $('#now-title').textContent = 'No answer from the weather service';
    $('#notice span').textContent = 'The cameras still work.';
    $('#notice').hidden = false;
  }
}
$('#retry').addEventListener('click', () => weather(true));
const fromLink = () => { const id = decodeURIComponent(location.hash.slice(1)); return placeById[id] ? id : null; };
addEventListener('hashchange', () => { const id = fromLink(); if (id) { choose({ place: id }); $('#snow').scrollIntoView(); } });

const link = fromLink();
if (link) who = link;
showCam((link && camOf(link)?.id) || saved[0] || 'seceda360');
$('#source').value = who;
pictures(); drawInks();
weather();
let last = Date.now();
function tick() { if (document.hidden || Date.now() - last < 600e3) return; last = Date.now(); pictures(); viewer.refresh(); drawSheet(); weather(); }
setInterval(tick, 60e3);
document.addEventListener('visibilitychange', tick);
