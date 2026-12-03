"""Convert the Life Plan Google Sheet (exported as .xlsx) into an agenda import file for the app.

Reads:
  agenda_26_27   Day | 📍 | KGs | Plan A | ✓ | Plan B | ✓ | … | Plan E | ✓
  config         daysoff | oncall | holidays   (one date per row)

Writes a *partial* file with only `days` and `marks`: importing it replaces the agenda and the
day off / on call / holiday tags, and leaves goals, gifts, birthdays, money and house as they are.
Only dates from START on are kept (the app ignores anything earlier).

Usage: python3 scripts/xlsx_to_import.py LifePlan.xlsx agenda-import.json
The output contains personal data: import it on the phone, don't commit it.
"""
import datetime
import json
import sys

import openpyxl

START = '2026-12-01'
SLOTS = 5
# Sheet ✓ column → app status. Anything that means "done" in the old sheet counts as done.
STATUS = {'⏳': 'pending', '✅': 'done', '⭐': 'done', '🔥': 'done', '❌': 'missed', '🆓': 'free'}


def iso(v):
    return v.strftime('%Y-%m-%d') if isinstance(v, (datetime.date, datetime.datetime)) else None


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def slot(text, mark):
    text = ' '.join(str(text or '').split())  # trim + collapse double spaces
    if not text or text.lower() == 'free':
        return {'text': '', 'status': 'free'}
    status = STATUS.get(str(mark or '').strip(), 'pending')
    return {'text': text, 'status': 'pending' if status == 'free' else status}


def main(src, dst):
    wb = openpyxl.load_workbook(src, data_only=True)

    ws = wb['agenda_26_27']
    header = [str(h or '').strip() for h in next(ws.iter_rows(max_row=1, values_only=True))]
    plan_cols = [i for i, h in enumerate(header) if h.lower().startswith('plan')][:SLOTS]
    if len(plan_cols) != SLOTS:
        sys.exit(f'Expected {SLOTS} "Plan" columns in agenda_26_27, found {len(plan_cols)}: {header}')

    days = {}
    for r in ws.iter_rows(min_row=2, values_only=True):
        d = iso(r[0])
        if not d or d < START:
            continue
        days[d] = {
            'loc': (r[1] or '').strip() if isinstance(r[1], str) else '',
            'kg': num(r[2]),
            'slots': [slot(r[i], r[i + 1] if i + 1 < len(r) else None) for i in plan_cols],
        }

    marks = {'off': [], 'oncall': [], 'holiday': []}
    if 'config' in wb.sheetnames:
        for r in wb['config'].iter_rows(min_row=2, values_only=True):
            for key, v in zip(('off', 'oncall', 'holiday'), r[:3]):
                d = iso(v)
                if d and d >= START:
                    marks[key].append(d)
        for k in marks:
            marks[k] = sorted(set(marks[k]))

    out = {'app': 'agenda', 'version': 2, 'exportedAt': datetime.datetime.now().isoformat(timespec='seconds'),
           'days': days, 'marks': marks}
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    items = sum(1 for d in days.values() for s in d['slots'] if s['text'])
    print(f'{len(days)} days ({min(days)} → {max(days)}), {items} items, '
          f'marks: {", ".join(f"{k} {len(v)}" for k, v in marks.items())} -> {dst}')


if __name__ == '__main__':
    main(*sys.argv[1:3])
