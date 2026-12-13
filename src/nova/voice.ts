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
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}

export async function speak(raw: string) {
  const text = forSpeech(raw).slice(0, 2500);
  if (!text) return;
  stopSpeaking();
  if (await hasPremium()) {
    try {
      const r = await api('/nova/tts', { method: 'POST', body: JSON.stringify({ text }) });
      const blob = await r.blob();
      if (!player) player = new Audio();
      if (lastUrl) URL.revokeObjectURL(lastUrl);
      lastUrl = URL.createObjectURL(blob);
      player.src = lastUrl;
      await new Promise<void>((resolve) => {
        player!.onended = player!.onerror = player!.onpause = () => resolve();
        player!.play().catch(() => resolve());
      });
      return;
    } catch { /* fall back to the device voice */ }
  }
  await deviceVoice(text);
}

export function stopSpeaking() {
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
 * Start listening. `onText` gets the words so far; `onDone` the final text (empty if nothing was heard)
 * or an error message. Returns a function that stops listening (what was heard is still delivered).
 */
export function listen(onText: (t: string) => void, onDone: (t: string, error?: string) => void): () => void {
  if (!Recognition) { onDone('', 'Voice input is not available in this browser. Use the keyboard microphone instead.'); return () => {}; }
  const rec = new Recognition();
  rec.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-GB';
  rec.interimResults = true;
  rec.continuous = true;
  let finalText = '', interim = '', error = '';
  rec.onresult = (e) => {
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript + ' ';
      else interim += r[0].transcript;
    }
    onText((finalText + interim).trim());
  };
  rec.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') error = e.error === 'not-allowed' ? 'Microphone access was not allowed.' : `Voice input error: ${e.error}`; };
  rec.onend = () => onDone((finalText + interim).trim(), error || undefined);
  try { rec.start(); } catch { onDone('', 'Could not start the microphone.'); }
  return () => { try { rec.stop(); } catch { /* already stopped */ } };
}
