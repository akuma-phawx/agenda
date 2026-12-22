// The demo and the end-to-end tests wipe the database they are given, so they only ever accept a throwaway
// one: its name has to end in "demo" or "test" (agenda_demo, agenda_test). The real agenda's database
// never does, so pointing either of them at it by accident stops here instead of emptying it.

/** The database name in a Postgres address, or '' when it can't be read. */
export function dbName(url) {
  try { return decodeURIComponent(new URL(url).pathname.replace(/^\//, '')); } catch { return ''; }
}

/** True only for a database whose name ends in one of `kinds` (after a _ or -, or as the whole name). */
export function throwaway(url, kinds = ['demo', 'test']) {
  const name = dbName(url).toLowerCase();
  return !!name && kinds.some((k) => name === k || name.endsWith(`_${k}`) || name.endsWith(`-${k}`));
}

/** Why this database is refused, in words. */
export const refusal = (url, kinds = ['demo', 'test']) =>
  `refusing to touch the database "${dbName(url) || '?'}": this wipes the agenda tables, so it only runs on a throwaway database whose name ends in ${kinds.map((k) => `_${k}`).join(' or ')} (for example agenda_${kinds[0]}).`;
