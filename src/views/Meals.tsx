/**
 * Meal windows: the same parts of every day set aside for eating. The strip under today's arc names them and lights
 * the one that is open; the editor changes them (it also sits under routines).
 */
import { useState } from 'react';
import { Ic, Plus, Trash2 } from '../icons';
import { byTime, MAX_MEALS, mealState, mins, windowText } from '../meals';
import { nowMins, setMeals, uid, useApp } from '../store';
import type { Meal } from '../types';
import { Sheet } from '../ui';

/** The windows in the order of the day, under the arc. Tap to change them. */
export function MealStrip({ meals }: { meals: Meal[] }) {
  const [open, setOpen] = useState(false);
  const list = byTime(meals);
  if (!list.length) return null;
  const now = nowMins();
  return (
    <>
      <button className="meals" style={{ ['--n' as string]: list.length <= 4 ? list.length : 3 }} onClick={() => setOpen(true)}
        aria-label={`Meal windows: ${list.map((m) => `${m.name} ${m.from} to ${m.to}`).join(', ')}. Change them.`}>
        {list.map((m) => {
          const st = mealState(m, now);
          return (
            <span key={m.id} className={`meal ${st}`}>
              <b>{m.name}</b>
              <span>{st === 'now' ? `now, until ${m.to}` : windowText(m)}</span>
            </span>
          );
        })}
      </button>
      {open && <Sheet title="meal windows" onClose={() => setOpen(false)}><MealsEditor /></Sheet>}
    </>
  );
}

/** One row per window: its name and when it opens and closes. Saves as you type, once a row makes sense. */
export function MealsEditor() {
  const meals = useApp().settings.meals;
  const add = () => {
    const taken = new Set(meals.map((m) => m.name.toLowerCase()));
    const name = ['breakfast', 'lunch', 'dinner', 'snack'].find((n) => !taken.has(n)) ?? 'meal';
    const at = { breakfast: ['08:00', '09:00'], lunch: ['12:00', '14:00'], dinner: ['20:00', '21:00'] }[name] ?? ['16:00', '16:30'];
    setMeals([...meals, { id: uid(), name, from: at[0], to: at[1] }]);
  };
  return (
    <div className="stack meal-ed">
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>The same every day. They show on today’s arc, a planned thing inside one gets a small mark, and Nova keeps them free when it plans.</p>
      {meals.length === 0 && <p className="empty" style={{ margin: 0 }}>no meal windows.</p>}
      {meals.map((m) => (
        <MealRow key={m.id} meal={m}
          onChange={(next) => setMeals(meals.map((x) => (x.id === m.id ? next : x)))}
          onRemove={() => setMeals(meals.filter((x) => x.id !== m.id), `${m.name} window removed`)} />
      ))}
      {meals.length < MAX_MEALS && <button className="btn accent" style={{ alignSelf: 'flex-start' }} onClick={add}><Ic i={Plus} />add a window</button>}
    </div>
  );
}

function MealRow({ meal, onChange, onRemove }: { meal: Meal; onChange: (m: Meal) => void; onRemove: () => void }) {
  // What is being typed. It reaches the saved windows only while it makes sense (a name, and an end after the start).
  const [d, setD] = useState({ name: meal.name, from: meal.from, to: meal.to });
  const bad = !d.name.trim() ? 'give it a name' : !(mins(d.to) > mins(d.from)) ? 'it has to end after it starts' : '';
  const set = (patch: Partial<typeof d>) => {
    const next = { ...d, ...patch };
    setD(next);
    if (next.name.trim() && mins(next.to) > mins(next.from)) onChange({ ...meal, name: next.name.trim().slice(0, 24), from: next.from, to: next.to });
  };
  return (
    <div className="meal-row">
      <input className="input" value={d.name} maxLength={24} aria-label="name" onChange={(e) => set({ name: e.target.value })} />
      <button className="btn icon" onClick={onRemove} aria-label={`Remove the ${meal.name} window`}><Ic i={Trash2} /></button>
      <label className="meal-time"><span>from</span><input className="input" type="time" value={d.from} onChange={(e) => e.target.value && set({ from: e.target.value })} /></label>
      <label className="meal-time"><span>to</span><input className="input" type="time" value={d.to} onChange={(e) => e.target.value && set({ to: e.target.value })} /></label>
      {bad && <p className="meal-bad" role="alert">{bad}</p>}
    </div>
  );
}
