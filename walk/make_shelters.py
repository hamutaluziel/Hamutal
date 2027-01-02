"""Fetch Tel Aviv-Yafo public shelters from the municipal GIS and write shelters.json.

Source: Tel Aviv-Yafo Municipality GIS, IView2 MapServer layer 592 "מקלטים"
https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/592
Only types open to the public are kept; contact names/phones are not copied.
Usage: python3 make_shelters.py [input.json] > shelters.json   (no input: download)
"""
import json, sys, urllib.request

URL = ('https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/592/query?where=1%3D1'
       '&outFields=ms_miklat,t_sug,shem,Full_Address,shem_rechov_eng,ms_bait,pail,is_open,opening_times,hearot,miklat_mungash,date_import'
       '&outSR=4326&f=json&resultRecordCount=2000')
PUBLIC = {  # municipal type -> (code, English label)
    'מקלט ציבורי': (1, 'Public shelter'),
    'מקלט ציבורי נגיש': (2, 'Accessible public shelter'),
    'מקלט ציבורי במוסדות חינוך': (3, 'Public shelter on school grounds'),
    'חניון מחסה לציבור': (4, 'Public parking shelter'),
    'מקלט בשטח חניון': (5, 'Shelter in a car park'),
    'מיגונית': (6, 'Street shelter (migunit)'),
    'רכבת קלה מחסה לציבור': (7, 'Light rail station shelter'),
}
src = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else json.load(urllib.request.urlopen(URL))
out, dates = [], set()
for f in src['features']:
    a, g = f['attributes'], f.get('geometry')
    t = (a.get('t_sug') or '').strip()
    key = next((k for k in PUBLIC if k.strip() == t), None)
    if not g or key is None or a.get('pail') != 'כשיר לשימוש' or a.get('is_open') == 'לא':
        continue
    code, _ = PUBLIC[key]
    clean = lambda s: ' '.join((s or '').split())
    eng = clean(a.get('shem_rechov_eng'))
    addr_en = (eng + ' ' + str(a['ms_bait'])).strip() if eng and a.get('ms_bait') else eng
    out.append([round(g['y'], 6), round(g['x'], 6), code, clean(a.get('Full_Address')), addr_en,
                clean(a.get('shem')) if not clean(a.get('shem')).isdigit() else '',
                clean(a.get('opening_times')), clean(a.get('hearot'))[:400], 1 if code == 2 or clean(a.get('miklat_mungash')) == 'כן' else 0])
    dates.add(a.get('date_import'))
json.dump({'v': 1, 'source': 'Tel Aviv-Yafo Municipality GIS, layer 592 "מקלטים" (gisn.tel-aviv.gov.il)',
           'updated': sorted(d for d in dates if d)[-1] if dates else None,
           'types': {str(c): lbl for c, lbl in PUBLIC.values()},
           'fields': ['lat', 'lng', 'type', 'address_he', 'address_en', 'name', 'hours', 'notes', 'accessible'],
           'shelters': out}, sys.stdout, ensure_ascii=False, separators=(',', ':'))
print(f'{len(out)} public shelters', file=sys.stderr)
