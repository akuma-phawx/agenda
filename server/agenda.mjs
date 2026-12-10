// Reading the app's data on the server: what's on a day, a short summary, and an iCalendar feed.
// Mirrors the app's own rules (times like "19:30" inside an item, birthdays, day tags).

/** The app's time zone (the server machine's own zone is usually UTC). */
export const TZ = process.env.APP_TZ || 'Europe/Amsterdam';

/** Date (YYYY-MM-DD), minutes since midnight and weekday (0 = Monday) right now, in the app's time zone. */
export function localNow(at = new Date(), tz = TZ) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
      .formatToParts(at).map((x) => [x.type, x.value]),
  );
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute), weekday: wd };
}

export const addDays = (iso, n) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const TIME_RE = /(^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/;
/** "19:30 haircut" → { mins, label: '19:30', rest: 'haircut' } */
export function timeOf(text) {
  const m = TIME_RE.exec(text || '');
  if (!m) return null;
  const h = Number(m[2]), mi = Number(m[3]);
  const start = m.index + m[1].length;
  const rest = (text.slice(0, start) + text.slice(start + m[2].length + 3)).replace(/\s{2,}/g, ' ').trim();
  return { mins: h * 60 + mi, label: `${String(h).padStart(2, '0')}:${m[3]}`, rest };
}

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pad = (n) => String(n).padStart(2, '0');
const bdayIn = (b, y) => `${y}-${pad(b.month)}-${pad(b.month === 2 && b.day === 29 && !isLeap(y) ? 28 : b.day)}`;
export const birthdaysOn = (s, iso) => (s.birthdays || []).filter((b) => bdayIn(b, Number(iso.slice(0, 4))) === iso);
const turns = (b, iso) => (b.year ? Number(iso.slice(0, 4)) - b.year : null);

/** Planned things on a day, untimed first, then by time. */
export function dayItems(s, date) {
  const slots = s.days?.[date]?.slots || [];
  return slots
    .map((sl, i) => ({ ...sl, i, t: timeOf(sl.text) }))
    .filter((x) => x.text && x.text.trim())
    .sort((a, b) => (a.t?.mins ?? -1) - (b.t?.mins ?? -1) || a.i - b.i);
}

export const hasMark = (s, kind, date) => (s.marks?.[kind] || []).includes(date);

const regionName = (code) => {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.slice(0, 2).toUpperCase()) || code; } catch { return code; }
};

/** What today looks like, as notification / email text. */
export function daySummary(s, date) {
  const items = dayItems(s, date);
  const todo = items.filter((x) => x.status === 'pending');
  const first = todo.find((x) => x.t);
  const lines = [];
  if (hasMark(s, 'oncall', date)) lines.push('🚨 on call today');
  if (hasMark(s, 'holiday', date)) lines.push('🎉 holiday');
  else if (hasMark(s, 'off', date)) lines.push('🏖 day off');
  for (const b of birthdaysOn(s, date)) lines.push(`🎂 ${b.name}'s birthday${turns(b, date) ? ` (turns ${turns(b, date)})` : ''}`);
  const trip = (s.travel?.trips || []).find((t) => t.from === date);
  if (trip) lines.push(`✈️ ${trip.cities || regionName(trip.country)} trip starts`);
  const title = !items.length ? 'Nothing planned today' : `${todo.length} thing${todo.length === 1 ? '' : 's'} today`;
  const body = [
    first ? `first: ${first.t.label} ${first.t.rest}` : todo[0] ? `on the list: ${todo.map((x) => x.text).slice(0, 3).join(', ')}` : items.length ? 'all done already 👑' : 'a free day: plan something?',
    ...lines,
  ].join('\n');
  return { title, body, items, lines };
}

/** How last week went (Monday → Sunday ending on `sunday`). */
export function weekSummary(s, sunday) {
  let done = 0, total = 0, perfect = 0;
  for (let i = 0; i < 7; i++) {
    const items = dayItems(s, addDays(sunday, -i));
    if (!items.length) continue;
    const n = items.filter((x) => x.status === 'done').length;
    done += n; total += items.length;
    if (n === items.length) perfect++;
  }
  const next = Array.from({ length: 7 }, (_, i) => addDays(sunday, i + 1)).reduce((a, d) => a + dayItems(s, d).length, 0);
  return {
    title: total ? `Your week: ${Math.round((done / total) * 100)}% done` : 'Plan your week',
    body: total ? `${done}/${total} things · ${perfect} perfect day${perfect === 1 ? '' : 's'}${perfect ? ' 👑' : ''}\n${next} planned for next week. Tap to review.` : `${next} things planned for next week so far.`,
  };
}

// ---------- iCalendar ----------

const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** RFC 5545 folds lines at 75 octets. */
function fold(line) {
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}
const ymd = (iso) => iso.replace(/-/g, '');
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const STATUS_MARK = { done: '✅ ', missed: '❌ ' };

/** Everything from 30 days ago to a year ahead as an .ics calendar (read-only subscription). */
export function buildIcs(s, today, { tz = TZ, name = 'Agenda', minutes = 30 } = {}) {
  const now = stamp();
  const ev = [];
  const add = (uid, props) => ev.push(['BEGIN:VEVENT', `UID:${uid}@agenda`, `DTSTAMP:${now}`, ...props, 'END:VEVENT']);
  const allDay = (from, toIncl) => [`DTSTART;VALUE=DATE:${ymd(from)}`, `DTEND;VALUE=DATE:${ymd(addDays(toIncl, 1))}`, 'TRANSP:TRANSPARENT'];
  const from = addDays(today, -30), to = addDays(today, 365);

  for (const [date, day] of Object.entries(s.days || {})) {
    if (date < from || date > to) continue;
    for (const x of dayItems(s, date)) {
      const summary = (STATUS_MARK[x.status] || '') + (x.t ? x.t.rest || x.text : x.text);
      const uid = `${ymd(date)}-${x.i}-${Buffer.from(x.text).toString('base64url').slice(0, 16)}`;
      if (x.t) {
        const h = Math.floor(x.t.mins / 60), m = x.t.mins % 60;
        const end = Math.min(x.t.mins + minutes, 23 * 60 + 59);
        add(uid, [
          `DTSTART;TZID=${tz}:${ymd(date)}T${pad(h)}${pad(m)}00`,
          `DTEND;TZID=${tz}:${ymd(date)}T${pad(Math.floor(end / 60))}${pad(end % 60)}00`,
          `SUMMARY:${esc(summary)}`,
        ]);
      } else {
        add(uid, [...allDay(date, date), `SUMMARY:${esc(summary)}`]);
      }
    }
    void day;
  }
  // day tags, as runs (5 days off in a row = one event)
  const MARK = { oncall: '🚨 on call', off: '🏖 day off', holiday: '🎉 holiday' };
  for (const [kind, label] of Object.entries(MARK)) {
    const dates = [...new Set(s.marks?.[kind] || [])].filter((d) => d >= from && d <= to).sort();
    for (let i = 0; i < dates.length;) {
      let j = i;
      while (j + 1 < dates.length && dates[j + 1] === addDays(dates[j], 1)) j++;
      add(`${kind}-${ymd(dates[i])}`, [...allDay(dates[i], dates[j]), `SUMMARY:${esc(label)}`]);
      i = j + 1;
    }
  }
  for (const t of s.travel?.trips || []) {
    if (t.to < from || t.from > to) continue;
    add(`trip-${t.id}`, [...allDay(t.from, t.to), `SUMMARY:${esc(`✈️ ${t.cities || regionName(t.country)}`)}`, ...(t.note ? [`DESCRIPTION:${esc(t.note)}`] : [])]);
  }
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    for (const b of s.birthdays || []) {
      const d = bdayIn(b, y);
      if (d < from || d > to) continue;
      add(`bday-${b.id}-${y}`, [...allDay(d, d), `SUMMARY:${esc(`🎂 ${b.name}${turns(b, d) ? ` turns ${turns(b, d)}` : ''}`)}`]);
    }
  }

  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//agenda//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(name)}`, `X-WR-TIMEZONE:${tz}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
    ...ev.flat(), 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
