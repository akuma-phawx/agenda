"""Generate a made-up dataset (for screenshots / trying the app). Usage: python3 scripts/demo_data.py demo-data.json"""
import json, sys, random, datetime as dt

random.seed(7)
T = dt.date.today()
D = lambda n: (T + dt.timedelta(days=n)).isoformat()
S = lambda text, status='pending': {'text': text, 'status': status}
F = lambda: {'text': '', 'status': 'free'}

GOALS = ['💻 side project', '📚 read 30 pages', '🎸 guitar practice', '🇪🇸 19:00 spanish lesson', '✍️ blog post draft']
WORK = ['💪 18:00 workout (push)', '💪 18:00 workout (pull)', '💪 07:30 workout (legs)', '🏃 07:00 5k run', '🧘 mobility']
PLANS = ['💻 wfh', '🏢 office', '☕ 10:30 coffee with Alex', '🛒 groceries', '🍝 20:00 dinner with Sam', '📞 call mum', '🧺 laundry',
         '🎬 21:15 cinema', '🦷 16:40 dentist', '🎲 19:30 board games', '🧹 clean flat', '📦 return parcel', '🍻 17:30 drinks with team']

days, kg = {}, 76.4
for n in range(-35, 29):
    d = T + dt.timedelta(days=n)
    past = n < 0
    def st():
        if not past:
            return 'pending'
        return 'done' if random.random() < 0.88 else 'missed'
    things = random.sample(GOALS + WORK + PLANS, random.choice([3, 4, 4, 5]))
    slots = [S(x, st()) for x in things] + [F() for _ in range(5 - len(things))]
    if n == 0:
        slots[0]['status'] = 'done'
    if past or n == 0:
        kg += random.uniform(-0.35, 0.25)
    days[d.isoformat()] = {'loc': '🇪🇸' if 10 <= n <= 14 else '🇳🇱', 'kg': round(kg, 2) if (past or n == 0) and random.random() < 0.8 else None,
                           'slots': slots}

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

bd = lambda name, n, group, year=None, note='': {'id': gid(), 'name': name, 'month': (T + dt.timedelta(days=n)).month, 'day': (T + dt.timedelta(days=n)).day, 'year': year, 'note': note, 'group': group}
birthdays = [bd('Maria', 3, 'family', 1996, 'sister'), bd('Sam', 19, 'friend', 1993), bd('Nikos', 44, 'friend'), bd('Dana', 120, 'colleague'), bd('Mum', 200, 'family')]
trip = lambda a, b, country, cities, note='': {'id': gid(), 'from': D(a), 'to': D(b), 'country': country, 'cities': cities, 'note': note}
travel = {'trips': [trip(10, 14, 'es', 'Valencia', 'with Sam'), trip(-130, -122, 'gr', 'Athens / Naxos', 'summer'), trip(-260, -256, 'it', 'Rome'), trip(-400, -388, 'jp', 'Osaka / Tokyo / Kyoto'), trip(95, 99, 'pt', 'Lisbon')],
          'countries': {'nl': {'home': 1}, 'gr': {'home': 2}, 'de': {'baseVisits': 3, 'baseCities': ['Berlin', 'Munich']}, 'fr': {'baseVisits': 2, 'baseCities': ['Paris']},
                        'id': {'bucket': True}, 'is': {'bucket': True}}}
profile = {'answers': {'me.name': 'Alex', 'me.home': 'Amsterdam, since 2023', 'nova.tone': ''}, 'facts': []}

# Habits: one answer a day (1 = kept it, 0 = slipped). Today is left open, and so is one day last week.
def habit(name, since, slips=(), unanswered=()):
    return {'id': gid(), 'name': name, 'since': D(since), 'log': {D(n): (0 if n in slips else 1) for n in range(since, 0) if n not in unanswered}}
habits = [habit('no alcohol', -33, slips=(-27, -13), unanswered=(-5,)), habit('read 20 minutes', -9, slips=(-4,))]
# One thing planned inside the lunch window, so the mark for that shows somewhere.
days[D(1)]['slots'][4] = S('📦 12:30 pick up parcel')

# 'settings' carries no meal windows on purpose: the app then shows its standard ones, as it does for data from before they existed.
out = {'app': 'agenda', 'version': 2, 'days': days, 'marks': marks, 'goals': goals, 'budget': budget,
       'transactions': [], 'house': house, 'settings': {'kgGoal': 74}, 'gifts': [], 'birthdays': birthdays, 'travel': travel, 'profile': profile,
       'habits': habits,
       'savings': {'rate': 0, 'targets': [{'id': gid(), 'amount': 60000, 'by': f'{T.year + 1}-12', 'note': ''}, {'id': gid(), 'amount': 90000, 'by': f'{T.year + 2}-12', 'note': ''}],
                   'lines': [{'id': gid(), 'name': 'part of my salary', 'kind': 'monthly', 'amount': 1200, 'from': '', 'until': '', 'note': ''},
                             {'id': gid(), 'name': 'freelance work', 'kind': 'monthly', 'amount': 600, 'from': f'{T.year + 1}-03', 'until': '', 'note': 'two days a month'},
                             {'id': gid(), 'name': 'holiday pay', 'kind': 'once', 'amount': 3200, 'from': f'{T.year + 1}-05', 'until': '', 'note': ''}],
                   'log': {D(-150): 21500, D(-118): 23900, D(-88): 27100, D(-57): 30400, D(-26): 34600, D(-1): 38000}}}
json.dump(out, open(sys.argv[1], 'w'), ensure_ascii=False, indent=1)
print('wrote', sys.argv[1])
