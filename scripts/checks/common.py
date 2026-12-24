"""Shared by the browser checks in this folder (see README.md here for how to run them)."""
import json, os, sys, time, urllib.request

APP = os.environ.get('APP_URL', 'http://127.0.0.1:5173/agenda/')   # the app under test (npm run dev)
API = os.environ.get('API_URL', 'http://127.0.0.1:8080')            # the demo world's server
BUILD = os.environ.get('BUILD_URL', 'http://127.0.0.1:5175/')       # this version's production build (vite preview), offline worker and all
KEY = 'demo-key-0123456789abcdef'                                   # the demo world's sync key (server/test/demo.mjs)
START = '2026-12-01'                                                # the agenda starts here (src/dates.ts)
DEFAULT_MEALS = [{'id': 'breakfast', 'name': 'breakfast', 'from': '08:00', 'to': '09:00'}, {'id': 'lunch', 'name': 'lunch', 'from': '12:00', 'to': '14:00'}, {'id': 'dinner', 'name': 'dinner', 'from': '20:00', 'to': '21:00'}]
SIGNED_IN = f"localStorage.setItem('sync.key', '{KEY}'); localStorage.setItem('lastBackup', new Date().toISOString()); localStorage.setItem('nova.voice', 'off');"


def launch(p):
    """Chrome for the checks: CHROME=/path/to/chrome, or Playwright's own Chromium."""
    chrome = os.environ.get('CHROME')
    env = {**os.environ, 'LANGUAGE': 'en_GB', 'LANG': 'en_GB.UTF-8', 'LC_ALL': 'en_GB.UTF-8'}
    return p.chromium.launch(args=['--no-sandbox', '--lang=en-GB'], env=env, **({'executable_path': chrome} if chrome else {}))


def phone(browser, init=SIGNED_IN, **more):
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, service_workers='block', reduced_motion='reduce', locale='en-GB', **more)
    if init:
        ctx.add_init_script(init)
    return ctx


def server_state():
    """What the demo server holds right now."""
    req = urllib.request.Request(API + '/api/state', headers={'Authorization': 'Bearer ' + KEY})
    return json.load(urllib.request.urlopen(req))['state']


def until(fn, what, secs=25):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = fn()
            if v:
                return v
        except Exception:
            pass
        time.sleep(0.4)
    raise SystemExit('FAILED waiting for: ' + what)


# What the app keeps in the browser (idb-keyval's default database): the data under 'agenda-state-v2',
# and the last copy it agreed on with the server under 'agenda-sync'.
IDB_GET = """(key) => new Promise((ok, no) => {
  const r = indexedDB.open('keyval-store');
  r.onupgradeneeded = () => r.result.createObjectStore('keyval');
  r.onerror = () => no(r.error);
  r.onsuccess = () => { const g = r.result.transaction('keyval').objectStore('keyval').get(key); g.onsuccess = () => ok(g.result ?? null); g.onerror = () => no(g.error); };
})"""
IDB_PUT = """([key, value]) => new Promise((ok, no) => {
  const r = indexedDB.open('keyval-store');
  r.onupgradeneeded = () => r.result.createObjectStore('keyval');
  r.onerror = () => no(r.error);
  r.onsuccess = () => { const tx = r.result.transaction('keyval', 'readwrite'); tx.objectStore('keyval').put(value, key); tx.oncomplete = () => ok(true); tx.onerror = () => no(tx.error); };
})"""
stored = lambda page: page.evaluate(IDB_GET, 'agenda-state-v2')


def canon(state):
    """A state the way the app holds it, for comparing. The app has always kept a day's items in time order, filled
    in the lists a file leaves out, and dropped what is dated before the day the agenda starts: none of those is a
    difference. A missing switch for Nova's chat means shown."""
    c = json.loads(json.dumps(state))
    c['days'] = {k: v for k, v in c['days'].items() if k >= START}
    for d in c['days'].values():
        d['slots'] = sorted(d['slots'], key=lambda x: (x['text'], x['status']))
    c['marks'] = {k: [d for d in v if d >= START] for k, v in c.get('marks', {}).items()}
    for k in ('owed', 'recurring', 'templates', 'gifts', 'transactions'):
        c.setdefault(k, [])
    if 'settings' in c:
        c['settings'].setdefault('novaChat', True)
    return c


def diff(a, b, path=''):
    """The paths where two JSON values differ."""
    if type(a) != type(b):
        return [path or '/']
    if isinstance(a, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            out += [f'{path}/{k}'] if (k not in a or k not in b) else diff(a[k], b[k], f'{path}/{k}')
        return out
    if isinstance(a, list):
        if len(a) != len(b):
            return [path + '[]']
        out = []
        for i, (x, y) in enumerate(zip(a, b)):
            out += diff(x, y, f'{path}[{i}]')
        return out
    return [] if a == b else [path]


windows = lambda meals: [f"{m['name']} {m['from']}-{m['to']}" for m in sorted(meals or [], key=lambda m: m['from'])]

_ok = True


def check(cond, what):
    global _ok
    print(('  ok   ' if cond else '  FAIL ') + what)
    _ok = _ok and bool(cond)


def finish():
    print('ALL GOOD' if _ok else 'SOMETHING FAILED')
    sys.exit(0 if _ok else 1)
