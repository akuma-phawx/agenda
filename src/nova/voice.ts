/**
 * Nova's ears and voice.
 * - Listening: the browser's speech recognition (Safari and Chrome), push to talk.
 * - Speaking: the premium voice from the server (ElevenLabs / OpenAI) when one is set up there,
 *   otherwise the device's own voice (a British English one if available).
 */
import { api, syncOn } from '../sync';

// ---------------------------------------------------------------- speaking

let player: HTMLAudioElement | null = null;
let premium: boolean | null = null; // null = not checked yet
let lastUrl = '';
const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

/** Call from a tap: phones only let a page play sound after the user touched it. */
export function unlockAudio() {
  if (!player) player = new Audio();
  if (!player.src || player.src === SILENT) {
    player.src = SILENT;
    player.play().catch(() => {});
  }
  try { if ('speechSynthesis' in window && !speechSynthesis.speaking) speechSynthesis.speak(new SpeechSynthesisUtterance('')); } catch { /* not supported */ }
}

async function hasPremium() {
  if (premium !== null) return premium;
  if (!syncOn()) return false;
  try { premium = !!(await (await api('/nova/status')).json()).tts; } catch { premium = false; }
  return premium;
}

/** Plain text for speaking: no emoji, markdown or URLs. */
const forSpeech = (t: string) =>
  t.replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>]/g, '')
    .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|️|‍/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

function deviceVoice(text: string) {
  return new Promise<void>((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    const voices = speechSynthesis.getVoices();
    u.voice = voices.find((v) => v.lang === 'en-GB' && /Daniel|Arthur|Oliver|George|Male/i.test(v.name))
      ?? voices.find((v) => v.lang === 'en-GB') ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
    u.rate = 1.02;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

/** Fetch the premium voice for one piece of text (null: use the device voice). */
async function premiumAudio(text: string): Promise<string | null> {
  if (!(await hasPremium())) return null;
  try {
    const r = await api('/nova/tts', { method: 'POST', body: JSON.stringify({ text }) });
    if (!r.ok) return null;
    return URL.createObjectURL(await r.blob());
  } catch { return null; }
}

function playUrl(url: string) {
  return new Promise<void>((resolve) => {
    if (!player) player = new Audio();
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = url;
    player.src = url;
    player.onended = player.onerror = player.onpause = () => resolve();
    player.play().catch(() => resolve());
  });
}

// Speech is a queue: each piece's audio is fetched as soon as it is queued (so the next sentence is ready
// while this one plays) and played in order. stopSpeaking() empties it.
let gen = 0;
let chain: Promise<void> = Promise.resolve();

/** Add a piece of text to what Nova is saying (starts right away if she's quiet). */
export function queueSpeech(raw: string): Promise<void> {
  const text = forSpeech(raw).slice(0, 2500);
  if (!text) return chain;
  const g = gen;
  const audio = premiumAudio(text);
  chain = chain.then(async () => {
    if (g !== gen) return;
    const url = await audio;
    if (g !== gen) { if (url) URL.revokeObjectURL(url); return; }
    if (url) await playUrl(url);
    else await deviceVoice(text);
  });
  return chain;
}

/** Resolves when everything queued has been said (or stopped). */
export const speechDone = () => chain;

/** Say this now, instead of whatever Nova was saying. */
export async function speak(raw: string) {
  stopSpeaking();
  await queueSpeech(raw);
}

export function stopSpeaking() {
  gen++;
  chain = Promise.resolve();
  if (player && !player.paused) player.pause();
  try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch { /* ignore */ }
}

// ---------------------------------------------------------------- listening

type Rec = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start: () => void; stop: () => void; abort: () => void;
};
const Recognition = (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec })
  .SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;

export const canListen = () => !!Recognition;

/**
 * Listen to one thing you say, like a voice assistant: it stops by itself when you pause
 * (`silenceMs` after your last word), or after `waitMs` if you say nothing at all.
 * `onText` gets the words so far; `onDone` the final text (empty if nothing was heard) or an error message.
 * Returns a function that stops listening early (what was heard is still delivered).
 */
export function listen(
  onText: (t: string) => void,
  onDone: (t: string, error?: string) => void,
  { silenceMs = 1100, waitMs = 9000 } = {},
): () => void {
  if (!Recognition) { onDone('', 'Voice input is not available in this browser. Use the keyboard microphone instead.'); return () => {}; }
  const rec = new Recognition();
  rec.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-GB';
  rec.interimResults = true;
  rec.continuous = true; // we decide when you're done (a pause), not the browser
  let heard = '', error = '', ended = false;
  let timer = 0;
  const stop = () => { clearTimeout(timer); try { rec.stop(); } catch { /* already stopped */ } };
  const arm = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(stop, ms); };
  rec.onresult = (e) => {
    // rebuild from all results each time: some browsers repeat earlier ones
    let t = '';
    for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript + ' ';
    heard = t.replace(/\s+/g, ' ').trim();
    onText(heard);
    arm(silenceMs); // you paused: answer
  };
  rec.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') error = e.error === 'not-allowed' ? 'Microphone access was not allowed. On iPhone: Settings → Safari → Microphone.' : `Voice input error: ${e.error}`; };
  rec.onend = () => { if (ended) return; ended = true; clearTimeout(timer); onDone(heard, error || undefined); };
  try { rec.start(); arm(waitMs); } catch { ended = true; onDone('', 'Could not start the microphone.'); }
  return stop;
}
