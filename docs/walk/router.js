'use strict';
/* On-device walking router for north Tel Aviv.
   Uses a path graph built from OpenStreetMap (graph.json) and builds winding routes:
   many waypoints placed on paths and in parks, edges already walked in the same route
   are heavily penalised (no there-and-back), out-and-back spurs are cut out, and
   candidates are scored for turns, greenery, newness and straight stretches. */
const Router = (() => {
  // edge classes: 0 path/footway, 1 quiet (service, living street, crossing),
  // 2 residential, 3 sidewalk along a road, 4 busy street, 5 major road
  const W = [0.8, 0.95, 1.15, 1.35, 1.9, 3.2];
  const INTEREST = [2.2, 1.5, 1.0, 0.3, 0, 0];
  let G = null, loading = null;

  const LAT0 = 32.11, LNG0 = 34.80;
  const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110540;
  const X = lng => (lng - LNG0) * KX, Y = lat => (lat - LAT0) * KY;

  async function load(url) {
    if (G) return G;
    if (!loading) loading = (async () => {
      const r = await fetch(url, { cache: 'force-cache' });
      if (!r.ok) throw new Error('graph ' + r.status);
      const j = await r.json();
      const [la0, ln0] = j.origin, sc = j.scale;
      const n = j.nodes.length / 2;
      const lat = new Float64Array(n), lng = new Float64Array(n), x = new Float64Array(n), y = new Float64Array(n);
      for (let i = 0; i < n; i++) { lat[i] = la0 + j.nodes[2 * i] / sc; lng[i] = ln0 + j.nodes[2 * i + 1] / sc; x[i] = X(lng[i]); y[i] = Y(lat[i]); }
      const m = j.edges.length;
      const ea = new Int32Array(m), eb = new Int32Array(m), ek = new Uint8Array(m), eg = new Uint8Array(m), el = new Float32Array(m), geo = new Array(m);
      const adj = Array.from({ length: n }, () => []);
      j.edges.forEach((e, i) => {
        ea[i] = e[0]; eb[i] = e[1]; ek[i] = e[2]; eg[i] = e[3]; el[i] = Math.max(1, e[4]);
        const g = []; for (let k = 0; k < e[5].length; k += 2) g.push([la0 + e[5][k] / sc, ln0 + e[5][k + 1] / sc]);
        geo[i] = g;
        adj[e[0]].push(i); adj[e[1]].push(i);
      });
      // node interest: best incident edge, park edges count extra; dead ends are never waypoints
      const interest = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let best = 0;
        for (const e of adj[i]) best = Math.max(best, INTEREST[ek[e]] + (eg[e] ? 1.2 : 0));
        interest[i] = adj[i].length >= 3 ? best : -9;
      }
      // spatial grid for nearest-node lookups
      const CELL = 100, grid = new Map();
      for (let i = 0; i < n; i++) {
        const k = Math.floor(x[i] / CELL) + ',' + Math.floor(y[i] / CELL);
        let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
      }
      G = { n, m, lat, lng, x, y, ea, eb, ek, eg, el, geo, adj, interest, grid, CELL, bbox: j.bbox };
      return G;
    })().catch(e => { loading = null; throw e; });
    return loading;
  }

  function near(px, py, r) {
    const out = [], c = G.CELL, R = Math.ceil(r / c);
    const cx = Math.floor(px / c), cy = Math.floor(py / c);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const a = G.grid.get((cx + i) + ',' + (cy + j)); if (!a) continue;
      for (const v of a) { const d = Math.hypot(G.x[v] - px, G.y[v] - py); if (d <= r) out.push([v, d]); }
    }
    return out;
  }
  function nearest(p, r = 400) {
    const c = near(X(p.lng), Y(p.lat), r);
    let best = null; for (const [v, d] of c) if (!best || d < best[1]) best = [v, d];
    return best;
  }
  function covers(p) { if (!G) return false; const b = nearest(p, 300); return !!b; }

  // ---- public shelters (set from app.js): snapped to graph nodes, with a grid for lookups
  let SH = null;
  const SH_NEAR = 70;          // a shelter counts as "on the route" within this many metres of it
  function setShelters(list) {
    const grid = new Map(), pts = [];
    list.forEach((sh, i) => {
      const x = X(sh.lng), y = Y(sh.lat);
      const nn = G ? nearest(sh, 120) : null;
      pts.push({ i, x, y, node: nn ? nn[0] : null });
      const k = Math.floor(x / 200) + ',' + Math.floor(y / 200);
      let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(pts.length - 1);
    });
    const byNode = new Map(); pts.forEach((p, k) => { if (p.node != null) byNode.set(p.node, k); });
    SH = { list, pts, grid, byNode, snapped: !!G, nodes: new Set(byNode.keys()) };
  }
  function sheltersNear(px, py, r) {
    const out = [], R = Math.ceil(r / 200), cx = Math.floor(px / 200), cy = Math.floor(py / 200);
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const a = SH.grid.get((cx + i) + ',' + (cy + j)); if (!a) continue;
      for (const k of a) { const p = SH.pts[k]; const d = Math.hypot(p.x - px, p.y - py); if (d <= r) out.push([k, d]); }
    }
    return out;
  }
  // walk the route; a shelter is "passed" where the route comes within SH_NEAR of it
  function shelterGaps(coords) {
    if (!SH) return null;
    // every pass counts (a route may pass the same shelter twice); one pass per shelter per 150 m
    const passes = [], lastAt = new Map(); let along = 0, prev = null;
    const mark = k => { const l = lastAt.get(k); if (l == null || along - l > 150) passes.push([k, along]); lastAt.set(k, along); };
    for (const c of coords) {
      const x = X(c.lng), y = Y(c.lat);
      if (prev) along += Math.hypot(x - prev.x, y - prev.y);
      prev = { x, y };
      for (const [k] of sheltersNear(x, y, SH_NEAR)) mark(k);
      if (G && SH.nodes.size) {
        // passing the graph junction a shelter is reached from also counts
        for (const [v] of near(x, y, 0.6)) { const k = SH.byNode.get(v); if (k != null) mark(k); }
      }
    }
    const at = passes.map(p => p[1]).sort((a, b) => a - b);
    const stops = [0, ...at, along];
    let maxGap = 0; for (let i = 1; i < stops.length; i++) maxGap = Math.max(maxGap, stops[i] - stops[i - 1]);
    let inner = 0; for (let i = 1; i < at.length; i++) inner = Math.max(inner, at[i] - at[i - 1]);
    const firstGap = at.length ? at[0] : along, lastGap = at.length ? along - at[at.length - 1] : along;
    const first = new Map(); for (const [k, a] of passes) if (!first.has(k)) first.set(k, a);
    return { maxGap, inner, firstGap, lastGap, count: first.size, onRoute: [...first.entries()].map(([k, a]) => ({ shelter: SH.list[SH.pts[k].i], along: a })).sort((a, b) => a.along - b.along) };
  }
  function passAlongs(coords) {
    const out = []; let along = 0, prev = null;
    for (const c of coords) {
      const x = X(c.lng), y = Y(c.lat);
      if (prev) along += Math.hypot(x - prev.x, y - prev.y);
      prev = { x, y };
      if (sheltersNear(x, y, SH_NEAR).length) { out.push(along); continue; }
      if (G) for (const [v] of near(x, y, 0.6)) if (SH.byNode.has(v)) { out.push(along); break; }
    }
    return out;
  }
  function nearestShelter(p) {
    if (!SH) return null;
    let r = 300, c = [];
    while (!c.length && r <= 4800) { c = sheltersNear(X(p.lng), Y(p.lat), r); r *= 2; }
    if (!c.length) return null;
    c.sort((a, b) => a[1] - b[1]);
    return { shelter: SH.list[SH.pts[c[0][0]].i], dist: c[0][1] };
  }
  // waypoint on a shelter: the nearest unused shelter node to the shape point
  function snapShelter(p, taken, radius) {
    if (!SH) return null;
    let best = null, bd = Infinity;
    for (const [k, d] of sheltersNear(X(p.lng), Y(p.lat), radius)) {
      const v = SH.pts[k].node; if (v == null || taken.has(v)) continue;
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  // ---- A* with per-route edge penalties
  class Heap {
    constructor() { this.k = []; this.v = []; }
    push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
    pop() { const k = this.k, v = this.v, top = v[0], last = k.pop(), lv = v.pop(); if (k.length) { let i = 0; const n = k.length; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= last) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = last; v[i] = lv; } return top; }
    get size() { return this.k.length; }
  }
  let MILD = false;  // shelter mode: legs between shelters stay close to the shortest way
  function edgeCost(e, used, hist) {
    if (MILD) {
      let c = G.el[e] * (1 + (W[G.ek[e]] - 1) * 0.35) * (G.eg[e] ? 0.92 : 1);
      if (hist && hist.has(e)) c *= 1.15;
      const u = used.get(e); if (u) c *= 3 * u;
      return c;
    }
    let c = G.el[e] * W[G.ek[e]] * (G.eg[e] ? 0.7 : 1);
    if (hist && hist.has(e)) c *= 1.7;
    const u = used.get(e); if (u) c *= 25 * u;
    return c;
  }
  function astar(s, t, used, hist) {
    if (s === t) return [];
    const n = G.n, dist = new Float64Array(n).fill(Infinity), prevE = new Int32Array(n).fill(-1);
    const tx = G.x[t], ty = G.y[t], h = v => Math.hypot(G.x[v] - tx, G.y[v] - ty) * 0.55;
    const heap = new Heap(); dist[s] = 0; heap.push(h(s), s);
    const done = new Uint8Array(n);
    while (heap.size) {
      const u = heap.pop(); if (done[u]) continue; done[u] = 1;
      if (u === t) break;
      for (const e of G.adj[u]) {
        const v = G.ea[e] === u ? G.eb[e] : G.ea[e];
        const nd = dist[u] + edgeCost(e, used, hist);
        if (nd < dist[v]) { dist[v] = nd; prevE[v] = e; heap.push(nd + h(v), v); }
      }
    }
    if (prevE[t] < 0) return null;
    const path = []; let v = t;
    while (v !== s) { const e = prevE[v]; path.push(e); v = G.ea[e] === v ? G.eb[e] : G.ea[e]; }
    return path.reverse();
  }

  // route as a node sequence + edge sequence; remove u→v→u spurs repeatedly
  function nodesOf(s, edges) { const ns = [s]; let v = s; for (const e of edges) { v = G.ea[e] === v ? G.eb[e] : G.ea[e]; ns.push(v); } return ns; }
  function removeSpurs(s, edges, keep) {
    let es = edges.slice(), changed = true;
    while (changed) {
      changed = false;
      let v = s;
      for (let i = 0; i + 1 < es.length; i++) {
        const apex = G.ea[es[i]] === v ? G.eb[es[i]] : G.ea[es[i]];
        // a spur whose tip is a shelter is kept: going in to reach a shelter is the point
        if (es[i] === es[i + 1] && !(keep && keep.has(apex))) { es.splice(i, 2); changed = true; break; }
        v = apex;
      }
    }
    // also cut short "lollipops": a loop that leaves and returns to the same node within 250 m on a dead end
    return es;
  }

  function coordsOf(s, edges) {
    const out = [{ lat: G.lat[s], lng: G.lng[s] }]; let v = s;
    for (const e of edges) {
      const fwd = G.ea[e] === v;
      const g = fwd ? G.geo[e] : G.geo[e].slice().reverse();
      for (const p of g) out.push({ lat: p[0], lng: p[1] });
      v = fwd ? G.eb[e] : G.ea[e];
      out.push({ lat: G.lat[v], lng: G.lng[v] });
    }
    return out;
  }

  // ---- route quality measures
  function measure(s, edges, hist) {
    let len = 0, green = 0, paths = 0, busy = 0, reused = 0, newLen = 0;
    const cnt = new Map();
    for (const e of edges) cnt.set(e, (cnt.get(e) || 0) + 1);
    for (const e of edges) {
      const L = G.el[e]; len += L;
      if (G.eg[e]) green += L;
      if (G.ek[e] <= 1) paths += L;
      if (G.ek[e] >= 4) busy += L;
      if (cnt.get(e) > 1) reused += L;
      if (!hist || !hist.has(e)) newLen += L;
    }
    // straight stretches and turns, from the drawn geometry
    const pts = coordsOf(s, edges).map(p => ({ x: X(p.lng), y: Y(p.lat) }));
    const seg = []; for (let i = 1; i < pts.length; i++) { const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, L = Math.hypot(dx, dy); if (L > 0.5) seg.push({ L, a: Math.atan2(dy, dx) }); }
    let run = 0, runA = null, longest = 0, longRuns = 0, turns = 0, sinceTurn = 999;
    const dA = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d); };
    for (const sg of seg) {
      if (runA === null || dA(sg.a, runA) < 0.35) { run += sg.L; runA = runA === null ? sg.a : runA; }
      else { if (run > 350) longRuns += run - 350; longest = Math.max(longest, run); run = sg.L; runA = sg.a; }
    }
    longest = Math.max(longest, run); if (run > 350) longRuns += run - 350;
    for (let i = 1; i < seg.length; i++) { sinceTurn += seg[i - 1].L; if (dA(seg[i].a, seg[i - 1].a) > 0.7 && sinceTurn > 40) { turns++; sinceTurn = 0; } }
    // straightness: share of 600 m windows whose start-to-end distance is over 85% of the walked distance
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    let win = 0, straightWin = 0, j = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i && cum[i] - cum[i - 1] < 0.01) continue;
      while (j < pts.length - 1 && cum[j] - cum[i] < 600) j++;
      if (cum[j] - cum[i] < 590) break;
      win++;
      if (Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y) > 0.85 * (cum[j] - cum[i])) straightWin++;
    }
    const straightShare = win ? straightWin / win : 0;
    // "feels like there-and-back": share of the route within 35 m of a part walked 250 m+ earlier
    const cellOf = (px, py) => Math.floor(px / 35) + ',' + Math.floor(py / 35);
    const seen = new Map(); let close = 0, samples = 0, nextAt = 0;
    for (let i = 0; i < pts.length; i++) {
      if (cum[i] < nextAt) continue; nextAt = cum[i] + 15; samples++;
      const cx = Math.floor(pts[i].x / 35), cy = Math.floor(pts[i].y / 35);
      let hit = false;
      for (let a = -1; a <= 1 && !hit; a++) for (let b = -1; b <= 1 && !hit; b++) {
        const arr = seen.get((cx + a) + ',' + (cy + b));
        if (arr) for (const k of arr) if (cum[i] - cum[k] > 250 && Math.hypot(pts[k].x - pts[i].x, pts[k].y - pts[i].y) < 35) { hit = true; break; }
      }
      if (hit) close++;
      const key = cellOf(pts[i].x, pts[i].y); let arr = seen.get(key); if (!arr) seen.set(key, arr = []); arr.push(i);
    }
    const closeShare = samples ? close / samples : 0;
    return { len, straightShare, closeShare, green: green / len, paths: paths / len, busy: busy / len, reused: reused / len, newShare: newLen / len, longest, longRuns: longRuns / len, turnsPerKm: turns / (len / 1000) };
  }

  // ---- waypoints: geometric shape snapped to interesting junctions
  function snapWaypoint(p, taken, radius) {
    const c = near(X(p.lng), Y(p.lat), radius);
    let best = null, bs = -Infinity;
    for (const [v, d] of c) {
      if (taken.has(v)) continue;
      const sc = G.interest[v] - d / (radius * 0.6);
      if (sc > bs) { bs = sc; best = v; }
    }
    return best;
  }

  // route through a sequence of nodes; edges already used in this route are penalised
  const legLen = leg => leg.reduce((a, e) => a + G.el[e], 0);
  function routeSeq(seq, hist) {
    const used = new Map(); let edges = [];
    for (let i = 1; i < seq.length; i++) {
      let leg = astar(seq[i - 1], seq[i], used, hist);
      if (!leg) return null;
      if (MILD) {
        // shelter mode: a short overlap beats a long detour that would skip past shelters
        const plain = astar(seq[i - 1], seq[i], new Map(), hist);
        if (plain && legLen(leg) > legLen(plain) * 1.2 + 40) leg = plain;
      }
      for (const e of leg) used.set(e, (used.get(e) || 0) + 1);
      edges = edges.concat(leg);
    }
    return edges;
  }
  // shelter mode: while some stretch has no shelter for over 680 m, add the shelter nearest to
  // the middle of that stretch as an extra turning point and route again
  function repairGaps(seq, edges, hist, taken, target) {
    const s0 = seq[0];
    for (let round = 0; round < 12; round++) {
      const coords = coordsOf(s0, edges);
      const cum = [0]; for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + Math.hypot(X(coords[i].lng) - X(coords[i - 1].lng), Y(coords[i].lat) - Y(coords[i - 1].lat)));
      const g = shelterGaps(coords);
      if (target && cum[cum.length - 1] > target * 1.12) break;
      // only stretches between two shelters: the way from the door to the first shelter can't be fixed
      const stops = [...new Set(passAlongs(coords))].sort((a, b) => a - b);
      let worst = null;
      for (let i = 1; i < stops.length; i++) { const L = stops[i] - stops[i - 1]; if (L > 690 && (!worst || L > worst.L)) worst = { a: stops[i - 1], b: stops[i], L }; }
      if (!worst) break;
      // point in the middle of the gap, and which leg (between seq[k] and seq[k+1]) it lies on
      const mid = (worst.a + worst.b) / 2;
      let ci = cum.findIndex(c => c >= mid); if (ci < 0) ci = coords.length - 1;
      const mp = coords[ci];
      const legEnd = []; { let v = s0, k = 1, along = 0; for (const e of edges) { along += G.el[e]; v = G.ea[e] === v ? G.eb[e] : G.ea[e]; if (k < seq.length && v === seq[k]) { legEnd.push(along); k++; } } }
      let leg = legEnd.findIndex(L => L >= mid); if (leg < 0) leg = seq.length - 2;
      const A = seq[leg], B = seq[leg + 1];
      let best = null, bc = Infinity;
      for (const [k, d] of sheltersNear(X(mp.lng), Y(mp.lat), 450)) {
        const v = SH.pts[k].node; if (v == null || taken.has(v)) continue;
        const c = Math.hypot(G.x[v] - G.x[A], G.y[v] - G.y[A]) + Math.hypot(G.x[v] - G.x[B], G.y[v] - G.y[B]) + d * 0.5;
        if (c < bc) { bc = c; best = v; }
      }
      if (best == null) break;
      const trySeq = seq.slice(0, leg + 1).concat([best], seq.slice(leg + 1));
      const e2 = routeSeq(trySeq, hist);
      taken.add(best);
      if (!e2) continue;
      seq.splice(0, seq.length, ...trySeq);
      edges = removeSpurs(s0, e2, SH.nodes);
    }
    return edges;
  }

  function buildOne(s, t, S, E, target, shape, shapeWaypoints, hist, factor0, useShelters) {
    let factor = factor0, best = null;
    for (let pass = 0; pass < 5; pass++) {
      const wps = shapeWaypoints(S, E, target / factor, shape);
      const taken = new Set([s, t]);
      const seq = [s];
      const snapR = Math.min(230, Math.max(50, target / 12));
      for (const w of wps) {
        // shelter mode: turning points are public shelters; fall back to an interesting junction
        let v = useShelters ? snapShelter(w, taken, 320) : null;
        if (v == null) v = snapWaypoint(w, taken, snapR);
        if (v != null) { taken.add(v); seq.push(v); }
      }
      seq.push(t);
      let edges = routeSeq(seq, hist);
      if (!edges) continue;
      if (useShelters) edges = repairGaps(seq, edges, hist, taken, target) || edges;
      if (useShelters) edges = removeSpurs(s, edges, SH.nodes);
      edges = removeSpurs(s, edges);
      const m = measure(s, edges, hist);
      if (useShelters) { const g = shelterGaps(coordsOf(s, edges)); m.maxGap = g.maxGap; m.shelterCount = g.count; }
      // coming up short is worse than a little extra: the walker has to complete the distance
      const err = m.len < target ? (target - m.len) / target * 1.8 : (m.len - target) / target;
      if (!best || err < best.err) best = { edges, m, err, wps, factor };
      if (err < 0.035) break;
      // straight-line length of the shape vs the walked length → adjust the shape size
      let straight = 0; const all = [S, ...wps, E];
      for (let i = 1; i < all.length; i++) straight += Math.hypot(X(all[i].lng) - X(all[i - 1].lng), Y(all[i].lat) - Y(all[i - 1].lat));
      const f = m.len / Math.max(1, straight);
      factor = Math.min(2.6, Math.max(1.0, f));
    }
    return best;
  }

  function score(m, target, useShelters) {
    const err = m.len < target ? (target - m.len) / target * 1.8 : (m.len - target) / target;
    const gap = useShelters && m.maxGap != null ? Math.max(0, m.maxGap - 650) / 650 * 6 : 0;
    return gap + err * 7 + m.reused * 6 + m.longRuns * 3 + m.longest / 1000 * 0.8 + m.busy * 1.5 + m.straightShare * 3 + m.closeShare * 4
      - Math.min(m.turnsPerKm, 9) * 0.07 - m.green * 0.6 - m.paths * 0.5 + (1 - m.newShare) * 1.2;
  }

  // ---- shelter chains: start → shelter → shelter … → end, every hop 250–700 m of walking
  function reach(src, maxD) {  // plain walking distances from src, up to maxD
    const dist = new Map([[src, 0]]), heap = new Heap(); heap.push(0, src);
    const done = new Set();
    while (heap.size) {
      const u = heap.pop(); if (done.has(u)) continue; done.add(u);
      const du = dist.get(u);
      for (const e of G.adj[u]) {
        const v = G.ea[e] === u ? G.eb[e] : G.ea[e], nd = du + G.el[e];
        if (nd <= maxD && nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); heap.push(nd, v); }
      }
    }
    return dist;
  }
  function shelterChains(s, t, target, tries = 600) {
    const HOP_MAX = 600, HOP_MIN = 200;   // margin so the walked gap stays under ~700 m
    const cx = (G.x[s] + G.x[t]) / 2, cy = (G.y[s] + G.y[t]) / 2;
    const R = target / 2 + 400;
    const cand = [...new Set(SH.pts.filter(p => p.node != null && Math.hypot(p.x - cx, p.y - cy) < R).map(p => p.node))];
    if (!cand.length) return [];
    const nodes = [s, t, ...cand.filter(v => v !== s && v !== t)];
    const isSh = new Set(cand);
    const nb = new Map();  // node -> [[other, walkDist]]
    const toEnd = reach(t, target + 500);
    // the first hop (from the door) and the last (to the finish) may be longer when no shelter is close
    const fromStart = reach(s, Math.max(HOP_MAX, target * 0.45));
    // at least three shelters to choose from at the door and at the finish
    const kthFrom = (d, k) => cand.map(v => d.get(v) ?? Infinity).sort((a, b) => a - b)[Math.min(k, cand.length - 1)];
    const startHop = Math.max(HOP_MAX, kthFrom(fromStart, 2) + 60), endHop = Math.max(HOP_MAX, kthFrom(toEnd, 2) + 60);
    for (const v of nodes) {
      const lim = v === s ? startHop : HOP_MAX;
      const d = v === s ? fromStart : reach(v, lim + 20);
      nb.set(v, nodes.filter(o => o !== v && d.has(o) && d.get(o) <= lim + 20).map(o => [o, d.get(o)]));
    }
    const chains = [];
    for (let k = 0; k < tries; k++) {
      const allowRevisit = k >= tries / 2;   // first half: no repeats at all
      const seq = [s], seen = new Set([s]); let len = 0, cur = s;
      for (let step = 0; step < 40; step++) {
        const back = toEnd.get(cur);
        // close the chain once walking on to the end would land near the target
        if (cur !== s && isSh.has(cur) && back != null && back <= endHop && len + back >= target * 0.92) {
          seq.push(t); len += back; break;
        }
        // long walks may come back to a shelter passed earlier (not one of the last 6): figure-eights
        // through the area where shelters are dense, instead of long stretches where there are none
        const recent = new Set(seq.slice(-6));
        // late in the walk, the first shelter may be passed again on the way back to the door
        const homeward = o => o === seq[1] && len > target * 0.6;
        const opts = nb.get(cur).filter(([o, d]) => (homeward(o) || (!recent.has(o) && (!seen.has(o) || allowRevisit))) && isSh.has(o) && (d >= HOP_MIN || cur === s) && (toEnd.get(o) ?? Infinity) + len + d <= target * 1.12);
        if (!opts.length) break;
        // prefer ~550 m hops that move away from shelters already used (spread out, no doubling back)
        const segDist = (px, py, a, b) => { const ax = G.x[a], ay = G.y[a], dx = G.x[b] - ax, dy = G.y[b] - ay, L2 = dx * dx + dy * dy; const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0; return Math.hypot(ax + dx * t - px, ay + dy * t - py); };
        const w = opts.map(([o, d]) => {
          let minSeen = Infinity; for (const q of seq) minSeen = Math.min(minSeen, Math.hypot(G.x[o] - G.x[q], G.y[o] - G.y[q]));
          // does this hop run back along an earlier hop? (its midpoint close to an earlier leg)
          const mx = (G.x[o] + G.x[cur]) / 2, my = (G.y[o] + G.y[cur]) / 2;
          let minLeg = Infinity; for (let q = 1; q < seq.length - 1; q++) minLeg = Math.min(minLeg, segDist(mx, my, seq[q - 1], seq[q]));
          const overlap = Math.min(1, minLeg / 150) ** 2;
          const remaining = target - len - d, far = toEnd.get(o) ?? 0;
          const budget = remaining > 0 ? Math.min(1, far / Math.max(200, remaining)) : 0; // late in the walk, head back
          return (seen.has(o) ? 0.12 : 1) * overlap * Math.exp(-Math.abs(d - 520) / 220) * Math.min(1, minSeen / 300) ** 2 * (0.4 + (remaining > target * 0.35 ? 1 - budget * 0.3 : budget)) + 1e-6;
        });
        let r = Math.random() * w.reduce((a, b) => a + b, 0), pick = 0;
        for (; pick < w.length - 1; pick++) { r -= w[pick]; if (r <= 0) break; }
        const [o, d] = opts[pick];
        seq.push(o); seen.add(o); len += d; cur = o;
      }
      if (seq[seq.length - 1] === t && seq.length > 2) chains.push({ seq, len, err: Math.abs(len - target) / target });
    }
    chains.sort((a, b) => a.err - b.err);
    // keep distinct chains
    const out = [];
    for (const c of chains) {
      const key = c.seq.slice(1, -1).sort((a, b) => a - b).join(',');
      if (out.some(o => o.key === key)) continue;
      out.push({ ...c, key });
      if (out.length >= 16) break;
    }
    return out;
  }
  function buildFromChain(chain, target, hist) {
    const seq = chain.seq.slice(), s = seq[0];
    let edges = routeSeq(seq, hist); if (!edges) return null;
    edges = removeSpurs(s, edges, SH.nodes);
    edges = repairGaps(seq, edges, hist, new Set(seq), target) || edges;
    const m = measure(s, edges, hist);
    const g = shelterGaps(coordsOf(s, edges)); m.maxGap = g.maxGap; m.shelterCount = g.count;
    return { edges, m, factor: null };
  }

  /* Build several candidates and return them scored, best first.
     shapeWaypoints(S, E, straightLen, shape) and makeShapes(S, E, n, salt) come from app.js. */
  async function build(S, E, target, opts) {
    const { shapeWaypoints, makeShapes, histEdgesFrom, count = 9, salt = 0, factor = 1.35, shelters = false } = opts;
    const useShelters = shelters && !!SH;
    const a = nearest(S), b = nearest(E);
    if (!a || !b) return null;
    const s = a[0], t = b[0];
    const hist = histEdgesFrom ? histEdgesFrom(G) : null;
    const shapes = makeShapes(S, E, count, salt);
    const out = [];
    if (useShelters) {
      MILD = true;
      try {
        for (const ch of shelterChains(s, t, target)) {
          const r = buildFromChain(ch, target, hist);
          if (r) { r.score = score(r.m, target, true); out.push(r); }
          await new Promise(res => setTimeout(res, 0));
        }
      } finally { MILD = false; }
    }
    for (const sh of (useShelters && out.length >= 3 ? [] : shapes)) {
      const isLoop = Math.hypot(X(S.lng) - X(E.lng), Y(S.lat) - Y(E.lat)) < 120;
      sh.m = isLoop ? Math.min(14, Math.max(target < 2000 ? 2 : 4, Math.round(target / 650))) : Math.min(12, Math.max(2, Math.round(target / 800)));
      // shelter mode: one turning point (a shelter) every ~550 m
      if (useShelters) sh.m = isLoop ? Math.min(22, Math.max(2, Math.round(target / 550) - 1)) : Math.min(20, Math.max(1, Math.round(target / 550) - 1));
      const r = buildOne(s, t, S, E, target, sh, shapeWaypoints, hist, factor, useShelters);
      if (r) { r.score = score(r.m, target, useShelters); out.push(r); }
      await new Promise(res => setTimeout(res, 0)); // keep the UI responsive
    }
    out.sort((x, y) => x.score - y.score);
    return out.map(r => { const coords = coordsOf(s, r.edges); return { coords, dist: r.m.len, edges: r.edges, metrics: r.m, local: true, factor: r.factor || factor, base: r.score, shelters: useShelters ? shelterGaps(coords) : null }; });
  }

  // direct shortest walk (for "finish at" when the distance left is short)
  function direct(S, E) {
    const a = nearest(S), b = nearest(E); if (!a || !b) return null;
    const edges = astar(a[0], b[0], new Map(), null); if (!edges) return null;
    const m = measure(a[0], edges, null);
    const coords = coordsOf(a[0], edges);
    return { coords, dist: m.len, edges, metrics: m, local: true, base: 0, shelters: SH ? shelterGaps(coords) : null };
  }

  // edges near a polyline (for history): sample the polyline and collect edges whose end nodes are close
  function edgesNear(ptsList) {
    const set = new Set();
    for (const pts of ptsList) {
      for (let i = 1; i < pts.length; i++) {
        const mx = X((pts[i][1] + pts[i - 1][1]) / 2), my = Y((pts[i][0] + pts[i - 1][0]) / 2);
        for (const [v] of near(mx, my, 25)) for (const e of G.adj[v]) {
          const o = G.ea[e] === v ? G.eb[e] : G.ea[e];
          // the other end must also lie near the walked line
          const ox = G.x[o], oy = G.y[o];
          for (let k = Math.max(0, i - 6); k < Math.min(pts.length, i + 6); k++) {
            if (Math.hypot(X(pts[k][1]) - ox, Y(pts[k][0]) - oy) < 30) { set.add(e); break; }
          }
        }
      }
    }
    return set;
  }

  return { load, covers, build, direct, edgesNear, setShelters, shelterGaps, nearestShelter, get hasShelters() { return !!SH; }, get sheltersSnapped() { return !!(SH && SH.snapped); }, get ready() { return !!G; }, measureCoords: null };
})();
