"""A device that last synced on the version before updates to this one, after another device (already on this
version) changed things this version fills in by itself: the meal windows, the switch for Nova's chat.
What the other device chose has to survive. The standard values this device fills in are not changes.

A device's storage belongs to one address, so that address serves the old build first and this build after.
Needs: the demo world freshly started, the app (npm run dev), and both builds:
  git worktree add /tmp/old <the commit before> && (cd /tmp/old && npm ci && BASE=/ npx vite build --outDir /tmp/old-dist)
  BASE=/ npx vite build --outDir /tmp/new-dist
  python3 scripts/checks/update.py          (port 5174 has to be free: this starts and stops the two previews itself)
"""
import json, os, signal, subprocess, time, urllib.request
from playwright.sync_api import sync_playwright
from common import APP, IDB_GET, check, finish, launch, phone, server_state, stored, until, windows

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


proc = None
try:
    with sync_playwright() as p:
        b = launch(p)
        s0 = server_state()
        check('meals' not in s0['settings'] and 'novaChat' not in s0['settings'], 'the server holds data from before: no meal windows, no switch')

        print('1. device B syncs on the version before')
        proc = preview(OLD_DIST)
        ctxB = phone(b)
        pb = ctxB.new_page()
        pb.goto(B_URL, wait_until='domcontentloaded')
        pb.wait_for_selector('.day.today .item', timeout=20000)
        meta = until(lambda: (lambda m: m if m and m.get('base') else None)(pb.evaluate(IDB_GET, 'agenda-sync')), 'device B to finish its sync')
        check('meals' not in meta['base']['settings'] and pb.locator('.meals').count() == 0, 'it knows nothing of meal windows, and neither does the copy it agreed on with the server')
        pb.close()
        stop(proc); proc = None

        print('2. device A, on this version, changes the meal windows and hides Nova\'s chat')
        pa = phone(b).new_page()
        pa.goto(APP, wait_until='domcontentloaded')
        pa.wait_for_selector('.meals', timeout=20000)
        pa.wait_for_timeout(2500)
        pa.locator('.meals').click()
        row = pa.locator('.meal-row').nth(2)
        row.locator('input[type=time]').nth(0).fill('19:30')
        row.locator('input[type=time]').nth(1).fill('20:30')
        pa.locator('.meal-row').nth(0).locator('button').click()   # remove breakfast
        pa.wait_for_timeout(400)
        pa.keyboard.press('Escape')
        pa.evaluate("sessionStorage.setItem('tab', 'data')"); pa.reload(wait_until='domcontentloaded')
        pa.wait_for_selector('label.toggle-line:has-text("Nova’s chat in the app")', timeout=20000)
        pa.locator('label.toggle-line', has_text='Nova’s chat in the app').locator('input').uncheck()
        want = ['lunch 12:00-14:00', 'dinner 19:30-20:30']
        until(lambda: windows(server_state()['settings'].get('meals')) == want and server_state()['settings'].get('novaChat') is False, 'device A\'s changes to reach the server')
        check(True, f'on the server: {want}, Nova\'s chat hidden')

        print('3. device B opens this version for the first time')
        proc = preview(NEW_DIST)
        pb = ctxB.new_page()
        errs = []
        pb.on('pageerror', lambda e: errs.append(str(e)))
        pb.goto(B_URL, wait_until='domcontentloaded')
        pb.wait_for_selector('.day.today .item', timeout=20000)
        until(lambda: (pb.evaluate(IDB_GET, 'agenda-sync') or {}).get('version', 0) >= 1 and stored(pb)['settings'].get('meals') is not None, 'device B to load')
        pb.wait_for_timeout(6000)   # room for its sync, and for a wrong push to show itself
        local, srv = stored(pb)['settings'], server_state()['settings']
        check(windows(local.get('meals')) == want, f'device B shows device A\'s windows: {windows(local.get("meals"))}')
        check(windows(srv.get('meals')) == want, f'and the server still holds them: {windows(srv.get("meals"))}')
        check(local.get('novaChat') is False and srv.get('novaChat') is False, f'Nova\'s chat stays hidden on both (B: {local.get("novaChat")}, server: {srv.get("novaChat")})')
        check(pb.locator('.nova-orb').count() == 0 and pb.locator('.meals .meal').count() == 2, 'device B: no orb, two windows under the arc')
        s1 = server_state()
        same = all(json.dumps(s1.get(k), sort_keys=True) == json.dumps(s0.get(k), sort_keys=True) for k in ('goals', 'birthdays', 'budget', 'house', 'travel', 'profile', 'habits'))
        check(same, 'nothing else on the server moved')

        print('4. and device A, after B has synced')
        pa.evaluate("sessionStorage.setItem('tab', 'today')"); pa.reload(wait_until='domcontentloaded')
        pa.wait_for_selector('.meals', timeout=20000)
        pa.wait_for_timeout(5000)
        check(pa.locator('.meals .meal').count() == 2 and '19:30' in pa.locator('.meals').inner_text() and pa.locator('.nova-orb').count() == 0, 'device A still has its own choices')
        check(errs == [], f'no page errors on device B {errs[:2]}')
        b.close()
finally:
    if proc:
        stop(proc)

finish()
