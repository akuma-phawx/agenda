"""Generate a made-up dataset (for screenshots / trying the app). Usage: python3 scripts/demo_data.py demo-data.json"""
import json, sys, random, datetime as dt

random.seed(7)
T = dt.date.today()
D = lambda n: (T + dt.timedelta(days=n)).isoformat()
S = lambda text, status='pending': {'text': text, 'status': status}
F = lambda: {'text': '', 'status': 'free'}

GOALS = ['💻 side project', '📚 read 30 pages', '🎸 guitar practice', '🇪🇸 spanish lesson', '✍️ blog post draft']
WORK = ['💪 workout (push)', '💪 workout (pull)', '💪 workout (legs)', '🏃 5k run', '🧘 mobility']
PLANS = ['💻 wfh', '💻 office', '☕ coffee with Alex', '🛒 groceries', '🍝 dinner with Sam', '📞 call mum', '🧺 laundry',
         '🎬 cinema', '🦷 18:00 dentist', '🎲 board games', '🧹 clean flat', '📦 return parcel', '🍻 drinks with team']

days, kg = {}, 76.4
for n in range(-35, 29):
    d = T + dt.timedelta(days=n)
    past = n < 0
    def st(p_done=0.85):
        if not past:
            return 'pending'
        r = random.random()
        return 'star' if r < 0.12 else 'fire' if r < 0.2 else 'done' if r < p_done else 'missed'
    goal = S(random.choice(GOALS), st()) if random.random() < 0.8 else F()
    wr = random.random()
    workout = (S('🆓 active rest day', 'active') if wr < 0.2 else S('🆓 potato rest day', 'potato') if wr < 0.27
               else S(random.choice(WORK), st(0.9)))
    k = random.choice([2, 3, 3, 4])
    plans = [S(x, st(0.95)) for x in random.sample(PLANS, k)] + [F() for _ in range(4 - k)]
    if n == 0:
        plans[0]['status'] = 'done'
    if past or n == 0:
        kg += random.uniform(-0.35, 0.25)
    days[d.isoformat()] = {'loc': '🇪🇸' if 10 <= n <= 14 else '🇳🇱', 'kg': round(kg, 2) if (past or n == 0) and random.random() < 0.8 else None,
                           'goal': goal, 'workout': workout, 'plans': plans}

marks = {'oncall': [D(n) for n in (-20, -19, 3, 4, 17)], 'off': [D(n) for n in (10, 11, 12, 13, 14, -8)], 'holiday': [D(n) for n in (-30, 24)]}

gid = lambda: ''.join(random.choice('abcdef0123456789') for _ in range(10))
m = lambda months: (T.replace(day=1) + dt.timedelta(days=31 * months)).strftime('%Y-%m')
goals = [
    {'id': gid(), 'category': '💼 Career', 'title': '📈 Get promoted', 'target': m(9), 'priority': 'high', 'status': 'progress', 'notes': 'Impact doc + mentor sessions'},
    {'id': gid(), 'category': '💼 Career', 'title': '🎤 Give a conference talk', 'target': m(5), 'priority': 'medium', 'status': 'preparing', 'notes': 'Submit CFP'},
    {'id': gid(), 'category': '💪 Fitness', 'title': '🏃 Run a half marathon', 'target': m(4), 'priority': 'medium', 'status': 'progress', 'notes': '12-week plan'},
    {'id': gid(), 'category': '💪 Fitness', 'title': '⚖️ Reach 74 kg', 'target': m(2), 'priority': 'low', 'status': 'progress', 'notes': ''},
    {'id': gid(), 'category': '🏡 Home', 'title': '🏠 Buy first apartment', 'target': m(12), 'priority': 'high', 'status': 'preparing', 'notes': 'Mortgage advice, viewings'},
    {'id': gid(), 'category': '🎯 Personal', 'title': '🇪🇸 Spanish B1', 'target': m(7), 'priority': 'low', 'status': 'progress', 'notes': 'Weekly lessons'},
    {'id': gid(), 'category': '🎯 Personal', 'title': '🎸 Learn 10 songs', 'target': m(-1), 'priority': 'low', 'status': 'done', 'notes': ''},
]
for day in list(days.values())[::3]:
    if day['goal']['text'] == '💻 side project':
        day['goal']['goalId'] = goals[0]['id']

it = lambda name, amount, note='': {'id': gid(), 'name': name, 'amount': amount, 'note': note}
budget = {'salary': 4200, 'payday': 25, 'groups': [
    {'id': gid(), 'name': 'Stays in Wallet', 'items': [it('🏦 Bank fee', 4)]},
    {'id': gid(), 'name': 'To Spending — fixed costs', 'remainder': True, 'items': [it('☁️ Cloud hosting', 20, 'side project')]},
    {'id': gid(), 'name': 'To Savings', 'items': [it('🏦 Monthly savings', 700)]},
    {'id': gid(), 'name': 'To Bills', 'roundUp': True, 'items': [it('🏠 Rent', 1650), it('⚡ Energy', 110), it('🌐 Internet', 45), it('📱 Phone', 25), it('🩺 Health insurance', 150), it('🎧 Spotify', 11.99)]},
]}
pd = T.replace(day=25) if T.day >= 25 else (T.replace(day=1) - dt.timedelta(days=1)).replace(day=25)
tx = [{'id': gid(), 'date': pd.isoformat(), 'kind': 'in', 'amount': 4200, 'category': '💼 Salary', 'note': 'auto'}]
for cat, amt in [('🛒 Groceries', 64.3), ('🍽️ Eating out', 38.5), ('🛍️ Shopping', 89), ('🛒 Groceries', 41.2), ('✈️ Travel', 180), ('🎁 Gifts', 35)]:
    tx.append({'id': gid(), 'date': D(-random.randint(0, 5)), 'kind': 'out', 'amount': amt, 'category': cat, 'note': ''})
for g in budget['groups']:
    for i in g['items']:
        tx.append({'id': gid(), 'date': pd.isoformat(), 'kind': 'out', 'amount': i['amount'], 'category': i['name'], 'note': 'auto'})

house = {'price': 450000, 'mortgage': 400000, 'deedYear': T.year + 1, 'starter': True, 'ownerOccupied': True, 'myMoney': 38000, 'items': [
    {'id': gid(), 'name': 'Down payment', 'note': '', 'calc': 'down'},
    {'id': gid(), 'name': 'Mortgage advisor', 'note': 'Fixed fee', 'amount': 2500},
    {'id': gid(), 'name': 'Buying agent', 'note': 'Incl. VAT', 'amount': 3000},
    {'id': gid(), 'name': 'Structural inspection', 'note': '', 'amount': 600},
    {'id': gid(), 'name': 'Deposit (waarborgsom)', 'note': '', 'calc': 'deposit'},
    {'id': gid(), 'name': 'Transfer tax', 'note': '', 'calc': 'tax'},
    {'id': gid(), 'name': 'Notary + Kadaster', 'note': '', 'amount': 1800},
    {'id': gid(), 'name': 'Moving costs', 'note': '', 'amount': 2000},
    {'id': gid(), 'name': 'Buffer (5%)', 'note': '', 'calc': 'buffer'},
]}

out = {'app': 'agenda', 'version': 1, 'days': days, 'marks': marks, 'goals': goals, 'budget': budget,
       'transactions': tx, 'house': house, 'settings': {'kgGoal': 74}}
json.dump(out, open(sys.argv[1], 'w'), ensure_ascii=False, indent=1)
print('wrote', sys.argv[1])
