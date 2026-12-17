// Hospital patient register and the counter (reception) desk: hospital numbers (NH-000001), visits with tokens per
// doctor per day, website bookings marked "arrived", the day's money by payment mode, and the hand-off to the doctor's
// OPD card (the desk visit shows in the doctor's bookings list and the vitals flow into the card).
// Desk staff: Director/owner, and active Counter, Nursing and Management staff. Anyone else gets identity only.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const BS = require('../public/assets/bs.js');

const hpatients = store.read('hpatients', []);
const hvisits = store.read('hvisits', []);
const hseq = store.read('hseq', { hn: 0 });

const DESK_ROLES = ['counter', 'nursing', 'management'];
const TYPES = ['new', 'followup', 'emergency', 'service'];
const SERVICES = ['OPD', 'USG', 'Echo', 'Lab', 'ECG', 'X-ray', 'Other'];
const PAY = ['cash', 'fonepay', 'esewa', 'free', 'credit'];
const SEXES = ['Male', 'Female', 'Other'];
const AUDIT = path.join(store.DATA_DIR, 'counter-audit.log');

const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const nepalDay = (iso) => new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10);
const digits = (s) => String(s || '').replace(/\D/g, '');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').trim();
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

function deskStaff(a) { return acc.seesAll(a) || DESK_ROLES.some((r) => acc.activeStaff(a, r)); }
function managerView(a) { return acc.seesAll(a) || acc.activeStaff(a, 'management'); }
function audit(who, action, id) {
  fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => { /* never block the desk */ });
}
function hnNumber(hn) { const m = /^NH-(\d+)$/.exec(hn || ''); return m ? Number(m[1]) : 0; }
function nextHn() {
  hseq.hn = Math.max(Number(hseq.hn) || 0, ...hpatients.map((p) => hnNumber(p.hn))) + 1;
  store.write('hseq', hseq);
  return `NH-${String(hseq.hn).padStart(6, '0')}`;
}
function ageText(p) { return p && p.age !== '' && p.age != null ? `${p.age} ${p.ageUnit || 'Y'}` : ''; }
function ageFromDob(dobBs, today) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobBs || '');
  if (!m) return null;
  let ad;
  try { ad = BS.toAD(+m[1], +m[2], +m[3]); } catch (_) { return null; }
  const days = Math.floor((Date.parse(today) - Date.parse(ad)) / 864e5);
  if (!(days >= 0) || days > 130 * 366) return null;
  if (days < 31) return { age: String(days), ageUnit: 'D' };
  if (days < 730) return { age: String(Math.floor(days / 30.44)), ageUnit: 'M' };
  return { age: String(Math.floor(days / 365.25)), ageUnit: 'Y' };
}
// What desk staff see of a patient (everything) and what anyone else may see (identity only).
function summary(p) {
  return { id: p.id, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit, sex: p.sex, phone: p.phone, address: p.address, guardian: p.guardian,
    dobBs: p.dobBs || '', note: p.note || '', accountId: p.accountId || '', provisional: !!p.provisional, createdAt: p.createdAt, updatedAt: p.updatedAt };
}
function identity(p) { return { id: p.id, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit, sex: p.sex }; }

function mount(app, ctx) {
  const doctors = () => ctx.doctors().filter((d) => d.visible !== false);
  const doctorById = (id) => doctors().find((d) => d.id === id);
  const deptName = (id) => { const d = (ctx.content().departments || []).find((x) => x.id === id); return d && d.name ? d.name.en : ''; };
  const byPatient = (id) => hpatients.find((p) => p.id === id);
  const save = () => store.write('hpatients', hpatients);
  const saveVisits = () => store.write('hvisits', hvisits);

  function desk(req, res, next) {
    res.set('Cache-Control', 'no-store');
    acc.need(req, res, () => (deskStaff(req.acct) ? next() : res.status(403).json({ error: 'Only the counter desk staff can do this.' })));
  }

  // -------------------------------------------------------- validation
  function readPatient(b, cur) {
    const p = {};
    const has = (k) => b[k] !== undefined;
    if (!cur || has('name')) p.name = clean(b.name, 80);
    if (!cur || has('sex')) p.sex = SEXES.includes(b.sex) ? b.sex : '';
    if (!cur || has('phone')) p.phone = clean(b.phone, 20);
    if (!cur || has('address')) p.address = clean(b.address, 200);
    if (!cur || has('guardian')) p.guardian = clean(b.guardian, 80);
    if (!cur || has('note')) p.note = clean(b.note, 300);
    if (!cur || has('dobBs')) p.dobBs = /^\d{4}-\d{2}-\d{2}$/.test(String(b.dobBs || '')) ? b.dobBs : '';
    if (!cur || has('age') || has('ageUnit')) {
      const age = String(b.age ?? '').replace(/\D/g, '').slice(0, 3);
      p.age = age; p.ageUnit = ['Y', 'M', 'D'].includes(b.ageUnit) ? b.ageUnit : 'Y';
    }
    const m = Object.assign({}, cur || {}, p);
    if (!m.age && m.dobBs) { const x = ageFromDob(m.dobBs, ctx.today()); if (x) Object.assign(p, x); }
    const out = Object.assign({}, cur || {}, p);
    if (out.name.length < 2) return { error: 'Enter the patient’s full name' };
    if (!out.age && !out.dobBs) return { error: 'Enter the age (or date of birth)' };
    if (out.age && Number(out.age) > (out.ageUnit === 'Y' ? 130 : out.ageUnit === 'M' ? 36 : 62)) return { error: 'Check the age' };
    if (!out.sex) return { error: 'Choose the sex' };
    if (out.phone && digits(out.phone).length < 7) return { error: 'Check the phone number' };
    return { p };
  }
  function duplicates(p, exceptId) {
    const ph = digits(p.phone).slice(-10), nm = norm(p.name);
    return hpatients.filter((x) => x.id !== exceptId && (
      (ph.length >= 7 && digits(x.phone).slice(-10) === ph) ||
      (nm && norm(x.name) === nm && (x.ageUnit || 'Y') === (p.ageUnit || 'Y') && Math.abs(Number(x.age) - Number(p.age)) <= 1)));
  }
  function search(q, limit) {
    q = String(q || '').trim().slice(0, 60);
    const list = hpatients.slice().reverse();
    if (!q) return list.slice(0, limit);
    const lq = norm(q), dq = digits(q), hnq = /^(nh-?)?0*(\d+)$/i.exec(q.replace(/\s/g, ''));
    return list.filter((p) => {
      if (hnq && hnNumber(p.hn) === Number(hnq[2])) return true;
      if (lq && norm(p.name).includes(lq)) return true;
      if (dq.length >= 3 && digits(p.phone).includes(dq)) return true;
      return lq && p.hn.toLowerCase().includes(q.toLowerCase());
    }).slice(0, limit);
  }

  // ------------------------------------------------------------ patients
  app.get('/api/c/patients', desk, (req, res) => {
    const list = search(req.query.q, 30);
    res.json(list.map((p) => Object.assign(summary(p), { lastVisit: lastVisit(p.id) })));
  });
  function lastVisit(pid) {
    for (let i = hvisits.length - 1; i >= 0; i--) if (hvisits[i].patientId === pid && hvisits[i].status !== 'cancelled') return hvisits[i].date;
    return '';
  }
  app.post('/api/c/patients', desk, (req, res) => {
    const b = req.body || {};
    const r = readPatient(b, null);
    if (r.error) return res.status(400).json({ error: r.error });
    const dup = duplicates(r.p);
    if (dup.length && !b.force) return res.status(409).json({ error: 'This patient may already be registered.', duplicates: dup.slice(0, 10).map(summary) });
    const p = Object.assign({ id: rid('P'), hn: nextHn() }, r.p, { createdAt: now(), createdBy: acc.displayName(req.acct), updatedAt: now() });
    hpatients.push(p); save();
    audit(req.acct.email, 'register', `${p.id} ${p.hn}`);
    res.json({ ok: true, patient: summary(p) });
  });
  app.get('/api/c/patients/:id', desk, (req, res) => {
    const p = byPatient(req.params.id);
    if (!p) return res.status(404).json({ error: 'Patient not found' });
    const visits = hvisits.filter((v) => v.patientId === p.id).slice().reverse().map(visitView);
    const imaging = ctx.imaging ? ctx.imaging.forPatient(p.id, true) : [];
    const bills = ctx.billing ? ctx.billing.forPatient(p.id) : [];
    res.json({ patient: summary(p), visits, imaging, bills });
  });
  app.patch('/api/c/patients/:id', desk, (req, res) => {
    const p = byPatient(req.params.id);
    if (!p) return res.status(404).json({ error: 'Patient not found' });
    const b = req.body || {};
    const r = readPatient(b, p);
    if (r.error) return res.status(400).json({ error: r.error });
    // Phase 6 fix: the website account is linked and unlinked only through the patient record (lib/records.js
    // link / unlink: shown first, confirmed, audited, unlink by management). This route never changes it.
    if (b.accountId !== undefined && String(b.accountId || '') !== String(p.accountId || '')) return res.status(400).json({ error: 'Link or unlink the website account from the patient record (Dashboard → Patient record).' });
    // an emergency quick registration ("Unknown male ~40") is complete once the desk saves the details
    Object.assign(p, r.p, { updatedAt: now(), updatedBy: acc.displayName(req.acct) }, p.provisional && b.provisional !== true ? { provisional: false, completedAt: now() } : {});
    save();
    audit(req.acct.email, 'edit-patient', p.id);
    res.json({ ok: true, patient: summary(p) });
  });

  // ------------------------------------------------------------- visits
  function visitView(v) {
    const d = v.doctorId ? ctx.doctors().find((x) => x.id === v.doctorId) : null;
    return Object.assign({}, v, { doctorName: d ? d.name.en : '', deptName: deptName(v.dept) });
  }
  function nextToken(doctorId, service, date, exceptId) {
    let max = 0;
    hvisits.forEach((v) => {
      if (v.id === exceptId || v.date !== date) return;
      if (doctorId ? v.doctorId === doctorId : (!v.doctorId && v.service === service)) max = Math.max(max, Number(v.token) || 0);
    });
    // website bookings with a token (visiting specialists) keep their numbers; desk tokens never repeat them
    if (doctorId) ctx.bookings().forEach((b) => { if (b.doctorId === doctorId && b.date === date && b.status !== 'cancelled') max = Math.max(max, Number(b.token) || 0); });
    return max + 1;
  }
  function readVitals(x) {
    if (!isObj(x)) return undefined;
    const v = {};
    ['bp', 'pulse', 'temp', 'spo2', 'weight', 'height'].forEach((k) => { const s = clean(x[k], 12); if (s) v[k] = s; });
    return Object.keys(v).length ? v : undefined;
  }
  app.post('/api/c/visits', desk, (req, res) => {
    const b = req.body || {}, p = byPatient(String(b.patientId || ''));
    if (!p) return res.status(400).json({ error: 'Register or choose the patient first' });
    const date = ctx.today();
    const type = TYPES.includes(b.type) ? b.type : 'new';
    let doc = null;
    if (b.doctorId) { doc = doctorById(String(b.doctorId)); if (!doc) return res.status(400).json({ error: 'Choose a doctor from the list' }); }
    const service = SERVICES.includes(b.service) ? b.service : doc ? 'OPD' : '';
    if (!doc && !service) return res.status(400).json({ error: 'Choose a doctor or a service' });
    const fee = b.fee === '' || b.fee == null ? null : Number(b.fee);
    if (fee !== null && !(fee >= 0 && fee < 1e6)) return res.status(400).json({ error: 'Check the fee' });
    let booking = null;
    if (b.bookingCode) {
      booking = ctx.bookings().find((x) => x.code === String(b.bookingCode).trim().toUpperCase());
      if (!booking) return res.status(400).json({ error: 'Website booking not found' });
      if (booking.hvisitId && hvisits.some((v) => v.id === booking.hvisitId && v.status !== 'cancelled')) return res.status(409).json({ error: 'This booking is already registered at the desk' });
    }
    // a booking token (visiting specialist) is kept if no desk visit used that number yet
    let token = 0;
    const bt = booking && doc && booking.doctorId === doc.id && booking.date === date ? Number(booking.token) || 0 : 0;
    if (bt && !hvisits.some((v) => v.date === date && v.doctorId === doc.id && Number(v.token) === bt)) token = bt;
    if (!token) token = nextToken(doc ? doc.id : '', service, date);
    const v = {
      id: rid('V'), patientId: p.id, hn: p.hn, date, at: now(), type, doctorId: doc ? doc.id : '', dept: doc ? doc.dept || '' : clean(b.dept, 40),
      service, token, fee, payMode: PAY.includes(b.payMode) ? b.payMode : (fee ? 'cash' : 'free'), reason: clean(b.reason, 300), vitals: readVitals(b.vitals),
      bookingCode: booking ? booking.code : undefined, status: 'waiting', by: acc.displayName(req.acct),
    };
    // Phase 4: the fee is a bill (billing is where the money is counted). Made before the visit is kept, so a refused
    // bill (e.g. nursing staff cannot take money) leaves no visit behind.
    if (ctx.billing) {
      v.billing = 1;
      const r = ctx.billing.forVisit(Object.assign({}, v, { doctorName: doc ? doc.name.en : '' }), req.acct);
      if (r.error) return res.status(r.status || 400).json({ error: r.error });
      if (r.bill) { v.billId = r.bill.id; v.billNo = r.bill.no; }
    }
    hvisits.push(v); saveVisits();
    if (booking) {
      booking.status = 'arrived'; booking.hvisitId = v.id; booking.hpatientId = p.id;
      booking.history = Array.isArray(booking.history) ? booking.history : [];
      booking.history.push({ at: now(), action: `arrived at the desk (${acc.displayName(req.acct)})`, status: 'arrived' });
      if (booking.opdPatientId && doc && booking.doctorId === doc.id) { p.opdIds = Object.assign({}, p.opdIds, { [doc.id]: booking.opdPatientId }); save(); }
      ctx.saveBookings();
    }
    if (doc && p.opdIds && p.opdIds[doc.id] && ctx.opd && ctx.opd.touch) ctx.opd.touch(doc.id, p.opdIds[doc.id]);
    audit(req.acct.email, 'visit', `${v.id} ${p.hn} ${v.doctorId || v.service} #${token}`);
    res.json({ ok: true, visit: visitView(v), patient: summary(p) });
  });
  app.patch('/api/c/visits/:id', desk, (req, res) => {
    const v = hvisits.find((x) => x.id === req.params.id);
    if (!v) return res.status(404).json({ error: 'Visit not found' });
    const b = req.body || {};
    if (b.status !== undefined) { if (!['waiting', 'seen', 'cancelled'].includes(b.status)) return res.status(400).json({ error: 'Unknown status' }); v.status = b.status; }
    const feeWas = v.fee, modeWas = v.payMode;
    if (b.fee !== undefined) { const fee = b.fee === '' || b.fee == null ? null : Number(b.fee); if (fee !== null && !(fee >= 0 && fee < 1e6)) return res.status(400).json({ error: 'Check the fee' }); v.fee = fee; }
    if (b.payMode !== undefined && PAY.includes(b.payMode)) v.payMode = b.payMode;
    if ((v.fee !== feeWas || v.payMode !== modeWas) && (v.billing || v.billId)) {
      // a billed visit's money is on its bill, which is never edited: cancel the bill (management) and bill again
      if (v.billId) { v.fee = feeWas; v.payMode = modeWas; return res.status(409).json({ error: `The fee is on bill ${v.billNo || ''}. To change it, management cancels that bill and a new bill is made.` }); }
      if (ctx.billing) {
        const r = ctx.billing.forVisit(Object.assign({}, v, { doctorName: v.doctorId ? (ctx.doctors().find((x) => x.id === v.doctorId) || { name: { en: '' } }).name.en : '' }), req.acct);
        if (r.error) { v.fee = feeWas; v.payMode = modeWas; return res.status(r.status || 400).json({ error: r.error }); }
        if (r.bill) { v.billId = r.bill.id; v.billNo = r.bill.no; }
      }
    }
    if (b.vitals !== undefined) v.vitals = readVitals(b.vitals);
    if (b.reason !== undefined) v.reason = clean(b.reason, 300);
    if (b.type !== undefined && TYPES.includes(b.type)) v.type = b.type;
    if (b.doctorId !== undefined && b.doctorId !== v.doctorId) {
      const doc = b.doctorId ? doctorById(String(b.doctorId)) : null;
      if (b.doctorId && !doc) return res.status(400).json({ error: 'Choose a doctor from the list' });
      v.doctorId = doc ? doc.id : ''; v.dept = doc ? doc.dept || '' : v.dept;
      if (doc) v.service = 'OPD';
      v.token = nextToken(v.doctorId, v.service, v.date, v.id); // a new doctor means a new place in that doctor's queue
    }
    v.updatedAt = now(); v.updatedBy = acc.displayName(req.acct);
    saveVisits();
    const p = byPatient(v.patientId);
    if (p && v.doctorId && p.opdIds && p.opdIds[v.doctorId] && ctx.opd && ctx.opd.touch) ctx.opd.touch(v.doctorId, p.opdIds[v.doctorId]);
    audit(req.acct.email, `visit-${b.status || 'edit'}`, v.id);
    res.json({ ok: true, visit: visitView(v) });
  });

  app.get('/api/c/today', desk, (req, res) => {
    const date = ymd(req.query.date) ? req.query.date : ctx.today();
    const visits = hvisits.filter((v) => v.date === date).map((v) => { const p = byPatient(v.patientId); return Object.assign(visitView(v), { patient: p ? summary(p) : null }); });
    const linked = new Set(hvisits.filter((v) => v.bookingCode && v.status !== 'cancelled').map((v) => v.bookingCode));
    const bookings = ctx.bookings().filter((b) => b.date === date && !linked.has(b.code) && !['cancelled', 'done', 'no-show'].includes(b.status))
      .map((b) => ({ code: b.code, name: b.name, age: b.age, gender: b.gender, phone: b.phone, doctorId: b.doctorId, doctorName: b.doctorName, time: b.time, token: b.token || '', status: b.status, reason: b.reason }));
    res.json({ date, today: ctx.today(), visits, bookings, registered: hpatients.filter((p) => nepalDay(p.createdAt) === date).length });
  });

  function daySummary(date) {
    const vs = hvisits.filter((v) => v.date === date && v.status !== 'cancelled');
    const byDoctor = {}, byService = {}, byType = {}, money = {};
    vs.forEach((v) => {
      const key = v.doctorId || '';
      if (key) {
        const d = ctx.doctors().find((x) => x.id === key);
        const o = byDoctor[key] || (byDoctor[key] = { id: key, name: d ? d.name.en : key, count: 0, new: 0, followup: 0, waiting: 0 });
        o.count += 1; if (v.type === 'new') o.new += 1; if (v.type === 'followup') o.followup += 1; if (v.status === 'waiting') o.waiting += 1;
      }
      byService[v.service || 'Other'] = (byService[v.service || 'Other'] || 0) + 1;
      byType[v.type] = (byType[v.type] || 0) + 1;
      // Visits saved before billing (no bill, no billing mark) still count their fee the old way, for their own day.
      // Every later fee is a bill, counted below from billing only, so no rupee is counted twice.
      if (v.billing || v.billId) return;
      const m = money[v.payMode || 'cash'] || (money[v.payMode || 'cash'] = { count: 0, amount: 0 });
      m.count += 1; m.amount += Number(v.fee) || 0;
    });
    let billing = null;
    if (ctx.billing) {
      billing = ctx.billing.dayMoney(date);
      Object.keys(billing.money).forEach((k) => { const m = money[k] || (money[k] = { count: 0, amount: 0 }); m.count += billing.money[k].count; m.amount = Math.round((m.amount + billing.money[k].amount) * 100) / 100; });
    }
    let labOpen = null;
    try { labOpen = (ctx.opd ? ctx.opd.labOrders().filter((o) => o.status === 'pending').length : 0) + store.read('labOrders', []).filter((o) => !['done', 'cancelled'].includes(o.status)).length; } catch (_) { /* optional */ }
    return {
      date, visits: vs.length, cancelled: hvisits.filter((v) => v.date === date && v.status === 'cancelled').length,
      waiting: vs.filter((v) => v.status === 'waiting').length, registered: hpatients.filter((p) => nepalDay(p.createdAt) === date).length,
      byDoctor: Object.values(byDoctor).sort((a, b) => b.count - a.count), byService, byType, money, billing,
      total: Math.round(Object.values(money).reduce((s, x) => s + x.amount * 100, 0)) / 100, labOpen, imaging: ctx.imaging ? ctx.imaging.countForDate(date) : null,
    };
  }
  app.get('/api/c/summary', desk, (req, res) => {
    if (!managerView(req.acct)) return res.status(403).json({ error: 'Only the Director, owner or management can see the day summary.' });
    res.json(daySummary(ymd(req.query.date) ? req.query.date : ctx.today()));
  });
  app.get('/api/c/register.csv', desk, (req, res) => {
    if (!managerView(req.acct)) return res.status(403).json({ error: 'Not allowed' });
    const date = ymd(req.query.date) ? req.query.date : ctx.today();
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
    const cols = ['Date (BS)', 'Date (AD)', 'Time', 'HN', 'Name', 'Age', 'Sex', 'Phone', 'Address', 'Type', 'Doctor', 'Service', 'Token', 'Fee', 'Pay mode', 'Status', 'Booking', 'Reason', 'Entered by'];
    const rows = hvisits.filter((v) => v.date === date).map((v) => {
      const p = byPatient(v.patientId) || {}, vv = visitView(v);
      return [BS.date(v.date, 'en'), v.date, new Date(Date.parse(v.at) + 345 * 60e3).toISOString().slice(11, 16), v.hn, p.name, ageText(p), p.sex, p.phone, p.address, v.type, vv.doctorName, v.service, v.token, v.fee ?? '', v.payMode, v.status, v.bookingCode || '', v.reason, v.by].map(q).join(',');
    });
    audit(req.acct.email, 'register-csv', date);
    res.type('text/csv').attachment(`visit-register-${date}.csv`).send(`﻿${[cols.map(q).join(','), ...rows].join('\n')}`);
  });
  app.get('/api/c/meta', desk, (req, res) => {
    const c = ctx.content(), k = isObj(c.counter) ? c.counter : {}, h = c.hospital || {};
    const fee = (x) => (Number(x) > 0 ? Number(x) : '');
    res.json({
      today: ctx.today(), me: { name: acc.displayName(req.acct), summary: managerView(req.acct), manager: managerView(req.acct), cashier: !!(ctx.billing && ctx.billing.cashier(req.acct)) },
      billing: !!ctx.billing, payModes2: ['cash', 'fonepay', 'esewa', 'card', 'bank'],
      doctors: doctors().map((d) => ({ id: d.id, name: d.name.en, dept: d.dept || '', deptName: deptName(d.dept), title: (d.title && d.title.en) || '' })).sort((a, b) => a.name.localeCompare(b.name)),
      departments: (c.departments || []).map((d) => ({ id: d.id, name: d.name ? d.name.en : d.id })),
      services: SERVICES, payModes: PAY, types: TYPES,
      fees: { new: fee(k.feeNew), followup: fee(k.feeFollowup), emergency: fee(k.feeEmergency) },
      hospital: { name: (h.name && h.name.en) || 'NIKO Hospital Pvt. Ltd.', nameNe: (h.name && h.name.ne) || '', address: (h.address && h.address.en) || '', phones: [h.phone24].concat(h.phones || []).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i), email: h.email || '', logo: h.logo || 'img/logo.png' },
    });
  });

  // ------------------------------------------------- doctor OPD hand-off
  const todaysFor = (doctorId) => hvisits.filter((v) => v.date === ctx.today() && v.doctorId === doctorId && v.status !== 'cancelled');
  function intakeOf(v, p) {
    const vt = v.vitals || {};
    return { date: v.date, at: v.at, by: v.by, data: { name: p.name, age: ageText(p), sex: p.sex, phone: p.phone, address: p.address, cc: v.reason, bp: vt.bp || '', pulse: vt.pulse || '', spo2: vt.spo2 || '', temp: vt.temp || '', weight: vt.weight || '', height: vt.height || '' } };
  }
  const deskApi = {
    // Today's desk visits for a doctor that did not come through a website booking (those are already in the list).
    appointments(doctorId) {
      return todaysFor(doctorId).filter((v) => v.status === 'waiting' && !v.bookingCode).map((v) => {
        const p = byPatient(v.patientId) || {};
        return { id: v.id, token: `#${v.token}`, date: v.date, time: `Desk token ${v.token}`, name: p.name || '', age: ageText(p), phone: p.phone || '', complaint: v.reason || '', status: 'confirmed', patientId: (p.opdIds && p.opdIds[doctorId]) || '', intake: intakeOf(v, p), desk: true };
      });
    },
    isVisit(id) { return hvisits.some((v) => v.id === id); },
    // The doctor finished (or cancelled) a desk visit from the OPD bookings list.
    opdDone(visitId, doctorId, status, opdPatientId, who) {
      const v = hvisits.find((x) => x.id === visitId && x.doctorId === doctorId);
      if (!v) return false;
      const map = { completed: 'seen', cancelled: 'cancelled', pending: 'waiting', confirmed: 'waiting' };
      if (map[status]) v.status = map[status];
      v.updatedAt = now(); v.updatedBy = who || 'OPD';
      saveVisits();
      const p = byPatient(v.patientId);
      if (p && opdPatientId) { p.opdIds = Object.assign({}, p.opdIds, { [doctorId]: opdPatientId }); save(); }
      audit(`opd:${who || doctorId}`, `visit-${v.status}`, v.id);
      return true;
    },
    // A website booking that was registered at the desk was completed in the OPD.
    bookingDone(code, doctorId, status, opdPatientId) {
      const v = hvisits.find((x) => x.bookingCode === code && x.doctorId === doctorId && x.status !== 'cancelled');
      if (!v) return;
      if (status === 'completed' && v.status === 'waiting') { v.status = 'seen'; v.updatedAt = now(); saveVisits(); }
      const p = byPatient(v.patientId);
      if (p && opdPatientId) { p.opdIds = Object.assign({}, p.opdIds, { [doctorId]: opdPatientId }); save(); }
    },
    linkedPatient(doctorId, opdPatientId) { return hpatients.find((p) => p.opdIds && p.opdIds[doctorId] === opdPatientId) || null; },
    // What the desk typed today for a linked OPD patient who is waiting (the shape opd.html applyIntake() expects).
    intakeFor(doctorId, opdPatientId) {
      const p = deskApi.linkedPatient(doctorId, opdPatientId); if (!p) return null;
      const v = todaysFor(doctorId).filter((x) => x.patientId === p.id && x.status === 'waiting').pop();
      return v ? intakeOf(v, p) : null;
    },
    // Fields for the doctor's patient index: today's desk queue (opd.html "registered at the desk today").
    indexIntake(doctorId) {
      const out = {};
      todaysFor(doctorId).forEach((v) => {
        const p = byPatient(v.patientId), pid = p && p.opdIds && p.opdIds[doctorId];
        if (!pid) return;
        out[pid] = { intakeDate: v.date, intakeAt: v.at, intakeBy: v.by || '', intakePending: v.status === 'waiting' };
      });
      return out;
    },
    // The doctor saved the card of a linked patient: today's waiting desk visit is seen.
    opdSaved(doctorId, opdPatientId) {
      const p = deskApi.linkedPatient(doctorId, opdPatientId); if (!p) return;
      const v = todaysFor(doctorId).filter((x) => x.patientId === p.id && x.status === 'waiting').pop();
      if (v) { v.status = 'seen'; v.updatedAt = now(); v.updatedBy = 'OPD'; saveVisits(); }
    },
    // identity-only lookups for other modules (USG / Echo report patient picker)
    lookup(q) { return search(q, 20).map(identity); },
    // read only: the whole register, oldest first (type-ahead suggestions, lib/suggest.js)
    all: () => hpatients,
    patient(id) { const p = byPatient(id); return p ? Object.assign(identity(p), { phone: p.phone, address: p.address || '', accountId: p.accountId || '', guardian: p.guardian || '', provisional: !!p.provisional }) : null; },
    // Phase 5 (ward, emergency, patient record)
    full(id) { const p = byPatient(id); return p ? summary(p) : null; },
    // Phase 7 queue screen: a day's visits (token, doctor / service, status) and the patient's name for initials only
    visitsOn(date) { return hvisits.filter((v) => v.date === date).map((v) => { const p = byPatient(v.patientId); return { id: v.id, token: Number(v.token) || 0, doctorId: v.doctorId || '', service: v.service || '', dept: v.dept || '', status: v.status, name: p ? p.name : '' }; }); },
    visitsOf(id) { return hvisits.filter((v) => v.patientId === id).slice().reverse().map(visitView); },
    audit,
    // Emergency quick registration: name may be "Unknown male ~40"; flagged provisional until the desk completes it.
    quickRegister(b, a) {
      const name = clean(b.name, 80), sex = SEXES.includes(b.sex) ? b.sex : '', age = String(b.age ?? '').replace(/\D/g, '').slice(0, 3);
      if (name.length < 2) return { error: 'Type a name, or “Unknown male ~40”' };
      if (!sex) return { error: 'Choose the sex' };
      if (!age || Number(age) > 130) return { error: 'Type the approximate age in years' };
      const p = { id: rid('P'), hn: nextHn(), name, age, ageUnit: ['Y', 'M', 'D'].includes(b.ageUnit) ? b.ageUnit : 'Y', sex, phone: clean(b.phone, 20), address: clean(b.address, 200), guardian: clean(b.guardian, 80), note: '', dobBs: '',
        provisional: true, createdAt: now(), createdBy: acc.displayName(a), updatedAt: now() };
      hpatients.push(p); save();
      audit(a.email, 'register-provisional', `${p.id} ${p.hn}`);
      return { patient: summary(p) };
    },
    // Phase 6: the lab portal's reception registers walk-in lab patients in this same register (same checks, same
    // duplicate warning, same audit) — there is no second patient list.
    register(b, a) {
      const r = readPatient(b || {}, null);
      if (r.error) return { status: 400, error: r.error };
      const dup = duplicates(r.p);
      if (dup.length && !(b || {}).force) return { status: 409, error: 'This patient may already be registered.', duplicates: dup.slice(0, 10).map(summary) };
      const p = Object.assign({ id: rid('P'), hn: nextHn() }, r.p, { createdAt: now(), createdBy: acc.displayName(a), updatedAt: now() });
      hpatients.push(p); save();
      audit(a.email, 'register', `${p.id} ${p.hn} (lab)`);
      return { patient: summary(p) };
    },
    // Link a register entry to a website patient account (desk staff); unlink only by management. Audited.
    setAccount(id, accountId, a) {
      const p = byPatient(id); if (!p) return { status: 404, error: 'Patient not found' };
      const was = p.accountId || '';
      if (!accountId && was && !managerView(a)) return { status: 403, error: 'Only the Director, owner or management can unlink the patient’s account.' };
      p.accountId = accountId || ''; p.updatedAt = now(); p.updatedBy = acc.displayName(a); save();
      audit(a.email, accountId ? 'link-account' : 'unlink-account', `${p.hn} ${accountId || was}`);
      return { patient: summary(p) };
    },
    // register entries linked to a patient's website account (their bills)
    forAccount(accountId) { return accountId ? hpatients.filter((p) => p.accountId === accountId).map((p) => p.id) : []; },
    overview(a) {
      if (!deskStaff(a)) return {};
      const t = ctx.today();
      return { deskRegistered: hpatients.filter((p) => nepalDay(p.createdAt) === t).length, deskWaiting: hvisits.filter((v) => v.date === t && v.status === 'waiting').length };
    },
    deskStaff,
  };
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push(deskApi.overview);
  return deskApi;
}

module.exports = { mount, deskStaff };
