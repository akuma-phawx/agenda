/**
 * Three-way merge for syncing: `base` is the last copy both sides agreed on,
 * `local` is this device, `remote` is the server. Changes from both sides are kept;
 * only when the very same value was changed on both does this device win.
 *
 * - objects (days by date, countries…): merged key by key, deletions respected
 * - lists of things with an id (goals, gifts, trips…): merged per id
 * - lists of plain values (day-off dates…): merged as sets
 * - same-length lists (a day's 5 slots): merged slot by slot
 */

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => x !== null && typeof x === 'object' && !Array.isArray(x);

export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!equal(a[i], b[i])) return false;
    return true;
  }
  if (isObj(a)) {
    if (!isObj(b)) return false;
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!equal(a[k], b[k])) return false;
    return true;
  }
  return false;
}

const hasId = (x: unknown): x is Obj & { id: string } => isObj(x) && typeof x.id === 'string';
const isPrimitive = (x: unknown) => x === null || ['string', 'number', 'boolean'].includes(typeof x);

function mergeObj(base: Obj, local: Obj, remote: Obj): Obj {
  const out: Obj = {};
  const keys = [...Object.keys(local), ...Object.keys(remote).filter((k) => !(k in local))];
  for (const k of keys) {
    const inL = k in local && local[k] !== undefined;
    const inR = k in remote && remote[k] !== undefined;
    const inB = k in base && base[k] !== undefined;
    if (inL && inR) out[k] = merge3(base[k], local[k], remote[k]);
    else if (inL) {
      if (inB && equal(base[k], local[k])) continue; // deleted on the server, untouched here
      out[k] = local[k];
    } else if (inR) {
      if (inB && equal(base[k], remote[k])) continue; // deleted here, untouched on the server
      out[k] = remote[k];
    }
  }
  return out;
}

export function merge3(base: unknown, local: unknown, remote: unknown): unknown {
  if (equal(local, remote)) return local;
  if (equal(base, local)) return remote;
  if (equal(base, remote)) return local;

  if (isObj(local) && isObj(remote)) return mergeObj(isObj(base) ? base : {}, local, remote);

  if (Array.isArray(local) && Array.isArray(remote)) {
    const b = Array.isArray(base) ? base : [];
    const all = [...local, ...remote, ...b];

    if (all.every(isPrimitive)) {
      // Sets: keep what either side added, drop what either side removed.
      const removed = (x: unknown) => b.includes(x) && (!local.includes(x) || !remote.includes(x));
      return [...new Set([...remote, ...local])].filter((x) => !removed(x));
    }

    if (all.every(hasId)) {
      const byId = (xs: unknown[]) => Object.fromEntries((xs as { id: string }[]).map((x) => [x.id, x]));
      const merged = mergeObj(byId(b), byId(local), byId(remote));
      // Server order first, then things added on this device, in this device's order.
      const order = [...(remote as { id: string }[]).map((x) => x.id), ...(local as { id: string }[]).map((x) => x.id)];
      return [...new Set(order)].filter((id) => id in merged).map((id) => merged[id]);
    }

    if (local.length === remote.length) return local.map((x, i) => merge3(b[i], x, remote[i]));
  }

  return local; // the same thing changed on both: this device wins
}
