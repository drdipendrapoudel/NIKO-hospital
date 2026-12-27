// Lab portal — reports carried over from MediMaster (feature "labArchive").
// Until our own lab portal takes over, the lab keeps typing reports into MediMaster (app.medimastererp.com). Each saved
// report there is copied here, read only, by the sync script (public/tools/medimaster-sync.js) that runs inside the
// lab's signed-in MediMaster tab. Nothing is ever written back to MediMaster.
//   POST /api/l/mm/import          a batch of reports (≤ 50); signed-in lab admin, or the sync key (header X-Sync-Key)
//                                  from https://app.medimastererp.com (CORS) or the bridge page /lab-sync.html
//   POST /api/l/mm/key             lab admin: make a new sync key (shown once; the old one stops working)
//   GET  /api/l/mm/status          lab staff: how many reports, the last sync
//   GET  /api/l/mm/reports         clinical readers: search (name, phone, bill no., patient id, test), newest first
//   GET  /api/l/mm/reports/:id     clinical readers: one report with its results
//   GET  /api/l/mm/reports/:id/pdf clinical readers: the report on our letterhead
//   GET  /api/l/mm/agent           the lab PC's Chrome extension (sync key): its settings, set here so it can be changed
//                                  without touching the lab PC (on/off, how often, how far back, MediMaster's read paths)
//   POST /api/l/mm/agent/ping      the extension (sync key): "I ran", with its installation id, computer name, version,
//                                  MediMaster sign-in, last copy and last error (one entry per computer in D.agents)
//   POST /api/l/mm/agent           lab admin: change those settings (Old reports → Lab PC sync); { resendAll: true }:
//                                  every computer sends every bill once more (refreshes old copies)
//   POST /api/l/mm/agent/reload    lab admin: { id } (or none = every computer): the extension reloads itself at its next run
//   POST /api/l/mm/agent/forget    lab admin: { id }: drop a computer from the list
//   /api/l/mm/masters…            MediMaster's test setup, staged then carried over into our tests: lib/lis-mm-masters.js
//   /api/l/mm/people…             MediMaster's patients and doctors, and the check against its dashboard: lib/lis-mm-people.js
//   GET  /api/l/mm/feed            another site of the hospital (the doctor's clinic site): a patient's reports by
//                                  phone (+ name), by name (q) or by patient id, with header X-Feed-Key equal to LAB_FEED_KEY
// Store: lisMM.json { reports: [...], sync: {...}, keyHash }.
const crypto = require('crypto');
const store = require('./store');
const labpdf = require('./labpdf');

// MediMaster moved from app.medimastererp.com to medimastererp.com (Dec 2026); both are accepted
const MM_ORIGINS = ['https://medimastererp.com', 'https://app.medimastererp.com'];
const STATUS = { 1: 'pending', 2: 'completed', 3: 'cancelled', 4: 'dispatched' };
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const fold = (s) => String(s || '').toLowerCase().replace(/^(mr|mrs|ms|miss|master|baby|dr)\.?\s+/, '').replace(/[^a-z\u0900-\u097f ]/g, ' ').replace(/\s+/g, ' ').trim();
const firstName = (s) => fold(s).split(' ')[0] || '';
const BS = require('../public/assets/bs.js');
// MediMaster sends B_Date as "MM/DD/YYYY HH:mm:ss" (AD) and B_Miti as "DD-MM-YYYY" (BS). Both are read into ISO
// "YYYY-MM-DDTHH:mm:ss"; the miti is the fallback when the AD date is missing or unreadable.
function mmDate(date, miti) {
  const d = String(date || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 19);
  let m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?)?/i);
  if (m) {
    let h = Number(m[4] || 0); if (m[7]) { h %= 12; if (/p/i.test(m[7])) h += 12; }
    const p2 = (n) => String(n).padStart(2, '0');
    return `${m[3]}-${p2(m[1])}-${p2(m[2])}${m[4] != null ? `T${p2(h)}:${m[5]}:${m[6] || '00'}` : ''}`;
  }
  m = String(miti || '').trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (m) { try { const ad = BS.toAD(Number(m[3]), Number(m[2]), Number(m[1])); if (/^\d{4}-\d{2}-\d{2}$/.test(ad || '')) return ad; } catch (e) { /* out of the calendar's range */ } }
  return '';
}

// The extension sends MediMaster's own rows ({ row, detail }) and they are read here, so a change in what we keep or how
// MediMaster names a field is a change on this server, not on the lab PC.
const sv = (v) => (v == null ? '' : String(v).trim());
const yes = (v) => v === true || v === 1 || /^(true|1|y|yes)$/i.test(String(v == null ? '' : v).trim());
// MediMaster's ReportApproverDetails: everyone who may sign, with IncludeInReport (printed on the report — MediMaster
// prints only these) and IncludeSign (their signature picture). Both flags are kept (inReport, sign); the people with
// neither are left out. Data without the flags at all keeps everyone, flags unknown.
function shapeApprovers(a) {
  a = (Array.isArray(a) ? a : []).filter((x) => x && typeof x === 'object');
  const flagged = a.some((x) => 'IncludeInReport' in x || 'IncludeSign' in x);
  return a.filter((x) => !flagged || yes(x.IncludeInReport) || yes(x.IncludeSign)).map((x) => Object.assign(
    { name: sv(x.Full_Name || x.FullName || x.Name), designation: sv(x.Degination || x.Designation), reg: sv(x.RegNo), role: sv(x.ActionType) },
    flagged ? { inReport: yes(x.IncludeInReport), sign: yes(x.IncludeSign) } : {},
  ));
}
// When the sample was taken: MediMaster prints it ("COLLECTED DATE"), but the field's name is not confirmed, so any
// field named like collected / collection … date that holds a readable date is taken ('' when there is none).
function collectedOf(x) {
  const k = Object.keys(x || {}).find((n) => /collect/i.test(n) && /date/i.test(n) && !/miti|bs$/i.test(n) && mmDate(x[n]));
  return k ? mmDate(x[k]) : '';
}
function shapeRaw(row, d) {
  row = row || {}; d = d && typeof d === 'object' ? d : row;
  let a = d.ReportApproverDetails; if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = []; } }
  return {
    mmId: sv(row.id), billNo: sv(d.B_BillNo || row.B_BillNo), labNo: sv(d.LabNo || row.LabNo), patientCode: sv(d.B_Patient_Id || row.B_Patient_Id),
    name: sv(d.B_Name), address: sv(d.B_Address), mobile: sv(d.B_MobileNo), email: sv(d.B_Email), sex: sv(d.B_Sex), age: sv(d.B_Age), ageType: sv(d.B_AgeType),
    collectedAt: collectedOf(d) || collectedOf(row),
    date: sv(d.B_Date || row.B_Date), miti: sv(d.B_Miti), time: sv(d.B_Time), referredBy: sv(d.B_ReferdBy), sampleBy: sv(d.B_SampleBy), department: sv(d.B_Department), client: sv(d.AgentName),
    status: sv(row.Status != null ? row.Status : d.Status), verifiedAt: sv(d.VerifyedDate), approvedAt: sv(d.ApprovedDate), reportedAt: sv(d.ReportedDate), groups: sv(d.TestGroup_Name || row.TestGroup_Name), remarks: sv(d.B_Remarks),
    approvers: shapeApprovers(a),
    tests: (Array.isArray(d.performDetails) ? d.performDetails : []).map((t, i) => ({ order: t.TestRank != null ? t.TestRank : i, test: sv(t.Test_Name), alt: sv(t.Test_AltName), detail: sv(t.Test_DetlName), finding: sv(t.Finding), flag: sv(t.Test_Flag), unit: sv(t.Unit_Name), low: sv(t.Test_RangeFrom), high: sv(t.Test_RangeTo), dept: sv(t.Test_Deprt), group: sv(t.Test_Group), type: sv(t.Test_Type), comment: sv(t.Test_Comment), header: !!t.IsHeader, print: t.Print !== false,
      // the test (Test_Id), its MediMaster test group (Test_Group: the "DEPARTMENT OF …" page MediMaster prints it on;
      // Test_Deprt is the same for every row), PageBreak (the test starts a new page) and RemoveCmt (no comment under it)
      testId: sv(t.Test_Id), detlId: sv(t.Test_Detl_Id), groupId: sv(t.Test_Group), pageBreak: yes(t.PageBreak), removeCmt: yes(t.RemoveCmt) })),
  };
}
// What the lab PC's extension does. skip is empty: every bill is copied, pending ones too, so today's bills show in the
// Investigation list and the Lab Dashboard while MediMaster is still in use (a pending bill is sent again when its status
// changes, and on each full run for resendDays). Paths must be MediMaster GET calls under /api/ (the extension also refuses anything else).
// 1.5+: the extension reloads itself when its folder on disk holds a newer version (diskCheckMin), or when reload (a token
// set from the Lab PC sync card) changes; it opens a pinned MediMaster tab at origins[0] when none is open, says when
// MediMaster is signed out, and checks in with its installation id and computer name.
const AGENT_VERSION = '1.5.0';
const AGENT = {
  on: true, everyMin: 1, recentRows: 100, fullRows: 300, fullEveryMin: 30, resendDays: 3, batch: 10, skip: [], note: '',
  // where MediMaster is read: a tab on the first origin that is open, else a pinned tab opened at origins[0] + startPath.
  // The old address (app.medimastererp.com) answers with 0 bills since the move, so it is not in the list.
  origins: ['https://medimastererp.com'], startPath: '/hospital/investigation',
  // The extension's tab check: a MediMaster tab showing the sign-in page counted as "signed out". After a Chrome restart
  // the pinned tab stays on the sign-in page even when staff sign in again in another tab (same cookie), so the Lab PC
  // reported "signed out" while MediMaster was signed in (18 Dec). '^(?!)' never matches: "signed out" now comes only
  // from MediMaster's own answer to the read call (a redirect, 401 or a sign-in page), which follows the real cookie.
  signinPath: '^(?!)',
  diskCheckMin: 2, tabWaitSec: 30,
  // resendAll: a token; when it changes the extension sends every bill MediMaster lists once more, resendRows bills per
  // run (oldest pages last), so copies made before a change here (e.g. the approvers' IncludeInReport / IncludeSign
  // flags) are refreshed. Set from Old reports → Lab PC sync (POST /api/l/mm/agent { resendAll: true }).
  resendAll: 'approver-flags-1', resendRows: 100,
  list: { path: '/api/Investigation/InvReport', params: { sEcho: '1', iDisplayStart: '0', iColumns: '1', Params1: '0', Params2: '0', Params4: '', Params5: '0', Params6: '', Params9: '0', Params8: 'B' }, rowsParam: 'iDisplayLength' },
  detail: { path: '/api/investigation/GetPerformData', idParam: 'Id', params: { testIds: '0' } },
  // 1.4+: every everyMin minutes the extension also copies MediMaster's doctors and its newest registered patients
  // (POST /api/l/mm/people), so new patients and doctors keep matching too
  people: {
    everyMin: 60,
    doctors: { path: '/api/Doctor/GetDoctorList', params: {} },
    patients: { path: '/api/Patient/PatientDetails', rowsParam: 'iDisplayLength', rows: 200, params: {'sEcho': '1', 'iDisplayStart': '0', 'iColumns': '8', 'sColumns': 'RowNo,P_code,P_Name,P_address,P_mobile,AgeGender,Scheme,Balance', 'iSortCol_0': '0', 'sSortDir_0': 'desc', 'iSortingCols': '1', 'sSearch': '', 'Params1': '', 'Params2': '', 'Params4': '', 'Params5': '', 'Params6': '', 'mDataProp_0': 'RowNo', 'mDataProp_1': 'P_code', 'mDataProp_2': 'P_Name', 'mDataProp_3': 'P_address', 'mDataProp_4': 'P_mobile', 'mDataProp_5': 'AgeGender', 'mDataProp_6': 'Scheme', 'mDataProp_7': 'Balance'} },
  },
};

// MediMaster's report rows, read the way MediMaster prints them. A bill's performDetails are flat: a test's first row
// carries its name (Test_Name, e.g. "CBC") and usually no finding; its parameters follow with Test_Name blank and the
// parameter in Test_DetlName ("Haemoglobin(HB)", finding "10.1"); a row with neither a finding nor a test name is a
// sub-heading ("Differential Count"). IsHeader (t.header) is set on some rows that do have findings (Monocytes, Typhoid
// IgG/IgM, urine parameters), so it is NOT read as "heading": a row is a heading only when it has no finding. Rows with
// Print off are left out, as MediMaster does. Test_Deprt / Test_Group are numeric ids ("54", "209") in MediMaster's data
// and are never printed; a department given as text ("HEMATOLOGY") is.
// Returns [{ kind: 'value' | 'sub' | 'test', panel (the test's name), name (what the row is: parameter or test name), t }].
function readRows(tests) {
  const out = [];
  let panel = '';
  (tests || []).forEach((t) => {
    if (t.test) panel = t.test;
    if (t.print === false) return;
    const name = t.detail || t.test || '';
    if (t.finding) out.push({ kind: 'value', panel: panel || name, name: name || panel, t });
    else if (t.test) out.push({ kind: 'test', panel, name, t });
    else if (name) out.push({ kind: 'sub', panel, name, t });
    else if (t.comment) out.push({ kind: 'sub', panel, name: '', t });
  });
  return out;
}
const deptName = (d) => { d = String(d || '').trim(); return d && !/^\d+$/.test(d) ? d : ''; };
const nameKey = (n) => String(n || '').toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const plain = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();

function mount(app, L) {
  const { ctx, G, audit, whoOf, clean, text, now } = L;
  const D = store.read('lisMM', { reports: [], sync: {} });
  if (!Array.isArray(D.reports)) D.reports = [];
  if (!D.sync) D.sync = {};
  // reports copied before MediMaster's date format was read had no date: fill it from the date or the miti once
  { let n = 0; D.reports.forEach((r) => { if (!r.date) { const d = mmDate(r.date, r.miti); if (d) { r.date = d; n += 1; } } }); if (n) store.write('lisMM', D); }
  const save = () => store.write('lisMM', D);
  const byMm = new Map(D.reports.map((r) => [String(r.mmId), r]));
  const byId = (id) => D.reports.find((r) => r.id === id);

  function readRow(t, i) {
    return {
      order: Number.isFinite(Number(t.order)) ? Number(t.order) : i,
      test: text(t.test, 160), alt: text(t.alt, 160), detail: text(t.detail, 160),
      finding: text(t.finding, 4000), flag: text(t.flag, 12), unit: text(t.unit, 40),
      low: text(t.low, 400), high: text(t.high, 60), dept: text(t.dept, 80), group: text(t.group, 120),
      type: text(t.type, 30), comment: text(t.comment, 4000), header: !!t.header, print: t.print !== false,
      testId: clean(t.testId, 20), detlId: clean(t.detlId, 20), groupId: clean(t.groupId, 120), pageBreak: t.pageBreak === true, removeCmt: t.removeCmt === true,
    };
  }
  function readReport(b) {
    const mmId = clean(b.mmId, 20);
    if (!/^\d{1,12}$/.test(mmId)) return null;
    const tests = (Array.isArray(b.tests) ? b.tests : []).slice(0, 400).map(readRow);
    const r = {
      mmId, billNo: clean(b.billNo, 40), labNo: clean(b.labNo, 30), patientCode: clean(b.patientCode, 40),
      name: clean(b.name, 120), address: clean(b.address, 160), mobile: clean(b.mobile, 40), email: clean(b.email, 120),
      sex: clean(b.sex, 12), age: clean(b.age, 12), ageType: clean(b.ageType, 12),
      date: mmDate(b.date, b.miti), miti: clean(b.miti, 20), time: clean(b.time, 20),
      referredBy: clean(b.referredBy, 160), sampleBy: clean(b.sampleBy, 120), department: clean(b.department, 80), client: clean(b.client, 160),
      status: STATUS[Number(b.status)] || clean(b.status, 20) || '', verifiedAt: clean(b.verifiedAt, 30), approvedAt: clean(b.approvedAt, 30), reportedAt: clean(b.reportedAt, 30), collectedAt: mmDate(b.collectedAt),
      groups: clean(b.groups, 400), remarks: text(b.remarks, 1000),
      approvers: (Array.isArray(b.approvers) ? b.approvers : []).slice(0, 12).filter((a) => a && typeof a === 'object').map((a) => Object.assign({ name: clean(a.name, 120), designation: clean(a.designation, 120), reg: clean(a.reg, 80), role: clean(a.role, 40) }, typeof a.inReport === 'boolean' ? { inReport: a.inReport } : {}, typeof a.sign === 'boolean' ? { sign: a.sign } : {})).filter((a) => a.name),
      tests,
    };
    r.hash = sha(JSON.stringify([r.status, r.name, r.age, r.sex, r.mobile, r.tests]));
    return r;
  }
  function upsert(list, who) {
    let added = 0, updated = 0, same = 0, bad = 0;
    list.forEach((b) => {
      const r = b && typeof b === 'object' ? readReport(b) : null;
      if (!r) { bad += 1; return; }
      const cur = byMm.get(r.mmId);
      if (!cur) {
        const x = Object.assign({ id: `MM${r.mmId}`, importedAt: now(), updatedAt: now() }, r);
        D.reports.push(x); byMm.set(r.mmId, x); added += 1;
      } else if (cur.hash !== r.hash || cur.billNo !== r.billNo || (r.date && cur.date !== r.date) || (r.collectedAt && cur.collectedAt !== r.collectedAt) || JSON.stringify(cur.approvers || []) !== JSON.stringify(r.approvers) || (cur.remarks || '') !== r.remarks) {
        Object.assign(cur, r, { updatedAt: now() }); updated += 1;
      } else same += 1;
    });
    D.sync = { at: now(), by: who, added, updated, same, bad, total: D.reports.length };
    save();
    audit(who, 'mm-import', '', JSON.stringify(D.sync));
    return D.sync;
  }

  // ----------------------------------------------------------------- import
  const keyOk = (req) => !!(D.keyHash && req.get('X-Sync-Key') && crypto.timingSafeEqual(Buffer.from(sha(req.get('X-Sync-Key'))), Buffer.from(D.keyHash)));
  function cors(req, res) {
    if (MM_ORIGINS.includes(req.get('Origin'))) {
      res.set('Access-Control-Allow-Origin', req.get('Origin'));
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Content-Type, X-Sync-Key');
      res.set('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
      res.set('Access-Control-Max-Age', '600');
    }
  }
  app.options(['/api/l/mm/import', '/api/l/mm/since', '/api/l/mm/masters', '/api/l/mm/people'], (req, res) => { cors(req, res); res.status(204).end(); });
  // Which reports the sync can skip: MediMaster id → our hash (so only new or changed ones are sent).
  app.get('/api/l/mm/since', (req, res) => {
    cors(req, res); res.set('Cache-Control', 'no-store');
    if (keyOk(req)) return res.json({ ok: true, total: D.reports.length, have: D.reports.map((r) => [r.mmId, r.status]) });
    return G.admin(req, res, () => res.json({ ok: true, total: D.reports.length, have: D.reports.map((r) => [r.mmId, r.status]) }));
  });
  app.post('/api/l/mm/import', (req, res) => {
    cors(req, res); res.set('Cache-Control', 'no-store');
    const raw = req.body && Array.isArray(req.body.raw) ? req.body.raw : null;
    const list = raw ? raw.map((x) => (x && typeof x === 'object' ? shapeRaw(x.row, x.detail) : null)) : req.body && Array.isArray(req.body.reports) ? req.body.reports : null;
    const go = (who) => {
      if (!list || !list.length || list.length > 50) return res.status(400).json({ error: 'Send 1 to 50 reports at a time' });
      res.json(Object.assign({ ok: true }, upsert(list, who)));
    };
    if (keyOk(req)) return go('medimaster-sync');
    if (req.get('X-Sync-Key')) return res.status(403).json({ error: 'The sync key is wrong or was replaced. Make a new one in Lab portal → Old reports.' });
    return G.admin(req, res, () => go(whoOf(req.acct)));
  });
  // ------------------------------------------------------- lab PC extension
  const agentCfg = () => Object.assign({}, AGENT, D.agent || {}, { version: AGENT_VERSION });
  // one entry per computer running the extension: D.agents[id] (id made by the extension at install; versions before 1.5
  // send none and are kept under '<version>-legacy'). D.agentSeen stays the latest ping, as before.
  if (!D.agents || typeof D.agents !== 'object' || Array.isArray(D.agents)) D.agents = {};
  const STALE_MIN = 10;
  const verNum = (v) => String(v || '0').split('.').slice(0, 3).map((x) => Number(x) || 0).reduce((n, x) => n * 1000 + x, 0);
  const agentId = (v) => (/^[A-Za-z0-9_-]{8,64}$/.test(String(v || '')) ? String(v) : '');
  const reloadFor = (id) => `${D.agentReload || ''}:${(id && D.agents[id] && D.agents[id].reloadReq) || ''}`;
  function agentList() {
    const t = Date.now();
    return Object.keys(D.agents).map((id) => {
      const a = D.agents[id];
      const mins = a.lastSeen ? Math.round((t - Date.parse(a.lastSeen)) / 60000) : null;
      return Object.assign({ id }, a, {
        minsAgo: mins, stale: mins == null || mins > STALE_MIN, updateNeeded: verNum(a.version) < verNum(AGENT_VERSION),
        reloadPending: !!(a.reloadReq || D.agentReload) && !a.legacy && a.reloadAck !== reloadFor(id),
      });
    }).sort((x, y) => String(y.lastSeen).localeCompare(String(x.lastSeen)));
  }
  // The Lab Dashboard's warning: no up-to-date computer checked in within STALE_MIN minutes, or the newest one is signed
  // out of MediMaster / failing. '' when all is well or the extension was never set up.
  function agentWarn() {
    const list = agentList();
    if (!list.length) return '';
    const good = list.filter((a) => !a.stale && !a.updateNeeded);
    const latest = good[0] || list[0];
    if (latest.state === 'signedout' && !latest.stale) return `MediMaster is signed out on ${latest.name || 'the lab computer'}: sign in to MediMaster there.`;
    if (!good.length) {
      const fresh = list.filter((a) => !a.stale);
      if (fresh.length) return `Only an old version of the MediMaster sync (${fresh[0].version || '?'}) is running (on ${fresh[0].name || 'the lab computer'}): it may copy nothing. Replace its folder with ${AGENT_VERSION}.`;
      return `No computer has run the MediMaster sync for ${list[0].minsAgo == null ? 'a long time' : `${list[0].minsAgo} minutes`}. Is the lab computer on, with Chrome open?`;
    }
    if (latest.ok === false && latest.state !== 'paused') return `MediMaster sync on ${latest.name || 'the lab computer'}: ${latest.text || 'a problem'}`;
    return '';
  }
  L.mmAgentWarn = () => (archiveOn() ? agentWarn() : '');
  const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  app.get('/api/l/mm/agent', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!keyOk(req)) return res.status(403).json({ error: 'The sync key is wrong or was replaced. Make a new one in Lab portal → Old reports.' });
    res.json(Object.assign({ ok: true, total: D.reports.length }, agentCfg(), { reload: reloadFor(agentId(req.query.id)) }));
  });
  const iso = (v) => { const x = clean(v, 40); return x && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : ''; };
  const cnt = (v) => int(v, 0, 1e7, 0);
  app.post('/api/l/mm/agent/ping', (req, res) => {
    if (!keyOk(req)) return res.status(403).json({ error: 'The sync key is wrong or was replaced.' });
    const b = req.body || {};
    const version = clean(b.version, 20).replace(/[^\d.]/g, '');
    D.agentSeen = { at: now(), version, ok: !!b.ok, text: clean(b.text, 300), checked: int(b.checked, 0, 100000, 0) };
    const given = agentId(b.id), id = given || `${version || '0'}-legacy`;
    const cur = D.agents[id] || { firstSeen: now() };
    const mm = b.mm && typeof b.mm === 'object' ? b.mm : null;
    const lc = b.lastCopy && typeof b.lastCopy === 'object' ? b.lastCopy : null;
    const le = b.lastError && typeof b.lastError === 'object' ? b.lastError : null;
    D.agents[id] = Object.assign(cur, {
      lastSeen: now(), legacy: !given, name: clean(b.name, 60) || cur.name || (given ? '' : `Old version ${version || '?'}`),
      version, chrome: clean(b.chrome, 30), ok: !!b.ok, state: clean(b.state, 20) || (b.ok ? 'ok' : 'error'), text: clean(b.text, 300),
      checked: int(b.checked, 0, 100000, 0),
      mm: mm ? { signedIn: mm.signedIn == null ? null : !!mm.signedIn, origin: clean(mm.origin, 100) } : null,
      lastCopy: lc && iso(lc.at) ? { at: iso(lc.at), sent: cnt(lc.sent), added: cnt(lc.added), updated: cnt(lc.updated), doctors: cnt(lc.doctors), patients: cnt(lc.patients) } : cur.lastCopy || null,
      lastOk: iso(b.lastOk) || cur.lastOk || '',
      lastError: le && iso(le.at) ? { at: iso(le.at), text: clean(le.text, 300) } : cur.lastError || null,
      reloadAck: clean(b.reloadAck, 80),
    });
    // at most 30 computers: the longest unseen go first
    const ids = Object.keys(D.agents);
    if (ids.length > 30) ids.sort((x, y) => String(D.agents[x].lastSeen).localeCompare(String(D.agents[y].lastSeen))).slice(0, ids.length - 30).forEach((x) => { delete D.agents[x]; });
    save(); res.json({ ok: true, id });
  });
  app.post('/api/l/mm/agent/reload', G.admin, (req, res) => {
    const id = agentId((req.body || {}).id) || clean((req.body || {}).id, 80);
    const token = crypto.randomBytes(6).toString('hex');
    if (id) {
      if (!D.agents[id]) return res.status(404).json({ error: 'No such computer' });
      if (D.agents[id].legacy) return res.status(400).json({ error: 'This old version cannot reload itself. Replace its folder and press reload on chrome://extensions once, or restart Chrome.' });
      D.agents[id].reloadReq = token; D.agents[id].reloadAt = now();
    } else { D.agentReload = token; D.agentReloadAt = now(); }
    save(); audit(whoOf(req.acct), 'mm-agent-reload', id || 'all', token);
    res.json({ ok: true, agents: agentList() });
  });
  app.post('/api/l/mm/agent/forget', G.admin, (req, res) => {
    const id = clean((req.body || {}).id, 80);
    if (!D.agents[id]) return res.status(404).json({ error: 'No such computer' });
    delete D.agents[id]; save(); audit(whoOf(req.acct), 'mm-agent-forget', id, '');
    res.json({ ok: true, agents: agentList() });
  });
  app.post('/api/l/mm/agent', G.admin, (req, res) => {
    const b = req.body || {}, cur = D.agent || {};
    D.agent = Object.assign({}, cur, {
      on: b.on !== undefined ? !!b.on : cur.on !== undefined ? cur.on : AGENT.on,
      everyMin: int(b.everyMin, 1, 60, cur.everyMin || AGENT.everyMin),
      resendDays: int(b.resendDays, 0, 60, cur.resendDays != null ? cur.resendDays : AGENT.resendDays),
      note: b.note !== undefined ? clean(b.note, 300) : cur.note || '',
    });
    // { resendAll: true }: a new token, so every computer sends every bill once more; a string sets that token
    if (b.resendAll === true) { D.agent.resendAll = crypto.randomBytes(6).toString('hex'); D.agent.resendAllAt = now(); }
    else if (typeof b.resendAll === 'string') D.agent.resendAll = clean(b.resendAll, 40);
    // where MediMaster is read (origins[0] is opened when no MediMaster tab is open). https only, except this computer's own
    // address (127.0.0.1 / localhost) for a test MediMaster.
    if (Array.isArray(b.origins)) {
      const o = b.origins.map((x) => { try { const u = new URL(String(x)); return (u.protocol === 'https:' || /^(127\.0\.0\.1|localhost)$/.test(u.hostname)) && u.origin === String(x).replace(/\/+$/, '') ? u.origin : ''; } catch (e) { return ''; } }).filter(Boolean).slice(0, 5);
      if (!o.length) return res.status(400).json({ error: 'Give MediMaster\'s address, e.g. https://medimastererp.com' });
      D.agent.origins = o;
    }
    save(); audit(whoOf(req.acct), 'mm-agent', '', JSON.stringify(D.agent));
    res.json(Object.assign({ ok: true }, agentCfg()));
  });

  app.post('/api/l/mm/key', G.admin, (req, res) => {
    const key = `mm_${crypto.randomBytes(24).toString('base64url')}`;
    D.keyHash = sha(key); D.keyAt = now(); D.keyBy = whoOf(req.acct); save();
    audit(whoOf(req.acct), 'mm-key', '', 'new sync key');
    res.json({ ok: true, key });
  });
  app.get('/api/l/mm/status', G.lab, (req, res) => {
    const st = {}; D.reports.forEach((r) => { st[r.status || '-'] = (st[r.status || '-'] || 0) + 1; });
    const dates = D.reports.map((r) => r.date).filter(Boolean).sort();
    res.json({ total: D.reports.length, byStatus: st, first: dates[0] || '', last: dates[dates.length - 1] || '', sync: D.sync, key: D.keyHash ? { at: D.keyAt, by: D.keyBy } : null, agent: L.can(req.acct, 'lab-admin') ? { cfg: agentCfg(), seen: D.agentSeen || null, agents: agentList(), staleMin: STALE_MIN, reloadAll: D.agentReload ? { at: D.agentReloadAt } : null } : null, agentWarn: agentWarn(), canAdmin: L.can(req.acct, 'lab-admin') });
  });

  // ------------------------------------------------------------------ read
  const reader = L.guard((a) => L.clinicalReader(a), 'Only lab staff, doctors and nurses can read lab results.');
  const lite = (r) => ({ id: r.id, mmId: r.mmId, billNo: r.billNo, labNo: r.labNo, patientCode: r.patientCode, name: r.name, age: r.age, ageType: r.ageType, sex: r.sex, mobile: r.mobile, address: r.address, date: r.date, miti: r.miti, referredBy: r.referredBy, client: r.client, status: r.status, groups: r.groups, tests: readRows(r.tests).filter((x) => x.kind === 'value').length, flagged: r.tests.filter((t) => t.flag).length });
  const sorted = () => D.reports.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || Number(b.mmId) - Number(a.mmId));
  app.get('/api/l/mm/reports', reader, (req, res) => {
    const q = fold(req.query.q || ''), d = digits(req.query.q || '');
    const raw = String(req.query.q || '').trim().toLowerCase();
    const from = String(req.query.from || ''), to = String(req.query.to || '');
    let list = sorted();
    if (from) list = list.filter((r) => String(r.date).slice(0, 10) >= from);
    if (to) list = list.filter((r) => String(r.date).slice(0, 10) <= to);
    if (req.query.status) list = list.filter((r) => r.status === req.query.status);
    if (raw) {
      list = list.filter((r) => (d.length >= 6 && digits(r.mobile) === d)
        || String(r.billNo).toLowerCase().includes(raw) || String(r.patientCode).toLowerCase().includes(raw) || String(r.labNo) === raw
        || (q && fold(r.name).includes(q)) || (raw.length >= 3 && r.tests.some((t) => String(t.test).toLowerCase().includes(raw))));
    }
    const page = Math.max(0, Number(req.query.page) || 0), size = 50;
    res.json({ total: list.length, page, size, list: list.slice(page * size, page * size + size).map(lite) });
  });
  app.get('/api/l/mm/reports/:id', reader, (req, res) => {
    const r = byId(req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    const others = D.reports.filter((x) => x.id !== r.id && ((digits(r.mobile).length >= 9 && digits(x.mobile) === digits(r.mobile) && firstName(x.name) === firstName(r.name)) || (r.patientCode && x.patientCode === r.patientCode))).sort((a, b) => String(b.date).localeCompare(String(a.date))).map(lite);
    res.json(Object.assign({}, r, { others }));
  });
  const range = (t) => (t.low && t.high ? `${t.low} - ${t.high}` : t.low || t.high || '');
  // A copied report as MediMaster prints it: each MediMaster TEST GROUP (Test_Group: HAEMATOLOGY, BIOCHEMISTRY,
  // SEROLOGY …; Test_Deprt is one id for every row and is not used) under its heading "DEPARTMENT OF …" on a page of its
  // own (the print design's "Start each department on a new page", on by default), a heading per test (its name), its
  // parameters under it, sub-headings in small bold, the test's interpretation under it (our test's, unless MediMaster's
  // RemoveCmt or the test's "no interpretation"), the bill's remarks, and the lab staff in a signature block on every
  // page like our own reports (lis-report.js). A test with PageBreak starts a new page too.
  const normT = L.normT || ((x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  const gidOf = (t) => String(t.groupId || t.group || '').trim(); // copies made before groupId: group holds Test_Group
  // Our test for a MediMaster test: carried over from it (t.mm.id = Test_Id), else the same name / short name / code;
  // for old copies without Test_Id, the staged MediMaster test of that name gives the id.
  function ourTest(testId, name) {
    const tests = (L.S && L.S.tests) || [];
    let id = String(testId || '');
    const n = normT(name);
    if (!id && n) {
      const st = L.mmStagedTests ? L.mmStagedTests() : {};
      const k = Object.keys(st).find((x) => st[x] && (normT(st[x].Test_Name) === n || normT(st[x].Test_AltName) === n));
      if (k) id = k;
    }
    return (id && tests.find((t) => t.mm && String(t.mm.id) === id))
      || (n && (tests.find((t) => t.active !== false && normT(t.name) === n) || tests.find((t) => t.active !== false && (normT(t.short) === n || normT(t.code) === n))))
      || null;
  }
  const stagedOf = (testId) => { const st = L.mmStagedTests ? L.mmStagedTests() : {}; return (testId && st[testId]) || null; };
  // The heading of a test group: MediMaster's own name for it (masters ref.testGroup), a name given as text, else the
  // group / department of our test for any test of that group on this report; '' when nothing names it.
  function groupTitle(gid, tests) {
    if (gid && !/^\d+$/.test(gid)) return gid;
    let name = L.mmGroupName ? L.mmGroupName(gid) : '';
    for (const x of tests) {
      if (name) break;
      const raw = stagedOf(x.id);
      if (raw) { const g = String(raw.Test_Group || '').trim(); if (g && !/^\d+$/.test(g)) name = g; else if (L.mmGroupName) name = L.mmGroupName(g); }
      if (name) break;
      const t = ourTest(x.id, x.name);
      if (t) name = String(t.group || '').trim() || (t.dept && t.dept !== 'Other' ? String(t.dept) : '');
    }
    return name;
  }
  function pdfRows(r) {
    const rows = [], all = readRows(r.tests);
    // a test with one value row named as the test itself (CRP, H.Pylori) gets no heading of its own: its row is the test
    // (bold, like MediMaster's)
    const count = {}; all.forEach((x) => { if (x.kind === 'value') count[x.panel] = (count[x.panel] || 0) + 1; });
    // per test group: the tests in it (id, name) to name it, and its order on the report (first seen)
    const groups = new Map();
    all.forEach((x) => {
      const g = gidOf(x.t); if (!g) return;
      if (!groups.has(g)) groups.set(g, { n: groups.size, tests: [] });
      const its = groups.get(g).tests;
      if (!its.some((y) => y.name === x.panel)) its.push({ id: x.t.testId || '', name: x.panel });
      else if (x.t.testId) { const y = its.find((z) => z.name === x.panel); if (!y.id) y.id = x.t.testId; }
    });
    const titles = new Map([...groups.keys()].map((g) => [g, groupTitle(g, groups.get(g).tests)]));
    let tail = [], cur = null, curInfo = null;
    const breaks = new Set();
    // the test's interpretation (our test's interp, as lis-report.js prints it) after its rows
    const interpOf = (info) => {
      if (!info || info.removeCmt) return '';
      const t = ourTest(info.testId, info.panel);
      if (t) return t.interpOff ? '' : String(t.interp || '').trim();
      const raw = stagedOf(info.testId);
      return raw && L.mmInterpOfRaw ? String(L.mmInterpOfRaw(raw) || '').trim() : '';
    };
    const flush = () => {
      tail.forEach((c) => rows.push(c)); tail = [];
      if (curInfo) {
        const body = interpOf(curInfo);
        const said = curInfo.comments.map((c) => normT(c));
        if (body && !said.includes(normT(body))) rows.push(Object.assign({}, curInfo.base, { note: body, noteTitle: 'Interpretation' }));
      }
    };
    all.forEach((x) => {
      const t = x.t, g = gidOf(t), txt = deptName(t.dept);
      const solo = count[x.panel] === 1 && all.filter((y) => y.panel === x.panel && y.kind !== 'test').length === 1 && all.some((y) => y.panel === x.panel && y.kind === 'value' && (y.name === y.panel || !y.t.detail));
      const panel = solo ? '' : x.panel;
      const title = (g && titles.get(g)) || txt;
      const base = { dept: title ? `Department of ${title.replace(/^department\s+of\s+/i, '')}` : '', deptKey: g || txt, panel, test: x.panel };
      if (x.panel !== cur) {
        flush(); cur = x.panel;
        const mine = all.filter((y) => y.panel === x.panel);
        curInfo = { panel: x.panel, base, testId: (mine.find((y) => y.t.testId) || { t: {} }).t.testId || '', removeCmt: mine.some((y) => y.t.removeCmt), comments: [] };
        // PageBreak: this test starts on a new page (labpdf: unless it is the first thing on the page)
        if (mine.some((y) => y.t.pageBreak)) breaks.add(x.panel);
      }
      if (t.comment) curInfo.comments.push(plain(t.comment));
      if (x.kind === 'test') {
        // a test-level comment prints after the test's results
        if (t.comment) tail.push(Object.assign({}, base, { param: '', val: plain(t.comment), unit: '', ref: '' }));
        if (panel && !all.some((y) => y.kind !== 'test' && y.panel === x.panel)) rows.push(Object.assign({}, base, { param: x.name, val: '', unit: '', ref: '' }));
        return;
      }
      if (x.kind === 'sub') { if (x.name) rows.push(Object.assign({}, base, { sub: x.name })); if (t.comment) rows.push(Object.assign({}, base, { param: '', val: plain(t.comment), unit: '', ref: '' })); return; }
      rows.push(Object.assign({}, base, { param: x.name, val: t.finding, flag: t.flag, unit: t.unit, ref: range(t), bold: solo || undefined }));
      if (t.comment && t.comment !== t.finding) rows.push(Object.assign({}, base, { param: '', val: plain(t.comment), unit: '', ref: '' }));
    });
    flush();
    // only a test's first row starts its new page
    const seen = new Set();
    rows.forEach((row) => { if (breaks.has(row.test) && !seen.has(row.test)) row.newPage = true; seen.add(row.test); });
    // each test group together, in the order first seen (MediMaster prints a group on its pages, whatever the row order)
    const first = new Map(); rows.forEach((row, i) => { if (!first.has(row.deptKey)) first.set(row.deptKey, i); });
    return rows.map((row, i) => ({ row, i })).sort((p, q) => first.get(p.row.deptKey) - first.get(q.row.deptKey) || p.i - q.i).map((p) => p.row);
  }
  const ROLE_CAP = { performed: 'Performed by', verified: 'Verified by', approved: 'Approved by' };
  function capOf(role) {
    const x = String(role || '').toLowerCase();
    if (/perform/.test(x)) return ROLE_CAP.performed;
    if (/verif|check/.test(x)) return ROLE_CAP.verified;
    if (/approv|report|sign/.test(x)) return ROLE_CAP.approved;
    return '';
  }
  // Who prints: those MediMaster puts on the report (inReport). Copies made before the flags were kept (no inReport on
  // any approver) print those whose role says they performed / verified / approved it, else everyone. Each is matched to
  // our Signature setup (lis-sign.js, by name without titles) for the signature picture (only when MediMaster signs them:
  // sign, or that person's own default for old copies), caption, qualification and reg. no.
  function sigsOf(r) {
    const ap = Array.isArray(r.approvers) ? r.approvers : [];
    let list;
    if (ap.some((a) => typeof a.inReport === 'boolean')) list = ap.filter((a) => a.inReport);
    else { const byRole = ap.filter((a) => capOf(a.role)); list = byRole.length ? byRole : ap; }
    const people = ((L.M || {}).signatories || []).filter((s) => s && s.active !== false);
    // MediMaster marks every lab person IncludeInReport on every bill and picks the printed ones in its print design, so
    // our Lab staff & signatures decides: only those also "Show on reports by default" (active, onReport not off);
    // when none of them is, everyone above prints.
    const shown = list.filter((a) => people.some((s) => s.onReport !== false && nameKey(s.name) && nameKey(s.name) === nameKey(a.name)));
    if (shown.length) list = shown;
    return list.map((a) => {
      const s = people.find((x) => nameKey(x.name) && nameKey(x.name) === nameKey(a.name)) || null;
      // the picture: MediMaster signs them (IncludeSign; old copies: yes) and our "Print signature image by default" is on
      const sign = a.sign !== false && !!(s && s.signDefault !== false);
      const img = sign && s && s.signature && /^[\w.-]+$/.test(s.signature.file || '') && ctx.privateDir ? require('path').join(ctx.privateDir, s.signature.file) : null;
      const desig = a.designation || (s && s.designation) || '';
      return {
        caption: capOf(a.role) || (s && ROLE_CAP[s.role]) || '',
        name: a.name,
        lines: [[s && s.qualification, desig].filter(Boolean).join(', '), labpdf.regLabel(a.reg || (s && s.regNo))],
        img,
      };
    });
  }
  // The particulars at the top of a copied report, as on the lab's own paper. Dates in BS; the clock is Nepal time.
  const when = (v) => { const d = mmDate(v); if (!d || d < '2000') return ''; const b = BS.toBS(d.slice(0, 10)), p2 = (n) => String(n).padStart(2, '0'); return `${b ? `${b.y}-${p2(b.m)}-${p2(b.d)}` : d.slice(0, 10)}${d.length >= 16 && d.slice(11, 16) !== '00:00' ? ` ${d.slice(11, 16)}` : ''}`; };
  const MM_STATE = { pending: 'Pending', completed: 'Final', dispatched: 'Final', cancelled: 'Cancelled' };
  function detailsOf(r, dkey) {
    const tests = dkey ? r.tests.filter((t) => (gidOf(t) || deptName(t.dept)) === dkey) : r.tests;
    const spec = [...new Set(tests.filter((t) => t.test).map((t) => { const raw = stagedOf(t.testId), own = ourTest(t.testId, t.test); return String((raw && raw.Specimen) || (own && own.specimen) || '').trim(); }).filter(Boolean))].join(', ');
    return {
      left: [['Name', r.name || '—'], ['Age / Sex', `${r.age || '—'}${r.ageType ? ` ${r.ageType}` : ''}${r.sex ? ` / ${r.sex}` : ''}`], ['Address', r.address], ['Referred by', L.refLine ? L.refLine({ name: r.referredBy }) : r.referredBy], ['Specimen', spec]],
      right: [['Lab no.', r.labNo], ['Report no.', r.billNo], ['Registration date', when(r.date)], ['Collection date', when(r.collectedAt)], ['Reported date', when(r.reportedAt) || when(r.approvedAt) || when(r.verifiedAt)], ['Report status', MM_STATE[r.status] || '']],
    };
  }
  function pdf(res, r, design) {
    res.type('application/pdf'); res.set('Cache-Control', 'private, no-store');
    res.set('Content-Disposition', `inline; filename="${`${r.name || 'report'}_${r.billNo || r.mmId}`.replace(/[^\w.-]+/g, '_')}.pdf"`);
    const deptPage = L.deptPageOf ? L.deptPageOf(design || null) : false;
    labpdf.write(res, {
      title: `${r.billNo}${r.labNo ? ` · Lab no. ${r.labNo}` : ''}`, name: r.name, age: `${r.age}${r.ageType ? ` ${r.ageType}` : ''}`, sex: r.sex,
      details: (row) => detailsOf(r, deptPage && row ? row.deptKey : ''), rows: pdfRows(r), design: design || null,
      // the print design's space between tests / departments (a view: the "With letterhead" design's)
      gaps: L.gapsOf ? L.gapsOf(design || null) : null,
      // "Start each department on a new page": each MediMaster test group (row.deptKey) on its own pages
      deptPage,
      note: plain(r.remarks), noteLabel: 'Remarks', sigs: sigsOf(r),
    }, ctx.content());
  }
  app.get('/api/l/mm/reports/:id/pdf', reader, (req, res) => {
    const r = byId(req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    // a print (?print=1 / ?design=, the old-reports screen) uses the lab's print design; a view (the patient record,
    // doctors) has the letterhead — labpdf.write prints the letterhead when it gets no pad design
    const ro = L.reportOpts ? L.reportOpts(req) : { intent: 'view', design: null };
    audit(whoOf(req.acct), 'mm-pdf', r.id, `${r.billNo} ${ro.intent}${ro.design ? ` design: ${ro.design.name}` : ''}`);
    pdf(res, r, ro.design);
  });

  // --------------------------------------------------- the clinic site feed
  // Server-to-server only (no CORS): the doctor's clinic site asks with its secret for one patient's reports.
  // Each report's results: one entry per printed row that has a finding (MediMaster's IsHeader does not matter), in order:
  //   { test:   what the row is, the label to show — the parameter ("Haemoglobin(HB)"), or the test itself ("CRP")
  //     name:   the same (kept for sites that read name)
  //     panel:  the test it belongs to ("CBC"; for a single-value test, its own name)
  //     detail: MediMaster's parameter name as given ('' on a single-value test)
  //     value, flag, unit, range, dept }
  // so a site showing `${test}: ${value}` shows "Haemoglobin(HB): 10.1", and test is never empty.
  const feedResults = (r) => readRows(r.tests).filter((x) => x.kind === 'value').map((x) => ({ test: x.name, name: x.name, panel: x.panel, detail: x.t.detail, value: x.t.finding, flag: x.t.flag, unit: x.t.unit, range: range(x.t), dept: deptName(x.t.dept) || x.t.dept }));
  app.get('/api/l/mm/feed', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const key = process.env.LAB_FEED_KEY || '';
    const got = req.get('X-Feed-Key') || '';
    if (!key || key.length < 16 || got.length !== key.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key))) return res.status(403).json({ error: 'Not allowed' });
    const d = digits(req.query.phone), n = firstName(req.query.name), code = clean(req.query.code, 40);
    // ?q=<name>: every word typed is found anywhere in the patient's name ("maya syang" finds "Seti Maya Syangtang");
    // if nothing matches, the first name plus any other word sharing its first 4 letters (spelling differences)
    const words = fold(req.query.q || '').split(' ').filter((w) => w.length >= 2);
    const byName = words.join('').length >= 3;
    if (d.length < 9 && !code && !byName) return res.status(400).json({ error: 'Give the phone number (and name), the patient\'s name or the MediMaster patient id' });
    let list = sorted().filter((r) => (code && r.patientCode === code) || (d.length >= 9 && digits(r.mobile) === d && (!n || firstName(r.name) === n)));
    if (byName && d.length < 9 && !code) {
      const nameWords = (r) => fold(r.name).split(' ');
      list = sorted().filter((r) => { const nw = nameWords(r); return words.every((w) => nw.some((x) => x.includes(w))); });
      if (!list.length && words.length > 1) list = sorted().filter((r) => { const nw = nameWords(r); return nw[0] === words[0] && words.slice(1).some((w) => w.length >= 4 && nw.slice(1).some((x) => x.slice(0, 4) === w.slice(0, 4))); });
    }
    list = list.slice(0, 40);
    audit('clinic-site', 'mm-feed', '', `${list.length} reports`);
    res.json({ total: list.length, reports: list.map((r) => Object.assign(lite(r), { results: feedResults(r) })) });
  });

  // ------------------------------------------------- the hospital record
  // Reports whose phone number and first name match the hospital patient (or a MediMaster patient id saved on them).
  L.mmForPatient = (p) => {
    if (!p) return [];
    const d = digits(p.phone), n = firstName(p.name);
    if (d.length < 9 || !n) return [];
    return sorted().filter((r) => digits(r.mobile) === d && firstName(r.name) === n).map((r) => Object.assign(lite(r), { pdf: `/api/l/mm/reports/${r.id}/pdf`, results: readRows(r.tests).filter((x) => x.kind === 'value').slice(0, 80).map((x) => ({ code: x.name, panel: x.panel, v: x.t.finding, flag: x.t.flag })) }));
  };
  L.mmById = byId;
  L.mmPdf = pdf;
  // the main lab screens (Investigation list, Lab Dashboard: lis-inv.js) show the copied bills too, while labArchive is on
  const archiveOn = () => (ctx.feature ? ctx.feature('labArchive') : true);
  L.mmReports = () => (archiveOn() ? D.reports : []);
  L.mmSync = () => (archiveOn() ? D.sync || {} : null);
  // every copied report, whatever the archive switch: Signature setup imports the people who signed them (lis-sign.js)
  L.mmAllReports = () => D.reports;

  // MediMaster's test setup (masters), staged and carried over into our test list (feature labMasterImport)
  require('./lis-mm-masters').mount(app, L, { keyOk, cors });
  // MediMaster's patients and doctors, copied for the switch-over and the dashboard check (lis-mm-people.js)
  require('./lis-mm-people').mount(app, L, { keyOk, cors, mmDate, reports: () => D.reports });
}

module.exports = { mount, digits, fold, firstName, mmDate, readRows, shapeRaw };
