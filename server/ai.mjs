// One small question to Claude from the server (sorting, summing up, diagnosing): no tools, no conversation.
//
//   ANTHROPIC_API_KEY   needed; without it aiOn() is false and callers fall back to plain rules
//   NOVA_MODEL          the main model (default claude-opus-5-5)
//   ANTHROPIC_API_URL   another API address (tests)

const AI_URL = (process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
const AI_KEY = process.env.ANTHROPIC_API_KEY || '';
export const MAIN_MODEL = process.env.NOVA_MODEL || 'claude-opus-5-5';

export const aiOn = () => !!AI_KEY;

/** Ask once and get the text back. Tries `model` first when given, then the main model. Throws when neither answers. */
export async function askClaude({ system, user, max = 600, model = MAIN_MODEL, timeout = 45_000 }) {
  if (!AI_KEY) throw new Error('no ANTHROPIC_API_KEY');
  for (const m of [...new Set([model, MAIN_MODEL])]) {
    const r = await fetch(`${AI_URL}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': AI_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: m, max_tokens: max, system, messages: [{ role: 'user', content: user }] }),
      signal: AbortSignal.timeout(timeout),
    });
    if (!r.ok) {
      const msg = await r.text().catch(() => '');
      if ((r.status === 404 || (r.status === 400 && /model/i.test(msg))) && m !== MAIN_MODEL) continue; // that model isn't available here
      throw new Error(`Claude API ${r.status}`);
    }
    const j = await r.json();
    return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
  }
  throw new Error('no model available');
}
