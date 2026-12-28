"""Nova's chat switched off in settings: the orb and every way into a conversation go, what Nova does on its own
stays, nothing is sent to Claude, and switching it back on restores it all.

Needs: the demo world freshly started and the app (npm run dev).
  python3 scripts/checks/nova_chat.py
"""
from playwright.sync_api import sync_playwright
from common import APP, check, finish, launch, phone, server_state, until

HINTS = ('routine', 'barely know you')   # two of the things Nova notices on Today; each opens a conversation
SWITCH = 'Nova’s chat in the app'

with sync_playwright() as p:
    b = launch(p)
    page = phone(b).new_page()
    errs, chats = [], []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.on('request', lambda r: chats.append(r.url) if '/api/nova/chat' in r.url or '/api/nova/tool' in r.url else None)
    hints = lambda: sum(page.locator('.need', has_text=h).count() for h in HINTS)

    def go(tab, query=''):
        page.goto(APP + query, wait_until='domcontentloaded')
        if tab:
            page.evaluate(f"sessionStorage.setItem('tab', '{tab}')")
            page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('.nav', timeout=20000)
        page.wait_for_timeout(2600)

    print('1. as it comes: Nova\'s chat is there')
    go('today')
    check(page.locator('.nova-orb').count() == 1, 'the orb is on the screen')
    before = hints()
    check(before >= 1, 'today lists what Nova noticed')
    check(server_state()['settings'].get('novaChat') is not False, 'the switch has never been turned off')

    print('2. switched off in settings')
    go('data')
    line = page.locator('label.toggle-line', has_text=SWITCH)
    line.locator('input').uncheck()
    page.wait_for_timeout(600)
    check(page.locator('.nova-orb').count() == 0, 'the orb goes at once')
    until(lambda: server_state()['settings'].get('novaChat') is False, 'the switch to reach the server')
    check(True, 'the switch is synced, so every device and the server know')
    check(server_state()['settings'].get('kgGoal') == 74, 'the other settings are as they were')

    print('3. nothing leads into a conversation any more')
    go('today')
    check(page.locator('.nova-orb').count() == 0 and page.locator('.nova-panel').count() == 0, 'today: no orb, no panel')
    check(hints() == 0, 'today: no hints that open Nova')
    check(page.locator('.need').count() >= 2, 'today: the rest of "needs you" is still there (apps, mail)')
    check(page.locator('.habit-row').count() == 2 and page.locator('.meals .meal').count() == 3, 'today: habits and meal windows untouched')

    go('inbox')
    page.locator('.mailrow').first.click()
    page.wait_for_timeout(1500)
    acts = page.locator('.mail-acts').inner_text()
    check('reply with Nova' not in acts and 'reply' in acts, 'inbox: writing a reply yourself is there, "reply with Nova" is not')
    check(page.locator('.nova-note').count() == 1, 'inbox: Nova\'s one-line summary of the message is still shown')
    page.keyboard.press('Escape')

    go('apps')
    page.locator('.appcard', has_text='puertodesk').first.click()
    page.wait_for_timeout(2000)
    sheet = page.locator('.sheet').inner_text()
    check('ask Nova' not in sheet, 'apps: no "ask Nova why"')
    check('groupByDay' in sheet, 'apps: the reason the deploy failed is still shown')
    page.keyboard.press('Escape')

    go('me')
    check(page.get_by_text('let Nova interview me').count() == 0, 'about you: no interview button')

    go('today')
    page.keyboard.press('Control+k')
    page.wait_for_timeout(500)
    page.locator('.cmd input').fill('nova')
    page.wait_for_timeout(400)
    cmd = page.locator('.cmd').inner_text()
    check('Talk to Nova' not in cmd and 'Ask Nova' not in cmd and 'Evening check-in' not in cmd, 'command bar: nothing offers to talk to Nova')
    page.locator('.cmd input').fill('habits')
    page.wait_for_timeout(400)
    check('Habits' in page.locator('.cmd').inner_text(), 'command bar: going places still works')
    page.keyboard.press('Escape')

    print('4. a notification that used to open Nova now opens today')
    n = len(chats)
    for q in ('?nova=checkin', '?nova=briefing'):
        go(None, q)
        check(page.locator('.nova-panel').count() == 0 and page.locator('.core').count() == 1, f'{q}: lands on today, no conversation')
    check(len(chats) == n, 'and nothing was sent to Claude')

    print('5. switched back on')
    go('data')
    page.locator('label.toggle-line', has_text=SWITCH).locator('input').check()
    page.wait_for_timeout(600)
    check(page.locator('.nova-orb').count() == 1, 'the orb is back')
    until(lambda: server_state()['settings'].get('novaChat') is True, 'the switch to reach the server')
    go('today')
    check(hints() == before, 'and so are the hints on today')
    check(errs == [], f'no page errors {errs[:3]}')
    b.close()

finish()
