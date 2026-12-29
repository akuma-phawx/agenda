// Plain-language "quick add", used by the app's quick add box.
//
//   parseQuick('dinner with Nikos friday 20:00', { today: '2026-12-10', history })
//   → { date: '2026-12-11', time: '20:00', text: 'dinner with nikos', emoji: '🍽️', full: '🍽️ 20:00 dinner with nikos', … }
//
// Emoji: learned from your own items first ("💪 19:00 workout" → a new "workout" gets 💪),
// then a built-in list, so it matches how you already write things.

import { validDur } from './times.mjs';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const WD = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

const pad = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const addDays = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (date) => (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday
const valid = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
/** The next time this month/day comes round (today counts). */
const upcoming = (today, m, d) => {
  const y = Number(today.slice(0, 4));
  for (const yy of [y, y + 1]) if (valid(yy, m, d) && iso(yy, m, d) >= today) return iso(yy, m, d);
  return null;
};

// ---------- emoji ----------

/** Leading emoji of an item ("💪 19:00 workout" → "💪"), if any. */
export const leadingEmoji = (text) => {
  const m = /^\s*((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍(?:\p{Extended_Pictographic}|\p{Emoji_Component})|\p{Emoji_Modifier}|\p{Regional_Indicator})*️?)/u.exec(text || '');
  return m ? m[1] : null;
};

const STOP = new Set('the a an to with and for at on in of my me i go get do be is it this that some from by up out new have has need want'.split(' '));
const words = (text) => (text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-zͰ-Ͽ]{3,}/g) || []).filter((w) => !STOP.has(w));

/** A built-in fallback for words you haven't used yet. Order matters a little: first match wins ties. */
const DICT = [
  ['💪', 'gym workout training lift lifting weights crossfit hristov pt'], ['🏃', 'run running jog jogging marathon'], ['🧗', 'bouldering climbing climb'],
  ['🏊', 'swim swimming pool'], ['🧘', 'yoga stretch stretching meditate meditation pilates'], ['🚴', 'bike cycling ride spinning'], ['🚶', 'walk walking hike hiking'],
  ['⚽', 'football soccer futsal'], ['🎾', 'tennis padel squash'], ['🏀', 'basketball'],
  ['🍽️', 'dinner restaurant'], ['🥪', 'lunch'], ['🥐', 'breakfast brunch'], ['☕', 'coffee cafe'], ['🍺', 'beer beers pub borrel'], ['🍷', 'wine'], ['🍹', 'drinks cocktails'],
  ['🍳', 'cook cooking bake baking'], ['🛒', 'groceries grocery shopping supermarket albert jumbo lidl'], ['🍕', 'pizza'], ['🍣', 'sushi'],
  ['🦷', 'dentist teeth invisalign orthodontist'], ['👨‍⚕️', 'doctor huisarts appointment physio checkup clinic laser hospital'], ['💊', 'medication meds pills pharmacy'],
  ['💇', 'haircut barber hair hairdresser'], ['💅', 'nails manicure'], ['🧖', 'spa massage sauna'],
  ['💻', 'wfh code coding laptop deploy mybookink develop programming'], ['🏢', 'office'], ['💼', 'meeting work interview client standup'], ['📞', 'call phone ring'],
  ['📧', 'email mail inbox'], ['📅', 'plan planning schedule dates calendar'], ['📝', 'write notes todo list'], ['📚', 'study learn course class lesson exam'], ['📖', 'read reading book'],
  ['✈️', 'flight fly airport plane schiphol'], ['🚆', 'train ns'], ['🚗', 'drive car rental'], ['🧳', 'pack packing trip luggage'], ['🏨', 'hotel checkin checkout airbnb'],
  ['🎂', 'birthday bday'], ['🎉', 'party celebrate'], ['🎊', 'social event drinks'], ['🎁', 'gift gifts present presents'], ['❤️', 'date'],
  ['🎬', 'movie cinema film netflix'], ['🎸', 'concert gig festival band'], ['🎵', 'music piano guitar'], ['🎮', 'game gaming playstation'], ['🖼️', 'museum gallery exhibition'],
  ['🧹', 'clean cleaning hoover vacuum tidy'], ['🧺', 'laundry washing'], ['🔧', 'fix repair plumber ikea assemble'], ['📦', 'package parcel post pickup return delivery'],
  ['🏠', 'house home apartment viewing bezichtiging mortgage hypotheek makelaar'], ['🔑', 'keys'], ['🪴', 'plants water garden'],
  ['💶', 'pay payday salary bills bill invoice tax taxes bank money transfer budget digitalocean subscription rent'], ['🧾', 'receipt receipts declaration'],
  ['🐶', 'dog vet walkies'], ['👶', 'baby babysit'], ['👨‍👩‍👧', 'family parents mom mum dad'], ['🫂', 'friends friend catchup'],
  ['🎨', 'draw drawing paint painting design'], ['📸', 'photo photos photoshoot'], ['🪡', 'tattoo'], ['✂️', 'cut'], ['💤', 'sleep nap rest'],
];
const DICT_MAP = new Map();
for (const [e, ws] of DICT) for (const w of ws.split(' ')) if (!DICT_MAP.has(w)) DICT_MAP.set(w, e);

/** Word → emoji counts from items you already have. */
export function learnEmoji(history) {
  const map = new Map(); // word → Map(emoji → n)
  for (const text of history || []) {
    const e = leadingEmoji(text);
    if (!e) continue;
    for (const w of new Set(words(text.slice(e.length)))) {
      const m = map.get(w) ?? new Map();
      m.set(e, (m.get(e) ?? 0) + 1);
      map.set(w, m);
    }
  }
  return map;
}

/** Best emoji first: your own habits, then the built-in list, then a plain pin. */
export function emojiFor(text, learned) {
  // Names ("Alex", "Nikos") say who, not what: they don't pick the emoji.
  const names = new Set((text.match(/(?:^|\s)\p{Lu}\p{Ll}+/gu) || []).map((w) => w.trim().toLowerCase()));
  const ws = words(text).filter((w) => !names.has(w));
  const score = new Map();
  const bump = (e, n) => score.set(e, (score.get(e) ?? 0) + n);
  for (const w of ws) {
    let m = learned?.get(w);
    let weight = 1;
    if (!m && learned && w.length >= 4) { // "workouts" ↔ "workout"
      for (const [k, v] of learned) if (k.length >= 4 && (k.startsWith(w) || w.startsWith(k))) { m = v; weight = 0.6; break; }
    }
    if (m) {
      const total = [...m.values()].reduce((a, b) => a + b, 0);
      // Your own habits outweigh the list, once you've used a word at least twice.
      const trust = total >= 2 ? 2 : 0.8;
      for (const [e, n] of m) bump(e, trust * weight * (n / total));
    }
    const d = DICT_MAP.get(w) ?? (w.endsWith('s') ? DICT_MAP.get(w.slice(0, -1)) : undefined);
    if (d) bump(d, 1);
  }
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([e]) => e);
  return ranked.length ? ranked : ['📌'];
}

// ---------- dates & times ----------

/**
 * Read a date and a time out of a sentence and return what's left as the item's text.
 * opts.today (YYYY-MM-DD) and opts.nowMins (minutes since midnight) are "now" in your time zone.
 */
export function parseQuick(input, opts = {}) {
  const today = opts.today;
  let s = ` ${String(input || '').trim()} `;
  let date = null, time = null, dur = null, dateWords = '';
  const cut = (re, fn) => {
    const m = re.exec(s);
    if (!m) return false;
    const r = fn(m);
    if (r === false) return false;
    dateWords ||= m[0].trim();
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    return true;
  };
  const setDate = (d) => { if (!d || date) return false; date = d; return true; };

  // dictation sometimes spells numbers out: "six pm", "half past seven", "eight o'clock"
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const NW = Object.keys(NUM).join('|');
  s = s
    .replace(new RegExp(`\\bhalf\\s+past\\s+(${NW}|\\d{1,2})(\\s*(?:a\\.?m\\.?|p\\.?m\\.?))?`, 'gi'), (_, h, ap) => `${NUM[h.toLowerCase()] ?? h}:30${ap ?? ''}`)
    .replace(new RegExp(`\\b(${NW})(\\s*(?:a\\.?m\\.?|p\\.?m\\.?|o'?clock))`, 'gi'), (_, h, rest) => `${NUM[h.toLowerCase()]}${rest}`)
    .replace(/\b(\d{1,2})\s*o'?clock\b/gi, (_, h) => `at ${h}`);

  // keep an emoji you typed yourself
  const own = leadingEmoji(s);
  if (own) s = s.replace(own, ' ');

  // --- time first ("18.00" is a time, not a date)
  const setTime = (h, m, ap) => {
    h = Number(h); m = Number(m || 0);
    if (ap) { ap = ap.toLowerCase().replace(/\./g, ''); if (h === 12) h = 0; if (ap.startsWith('p')) h += 12; }
    if (h > 23 || m > 59) return false;
    time = `${pad(h)}:${pad(m)}`;
    return true;
  };
  // --- how long, before the time: "for 2h" is a length, a plain "18h" is a time. Only what the app can hold
  // (quarters of an hour, under a day); anything else stays in the words.
  const setDur = (n) => { n = Math.round(n); if (!validDur(n) || n === 0) return false; dur = n; return true; };
  const A = '(\\d{1,3}(?:[.,]\\d{1,2})?|an?|' + NW + ')', E = '(?=[\\s,.!?]|$)';
  const count = (x) => (/^an?$/i.test(x) ? 1 : NUM[x.toLowerCase()] ?? Number(x.replace(',', '.')));
  const quiet = dateWords; // cut() notes the first words it takes as the date's: a length isn't one
  cut(new RegExp(`\\sfor\\s+${A}\\s*(?:h|hrs?|hours?)\\s*(?:and\\s+)?(?:a\\s+half|(\\d{1,2})\\s*(?:m|mins?|minutes?)?)${E}`, 'i'), (m) => setDur(count(m[1]) * 60 + (m[2] ? Number(m[2]) : 30))) ||
    cut(new RegExp(`\\sfor\\s+(${NW}|\\d{1,2})\\s+and\\s+a\\s+half\\s+hours?${E}`, 'i'), (m) => setDur(count(m[1]) * 60 + 30)) ||
    cut(new RegExp(`\\sfor\\s+(?:half\\s+an\\s+hour|a\\s+half\\s+hour)${E}`, 'i'), () => setDur(30)) ||
    cut(new RegExp(`\\sfor\\s+${A}\\s*(?:h|hrs?|hours?)${E}`, 'i'), (m) => setDur(count(m[1]) * 60)) ||
    cut(new RegExp(`\\sfor\\s+${A}\\s*(?:m|mins?|minutes?)${E}`, 'i'), (m) => setDur(count(m[1]))) ||
    cut(new RegExp(`\\s(?:from\\s+)?([01]?\\d|2[0-3]):([0-5]\\d)\\s*(?:-|–|to|until|till)\\s*([01]?\\d|2[0-3]):([0-5]\\d)${E}`, 'i'), (m) => {
      const from = Number(m[1]) * 60 + Number(m[2]), to = Number(m[3]) * 60 + Number(m[4]);
      return setDur((to - from + 1440) % 1440) && setTime(m[1], m[2]);
    });
  dateWords = quiet;
  if (!time) cut(/\s(?:at\s+|@\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)\s*(a\.?m\.?|p\.?m\.?)?(?=[\s,.!?]|$)/i, (m) => setTime(m[1], m[2], m[3])) ||
    cut(/\s(?:at\s+|@\s*)?(1[0-2]|0?[1-9])\s*(a\.?m\.?|p\.?m\.?)(?=[\s,.!?]|$)/i, (m) => setTime(m[1], 0, m[2])) ||
    cut(/\s(?:at\s+)?([01]?\d|2[0-3])h(?=[\s,.!?]|$)/i, (m) => setTime(m[1], 0)) ||
    cut(/\s(?:at\s+)?noon(?=[\s,.!?]|$)/i, () => setTime(12, 0)) ||
    cut(/\s(?:at\s+)?midnight(?=[\s,.!?]|$)/i, () => setTime(0, 0)) ||
    // "at 6" with no minutes: 1–6 means evening (dinner at 6), 7–11 morning, 12+ as is
    cut(/\sat\s+([01]?\d|2[0-3])(?=[\s,.!?]|$)(?!\s*(?:days?|weeks?|%))/i, (m) => { const h = Number(m[1]); return setTime(h >= 1 && h <= 6 ? h + 12 : h, 0); });

  // --- dates
  if (today) {
    const y = Number(today.slice(0, 4));
    cut(/\s(?:on\s+)?(\d{4})-(\d{2})-(\d{2})(?=[\s,.!?]|$)/, (m) => valid(+m[1], +m[2], +m[3]) && setDate(iso(+m[1], +m[2], +m[3]))) ||
      cut(/\s(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=[\s,.!?]|$)/, (m) => {
        const d = +m[1], mo = +m[2], yy = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
        return yy ? valid(yy, mo, d) && setDate(iso(yy, mo, d)) : setDate(upcoming(today, mo, d));
      }) ||
      cut(new RegExp(`\\s(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${MON})(?:\\s+(\\d{4}))?(?=[\\s,.!?]|$)`, 'i'), (m) => {
        const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
        return m[3] ? valid(+m[3], mo, +m[1]) && setDate(iso(+m[3], mo, +m[1])) : setDate(upcoming(today, mo, +m[1]));
      }) ||
      cut(new RegExp(`\\s(?:on\\s+)?(${MON})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?=[\\s,.!?]|$)`, 'i'), (m) => {
        const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
        return m[3] ? valid(+m[3], mo, +m[2]) && setDate(iso(+m[3], mo, +m[2])) : setDate(upcoming(today, mo, +m[2]));
      }) ||
      cut(/\s(?:the\s+)?day\s+after\s+tomorrow(?=[\s,.!?]|$)/i, () => setDate(addDays(today, 2))) ||
      cut(/\s(?:tomorrow|tmrw|tmr|tomorow)(?:\s+(?:morning|afternoon|evening|night))?(?=[\s,.!?]|$)/i, () => setDate(addDays(today, 1))) ||
      cut(/\s(?:today|tonight|this\s+(?:morning|afternoon|evening))(?=[\s,.!?]|$)/i, () => setDate(today)) ||
      cut(/\sin\s+(a|an|one|two|three|four|five|six|seven|\d{1,3})\s+(days?|weeks?)(?=[\s,.!?]|$)/i, (m) => {
        const n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[m[1].toLowerCase()] ?? Number(m[1]);
        return setDate(addDays(today, n * (m[2].toLowerCase().startsWith('w') ? 7 : 1)));
      }) ||
      cut(/\snext\s+week(?=[\s,.!?]|$)/i, () => setDate(addDays(today, 7 - weekday(today)))) ||
      cut(new RegExp(`\\s(?:on\\s+)?(next|this|coming)?\\s*(${WD})(?=[\\s,.!?]|$)`, 'i'), (m) => {
        const wd = DAYS.indexOf(m[2].slice(0, 3).toLowerCase());
        let n = (wd - weekday(today) + 7) % 7; // today counts
        if (m[1]?.toLowerCase() === 'next') n = n === 0 ? 7 : n + (n <= 2 ? 7 : 0); // "next friday" said on Wednesday = a week later
        return setDate(addDays(today, n));
      }) ||
      cut(/\s(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)(?=[\s,.!?]|$)/i, (m) => {
        // "on the 15th": this month if it's still coming, otherwise next month
        const d = +m[1], mo = Number(today.slice(5, 7));
        const here = valid(y, mo, d) && iso(y, mo, d) >= today ? iso(y, mo, d) : null;
        const nm = mo === 12 ? [y + 1, 1] : [y, mo + 1];
        return setDate(here ?? (valid(nm[0], nm[1], d) ? iso(nm[0], nm[1], d) : null));
      });
  }

  // without a date, a time that already passed today means tomorrow
  const explicitDate = !!date;
  if (!date && today) date = time && opts.nowMins != null && toMins(time) <= opts.nowMins ? addDays(today, 1) : today;

  // --- clean up what's left
  let text = s
    .replace(/^\s*(?:please\s+)?(?:remind\s+me\s+to|remind\s+me|add|i\s+have\s+to|i\s+need\s+to|i\s+have|i\s+should|need\s+to|have\s+to|schedule|put)\s+/i, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/^(?:at|on|in|for|by|to|and|,)\s+/i, '').replace(/\s+(?:at|on|in|for|by|to|and|,)$/i, '')
    .replace(/[\s,.!?]+$/, '').trim();
  // phone keyboards capitalise the first word; your items are lowercase ("Gym" → "gym", "NS train" stays)
  if (/^[A-Z][a-z]/.test(text)) text = text[0].toLowerCase() + text.slice(1);

  const choices = own ? [own] : emojiFor(text, opts.learned ?? (opts.history ? learnEmoji(opts.history) : null));
  const emoji = choices[0];
  return { date, time, dur, text, emoji, choices: own ? [own] : choices.slice(0, 5), explicitDate, dateWords, full: compose(emoji, time, text) };
}

const toMins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** How items are written: "💪 19:00 workout". */
export const compose = (emoji, time, text) => [emoji, time, text].filter(Boolean).join(' ');
