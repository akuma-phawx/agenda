/** Travel tracker logic: derived visits, cities, days away and the next trip. */
import { addDays, parse, today } from './dates';
import { placeContinent, PLACES } from './flags';
import type { State, Trip } from './types';

export const CONTINENTS = ['Europe', 'Asia', 'North America', 'South America', 'Africa', 'Oceania'];

/** Inclusive number of days a trip covers. */
export const tripDays = (t: Trip) => Math.round((parse(t.to).getTime() - parse(t.from).getTime()) / 86400000) + 1;

export const tripState = (t: Trip, now = today()): 'past' | 'now' | 'upcoming' =>
  t.to < now ? 'past' : t.from <= now ? 'now' : 'upcoming';

const splitCities = (s: string) => s.split(/[/,]/).map((c) => c.trim()).filter(Boolean);

/** Case-insensitive union, keeping the first spelling seen. */
const union = (...lists: string[][]) => {
  const seen = new Map<string, string>();
  for (const l of lists) for (const c of l) if (!seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
  return [...seen.values()];
};

export type CountryStat = {
  code: string;
  continent: string;
  home: 0 | 1 | 2;
  visits: number; // base + trips that have started
  upcoming: number; // trips planned there
  cities: string[];
  bucket: boolean;
  visited: boolean; // home or at least one visit
  lastTrip: Trip | null;
};

/** Every country that is home, visited, planned or on the bucket list. */
export const countryStats = (s: State, now = today()): CountryStat[] => {
  const { trips, countries } = s.travel;
  const codes = new Set([...Object.keys(countries), ...trips.map((t) => t.country)]);
  return [...codes].map((code) => {
    const info = countries[code] ?? {};
    const mine = trips.filter((t) => t.country === code).sort((a, b) => a.from.localeCompare(b.from));
    const started = mine.filter((t) => t.from <= now);
    const visits = (info.baseVisits ?? 0) + started.length;
    const home = (info.home ?? 0) as 0 | 1 | 2;
    return {
      code,
      continent: placeContinent(code),
      home,
      visits,
      upcoming: mine.length - started.length,
      cities: union(info.baseCities ?? [], ...started.map((t) => splitCities(t.cities))),
      bucket: !!info.bucket && !home && visits === 0,
      visited: home > 0 || visits > 0,
      lastTrip: started[started.length - 1] ?? null,
    };
  });
};

/** Totals for the header / map. */
export const travelTotals = (stats: CountryStat[]) => {
  const visited = stats.filter((c) => c.visited);
  return {
    countries: visited.length,
    continents: new Set(visited.map((c) => c.continent)).size,
    cities: visited.reduce((a, c) => a + c.cities.length, 0),
    bucket: stats.filter((c) => c.bucket).length,
    world: PLACES.filter((p) => !p.code.startsWith('gb-')).length,
  };
};

/** Per year: trips started, unique days away (overlapping trips count once), countries. */
export const yearStats = (s: State, now = today()) => {
  const years = new Map<string, { trips: number; days: Set<string>; countries: Set<string>; planned: number }>();
  for (const t of s.travel.trips) {
    const y = t.from.slice(0, 4);
    const e = years.get(y) ?? { trips: 0, days: new Set(), countries: new Set(), planned: 0 };
    e.trips++;
    if (t.from > now) e.planned++;
    e.countries.add(t.country);
    for (let d = t.from; d <= t.to; d = addDays(d, 1)) if (d.startsWith(y)) e.days.add(d);
    years.set(y, e);
  }
  return [...years.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([year, e]) => ({ year, trips: e.trips, planned: e.planned, days: e.days.size, countries: e.countries.size }));
};

/** The trip you're on now, else the next one. */
export const currentOrNextTrip = (s: State, now = today()) => {
  const sorted = [...s.travel.trips].sort((a, b) => a.from.localeCompare(b.from));
  return sorted.find((t) => tripState(t, now) === 'now') ?? sorted.find((t) => t.from > now) ?? null;
};
