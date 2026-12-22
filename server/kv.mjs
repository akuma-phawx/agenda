// A tiny key → JSON store in Postgres (the agenda_kv table), shared by the server's features.

let pool;

export async function initKv(p) {
  pool = p;
  await pool.query('create table if not exists agenda_kv (k text primary key, v jsonb not null)');
}

export const kv = {
  get: async (k) => (await pool.query('select v from agenda_kv where k = $1', [k])).rows[0]?.v ?? null,
  set: (k, v) => pool.query('insert into agenda_kv (k, v) values ($1, $2::jsonb) on conflict (k) do update set v = excluded.v', [k, JSON.stringify(v)]),
  del: (k) => pool.query('delete from agenda_kv where k = $1', [k]),
};
