// Emergency register: every patient who comes to Emergency gets an ER visit (ER-8384-0001 per Nepali fiscal year) —
// arrival time and mode, chief complaint, triage (Red / Yellow / Green / Black), vitals at triage with the NEWS2 score
// (same code as the ward), medico-legal case details, treatment notes (append-only, corrections strike the old note)
// and the outcome. An unknown patient is quick-registered (name may be "Unknown male ~40") as a provisional register
// entry the counter completes later. "Admitted" opens the admit flow; the admission closes the ER visit.
// Who: ward staff (Director/owner, nursing, doctors) do everything; counter and management staff may quick-register and
// bill, and see identity, arrival, triage colour and outcome only. Store: erVisits, erseq. Log: er-audit.log.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const ipdLib = require('./ipd');

const visits = store.read('erVisits', []);
const erseq = store.read('erseq', { fy: {} });
const MODES = ['Walk-in', 'Ambulance', 'Brought by family', 'Police', 'Referred', 'Other'];
// The usual meanings: Red = immediate (life-threatening), Yellow = urgent (serious but stable), Green = can wait
// (minor), Black = dead or not expected to survive.
const TRIAGE = { Red: 'Immediate – life-threatening', Yellow: 'Urgent – serious but stable', Green: 'Non-urgent – minor', Black: 'Dead / expectant' };
const ORDER = { Red: 0, '': 1, Yellow: 2, Green: 3, Black: 4 };
const OUTCOMES = { discharged: 'Discharged home', admitted: 'Admitted', referred: 'Referred', lama: 'Left against medical advice (LAMA)', died: 'Died in Emergency', 'brought-dead': 'Brought dead' };
const AUDIT = path.join(store.DATA_DIR, 'er-audit.log');
const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
// Clinical free text keeps < and > (“Hb < 7”, “SpO2 > 94%”) as lis.js text() does; every screen, PDF and page escapes it
// when shown (audited Phase 7; tests /tmp/p7/xss.js). Names and one-line fields still use line(), which drops them.
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
const line = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const nepalDay = (iso) => new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10);
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => { /* never block Emergency */ }); }
const wardStaff = ipdLib.wardStaff, deskSide = ipdLib.deskSide;
function erAccess(a) { return wardStaff(a) || deskSide(a); }
function cashierDesk(a) { return acc.seesAll(a) || acc.activeStaff(a, 'counter') || acc.activeStaff(a, 'management'); }

function mount(app, ctx) {
  const save = () => store.write('erVisits', visits);
  const byId = (id) => visits.find((v) => v.id === id);
  function guard(test, msg) { return (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg }))); }; }
  const any = guard(erAccess, 'Only Emergency, counter and management staff can do this.');
  const ward = guard(wardStaff, 'Only doctors and nurses can do this.');
  function erNumber(fy) {
    const used = visits.filter((v) => v.fy === fy).reduce((m, v) => Math.max(m, Number(String(v.erNo).split('-')[2]) || 0), 0);
    const n = Math.max(Number(erseq.fy[fy]) || 0, used) + 1;
    erseq.fy[fy] = n; store.write('erseq', erseq);
    return `ER-${fy}-${String(n).padStart(4, '0')}`;
  }
  const waitMin = (v) => Math.max(0, Math.round(((v.outcome ? Date.parse(v.outcome.at) : Date.now()) - Date.parse(v.arrivedAt)) / 60e3));
  // counter / management: identity, arrival, triage colour, MLC yes/no, outcome type, bills. No complaint, notes, vitals.
  function deskView(v) {
    const p = ctx.counter ? ctx.counter.patient(v.hpatientId) : null;
    return { id: v.id, erNo: v.erNo, arrivedAt: v.arrivedAt, hpatientId: v.hpatientId, hn: v.hn, name: p ? p.name : v.name, age: v.age, sex: v.sex, provisional: !!(p && p.provisional), mode: v.mode,
      triage: v.triage ? v.triage.cat : '', mlc: !!(v.mlc && v.mlc.yes), status: v.status, outcome: v.outcome ? { type: v.outcome.type, at: v.outcome.at, admissionId: v.outcome.admissionId || '', ipNo: v.outcome.ipNo || '' } : null,
      waitMin: waitMin(v), billIds: v.billIds || [] };
  }
  function fullView(v) {
    const last = (v.vitals || []).filter((x) => !x.struck).pop();
    return Object.assign(deskView(v), { complaint: v.complaint || '', triageInfo: v.triage || null, vitals: v.vitals || [], notes: v.notes || [], mlcInfo: v.mlc || null,
      outcomeInfo: v.outcome || null, news: last && last.news ? { score: last.news.score, band: last.news.band, complete: last.news.complete } : null, by: v.by });
  }
  const view = (a) => (wardStaff(a) ? fullView : deskView);
  function sorted(list) { return list.slice().sort((x, y) => (ORDER[x.triage ? x.triage.cat : ''] - ORDER[y.triage ? y.triage.cat : '']) || Date.parse(x.arrivedAt) - Date.parse(y.arrivedAt)); }
  const openVisit = (req, res) => { const v = byId(req.params.id); if (!v) res.status(404).json({ error: 'Not found' }); return v || null; };
  const isOpen = (v, res) => { if (v.status !== 'open') { res.status(409).json({ error: 'This Emergency visit is closed' }); return false; } return true; };

  app.get('/api/e/board', any, (req, res) => {
    const t = ctx.today(), list = visits.filter((v) => v.status === 'open' || nepalDay(v.arrivedAt) === t || (v.outcome && nepalDay(v.outcome.at) === t));
    const open = sorted(list.filter((v) => v.status === 'open')), closed = list.filter((v) => v.status !== 'open').reverse();
    res.json({ open: open.map(view(req.acct)), closed: closed.map(view(req.acct)), ward: wardStaff(req.acct), cashier: cashierDesk(req.acct), modes: MODES, triage: TRIAGE, outcomes: OUTCOMES, today: t });
  });
  app.get('/api/e/patients', any, (req, res) => res.json(ctx.counter && String(req.query.q || '').trim().length >= 2 ? ctx.counter.lookup(req.query.q) : []));
  app.post('/api/e/visits', any, (req, res) => {
    const a = req.acct, b = req.body || {};
    let p = null;
    if (b.hpatientId) { p = ctx.counter && ctx.counter.patient(String(b.hpatientId)); if (!p) return res.status(400).json({ error: 'Patient not found in the hospital register' }); }
    else if (b.quick) { const r = ctx.counter.quickRegister(b.quick, a); if (r.error) return res.status(400).json({ error: r.error }); p = ctx.counter.patient(r.patient.id); }
    else return res.status(400).json({ error: 'Find the patient, or quick-register (name or “Unknown male ~40”, sex, approximate age)' });
    const dup = visits.find((v) => v.hpatientId === p.id && v.status === 'open');
    if (dup) return res.status(409).json({ error: `${p.name} already has an open Emergency visit (${dup.erNo})`, id: dup.id });
    const fy = ctx.billing ? ctx.billing.fiscalYear(ctx.today()).code : '0000';
    const v = { id: rid('ER'), erNo: erNumber(fy), fy, arrivedAt: now(), hpatientId: p.id, hn: p.hn, name: p.name, age: p.age ? `${p.age} ${p.ageUnit || 'Y'}` : '', sex: p.sex,
      mode: MODES.includes(b.mode) ? b.mode : 'Walk-in', complaint: clean(b.complaint, 500), triage: null, vitals: [], notes: [], mlc: null, outcome: null, status: 'open', billIds: [], by: acc.displayName(a), byId: a.id };
    if (b.triage && TRIAGE[b.triage] && wardStaff(a)) v.triage = { cat: b.triage, at: now(), by: acc.displayName(a) };
    visits.push(v); save();
    audit(a.email, 'er-arrive', `${v.erNo} ${p.hn}${p.provisional ? ' provisional' : ''}`);
    res.json({ ok: true, visit: view(a)(v) });
  });
  app.get('/api/e/visits/:id', any, (req, res) => { const v = openVisit(req, res); if (v) res.json({ visit: view(req.acct)(v), ward: wardStaff(req.acct), cashier: cashierDesk(req.acct) }); });
  app.post('/api/e/visits/:id/triage', ward, (req, res) => {
    const v = openVisit(req, res); if (!v || !isOpen(v, res)) return;
    const cat = String((req.body || {}).cat || '');
    if (!TRIAGE[cat]) return res.status(400).json({ error: 'Choose Red, Yellow, Green or Black' });
    v.triageHistory = (v.triageHistory || []).concat(v.triage ? [v.triage] : []);
    v.triage = { cat, at: now(), by: acc.displayName(req.acct) }; save();
    audit(req.acct.email, 'er-triage', `${v.erNo} ${cat}`);
    res.json({ ok: true, visit: fullView(v) });
  });
  app.post('/api/e/visits/:id/vitals', ward, (req, res) => {
    const v = openVisit(req, res); if (!v || !isOpen(v, res)) return;
    const r = ctx.ipd.readVitals(req.body || {});
    if (r.error) return res.status(400).json({ error: r.error });
    v.vitals.push(Object.assign({ id: rid('VT'), at: now() }, r.v, ctx.ipd.scored(r.v), { by: acc.displayName(req.acct), byId: req.acct.id })); save();
    audit(req.acct.email, 'er-vitals', v.erNo);
    res.json({ ok: true, visit: fullView(v) });
  });
  app.post('/api/e/visits/:id/notes', ward, (req, res) => {
    const v = openVisit(req, res); if (!v) return;
    const b = req.body || {}, text = clean(b.text, 4000);
    if (text.length < 2) return res.status(400).json({ error: 'The note is empty' });
    const n = { id: rid('EN'), at: now(), text, by: acc.displayName(req.acct), byId: req.acct.id, role: acc.activeStaff(req.acct, 'doctor') ? 'Doctor' : acc.activeStaff(req.acct, 'nursing') ? 'Nurse' : 'Director' };
    if (b.corrects) {
      const old = v.notes.find((x) => x.id === b.corrects), reason = line(b.reason, 300);
      if (!old || old.struck) return res.status(400).json({ error: 'The note to correct was not found' });
      if (old.byId !== req.acct.id && !acc.seesAll(req.acct)) return res.status(403).json({ error: 'Only the person who wrote it (or the Director) can correct this note' });
      if (reason.length < 3) return res.status(400).json({ error: 'Give the reason for the correction' });
      old.struck = { at: now(), by: acc.displayName(req.acct), reason, replacedBy: n.id };
    }
    v.notes.push(n); save();
    audit(req.acct.email, b.corrects ? 'er-note-correct' : 'er-note', v.erNo);
    res.json({ ok: true, visit: fullView(v) });
  });
  app.post('/api/e/visits/:id/mlc', ward, (req, res) => {
    const v = openVisit(req, res); if (!v) return;
    const b = req.body || {}, yes = b.yes === true || b.yes === 'yes';
    v.mlc = { yes, police: yes && (b.police === true || b.police === 'yes'), details: yes ? clean(b.details, 2000) : '', at: now(), by: acc.displayName(req.acct) }; save();
    audit(req.acct.email, 'er-mlc', `${v.erNo} ${yes ? 'MLC' : 'not MLC'}`);
    res.json({ ok: true, visit: fullView(v) });
  });
  app.post('/api/e/visits/:id/outcome', ward, (req, res) => {
    const v = openVisit(req, res); if (!v || !isOpen(v, res)) return;
    const b = req.body || {}, type = String(b.type || '');
    if (!OUTCOMES[type]) return res.status(400).json({ error: 'Choose the outcome' });
    if (type === 'admitted') return res.status(400).json({ error: 'Use “Admit” — the admission closes the Emergency visit', admit: true });
    const detail = clean(b.detail, 500);
    if (type === 'referred' && detail.length < 2) return res.status(400).json({ error: 'Write where the patient is referred to' });
    v.outcome = { type, at: now(), by: acc.displayName(req.acct), detail }; v.status = 'closed'; save();
    audit(req.acct.email, 'er-outcome', `${v.erNo} ${type}`);
    res.json({ ok: true, visit: fullView(v) });
  });
  // ER charges: a normal bill (price list items) made by the cashier, tied to the visit.
  app.post('/api/e/visits/:id/bill', any, (req, res) => {
    const v = openVisit(req, res); if (!v) return;
    if (!cashierDesk(req.acct) || !ctx.billing) return res.status(403).json({ error: 'Bills are made by the cashier (counter or management)' });
    const b = req.body || {};
    const r = ctx.billing.createBill({ hpatientId: v.hpatientId, items: b.items, payments: b.payments, discount: b.discount, discountPct: b.discountPct, discountReason: b.discountReason, note: `Emergency ${v.erNo}` }, req.acct, {});
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    v.billIds = (v.billIds || []).concat(r.bill.id); save();
    audit(req.acct.email, 'er-bill', `${v.erNo} ${r.bill.no} ${r.bill.total}`);
    res.json({ ok: true, bill: r.bill });
  });

  const erApi = {
    canAdmit(id, hpatientId) { const v = byId(id); return !!(v && v.status === 'open' && v.hpatientId === hpatientId); },
    admitted(id, ad, a) {
      const v = byId(id); if (!v) return;
      v.outcome = { type: 'admitted', at: now(), by: acc.displayName(a), detail: '', admissionId: ad.id, ipNo: ad.ipNo }; v.status = 'closed'; save();
      audit(a.email, 'er-outcome', `${v.erNo} admitted ${ad.ipNo}`);
    },
    forPatient(hpatientId, a, isOwner) {
      return visits.filter((v) => v.hpatientId === hpatientId).slice().reverse().map((v) => {
        if (isOwner) return { id: v.id, erNo: v.erNo, arrivedAt: v.arrivedAt, outcome: v.outcome ? { type: v.outcome.type, at: v.outcome.at } : null, status: v.status };
        if (wardStaff(a)) return fullView(v);
        if (deskSide(a)) return deskView(v);
        return null;
      }).filter(Boolean);
    },
    overview(a) {
      if (!erAccess(a)) return {};
      const open = visits.filter((v) => v.status === 'open');
      return { erOpen: open.length, erRed: open.filter((v) => v.triage && v.triage.cat === 'Red').length, erUntriaged: wardStaff(a) ? open.filter((v) => !v.triage).length : undefined };
    },
  };
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push(erApi.overview);
  return erApi;
}

module.exports = { mount, TRIAGE, OUTCOMES };
