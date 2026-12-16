// Sella Ronda snow: the 28 places of the dashboard, from Open-Meteo. "Lifts" are the places at 2,000 m and up.
const PAGE = "https://hamutaluziel.github.io/Hamutal/sella-new/", ZONE = "Europe/Rome", UP = 2000;
const PLACES = [ // id, name, elevation in m, latitude, longitude
  ["ortisei", "Ortisei", 1236, 46.5763, 11.6715], ["resciesa", "Resciesa", 2132, 46.5880, 11.6740], ["cristina", "Santa Cristina", 1428, 46.5597, 11.7177],
  ["colraiser", "Col Raiser", 2106, 46.5740, 11.7050], ["montepana", "Monte Pana", 1600, 46.5445, 11.7320], ["selva", "Selva", 1563, 46.5574, 11.7605],
  ["plandegralba", "Plan de Gralba", 2095, 46.5254, 11.7714], ["dantercepies", "Dantercepies", 2298, 46.5522, 11.8139], ["saslong", "Ciampinoi", 2249, 46.5472, 11.7640],
  ["pizsella", "Piz Sella", 2284, 46.5261, 11.7689], ["seceda", "Seceda", 2518, 46.6012, 11.7228], ["alpedisiusi", "Alpe di Siusi", 1844, 46.5440, 11.6330],
  ["passosella", "Passo Sella", 2218, 46.5086, 11.7628], ["passogardena", "Passo Gardena", 2121, 46.5508, 11.8083], ["campitello", "Campitello", 1448, 46.4766, 11.7407],
  ["colrodella", "Col Rodella", 2395, 46.4956, 11.7481], ["canazei", "Canazei", 1460, 46.4769, 11.7709], ["belvedere", "Belvedere", 2382, 46.4810, 11.7930],
  ["pordoi", "Passo Pordoi", 2239, 46.4878, 11.8140], ["corvara", "Corvara", 1568, 46.5503, 11.8734], ["colfosco", "Colfosco", 1645, 46.5520, 11.8480],
  ["lavilla", "La Villa", 1433, 46.5838, 11.8994], ["sancassiano", "San Cassiano", 1537, 46.5701, 11.9361], ["badia", "Badia", 1324, 46.6158, 11.8937],
  ["boe", "Boè", 2224, 46.5353, 11.8467], ["arabba", "Arabba", 1602, 46.4989, 11.8748], ["portavescovo", "Porta Vescovo", 2478, 46.4732, 11.8675],
  ["campolongo", "Campolongo", 1875, 46.5200, 11.8742]];
const PASS = [["passogardena", "Passo Gardena"], ["passosella", "Passo Sella"], ["pordoi", "Passo Pordoi"], ["campolongo", "Passo Campolongo"]];
const API = "https://api.open-meteo.com/v1/forecast?latitude=" + PLACES.map(p => p[3]).join(",") + "&longitude=" + PLACES.map(p => p[4]).join(",")
  + "&elevation=" + PLACES.map(p => p[2]).join(",") + "&current=temperature_2m,snow_depth&daily=snowfall_sum&forecast_days=11&timezone=Europe%2FRome";

// from start.js, as they are
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const daysFrom = (first, n) => Array.from({ length: n }, (_, i) => first + i);
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

// The dashboard's look: ice field, black ink, square shapes, no red. Dark mode: black field, white ink.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" }, LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const G = { light: "#9AD4FF", dark: "#000000" }, INK = { light: "#000000", dark: "#FFFFFF" }, GRAY = { light: "#000000B3", dark: "#FFFFFFB3" };
const MUTED = { light: "#000000A3", dark: "#FFFFFF99" }, NEW = { light: "#0A3D73", dark: "#9AD4FF" };
const BLOCK = { light: "#000000", dark: "#1B3B52" }, ON = { light: "#9AD4FF", dark: "#FFFFFF" }, ON2 = { light: "#9AD4FFC0", dark: "#FFFFFFC0" };
const ROOT = { containerBackground: { linear: [G, G] }, tint: NEW, color: INK, lineGap: 3, padding: 4, ...FULL };
const T = (s, font, weight = "regular", color = INK, o = {}) => Text(String(s), { font, weight, color, lineLimit: 1, ...o });
const minus = s => String(s).replace("-", "−"), thousands = n => (n >= 1000 ? Math.floor(n / 1000) + "," + String(n % 1000).padStart(3, "0") : String(n));

// All numbers for one picture. Lifts: the average of the places at 2,000 m and up.
const view = ctx => {
  const d = ctx.state.d; if (!d) return null;
  const n = d.p[0][2].length, off = Math.max(0, Math.min(dayOf(ctx.now, ZONE) - d.d0, n - 10)), days = daysFrom(d.d0 + off, 10);
  const us = ctx.units.system === "us", fahr = ctx.units.temperature === "fahrenheit", unit = us ? "in" : "cm";
  const cm = v => Math.round(us ? v / 2.54 : v), deg = v => (v == null ? "–" : minus(Math.round(fahr ? v * 1.8 + 32 : v)) + (fahr ? "°F" : "°C"));
  const places = PLACES.map(([id, name, elev], i) => { const [depth, temp, snow] = d.p[i], next = snow.slice(off, off + 10); return { id, name, elev, up: elev >= UP, depth, temp, next, add: next.reduce((a, b) => a + b, 0) }; });
  const lifts = places.filter(p => p.up), daily = days.map((_, i) => lifts.reduce((a, p) => a + (p.next[i] || 0), 0) / lifts.length);
  const total = daily.reduce((a, b) => a + b, 0), top = Math.max(...daily), big = daily.indexOf(top);
  const v = lifts.map(p => p.depth).filter(x => x != null).map(cm), lo = Math.min(...v), hi = Math.max(...v);
  const when = big === 0 ? "today" : big === 1 ? "tomorrow" : big < 7 ? "on " + sayDay(days[big], "en-GB", { weekday: "long" }) : "on " + sayDay(days[big], "en-GB", { weekday: "short", day: "numeric", month: "short" });
  const head = top >= 10 ? "Big snow " + when : top >= 3 ? "Snow " + when : top >= 1 ? "A little snow " + when : total >= 1 ? "Only a dusting ahead" : "No new snow soon";
  const height = m => (us ? thousands(Math.round(m * 3.281)) + " ft" : thousands(m) + " m");
  return { days, daily, total, top, big, unit, cm, deg, height, places, head, hit: top >= 1, day: big === 0 ? "today" : sayDay(days[big], "en-GB", { weekday: "short" }),
    span: !v.length ? "–" : (lo === hi ? "" : lo + "–") + hi + " " + unit, byId: Object.fromEntries(places.map(p => [p.id, p])),
    sorted: places.slice().sort((a, b) => (b.depth ?? -1) - (a.depth ?? -1)) };
};

// Parts. Heights: top 54 (76 with its line), strip 64, passes 100, List header 32. Whole rows fill the rest.
const again = (align = "topTrailing") => Button({ action: "refresh" }, Icon("arrow-clockwise", { font: 17, color: GRAY, width: 32, height: 32, frameAlign: align, label: "Refresh" }));
const top = (v, btn, line) => VStack({ align: "leading", spacing: 4, ...LEFT, height: line ? 76 : 54, frameAlign: "topLeading" }, HStack({ align: "top", spacing: 24, ...LEFT },
  VStack({ align: "leading", spacing: 2 }, T("New in 10 days", 15, "regular", GRAY), T(v ? "+" + v.cm(v.total) + " " + v.unit : "–", 28, "bold", NEW, { contentTransition: "numericText", accentable: true })),
  VStack({ align: "leading", spacing: 6 }, T("Snow depth", 15, "regular", GRAY), T(v ? v.span : "–", 15, "semibold", INK, { contentTransition: "numericText" })),
  Spacer({ minLength: 0 }), btn ? again() : null), line ? T(v ? v.head : "Snow report", 15, "regular", GRAY, LEFT) : null);
// 10 days of new snow on the lifts. The biggest day is a black block.
const strip = (v, w) => HStack({ spacing: 0, ...LEFT }, daysFrom(0, 10).map(i => {
  const day = v ? v.days[i] : null, n = v ? v.cm(v.daily[i]) : 0, hit = v && v.hit && i === v.big, c = hit ? ON : n >= 1 ? INK : MUTED;
  const name = day == null ? "–" : sayDay(day, "en-GB", { weekday: "short" }).slice(0, 2);   // Mo Tu We: 10 columns are narrow
  return ZStack({ width: w, height: 64, label: (day == null ? "" : sayDay(day, "en-GB", { weekday: "long" })) + ", " + n + " " + (v ? v.unit : "cm") + " new snow" }, hit ? Rectangle({ fill: BLOCK }) : null,
    VStack({ spacing: 2 }, T(name, 15, "regular", hit ? ON2 : MUTED), Icon("snowflake", { font: 17, color: c, hidden: n < 1 }), T(v ? n : "–", 15, "semibold", c, { monospacedDigit: true })));
}));
const passes = v => Grid({ hSpacing: 8, vSpacing: 16, height: 100 }, [0, 2].map(r => GridRow(PASS.slice(r, r + 2).map(([id, name]) => {
  const p = v ? v.byId[id] : null;
  return Link(PAGE + "#" + id, VStack({ align: "leading", spacing: 6, ...LEFT }, T(name, 15, "regular", GRAY),
    HStack({ align: "baseline", spacing: 8 }, T(p && p.depth != null ? v.cm(p.depth) + " " + v.unit : "–", 15, "semibold"), T(p ? "+" + v.cm(p.add) + " new" : "", 15, "regular", NEW))));
}))));
const depth = (v, p) => (p.depth == null ? "–" : v.cm(p.depth) + " " + v.unit), more = (v, p) => "+" + v.cm(p.add);
const row = (v, h) => p => Link(PAGE + "#" + p.id, HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  T(p.name, 15, "semibold", INK, LEFT), T(depth(v, p), 15, "regular", INK, { width: 52, frameAlign: "trailing", monospacedDigit: true }),
  T(more(v, p), 15, "semibold", v.cm(p.add) >= 1 ? NEW : MUTED, { width: 40, frameAlign: "trailing", monospacedDigit: true }),
  T(v.deg(p.temp), 15, "regular", GRAY, { width: 50, frameAlign: "trailing", monospacedDigit: true })));
const row2 = (v, h) => p => Link(PAGE + "#" + p.id, HStack({ spacing: 8, height: h, maxWidth: "infinity" },
  VStack({ align: "leading", spacing: 6, ...LEFT }, T(p.name, 15, "semibold"), T(v.height(p.elev) + " · " + v.deg(p.temp), 15, "regular", GRAY)),
  VStack({ align: "trailing", spacing: 6 }, T(depth(v, p), 15, "semibold", INK, { monospacedDigit: true }), T(more(v, p) + " new", 15, "regular", v.cm(p.add) >= 1 ? NEW : MUTED, { monospacedDigit: true }))));
const list = (v, h, pad, kind = row) => v ? List({ id: "places", spacing: 0 },
  Header({ height: 32, padding: { trailing: pad ? 32 : 0 } }, T("Snow at " + v.places.length + " places", 17, "semibold", INK, { ...LEFT, minScale: 0.8 })), v.sorted.map(kind(v, h)))
  : T("Loading the snow report", 15, "regular", GRAY, { ...FULL, frameAlign: "topLeading" });

widget = {
  layout: 2,
  initialState: { d: null },
  refreshMinutes: 60,
  async load(ctx) {
    const r = await fetch(API);
    if (!r.ok) throw new Error("HTTP " + r.status + " for snow forecast: " + (await r.text()).slice(0, 200));
    const all = await r.json(), got = Array.isArray(all) ? all : [all];
    if (got.length !== PLACES.length || !got[0].daily) throw new Error("Snow forecast came back for " + got.length + " places");
    ctx.state.d = { at: ctx.now, d0: dayOf(got[0].daily.time[0], ZONE), p: got.map(x => [x.current?.snow_depth == null ? null : Math.round(x.current.snow_depth * 100),
      x.current?.temperature_2m ?? null, (x.daily?.snowfall_sum ?? []).map(s => (s == null ? 0 : Math.round(s * 10) / 10))]) };
  },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  leftOut: { small: ["refresh"] },
  timeline(ctx) { return midnights(ctx.now); },
  render(ctx) {
    const v = view(ctx), f = ctx.family, W = ctx.width - 40, H = ctx.height - 40, base = { ...ROOT, spacing: 0, align: "leading" };
    if (f === "small") return VStack({ ...base, fullBleed: true, padding: 0 },
      VStack({ align: "leading", spacing: 4, padding: { top: 20, leading: 20, trailing: 20, bottom: 12 }, ...LEFT }, T("Sella Ronda", 15, "semibold"), T("Snow " + (v ? v.span : "–"), 13, "regular", GRAY)),
      VStack({ align: "leading", spacing: 2, padding: { top: 12, leading: 20, trailing: 20, bottom: 20 }, ...FULL, frameAlign: "bottomLeading", background: BLOCK },
        T(v && v.hit ? "New snow " + v.day : "New snow", 15, "regular", ON2), v && v.hit ? T("+" + v.cm(v.top) + " " + v.unit, 28, "bold", ON, { accentable: true }) : T(v ? "None soon" : "–", 20, "bold", ON)));
    if (f === "medium") return VStack(base, top(v, true), Spacer({ minLength: 0 }), strip(v, W / 10));
    if (f === "large") return VStack(base, top(v, true), Spacer({ height: 12 }), strip(v, W / 10), Spacer({ height: 16 }), list(v, (H - 146 - 32) / 4));
    if (f === "extraWide") { const c = (W - 32) / 2;
      return HStack({ ...base, align: "top", spacing: 32 },
        VStack({ width: c, maxHeight: "infinity", spacing: 0, align: "leading" }, top(v, false, true), Spacer({ height: 12 }), strip(v, c / 10), Spacer({ height: 16 }), passes(v), Spacer({ minLength: 0 })),
        ZStack({ align: "topTrailing", width: c, maxHeight: "infinity" }, list(v, (H - 32) / 5, true, row2), again("trailing"))); }
    return VStack(base, top(v, true, true), Spacer({ height: 12 }), strip(v, W / 10), Spacer({ height: 16 }), passes(v), Spacer({ height: 16 }), list(v, (H - 284 - 32) / 5));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const v = view(ctx); return VStack({ spacing: 0 }, Icon("snowflake", { font: 13, label: "New snow, 10 days" }),
      Text(v ? "+" + v.cm(v.total) : "–", { font: 20, weight: "bold", lineLimit: 1, minScale: 0.6 }), Text(v ? v.unit : "cm", { font: 13, color: "secondary", lineLimit: 1 })); },
    rectangular: ctx => { const v = view(ctx); return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, Text("Sella Ronda", { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(!v ? "Snow report" : v.hit ? "+" + v.cm(v.top) + " " + v.unit + " new " + v.day : "No new snow soon", { font: 15, lineLimit: 1, minScale: 0.6 }),
      Text(v ? "Depth " + v.span : "Loading", { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary" })); },
    inline: ctx => { const v = view(ctx); return Text(!v ? "Sella Ronda snow" : v.hit ? "Sella Ronda +" + v.cm(v.top) + " " + v.unit + " " + v.day : "Sella Ronda: no new snow", { lineLimit: 1 }); },
  },
};
