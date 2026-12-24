"""A phone with no server, holding data saved before habits, meal windows and the switch for Nova's chat existed,
opens this version. Nothing may be lost, the new things start sensibly, and backups go out and come back in.

Needs: the app (npm run dev) and a demo data file (python3 scripts/demo_data.py /tmp/demo-data.json).
  python3 scripts/checks/old_data.py
"""
import datetime as dt, json, os, tempfile
from playwright.sync_api import sync_playwright
from common import APP, DEFAULT_MEALS, IDB_PUT, START, canon, check, diff, finish, launch, phone, stored, until, windows

TODAY = dt.date.today().isoformat()
demo = json.load(open(os.environ.get('DEMO_DATA', '/tmp/demo-data.json')))
old = {k: v for k, v in demo.items() if k not in ('habits', 'savings', 'app')}   # what the version before stores: no habits at all
old['days'] = {k: v for k, v in old['days'].items() if k >= START}
old['marks'] = {k: [d for d in v if d >= START] for k, v in old['marks'].items()}
for k in ('owed', 'recurring', 'templates'):
    old[k] = []
assert 'habits' not in old and 'meals' not in old['settings'] and 'novaChat' not in old['settings']
tmp = tempfile.mkdtemp()

with sync_playwright() as p:
    b = launch(p)
    ctx = phone(b, init="localStorage.setItem('lastBackup', new Date().toISOString());", accept_downloads=True)   # no sync key: no server
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('dialog', lambda d: d.accept())

    def go(tab, wait_for):
        page.evaluate(f"sessionStorage.setItem('tab', '{tab}')")
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector(wait_for, timeout=20000)
        page.wait_for_timeout(700)

    print('1. data from before, on a phone with no server')
    page.goto(APP, wait_until='domcontentloaded')
    page.wait_for_selector('.nav', timeout=20000)
    page.wait_for_timeout(800)
    page.evaluate(IDB_PUT, ['agenda-state-v2', old])
    go('today', '.day.today .item')
    now = stored(page)
    d = diff(canon(old), canon(now))
    check(d == ['/habits', '/settings/meals'], f'everything that was stored is still there, unchanged: {d}')
    check(now['habits'] == [], 'habits start empty')
    check(now['savings'] == {'targets': [], 'lines': [], 'log': {}, 'rate': 0}, 'the savings plan starts empty')
    check(now['settings'] == {'kgGoal': 74, 'meals': DEFAULT_MEALS}, 'the weight goal is kept and the standard meal windows are added')
    check(page.locator('.meals .meal').count() == 3 and page.locator('.arc-meal').count() == 3, 'today shows the three meal windows, on the arc and under it')
    check(page.locator('.habit-row').count() == 0, 'no habits block until there is a habit')
    check(page.locator('.nova-orb').count() == 1, 'Nova\'s chat is shown, as it always was')

    print('2. the first habit')
    go('habits', '.habit-start')
    page.locator('.habit-start button', has_text='no alcohol').click()
    page.wait_for_selector('.habit', timeout=5000)
    page.locator('.habit-ask button', has_text='kept it').click()
    page.wait_for_timeout(700)
    now = stored(page)
    check(len(now['habits']) == 1 and now['habits'][0]['name'] == 'no alcohol' and now['habits'][0]['since'] == TODAY and now['habits'][0]['log'] == {TODAY: 1}, f'stored: {now["habits"]}')
    check(page.locator('.habit-n').inner_text() == '1', 'one day in a row')
    first = dt.date.today() - dt.timedelta(days=4)
    if first.month == dt.date.today().month:   # the month on screen holds the days this part taps
        page.locator(f'.hday >> text="{first.day}"').first.click()
        page.wait_for_timeout(300)
        check(stored(page)['habits'][0]['since'] == first.isoformat(), 'tapping an earlier day moves the start back to it')
        check(page.locator('.habit-open').count() == 1 and '3 days' in page.locator('.habit-open').inner_text(), 'the three days between are asked about')
        page.locator('.habit-open button').click()
        page.wait_for_timeout(300)
        check(page.locator('.habit-n').inner_text() == '5', 'filled in: five days in a row')
        mid = first + dt.timedelta(days=2)
        page.locator(f'.hday >> text="{mid.day}"').first.click()
        page.wait_for_timeout(300)
        now = stored(page)
        check(now['habits'][0]['log'][mid.isoformat()] == 0 and page.locator('.habit-n').inner_text() == '2', 'a slip two days back leaves two in a row')
    d = diff(canon(old), canon(now))
    check(d == ['/habits', '/settings/meals'], f'still nothing else touched: {d}')

    print('3. reload: it is all still there')
    before = now
    go('habits', '.habit')
    check(diff(stored(page), before) == [], 'the stored data is identical after a reload')

    print('4. a backup goes out with the habits in it')
    go('data', 'text=export backup')
    with page.expect_download() as dl:
        page.locator('button', has_text='export backup').click()
    backup = json.load(open(dl.value.path()))
    check(diff(backup.get('habits'), before['habits']) == [] and backup['settings']['meals'] == DEFAULT_MEALS, 'the backup file holds the habits and the meal windows')
    check(backup['settings'].get('novaChat') is True, 'and says outright that Nova\'s chat is shown')

    print('5. an older backup comes in: it says nothing of habits, meal windows or Nova\'s chat, so all three stay')
    go('today', '.meals')
    page.locator('.meals').click()
    row = page.locator('.meal-row').nth(2)
    row.locator('input[type=time]').nth(0).fill('19:30')
    row.locator('input[type=time]').nth(1).fill('20:30')
    page.wait_for_timeout(500)
    mine = stored(page)['settings']['meals']
    check(windows(mine) == ['breakfast 08:00-09:00', 'lunch 12:00-14:00', 'dinner 19:30-20:30'], 'dinner moved to 19:30 in the editor')
    row.locator('input[type=time]').nth(1).fill('19:00')
    page.wait_for_timeout(400)
    check(page.locator('.meal-bad').count() == 1 and stored(page)['settings']['meals'] == mine, 'a window that ends before it starts is shown as wrong and not saved')
    row.locator('input[type=time]').nth(1).fill('20:30')
    page.keyboard.press('Escape')
    page.wait_for_timeout(300)
    check('19:30' in page.locator('.meals').inner_text(), 'the list under the arc shows the new time')
    go('data', 'text=export backup')
    page.locator('label.toggle-line', has_text='Nova’s chat in the app').locator('input').uncheck()
    page.wait_for_timeout(500)
    check(stored(page)['settings'].get('novaChat') is False and page.locator('.nova-orb').count() == 0, 'Nova\'s chat switched off')
    older = dict(old)
    older['settings'] = {'kgGoal': 72}
    json.dump(older, open(f'{tmp}/older-backup.json', 'w'))
    page.locator('input[type=file]').set_input_files(f'{tmp}/older-backup.json')
    until(lambda: stored(page)['settings']['kgGoal'] == 72, 'the import')
    now = stored(page)
    check(diff(now['habits'], before['habits']) == [], 'habits untouched by a file that has none')
    check(now['settings'] == {'kgGoal': 72, 'meals': mine, 'novaChat': False}, 'the weight goal came from the file; the meal windows and the switch stay as they were')
    check(diff(canon(old)['days'], canon(now)['days']) == [], 'the days are the file\'s')

    print('6. the new backup comes back in: habits, meal windows, the switch and all')
    json.dump(backup, open(f'{tmp}/new-backup.json', 'w'))
    page.locator('input[type=file]').set_input_files(f'{tmp}/new-backup.json')
    until(lambda: stored(page)['settings']['kgGoal'] == 74, 'the second import')
    now = stored(page)
    check(diff(canon(now), canon(before)) == [], 'exactly what was exported')
    check(now['settings'].get('novaChat') is True and page.locator('.nova-orb').count() == 1, 'Nova\'s chat is shown again, as the backup says')
    check(errs == [], f'no page errors {errs[:3]}')
    b.close()

finish()
