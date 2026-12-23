import { PLACES, placeById, VALLEYS, TOUR, CAMS, camById, ELSEWHERE } from './places.js?v=7';
import { loadWeather, SKY } from './weather.js?v=7';
import { createViewer, newest, hourly, romeToday } from './viewer.js?v=7';
import { createTerrain } from './terrain.js?v=7';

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
function choose({ place, at }, from) {
  if (place && place !== who) { who = place; if (at == null) day = null; }
  if (at != null) day = at;
  if (day == null && wx) day = biggest(daysOf(who));
  if (placeById[who] && place) { try { history.replaceState(history.state, '', `#${who}`); } catch { /* sandboxed */ } }
  $('#source').value = who;
  if (wx) { drawHero(); drawGrid(); drawProfile(); drawTemps(); }
  drawPlace();
  if (from !== 'map') relief?.select(who);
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

// ---------- 4. Places by days: the area of a square is the snow ----------
const byHeight = [...PLACES].sort((a, b) => b.elev - a.elev);
function drawGrid() {
  const box = $('#grid');
  const dates = wx.places.selva.days.map((d) => d.date);
  if (!box.children.length) {
    const head = make('div', { className: 'row head' }, make('span'));
    dates.forEach((_, i) => { const b = make('button', { type: 'button' }); b.addEventListener('click', () => choose({ at: i })); head.append(b); });
    box.append(head);
    byHeight.forEach((p, k) => {
      if (k && !p.high && byHeight[k - 1].high) box.append(make('div', { className: 'row line' }, make('span', { textContent: 'Below 2,000 m' })));
      const r = make('button', { type: 'button', className: 'row' }, make('span', { textContent: innerWidth < 700 ? p.name.replace('Passo ', 'P. ') : p.name }), ...dates.map(() => make('i')));
      r.dataset.id = p.id;
      const cell = (e) => { const i = [...r.children].indexOf(e.target) - 1; return i >= 0 ? i : null; };
      r.addEventListener('click', (e) => choose({ place: p.id, at: cell(e) ?? day }));
      r.addEventListener('pointermove', (e) => { const i = cell(e); if (e.pointerType === 'mouse' && i != null) tell(p.id, i); });
      box.append(r);
    });
    box.addEventListener('pointerleave', () => tell(placeById[who] ? who : null, day));
  }
  const top = Math.max(16, ...PLACES.flatMap((p) => wx.places[p.id].days.map((d) => d.snow)));
  box.style.setProperty('--top', top);
  [...box.firstChild.children].slice(1).forEach((b, i) => { b.textContent = say(dates[i], { weekday: 'narrow' }); b.setAttribute('aria-label', say(dates[i], { weekday: 'long', day: 'numeric' })); b.setAttribute('aria-pressed', String(i === day)); });
  box.querySelectorAll('button.row').forEach((r) => {
    const w = wx.places[r.dataset.id];
    r.setAttribute('aria-pressed', String(r.dataset.id === who));
    r.setAttribute('aria-label', `${placeById[r.dataset.id].name}, ${cm(w.sum)} in ten days, most on ${say(w.days[biggest(w.days)].date, { weekday: 'long' })}`);
    [...r.children].slice(1).forEach((c, i) => { c.style.setProperty('--a', w.days[i].snow < 0.3 ? 0 : Math.sqrt(w.days[i].snow / top)); c.classList.toggle('on', i === day); });
  });
  const rh = box.querySelector('button.row').offsetHeight;
  document.querySelectorAll('.key i').forEach((i, k) => { const s = (rh - 5) * Math.sqrt([2, 8, 16][k] / top); i.style.width = `${s}px`; i.style.height = `${s}px`; });
  tell(placeById[who] ? who : null, day);
}
function tell(id, i) {
  if (!wx) return;
  let p = id && placeById[id];
  const best = PLACES.reduce((a, q) => (wx.places[q.id].days[i].snow > wx.places[a.id].days[i].snow ? q : a));
  const most = !p; if (!p) p = best;
  const d = wx.places[p.id].days[i];
  $('#read').replaceChildren(make('b', { textContent: cm(d.snow) }), ` ${p.name}, ${say(d.date, { weekday: 'long', day: 'numeric', month: 'short' })}${most ? ', the most that day' : ''}`);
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
    const t = svg('text', { transform: `translate(${q.x + fs * 0.34} ${H - 14}) rotate(-90)`, 'font-size': fs, style: 'fill:#fff' }); t.textContent = q.p.name.replace('Passo ', phone ? 'P. ' : 'Passo ');
    const g = svg('g', { class: q.p.id === who ? 'sel' : '' }, svg('rect', { class: 'hit', x: q.x - step / 2, y: 0, width: step, height: H }),
      svg('rect', { x: q.x - step / 2, y: q.y, width: step + 0.5, height: H, fill: q.p.id === who ? '#1a2bff' : '#000' }),
      svg('rect', { x: q.x - step / 2, y: q.y - q.d * k, width: step + 0.5, height: q.d * k - 3, fill: '#1a2bff' }), n, t);
    s.append(pickable(g, `${q.p.name}, ${metres(q.p.elev)}, ${Math.round(q.d)} cm of snow`, () => choose({ place: q.p.id, at: day })));
  });
  const u = svg('text', { x: 16, y: 20, 'font-size': 16 }); u.textContent = 'cm'; s.append(u);
  box.replaceChildren(s);
}

// ---------- 7. Temperature: a block from the coldest to the warmest hour ----------
function drawTemps() {
  const box = $('#temps');
  const W = box.clientWidth; if (!W) return;
  const days = daysOf(who); const phone = W < 700;
  const H = phone ? 340 : 440; const lo = Math.min(...days.map((d) => d.min), -2); const hi = Math.max(...days.map((d) => d.max), 2);
  const y = (t) => 34 + ((hi - t) / (hi - lo)) * (H - 100); const step = W / 10; const fs = phone ? 16 : 28;
  $('#cold-who').textContent = `Each day’s range ${whoText()}. White is above freezing, black is below.`;
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'group', 'aria-label': 'Temperature range per day' });
  const zero = y(0);
  days.forEach((d, i) => {
    const x = step * i; const a = y(d.max); const b = Math.max(y(d.min), a + 5);
    const g = svg('g', { class: i === day ? 'sel' : '' }, svg('rect', { class: 'hit', x, y: 0, width: step, height: H }));
    if (a < zero) g.append(svg('rect', { x: x + 1, y: a, width: step - 2, height: Math.min(b, zero) - a, fill: '#fff', stroke: '#000', 'stroke-width': 3 }));
    if (b > zero) { const t0 = Math.max(a, zero); g.append(svg('rect', { x: x + 1, y: t0, width: step - 2, height: Math.max(4, b - t0), fill: '#000' })); }
    [[d.max, a > zero && a - zero < fs + 12 ? zero - 7 : a - 8], [d.min, b < zero + 2 && zero - b < fs + 8 ? zero + fs + 3 : b + fs]].forEach(([t, ty]) => { const n = svg('text', { x: x + step / 2, y: ty, 'text-anchor': 'middle', class: 'n', 'font-size': fs }); n.textContent = deg(t); g.append(n); });
    const w = svg('text', { x: x + step / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': phone ? 15 : 20 }); w.textContent = say(d.date, { weekday: 'short' }); g.append(w);
    s.append(pickable(g, `${say(d.date, { weekday: 'long' })}: ${deg(d.min)} to ${deg(d.max)}`, () => choose({ at: i })));
  });
  s.append(svg('rect', { x: 0, y: zero - 2, width: W, height: 4, fill: '#1a2bff' }));
  box.replaceChildren(s);
}
let wide = innerWidth;
addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; if (wx) { drawProfile(); drawTemps(); drawGrid(); } } });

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

// ---------- 8. Map ----------
let layer = 'depth';
let relief = null;
function drawPins() {
  if (!relief) return;
  const values = {}; const tones = {}; const ranks = {};
  PLACES.forEach((p) => {
    const w = wx?.places[p.id];
    const v = !w ? null : layer === 'depth' ? w.depth : layer === 'fresh' ? w.sum : w.temp;
    values[p.id] = v == null ? '–' : layer === 'temp' ? deg(v) : cmNum(v);
    tones[p.id] = w?.snowing ? 'fall' : '';
    ranks[p.id] = (w?.snowing ? 200 : 0) + (TOUR.includes(p.id) ? 60 : 0) + (p.kind === 'pass' ? 30 : 0) + (['selva', 'corvara', 'arabba', 'canazei', 'seceda', 'ortisei'].includes(p.id) ? 45 : 0);
  });
  relief.set({ values, tones, ranks });
}
document.querySelectorAll('[data-layer]').forEach((b) => b.addEventListener('click', () => { layer = b.dataset.layer; document.querySelectorAll('[data-layer]').forEach((o) => o.setAttribute('aria-pressed', String(o === b))); drawPins(); }));
document.querySelectorAll('[data-map]').forEach((b) => b.addEventListener('click', () => ({ left: () => relief?.turn(0.5), right: () => relief?.turn(-0.5), in: () => relief?.zoom(1.5), out: () => relief?.zoom(1 / 1.5) })[b.dataset.map]()));
function drawPlace() {
  const p = placeById[who] || placeById.selva;
  const w = wx?.places[p.id];
  const kids = [make('h3', { textContent: p.name }), make('p', { textContent: `${metres(p.elev)}, ${p.valley}` })];
  if (w) kids.push(make('dl', {}, ...[['cm on the ground', w.depth == null ? '–' : cmNum(w.depth)], ['cm in 10 days', cmNum(w.sum)], ['cm, last 3 days', cmNum(w.last72)], [SKY(w.code), deg(w.temp)]].map(([t, d]) => make('div', {}, make('dt', { textContent: t }), make('dd', { textContent: d })))));
  const c = camOf(p.id);
  if (c) { const b = make('button', { type: 'button', className: 'go', textContent: `See ${p.name} live` }); b.addEventListener('click', () => openCam(c.id, b)); kids.push(b); }
  $('#place').replaceChildren(...kids);
}
new IntersectionObserver(async ([e], io) => {
  if (!e.isIntersecting) return;
  io.disconnect();
  try {
    relief = await createTerrain({ canvas: $('#terrain'), pins: $('#pins'), places: PLACES, tour: TOUR.map((id) => placeById[id]), onPick: (id) => { choose({ place: id, at: day }, 'map'); relief.select(id); } });
    $('#relief-note').hidden = true;
    if (relief.flat) document.querySelectorAll('[data-map="left"], [data-map="right"]').forEach((b) => { b.hidden = true; });
    drawPins(); relief.select(who); relief.arrive();
  } catch (err) {
    console.warn('Relief map', err);
    $('#map').classList.add('no-relief');
    $('#relief-note').textContent = 'The mountain model did not load. Every place is in the table below.';
    $('#table').open = true;
  }
}, { rootMargin: '700px' }).observe($('#map'));

let sort = ['depth', -1];
function drawTable() {
  const val = (p) => (sort[0] === 'name' ? p.name : wx.places[p.id][sort[0]] ?? -1);
  $('#rows').replaceChildren(...[...PLACES].sort((a, b) => { const x = val(a); const y = val(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort[1]; }).map((p) => {
    const w = wx.places[p.id];
    const b = make('button', { type: 'button' }, `${p.name} `, make('small', { textContent: metres(p.elev) }));
    b.addEventListener('click', () => { choose({ place: p.id, at: day }); $('#map').scrollIntoView(); });
    return make('tr', {}, make('td', {}, b), make('td', { textContent: cm(w.depth) }), make('td', { textContent: cm(w.sum) }), make('td', { textContent: deg(w.temp) }));
  }));
  document.querySelectorAll('thead th').forEach((th) => th.setAttribute('aria-sort', th.firstElementChild.dataset.sort !== sort[0] ? 'none' : sort[1] < 0 ? 'descending' : 'ascending'));
}
document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.sort; sort = [k, sort[0] === k ? -sort[1] : k === 'name' ? 1 : -1]; drawTable(); }));

// ---------- 9. Camera wall: the sharp ones first ----------
const tile = (c, cls) => {
  const img = make('img', { alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
  img.style.objectPosition = `${c.look * 100}% 50%`;
  const info = make('small');
  const b = make('button', { type: 'button' }, img, make('span', { className: 'tag' }, c.title, info));
  const li = make('li', { className: cls }, b);
  img.onerror = () => li.classList.add('gone'); img.onload = () => li.classList.remove('gone');
  b.addEventListener('click', () => openCam(c.id, b));
  return { c, li, img, info };
};
const tiles = [...SHARP.map((c, i) => tile(c, i === 0 || i === 5 ? 'big' : i > 9 ? 'wide' : '')), ...REST.map((c) => tile(c, 'small'))];
const front = tiles.slice(0, SHARP.length);
$('#wall').append(...front.map((t) => t.li));
$('#more').textContent = `${REST.length} smaller cameras`;
$('#more').addEventListener('click', () => { $('#wall').append(...tiles.slice(SHARP.length).map((t) => t.li)); $('#more').hidden = true; pictures(); $('#wall').children[SHARP.length].querySelector('button').focus({ preventScroll: true }); });
function pictures() {
  tiles.filter((t) => t.li.isConnected).forEach(async (t) => {
    try { const n = await newest(t.c, 'tile'); if (t.img.src !== n.src) t.img.src = n.src; t.time = n.time; facts(t); } catch { t.li.classList.add('gone'); }
  });
}
function facts(t) { const w = wx?.places[t.c.place]; t.info.textContent = [t.time, w ? deg(w.temp) : ''].filter(Boolean).join('  '); }
ELSEWHERE.forEach(([n, u], i) => { if (i) $('#elsewhere').append(', '); $('#elsewhere').append(make('a', { href: u, target: '_blank', rel: 'noopener', textContent: n })); });

// ---------- Data and time ----------
async function weather(force) {
  try {
    wx = await loadWeather({ force });
    $('#notice').hidden = !wx.stale;
    if (wx.stale) $('#notice span').textContent = `New data did not arrive. This is from ${clockOf(wx.at)}.`;
    $('#table').hidden = false;
    choose({}); drawNow(); drawPins(); drawTable(); tiles.forEach(facts); camFacts();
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
pictures(); drawPlace();
weather();
let last = Date.now();
function tick() { if (document.hidden || Date.now() - last < 600e3) return; last = Date.now(); pictures(); viewer.refresh(); drawSheet(); weather(); }
setInterval(tick, 60e3);
document.addEventListener('visibilitychange', tick);
