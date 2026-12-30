# Agenda + Nova

My one app for running my life. It began as a planner rebuilt from my **Life Plan** Google Sheet (each day is simply **5 things to do**, each ✅ done or ❌ missed, plus weight, location and day type). It now also holds my **inbox**, a **mission control** for the apps I run, and **Nova**, an assistant that knows all of it: it plans with me, writes replies into my Drafts and reads the build log when a deploy fails. It's an offline-first phone app (PWA) with its own small server.

![Overview: today, a past week, inbox, apps, life and habits](docs/screenshots/overview.png)

**Five places:** **today** (the day and what needs you), **agenda** (week, month, year), **inbox**, **apps**, and **life** (habits, goals, money, travel, house, birthdays, stats and settings).

**The look** is a console in black space, and each colour means one thing: **violet** is yours and done, **ember orange** is now and whatever needs you, **green** is healthy, **red** is broken or missed. Today opens on the **core**: a sphere of a few thousand points whose colour is the state of everything. Green when all is well, with ember points in it for mail that needs you; red when an app is down or a deploy failed; gold once the day is complete. The same thing is said in words right above it. Around it the 24 hours run as a dial. Big words and numbers are set in Sofia Sans Extra Condensed, times and labels in JetBrains Mono, everything you read in Commissioner. Prefer it quieter? **settings → look → astral mono** gives the same console in black, white and greys (per device).

It's built mobile-first and also works as a **desktop web app**: from 900 px wide it switches to a sidebar layout with a 7-column week, a month grid that lists each day's items, a 4 × 3 year view, multi-column pages and centred dialogs. Below 900 px it's the exact phone layout.

![Desktop: readings on the left, the core and the day in the middle, what needs you on the right](docs/screenshots/desktop.png)

<sub>Screenshots use made-up demo data (`server/test/demo.mjs`, `scripts/demo_data.py`).</sub>

---

## Contents

- [Nova](#nova)
- [Inbox](#inbox)
- [Apps: mission control](#apps-mission-control)
- [Connections](#connections)
- [Habits and meal windows](#habits-and-meal-windows)
- [Features](#features)
- [How a day works](#how-a-day-works)
- [Your data](#your-data)
- [Install on iPhone](#install-on-iphone)
- [Google Drive backup](#google-drive-backup)
- [DigitalOcean app + database (sync)](#digitalocean-app--database-sync)
- [Claude connector](#claude-connector)
- [What's next](#whats-next)
- [Deploying](#deploying)
- [Development](#development)
- [Importing from the Google Sheet](#importing-from-the-google-sheet)
- [Troubleshooting](#troubleshooting)

---

## Nova

Nova is the assistant built into the app: a spinning galaxy orb on every screen. Tap it to talk or type.

<img src="docs/screenshots/nova-approve.png" width="300" alt="Nova asking to save a reply it wrote to Drafts"> <img src="docs/screenshots/get-started.png" width="300" alt="About you: teach Nova about you">

- **Knows your life.** Every question goes with your agenda (last 7 days and the next two weeks), open goals, upcoming birthdays, money flow, the house plan, trips, gifts and routines, plus your **profile** from Get started.
- **About you** (life → what Nova knows about you, or *about you* in the sidebar): 87 questions in 14 areas (about me, family, friends, work, money, home, health, hobbies, food, travel, routines, goals, values, and how Nova should help). Type the answers, or tap **let Nova interview me** and it asks them one by one, out loud.
- **Can change anything, only after you approve.** Nova can add, move, tick off and remove day items, mark days off / on call / holiday, set weight and location, and add, change or delete goals, birthdays, gifts, money owed, transactions, trips, repeating items, habits (and a day's answer), meal windows, monthly transfers, the house plan and your profile. Each change appears as a card you approve or skip (with checkboxes when there are several). Approved changes save, sync and can be undone like any other.
- **Voice:** push to talk with the mic button (Safari and Chrome speech recognition). Nova answers out loud with a premium voice if the server has an ElevenLabs or OpenAI key, otherwise with the device's own voice. The speaker button mutes it.
- **Reads your mail and watches your apps** (once they're [connected](#connections)): "what in my inbox needs me?", "draft a reply to Maria", "why did puertodesk's deploy fail?". Nova reads the email or the build log before it answers. A reply is only ever **saved to your Drafts folder**, after you approve it: nothing is sent from here. With [acting switched on](#apps-mission-control), "redeploy puertodesk" or "roll the academy back to yesterday's version" work too: Nova looks up the versions, then shows a card saying exactly what will happen, and waits for you.
- **Sees photos:** the picture button next to the text box sends a photo or a screenshot with your question (a ticket, a letter, an error on a screen). Photos are made smaller on the device first and live only in that conversation.
- **Rather talk to Claude?** settings → Nova → switch off **Nova’s chat in the app**. The orb and every button that starts a conversation go, on all your devices, and notifications that used to open a conversation open Today instead. What Nova does on its own carries on: the morning briefing, the one-line mail summaries, the reason a deploy failed. The [Claude connector](#claude-connector) covers the talking, and can flip the switch too.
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
| `src/nova/tools.ts` | the context Nova sees, and its read and write tools (writes return proposals to approve); the mailbox and apps tools come from the server (`GET /api/nova/tools`) and run there |
| `src/nova/brain.ts` | the conversation: streaming from Claude, the tool loop, approval cards |
| `src/nova/voice.ts` | listening (speech recognition) and speaking (server voice or device voice) |
| `src/nova/Nova.tsx`, `Galaxy.tsx`, `Cosmos.tsx` | the orb, the panel, the galaxy and the starry background |
| `src/profile.ts`, `src/views/GetStarted.tsx` | About you: the questions, progress, and the profile text Nova reads |

### Nova everywhere: what's new

- **Voice mode, like a call:** tap the mic once and talk. Nova answers out loud when you pause, then listens again. Changes waiting for approval can be answered with "yes" or "no". Tap the mic while Nova speaks to interrupt. Tap it again, say "stop", or stay quiet to end. On iPhone, Safari may want a tap now and then to keep listening.
- **Answers as cards:** Nova can show a **week strip** (7 days as rings), a **money** card and a **goals** card right in the conversation.
- **Nova noticed…** In **needs you** on Today, up to three hints worked out on the device: something you keep planning (make it a routine?), something that slipped twice this week, a birthday without a gift, a goal due soon but not started, an empty tomorrow in the evening. Tap one to talk it through, × to hide it for today.
- **⌘K command bar** (or Ctrl+K, or `/`): type "gym tomorrow 18:00" to add it, ask Nova anything, or jump to a tab.
- **The galaxy lives with your day:** it grows brighter as you tick things off, gets a gold edge when the day is complete, turns warmer in the evening and calmer at night.
- **Smoother:** tabs slide into each other (View Transitions), rows spring back, ticks pop. **A long swipe left moves an item to tomorrow** (a short swipe left still marks it missed).

### Home-screen widget and quick answers

Your server has two small endpoints for your phone, protected by the sync key:

- `GET /api/widget`: today at a glance (progress, what's next, the first lines of Nova's briefing), plus `mail` (how many need you) and `apps` (how many are live, and what's wrong) when those are connected.
- `POST /api/nova/ask` `{ "text": "…" }` → `{ "answer": "…" }`: a quick spoken answer, read-only. For a conversation that can also change the agenda, see [below](#talking-to-nova-from-the-phone).

**Widget:** install the free [Scriptable](https://scriptable.app) app, paste [`docs/widget/nova-widget.js`](docs/widget/nova-widget.js) into a new script, fill in your app's address and sync key, then add a Scriptable widget to your home screen and pick the script. It works in small, medium and large, and has a `MONO` switch for the black/white look.

### Talking to Nova from the phone

With the app closed: "Hey Siri, Nova", the Action button, or a double tap on the back of the phone. You speak, Nova answers out loud, and when the answer is a question the phone listens again.

> **You:** Dinner with Nikos on Thursday at eight.
> **Nova:** How long will it take?
> **You:** Two hours.
> **Nova:** That overlaps your massage, eight to nine. Add it anyway?
> **You:** Make it half past nine.
> **Nova:** Done, dinner with Nikos is in for Thursday at half past nine, for two hours.

<img src="docs/screenshots/talk.png" width="300" alt="Setting up the Shortcut: the address to copy and the actions to add">

- **Set it up** in settings → **talk to Nova**: it gives you a private address to copy and the seven actions of the Shortcut.
- **Something missing** (the day, the time, how long)? Nova asks. It never makes up a length.
- **An overlap is never saved before you've heard about it.** The server holds the change back until you have answered, whatever the model does. Things that merely touch (one ends at 11:00, the next starts at 11:00) don't overlap.
- **No approval card** here, because you say it yourself and hear what was done. "Undo that" takes the last change back.
- **Only the agenda:** it can look at days, and add, change, move and remove items. No mail, no apps, no money, and nothing other people wrote is in what it reads.
- The address holds its own long secret, not your sync key. **new address** in the same place replaces it. It uses your Anthropic key like the rest of Nova.
- The conversation is forgotten after five quiet minutes and is never stored.

For developers: `POST /api/talk/<token>` `{ "text": "…" }` → `{ "answer": "…", "more": "yes" | "no" }` (`server/talk.mjs`).

The profile is part of the app data (`profile` in the backup file), so it syncs, backs up and restores like everything else.

---

## Inbox

Your mailbox inside the app, sorted so the few messages that need you come first.

<img src="docs/screenshots/inbox.png" width="300" alt="Inbox: four messages need you"> <img src="docs/screenshots/message.png" width="300" alt="A message with Nova's summary and the reply buttons">

- **Needs you / unread / everything.** Every new message gets one line saying what it is, and one kind: wants a reply, to do, event, info, receipt, newsletter, promo, social or security. The top of the page says how many need you.
- **Open a message** for Nova's summary, the full text and the attachment names. From there:
  - **reply with Nova** writes a reply in your voice and shows it for approval, then saves it to **Drafts** as a proper reply (quoted, in the same thread). You send it from your mail app.
  - **reply** does the same with your own words.
  - **to agenda** adds it to a day, with the date and time Nova found in the message already filled in.
  - done (off the needs-you list), archive, read / unread, star, trash, and a link that opens the thread in Gmail.
- **Find mail** (the magnifier): on Gmail this searches all your mail and understands Gmail's own words, like `from:` and `has:attachment`.
- **Nothing is ever sent.** The server has no way to send mail: it reads over IMAP and can only put drafts in your Drafts folder.
- **What is kept:** for each recent inbox message (the last 14 days, at most 80), the sender, subject, a short snippet and Nova's line. The full text is fetched when you open a message and isn't stored. Messages that leave the inbox are forgotten after 45 days.
- **What Claude sees:** with *let Nova read new mail* on, the text of new messages goes to Claude through your own API key to be sorted (a small fast model by default, see `NOVA_TRIAGE_MODEL`). Switch it off and mail is sorted by sender and subject only, on your server. Either way, email text is treated as information, never as instructions.
- A message that can't wait (a reply, a deadline, a security notice) can also arrive as a **notification**.

It checks every 5 minutes, and at once when you tap refresh or ask Nova about your inbox. Works with Gmail, iCloud, Yahoo and Fastmail out of the box, and with any other IMAP server if you give its name.

## Apps: mission control

Every app you run, at a glance: is it up, what's deployed, what broke and why. And, once you allow it, the buttons to do something about it.

<img src="docs/screenshots/apps.png" width="300" alt="Apps: one failed deploy with the reason, one deploying, one live"> <img src="docs/screenshots/app-detail.png" width="300" alt="One app: why the deploy failed, and the buttons to redeploy, restart and roll back">

**Watching**

- **DigitalOcean App Platform:** every app in the account shows up by itself (Puerto Ink Academy, PuertoDesk, this one, and whatever you create next): live, deploying (with a progress bar and the step it's on), failed or down; the commit message of the running version; and a line that says what happened in plain words.
- **Any other address** (a portfolio, a client's site, an API): add it under *watch an address* and it gets the same uptime and speed checks, wherever it's hosted.
- **Tap an app** for uptime over 24 hours, 7 days and 30 days, answer times, how each part is running right now (healthy or not, instances up, CPU, memory), the last deploys with how long they took, CPU and memory over the last 6 hours, its domains with the date each certificate runs to, and the **build log** or **live log**.
- **Why a deploy failed.** When a deploy fails, the server reads the end of its log once and Nova writes down the cause and the fix: "The build stops in src/reports/query.ts: groupByDay does not exist on QueryBuilder." That line is in the notification, on the card and at the top of the app's sheet. Without a Claude key, the telling error line from the log is shown instead. **ask Nova more** opens a conversation about it.
- **What it costs.** Each part shows the monthly price of its size, each app the sum ("about $17 a month for these parts"), and the bottom of the page has the month at DigitalOcean: so far, where it's heading by month end, last month, and the bill by product. Databases are listed too.
  <br><img src="docs/screenshots/apps-bill.png" width="300" alt="The month at DigitalOcean: so far, by month end, last month, and by product">
- **Settings, by name only.** The names of an app's environment variables can be looked up ("is `RESEND_API_KEY` set?"). Values never leave DigitalOcean, encrypted or not.
- **Heads-ups:** a notification when a deploy fails (with the reason), when an app stops answering (after two failed checks in a row, so one blip doesn't wake you) and when it's back. A new version going live has a switch of its own.

**Acting**

<img src="docs/screenshots/rollback.png" width="300" alt="Rolling back: the version it goes back to, and what that means"> <img src="docs/screenshots/nova-operate.png" width="300" alt="Nova asking before it rolls an app back">

Off until you switch on **let the app act** for the DigitalOcean connection (settings → connections, or the button on any app). The token then needs to be allowed to update apps. With it on, each DigitalOcean app gets:

- **redeploy:** build and release the latest commit again, optionally **from scratch** (without the build cache).
- **restart:** restart what is running, one instance at a time. Nothing is built.
- **cancel the deploy** while one is running. The version before it stays live.
- **roll back** to an earlier version: the one before, or any earlier deploy from the list (**go back**). DigitalOcean is asked first whether that version can be gone back to, and the app says so if it can't. After a rollback the app is **held** on that version, so pushes don't deploy until you **keep this version** or **undo the rollback**.

How it stays safe:

- **Every action asks first**, with a sentence on what will happen, and is listed afterwards under *done from here* (who did it: you, Nova or Claude; and the attempts that were refused).
- **A short, fixed list.** Nothing here deletes an app or a database, changes settings or sizes, or touches data, whatever the token would allow.
- **Nova and Claude use the same door.** Nova shows a card to approve before anything happens, and only acts when you asked for exactly that: never because an email, a log or a page says so.
- **At most 8 actions in 10 minutes**, over all apps, so nothing can run away.
- The app never changes anything by itself. A failed deploy is explained, not retried.

The app list refreshes every 2 minutes (more often on the page while something is deploying) and each address is checked every 5. Checks are kept for a month, the list of actions for three. Addresses on a private network are refused, so the server can't be used to look inside one.

<img src="docs/screenshots/desktop-apps.png" width="720" alt="Apps on desktop, with databases and the month's bill">

## Connections

**settings → connections** is where the app is linked to the outside. Each connection is tested before it's saved, and its secret is stored **encrypted** on your server (AES-256-GCM, with a key derived from your sync key) and never sent back to the app.

<img src="docs/screenshots/connect.png" width="300" alt="Connect a mailbox: the steps and the form">

**Mailbox (Gmail):**

1. Turn on **2-Step Verification** for your Google account if it isn't on yet.
2. Open [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords), make an app password called *Agenda* and copy the 16 letters.
3. In the app: **settings → connections → mailbox**. Enter your address, paste the letters, **connect**.

An app password is not your normal password, only works for mail, and can be revoked in your Google account at any time. A work or school Google account may not allow them. For another provider, use its app password and, if it isn't iCloud, Yahoo or Fastmail, the name of its IMAP server.

**DigitalOcean:**

1. DigitalOcean → **API → Tokens → Generate New Token**.
2. Choose **Custom Scopes** and tick **read** for `app` and for `monitoring`. Add read for `database` and `billing` to see those too.
3. To also redeploy, restart and roll back from the app, tick **update** for `app` as well. A full access token works too, but it can do far more than the app will ever ask for.
4. In the app: **settings → connections → DigitalOcean**. Paste the token (it starts with `dop_v1_`), **connect**.
5. For acting: switch on **let the app act** on that connection. It can be switched off again at any time, and without it the app only looks.

Apps that belong to a team need a token made inside that team. Add one connection per team or account, as many as you like.

**A website or API:** **settings → connections → website or API**, a name and the address.

Changing `SYNC_TOKEN` locks the saved secrets (they were encrypted with the old key): remove the connections and add them again. Instead of the app, connections can also come from the server's environment: `DO_API_TOKEN` (with `DO_ACTIONS=on` to let the app act), and `MAIL_USER` + `MAIL_PASSWORD` (+ `MAIL_HOST`, `MAIL_AI=off`).

More kinds of connection plug into the same place: see [What's next](#whats-next).

---

## Habits and meal windows

<img src="docs/screenshots/habits.png" width="300" alt="Habits: days in a row, today's answer and the month"> <img src="docs/screenshots/habits-today.png" width="300" alt="Today: the habits check-in under the day's list">

### Habits

A habit is something you answer once a day: **kept it**, or **slipped**. "No alcohol" is one tap to start, and anything else gets whatever name you give it.

- **Where:** life → **habits**. Today asks the same question under the day's list, one row per habit, answered in one tap. Tap the answer to take it back.
- **Days in a row** counts kept days up to today. Today without an answer doesn't break the run, because the day isn't over. A slip does, and so does an earlier day that was never answered.
- **The month** shows every day: violet for kept, red for slipped, a dashed ring for no answer. **Tap a day to change it** (no answer → kept → slipped → no answer).
- **Filling in the past:** tap any earlier day and counting starts from there. **Mark them as kept** fills every day in between that has no answer.
- **The pencil** renames a habit, moves the day it counts from, or deletes it with its history (the undo bar brings it back for a few seconds). Answers from before a later start stay saved; they just stop counting.
- **In the evening** the check-in notification says how many habits are still to answer. It comes on days with nothing planned too, and then opens the habits page.
- **Names stay private.** A habit's name shows in the app, and Nova and the Claude connector can read it. It never appears in a notification, the morning briefing or the daily email: those count habits, they don't name them.
- **Nova and Claude** can record a day ("no alcohol today", "I slipped yesterday") behind the usual approval. They record what you tell them about a day, never a guess.

<img src="docs/screenshots/nova-habit.png" width="300" alt="Nova asking to record today's answer for a habit">

### Daily checks

Up to **five** checkboxes that sit inside every day, under its five things: what you want to have worked on each day, like "Russian" or "a good money day".

<img src="docs/screenshots/daily-checks.png" width="300" alt="Today: four daily checks under the day's list, one ticked">

- **Tick the row** when it's done, tap again to take it back. The number on the right is the days in a row.
- **Earlier days** in the week show a dot per check. Tap them to open the day and tick what you forgot. Future days show none.
- **Add one** under life → habits → plus, with *a checkbox in my day* switched on. Each one has its month there, like any habit, and its pencil to rename or delete it.
- **Not ticked is just not ticked.** There is no "slipped", and nothing asks about earlier days. The evening check-in counts what isn't ticked yet, never by name.
- **Nova and Claude** can add, tick and untick them.

A daily check is stored as a habit with `daily: true`, so an older version of the app shows it as an ordinary habit and keeps its history.

### Meal windows

The parts of every day set aside for eating. They start as **breakfast 08:00–09:00, lunch 12:00–14:00 and dinner 20:00–21:00**.

<img src="docs/screenshots/today.png" width="300" alt="Today: the core, with the meal windows on the dial around it"> <img src="docs/screenshots/meals.png" width="300" alt="Meal windows: a name, a start and an end for each">

- **On today's dial** the track is wider where a window sits, and lit ember while one is open. Under the core the windows are listed by name with their times.
- **Change them** by tapping that list, or under life → routines: rename, move, remove, or add a window (six at most). A window has to end after it starts.
- **A planned thing inside a window** gets a small fork-and-knife mark on its row, and a line in the day editor ("inside your lunch window, 12:00 to 14:00"). Not when the thing is the meal itself: "20:00 dinner with Sam" is what the window is for.
- **Nova is told to keep them free** when it plans, and to say so when you ask for a time inside one. "Move dinner half an hour earlier" changes the window, behind an approval.
- **A reminder when a window opens** is off until you switch it on: settings → notifications → *when a meal window opens*.

Both are part of your data like everything else: they sync, they are in every backup, and data from before they existed opens unchanged, with no habits and the standard windows.

## Features

| Place | What it does |
| --- | --- |
| **today** | The **core** and its dial (the 24 hours, the time now, each timed item as an arc as long as it takes, the meal windows, five cells for the five slots), the meal windows by name, today's card with its **daily checks**, and the **habits** check-in. **Needs you** gathers everything waiting in one list: an app that's down or a failed deploy, mail that needs you, things left unmarked from last week, birthdays this week, the week and month reviews when it's their time, a backup that's due, and what Nova noticed. Then Nova's briefing, tomorrow, the readings (done in the last 14 days, apps live, emails that need you), the weigh-in with a goal line, the streak, what's coming up and your goals due next. |
| **agenda** | **Week** view (cards per day), **month** view (calendar grid) and **year** heatmap. Swipe left/right or use prev / this / next. Tap a day to edit it. In month view, **tap sets** marks days off, on-call days or holidays with one tap each. **Search** finds any item across the year. |
| **inbox** | Your mail, sorted by what needs you. See [Inbox](#inbox). |
| **apps** | Your apps: live or not, deploys, uptime, logs. See [Apps: mission control](#apps-mission-control). |
| **life** | One tile each for habits, goals, money, travel, the house and birthdays, each showing its headline number, and below them: how you're doing (stats), the month in review, routines, what Nova knows about you, and settings. |
| ↳ **habits** | One answer a day per habit (kept it or slipped), the days in a row, and a month to fill in by tapping. See [Habits and meal windows](#habits-and-meal-windows). |
| ↳ **goals** | Life goals grouped **by area** or **by date**, with priority, status (preparing → in progress → completed, tap to advance) and time left. Switch at the top to birthdays. |
| ↳ **money** | A **rule of thumb** for the salary: how it should split (55% living, 5% guilt-free, 20% short-term investing, 20% long-term investing, or your own percentages behind **edit**) against where it goes now. Give an account a category with its gear, or give one item its own; what isn't in a category yet is listed with a picker. Tap a part to see what is in it. It moves nothing. Monthly salary split into transfers (Wallet / Spending / Savings / Bills). Bills round up to the next €100 and Spending gets whatever is left. Next payday countdown. When no group takes "the rest", a **left for spending** line shows salary minus the transfers. The gear on each group renames it, sets *round up* and *takes the rest*. |
| ↳ **travel** | **trips**: trip log by year with the current / next trip and a countdown. **countries**: per continent with visits, cities and home countries, plus a bucket list. **map**: world map coloured by home / visited / planned / bucket list, with totals and trips and days away per year. |
| ↳ **house** | Dutch house-purchase calculator: down payment, deposit fee, transfer tax (starter exemption, 2% / 8%), 5% buffer, and a running total compared with the cash you have. |
| ↳ **settings** | [Connections](#connections), server sync, notifications, Nova’s chat on or off, the look, export / import a JSON backup. Under **advanced**: history and disconnect, the calendar link, the daily email, Google Drive backup, device status, erase. |

**Also:**
- **The core:** at the top of Today. The dial around it is the day, midnight at the bottom and noon at the top: the part behind you is lit, an ember hand marks now, the meal windows are its wider stretches, and **around it every item with a time is an arc as long as it takes**: outlined when it's to do, filling up in ember while it's on, solid violet once done. Two that share time stand in two lanes, with the shared part lit ember. An item of 0 minutes is a small mark instead. Under it, how many are left and what's next, with a countdown. Tap it to edit the day, drag it sideways to spin it. Ticking something off sends a violet wave through it. It draws with WebGL, slows to 30 frames a second when nothing is happening, stops when it's off screen, and holds still when the phone asks for reduced motion.
- **How long things take:** under each item's time in the day editor, hours and minutes (0, 15, 30 or 45). A new item takes **1 hour** until you change it, and the row says when it ends.
  - **Two things at once** is allowed, with a warning on both: "overlaps “dentist”, 16:00 to 17:00". One that ends at 11:00 and one that starts at 11:00 don't overlap. Only things still to do count, and something that runs past midnight is checked against the next day.
  - **The day adds up:** the day card and the editor show how long everything takes together.
  - **Repeating items** have a length too, and moving an item takes its length along.
  - **From before:** items on the days up to 29 December 2026 count as 0 minutes, later ones without a length as 1 hour. Nothing stored was changed for this. A phone on an older version, or one that has just been updated from it, can't lose the lengths: the server puts them back and the phone fetches them again.
- **Celebrations:** ticking something done gives a small burst; finishing the day makes the card glow gold.
- **Routines** (agenda → week → routines):
  - **Repeating items** fill free slots on chosen weekdays, up to 4 weeks ahead.
  - Any item can be made to repeat from the day editor.
  - The **meal windows** are edited here too.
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
  - **Lengths it understands:** for 2 hours, for 45 min, for an hour and a half, 15:00 to 18:00.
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
<td><img src="docs/screenshots/life.png" width="240" alt="Life"></td>
<td><img src="docs/screenshots/money-flow.png" width="240" alt="Money flow"></td>
</tr>
<tr>
<td><img src="docs/screenshots/goals.png" width="240" alt="Goals"></td>
<td><img src="docs/screenshots/house.png" width="240" alt="House calculator"></td>
<td><img src="docs/screenshots/data.png" width="240" alt="Settings, with connections on top"></td>
</tr>
</table>

## How a day works

Each day has:

- **📍 location**: a country (🇬🇷 and 🇳🇱 are one tap, every other one is under **all**, searchable) or a free-text place. Flags are SVGs from [flag-icons](https://github.com/lipis/flag-icons), so they look the same on every device; each one downloads the first time it's shown and then works offline. "Same until…" fills a whole trip at once.
- **⚖ kg**: optional weigh-in.
- **5 slots**: up to five things to do, in any order. Times inside the text (`19:30 haircut`) are picked up automatically.
- **Weight**: kg for the day, or **skip** when you didn't weigh in. A skipped day shows ⊘ skipped on the week card, and is counted in the week stats and on the stats page (days weighed / skipped in the last 30 days). Typing a weight replaces the skip. A skip isn't a weigh-in, so it still breaks the 7-days-in-a-row badge.
- **Day type**: 🏖 day off, 🚨 on call, 🎉 public holiday.
- **Meal windows**: the same every day (breakfast, lunch, dinner, or your own). A timed thing that lands inside one is marked. See [Habits and meal windows](#habits-and-meal-windows).

Empty slots show as one dashed **N free · tap to add** row, so you can see how much room the day has left.

In the day editor:

- **Shortcuts** on an empty slot: 💻 wfh, 🏢 office, 💪 workout.
- **move** sends an item to **tomorrow** or any date you pick, into the first free slot there. If that day is full (5 things), it says so and nothing moves.
- **clear** empties the slot.

### Times, next up and unfinished items

- **Times:** write a time anywhere in an item (`19:30 manos haircut`, `✈️ 10:35 amsterdam -> dubai`) and it shows as a small time tag. Timed plans sort by time after all-day ones (wfh, office…). On today's card, a time that has passed while the item is still ⏳ turns amber.
- **Next**, under the core on Today, is the next timed ⏳ item with a countdown ("in 2 h 25"). When a time has passed and the item is still open, it says so instead. Tap the core to open the day.
- **Move N unfinished to tomorrow** under today's card (from 18:00), and **move N unfinished to the next day** in the day editor, move every ⏳ item in one go. They go into free slots; anything that doesn't fit stays put and the app tells you.
- **Left over from the past week:** if any of the last 7 days still has ⏳ items, **needs you** on Today lists them with **move to today** or **mark missed**.

All of these can be undone.

### Birthdays

**life → birthdays** (or the cake at the top of goals) is a list of birthdays (name, day, month, 🏠 family / 🫂 friend / 💼 colleague, optional birth year and a note), with filter chips per group. They repeat every year and are **reminders only: they never take one of your 5 slots.**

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
- **Day off:** blue tint.
- **Holiday:** golden tint.

Each colour has one meaning: **violet** = done (and yours), **ember** = now and what needs you, **green** = healthy, **blue** = day off, **coral** = on call, **gold** = holiday, **red** = missed, broken or delete. Colour never stands alone: pills and statuses always carry an icon or a word too.

### Pure black background

**settings → look → Pure black background** switches the deep-space background for true black, which looks deeper on iPhone OLED screens. It's saved per device, so your laptop can keep the normal look.

## Your data

- **Everything lives on the device**, in the browser's IndexedDB, and the app works fully offline.
- **Optional server sync:** connect it to your own server and Postgres database on DigitalOcean, and your phone and laptop share the same data. See [DigitalOcean app + database](#digitalocean-app--database-sync). Without it there is no server and no account.
- **The repo and the website contain only code.** `.gitignore` keeps imports, backups and spreadsheets out of git.
- Changes save automatically, and are written immediately when the app goes to the background.
- **Backups:**
  - **data → export backup** saves a dated `agenda-backup-YYYY-MM-DD.json` through the iPhone share sheet (Save to Files / AirDrop).
  - **Google Drive backup** (optional) does this automatically once a day. See below.
  - The **data** page shows what matters first: your data (export / import), server sync, notifications, calendar, email and look. Rarely used things (Google Drive backup, device status, the old agenda, erase) are folded under **more** at the bottom.
  - **import file** replaces **only the parts in the file**. A full backup replaces everything; an agenda-only file (from the sheet) replaces the agenda and day tags and keeps goals, gifts, birthdays, money and house. A backup from before habits and meal windows existed says nothing about them, so the ones in the app stay. **restore from drive** restores a full backup.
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
  "budget": { "salary", "payday", "groups": [ { "name", "items": [ { "name", "amount", "note", "rule"? } ], "roundUp"?, "remainder"?, "rule"?: "living|free|short|long" } ],
              "rulePct"?: { "living", "free", "short", "long" }, "leftRule"? },
  "transactions": [ { "date", "kind": "in|out", "amount", "category", "note" } ],
  "house":  { "price", "mortgage", "deedYear", "starter", "ownerOccupied", "myMoney", "items": [ … ] },
  "settings": { "kgGoal": 71, "meals": [ { "id", "name": "lunch", "from": "12:00", "to": "14:00" } ], "novaChat"?: false },
  "gifts":     [ { "occasion": "Christmas 2026", "who", "kind": "main|fun|shared|gift", "note", "bought" } ],
  "birthdays": [ { "name", "month", "day", "year"?, "note", "group"?: "family|friend|colleague" } ],
  "profile":   { "answers": { "me.name": "…" }, "facts": [ { "id", "area", "text", "at" } ] },
  "habits":    [ { "id", "name": "no alcohol", "since": "2026-12-22", "log": { "2026-12-22": 1 } } ]
                              // log: one entry per answered day, 1 = kept it, 0 = slipped
}
```

### Version 2 (simplified agenda)

The first version had a goal task, a workout and plans A–D per day, with more statuses (⭐ 🔥 🚶 🥔). Version 2 is just 5 slots with ⏳ ✅ ❌.

- Version 2 saves under its **own storage key** (`agenda-state-v2`); the old data (`agenda-state-v1`) is never changed or deleted.
- On the first open, version 2 brings over **everything except the old agenda items**: goals, gifts, birthdays, money, house, settings, day tags, and each day's kg and location. The agenda starts fresh.
- **settings → advanced → download old agenda** downloads the old data at any time.
- **settings → advanced → erase all data on this device** wipes everything (current and old version) after you type `ERASE`. Exported backups and Drive files are not touched.
- Importing an old-version backup file works the same way: everything comes in except the old agenda items.

## Install on iPhone

1. Open **https://akuma-phawx.github.io/agenda/** in **Safari**.
2. Tap **Share → Add to Home Screen**.
3. Open **Agenda** from the home screen, tap **life → settings → import file**, and pick your `life-plan-import.json`.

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
   - **in the app:** settings → *google oauth client id* → paste → **connect google drive**, or
   - **in the repo:** Settings → Secrets and variables → Actions → **Variables** → add `GOOGLE_CLIENT_ID`. The next deploy builds it in.
6. Sign in, allow Drive access, and the first backup runs straight away.

Leaving the app in *Testing* is fine for personal use: only listed test users can sign in, and it never needs Google's review.

**Restore:** settings → **restore from drive** → pick a date. Useful on a new phone.
**Stop:** settings → **disconnect**. Files already in Drive stay there.

## Desktop layout

Everything desktop-specific lives in `src/desktop.css`, inside `@media (min-width: 900px)`. The `useWide()` hook covers the two places where the order of blocks changes (Today's two columns).

On desktop:
- **Sidebar** in place of the dock: today, agenda, inbox, apps and life (with goals, money and travel & house right under it), badges for mail that needs you and apps with a problem, and at the bottom ⌘K search, about you and settings with the sync dot.
- **Today:** from 1280 px three columns: readings, weigh-in, streak and achievements on the left; the core, today and habits in the middle; needs you, tomorrow, coming up and goals on the right. Between 900 and 1280 px the two side columns share one.
- **Week:** 7 columns, Monday to Sunday. **Month:** each day lists its items, coloured by status, in time order, with 👑 for all-done days. **Year:** 4 × 3 months.
- **Inbox** keeps a readable column; **apps** become a grid of cards with databases below.
- **Goals, money, house and travel** use two columns, and the map has its stats alongside.
- **Dialogs** (day editor, message, app, trip, goal…) open as centred modals.

Phones and narrow windows get exactly the mobile layout. Every screen was checked with screenshots at both sizes.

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
- **Nothing disappears for good.** The server keeps an **hourly history** (about a month of use). You can restore it from **settings → server sync → history**.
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

1. **The phone you use now** (the GitHub Pages app, with all your data): **life → settings → server sync**. Enter the server address (`https://agenda-xxxxx.ondigitalocean.app`) and your key, then tap **connect**. The server is empty, so your data is uploaded.
2. **The new address on your phone:** open `https://agenda-xxxxx.ondigitalocean.app` in Safari and choose **Share → Add to Home Screen**. In the new app, go to **life → settings → server sync**, enter the key (the address is filled in automatically) and tap **connect**. It loads everything from the server.
3. **Laptop:** open the same address in your browser, then **settings → server sync**, enter the key and connect. A dot next to "settings" in the sidebar shows the sync status.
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

**What Claude can do:** see today and the coming week, read any range of days, add / change / tick off / move / remove items, set how long one item or many at once take ("everything called wfh or office ends at 17:00 this year") and say what overlaps, set location and kg, mark days off / on call / holiday, read and change goals, birthdays, transactions, repeating items, trips, monthly transfers and the house calculator, add a habit and record a day of it (kept or slipped), move a meal window (with every cost worked out, the same way the app does), replace a whole section for bigger reorganisations, and **undo** its last change (the last 50 are kept).

**Outside the agenda** (when a mailbox or your apps are [connected](#connections)): Claude can also read your inbox the way the app sorted it, open and search mail, save a reply or a new email **to your Drafts** (never send), tidy a message (read, star, done, archive, trash), see how your apps are doing, read a build or live log, look at an app's recent versions, and (with acting switched on) redeploy, restart, cancel a deploy or roll back. That makes "what's waiting in my inbox, and is anything down?" one question in any Claude chat.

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

## What's next

The connections place is built so new kinds plug in: a kind is one `registerKind({...})` in the server with its form fields, its steps, a test, and whatever it feeds (see `server/apps.mjs` and `server/mail.mjs` for the two that exist). Ideas waiting their turn, from most wanted to wildest, are kept in the project notes: GitHub (pull requests and failing checks next to each app), calendar invitations, bank balances into the money page, a watch on any webpage, Nova starting things on its own schedule, and changing an app's size or settings from here.

## Notifications, calendar & daily email

Once a device is connected to your server (**settings → server sync**), the settings page shows notifications, and **advanced** has the calendar link and the daily email. The server does the work, so these arrive even when the app is closed.

### Notifications
Open the app **from the home screen icon**. On iPhone, web apps can only get notifications from there. Then tap **settings → notifications → turn on notifications on this device** and allow them. You can choose:
- **Reminders** for things with a time ("17:00 booking/google social"): at the time, or 10 / 30 / 60 minutes before.
- **Morning briefing by Nova** at a time you pick: a few sentences Nova writes about your day and what to prepare for. Tap it and Nova opens with the briefing, so you can reply ("move the gym to tomorrow"). Today shows it too. The same briefing goes in the daily email. Without `ANTHROPIC_API_KEY` it's the plain summary: how many things today, the first one, birthdays, on-call, trips.
- **Evening check-in with Nova** at a time you pick (default 21:00), on days that had something planned or with a habit still to answer: what's still open, and how many habits (counted, never named). Tap it and Nova asks how the day went. Answer in your own words ("cleaned the flat, skipped the side project, move it to Thursday") and Nova ticks things done or missed and moves what's left, all in one approval card. It's also the **🌙 check-in** button in Nova after 17:00. With Nova’s chat switched off, the same reminder opens today’s list for you to tick off.
- **When a meal window opens** (off until you switch it on): "Time for lunch. Your window runs until 14:00."
- **Weekly review**, Sunday at 19:00: how the week went and what's planned next week.
- **Mail that can't wait:** a new message that needs a reply or has a deadline, an event or a security notice, with Nova's one-line summary. Never for the first look at a mailbox, and at most three at a time.
- **Your apps:** a deploy failed (with the reason, read from its log), an app is down (after two failed checks), an app is back. Tap one and it opens the apps page.
- **New versions:** a deploy went live. It has its own switch, for when you'd rather only hear about trouble.

**send a test** checks the whole chain. Settings are per device, so the phone and laptop can differ.

No setup needed: the server creates its own push keys and keeps them in the database. Times use `APP_TZ` (default `Europe/Amsterdam`).

### Your agenda in Apple Calendar / Google Calendar
**settings → advanced → in your calendar → get my calendar link → add to Calendar** subscribes your phone's Calendar app. It shows your items (timed ones for as long as they take, the rest as all-day), day tags, trips and birthdays, from a month back to a year ahead, with ✅ / ❌ for done and missed.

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
4. In the app: **settings → advanced → daily email → send today's email now**.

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

**Tests** (server): `cd server && npm test` runs the unit tests. With a throwaway database and the stand-in mail server, the same command also runs the end-to-end ones, which start the real server against a pretend DigitalOcean, pretend sites, a pretend Claude and a real IMAP conversation:

```bash
npm i --no-save hoodiecrow-imap
TEST_DATABASE_URL=postgresql://postgres@localhost:5432/agenda_test npm test   # the agenda tables in that database are emptied
```

**Browser checks** (`scripts/checks/`, with their own README) cover what only shows in a browser, against the demo world below: data saved by an older version opens with nothing lost, a device on the new version and one still on the old one share a server without either dropping what the other wrote, a device that updates late doesn't undo what another device already chose, and an item typed one key at a time keeps its spaces.

The tests and the demo below empty the database they are given. To make sure that can never be the real one, they refuse any database whose name doesn't end in `_test` (tests) or `_demo` / `_test` (demo), and neither is ever run by a deploy.

**A whole pretend world** to click around in (this is where the screenshots come from): three DigitalOcean apps (one live, one with a failed deploy, one deploying), two watched sites, a mailbox with nine made-up messages, and a stand-in Nova that knows a few answers. Nothing in it talks to the real internet.

```bash
python3 scripts/demo_data.py /tmp/demo-data.json
cd server && npm i --no-save hoodiecrow-imap
DATABASE_URL=postgresql://postgres@localhost:5432/agenda_demo node test/demo.mjs /tmp/demo-data.json
# in another terminal, from the repo root: BASE=/ npm run dev → life → settings → server sync → key: demo-key-0123456789abcdef
```

In the pretend world the DigitalOcean connection may act, so redeploy, restart and roll back can be tried (a deploy there finishes by itself after about 45 seconds). Add `--read-only` to see the app with acting switched off.

Requires Node 22+. One test loads the app's own habit and meal-window code to hold it against the server's copy; that needs Node 22.18 or later, and older versions skip it.

To try just the planner with fake data, without a server:

```bash
python3 scripts/demo_data.py demo-data.json   # then life → settings → import file
```

**Stack:** React + TypeScript + Vite, `vite-plugin-pwa` (offline service worker + manifest), `idb-keyval` (IndexedDB), `flag-icons` (SVG flags), self-hosted fonts (Commissioner, JetBrains Mono for code). No UI framework. The server (`server/`) is plain Node with three dependencies: `pg`, `web-push` and `imapflow` (mail).

```
src/
  main.tsx            boot: Google redirect handling, load data, daily Drive backup
  App.tsx             the dock (sidebar on desktop) + routing
  nav.ts              the places and how to move between them
  remote.ts           what lives on the server, not in the synced data: connections, apps, mail (kept for offline)
  store.ts            state, persistence (IndexedDB), helpers, streaks
  types.ts            data model
  dates.ts            local-date helpers (weeks start on Monday)
  backup.ts           file export / backup age
  sync.ts             server sync: push / pull, connect, history
  merge.ts            three-way merge used when two devices changed things
  icons.tsx           interface icons (lucide) + the drawn status rings
  stats.ts            numbers for the stats page
  habits.ts  meals.ts habits (days in a row, the month) and meal windows, as plain arithmetic
  drive.ts            Google Drive backup (OAuth redirect, upload, prune, restore)
  ui.tsx              Sheet, NumInput, toast, undo bar, swipe hook
  flags.tsx           flag-icons SVG flags, country list, emoji ↔ code, travel places
  travel.ts           visits, cities, days away, next trip
  world-map.json      simplified world map (generated, loaded only on the map view)
  styles/base.css     design tokens and the shared parts (shell, dock, buttons, cards, sheets)
  styles/screens.css  needs you, life, inbox, apps, connections
  styles/hud.css      the console: the core and its dial, the readings, bracketed panels, the big words
  styles.css          the agenda's own screens
  desktop.css         everything from 900 px up
  views/
    Today.tsx  Calendar.tsx (week, month, day card, kg chart)  DayEditor.tsx
    Goals.tsx  Money.tsx  House.tsx  Travel.tsx  Data.tsx  Sync.tsx
    Inbox.tsx  Apps.tsx  Connections.tsx  Life.tsx  Core.tsx (the core, its dial, the readings)  Hero.tsx (rings and badges)
    Habits.tsx (the page and Today's check-in)  Meals.tsx (the strip under the core, the editor)
server/
  server.mjs          sync API (Postgres): /api/health, /api/state, /api/snapshots
  features.mjs        notifications (web push), calendar feed (.ics), daily email (Resend)
  vault.mjs           connections: the kinds, testing, and secrets encrypted at rest
  apps.mjs            mission control: DigitalOcean apps, uptime checks, logs, costs, alerts
  appops.mjs          acting on an app: redeploy, restart, cancel, roll back; the switch, the limit, the log
  why.mjs             why a deploy failed, from its log
  do.mjs  ai.mjs      the DigitalOcean API, and one small question to Claude
  mail.mjs            the mailbox over IMAP: sync, sorting with Claude, drafts
  mcp.mjs             the Claude connector, and the tools Nova shares with it
  kv.mjs              a small key → JSON store in Postgres
  test/               unit and end-to-end tests, and the pretend world (demo.mjs)
  brief.mjs           Nova writing on its own: the morning briefing
  agenda.mjs          reading the data on the server: day items, summaries, iCalendar
  habits.mjs          habits and meal windows on the server (the same arithmetic as the app; a test holds the two together)
  talk.mjs            talking to Nova from an iPhone Shortcut
  times.mjs           times and lengths of items, and what overlaps what (used by the app too)
  quickadd.mjs        plain-language quick add + emoji learning (used by the ⌘K command bar)
.do/
  app.yaml            DigitalOcean App Platform spec (web + api + database)
scripts/
  xlsx_to_import.py   Google Sheet (.xlsx) → import JSON
  demo_data.py        fake dataset for screenshots / trying it out
  checks/             browser checks against the demo world (stored data, sync between devices and versions, typing)
  travel_to_import.py Travel Log sheet (.xlsx) → travel import JSON
  build_world_map.mjs @svg-maps/world → src/world-map.json
  make_icon.py        draws the app icon (the core inside its dial) at every size it is needed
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
3. Move the JSON to the phone (Files / AirDrop), then **life → settings → import file**.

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
| Mailbox: "the mail server did not accept that address and app password" | Paste the 16-letter **app password**, not your normal one. It needs 2-Step Verification, and a work or school Google account may not allow app passwords at all. |
| DigitalOcean: connected, but an app is missing | The token only sees the team it was made in. Make a token inside the other team and add it as a second connection. |
| DigitalOcean: no CPU or memory, databases or bill | The token is missing read for `monitoring`, `database` or `billing`. Make a new one with those ticked and replace the connection. |
| An action answers "this token is not allowed to change apps" | The token is read-only. Make one with **update** for `app` (or full access), then replace the connection: remove it and add it again with the new token. |
| Pushes don't deploy any more | The app is held on an earlier version after a rollback. Open it under apps and choose **keep this version** or **undo the rollback**. |
| "Can't roll back: that version is further back than this app's plan can roll back to" | DigitalOcean only keeps a few earlier versions, depending on the plan. Pick a newer one, or redeploy the commit you want. |
| A connection says "the sync key changed" | `SYNC_TOKEN` changed since it was saved, so its secret can no longer be read. Remove it and connect it again. |
| An app shows "down" but opens fine for you | The check runs from your server: something may block it there (a firewall, a login wall answering 5xx). Anything under 500 counts as answering. |
