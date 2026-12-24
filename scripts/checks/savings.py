"""The savings plan from nothing: a target, a balance and a plan typed one key at a time, the sums on the page, a line
switched off and on, the chart read by touch, and all of it still there after a reload.

Needs: the app (npm run dev). No server.
  python3 scripts/checks/savings.py
"""
import datetime as dt
from playwright.sync_api import sync_playwright
from common import APP, check, finish, launch, phone, stored

Y = dt.date.today().year + 1

with sync_playwright() as p:
    b = launch(p)
    page = phone(b, init="localStorage.setItem('lastBackup', new Date().toISOString());").new_page()
    page.clock.set_fixed_time(dt.datetime(Y - 1, 12, 27, 12, 0))   # after payday: twelve months left in the year to come
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(APP, wait_until='domcontentloaded')
    page.wait_for_selector('.nav', timeout=20000)
    page.locator('.dock-btn', has_text='life').click()
    page.locator('.tile', has_text='savings plan').click()
    page.wait_for_selector('.sv-empty')
    field = lambda label: page.locator('.sheet .field', has_text=label).locator('input')
    text = lambda: page.locator('.app').inner_text()

    def type_(label, value):
        field(label).click()
        page.keyboard.type(value, delay=12)

    def save():
        page.locator('.sheet-head button', has_text='save').click()
        page.wait_for_timeout(400)

    print('1. the targets')
    page.locator('button', has_text='set a target').click()
    type_('amount', '300000')
    check(field('by the end of').input_value() == f'{Y}-12', 'the end of next year is offered')
    save()
    check('€25,000 a month' in text(), 'from nothing, 300k in twelve months is 25,000 a month')
    page.locator('.section-title', has_text='targets').locator('button').click()
    type_('amount', '400000')
    check(field('by the end of').input_value() == f'{Y + 1}-12', 'the next one is offered a year later')
    save()
    check('€8,333 a month for 12 months' in text(), 'the second counts from the first')

    print('2. the balance')
    page.locator('.top button').click()
    type_('everything you have saved', '12000')
    save()
    check(page.locator('.sv-now').inner_text() == '€12,000' and '€24,000 a month' in text(), 'what is saved comes off what is needed')

    print('3. the plan')
    page.locator('button', has_text='add to the plan').click()
    type_('what is it', 'part of my salary')
    check(field('what is it').input_value() == 'part of my salary', 'the name keeps its spaces')
    type_('amount', '2000')
    save()
    page.locator('button', has_text='add to the plan').click()
    type_('what is it', 'down payment')
    page.locator('.sheet .seg button', has_text='once').click()
    page.locator('.sheet .seg button', has_text='goes out').click()
    type_('amount', '6000')
    save()
    check('€30,000 by then' in text() and '€270,000 short' in text(), 'the plan: 12,000 + 24,000 - 6,000, and how far off that is')
    page.locator('input[aria-label="count down payment"]').click()
    page.wait_for_timeout(300)
    check('€36,000 by then' in text(), 'switched off, the money going out no longer counts')
    page.locator('input[aria-label="count down payment"]').click()

    print('4. the chart')
    page.locator('.sv-chart svg').scroll_into_view_if_needed()
    box = page.locator('.sv-chart svg').bounding_box()
    page.mouse.move(box['x'] + box['width'] * 0.5, box['y'] + box['height'] / 2)
    page.wait_for_timeout(200)
    check('End of' in page.locator('.sv-chart figcaption').inner_text() and 'needed' in page.locator('.sv-chart figcaption').inner_text(), page.locator('.sv-chart figcaption').inner_text())

    print('5. stored, and there after a reload')
    sv = stored(page)['savings']
    check([(x['amount'], x['by']) for x in sv['targets']] == [(300000, f'{Y}-12'), (400000, f'{Y + 1}-12')], 'both targets')
    check([x['amount'] for x in sv['lines']] == [2000, -6000] and list(sv['log'].values()) == [12000] and not any(x.get('off') for x in sv['lines']), 'the plan and the balance')
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('.sv-now', timeout=20000)
    check(page.locator('.sv-now').inner_text() == '€12,000', 'the page opens as it was')
    page.locator('.back').click()
    page.wait_for_timeout(600)
    check('€12,000 of €300,000' in page.locator('.tile', has_text='savings plan').inner_text(), 'the tile under life shows it')
    check(errs == [], f'no page errors {errs[:3]}')
    b.close()
finish()
