/* NIKO Lab — MediMaster live sync (Chrome extension, background).
   Runs in Chrome's background whatever page is open: it only needs MediMaster signed in on this Chrome (it reads
   through a MediMaster tab, opening a small pinned one in the background if none is open).
   Each run it asks the NIKO site for its settings (Lab portal → Old reports → Lab PC sync), reads MediMaster's newest
   lab bills with the same read-only calls MediMaster's own pages make, and sends them to NIKO as MediMaster gave them.
   NIKO reads them on the server, so changes are made on the NIKO site, not on this computer.
   It never saves, edits or deletes anything in MediMaster: it only makes GET calls to MediMaster's /api/ paths.

   Everything that may change is a setting from NIKO (GET /api/l/mm/agent): MediMaster's address (origins), its read
   paths and their parameters, how often, how many rows, batch sizes, the sign-in page. Chrome does not let an extension
   run code fetched from a server (Manifest V3), so a change to this file itself needs the folder replaced — and then:
   1.5+ updates itself: every diskCheckMin minutes it reads manifest.json from its own folder on disk, and when that
   version differs from the one running it reloads itself (chrome.runtime.reload), so a replaced folder takes effect in
   minutes without anyone pressing reload. The lab admin can also ask for a reload from NIKO (reload token).
   Each computer checks in with its own installation id and name (Options → This computer's name), so NIKO lists every
   computer that runs it, with its version, MediMaster sign-in and last copy.
   Send everything again (resendAll, a token from NIKO): when it changes, every bill MediMaster lists is read and sent once
   more, resendRows bills per run from the newest back, so copies made before NIKO kept something new are refreshed. */
const VERSION = chrome.runtime.getManifest().version;
const ST = { 1: 'pending', 2: 'completed', 3: 'cancelled', 4: 'dispatched' };
const SAFE_PATH = /^\/api\/[A-Za-z0-9_]+\/[A-Za-z0-9_]+$/;
// used only until NIKO has answered once (then its settings are kept in storage and used if NIKO is unreachable)
const DEF = { origins: ['https://medimastererp.com'], startPath: '/hospital/investigation', signinPath: '^/(users|account|login)(/login)?/?$', diskCheckMin: 2, tabWaitSec: 30 };
const CHROME = ((navigator.userAgent || '').match(/Chrome\/([\d.]+)/) || [])[1] || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class SignedOut extends Error { constructor(origin) { super('MediMaster signed out — sign in on this computer'); this.signedOut = true; this.origin = origin; } }

function schedule(min) { chrome.alarms.create('sync', { periodInMinutes: Math.max(1, Math.min(60, Number(min) || 1)) }); }
function scheduleDisk(min) { chrome.alarms.create('disk', { periodInMinutes: Math.max(1, Math.min(60, Number(min) || 2)) }); }
async function ensureId() {
  const c = await chrome.storage.local.get({ installId: '', name: '' });
  if (c.installId) return c.installId;
  const b = new Uint8Array(12); crypto.getRandomValues(b);
  const installId = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  await chrome.storage.local.set({ installId, installedAt: new Date().toISOString() });
  return installId;
}
async function boot() {
  await ensureId();
  const c = await chrome.storage.local.get({ every: 1, cfg: {} });
  schedule(c.every); scheduleDisk((c.cfg || {}).diskCheckMin || DEF.diskCheckMin);
  if (await diskCheck()) return;
  run(false);
}
chrome.runtime.onInstalled.addListener((d) => { boot(); if (d && d.reason === 'install') chrome.runtime.openOptionsPage(); }); // a new install: ask for this computer's name
chrome.runtime.onStartup.addListener(() => { boot(); });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'sync') run(false);
  if (a.name === 'disk') diskCheck();
});
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m && m.run) { run(!!m.full).then(() => reply({ ok: true })); return true; }
  if (m && m.disk) { diskCheck().then((r) => reply({ reloading: r })); return true; }
});

// ---------------------------------------------------------------- self-update
// For an extension loaded unpacked, its files are read from the folder on disk, so this sees a replaced folder at once.
async function diskVersion() {
  const r = await fetch(chrome.runtime.getURL('manifest.json') + '?t=' + Date.now(), { cache: 'no-store' });
  const m = await r.json();
  return m && m.manifest_version === 3 && /^\d+(\.\d+){0,3}$/.test(String(m.version || '')) ? String(m.version) : '';
}
async function reloadNow(why) {
  await chrome.storage.local.set({ lastReload: { at: new Date().toISOString(), from: VERSION, why } });
  chrome.runtime.reload();
}
let busy = false;
async function diskCheck() {
  try {
    const v = await diskVersion();
    if (!v || v === VERSION) return false;
    // the same new version tried within 10 minutes and still not running: do not loop
    const { reloadTried } = await chrome.storage.local.get({ reloadTried: null });
    if (reloadTried && reloadTried.v === v && reloadTried.from === VERSION && Date.now() - reloadTried.at < 10 * 60e3) return false;
    // a folder being copied over may be half written: wait, read again, reload only if it still says the same
    await sleep(15000);
    if (await diskVersion() !== v) return false;
    await chrome.storage.local.set({ reloadTried: { v, from: VERSION, at: Date.now() } });
    for (let i = 0; i < 120 && busy; i++) await sleep(1000); // let a running copy finish
    await reloadNow(`folder has ${v}`);
    return true;
  } catch (e) { return false; }
}

// ------------------------------------------------------------------- storage
async function local() {
  return chrome.storage.local.get({ site: 'https://nikoaspatal.com.np', key: '', on: true, name: '', installId: '', seen: {}, lastFull: 0, status: {}, every: 1, cfg: {}, reloadToken: null, lastCopy: null, lastOk: '', lastError: null, lastPeople: 0, people: null, resend: null });
}
async function setStatus(st, c, extra) {
  st = Object.assign({ at: new Date().toISOString(), version: VERSION, state: st.ok ? 'ok' : 'error' }, st);
  const save = { status: st };
  if (st.ok && st.state === 'ok') save.lastOk = st.at;
  if (!st.ok) save.lastError = { at: st.at, text: st.text };
  await chrome.storage.local.set(save);
  chrome.action.setBadgeText({ text: st.ok ? (st.update ? 'NEW' : '') : '!' });
  chrome.action.setBadgeBackgroundColor({ color: st.ok ? '#1d4ed8' : '#b42318' });
  chrome.action.setTitle({ title: `NIKO lab sync ${VERSION}: ${st.text}` });
  if (!c || !c.site || !c.key) return;
  const s = await local();
  const body = {
    id: s.installId, name: s.name || 'Lab PC', version: VERSION, chrome: CHROME,
    ok: !!st.ok, state: st.state, text: st.text, checked: st.checked || 0,
    mm: st.mm || null, lastCopy: s.lastCopy, lastOk: s.lastOk, lastError: s.lastError, reloadAck: s.reloadToken || '',
  };
  Object.assign(body, extra || {});
  await fetch(`${c.site}/api/l/mm/agent/ping`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': c.key }, body: JSON.stringify(body) }).catch(() => {});
}
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

// ------------------------------------------------------------- MediMaster tab
// MediMaster only answers with its sign-in cookie, which Chrome does not send from an extension's background. So each
// read runs inside a MediMaster tab (any page of it), as MediMaster's own pages do. If none is open on MediMaster's
// address, a pinned tab is opened in the background (not brought to the front) and kept for later runs.
const originsOf = (A) => (Array.isArray(A.origins) && A.origins.length ? A.origins : DEF.origins).map((o) => String(o).replace(/\/+$/, ''));
async function waitLoaded(id, sec) {
  for (let i = 0; i < sec * 2; i++) {
    const x = await chrome.tabs.get(id).catch(() => null);
    if (!x) return null;
    if (x.status === 'complete') return x;
    await sleep(500);
  }
  return chrome.tabs.get(id).catch(() => null);
}
async function mmTab(A) {
  const origins = originsOf(A);
  const all = await chrome.tabs.query({ url: origins.map((o) => o + '/*') });
  for (const o of origins) {
    const tabs = all.filter((t) => String(t.url || t.pendingUrl || '').startsWith(o + '/'));
    const t = tabs.find((x) => x.status === 'complete' && !x.discarded) || tabs[0];
    if (t) {
      if (t.discarded) { await chrome.tabs.reload(t.id); await waitLoaded(t.id, A.tabWaitSec || DEF.tabWaitSec); }
      else if (t.status !== 'complete') await waitLoaded(t.id, A.tabWaitSec || DEF.tabWaitSec);
      return { id: t.id, origin: o, opened: false };
    }
  }
  const n = await chrome.tabs.create({ url: origins[0] + (A.startPath || DEF.startPath), active: false, pinned: true });
  await chrome.storage.local.set({ mmTabId: n.id });
  await waitLoaded(n.id, A.tabWaitSec || DEF.tabWaitSec);
  return { id: n.id, origin: origins[0], opened: true };
}
// Is the MediMaster tab on its sign-in page (a password box on the sign-in address)?
async function onSigninPage(tab, A) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => ({ path: location.pathname, pw: !!document.querySelector('input[type=password]') }) }).catch(() => [null]);
  const r = res && res.result;
  if (!r) return false;
  let re; try { re = new RegExp(A.signinPath || DEF.signinPath, 'i'); } catch (e) { re = new RegExp(DEF.signinPath, 'i'); }
  return re.test(r.path) && r.pw;
}
async function mm(A, tab, path, params) {
  if (!SAFE_PATH.test(path)) throw new Error('Refused a MediMaster path that is not a read call: ' + path);
  const url = `${path}?${new URLSearchParams(params)}`;
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (u) => fetch(u, { method: 'GET', credentials: 'same-origin', redirect: 'manual' }).then((r) => r.text().then((t) => ({ s: r.status, type: r.type, t: t.slice(0, 5e6), at: location.pathname }))).catch((e) => ({ s: 0, t: String(e) })), args: [url] });
  const r = res && res.result;
  if (!r) throw new Error('Could not read MediMaster in its tab. Reload the MediMaster tab.');
  if (r.type === 'opaqueredirect' || r.s === 401 || r.s === 302) throw new SignedOut(tab.origin);
  if (r.s === 0) throw new Error(`MediMaster could not be reached (${r.t.slice(0, 120)}). Is the internet on?`);
  if (r.s !== 200) throw new Error(`MediMaster answered ${r.s} for ${path}`);
  if (/^\s*</.test(r.t)) {
    if (/type=["']?password|sign\s*in|log\s*in/i.test(r.t)) throw new SignedOut(tab.origin);
    throw new Error(`MediMaster sent a page instead of data for ${path}. Its address or read paths may have changed (NIKO settings).`);
  }
  let j; try { j = JSON.parse(r.t); if (typeof j === 'string') j = JSON.parse(j); } catch (e) { throw new Error(`MediMaster's answer for ${path} could not be read`); }
  return j;
}

// ----------------------------------------------------------------------- run
async function run(forceFull) {
  if (busy) return; busy = true;
  let c = null, A = {}, mmState = null;
  try {
    c = await local();
    c.site = String(c.site || '').replace(/\/+$/, '');
    if (!c.installId) c.installId = await ensureId();
    if (!c.on) return await setStatus({ ok: true, state: 'paused', text: 'Paused on this computer' }, c);
    if (!c.key) return await setStatus({ ok: false, state: 'nokey', text: 'Add the sync key (NIKO Lab portal → Old reports → Make the sync key).' });
    let ar;
    try { ar = await fetch(`${c.site}/api/l/mm/agent?id=${encodeURIComponent(c.installId)}`, { headers: { 'X-Sync-Key': c.key }, cache: 'no-store' }); }
    catch (e) { throw Object.assign(new Error('NIKO website could not be reached. Is the internet on?'), { state: 'niko' }); }
    A = await ar.json().catch(() => ({}));
    if (!ar.ok) throw Object.assign(new Error(A.error || `NIKO answered ${ar.status}`), { state: ar.status === 403 ? 'key' : 'niko' });
    await chrome.storage.local.set({ cfg: A });
    // a reload asked from NIKO (Lab PC sync → Reload extension): the token changes. The first token seen is only kept.
    if (typeof A.reload === 'string') {
      if (c.reloadToken === null) await chrome.storage.local.set({ reloadToken: A.reload });
      else if (A.reload !== c.reloadToken) {
        await chrome.storage.local.set({ reloadToken: A.reload });
        busy = false;
        return await reloadNow('asked from NIKO');
      }
    }
    if (A.everyMin && A.everyMin !== c.every) { schedule(A.everyMin); await chrome.storage.local.set({ every: A.everyMin }); }
    if (A.diskCheckMin && A.diskCheckMin !== (c.cfg || {}).diskCheckMin) scheduleDisk(A.diskCheckMin);
    const extra = { update: A.version && newer(A.version, VERSION) ? A.version : '', note: A.note || '' };
    if (A.on === false) return await setStatus(Object.assign({ ok: true, state: 'paused', text: 'Paused from the NIKO site' }, extra), c);

    const tab = await mmTab(A);
    mmState = { signedIn: null, origin: tab.origin };
    if (await onSigninPage(tab, A)) throw new SignedOut(tab.origin);

    // send everything again: a new resendAll token starts at the newest bill; each run sends the next resendRows bills
    // (all of them, whatever was sent before) until MediMaster lists no more, then the token is kept as done
    let rs = c.resend && typeof c.resend === 'object' ? c.resend : null, resendNote = '';
    if (typeof A.resendAll === 'string' && A.resendAll && (!rs || rs.token !== A.resendAll)) { rs = { token: A.resendAll, start: 0, done: false, sent: 0, startedAt: new Date().toISOString() }; await chrome.storage.local.set({ resend: rs }); }
    if (rs && !rs.done && rs.token === A.resendAll) {
      const n = Math.max(10, Math.min(300, Number(A.resendRows) || 100));
      const rp = Object.assign({}, A.list.params, { iDisplayStart: String(rs.start), [A.list.rowsParam || 'iDisplayLength']: String(n) });
      const page = await mm(A, tab, A.list.path, rp), prow = page.aaData || [];
      const size = Math.max(1, Math.min(25, A.batch || 10));
      for (let i = 0; i < prow.length; i += size) {
        const part = prow.slice(i, i + size), raw = [];
        for (const r of part) raw.push({ row: r, detail: await mm(A, tab, A.detail.path, Object.assign({}, A.detail.params, { [A.detail.idParam || 'Id']: String(r.id) })) });
        const res = await fetch(`${c.site}/api/l/mm/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': c.key }, body: JSON.stringify({ raw }) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(j.error || `NIKO answered ${res.status} to the copy`), { state: 'niko' });
        part.forEach((r) => { c.seen[r.id] = ST[r.Status] || String(r.Status); });
        rs.sent += raw.length;
      }
      const total = Number(page.iTotalRecords) || 0;
      rs.start += prow.length;
      rs.done = rs.start > 0 && (prow.length < n || (total > 0 && rs.start >= total)); // an empty first page (wrong account) is not "done"
      await chrome.storage.local.set({ resend: rs, seen: c.seen });
      resendNote = rs.done ? ` Sent all ${rs.sent} bills again.` : ` Sending all bills again: ${rs.start}${total ? ` of ${total}` : ''}.`;
    }

    const full = forceFull || Date.now() - c.lastFull > (A.fullEveryMin || 30) * 60e3;
    const lp = Object.assign({}, A.list.params, { [A.list.rowsParam || 'iDisplayLength']: String(full ? A.fullRows || 300 : A.recentRows || 100) });
    const listed = await mm(A, tab, A.list.path, lp), rows = listed.aaData || [];
    mmState.signedIn = true;
    if (!rows.length && !Number(listed.iTotalRecords)) throw Object.assign(new Error(`MediMaster (${tab.origin.replace(/^https?:\/\//, '')}) is signed in but lists no bills. Check that this is the lab's MediMaster account.`), { state: 'empty' });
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
      for (const r of part) raw.push({ row: r, detail: await mm(A, tab, A.detail.path, Object.assign({}, A.detail.params, { [A.detail.idParam || 'Id']: String(r.id) })) });
      const res = await fetch(`${c.site}/api/l/mm/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': c.key }, body: JSON.stringify({ raw }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(j.error || `NIKO answered ${res.status} to the copy`), { state: 'niko' });
      sent += raw.length; added += j.added; updated += j.updated; total = j.total;
      part.forEach((r) => { c.seen[r.id] = ST[r.Status] || String(r.Status); });
      await chrome.storage.local.set({ seen: c.seen });
    }
    if (full) await chrome.storage.local.set({ lastFull: Date.now() });
    // MediMaster's doctors and newest registered patients, every people.everyMin minutes (settings from NIKO)
    let ppl = '', people = c.people;
    const P = A.people;
    if (P && (forceFull || Date.now() - c.lastPeople > (P.everyMin || 60) * 60e3)) {
      const send = async (body) => {
        const res = await fetch(`${c.site}/api/l/mm/people`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': c.key }, body: JSON.stringify(body) });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(j.error || `NIKO answered ${res.status} to the people copy`), { state: 'niko' });
        return j;
      };
      let docs = P.doctors ? await mm(A, tab, P.doctors.path, P.doctors.params || {}) : [];
      if (!Array.isArray(docs)) docs = docs.data || docs.aaData || [];
      let out = docs.length ? await send({ doctors: docs.slice(0, Math.max(1, Math.min(1000, P.doctors.max || 200))) }) : null;
      if (P.patients) {
        const pl = await mm(A, tab, P.patients.path, Object.assign({}, P.patients.params, { [P.patients.rowsParam || 'iDisplayLength']: String(Math.min(500, P.patients.rows || 200)) }));
        const pr = pl.aaData || [];
        if (pr.length) out = await send({ patients: pr, page: 0, total: pl.iTotalRecords });
      }
      if (out && out.totals) { people = { doctors: out.totals.doctors || 0, patients: out.totals.patients || 0 }; ppl = ` Doctors ${people.doctors}, patients ${people.patients}.`; }
      await chrome.storage.local.set({ lastPeople: Date.now(), people });
    }
    const at = new Date().toISOString();
    // the last run that sent something to NIKO (a run with nothing new only moves lastOk)
    if (sent || ppl) await chrome.storage.local.set({ lastCopy: { at, sent, added, updated, doctors: (people || {}).doctors || 0, patients: (people || {}).patients || 0 } });
    await setStatus(Object.assign({ ok: true, state: 'ok', mm: mmState, text: (sent ? `Sent ${sent} (${added} new, ${updated} changed). NIKO has ${total}.` : `Up to date: ${rows.length} newest MediMaster bills checked. NIKO has ${total}.`) + ppl + resendNote, checked: rows.length }, extra), c);
  } catch (e) {
    if (e && e.signedOut) {
      await setStatus({ ok: false, state: 'signedout', mm: { signedIn: false, origin: e.origin || '' }, text: `MediMaster signed out — sign in on this computer (${String(e.origin || '').replace(/^https?:\/\//, '')}, the pinned tab).` }, c);
    } else {
      await setStatus({ ok: false, state: (e && e.state) || 'error', mm: mmState, text: String((e && e.message) || e) }, c && c.key ? c : null);
    }
  } finally { busy = false; }
}
