# Agenda

My Life Plan sheet, rebuilt as an offline PWA for my phone. Same dark style as the portfolio.

- **today**: today's and tomorrow's day cards, quick weigh-in with a kg goal line, goal-task and workout streaks, what's coming up (on call, day off, holiday, payday) and the next goals due. A reminder appears when no backup has been made in 14 days. ⚙ opens data/backup.
- **agenda**: week and month views. Each day has 📍 location, ⚖ kg, 1 goal task, 1 workout (or 🚶 active / 🥔 potato rest) and up to 4 plans, each with a status: ⏳ to do, ✅ done, ⭐ above & beyond, 🔥 one step ahead, ❌ missed, 🆓 free. Days off, on-call days and holidays are tags on the calendar. In month view, "tap sets" marks them quickly. Swipe left/right to change week or month. A day's goal task can count toward a life goal.
- **goals**: life goals by area or by date, with priority, status, time left and how many days you worked on each.
- **money**: *flow* is the monthly salary split (Wallet → Revolut / Savings / Payments). *log* is real income and outcome per month, compared with the plan.
- **house**: Amsterdam purchase calculator (transfer tax, starter exemption, running total).
- **data** (⚙ on today): export/import a JSON backup.

## Privacy

There is no server and no account. All data lives in the phone's IndexedDB. This repo and the deployed site contain **code only**. Personal data never goes into git (see `.gitignore`).

## Install on iPhone

1. Open the Pages URL in **Safari** → Share → **Add to Home Screen**.
2. Open the app from the home screen → **data** → **import file** → pick `life-plan-import.json`.
3. Export a backup now and then (data → export → Save to Files).

Installed home-screen apps keep their storage. Plain Safari tabs can be cleared after 7 days unused, so always use the installed icon.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173/agenda/
npm run build      # dist/
```

Node 22+. `BASE=/ npm run build` builds for a host that serves from the root.

## Re-import from the Google Sheet

Download the sheet as .xlsx, then:

```bash
pip install openpyxl
python3 scripts/xlsx_to_import.py "Life Plan.xlsx" life-plan-import.json
```

Importing **replaces** everything in the app.
