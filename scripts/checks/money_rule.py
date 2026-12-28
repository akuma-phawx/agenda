"""The rule of thumb: categories for accounts and items, your own percentages, and the two flags in the day editor.
  python3 scripts/checks/money_rule.py
"""
import os
from playwright.sync_api import sync_playwright
from common import APP, check, finish, launch, phone, server_state, stored, until
SHOTS = os.environ.get('SHOTS')
with sync_playwright() as p:
    b = launch(p)
    g = phone(b, device_scale_factor=2).new_page()
    errs = []
    g.on('pageerror', lambda e: errs.append(str(e)))
    shot = lambda n: SHOTS and g.screenshot(path=f'{SHOTS}/{n}.png', full_page=False)
    g.goto(APP); g.wait_for_selector('.today-list .item', timeout=30000); g.wait_for_timeout(1500)
    before = server_state()['budget']
    g.goto(APP + '?open=money'); g.wait_for_selector('.rule-part'); g.wait_for_timeout(600)
    g.locator('.rule-card').evaluate("e => scrollTo(0, e.getBoundingClientRect().top + scrollY - 70)"); g.wait_for_timeout(300); shot('rule')
    loose = g.locator('.rule-loose-row')
    check(loose.count() == 2, 'the two accounts without a category are listed')
    loose.first.locator('select').select_option('living')
    check(loose.count() == 1, 'one gets a category and leaves the list')
    loose.first.locator('select').select_option('free')
    check(g.locator('.rule-loose').count() == 0, 'none left')
    until(lambda: [x.get('rule') for x in server_state()['budget']['groups']] == ['living', 'free', 'short', 'living'], 'categories on the server')
    g.locator('.rule-row').nth(1).click()
    check('Spotify' in g.locator('.rule-lines').inner_text(), 'an item with its own category shows there, not under its account')
    g.wait_for_timeout(5500); shot('rule-done')

    g.locator('.section-title', has_text='rule of thumb').get_by_role('button').click()
    box, save = g.locator('.rule-ed input'), g.locator('.sheet .btn.primary')
    def put(i, text):
        box.nth(i).click(); g.keyboard.press('ControlOrMeta+a'); g.keyboard.type(text)
    put(0, '47.5')
    check(save.is_disabled() and '7.5% still' in g.locator('.rule-total').inner_text(), 'it says what is missing and does not save')
    put(1, '12.5')
    check(not save.is_disabled() and box.nth(0).input_value() == '47.5', 'at 100% it can be saved')
    shot('rule-edit'); save.click()
    until(lambda: server_state()['budget'].get('rulePct') == {'living': 47.5, 'free': 12.5, 'short': 20, 'long': 20}, 'percentages on the server')
    check('47.5% planned' in g.locator('.rule-row').first.inner_text(), 'the new percentages show')

    g.locator('.line button.nm', has_text='Internet').click()
    g.locator('.sheet select').last.select_option('long'); g.locator('.sheet .btn.primary').click()
    until(lambda: any(i.get('rule') == 'long' for x in server_state()['budget']['groups'] for i in x['items']), 'an item with its own category')
    g.get_by_role('button', name='Edit To Savings').click()
    g.locator('.sheet select').first.select_option('long'); shot('rule-group'); g.locator('.sheet .btn.primary').click()
    until(lambda: server_state()['budget']['groups'][2]['rule'] == 'long', 'an account changed with its gear')
    after = server_state()['budget']
    plain = lambda x: (x['salary'], x['payday'], [(a['name'], a.get('roundUp'), a.get('remainder'), [(i['name'], i['amount'], i['note']) for i in a['items']]) for a in x['groups']])
    norm = lambda x: [(n, bool(r), bool(m), i) for n, r, m, i in plain(x)[2]]
    check(norm(before) == norm(after) and before['salary'] == after['salary'], 'no name, amount or transfer changed')

    g.goto(APP + '?open=today'); g.wait_for_selector('.core-hit'); g.wait_for_timeout(800); g.locator('.core-hit').click()
    chips = g.locator('.flag-chip')
    check(chips.count() == 2 and [chips.nth(i).get_attribute('aria-label') for i in range(2)] == ['Greece', 'Netherlands'], 'two flags: Greece and the Netherlands')
    g.wait_for_timeout(500); shot('flags')
    g.get_by_role('button', name='all', exact=True).click(); g.locator('button.country', has_text='Portugal').click(); g.wait_for_timeout(500)
    check('Portugal' in g.locator('.loc-current').inner_text() and chips.count() == 2, 'any other country through "all", and the row stays two')
    check(not errs, f'no page errors {errs}')
    b.close()
finish()
