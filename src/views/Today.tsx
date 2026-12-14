import { useEffect, useState } from 'react';
import { BACKUP_EVERY, backupAge, exportBackup } from '../backup';
import { backupNow, clientId, connect, driveBackupDue, driveEnabled, lastDriveBackupDay, tokenValid, useDrive } from '../drive';
import { addDays, addMonths, daysUntilMonthEnd, dow, fmtMonthShort, fmtShort, monthKey, parse, today } from '../dates';
import { getDay, kgSeries, markMissed, setKg, setKgSkip, moveUnfinished, mutate, nowMins, timeOf, unfinished, updateDay, useApp } from '../store';
import type { MarkKind, State } from '../types';
import { NumInput, useToast, useWide } from '../ui';
import { DayCard, KgRangeToggle, KgSpark, StatusLegend, StreakTiles, useKgRange } from './Calendar';
import { DayEditor } from './DayEditor';
import { payDate } from './Money';
import { MonthReview, monthReview, reviewMonthForToday } from './Review';
import { daysUntil, nextDate, turns, upcomingBirthdays } from '../birthdays';
import { GroupPill, whenTxt } from './Birthdays';
import { AlarmClock, ArrowRight, Banknote, Cake, ChartColumn, ChevronRight, CircleSlash, Cloud, HardDrive, Hourglass, Ic, MARK_ICON, Plane, Scale, Settings, Sparkles, Target, X } from '../icons';
import { totalProgress } from '../profile';
import { hints } from '../nova/suggest';
import { openNova } from '../nova/brain';
import { fetchBriefing, showBriefing, type Briefing } from '../nova/brain';
import { unlockAudio } from '../nova/voice';
import { currentOrNextTrip, tripDays } from '../travel';
import { FlagCode, placeName } from '../flags';
import { AchievementsCard, DayHero } from './Hero';
import { QuickAdd } from './QuickAdd';
import { StatsView } from './Stats';
import { ChartNoAxesColumn } from 'lucide-react';
import { reviewWeekForToday, WeekReview, WeekReviewCard } from './WeekReview';

const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n}d`);

/** First date >= from in a mark list (also returns the length of the run that starts there). */
const nextMark = (s: State, kind: MarkKind, from: string) => {
  const list = s.marks[kind].filter((d) => d >= from).sort();
  if (!list.length) return null;
  let run = 1;
  while (list.includes(addDays(list[0], run))) run++;
  return { date: list[0], run };
};

export function Today({ openData, openGetStarted }: { openData: () => void; openGetStarted: () => void }) {
  const s = useApp();
  const wide = useWide();
  const t = today();
  const tomorrow = addDays(t, 1);
  const [editing, setEditing] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [weekRev, setWeekRev] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const reviewWeek = reviewWeekForToday(t);
  const [toast, show] = useToast();
  const day = getDay(s, t);
  const reviewMonth = reviewMonthForToday();
  const rv = reviewMonth ? monthReview(s, reviewMonth) : null;

  // Most recent weigh-in before today, for the delta.
  const prev = kgSeries(s, '0000-00-00', addDays(t, -1)).pop();
  const [kgRange, setKgRange] = useKgRange();
  const series = kgSeries(s, kgRange === '30d' ? addDays(t, -29) : monthKey(t) + '-01', t);

  let pay = payDate(monthKey(t), s.budget.payday);
  if (pay < t) pay = payDate(addMonths(monthKey(t), 1), s.budget.payday);

  const upcoming = [
    { ico: MARK_ICON.oncall, label: 'on call', m: nextMark(s, 'oncall', t), c: 'var(--oncall)' },
    { ico: MARK_ICON.off, label: 'day off', m: nextMark(s, 'off', t), c: 'var(--off)' },
    { ico: MARK_ICON.holiday, label: 'holiday', m: nextMark(s, 'holiday', t), c: 'var(--holiday)' },
  ];

  const dueGoals = s.goals
    .filter((g) => g.status !== 'done' && g.target)
    .map((g) => ({ g, left: daysUntilMonthEnd(g.target) ?? 9999 }))
    .sort((a, b) => a.left - b.left)
    .slice(0, 3);


  const tomorrowBlock = (
    <>
        <div className="section-title">tomorrow</div>
        <ol className="week">
          <DayCard date={tomorrow} s={s} isToday={false} isPast={false} onOpen={setEditing} label="tmrw" />
        </ol>
        <StatusLegend />
    </>
  );

  return (
    <>
      <header className="top">
        <h1><span className="num">00</span>today</h1>
        <div className="row">
          <button className="btn icon" onClick={openGetStarted} aria-label="Get started: teach Nova about you"><Ic i={Sparkles} /></button>
          <button className="btn icon" onClick={openData} aria-label="Data and backup"><Ic i={Settings} /></button>
        </div>
      </header>
      <div className="today-cols">
        <div className="today-main">
              <DayHero s={s} date={t} extra={driveEnabled() && lastDriveBackupDay() && <> · <Ic i={Cloud} /> {lastDriveBackupDay() === t ? 'backed up today' : `last Drive backup ${fmtShort(lastDriveBackupDay()!)}`}</>} />
              <QuickAdd />

              <BackupBanner onSetup={openData} />
              <NovaCard s={s} openGetStarted={openGetStarted} />
              <NovaHints s={s} />

              {reviewMonth && rv?.started && rv.total > 0 && (
                <button className="card review-card" onClick={() => setReview(reviewMonth)}>
                  <span className="spread"><span className="label"><Ic i={ChartColumn} />{fmtMonthShort(reviewMonth)} review</span><span className="mono ico-line" style={{ color: 'var(--accent)', fontSize: 12, gap: 2 }}>open<Ic i={ChevronRight} /></span></span>
                  <span className="mono" style={{ fontSize: 13 }}>{rv.total ? Math.round((rv.done / rv.total) * 100) : 0}% done · {rv.done}/{rv.total} things · {rv.perfect} perfect days{rv.kg.length > 1 ? ` · ${(rv.kg[rv.kg.length - 1].kg - rv.kg[0].kg >= 0 ? '+' : '')}${(rv.kg[rv.kg.length - 1].kg - rv.kg[0].kg).toFixed(1)} kg` : ''}</span>
                </button>
              )}

              {reviewWeek && <WeekReviewCard s={s} monday={reviewWeek} onOpen={() => setWeekRev(reviewWeek)} />}

              {upcomingBirthdays(s, 7).length > 0 && (
                <div className="bday-card">
                  {upcomingBirthdays(s, 7).map(({ b, date }) => (
                    <button key={b.id} className="spread" onClick={() => setEditing(date)}>
                      <span className="ico-line"><Ic i={Cake} /><span><b>{b.name}</b>{turns(b, date) ? <span className="faint"> turns {turns(b, date)}</span> : null}</span>{b.group && <GroupPill g={b.group} />}</span>
                      {daysUntil(date) === 0 ? <span className="tag warn">today</span> : <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>{dow(date)} · {whenTxt(daysUntil(date))}</span>}
                    </button>
                  ))}
                </div>
              )}
              <NextUp s={s} onOpen={setEditing} />
              <CarryOver s={s} />

              <ol className="week">
                <DayCard date={t} s={s} isToday isPast={false} onOpen={setEditing} />
              </ol>
              {unfinished(s, t).length > 0 && (
                <div className="carry-today">
                  <button
                    className={`btn sm${new Date().getHours() >= 18 ? ' accent' : ''}`}
                    onClick={() => { const r = moveUnfinished([t], tomorrow, (n) => `${n} unfinished moved to tomorrow`); if (!r.moved) show('Tomorrow is full · nothing moved'); }}
                  ><Ic i={ArrowRight} />move {unfinished(s, t).length} unfinished to tomorrow</button>
                </div>
              )}

            {wide && tomorrowBlock}
        </div>
        <div className="today-side">
              <div className="section-title">weigh-in</div>
              <div className="card stack">
                <div className="kg-quick">
                  <label className="field">
                    <span className="label"><Ic i={Scale} />today</span>
                    <NumInput value={day.kg} onChange={(n) => setKg(t, n)} placeholder={day.kgSkip ? 'skipped' : '—'} />
                  </label>
                  <label className="field" style={{ width: 110 }}>
                    <span className="label">goal</span>
                    <NumInput value={s.settings.kgGoal} onChange={(n) => mutate((st) => { st.settings.kgGoal = n; })} placeholder="—" />
                  </label>
                </div>
                <div className="spread kg-line">
                  {prev ? (
                    <span className="mono faint" style={{ fontSize: 12 }}>
                      last: {prev.kg} kg on {fmtShort(prev.d)}
                      {day.kg != null && <> · {day.kg - prev.kg >= 0 ? '+' : ''}{(day.kg - prev.kg).toFixed(2)}</>}
                    </span>
                  ) : <span />}
                  {day.kgSkip ? (
                    <button className="chip on kg-skip" style={{ ['--c' as string]: 'var(--muted)' }} onClick={() => setKgSkip(t, false)} aria-label="Skipped today. Tap to undo">
                      <Ic i={CircleSlash} />skipped · undo
                    </button>
                  ) : day.kg == null && (
                    <button className="chip ghost kg-skip" onClick={() => setKgSkip(t, true)}><Ic i={CircleSlash} />skip today</button>
                  )}
                </div>
                <KgSpark points={series} goal={s.settings.kgGoal} />
                <div className="spread">
                  <span className="mono faint" style={{ fontSize: 11 }}>{kgRange === '30d' ? 'last 30 days' : 'this month'}</span>
                  <KgRangeToggle value={kgRange} onChange={setKgRange} />
                </div>
              </div>

              <div className="stats"><StreakTiles s={s} /></div>
              <AchievementsCard s={s} />
              <button className="card stats-link" onClick={() => setStatsOpen(true)}>
                <span className="label"><Ic i={ChartNoAxesColumn} />your stats</span>
                <span className="mono faint" style={{ fontSize: 12 }}>best weekday, done most, weight trend</span>
                <Ic i={ChevronRight} className="faint" />
              </button>

              <div className="section-title">coming up</div>
              <div className="card lines upcoming">
                {upcoming.map((u) => (
                  <div key={u.label} className="line">
                    <span className="nm"><span className="up-ic" style={{ color: u.c }}><Ic i={u.ico} /></span>
                      <span>{u.label}{u.m ? <span className="faint mono" style={{ fontSize: 12 }}> · {fmtShort(u.m.date)}{u.m.run > 1 ? ` (+${u.m.run - 1} more)` : ''}</span> : <span className="faint"> · none planned</span>}</span>
                    </span>
                    {u.m && <span className="amt"><span className="tag" style={{ ['--c' as string]: u.c }}>{inDays(daysBetween(t, u.m.date))}</span></span>}
                  </div>
                ))}
                {(() => {
                  const tr = currentOrNextTrip(s, t);
                  if (!tr) return null;
                  const on = tr.from <= t;
                  return (
                    <div className="line">
                      <span className="nm"><span className="up-ic" style={{ color: 'var(--plan)' }}><Ic i={Plane} /></span><span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><FlagCode code={tr.country} size="sm" />{tr.cities || placeName(tr.country)}<span className="faint mono" style={{ fontSize: 12 }}> · {fmtShort(tr.from)}</span></span></span>
                      <span className="amt"><span className={`tag ${on ? 'ok' : 'info'}`}>{on ? `day ${daysBetween(tr.from, t) + 1}/${tripDays(tr)}` : inDays(daysBetween(t, tr.from))}</span></span>
                    </div>
                  );
                })()}
                {s.birthdays.length > 0 && (() => {
                  const nb = s.birthdays.map((b) => ({ b, date: nextDate(b, t) })).sort((a, z) => a.date.localeCompare(z.date))[0];
                  return (
                    <div className="line">
                      <span className="nm"><span className="up-ic" style={{ color: '#ff9ad5' }}><Ic i={Cake} /></span><span>{nb.b.name}<span className="faint mono" style={{ fontSize: 12 }}> · {fmtShort(nb.date)}</span></span></span>
                      <span className="amt"><span className="tag bday">{inDays(daysBetween(t, nb.date))}</span></span>
                    </div>
                  );
                })()}
                {s.budget.salary > 0 && <div className="line">
                  <span className="nm"><span className="up-ic" style={{ color: 'var(--accent)' }}><Ic i={Banknote} /></span><span>payday<span className="faint mono" style={{ fontSize: 12 }}> · {fmtShort(pay)}</span></span></span>
                  <span className="amt"><span className="tag ok">{inDays(daysBetween(t, pay))}</span></span>
                </div>}
              </div>

            {!wide && tomorrowBlock}
              {dueGoals.length > 0 && (
                <>
                  <div className="section-title">goals due next</div>
                  <div className="card lines">
                    {dueGoals.map(({ g, left }) => (
                      <div key={g.id} className="line">
                        <span className="nm">{g.title}</span>
                        <span className="amt"><span className={`tag ${left < 0 ? 'bad' : left <= 45 ? 'warn' : ''}`}>{left < 0 ? `${-left}d late` : `${left}d left`}</span></span>
                        <span className="nt"><Ic i={Target} /> {fmtMonthShort(g.target)} · {g.status === 'progress' ? 'in progress' : 'preparing'} · {g.priority}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

        </div>
      </div>

      {editing && <DayEditor date={editing} onDate={setEditing} onClose={() => setEditing(null)} />}
      {statsOpen && <StatsView onClose={() => setStatsOpen(false)} />}
      {weekRev && <WeekReview monday={weekRev} onClose={() => setWeekRev(null)} />}
      {review && <MonthReview mkey={review} onClose={() => setReview(null)} onOpenDay={(d) => { setReview(null); setEditing(d); }} />}
      {toast}
    </>
  );
}

function BackupBanner({ onSetup }: { onSetup: () => void }) {
  const st = useDrive();
  const [toast, show] = useToast();
  const signIn = () => connect('backup').catch((e) => show((e as Error).message));

  if (driveEnabled()) {
    if (st.phase === 'working') return <div className="banner info"><Ic i={Cloud} /><span className="grow">{st.msg}</span></div>;
    if (st.phase === 'error') {
      return (
        <div className="banner" role="alert">
          <Ic i={Cloud} /><span className="grow">{st.msg}</span>
          <button className="btn sm" onClick={() => (tokenValid() ? backupNow() : signIn())}>{tokenValid() ? 'retry' : 'sign in'}</button>
          {toast}
        </div>
      );
    }
    if (driveBackupDue() && !tokenValid()) {
      return (
        <div className="banner">
          <Ic i={Cloud} /><span className="grow">Today's Drive backup is waiting. Sign in to Google to run it.</span>
          <button className="btn sm" onClick={signIn}>back up</button>
          {toast}
        </div>
      );
    }
    return null;
  }

  const age = backupAge();
  if (age != null && age < BACKUP_EVERY) return null;
  return (
    <div className="banner" role="alert">
      <Ic i={HardDrive} />
      <span className="grow">{age == null ? 'No backup yet.' : `Last backup ${age} days ago.`} Your phone holds the only copy.</span>
      <div className="stack" style={{ gap: 6 }}>
        <button className="btn sm" onClick={async () => { if (await exportBackup()) show('backup saved ✓'); }}>export</button>
        <button className="btn sm" onClick={onSetup}>{clientId() ? 'use Drive' : 'set up Drive'}</button>
      </div>
      {toast}
    </div>
  );
}

const slotOf = (d: ReturnType<typeof getDay>, i: number) => d.slots[i];

/** The next timed ⏳ item: later today, otherwise tomorrow's first one. Re-renders every 30 s. */
function NextUp({ s, onOpen }: { s: State; onOpen: (d: string) => void }) {
  const [, tick] = useState(0);
  useEffect(() => { const i = window.setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(i); }, []);
  const t = today();
  const now = nowMins();
  const timed = (date: string, from: number) =>
    unfinished(s, date)
      .map((r) => ({ r, tm: timeOf(slotOf(getDay(s, date), r).text) }))
      .filter((x): x is { r: number; tm: NonNullable<ReturnType<typeof timeOf>> } => !!x.tm && x.tm.mins >= from)
      .sort((a, b) => a.tm.mins - b.tm.mins)[0];
  let date = t;
  let next = timed(t, now);
  if (!next) { date = addDays(t, 1); next = timed(date, 0); }
  if (!next) return null;
  const diff = date === t ? next.tm.mins - now : null;
  const inTxt = diff == null ? 'tomorrow' : diff < 1 ? 'now' : diff < 60 ? `in ${diff}m` : `in ${Math.floor(diff / 60)}h${diff % 60 ? ` ${diff % 60}m` : ''}`;
  return (
    <button className="next-up" onClick={() => onOpen(date)}>
      <span className="when"><Ic i={AlarmClock} /> {next.tm.label}</span>
      <span style={{ minWidth: 0 }}>
        <span className="what" style={{ display: 'block' }}>{next.tm.rest}</span>
        <span className="sub2">next up{date !== t ? ' · tomorrow' : ' · today'}</span>
      </span>
      <span className="in">{inTxt}</span>
    </button>
  );
}

/** ⏳ items left on the past 7 days: move them to today or mark them missed. */
function CarryOver({ s }: { s: State }) {
  const t = today();
  const [toast, show] = useToast();
  const dates = Array.from({ length: 7 }, (_, i) => addDays(t, -7 + i)).filter((d) => unfinished(s, d).length > 0);
  if (!dates.length) return null;
  const items = dates.flatMap((d) => unfinished(s, d).map((r) => ({ d, r, text: slotOf(getDay(s, d), r).text })));
  return (
    <div className="carry">
      <span className="label" style={{ color: 'var(--holiday)' }}><Ic i={Hourglass} />{items.length} left unmarked from the past week</span>
      <ul>
        {items.slice(0, 5).map((x, i) => <li key={i}><span className="d">{fmtShort(x.d)}</span>{x.text}</li>)}
        {items.length > 5 && <li className="faint">+{items.length - 5} more</li>}
      </ul>
      <div className="row">
        <button className="btn sm primary" onClick={() => { const r = moveUnfinished(dates, t, (n) => `${n} moved to today`); if (!r.moved) show('Today is full · nothing moved'); }}><Ic i={ArrowRight} />move to today</button>
        <button className="btn sm" onClick={() => markMissed(dates)}><Ic i={X} />mark missed</button>
      </div>
      {toast}
    </div>
  );
}

/** Nova on Today: the morning briefing, and a nudge to finish Get started. */
function NovaCard({ s, openGetStarted }: { s: State; openGetStarted: () => void }) {
  const p = totalProgress(s.profile);
  const [brief, setBrief] = useState<Briefing | null>(null);
  useEffect(() => { let live = true; fetchBriefing().then((b) => live && setBrief(b)); return () => { live = false; }; }, []);
  return (
    <div className="card nova-card">
      <button className="nova-card-main" onClick={() => { unlockAudio(); void showBriefing(brief); }}>
        <span className="label"><Ic i={Sparkles} />nova · {brief ? "this morning's briefing" : 'briefing'}</span>
        {brief ? <><strong>{brief.title}</strong><span className="nova-card-text">{brief.text}</span></> : <span>tap for your briefing</span>}
      </button>
      {p.pct < 100 && (
        <button className="nova-card-gs" onClick={openGetStarted}>
          <span className="gs-bar sm"><span style={{ width: `${p.pct}%` }} /></span>
          <span className="mono faint">get started · {p.pct}% of you</span>
        </button>
      )}
    </div>
  );
}

/** Things Nova noticed (worked out on the device): tap one to talk it through, × to hide it for today. */
function NovaHints({ s }: { s: State }) {
  const key = `nova.hidden.${today()}`;
  const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } });
  const list = hints(s).filter((h) => !hidden.includes(h.id));
  if (!list.length) return null;
  const hide = (id: string) => { const next = [...hidden, id]; setHidden(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ } };
  return (
    <div className="nova-hints">
      {list.map((h) => (
        <div key={h.id} className="nova-hint">
          <button className="nova-hint-main" onClick={() => { unlockAudio(); openNova(h.prompt); }}><span aria-hidden="true">✦</span>{h.text}</button>
          <button className="nova-hint-x" onClick={() => hide(h.id)} aria-label="Hide for today"><Ic i={X} /></button>
        </div>
      ))}
    </div>
  );
}
