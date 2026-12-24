// Two screens. The first is a choice of places. The second is one place, and nothing on it is about any other.
import { PLACES, placeById, CAMS } from './places.js?v=30';
import { loadWeather, SKY, SKI_HOURS, tempNow } from './weather.js?v=30';
import { createMap } from './map.js?v=30';
import { createViewer, newest, romeToday } from './viewer.js?v=30';

const $ = (s) => document.querySelector(s);
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };

const cm = (v) => (v == null ? 'No data' : v < 0.1 ? '0 cm' : v < 1 ? 'Under 1 cm' : `${Math.round(v)} cm`);
const deg = (t) => `${Math.round(t) < 0 ? '−' : ''}${Math.abs(Math.round(t))}°`;
const metres = (m) => `${m.toLocaleString('en-US')} m`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const say = (iso, o) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T12:00Z`));
const dayName = (iso) => { const d = iso.slice(0, 10); return d === romeToday() ? 'today' : d === romeToday(1) ? 'tomorrow' : say(d, { weekday: 'long' }); };
const clockOf = (ms) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(ms);

let wx = null;
let here = null;
let fromHome = false;
const daysOf = (id) => wx.places[id].days.filter((d) => d.date >= romeToday());
const sky = (w) => (w.snowing ? 'snowing' : SKY(w.code));

// Sharp cameras lead. These places open with a picture.
const camsOf = (id) => CAMS.filter((c) => c.place === id).sort((a, b) => (b.kind === 'round') - (a.kind === 'round'));
const PICTURED = ['cristina', 'montepana', 'saslong', 'dantercepies', 'plandegralba', 'pizsella', 'passosella', 'colrodella', 'seceda', 'colraiser', 'alpedisiusi', 'portavescovo'];
const REST = PLACES.filter((p) => !PICTURED.includes(p.id));

// ---------- First screen ----------
const wet = (d) => d.snow < 0.5 && d.rain >= 1; // rain and no snow to speak of
const fresh = (id) => {
  const [a, b] = daysOf(id);
  return a.snow >= 0.5 ? `${cm(a.snow)} today` : wet(a) ? 'Rain today' : b?.snow >= 0.5 ? `${cm(b.snow)} tomorrow` : b && wet(b) ? 'Rain tomorrow' : 'No new snow';
};
const cards = [
  ...PICTURED.map((id) => {
    const p = placeById[id];
    const cam = camsOf(id)[0];
    const img = make('img', { alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
    img.style.objectPosition = `${cam.look * 100}% 50%`;
    img.onerror = () => { img.style.opacity = 0; }; img.onload = () => { img.style.opacity = 1; };
    const now = make('span'); const snow = make('span');
    $('#grid').append(make('li', {}, make('a', { href: `#${id}` }, make('span', { className: 'pic' }, img), make('b', { textContent: p.name }), now, snow)));
    return { id, cam, img, now, snow };
  }),
  ...REST.map((p) => {
    const now = make('span'); const snow = make('span');
    $('#list').append(make('li', {}, make('a', { href: `#${p.id}` }, make('b', { textContent: p.name }), now, snow)));
    return { id: p.id, now, snow };
  }),
];
function drawHome() {
  const all = PLACES.map((p) => wx.places[p.id]);
  const falling = all.filter((w) => w.snowing).length;
  const high = PLACES.filter((p) => p.high).map((p) => daysOf(p.id));
  const mean = (i) => high.reduce((n, d) => n + (d[i]?.snow ?? 0), 0) / high.length;
  const best = high[0].map((d, i) => ({ date: d.date, snow: mean(i) }));
  const next = best.find((d) => d.snow >= 1);
  const ahead = next ? `About ${Math.round(next.snow)} cm of new snow on the mountains ${dayName(next.date)}.` : 'No new snow on the mountains for ten days.';
  const rainy = PLACES.filter((p) => !p.high && wet(daysOf(p.id)[0])).length;
  $('#sum').textContent = `${falling ? `Snowing now at ${falling} of ${PLACES.length} places. ` : ''}${ahead}${rainy > 2 ? ` Rain today in ${rainy} places lower down.` : ''}`;
  cards.forEach((c) => {
    const w = wx.places[c.id];
    c.now.textContent = `${deg(tempNow(w))}, ${sky(w)}`;
    c.snow.textContent = fresh(c.id);
    c.snow.className = / cm /.test(fresh(c.id)) ? 'some' : 'none';
  });
}
const paintMap = createMap($('#map'), { onLeft: (n) => { $('#map-more').hidden = !n; }, onPick: (id) => { fromHome = true; location.hash = id; } });
function drawMap() {
  paintMap((id) => { const t = Math.round(tempNow(wx.places[id])); return { text: deg(t), frost: t < 0, label: `${placeById[id].name}, ${t} degrees` }; });
  $('#map-time').textContent = `Temperatures at ${clockOf(Date.now())}`;
}

// ---------- Where it is clear, hour by hour ----------
const VIEW = ['seceda', 'dantercepies', 'passosella', 'belvedere', 'portavescovo', 'boe', 'alpedisiusi'];
const SEE = ['Clear', 'Fair', 'Poor', 'In cloud'];
const level = (m) => (m == null ? null : m >= 10000 ? 0 : m >= 4000 ? 1 : m >= 1000 ? 2 : 3);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let viewDay = null;
function drawView() {
  const hourNow = +clockOf(Date.now()).slice(0, 2);
  const [today, tomorrow] = [romeToday(), romeToday(1)];
  const day = viewDay && viewDay >= today ? viewDay : hourNow >= SKI_HOURS.at(-1) ? tomorrow : today;
  const late = (i) => day === today && SKI_HOURS[i] < hourNow;
  const rows = VIEW.map((id) => {
    const hours = wx.places[id].ski?.[day] || [];
    const left = hours.filter((_, i) => !late(i));
    const seen = left.filter((h) => h.see != null);
    return { id, hours, sun: left.reduce((n, h) => n + h.sun, 0), see: seen.length ? seen.reduce((n, h) => n + level(h.see), 0) / seen.length : 9 };
  }).filter((r) => r.hours.length).sort((a, b) => Math.round(b.sun) - Math.round(a.sun) || a.see - b.see);
  $('.view').hidden = !rows.length;
  if (!rows.length) return;
  const when = day === today ? (hourNow > SKI_HOURS[0] ? 'for the rest of today' : 'today') : 'tomorrow';
  const [top] = rows; const n = Math.round(top.sun); const least = Math.round(rows.at(-1).sun);
  $('#view-say').textContent = n >= 1
    ? (least >= 1 && n - least <= 1 ? `Sun on every mountain ${when}, about ${plural(n, 'hour')}.` : `Most sun ${when}: ${placeById[top.id].name}, about ${plural(n, 'hour')}.`)
    : top.see <= 1.5 ? `Hardly any sun ${when}. The best view is from ${placeById[top.id].name}.` : `Hardly any sun ${when}, and poor visibility on every mountain.`;
  $('#view-day').replaceChildren(...[[today, 'Today'], [tomorrow, 'Tomorrow']].map(([d, t]) => { const b = make('button', { type: 'button', textContent: t }); b.setAttribute('aria-pressed', String(d === day)); b.addEventListener('click', () => { viewDay = d; drawView(); $(`#view-day button:nth-child(${d === today ? 1 : 2})`).focus({ preventScroll: true }); }); return b; }));
  $('#view').replaceChildren(
    make('thead', {}, make('tr', {}, make('th', { scope: 'col' }, make('span', { className: 'sr', textContent: 'Mountain' })), ...SKI_HOURS.map((h) => make('th', { scope: 'col', textContent: String(h) })))),
    make('tbody', {}, ...rows.map((r) => make('tr', {}, make('th', { scope: 'row' }, make('a', { href: `#${r.id}`, textContent: placeById[r.id].name })),
      ...r.hours.map((h, i) => { const l = level(h.see); const sunny = h.sun >= 0.5 && l !== 3; const text = `${l == null ? 'No data' : SEE[l]}${sunny ? ', sun' : ''}`;
        return make('td', { className: `s${l ?? 'x'}${late(i) ? ' late' : ''}`, title: `${SKI_HOURS[i]}:00, ${text}` }, sunny ? make('i', { className: 'sun' }) : '', make('span', { className: 'sr', textContent: text })); })))));
}

// ---------- Ten days of temperature and sun ----------
let tenDay = 0;
function drawTen() {
  const part = (high) => PLACES.filter((p) => p.high === high).map((p) => daysOf(p.id));
  const [hi, lo] = [part(true), part(false)];
  const avg = (list, i, k) => list.reduce((s, d) => s + d[i][k], 0) / list.length;
  const days = hi[0].map((d, i) => ({ date: d.date, hi: [avg(hi, i, 'min'), avg(hi, i, 'max')], lo: [avg(lo, i, 'min'), avg(lo, i, 'max')], sun: d.sun == null ? 0 : avg(hi, i, 'sun'), light: d.light || 9 }));
  tenDay = Math.min(tenDay, days.length - 1);
  const top = Math.ceil((Math.max(...days.flatMap((d) => [...d.hi, ...d.lo])) + 0.5) / 5) * 5; const low = Math.floor((Math.min(...days.flatMap((d) => [...d.hi, ...d.lo])) - 0.5) / 5) * 5;
  const y = (t) => ((top - t) / (top - low)) * 100;
  const bar = (cls, [a, b]) => { const s = make('span', { className: cls }); s.style.top = `${y(b)}%`; s.style.height = `max(4px, ${y(a) - y(b)}%)`; return s; };
  const lines = make('div', { className: 'grid-lines', ariaHidden: 'true' });
  for (let t = low; t <= top; t += 5) if (t % 10 === 0 || top - low <= 15) { const l = make('span', { className: t === 0 ? 'zero' : '' }, make('b', { textContent: deg(t) })); l.style.top = `${y(t)}%`; lines.append(l); }
  const words = (d) => { const n = d.sun < 0.5 ? 'no sun' : `${plural(Math.round(d.sun), 'hour')} of sun`; const D = d.date === romeToday() ? 'Today' : d.date === romeToday(1) ? 'Tomorrow' : say(d.date, { weekday: 'long' }); return `${D}: mountains ${deg(d.hi[0])} to ${deg(d.hi[1])}, villages ${deg(d.lo[0])} to ${deg(d.lo[1])}, ${n}.`; };
  const cols = days.map((d, i) => {
    const disc = make('i'); disc.style.setProperty('--f', Math.sqrt(Math.min(1, d.sun / d.light)));
    const b = make('button', { type: 'button', className: 'day' }, make('span', { className: 'temps' }, bar('hi', d.hi), bar('lo', d.lo)), make('span', { className: 'disc' }, disc), make('span', { className: 'num', textContent: d.sun < 0.5 ? '–' : String(Math.round(d.sun)) }), make('span', { className: 'date' }, make('b', { textContent: say(d.date, { weekday: 'short' }).slice(0, 2) }), String(+d.date.slice(8))));
    b.setAttribute('aria-label', words(d)); b.setAttribute('aria-pressed', String(i === tenDay));
    const pick = () => { tenDay = i; cols.forEach((c, k) => c.setAttribute('aria-pressed', String(k === i))); $('#ten-say').textContent = words(d); };
    b.addEventListener('click', pick); b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') pick(); });
    return b;
  });
  $('#ten').replaceChildren(lines, ...cols);
  $('#ten-say').textContent = words(days[tenDay]);
}
function pictures() {
  cards.filter((c) => c.cam).forEach(async (c) => {
    try { const n = await newest(c.cam, 'tile'); if (c.img.src !== n.src) c.img.src = n.src; } catch { c.img.style.opacity = 0; }
  });
}

// ---------- One place ----------
const viewer = createViewer($('#viewer'), { onFull: (on) => $('#full').setAttribute('aria-label', on ? 'Close full screen' : 'Full screen') });
function showCam(cam) {
  viewer.setCam(cam);
  [...$('#tabs').children].forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cam === cam.id)));
}
function drawPlace() {
  if (!here || !wx) return;
  const w = wx.places[here];
  const days = daysOf(here);
  $('#now').replaceChildren(
    make('div', {}, make('dt', { textContent: 'Now' }), make('dd', { textContent: deg(tempNow(w)) }), make('dd', { className: 'word', textContent: cap(sky(w)) })),
    make('div', {}, make('dt', { textContent: 'On the ground' }), make('dd', { textContent: w.depth == null ? '–' : String(Math.round(w.depth)) }), make('dd', { className: 'word', textContent: 'cm of snow' })),
  );
  const real = days.find((d) => d.snow >= 0.5); // a few flakes in the rain do not count
  $('#next').textContent = w.snowing
    ? (w.until ? `It should stop snowing ${dayName(w.until)} at about ${w.until.slice(11, 16)}.` : 'It keeps snowing for the coming days.')
    : !real ? 'No snow is expected in the next ten days.'
      : w.next?.slice(0, 10) === real.date ? `Next snow ${dayName(w.next)} at about ${w.next.slice(11, 16)}.` : `Next snow ${dayName(real.date) === say(real.date, { weekday: 'long' }) ? `on ${say(real.date, { weekday: 'long', day: 'numeric', month: 'long' })}` : dayName(real.date)}.`;
  const top = Math.max(15, ...days.map((d) => d.snow));
  $('#days').replaceChildren(...days.map((d) => {
    const bar = make('i'); bar.style.width = d.snow < 0.5 ? '0' : `${(d.snow / top) * 100}%`;
    return make('tr', { className: d.snow < 0.5 ? 'dry' : '' },
      make('th', { scope: 'row', textContent: d.date === romeToday() ? 'Today' : say(d.date, { weekday: 'short', day: 'numeric' }) }),
      make('td', {}, make('span', { className: 'snow' }, make('span', { className: 'track' }, bar), make('span', { textContent: wet(d) ? 'Rain' : d.snow < 0.1 ? '–' : d.snow < 1 ? '<1 cm' : `${Math.round(d.snow)} cm` }))),
      make('td', { textContent: deg(d.min) }), make('td', { textContent: deg(d.max) }));
  }));
}

let homeAt = 0;
function route() {
  const id = decodeURIComponent(location.hash.slice(1));
  const p = placeById[id];
  if (!here) homeAt = scrollY;
  here = p ? id : null;
  $('#home').hidden = Boolean(p);
  $('#place').hidden = !p;
  if (!p) { document.title = 'Sella Ronda'; if (wx) drawMap(); scrollTo(0, homeAt); return; }
  document.title = `${p.name}, Sella Ronda`;
  $('#name').textContent = p.name;
  $('#where').textContent = `${metres(p.elev)}, ${p.valley}`;
  const cams = camsOf(id);
  $('#cam').hidden = !cams.length;
  $('#tabs').hidden = cams.length < 2;
  $('#tabs').replaceChildren(...cams.map((c, i) => {
    const b = make('button', { type: 'button', textContent: `Camera ${i + 1}` });
    b.dataset.cam = c.id; b.title = c.title;
    b.addEventListener('click', () => showCam(c));
    return b;
  }));
  if (cams.length) showCam(cams[0]);
  drawPlace();
  scrollTo(0, 0);
  $('#name').focus({ preventScroll: true });
}
$('#back').addEventListener('click', (e) => { e.preventDefault(); if (fromHome) history.back(); else location.hash = ''; });
$('#home').addEventListener('click', (e) => { if (e.target.closest('a[href^="#"]')) fromHome = true; });
addEventListener('hashchange', () => { route(); if (!here) fromHome = false; });

// ---------- Data and time ----------
async function weather(force) {
  try {
    wx = await loadWeather({ force });
    $('#notice').hidden = !wx.stale;
    if (wx.stale) $('#notice span').textContent = `The weather is from ${clockOf(wx.at)}. A newer report did not arrive.`;
    document.body.classList.remove('no-weather');
    drawHome(); drawMap(); drawView(); drawTen(); drawPlace();
  } catch {
    if (wx) return;
    document.body.classList.add('no-weather');
    $('#sum').textContent = 'The weather did not load. The cameras still work.';
    $('#notice span').textContent = '';
    $('#notice').hidden = false;
  }
}
$('#retry').addEventListener('click', () => weather(true));
route(); pictures(); weather();

let last = Date.now();
// The temperatures move with the clock.
const minute = () => { if (document.hidden || !wx) return; drawHome(); if (!here) drawMap(); drawPlace(); };
setTimeout(() => { minute(); setInterval(minute, 60e3); }, 60e3 - (Date.now() % 60e3) + 50);
document.addEventListener('visibilitychange', minute);
function tick() { if (document.hidden || Date.now() - last < 600e3) return; last = Date.now(); pictures(); if (here && !$('#cam').hidden) viewer.refresh(); weather(); }
setInterval(tick, 60e3);
document.addEventListener('visibilitychange', tick);

// Safari can hold on to an old page. When a newer one is out, load it.
const VERSION = 30;
async function newer() {
  try {
    const v = +(await (await fetch(`version.txt?${Date.now()}`, { cache: 'no-store' })).text());
    if (v > VERSION && new URLSearchParams(location.search).get('v') !== String(v)) location.replace(`?v=${v}${location.hash}`);
  } catch { /* offline */ }
}
newer();
document.addEventListener('visibilitychange', () => { if (!document.hidden) newer(); });
