"""Build addresses.json: Tel Aviv-Yafo street addresses for offline address search.

Source: Tel Aviv-Yafo Municipality GIS, IView2 MapServer layer 527 "כתובות"
https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/527
Usage: python3 make_addresses.py [dir with p_*.json pages] > addresses.json  (no dir: download)
"""
import glob, json, sys, urllib.request

URL = ('https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/527/query?where=1%3D1'
       '&outFields=k_rechov,t_rechov,t_rechov_eng,ms_bayit,knisa,lat,lon&returnGeometry=false'
       '&orderByFields=oid_ktovet&resultOffset={}&resultRecordCount=2000&f=json')
if len(sys.argv) > 1:
    feats = [f for p in sorted(glob.glob(sys.argv[1] + '/p_*.json')) for f in json.load(open(p))['features']]
else:
    feats, off = [], 0
    while True:
        page = json.load(urllib.request.urlopen(URL.format(off)))['features']
        feats += page; off += len(page)
        if len(page) < 2000: break
LAT0, LNG0 = 32.0, 34.7
streets = {}
for f in feats:
    a = f['attributes']
    if not a.get('t_rechov') or a.get('ms_bayit') is None or a.get('lat') is None: continue
    k = a['k_rechov']
    st = streets.setdefault(k, {'he': ' '.join(a['t_rechov'].split()), 'en': ' '.join((a.get('t_rechov_eng') or '').split()), 'n': {}})
    num, ent = int(a['ms_bayit']), (a.get('knisa') or '').strip()
    # one point per house number: prefer the entrance without a letter
    if num not in st['n'] or (ent == '' and st['n'][num][0] != ''):
        st['n'][num] = (ent, round((a['lat'] - LAT0) * 1e5), round((a['lon'] - LNG0) * 1e5))
out = []
for k, st in sorted(streets.items(), key=lambda kv: kv[1]['he']):
    nums = sorted(st['n'].items())
    flat = []
    for num, (ent, la, lo) in nums: flat += [num, la, lo]
    out.append([st['he'], st['en'], flat])
json.dump({'v': 1, 'source': 'Tel Aviv-Yafo Municipality GIS, layer 527 "כתובות" (gisn.tel-aviv.gov.il)',
           'origin': [LAT0, LNG0], 'scale': 1e5, 'streets': out}, sys.stdout, ensure_ascii=False, separators=(',', ':'))
print(len(out), 'streets', sum(len(s[2]) // 3 for s in out), 'house numbers', file=sys.stderr)
