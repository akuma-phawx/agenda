"""A device that loaded the agenda on a version from before lengths existed, and then updates to this one.

That version dropped every length it loaded, from the agenda and from its record of the last sync. After the update
nothing told the device that they were missing, so the first thing it changed sent them away on the server too: that
is how the lengths of 260 items were lost on 30 December 2026. Here the lengths have to survive, on both.

Needs: the demo world freshly started, and both builds (see update.py). OLD_DIST has to be a version from before
lengths, d759d39 or earlier:
  python3 scripts/checks/late_lengths.py       (port 5174 has to be free)
"""
import json, os, signal, subprocess, time, urllib.request
from playwright.sync_api import sync_playwright
from common import API, IDB_GET, KEY, START, check, finish, launch, phone, server_state, stored, until

B_URL = 'http://127.0.0.1:5174/'
OLD_DIST, NEW_DIST = os.environ.get('OLD_DIST', '/tmp/old-dist'), os.environ.get('NEW_DIST', '/tmp/new-dist')
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def preview(outdir):
    p = subprocess.Popen(['npx', 'vite', 'preview', '--outDir', outdir, '--port', '5174', '--host', '127.0.0.1', '--strictPort'],
                         cwd=REPO, env={**os.environ, 'BASE': '/'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    until(lambda: urllib.request.urlopen(B_URL, timeout=2).status == 200, f'the preview of {outdir}')
    return p


def stop(p):
    os.killpg(p.pid, signal.SIGTERM)
    p.wait(timeout=10)
    time.sleep(0.8)


def call(path, method='GET', body=None):
    r = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body else None,
                               headers={'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'})
    return json.load(urllib.request.urlopen(r))


lengths = lambda s: {f"{d} {x['text']}": x['dur'] for d, v in s['days'].items() if d >= START   # the app keeps nothing from before
                     for x in v['slots'] if x.get('text') and x.get('dur') is not None}
version = lambda page: (page.evaluate(IDB_GET, 'agenda-sync') or {}).get('version', 0)

proc = None
try:
    with sync_playwright() as p:
        b = launch(p)
        print('1. everything on the server has a length')
        cur = call('/api/state')
        for v in cur['state']['days'].values():
            for x in v['slots']:
                if x.get('text'):
                    x['dur'] = 405
        call('/api/state', 'PUT', {'base': cur['version'], 'state': cur['state'], 'knows': ['dur', 'lengths']})
        want = lengths(server_state())
        check(len(want) > 20 and set(want.values()) == {405}, f'{len(want)} items, 6 h 45 min each')

        print('2. device B loads it on the version from before lengths')
        proc = preview(OLD_DIST)
        ctxB = phone(b)
        pb = ctxB.new_page()
        pb.goto(B_URL, wait_until='domcontentloaded')
        pb.wait_for_selector('.day.today .item', timeout=20000)
        until(lambda: version(pb) == call('/api/state')['version'] and stored(pb), 'device B to finish its sync and save')
        pb.wait_for_timeout(1000)
        check(lengths(stored(pb)) == {}, 'and holds none of them, as expected of that version')
        pb.close()
        stop(proc); proc = None

        print('3. it updates to this version, and something is changed on it')
        proc = preview(NEW_DIST)
        pb = ctxB.new_page()
        errs = []
        pb.on('pageerror', lambda e: errs.append(str(e)))
        pb.goto(B_URL, wait_until='domcontentloaded')
        pb.wait_for_selector('.day.today .item', timeout=20000)
        pb.wait_for_timeout(5000)
        shown = lengths(stored(pb))
        check(shown == want, f'before any change device B has the lengths back: {len(shown)} of {len(want)}{"" if shown == want else f", not {sorted(set(want) - set(shown))[:30]}"}')
        before = version(pb)
        pb.locator('.day.today .item.s-pending .st').first.click()
        until(lambda: version(pb) > before, 'the change to reach the server')
        srv = lengths(server_state())
        check(srv == want, f'the server still has all of them: {len(srv)} of {len(want)}')
        pb.reload(wait_until='domcontentloaded')
        pb.wait_for_selector('.day.today .item', timeout=20000)
        pb.wait_for_timeout(4000)
        check(lengths(stored(pb)) == want and lengths(server_state()) == want, 'and so it stays after opening the app again')
        check(errs == [], f'no page errors on device B {errs[:2]}')
        b.close()
finally:
    if proc:
        stop(proc)

finish()
