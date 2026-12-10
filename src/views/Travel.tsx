import { useEffect, useMemo, useState } from 'react';
import { addDays, fmtShort, parse, START, today } from '../dates';
import { FlagCode, placeContinent, placeEmoji, placeName, PLACES } from '../flags';
import { mutate, uid, useApp } from '../store';
import { CONTINENTS, countryStats, currentOrNextTrip, tripDays, tripState, travelTotals, yearStats, type CountryStat } from '../travel';
import type { CountryInfo, State, Trip } from '../types';
import { NumInput, Sheet, useToast } from '../ui';
import { useFlagColors } from '../flagColors';
import { House, Ic, Luggage, MapPin, Plane, Plus, Settings, Sparkles } from '../icons';

type View = 'trips' | 'countries' | 'map';

const dayDiff = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
const range = (t: Trip) => {
  const [a, b] = [fmtShort(t.from), fmtShort(t.to)];
  if (t.from === t.to) return a;
  return t.from.slice(0, 7) === t.to.slice(0, 7) ? `${a.split(' ')[0]}–${b}` : `${a} – ${b}`;
};

export function TravelView() {
  const [view, setView] = useState<View>(() => (localStorage.getItem('travelView') as View) || 'trips');
  const set = (v: View) => { setView(v); localStorage.setItem('travelView', v); };
  const [editTrip, setEditTrip] = useState<Trip | null>(null);
  const [editCountry, setEditCountry] = useState<string | null>(null);
  return (
    <>
      <header className="top">
        <h1><span className="num">05</span>travel</h1>
        <div className="seg">
          <button className={view === 'trips' ? 'on' : ''} onClick={() => set('trips')}>trips</button>
          <button className={view === 'countries' ? 'on' : ''} onClick={() => set('countries')}>countries</button>
          <button className={view === 'map' ? 'on' : ''} onClick={() => set('map')}>map</button>
        </div>
      </header>
      {view === 'trips' && <Trips onEdit={setEditTrip} />}
      {view === 'countries' && <Countries onOpen={setEditCountry} />}
      {view === 'map' && <MapView onOpen={setEditCountry} />}
      {editTrip && <TripEditor trip={editTrip} onClose={() => setEditTrip(null)} />}
      {editCountry && <CountryEditor code={editCountry} onClose={() => setEditCountry(null)} onTrip={(t) => { setEditCountry(null); setEditTrip(t); }} />}
    </>
  );
}

// ---------- trips ----------

/** A trip coming up or under way: a card tinted with its flag's colours. */
function TripCard({ t, onClick }: { t: Trip; onClick: () => void }) {
  const col = useFlagColors(t.country);
  return (
    <button className="card trip-card" onClick={onClick} style={col ? { ['--f1' as string]: col[0], ['--f2' as string]: col[1] } : undefined}>
      <TripLine t={t} />
    </button>
  );
}

export function TripLine({ t, now = today() }: { t: Trip; now?: string }) {
  const st = tripState(t, now);
  const badge = st === 'now' ? `day ${dayDiff(t.from, now) + 1}/${tripDays(t)}` : st === 'upcoming' ? (dayDiff(now, t.from) === 1 ? 'tomorrow' : `in ${dayDiff(now, t.from)}d`) : null;
  return (
    <>
      <span className="trip-flag"><FlagCode code={t.country} size="lg" /></span>
      <span className="trip-main">
        <span className="trip-where">{t.cities || placeName(t.country)}</span>
        <span className="trip-meta">{range(t)} · {tripDays(t)}d{t.cities ? ` · ${placeName(t.country)}` : ''}</span>
        {t.note && <span className="trip-note">{t.note}</span>}
      </span>
      {badge && <span className={`tag ${st === 'now' ? 'ok' : 'info'} trip-pill`}><Ic i={st === 'now' ? Luggage : Plane} />{badge}</span>}
    </>
  );
}

function Trips({ onEdit }: { onEdit: (t: Trip) => void }) {
  const s = useApp();
  const now = today();
  const trips = [...s.travel.trips].sort((a, b) => a.from.localeCompare(b.from));
  const live = trips.filter((t) => tripState(t, now) !== 'past');
  const past = trips.filter((t) => tripState(t, now) === 'past').reverse();
  const byYear = new Map<string, Trip[]>();
  past.forEach((t) => byYear.set(t.from.slice(0, 4), [...(byYear.get(t.from.slice(0, 4)) ?? []), t]));
  const blank: Trip = { id: '', from: addDays(now, 7), to: addDays(now, 9), country: '', cities: '', note: '' };

  return (
    <>
      <div className="spread" style={{ marginBottom: 10 }}>
        <span className="mono faint" style={{ fontSize: 12 }}>{trips.length} trips · {live.length} upcoming</span>
        <button className="btn sm accent" onClick={() => onEdit(blank)}><Ic i={Plus} />trip</button>
      </div>
      {trips.length === 0 && <p className="empty">no trips yet. add one with + trip, or import your travel file in <Ic i={Settings} /> data.</p>}
      <div className="masonry">
        {live.length > 0 && (
          <section>
            <div className="section-title">now & upcoming</div>
            <div className="stack">{live.map((t) => <TripCard key={t.id} t={t} onClick={() => onEdit(t)} />)}</div>
          </section>
        )}
        {[...byYear.entries()].map(([y, ts]) => (
          <section key={y}>
            <div className="section-title">{y} · {ts.length} trip{ts.length === 1 ? '' : 's'}</div>
            <div className="card lines">{ts.map((t) => <button key={t.id} className="line trip" onClick={() => onEdit(t)}><TripLine t={t} /></button>)}</div>
          </section>
        ))}
      </div>
    </>
  );
}

function PlacePicker({ current, onPick, onClose, title = 'country' }: { current?: string; onPick: (code: string) => void; onClose: () => void; title?: string }) {
  const [q, setQ] = useState('');
  const nq = q.trim().toLowerCase();
  const list = PLACES.filter((p) => !nq || p.name.toLowerCase().includes(nq) || p.code === nq);
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="stack">
        <input className="input" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="search country…" autoCapitalize="off" autoCorrect="off" />
        <div className="card lines" style={{ padding: '0 14px' }}>
          {list.map((p) => (
            <button key={p.code} className={`country${current === p.code ? ' on' : ''}`} onClick={() => onPick(p.code)}>
              <FlagCode code={p.code} /><span>{p.name}</span><span className="faint mono" style={{ marginLeft: 'auto', fontSize: 11 }}>{p.continent}</span>
            </button>
          ))}
          {!list.length && <p className="empty">no match.</p>}
        </div>
      </div>
    </Sheet>
  );
}

function TripEditor({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const [t, setT] = useState(trip);
  const [picking, setPicking] = useState(!trip.country);
  const [fill, setFill] = useState(!trip.id);
  const [toast, show] = useToast();
  const isNew = !trip.id;
  const save = () => {
    if (!t.country) return show('pick a country');
    if (t.to < t.from) return show('"to" is before "from"');
    const v = { ...t, cities: t.cities.trim(), note: t.note.trim() };
    mutate((s) => {
      if (isNew) s.travel.trips.push({ ...v, id: uid() });
      else s.travel.trips = s.travel.trips.map((x) => (x.id === v.id ? v : x));
      if (fill) {
        // Put the trip's country on those days in the agenda (from the agenda's start date).
        for (let d = v.from < START ? START : v.from; d <= v.to; d = addDays(d, 1)) {
          const day = s.days[d] ?? { loc: '', kg: null, slots: Array.from({ length: 5 }, () => ({ text: '', status: 'free' as const })) };
          day.loc = placeEmoji(v.country);
          s.days[d] = day;
        }
      }
    }, isNew ? `added trip to ${v.cities || placeName(v.country)}` : undefined);
    onClose();
  };
  const del = () => {
    mutate((s) => { s.travel.trips = s.travel.trips.filter((x) => x.id !== t.id); }, `deleted trip to ${t.cities || placeName(t.country)}`);
    onClose();
  };
  return (
    <Sheet title={isNew ? 'new trip' : 'trip'} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <button className="loc-current" onClick={() => setPicking(true)}>
          <span className="label">country</span>
          <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
            {t.country ? <><FlagCode code={t.country} size="lg" /><span className="loc-name">{placeName(t.country)}</span></> : <span className="faint">tap to pick</span>}
          </span>
        </button>
        <label className="field"><span className="label">cities</span>
          <input className="input" value={t.cities} onChange={(e) => setT({ ...t, cities: e.target.value })} placeholder="Osaka / Tokyo / Kyoto" />
        </label>
        <div className="grid2">
          <label className="field"><span className="label">from</span>
            <input className="input" type="date" value={t.from} onChange={(e) => setT({ ...t, from: e.target.value, to: t.to < e.target.value ? e.target.value : t.to })} />
          </label>
          <label className="field"><span className="label">to</span>
            <input className="input" type="date" value={t.to} min={t.from} onChange={(e) => setT({ ...t, to: e.target.value })} />
          </label>
        </div>
        <span className="mono faint" style={{ fontSize: 12 }}>{t.to >= t.from ? `${tripDays(t)} days` : ''}</span>
        <label className="field"><span className="label">note</span>
          <input className="input" value={t.note} onChange={(e) => setT({ ...t, note: e.target.value })} placeholder="SOAD concert, tattoo, visit Michael…" />
        </label>
        {t.to >= START && (
          <label className="toggle"><span className="ico-line"><Ic i={MapPin} />set this country on these days in the agenda</span>
            <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />
          </label>
        )}
        {!isNew && <button className="btn danger" onClick={del}>delete trip</button>}
      </div>
      {picking && <PlacePicker current={t.country} onClose={() => setPicking(false)} onPick={(c) => { setT({ ...t, country: c }); setPicking(false); }} />}
      {toast}
    </Sheet>
  );
}

// ---------- countries ----------

/** How you know a country, as a pill: home, visited ×n, planned, bucket list. */
const VisitPill = ({ c }: { c: CountryStat }) => {
  const txt = visitTxt(c);
  if (!txt) return null;
  const cls = c.home ? 'ok' : c.visits ? '' : c.upcoming ? 'info' : 'warn';
  const ico = c.home ? House : c.visits ? null : c.upcoming ? Plane : Sparkles;
  return <span className={`tag ${cls}`}>{ico && <Ic i={ico} />}{txt}</span>;
};
const visitTxt = (c: CountryStat) => (c.home === 1 ? 'home' : c.home === 2 ? 'home 2' : c.visits ? `×${c.visits}` : c.upcoming ? 'planned' : c.bucket ? 'bucket' : '');

function Countries({ onOpen }: { onOpen: (code: string) => void }) {
  const s = useApp();
  const [filter, setFilter] = useState<'visited' | 'bucket' | 'all'>('visited');
  const [adding, setAdding] = useState(false);
  const stats = useMemo(() => countryStats(s), [s]);
  const tot = travelTotals(stats);
  const shown = stats.filter((c) => (filter === 'all' ? true : filter === 'visited' ? c.visited : c.bucket));
  const groups = [...CONTINENTS, 'Other'].map((k) => ({
    k,
    list: shown.filter((c) => (CONTINENTS.includes(c.continent) ? c.continent : 'Other') === k)
      .sort((a, b) => (a.home || 9) - (b.home || 9) || b.visits - a.visits || placeName(a.code).localeCompare(placeName(b.code))),
  })).filter((g) => g.list.length);

  return (
    <>
      <TravelTotals s={s} />
      <div className="spread" style={{ margin: '14px 0 4px' }}>
        <div className="row" style={{ gap: 6 }}>
          <button className={`chip${filter === 'visited' ? ' on' : ''}`} onClick={() => setFilter('visited')}>visited {tot.countries}</button>
          <button className={`chip${filter === 'bucket' ? ' on' : ''}`} style={{ ['--c' as string]: 'var(--holiday)' }} onClick={() => setFilter('bucket')}><Ic i={Sparkles} />bucket list · {tot.bucket}</button>
          <button className={`chip${filter === 'all' ? ' on' : ''}`} onClick={() => setFilter('all')}>all</button>
        </div>
        <button className="btn sm accent" onClick={() => setAdding(true)}><Ic i={Plus} />country</button>
      </div>
      {!groups.length && <p className="empty">{filter === 'bucket' ? 'bucket list is empty. add a country with + country.' : 'nothing here yet.'}</p>}
      <div className="masonry">
      {groups.map((g) => (
        <section key={g.k}>
          <div className="section-title">{g.k} · {g.list.length}</div>
          <div className="card lines">
            {g.list.map((c) => (
              <button key={c.code} className={`line country-line${c.bucket ? ' bucket' : ''}`} onClick={() => onOpen(c.code)}>
                <span className="nm row" style={{ gap: 10, flexWrap: 'nowrap' }}><FlagCode code={c.code} /> {placeName(c.code)}</span>
                <span className="amt"><VisitPill c={c} /></span>
                {(c.cities.length > 0 || c.upcoming > 0) && (
                  <span className="nt">{c.cities.join(', ')}{c.upcoming ? `${c.cities.length ? ' · ' : ''}${c.upcoming} planned` : ''}</span>
                )}
              </button>
            ))}
          </div>
        </section>
      ))}
      </div>
      {adding && <PlacePicker title="add country" onClose={() => setAdding(false)} onPick={(c) => { setAdding(false); onOpen(c); }} />}
    </>
  );
}

function TravelTotals({ s }: { s: State }) {
  const tot = travelTotals(countryStats(s));
  return (
    <div className="stats" style={{ marginTop: 0 }}>
      <div className="stat"><div className="v">{tot.countries}</div><div className="k">countries · {Math.round((tot.countries / tot.world) * 100)}% of the world</div></div>
      <div className="stat"><div className="v">{tot.continents}<span className="faint">/6</span></div><div className="k">continents</div></div>
      <div className="stat"><div className="v">{tot.cities}</div><div className="k">cities</div></div>
      <div className="stat"><div className="v">{tot.bucket}</div><div className="k">on the bucket list</div></div>
    </div>
  );
}

function CountryEditor({ code, onClose, onTrip }: { code: string; onClose: () => void; onTrip: (t: Trip) => void }) {
  const s = useApp();
  const stat = countryStats(s).find((c) => c.code === code);
  const info = s.travel.countries[code] ?? {};
  const [v, setV] = useState<CountryInfo>({ ...info });
  const [cities, setCities] = useState((info.baseCities ?? []).join(', '));
  const trips = s.travel.trips.filter((t) => t.country === code).sort((a, b) => b.from.localeCompare(a.from));
  const tripCities = stat ? stat.cities.filter((c) => !(info.baseCities ?? []).some((b) => b.toLowerCase() === c.toLowerCase())) : [];
  const save = () => {
    const baseCities = cities.split(',').map((c) => c.trim()).filter(Boolean);
    const next: CountryInfo = {
      ...(v.home ? { home: v.home } : {}),
      ...(v.baseVisits ? { baseVisits: v.baseVisits } : {}),
      ...(baseCities.length ? { baseCities } : {}),
      ...(v.bucket ? { bucket: true } : {}),
    };
    mutate((st) => {
      if (Object.keys(next).length) st.travel.countries[code] = next;
      else delete st.travel.countries[code];
    });
    onClose();
  };
  return (
    <Sheet title={<span className="row" style={{ gap: 8, justifyContent: 'center' }}><FlagCode code={code} /> {placeName(code)}</span>} onClose={onClose} right={<button className="btn primary sm" onClick={save}>save</button>}>
      <div className="stack">
        <span className="mono faint" style={{ fontSize: 12 }}>{placeContinent(code)}{stat ? ` · ${visitTxt(stat) || 'not visited'}` : ''}</span>
        <div className="field"><span className="label">home</span>
          <div className="row">
            {([0, 1, 2] as const).map((h) => (
              <button key={h} className={`chip${(v.home ?? 0) === h ? ' on' : ''}`} onClick={() => setV({ ...v, home: h || undefined })}>{h === 0 ? 'no' : <><Ic i={House} />{h === 1 ? 'home' : 'home 2'}</>}</button>
            ))}
          </div>
        </div>
        {!v.home && (
          <label className="field"><span className="label">visits outside the trip log</span>
            <NumInput value={v.baseVisits ?? 0} onChange={(n) => setV({ ...v, baseVisits: Math.max(0, Math.round(n ?? 0)) })} />
          </label>
        )}
        <label className="field"><span className="label">cities (comma-separated)</span>
          <textarea className="textarea" value={cities} onChange={(e) => setCities(e.target.value)} placeholder="Athens, Paros, Syros" />
        </label>
        {tripCities.length > 0 && <span className="mono faint" style={{ fontSize: 12 }}>+ from trips: {tripCities.join(', ')}</span>}
        {!v.home && (stat?.visits ?? 0) === 0 && (
          <label className="toggle"><span className="ico-line"><Ic i={Sparkles} />on my bucket list</span>
            <input type="checkbox" checked={!!v.bucket} onChange={(e) => setV({ ...v, bucket: e.target.checked })} />
          </label>
        )}
        <div className="spread">
          <span className="label">trips · {trips.length}</span>
          <button className="btn sm" onClick={() => onTrip({ id: '', from: addDays(today(), 7), to: addDays(today(), 9), country: code, cities: '', note: '' })}><Ic i={Plus} />trip here</button>
        </div>
        {trips.length > 0 && <div className="card lines">{trips.map((t) => <button key={t.id} className="line trip" onClick={() => onTrip(t)}><TripLine t={t} /></button>)}</div>}
      </div>
    </Sheet>
  );
}

// ---------- map ----------

type WorldMap = { viewBox: string; locations: { id: string; name: string; path: string }[] };
let mapCache: WorldMap | null = null;

function MapView({ onOpen }: { onOpen: (code: string) => void }) {
  const s = useApp();
  const [map, setMap] = useState<WorldMap | null>(mapCache);
  useEffect(() => {
    if (mapCache) return;
    import('../world-map.json').then((m) => { mapCache = (m.default ?? m) as WorldMap; setMap(mapCache); });
  }, []);
  const stats = useMemo(() => countryStats(s), [s]);
  // UK nations colour the UK shape on the map.
  const cls = new Map<string, string>();
  for (const c of stats) {
    const id = c.code.startsWith('gb-') ? 'gb' : c.code;
    const k = c.home ? 'home' : c.visits ? 'visited' : c.upcoming ? 'planned' : c.bucket ? 'bucket' : '';
    const rank = { home: 4, visited: 3, planned: 2, bucket: 1, '': 0 };
    if (k && rank[k as keyof typeof rank] > rank[(cls.get(id) ?? '') as keyof typeof rank]) cls.set(id, k);
  }
  const years = yearStats(s);
  const next = currentOrNextTrip(s);

  return (
    <div className="map-cols">
      <div className="card world">
        {!map ? <div className="empty">loading map…</div> : (
          <svg viewBox={map.viewBox} className="world-svg" role="img" aria-label="World map of visited countries">
            {map.locations.map((l) => (
              <path key={l.id} d={l.path} className={`wm ${cls.get(l.id) ?? ''}`} onClick={() => onOpen(l.id === 'gb' ? (stats.find((c) => c.code.startsWith('gb'))?.code ?? 'gb') : l.id)}>
                <title>{l.name}</title>
              </path>
            ))}
          </svg>
        )}
        <div className="legend" style={{ marginTop: 8 }}>
          <span style={{ ['--c' as string]: 'var(--accent)' }}><i />home</span>
          <span style={{ ['--c' as string]: 'color-mix(in srgb, var(--accent) 55%, var(--surface))' }}><i />visited</span>
          <span style={{ ['--c' as string]: 'var(--plan)' }}><i />planned</span>
          <span style={{ ['--c' as string]: 'var(--holiday)' }}><i />bucket list</span>
        </div>
        <div className="map-credit">map: MapSVG · CC BY 4.0</div>
      </div>

      <div className="map-side">
      <TravelTotals s={s} />

      {next && (
        <>
          <div className="section-title">{tripState(next) === 'now' ? 'on a trip' : 'next trip'}</div>
          <div className="card lines"><div className="line trip"><TripLine t={next} /></div></div>
        </>
      )}

      {years.length > 0 && (
        <>
          <div className="section-title">per year</div>
          <div className="card lines">
            {years.map((y) => (
              <div key={y.year} className="line">
                <span className="nm"><b>{y.year}</b> <span className="faint mono" style={{ fontSize: 12 }}>· {y.trips} trips{y.planned ? ` (${y.planned} planned)` : ''} · {y.countries} countries</span></span>
                <span className="amt">{y.days} days away</span>
              </div>
            ))}
          </div>
        </>
      )}
      </div>
    </div>
  );
}
