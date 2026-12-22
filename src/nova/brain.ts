/**
 * Nova's conversation: sends your question (with the context from tools.ts) to Claude through your own server,
 * streams the answer in, runs the tools, and asks you before any change.
 */
import { useSyncExternalStore } from 'react';
import { api, syncOn } from '../sync';
import { getState, mutate, novaChat, uid } from '../store';
import { isOutside, isOutsideWrite, isWrite, loadOutsideTools, outsideTrace, planOutside, planWrite, runOutside, runRead, systemPrompt, toolDefs, type Proposal, type SystemBlock } from './tools';
import { queueSpeech, speak, speechDone, stopSpeaking } from './voice';
import { CARD_KINDS, type CardSpec } from './Cards';

// ---------------------------------------------------------------- UI state

export type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
export type Entry =
  | { id: string; kind: 'user' | 'nova' | 'trace' | 'error'; text: string; image?: string }
  | { id: string; kind: 'approval'; items: { p: Proposal; on: boolean }[]; done: string | null }
  | { id: string; kind: 'card'; card: CardSpec };

type View = { open: boolean; phase: Phase; entries: Entry[]; busy: boolean };
let view: View = { open: false, phase: 'idle', entries: [], busy: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<View>) => { view = { ...view, ...patch }; listeners.forEach((l) => l()); };
/** The current view, outside React (for callbacks that need the latest state). */
export const novaSnapshot = () => view;
export const useNova = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => view);
export const setPhase = (phase: Phase) => set({ phase });

const push = (e: Entry) => set({ entries: [...view.entries, e] });
const patch = (id: string, fn: (e: Entry) => Entry) => set({ entries: view.entries.map((e) => (e.id === id ? fn(e) : e)) });
const say = (kind: 'user' | 'nova' | 'trace' | 'error', text: string) => { const id = uid(); push({ id, kind, text }); return id; };

/** Show a problem (e.g. from the microphone) in the conversation. */
export const showError = (text: string) => { say('error', text); };

/** Open Nova, optionally with a question. `shown`: what appears as your message when the full question is long or technical. */
export const openNova = (prompt?: string, focus?: string, shown?: string) => {
  if (!novaChat()) return; // switched off in settings: nothing opens it
  set({ open: true });
  if (prompt) void ask(prompt, focus, undefined, shown);
  else void loadOutsideTools();
};
export const closeNova = () => { stopSpeaking(); set({ open: false }); };
export const newChat = () => { if (view.busy) return; history = []; mode = ''; set({ entries: [] }); };

// ---------------------------------------------------------------- approvals

const waiting = new Map<string, (chosen: Proposal[]) => void>();

export const toggleItem = (id: string, k: number) =>
  patch(id, (e) => (e.kind === 'approval' && !e.done ? { ...e, items: e.items.map((it, i) => (i === k ? { ...it, on: !it.on } : it)) } : e));

export const decide = (id: string, approve: boolean) => {
  const e = view.entries.find((x) => x.id === id);
  if (!e || e.kind !== 'approval' || e.done) return;
  const chosen = approve ? e.items.filter((it) => it.on).map((it) => it.p) : [];
  patch(id, () => ({ ...e, done: chosen.length ? `approved ${chosen.length} of ${e.items.length}` : 'skipped' }));
  waiting.get(id)?.(chosen);
  waiting.delete(id);
};

const askApproval = (ps: Proposal[]) => new Promise<Proposal[]>((resolve) => {
  const id = uid();
  waiting.set(id, resolve);
  push({ id, kind: 'approval', items: ps.map((p) => ({ p, on: true })), done: null });
  set({ phase: 'idle' });
});

// ---------------------------------------------------------------- Claude messages

type Block =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
  // web search runs on Anthropic's side: its blocks are kept as they came and sent back unchanged
  | { type: 'server_tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'web_search_tool_result'; tool_use_id: string; content: unknown };
type Msg = { role: 'user' | 'assistant'; content: string | Block[] };

let history: Msg[] = [];
/** Extra instructions for the current conversation (interview, evening check-in); kept until a new chat. */
let mode = '';

/** Keep the conversation small: cut at the start of an earlier question so tool calls stay paired. */
function trimmed(): Msg[] {
  const MAX = 30;
  if (history.length <= MAX) return history;
  for (let k = history.length - MAX; k < history.length; k++) {
    if (history[k].role === 'user' && typeof history[k].content === 'string') return history.slice(k);
  }
  return history.slice(-1);
}

/** The conversation to send, with a cache mark on its last block so the next turn re-uses all of it. */
function withCacheMark(msgs: Msg[]): unknown[] {
  return msgs.map((m, i) => {
    if (i !== msgs.length - 1) return m;
    const blocks: Block[] = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;
    return { ...m, content: blocks.map((b, k) => (k === blocks.length - 1 ? { ...b, cache_control: { type: 'ephemeral' } } : b)) };
  });
}

/** One request to Claude (through the sync server), streamed. Calls onText with the text so far. */
async function stream(system: SystemBlock[], onText: (t: string) => void, onSearch?: () => void): Promise<{ blocks: Block[]; stop: string }> {
  const r = await api('/nova/messages', { method: 'POST', body: JSON.stringify({ system, messages: withCacheMark(trimmed()), tools: toolDefs() }) });
  if (!r.body) throw new Error('no answer from the server');
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  const blocks: (Block & { json?: string })[] = [];
  let buf = '', stop = 'end_turn';
  const textSoFar = () => blocks.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let cut: number;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const data = raw.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (!data) continue;
      let ev: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
      try { ev = JSON.parse(data); } catch { continue; }
      if (ev.type === 'content_block_start') {
        const cb = ev.content_block;
        blocks[ev.index] =
          cb.type === 'tool_use' || cb.type === 'server_tool_use' ? { type: cb.type, id: cb.id, name: cb.name, input: {}, json: '' }
          : cb.type === 'text' ? { type: 'text', text: cb.text ?? '' }
          : cb; // web_search_tool_result arrives whole
        if (cb.type === 'server_tool_use') onSearch?.();
      } else if (ev.type === 'content_block_delta') {
        const b = blocks[ev.index];
        if (ev.delta.type === 'text_delta' && b?.type === 'text') { b.text += ev.delta.text; onText(textSoFar()); }
        if (ev.delta.type === 'input_json_delta' && (b?.type === 'tool_use' || b?.type === 'server_tool_use')) b.json += ev.delta.partial_json;
      } else if (ev.type === 'content_block_stop') {
        const b = blocks[ev.index];
        if (b?.type === 'tool_use' || b?.type === 'server_tool_use') { try { b.input = b.json ? JSON.parse(b.json) : {}; } catch { b.input = {}; } delete b.json; }
      } else if (ev.type === 'message_delta') {
        if (ev.delta?.stop_reason) stop = ev.delta.stop_reason;
      } else if (ev.type === 'error') {
        throw new Error(ev.error?.message || 'Claude API error');
      }
    }
  }
  return { blocks: blocks.filter(Boolean).filter((b) => b.type !== 'text' || (b as { text: string }).text !== ''), stop };
}

/** Run the tools Nova asked for: reads straight away, writes after one approval card for the whole turn. */
async function runTools(uses: Extract<Block, { type: 'tool_use' }>[]): Promise<Block[]> {
  const results = new Map<string, { content: string; is_error?: boolean }>();
  const toApprove: { id: string; p: Proposal }[] = [];
  for (const u of uses) {
    if (u.name === 'show_card') {
      const kind = CARD_KINDS.find((k) => k === u.input.kind);
      if (kind) { push({ id: uid(), kind: 'card', card: { kind, from: typeof u.input.from === 'string' ? u.input.from : undefined } }); results.set(u.id, { content: 'The card is on the screen now, live.' }); }
      else results.set(u.id, { content: 'kind must be week, money or goals', is_error: true });
    } else if (isWrite(u.name) || isOutsideWrite(u.name)) {
      const p = isWrite(u.name) ? planWrite(u.name, u.input) : planOutside(u.name, u.input);
      if (typeof p === 'string') { results.set(u.id, { content: p, is_error: true }); say('trace', `⚠ ${u.name.replace(/_/g, ' ')}: ${p.split('. ')[0]}`); }
      else toApprove.push({ id: u.id, p });
    } else if (isOutside(u.name)) {
      say('trace', outsideTrace(u.name, u.input));
      const r = await runOutside(u.name, u.input);
      results.set(u.id, r.ok ? { content: r.text } : { content: r.text, is_error: true });
    } else {
      say('trace', `looking at ${u.name === 'get_days' ? 'your agenda' : u.name === 'search_agenda' ? `“${String(u.input.query ?? '')}”` : String(u.input.section ?? 'your data')}`);
      const r = runRead(u.name, u.input);
      results.set(u.id, r.ok ? { content: r.text } : { content: r.text, is_error: true });
    }
  }
  if (toApprove.length) {
    await speakShort(toApprove.length === 1 ? `${toApprove[0].p.title}. Shall I?` : `I have ${toApprove.length} changes for you. Shall I?`);
    const chosen = await askApproval(toApprove.map((x) => x.p));
    set({ phase: 'thinking' });
    for (const { id, p } of toApprove) {
      if (!chosen.includes(p)) { results.set(id, { content: 'The user skipped this change. Nothing was changed.' }); continue; }
      try {
        if (p.run) { results.set(id, { content: `Done, the user approved it. ${await p.run()}` }); continue; }
        mutate((draft) => p.apply?.(draft), p.title.toLowerCase());
        const now = p.after?.(getState());
        results.set(id, { content: `Done: the user approved it and it is saved.${now ? ` Now:\n${now}` : ''}` });
      } catch (e) {
        results.set(id, { content: `Could not apply: ${(e as Error).message}`, is_error: true });
      }
    }
  }
  return uses.map((u) => ({ type: 'tool_result', tool_use_id: u.id, ...results.get(u.id)! }));
}

let voiceOn = (() => { try { return localStorage.getItem('nova.voice') !== 'off'; } catch { return true; } })();
export const isVoiceOn = () => voiceOn;
export const setVoiceOn = (on: boolean) => {
  voiceOn = on;
  try { localStorage.setItem('nova.voice', on ? 'on' : 'off'); } catch { /* private mode */ }
  if (!on) stopSpeaking();
  set({});
};
async function speakShort(text: string) { if (voiceOn) await speak(text).catch(() => {}); }

export type Picture = { media_type: string; data: string; url: string };

/**
 * Ask Nova something. `focus` sets extra instructions for this conversation (kept for the follow-ups).
 * `picture`: a photo or screenshot to look at (a ticket, a letter, a whiteboard) along with the question.
 */
export async function ask(question: string, focus?: string, picture?: Picture, shown?: string) {
  if (focus !== undefined && !view.busy) { if (focus !== mode) { history = []; set({ entries: [] }); } mode = focus; }
  const q = question.trim() || (picture ? 'Have a look at this. If it shows plans, dates or things to do, propose them for my agenda; otherwise tell me what matters in it.' : '');
  if (!q || view.busy) return;
  stopSpeaking();
  push({ id: uid(), kind: 'user', text: shown ?? question.trim(), ...(picture ? { image: picture.url } : {}) });
  if (!syncOn()) {
    say('error', 'Nova lives on your server. Connect it first: life → settings → server sync.');
    return;
  }
  const mark = history.length;
  history.push({ role: 'user', content: picture ? [{ type: 'image', source: { type: 'base64', media_type: picture.media_type, data: picture.data } }, { type: 'text', text: q }] : q });
  set({ busy: true, phase: 'thinking' });
  await loadOutsideTools();
  let spoke = false;
  try {
    for (let turn = 0; turn < 16; turn++) {
      const id = say('nova', '');
      // speak each sentence as soon as it's complete, instead of waiting for the whole answer
      let said = 0;
      const sayDone = (t: string, all = false) => {
        if (!voiceOn) return;
        const rest = t.slice(said);
        let end = all ? rest.length : -1;
        if (!all) { const re = /[.!?…:](?=["”’)]?\s)|\n/g; let m; while ((m = re.exec(rest))) end = m.index + m[0].length; }
        if (end <= 0 || !rest.slice(0, end).trim()) return;
        queueSpeech(rest.slice(0, end));
        said += end;
        spoke = true;
        if (view.phase === 'thinking') set({ phase: 'speaking' });
      };
      const { blocks, stop } = await stream(
        systemPrompt(getState(), mode),
        (t) => { patch(id, (e) => ({ ...e, text: t } as Entry)); sayDone(t); },
        () => say('trace', 'searching the web'),
      );
      const txt = blocks.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
      sayDone(txt, true);
      if (txt.trim()) patch(id, (e) => ({ ...e, text: txt.trim() } as Entry));
      else set({ entries: view.entries.filter((e) => e.id !== id) });
      history.push({ role: 'assistant', content: blocks.length ? blocks : [{ type: 'text', text: '…' }] });
      if (stop === 'pause_turn') continue; // a long web search: let it carry on
      const uses = blocks.filter((b): b is Extract<Block, { type: 'tool_use' }> => b.type === 'tool_use');
      if (stop !== 'tool_use' || !uses.length) break;
      if (spoke) await speechDone(); // finish the sentence before an approval card asks something
      history.push({ role: 'user', content: await runTools(uses) });
    }
  } catch (e) {
    const msg = (e as Error).message || 'something went wrong';
    say('error', /not switched on/.test(msg) ? 'Nova is not switched on yet: add ANTHROPIC_API_KEY to the server (see README → Nova).' : msg);
    history = history.slice(0, mark); // drop the unfinished exchange so the next question starts clean
    set({ entries: view.entries.filter((x) => !(x.kind === 'nova' && !x.text)) });
  } finally {
    set({ busy: false, phase: spoke && voiceOn ? 'speaking' : 'idle' });
  }
  if (spoke && voiceOn) {
    set({ phase: 'speaking' });
    await speechDone().catch(() => {});
    if (view.phase === 'speaking') set({ phase: 'idle' });
  }
}

// ---------------------------------------------------------------- the morning briefing

export type Briefing = { title: string; text: string };

/** Today's briefing from the server (written there each morning). make: write it now if there isn't one yet. */
export async function fetchBriefing(make = false): Promise<Briefing | null> {
  if (!syncOn()) return null;
  try { return (await (await api(`/nova/briefing${make ? '?make=1' : ''}`)).json()).briefing ?? null; } catch { return null; }
}

/** Open Nova with the briefing as its first message, so you can reply to it ("move the gym to 19:00"). */
export async function showBriefing(b?: Briefing | null) {
  if (!novaChat()) return;
  set({ open: true });
  if (view.busy) return;
  const brief = b ?? await fetchBriefing(true);
  if (!brief) { void ask('Give me my briefing for today: what is planned, what is left over, birthdays and goals that need attention, and one suggestion.'); return; }
  mode = '';
  history = [
    { role: 'user', content: "What's my briefing for today?" },
    { role: 'assistant', content: `${brief.title}\n\n${brief.text}` },
  ];
  set({ entries: [{ id: uid(), kind: 'trace', text: "this morning's briefing" }, { id: uid(), kind: 'nova', text: `${brief.title}\n\n${brief.text}` }] });
  if (voiceOn) { set({ phase: 'speaking' }); await speak(brief.text).catch(() => {}); if (view.phase === 'speaking') set({ phase: 'idle' }); }
}

// ---------------------------------------------------------------- the evening check-in

const CHECKIN = `EVENING CHECK-IN.
Open warmly and briefly: name today's items that are still "to do" (from the agenda data, today's line) and ask how the day went. If everything is done, celebrate it in one line and ask how the day felt.
When the user answers, turn it into changes in ONE turn, so it's one approval card: edit_item to mark each of today's items done or missed as they described, and for unfinished things they still want to do, move_item to tomorrow (or the day they name). Don't mark anything they didn't mention; ask about it instead.
If the data lists HABITS with "today: no answer", ask about them in the same opening, in one short question for all of them, and record what the user says with mark_habit in that same turn (kept or slipped, exactly as they said; leave out any they didn't mention).
If they share something worth remembering about themselves (a habit, a feeling about work, a person), add it with save_profile in the same turn.
Finish with one short, kind line about tomorrow.`;

/** Open Nova for the evening check-in (from the notification, or the chip). */
export function startCheckin() {
  if (!novaChat()) return;
  set({ open: true });
  void ask('🌙 Evening check-in', CHECKIN);
}

/** Is the server set up for Nova? */
export async function novaStatus(): Promise<{ ai: boolean; tts: string | null } | null> {
  if (!syncOn()) return null;
  try { return await (await api('/nova/status')).json(); } catch { return null; }
}
