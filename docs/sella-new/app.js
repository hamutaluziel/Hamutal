import { PLACES, placeById, VALLEYS, TOUR, CAMS, camById, ELSEWHERE } from './places.js?v=13';
import { loadWeather, SKY } from './weather.js?v=13';
import { createViewer, newest, hourly, romeToday } from './viewer.js?v=13';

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

// Page palettes: snow color, dark, paper, and what sits on the snow color. The first is the default.
const INKS = {
  sunrise: ['#ff6a1a', '#000000', '#ffffff', 'Orange and black'],
  forest: ['#ff9ccf', '#0c3b2e', '#fff7fb', 'Pink and forest green'],
  lime: ['#c9ff3b', '#16204f', '#ffffff', 'Lime and navy'],
  plum: ['#bda6ff', '#330f3f', '#fbf8ff', 'Lilac and plum'],
  wine: ['#63e2b4', '#4d0f2b', '#fffaf7', 'Mint and wine'],
  sun: ['#ffe100', '#000000', '#ffffff', 'Yellow and black'],
  cocoa: ['#8fd4ff', '#3b1a10', '#ffffff', 'Sky and cocoa'],
  peach: ['#ffae86', '#23247a', '#fffaf5', 'Peach and indigo'],
};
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
  if (wx) { drawHero(); drawNow(); drawPiles(); drawRing(); drawTemps(); }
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

// ---------- 2. The next 48 hours, hour by hour ----------
function drawNow() {
  const falling = PLACES.filter((p) => wx.places[p.id].snowing).sort((a, b) => wx.places[b.id].days[0].snow - wx.places[a.id].days[0].snow);
  const count = `Snowing now at ${falling.length} ${falling.length === 1 ? 'place' : 'places'}`;
  $('#flash').hidden = !falling.length;
  $('#flash').textContent = count;
  const ps = groupOf(who).map((p) => wx.places[p.id]);
  // The report may be a little old: start the strip at the present hour.
  const start = Date.parse(`${ps[0].from}Z`);
  const now = Date.parse(`${new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).slice(0, 13).replace(' ', 'T')}:00Z`);
  const skip = Math.max(0, Math.min(24, Math.round((now - start) / 3600e3)));
  const hours = ps[0].hours.map((_, i) => ({ v: mean(ps.map((w) => w.hours[i])), t: new Date(start + i * 3600e3) })).slice(skip);
  const first = hours.findIndex((x) => x.v >= 0.1);
  const peak = hours.reduce((b, x, i) => (x.v > hours[b].v ? i : b), 0);
  const total = hours.reduce((n, x) => n + x.v, 0);
  const hh = (x) => x.t.toISOString().slice(11, 16);
  const iso = (x) => x.t.toISOString();
  const later = ps.map((w) => w.next).filter(Boolean).sort()[0];
  $('#now-title').textContent = falling.length ? count : first === 0 ? 'Snow this hour' : first > 0 ? `Snow in ${first} ${first === 1 ? 'hour' : 'hours'}` : later ? `Snow comes ${dayName(later)}` : 'No snow for ten days';
  $('#now-lead').textContent = first >= 0 ? `${cm(total)} in two days ${whoText()}. Heaviest ${dayName(iso(hours[peak]))} at ${hh(hours[peak])}.` : `Two dry days ${whoText()}.`;
  $('#falls').replaceChildren(...falling.map((p) => {
    const b = make('button', { type: 'button', textContent: p.name });
    b.addEventListener('click', () => { choose({ place: p.id }); $('#snow').scrollIntoView(); });
    return make('li', {}, b);
  }));
  const box = $('#hours-strip');
  box.hidden = first < 0;
  const top = Math.max(0.8, ...hours.map((x) => x.v));
  box.setAttribute('aria-label', $('#now-lead').textContent);
  box.replaceChildren(...hours.map((x, i) => {
    const h = x.t.getUTCHours();
    const c = make('span', { className: `${i === peak ? 'peak ' : ''}${h < 7 || h > 17 ? 'dark' : ''}` });
    c.style.setProperty('--h', `${(x.v / top) * 100}%`);
    if (i === peak) { const b = make('b', { textContent: hh(x) }); if (i < 5) b.style.cssText = 'left:0;translate:0'; if (i > hours.length - 6) b.style.cssText = 'left:auto;right:0;translate:0'; c.append(b); }
    if (h % 12 === 0 && i < hours.length - 2) c.append(make('small', { textContent: h ? 'noon' : say(iso(x), { weekday: 'long' }) }));
    return c;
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
// Every stop is a wedge, in its true order around the mountain. Its length is the snow lying there.
function drawRing() {
  const S = 400; const mid = S / 2; const inner = 78; const outer = 194;
  const depth = (id) => wx.places[id].depth ?? 0;
  const top = Math.max(60, ...TOUR.map(depth));
  const shown = TOUR.includes(who) ? who : [...TOUR].sort((p, q) => depth(q) - depth(p))[0];
  const n = TOUR.length; const wide = (Math.PI * 2) / n; const gap = 0.016;
  const at = (r, t) => [mid + r * Math.sin(t), mid - r * Math.cos(t)].map((v) => v.toFixed(2)).join(' ');
  const s = svg('svg', { viewBox: `0 0 ${S} ${S}`, class: 'chart', role: 'group', 'aria-label': 'Snow on the ground at each stop of the ring' });
  TOUR.forEach((id, i) => {
    const t = -0.87 + i * wide; const r = inner + (depth(id) / top) * (outer - inner);
    const a = t - wide / 2 + gap; const b = t + wide / 2 - gap;
    const shape = (r0, r1) => `M${at(r0, a)}L${at(r1, a)}A${r1} ${r1} 0 0 1 ${at(r1, b)}L${at(r0, b)}A${r0} ${r0} 0 0 0 ${at(r0, a)}Z`;
    const label = svg('text', { x: mid + (r - 17) * Math.sin(t), y: mid - (r - 17) * Math.cos(t) + 6, 'text-anchor': 'middle', class: 'n', 'font-size': 17 });
    label.textContent = cmNum(depth(id));
    const g = svg('g', { class: id === shown ? 'stop sel' : 'stop' }, svg('path', { d: shape(inner, outer), class: 'track' }), svg('path', { d: shape(inner, r), class: 'wedge' }), label);
    s.append(pickable(g, `${placeById[id].name}, ${cm(depth(id))} on the ground`, () => choose({ place: id, at: day })));
  });
  const big = svg('text', { x: mid, y: mid + 25, 'text-anchor': 'middle', class: 'n mid', 'font-size': 76 }); big.textContent = cmNum(depth(shown));
  s.append(big);
  const p = placeById[shown];
  $('#ring').replaceChildren(make('p', { className: 'ring-name' }, make('b', { textContent: p.name }), make('span', { textContent: `${cm(depth(shown))}, ${metres(p.elev)}` })), s);
}

// ---------- 7. Temperature: the longer the block, the warmer the day ----------
function drawTemps() {
  const days = daysOf(who);
  const tops = days.map((d) => d.max); const lo = Math.min(...tops); const hi = Math.max(...tops);
  $('#cold-who').textContent = `The warmer the day, the longer the block, ${whoText()}`;
  $('#temps').replaceChildren(...days.map((d, i) => {
    const t = hi - lo < 1 ? 1 : (d.max - lo) / (hi - lo);
    const b = make('button', { type: 'button', className: 'band' }, make('span', { className: 'fill' }, make('span', { textContent: say(d.date, { weekday: 'short' }) }), make('i', { textContent: deg(d.min) }), make('b', { textContent: deg(d.max) })));
    b.style.setProperty('--t', t.toFixed(3));
    b.setAttribute('aria-pressed', String(i === day));
    b.setAttribute('aria-label', `${say(d.date, { weekday: 'long' })}: lowest ${deg(d.min)}, highest ${deg(d.max)}`);
    b.addEventListener('click', () => choose({ at: i }));
    return b;
  }));
}

// ---------- Color ----------
function drawInks() {
  $('#inks').replaceChildren(...Object.entries(INKS).map(([k, [c, d, , name]]) => {
    const b = make('button', { type: 'button' });
    b.style.background = `linear-gradient(to bottom right, ${c} 50%, ${d} 50%)`;
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', String(k === inkNow()));
    b.addEventListener('click', () => {
      document.documentElement.dataset.ink = k;
      try { localStorage.setItem('sella.ink', k); } catch { /* private mode */ }
      drawInks();
    });
    return b;
  }));
  document.querySelector('meta[name="theme-color"]').content = INKS[inkNow()][0];
}
let wide = innerWidth;
addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; if (wx) { drawPiles(); } } });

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
    document.body.classList.remove('dry-data');
    $('#table').hidden = false;
    choose({}); drawTable(); tiles.forEach(facts); camFacts();
  } catch {
    if (wx) return;
    document.body.classList.add('dry-data');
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

// Safari can hold on to an old page. When a newer one is out, load it.
const VERSION = 13;
async function newer() {
  try {
    const v = +(await (await fetch(`version.txt?${Date.now()}`, { cache: 'no-store' })).text());
    if (v > VERSION && new URLSearchParams(location.search).get('v') !== String(v)) location.replace(`?v=${v}${location.hash}`);
  } catch { /* offline */ }
}
newer();
document.addEventListener('visibilitychange', () => { if (!document.hidden) newer(); });
