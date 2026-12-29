// When a thing is, how long it takes, and what it overlaps. One copy, used by the server and by the app
// (like quickadd.mjs), so a reminder, the Claude connector and the screens can't disagree.

const TIME_RE = /(^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/;
/** "19:30 haircut" → { mins, label: '19:30', rest: 'haircut' }: the first hh:mm in the text, and the text without it. */
export function timeOf(text) {
  const m = TIME_RE.exec(text || '');
  if (!m) return null;
  const h = Number(m[2]), mi = Number(m[3]);
  const start = m.index + m[1].length;
  const rest = (text.slice(0, start) + text.slice(start + m[2].length + 3)).replace(/\s{2,}/g, ' ').trim();
  return { mins: h * 60 + mi, label: `${String(h).padStart(2, '0')}:${m[3]}`, rest };
}

// ---------- how long it takes ----------

/** What a new thing takes until told otherwise: an hour. */
export const DEFAULT_DUR = 60;
/** The minutes you can pick next to the hours. */
export const MINUTE_STEPS = [0, 15, 30, 45];
/** 23 h 45 min: less than a day, so a thing only ever reaches into the day after. */
export const MAX_DUR = 23 * 60 + 45;
/**
 * Lengths exist from this day on. A thing without one (planned before they existed, or added by a device still on
 * an older version) counts as an hour from here on, and as nothing on the days before.
 */
export const DUR_FROM = '2026-12-30';

/** A length you can pick: whole quarters of an hour, under a day. */
export const validDur = (n) => Number.isInteger(n) && n >= 0 && n <= MAX_DUR && n % 15 === 0;

/** Minutes a slot on `date` takes. */
export const durOf = (slot, date) =>
  Number.isInteger(slot?.dur) && slot.dur >= 0 && slot.dur < 1440 ? slot.dur : date >= DUR_FROM ? DEFAULT_DUR : 0;

/** 90 → "1 h 30 min", 45 → "45 min", 0 → "0 min". */
export const durText = (n) => {
  const h = Math.floor(n / 60), m = n % 60;
  return [h ? `${h} h` : '', m || !h ? `${m} min` : ''].filter(Boolean).join(' ');
};

/** Minutes since midnight → "18:00". Past midnight it starts again at 00:00. */
export const clock = (mins) => {
  const m = ((mins % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// ---------- what gets in the way of what ----------

const shift = (date, n) => {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Everything still to do with a time on a day, as minutes from the midnight that `off` days later is 0. */
const spans = (days, date, off) => (days?.[date]?.slots || []).flatMap((sl, i) => {
  const t = sl?.status === 'pending' ? timeOf(sl.text) : null;
  if (!t) return [];
  const from = t.mins + off * 1440;
  return [{ date, i, text: t.rest || sl.text, from, to: from + durOf(sl, date) }];
});

/** Do two stretches share any time? One that ends as the other starts doesn't; a moment (no length) inside one does. */
const meet = (a, b) => (a.from < b.to && b.from < a.to)
  || (a.from === a.to && a.from >= b.from && a.from < b.to)
  || (b.from === b.to && b.from >= a.from && b.from < a.to);

/**
 * What the things on a day overlap: slot index → the others, in time order. Only things still to do count: what is
 * done or missed is out of the way. The day before and the day after are looked at too, for what runs past midnight.
 */
export function overlapsOn(days, date) {
  const all = [spans(days, shift(date, -1), -1), spans(days, date, 0), spans(days, shift(date, 1), 1)].flat();
  const out = new Map();
  for (const a of all) {
    if (a.date !== date) continue;
    const hits = all.filter((b) => b !== a && meet(a, b)).sort((x, y) => x.from - y.from || x.i - y.i);
    if (hits.length) out.set(a.i, hits.map((b) => ({ date: b.date, i: b.i, text: b.text, from: clock(b.from), to: clock(b.to) })));
  }
  return out;
}

// ---------- devices still on an older version ----------

/**
 * A version of the app from before lengths existed drops them from every slot it loads, and then saves the whole
 * agenda. So a copy that comes from one gets them back from the copy it replaces: per day, for the same text first,
 * then for the same words at another time.
 */
export function keepDurs(next, prev) {
  const words = (sl) => (timeOf(sl.text)?.rest ?? sl.text).trim();
  for (const [date, day] of Object.entries(next?.days || {})) {
    const had = (prev?.days?.[date]?.slots || []).filter((sl) => sl?.text && sl.dur !== undefined);
    if (!had.length || !Array.isArray(day?.slots)) continue;
    const bare = day.slots.filter((sl) => sl?.text && sl.dur === undefined);
    for (const same of [(a, b) => a.text === b.text, (a, b) => words(a) === words(b)]) {
      for (const sl of bare) {
        if (sl.dur !== undefined) continue;
        const k = had.findIndex((x) => same(x, sl));
        if (k >= 0) sl.dur = had.splice(k, 1)[0].dur;
      }
    }
  }
  return next;
}
