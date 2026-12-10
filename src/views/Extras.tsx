import { useEffect, useState } from 'react';
import { syncOn, syncServer, useSync } from '../sync';
import {
  calendarLink, currentSubscription, DEFAULT_PREFS, disablePush, enablePush, getFeatures, pushBlocker, savedPrefs, savePrefs, testEmail, testPush,
  type Features, type PushPrefs,
} from '../notify';
import { useToast } from '../ui';
import { Check, Ic, RefreshCw } from '../icons';
import { AudioLines, Bell, BellOff, CalendarPlus, Copy, Mail, Send } from 'lucide-react';

/** Notifications, calendar and email: things your sync server can do. Shown once sync is on. */
export function ServerExtras() {
  const st = useSync();
  const [f, setF] = useState<Features | null | undefined>(undefined);
  useEffect(() => { if (syncOn() && st.phase !== 'syncing') getFeatures().then(setF); }, [st.phase]);
  if (!syncOn()) return null;
  if (f === undefined) return null;
  if (f === null) return (
    <>
      <div className="section-title">notifications & calendar</div>
      <div className="card"><p className="muted" style={{ margin: 0, fontSize: 14 }}>Your server doesn’t have these yet: it updates itself after the next deploy.</p></div>
    </>
  );
  return (
    <>
      <Notifications f={f} />
      <SiriShortcut />
      <CalendarFeed />
      <DailyEmail f={f} />
    </>
  );
}

const LEADS = [[0, 'at the time'], [10, '10 min before'], [30, '30 min before'], [60, '1 hour before']] as const;

function Notifications({ f }: { f: Features }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [prefs, setPrefs] = useState<PushPrefs>(savedPrefs());
  const [busy, setBusy] = useState(false);
  const [toast, show] = useToast();
  const blocker = pushBlocker();
  useEffect(() => { currentSubscription().then((s) => setOn(!!s)); }, []);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); show(ok); } catch (e) { show((e as Error).message); } finally { setBusy(false); }
  };
  const update = (p: PushPrefs) => { setPrefs(p); if (on) savePrefs(p).catch((e) => show((e as Error).message)); };

  return (
    <>
      <div className="section-title"><Ic i={Bell} />notifications</div>
      <div className="card stack">
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Your server sends them, so they arrive even when the app is closed: a reminder before each thing with a time, a morning summary, and a review on Sunday evening.
        </p>
        {blocker && !on ? <p className="banner info" style={{ margin: 0 }}>{blocker}</p> : on === false ? (
          <button className="btn primary" disabled={busy} onClick={() => run(async () => { await enablePush(f.push.publicKey, prefs); setOn(true); }, 'notifications on ✓')}>
            <Ic i={Bell} />{busy ? 'turning on…' : 'turn on notifications on this device'}
          </button>
        ) : on && (
          <>
            <div className="lines">
              <label className="line toggle-line">
                <span className="nm">reminders for things with a time</span>
                <input type="checkbox" checked={prefs.items} onChange={(e) => update({ ...prefs, items: e.target.checked })} />
              </label>
              {prefs.items && (
                <div className="line"><span className="nm">when</span>
                  <select className="select sm" value={prefs.lead} onChange={(e) => update({ ...prefs, lead: Number(e.target.value) })}>
                    {LEADS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              )}
              <label className="line toggle-line">
                <span className="nm">morning summary</span>
                <input type="checkbox" checked={!!prefs.morning} onChange={(e) => update({ ...prefs, morning: e.target.checked ? DEFAULT_PREFS.morning : null })} />
              </label>
              {prefs.morning && (
                <div className="line"><span className="nm">at</span>
                  <input className="input sm" type="time" value={prefs.morning} onChange={(e) => e.target.value && update({ ...prefs, morning: e.target.value })} style={{ width: 120 }} />
                </div>
              )}
              <label className="line toggle-line">
                <span className="nm">weekly review, Sunday 19:00</span>
                <input type="checkbox" checked={prefs.weekly} onChange={(e) => update({ ...prefs, weekly: e.target.checked })} />
              </label>
            </div>
            <div className="row">
              <button className="btn" disabled={busy} onClick={() => run(testPush, 'sent: it should arrive in a few seconds')}><Ic i={Send} />send a test</button>
              <button className="btn danger" disabled={busy} onClick={() => run(async () => { await disablePush(); setOn(false); }, 'notifications off on this device')}><Ic i={BellOff} />turn off</button>
            </div>
            <span className="mono faint" style={{ fontSize: 11 }}>times are {f.tz.replace('_', ' ')} · {f.push.devices} device{f.push.devices === 1 ? '' : 's'} getting them</span>
          </>
        )}
      </div>
      {toast}
    </>
  );
}

function CalendarFeed() {
  const [link, setLink] = useState<{ https: string; webcal: string } | null>(null);
  const [toast, show] = useToast();
  const load = async (rotate = false) => {
    try { setLink(await calendarLink(rotate)); if (rotate) show('new address: the old one stopped working'); } catch (e) { show((e as Error).message); }
  };
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.https); show('copied ✓'); } catch { show('copy failed: long-press the address instead'); }
  };
  return (
    <>
      <div className="section-title"><Ic i={CalendarPlus} />in your calendar</div>
      <div className="card stack">
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          See your agenda, trips, birthdays and on-call days in Apple Calendar (and its widgets) or Google Calendar. Read-only: you still plan in the app. Calendars refresh it about every hour.
        </p>
        {!link ? (
          <button className="btn" onClick={() => load()}><Ic i={CalendarPlus} />get my calendar link</button>
        ) : (
          <>
            <a className="btn primary" href={link.webcal}><Ic i={CalendarPlus} />add to Calendar</a>
            <code className="cal-link">{link.https}</code>
            <div className="row">
              <button className="btn sm" onClick={copy}><Ic i={Copy} />copy</button>
              <button className="btn sm" onClick={() => { if (confirm('Make a new calendar address?\n\nThe old one stops working: calendars subscribed to it need the new one.')) load(true); }}><Ic i={RefreshCw} />new address</button>
            </div>
            <span className="mono faint" style={{ fontSize: 11 }}>anyone with this address can see your agenda: keep it to yourself.<br />Google Calendar: Other calendars → + → From URL → paste.</span>
          </>
        )}
      </div>
      {toast}
    </>
  );
}

function DailyEmail({ f }: { f: Features }) {
  const [toast, show] = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="section-title"><Ic i={Mail} />daily email</div>
      <div className="card stack">
        {f.email ? (
          <>
            <div className="lines">
              <div className="line"><span className="nm">every day at</span><span className="amt"><span className="tag ok"><Ic i={Check} />{f.email.at}</span></span></div>
              <div className="line"><span className="nm">to</span><span className="amt mono" style={{ fontSize: 12 }}>{f.email.to}</span></div>
            </div>
            <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={async () => { setBusy(true); try { await testEmail(); show('sent: check your inbox'); } catch (e) { show((e as Error).message); } finally { setBusy(false); } }}>
              <Ic i={Send} />send today’s email now
            </button>
          </>
        ) : (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Off. A short summary of your day in your inbox every morning. It needs a free Resend account: the steps are in the README under “Daily email”.
          </p>
        )}
      </div>
      {toast}
    </>
  );
}

/** "Hey Siri, add to agenda" → say "gym tomorrow at 6 pm" → it lands in a free slot, with the right emoji. */
function SiriShortcut() {
  const [open, setOpen] = useState(false);
  const [toast, show] = useToast();
  const url = new URL('/api/add', syncServer()).href;
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); show('copied ✓'); } catch { show('copy failed: long-press to copy'); } };
  return (
    <>
      <div className="section-title"><Ic i={AudioLines} />siri</div>
      <div className="card stack">
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          “Hey Siri, add to agenda” → say <b>“gym tomorrow at 6 pm”</b> → <b>💪 18:00 gym</b> goes into tomorrow’s first free slot, with the emoji you usually use. Siri reads back what it added.
        </p>
        {!open ? <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setOpen(true)}><Ic i={AudioLines} />set it up (2 minutes)</button> : (
          <ol className="steps">
            <li>Open the <b>Shortcuts</b> app → <b>+</b>. Name it <b>Add to agenda</b>: that’s what you’ll say to Siri.</li>
            <li>Add the action <b>Dictate Text</b>.</li>
            <li>Add <b>Get Contents of URL</b> and set the URL to
              <code className="cal-link" onClick={() => copy(url)}>{url}</code>
              <button className="btn sm" onClick={() => copy(url)}><Ic i={Copy} />copy</button>
            </li>
            <li>In that action, tap <b>›</b> (show more):
              <ul>
                <li>Method: <b>POST</b></li>
                <li>Headers → add: <code>Authorization</code> = <code>Bearer </code> followed by your sync key</li>
                <li>Request Body: <b>JSON</b> → add a <b>Text</b> field <code>text</code> = the <b>Dictated Text</b> variable</li>
              </ul>
            </li>
            <li>Add <b>Get Dictionary Value</b>: Value for key <code>say</code> in <b>Contents of URL</b>.</li>
            <li>Add <b>Speak Text</b> with the <b>Dictionary Value</b>.</li>
            <li>Try it: “Hey Siri, add to agenda”, then “dinner with Nikos friday 8 pm”.</li>
          </ol>
        )}
        <span className="mono faint" style={{ fontSize: 11 }}>
          understands: today, tomorrow, friday, next tuesday, 12 jan, 24/1, the 15th, in 3 days, next week · 18:00, 6pm, half past seven. No day said → today (or tomorrow if the time already passed). Works from the Action Button and the Watch too.
        </span>
      </div>
      {toast}
    </>
  );
}
