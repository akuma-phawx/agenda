/**
 * The day's things as arcs for the dial around the core: from when to when, in which lane, and which part of it is
 * shared with something else. Plain arithmetic, so the server's tests can check it.
 */
import { durOf, timeOf } from '../server/times.mjs';
import type { Slot } from './types';

export type Arc = {
  /** Slot on the day; -1 and down for what runs on from the day before. */
  i: number;
  text: string;
  /** Minutes since midnight, cut off at the day's edges. */
  from: number;
  to: number;
  /** 0 is next to the ring. Things that share time stand in different lanes. */
  lane: number;
  state: 'done' | 'now' | 'late' | 'todo';
  /** The stretches still ahead that it shares with something else that is still to do. */
  shared: [number, number][];
};

const DAY = 1440;

/** Everything with a time and a length on a day, except what was missed. `now` in minutes since midnight. */
export function arcsOf(slots: Slot[], date: string, now: number, before: Slot[] = [], yesterday = ''): Arc[] {
  const read = (list: Slot[], on: string, off: number) => list.flatMap((sl, i) => {
    const t = sl.text.trim() && (sl.status === 'pending' || sl.status === 'done') ? timeOf(sl.text) : null;
    const dur = t ? durOf(sl, on) : 0;
    if (!t || !dur) return [];
    const from = t.mins + off, end = from + dur;
    if (end <= 0) return [];
    return [{ i: off ? -1 - i : i, text: t.rest || sl.text, from: Math.max(0, from), to: Math.min(DAY, end), end, open: sl.status === 'pending' }];
  });
  const all = [...read(before, yesterday, -DAY), ...read(slots, date, 0)].sort((a, b) => a.from - b.from || b.to - a.to || a.i - b.i);
  const ends: number[] = []; // where each lane is free again
  return all.map((a) => {
    let lane = ends.findIndex((e) => e <= a.from);
    if (lane < 0) lane = ends.length;
    ends[lane] = a.to;
    const shared = !a.open ? [] : all.filter((b) => b !== a && b.open && b.from < a.to && a.from < b.to).map((b): [number, number] => [Math.max(a.from, b.from), Math.min(a.to, b.to)]).filter(([, end]) => end > now);
    const state = !a.open ? 'done' : now >= a.end ? 'late' : now >= a.from ? 'now' : 'todo';
    return { i: a.i, text: a.text, from: a.from, to: a.to, lane, state, shared };
  });
}
