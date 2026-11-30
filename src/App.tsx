import { useState } from 'react';
import { useReady } from './store';
import { Calendar } from './views/Calendar';
import { Goals } from './views/Goals';
import { Money } from './views/Money';
import { HouseView } from './views/House';
import { Data } from './views/Data';

type Tab = 'cal' | 'goals' | 'money' | 'house' | 'data';
const TABS: { id: Tab; ico: string; label: string }[] = [
  { id: 'cal', ico: '▦', label: 'agenda' },
  { id: 'goals', ico: '◎', label: 'goals' },
  { id: 'money', ico: '€', label: 'money' },
  { id: 'house', ico: '⌂', label: 'house' },
  { id: 'data', ico: '⚙', label: 'data' },
];

export function App() {
  const ready = useReady();
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem('tab') as Tab) || 'cal');
  const go = (t: Tab) => { setTab(t); sessionStorage.setItem('tab', t); window.scrollTo(0, 0); };

  return (
    <>
      <main className="app">
        {!ready ? <div className="splash">loading…</div> : (
          <>
            {tab === 'cal' && <Calendar />}
            {tab === 'goals' && <Goals />}
            {tab === 'money' && <Money />}
            {tab === 'house' && <HouseView />}
            {tab === 'data' && <Data />}
          </>
        )}
      </main>
      <nav className="nav">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <span className="ico">{t.ico}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </>
  );
}
