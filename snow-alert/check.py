#!/usr/bin/env python3
"""Snow alert for every place on the Sella Ronda site.

One run = one check. It reads the places from the site itself, asks Open-Meteo
(the same source and the same "snowing now" test the site uses) and sends a
push through ntfy when snow starts somewhere. State is a small JSON file, so a
place that keeps snowing alerts only once.

Usage: check.py STATE_FILE [--test]
Environment: NTFY_TOPIC (without it nothing is sent), NTFY_SERVER (default https://ntfy.sh)
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

SITE = 'https://hamutaluziel.github.io/Hamutal/sella-new/'
PLACES_JS = SITE + 'places.js'
API = 'https://api.open-meteo.com/v1/forecast'

# Snow has to have stopped this long before a new start counts as new.
QUIET_MIN = 60
# After this many failed checks in a row (about 30 minutes) send one warning.
FAILS_BEFORE_WARNING = 6
SNOW_CODES = {71, 73, 75, 77, 85, 86}

# Used only when the site's own list can't be read.
FALLBACK = [
    ('ortisei', 'Ortisei', 1236, 46.5763, 11.6715), ('resciesa', 'Resciesa', 2132, 46.5880, 11.6740),
    ('cristina', 'Santa Cristina', 1428, 46.5597, 11.7177), ('colraiser', 'Col Raiser', 2106, 46.5848, 11.7453),
    ('montepana', 'Monte Pana', 1636, 46.5518, 11.7155), ('selva', 'Selva', 1563, 46.5574, 11.7605),
    ('plandegralba', 'Plan de Gralba', 1800, 46.5337, 11.7720), ('dantercepies', 'Dantercepies', 2298, 46.5537, 11.7998),
    ('saslong', 'Ciampinoi', 2249, 46.5386, 11.7534), ('pizsella', 'Piz Sella', 2284, 46.5320, 11.7511),
    ('seceda', 'Seceda', 2500, 46.5979, 11.7243), ('alpedisiusi', 'Alpe di Siusi', 1844, 46.5440, 11.6330),
    ('passosella', 'Passo Sella', 2218, 46.5086, 11.7628), ('passogardena', 'Passo Gardena', 2121, 46.5508, 11.8083),
    ('pordoi', 'Passo Pordoi', 2239, 46.4878, 11.8140), ('campolongo', 'Passo Campolongo', 1875, 46.5200, 11.8742),
    ('campitello', 'Campitello', 1448, 46.4766, 11.7407), ('colrodella', 'Col Rodella', 2395, 46.4959, 11.7513),
    ('canazei', 'Canazei', 1460, 46.4769, 11.7709), ('belvedere', 'Belvedere', 2382, 46.4810, 11.7930),
    ('corvara', 'Corvara', 1568, 46.5503, 11.8734), ('colfosco', 'Colfosco', 1645, 46.5520, 11.8480),
    ('lavilla', 'La Villa', 1433, 46.5838, 11.8994), ('sancassiano', 'San Cassiano', 1537, 46.5701, 11.9361),
    ('badia', 'Badia', 1324, 46.6158, 11.8937), ('boe', 'Boè', 2198, 46.5266, 11.8627),
    ('arabba', 'Arabba', 1602, 46.4989, 11.8748), ('portavescovo', 'Porta Vescovo', 2478, 46.4731, 11.8671),
]

ROW = re.compile(r"\[\s*'([a-z0-9]+)'\s*,\s*'([^']+)'\s*,\s*'[^']*'\s*,\s*'[^']*'\s*,"
                 r"\s*(\d+)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]")


def get(url, timeout=30):
    req = urllib.request.Request(url, headers={'User-Agent': 'sella-snow-alert'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def parse_places(js):
    block = js.split('export const PLACES', 1)[1].split('].map', 1)[0]
    return [(i, n, int(e), float(a), float(o)) for i, n, e, a, o in ROW.findall(block)]


def load_places():
    try:
        places = parse_places(get(PLACES_JS).decode('utf-8'))
        if len(places) >= 10:
            return places, 'site'
    except Exception as e:  # noqa: BLE001
        print('could not read the site places, using the built-in list:', e)
    return FALLBACK, 'fallback'


def weather(places):
    q = {
        'latitude': ','.join(str(p[3]) for p in places),
        'longitude': ','.join(str(p[4]) for p in places),
        'elevation': ','.join(str(p[2]) for p in places),
        'current': 'temperature_2m,weather_code,snowfall',
        'forecast_days': 1,
        'timezone': 'Europe/Rome',
    }
    last = None
    for attempt in range(3):
        try:
            raw = json.loads(get(API + '?' + urllib.parse.urlencode(q)))
            if isinstance(raw, dict):
                raw = [raw]
            if len(raw) != len(places):
                raise ValueError('unexpected answer')
            return raw
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(10 * (attempt + 1))
    raise last


def is_snowing(cur):
    return cur.get('weather_code') in SNOW_CODES or (cur.get('snowfall') or 0) > 0


def push(topic, server, title, message, tags, click=None, actions=None, priority=4):
    if not topic:
        return 'no topic'
    body = {'topic': topic, 'title': title, 'message': message, 'tags': tags, 'priority': priority}
    if click:
        body['click'] = click
    if actions:
        body['actions'] = actions
    req = urllib.request.Request(server.rstrip('/') + '/', data=json.dumps(body).encode('utf-8'),
                                 headers={'Content-Type': 'application/json', 'User-Agent': 'sella-snow-alert'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status
        except Exception as e:  # noqa: BLE001
            print('push failed:', e)
            time.sleep(5 * (attempt + 1))
    return None


def github_issue(title, body):
    """Open an issue in this repository. GitHub emails it to the owner, and pushes it
    through the GitHub app if that is installed. Needs no secret: the workflow token does it."""
    token, repo = os.environ.get('GITHUB_TOKEN'), os.environ.get('GITHUB_REPOSITORY')
    if not token or not repo:
        return 'no token'
    req = urllib.request.Request(f'https://api.github.com/repos/{repo}/issues',
                                 data=json.dumps({'title': title, 'body': body}).encode('utf-8'),
                                 headers={'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json',
                                          'Content-Type': 'application/json', 'User-Agent': 'sella-snow-alert'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read()).get('number')
        except Exception as e:  # noqa: BLE001
            print('issue failed:', e)
            time.sleep(5 * (attempt + 1))
    return None


def notify(topic, server, title, message, tags, click=None, actions=None, priority=4):
    owner = os.environ.get('GITHUB_REPOSITORY_OWNER', '')
    links = [click] if click else []
    links += [f"[{a['label']}]({a['url']})" for a in (actions or [])]
    body = message.replace('\n', '  \n') + ('\n\n' + '\n'.join(f'- {l}' if l.startswith('[') else l for l in links) if links else '')
    if owner:
        body += f'\n\n@{owner}'
    return {'email': github_issue(title, body),
            'ntfy': push(topic, server, title, message, tags, click=click, actions=actions, priority=priority)}


def deg(t):
    return '' if t is None else f'{round(t)}°'.replace('-', '−')


def main():
    path = sys.argv[1]
    test = '--test' in sys.argv
    topic = os.environ.get('NTFY_TOPIC', '').strip()
    if not topic:
        print('NTFY_TOPIC is not set: checking, but sending nothing')
    server = os.environ.get('NTFY_SERVER', 'https://ntfy.sh')
    try:
        with open(path, encoding='utf-8') as f:
            state = json.load(f)
    except (OSError, ValueError):
        state = {}
    places_state = state.setdefault('places', {})
    now = int(time.time())

    if test:
        state['last_test_push'] = {'at': now, 'status': notify(
            topic, server, 'התראות השלג מחוברות',
            'מעכשיו תקבלי כאן הודעה ברגע שמתחיל לרדת שלג באחד המקומות באתר סלה רונדה.',
            ['snowflake', 'white_check_mark'], click=SITE, priority=3)}

    places, source = load_places()
    try:
        raw = weather(places)
    except Exception as e:  # noqa: BLE001
        state['fails'] = state.get('fails', 0) + 1
        state['last_error'] = {'at': now, 'error': str(e)[:300]}
        print('weather failed:', e)
        if state['fails'] == FAILS_BEFORE_WARNING:
            notify(topic, server, 'בדיקת השלג לא מצליחה לקרוא נתונים',
                 'כבר חצי שעה שאין תשובה ממקור מזג האוויר, אז ייתכן שלא תגיע התראה. אודיע כשזה חוזר לעבוד.',
                 ['warning'], click=SITE, priority=3)
        save(path, state)
        return

    if state.get('fails', 0) >= FAILS_BEFORE_WARNING:
        notify(topic, server, 'בדיקת השלג חזרה לעבוד', 'הנתונים מתקבלים שוב וההתראות פעילות.',
             ['white_check_mark'], click=SITE, priority=2)
    state['fails'] = 0

    started, snowing_now = [], []
    for (pid, name, elev, _lat, _lon), loc in zip(places, raw):
        cur = loc.get('current') or {}
        ps = places_state.setdefault(pid, {})
        if is_snowing(cur):
            snowing_now.append(pid)
            last = ps.get('last_snow')
            if last is None or now - last > QUIET_MIN * 60:
                started.append((pid, name, elev, cur))
                ps['started'] = now
            ps['last_snow'] = now

    if started:
        names = [s[1] for s in started]
        title = ('מתחיל לרדת שלג ב-' + names[0]) if len(names) == 1 else f'מתחיל לרדת שלג ב-{len(names)} מקומות'
        lines = [f'{name} ({elev:,} מ׳) {deg(cur.get("temperature_2m"))}'.strip() for _pid, name, elev, cur in started]
        if len(snowing_now) > len(started):
            lines.append(f'יורד שלג עכשיו ב-{len(snowing_now)} מקומות באתר.')
        actions = [{'action': 'view', 'label': name, 'url': SITE + '#' + pid} for pid, name, _e, _c in started[:3]]
        status = notify(topic, server, title, '\n'.join(lines), ['snowflake'],
                      click=SITE + '#' + started[0][0], actions=actions)
        state['last_alert'] = {'at': now, 'places': [s[0] for s in started], 'status': status}

    state['last_check'] = {'at': now, 'source': source, 'places': len(places), 'snowing': snowing_now}
    print(f'checked {len(places)} places ({source}); snowing: {snowing_now or "none"}; started: {[s[0] for s in started] or "none"}')
    save(path, state)


def save(path, state):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(state, f, ensure_ascii=False, indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
