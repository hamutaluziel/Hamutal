"""Build a compact walking graph of north Tel Aviv from OSM API tiles."""
import glob, json, math, sys
import xml.etree.ElementTree as ET

src_dir, out = sys.argv[1], sys.argv[2]
nodes, ways, rels = {}, {}, {}
for f in sorted(glob.glob(src_dir + '/t_*.osm')):
    for ev, el in ET.iterparse(f):
        if el.tag == 'node':
            nodes[int(el.get('id'))] = (float(el.get('lat')), float(el.get('lon')))
        elif el.tag == 'way':
            ways[int(el.get('id'))] = ([int(n.get('ref')) for n in el.findall('nd')], {t.get('k'): t.get('v') for t in el.findall('tag')})
        elif el.tag == 'relation':
            rels[int(el.get('id'))] = ([(m.get('type'), int(m.get('ref')), m.get('role')) for m in el.findall('member')], {t.get('k'): t.get('v') for t in el.findall('tag')})
        if el.tag in ('node', 'way', 'relation'):
            el.clear()
print('nodes', len(nodes), 'ways', len(ways), 'rels', len(rels))

PATH = {'footway', 'path', 'pedestrian', 'steps', 'track', 'cycleway', 'corridor', 'bridleway'}
QUIET = {'living_street', 'service'}
RES = {'residential'}
BUSY = {'unclassified', 'tertiary', 'tertiary_link'}
MAJOR = {'secondary', 'secondary_link', 'primary', 'primary_link'}

def klass(t):
    h = t.get('highway')
    if h in PATH:
        fw = t.get('footway')
        if fw == 'sidewalk': return 3          # sidewalk along a road: walkable but not interesting
        if fw == 'crossing' or t.get('path') == 'crossing': return 1
        return 0
    if h in QUIET:
        if t.get('service') in ('parking_aisle', 'drive-through'): return 2
        return 1
    if h in RES: return 2
    if h in BUSY: return 4
    if h in MAJOR: return 5
    return None

def walkable(t):
    if t.get('area') == 'yes' and t.get('highway') not in ('pedestrian', 'footway'): return False
    foot = t.get('foot')
    if foot in ('no', 'private', 'discouraged'): return False
    if t.get('access') in ('private', 'no') and foot not in ('yes', 'designated', 'permissive'): return False
    if t.get('indoor') == 'yes': return False
    return klass(t) is not None

# ---- green areas (parks, gardens, playgrounds, grass) as polygons
GREEN = lambda t: t.get('leisure') in ('park', 'garden', 'playground', 'dog_park', 'common', 'recreation_ground', 'nature_reserve') or t.get('landuse') in ('grass', 'recreation_ground', 'village_green', 'forest', 'meadow') or t.get('natural') in ('wood', 'scrub', 'grassland')
polys = []
def ring(ids):
    pts = [nodes[i] for i in ids if i in nodes]
    return pts if len(pts) >= 4 else None
for wid, (nds, t) in ways.items():
    if GREEN(t) and nds and nds[0] == nds[-1]:
        r = ring(nds)
        if r: polys.append(r)
for rid, (mem, t) in rels.items():
    if GREEN(t) and t.get('type') == 'multipolygon':
        # join outer ways into rings
        segs = [list(ways[ref][0]) for typ, ref, role in mem if typ == 'way' and role in ('outer', '') and ref in ways]
        while segs:
            cur = segs.pop(0)
            changed = True
            while cur[0] != cur[-1] and changed:
                changed = False
                for k, s in enumerate(segs):
                    if s[0] == cur[-1]: cur += s[1:]
                    elif s[-1] == cur[-1]: cur += s[::-1][1:]
                    elif s[-1] == cur[0]: cur = s[:-1] + cur
                    elif s[0] == cur[0]: cur = s[::-1][:-1] + cur
                    else: continue
                    segs.pop(k); changed = True; break
            if cur[0] == cur[-1]:
                r = ring(cur)
                if r: polys.append(r)
print('green polygons', len(polys))
pb = [(min(p[0] for p in r), max(p[0] for p in r), min(p[1] for p in r), max(p[1] for p in r)) for r in polys]
def in_poly(pt, r):
    y, x = pt; ins = False
    for i in range(len(r) - 1):
        y1, x1 = r[i]; y2, x2 = r[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: ins = not ins
    return ins
# bucket polygons on a coarse grid for speed
G = 0.002
grid = {}
for k, (a, b, c, d) in enumerate(pb):
    for gy in range(int(a / G), int(b / G) + 1):
        for gx in range(int(c / G), int(d / G) + 1):
            grid.setdefault((gy, gx), []).append(k)
def is_green(pt):
    for k in grid.get((int(pt[0] / G), int(pt[1] / G)), []):
        a, b, c, d = pb[k]
        if a <= pt[0] <= b and c <= pt[1] <= d and in_poly(pt, polys[k]): return True
    return False

# ---- walkable ways -> graph
use = {wid: (nds, t) for wid, (nds, t) in ways.items() if walkable(t) and len(nds) >= 2}
cnt = {}
for nds, t in use.values():
    for i, n in enumerate(nds):
        cnt[n] = cnt.get(n, 0) + (1 if 0 < i < len(nds) - 1 else 1)
        if i == 0 or i == len(nds) - 1: cnt[n] += 1   # way ends are always graph nodes
def dist(a, b):
    kx = 111320 * math.cos(math.radians(32.11)); ky = 110540
    return math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * ky)

idx, coords, edges = {}, [], []
def nid(n):
    if n not in idx: idx[n] = len(coords); coords.append(nodes[n])
    return idx[n]
for wid, (nds, t) in use.items():
    nds = [n for n in nds if n in nodes]
    k = klass(t)
    start = 0
    for i in range(1, len(nds)):
        if cnt.get(nds[i], 0) >= 2 or i == len(nds) - 1:
            seg = nds[start:i + 1]
            if len(seg) >= 2 and seg[0] != seg[-1] or len(seg) > 3:
                L = sum(dist(nodes[seg[j]], nodes[seg[j + 1]]) for j in range(len(seg) - 1))
                if L > 0.5:
                    mids = [nodes[n] for n in seg]
                    samp = mids[len(mids) // 2] if len(mids) > 2 else ((mids[0][0] + mids[1][0]) / 2, (mids[0][1] + mids[1][1]) / 2)
                    g = 1 if (is_green(samp) or is_green(mids[0]) and is_green(mids[-1])) else 0
                    edges.append([nid(seg[0]), nid(seg[-1]), k, g, round(L, 1), seg[1:-1]])
            start = i
print('graph nodes', len(coords), 'edges', len(edges))

# keep the largest connected component only
adj = {}
for e in edges:
    adj.setdefault(e[0], []).append(e[1]); adj.setdefault(e[1], []).append(e[0])
seen, best = set(), set()
for s in adj:
    if s in seen: continue
    comp, st = {s}, [s]; seen.add(s)
    while st:
        u = st.pop()
        for v in adj[u]:
            if v not in seen: seen.add(v); comp.add(v); st.append(v)
    if len(comp) > len(best): best = comp
edges = [e for e in edges if e[0] in best]
print('largest component nodes', len(best), 'edges', len(edges))

# renumber and encode compactly: coordinates as integer 1e-5 deg deltas from an origin
LAT0, LNG0 = 32.0, 34.7
remap, outc = {}, []
def rn(i):
    if i not in remap: remap[i] = len(outc) // 2; outc.extend([round((coords[i][0] - LAT0) * 1e5), round((coords[i][1] - LNG0) * 1e5)])
    return remap[i]
oute = []
for a, b, k, g, L, mids in edges:
    geo = []
    for n in mids:
        geo.extend([round((nodes[n][0] - LAT0) * 1e5), round((nodes[n][1] - LNG0) * 1e5)])
    oute.append([rn(a), rn(b), k, g, round(L), geo])
from collections import Counter
print('class mix (km):', {k: round(sum(e[4] for e in oute if e[2] == k) / 1000, 1) for k in range(6)}, 'green km', round(sum(e[4] for e in oute if e[3]) / 1000, 1))
json.dump({'v': 1, 'origin': [LAT0, LNG0], 'scale': 1e5, 'nodes': outc, 'edges': oute,
           'bbox': [min(c[0] for c in coords), min(c[1] for c in coords), max(c[0] for c in coords), max(c[1] for c in coords)],
           'source': 'OpenStreetMap contributors, ODbL'}, open(out, 'w'), separators=(',', ':'))
import os; print('size', os.path.getsize(out))
