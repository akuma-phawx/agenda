"""Convert the Travel Log Google Sheet (exported as .xlsx) into a travel import file for the app.

Reads:
  logs        From | To | Where ("🇫🇷 FR | Paris") | Notes      (year rows like "2025" are skipped)
  dashboard   Continent | Country ("🇳🇱 Netherlands") | Times Visited (Home / Home 2 / number) | Cities Visited

The dashboard's "Times Visited" already includes the logged trips, so each country's base visits =
that number minus its logged trips that have started (never below 0). New trips added in the app count on top.
Countries on the dashboard without a count go on the bucket list.

Writes a partial file with only `travel`: importing it replaces the travel data and keeps everything else.

Usage: python3 scripts/travel_to_import.py "Travel Log.xlsx" travel-import.json [YYYY-MM-DD as of]
The output contains personal data: import it on the phone, don't commit it.
"""
import datetime
import json
import re
import sys
import uuid

import openpyxl

A = 0x1F1E6


def flag_code(text):
    """First flag in the text → flag-icons code ('fr', 'gb-eng'…), or None."""
    if '\U0001F3F4' in text:  # black flag + tag sequence (England / Scotland / Wales)
        tags = ''.join(chr(ord(c) - 0xE0000) for c in text if 0xE0061 <= ord(c) <= 0xE007A)
        return {'gbeng': 'gb-eng', 'gbsct': 'gb-sct', 'gbwls': 'gb-wls'}.get(tags)
    cps = [ord(c) for c in text if A <= ord(c) <= A + 25]
    if len(cps) >= 2:
        code = ''.join(chr(c - A + 97) for c in cps[:2])
        return 'gb-eng' if code == 'gb' else code  # the dashboard tracks England
    return None


def iso(v):
    if isinstance(v, (datetime.date, datetime.datetime)):
        return v.strftime('%Y-%m-%d')
    if isinstance(v, str):
        for fmt in ('%d %b %Y', '%d %B %Y'):
            try:
                return datetime.datetime.strptime(v.strip(), fmt).strftime('%Y-%m-%d')
            except ValueError:
                pass
    return None


def split_cities(s):
    """Comma-separated, but commas inside parentheses stay: 'New York (Manhattan, New Jersey)'."""
    out, depth, cur = [], 0, ''
    for ch in s or '':
        depth += ch == '('
        depth -= ch == ')'
        if ch == ',' and depth == 0:
            out.append(cur.strip())
            cur = ''
        else:
            cur += ch
    out.append(cur.strip())
    return [c for c in out if c]


def main(src, dst, as_of=None):
    as_of = as_of or datetime.date.today().isoformat()
    wb = openpyxl.load_workbook(src, data_only=True)

    trips = []
    for r in wb['logs'].iter_rows(min_row=2, values_only=True):
        a, b = iso(r[0]), iso(r[1])
        where = str(r[2] or '')
        if not a or not where:
            continue
        code = flag_code(where)
        if not code:
            print('skip (no flag):', r)
            continue
        cities = where.split('|', 1)[1].strip() if '|' in where else ''
        trips.append({'id': uuid.uuid4().hex[:10], 'from': a, 'to': b or a, 'country': code,
                      'cities': re.sub(r'\s+', ' ', cities), 'note': str(r[3] or '').strip()})

    countries, report = {}, []
    for r in wb['dashboard'].iter_rows(min_row=2, values_only=True):
        code = flag_code(str(r[1] or ''))
        if not code:
            continue
        times = str(r[2] or '').strip()
        cities = split_cities(str(r[3] or ''))
        info = {}
        if times.lower() == 'home':
            info['home'] = 1
        elif times.lower() == 'home 2':
            info['home'] = 2
        elif times.isdigit():
            logged = sum(1 for t in trips if t['country'] == code and t['from'] <= as_of)
            base = int(times) - logged
            if base < 0:
                report.append(f'{code}: dashboard says {times}, but {logged} logged trips → counting {logged}')
            if base > 0:
                info['baseVisits'] = base
        else:
            info['bucket'] = True
        if cities:
            info['baseCities'] = cities
        countries[code] = info

    out = {'app': 'agenda', 'version': 2, 'exportedAt': datetime.datetime.now().isoformat(timespec='seconds'),
           'travel': {'trips': trips, 'countries': countries}}
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f'{len(trips)} trips, {len(countries)} countries '
          f'({sum(1 for c in countries.values() if c.get("bucket"))} on the bucket list) -> {dst}')
    for line in report:
        print('note:', line)


if __name__ == '__main__':
    main(*sys.argv[1:4])
