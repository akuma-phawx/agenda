# Agenda + Nova

My personal life planner, now with **Nova**, a voice assistant that knows my life and can plan with me (see [Nova](#nova)). The planner itself is rebuilt from my **Life Plan** Google Sheet as an offline-first phone app (PWA). Each day is simply **5 things to do**, each ✅ done or ❌ missed, plus weight, location and day type. Around it: life goals, Christmas gifts, birthdays, money flow, a house-buying calculator and a travel tracker.

It has a cosmic look: deep-space `#07041a` background with a twinkling starfield and drifting nebula, violet `#b58cff` and orange `#ff9447` accents on frosted-glass cards, Space Grotesk and JetBrains Mono. Prefer it quieter? **⚙ → look → astral mono** gives the same starry look in black, white and greys (per device).

![Overview: today, week, month, goals, money, house](docs/screenshots/overview.png)

It's built mobile-first and also works as a **desktop web app**: from 900 px wide it switches to a sidebar layout with a 7-column week, a month grid that lists each day's items, a 4 × 3 year view, multi-column pages and centred dialogs. Below 900 px it's the exact phone layout.

<sub>Screenshots use made-up demo data (`scripts/demo_data.py`).</sub>

---

## Contents

- [Nova](#nova)
- [Features](#features)
- [How a day works](#how-a-day-works)
- [Your data](#your-data)
- [Install on iPhone](#install-on-iphone)
- [Google Drive backup](#google-drive-backup)
- [DigitalOcean app + database (sync)](#digitalocean-app--database-sync)
- [Claude connector](#claude-connector)
- [Deploying](#deploying)
- [Development](#development)
- [Importing from the Google Sheet](#importing-from-the-google-sheet)
- [Troubleshooting](#troubleshooting)

---

## Nova

Nova is the assistant built into the app: a spinning galaxy orb on every screen. Tap it to talk or type.

<img src="docs/screenshots/nova-approve.png" width="300" alt="Nova proposing two changes to approve"> <img src="docs/screenshots/get-started.png" width="300" alt="Get started: teach Nova about you">

- **Knows your life.** Every question goes with your agenda (last 7 days and the next two weeks), open goals, upcoming birthdays, money flow, the house plan, trips, gifts and routines, plus your **profile** from Get started.
- **Get started** (✦ on Today, or *get started* in the sidebar): 87 questions in 14 areas (about me, family, friends, work, money, home, health, hobbies, food, travel, routines, goals, values, and how Nova should help). Type the answers, or tap **let Nova interview me** and it asks them one by one, out loud.
- **Can change anything, only after you approve.** Nova can add, move, tick off and remove day items, mark days off / on call / holiday, set weight and location, and add, change or delete goals, birthdays, gifts, money owed, transactions, trips, repeating items, monthly transfers, the house plan and your profile. Each change appears as a card you approve or skip (with checkboxes when there are several). Approved changes save, sync and can be undone like any other.
- **Voice:** push to talk with the mic button (Safari and Chrome speech recognition). Nova answers out loud with a premium voice if the server has an ElevenLabs or OpenAI key, otherwise with the device's own voice. The speaker button mutes it.
- **Private by design:** your data stays offline-first on your devices and your server. Nova runs through your own sync server, which holds the API keys; the app sends Claude only what each answer needs.

### Turning Nova on

Nova needs server sync to be connected (see below), plus a Claude API key on the server:

1. Create a key at [console.anthropic.com](https://console.anthropic.com) → API keys.
2. DigitalOcean → your app → **Settings → api → Environment Variables**: add `ANTHROPIC_API_KEY` (tick **Encrypt**). Save, and the app redeploys.
3. Optional, a premium voice: add `ELEVENLABS_API_KEY` (and `ELEVENLABS_VOICE_ID` to pick a voice; the default is a British male voice), **or** `OPENAI_API_KEY` (voice `OPENAI_TTS_VOICE`, default `fable`).
4. Optional: `NOVA_MODEL` (default `claude-opus-5-5`); `NOVA_WEB_SEARCH=off` turns web search off; `NOVA_CITY`, `NOVA_COUNTRY`, `NOVA_TZ` set where local searches are for (default Amsterdam, NL).

**Prompt caching:** Nova's instructions come in three blocks (rules, your profile, then the clock and agenda data), and the conversation so far is marked for caching too. Follow-up questions re-use everything that didn't change, at about a tenth of the price and a bit faster. The server log shows `nova: … fresh · … from cache` for each request.

The server only passes requests on (`server/nova.mjs`): it fixes the model, caps the answer length and allows at most 120 requests per 10 minutes, so a leaked sync key can't run up a big bill. All the logic (context, tools, approvals) is in `src/nova/`.

| file | what it does |
| --- | --- |
| `src/nova/tools.ts` | the context Nova sees, and its read and write tools (writes return proposals to approve) |
| `src/nova/brain.ts` | the conversation: streaming from Claude, the tool loop, approval cards |
| `src/nova/voice.ts` | listening (speech recognition) and speaking (server voice or device voice) |
| `src/nova/Nova.tsx`, `Galaxy.tsx`, `Cosmos.tsx` | the orb, the panel, the galaxy and the starry background |
| `src/profile.ts`, `src/views/GetStarted.tsx` | Get started: the questions, progress, and the profile text Nova reads |

### Nova everywhere: what's new

- **Voice mode, like a call:** tap the mic once and talk. Nova answers out loud when you pause, then listens again. Changes waiting for approval can be answered with "yes" or "no". Tap the mic while Nova speaks to interrupt. Tap it again, say "stop", or stay quiet to end. On iPhone, Safari may want a tap now and then to keep listening.
- **Answers as cards:** Nova can show a **week strip** (7 days as rings), a **money** card and a **goals** card right in the conversation.
- **Nova noticed…** On Today, up to three hints worked out on the device: something you keep planning (make it a routine?), something that slipped twice this week, a birthday without a gift, a goal due soon but not started, an empty tomorrow in the evening. Tap one to talk it through, × to hide it for today.
- **⌘K command bar** (or Ctrl+K, or `/`): type "gym tomorrow 18:00" to add it, ask Nova anything, or jump to a tab.
- **The galaxy lives with your day:** it grows brighter as you tick things off, gets a gold edge when the day is complete, turns warmer in the evening and calmer at night.
- **Smoother:** tabs slide into each other (View Transitions), rows spring back, ticks pop. **A long swipe left moves an item to tomorrow** (a short swipe left still marks it missed).

### Home-screen widget and Siri

Your server has two small endpoints for your phone, protected by the sync key:

- `GET /api/widget`: today at a glance (progress, what's next, the first lines of Nova's briefing).
- `POST /api/nova/ask` `{ "text": "…" }` → `{ "answer": "…" }`: a quick spoken answer. It's read-only: changes still happen in the app, where you approve them.

**Widget:** install the free [Scriptable](https://scriptable.app) app, paste [`docs/widget/nova-widget.js`](docs/widget/nova-widget.js) into a new script, fill in your app's address and sync key, then add a Scriptable widget to your home screen and pick the script. It works in small, medium and large, and has a `MONO` switch for the black/white look.

**"Hey Siri, Nova":** in the Shortcuts app, make a new shortcut called **Nova** with these actions:
1. **Dictate Text** (or *Ask for Input*).
2. **Get Contents of URL**: `https://YOUR-APP.ondigitalocean.app/api/nova/ask`, method **POST**, header `Authorization: Bearer YOUR-SYNC-KEY`, request body **JSON** with `text` = *Dictated Text*.
3. **Get Dictionary Value** `answer` from *Contents of URL*.
4. **Speak Text** *Dictionary Value*.

Then say "Hey Siri, Nova" and ask "what's on today?" or "when is Maria's birthday?".

The profile is part of the app data (`profile` in the backup file), so it syncs, backs up and restores like everything else.

---

## Features

| Tab | What it does |
| --- | --- |
| **◉ today** | **⏰ Next up** (next timed item with a countdown), items left over from the past week, today's and tomorrow's day cards. In the last days of a month and the first days of the next, a card opens that month's review. Quick weigh-in with a goal line on a weight chart (no weigh-in today? **skip today** marks it as skipped, so it's a choice rather than a gap) (**30 days** by default, or **this month**; the choice is remembered and also applies to the month view). Perfect-day streak. **Coming up**: next on call, day off, holiday and payday with a countdown. The three goals due next. A backup reminder when needed. ⚙ opens **data**. |
| **▦ agenda** | **Week** view (cards per day), **month** view (calendar grid) and **year** heatmap. Swipe left/right or use prev / this / next. Tap a day to edit it. In month view, **tap sets** marks days off, on-call days or holidays with one tap each. **🔍 Search** finds any item across the year. **📊 Month review** sums up a month. |
| **◎ goals** | Life goals grouped **by area** or **by date**, with priority, status (📋 preparing → ⏳ in progress → ✅ completed, tap to advance), and time left. Switch at the top to **🎄** the Christmas gift list or **🎂** birthdays. |
| **€ money** | Monthly salary split into transfers (Wallet / Spending / Savings / Bills). Bills round up to the next €100 and Spending gets whatever is left. Next payday countdown. When no group takes "the rest", a **left for spending** line shows salary minus the transfers. The ⚙ on each group renames it, sets *round up*, or **moves all its items into another group and removes it** (e.g. Revolut's fixed costs into ABN Payments); an item's **paid from** moves just that one. Add a group with **+ account / group**. |
| **🗺 plans** | The bigger plans in one tab, with a **✈️ travel / 🏠 house** switch at the top. |
| ↳ **travel** | **trips**: trip log by year with the current / next trip and a countdown. **countries**: per continent with visits, cities and home countries, plus a 🪣 bucket list. **map**: world map coloured by home / visited / planned / bucket list, with totals and trips and days away per year. |
| ↳ **house** | Dutch house-purchase calculator: down payment, deposit fee, transfer tax (starter exemption, 2% / 8%), 5% buffer, and a running total compared with the cash you have. |
| **⚙ data** | Export / import a JSON backup, server sync and notifications. Under **advanced**: the sync server, history and disconnect, the calendar link, the daily email, Google Drive backup, device status, erase. |

**Also:**
- **Day ring:** at the top of Today, the app icon's ring fills up as you tick things off, turns gold with a 👑 when the day is complete, and is tinted by morning / afternoon / evening / night.
- **Celebrations:** ticking something done gives a small burst; finishing the day makes the card glow gold.
- **Routines** (agenda → week → routines):
  - **Repeating items** fill free slots on chosen weekdays, up to 4 weeks ahead.
  - Any item can be made to repeat from the day editor.
- **Reviews:**
  - A **weekly review** on Sunday and Monday, which can move unfinished items to next week.
  - The **month review** has a **play wrapped** story mode.
  - The year view can **share the year as a poster** image.
- **Goals** can track a word from the agenda ("workout" 12× a month).
- **Achievements:** 13 badges earned from your own data.
- **Trips:** upcoming trip cards are tinted with the flag's colours.
- **Quick add** lives in the **⌘K command bar** now (the box on Today is gone: just tell Nova). Type it like you'd say it, e.g. "dinner with Nikos friday 20:00".
  - It shows the day, time and emoji before adding, and puts **🍽️ 20:00 dinner with Nikos** in the first free slot.
  - **Emoji** are learned from your own items ("workout" → 💪, "wfh" → 💻), with a built-in list for new words. You can tap another choice.
  - **Days it understands:** today, tomorrow, friday, next tuesday, 12 jan, 24/1, the 15th, in 3 days, next week.
  - **Times it understands:** 18:00, 18.00, 6pm, half past seven.
- **Stats** (Today → your stats, or the year view):
  - done % by weekday, by time of day and by month
  - what you do most and what you skip most
  - weight trend per week, and when you'd reach your goal at that pace
  - this year's trips, countries and days away

<table>
<tr>
<td><img src="docs/screenshots/today.png" width="240" alt="Today"></td>
<td><img src="docs/screenshots/week-past.png" width="240" alt="Week"></td>
<td><img src="docs/screenshots/day-editor.png" width="240" alt="Day editor"></td>
</tr>
<tr>
<td><img src="docs/screenshots/month.png" width="240" alt="Month"></td>
<td><img src="docs/screenshots/money-flow.png" width="240" alt="Money flow"></td>
<td><img src="docs/screenshots/data.png" width="240" alt="Data and backup"></td>
</tr>
</table>

## How a day works

Each day has:

- **📍 location**: a country (pick from recent flags or **🌍 all**, searchable) or a free-text place. Flags are SVGs from [flag-icons](https://github.com/lipis/flag-icons), so they look the same on every device; each one downloads the first time it's shown and then works offline. "Same until…" fills a whole trip at once.
- **⚖ kg**: optional weigh-in.
- **5 slots**: up to five things to do, in any order. Times inside the text (`19:30 haircut`) are picked up automatically.
- **Weight**: kg for the day, or **skip** when you didn't weigh in. A skipped day shows ⊘ skipped on the week card, and is counted in the week stats and on the stats page (days weighed / skipped in the last 30 days). Typing a weight replaces the skip. A skip isn't a weigh-in, so it still breaks the 7-days-in-a-row badge.
- **Day type**: 🏖 day off, 🚨 on call, 🎉 public holiday.

Empty slots show as one dashed **N free · tap to add** row, so you can see how much room the day has left.

In the day editor:

- **Shortcuts** on an empty slot: 💻 wfh, 🏢 office, 💪 workout.
- **move** sends an item to **tomorrow** or any date you pick, into the first free slot there. If that day is full (5 things), it says so and nothing moves.
- **clear** empties the slot.

### Times, next up and unfinished items

- **Times:** write a time anywhere in an item (`19:30 manos haircut`, `✈️ 10:35 amsterdam -> dubai`) and it shows as a small time tag. Timed plans sort by time after all-day ones (wfh, office…). On today's card, a time that has passed while the item is still ⏳ turns amber.
- **⏰ Next up** on Today shows the next timed ⏳ item with a countdown ("in 2h 25m"). After the last one today, it shows tomorrow's first. Tap it to open the day.
- **⏳ Move N unfinished → tomorrow** under today's card (highlighted after 18:00), and **→ next day** in the day editor, move every ⏳ item in one go. They go into free slots; anything that doesn't fit stays put and the app tells you.
- **Left over from the past week:** if any of the last 7 days still has ⏳ items, Today lists them with **→ move to today** or **❌ mark missed**.

All of these can be undone.

### Christmas gifts

**goals → 🎄** is a simple list of who you're buying for this Christmas. Each person has their gifts, each with a note of what it is and a ✓ when it's bought. The header counts down to the 25th and shows how many you've bought; **to buy** hides what's done.

To create the list, paste one line per gift:

```
Anna 1                    → main gift
Anna 2                    → fun gift
Anna & Nick common gift   → common gift
Nick                      → one gift
```

Add more with **+ gift**. Tap a gift to edit it, change its type or delete it.

### Birthdays

**goals → 🎂** is a list of birthdays (name, day, month, 🏠 family / 🫂 friend / 💼 colleague, optional birth year and a note), with filter chips per group. They repeat every year and are **reminders only: they never take one of your 5 slots.**

- The day shows a pink **🎂 Name · 32** tag, and month view shows a small 🎂.
- **Today** shows a 🎂 card for any birthday in the next 7 days ("Alex turns 32 · Fri · in 3 days"), and "coming up" always lists the next one.
- The list is sorted by the next birthday, with how many days are left.
- 29 February shows on the 28th in non-leap years.

### Year heatmap

**agenda → year** shows the whole year as 12 small month grids. Each day is coloured by how much of what you planned got done, from dim to full mint. A day where everything planned was missed shows red, and future days with plans show as outlines. Below it: % done, perfect days and the longest run of them, days tracked and things missed. Tap a day to open it, or a month name to jump to that month. Swipe to change year.

### Travel

**✈ travel** tracks where you've been and where you're going.

- **Trips:** from / to (inclusive), country, cities (`Osaka / Tokyo / Kyoto`) and a note.
  - Saving a trip can set that country's flag as 📍 on those days in the agenda (from 1 Dec 2026).
  - The current or next trip also shows in Today's **coming up** ("✈️ Brussels · in 9d" or "day 2/5").
- **Countries:**
  - Visits = **visits outside the log** (from the old sheet's dashboard) + **logged trips that have started**. Future trips show as "planned" and count once they begin.
  - Cities = the country's own list + cities from your trips.
  - **Home** countries (🏠 / 🏡) aren't counted as visits.
  - Any country you haven't visited can go on the **🪣 bucket list**; it leaves the list automatically after your first trip there.
- **Map:** tap a country to open it. England, Scotland and Wales colour the UK shape.

### Undo

Status taps, clear, move, deletes (goals, gifts, birthdays, budget and house items), ticking gifts and day-type marks all show an **undo** bar for 5 seconds. Typing doesn't, because you can just edit it back.

### Search

**🔍** on the agenda tab searches every day's items and location. It ignores case and accents and needs at least 2 characters. Results are split into **upcoming** and **past**, with how many past ones were done. Tap a result to open that day.

### Month review

**📊 month review** (month view, or the Today card at month end) shows for any month:

- completion % and items never marked
- things done and missed, perfect days and the longest run of them, and the best day
- weight chart, days off / on call / holidays, and where you were

← / → switch months. The current month shows "so far".

### Start date

The agenda starts on **1 December 2026** (`START` in `src/dates.ts`):
- Anything dated earlier (days, weights, locations, day tags) is removed when the app loads, and from imported files.
- You can't go back before it in the week, month, year, day editor or month review.
- The old version's saved data isn't affected.

### Statuses

Each item's colour bar shows its status:

| | Status | Meaning |
| --- | --- | --- |
| ⏳ | to do | planned, not done yet |
| ✅ | done | done |
| ❌ | missed | didn't happen (red, struck through) |

Tap the ring on a card to cycle ⏳ → ✅ → ❌ → ⏳. The day editor has the same three buttons.

**Swipe an item** on a day card (phone), or drag it sideways with the mouse:
- **right → done** (mint); right again on a done item → back to to do
- **left → missed** (red); left again on a missed item → back to to do

The coloured strip behind the item shows what will happen; let go before the icon fills and nothing changes. Every swipe can be undone.

**Press and hold an item** (about half a second) to pick it up, then drop it on another day. The day under your finger lights up; a full day (5 of 5) turns red and won't take it. Near the top or bottom of the screen the list scrolls by itself. Items with a time always sort by time, so dragging is mainly for moving things to another day; untimed items can also be reordered within a day.

A day where **everything you planned got done** gets a gold **crown** (Lucide icon):
- on the week card's score
- in place of the dots in month view
- as a gold square in the year heatmap

The **perfect-day streak** counts days in a row, going back from today, where everything you planned got done. Days with nothing planned don't break it, a day with anything left ⏳ or ❌ does, and today only counts once it's complete.

### Day types

![On call, day off and public holiday](docs/screenshots/day-types.png)

- **On call:** coral edge and a pulsing coral dot (it also pulses in the month grid).
- **Day off:** violet tint.
- **Holiday:** golden tint and border.

Each colour has one meaning: **mint** = done, **violet** = day off, **coral** = on call, **gold** = holiday, **deep red** = missed or delete. They were checked with a colour-blindness simulator, and pills always carry an icon and a word too.

### Pure black background

**⚙ data → look → Pure black background** switches the dark grey for true black, which looks deeper on iPhone OLED screens. It's saved per device, so your laptop can keep the normal look.

## Your data

- **Everything lives on the device**, in the browser's IndexedDB, and the app works fully offline.
- **Optional server sync:** connect it to your own server and Postgres database on DigitalOcean, and your phone and laptop share the same data. See [DigitalOcean app + database](#digitalocean-app--database-sync). Without it there is no server and no account.
- **The repo and the website contain only code.** `.gitignore` keeps imports, backups and spreadsheets out of git.
- Changes save automatically, and are written immediately when the app goes to the background.
- **Backups:**
  - **data → export backup** saves a dated `agenda-backup-YYYY-MM-DD.json` through the iPhone share sheet (Save to Files / AirDrop).
  - **Google Drive backup** (optional) does this automatically once a day. See below.
  - The **data** page shows what matters first: your data (export / import), server sync, notifications, calendar, email and look. Rarely used things (Google Drive backup, device status, the old agenda, erase) are folded under **more** at the bottom.
  - **import file** replaces **only the parts in the file**. A full backup replaces everything; an agenda-only file (from the sheet) replaces the agenda and day tags and keeps goals, gifts, birthdays, money and house. **restore from drive** restores a full backup.
- If there is no backup at all, Today shows a reminder every 14 days.

### File format

One JSON object (`src/types.ts` has the full types):

```jsonc
{
  "version": 2,
  "days":   { "2026-12-24": { "loc": "🇦🇪", "kg": 72.4,
                              "slots": [ { "text": "19:30 haircut", "status": "pending" }, … ×5 ] } },
                              // status: "free" (empty) | "pending" | "done" | "missed"
  "marks":  { "off": ["2026-12-24"], "oncall": ["2026-12-20"], "holiday": ["2026-12-25"] },
  "goals":  [ { "id", "category", "title", "target": "2027-06", "priority", "status", "notes" } ],
  "budget": { "salary", "payday", "groups": [ { "name", "items": [ { "name", "amount", "note" } ], "roundUp"?, "remainder"? } ] },
  "transactions": [ { "date", "kind": "in|out", "amount", "category", "note" } ],
  "house":  { "price", "mortgage", "deedYear", "starter", "ownerOccupied", "myMoney", "items": [ … ] },
  "settings": { "kgGoal": 71 },
  "gifts":     [ { "occasion": "Christmas 2026", "who", "kind": "main|fun|shared|gift", "note", "bought" } ],
  "birthdays": [ { "name", "month", "day", "year"?, "note", "group"?: "family|friend|colleague" } ],
  "profile":   { "answers": { "me.name": "…" }, "facts": [ { "id", "area", "text", "at" } ] }
}
```

### Version 2 (simplified agenda)

The first version had a goal task, a workout and plans A–D per day, with more statuses (⭐ 🔥 🚶 🥔). Version 2 is just 5 slots with ⏳ ✅ ❌.

- Version 2 saves under its **own storage key** (`agenda-state-v2`); the old data (`agenda-state-v1`) is never changed or deleted.
- On the first open, version 2 brings over **everything except the old agenda items**: goals, gifts, birthdays, money, house, settings, day tags, and each day's kg and location. The agenda starts fresh.
- **⚙ → ⬇ old agenda** downloads the old data at any time.
- **⚙ → 🗑 erase all data on this phone** wipes everything (current and old version) after you type `ERASE`. Exported backups and Drive files are not touched.
- Importing an old-version backup file works the same way: everything comes in except the old agenda items.

## Install on iPhone

1. Open **https://akuma-phawx.github.io/agenda/** in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Open **Agenda** from the home screen, tap **⚙ → import file**, and pick your `life-plan-import.json`.

Always open it from the home-screen icon. Installed web apps keep their storage, but data for a site only opened in a Safari tab can be cleared after about 7 days of not using it. The app works fully offline. Updates download in the background and apply the next time it opens.

## Google Drive backup

Optional, and mostly redundant once [server sync](#digitalocean-app--database-sync) is on (the server keeps an hourly history). It lives under **data → more**. Once a day, when you open the app, it uploads a copy to a **Agenda backups** folder in your Google Drive:

- one file per day; the **newest 30** are kept, and older ones go to Drive's trash, not deleted
- the phone stays the main copy: this is a backup, not two-way sync
- the app asks for **`drive.file`** access only, so it can see the files it created and nothing else in your Drive
- no server: the app signs in with Google's OAuth flow for browser apps. The sign-in lasts about **1 hour**, so when it expires Today shows **☁ back up** and one tap signs in again.

### One-time setup (about 10 minutes)

Google renames these menus from time to time; the steps stay the same.

1. Go to the [Google Cloud console](https://console.cloud.google.com/) and **create a project** (e.g. `agenda`).
2. **APIs & Services → Library →** enable **Google Drive API**.
3. **Google Auth Platform** (OAuth consent screen):
   - **Branding**: app name `Agenda`, your email.
   - **Audience**: *External*, leave it in **Testing**, and add your own Gmail under **Test users**.
   - **Data access**: add the scope `https://www.googleapis.com/auth/drive.file`.
4. **Clients → Create client →** type **Web application**:
   - **Authorised JavaScript origins:** `https://akuma-phawx.github.io`
   - **Authorised redirect URIs:** `https://akuma-phawx.github.io/agenda/` (the trailing slash matters)
   - For local testing, also add `http://localhost:5173` and `http://localhost:5173/agenda/`.
5. Copy the **Client ID** (`…apps.googleusercontent.com`). It isn't a secret. Then either:
   - **in the app:** ⚙ → *google oauth client id* → paste → **connect google drive**, or
   - **in the repo:** Settings → Secrets and variables → Actions → **Variables** → add `GOOGLE_CLIENT_ID`. The next deploy builds it in.
6. Sign in, allow Drive access, and the first backup runs straight away.

Leaving the app in *Testing* is fine for personal use: only listed test users can sign in, and it never needs Google's review.

**Restore:** ⚙ → **restore from drive** → pick a date. Useful on a new phone.
**Stop:** ⚙ → **disconnect**. Files already in Drive stay there.

## Desktop layout

Everything desktop-specific lives in `src/desktop.css`, inside `@media (min-width: 900px)`. The `useWide()` hook covers the two places where the order of blocks changes (Today's two columns).

On desktop:
- **Sidebar** in place of the bottom tab bar, with ⚙ data & backup at the bottom.
- **Today:** the agenda (next up, today, tomorrow) on the left; weigh-in, streak and coming up on the right.
- **Week:** 7 columns, Monday to Sunday. **Month:** each day lists its items, coloured by status, in time order, with 👑 for all-done days. **Year:** 4 × 3 months.
- **Goals, money, house and travel** use two columns, and the map has its stats alongside.
- **Dialogs** (day editor, trip, goal…) open as centred modals.

Phones and narrow windows get exactly the mobile layout. This was checked by comparing screenshots of every screen before and after.

## DigitalOcean app + database (sync)

Host the app on DigitalOcean **App Platform** with a small sync server and your **Managed PostgreSQL** database. Your phone and laptop then share one copy of the data. Each device still keeps its own copy, so the app works offline and syncs when it's back online.

```
 phone / laptop (the app, offline-first)
        │  HTTPS + sync key
        ▼
 https://agenda-xxxxx.ondigitalocean.app
   ├─ /       web  static site (the app)                    free
   └─ /api    api  Node server (server/server.mjs)          $5/month (512 MB)
                │  TLS, verified with the cluster's CA
                ▼
            db  Managed PostgreSQL (your cluster)           billed by the database
```

**How syncing works:**
- **Every change syncs on its own.** A change on one device is sent to the server about 1.5 s later. Every device fetches the server copy when the app opens, comes back to the front, goes online, and every 30 s while it's open.
- **Two devices edited in between?** Both sets of changes are kept, merged day by day, slot by slot and item by item. Only when the *same* thing was changed on both does the device that syncs last win.
- **Nothing disappears for good.** The server keeps an **hourly history** (about a month of use). You can restore it from **⚙ → server sync → history**.
- **Only you can sync.** The server only accepts requests carrying your **sync key** (`SYNC_TOKEN`), and only over HTTPS. After 10 wrong keys from one address, that address is blocked for 15 minutes.
- **What's stored:** one table, `agenda_state`, holds a single row with all your data as `jsonb`, plus `agenda_snapshots` for the history. The server creates both on first start.

### Setup (once, about 10 minutes)

1. **Database.** Use the PostgreSQL cluster you created (any size; the smallest is plenty). Note its **name**, e.g. `agenda-db`. Put it in the same region as the app (`ams`, Amsterdam, in the spec).
2. **Sync key.** Make a long random key, e.g. on a Mac or Linux:
   ```bash
   openssl rand -base64 24 | tr -d '/+=' 
   ```
   Keep it in your password manager. You type it once on each device.
3. **Spec.** In [`.do/app.yaml`](.do/app.yaml), set `cluster_name:` to your cluster's name. Commit that (it isn't secret), or just edit it in the DigitalOcean editor in the next step.
4. **Create the app.** DigitalOcean → **Apps → Create App** → choose to start from an **app spec** and upload `.do/app.yaml`. With the CLI: `doctl apps create --spec .do/app.yaml`. You'll be asked to connect GitHub and allow access to `akuma-phawx/agenda`.
5. **Set the key.** In the app, go to **Settings → api → Environment Variables → SYNC_TOKEN**, paste your key and tick **Encrypt**. Save, and the app redeploys.
6. **Check the database connection.** Attaching the database normally adds the app to the cluster's **trusted sources**. If the api's logs show a connection timeout, add the app under **Databases → your cluster → Settings → Trusted sources**.
7. **Test it.** Open `https://agenda-xxxxx.ondigitalocean.app/api/health`. It should show `{"ok":true,"db":true}`.

### Connecting your devices

1. **The phone you use now** (the GitHub Pages app, with all your data): **⚙ → server sync**. Enter the server address (`https://agenda-xxxxx.ondigitalocean.app`) and your key, then tap **connect**. The server is empty, so your data is uploaded.
2. **The new address on your phone:** open `https://agenda-xxxxx.ondigitalocean.app` in Safari and choose **Share → Add to Home Screen**. In the new app, go to **⚙ → server sync**, enter the key (the address is filled in automatically) and tap **connect**. It loads everything from the server.
3. **Laptop:** open the same address in your browser, then **⚙ data & backup → server sync**, enter the key and connect. A dot next to "data & backup" in the sidebar shows the sync status.
4. Once the new home-screen app shows your data, you can delete the old GitHub Pages icon.

If a device that already has data connects to a server that also has data, it asks which to keep:
- **use the server's data here**: the right choice for a second device.
- **replace the server's data with this device's**: the old copy stays in the history.

**Disconnect** stops syncing on that device. Its data and the server's copy both stay. **Erase all data** also disconnects first, so the server copy is never wiped from a device.

### Costs

| part | plan | per month |
|---|---|---|
| web (static site) | free inside the app | $0 |
| api (sync server) | `apps-s-1vcpu-0.5gb` | $5 |
| database | your Managed PostgreSQL cluster | its own price (the smallest is $15) |

For something cheaper, swap the cluster for an App Platform **dev database** ($7/month). Remove `production: true` and `cluster_name` in the spec. Dev databases are fine for this, but they have no automatic backups, so keep Drive backup or file exports on.

### Updates

Every push to `main` redeploys both the app and the sync server (`deploy_on_push`). GitHub Pages keeps deploying too, so the old address still works. `ALLOWED_ORIGINS` lets the GitHub Pages version sync with your server.

### Google Drive backup on the new address

Add `https://agenda-xxxxx.ondigitalocean.app` as a JavaScript origin, and `https://agenda-xxxxx.ondigitalocean.app/` as a redirect URI, to your OAuth client. With sync on, Drive backup is optional: the server and its history already keep a copy.

## Claude connector

Talk to Claude (claude.ai or the Claude app) and it reads and changes the agenda directly: "add a 5k run tomorrow at 7", "mark today's dentist done", "what's my house total if the price is €480k?", "add Maria's birthday on 3 January". Changes land in the same server copy the app syncs with, so the app shows them on its next sync (open it, or wait ~30 seconds) and merges them with anything you changed on the phone.

It's an MCP server built into the sync server (`server/mcp.mjs`), at `https://<your-app>.ondigitalocean.app/api/mcp`, protected by an OAuth sign-in where you type your **sync key**. Nothing extra to pay for.

**What Claude can do:** see today and the coming week, read any range of days, add / change / tick off / move / remove items, set location and kg, mark days off / on call / holiday, read and change goals, birthdays, transactions, repeating items, trips, monthly transfers and the house calculator (with every cost worked out, the same way the app does), replace a whole section for bigger reorganisations, and **undo** its last change (the last 50 are kept).

### Setup (once, about 5 minutes)

1. **Merge** this into `main`. DigitalOcean redeploys the server by itself.
2. **Update the app spec** (DigitalOcean only reads `.do/app.yaml` when the app is created). DigitalOcean → your app → **Settings → App Spec → Edit**, and:
   - under `ingress: rules:` add this rule **above** the others:
     ```yaml
     - component:
         name: api
         preserve_path_prefix: true
       match:
         path:
           prefix: /.well-known/oauth
     ```
   - under the `api` service's `envs:` add:
     ```yaml
     - key: APP_URL
       value: ${APP_URL}
       scope: RUN_TIME
     ```
   Save. The app redeploys. Check: `https://<your-app>.ondigitalocean.app/.well-known/oauth-authorization-server` should show JSON, not the app.
3. **Add the connector in Claude:** claude.ai → **Settings → Connectors → Add custom connector**. Name: `Agenda`, URL: `https://<your-app>.ondigitalocean.app/api/mcp`. Leave the OAuth fields empty.
4. Click **Connect**. A dark page asks for your sync key: type it and tap **Allow**.
5. In a chat, make sure the Agenda connector is switched on (the tools menu), then just ask.

### Safety

- Only addresses on `claude.ai` / `claude.com` can receive sign-in codes (add others with `MCP_REDIRECT_HOSTS`).
- Wrong sync keys on the sign-in page count towards the same 15-minute block as the app's sync.
- Tokens are stored hashed, last 7 days (refreshed automatically for up to 180 days), and stop working if you change `SYNC_TOKEN`: that's the way to disconnect every Claude at once.
- `MCP=off` in the api's environment variables switches the connector off.
- Every change also goes into the hourly snapshots like the app's own syncs.

## Notifications, calendar & daily email

Once a device is connected to your server (**⚙ → server sync**), the data page shows notifications, and **advanced** has the calendar link and the daily email. The server does the work, so these arrive even when the app is closed.

### Notifications
Open the app **from the home screen icon**. On iPhone, web apps can only get notifications from there. Then tap **⚙ → notifications → turn on notifications on this device** and allow them. You can choose:
- **Reminders** for things with a time ("17:00 booking/google social"): at the time, or 10 / 30 / 60 minutes before.
- **Morning briefing by Nova** at a time you pick: a few sentences Nova writes about your day and what to prepare for. Tap it and Nova opens with the briefing, so you can reply ("move the gym to tomorrow"). Today shows it too. The same briefing goes in the daily email. Without `ANTHROPIC_API_KEY` it's the plain summary: how many things today, the first one, birthdays, on-call, trips.
- **Evening check-in with Nova** at a time you pick (default 21:00), on days that had something planned: what's still open. Tap it and Nova asks how the day went. Answer in your own words ("cleaned the flat, skipped the side project, move it to Thursday") and Nova ticks things done or missed and moves what's left, all in one approval card. It's also the **🌙 check-in** button in Nova after 17:00.
- **Weekly review**, Sunday at 19:00: how the week went and what's planned next week.

**send a test** checks the whole chain. Settings are per device, so the phone and laptop can differ.

No setup needed: the server creates its own push keys and keeps them in the database. Times use `APP_TZ` (default `Europe/Amsterdam`).

### Your agenda in Apple Calendar / Google Calendar
**⚙ → in your calendar → get my calendar link → add to Calendar** subscribes your phone's Calendar app. It shows your items (timed ones as 30-minute events, the rest as all-day), day tags, trips and birthdays, from a month back to a year ahead, with ✅ / ❌ for done and missed.

The feed is read-only and calendars refresh it about every hour. The address has its own long secret instead of the sync key, because calendar apps can't send one. **new address** replaces it if it ever leaks.

For Google Calendar: **Other calendars → + → From URL**, then paste the address.

### Daily email (optional)
Nova's morning briefing in your inbox: a few sentences Nova writes about your day and what to prepare for (when `ANTHROPIC_API_KEY` is set), then the items with times, birthdays, on-call and what's coming up this week. Without the key it's the plain summary. It goes through [Resend](https://resend.com), which is free for up to 100 emails a day.
1. Sign up at resend.com with **the email address you want the summary sent to**. Without your own domain, Resend can only send to that address, which is exactly what this needs.
2. In Resend: **API Keys → Create API key** (sending access) and copy it.
3. In DigitalOcean: **your app → Settings → api → Environment Variables**, then add:
   - `RESEND_API_KEY` = the key (tick **Encrypt**)
   - `EMAIL_TO` = your address
   - optional: `EMAIL_AT` = `07:00`
   - Save; the server redeploys.
4. In the app: **⚙ → daily email → send today's email now**.

## Deploying to GitHub Pages

Every push to `main` builds the app and deploys it to GitHub Pages (`.github/workflows/deploy.yml`).

First time only: **Settings → Pages → Source: GitHub Actions**, then re-run the workflow.

> GitHub Pages on a **private** repo needs a paid GitHub plan. The repo contains no personal data, so making it public is also fine.

To host somewhere else (Netlify, Cloudflare Pages, …) at the root path, build with `BASE=/ npm run build` and serve `dist/`.

## Development

```bash
npm install
npm run dev        # http://localhost:5173/agenda/
npm run build      # type-check + production build into dist/
npm run preview    # serve the build locally
```

Sync server, with a local Postgres:

```bash
cd server && npm install
DATABASE_URL=postgresql://postgres@localhost:5432/agenda SYNC_TOKEN=dev-key-1234567890 node server.mjs   # :8080
# in another terminal, from the repo root: npm run dev  (vite forwards /api to :8080)
```

Requires Node 22+.

To try it with fake data:

```bash
python3 scripts/demo_data.py demo-data.json   # then ⚙ → import file
```

**Stack:** React + TypeScript + Vite, `vite-plugin-pwa` (offline service worker + manifest), `idb-keyval` (IndexedDB), `flag-icons` (SVG flags), self-hosted fonts. No UI framework. The optional sync server (`server/`) is plain Node with `pg` as its only dependency.

```
src/
  main.tsx            boot: Google redirect handling, load data, daily Drive backup
  App.tsx             tab bar + routing
  store.ts            state, persistence (IndexedDB), helpers, streaks
  types.ts            data model
  dates.ts            local-date helpers (weeks start on Monday)
  backup.ts           file export / backup age
  sync.ts             server sync: push / pull, connect, history
  merge.ts            three-way merge used when two devices changed things
  icons.tsx           interface icons (lucide) + the drawn status rings
  stats.ts            numbers for the stats page
  drive.ts            Google Drive backup (OAuth redirect, upload, prune, restore)
  ui.tsx              Sheet, NumInput, toast, undo bar, swipe hook
  flags.tsx           flag-icons SVG flags, country list, emoji ↔ code, travel places
  travel.ts           visits, cities, days away, next trip
  world-map.json      simplified world map (generated, loaded only on the map view)
  styles.css          design tokens + all styles
  views/
    Today.tsx  Calendar.tsx (week, month, day card, kg chart)  DayEditor.tsx
    Goals.tsx  Money.tsx  House.tsx  Travel.tsx  Data.tsx  Sync.tsx
server/
  server.mjs          sync API (Postgres): /api/health, /api/state, /api/snapshots
  features.mjs        notifications (web push), calendar feed (.ics), daily email (Resend)
  brief.mjs           Nova writing on its own: the morning briefing
  agenda.mjs          reading the data on the server: day items, summaries, iCalendar
  quickadd.mjs        plain-language quick add + emoji learning (used by the ⌘K command bar)
.do/
  app.yaml            DigitalOcean App Platform spec (web + api + database)
scripts/
  xlsx_to_import.py   Google Sheet (.xlsx) → import JSON
  demo_data.py        fake dataset for screenshots / trying it out
  travel_to_import.py Travel Log sheet (.xlsx) → travel import JSON
  build_world_map.mjs @svg-maps/world → src/world-map.json
  make_icons.py       draws the app icon (5-slot ring) and exports favicon / home-screen PNGs
```

## Importing from the Google Sheet

The **Life Plan** sheet's agenda tab can be imported into the app:

- `agenda_26_27`: `Day | 📍 | KGs | Plan A | ✓ | Plan B | ✓ | … | Plan E | ✓`
- `config`: `daysoff | oncall | holidays`

Steps:

1. In Google Sheets: **File → Download → Microsoft Excel (.xlsx)**.
2. Run:
   ```bash
   pip install openpyxl
   python3 scripts/xlsx_to_import.py "Life Plan.xlsx" agenda-import.json
   ```
3. Move the JSON to the phone (Files / AirDrop), then **⚙ → import file**.

The file contains only the agenda (`days`) and day tags (`marks`) from 1 Dec 2026 on. Importing it replaces those and keeps goals, gifts, birthdays, money and house. ✓ marks map to ⏳ / ✅ / ❌; "free" cells become empty slots.

## Importing the Travel Log sheet

The **Travel Log** sheet (`logs`: From / To / Where / Notes, and `dashboard`: Continent / Country / Times Visited / Cities Visited):

```bash
python3 scripts/travel_to_import.py "Travel Log.xlsx" travel-import.json
```

The file contains only `travel`, so importing it replaces the travel data and keeps everything else.
- The dashboard's visit counts already include the logged trips, so each country's "visits outside the log" = count − logged trips that have started (never below 0).
- Countries without a count go on the bucket list.
- 🇬🇧 trips count as England, matching the dashboard.

## Credits

- Flags: [flag-icons](https://github.com/lipis/flag-icons) (MIT).
- Icons: [Lucide](https://lucide.dev) (ISC).
- World map: based on [MapSVG](https://mapsvg.com/maps/world) via [@svg-maps/world](https://github.com/VictorCazanave/svg-maps), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Coordinates were rounded to 1 decimal by `scripts/build_world_map.mjs`.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `redirect_uri_mismatch` from Google | The redirect URI in the Google client must be exactly `https://akuma-phawx.github.io/agenda/`, including the trailing slash. |
| "access blocked / app not verified" | Add your Gmail as a **test user** under Google Auth Platform → Audience. |
| Google sign-in finishes in Safari instead of the app | Close the Safari tab, open the app from the home screen and try again. If it keeps happening, back up with **export backup** instead. |
| Data gone after a while | You probably used it in a Safari tab, not from the home-screen icon. Restore from Drive or a backup file. |
| Changes not showing after a deploy | Close the app fully and open it again; the update applies on the next launch. |
