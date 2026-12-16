// Waiting-hall queue screen (Phase 7, feature "queue"): "now serving" and the next tokens of each doctor / service from
// today's desk visits (lib/counter.js). Store `queue` (new): { calls: { date: { key: { token, at, by } } },
// displays: [{ id, name, hash, createdAt, by, revokedAt, lastSeenAt }], settings: { initials, speech, chime } }.
// - The TV opens /queue.html#k=<display key>. The key is made by the Director, shown once, kept only as a SHA-256 hash,
//   and can be revoked; it reads the screen and nothing else (no staff sign-in on the TV). In the URL fragment it is
//   never sent in a Referer or written to server logs; the page sends it in a header.
// - No patient names on the screen; the Director may switch on initials ("R. T.").
// - "Call next": desk staff (counter, nursing, management, Director) for any queue; a doctor for their own queue.
//   It only moves the number shown — it never changes a visit.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');

const AUDIT = path.join(store.DATA_DIR, 'queue-audit.log');
const now = () => new Date().toISOString();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const clean = (s, max = 80) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const initials = (n) => String(n || '').split(/\s+/).filter(Boolean).slice(0, 3).map((w) => `${[...w][0].toUpperCase()}.`).join(' ');
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }

function mount(app, ctx) {
  const Q = store.read('queue', {});
  if (!Q.calls) Q.calls = {};
  if (!Array.isArray(Q.displays)) Q.displays = [];
  if (!Q.settings) Q.settings = { initials: false, speech: true, chime: true };
  const save = () => store.write('queue', Q);
  const desk = (a) => acc.seesAll(a) || ['counter', 'nursing', 'management'].some((r) => acc.activeStaff(a, r));
  function need(test, msg) { return (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg }))); }; }
  const caller = need((a) => desk(a) || acc.isDoctor(a), 'Only desk staff and doctors can call the next patient.');
  const director = need((a) => acc.seesAll(a), 'Only the Director manages the queue screens.');
  const keyOf = (v) => (v.doctorId ? `d:${v.doctorId}` : `s:${v.service}`);
  const visits = (d) => (ctx.counter && ctx.counter.visitsOn ? ctx.counter.visitsOn(d) : []);
  function board(d) {
    const day = Q.calls[d] || {}, docs = ctx.doctors(), groups = {};
    visits(d).forEach((v) => { if (v.status === 'cancelled' || !v.token) return; const k = keyOf(v); (groups[k] = groups[k] || []).push(v); });
    Object.keys(day).forEach((k) => { if (!groups[k]) groups[k] = []; });
    return Object.keys(groups).map((k) => {
      const list = groups[k].sort((a, b) => a.token - b.token), cur = day[k] || null, doc = k.startsWith('d:') ? docs.find((x) => x.id === k.slice(2)) : null;
      const curV = cur ? list.find((v) => v.token === cur.token) : null;
      const next = list.filter((v) => v.status === 'waiting' && (!cur || v.token > cur.token)).slice(0, 4);
      return {
        key: k, name: doc ? doc.name.en : k.slice(2), nameNe: doc && doc.name.ne ? doc.name.ne : '', dept: doc ? doc.dept || '' : '', room: doc && doc.room ? doc.room : '',
        now: cur ? { token: cur.token, at: cur.at, initials: Q.settings.initials && curV ? initials(curV.name) : '' } : null,
        next: next.map((v) => ({ token: v.token, initials: Q.settings.initials ? initials(v.name) : '' })), waiting: list.filter((v) => v.status === 'waiting' && (!cur || v.token > cur.token)).length,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  function display(req) {
    const k = String(req.get('X-Display-Key') || '');
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(k)) return null;
    const h = sha(k), d = Q.displays.find((x) => x.hash === h && !x.revokedAt);
    return d || null;
  }

  // the TV (display key, read-only)
  app.get('/api/q/board', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const d = display(req);
    if (!d) return res.status(401).json({ error: 'This screen’s key is not valid (or was turned off). Ask the Director for a new screen link.' });
    if (!d.lastSeenAt || Date.now() - Date.parse(d.lastSeenAt) > 5 * 60e3) { d.lastSeenAt = now(); save(); }
    const h = (ctx.content() || {}).hospital || {};
    res.json({ today: ctx.today(), serverTime: now(), screen: d.name, hospital: { en: (h.name && h.name.en) || 'NIKO Hospital', ne: (h.name && h.name.ne) || 'निको अस्पताल' }, settings: { speech: Q.settings.speech !== false, chime: Q.settings.chime !== false }, queues: board(ctx.today()) });
  });
  // staff: the board, call next / call again / call a number
  app.get('/api/q/today', caller, (req, res) => {
    const a = req.acct, all = board(ctx.today());
    res.json({ queues: desk(a) ? all : all.filter((q) => q.key === `d:${a.doctorId}`), mine: a.doctorId ? `d:${a.doctorId}` : '', desk: desk(a) });
  });
  app.post('/api/q/call', caller, (req, res) => {
    const a = req.acct, b = req.body || {}, k = clean(b.key, 60), d = ctx.today();
    if (!/^(d|s):.+/.test(k)) return res.status(400).json({ error: 'Choose the queue' });
    if (!desk(a) && k !== `d:${a.doctorId}`) return res.status(403).json({ error: 'A doctor can call only their own queue.' });
    const list = visits(d).filter((v) => keyOf(v) === k && v.status !== 'cancelled' && v.token).sort((x, y) => x.token - y.token);
    const day = Q.calls[d] || (Q.calls[d] = {}), cur = day[k];
    let token;
    if (b.again) { if (!cur) return res.status(409).json({ error: 'No one has been called yet' }); token = cur.token; }
    else if (b.token !== undefined) { token = Number(b.token); if (!list.some((v) => v.token === token)) return res.status(404).json({ error: `No token ${b.token} in this queue today` }); }
    else { const nx = list.find((v) => v.status === 'waiting' && (!cur || v.token > cur.token)); if (!nx) return res.status(409).json({ error: 'No one is waiting in this queue' }); token = nx.token; }
    day[k] = { token, at: now(), by: acc.displayName(a), n: ((cur && cur.n) || 0) + 1 };
    // keep a week of calls only
    Object.keys(Q.calls).forEach((x) => { if (x < new Date(Date.parse(`${d}T00:00:00Z`) - 7 * 864e5).toISOString().slice(0, 10)) delete Q.calls[x]; });
    save(); audit(acc.displayName(a), b.again ? 'call-again' : 'call', `${k} #${token}`);
    res.json({ ok: true, key: k, token, queue: board(d).find((q) => q.key === k) });
  });
  // Director: screens and settings
  app.get('/api/q/displays', director, (req, res) => res.json({ displays: Q.displays.map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt, by: d.by, revokedAt: d.revokedAt || '', lastSeenAt: d.lastSeenAt || '' })), settings: Q.settings }));
  app.post('/api/q/displays', director, (req, res) => {
    const name = clean((req.body || {}).name, 60) || 'Waiting hall';
    if (Q.displays.filter((d) => !d.revokedAt).length >= 20) return res.status(409).json({ error: 'Turn off an old screen first (20 at most)' });
    const key = crypto.randomBytes(24).toString('base64url'), d = { id: `QD${crypto.randomBytes(4).toString('hex')}`, name, hash: sha(key), createdAt: now(), by: acc.displayName(req.acct) };
    Q.displays.push(d); save(); audit(acc.displayName(req.acct), 'display-new', `${d.id} ${name}`);
    res.json({ ok: true, id: d.id, key, url: `/queue.html#k=${key}` });
  });
  app.post('/api/q/displays/:id/revoke', director, (req, res) => {
    const d = Q.displays.find((x) => x.id === req.params.id);
    if (!d) return res.status(404).json({ error: 'No such screen' });
    d.revokedAt = d.revokedAt || now(); save(); audit(acc.displayName(req.acct), 'display-revoke', d.id);
    res.json({ ok: true });
  });
  app.post('/api/q/settings', director, (req, res) => {
    const b = req.body || {};
    ['initials', 'speech', 'chime'].forEach((f) => { if (b[f] !== undefined) Q.settings[f] = !!b[f]; });
    save(); audit(acc.displayName(req.acct), 'settings', JSON.stringify(Q.settings));
    res.json({ ok: true, settings: Q.settings });
  });
  return { board };
}

module.exports = { mount, initials };
