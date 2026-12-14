import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useReady } from './store';
import { useSync } from './sync';
import { UndoBar } from './ui';
import { CalendarDays, Ic, Settings, Sun, Target, Wallet } from './icons';
import type { LucideIcon } from 'lucide-react';
import { Calendar } from './views/Calendar';
import { Goals } from './views/Goals';
import { Money } from './views/Money';
import { Data } from './views/Data';
import { Today } from './views/Today';
import { Plans } from './views/Plans';
import { GetStarted } from './views/GetStarted';
import { NovaOrb, NovaPanel } from './nova/Nova';
import { showBriefing, startCheckin } from './nova/brain';
import { Cosmos } from './nova/Cosmos';
import { CommandBar } from './nova/CommandBar';
import { Map as MapIcon, Sparkles } from 'lucide-react';

type Tab = 'today' | 'cal' | 'goals' | 'money' | 'plans' | 'data' | 'me';
const TABS: { id: Tab; ico: LucideIcon; label: string }[] = [
  { id: 'today', ico: Sun, label: 'today' },
  { id: 'cal', ico: CalendarDays, label: 'agenda' },
  { id: 'goals', ico: Target, label: 'goals' },
  { id: 'money', ico: Wallet, label: 'money' },
  { id: 'plans', ico: MapIcon, label: 'plans' },
];

export function App() {
  const ready = useReady();
  const [tab, setTab] = useState<Tab>(() => {
    const t = sessionStorage.getItem('tab');
    if (t === 'house' || t === 'travel') { sessionStorage.setItem('plans', t); return 'plans'; } // the old tabs live under plans now
    return (t as Tab) || 'today';
  });
  const go = (t: Tab) => {
    const swap = () => { setTab(t); sessionStorage.setItem('tab', t); window.scrollTo(0, 0); };
    // a smooth slide between tabs where the browser can (View Transitions), in the direction you're going
    const order: Tab[] = ['today', 'cal', 'goals', 'money', 'plans', 'me', 'data'];
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!doc.startViewTransition || t === tab || matchMedia('(prefers-reduced-motion: reduce)').matches) return swap();
    document.documentElement.dataset.vt = order.indexOf(t) > order.indexOf(tab) ? 'fwd' : 'back';
    doc.startViewTransition(() => flushSync(swap));
  };

  // Tapping Nova's notification: "?nova=briefing" when the app opens, or a message from the service worker when it's already open.
  useEffect(() => {
    if (!ready) return;
    const handle = (href: string) => {
      const what = new URL(href, location.href).searchParams.get('nova');
      if (what === 'briefing') void showBriefing();
      if (what === 'checkin') startCheckin();
    };
    if (new URLSearchParams(location.search).has('nova')) {
      handle(location.href);
      history.replaceState(null, '', location.pathname + location.hash);
    }
    const onMsg = (e: MessageEvent) => { if (e.data?.type === 'open' && typeof e.data.url === 'string') handle(e.data.url); };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [ready]);

  return (
    <>
      <Cosmos />
      <main className="app">
        {!ready ? <div className="splash">loading…</div> : (
          <>
            {tab === 'today' && <Today openData={() => go('data')} openGetStarted={() => go('me')} />}
            {tab === 'cal' && <Calendar />}
            {tab === 'goals' && <Goals />}
            {tab === 'money' && <Money />}
            {tab === 'plans' && <Plans />}
            {tab === 'data' && <Data onBack={() => go('today')} />}
            {tab === 'me' && <GetStarted />}
          </>
        )}
      </main>
      <UndoBar />
      {ready && <NovaOrb />}
      {ready && <NovaPanel onGetStarted={() => go('me')} />}
      {ready && <CommandBar go={go} />}
      <nav className="nav">
        <div className="nav-brand" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="brand-mark" /><span className="num">~/</span>nova</div>
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
            <span className="ico"><Ic i={t.ico} /></span>
            {t.label}
          </button>
        ))}
        <button className="nav-extra nav-cmd" onClick={() => dispatchEvent(new Event('open-command-bar'))} aria-label="Command bar">
          <span className="ico mono">⌘K</span>
          quick command
        </button>
        <button className={`nav-extra nav-me${tab === 'me' ? ' on' : ''}`} onClick={() => go('me')} aria-current={tab === 'me' ? 'page' : undefined}>
          <span className="ico"><Ic i={Sparkles} /></span>
          get started
        </button>
        <button className={`nav-extra${tab === 'data' ? ' on' : ''}`} onClick={() => go('data')} aria-current={tab === 'data' ? 'page' : undefined}>
          <span className="ico"><Ic i={Settings} /></span>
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
