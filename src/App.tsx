import { useState } from 'react';
import { useReady } from './store';
import { useSync } from './sync';
import { UndoBar } from './ui';
import { Calendar } from './views/Calendar';
import { Goals } from './views/Goals';
import { Money } from './views/Money';
import { HouseView } from './views/House';
import { Data } from './views/Data';
import { Today } from './views/Today';
import { TravelView } from './views/Travel';

type Tab = 'today' | 'cal' | 'goals' | 'money' | 'house' | 'travel' | 'data';
const TABS: { id: Tab; ico: string; label: string }[] = [
  { id: 'today', ico: '◉', label: 'today' },
  { id: 'cal', ico: '▦', label: 'agenda' },
  { id: 'goals', ico: '◎', label: 'goals' },
  { id: 'money', ico: '€', label: 'money' },
  { id: 'house', ico: '⌂', label: 'house' },
  { id: 'travel', ico: '✈', label: 'travel' },
];

export function App() {
  const ready = useReady();
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem('tab') as Tab) || 'today');
  const go = (t: Tab) => { setTab(t); sessionStorage.setItem('tab', t); window.scrollTo(0, 0); };

  return (
    <>
      <main className="app">
        {!ready ? <div className="splash">loading…</div> : (
          <>
            {tab === 'today' && <Today openData={() => go('data')} />}
            {tab === 'cal' && <Calendar />}
            {tab === 'goals' && <Goals />}
            {tab === 'money' && <Money />}
            {tab === 'house' && <HouseView />}
            {tab === 'travel' && <TravelView />}
            {tab === 'data' && <Data onBack={() => go('today')} />}
          </>
        )}
      </main>
      <UndoBar />
      <nav className="nav">
        <div className="nav-brand" aria-hidden="true"><span className="num">~/</span>agenda</div>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <span className="ico">{t.ico}</span>
            {t.label}
          </button>
        ))}
        <button className={`nav-extra${tab === 'data' ? ' on' : ''}`} onClick={() => go('data')} aria-current={tab === 'data' ? 'page' : undefined}>
          <span className="ico">⚙</span>
          data & backup
          <SyncDot />
        </button>
      </nav>
    </>
  );
}

/** Desktop sidebar: a small dot showing the server sync state (hidden when sync is off). */
function SyncDot() {
  const st = useSync();
  if (st.phase === 'off') return null;
  const title = st.phase === 'synced' ? 'synced' : st.msg || st.phase;
  return <span className={`sync-dot ${st.phase}`} title={title} aria-label={`sync: ${title}`} />;
}
