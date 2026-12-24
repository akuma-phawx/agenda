/**
 * Life: the long-running parts of the plan (goals, money, travel, the house, people) in one place, each showing
 * where it stands, plus the way into reviews, routines, your profile and the settings.
 */
import { useState } from 'react';
import { PiggyBank, Repeat, Sprout, UserRound } from 'lucide-react';
import { daysUntil, turns, upcomingBirthdays } from '../birthdays';
import { addMonths, daysUntilMonthEnd, dow, fmtMonth, fmtMonthShort, fmtShort, monthKey, today } from '../dates';
import { FlagCode, placeName } from '../flags';
import { Cake, ChartColumn, ChevronRight, House as HouseIcon, Ic, Plane, Settings, Target, Trophy, Wallet } from '../icons';
import { answer, run, unanswered } from '../habits';
import { goTo } from '../nav';
import { totalProgress } from '../profile';
import { computeStats, pct } from '../stats';
import { eur, perfectStreak, useApp } from '../store';
import { countryStats, currentOrNextTrip, travelTotals, tripDays } from '../travel';
import { achievements } from '../achievements';
import { calcAmount } from './House';
import { payDate, transfers } from './Money';
import { nextTarget } from './Savings';
import { latest } from '../savings';
import { Routines } from './Routines';
import { StatsView } from './Stats';
import { reviewMonthForToday, MonthReview } from './Review';
import { whenTxt } from './Birthdays';

const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const between = (a: string, b: string) => Math.round((new Date(b + 'T12:00').getTime() - new Date(a + 'T12:00').getTime()) / 86400000);

export function Life() {
  const s = useApp();
  const t = today();
  const [sheet, setSheet] = useState<'stats' | 'routines' | 'review' | null>(null);

  // goals
  const open = s.goals.filter((g) => g.status !== 'done');
  const done = s.goals.length - open.length;
  const nextGoal = open.filter((g) => g.target).sort((a, b) => a.target.localeCompare(b.target))[0];
  const goalLeft = nextGoal ? daysUntilMonthEnd(nextGoal.target) : null;

  // money
  let pay = payDate(monthKey(t), s.budget.payday);
  if (pay < t) pay = payDate(addMonths(monthKey(t), 1), s.budget.payday);
  const flow = transfers(s.budget);
  const rest = flow.find((x) => x.g.remainder);
  const spending = rest ? rest.transfer - rest.sub : s.budget.salary - flow.reduce((a, x) => a + x.transfer, 0);

  // travel
  const trip = currentOrNextTrip(s, t);
  const totals = travelTotals(countryStats(s, t));
  const onTrip = trip && trip.from <= t;

  // house
  const h = s.house;
  const need = h.items.reduce((a, it) => a + (it.calc ? calcAmount(h, it.calc) : it.amount ?? 0), 0);
  const have = Math.min(1, need ? h.myMoney / need : 0);

  // savings plan
  const saving = nextTarget(s, t);
  const saved = latest(s.savings, t)?.amount ?? 0;

  // habits
  const habits = s.habits.filter((x) => t >= x.since);
  const lead = habits[0];
  const leadRun = lead ? run(lead, t) : 0;
  const stillOpen = unanswered(s.habits, t).length;

  // people
  const bdays = upcomingBirthdays(s, 60, t);

  // you
  const st = computeStats(s, t);
  const streak = perfectStreak(s);
  const badges = achievements(s);
  const profile = totalProgress(s.profile);
  const month = reviewMonthForToday() ?? monthKey(t);

  return (
    <>
      <header className="top"><h1>life</h1></header>

      <div className="life-grid">
        <button className="tile wide" onClick={() => goTo('habits')}>
          <span className="tile-name"><Ic i={Sprout} />habits</span>
          {lead ? (
            <>
              <span className="tile-big">{leadRun}<small> day{leadRun === 1 ? '' : 's'} in a row</small></span>
              <span className="tile-sub">{lead.name}{answer(lead, t) === 'slipped' && <span className="bad"> · slipped today</span>}</span>
              {stillOpen > 0 && <span className="tile-sub"><span className="warm">{stillOpen === 1 && habits.length === 1 ? 'today is still to answer' : `${stillOpen} still to answer today`}</span></span>}
              {habits.length > 1 && <span className="tile-foot">{habits.slice(1, 4).map((x) => `${x.name}: ${run(x, t)}`).join(' · ')}{habits.length > 4 && ` · and ${habits.length - 4} more`}</span>}
            </>
          ) : <span className="tile-sub">{s.habits.length ? `Counting starts ${fmtShort(s.habits[0].since).toLowerCase()}.` : 'One answer a day, and the days in a row add up. Start with no alcohol, or anything you name.'}</span>}
        </button>
        <button className="tile" onClick={() => goTo('goals', 'goals')}>
          <span className="tile-name"><Ic i={Target} />goals</span>
          {s.goals.length ? (
            <>
              <span className="tile-big">{done}<small> of {s.goals.length} reached</small></span>
              <span className="tile-bar"><i style={{ width: `${(done / s.goals.length) * 100}%` }} /></span>
              {nextGoal && <span className="tile-sub">next: {nextGoal.title}{goalLeft != null && <span className={goalLeft < 0 ? 'bad' : goalLeft <= 45 ? 'warm' : ''}> · {goalLeft < 0 ? `${-goalLeft} days late` : fmtMonthShort(nextGoal.target)}</span>}</span>}
            </>
          ) : <span className="tile-sub">Nothing set yet. What do you want this year?</span>}
        </button>

        <button className="tile" onClick={() => goTo('money')}>
          <span className="tile-name"><Ic i={Wallet} />money</span>
          {s.budget.salary > 0 ? (
            <>
              <span className="tile-big">{inDays(between(t, pay)).replace('in ', '')}<small> {between(t, pay) > 1 ? 'to payday' : 'is payday'}</small></span>
              <span className="tile-sub">{eur(spending, 0)} left to spend each month</span>
            </>
          ) : <span className="tile-sub">Set your salary and where it goes each month.</span>}
        </button>

        <button className={`tile wide trip${trip ? '' : ' empty'}`} onClick={() => goTo('plans', 'travel')}>
          <span className="tile-name"><Ic i={Plane} />travel</span>
          {trip ? (
            <>
              <span className="tile-big"><FlagCode code={trip.country} size="md" /> {trip.cities || placeName(trip.country)}</span>
              <span className="tile-sub">{onTrip ? `day ${between(trip.from, t) + 1} of ${tripDays(trip)}` : `${inDays(between(t, trip.from))} · ${fmtShort(trip.from)} to ${fmtShort(trip.to)}`}{trip.note && ` · ${trip.note}`}</span>
            </>
          ) : <span className="tile-sub">No trip planned.</span>}
          <span className="tile-foot">{totals.countries} countries on {totals.continents} continents{totals.bucket > 0 && ` · ${totals.bucket} on the bucket list`}</span>
        </button>

        <button className="tile wide" onClick={() => goTo('savings')}>
          <span className="tile-name"><Ic i={PiggyBank} />savings plan</span>
          {saving ? (
            <>
              <span className="tile-big">{eur(saved, 0)}<small> of {eur(saving.target.amount, 0)}</small></span>
              <span className="tile-bar"><i style={{ width: `${Math.max(0, Math.min(100, (saved / saving.target.amount) * 100))}%` }} /></span>
              <span className="tile-sub">by {fmtMonth(saving.target.by)}{saving.perMonth != null && <> · {eur(saving.perMonth, 0)} a month needed</>}{saving.state === 'late' && <span className="bad"> · the date has passed</span>}</span>
            </>
          ) : s.savings.targets.length ? <span className="tile-big">{eur(saved, 0)}<small> · every target reached</small></span>
            : <span className="tile-sub">An amount and a date. See what every month has to bring in.</span>}
        </button>

        <button className="tile" onClick={() => goTo('plans', 'house')}>
          <span className="tile-name"><Ic i={HouseIcon} />house</span>
          {h.price > 0 ? (
            <>
              <span className="tile-big">{Math.round(have * 100)}%<small> of the cash</small></span>
              <span className="tile-bar"><i style={{ width: `${have * 100}%` }} /></span>
              <span className="tile-sub">{eur(h.myMoney, 0)} of {eur(need, 0)}</span>
            </>
          ) : <span className="tile-sub">Work out what buying a place costs.</span>}
        </button>

        <button className="tile" onClick={() => goTo('goals', 'bdays')}>
          <span className="tile-name"><Ic i={Cake} />birthdays</span>
          {bdays.length ? (
            <>
              <span className="tile-big">{bdays[0].b.name}</span>
              <span className="tile-sub">{turns(bdays[0].b, bdays[0].date) ? `turns ${turns(bdays[0].b, bdays[0].date)} ` : ''}{dow(bdays[0].date).toLowerCase()} {fmtShort(bdays[0].date).toLowerCase()} · {whenTxt(daysUntil(bdays[0].date))}</span>
              {bdays[1] && <span className="tile-foot">then {bdays[1].b.name}, {fmtShort(bdays[1].date).toLowerCase()}</span>}
            </>
          ) : <span className="tile-sub">{s.birthdays.length ? 'None in the next two months.' : 'Add the people you don’t want to forget.'}</span>}
        </button>
      </div>

      <div className="section-title">you</div>
      <div className="card lines linklist">
        <button className="line" onClick={() => setSheet('stats')}>
          <span className="nm ico-line"><Ic i={ChartColumn} />how you’re doing</span>
          <span className="amt"><Ic i={ChevronRight} /></span>
          <span className="nt">{st.all.total ? `${Math.round(pct(st.all) * 100)}% of what you planned got done` : 'nothing tracked yet'}{streak > 0 && ` · ${streak} perfect day${streak === 1 ? '' : 's'} in a row`}</span>
        </button>
        <button className="line" onClick={() => setSheet('review')}>
          <span className="nm ico-line"><Ic i={Trophy} />{fmtMonth(month).split(' ')[0].toLowerCase()} in review</span>
          <span className="amt"><Ic i={ChevronRight} /></span>
          <span className="nt">{badges.filter((b) => b.got).length} of {badges.length} achievements earned</span>
        </button>
        <button className="line" onClick={() => setSheet('routines')}>
          <span className="nm ico-line"><Ic i={Repeat} />routines</span>
          <span className="amt"><Ic i={ChevronRight} /></span>
          <span className="nt">{s.recurring.length ? `${s.recurring.filter((r) => !r.paused).length} things repeat on their own` : 'things that repeat every week'}{s.settings.meals.length > 0 && ` · ${s.settings.meals.length} meal window${s.settings.meals.length === 1 ? '' : 's'}`}</span>
        </button>
        <button className="line" onClick={() => goTo('me')}>
          <span className="nm ico-line"><Ic i={UserRound} />what Nova knows about you</span>
          <span className="amt"><Ic i={ChevronRight} /></span>
          <span className="nt">{profile.pct}% filled in{s.profile.facts.length > 0 && ` · ${s.profile.facts.length} things picked up in conversation`}</span>
        </button>
        <button className="line" onClick={() => goTo('data')}>
          <span className="nm ico-line"><Ic i={Settings} />settings</span>
          <span className="amt"><Ic i={ChevronRight} /></span>
          <span className="nt">connections, sync, notifications, look, backups</span>
        </button>
      </div>

      {sheet === 'stats' && <StatsView onClose={() => setSheet(null)} />}
      {sheet === 'routines' && <Routines onClose={() => setSheet(null)} />}
      {sheet === 'review' && <MonthReview mkey={month} onClose={() => setSheet(null)} />}
    </>
  );
}
