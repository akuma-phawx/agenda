"""Convert the Life Plan Google Sheet (exported as .xlsx) into an import file for the app.

Usage: python3 scripts/xlsx_to_import.py LifePlan.xlsx life-plan-import.json
The output contains personal data: import it on the phone, don't commit it.
"""
import json, sys, datetime, uuid
import openpyxl

STATUS = {'🆓': 'free', '⏳': 'pending', '✅': 'done', '⭐': 'star', '🔥': 'fire',
          '🚶': 'active', '🥔': 'potato', '❌': 'missed'}

def iso(d):
    return d.strftime('%Y-%m-%d') if isinstance(d, (datetime.date, datetime.datetime)) else None

def slot(text, mark):
    text = (text or '').strip()
    st = STATUS.get((mark or '').strip(), 'pending' if text and text != 'free' else 'free')
    if text == 'free':
        text = ''
    return {'text': text, 'status': st}

def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None

def uid():
    return uuid.uuid4().hex[:10]

def main(src, dst):
    wb = openpyxl.load_workbook(src, data_only=True)

    days = {}
    for r in wb['agenda_26_27'].iter_rows(min_row=2, values_only=True):
        d = iso(r[0])
        if not d:
            continue
        days[d] = {
            'loc': (r[1] or '').strip(),
            'kg': num(r[2]),
            'goal': slot(r[3], r[4]),
            'workout': slot(r[5], r[6]),
            'plans': [slot(r[7], r[8]), slot(r[9], r[10]), slot(r[11], r[12]), slot(r[13], r[14])],
        }

    cfg = wb['config']
    marks = {'off': [], 'oncall': [], 'holiday': []}
    for r in cfg.iter_rows(min_row=2, values_only=True):
        for key, v in zip(('off', 'oncall', 'holiday'), r[:3]):
            if iso(v):
                marks[key].append(iso(v))

    goals = []
    for r in wb['life_plan_26_27'].iter_rows(min_row=2, values_only=True):
        if not r[1]:
            continue
        status = {'⏳ In Progress': 'progress', '✅ Completed': 'done', '📋 Preparing': 'preparing'}.get(r[4], 'preparing')
        target = ''
        if isinstance(r[2], (datetime.date, datetime.datetime)):
            target = r[2].strftime('%Y-%m')
        elif r[2]:
            try:
                target = datetime.datetime.strptime(str(r[2]).strip(), '%B %Y').strftime('%Y-%m')
            except ValueError:
                target = str(r[2])
        goals.append({'id': uid(), 'category': r[0] or '', 'title': r[1], 'target': target,
                      'priority': (r[3] or 'Medium').lower(), 'status': status, 'notes': r[5] or ''})

    # budget_overview: salary + groups of items
    bo = list(wb['budget_overview'].iter_rows(values_only=True))
    salary = num(bo[1][1]) or 0
    groups, cur = [], None
    for r in bo[3:]:
        a, b, c = r[:3]
        if not a:
            continue
        if a.startswith('Monthly transfers'):
            break
        if a[:1].isdigit() and ' · ' in a:
            cur = {'id': uid(), 'name': a.split(' · ', 1)[1], 'roundUp': a.split(' · ', 1)[1] == 'To ABN Payments', 'items': []}
            groups.append(cur)
        elif a.startswith('Subtotal') or cur is None:
            continue
        else:
            cur['items'].append({'id': uid(), 'name': a, 'amount': num(b) or 0, 'note': c or ''})
    for g in groups:
        if g['name'].startswith('To Revolut'):
            g['remainder'] = True  # gets whatever is left for spending

    ht = list(wb['house_tracker'].iter_rows(values_only=True))
    house = {
        'price': num(ht[1][1]), 'mortgage': num(ht[2][1]), 'deedYear': int(num(ht[3][1]) or 2027),
        'starter': ht[4][1] == 'Yes', 'ownerOccupied': ht[5][1] == 'Yes', 'myMoney': num(ht[8][1]) or 0,
        'items': [],
    }
    computed = {'Down payment': 'down', 'Deposit (waarborgsom)': 'deposit', 'Transfer tax': 'tax', 'Buffer (5%)': 'buffer'}
    for r in ht[10:]:
        if not r[0]:
            continue
        item = {'id': uid(), 'name': r[0], 'note': r[3] or ''}
        if r[0] in computed:
            item['calc'] = computed[r[0]]
        else:
            item['amount'] = num(r[1]) or 0
        house['items'].append(item)

    out = {'app': 'agenda', 'version': 1, 'exportedAt': datetime.datetime.now().isoformat(timespec='seconds'),
           'days': days, 'marks': marks, 'goals': goals,
           'budget': {'salary': salary, 'payday': 25, 'groups': groups},
           'transactions': [], 'house': house, 'settings': {'kgGoal': None}}
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f'{len(days)} days, {sum(map(len, marks.values()))} marks, {len(goals)} goals, '
          f'{sum(len(g["items"]) for g in groups)} budget items, {len(house["items"])} house items -> {dst}')

if __name__ == '__main__':
    main(*sys.argv[1:3])
