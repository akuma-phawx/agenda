"""Typing an item in the day editor, one key at a time like a keyboard: the box shows what was typed and the item
is saved with it, spaces included, with a time and without one.

It exists because of a real mistake: an item with a time read its words back from the saved text, which has no
space at the end, so every space typed after a word was taken away again and the words ran together.

Needs: the demo world freshly started and the app (npm run dev).
  python3 scripts/checks/item_text.py
"""
from playwright.sync_api import sync_playwright
from common import APP, check, finish, launch, phone, server_state, stored, until

FAR = 45   # days ahead of today: past everything the demo world plans, so the day is empty

with sync_playwright() as p:
    b = launch(p)
    page = phone(b).new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(APP, wait_until='domcontentloaded')
    page.evaluate("sessionStorage.setItem('tab', 'cal')")
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('.nav', timeout=20000)
    page.wait_for_timeout(2600)

    day = lambda n: page.evaluate("(n) => { const d = new Date(); d.setDate(d.getDate() + n); const p = (x) => String(x).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }", n)
    rows = page.locator('.sheet .slot-ed')
    next_day = page.locator('.sheet button[aria-label="Next day"]')
    time_box = lambda i: rows.nth(i).locator('.slot-ed-row input').nth(0)
    text_box = lambda i: rows.nth(i).locator('.slot-ed-row input').nth(1)
    shown = lambda: [(time_box(i).input_value(), text_box(i).input_value()) for i in range(rows.count())]
    texts = lambda slots: [s['text'] for s in slots if s['text'].strip()]
    saved = lambda date: texts((stored(page)['days'].get(date) or {'slots': []})['slots'])
    on_server = lambda date: texts((server_state()['days'].get(date) or {'slots': []})['slots'])
    free_row = lambda: [i for i, (t, x) in enumerate(shown()) if not t and not x][0]
    at_time = lambda t: [i for i, (tm, _) in enumerate(shown()) if tm == t][0]

    def leave():
        page.locator('.sheet .sheet-head h2').click()
        page.wait_for_timeout(400)

    def type_into(i, text, key='End'):
        text_box(i).click()
        page.keyboard.press(key)
        page.keyboard.type(text, delay=12)
        page.wait_for_timeout(150)

    print('1. an item that is already there, with its time in the middle of the text')
    tomorrow = day(1)
    page.locator(f'button.day-head[aria-label="Edit {day(0)}"]').click()
    page.wait_for_selector('.sheet .slot-ed')
    next_day.click()
    page.wait_for_timeout(300)
    at = [i for i, (_, text) in enumerate(shown()) if text == '📦 pick up parcel']
    check(len(at) == 1 and shown()[at[0]][0] == '12:30', 'tomorrow has "📦 pick up parcel" at 12:30')
    type_into(at[0], ' at the post office')
    check(text_box(at[0]).input_value() == '📦 pick up parcel at the post office', f'more words go on the end, spaces and all: "{text_box(at[0]).input_value()}"')
    leave()
    until(lambda: '12:30 📦 pick up parcel at the post office' in saved(tomorrow), f'the longer text to be saved (the day holds {saved(tomorrow)})')
    check(True, 'it is saved as "12:30 📦 pick up parcel at the post office"')

    print('2. new items on an empty day')
    for _ in range(FAR - 1):
        next_day.click()
    page.wait_for_timeout(400)
    far = day(FAR)
    check(rows.count() == 5 and all(t == '' and x == '' for t, x in shown()), f'{far} is empty: five free rows')

    time_box(0).fill('19:30')
    type_into(0, 'hair cut at the barber')
    check(text_box(0).input_value() == 'hair cut at the barber', f'the time first, then the words: "{text_box(0).input_value()}"')

    type_into(1, 'call mum back')
    check(text_box(1).input_value() == 'call mum back', f'words with no time: "{text_box(1).input_value()}"')

    row = free_row()
    type_into(row, 'dinner with ana 20:15')
    check(shown()[row] == ('20:15', 'dinner with ana'), f'a time typed with the words moves to the time box: {shown()[row]}')
    page.keyboard.type(' at home ', delay=12)
    page.wait_for_timeout(150)
    check(text_box(row).input_value() == 'dinner with ana at home ', f'and typing goes on after it, the space at the end too: "{text_box(row).input_value()}"')

    cut = at_time('19:30')
    type_into(cut, 'long ', key='Home')
    check(text_box(cut).input_value() == 'long hair cut at the barber', f'typing at the start stays at the start: "{text_box(cut).input_value()}"')

    print('3. leaving the boxes: time order, each row shows its own item, no space saved at the end')
    leave()
    want = ['call mum back', '19:30 long hair cut at the barber', '20:15 dinner with ana at home']
    until(lambda: saved(far) == want, f'the day to be saved in time order (it holds {saved(far)})')
    check(True, 'saved: ' + ' | '.join(want))
    check(shown() == [('', 'call mum back'), ('19:30', 'long hair cut at the barber'), ('20:15', 'dinner with ana at home'), ('', ''), ('', '')], f'the rows show the same: {shown()}')
    until(lambda: on_server(far) == want, f'the day to reach the server (it holds {on_server(far)})')
    check(True, 'the server has the same')

    print('4. taking the words back out')
    cut = at_time('19:30')
    text_box(cut).click()
    page.keyboard.press('End')
    for _ in range(len('long hair cut at the barber')):
        page.keyboard.press('Backspace')
    page.wait_for_timeout(150)
    check(shown()[cut] == ('19:30', ''), f'the words deleted one key at a time, the time stays: {shown()[cut]}')
    page.keyboard.type('the barber', delay=12)
    page.wait_for_timeout(150)
    check(shown()[cut] == ('19:30', 'the barber'), f'and new words can be typed: {shown()[cut]}')
    leave()
    until(lambda: '19:30 the barber' in saved(far), f'the retyped item to be saved (the day holds {saved(far)})')
    check(True, 'saved as "19:30 the barber"')

    check(not errs, f'no errors in the page {errs[:2] if errs else ""}')
    b.close()
finish()
