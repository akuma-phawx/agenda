import { Fragment, useEffect } from 'react';
import { Activity, CalendarDays, Inbox as InboxIcon, Map as MapIcon, Orbit, PiggyBank, Sparkles, Sprout, Sun, Target, Wallet, type LucideIcon } from 'lucide-react';
import { novaChat, useApp, useReady } from './store';
import { useSync } from './sync';
import { UndoBar } from './ui';
import { ChevronLeft, Ic, Settings } from './icons';
import { DOCK, UNDER_LIFE, dockOf, go, useTab, type Tab } from './nav';
import { pulse } from './remote';
import { Calendar } from './views/Calendar';
import { Goals } from './views/Goals';
import { Habits } from './views/Habits';
import { Money } from './views/Money';
import { SavingsView } from './views/Savings';
import { Data } from './views/Data';
import { Today } from './views/Today';
import { Plans } from './views/Plans';
import { GetStarted } from './views/GetStarted';
import { Inbox } from './views/Inbox';
import { Apps } from './views/Apps';
import { Life } from './views/Life';
import { NovaOrb, NovaPanel } from './nova/Nova';
import { showBriefing, startCheckin } from './nova/brain';
import { Cosmos } from './nova/Cosmos';
import { CommandBar } from './nova/CommandBar';

const META: Record<Tab, { ico: LucideIcon; label: string }> = {
  today: { ico: Sun, label: 'today' },
  cal: { ico: CalendarDays, label: 'agenda' },
  inbox: { ico: InboxIcon, label: 'inbox' },
  apps: { ico: Activity, label: 'apps' },
  life: { ico: Orbit, label: 'life' },
  habits: { ico: Sprout, label: 'habits' },
  goals: { ico: Target, label: 'goals' },
  money: { ico: Wallet, label: 'money' },
  savings: { ico: PiggyBank, label: 'savings plan' },
  plans: { ico: MapIcon, label: 'travel & house' },
  me: { ico: Sparkles, label: 'about you' },
  data: { ico: Settings, label: 'settings' },
};

export function App() {
  const ready = useReady();
  const chat = novaChat(useApp());
  const tab = useTab();
  const p = pulse.use(90_000).data;
  const lit = dockOf(tab);
  const needs = p?.mail?.needs ?? 0;
  const trouble = p?.apps?.issues.length ?? 0;

  // Tapping a notification: "?nova=briefing" opens Nova, "?open=apps" a tab. Either as the app opens, or as a
  // message from the service worker when it's already open.
  useEffect(() => {
    if (!ready) return;
    const handle = (href: string) => {
      const q = new URL(href, location.href).searchParams;
      const what = q.get('nova');
      if (what && !novaChat()) go('today'); // Nova's chat is off: the briefing and the day's list are on Today
      else if (what === 'briefing') void showBriefing();
      else if (what === 'checkin') startCheckin();
      const open = q.get('open');
      if (open && open in META) go(open as Tab);
    };
    const q = new URLSearchParams(location.search);
    if (q.has('nova') || q.has('open')) {
      handle(location.href);
      history.replaceState(null, '', location.pathname + location.hash);
    }
    const onMsg = (e: MessageEvent) => { if (e.data?.type === 'open' && typeof e.data.url === 'string') handle(e.data.url); };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [ready]);

  const badge = (t: Tab) => (t === 'inbox' && needs ? <span className="dock-badge">{needs > 9 ? '9+' : needs}</span> : t === 'apps' && trouble ? <span className="dock-badge bad" aria-label={`${trouble} with a problem`}>!</span> : null);

  return (
    <>
      <Cosmos />
      <main className={`app tab-${tab}`}>
        {!ready ? <div className="splash">loading…</div> : (
          <>
            {UNDER_LIFE.includes(tab) && <button className="back" onClick={() => go('life')}><Ic i={ChevronLeft} />life</button>}
            {tab === 'today' && <Today />}
            {tab === 'cal' && <Calendar />}
            {tab === 'inbox' && <Inbox />}
            {tab === 'apps' && <Apps />}
            {tab === 'life' && <Life />}
            {tab === 'habits' && <Habits />}
            {tab === 'goals' && <Goals />}
            {tab === 'money' && <Money />}
            {tab === 'savings' && <SavingsView />}
            {tab === 'plans' && <Plans />}
            {tab === 'data' && <Data />}
            {tab === 'me' && <GetStarted />}
          </>
        )}
      </main>
      <UndoBar />
      {ready && chat && <NovaOrb />}
      {ready && chat && <NovaPanel onGetStarted={() => go('me')} />}
      {ready && <CommandBar />}
      <nav className="nav" aria-label="Main">
        <div className="nav-brand" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="brand-mark" />nova</div>
        <div className="dock">
          {DOCK.map((t) => (
            <Fragment key={t}>
              <button className={`dock-btn${lit === t ? ' on' : ''}`} onClick={() => go(t)} aria-current={lit === t ? 'page' : undefined}>
                <span className="ico"><Ic i={META[t].ico} />{badge(t)}</span>
                <span className="dock-label">{META[t].label}</span>
              </button>
              {t === 'life' && (
                <div className="nav-sub">
                  {(['habits', 'goals', 'money', 'savings', 'plans'] as Tab[]).map((s) => (
                    <button key={s} className={tab === s ? 'on' : ''} onClick={() => go(s)} aria-current={tab === s ? 'page' : undefined}>{META[s].label}</button>
                  ))}
                </div>
              )}
            </Fragment>
          ))}
        </div>
        <div className="nav-foot">
          <button className="nav-extra" onClick={() => dispatchEvent(new Event('open-command-bar'))}><span className="ico kbd">⌘K</span>search or add</button>
          <button className={`nav-extra${tab === 'me' ? ' on' : ''}`} onClick={() => go('me')}><span className="ico"><Ic i={Sparkles} /></span>about you</button>
          <button className={`nav-extra${tab === 'data' ? ' on' : ''}`} onClick={() => go('data')}><span className="ico"><Ic i={Settings} /></span>settings<SyncDot /></button>
        </div>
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
