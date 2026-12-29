/** Talking to Nova without opening the app: a Shortcut on the phone that listens, reads the answer out, and listens again. */
import { useEffect, useState } from 'react';
import { Copy, Mic } from 'lucide-react';
import { Ic, RefreshCw, TriangleAlert } from '../icons';
import { api, syncOn, syncServer } from '../sync';
import { Sheet, useToast } from '../ui';

/** The private address the Shortcut talks to, and whether Nova has a key to answer with. */
async function talkLink(rotate = false) {
  const { path, ai } = (await (await api('/talk-link', rotate ? { method: 'POST' } : {})).json()) as { path: string; ai: boolean };
  return { url: new URL(path, syncServer()).href, ai };
}

export function TalkSection() {
  const [open, setOpen] = useState(false);
  if (!syncOn()) return null;
  return (
    <>
      <div className="section-title"><Ic i={Mic} />talk to Nova</div>
      <div className="card stack">
        <p className="lede">Say “gym tomorrow at seven for an hour” with the app closed. Nova puts it in, asks when something is missing, and tells you before saving when it overlaps something.</p>
        <div className="row"><button className="btn primary" onClick={() => setOpen(true)}>set it up on this phone</button></div>
      </div>
      {open && <TalkSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function TalkSheet({ onClose }: { onClose: () => void }) {
  const [link, setLink] = useState<{ url: string; ai: boolean } | null>(null);
  const [error, setError] = useState('');
  const [toast, show] = useToast();
  // fetched before the tap: iOS only lets a page copy right when you tap, not after waiting for a server
  useEffect(() => { talkLink().then(setLink, (e) => setError((e as Error).message)); }, []);
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); show('address copied ✓'); } catch { show('copying was not allowed, try once more'); }
  };
  const renew = async () => {
    if (!confirm('Make a new address?\n\nThe Shortcut you have stops working until you paste the new one into it.')) return;
    try { setLink(await talkLink(true)); show('new address: the old one stopped working'); } catch (e) { show((e as Error).message); }
  };
  return (
    <Sheet title="talk to Nova" onClose={onClose}>
      <div className="stack talk-setup">
        {error && <p className="banner bad" role="alert"><Ic i={TriangleAlert} /><span className="grow">{error}</span></p>}
        {link && !link.ai && <p className="banner bad" role="alert"><Ic i={TriangleAlert} /><span className="grow">Your server has no Anthropic key yet, so Nova can’t answer.</span></p>}
        <ol className="steps">
          <li>Copy your private address.
            <div className="row"><button className="btn primary" disabled={!link} onClick={copy}><Ic i={Copy} />copy the address</button></div>
          </li>
          <li>Open the <b>Shortcuts</b> app, tap +, and name it <b>Nova</b>.</li>
          <li>Add these actions, in this order:
            <ul>
              <li><b>Repeat</b>, 8 times. The rest goes inside it.</li>
              <li><b>Dictate Text</b></li>
              <li><b>Get Contents of URL</b>: paste the address. Show more: method <b>POST</b>, request body <b>JSON</b>, one text field with the key <code>text</code> and the value <b>Dictated Text</b>.</li>
              <li><b>Get Dictionary Value</b> for <code>answer</code> in Contents of URL</li>
              <li><b>Speak Text</b>: Dictionary Value</li>
              <li><b>Get Dictionary Value</b> for <code>more</code> in Contents of URL</li>
              <li><b>If</b> that Dictionary Value is <code>no</code>, then <b>Stop Shortcut</b></li>
            </ul>
          </li>
          <li>Run it once with the play button and allow what it asks for.</li>
          <li>Start it any way you like: “Hey Siri, Nova”, the Action button, or a double tap on the back of the phone (iPhone Settings, Accessibility, Touch, Back Tap).</li>
        </ol>
        <p className="hint">Speaking Greek? Set the language to Greek in both Dictate Text and Speak Text.</p>
        <p className="hint">Anyone with this address can read and change your agenda, but not your mail, money or apps. Don’t share the Shortcut: the address is inside it.</p>
        <div className="row"><button className="btn sm" disabled={!link} onClick={renew}><Ic i={RefreshCw} />new address</button></div>
      </div>
      {toast}
    </Sheet>
  );
}
