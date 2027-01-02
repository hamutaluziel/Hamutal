// Two screens. The first is a choice of places. The second is one place, and nothing on it is about any other.
import { PLACES, placeById, CAMS, camById, NEAR, OWN_SITE } from './places.js?v=33';
import { loadWeather, SKY, tempNow, hourAt } from './weather.js?v=33';
import { createMap } from './map.js?v=33';
import { createViewer, newest, romeToday } from './viewer.js?v=33';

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
    const orig = cam.page ? [make('a', { className: 'orig', href: cam.page, target: '_blank', rel: 'noopener', textContent: 'Original camera ↗', title: `Open the original camera: ${cam.title}` })] : [];
    $('#grid').append(make('li', {}, make('a', { href: `#${id}` }, make('span', { className: 'pic' }, img), make('b', { textContent: p.name }), now, snow), ...orig));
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
// The map is the forecast. 0 is now, and every step is an hour further.
const ahead = $('#ahead');
let step = 0; let running = 0;
const HIGH = PLACES.filter((p) => p.high);
const hourStart = () => Math.floor(Date.now() / 3600e3) * 3600e3;
function drawMap() {
  if (!wx) return;
  const ms = step ? hourStart() + step * 3600e3 : Date.now();
  const at = Object.fromEntries(PLACES.map((p) => { const w = wx.places[p.id]; const h = hourAt(w, ms); return [p.id, step ? h : { t: tempNow(w), s: w.snowing ? Math.max(0.4, h.s) : 0 }]; }));
  paintMap((id) => { const t = Math.round(at[id].t); return { text: deg(t), frost: t < 0, label: `${placeById[id].name}, ${t} degrees` }; });
  const [hh, mm] = clockOf(ms).split(':').map(Number); const clock = hh + mm / 60;
  paintMap.sky((id) => at[id].s, Math.min(1, Math.max(0, clock < 12 ? 7.8 - clock : clock - 16.2) / 1.6));
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(ms);
  const day = iso === romeToday() ? 'Today' : iso === romeToday(1) ? 'Tomorrow' : say(iso, { weekday: 'long', day: 'numeric', month: 'long' });
  $('#map-time').textContent = step ? `${day}, ${clockOf(ms)}` : `Now, ${clockOf(ms)}`;
  const deep = HIGH.reduce((n, p) => { const l = wx.places[p.id].line; const a = Math.floor((Date.now() - l.from) / 3600e3) + 1; return n + l.s.slice(a, a + step).reduce((x, y) => x + y, 0); }, 0) / HIGH.length;
  $('#map-snow').textContent = !step ? 'Press play to see the next ten days' : deep < 0.5 ? 'No new snow yet' : `${Math.round(deep)} cm of new snow by then`;
  ahead.setAttribute('aria-valuetext', $('#map-time').textContent);
}
function drawAhead() {
  const l = wx.places[PLACES[0].id].line; const start = hourStart();
  ahead.max = Math.max(1, Math.floor((l.from + (l.t.length - 1) * 3600e3 - start) / 3600e3));
  const days = daysOf(PLACES[0].id);
  $('#ahead-days').replaceChildren(...days.map((d, i) => { const noon = (l.from + 12 * 3600e3 + (Date.parse(`${d.date}T00:00Z`) - Date.parse(`${days[0].date}T00:00Z`)) - start) / 3600e3; const x = noon / ahead.max; const n = make('span', { textContent: say(d.date, { weekday: 'short' }).slice(0, 2) }); n.style.left = `calc(5px + (100% - 10px) * ${x})`; n.hidden = x < 0.02 || x > 0.985; return n; }));
}
function stop() { cancelAnimationFrame(running); running = 0; $('#run').classList.remove('on'); $('#run').setAttribute('aria-label', 'Play the next ten days'); }
$('#run').addEventListener('click', () => {
  if (!wx) return;
  if (running) { stop(); return; }
  if (step >= +ahead.max) step = 0;
  $('#run').classList.add('on'); $('#run').setAttribute('aria-label', 'Pause');
  let was = performance.now(); let part = step;
  const go = (now) => {
    part = Math.min(+ahead.max, part + Math.min(100, now - was) / 110); was = now; // about nine hours a second
    if (Math.floor(part) !== step) { step = Math.floor(part); ahead.value = step; drawMap(); }
    if (step >= +ahead.max || here) stop(); else running = requestAnimationFrame(go);
  };
  running = requestAnimationFrame(go);
});
ahead.addEventListener('input', () => { stop(); step = +ahead.value; drawMap(); });
function pictures() {
  cards.filter((c) => c.cam).forEach(async (c) => {
    try { const n = await newest(c.cam, 'tile'); if (c.img.src !== n.src) c.img.src = n.src; } catch { c.img.style.opacity = 0; }
  });
}

// ---------- One place ----------
const viewer = createViewer($('#viewer'), { onFull: (on) => $('#full').setAttribute('aria-label', on ? 'Close full screen' : 'Full screen') });
function showCam(cam) {
  viewer.setCam(cam);
  const page = $('#cam-page');
  page.hidden = !cam.page;
  if (cam.page) { page.href = cam.page; page.title = `Open the original camera: ${cam.title}`; }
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
  const own = camsOf(id);
  const cams = own.length ? own : (NEAR[id] || []).map(([c, look]) => ({ ...camById[c], look }));
  const from = [...new Set(cams.map((c) => placeById[c.place].name))];
  $('#borrowed').hidden = own.length > 0;
  $('#borrowed').replaceChildren(own.length ? '' : `${p.name} has no camera we can show here. ${from.length > 1 ? 'These are the nearest ones' : `This is the nearest one, at ${from[0]}`}.`,
    ...(OWN_SITE[id] && !own.length ? [' ', make('a', { href: OWN_SITE[id], target: '_blank', rel: 'noopener', textContent: `Watch the camera in ${p.name}` })] : []));
  $('#cam').hidden = !cams.length;
  $('#tabs').hidden = cams.length < 2;
  $('#tabs').replaceChildren(...cams.map((c, i) => {
    const b = make('button', { type: 'button', textContent: own.length ? `Camera ${i + 1}` : placeById[c.place].name });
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
    drawHome(); drawAhead(); drawMap(); drawPlace();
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
const minute = () => { if (document.hidden || !wx) return; drawHome(); if (!here && !running) drawMap(); drawPlace(); };
setTimeout(() => { minute(); setInterval(minute, 60e3); }, 60e3 - (Date.now() % 60e3) + 50);
document.addEventListener('visibilitychange', minute);
function tick() { if (document.hidden || Date.now() - last < 600e3) return; last = Date.now(); pictures(); if (here && !$('#cam').hidden) viewer.refresh(); weather(); }
setInterval(tick, 60e3);
document.addEventListener('visibilitychange', tick);

// Safari can hold on to an old page. When a newer one is out, load it.
const VERSION = 34;
async function newer() {
  try {
    const v = +(await (await fetch(`version.txt?${Date.now()}`, { cache: 'no-store' })).text());
    if (v > VERSION && new URLSearchParams(location.search).get('v') !== String(v)) location.replace(`?v=${v}${location.hash}`);
  } catch { /* offline */ }
}
newer();
document.addEventListener('visibilitychange', () => { if (!document.hidden) newer(); });
