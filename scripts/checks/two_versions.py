"""Two devices on one server: one on this version, one still on the version before it (a phone keeps the old
version until the app is next opened). Neither may lose what the other wrote.

Needs: the demo world freshly started, the app (npm run dev), and the version before built and served, e.g.
  git worktree add /tmp/old main && (cd /tmp/old && npm ci && BASE=/ npx vite build --outDir /tmp/old-dist)
  BASE=/ npx vite preview --outDir /tmp/old-dist --port 5174
  python3 scripts/checks/two_versions.py
"""
import datetime as dt, os
from playwright.sync_api import sync_playwright
from common import APP, canon, check, diff, finish, launch, phone, server_state, stored, until

OLD = os.environ.get('OLD_URL', 'http://127.0.0.1:5174/')
TODAY = dt.date.today().isoformat()
done_today = lambda s: sum(1 for x in s['days'][TODAY]['slots'] if x['status'] == 'done')

with sync_playwright() as p:
    b = launch(p)

    def device(url):
        page = phone(b).new_page()
        page.errs = []
        page.on('pageerror', lambda e: page.errs.append(str(e)))
        page.goto(url, wait_until='domcontentloaded')
        page.wait_for_selector('.day.today .item', timeout=20000)
        return page

    s0 = server_state()
    print('the server before:', len(canon(s0)['days']), 'days,', [h['name'] for h in s0.get('habits', [])], '· meal windows on it:', 'meals' in s0['settings'])

    print('1. this version answers a habit')
    new = device(APP)
    new.wait_for_selector('.habit-row', timeout=15000)
    new.locator('.habit-row').nth(0).locator('button', has_text='kept it').click()
    s1 = until(lambda: (lambda s: s if s['habits'][0]['log'].get(TODAY) == 1 else None)(server_state()), 'the answer to reach the server')
    check(True, 'the answer is on the server')
    check([m['name'] for m in s1['settings'].get('meals', [])] == ['breakfast', 'lunch', 'dinner'], 'the standard meal windows went with it')
    d = [x for x in diff(canon(s0), canon(s1)) if not x.startswith('/habits[0]/log') and x != '/settings/meals']
    check(d == [], f'nothing else changed on the server {d[:5]}')

    print('   and says how long something tomorrow takes')
    TOMORROW = (dt.date.today() + dt.timedelta(days=1)).isoformat()
    lengths = lambda s: {x['text']: x.get('dur') for x in s['days'][TOMORROW]['slots'] if x['text']}
    new.locator(f'button.day-head[aria-label="Edit {TODAY}"]').click()
    new.locator('.sheet button[aria-label="Next day"]').click()
    new.wait_for_timeout(300)
    picker = new.locator('.slot-ed .takes').nth(0).locator('select')
    picker.nth(0).select_option('2')
    picker.nth(1).select_option('30')
    new.locator('.sheet button[aria-label="Done"]').click()
    s1 = until(lambda: (lambda s: s if 150 in lengths(s).values() else None)(server_state()), 'the length to reach the server')
    check(True, f'on the server: {lengths(s1)}')

    print('2. the version before opens, and ticks off an item')
    old = device(OLD)
    print('  the version before shows', old.locator('.habit-row').count(), 'habits and', old.locator('.check-row').count(), 'daily checks')   # depends on which version that is
    lo = until(lambda: stored(old), 'the old version to store what it pulled')
    check(diff(lo.get('habits'), s1['habits']) == [], 'but it keeps them in what it stores')
    check(diff(lo['settings'].get('meals'), s1['settings']['meals']) == [], 'and the meal windows')
    old.locator('.day.today .item.s-pending .st').first.click()
    s2 = until(lambda: (lambda s: s if done_today(s) > done_today(s1) else None)(server_state()), 'the old version to save its change')
    check(diff(s2['habits'], s1['habits']) == [], 'habits untouched by the old version saving')
    check(diff(s2['settings'], s1['settings']) == [], 'settings (meal windows) untouched')
    check(lengths(s2) == lengths(s1), 'the length is still on the server')
    d = [x for x in diff(canon(s1), canon(s2)) if not x.startswith(f'/days/{TODAY}/slots')]
    check(d == [], f'only today\'s items changed {d[:5]}')

    print('3. this version answers another habit before it has seen that change')
    new.locator('.habit-row').nth(1).locator('button', has_text='kept it').click()
    s3 = until(lambda: (lambda s: s if s['habits'][1]['log'].get(TODAY) == 1 else None)(server_state()), 'the second answer to reach the server')
    check(s3['habits'][0]['log'].get(TODAY) == 1 and s3['habits'][1]['log'].get(TODAY) == 1, 'both answers are there')
    check(diff(canon(s3)['days'], canon(s2)['days']) == [], 'and the old version\'s change survived the merge')
    until(lambda: new.locator('.day.today .item.s-done').count() == done_today(s3), 'this version to show the item ticked off elsewhere')
    check(True, 'this version shows the item the old one ticked off')

    print('4. the old version syncs again and changes something else')
    old.reload(wait_until='domcontentloaded')
    old.wait_for_selector('.day.today .item', timeout=20000)
    until(lambda: diff(stored(old).get('habits'), s3['habits']) == [], 'the old version to take in the second answer')
    check(True, 'the old version holds both answers')
    old.locator('.day.today .item.s-pending .st').first.click()
    s4 = until(lambda: (lambda s: s if diff(s['days'], s3['days']) else None)(server_state()), 'the old version to save again')
    check(lengths(s4) == lengths(s1), 'and so is the length')
    until(lambda: lengths(stored(new)) == lengths(s1), 'this version to hold the length after all that')
    check(True, 'this version still shows it')
    check(diff(s4['habits'], s3['habits']) == [] and diff(s4['settings'], s3['settings']) == [], 'habits and meal windows still intact')

    print('5. everything, compared with the start')
    d = diff(canon(s0), canon(s4))
    allowed = [x for x in d if x.startswith('/habits[0]/log') or x.startswith('/habits[1]/log') or x == '/settings/meals' or x.startswith(f'/days/{TODAY}/slots') or x.startswith(f'/days/{TOMORROW}/slots')]
    check(d == allowed, f'the only differences are the two answers, the meal windows, today\'s items and one length: {d}')
    check(len(canon(s4)['days']) == len(canon(s0)['days']), f'all {len(canon(s0)["days"])} days are still there')
    for pg, name in ((new, 'this'), (old, 'the old')):
        check(pg.errs == [], f'no page errors in {name} version {pg.errs[:2]}')
    b.close()

finish()
