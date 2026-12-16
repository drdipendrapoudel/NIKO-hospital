// In-patients (IPD): beds, admissions (IP-8384-0001 per Nepali fiscal year), the clinical record (doctor's progress
// notes, nursing notes, vitals with the NEWS2 early warning score, doctor's orders, the medication administration
// record), charges during the stay, deposits and the final bill (through lib/billing.js) and the discharge summary
// (draft → final → amend, like USG / Echo reports; PDF on the letterhead in four variants by the type of discharge).
// Stores: beds, admissions, ipseq, ipNotes, ipVitals, ipOrders, ipMar, ipCharges. Clinical entries are append-only:
// a correction is a new entry that strikes the old one with a reason; nothing is deleted. Log: ipd-audit.log.
// Who: ward staff (Director/owner, active nursing staff, active doctors) see and write the clinical record — notes,
// orders and the discharge summary by doctors (nursing notes by nurses), vitals and the medication record by both.
// Counter and management staff admit, transfer, see the bed board and do the money side; they get identity, bed and
// money, never clinical text. Pharmacy staff get the active medicine orders only. Patients get their final summary.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const labpdf = require('./labpdf');
const BS = require('../public/assets/bs.js');
const CL = require('../public/assets/clinical.js');
const RC = require('../public/assets/receipt.js');

const beds = store.read('beds', []);
const admissions = store.read('admissions', []);
const ipseq = store.read('ipseq', { fy: {} });
const notes = store.read('ipNotes', []);
const vitals = store.read('ipVitals', []);
const orders = store.read('ipOrders', []);
const mar = store.read('ipMar', []);
const charges = store.read('ipCharges', []);

const WARDS = ['General ward', 'HDU', 'Cabin', 'Emergency obs'];
const SOURCES = ['OPD', 'Emergency', 'Referral', 'Direct'];
const ORDER_TYPES = ['medicine', 'iv', 'investigation', 'diet', 'nursing'];
const ROUTES = ['PO', 'IV', 'IM', 'SC', 'SL', 'PR', 'Topical', 'Inhaled', 'Nebulised', 'Other'];
// type of discharge → admission status
const DISCHARGE = { Discharged: 'discharged', LAMA: 'lama', Referred: 'referred', Absconded: 'absconded', Death: 'died' };
const SUMMARY_FIELDS = { finalDx: 1000, course: 6000, procedures: 2000, investigations: 4000, condition: 1000, medicines: 3000, advice: 3000,
  referredTo: 200, referralReason: 1500, transferCondition: 1000, lamaRisks: 1500, deathCause: 600, deathAntecedent: 600, deathAt: 30 };
const AUDIT = path.join(store.DATA_DIR, 'ipd-audit.log');

const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
// Clinical free text keeps < and > (“Hb < 7”, “SpO2 > 94%”) as lis.js text() does; every screen, PDF and page escapes it
// when shown (audited Phase 7; tests /tmp/p7/xss.js). Names and one-line fields still use line(), which drops them.
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
const line = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const nepalDayOf = (iso) => (iso ? new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10) : '');
const P = (x) => Math.round((Number(x) || 0) * 100 + 1e-7);
const R = (p) => Math.round(p) / 100;
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

function wardStaff(a) { return acc.seesAll(a) || acc.activeStaff(a, 'nursing') || acc.activeStaff(a, 'doctor'); }
function deskSide(a) { return acc.seesAll(a) || acc.activeStaff(a, 'counter') || acc.activeStaff(a, 'management'); }
function bedDesk(a) { return wardStaff(a) || deskSide(a); }
function doctorish(a) { return acc.seesAll(a) || acc.activeStaff(a, 'doctor'); }
function nurse(a) { return acc.seesAll(a) || acc.activeStaff(a, 'nursing'); }
function manager(a) { return acc.seesAll(a) || acc.activeStaff(a, 'management'); }
function cashierDesk(a) { return acc.seesAll(a) || acc.activeStaff(a, 'counter') || acc.activeStaff(a, 'management'); }
function roleOf(a) {
  if (acc.isDirector(a)) return 'Director';
  if (acc.isOwner(a)) return 'Owner';
  return ({ doctor: 'Doctor', nursing: 'Nurse', counter: 'Counter', management: 'Management' })[a && a.staffRole] || 'Staff';
}
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => { /* never block the ward */ }); }
// "2026-12-16T14:30" typed in a form is Nepal time; an ISO time with Z / offset is taken as it is.
function when(s, fallback) {
  const x = String(s || '').trim();
  if (!x) return fallback === undefined ? now() : fallback;
  if (/(Z|[+-]\d\d:\d\d)$/.test(x) && !Number.isNaN(Date.parse(x))) return new Date(Date.parse(x)).toISOString();
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(x);
  if (m) return new Date(CL.npAt(m[1], m[2])).toISOString();
  return null;
}

function mount(app, ctx) {
  const C = () => ctx.content();
  const save = { beds: () => store.write('beds', beds), adm: () => store.write('admissions', admissions), notes: () => store.write('ipNotes', notes), vitals: () => store.write('ipVitals', vitals),
    orders: () => store.write('ipOrders', orders), mar: () => store.write('ipMar', mar), charges: () => store.write('ipCharges', charges) };
  const STORES = { notes, vitals, orders, mar };
  const bedById = (id) => beds.find((b) => b.id === id);
  const admById = (id) => admissions.find((x) => x.id === id);
  const occupant = (bedId) => admissions.find((x) => x.status === 'admitted' && x.bedId === bedId);
  const doctorName = (id) => { const d = id ? ctx.doctors().find((x) => x.id === id) : null; return d ? d.name.en : ''; };
  const priceOf = (id) => (id && ctx.billing ? (ctx.billing.prices ? ctx.billing.prices().find((x) => x.id === id) : null) : null);
  function bedRate(b) {
    if (!b) return null;
    if (b.priceId) { const pr = priceOf(b.priceId); if (pr && pr.price != null) return pr.price; }
    return b.ratePerDay == null || b.ratePerDay === '' ? null : Number(b.ratePerDay);
  }

  function guard(test, msg) {
    return (req, res, next) => {
      res.set('Cache-Control', 'private, no-store');
      acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg })));
    };
  }
  const desk = guard(bedDesk, 'Only ward, counter and management staff can do this.');
  const ward = guard(wardStaff, 'Only doctors and nurses on the ward can do this.');
  const mgr = guard(manager, 'Only the Director, owner or management can change the beds.');

  // ------------------------------------------------------------ beds
  function readBed(b, cur) {
    const o = {};
    if (!cur || b.ward !== undefined) { o.ward = line(b.ward, 40); if (o.ward.length < 2) return { error: 'Choose or type the ward' }; }
    if (!cur || b.name !== undefined) {
      o.name = line(b.name, 20).toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9 ._-]*$/.test(o.name)) return { error: 'The bed name may have letters, numbers, - . _ (e.g. G-1)' };
      if (beds.some((x) => x.name === o.name && (!cur || x.id !== cur.id))) return { error: `Bed ${o.name} already exists` };
    }
    if (!cur || b.ratePerDay !== undefined) {
      const s = String(b.ratePerDay ?? '').trim();
      if (s === '') o.ratePerDay = null; else { const n = Number(s); if (!(n >= 0 && n < 1e6)) return { error: 'Check the rate per day' }; o.ratePerDay = R(P(n)); }
    }
    if (b.priceId !== undefined) {
      if (!b.priceId) o.priceId = '';
      else { const pr = priceOf(String(b.priceId)); if (!pr || pr.category !== 'Bed') return { error: 'Choose a price list row of category Bed' }; o.priceId = pr.id; }
    }
    if (b.active !== undefined) o.active = b.active !== false && b.active !== 'false';
    return { o };
  }
  function bedView(b) { return Object.assign({}, b, { rate: bedRate(b) }); }
  app.get('/api/i/beds', desk, (req, res) => res.json({ wards: WARDS, beds: beds.map(bedView) }));
  app.post('/api/i/beds', mgr, (req, res) => {
    const r = readBed(req.body || {}, null);
    if (r.error) return res.status(400).json({ error: r.error });
    const b = Object.assign({ id: rid('BD'), priceId: '', active: true }, r.o, { createdAt: now(), by: acc.displayName(req.acct) });
    beds.push(b); save.beds();
    audit(req.acct.email, 'bed-add', `${b.name} ${b.ward} ${b.ratePerDay ?? ''}`);
    res.json({ ok: true, bed: bedView(b) });
  });
  app.patch('/api/i/beds/:id', mgr, (req, res) => {
    const b = bedById(req.params.id);
    if (!b) return res.status(404).json({ error: 'Bed not found' });
    const r = readBed(req.body || {}, b);
    if (r.error) return res.status(400).json({ error: r.error });
    if (r.o.active === false && occupant(b.id)) return res.status(409).json({ error: `Bed ${b.name} has a patient. Transfer or discharge first.` });
    Object.assign(b, r.o, { updatedAt: now(), updatedBy: acc.displayName(req.acct) }); save.beds();
    audit(req.acct.email, 'bed-edit', `${b.name} ${b.ward} ${b.ratePerDay ?? ''} ${b.active ? '' : 'inactive'}`);
    res.json({ ok: true, bed: bedView(b) });
  });
  // One click when there are no beds yet: General ward G-1…G-10, HDU H-1…H-3, Cabin C-1…C-4 (rates left blank).
  app.post('/api/i/beds/starter', mgr, (req, res) => {
    if (beds.length) return res.status(409).json({ error: 'Beds already exist' });
    [['General ward', 'G', 10], ['HDU', 'H', 3], ['Cabin', 'C', 4]].forEach(([ward, p, n]) => {
      for (let i = 1; i <= n; i++) beds.push({ id: rid('BD'), ward, name: `${p}-${i}`, ratePerDay: null, priceId: '', active: true, createdAt: now(), by: acc.displayName(req.acct) });
    });
    save.beds();
    audit(req.acct.email, 'bed-starter', String(beds.length));
    res.json({ ok: true, beds: beds.map(bedView) });
  });

  // ------------------------------------------------------- admissions
  function ipNumber(fyCode) {
    const used = admissions.filter((x) => x.fy === fyCode).reduce((m, x) => Math.max(m, Number(String(x.ipNo).split('-')[2]) || 0), 0);
    const n = Math.max(Number(ipseq.fy[fyCode]) || 0, used) + 1;
    ipseq.fy[fyCode] = n; store.write('ipseq', ipseq);
    return `IP-${fyCode}-${String(n).padStart(4, '0')}`;
  }
  function seg(h) { return { bedId: h.bedId, bedName: h.bedName, ward: h.ward, rate: h.rate, from: h.from, to: h.to || null }; }
  function daysSoFar(ad) { return CL.bedDays(ad.bedHistory.map(seg), ad.dischargedAt || now()).total; }
  function latestVitals(adId) { for (let i = vitals.length - 1; i >= 0; i--) if (vitals[i].admissionId === adId && !vitals[i].struck) return vitals[i]; return null; }
  function patientOf(ad) { return ctx.counter ? ctx.counter.patient(ad.hpatientId) : null; }
  // what counter / management (and anyone at the desk) may see: identity, bed, consultant, dates, guardian, allergies
  // (printed on the wristband), status. No diagnosis, notes, vitals, orders or summary text.
  function deskView(ad) {
    const b = bedById(ad.bedId) || {};
    return { id: ad.id, ipNo: ad.ipNo, hpatientId: ad.hpatientId, hn: ad.hn, name: ad.name, age: ad.age, sex: ad.sex, admittedAt: ad.admittedAt, admittedBy: ad.admittedBy, source: ad.source,
      doctorId: ad.doctorId, doctorName: doctorName(ad.doctorId), dept: ad.dept || '', bedId: ad.bedId, bedName: b.name || '', ward: b.ward || '', guardian: ad.guardian || {}, allergies: ad.allergies || '',
      status: ad.status, dischargedAt: ad.dischargedAt || '', days: daysSoFar(ad), summaryStatus: ad.summary ? ad.summary.status : '', erVisitId: ad.erVisitId || '',
      bedHistory: ad.bedHistory.map((h) => ({ bedName: h.bedName, ward: h.ward, from: h.from, to: h.to || '' })) };
  }
  function wardView(ad) {
    const v = latestVitals(ad.id);
    return Object.assign(deskView(ad), { provisionalDx: ad.provisionalDx || '', reason: ad.reason || '', news: v && v.news ? { score: v.news.score, band: v.news.band, complete: v.news.complete, at: v.at } : null });
  }
  function readAdmission(b, cur, a) {
    const o = {};
    if (!cur || b.source !== undefined) o.source = SOURCES.includes(b.source) ? b.source : 'Direct';
    if (!cur || b.doctorId !== undefined) {
      if (b.doctorId && !ctx.doctors().some((d) => d.id === b.doctorId)) return { error: 'Choose the consultant from the doctor list' };
      o.doctorId = b.doctorId ? String(b.doctorId) : '';
      const d = o.doctorId ? ctx.doctors().find((x) => x.id === o.doctorId) : null; if (d) o.dept = d.dept || '';
    }
    if (!cur || b.guardian !== undefined) { const g = isObj(b.guardian) ? b.guardian : {}; o.guardian = { name: line(g.name, 80), relation: line(g.relation, 40), phone: line(g.phone, 20) }; }
    if (!cur || b.allergies !== undefined) o.allergies = line(b.allergies, 300);
    // clinical fields: typed at admission by anyone admitting, changed later only by ward staff
    if (!cur || (b.provisionalDx !== undefined && wardStaff(a))) o.provisionalDx = clean(b.provisionalDx, 500);
    if (!cur || (b.reason !== undefined && wardStaff(a))) o.reason = clean(b.reason, 1000);
    return { o };
  }
  app.get('/api/i/board', desk, (req, res) => {
    const w = wardStaff(req.acct), list = beds.filter((b) => b.active !== false || occupant(b.id));
    const wards = [...new Set(WARDS.concat(list.map((b) => b.ward)))].map((name) => ({ name, beds: list.filter((b) => b.ward === name).map((b) => {
      const ad = occupant(b.id), v = ad && w ? latestVitals(ad.id) : null;
      return { id: b.id, name: b.name, ward: b.ward, rate: bedRate(b), active: b.active !== false,
        occupant: ad ? { admissionId: ad.id, ipNo: ad.ipNo, name: ad.name, hn: ad.hn, age: ad.age, sex: ad.sex, days: daysSoFar(ad), doctorName: doctorName(ad.doctorId), allergies: !!ad.allergies,
          news: v && v.news ? { score: v.news.score, band: v.news.band, complete: v.news.complete } : null } : null };
    }) })).filter((x) => x.beds.length);
    const active = beds.filter((b) => b.active !== false);
    res.json({ wards, total: active.length, occupied: active.filter((b) => occupant(b.id)).length, ward: w, manager: manager(req.acct), cashier: cashierDesk(req.acct), noBeds: !beds.length, today: ctx.today() });
  });
  app.get('/api/i/admissions', desk, (req, res) => {
    const st = String(req.query.status || 'admitted'), q = String(req.query.q || '').toLowerCase().trim();
    let list = admissions.filter((x) => st === 'all' || (st === 'discharged' ? x.status !== 'admitted' : x.status === st));
    if (req.query.hpatientId) list = list.filter((x) => x.hpatientId === req.query.hpatientId);
    if (q) list = list.filter((x) => `${x.ipNo} ${x.name} ${x.hn}`.toLowerCase().includes(q));
    const w = wardStaff(req.acct);
    res.json(list.slice(-300).reverse().map(w ? wardView : deskView));
  });
  app.post('/api/i/admissions', desk, (req, res) => {
    const a = req.acct, b = req.body || {};
    const p = ctx.counter ? ctx.counter.patient(String(b.hpatientId || '')) : null;
    if (!p) return res.status(400).json({ error: 'Choose the patient from the hospital register (register first at the counter)' });
    const open = admissions.find((x) => x.hpatientId === p.id && x.status === 'admitted');
    if (open) return res.status(409).json({ error: `${p.name} is already admitted (${open.ipNo}, bed ${(bedById(open.bedId) || {}).name || ''}). Transfer the bed instead.` });
    const bed = bedById(String(b.bedId || ''));
    if (!bed || bed.active === false) return res.status(400).json({ error: 'Choose a free bed' });
    const occ = occupant(bed.id);
    if (occ) return res.status(409).json({ error: `Bed ${bed.name} is occupied by ${occ.name} (${occ.ipNo}). Choose another bed.` });
    const r = readAdmission(b, null, a);
    if (r.error) return res.status(400).json({ error: r.error });
    if (b.erVisitId && !(ctx.er && ctx.er.canAdmit(String(b.erVisitId), p.id))) return res.status(400).json({ error: 'That emergency visit is not this patient’s, or it is closed' });
    const at = now(), fy = ctx.billing ? ctx.billing.fiscalYear(ctx.today()) : { code: '0000', label: '' };
    const ad = Object.assign({ id: rid('AD'), ipNo: ipNumber(fy.code), fy: fy.code, hpatientId: p.id, hn: p.hn, name: p.name, age: p.age ? `${p.age} ${p.ageUnit || 'Y'}` : '', sex: p.sex,
      admittedAt: at, admittedBy: acc.displayName(a), admittedById: a.id, bedId: bed.id, bedHistory: [{ bedId: bed.id, bedName: bed.name, ward: bed.ward, rate: bedRate(bed), from: at, to: null, by: acc.displayName(a) }],
      status: 'admitted', dischargedAt: '', erVisitId: b.erVisitId ? String(b.erVisitId) : '' }, r.o);
    admissions.push(ad); save.adm();
    if (ad.erVisitId && ctx.er) ctx.er.admitted(ad.erVisitId, ad, a);
    audit(a.email, 'admit', `${ad.ipNo} ${ad.hn} bed ${bed.name}`);
    res.json({ ok: true, admission: wardStaff(a) ? wardView(ad) : deskView(ad) });
  });
  app.patch('/api/i/admissions/:id', desk, (req, res) => {
    const ad = admById(req.params.id);
    if (!ad) return res.status(404).json({ error: 'Admission not found' });
    if (ad.status !== 'admitted') return res.status(409).json({ error: 'This patient is discharged' });
    const r = readAdmission(req.body || {}, ad, req.acct);
    if (r.error) return res.status(400).json({ error: r.error });
    delete r.o.source;
    Object.assign(ad, r.o, { updatedAt: now(), updatedBy: acc.displayName(req.acct) }); save.adm();
    audit(req.acct.email, 'admission-edit', ad.ipNo);
    res.json({ ok: true, admission: wardStaff(req.acct) ? wardView(ad) : deskView(ad) });
  });
  app.post('/api/i/admissions/:id/transfer', desk, (req, res) => {
    const ad = admById(req.params.id), b = req.body || {};
    if (!ad) return res.status(404).json({ error: 'Admission not found' });
    if (ad.status !== 'admitted') return res.status(409).json({ error: 'This patient is discharged' });
    const bed = bedById(String(b.bedId || ''));
    if (!bed || bed.active === false) return res.status(400).json({ error: 'Choose a free bed' });
    if (bed.id === ad.bedId) return res.status(400).json({ error: 'The patient is already in this bed' });
    const occ = occupant(bed.id);
    if (occ) return res.status(409).json({ error: `Bed ${bed.name} is occupied by ${occ.name} (${occ.ipNo})` });
    const at = now(), from = bedById(ad.bedId);
    const last = ad.bedHistory[ad.bedHistory.length - 1]; if (last && !last.to) last.to = at;
    ad.bedHistory.push({ bedId: bed.id, bedName: bed.name, ward: bed.ward, rate: bedRate(bed), from: at, to: null, by: acc.displayName(req.acct), reason: line(b.reason, 200) });
    ad.bedId = bed.id; save.adm();
    audit(req.acct.email, 'transfer', `${ad.ipNo} ${from ? from.name : ''} -> ${bed.name}`);
    res.json({ ok: true, admission: wardStaff(req.acct) ? wardView(ad) : deskView(ad) });
  });

  // -------------------------------------------------- clinical record
  const by = (a) => ({ by: acc.displayName(a), byId: a.id, role: roleOf(a), recordedAt: now() });
  const of = (list, adId) => list.filter((x) => x.admissionId === adId);
  function stopOf(o) { const s = orders.find((x) => x.type === 'stop' && x.of === o.id && !x.struck); return s || null; }
  function effectiveStop(o) { const s = stopOf(o); const t = [o.stop ? Date.parse(o.stop) : Infinity, s ? Date.parse(s.at) : Infinity]; const m = Math.min(...t); return m === Infinity ? '' : new Date(m).toISOString(); }
  function isActive(o, t) { if (o.type === 'stop' || o.struck) return false; const st = effectiveStop(o); return !st || Date.parse(st) > Date.parse(t || now()); }
  // a correction: the new entry strikes the one it replaces (same admission, same kind), with the reason
  function correction(kind, b, ad, a) {
    if (!b.corrects) return { ok: true };
    const old = STORES[kind].find((x) => x.id === String(b.corrects));
    if (!old || old.admissionId !== ad.id) return { error: 'The entry to correct was not found' };
    if (old.struck) return { error: 'That entry was already corrected' };
    if (!canStrike(kind, old, a)) return { status: 403, error: 'Only the person who wrote it (or the Director) can correct this entry' };
    const reason = line(b.reason, 300);
    if (reason.length < 3) return { error: 'Give the reason for the correction' };
    return { ok: true, old, reason };
  }
  function strike(old, a, reason, replacedBy) { old.struck = { at: now(), by: acc.displayName(a), reason, replacedBy: replacedBy || '' }; }
  function canStrike(kind, e, a) {
    if (acc.seesAll(a) || e.byId === a.id) return true;
    if (kind === 'orders') return acc.activeStaff(a, 'doctor');
    return false;
  }
  function openAdm(req, res) {
    const ad = admById(req.params.id);
    if (!ad) { res.status(404).json({ error: 'Admission not found' }); return null; }
    return ad;
  }
  function stillAdmitted(ad, res) { if (ad.status !== 'admitted') { res.status(409).json({ error: 'This patient is discharged; the record is closed' }); return false; } return true; }
  function add(kind, entry, ad, a, b, res) {
    const c = correction(kind, b, ad, a);
    if (c.error) return res.status(c.status || 400).json({ error: c.error });
    STORES[kind].push(entry);
    if (c.old) strike(c.old, a, c.reason, entry.id);
    save[kind]();
    audit(a.email, `${kind}-add${c.old ? '-correct' : ''}`, `${ad.ipNo} ${entry.id}${c.old ? ` strikes ${c.old.id}` : ''}`);
    return res.json({ ok: true, entry, struck: c.old ? c.old.id : undefined });
  }

  // progress notes: doctor (SOAP) and nursing notes, kept apart
  app.post('/api/i/admissions/:id/notes', ward, (req, res) => {
    const ad = openAdm(req, res); if (!ad || !stillAdmitted(ad, res)) return;
    const a = req.acct, b = req.body || {}, type = b.type === 'nursing' ? 'nursing' : 'doctor';
    if (type === 'doctor' && !doctorish(a)) return res.status(403).json({ error: 'Doctor’s progress notes are written by doctors. Write a nursing note.' });
    if (type === 'nursing' && !nurse(a)) return res.status(403).json({ error: 'Nursing notes are written by nursing staff' });
    const e = Object.assign({ id: rid('NT'), admissionId: ad.id, type, at: when(b.at) }, by(a));
    if (!e.at) return res.status(400).json({ error: 'Check the time' });
    if (type === 'doctor') ['s', 'o', 'a', 'p'].forEach((k) => { e[k] = clean(b[k], 4000); });
    e.text = clean(b.text, 6000);
    if (!(e.text || e.s || e.o || e.a || e.p)) return res.status(400).json({ error: 'The note is empty' });
    add('notes', e, ad, a, b, res);
  });
  // vitals chart (NEWS2 worked out here, so the score never depends on the browser)
  const VFIELDS = ['temp', 'pulse', 'bp', 'rr', 'spo2', 'gcs', 'pain', 'sugar', 'intake', 'output'];
  function readVitals(b) {
    const v = {};
    VFIELDS.forEach((k) => { const s = line(b[k], 12); if (s) v[k] = s; });
    if (v.bp && !/^\d{2,3}\s*\/\s*\d{2,3}$/.test(v.bp)) return { error: 'BP as systolic/diastolic, e.g. 120/80' };
    for (const k of ['temp', 'pulse', 'rr', 'spo2', 'gcs', 'pain', 'sugar', 'intake', 'output']) if (v[k] && !/^\d{1,4}(\.\d{1,2})?$/.test(v[k])) return { error: `Check the ${k === 'spo2' ? 'SpO₂' : k}` };
    if (v.gcs && (Number(v.gcs) < 3 || Number(v.gcs) > 15)) return { error: 'GCS is 3 to 15' };
    if (v.pain && Number(v.pain) > 10) return { error: 'Pain score is 0 to 10' };
    if (v.spo2 && Number(v.spo2) > 100) return { error: 'Check the SpO₂' };
    v.tempUnit = b.tempUnit === 'C' ? 'C' : b.tempUnit === 'F' ? 'F' : (v.temp && Number(v.temp) > 45 ? 'F' : 'C');
    v.o2 = b.o2 === true || b.o2 === 'yes' || b.o2 === '1';
    if (v.o2 && b.o2flow) v.o2flow = line(b.o2flow, 20);
    v.scale = Number(b.scale) === 2 ? 2 : 1;
    const av = String(b.acvpu || '').toUpperCase().charAt(0); if ('ACVPU'.includes(av) && av) v.acvpu = av;
    if (!VFIELDS.some((k) => v[k])) return { error: 'Enter at least one reading' };
    return { v };
  }
  function scored(v) { const n = CL.news2(v); return { news: { score: n.score, band: n.band, complete: n.complete, missing: n.missing, parts: n.parts }, flags: CL.flags(v) }; }
  app.post('/api/i/admissions/:id/vitals', ward, (req, res) => {
    const ad = openAdm(req, res); if (!ad || !stillAdmitted(ad, res)) return;
    const b = req.body || {}, r = readVitals(b);
    if (r.error) return res.status(400).json({ error: r.error });
    const e = Object.assign({ id: rid('VT'), admissionId: ad.id, at: when(b.at) }, r.v, scored(r.v), by(req.acct));
    if (!e.at || Date.parse(e.at) > Date.now() + 5 * 60e3) return res.status(400).json({ error: 'Check the time (not in the future)' });
    add('vitals', e, ad, req.acct, b, res);
  });
  // doctor's orders; a stop or change is a new entry (a "stop" entry, then a new order)
  app.post('/api/i/admissions/:id/orders', ward, (req, res) => {
    const ad = openAdm(req, res); if (!ad || !stillAdmitted(ad, res)) return;
    const a = req.acct, b = req.body || {};
    if (!doctorish(a)) return res.status(403).json({ error: 'Orders are written by doctors' });
    const type = ORDER_TYPES.includes(b.type) ? b.type : '';
    if (!type) return res.status(400).json({ error: 'Choose the kind of order' });
    const e = Object.assign({ id: rid('OR'), admissionId: ad.id, type, at: now() }, by(a));
    if (type === 'medicine' || type === 'iv') {
      e.drug = line(b.drug, 120); e.dose = line(b.dose, 60); e.route = ROUTES.includes(b.route) ? b.route : (type === 'iv' ? 'IV' : 'PO');
      e.freq = CL.freqKey(b.freq) || line(b.freq, 40); e.rate = line(b.rate, 60);
      if (e.drug.length < 2) return res.status(400).json({ error: type === 'iv' ? 'Type the fluid' : 'Type the medicine' });
      if (type === 'medicine' && (!e.dose || !e.freq)) return res.status(400).json({ error: 'Give the dose and the frequency' });
    }
    e.text = clean(b.text, 2000);
    if ((type === 'investigation' || type === 'diet' || type === 'nursing') && e.text.length < 2) return res.status(400).json({ error: 'Write the order' });
    e.start = when(b.start); e.stop = b.stop ? when(b.stop, null) : '';
    if (!e.start || e.stop === null) return res.status(400).json({ error: 'Check the start / stop time' });
    if (e.stop && Date.parse(e.stop) <= Date.parse(e.start)) return res.status(400).json({ error: 'The stop time is before the start' });
    add('orders', e, ad, a, b, res);
  });
  app.post('/api/i/orders/:id/stop', ward, (req, res) => {
    const o = orders.find((x) => x.id === req.params.id && x.type !== 'stop'), a = req.acct;
    if (!o) return res.status(404).json({ error: 'Order not found' });
    if (!doctorish(a)) return res.status(403).json({ error: 'Orders are stopped by doctors' });
    if (!isActive(o)) return res.status(409).json({ error: 'This order is not active' });
    const ad = admById(o.admissionId);
    const e = Object.assign({ id: rid('OR'), admissionId: o.admissionId, type: 'stop', of: o.id, at: now(), reason: line((req.body || {}).reason, 300) }, by(a));
    orders.push(e); save.orders();
    audit(a.email, 'order-stop', `${ad ? ad.ipNo : ''} ${o.id}`);
    res.json({ ok: true, entry: e });
  });
  // medication administration record
  app.post('/api/i/admissions/:id/mar', ward, (req, res) => {
    const ad = openAdm(req, res); if (!ad || !stillAdmitted(ad, res)) return;
    const a = req.acct, b = req.body || {};
    const o = orders.find((x) => x.id === String(b.orderId || '') && x.admissionId === ad.id && x.type === 'medicine' && !x.struck);
    if (!o) return res.status(400).json({ error: 'Choose the medicine order' });
    const status = ['given', 'held', 'refused'].includes(b.status) ? b.status : '';
    if (!status) return res.status(400).json({ error: 'Given, held or refused?' });
    const e = Object.assign({ id: rid('MA'), admissionId: ad.id, orderId: o.id, status, at: when(b.at), slot: '', reason: line(b.reason, 300), dose: line(b.dose, 60) }, by(a));
    if (!e.at || Date.parse(e.at) > Date.now() + 5 * 60e3) return res.status(400).json({ error: 'Check the time (not in the future)' });
    if (status !== 'given' && e.reason.length < 3) return res.status(400).json({ error: 'Give the reason the dose was held or refused' });
    if (b.slot) {
      const slot = when(b.slot, null), ok = slot && CL.doseSlots(Object.assign({}, o, { stop: effectiveStop(o) }), Date.parse(slot), Date.parse(slot) + 1).length === 1;
      if (!ok) return res.status(400).json({ error: 'That is not a scheduled time of this order' });
      e.slot = slot;
      if (!b.corrects && mar.some((m) => m.orderId === o.id && m.slot === slot && !m.struck)) return res.status(409).json({ error: 'This dose is already recorded. Use “Correct” if it is wrong.' });
    } else if (status === 'given' && !isActive(o, e.at)) return res.status(409).json({ error: 'This order was not active at that time' });
    add('mar', e, ad, a, b, res);
  });
  // strike an entry made in error (no replacement); the entry stays, crossed out, with the reason
  app.post('/api/i/entries/:kind/:id/strike', ward, (req, res) => {
    const kind = req.params.kind, list = STORES[kind];
    if (!list) return res.status(404).json({ error: 'Not found' });
    const e = list.find((x) => x.id === req.params.id);
    if (!e) return res.status(404).json({ error: 'Not found' });
    if (e.struck) return res.status(409).json({ error: 'Already struck through' });
    if (!canStrike(kind, e, req.acct)) return res.status(403).json({ error: 'Only the person who wrote it (or the Director) can strike this entry' });
    const reason = line((req.body || {}).reason, 300);
    if (reason.length < 3) return res.status(400).json({ error: 'Give the reason' });
    strike(e, req.acct, reason, ''); save[kind]();
    const ad = admById(e.admissionId);
    audit(req.acct.email, `${kind}-strike`, `${ad ? ad.ipNo : ''} ${e.id} ${reason}`);
    res.json({ ok: true, entry: e });
  });

  // Doses for a window (default: the current nursing shift) for every medicine order of an admission.
  function doseBoard(ad, from, to, t) {
    return orders.filter((o) => o.admissionId === ad.id && o.type === 'medicine' && !o.struck).map((o) => {
      const eff = Object.assign({}, o, { stop: effectiveStop(o) });
      const k = CL.freqKey(o.freq), kind = !k ? 'manual' : CL.FREQ[k] === 'prn' ? 'prn' : CL.FREQ[k] === 'once' ? 'stat' : 'scheduled';
      return { orderId: o.id, drug: o.drug, dose: o.dose, route: o.route, freq: o.freq, kind, active: isActive(o, t), doses: CL.doses(eff, mar, from, to, t), given: mar.filter((m) => m.orderId === o.id && !m.slot && !m.struck) };
    });
  }
  function overdueCount(ad, t) { const sh = CL.shiftOf(t); return doseBoard(ad, sh.from, Math.min(sh.to, Date.parse(t)), t).reduce((n, o) => n + o.doses.filter((d) => d.status === 'overdue').length, 0); }

  // ---------------------------------------------------------- money
  function chargeView(c) { return { id: c.id, at: c.at, name: c.name, code: c.code || '', category: c.category, qty: c.qty, rate: c.rate, amount: c.amount, by: c.by, cancelled: c.cancelled || null, priceId: c.priceId || '' }; }
  function runningBill(ad) {
    const end = ad.dischargedAt || now(), bd = CL.bedDays(ad.bedHistory.map(seg), end);
    const bedLines = bd.lines.map((x) => ({ name: `Bed ${x.seg.bedName} (${x.seg.ward})`, category: 'Bed', qty: x.days, rate: x.seg.rate, amount: x.seg.rate == null ? null : R(Math.round(x.days * P(x.seg.rate))), from: x.seg.from, to: x.seg.to || '' }));
    const ch = of(charges, ad.id).map(chargeView);
    const live = ch.filter((c) => !c.cancelled);
    const totalP = bedLines.reduce((s, x) => s + (x.amount == null ? 0 : P(x.amount)), 0) + live.reduce((s, c) => s + P(c.amount), 0);
    const bills = ctx.billing ? ctx.billing.forAdmission(ad.id) : [];
    const pharmacy = ctx.billing ? ctx.billing.forPatient(ad.hpatientId).filter((b) => b.kind === 'pharmacy' && b.at >= ad.admittedAt && (!ad.dischargedAt || b.at <= ad.dischargedAt)) : [];
    const lite = (b) => ({ id: b.id, no: b.no, at: b.at, kind: b.kind, total: b.total, paid: b.paid, refunded: b.refunded, due: b.due, status: b.status, items: (b.items || []).map((x) => x.name).join(', ').slice(0, 160) });
    return { bedDays: bd.total, bedLines, charges: ch, total: R(totalP), missingRate: bedLines.some((x) => x.rate == null && x.qty > 0),
      advances: bills.filter((b) => b.kind === 'advance').map(lite), advanceBalance: ctx.billing ? ctx.billing.advanceBalance(ad.id) : 0,
      finalBill: bills.filter((b) => b.kind !== 'advance' && b.status !== 'cancelled').map(lite)[0] || null, cancelledFinals: bills.filter((b) => b.kind !== 'advance' && b.status === 'cancelled').map(lite), pharmacy: pharmacy.map(lite) };
  }
  const money = guard((a) => wardStaff(a) || deskSide(a), 'Not allowed');
  app.get('/api/i/admissions/:id/bill', money, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    res.json(Object.assign(runningBill(ad), { can: { charge: ad.status === 'admitted' && bedDesk(req.acct), advance: ad.status === 'admitted' && cashierDesk(req.acct), final: cashierDesk(req.acct), cancelCharge: manager(req.acct) } }));
  });
  app.post('/api/i/admissions/:id/charges', desk, (req, res) => {
    const ad = openAdm(req, res); if (!ad || !stillAdmitted(ad, res)) return;
    const a = req.acct, b = req.body || {};
    if (runningBill(ad).finalBill) return res.status(409).json({ error: 'The final bill is made. Add charges on a new bill at the counter.' });
    const pr = b.priceId ? priceOf(String(b.priceId)) : null;
    if (b.priceId && !pr) return res.status(400).json({ error: 'That item is no longer in the price list' });
    const name = pr ? pr.name : line(b.name, 160), category = pr ? pr.category : String(b.category || '');
    if (!name || name.length < 2) return res.status(400).json({ error: 'Choose an item from the price list (or type its name)' });
    if (!ctx.billing || !require('./billing').CATEGORIES.includes(category) || category === 'Pharmacy') return res.status(400).json({ error: category === 'Pharmacy' ? 'Medicines are billed by the pharmacy' : 'Choose the category' });
    const qty = Math.round(Number(b.qty || 1) * 1000) / 1000;
    if (!(qty > 0 && qty <= 1000)) return res.status(400).json({ error: 'Check the quantity' });
    let rate = b.rate === '' || b.rate == null ? null : Number(b.rate);
    if (rate !== null && !(rate >= 0 && rate < 1e7)) return res.status(400).json({ error: 'Check the rate' });
    if (pr && pr.price != null) { if (rate === null) rate = pr.price; else if (P(rate) !== P(pr.price) && !manager(a)) return res.status(403).json({ error: `“${name}” has a fixed price of ${RC.rs(pr.price)}` }); }
    if (rate === null) return res.status(400).json({ error: `Type the rate of “${name}”` });
    if (b.doctorId && !ctx.doctors().some((d) => d.id === String(b.doctorId))) return res.status(400).json({ error: 'Choose the doctor from the list' });
    const c = { id: rid('CH'), admissionId: ad.id, at: now(), priceId: pr ? pr.id : '', code: pr ? pr.code : '', name, category, qty, rate: R(P(rate)), amount: R(Math.round(qty * P(rate))), by: acc.displayName(a), byId: a.id };
    if (b.doctorId) c.doctorId = String(b.doctorId); // Phase 7: the charge names a doctor (doctor share); otherwise the consultant
    charges.push(c); save.charges();
    audit(a.email, 'charge', `${ad.ipNo} ${c.name} x${qty} ${c.amount}`);
    res.json({ ok: true, charge: chargeView(c) });
  });
  app.post('/api/i/charges/:id/cancel', desk, (req, res) => {
    const c = charges.find((x) => x.id === req.params.id);
    if (!c) return res.status(404).json({ error: 'Not found' });
    if (!manager(req.acct)) return res.status(403).json({ error: 'Only the Director, owner or management can cancel a charge' });
    if (c.cancelled) return res.status(409).json({ error: 'Already cancelled' });
    const ad = admById(c.admissionId);
    if (ad && runningBill(ad).finalBill) return res.status(409).json({ error: 'The final bill is made; cancel that bill first' });
    const reason = line((req.body || {}).reason, 200);
    if (reason.length < 3) return res.status(400).json({ error: 'Give the reason' });
    c.cancelled = { at: now(), by: acc.displayName(req.acct), reason }; save.charges();
    audit(req.acct.email, 'charge-cancel', `${ad ? ad.ipNo : ''} ${c.name} ${reason}`);
    res.json({ ok: true, charge: chargeView(c) });
  });
  app.post('/api/i/admissions/:id/advance', desk, (req, res) => {
    const ad = openAdm(req, res); if (!ad || !stillAdmitted(ad, res)) return;
    if (!cashierDesk(req.acct) || !ctx.billing) return res.status(403).json({ error: 'Deposits are taken by the cashier (counter or management)' });
    const b = req.body || {}, amt = Number(b.amount);
    if (!(amt > 0 && amt < 1e8)) return res.status(400).json({ error: 'Enter the deposit amount' });
    const r = ctx.billing.createBill({ hpatientId: ad.hpatientId, items: [{ name: `Advance deposit – ${ad.ipNo}`, category: 'Other', qty: 1, rate: amt }], payments: [{ amount: amt, mode: b.mode, ref: b.ref }], note: ad.ipNo }, req.acct, { kind: 'advance', admissionId: ad.id, ipNo: ad.ipNo, trustedRate: true });
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    audit(req.acct.email, 'advance', `${ad.ipNo} ${r.bill.no} ${r.bill.total}`);
    res.json({ ok: true, bill: r.bill });
  });
  // The final bill of the stay: bed days and charges, deposits applied first, the rest paid now or left as due.
  app.post('/api/i/admissions/:id/final-bill', desk, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    if (!cashierDesk(req.acct) || !ctx.billing) return res.status(403).json({ error: 'The final bill is made by the cashier (counter or management)' });
    if (ad.status === 'admitted') return res.status(409).json({ error: 'The patient is still admitted. The doctor finalises the discharge summary first; then make the final bill.' });
    const rb = runningBill(ad);
    if (rb.finalBill) return res.status(409).json({ error: `The final bill is already made (${rb.finalBill.no})` });
    if (rb.missingRate) return res.status(400).json({ error: 'A bed has no rate per day. Management sets it in Ward → Beds, then make the bill.' });
    const items = rb.bedLines.filter((x) => x.qty > 0).map((x) => ({ name: `${x.name} – ${x.qty} day${x.qty === 1 ? '' : 's'}`, category: 'Bed', qty: x.qty, rate: x.rate }))
      .concat(rb.charges.filter((c) => !c.cancelled).map((c) => ({ priceId: c.priceId || undefined, name: c.name, category: c.category, qty: c.qty, rate: c.rate, doctorId: c.doctorId || undefined, lisRef: c.lisRef || undefined })));
    const b = req.body || {};
    const r = ctx.billing.createBill({ hpatientId: ad.hpatientId, items, payments: b.payments, discount: b.discount, discountPct: b.discountPct, discountReason: b.discountReason, note: `In-patient ${ad.ipNo}` }, req.acct,
      { admissionId: ad.id, ipNo: ad.ipNo, applyAdvance: true, trustedRate: true });
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    audit(req.acct.email, 'final-bill', `${ad.ipNo} ${r.bill.no} total=${r.bill.total} due=${r.bill.due}`);
    res.json({ ok: true, bill: r.bill });
  });

  // ----------------------------------------------- the admission page
  app.get('/api/i/admissions/:id', desk, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    const a = req.acct, w = wardStaff(a);
    const can = { ward: w, doctor: doctorish(a), nurse: nurse(a), desk: deskSide(a), cashier: cashierDesk(a), manager: manager(a), transfer: ad.status === 'admitted' };
    if (!w) return res.json({ admission: deskView(ad), can });
    const t = now(), sh = CL.shiftOf(t);
    res.json({
      admission: wardView(ad), can, now: t, shift: { name: sh.name, from: new Date(sh.from).toISOString(), to: new Date(sh.to).toISOString() },
      notes: of(notes, ad.id), vitals: of(vitals, ad.id),
      orders: of(orders, ad.id).map((o) => Object.assign({}, o, o.type === 'stop' ? {} : { active: isActive(o, t), stoppedAt: effectiveStop(o) })),
      mar: of(mar, ad.id), doses: doseBoard(ad, sh.from, sh.to, t), summary: ad.summary || null,
    });
  });
  app.get('/api/i/admissions/:id/doses', ward, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    const t = now(), from = when(req.query.from, null), to = when(req.query.to, null);
    const sh = CL.shiftOf(t), f = from ? Date.parse(from) : sh.from, e = to ? Date.parse(to) : sh.to;
    if (!(e > f) || e - f > 7 * 864e5) return res.status(400).json({ error: 'Choose a window of up to 7 days' });
    res.json({ from: new Date(f).toISOString(), to: new Date(e).toISOString(), now: t, orders: doseBoard(ad, f, e, t) });
  });

  // --------------------------------------------- discharge summary
  function readSummary(b, s) {
    if (b.type !== undefined) { if (!DISCHARGE[b.type]) return 'Choose the type of discharge'; s.type = b.type; }
    Object.keys(SUMMARY_FIELDS).forEach((k) => { if (b[k] !== undefined) s[k] = clean(b[k], SUMMARY_FIELDS[k]); });
    if (b.followUp !== undefined) {
      const f = String(b.followUp || '').trim();
      if (f && !/^\d{4}-\d{2}-\d{2}$/.test(f)) return 'Follow-up date as a Nepali date YYYY-MM-DD';
      if (f) { const m = f.split('-').map(Number); let ad; try { ad = BS.toAD(m[0], m[1], m[2]); } catch (_) { ad = null; } const back = ad && BS.toBS(ad); if (!back || back.y !== m[0] || back.m !== m[1] || back.d !== m[2]) return 'That Nepali date does not exist'; s.followUpAd = ad; } else s.followUpAd = '';
      s.followUp = f;
    }
    if (b.doctorId !== undefined) s.doctorId = b.doctorId && ctx.doctors().some((d) => d.id === b.doctorId) ? String(b.doctorId) : '';
    return null;
  }
  function blankSummary(ad) {
    const meds = orders.filter((o) => o.admissionId === ad.id && o.type === 'medicine' && isActive(o)).map((o) => [o.drug, o.dose, o.route, o.freq].filter(Boolean).join(' ')).join('\n');
    return { status: 'draft', type: 'Discharged', finalDx: ad.provisionalDx || '', course: '', procedures: '', investigations: '', condition: '', medicines: meds, advice: '', followUp: '', followUpAd: '', doctorId: ad.doctorId || '', amendments: [] };
  }
  const docOnly = guard(doctorish, 'The discharge summary is written by the doctor');
  app.get('/api/i/admissions/:id/summary', ward, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    res.json({ summary: ad.summary || blankSummary(ad), saved: !!ad.summary, canEdit: doctorish(req.acct) });
  });
  app.put('/api/i/admissions/:id/summary', docOnly, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    if (ad.summary && ad.summary.status === 'final') return res.status(409).json({ error: 'The summary is final. Use “Amend” and give a reason.' });
    const s = ad.summary || blankSummary(ad), err = readSummary(req.body || {}, s);
    if (err) return res.status(400).json({ error: err });
    Object.assign(s, { updatedAt: now(), by: acc.displayName(req.acct), byId: req.acct.id });
    ad.summary = s; save.adm();
    audit(req.acct.email, 'summary-draft', ad.ipNo);
    res.json({ ok: true, summary: s });
  });
  function summaryReady(s) {
    if (s.type !== 'Absconded' && clean(s.finalDx).length < 2) return 'Write the final diagnosis';
    if (s.type === 'Death' && (clean(s.deathCause).length < 2 || !s.deathAt)) return 'Give the time and the cause of death';
    if (s.type === 'Referred' && clean(s.referredTo).length < 2) return 'Write where the patient is referred to';
    return null;
  }
  // Finalising discharges the patient: status from the type of discharge, the bed is freed.
  app.post('/api/i/admissions/:id/summary/final', docOnly, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    if (ad.summary && ad.summary.status === 'final') return res.status(409).json({ error: 'Already final' });
    if (ad.status !== 'admitted') return res.status(409).json({ error: 'This admission is already closed' });
    const s = ad.summary || blankSummary(ad), err = readSummary(req.body || {}, s) || summaryReady(s);
    if (err) return res.status(400).json({ error: err });
    const t = now();
    Object.assign(s, { status: 'final', finalAt: t, updatedAt: t, by: acc.displayName(req.acct), byId: req.acct.id });
    if (!s.doctorId && acc.isDoctor(req.acct)) s.doctorId = req.acct.doctorId;
    ad.summary = s; ad.status = DISCHARGE[s.type]; ad.dischargedAt = t; ad.dischargedBy = acc.displayName(req.acct);
    const last = ad.bedHistory[ad.bedHistory.length - 1]; if (last && !last.to) last.to = t;
    save.adm();
    audit(req.acct.email, 'discharge', `${ad.ipNo} ${s.type} bed ${(bedById(ad.bedId) || {}).name || ''} freed`);
    const p = patientOf(ad);
    if (p && p.accountId && ctx.notify) ctx.notify({ users: [p.accountId] }, { title: 'Your discharge summary is ready', body: `The discharge summary of your stay at NIKO Hospital (${ad.ipNo}) is ready. You can view and download it from your dashboard → My hospital record.`, link: '#/dashboard/myrecord' });
    res.json({ ok: true, summary: s, admission: wardView(ad) });
  });
  app.post('/api/i/admissions/:id/summary/amend', docOnly, (req, res) => {
    const ad = openAdm(req, res); if (!ad) return;
    const s = ad.summary, b = req.body || {};
    if (!s || s.status !== 'final') return res.status(400).json({ error: 'Only a final summary is amended. Edit the draft instead.' });
    const reason = line(b.reason, 300);
    if (reason.length < 3) return res.status(400).json({ error: 'Give the reason for the amendment' });
    if (b.type !== undefined && b.type !== s.type) return res.status(400).json({ error: 'The type of discharge cannot be changed after it is final' });
    const before = JSON.stringify(s);
    const err = readSummary(b, s) || summaryReady(s);
    if (err) { ad.summary = JSON.parse(before); return res.status(400).json({ error: err }); }
    s.amendments = (s.amendments || []).concat([{ at: now(), by: acc.displayName(req.acct), reason }]);
    s.updatedAt = now(); save.adm();
    audit(req.acct.email, 'summary-amend', `${ad.ipNo} ${reason}`);
    res.json({ ok: true, summary: s });
  });
  function canReadSummary(a, ad) {
    if (wardStaff(a)) return !!ad.summary;
    if (!ad.summary || ad.summary.status !== 'final') return false;
    const p = patientOf(ad);
    return !!(p && p.accountId && p.accountId === a.id && a.type === 'patient');
  }
  app.get('/api/i/admissions/:id/summary/pdf', acc.need, (req, res) => {
    const ad = admById(req.params.id);
    if (!ad || !canReadSummary(req.acct, ad)) return res.status(404).json({ error: 'Not found' });
    if (!labpdf.PDFDocument) return res.type('text/plain').send('PDF library is not installed on the server.');
    res.set('Cache-Control', 'private, no-store');
    res.type('application/pdf');
    res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${ad.ipNo}-summary.pdf"`);
    labpdf.ready.then(() => summaryPdf(res, ad));
  });

  // ---------------------------------------------------- summary PDF
  const TITLES = { Discharged: 'DISCHARGE SUMMARY', LAMA: 'DISCHARGE AGAINST MEDICAL ADVICE (LAMA)', Referred: 'REFERRAL LETTER', Absconded: 'SUMMARY – PATIENT LEFT WITHOUT INFORMING (ABSCONDED)', Death: 'DEATH SUMMARY' };
  function summaryPdf(res, ad) {
    const s = ad.summary, p = patientOf(ad) || {};
    const doc = new labpdf.PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: `${TITLES[s.type] || 'Summary'} – ${ad.ipNo}`, Author: 'NIKO Hospital' } });
    doc.pipe(res);
    const T = (...x) => labpdf.text(doc, ...x), blue = '#1f5fae', L0 = 42, W = 511;
    labpdf.letterhead(doc, C(), TITLES[s.type] || 'DISCHARGE SUMMARY');
    const hm = (iso) => (iso ? `${BS.date(CL.npDay(iso), 'en')} BS, ${CL.npClock(iso)}` : '—');
    const g = ad.guardian || {};
    const left = [['Patient', ad.name], ['Age / Sex', `${ad.age || '—'} / ${ad.sex || '—'}`], ['Hospital no.', ad.hn], ['Address', p.address || '—']];
    if (g.name) left.push(['Guardian', `${g.name}${g.relation ? ` (${g.relation})` : ''}${g.phone ? `, ${g.phone}` : ''}`]);
    const right = [['IP no.', ad.ipNo], ['Admitted', hm(ad.admittedAt)], [s.type === 'Death' ? 'Died' : 'Discharged', s.type === 'Death' && s.deathAt ? s.deathAt : hm(ad.dischargedAt || s.finalAt)], ['Consultant', doctorName(s.doctorId || ad.doctorId) || '—'], ['Ward / bed', ad.bedHistory.map((h) => h.bedName).join(' > ')]];
    doc.fillColor('#000').fontSize(9.5);
    const y0 = 106;
    left.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, L0, y0 + i * 14, { continued: true, width: 270 }); T(` ${x[1]}`); });
    right.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, 320, y0 + i * 14, { continued: true, width: 233 }); T(` ${x[1]}`); });
    doc.y = y0 + Math.max(left.length, right.length) * 14 + 8; doc.x = L0;
    doc.moveTo(L0, doc.y).lineTo(L0 + W, doc.y).strokeColor('#d6e0ee').lineWidth(0.6).stroke(); doc.moveDown(0.5);
    const room = (h) => { if (doc.y + h > 760) doc.addPage(); };
    const sect = (title, body, bold) => {
      if (!clean(body)) return;
      room(46); doc.moveDown(0.3);
      doc.fillColor(blue).font('Helvetica-Bold').fontSize(10.5).text(title.toUpperCase(), L0, doc.y, { width: W }); doc.moveDown(0.15);
      doc.fillColor('#000').fontSize(10); T(body, L0, doc.y, { width: W, bold: !!bold }); doc.font('Helvetica');
    };
    if (s.type === 'Referred') {
      doc.fontSize(10.5); T(`To: ${s.referredTo}`, L0, doc.y, { width: W, bold: true }); doc.moveDown(0.3);
      doc.fontSize(10); T(`Kindly see and manage this patient, admitted with us from ${hm(ad.admittedAt)}.`, L0, doc.y, { width: W });
      sect('Reason for referral', s.referralReason);
    }
    if (s.type === 'Death') {
      sect('Time of death', s.deathAt, true);
      sect('Cause of death', [s.deathCause ? `(a) Immediate cause: ${s.deathCause}` : '', s.deathAntecedent ? `(b) Due to / antecedent: ${s.deathAntecedent}` : ''].filter(Boolean).join('\n'));
    }
    sect(s.type === 'Absconded' ? 'Diagnosis' : 'Final diagnosis', s.finalDx, true);
    sect(s.type === 'Death' ? 'Course in hospital and events leading to death' : 'Course in hospital', s.course);
    sect('Procedures', s.procedures);
    sect('Investigations', s.investigations);
    sect(s.type === 'Referred' ? 'Condition at transfer' : s.type === 'Death' ? '' : 'Condition at discharge', s.type === 'Referred' ? (s.transferCondition || s.condition) : s.type === 'Death' ? '' : s.condition);
    if (s.type !== 'Death') { sect(s.type === 'Referred' ? 'Treatment given / ongoing' : 'Medicines on discharge', s.medicines); sect('Advice', s.advice); }
    if (s.followUp && s.type !== 'Death') sect('Follow-up', `${BS.date(s.followUpAd, 'en')} BS (${s.followUpAd})`, true);
    if (s.type === 'LAMA') {
      sect('Risks explained', s.lamaRisks || 'The patient / guardian was told the diagnosis, the treatment still needed and the risks of leaving now, including worsening of the illness and death.');
      room(110); doc.moveDown(0.8);
      doc.fontSize(9.5); T('I/we choose to take the patient home against the advice of the treating doctor. The risks were explained to us in a language we understand. NIKO Hospital and its staff are not responsible for what may happen because of this decision.', L0, doc.y, { width: W });
      doc.moveDown(2.2); const sy = doc.y;
      [['Patient / guardian (signature, name, relation)', L0], ['Witness (signature, name)', 300]].forEach(([l, x]) => { doc.moveTo(x, sy).lineTo(x + 230, sy).strokeColor('#333').lineWidth(0.6).stroke(); doc.fontSize(8.5).fillColor('#333').text(l, x, sy + 3, { width: 230 }); });
      doc.y = sy + 22; doc.x = L0;
    }
    // signature
    room(90); doc.moveDown(2.2);
    const d = s.doctorId ? ctx.doctors().find((x) => x.id === s.doctorId) : null;
    const sy = doc.y, sx = 340;
    doc.moveTo(sx, sy).lineTo(L0 + W, sy).strokeColor('#333').lineWidth(0.6).stroke();
    doc.fillColor('#000').fontSize(10); T(d ? d.name.en : s.by || '', sx, sy + 4, { width: L0 + W - sx, bold: true });
    doc.font('Helvetica').fontSize(9);
    if (d && d.degrees) T(d.degrees, sx, doc.y, { width: L0 + W - sx });
    if (d && d.nmc) doc.text(`NMC No. ${d.nmc}`, sx, doc.y, { width: L0 + W - sx });
    if (s.status === 'final' && s.finalAt) doc.fillColor('#555').text(`Finalised ${BS.when(s.finalAt, 'en')}`, sx, doc.y, { width: L0 + W - sx });
    doc.x = L0;
    if ((s.amendments || []).length) {
      doc.moveDown(1); room(30);
      doc.fillColor('#9b1c1c').font('Helvetica-Bold').fontSize(9).text('Amendments', L0, doc.y, { width: W });
      doc.font('Helvetica').fillColor('#333');
      s.amendments.forEach((x) => { room(14); T(`Amended on ${BS.when(x.at, 'en')} by ${x.by}: ${x.reason}`, L0, doc.y, { width: W }); });
    }
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (s.status !== 'final') { doc.save(); doc.rotate(-30, { origin: [300, 420] }).fontSize(90).fillColor('#e0e0e0').opacity(0.5).text('DRAFT', 80, 380, { lineBreak: false }); doc.restore(); doc.opacity(1); }
      doc.page.margins.bottom = 0;
      doc.fontSize(7.5).fillColor('#666').font('Helvetica').text(`${ad.ipNo} · ${ad.hn} · NIKO Hospital.${range.count > 1 ? `  Page ${i - range.start + 1} of ${range.count}` : ''}`, L0, 792, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  }

  // ------------------------------------------------ pharmacy: orders
  // Pharmacy staff see the active medicine orders of admitted patients (identity, bed, allergies, the order) — nothing else.
  app.get('/api/i/pharmacy/orders', guard((a) => acc.seesAll(a) || acc.activeStaff(a, 'pharmacy'), 'Only pharmacy staff can see this'), (req, res) => {
    const t = now();
    res.json(admissions.filter((x) => x.status === 'admitted').map((ad) => ({
      admissionId: ad.id, ipNo: ad.ipNo, hpatientId: ad.hpatientId, hn: ad.hn, name: ad.name, age: ad.age, sex: ad.sex, bedName: (bedById(ad.bedId) || {}).name || '', allergies: ad.allergies || '',
      orders: orders.filter((o) => o.admissionId === ad.id && o.type === 'medicine' && isActive(o, t)).map((o) => ({ id: o.id, drug: o.drug, dose: o.dose, route: o.route, freq: o.freq, start: o.start, stop: effectiveStop(o), by: o.by })),
    })).filter((x) => x.orders.length));
  });

  // --------------------------------------------------- for other modules
  const ipdApi = {
    wardStaff, bedDesk, deskSide,
    // admissions of a register patient, as the given person may see them (null = nothing)
    forPatient(hpatientId, a, isOwner) {
      return admissions.filter((x) => x.hpatientId === hpatientId).slice().reverse().map((ad) => {
        const fin = ad.summary && ad.summary.status === 'final';
        if (isOwner) return { id: ad.id, ipNo: ad.ipNo, admittedAt: ad.admittedAt, dischargedAt: ad.dischargedAt || '', status: ad.status, doctorName: doctorName(ad.doctorId), summary: fin ? { type: ad.summary.type, finalAt: ad.summary.finalAt, followUp: ad.summary.followUp || '', followUpAd: ad.summary.followUpAd || '', amended: (ad.summary.amendments || []).length } : null };
        if (wardStaff(a)) return Object.assign(wardView(ad), { summary: ad.summary ? { status: ad.summary.status, type: ad.summary.type, finalAt: ad.summary.finalAt || '', finalDx: ad.summary.finalDx || '' } : null });
        if (deskSide(a)) return deskView(ad);
        return null;
      }).filter(Boolean);
    },
    openFor(hpatientId) { const ad = admissions.find((x) => x.hpatientId === hpatientId && x.status === 'admitted'); return ad ? { id: ad.id, ipNo: ad.ipNo, bedName: (bedById(ad.bedId) || {}).name || '' } : null; },
    overview(a) {
      if (!bedDesk(a)) return {};
      const active = beds.filter((b) => b.active !== false), out = { ipBeds: active.length, ipOccupied: active.filter((b) => occupant(b.id)).length };
      if (!wardStaff(a)) return out;
      const t = now(), open = admissions.filter((x) => x.status === 'admitted');
      out.ipOverdue = open.reduce((n, ad) => n + overdueCount(ad, t), 0);
      out.ipDrafts = admissions.filter((x) => x.summary && x.summary.status === 'draft').length;
      out.ipNews5 = open.filter((ad) => { const v = latestVitals(ad.id); return v && v.news && v.news.score >= 5; }).length;
      return out;
    },
    readVitals, scored,
    // Phase 6 (lab portal): lab tests of an admitted patient go on the admission's charges (billed on the final bill).
    // The lab portal checks who may do it; here only that the stay is open and the final bill is not made yet.
    addCharge(admissionId, item, a) {
      const ad = admById(admissionId);
      if (!ad) return { status: 404, error: 'Admission not found' };
      if (ad.status !== 'admitted') return { status: 409, error: 'This patient is discharged; bill the tests at the counter' };
      if (runningBill(ad).finalBill) return { status: 409, error: 'The final bill is made. Bill the tests normally.' };
      const qty = Math.round(Number(item.qty || 1) * 1000) / 1000, rate = Number(item.rate);
      if (!(qty > 0) || !(rate >= 0)) return { status: 400, error: 'Check the rate' };
      const c = { id: rid('CH'), admissionId: ad.id, at: now(), priceId: item.priceId || '', code: item.code || '', name: line(item.name, 160), category: 'Lab', qty, rate: R(P(rate)), amount: R(Math.round(qty * P(rate))), by: acc.displayName(a), byId: a.id, lisRef: item.lisRef || '' };
      charges.push(c); save.charges();
      audit(a.email, 'charge', `${ad.ipNo} ${c.name} x${qty} ${c.amount} (lab)`);
      return { charge: chargeView(c), ipNo: ad.ipNo };
    },
    // Today's open investigation orders of admitted patients (identity, bed and the order text only).
    investigationOrders(day) {
      const t = now();
      return orders.filter((o) => o.type === 'investigation' && !o.struck && isActive(o, t) && (!day || nepalDayOf(o.at) === day || nepalDayOf(o.start || o.at) === day)).map((o) => {
        const ad = admById(o.admissionId);
        if (!ad || ad.status !== 'admitted') return null;
        return { id: o.id, at: o.at, text: o.text, by: o.by, admissionId: ad.id, ipNo: ad.ipNo, hpatientId: ad.hpatientId, hn: ad.hn, name: ad.name, age: ad.age, sex: ad.sex, bedName: (bedById(ad.bedId) || {}).name || '' };
      }).filter(Boolean);
    },
    admissionOf(hpatientId) { const ad = admissions.find((x) => x.hpatientId === hpatientId && x.status === 'admitted'); return ad ? { id: ad.id, ipNo: ad.ipNo, bedName: (bedById(ad.bedId) || {}).name || '' } : null; },
  };
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push(ipdApi.overview);
  return ipdApi;
}

module.exports = { mount, wardStaff, bedDesk, deskSide, DISCHARGE, WARDS };
