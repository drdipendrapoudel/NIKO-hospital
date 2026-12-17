/* NIKO Lab — MediMaster live sync (Chrome extension, background).
   Runs in Chrome's background whatever page is open: it only needs MediMaster signed in on this Chrome.
   Each run it asks the NIKO site for its settings (Lab portal → Old reports → Lab PC sync), reads MediMaster's newest
   lab bills with the same read-only calls MediMaster's own pages make, and sends the finished reports to NIKO as
   MediMaster gave them. NIKO reads them on the server, so changes are made on the NIKO site, not on this computer.
   It never saves, edits or deletes anything in MediMaster: it only makes GET calls to MediMaster's /api/ paths. */
const MM = 'https://app.medimastererp.com';
const VERSION = chrome.runtime.getManifest().version;
const ST = { 1: 'pending', 2: 'completed', 3: 'cancelled', 4: 'dispatched' };
const SAFE_PATH = /^\/api\/[A-Za-z0-9_]+\/[A-Za-z0-9_]+$/;

function schedule(min) { chrome.alarms.create('sync', { periodInMinutes: Math.max(1, Math.min(60, Number(min) || 1)) }); }
chrome.runtime.onInstalled.addListener(() => { schedule(1); run(false); });
chrome.runtime.onStartup.addListener(() => schedule(1));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'sync') run(false); });
chrome.runtime.onMessage.addListener((m, _s, reply) => { if (m && m.run) { run(!!m.full).then(() => reply({ ok: true })); return true; } });

async function local() { return chrome.storage.local.get({ site: 'https://nikoaspatal.com.np', key: '', on: true, seen: {}, lastFull: 0, status: {}, every: 1 }); }
async function setStatus(st, site, key) {
  st = Object.assign({ at: new Date().toISOString(), version: VERSION }, st);
  await chrome.storage.local.set({ status: st });
  chrome.action.setBadgeText({ text: st.ok ? (st.update ? 'NEW' : '') : '!' });
  chrome.action.setBadgeBackgroundColor({ color: st.ok ? '#1d4ed8' : '#b42318' });
  if (site && key) fetch(`${site}/api/l/mm/agent/ping`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': key }, body: JSON.stringify({ version: VERSION, ok: !!st.ok, text: st.text, checked: st.checked || 0 }) }).catch(() => {});
}
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

async function mm(path, params) {
  if (!SAFE_PATH.test(path)) throw new Error('Refused a MediMaster path that is not a read call: ' + path);
  const r = await fetch(`${MM}${path}?${new URLSearchParams(params)}`, { method: 'GET', credentials: 'include', redirect: 'manual' });
  if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 302) throw new Error('Sign in to MediMaster in this Chrome.');
  if (!r.ok) throw new Error(`MediMaster ${r.status}`);
  const t = await r.text();
  if (/^\s*</.test(t)) throw new Error('Sign in to MediMaster in this Chrome.');
  let j = JSON.parse(t); if (typeof j === 'string') j = JSON.parse(j);
  return j;
}

let busy = false;
async function run(forceFull) {
  if (busy) return; busy = true;
  let site = '', key = '';
  try {
    const c = await local();
    site = c.site.replace(/\/+$/, ''); key = c.key;
    if (!c.on) return await setStatus({ ok: true, text: 'Paused on this computer' }, site, key);
    if (!key) return await setStatus({ ok: false, text: 'Add the sync key (NIKO Lab portal → Old reports → Make the sync key).' });
    const ar = await fetch(`${site}/api/l/mm/agent`, { headers: { 'X-Sync-Key': key }, cache: 'no-store' });
    const A = await ar.json().catch(() => ({}));
    if (!ar.ok) throw new Error(A.error || `NIKO ${ar.status}`);
    if (A.everyMin && A.everyMin !== c.every) { schedule(A.everyMin); await chrome.storage.local.set({ every: A.everyMin }); }
    const extra = { update: A.version && newer(A.version, VERSION) ? A.version : '', note: A.note || '' };
    if (A.on === false) return await setStatus(Object.assign({ ok: true, text: 'Paused from the NIKO site' }, extra), site, key);

    const full = forceFull || Date.now() - c.lastFull > (A.fullEveryMin || 30) * 60e3;
    const lp = Object.assign({}, A.list.params, { [A.list.rowsParam || 'iDisplayLength']: String(full ? A.fullRows || 300 : A.recentRows || 100) });
    const rows = (await mm(A.list.path, lp)).aaData || [];
    const since = Date.now() - (A.resendDays != null ? A.resendDays : 3) * 864e5, skip = A.skip || ['pending'];
    const todo = rows.filter((r) => {
      const st = ST[r.Status] || String(r.Status);
      if (skip.includes(st) || (st === 'cancelled' && c.seen[r.id] === st)) return false;
      return c.seen[r.id] !== st || (full && Date.parse(r.B_Date) >= since);
    });
    let sent = 0, added = 0, updated = 0, total = A.total;
    const size = Math.max(1, Math.min(25, A.batch || 10));
    for (let i = 0; i < todo.length; i += size) {
      const part = todo.slice(i, i + size), raw = [];
      for (const r of part) raw.push({ row: r, detail: await mm(A.detail.path, Object.assign({}, A.detail.params, { [A.detail.idParam || 'Id']: String(r.id) })) });
      const res = await fetch(`${site}/api/l/mm/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': key }, body: JSON.stringify({ raw }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `NIKO ${res.status}`);
      sent += raw.length; added += j.added; updated += j.updated; total = j.total;
      part.forEach((r) => { c.seen[r.id] = ST[r.Status] || String(r.Status); });
      await chrome.storage.local.set({ seen: c.seen });
    }
    if (full) await chrome.storage.local.set({ lastFull: Date.now() });
    await setStatus(Object.assign({ ok: true, text: sent ? `Sent ${sent} (${added} new, ${updated} changed). NIKO has ${total}.` : `Up to date. NIKO has ${total}.`, checked: rows.length }, extra), site, key);
  } catch (e) {
    await setStatus({ ok: false, text: String(e.message || e) }, site, key);
  } finally { busy = false; }
}
