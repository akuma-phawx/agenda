// Nova: the assistant inside the app. The server only holds the API keys and passes requests on;
// the app builds the context from its own (offline-first) data, runs the tools and asks you before any change.
//
//   GET  /api/nova/status    → { ai, model, tts }                what's switched on
//   POST /api/nova/messages  ← { system, messages, tools }  → Claude's answer as a stream (text/event-stream)
//   POST /api/nova/tts       ← { text }                     → audio/mpeg (ElevenLabs or OpenAI, if a key is set)
//
// Environment:
//   ANTHROPIC_API_KEY    turns Nova on (console.anthropic.com → API keys)
//   NOVA_MODEL           default claude-opus-5-5
//   NOVA_WEB_SEARCH      'off' to switch Nova's web search off (on by default; uses Anthropic's web search tool)
//   NOVA_CITY / NOVA_COUNTRY / NOVA_TZ   where you are, for local search results (default Amsterdam, NL)
//   ELEVENLABS_API_KEY   optional premium voice; ELEVENLABS_VOICE_ID picks the voice (default: George, British)
//   OPENAI_API_KEY       optional voice instead of ElevenLabs; OPENAI_TTS_VOICE (default: fable)
// Without a voice key the app speaks with the device's own voice.

const AI_KEY = process.env.ANTHROPIC_API_KEY || '';
const AI_URL = (process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com').replace(/\/+$/, ''); // another address only in tests
const MODEL = process.env.NOVA_MODEL || 'claude-opus-5-5';
const WEB_SEARCH = process.env.NOVA_WEB_SEARCH === 'off' ? null : {
  type: 'web_search_20250305', name: 'web_search', max_uses: 3,
  user_location: { type: 'approximate', city: process.env.NOVA_CITY || 'Amsterdam', country: process.env.NOVA_COUNTRY || 'NL', timezone: process.env.NOVA_TZ || 'Europe/Amsterdam' },
};
const EL_KEY = process.env.ELEVENLABS_API_KEY || '';
const EL_VOICE = process.env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
const OA_KEY = process.env.OPENAI_API_KEY || '';
const OA_VOICE = process.env.OPENAI_TTS_VOICE || 'fable';
const MAX_TOKENS = 4096; // room for a big save_profile (sorting a whole profile)
const MAX_TTS_CHARS = 2500;

const ttsProvider = () => (EL_KEY ? 'elevenlabs' : OA_KEY ? 'openai' : null);

// A small brake so a leaked sync key can't run up a big bill: at most 300 requests per 10 minutes
// (spoken answers send one voice request per sentence).
const recent = [];
export function allowed() {
  const now = Date.now();
  while (recent.length && now - recent[0] > 10 * 60_000) recent.shift();
  if (recent.length >= 300) return false;
  recent.push(now);
  return true;
}

const isMsgList = (m) =>
  Array.isArray(m) && m.length > 0 && m.length <= 80 &&
  m.every((x) => x && (x.role === 'user' || x.role === 'assistant') && (typeof x.content === 'string' || Array.isArray(x.content)));

/** The system prompt: plain text, or up to 4 text blocks (so the app can mark them for prompt caching). */
const isSystem = (s) =>
  typeof s === 'string' ||
  (Array.isArray(s) && s.length >= 1 && s.length <= 4 && s.every((b) => b?.type === 'text' && typeof b.text === 'string') &&
    s.reduce((n, b) => n + b.text.length, 0) <= 120_000);

// How well the cache works shows in the logs: tokens read from the cache vs written to it vs sent fresh.
function logUsage(chunk) {
  const m = /"type":"message_start".*?"usage":(\{[^}]*\})/.exec(chunk);
  if (!m) return;
  try {
    const u = JSON.parse(m[1]);
    console.log(`nova: ${u.input_tokens ?? 0} fresh · ${u.cache_read_input_tokens ?? 0} from cache · ${u.cache_creation_input_tokens ?? 0} cached now`);
  } catch { /* partial chunk */ }
}

async function messages(req, res, send, readJson) {
  if (!AI_KEY) return send(res, 503, { error: 'Nova is not switched on: set ANTHROPIC_API_KEY on the server' });
  if (!allowed()) return send(res, 429, { error: 'Nova is taking a breather: too many requests, try again in a few minutes' });
  const body = await readJson(req);
  if (!isSystem(body?.system) || !isMsgList(body.messages) || (body.tools && !Array.isArray(body.tools))) {
    return send(res, 400, { error: 'expected { system, messages, tools }' });
  }
  const upstream = await fetch(`${AI_URL}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': AI_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, // fixed here: the app can't pick a (pricier) model
      max_tokens: MAX_TOKENS,
      system: typeof body.system === 'string' ? body.system.slice(0, 120_000) : body.system, // blocks may carry cache marks
      messages: body.messages,
      // the app's own tools, plus web search (added here so the app can't switch on other server tools)
      tools: [...(body.tools || []).filter((t) => !t?.type).slice(0, 64), ...(WEB_SEARCH ? [WEB_SEARCH] : [])],
      stream: true,
    }),
  });
  if (!upstream.ok || !upstream.body) {
    let msg = `Claude API error ${upstream.status}`;
    try { msg = (await upstream.json()).error?.message || msg; } catch { /* not json */ }
    console.error('nova:', msg);
    return send(res, upstream.status === 429 ? 429 : 502, { error: msg });
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('X-Accel-Buffering', 'no');
  let first = true;
  for await (const chunk of upstream.body) {
    if (first) { first = false; logUsage(Buffer.from(chunk).toString()); }
    res.write(chunk);
  }
  res.end();
}

async function tts(req, res, send, readJson) {
  const provider = ttsProvider();
  if (!provider) return send(res, 404, { error: 'no voice key set: the app uses the device voice' });
  if (!allowed()) return send(res, 429, { error: 'too many requests' });
  const text = String((await readJson(req))?.text || '').trim().slice(0, MAX_TTS_CHARS);
  if (!text) return send(res, 400, { error: 'expected { text }' });
  const r = provider === 'elevenlabs'
    ? await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(EL_VOICE)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': EL_KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: 'eleven_turbo_v2_5' }),
    })
    : await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { authorization: `Bearer ${OA_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: OA_VOICE, input: text, response_format: 'mp3' }),
    });
  if (!r.ok) {
    console.error('nova tts:', provider, r.status);
    return send(res, 502, { error: `voice service error ${r.status}` });
  }
  const audio = Buffer.from(await r.arrayBuffer());
  res.statusCode = 200;
  res.setHeader('Content-Type', 'audio/mpeg');
  res.end(audio);
}

/** Returns true when the request was a Nova one (and has been answered). */
export async function handleNova(req, res, path, send, readJson) {
  if (path === '/api/nova/status' && req.method === 'GET') {
    return send(res, 200, { ai: !!AI_KEY, model: AI_KEY ? MODEL : null, web: !!(AI_KEY && WEB_SEARCH), tts: ttsProvider() }), true;
  }
  if (path === '/api/nova/messages' && req.method === 'POST') return await messages(req, res, send, readJson), true;
  if (path === '/api/nova/tts' && req.method === 'POST') return await tts(req, res, send, readJson), true;
  return false;
}
