"""Nova records a habit and moves a meal window, each behind its approval card. The demo's stand-in for Claude asks
for the tools; the app's own tool code plans and applies them, which is the part this checks.

Needs: the demo world freshly started and the app (npm run dev).
  python3 scripts/checks/nova_tools.py
"""
import datetime as dt
from playwright.sync_api import sync_playwright
from common import APP, check, finish, launch, phone, server_state, until, windows

TODAY = dt.date.today().isoformat()

with sync_playwright() as p:
    b = launch(p)
    page = phone(b).new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(APP, wait_until='domcontentloaded')
    page.wait_for_selector('.habit-row', timeout=20000)
    page.wait_for_timeout(1500)

    def ask(text):
        page.locator('.nova-compose textarea').first.fill(text)
        page.keyboard.press('Enter')
        page.wait_for_selector('.nova-approve', timeout=15000)
        page.wait_for_timeout(600)
        card = page.locator('.nova-approve').last.inner_text()
        print('     the card says:', ' | '.join(x.strip() for x in card.splitlines() if x.strip()))
        return card

    print('1. "no alcohol today, kept it"')
    page.locator('.nova-orb').first.click()
    page.wait_for_timeout(1300)
    card = ask('no alcohol today, kept it')
    check('no alcohol: today' in card and 'no answer → kept' in card, 'the card names the habit, the day and the change')
    check(server_state()['habits'][0]['log'].get(TODAY) is None, 'nothing is saved before the approval')
    page.locator('.nova-approve .btn.primary').last.click()
    until(lambda: server_state()['habits'][0]['log'].get(TODAY) == 1, 'the answer to be saved')
    check(True, 'approved: the answer is saved and synced')

    print('2. "move my dinner window half an hour earlier"')
    page.wait_for_timeout(2500)
    card = ask('move my dinner window half an hour earlier')
    check('Move the dinner window' in card and '20:00–21:00 → 19:30–20:30' in card, 'the card shows the old and the new window')
    page.locator('.nova-approve .btn.primary').last.click()
    until(lambda: any(m['name'] == 'dinner' and m['from'] == '19:30' for m in server_state()['settings'].get('meals', [])), 'the window to be saved')
    check(windows(server_state()['settings']['meals']) == ['breakfast 08:00-09:00', 'lunch 12:00-14:00', 'dinner 19:30-20:30'], 'the other windows are as they were')
    check(errs == [], f'no page errors {errs[:3]}')
    b.close()

finish()
