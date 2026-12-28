import { useState } from 'react';
import { Activity, CalendarRange, ChartNoAxesColumn, Mail } from 'lucide-react';
import { BACKUP_EVERY, backupAge, exportBackup } from '../backup';
import { backupNow, clientId, connect, driveBackupDue, driveEnabled, tokenValid, useDrive } from '../drive';
import { addDays, addMonths, daysUntilMonthEnd, dow, fmtMonthShort, fmtShort, monthKey, parse, today } from '../dates';
import { getDay, kgSeries, markMissed, novaChat, setKg, setKgSkip, moveUnfinished, mutate, unfinished, useApp } from '../store';
import type { MarkKind, State } from '../types';
import { NumInput, useToast, useWide } from '../ui';
import { DayCard, KgRangeToggle, KgSpark, StreakTiles, useKgRange } from './Calendar';
import { DayEditor } from './DayEditor';
import { HabitsToday } from './Habits';
import { payDate } from './Money';
import { MonthReview, monthReview, reviewMonthForToday } from './Review';
import { daysUntil, nextDate, turns, upcomingBirthdays } from '../birthdays';
import { ArrowRight, Banknote, Cake, ChartColumn, ChevronRight, CircleSlash, Cloud, HardDrive, Hourglass, Ic, MARK_ICON, Plane, Plus, Scale, Sparkles, Target, X } from '../icons';
import { hints } from '../nova/suggest';
import { fetchBriefing, openNova, showBriefing, type Briefing } from '../nova/brain';
import { unlockAudio } from '../nova/voice';
import { currentOrNextTrip, tripDays } from '../travel';
import { FlagCode, placeName } from '../flags';
import { AchievementsCard } from './Hero';
import { Clock, DayCore, Readouts } from './Core';
import { StatsView } from './Stats';
import { reviewWeekForToday, WeekReview, weekReview } from './WeekReview';
import { go, goTo } from '../nav';
import { pulse } from '../remote';
import { syncOn } from '../sync';
import { useEffect } from 'react';

const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86400000);
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** First date >= from in a mark list (also returns the length of the run that starts there). */
const nextMark = (s: State, kind: MarkKind, from: string) => {
  const list = s.marks[kind].filter((d) => d >= from).sort();
  if (!list.length) return null;
  let run = 1;
  while (list.includes(addDays(list[0], run))) run++;
  return { date: list[0], run };
};

export function Today() {
  const s = useApp();
  const wide = useWide();
  const t = today();
  const tomorrow = addDays(t, 1);
  const [editing, setEditing] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [toast, show] = useToast();
  const day = getDay(s, t);
  const date = parse(t);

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
    </>
  );

  const comingUp = (
    <>
      <div className="section-title">coming up</div>
      <div className="card lines upcoming">
        {upcoming.map((u) => (
          <div key={u.label} className="line">
            <span className="nm"><span className="up-ic" style={{ color: u.c }}><Ic i={u.ico} /></span>
              <span>{u.label}{u.m ? <span className="faint"> {fmtShort(u.m.date)}{u.m.run > 1 ? ` (+${u.m.run - 1} more)` : ''}</span> : <span className="faint"> none planned</span>}</span>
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
              <span className="nm"><span className="up-ic" style={{ color: 'var(--plan)' }}><Ic i={Plane} /></span><span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}><FlagCode code={tr.country} size="sm" />{tr.cities || placeName(tr.country)}<span className="faint"> {fmtShort(tr.from)}</span></span></span>
              <span className="amt"><span className={`tag ${on ? 'ok' : 'info'}`}>{on ? `day ${daysBetween(tr.from, t) + 1} of ${tripDays(tr)}` : inDays(daysBetween(t, tr.from))}</span></span>
            </div>
          );
        })()}
        {s.birthdays.length > 0 && (() => {
          const nb = s.birthdays.map((b) => ({ b, date: nextDate(b, t) })).sort((a, z) => a.date.localeCompare(z.date))[0];
          return (
            <div className="line">
              <span className="nm"><span className="up-ic" style={{ color: 'var(--bday)' }}><Ic i={Cake} /></span><span>{nb.b.name}<span className="faint"> {fmtShort(nb.date)}</span></span></span>
              <span className="amt"><span className="tag bday">{inDays(daysBetween(t, nb.date))}</span></span>
            </div>
          );
        })()}
        {s.budget.salary > 0 && <div className="line">
          <span className="nm"><span className="up-ic" style={{ color: 'var(--ok)' }}><Ic i={Banknote} /></span><span>payday<span className="faint"> {fmtShort(pay)}</span></span></span>
          <span className="amt"><span className="tag ok">{inDays(daysBetween(t, pay))}</span></span>
        </div>}
      </div>

      {dueGoals.length > 0 && (
        <>
          <div className="section-title">goals due next</div>
          <div className="card lines">
            {dueGoals.map(({ g, left }) => (
              <button key={g.id} className="line" onClick={() => goTo('goals', 'goals')}>
                <span className="nm">{g.title}</span>
                <span className="amt"><span className={`tag ${left < 0 ? 'bad' : left <= 45 ? 'warn' : ''}`}>{left < 0 ? `${-left} days late` : `${left} days left`}</span></span>
                <span className="nt"><Ic i={Target} /> {fmtMonthShort(g.target)}, {g.status === 'progress' ? 'in progress' : 'preparing'}, {g.priority} priority</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );

  return (
    <>
      <header className="top today-top">
        <h1>{WEEKDAY[date.getDay()]} <span className="soft">{date.getDate()} {MONTH[date.getMonth()]}</span></h1>
        <Clock />
        <button className="btn icon" onClick={() => dispatchEvent(new Event('open-command-bar'))} aria-label={novaChat(s) ? 'Add something, search, or ask Nova' : 'Add something or search'}><Ic i={Plus} /></button>
      </header>
      <div className="today-cols">
        <div className="today-main">
          <DayCore s={s} date={t} onOpen={() => setEditing(t)} />

          <ol className="week today-list">
            <DayCard date={t} s={s} isToday isPast={false} onOpen={setEditing} />
          </ol>
          {unfinished(s, t).length > 0 && new Date().getHours() >= 18 && (
            <div className="carry-today">
              <button className="btn sm" onClick={() => { const r = moveUnfinished([t], tomorrow, (n) => `${n} unfinished moved to tomorrow`); if (!r.moved) show('Tomorrow is full, nothing moved'); }}>
                <Ic i={ArrowRight} />move {unfinished(s, t).length} unfinished to tomorrow
              </button>
            </div>
          )}

          <HabitsToday s={s} />
        </div>

        <div className="today-out">
          <NeedsYou s={s} onOpenDay={setEditing} />
          <NovaBrief chat={novaChat(s)} />
          {tomorrowBlock}
          {wide && comingUp}
        </div>

        <div className="today-side">
          <Readouts s={s} date={t} />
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
                <span className="hint">
                  last: {prev.kg} kg on {fmtShort(prev.d)}
                  {day.kg != null && <>, {day.kg - prev.kg >= 0 ? '+' : ''}{(day.kg - prev.kg).toFixed(2)} since</>}
                </span>
              ) : <span />}
              {day.kgSkip ? (
                <button className="chip on kg-skip" style={{ ['--c' as string]: 'var(--muted)' }} onClick={() => setKgSkip(t, false)} aria-label="Skipped today. Tap to undo">
                  <Ic i={CircleSlash} />skipped, undo
                </button>
              ) : day.kg == null && (
                <button className="chip ghost kg-skip" onClick={() => setKgSkip(t, true)}><Ic i={CircleSlash} />skip today</button>
              )}
            </div>
            <KgSpark points={series} goal={s.settings.kgGoal} />
            <div className="spread">
              <span className="hint">{kgRange === '30d' ? 'last 30 days' : 'this month'}</span>
              <KgRangeToggle value={kgRange} onChange={setKgRange} />
            </div>
          </div>

          <div className="stats"><StreakTiles s={s} /></div>
          <AchievementsCard s={s} />
          <button className="card stats-link" onClick={() => setStatsOpen(true)}>
            <span className="label"><Ic i={ChartNoAxesColumn} />how you’re doing</span>
            <span className="hint">best weekday, done most, weight trend</span>
            <Ic i={ChevronRight} className="faint" />
          </button>

          {!wide && comingUp}
        </div>
      </div>

      {editing && <DayEditor date={editing} onDate={setEditing} onClose={() => setEditing(null)} />}
      {statsOpen && <StatsView onClose={() => setStatsOpen(false)} />}
      {toast}
    </>
  );
}

// ---------------------------------------------------------------- needs you

type Need = { id: string; tone: 'warm' | 'bad' | 'plain'; icon: React.ReactNode; text: React.ReactNode; sub?: React.ReactNode; onClick?: () => void; actions?: React.ReactNode; onHide?: () => void };

/**
 * Everything that wants your attention, from every corner of the app, as one short list: mail waiting for an
 * answer, an app in trouble, things left unmarked, a birthday coming, a review to read, what Nova noticed.
 */
function NeedsYou({ s, onOpenDay }: { s: State; onOpenDay: (d: string) => void }) {
  const t = today();
  const p = pulse.use(90_000).data;
  const drive = useDrive();
  const [toast, show] = useToast();
  const [review, setReview] = useState<string | null>(null);
  const [weekRev, setWeekRev] = useState<string | null>(null);
  const key = `nova.hidden.${t}`;
  const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } });
  const hide = (id: string) => { const next = [...hidden, id]; setHidden(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ } };
  const rows: Need[] = [];

  // your apps
  for (const i of p?.apps?.issues ?? []) {
    rows.push({ id: `app-${i.name}`, tone: 'bad', icon: <Ic i={Activity} />, text: i.status === 'down' ? <><b>{i.name}</b> is down</> : <><b>{i.name}</b>: the last deploy failed</>, sub: i.detail, onClick: () => go('apps') });
  }
  // your mail
  const m = p?.mail;
  if (m?.needs) {
    const top = m.top[0];
    rows.push({ id: 'mail', tone: 'warm', icon: <Ic i={Mail} />, text: <><b>{m.needs === 1 ? 'One email' : `${m.needs} emails`}</b> {m.needs === 1 ? 'needs' : 'need'} you</>, sub: top && <>{top.from}: {top.sum || top.subject}{m.needs > 1 && `, and ${m.needs - 1} more`}</>, onClick: () => go('inbox') });
  }
  if (m?.problem) rows.push({ id: 'mail-problem', tone: 'bad', icon: <Ic i={Mail} />, text: 'The mailbox can’t be read', sub: m.problem, onClick: () => goTo('data', 'connections') });

  // left unmarked from the past week
  const dates = Array.from({ length: 7 }, (_, i) => addDays(t, -7 + i)).filter((d) => unfinished(s, d).length > 0);
  const left = dates.flatMap((d) => unfinished(s, d).map((r) => getDay(s, d).slots[r].text));
  if (left.length) {
    rows.push({
      id: 'carry', tone: 'warm', icon: <Ic i={Hourglass} />, text: <><b>{left.length === 1 ? 'One thing' : `${left.length} things`}</b> left unmarked from last week</>, sub: left.slice(0, 3).join(', ') + (left.length > 3 ? `, and ${left.length - 3} more` : ''),
      actions: (<>
        <button className="btn sm" onClick={() => { const r = moveUnfinished(dates, t, (n) => `${n} moved to today`); if (!r.moved) show('Today is full, nothing moved'); }}><Ic i={ArrowRight} />move to today</button>
        <button className="btn sm" onClick={() => markMissed(dates)}><Ic i={X} />mark missed</button>
      </>),
    });
  }

  // birthdays this week
  for (const { b, date } of upcomingBirthdays(s, 7)) {
    const n = daysUntil(date);
    rows.push({ id: `bday-${b.id}`, tone: n <= 1 ? 'warm' : 'plain', icon: <Ic i={Cake} />, text: <><b>{b.name}</b>{turns(b, date) ? ` turns ${turns(b, date)}` : '’s birthday'} {n === 0 ? 'today' : n === 1 ? 'tomorrow' : `on ${WEEKDAY[parse(date).getDay()]}`}</>, sub: b.note || undefined, onClick: () => onOpenDay(date) });
  }

  // reviews, when it's their time
  const reviewMonth = reviewMonthForToday();
  const rv = reviewMonth ? monthReview(s, reviewMonth) : null;
  if (reviewMonth && rv?.started && rv.total > 0) {
    rows.push({ id: 'month', tone: 'plain', icon: <Ic i={ChartColumn} />, text: <>{fmtMonthShort(reviewMonth).split(' ')[0]} in review</>, sub: `${Math.round((rv.done / rv.total) * 100)}% done, ${rv.perfect} perfect days`, onClick: () => setReview(reviewMonth) });
  }
  const reviewWeek = reviewWeekForToday(t);
  const wr = reviewWeek ? weekReview(s, reviewWeek) : null;
  if (reviewWeek && wr && wr.total > 0) {
    rows.push({ id: 'week', tone: 'plain', icon: <Ic i={CalendarRange} />, text: 'Your week in review', sub: `${Math.round((wr.done / wr.total) * 100)}% done${wr.open.length ? `, ${wr.open.length} unfinished` : ''}`, onClick: () => setWeekRev(reviewWeek) });
  }

  // backups, only while the phone holds the only copy
  if (driveEnabled()) {
    if (drive.phase === 'error' || (driveBackupDue() && !tokenValid())) {
      const signIn = () => connect('backup').catch((e) => show((e as Error).message));
      rows.push({ id: 'drive', tone: 'warm', icon: <Ic i={Cloud} />, text: drive.phase === 'error' ? drive.msg : 'Today’s Drive backup is waiting', actions: <button className="btn sm" onClick={() => (tokenValid() ? backupNow() : signIn())}>{tokenValid() ? 'retry' : 'sign in to Google'}</button> });
    }
  } else if (!syncOn()) {
    const age = backupAge();
    if (age == null || age >= BACKUP_EVERY) {
      rows.push({
        id: 'backup', tone: 'warm', icon: <Ic i={HardDrive} />, text: age == null ? 'No backup yet' : `Last backup ${age} days ago`, sub: 'This device holds the only copy.',
        actions: (<>
          <button className="btn sm" onClick={async () => { if (await exportBackup()) show('backup saved ✓'); }}>export a file</button>
          <button className="btn sm" onClick={() => go('data')}>{clientId() ? 'use Drive' : 'set up sync'}</button>
        </>),
      });
    }
  }

  // what Nova noticed (each one opens a conversation, so they go when Nova's chat is off)
  for (const h of novaChat(s) ? hints(s) : []) {
    if (h.id.startsWith('bday-')) continue; // already listed above
    rows.push({ id: `hint-${h.id}`, tone: 'plain', icon: <Ic i={Sparkles} />, text: h.text, onClick: () => { unlockAudio(); openNova(h.prompt); }, onHide: () => hide(`hint-${h.id}`) });
  }

  const list = rows.filter((r) => !hidden.includes(r.id));
  return (
    <>
      {list.length > 0 && (
        <section className="needs" aria-label="Needs you">
          <div className="section-title">needs you</div>
          <ul className="needs-list">
            {list.map((r) => (
              <li key={r.id} className={`need ${r.tone}`}>
                <span className="need-ic" aria-hidden="true">{r.icon}</span>
                {r.onClick
                  ? <button className="need-main" onClick={r.onClick}><span className="need-text">{r.text}</span>{r.sub && <span className="need-sub">{r.sub}</span>}</button>
                  : <span className="need-main"><span className="need-text">{r.text}</span>{r.sub && <span className="need-sub">{r.sub}</span>}{r.actions && <span className="row need-acts">{r.actions}</span>}</span>}
                {r.onHide ? <button className="need-x" onClick={r.onHide} aria-label="Hide for today"><Ic i={X} /></button> : r.onClick && <Ic i={ChevronRight} className="need-go" />}
              </li>
            ))}
          </ul>
        </section>
      )}
      {review && <MonthReview mkey={review} onClose={() => setReview(null)} onOpenDay={(d) => { setReview(null); onOpenDay(d); }} />}
      {weekRev && <WeekReview monday={weekRev} onClose={() => setWeekRev(null)} />}
      {toast}
    </>
  );
}

/** Nova's morning briefing, in its own words. Tap it to hear it and answer; with Nova's chat off it is simply there to read. */
function NovaBrief({ chat }: { chat: boolean }) {
  const [brief, setBrief] = useState<Briefing | null>(null);
  useEffect(() => { let live = true; fetchBriefing().then((b) => live && setBrief(b)); return () => { live = false; }; }, []);
  if (!syncOn()) return null;
  if (!chat) {
    return brief ? (
      <div className="brief">
        <span className="brief-by"><Ic i={Sparkles} />Nova, this morning</span>
        <span className="brief-title">{brief.title}</span><span className="brief-text">{brief.text}</span>
      </div>
    ) : null;
  }
  return (
    <button className="brief" onClick={() => { unlockAudio(); void showBriefing(brief); }}>
      <span className="brief-by"><Ic i={Sparkles} />{brief ? 'Nova, this morning' : 'Nova'}</span>
      {brief ? <><span className="brief-title">{brief.title}</span><span className="brief-text">{brief.text}</span></> : <span className="brief-text">Tap for your briefing.</span>}
    </button>
  );
}
