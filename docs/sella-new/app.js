import { PLACES, placeById, VALLEYS, TOUR, CAMS, camById, ELSEWHERE } from './places.js?v=4';
import { loadWeather, SKY } from './weather.js?v=4';
import { createViewer, newest, romeToday } from './viewer.js?v=4';
import { createTerrain } from './terrain.js?v=4';

const $ = (s) => document.querySelector(s);
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

// ---------- Words and numbers ----------
const cmNum = (v) => (v <= 0.04 ? '0' : v < 1 ? '<1' : String(Math.round(v)));
const cm = (v) => (v == null ? 'No data' : `${cmNum(v)} cm`);
const deg = (t) => `${Math.round(t) < 0 ? '−' : ''}${Math.abs(Math.round(t))}°`;
const metres = (m) => `${m.toLocaleString('en-US')} m`;
const noon = (iso) => new Date(`${iso.slice(0, 10)}T12:00Z`);
const say = (iso, o) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(noon(iso));
const dayName = (iso, cap = false) => {
  const d = iso.slice(0, 10);
  const w = d === romeToday() ? 'today' : d === romeToday(1) ? 'tomorrow' : say(d, { weekday: 'long' });
  return cap ? w[0].toUpperCase() + w.slice(1) : w;
};
const clockOf = (ms) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(ms);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const span = (vals, f) => { const lo = f(Math.min(...vals)); const hi = f(Math.max(...vals)); return lo === hi ? hi : `${lo} to ${hi}`; };
const HIGH = PLACES.filter((p) => p.high);
const LOW = PLACES.filter((p) => !p.high);
const KIND = { village: 'village', lift: 'lift station', pass: 'mountain pass' };

let wx = null;
let chosen = 'selva';

// ---------- Viewer ----------
let saved = read('sella.saved', []).filter((id) => camById[id]);
const viewer = createViewer($('#viewer'), { onFull: (on) => $('#full').setAttribute('aria-label', on ? 'Close full screen' : 'Full screen') });

function camFacts() {
  const cam = viewer.cam;
  if (!cam) return;
  const p = placeById[cam.place];
  const w = wx?.places[p.id];
  $('#cam-facts').textContent = w
    ? `${metres(p.elev)}, ${deg(w.temp)} and ${SKY(w.code)}. ${w.depth == null ? '' : `${cm(w.depth)} on the ground.`}`
    : metres(p.elev);
}
function showCam(id) {
  const cam = camById[id];
  viewer.setCam(cam);
  $('#cam-title').textContent = cam.title;
  $('#cam-title').className = cam.title.length > 14 ? 'long' : '';
  $('#cam-page').href = cam.page;
  camFacts();
  markSaved();
}
function step(d) {
  // Saved cameras come first, then the rest around the tour.
  const order = [...saved, ...CAMS.map((c) => c.id).filter((id) => !saved.includes(id))];
  showCam(order[(order.indexOf(viewer.cam.id) + d + order.length) % order.length]);
}
$('#prev').addEventListener('click', () => step(-1));
$('#next').addEventListener('click', () => step(1));
$('#star').addEventListener('click', () => toggleSaved(viewer.cam.id));

function toggleSaved(id) {
  saved = saved.includes(id) ? saved.filter((s) => s !== id) : [...saved, id];
  save('sella.saved', saved);
  markSaved();
  if (filter === 'saved') applyFilter();
}
function markSaved() {
  const on = saved.includes(viewer.cam?.id);
  $('#star').setAttribute('aria-pressed', String(on));
  $('#star').setAttribute('aria-label', on ? 'Remove from saved cameras' : 'Save this camera');
  document.querySelectorAll('.keep').forEach((b) => b.setAttribute('aria-pressed', String(saved.includes(b.dataset.cam))));
  const chip = $('#chips [data-filter="saved"]');
  if (chip) chip.textContent = saved.length ? `Saved (${saved.length})` : 'Saved';
}
const openCam = (id, from) => { showCam(id); viewer.openFull(from); };
const camOf = (placeId) => CAMS.find((c) => c.place === placeId);

// ---------- Snowing now ----------
function drawNow() {
  const all = PLACES.map((p) => ({ p, w: wx.places[p.id] }));
  const falling = all.filter((o) => o.w.snowing).sort((a, b) => b.w.days[0].snow - a.w.days[0].snow);
  const dates = all[0].w.days.map((d) => d.date);
  const high = dates.map((_, i) => mean(HIGH.map((p) => wx.places[p.id].days[i].snow)));
  const best = high.indexOf(Math.max(...high));
  const bestDay = dayName(dates[best]);
  const about = high[best] < 1 ? 'less than 1 cm' : `about ${Math.round(high[best])} cm`;
  const biggest = high[best] >= 0.5 ? `The biggest day is ${bestDay}, with ${about} on the mountain.` : 'No real snowfall is expected in the next ten days.';

  let list;
  if (falling.length) {
    $('#now-title').textContent = falling.length === 1 ? `Snowing now at ${falling[0].p.name}` : `Snowing now at ${falling.length} places`;
    $('#now-lead').textContent = biggest;
    $('#falls-title').textContent = falling.length > 8 ? 'Most snow today' : 'Where it is falling';
    list = falling.slice(0, 8).map(({ p, w }) => [p, w.until ? `until about ${w.until.slice(11, 16)}${w.until.slice(0, 10) === romeToday() ? '' : ` ${dayName(w.until)}`}` : 'no end in sight yet', w.days[0].snow, 'today']);
  } else {
    const due = all.filter((o) => o.w.next).sort((a, b) => a.w.next.localeCompare(b.w.next) || b.w.sum - a.w.sum);
    const first = due[0]?.w.next;
    $('#now-title').textContent = !first ? 'No snow in sight' : `Snow arrives ${dayName(first)}`;
    $('#now-lead').textContent = first ? `The first flakes are due at ${due[0].p.name} at about ${first.slice(11, 16)}. ${biggest}` : biggest;
    $('#falls-title').textContent = first ? 'First to get snow' : 'Last three days';
    list = first
      ? due.slice(0, 6).map(({ p, w }) => [p, `${dayName(w.next)} at about ${w.next.slice(11, 16)}`, w.days.find((d) => d.date === w.next.slice(0, 10))?.snow ?? 0, 'that day'])
      : [...all].sort((a, b) => b.w.last72 - a.w.last72).slice(0, 6).map(({ p, w }) => [p, metres(p.elev), w.last72, '']);
  }
  $('#falls').replaceChildren(...list.map(([p, when, amount, tail]) => {
    const b = make('button', { type: 'button' }, make('b', { textContent: p.name }), make('span', { textContent: when }), make('em', { textContent: `${cm(amount)} ${tail}`.trim() }));
    const c = camOf(p.id);
    b.addEventListener('click', () => (c ? openCam(c.id, b) : pick(p.id, true)));
    b.setAttribute('aria-label', `${p.name}, ${when}, ${cm(amount)} ${tail}. ${c ? 'Open the camera' : 'Show on the map'}`);
    return make('li', {}, b);
  }));
  const depth = (ps) => { const v = ps.map((p) => wx.places[p.id].depth).filter((d) => d != null); return v.length ? `${span(v, (d) => cmNum(d))} cm` : 'No data'; };
  const facts = [
    ['On the ground, mountain', depth(HIGH)],
    ['On the ground, villages', depth(LOW)],
    ['Fell in the last 24 hours', `${span(PLACES.map((p) => wx.places[p.id].last24), cmNum)} cm`],
    ['Temperature now', span(PLACES.map((p) => wx.places[p.id].temp), deg)],
  ];
  $('#sums').replaceChildren(...facts.map(([t, d]) => make('div', {}, make('dt', { textContent: t }), make('dd', { textContent: d }))));
  $('#now-grid').hidden = false;
}

// ---------- Ten days ----------
let source = 'high';
let dayAt = null;
(function fillSource() {
  const s = $('#source');
  s.append(new Option('Mountain average, 2,000 m and up', 'high'), new Option('Village average, below 2,000 m', 'low'));
  VALLEYS.forEach((v) => {
    const g = make('optgroup', { label: v });
    PLACES.filter((p) => p.valley === v).forEach((p) => g.append(new Option(`${p.name}, ${metres(p.elev)}`, p.id)));
    s.append(g);
  });
  s.addEventListener('change', () => { source = s.value; dayAt = null; drawDays(); });
}());

function daysOf(src) {
  const ps = src === 'high' ? HIGH : src === 'low' ? LOW : [placeById[src]];
  return wx.places[ps[0].id].days.map((d, i) => {
    const day = ps.map((p) => wx.places[p.id].days[i]);
    return { date: d.date, snow: mean(day.map((x) => x.snow)), max: mean(day.map((x) => x.max)), min: mean(day.map((x) => x.min)) };
  });
}
function drawDays() {
  const days = daysOf(source);
  const top = Math.max(...days.map((d) => d.snow));
  if (dayAt == null) dayAt = days.findIndex((d) => d.snow === top);
  const max = Math.max(20, Math.ceil(top / 5) * 5 + 5);
  const box = $('#stakes');
  box.style.setProperty('--max', max);
  box.replaceChildren(...days.map((d, i) => {
    const pole = make('span', { className: 'pole' }, make('i'), make('u'));
    pole.style.setProperty('--snow', `${(d.snow / max) * 100}%`);
    const b = make('button', { type: 'button', className: d.snow < 0.5 ? 'dry' : '' }, pole,
      make('span', { className: 'cm', textContent: cmNum(d.snow) }),
      make('span', { className: 'when' }, i === 0 ? 'Today' : say(d.date, { weekday: 'short' }), make('small', { textContent: say(d.date, { day: 'numeric' }) })));
    b.setAttribute('aria-pressed', String(i === dayAt));
    b.setAttribute('aria-label', `${say(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${cm(d.snow)} of new snow, ${deg(d.min)} to ${deg(d.max)}`);
    b.addEventListener('click', () => { dayAt = i; [...box.children].forEach((c, k) => c.setAttribute('aria-pressed', String(k === i))); drawDay(); });
    return b;
  }));
  const px = () => box.style.setProperty('--cm', `${box.querySelector('.pole').clientHeight / max}px`);
  requestAnimationFrame(px);
  drawDays.fit = px;
  drawDay();
}
addEventListener('resize', () => drawDays.fit?.());

function drawDay() {
  const d = daysOf(source)[dayAt];
  const who = source === 'high' ? 'on the mountain' : source === 'low' ? 'in the villages' : `at ${placeById[source].name}`;
  const rank = PLACES.map((p) => [p, wx.places[p.id].days[dayAt].snow]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const most = rank[0][1];
  const text = make('div', {}, make('h3', { textContent: `${dayName(d.date, true)}, ${say(d.date, { day: 'numeric', month: 'long' })}` }),
    make('p', { textContent: `${d.snow < 0.04 ? 'No new snow' : `${d.snow < 1 ? 'Less than 1' : Math.round(d.snow)} cm of new snow`} ${who}, with ${deg(d.min)} at the coldest and ${deg(d.max)} at the warmest.` }),
    make('p', { textContent: 'Each band on a stake is 5 cm.' }));
  const right = make('div');
  if (most >= 0.5) {
    right.append(make('h3', { textContent: 'Most snow that day' }));
    const ul = make('ul', { className: 'bars' });
    rank.forEach(([p, v]) => { const i = make('i'); i.style.setProperty('--w', `${(v / most) * 100}%`); ul.append(make('li', {}, make('span', { textContent: p.name }), i, make('b', { textContent: cm(v) }))); });
    right.append(ul);
  } else right.append(make('p', { textContent: 'It stays dry, or close to it, at all 28 places.' }));
  $('#day').replaceChildren(text, right);
}

// ---------- Map ----------
let layer = 'depth';
let relief = null;
function drawPins() {
  if (!relief) return;
  const values = {}; const tones = {}; const ranks = {};
  PLACES.forEach((p) => {
    const w = wx?.places[p.id];
    const v = !w ? null : layer === 'depth' ? w.depth : layer === 'fresh' ? w.sum : w.temp;
    values[p.id] = v == null ? '–' : layer === 'temp' ? deg(v) : layer === 'fresh' ? `+${cmNum(v)}` : cmNum(v);
    tones[p.id] = w?.snowing ? 'fall' : p.high ? 'high' : 'low';
    ranks[p.id] = (w?.snowing ? 200 : 0) + (TOUR.includes(p.id) ? 60 : 0) + (p.kind === 'pass' ? 30 : 0) + (['selva', 'corvara', 'arabba', 'canazei', 'seceda', 'ortisei'].includes(p.id) ? 45 : 0);
  });
  relief.set({ values, tones, ranks });
}
document.querySelectorAll('[data-layer]').forEach((b) => b.addEventListener('click', () => {
  layer = b.dataset.layer;
  document.querySelectorAll('[data-layer]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
  drawPins();
}));
document.querySelectorAll('[data-map]').forEach((b) => b.addEventListener('click', () => {
  ({ left: () => relief?.turn(0.5), right: () => relief?.turn(-0.5), in: () => relief?.zoom(1.5), out: () => relief?.zoom(1 / 1.5) })[b.dataset.map]();
}));

function drawPlace() {
  const p = placeById[chosen];
  const w = wx?.places[p.id];
  const cams = CAMS.filter((c) => c.place === p.id);
  const parts = [];
  if (cams[0]) {
    const img = make('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
    img.style.objectPosition = `${cams[0].look * 100}% 50%`;
    const shot = make('button', { type: 'button', className: 'shot' }, img);
    img.onerror = () => shot.remove();
    newest(cams[0]).then((n) => { img.src = n.src; }, () => shot.remove());
    shot.setAttribute('aria-label', `Open the camera: ${cams[0].title}`);
    shot.addEventListener('click', () => openCam(cams[0].id, shot));
    parts.push(shot);
  }
  const body = make('div', { className: 'in' }, make('h3', { textContent: p.name }), make('p', { textContent: `${metres(p.elev)}, ${KIND[p.kind]}${p.kind === 'pass' ? '' : `, ${p.valley}`}` }));
  if (w) {
    const best = w.days.reduce((a, d) => (d.snow > a.snow ? d : a));
    const rows = [['Now', `${deg(w.temp)}, ${SKY(w.code)}`], ['On the ground', cm(w.depth)], ['Last 3 days', cm(w.last72)], ['Next 10 days', cm(w.sum)]];
    if (best.snow >= 0.5) rows.push(['Biggest day', `${dayName(best.date, true)}, ${cm(best.snow)}`]);
    body.append(make('dl', {}, ...rows.map(([t, d]) => make('div', {}, make('dt', { textContent: t }), make('dd', { textContent: d })))));
  }
  const fc = make('button', { type: 'button', className: 'link', textContent: `Day by day for ${p.name}` });
  fc.addEventListener('click', () => { source = p.id; $('#source').value = p.id; dayAt = null; if (wx) drawDays(); $('#forecast').scrollIntoView(); });
  body.append(fc);
  parts.push(body);
  $('#place').replaceChildren(...parts);
}
function pick(id, go) {
  chosen = id;
  relief?.select(id);
  drawPlace();
  try { history.replaceState(history.state, '', `#${id}`); } catch { /* sandboxed */ }
  if (go) $('#relief').scrollIntoView({ block: 'start' });
}

new IntersectionObserver(async ([e], io) => {
  if (!e.isIntersecting) return;
  io.disconnect();
  try {
    relief = await createTerrain({ canvas: $('#terrain'), pins: $('#pins'), places: PLACES, tour: TOUR.map((id) => placeById[id]), onPick: (id) => pick(id, false) });
    $('#relief-note').hidden = true;
    if (relief.flat) document.querySelectorAll('[data-map="left"], [data-map="right"]').forEach((b) => { b.hidden = true; });
    relief.night(document.documentElement.dataset.light === 'night');
    drawPins();
    relief.select(chosen);
    relief.arrive();
  } catch (err) {
    console.warn('Relief map', err);
    $('#map').classList.add('no-relief');
    $('#relief-note').textContent = 'The mountain model did not load on this device. Every place is still in the table and the forecast.';
    $('#table').open = true;
  }
}, { rootMargin: '500px' }).observe($('#map'));

// ---------- Table ----------
let sort = ['depth', -1];
function drawTable() {
  if (!wx) return;
  const val = (p) => (sort[0] === 'name' ? p.name : wx.places[p.id][sort[0]] ?? -1);
  const rows = [...PLACES].sort((a, b) => { const x = val(a); const y = val(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort[1]; });
  $('#rows').replaceChildren(...rows.map((p) => {
    const w = wx.places[p.id];
    const b = make('button', { type: 'button' }, p.name, make('small', { textContent: metres(p.elev) }));
    b.addEventListener('click', () => pick(p.id, true));
    return make('tr', {}, make('td', {}, b), make('td', { textContent: cm(w.depth) }), make('td', { className: 'new', textContent: cm(w.sum) }), make('td', { textContent: deg(w.temp) }));
  }));
  document.querySelectorAll('thead th').forEach((th) => th.setAttribute('aria-sort', th.firstElementChild.dataset.sort !== sort[0] ? 'none' : sort[1] < 0 ? 'descending' : 'ascending'));
}
document.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.sort;
  sort = [k, sort[0] === k ? -sort[1] : k === 'name' ? 1 : -1];
  drawTable();
}));

// ---------- Camera wall ----------
let filter = 'all';
let whole = false;
const FIRST = 12;
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/></svg>';
const tiles = CAMS.map((c) => {
  const p = placeById[c.place];
  const img = make('img', { alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
  const open = make('button', { type: 'button', className: 'open' }, make('span', { className: 'pic' }, img), make('span', { className: 'name', textContent: c.title }), make('span', { className: 'info' }));
  const keep = make('button', { type: 'button', className: 'keep', innerHTML: STAR });
  keep.dataset.cam = c.id;
  keep.setAttribute('aria-label', `Keep ${c.title} in saved cameras`);
  const li = make('li', { className: c.kind === 'flat' ? '' : 'broad' }, open, keep);
  img.style.objectPosition = `${c.look * 100}% 50%`;
  img.onerror = () => li.classList.add('gone');
  img.onload = () => li.classList.remove('gone');
  open.addEventListener('click', () => openCam(c.id, open));
  keep.addEventListener('click', () => toggleSaved(c.id));
  return { c, p, li, img, info: open.querySelector('.info') };
});
// One long panorama, three pictures, two shorter panoramas, three pictures, and again.
function layout(shown) {
  const flat = shown.filter((t) => t.c.kind === 'flat'); const broad = shown.filter((t) => t.c.kind !== 'flat');
  const out = [];
  while (flat.length || broad.length) {
    const lead = broad.shift();
    if (lead) { lead.li.classList.add('lead-cam'); out.push(lead); }
    const pair = broad.length === 1 ? [] : broad.splice(0, 2);
    pair.forEach((t) => t.li.classList.remove('lead-cam'));
    out.push(...flat.splice(0, 3), ...pair);
  }
  return out;
}
function applyFilter() {
  const shown = filter === 'saved' ? saved.map((id) => tiles.find((t) => t.c.id === id)) : tiles.filter((t) => filter === 'all' || t.p.valley === filter);
  const cut = filter === 'all' && !whole;
  $('#wall').replaceChildren(...layout(shown).slice(0, cut ? FIRST : undefined).map((t) => t.li));
  $('#more').hidden = !cut;
  $('#empty').hidden = filter !== 'saved' || shown.length > 0;
  document.querySelectorAll('#chips button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
  wallPictures();
}
[['all', `All ${CAMS.length}`], ['saved', 'Saved'], ...VALLEYS.map((v) => [v, v])].forEach(([k, t]) => {
  if (k !== 'all' && k !== 'saved' && !tiles.some((x) => x.p.valley === k)) return;
  const b = make('button', { type: 'button', textContent: t });
  b.dataset.filter = k;
  b.addEventListener('click', () => { filter = k; applyFilter(); });
  $('#chips').append(b);
});
$('#more').textContent = `Show all ${CAMS.length} cameras`;
$('#more').addEventListener('click', () => { whole = true; applyFilter(); $('#wall').children[FIRST].querySelector('button').focus({ preventScroll: true }); });
function wallPictures() {
  tiles.filter((t) => t.li.isConnected).forEach(async (t) => {
    try {
      const n = await newest(t.c);
      if (t.img.src !== n.src) t.img.src = n.src;
      t.time = n.time;
      tileFact(t);
    } catch { t.li.classList.add('gone'); }
  });
  $('#cams-time').textContent = `Newest pictures as of ${clockOf(Date.now())}`;
}
function tileFact({ c, p, info, time }) {
  const w = wx?.places[p.id];
  info.textContent = [c.kind === 'round' ? `360°${time ? ` at ${time}` : ''}` : '', metres(p.elev), w ? (w.snowing ? 'snowing' : deg(w.temp)) : ''].filter(Boolean).join(', ');
}
const wallFacts = () => tiles.forEach(tileFact);
ELSEWHERE.forEach(([n, u], i) => { if (i) $('#elsewhere').append(', '); $('#elsewhere').append(make('a', { href: u, target: '_blank', rel: 'noopener', textContent: n })); });

// ---------- Light, data and time ----------
function light() {
  const h = +new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Rome' }).format(new Date());
  const day = wx && Date.now() - wx.at < 3600e3 ? wx.places.selva.isDay : h >= 8 && h < 17;
  document.documentElement.dataset.light = day ? 'day' : 'night';
  relief?.night(!day);
}
async function weather(force) {
  try {
    wx = await loadWeather({ force });
    $('#notice').hidden = !wx.stale;
    if (wx.stale) $('#notice span').textContent = `New snow data did not arrive. This is the report from ${clockOf(wx.at)}.`;
    light();
    $('#forecast').hidden = false;
    $('#table').hidden = false;
    drawNow(); drawDays(); drawPins(); drawPlace(); drawTable(); wallFacts(); camFacts();
  } catch {
    if (wx) return;
    $('#now-title').textContent = 'The snow report is not in yet';
    $('#now-lead').textContent = 'The cameras still work. The weather service did not answer this time.';
    $('#notice span').textContent = 'It often works a minute later.';
    $('#notice').hidden = false;
  }
}
$('#retry').addEventListener('click', () => weather(true));

const fromLink = () => { const id = decodeURIComponent(location.hash.slice(1)); return placeById[id] ? id : null; };
addEventListener('hashchange', () => { const id = fromLink(); if (id) pick(id, true); });

const link = fromLink();
if (link) chosen = link;
showCam((link && camOf(link)?.id) || saved[0] || 'rodella');
applyFilter(); markSaved(); wallFacts(); drawPlace(); light();
weather().then(() => { if (link) $('#relief').scrollIntoView({ behavior: 'instant', block: 'start' }); });

// Pictures every 10 minutes and the snow report every 30, only while the page is in view.
let last = Date.now();
function tick() {
  if (document.hidden || Date.now() - last < 600e3) return;
  last = Date.now();
  wallPictures(); viewer.refresh(); weather(); light();
}
setInterval(tick, 60e3);
document.addEventListener('visibilitychange', tick);
