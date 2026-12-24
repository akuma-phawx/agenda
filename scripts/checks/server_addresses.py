"""With the app installed in a browser, its offline worker answers for any address it is asked to open and does not
know, by showing the app. The addresses the sync server answers have to be left alone: the API, the Claude
connector's sign-in page, and the sign-in discovery under /.well-known.

It exists because of a real mistake: /.well-known was not on the worker's list, so a browser that had used the app
showed the app where the connector's discovery JSON should be. A hard reload, which skips the worker, showed the JSON.

Needs: the demo world, and this version's production build served with the server's addresses forwarded:
  BASE=/ npx vite build --outDir /tmp/new-dist --emptyOutDir
  BASE=/ npx vite preview --outDir /tmp/new-dist --port 5175 --host 127.0.0.1
  python3 scripts/checks/server_addresses.py
"""
import json
from playwright.sync_api import sync_playwright
from common import BUILD, check, finish, launch, until

with sync_playwright() as p:
    b = launch(p)
    # no service_workers='block' here: the offline worker is what this is about
    page = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, locale='en-GB', reduced_motion='reduce').new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))

    def open_(path):
        r = page.goto(BUILD.rstrip('/') + path, wait_until='domcontentloaded')
        body = r.text()
        try:
            data = json.loads(body)
        except ValueError:
            data = None
        return r.from_service_worker, 'id="root"' in body, data if isinstance(data, dict) else {}

    print('1. the app is installed: its offline worker is in charge')
    page.goto(BUILD, wait_until='domcontentloaded')
    page.wait_for_selector('.nav', timeout=20000)
    until(lambda: page.evaluate('navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller)'), 'the offline worker to take charge of the page')
    worker, app, _ = open_('/an-address-nobody-knows')
    check(worker and app, 'an address nobody knows is answered by the worker, with the app')

    print('2. what the server answers is left to the server')
    worker, app, data = open_('/.well-known/oauth-authorization-server')
    check(not worker and not app and str(data.get('token_endpoint', '')).endswith('/api/oauth/token'), f'where Claude signs in (/.well-known/oauth-authorization-server): the server\'s JSON {"" if data else "— got the app instead" if app else "— got something else"}')
    worker, app, data = open_('/.well-known/oauth-protected-resource/api/mcp')
    check(not worker and not app and str(data.get('resource', '')).endswith('/api/mcp'), f'which sign-in protects the connector (/.well-known/oauth-protected-resource/api/mcp): the server\'s JSON {"" if data else "— got the app instead" if app else "— got something else"}')
    worker, app, data = open_('/api/oauth/authorize')
    check(not worker and not app, 'the connector\'s sign-in page (/api/oauth/authorize): the server answers, not the app')
    worker, app, data = open_('/api/health')
    check(not worker and not app and data.get('ok') is True, 'the API (/api/health): the server answers')

    print('3. and the app still opens')
    page.goto(BUILD, wait_until='domcontentloaded')
    page.wait_for_selector('.nav', timeout=20000)
    check(True, 'the app opens from the worker\'s copy')
    check(not errs, f'no errors in the page {errs[:2] if errs else ""}')
    b.close()
finish()
