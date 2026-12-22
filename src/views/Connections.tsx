/**
 * Connections: the outside services the app is linked to (a mailbox, a DigitalOcean account, a site to watch).
 * Added here, from the phone: the token or app password goes to your own server, is encrypted there and never
 * comes back to the app.
 */
import { useState } from 'react';
import { ExternalLink, Globe, Mail, Plug, Rocket, type LucideIcon } from 'lucide-react';
import { Ic, Plus, RefreshCw, Trash2, TriangleAlert } from '../icons';
import { addConnection, connectionsData, removeConnection, testConnection, updateConnection, type Connection, type Kind } from '../remote';
import { syncOn } from '../sync';
import { Sheet, useToast } from '../ui';

export const KIND_ICON: Record<string, LucideIcon> = { imap: Mail, digitalocean: Rocket, monitor: Globe };
const ADD_LABEL: Record<string, string> = { imap: 'mailbox', digitalocean: 'DigitalOcean', monitor: 'website or API' };

/** The form for one kind of connection. It's tested on the server before it's saved. */
export function ConnectSheet({ kind, onClose, onDone }: { kind: Kind; onClose: () => void; onDone?: (c: Connection) => void }) {
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(kind.fields.map((f) => [f.key, f.type === 'toggle' ? f.def !== false : ''])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const missing = kind.fields.some((f) => f.type !== 'toggle' && !f.optional && !String(values[f.key] ?? '').trim());

  const submit = async () => {
    setBusy(true); setError('');
    const config: Record<string, unknown> = {}, secret: Record<string, string> = {};
    for (const f of kind.fields) {
      if (f.secret) secret[f.key] = String(values[f.key] ?? '');
      else config[f.key] = values[f.key];
    }
    try { const c = await addConnection(kind.kind, config, secret); onDone?.(c); onClose(); }
    catch (e) { setError(e instanceof TypeError ? 'Can’t reach your server right now.' : (e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Sheet title={`connect ${ADD_LABEL[kind.kind] ?? kind.title.toLowerCase()}`} onClose={onClose}>
      <form className="stack connect-form" onSubmit={(e) => { e.preventDefault(); if (!missing && !busy) void submit(); }}>
        <p className="lede">{kind.about}</p>
        {kind.steps.length > 0 && (
          <ol className="steps">
            {kind.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        )}
        {kind.link && <a className="btn" href={kind.link.url} target="_blank" rel="noreferrer"><Ic i={ExternalLink} />{kind.link.label}</a>}
        {kind.fields.map((f) => f.type === 'toggle' ? (
          <label key={f.key} className="switch-line">
            <span><span className="switch-text">{f.label}</span>{f.help && <span className="hint">{f.help}</span>}</span>
            <input type="checkbox" className="switch" checked={!!values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })} />
          </label>
        ) : (
          <label key={f.key} className="field">
            <span className="label">{f.label}{f.optional && <span className="faint"> (optional)</span>}</span>
            <input
              className={`input${f.secret ? ' code-in' : ''}`} type={f.secret ? 'password' : f.key === 'user' ? 'email' : 'text'}
              value={String(values[f.key] ?? '')} placeholder={f.placeholder}
              autoComplete={f.secret ? 'off' : f.key === 'user' ? 'email' : 'off'} autoCapitalize="off" autoCorrect="off" spellCheck={false}
              inputMode={f.key === 'url' ? 'url' : f.key === 'user' ? 'email' : undefined}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
            {f.help && <span className="hint">{f.help}</span>}
          </label>
        ))}
        {error && <p className="banner bad" role="alert"><Ic i={TriangleAlert} /><span className="grow">{error}</span></p>}
        <button className="btn primary big-btn" type="submit" disabled={busy || missing}>{busy ? 'checking it…' : 'connect'}</button>
        {kind.fields.some((f) => f.secret) && <p className="hint">It’s checked first, then stored encrypted on your own server. The app never gets it back.</p>}
      </form>
    </Sheet>
  );
}

function Row({ c, kind }: { c: Connection; kind?: Kind }) {
  const [busy, setBusy] = useState(false);
  const [toast, show] = useToast();
  const ok = c.status?.ok !== false && !c.locked;
  const detail = c.locked ? 'the sync key changed: remove this and connect it again' : c.status?.detail || '';
  const sub = c.kind === 'monitor' ? String(c.config.url ?? '') : kind?.title ?? c.kind;
  const toggles = (kind?.fields ?? []).filter((f) => f.type === 'toggle');
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); show(done); } catch (e) { show((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="conn">
      <span className={`conn-ic${ok ? '' : ' bad'}`}><Ic i={KIND_ICON[c.kind] ?? Plug} /></span>
      <span className="conn-main">
        <b>{c.label}</b>
        <span className="conn-sub">{sub}</span>
        <span className={`conn-status${ok ? '' : ' bad'}`}><i />{detail || (ok ? 'connected' : 'not working')}</span>
      </span>
      {!c.env && (
        <span className="conn-acts">
          {!c.locked && <button className="btn icon sm" disabled={busy} onClick={() => run(() => testConnection(c.id), 'checked ✓')} aria-label={`Check ${c.label} again`}><Ic i={RefreshCw} className={busy ? 'spin' : ''} /></button>}
          <button className="btn icon sm danger" disabled={busy} aria-label={`Remove ${c.label}`}
            onClick={() => { if (confirm(`Remove “${c.label}”?\n\nIts token is deleted from your server${c.kind === 'imap' ? ', and so is what was kept of this mailbox' : ''}.`)) void run(() => removeConnection(c.id), 'removed'); }}>
            <Ic i={Trash2} />
          </button>
        </span>
      )}
      {!c.env && !c.locked && toggles.length > 0 && (
        <span className="conn-switches">
          {toggles.map((f) => (
            <label key={f.key} className="switch-line">
              <span><span className="switch-text">{f.label}</span>{f.help && <span className="hint">{f.help}</span>}</span>
              <input type="checkbox" className="switch" checked={!!c.config[f.key]} disabled={busy}
                onChange={(e) => { const on = e.target.checked; void run(() => updateConnection(c.id, { [f.key]: on }), on ? `${f.label}: on` : `${f.label}: off`); }} />
            </label>
          ))}
        </span>
      )}
      {toast}
    </div>
  );
}

/** The list of connections with the buttons to add more (on the settings page). */
export function ConnectionsSection() {
  const st = connectionsData.use(120_000);
  const [adding, setAdding] = useState<Kind | null>(null);
  if (!syncOn()) return null;
  const data = st.data;
  return (
    <section id="connections">
      <div className="section-title"><Ic i={Plug} />connections</div>
      <div className="card stack">
        <p className="lede">Link the app to your mailbox and your own apps. Each one is checked when you add it, and its token stays encrypted on your server.</p>
        {!data ? <p className="hint">{st.error ?? 'loading…'}</p> : (
          <>
            {data.items.length > 0 && <div className="conns">{data.items.map((c) => <Row key={c.id} c={c} kind={data.catalog.find((k) => k.kind === c.kind)} />)}</div>}
            <div className="row">
              {data.catalog.map((k) => (
                <button key={k.kind} className="btn" onClick={() => setAdding(k)}><Ic i={Plus} />{ADD_LABEL[k.kind] ?? k.title.toLowerCase()}</button>
              ))}
            </div>
          </>
        )}
      </div>
      {adding && <ConnectSheet kind={adding} onClose={() => setAdding(null)} />}
    </section>
  );
}

/** A button that opens the form for one kind (used where a screen is empty because nothing is connected yet). */
export function ConnectButton({ kind, children, primary = true }: { kind: string; children: React.ReactNode; primary?: boolean }) {
  const st = connectionsData.use(300_000);
  const [open, setOpen] = useState(false);
  const def = st.data?.catalog.find((k) => k.kind === kind);
  return (
    <>
      <button className={`btn${primary ? ' primary' : ''}`} disabled={!def} onClick={() => setOpen(true)}>{children}</button>
      {open && def && <ConnectSheet kind={def} onClose={() => setOpen(false)} />}
    </>
  );
}

