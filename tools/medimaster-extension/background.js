/* NIKO Lab — MediMaster live sync (Chrome extension, background).
   Every minute: reads MediMaster's newest lab bills (the same read-only calls MediMaster's own pages make, with the
   lab's MediMaster sign-in in this Chrome), and sends each new or changed report to the NIKO website with the sync key.
   Every 30 minutes it also re-sends the last 3 days, so a report edited in MediMaster is updated on NIKO too.
   It never saves, edits or deletes anything in MediMaster. */
const MM = 'https://app.medimastererp.com';
const ST = { 1: 'pending', 2: 'completed', 3: 'cancelled', 4: 'dispatched' };
const s = (v) => (v == null ? '' : String(v).trim());

chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('sync', { periodInMinutes: 1 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('sync', { periodInMinutes: 1 }));
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'sync') run(false); });
chrome.runtime.onMessage.addListener((m, _s, reply) => { if (m && m.run) { run(!!m.full).then(() => reply({ ok: true })); return true; } });

async function cfg() { return chrome.storage.local.get({ site: 'https://nikoaspatal.com.np', key: '', on: true, seen: {}, lastFull: 0, status: {} }); }
async function setStatus(st) { await chrome.storage.local.set({ status: Object.assign({ at: new Date().toISOString() }, st) }); chrome.action.setBadgeText({ text: st.ok ? '' : '!' }); chrome.action.setBadgeBackgroundColor({ color: '#b42318' }); }

async function mm(path, params) {
  const r = await fetch(`${MM}${path}?${new URLSearchParams(params)}`, { credentials: 'include', redirect: 'manual' });
  if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 302) throw new Error('Sign in to MediMaster in this Chrome.');
  if (!r.ok) throw new Error(`MediMaster ${r.status}`);
  const t = await r.text();
  if (/^\s*</.test(t)) throw new Error('Sign in to MediMaster in this Chrome.');
  let j = JSON.parse(t); if (typeof j === 'string') j = JSON.parse(j);
  return j;
}
function shape(row, d) {
  let a = d.ReportApproverDetails; if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = []; } }
  return {
    mmId: s(row.id), billNo: s(d.B_BillNo || row.B_BillNo), labNo: s(d.LabNo || row.LabNo), patientCode: s(d.B_Patient_Id || row.B_Patient_Id),
    name: s(d.B_Name), address: s(d.B_Address), mobile: s(d.B_MobileNo), email: s(d.B_Email), sex: s(d.B_Sex), age: s(d.B_Age), ageType: s(d.B_AgeType),
    date: s(d.B_Date || row.B_Date), miti: s(d.B_Miti), time: s(d.B_Time), referredBy: s(d.B_ReferdBy), sampleBy: s(d.B_SampleBy), department: s(d.B_Department), client: s(d.AgentName),
    status: s(row.Status != null ? row.Status : d.Status), verifiedAt: s(d.VerifyedDate), approvedAt: s(d.ApprovedDate), reportedAt: s(d.ReportedDate), groups: s(d.TestGroup_Name || row.TestGroup_Name), remarks: s(d.B_Remarks),
    approvers: (Array.isArray(a) ? a : []).filter((x) => x && (x.IncludeInReport || x.IncludeSign)).map((x) => ({ name: s(x.Full_Name), designation: s(x.Degination), reg: s(x.RegNo), role: s(x.ActionType) })),
    tests: (d.performDetails || []).map((t, i) => ({ order: t.TestRank != null ? t.TestRank : i, test: s(t.Test_Name), alt: s(t.Test_AltName), detail: s(t.Test_DetlName), finding: s(t.Finding), flag: s(t.Test_Flag), unit: s(t.Unit_Name), low: s(t.Test_RangeFrom), high: s(t.Test_RangeTo), dept: s(t.Test_Deprt), group: s(t.Test_Group), type: s(t.Test_Type), comment: s(t.Test_Comment), header: !!t.IsHeader, print: t.Print !== false })),
  };
}
let busy = false;
async function run(forceFull) {
  if (busy) return; busy = true;
  try {
    const c = await cfg();
    if (!c.on) return setStatus({ ok: true, text: 'Paused' });
    if (!c.key) return setStatus({ ok: false, text: 'Add the sync key (NIKO Lab portal → Old reports → Make the sync key).' });
    const full = forceFull || Date.now() - c.lastFull > 30 * 60e3;
    const list = await mm('/api/Investigation/InvReport', { sEcho: '1', iDisplayStart: '0', iDisplayLength: full ? '300' : '100', iColumns: '1', Params1: '0', Params2: '0', Params4: '', Params5: '0', Params6: '', Params9: '0', Params8: 'B' });
    const rows = list.aaData || [];
    const since = Date.now() - 3 * 864e5;
    const todo = rows.filter((r) => {
      const st = ST[r.Status] || String(r.Status);
      if (st === 'pending' || st === 'cancelled' && c.seen[r.id] === st) return false;
      return c.seen[r.id] !== st || (full && Date.parse(r.B_Date) >= since);
    });
    let sent = 0, added = 0, updated = 0, total = null;
    for (let i = 0; i < todo.length; i += 10) {
      const part = todo.slice(i, i + 10), batch = [];
      for (const r of part) batch.push(shape(r, await mm('/api/investigation/GetPerformData', { Id: String(r.id), testIds: '0' })));
      const res = await fetch(`${c.site.replace(/\/+$/, '')}/api/l/mm/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': c.key }, body: JSON.stringify({ reports: batch }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `NIKO ${res.status}`);
      sent += batch.length; added += j.added; updated += j.updated; total = j.total;
      part.forEach((r) => { c.seen[r.id] = ST[r.Status] || String(r.Status); });
      await chrome.storage.local.set({ seen: c.seen });
    }
    if (full) await chrome.storage.local.set({ lastFull: Date.now() });
    await setStatus({ ok: true, text: sent ? `Sent ${sent} (${added} new, ${updated} changed). NIKO has ${total}.` : 'Up to date.', checked: rows.length });
  } catch (e) {
    await setStatus({ ok: false, text: String(e.message || e) });
  } finally { busy = false; }
}
