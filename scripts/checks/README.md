# Browser checks

The server tests (`cd server && npm test`) cover the server. These cover what only shows in a browser: the app's own
storage, the sync between devices, what happens when a phone still runs the version before, and typing. Run the ones that fit
a change before merging it. Each prints what it checks and ends with `ALL GOOD` or `SOMETHING FAILED`.

They use made-up data only: the demo world (`server/test/demo.mjs`), which refuses any database not ending in `_demo`.

## Once

```bash
pip install playwright        # and either: playwright install chromium, or CHROME=/path/to/chrome when running
cd server && npm i --no-save hoodiecrow-imap
```

## Each time

```bash
python3 scripts/demo_data.py /tmp/demo-data.json
cd server && DATABASE_URL=postgresql://postgres@localhost:5432/agenda_demo node test/demo.mjs /tmp/demo-data.json
npm run dev -- --host 127.0.0.1 --port 5173       # in another terminal, from the repo root
```

**Restart the demo world before every check.** Starting it resets its database, and each check expects that.

| check | what it proves | also needs |
| --- | --- | --- |
| `old_data.py` | data saved before a change opens with nothing lost; backups go out and come back in | nothing (it uses no server) |
| `two_versions.py` | a device on this version and one on the version before share a server, and neither drops what the other wrote | the version before, served on port 5174 |
| `update.py` | a device updating to this version does not undo what another device already chose | both builds; port 5174 free |
| `nova_chat.py` | with Nova's chat switched off, nothing opens a conversation or calls Claude, and it comes back | |
| `nova_tools.py` | Nova's tools for habits and meal windows, through their approval cards | |
| `daily_checks.py` | daily checks tick and untick inside the day, on earlier days too, reach the server, and stop at five | |
| `item_text.py` | an item typed one key at a time keeps its spaces, with a time and without one, in the box and in what is saved | |
| `late_lengths.py` | a device that loaded the agenda on a version from before lengths and then updates: the lengths stay, on it and on the server | `OLD_DIST` from d759d39 or earlier, and this version's build |
| `durations.py` | the length picker, the warning when two things overlap (and none when one ends as the next starts), and that a length survives retyping, moving, quick add and repeats | |
| `money_rule.py` | accounts and items get a category, percentages save only at 100%, no amount changes; and the two flags in the day editor | |

The version before, for `two_versions.py` and `update.py`:

```bash
git worktree add /tmp/old main                    # or the commit that is live
(cd /tmp/old && npm ci && BASE=/ npx vite build --outDir /tmp/old-dist --emptyOutDir)
BASE=/ npx vite build --outDir /tmp/new-dist --emptyOutDir                  # this version, for update.py
BASE=/ npx vite preview --outDir /tmp/old-dist --port 5174 --host 127.0.0.1   # for two_versions.py only; stop it before update.py
```

Addresses can be changed with `APP_URL`, `API_URL`, `OLD_URL`, `OLD_DIST`, `NEW_DIST` and `DEMO_DATA`.

## When a box you type into changes

`item_text.py` exists because of a real mistake too: an item with a time showed its words as they are saved, with no
space at the end, so each space typed after a word was taken away at once and the words ran together. No check
typed into that box, and one that puts the whole text in at once (`fill`) would have passed all the same: a keyboard
adds one character at a time. Type into a box one key at a time (`page.keyboard.type`), spaces included, and read
back what the box shows.

## When the data changes

`update.py` exists because of a real mistake: a new version filled in standard meal windows on a device, the sync
took them for changes made there, and they replaced what another device had chosen. When a change adds something the
app fills in by itself, add it to `update.py` (have device A change it before device B updates) and to `old_data.py`.
