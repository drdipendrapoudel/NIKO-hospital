// Doctor share (Phase 7): each doctor's cut of consultations, procedures and reports, worked out from the bills —
// the bills are the single source of truth, nothing is copied. Stores: `shareRules` (rule sets) and `sharePayouts`.
//
// Rules: a rule set has an "effective from" date (AD; shown in BS) and is never edited — a change is a new set, so a
// statement of an earlier period still uses the rules that applied then. The default set (doctorId '') applies to every
// doctor; a doctor's own set overrides it category by category and item by item. A rule is { type: 'pct' | 'fixed',
// value, basis: 'billed' | 'collected' }: percent of the amount, or a fixed rupee amount per item (× quantity).
// Which set applies to an item: the latest set (default, and the doctor's own) whose date is on or before the bill date.
// Priority: doctor's rule for the price-list item > doctor's category rule > default item rule > default category rule.
//
// Whose item: (1) the doctor picked on the bill item (cashier) or named on a ward charge; (2) lab tests → the in-house
// doctor who referred the lab order (lab number on the bill / charge); (3) a desk visit bill → the visit's doctor;
// (4) USG / Echo (and ECG / X-ray when the Director has made those report kinds, ids "ecg" / "xray") → the doctor who
// reported that patient's report of that kind that day; (5) an in-patient final bill →
// the consultant. Pharmacy and deposits are never shared.
// No double pay with the lab: a lab test referred by an in-house doctor who already gets lab commission in the lab
// portal (Reports → Commission, feature "Doctor commission (lab)" on and a % set for that doctor) is listed with share
// 0 and "paid in lab commission" — the lab portal pays it, this statement does not.
//
// Money (paisa, whole numbers): an item's base is its amount less its part of the bill discount (pro-rated by amount,
// the last paisa to the largest item). Events: billed basis → + base on the bill date; − refunds (pro-rated by each
// item's part of the bill total) on the refund date; a cancelled bill takes back whatever is left on the cancel date.
// Collected basis → + each payment (pro-rated) on its date, − each refund. A statement holds the events dated inside
// its period. Paying a period locks it: an event saved after the payout that is dated inside the paid period moves to
// the day after the period (it becomes an adjustment of the next statement), so a paid statement never changes.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const labpdf = require('./labpdf');
const BS = require('../public/assets/bs.js');

const CATS = ['Consultation', 'Procedure', 'USG', 'Echo', 'ECG', 'Lab referral', 'IPD visit', 'OT/surgery', 'Other'];
const MODES = ['cash', 'bank', 'fonepay', 'esewa', 'cheque'];
const AUDIT = path.join(store.DATA_DIR, 'share-audit.log');
const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const nepalDay = (iso) => new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10);
const P = (x) => Math.round((Number(x) || 0) * 100 + 1e-7);
const R = (p) => Math.round(p) / 100;
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }

// bill item category → the report kind whose reporting doctor the item belongs to
const IMG_KIND = { USG: 'usg', Echo: 'echo', ECG: 'ecg', 'X-ray': 'xray' };
function manager(a) { return acc.seesAll(a) || acc.activeStaff(a, 'management'); }
// a bill item's category → the share category
function shareCat(item, bill) {
  const c = item.category;
  if (c === 'Pharmacy' || bill.kind === 'advance' || bill.kind === 'pharmacy' || bill.kind === 'client') return null;
  if (c === 'Consultation') return bill.admissionId ? 'IPD visit' : 'Consultation';
  if (c === 'Procedure') return /\b(OT|surgery|surgical|operation|theatre|theater)\b/i.test(item.name || '') ? 'OT/surgery' : 'Procedure';
  if (c === 'USG' || c === 'Echo' || c === 'ECG') return c;
  if (c === 'Lab') return 'Lab referral';
  return 'Other';
}
// split total (paisa) over weights, whole paisa, the remainder to the largest weights
function split(totalP, weights) {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!sum || !totalP) return weights.map(() => 0);
  const raw = weights.map((w) => (totalP * w) / sum), out = raw.map(Math.floor);
  let left = totalP - out.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), weights[i], i]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k][2]] += 1;
  return out;
}
function readRule(x) {
  if (!x || typeof x !== 'object') return null;
  const type = x.type === 'fixed' ? 'fixed' : x.type === 'pct' ? 'pct' : null;
  if (!type) return null;
  const v = Number(x.value);
  if (!(v >= 0) || (type === 'pct' && v > 100) || v > 1e6) return { error: 'Check the share: a percent is 0–100, a fixed amount is in rupees' };
  return { type, value: type === 'fixed' ? R(P(v)) : Math.round(v * 100) / 100, basis: x.basis === 'collected' ? 'collected' : 'billed' };
}

function mount(app, ctx) {
  const sets = store.read('shareRules', []);
  const payouts = store.read('sharePayouts', []);
  const saveSets = () => store.write('shareRules', sets);
  const savePayouts = () => store.write('sharePayouts', payouts);
  const doctors = () => ctx.doctors();
  const docName = (id) => { const d = doctors().find((x) => x.id === id); return d ? d.name.en : id; };

  function need(test, msg) { return (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg }))); }; }
  const mgr = need(manager, 'Only the Director, owner or management can do this.');
  const anyDoc = need((a) => manager(a) || acc.isDoctor(a), 'Only doctors and management can see share statements.');
  // a doctor sees only their own statement
  function docFor(req, res) {
    const a = req.acct, want = String(req.query.doctor || req.params.doctor || '');
    if (manager(a)) { if (!doctors().some((d) => d.id === want)) { res.status(400).json({ error: 'Choose the doctor' }); return null; } return want; }
    if (want && want !== a.doctorId) { res.status(403).json({ error: 'You can see only your own statement.' }); return null; }
    return a.doctorId;
  }

  // ------------------------------------------------------------ rules
  function setFor(doctorId, date) {
    return sets.filter((s) => s.doctorId === doctorId && s.from <= date).sort((x, y) => (x.from === y.from ? (x.at < y.at ? -1 : 1) : x.from < y.from ? -1 : 1)).pop() || null;
  }
  function ruleFor(doctorId, cat, priceId, date) {
    const own = setFor(doctorId, date), def = setFor('', date);
    return (own && priceId && own.items[priceId]) || (own && own.cats[cat]) || (def && priceId && def.items[priceId]) || (def && def.cats[cat]) || null;
  }

  // ------------------------------------------------------- attribution
  function labOrder(labNo) { return labNo && ctx.lis ? ctx.lis.S.orders.find((o) => o.labNo === labNo) : null; }
  function labCommissionPays(doctorId) {
    if (!ctx.lis || (ctx.feature && !(ctx.feature('lab') && ctx.feature('labCommission')))) return false;
    return Number(((ctx.lis.M || {}).inhouseCommission || {})[doctorId]) > 0;
  }
  // every share-able item of every bill: [{ bill, item, idx, doctorId, why, cat, lab }]
  function attribute() {
    const visits = store.read('hvisits', []), adms = store.read('admissions', []), imaging = store.read('imaging', []);
    const visitDoc = {}; visits.forEach((v) => { if (v.doctorId) visitDoc[v.id] = v.doctorId; });
    const admDoc = {}; adms.forEach((a) => { admDoc[a.id] = a.doctorId || ''; });
    // USG / Echo reports with a reporting doctor, by patient + day + kind (each report claims one bill item)
    const imgKey = (hp, d, k) => `${hp}|${d}|${k}`, imgLeft = {};
    imaging.forEach((r) => { if (r.hpatientId && r.reportedByDoctorId && !r.deletedAt) { const k = imgKey(r.hpatientId, r.date, r.kind); (imgLeft[k] = imgLeft[k] || []).push(r.reportedByDoctorId); } });
    const out = [];
    const bills = ctx.billing ? ctx.billing.all() : [];
    bills.forEach((b) => {
      (b.items || []).forEach((it, idx) => {
        const cat = shareCat(it, b); if (!cat) return;
        let doctorId = '', why = '', lab = null;
        if (it.doctorId) { doctorId = it.doctorId; why = 'picked on the bill'; }
        else if (it.category === 'Lab') {
          const o = labOrder(it.lisRef || b.lisRef);
          if (o && o.refDoctor && o.refDoctor.kind === 'inhouse') { doctorId = o.refDoctor.id; why = `referred lab ${o.labNo}`; lab = o.labNo; }
        }
        if (!doctorId && b.visitId && visitDoc[b.visitId] && it.category !== 'Lab') { doctorId = visitDoc[b.visitId]; why = 'desk visit'; }
        if (!doctorId && IMG_KIND[it.category] && b.hpatientId) {
          const k = imgKey(b.hpatientId, b.date, IMG_KIND[it.category]);
          if (imgLeft[k] && imgLeft[k].length) { doctorId = imgLeft[k].shift(); why = 'reported the scan'; }
        }
        if (!doctorId && b.admissionId && admDoc[b.admissionId] && it.category !== 'Lab') { doctorId = admDoc[b.admissionId]; why = 'consultant of the admission'; }
        if (!doctorId) return;
        out.push({ bill: b, item: it, idx, doctorId, why, cat, lab });
      });
    });
    return out;
  }

  // the dated money events of one attributed item (paisa), for its rule's basis
  function events(x, basis) {
    const b = x.bill, items = b.items || [];
    const amounts = items.map((i) => P(i.amount));
    const disc = split(P(b.discount), amounts);
    const nets = amounts.map((a, i) => a - disc[i]);
    const base = nets[x.idx], ev = [];
    const share = (amtP) => split(amtP, nets)[x.idx];
    const cancelRefund = (r) => /^Bill cancelled:/.test(r.reason || '');
    if (basis === 'collected') {
      (b.payments || []).forEach((p) => ev.push({ at: p.at, date: nepalDay(p.at), amt: share(P(p.amount)), what: p.mode === 'advance' ? 'deposit applied' : `paid (${p.mode})` }));
      (b.refunds || []).forEach((r) => ev.push({ at: r.at, date: nepalDay(r.at), amt: -share(P(r.amount)), what: cancelRefund(r) ? 'bill cancelled' : 'refund' }));
    } else {
      ev.push({ at: b.at, date: b.date, amt: base, what: 'billed' });
      let taken = 0;
      (b.refunds || []).filter((r) => !cancelRefund(r)).forEach((r) => { const v = Math.min(share(P(r.amount)), base - taken); taken += v; ev.push({ at: r.at, date: nepalDay(r.at), amt: -v, what: 'refund' }); });
      if (b.status === 'cancelled' && b.cancel) ev.push({ at: b.cancel.at, date: nepalDay(b.cancel.at), amt: -(base - taken), what: 'bill cancelled' });
    }
    return { base, ev: ev.filter((e) => e.amt) };
  }
  // paid periods lock: an event saved after a payout but dated inside its period moves to the day after the period
  function lockedDate(doctorId, e) {
    let d = e.date, moved = false;
    for (let guard = 0; guard < 50; guard++) {
      const p = payouts.find((y) => y.doctorId === doctorId && !y.void && d >= y.from && d <= y.to && e.at > y.at);
      if (!p) break;
      d = addDays(p.to, 1); moved = true;
    }
    return { date: d, moved };
  }

  function statement(doctorId, from, to) {
    const lines = [];
    let shareP = 0, baseP = 0, labSkipped = 0;
    attribute().filter((x) => x.doctorId === doctorId).forEach((x) => {
      const rule = ruleFor(doctorId, x.cat, x.item.priceId, x.bill.date);
      const viaLab = x.lab && labCommissionPays(doctorId);
      const basis = rule ? rule.basis : 'billed';
      const { base, ev } = events(x, basis);
      ev.forEach((e) => {
        const ld = lockedDate(doctorId, e);
        if (ld.date < from || ld.date > to) return;
        let s = 0;
        if (rule && !viaLab) s = rule.type === 'pct' ? Math.round((e.amt * rule.value) / 100) : base ? Math.round((P(rule.value) * x.item.qty * e.amt) / base) : 0;
        const adj = e.what !== 'billed' && !/^paid/.test(e.what) && e.what !== 'deposit applied';
        lines.push({ date: ld.date, billNo: x.bill.no, billDate: x.bill.date, hn: x.bill.hn, patient: x.bill.name, item: x.item.name, cat: x.cat, why: x.why, what: e.what, adjustment: adj || ld.moved, movedFrom: ld.moved ? e.date : '',
          base: R(e.amt), rate: viaLab ? 'paid in lab commission' : rule ? (rule.type === 'pct' ? `${rule.value}%` : `Rs ${rule.value} × ${x.item.qty}`) : 'no rule', basis, share: R(s) });
        if (viaLab) labSkipped += 1;
        shareP += s; baseP += e.amt;
      });
    });
    lines.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : String(x.billNo).localeCompare(String(y.billNo))));
    const byCat = {};
    lines.forEach((l) => { const c = byCat[l.cat] || (byCat[l.cat] = { base: 0, share: 0, lines: 0 }); c.base = R(P(c.base) + P(l.base)); c.share = R(P(c.share) + P(l.share)); c.lines += 1; });
    const paid = payouts.filter((p) => p.doctorId === doctorId && !p.void && p.from === from && p.to === to);
    const overlap = payouts.filter((p) => p.doctorId === doctorId && !p.void && p.from <= to && p.to >= from);
    return { doctorId, doctorName: docName(doctorId), from, to, lines, byCat, base: R(baseP), share: R(shareP), labSkipped, paid: paid.map(payView), locked: !!overlap.length, overlap: overlap.map(payView) };
  }
  const payView = (p) => ({ id: p.id, from: p.from, to: p.to, amount: p.amount, date: p.date, mode: p.mode, note: p.note, by: p.by, at: p.at });

  // a BS month or a date range (AD) from the query
  function period(q) {
    const m = /^(\d{4})-(\d{1,2})$/.exec(String(q.month || ''));
    if (m) { const y = +m[1], mo = +m[2]; if (mo < 1 || mo > 12) return null; return { from: BS.toAD(y, mo, 1), to: BS.toAD(y, mo, BS.daysInMonth(y, mo)) }; }
    if (ymd(q.from) && ymd(q.to)) return q.from <= q.to ? { from: q.from, to: q.to } : { from: q.to, to: q.from };
    const b = BS.toBS(ctx.today());
    return { from: BS.toAD(b.y, b.m, 1), to: BS.toAD(b.y, b.m, BS.daysInMonth(b.y, b.m)) };
  }

  // ------------------------------------------------------------ routes
  app.get('/api/share/meta', anyDoc, (req, res) => {
    const a = req.acct, m = manager(a);
    res.json({ manager: m, me: a.doctorId || '', cats: CATS, modes: MODES, today: ctx.today(),
      doctors: (m ? doctors() : doctors().filter((d) => d.id === a.doctorId)).map((d) => ({ id: d.id, name: d.name.en })) });
  });
  app.get('/api/share/rules', mgr, (req, res) => {
    const prices = ctx.billing ? ctx.billing.prices().filter((p) => p.active && p.category !== 'Pharmacy').map((p) => ({ id: p.id, code: p.code, name: p.name, category: p.category })) : [];
    res.json({ sets: sets.slice().sort((x, y) => (x.from < y.from ? 1 : -1)).map((s) => Object.assign({}, s, { doctorName: s.doctorId ? docName(s.doctorId) : 'Default (all doctors)' })), prices, cats: CATS });
  });
  app.post('/api/share/rules', mgr, (req, res) => {
    const b = req.body || {}, doctorId = String(b.doctorId || '');
    if (doctorId && !doctors().some((d) => d.id === doctorId)) return res.status(400).json({ error: 'Choose the doctor' });
    if (!ymd(b.from)) return res.status(400).json({ error: 'Choose the date the rules start' });
    // a rule change never rewrites a paid period
    const hit = payouts.find((p) => !p.void && (!doctorId || p.doctorId === doctorId) && p.to >= b.from);
    if (hit) return res.status(409).json({ error: `${docName(hit.doctorId)} is already paid up to ${BS.date(hit.to, 'en')}. New rules can start from ${BS.date(addDays(hit.to, 1), 'en')}.` });
    const cats = {}, items = {};
    for (const c of CATS) { const r = readRule((b.cats || {})[c]); if (r && r.error) return res.status(400).json({ error: `${c}: ${r.error}` }); if (r) cats[c] = r; }
    const prices = ctx.billing ? ctx.billing.prices() : [];
    for (const [pid, x] of Object.entries(b.items || {})) { if (!prices.some((p) => p.id === pid)) continue; const r = readRule(x); if (r && r.error) return res.status(400).json({ error: r.error }); if (r) items[pid] = r; }
    const s = { id: rid('SR'), doctorId, from: b.from, cats, items, note: clean(b.note, 200), at: now(), by: acc.displayName(req.acct) };
    sets.push(s); saveSets();
    audit(req.acct.email, 'share-rules', `${doctorId || 'default'} from ${s.from} ${JSON.stringify(cats)}`);
    res.json({ ok: true, set: s });
  });
  app.get('/api/share/statement', anyDoc, (req, res) => {
    const d = docFor(req, res); if (!d) return undefined;
    const p = period(req.query); if (!p) return res.status(400).json({ error: 'Check the month' });
    return res.json(statement(d, p.from, p.to));
  });
  app.get('/api/share/summary', mgr, (req, res) => {
    const p = period(req.query); if (!p) return res.status(400).json({ error: 'Check the month' });
    const ids = [...new Set(attribute().map((x) => x.doctorId))];
    res.json({ from: p.from, to: p.to, doctors: ids.map((id) => { const s = statement(id, p.from, p.to); return { doctorId: id, name: s.doctorName, lines: s.lines.length, base: s.base, share: s.share, paid: s.paid.reduce((t, x) => R(P(t) + P(x.amount)), 0), locked: s.locked }; }).sort((x, y) => y.share - x.share) });
  });
  app.get('/api/share/statement.csv', anyDoc, (req, res) => {
    const d = docFor(req, res); if (!d) return undefined;
    const p = period(req.query); if (!p) return res.status(400).json({ error: 'Check the month' });
    const s = statement(d, p.from, p.to);
    const head = ['Date (BS)', 'Date (AD)', 'Bill no', 'HN', 'Patient', 'Item', 'Category', 'Why this doctor', 'Entry', 'Base (Rs)', 'Rate', 'Basis', 'Share (Rs)'];
    const rows = s.lines.map((l) => [BS.date(l.date, 'en'), l.date, l.billNo, l.hn, l.patient, l.item, l.cat, l.why, l.what + (l.movedFrom ? ` (dated ${l.movedFrom}, after payment)` : ''), l.base, l.rate, l.basis, l.share]);
    rows.push(['', '', '', '', '', '', '', '', 'TOTAL', s.base, '', '', s.share]);
    audit(req.acct.email, 'share-csv', `${d} ${p.from}..${p.to}`);
    res.type('text/csv').attachment(`share-${d}-${p.from}-to-${p.to}.csv`).send(`﻿${[head.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n')}`);
  });
  app.get('/api/share/statement.pdf', anyDoc, (req, res) => {
    const d = docFor(req, res); if (!d) return undefined;
    const p = period(req.query); if (!p) return res.status(400).json({ error: 'Check the month' });
    if (!labpdf.PDFDocument) return res.type('text/plain').send('PDF library is not installed on the server.');
    const s = statement(d, p.from, p.to);
    audit(req.acct.email, 'share-pdf', `${d} ${p.from}..${p.to}`);
    res.type('application/pdf'); res.set('Content-Disposition', `inline; filename="share-${d}-${p.from}.pdf"`);
    return labpdf.ready.then(() => writePdf(res, s));
  });
  app.post('/api/share/payouts', mgr, (req, res) => {
    const b = req.body || {}, doctorId = String(b.doctorId || '');
    if (!doctors().some((x) => x.id === doctorId)) return res.status(400).json({ error: 'Choose the doctor' });
    const pr = period(b); if (!pr) return res.status(400).json({ error: 'Check the period' });
    if (pr.to > ctx.today()) return res.status(400).json({ error: 'A period can be paid after it ends' });
    if (payouts.some((x) => x.doctorId === doctorId && !x.void && x.from <= pr.to && x.to >= pr.from)) return res.status(409).json({ error: 'This period (or part of it) is already paid' });
    if (!ymd(b.date)) return res.status(400).json({ error: 'Enter the date it was paid' });
    if (!MODES.includes(b.mode)) return res.status(400).json({ error: 'Choose how it was paid' });
    const s = statement(doctorId, pr.from, pr.to);
    const x = { id: rid('SP'), doctorId, from: pr.from, to: pr.to, amount: s.share, base: s.base, lines: s.lines.length, date: b.date, mode: b.mode, note: clean(b.note, 200), at: now(), by: acc.displayName(req.acct) };
    payouts.push(x); savePayouts();
    audit(req.acct.email, 'share-paid', `${doctorId} ${x.from}..${x.to} Rs ${x.amount} ${x.mode}`);
    if (ctx.notify) ctx.notify({ doctors: [doctorId] }, { title: `Doctor share paid: ${BS.date(x.from, 'en')} – ${BS.date(x.to, 'en')}`, body: `Rs ${x.amount} (${x.mode}) on ${BS.date(x.date, 'en')}. See Dashboard → My share statement.`, link: '#/dashboard/share', email: false });
    res.json({ ok: true, payout: payView(x) });
  });
  app.get('/api/share/payouts', anyDoc, (req, res) => {
    const a = req.acct, list = payouts.filter((p) => manager(a) || p.doctorId === a.doctorId);
    res.json(list.slice().reverse().map((p) => Object.assign(payView(p), { doctorId: p.doctorId, doctorName: docName(p.doctorId), void: !!p.void })));
  });

  // ---------------------------------------------------------------- PDF
  function writePdf(res, s) {
    const doc = new labpdf.PDFDocument({ size: 'A4', margin: 36, bufferPages: true, info: { Title: `Doctor share ${s.doctorName}`, Author: 'NIKO Hospital' } });
    doc.pipe(res);
    const T = (...x) => labpdf.text(doc, ...x), L0 = 36, W = 523, blue = '#1f5fae';
    labpdf.letterhead(doc, ctx.content(), 'DOCTOR SHARE STATEMENT');
    let y = 104;
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(11); T(s.doctorName, L0, y, { bold: true }); y += 15;
    doc.font('Helvetica').fontSize(9.5).text(`Period: ${BS.date(s.from, 'en')} – ${BS.date(s.to, 'en')} BS  (${s.from} to ${s.to})`, L0, y); y += 13;
    doc.text(`Made: ${BS.when(now(), 'en')}${s.paid.length ? `   ·   PAID ${s.paid.map((p) => `Rs ${p.amount} on ${BS.date(p.date, 'en')} (${p.mode})`).join(', ')}` : '   ·   Not paid yet'}`, L0, y); y += 18;
    const cols = [L0, 92, 162, 300, 360, 432, 490, L0 + W], heads = ['Date (BS)', 'Bill', 'Patient · item', 'Entry', 'Base', 'Rate', 'Share'];
    const head = () => { doc.rect(L0, y, W, 16).fill('#eaf1fb'); doc.fillColor(blue).font('Helvetica-Bold').fontSize(8.5); heads.forEach((h, i) => doc.text(h, cols[i] + 3, y + 4, { width: cols[i + 1] - cols[i] - 6, align: i >= 4 && i !== 5 ? 'right' : 'left' })); y += 19; doc.fillColor('#000').font('Helvetica').fontSize(8); };
    head();
    s.lines.forEach((l) => {
      const cells = [BS.format(l.date, 'en', { day: true, month: 'short', year: true }), l.billNo, `${l.patient} · ${l.item} (${l.cat})`, `${l.what}${l.movedFrom ? ' (after payment)' : ''}`, l.base.toFixed(2), l.rate, l.share.toFixed(2)];
      const h = Math.max(...cells.map((c, k) => labpdf.heightOf(doc, c, { width: cols[k + 1] - cols[k] - 6 })));
      if (y + h > 770) { doc.addPage(); y = 40; head(); }
      if (l.adjustment) doc.fillColor('#9b1c1c'); else doc.fillColor('#000');
      cells.forEach((c, k) => T(c, cols[k] + 3, y, { width: cols[k + 1] - cols[k] - 6, align: k >= 4 && k !== 5 ? 'right' : 'left' }));
      y += h + 4; doc.moveTo(L0, y - 2).lineTo(L0 + W, y - 2).strokeColor('#e4e9f1').lineWidth(0.5).stroke();
    });
    if (!s.lines.length) { doc.fillColor('#555').text('No items in this period.', L0, y); y += 14; }
    if (y > 650) { doc.addPage(); y = 40; }
    y += 8; doc.fillColor(blue).font('Helvetica-Bold').fontSize(10).text('By category', L0, y); y += 14; doc.fillColor('#000').font('Helvetica').fontSize(9);
    Object.keys(s.byCat).forEach((c) => { doc.text(`${c}: ${s.byCat[c].lines} line(s) · base Rs ${s.byCat[c].base.toFixed(2)} · share Rs ${s.byCat[c].share.toFixed(2)}`, L0, y); y += 12; });
    y += 6; doc.font('Helvetica-Bold').fontSize(11).text(`Total base Rs ${s.base.toFixed(2)}     Total share Rs ${s.share.toFixed(2)}`, L0, y); y += 18;
    if (s.labSkipped) { doc.font('Helvetica').fontSize(8.5).fillColor('#333').text(`${s.labSkipped} lab line(s) are paid through the lab portal's doctor commission and are not paid again here.`, L0, y, { width: W }); y = doc.y + 4; }
    doc.font('Helvetica').fontSize(8).fillColor('#555').text('Red lines are adjustments (refunds, cancellations, or entries made after an earlier period was paid). Worked out from the bills.', L0, y, { width: W });
    y = Math.max(doc.y + 40, y + 40); if (y > 790) { doc.addPage(); y = 80; }
    doc.strokeColor('#000').moveTo(L0, y).lineTo(L0 + 170, y).stroke().moveTo(L0 + W - 170, y).lineTo(L0 + W, y).stroke();
    doc.fontSize(8.5).fillColor('#000').text('Prepared by (accounts)', L0, y + 3, { width: 170, align: 'center' }).text('Received by (doctor)', L0 + W - 170, y + 3, { width: 170, align: 'center' });
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; doc.fontSize(7.5).fillColor('#666').text(`NIKO Hospital · Doctor share · ${s.doctorName} · page ${i - range.start + 1} of ${range.count}`, L0, 812, { width: W, align: 'center', lineBreak: false }); }
    doc.end();
  }

  return { statement, attribute, ruleFor, period, CATS };
}

module.exports = { mount, CATS, split, shareCat };
