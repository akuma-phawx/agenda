const pad = (n: number) => String(n).padStart(2, '0');

export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d || 1);
};

export const today = () => iso(new Date());

/** The agenda starts here: nothing earlier is shown or kept. */
export const START = '2026-12-01';
export const clampStart = (d: string) => (d < START ? START : d);

export const addDays = (s: string, n: number) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return iso(d);
};

/** Monday of the week containing s. */
export const weekStart = (s: string) => {
  const d = parse(s);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  return iso(d);
};

export const monthKey = (s: string) => s.slice(0, 7);

export const addMonths = (key: string, n: number) => {
  const d = parse(key + '-01');
  d.setMonth(d.getMonth() + n);
  return iso(d).slice(0, 7);
};

/** 6x7 grid of ISO dates starting on the Monday before the 1st. */
export const monthGrid = (key: string) => {
  const start = weekStart(key + '-01');
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
};

export const daysInMonth = (key: string) => {
  const d = parse(key + '-01');
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
};

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const dow = (s: string) => DOW[parse(s).getDay()];
export const dayNum = (s: string) => parse(s).getDate();
export const fmtShort = (s: string) => { const d = parse(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
export const fmtLong = (s: string) => { const d = parse(s); return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
export const fmtMonth = (key: string) => { const d = parse(key + '-01'); return `${MONTH[d.getMonth()]} ${d.getFullYear()}`; };
export const fmtMonthShort = (key: string) => { if (!/^\d{4}-\d{2}/.test(key)) return key; const d = parse(key + '-01'); return `${MON[d.getMonth()]} ${d.getFullYear()}`; };
export const weekRange = (start: string) => `${fmtShort(start)} — ${fmtShort(addDays(start, 6))} ${parse(addDays(start, 6)).getFullYear()}`;

/** Days from today until the end of the target month (negative = past). */
export const daysUntilMonthEnd = (key: string) => {
  if (!/^\d{4}-\d{2}$/.test(key)) return null;
  const end = parse(key + '-' + pad(daysInMonth(key)));
  const t = parse(today());
  return Math.round((end.getTime() - t.getTime()) / 86400000);
};
