// Nova home-screen widget for iPhone, made with the free Scriptable app (https://scriptable.app).
//
// 1. Install Scriptable, tap +, paste this whole file, name it "Nova".
// 2. Fill in SERVER and KEY below (your app's address and your sync key), run it once (▶).
// 3. On the home screen: long-press → + → Scriptable → pick a size → Edit widget → Script: Nova.
//    Optional: "When interacting" → Open URL → your app's address, so tapping opens Nova.
//
// It shows today's progress, what's next and the first line of Nova's morning briefing. The medium and large
// sizes add a line for the world outside the agenda: mail that needs you and how your apps are doing.
// The widget refreshes every 15–30 minutes (iOS decides).

const SERVER = 'https://YOUR-APP.ondigitalocean.app'; // your app's address, no slash at the end
const KEY = 'YOUR-SYNC-KEY';                           // the same key as settings → server sync
const MONO = false;                                     // true for the black / white / grey look

const C = MONO
  ? { bg1: '#141416', bg2: '#050505', text: '#f2f2f2', muted: '#a6a6a6', accent: '#ffffff', accent2: '#b8b8b8' }
  : { bg1: '#1d1046', bg2: '#07041a', text: '#efe9ff', muted: '#b3a7d6', accent: '#b58cff', accent2: '#ff9447' };

async function load() {
  const r = new Request(`${SERVER}/api/widget`);
  r.headers = { Authorization: `Bearer ${KEY}` };
  return r.loadJSON();
}

function ring(done, total, size) {
  // the day as a ring: lit segments for what's done
  const d = new DrawContext();
  d.size = new Size(size, size);
  d.opaque = false;
  d.respectScreenScale = true;
  const c = size / 2, r = size / 2 - 5, n = Math.max(total, 1);
  for (let i = 0; i < n; i++) {
    const a0 = -Math.PI / 2 + (i * 2 * Math.PI) / n + 0.12, a1 = a0 + (2 * Math.PI) / n - 0.24;
    const p = new Path();
    const steps = 16;
    for (let k = 0; k <= steps; k++) {
      const a = a0 + ((a1 - a0) * k) / steps;
      const pt = new Point(c + r * Math.cos(a), c + r * Math.sin(a));
      k ? p.addLine(pt) : p.move(pt);
    }
    d.addPath(p);
    d.setStrokeColor(new Color(total && i < done ? C.accent : C.muted, total && i < done ? 1 : 0.3));
    d.setLineWidth(6);
    d.strokePath();
  }
  return d.getImage();
}

const w = new ListWidget();
const g = new LinearGradient();
g.colors = [new Color(C.bg1), new Color(C.bg2)];
g.locations = [0, 1];
w.backgroundGradient = g;
w.setPadding(14, 14, 14, 14);

try {
  const d = await load();
  const big = config.widgetFamily !== 'small';
  const head = w.addStack();
  head.centerAlignContent();
  const img = head.addImage(ring(d.done, d.total, 44));
  img.imageSize = new Size(44, 44);
  head.addSpacer(10);
  const col = head.addStack();
  col.layoutVertically();
  const t1 = col.addText('✦ nova');
  t1.font = Font.mediumMonospacedSystemFont(10);
  t1.textColor = new Color(C.accent2);
  const t2 = col.addText(d.total ? (d.done === d.total ? 'all done 👑' : `${d.total - d.done} to go`) : 'free day');
  t2.font = Font.boldSystemFont(20);
  t2.textColor = new Color(C.text);
  w.addSpacer(8);
  if (d.next) {
    const n = w.addText(`next · ${d.next.time ? d.next.time + ' ' : ''}${d.next.text}`);
    n.font = Font.systemFont(13);
    n.textColor = new Color(C.text);
    n.lineLimit = 2;
  }
  if (big && d.briefing) {
    w.addSpacer(6);
    const b = w.addText(d.briefing.text);
    b.font = Font.systemFont(12);
    b.textColor = new Color(C.muted);
    b.lineLimit = config.widgetFamily === 'large' ? 8 : 3;
  }
  // outside the agenda (when a mailbox or your apps are connected): mail that needs you, apps with a problem
  const out = [];
  if (d.mail && d.mail.needs) out.push(`✉ ${d.mail.needs} need${d.mail.needs === 1 ? 's' : ''} you`);
  const issues = (d.apps && d.apps.issues) || [];
  if (issues.length) out.push(`⚠ ${issues[0]}${issues.length > 1 ? ` +${issues.length - 1}` : ''}`);
  else if (d.apps && d.apps.total) out.push(`● ${d.apps.live}/${d.apps.total} apps live`);
  if (big && out.length) {
    w.addSpacer(6);
    const o = w.addText(out.join('   '));
    o.font = Font.systemFont(11);
    o.textColor = new Color(issues.length ? C.accent2 : C.muted);
    o.lineLimit = 1;
  }
  for (const l of (d.lines || []).slice(0, big ? 2 : 1)) {
    const x = w.addText(l);
    x.font = Font.systemFont(11);
    x.textColor = new Color(C.muted);
  }
} catch (e) {
  const x = w.addText('Nova can’t reach your server. Check SERVER and KEY.');
  x.font = Font.systemFont(12);
  x.textColor = new Color(C.text);
}

w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
w.url = SERVER;
if (config.runsInWidget) Script.setWidget(w);
else await w.presentMedium();
Script.complete();
