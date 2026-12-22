/**
 * Inbox: your mail, sorted. The server reads the mailbox (server/mail.mjs) and Nova gives every new message a
 * line and a label; this screen shows what needs you first. Replies are saved to Drafts, never sent from here.
 */
import { useEffect, useRef, useState } from 'react';
import { Archive, CalendarPlus, CheckCheck, ExternalLink, Mail, MailOpen, Paperclip, PenLine, Reply, Search, Star } from 'lucide-react';
import { Ic, RefreshCw, Sparkles, Trash2, TriangleAlert } from '../icons';
import { addDays, dow, fmtShort, today } from '../dates';
import { go } from '../nav';
import { openNova } from '../nova/brain';
import { unlockAudio } from '../nova/voice';
import { draftReply, mailAction, mailData, mailWhen, pulse, readMail, searchMail, type MailAction, type MailItem, type MailMessage } from '../remote';
import { addItem, novaChat } from '../store';
import { syncOn } from '../sync';
import { Sheet, useToast } from '../ui';
import { ConnectButton } from './Connections';

type Filter = 'needs' | 'unread' | 'all';
export const CAT_WORD: Record<string, string> = {
  reply: 'wants a reply', todo: 'to do', event: 'plan', info: 'fyi', receipt: 'receipt', newsletter: 'newsletter', promo: 'offer', social: 'social', security: 'security',
};
const initial = (name: string) => (name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
const hue = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const whenWord = (d: string) => { const t = today(); return d === t ? 'today' : d === addDays(t, 1) ? 'tomorrow' : `${dow(d).toLowerCase()} ${fmtShort(d).toLowerCase()}`; };

/** One sentence for the whole inbox. */
export function inboxLine(needs: number, unread: number) {
  if (needs === 0) return unread ? 'Nothing needs you.' : 'All clear.';
  return needs === 1 ? 'One needs you.' : `${needs} need you.`;
}

function Row({ m, onOpen }: { m: MailItem; onOpen: () => void }) {
  const t = m.triage;
  return (
    <button className={`mailrow${m.unread ? ' unread' : ''}${m.needs ? ' needs' : ''}`} onClick={onOpen}>
      <span className="avatar" style={{ ['--h' as string]: hue(m.fromAddr || m.from) }} aria-hidden="true">{initial(m.from)}</span>
      <span className="mailrow-main">
        <span className="mailrow-top">
          <span className="mailrow-from">{m.from}{m.count > 1 && <span className="mailrow-count">{m.count}</span>}</span>
          <span className="mailrow-when">{m.starred && <Ic i={Star} className="starred" />}{m.attach && <Ic i={Paperclip} />}{mailWhen(m.date)}</span>
        </span>
        <span className="mailrow-subject">{m.subject}</span>
        <span className={`mailrow-sum${t?.sum ? ' nova' : ''}`}>{t?.sum || m.snippet}</span>
        {t && (m.needs || t.when) && (
          <span className="mailrow-tags">
            {m.needs && <span className={`tag ${t.cat === 'reply' ? 'warn' : 'info'}`}>{CAT_WORD[t.cat] ?? t.cat}</span>}
            {t.when && <span className="tag">{whenWord(t.when)}{t.time && ` ${t.time}`}</span>}
            {m.needs && t.todo && <span className="mailrow-todo">{t.todo}</span>}
          </span>
        )}
      </span>
    </button>
  );
}

function MessageSheet({ item, onClose }: { item: Pick<MailItem, 'id' | 'from' | 'subject'> & Partial<MailItem>; onClose: () => void }) {
  const [msg, setMsg] = useState<MailMessage | null>(null);
  const [err, setErr] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState('');
  const [plan, setPlan] = useState<{ date: string; text: string } | null>(null);
  const [toast, show] = useToast();
  const box = useRef<HTMLTextAreaElement>(null);
  const inInbox = !/~a~/.test(item.id);
  const t = item.triage ?? null;

  useEffect(() => {
    let live = true;
    readMail(item.id).then((m) => live && setMsg(m)).catch((e) => live && setErr((e as Error).message));
    return () => { live = false; };
  }, [item.id]);

  const act = async (what: MailAction, close = true) => {
    setBusy(what);
    // show it at once; the server follows
    mailData.patch((d) => ({
      ...d,
      messages: what === 'archive' || what === 'trash' ? d.messages.filter((m) => m.id !== item.id)
        : d.messages.map((m) => (m.id !== item.id ? m : { ...m, ...(what === 'read' || what === 'done' ? { unread: false } : {}), ...(what === 'unread' ? { unread: true } : {}), ...(what === 'done' ? { handled: true, needs: false } : {}), ...(what === 'star' ? { starred: true } : {}), ...(what === 'unstar' ? { starred: false } : {}) })),
    }));
    try { const r = await mailAction(item.id, what); show(r.done); void mailData.refresh().then(() => pulse.refresh()); if (close) setTimeout(onClose, 350); }
    catch (e) { show((e as Error).message); void mailData.refresh(); }
    finally { setBusy(''); }
  };

  const saveDraft = async () => {
    setBusy('draft');
    try { const r = await draftReply(item.id, reply); setReply(''); show(`saved in ${r.saved.replace(/^\[Gmail\]\//, '')}: open your mail app to send it`); }
    catch (e) { show((e as Error).message); }
    finally { setBusy(''); }
  };

  const askNova = () => {
    unlockAudio(); onClose();
    openNova(
      `Draft a reply to the email from ${item.from} with the subject "${item.subject}" (message id ${item.id}). Read it first. Keep my reply short and in my voice, and save it as a draft once I approve.`,
      undefined, `Draft a reply to ${item.from}: “${item.subject}”`,
    );
  };

  const gmail = msg && /@(gmail|googlemail)\.com$/i.test(msg.me) && msg.msgid;

  return (
    <Sheet title="message" onClose={onClose}>
      <div className="stack mail-sheet">
        <div>
          <h3 className="mail-subject">{msg?.subject ?? item.subject}</h3>
          <p className="mail-meta">
            <b>{msg?.from ?? item.from}</b>{msg && <span className="faint"> {msg.fromAddr}</span>}
            {msg && <><br /><span className="faint">to {msg.to.map((a) => (a.address === msg.me ? 'me' : a.name || a.address)).join(', ') || 'me'} · {new Date(msg.date).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></>}
          </p>
        </div>

        {t?.sum && (
          <div className="nova-note">
            <span className="nova-note-by"><Ic i={Sparkles} />Nova</span>
            <p>{t.sum.replace(/[.\s]+$/, '')}.</p>
            {t.todo && <p className="nova-todo">{t.todo}</p>}
          </div>
        )}

        <div className="row mail-acts">
          {novaChat() && <button className="btn primary" onClick={askNova}><Ic i={Sparkles} />reply with Nova</button>}
          <button className="btn" onClick={() => { box.current?.focus(); box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}><Ic i={Reply} />reply</button>
          <button className="btn" onClick={() => setPlan(plan ? null : { date: t?.when && t.when >= today() ? t.when : today(), text: `${t?.time ? `${t.time} ` : ''}${t?.todo || item.subject}`.slice(0, 120) })}><Ic i={CalendarPlus} />to agenda</button>
        </div>

        {plan && (
          <div className="card stack to-agenda">
            <div className="grid2">
              <label className="field"><span className="label">day</span><input className="input" type="date" min={today()} value={plan.date} onChange={(e) => e.target.value && setPlan({ ...plan, date: e.target.value })} /></label>
              <label className="field"><span className="label">what</span><input className="input" value={plan.text} maxLength={120} onChange={(e) => setPlan({ ...plan, text: e.target.value })} /></label>
            </div>
            <button className="btn primary" disabled={!plan.text.trim()} onClick={() => { if (addItem(plan.date, plan.text.trim(), `added to ${whenWord(plan.date)}: ${plan.text.trim()}`)) { setPlan(null); show(`on your agenda for ${whenWord(plan.date)}`); } else show(`${whenWord(plan.date)} is full (5 things)`); }}>add to {whenWord(plan.date)}</button>
          </div>
        )}

        {err ? <p className="banner bad"><Ic i={TriangleAlert} /><span className="grow">{err}</span></p>
          : !msg ? <p className="hint">fetching the message…</p>
          : (
            <>
              <div className="mail-body">{msg.text || 'This message has no text.'}{msg.cut && <p className="hint">The rest is cut off here: open it in your mail app for the full text.</p>}</div>
              {msg.attachments.length > 0 && (
                <ul className="attachments">
                  {msg.attachments.map((a, i) => <li key={i}><Ic i={Paperclip} />{a.name}<span className="faint">{a.size > 0 && ` ${a.size > 1e6 ? `${(a.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(a.size / 1000))} KB`}`}</span></li>)}
                </ul>
              )}
            </>
          )}

        <label className="field">
          <span className="label">your reply</span>
          <textarea ref={box} className="textarea" rows={4} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write it here. It’s saved to your Drafts folder with the original quoted, and you send it from your mail app." />
        </label>
        <button className="btn" disabled={!reply.trim() || busy === 'draft'} onClick={saveDraft}><Ic i={PenLine} />{busy === 'draft' ? 'saving…' : 'save to drafts'}</button>

        {inInbox && (
          <div className="row mail-tidy">
            <button className="btn sm" disabled={!!busy} onClick={() => act(item.handled ? 'undone' : 'done')}><Ic i={CheckCheck} />{item.handled ? 'needs me after all' : 'done'}</button>
            <button className="btn sm" disabled={!!busy} onClick={() => act('archive')}><Ic i={Archive} />archive</button>
            <button className="btn sm" disabled={!!busy} onClick={() => act(item.unread ? 'read' : 'unread', false)}><Ic i={item.unread ? MailOpen : Mail} />mark {item.unread ? 'read' : 'unread'}</button>
            <button className="btn sm" disabled={!!busy} onClick={() => act(item.starred ? 'unstar' : 'star', false)}><Ic i={Star} />{item.starred ? 'unstar' : 'star'}</button>
            <button className="btn sm danger" disabled={!!busy} onClick={() => { if (confirm('Move this message to the trash?')) void act('trash'); }}><Ic i={Trash2} />trash</button>
            {gmail && <a className="btn sm" href={`https://mail.google.com/mail/u/0/#search/rfc822msgid:${encodeURIComponent(String(gmail).replace(/^<|>$/g, ''))}`} target="_blank" rel="noreferrer"><Ic i={ExternalLink} />open in Gmail</a>}
          </div>
        )}
      </div>
      {toast}
    </Sheet>
  );
}

function SearchSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (m: Pick<MailItem, 'id' | 'from' | 'subject'>) => void }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Awaited<ReturnType<typeof searchMail>>['messages'] | null>(null);
  const [err, setErr] = useState('');
  const run = async () => {
    if (q.trim().length < 2) return;
    setBusy(true); setErr('');
    try { setFound((await searchMail(q.trim())).messages); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Sheet title="find mail" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <div className="search-line">
          <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="a name, a word, or from:maria" enterKeyHint="search" />
          <button className="btn primary" disabled={busy || q.trim().length < 2}>{busy ? 'looking…' : 'find'}</button>
        </div>
        <p className="hint">On Gmail this searches all your mail and understands Gmail’s own words, like <code>from:</code> and <code>has:attachment</code>.</p>
        {err && <p className="banner bad"><Ic i={TriangleAlert} /><span className="grow">{err}</span></p>}
        {found && (found.length ? (
          <div className="maillist">
            {found.map((m) => (
              <button type="button" key={m.id} className={`mailrow${m.unread ? ' unread' : ''}`} onClick={() => onOpen(m)}>
                <span className="avatar" style={{ ['--h' as string]: hue(m.fromAddr || m.from) }} aria-hidden="true">{initial(m.from)}</span>
                <span className="mailrow-main">
                  <span className="mailrow-top"><span className="mailrow-from">{m.from}</span><span className="mailrow-when">{mailWhen(m.date)}</span></span>
                  <span className="mailrow-subject">{m.subject}</span>
                </span>
              </button>
            ))}
          </div>
        ) : <p className="hint">Nothing found for “{q}”.</p>)}
      </form>
    </Sheet>
  );
}

export function Inbox() {
  const st = mailData.use(60_000);
  const [filter, setFilter] = useState<Filter>(() => (sessionStorage.getItem('inbox.filter') as Filter) || 'needs');
  const [open, setOpen] = useState<(Pick<MailItem, 'id' | 'from' | 'subject'> & Partial<MailItem>) | null>(null);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const data = st.data;
  const pick = (f: Filter) => { setFilter(f); sessionStorage.setItem('inbox.filter', f); };
  const refresh = async () => { setBusy(true); await mailData.refresh(true); void pulse.refresh(); setBusy(false); };
  const list = (data?.messages ?? []).filter((m) => (filter === 'all' ? true : filter === 'unread' ? m.unread : m.needs));
  const broken = data?.accounts.filter((a) => !a.ok) ?? [];
  const latest = data?.accounts.map((a) => a.at).filter(Boolean).sort().pop();

  return (
    <>
      <header className="top">
        <h1>inbox</h1>
        {data?.connected && (
          <div className="row">
            <button className="btn icon" onClick={() => setSearching(true)} aria-label="Find mail"><Ic i={Search} /></button>
            <button className="btn icon" onClick={refresh} disabled={busy} aria-label="Check for new mail"><Ic i={RefreshCw} className={busy || st.loading ? 'spin' : ''} /></button>
          </div>
        )}
      </header>

      {!syncOn() ? (
        <div className="blank">
          <p className="blank-head">This runs on your server.</p>
          <p>The inbox needs the sync server: it reads your mailbox and keeps the sorting ready, even when the app is closed.</p>
          <button className="btn primary" onClick={() => go('data')}>set up server sync</button>
        </div>
      ) : !data ? (
        <p className="hint">{st.error ?? 'opening the mailbox…'}</p>
      ) : !data.connected ? (
        <div className="blank">
          <p className="blank-head">No mailbox connected yet.</p>
          <p>Connect one and Nova sorts what comes in: what’s waiting for an answer, what needs doing, what can wait. Replies are written into your Drafts folder, so you always press send yourself.</p>
          <ConnectButton kind="imap"><Ic i={Mail} />connect a mailbox</ConnectButton>
        </div>
      ) : (
        <>
          <p className={`page-line${data.counts.needs ? ' warm' : ''}`}>{inboxLine(data.counts.needs, data.counts.unread)}</p>
          <p className="page-sub">{data.counts.unread} unread · {data.accounts.map((a) => a.address).join(', ')}{latest && ` · checked ${mailWhen(latest)}`}</p>
          {broken.map((a) => <p key={a.id} className="banner bad"><Ic i={TriangleAlert} /><span className="grow">{a.address}: {a.error}</span></p>)}
          {st.error && <p className="banner info"><span className="grow">{st.error}: showing what was last fetched.</span></p>}

          <div className="seg wide" role="tablist" aria-label="Which mail">
            {([['needs', 'needs you', data.counts.needs], ['unread', 'unread', data.counts.unread], ['all', 'everything', data.counts.total]] as const).map(([f, label, n]) => (
              <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => pick(f)}>{label}<span className="seg-n">{n}</span></button>
            ))}
          </div>

          {list.length ? <div className="maillist">{list.map((m) => <Row key={m.id} m={m} onOpen={() => setOpen(m)} />)}</div> : (
            <div className="blank small">
              <p className="blank-head">{filter === 'needs' ? 'Nothing is waiting for you.' : filter === 'unread' ? 'Everything is read.' : 'The inbox is empty.'}</p>
              {filter === 'needs' && data.counts.unread > 0 && <p>{data.counts.unread} unread {data.counts.unread === 1 ? 'message is' : 'messages are'} under “unread”, none of them urgent.</p>}
            </div>
          )}
          {!data.accounts.some((a) => a.ai) && <p className="hint">Sorted by sender and subject only. For one-line summaries, switch on “let Nova read new mail” for the mailbox (and Nova itself) in settings.</p>}
        </>
      )}

      {open && <MessageSheet item={open} onClose={() => setOpen(null)} />}
      {searching && <SearchSheet onClose={() => setSearching(false)} onOpen={(m) => { setSearching(false); setOpen(m); }} />}
    </>
  );
}
