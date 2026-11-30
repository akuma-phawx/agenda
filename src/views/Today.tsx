import { useState } from 'react';
import { BACKUP_EVERY, backupAge, exportBackup } from '../backup';
import { backupNow, clientId, connect, driveBackupDue, driveEnabled, lastDriveBackupDay, tokenValid, useDrive } from '../drive';
import { addDays, addMonths, daysUntilMonthEnd, fmtLong, fmtMonthShort, fmtShort, monthKey, parse, today } from '../dates';
import { getDay, kgSeries, mutate, updateDay, useApp } from '../store';
import type { MarkKind, State } from '../types';
import { NumInput, useToast } from '../ui';
import { DayCard, KgSpark, StatusLegend, StreakTiles } from './Calendar';
import { DayEditor } from './DayEditor';
import { payDate } from './Money';
import { MonthReview, monthReview, reviewMonthForToday } from './Review';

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

export function Today({ openData }: { openData: () => void }) {
  const s = useApp();
  const t = today();
  const tomorrow = addDays(t, 1);
  const [editing, setEditing] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [toast, show] = useToast();
  const day = getDay(s, t);
  const reviewMonth = reviewMonthForToday();
  const rv = reviewMonth ? monthReview(s, reviewMonth) : null;

  // Most recent weigh-in before today, for the delta.
  const prev = kgSeries(s, '0000-00-00', addDays(t, -1)).pop();
  const series = kgSeries(s, addDays(t, -30), t);

  let pay = payDate(monthKey(t), s.budget.payday);
  if (pay < t) pay = payDate(addMonths(monthKey(t), 1), s.budget.payday);

  const upcoming = [
    { ico: '🚨', label: 'on call', m: nextMark(s, 'oncall', t), c: 'var(--oncall)' },
    { ico: '🏖', label: 'day off', m: nextMark(s, 'off', t), c: 'var(--off)' },
    { ico: '🎉', label: 'holiday', m: nextMark(s, 'holiday', t), c: 'var(--holiday)' },
  ];

  const dueGoals = s.goals
    .filter((g) => g.status !== 'done' && g.target)
    .map((g) => ({ g, left: daysUntilMonthEnd(g.target) ?? 9999 }))
    .sort((a, b) => a.left - b.left)
    .slice(0, 3);


  return (
    <>
      <header className="top">
        <h1><span className="num">00</span>today</h1>
        <button className="btn icon" onClick={openData} aria-label="Data and backup">⚙</button>
      </header>
      <p className="sub">{fmtLong(t)}{driveEnabled() && lastDriveBackupDay() && <> · ☁ {lastDriveBackupDay() === t ? 'backed up today' : `last Drive backup ${fmtShort(lastDriveBackupDay()!)}`}</>}</p>

      <BackupBanner onSetup={openData} />

      {reviewMonth && rv?.started && (
        <button className="card review-card" onClick={() => setReview(reviewMonth)}>
          <span className="spread"><span className="label">📊 {fmtMonthShort(reviewMonth)} review</span><span className="mono" style={{ color: 'var(--accent)', fontSize: 12 }}>open →</span></span>
          <span className="mono" style={{ fontSize: 13 }}>{rv.total ? Math.round((rv.done / rv.total) * 100) : 0}% done · {rv.goal.done} goal tasks · {rv.work.done} workouts{rv.kg.length > 1 ? ` · ${(rv.kg[rv.kg.length - 1].kg - rv.kg[0].kg >= 0 ? '+' : '')}${(rv.kg[rv.kg.length - 1].kg - rv.kg[0].kg).toFixed(1)} kg` : ''}</span>
        </button>
      )}

      <ol className="week">
        <DayCard date={t} s={s} isToday isPast={false} onOpen={setEditing} />
      </ol>

      <div className="section-title">weigh-in</div>
      <div className="card stack">
        <div className="kg-quick">
          <label className="field">
            <span className="label">⚖ today</span>
            <NumInput value={day.kg} onChange={(n) => updateDay(t, (d) => { d.kg = n; })} placeholder="—" />
          </label>
          <label className="field" style={{ width: 110 }}>
            <span className="label">goal</span>
            <NumInput value={s.settings.kgGoal} onChange={(n) => mutate((st) => { st.settings.kgGoal = n; })} placeholder="—" />
          </label>
        </div>
        {prev && (
          <span className="mono faint" style={{ fontSize: 12 }}>
            last: {prev.kg} kg on {fmtShort(prev.d)}
            {day.kg != null && <> · {day.kg - prev.kg >= 0 ? '+' : ''}{(day.kg - prev.kg).toFixed(2)}</>}
          </span>
        )}
        <KgSpark points={series} goal={s.settings.kgGoal} />
        <span className="mono faint" style={{ fontSize: 11 }}>last 30 days</span>
      </div>

      <div className="stats"><StreakTiles s={s} /></div>

      <div className="section-title">coming up</div>
      <div className="card lines upcoming">
        {upcoming.map((u) => (
          <div key={u.label} className="line">
            <span className="nm"><span>{u.ico}</span>
              <span>{u.label}{u.m ? <span className="faint mono" style={{ fontSize: 12 }}> · {fmtShort(u.m.date)}{u.m.run > 1 ? ` (+${u.m.run - 1} more)` : ''}</span> : <span className="faint"> · none planned</span>}</span>
            </span>
            {u.m && <span className="amt" style={{ color: u.c }}>{inDays(daysBetween(t, u.m.date))}</span>}
          </div>
        ))}
        {s.budget.salary > 0 && <div className="line">
          <span className="nm"><span>💶</span><span>payday<span className="faint mono" style={{ fontSize: 12 }}> · {fmtShort(pay)}</span></span></span>
          <span className="amt" style={{ color: 'var(--accent)' }}>{inDays(daysBetween(t, pay))}</span>
        </div>}
      </div>

      <div className="section-title">tomorrow</div>
      <ol className="week">
        <DayCard date={tomorrow} s={s} isToday={false} isPast={false} onOpen={setEditing} label="tmrw" />
      </ol>
      <StatusLegend />

      {dueGoals.length > 0 && (
        <>
          <div className="section-title">goals due next</div>
          <div className="card lines">
            {dueGoals.map(({ g, left }) => (
              <div key={g.id} className="line">
                <span className="nm">{g.title}</span>
                <span className={`due ${left < 0 ? 'late' : left <= 45 ? 'soon' : ''}`}>{left < 0 ? `${-left}d late` : `${left}d`}</span>
                <span className="nt">🎯 {fmtMonthShort(g.target)} · {g.status === 'progress' ? 'in progress' : 'preparing'} · {g.priority}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {editing && <DayEditor date={editing} onDate={setEditing} onClose={() => setEditing(null)} />}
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
    if (st.phase === 'working') return <div className="banner info"><span>☁</span><span className="grow">{st.msg}</span></div>;
    if (st.phase === 'error') {
      return (
        <div className="banner" role="alert">
          <span>☁</span><span className="grow">{st.msg}</span>
          <button className="btn sm" onClick={() => (tokenValid() ? backupNow() : signIn())}>{tokenValid() ? 'retry' : 'sign in'}</button>
          {toast}
        </div>
      );
    }
    if (driveBackupDue() && !tokenValid()) {
      return (
        <div className="banner">
          <span>☁</span><span className="grow">Today's Drive backup is waiting. Sign in to Google to run it.</span>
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
      <span>💾</span>
      <span className="grow">{age == null ? 'No backup yet.' : `Last backup ${age} days ago.`} Your phone holds the only copy.</span>
      <div className="stack" style={{ gap: 6 }}>
        <button className="btn sm" onClick={async () => { if (await exportBackup()) show('backup saved ✓'); }}>export</button>
        <button className="btn sm" onClick={onSetup}>{clientId() ? 'use Drive' : 'set up Drive'}</button>
      </div>
      {toast}
    </div>
  );
}
