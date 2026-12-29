"""How long things take: the picker, the warning when two overlap, and what carries the length along (moving a thing,
quick add, a repeat, the server).

Needs: the demo world freshly started and the app (npm run dev).
  python3 scripts/checks/durations.py
"""
import datetime as dt
from playwright.sync_api import sync_playwright
from common import APP, SIGNED_IN, check, finish, launch, phone, server_state, stored, until

day = lambda n: (dt.date.today() + dt.timedelta(days=n)).isoformat()
FAR = 40   # far enough ahead to be an empty day

with sync_playwright() as p:
    b = launch(p)
    page = phone(b, SIGNED_IN).new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(APP, wait_until='domcontentloaded')
    page.wait_for_selector('.day.today .item', timeout=20000)
    page.wait_for_timeout(1500)

    rows = page.locator('.slot-ed')
    row = lambda text: rows.filter(has=page.locator(f'input[value="{text}"]'))
    takes = lambda r: [r.locator('.takes select').nth(k).input_value() for k in (0, 1)]
    clash = lambda r: r.locator('.slot-clash').inner_text() if r.locator('.slot-clash').count() else ''
    slots = lambda s, d: {x['text']: x.get('dur') for x in (s['days'].get(d) or {'slots': []})['slots'] if x['text']}

    def write(time, text):
        i = [k for k in range(5) if not rows.nth(k).locator('.slot-ed-row input').nth(1).input_value()][0]
        rows.nth(i).locator('.slot-ed-row input').nth(0).fill(time)
        rows.nth(i).locator('.slot-ed-row input').nth(1).click()
        page.keyboard.type(text, delay=10)
        page.locator('.sheet .sheet-head h2').click()
        page.wait_for_timeout(300)
        return row(text)

    def pick(r, h, m):
        r.locator('.takes select').nth(0).select_option(str(h))
        r.locator('.takes select').nth(1).select_option(str(m))
        page.wait_for_timeout(250)

    print('1. a new thing takes an hour, and the picker has hours and quarters')
    page.locator(f'button.day-head[aria-label="Edit {day(0)}"]').click()
    page.wait_for_selector('.sheet .slot-ed')
    for _ in range(FAR):
        page.locator('.sheet button[aria-label="Next day"]').click()
    page.wait_for_timeout(400)
    D = day(FAR)
    check(page.locator('.takes').count() == 0, 'an empty day asks for no lengths')
    paint = write('15:00', 'paint the wall')
    check(takes(paint) == ['1', '0'] and 'until 16:00' in paint.inner_text(), '1 h 0 min to start with, until 16:00')
    check(paint.locator('.takes select').nth(1).locator('option').all_inner_texts() == ['0 min', '15 min', '30 min', '45 min'], 'minutes: 0, 15, 30, 45')

    print('2. 3 o\'clock for 3 hours, then something at 5')
    pick(paint, 3, 0)
    check('until 18:00' in paint.inner_text(), 'it ends at 18:00')
    dentist = write('17:00', 'dentist')
    check(clash(dentist) == 'overlaps “paint the wall”, 15:00 to 18:00', f'a warning on the new one: {clash(dentist)}')
    check(clash(paint) == 'overlaps “dentist”, 17:00 to 18:00', f'and on the other: {clash(paint)}')
    until(lambda: slots(server_state(), D) == {'15:00 paint the wall': 180, '17:00 dentist': 60}, 'both on the server all the same')
    check(True, 'it is saved all the same')

    print('3. one ends as the other starts: no warning')
    pick(paint, 2, 0)
    check(clash(paint) == '' and clash(dentist) == '', 'until 17:00 and from 17:00')
    pick(paint, 2, 15)
    check(clash(paint) != '' and clash(dentist) != '', 'a quarter more and they overlap again')
    dentist.locator('button[aria-label="done"]').click()
    page.wait_for_timeout(250)
    check(clash(paint) == '', 'ticked off, it is out of the way')
    dentist.locator('button[aria-label="to do"]').click()

    print('4. the words change, the length stays')
    box = dentist.locator('.slot-ed-row input').nth(1)
    pick(dentist, 0, 45)
    box.click()
    page.keyboard.press('End')
    for _ in range(len('dentist')):
        page.keyboard.press('Backspace')
    page.keyboard.type('teeth', delay=10)
    page.locator('.sheet .sheet-head h2').click()
    page.wait_for_timeout(300)
    check(slots(stored(page), D).get('17:00 teeth') == 45, 'deleted and typed again: still 45 min')
    check('3 h planned in all' in page.locator('.sheet').inner_text(), 'the day adds up: 2 h 15 min and 45 min make 3 h')

    print('5. moved to the next day, it takes its length along')
    row('teeth').locator('button[aria-label="move to another day"]').click()
    page.locator('.move-row button', has_text='tomorrow').click()
    until(lambda: slots(server_state(), day(FAR + 1)) == {'17:00 teeth': 45}, 'the move to reach the server')
    check(True, '45 min there too')
    page.locator('.sheet button[aria-label="Done"]').click()

    print('6. quick add: the length in the words, and the overlap in the toast')
    def quick(text):
        page.locator('button[aria-label^="Add something"]').first.click()
        page.locator('.cmd input').fill(text)
        page.wait_for_timeout(250)
        hint = page.locator('.cmd-list button').first.inner_text()
        page.keyboard.press('Enter')
        page.wait_for_timeout(400)
        return hint
    when = (dt.date.today() + dt.timedelta(days=FAR + 2)).strftime('%Y-%m-%d')
    check('2 h' in quick(f'deep work {when} 09:00 for 2 hours'), 'it says 2 h before adding')
    quick(f'coffee {when} 10:30')
    check('overlaps' in page.locator('.undo').inner_text(), f'the toast says so: {page.locator(".undo").inner_text().splitlines()[0]}')
    check(sorted(v for v in slots(stored(page), when).values()) == [60, 120], 'saved with 2 h and 1 h')

    print('7. the day card')
    page.evaluate("sessionStorage.setItem('tab', 'cal')")
    page.wait_for_timeout(1800)
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('.week .day', timeout=20000)
    for _ in range(8):
        if page.locator(f'li.day[data-date="{when}"]').count():
            break
        page.locator('.cal-nav button', has_text='next').click()
        page.wait_for_timeout(300)
    card = page.locator(f'li.day[data-date="{when}"]')
    check(card.locator('.item-clash').count() == 2 and '3 h' in card.locator('.day-total').inner_text(), f'both rows carry the warning, and the day says {card.locator(".day-total").inner_text()}')
    check(sorted(card.locator('.len').all_inner_texts()) == ['1 h', '2 h'], 'each row says how long it takes')

    print('8. a repeat has a length, and changing only that leaves deleted days deleted')
    page.locator('.routines-btn').click()
    page.locator('button', has_text='repeat something').click()
    ed = page.locator('.sheet').last
    ed.locator('input').first.fill('06:15 stretch')
    ed.locator('button', has_text='every day').click()
    ed.locator('.takes select').nth(0).select_option('0')
    ed.locator('.takes select').nth(1).select_option('30')
    ed.locator('button', has_text='save').click()
    page.wait_for_timeout(500)
    mine = lambda s: {d: x for d, v in s['days'].items() for x in v['slots'] if x['text'] == '06:15 stretch'}
    first = mine(stored(page))
    check(len(first) > 5 and all(x['dur'] == 30 for x in first.values()), f'{len(first)} days filled in, 30 min each')
    page.locator('.line.rule', has_text='stretch').click()
    ed = page.locator('.sheet').last
    ed.locator('.takes select').nth(1).select_option('45')
    ed.locator('button', has_text='save').click()
    page.wait_for_timeout(500)
    second = mine(stored(page))
    check(set(second) == set(first) and all(x['dur'] == 45 for x in second.values()), 'the same days, 45 min each')

    check(not errs, f'no errors in the page {errs[:2] if errs else ""}')
    b.close()
finish()
