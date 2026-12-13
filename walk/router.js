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

  // ---- A* with per-route edge penalties
  class Heap {
    constructor() { this.k = []; this.v = []; }
    push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
    pop() { const k = this.k, v = this.v, top = v[0], last = k.pop(), lv = v.pop(); if (k.length) { let i = 0; const n = k.length; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= last) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = last; v[i] = lv; } return top; }
    get size() { return this.k.length; }
  }
  function edgeCost(e, used, hist) {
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
  function removeSpurs(s, edges) {
    let es = edges.slice(), changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i + 1 < es.length; i++) {
        if (es[i] === es[i + 1]) { es.splice(i, 2); changed = true; i = Math.max(-1, i - 2); }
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

  function buildOne(s, t, S, E, target, shape, shapeWaypoints, hist, factor0) {
    let factor = factor0, best = null;
    for (let pass = 0; pass < 5; pass++) {
      const wps = shapeWaypoints(S, E, target / factor, shape);
      const taken = new Set([s, t]);
      const seq = [s];
      const snapR = Math.min(230, Math.max(50, target / 12));
      for (const w of wps) { const v = snapWaypoint(w, taken, snapR); if (v != null) { taken.add(v); seq.push(v); } }
      seq.push(t);
      const used = new Map(); let edges = [], ok = true;
      for (let i = 1; i < seq.length; i++) {
        const leg = astar(seq[i - 1], seq[i], used, hist);
        if (!leg) { ok = false; break; }
        for (const e of leg) used.set(e, (used.get(e) || 0) + 1);
        edges = edges.concat(leg);
      }
      if (!ok) continue;
      edges = removeSpurs(s, edges);
      const m = measure(s, edges, hist);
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

  function score(m, target) {
    const err = m.len < target ? (target - m.len) / target * 1.8 : (m.len - target) / target;
    return err * 7 + m.reused * 6 + m.longRuns * 3 + m.longest / 1000 * 0.8 + m.busy * 1.5 + m.straightShare * 3 + m.closeShare * 4
      - Math.min(m.turnsPerKm, 9) * 0.07 - m.green * 0.6 - m.paths * 0.5 + (1 - m.newShare) * 1.2;
  }

  /* Build several candidates and return them scored, best first.
     shapeWaypoints(S, E, straightLen, shape) and makeShapes(S, E, n, salt) come from app.js. */
  async function build(S, E, target, opts) {
    const { shapeWaypoints, makeShapes, histEdgesFrom, count = 9, salt = 0, factor = 1.35 } = opts;
    const a = nearest(S), b = nearest(E);
    if (!a || !b) return null;
    const s = a[0], t = b[0];
    const hist = histEdgesFrom ? histEdgesFrom(G) : null;
    const shapes = makeShapes(S, E, count, salt);
    const out = [];
    for (const sh of shapes) {
      const isLoop = Math.hypot(X(S.lng) - X(E.lng), Y(S.lat) - Y(E.lat)) < 120;
      sh.m = isLoop ? Math.min(14, Math.max(target < 2000 ? 2 : 4, Math.round(target / 650))) : Math.min(12, Math.max(2, Math.round(target / 800)));
      const r = buildOne(s, t, S, E, target, sh, shapeWaypoints, hist, factor);
      if (r) { r.score = score(r.m, target); out.push(r); }
      await new Promise(res => setTimeout(res, 0)); // keep the UI responsive
    }
    out.sort((x, y) => x.score - y.score);
    return out.map(r => ({ coords: coordsOf(s, r.edges), dist: r.m.len, edges: r.edges, metrics: r.m, local: true, factor: r.factor, base: r.score }));
  }

  // direct shortest walk (for "finish at" when the distance left is short)
  function direct(S, E) {
    const a = nearest(S), b = nearest(E); if (!a || !b) return null;
    const edges = astar(a[0], b[0], new Map(), null); if (!edges) return null;
    const m = measure(a[0], edges, null);
    return { coords: coordsOf(a[0], edges), dist: m.len, edges, metrics: m, local: true, base: 0 };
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

  return { load, covers, build, direct, edgesNear, get ready() { return !!G; }, measureCoords: null };
})();
