// Billing and cashier: every rupee the hospital takes is on a numbered bill tied to a hospital patient (NH-…).
// Price list (store `prices`), bills (`bills`) and the bill-number counter (`bseq`). Bill numbers run per Nepali fiscal
// year (1 Shrawan – end of Asar): B-8384-000001 for FY 2083/84, given in order inside this process, never used again.
// A saved bill is never edited or deleted: payments, refunds and a cancellation are added to it. All money is worked out
// here in paisa from qty × rate; totals sent by the browser are ignored.
// Who: cashiers are the Director/owner and active Counter and Management staff; Pharmacy staff only for medicine
// (Pharmacy) bills, which are made by the pharmacy module so stock moves with them; Nursing staff may look only.
// Cancel and refund: Director, owner, management. Patients see their own bills (register entry linked to their account).
// In-patients (Phase 5, lib/ipd.js): an "advance" bill (kind 'advance', tied to an admission) is a deposit — its money
// counts in the day's collection when it is received, but it is not a sale. The final bill of the stay applies the
// deposit as a payment of mode 'advance', which is never counted again as money received.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const labpdf = require('./labpdf');
const BS = require('../public/assets/bs.js');
const RC = require('../public/assets/receipt.js');

const prices = store.read('prices', []);
const bills = store.read('bills', []);
const bseq = store.read('bseq', { fy: {}, seeded: false });

const CATEGORIES = ['Registration', 'Consultation', 'Lab', 'USG', 'Echo', 'ECG', 'X-ray', 'Procedure', 'Bed', 'Nursing', 'Pharmacy', 'Other'];
const PAY_MODES = ['cash', 'fonepay', 'esewa', 'card', 'bank'];
const CODE_PREFIX = { Registration: 'REG', Consultation: 'CON', Lab: 'LAB', USG: 'USG', Echo: 'ECHO', ECG: 'ECG', 'X-ray': 'XR', Procedure: 'PROC', Bed: 'BED', Nursing: 'NUR', Pharmacy: 'PH', Other: 'OTH' };
const DISCOUNT_REASON_PCT = 5;   // a discount above 5 % of the bill needs a reason
const DISCOUNT_STAFF_MAX_PCT = 20; // above 20 % only the Director, owner or management
const AUDIT = path.join(store.DATA_DIR, 'billing-audit.log');

const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const nepalDay = (iso) => new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10);
const P = (x) => Math.round((Number(x) || 0) * 100 + 1e-7); // rupees → paisa (whole numbers)
const R = (p) => Math.round(p) / 100;                    // paisa → rupees
const sumP = (list, k = 'amount') => (list || []).reduce((s, x) => s + P(x[k]), 0);
const cashP = (list) => (list || []).reduce((s, x) => s + (x.mode === 'advance' ? 0 : P(x.amount)), 0); // money actually taken

function cashier(a) { return acc.seesAll(a) || ['counter', 'management', 'pharmacy'].some((r) => acc.activeStaff(a, r)); }
function viewer(a) { return cashier(a) || acc.activeStaff(a, 'nursing'); }
function managerView(a) { return acc.seesAll(a) || acc.activeStaff(a, 'management'); }
function pharmacyOnly(a) { return !acc.seesAll(a) && acc.activeStaff(a, 'pharmacy'); }
function isPharmacyBill(b) { return b.kind === 'pharmacy'; }
function audit(who, action, id) {
  fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => { /* never block the cashier */ });
}

// Nepali fiscal year of an AD date: starts on 1 Shrawan (BS month 4). 2026-12-16 = 1 Poush 2083 → FY 2083/84, "8384".
function fiscalYear(adYmd) {
  const b = BS.toBS(adYmd);
  if (!b) return { label: '', code: '0000' };
  const start = b.m >= 4 ? b.y : b.y - 1, end = start + 1;
  return { label: `${start}/${String(end).slice(-2)}`, code: `${String(start).slice(-2)}${String(end).slice(-2)}` };
}
function billNumber(fyCode) {
  // Node runs this synchronously, so two bills saved "at the same time" still get different numbers.
  const used = bills.filter((b) => b.fy === fyCode).reduce((m, b) => Math.max(m, Number(String(b.no).split('-')[2]) || 0), 0);
  const n = Math.max(Number(bseq.fy[fyCode]) || 0, used) + 1;
  bseq.fy[fyCode] = n; store.write('bseq', bseq);
  return `B-${fyCode}-${String(n).padStart(6, '0')}`;
}
function totals(b) {
  const paid = sumP(b.payments), refunded = sumP(b.refunds), total = P(b.total);
  b.paid = R(paid); b.refunded = R(refunded); b.due = b.status === 'cancelled' ? 0 : R(Math.max(0, total - paid));
  if (b.status !== 'cancelled') b.status = total - paid <= 0 ? 'paid' : paid > 0 ? 'partial' : 'due';
  return b;
}

// ------------------------------------------------------------- CSV
function csvParse(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim()));
}
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
const csv = (head, rows) => `﻿${[head.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n')}`;

function mount(app, ctx) {
  const C = () => ctx.content();
  const save = () => store.write('bills', bills);
  const savePrices = () => store.write('prices', prices);
  const byId = (id) => bills.find((b) => b.id === id);
  const hooks = { cancel: [] }; // other modules (pharmacy) put stock back when one of their bills is cancelled

  // ---------------------------------------------------------- price list
  function nameOf(v) { return typeof v === 'string' ? v : v && typeof v === 'object' ? String(v.en || v.ne || '') : ''; }
  function nextCode(category) {
    const pre = CODE_PREFIX[category] || 'OTH';
    let n = prices.filter((x) => String(x.code).startsWith(`${pre}-`)).reduce((m, x) => Math.max(m, Number(String(x.code).slice(pre.length + 1)) || 0), 0);
    let code; do { n += 1; code = `${pre}-${String(n).padStart(3, '0')}`; } while (prices.some((x) => x.code === code));
    return code;
  }
  function ensureSeed() {
    if (prices.length || bseq.seeded) return;
    const c = C() || {}, k = c.counter && typeof c.counter === 'object' ? c.counter : {};
    const fee = (x) => (Number(x) > 0 ? Number(x) : null);
    const row = (code, name, category, price) => ({ id: rid('PR'), code, name, category, price, active: true, updatedAt: now(), by: 'Price list set up' });
    prices.push(row('REG-001', 'Registration (new file)', 'Registration', null));
    prices.push(row('CON-NEW', 'Consultation – new patient', 'Consultation', fee(k.feeNew)));
    prices.push(row('CON-FU', 'Consultation – follow-up', 'Consultation', fee(k.feeFollowup)));
    prices.push(row('CON-EM', 'Emergency consultation', 'Consultation', fee(k.feeEmergency)));
    const tests = c.lab && Array.isArray(c.lab.tests) ? c.lab.tests : [];
    const seen = new Set();
    tests.forEach((t) => {
      if (!t || typeof t !== 'object' || t.visible === false) return;
      const name = clean(nameOf(t.name), 120); if (!name) return;
      let code = `LAB-${String(t.id || name).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)}`;
      while (seen.has(code)) code += 'X';
      seen.add(code);
      const n = Number(String(t.price ?? '').replace(/[^\d.]/g, ''));
      prices.push(row(code, name, 'Lab', n > 0 ? n : null));
    });
    [['USG-ABD', 'USG abdomen & pelvis', 'USG'], ['USG-OBS', 'USG obstetric', 'USG'], ['ECHO-001', '2D Echo with Doppler', 'Echo'], ['ECG-001', 'ECG', 'ECG'], ['XR-CHEST', 'X-ray chest', 'X-ray']]
      .forEach(([code, name, cat]) => prices.push(row(code, name, cat, null)));
    bseq.seeded = true; store.write('bseq', bseq);
    savePrices();
  }
  function readPrice(b, cur) {
    const p = {};
    if (!cur || b.name !== undefined) { p.name = clean(b.name, 120); if (p.name.length < 2) return { error: 'Enter the name of the item' }; }
    if (!cur || b.category !== undefined) { if (!CATEGORIES.includes(b.category)) return { error: 'Choose the category' }; p.category = b.category; }
    if (!cur || b.price !== undefined) {
      const s = String(b.price ?? '').trim();
      if (s === '') p.price = null;
      else { const n = Number(s); if (!(n >= 0 && n < 1e7)) return { error: 'Check the price' }; p.price = R(P(n)); }
    }
    if (b.active !== undefined) p.active = b.active !== false && b.active !== 'false' && b.active !== 'no' && b.active !== '0';
    if (b.code !== undefined) {
      const code = clean(b.code, 30).toUpperCase().replace(/\s+/g, '-');
      if (code && !/^[A-Z0-9][A-Z0-9._-]*$/.test(code)) return { error: 'The code may only have letters, numbers, - . _' };
      if (code && prices.some((x) => x.code === code && (!cur || x.id !== cur.id))) return { error: `Code ${code} is already used` };
      if (code) p.code = code;
    }
    return { p };
  }
  function staffPrices(req, res, next) {
    res.set('Cache-Control', 'no-store');
    acc.need(req, res, () => (viewer(req.acct) ? next() : res.status(403).json({ error: 'Only billing staff can see the price list.' })));
  }
  function editor(req, res, next) {
    res.set('Cache-Control', 'no-store');
    acc.need(req, res, () => (managerView(req.acct) ? next() : res.status(403).json({ error: 'Only the Director, owner or management can change the price list.' })));
  }
  app.get('/api/b/prices', staffPrices, (req, res) => {
    ensureSeed();
    const q = String(req.query.q || '').toLowerCase().trim(), all = req.query.all === '1';
    res.json({ categories: CATEGORIES, list: prices.filter((x) => (all || x.active) && (!q || `${x.code} ${x.name} ${x.category}`.toLowerCase().includes(q))) });
  });
  app.post('/api/b/prices', editor, (req, res) => {
    ensureSeed();
    const r = readPrice(req.body || {}, null);
    if (r.error) return res.status(400).json({ error: r.error });
    const x = Object.assign({ id: rid('PR'), code: '', active: true }, r.p, { updatedAt: now(), by: acc.displayName(req.acct) });
    if (!x.code) x.code = nextCode(x.category);
    prices.push(x); savePrices();
    audit(req.acct.email, 'price-add', `${x.code} ${x.price ?? ''}`);
    res.json({ ok: true, price: x });
  });
  app.patch('/api/b/prices/:id', editor, (req, res) => {
    const x = prices.find((p) => p.id === req.params.id);
    if (!x) return res.status(404).json({ error: 'Not found' });
    const r = readPrice(req.body || {}, x);
    if (r.error) return res.status(400).json({ error: r.error });
    Object.assign(x, r.p, { updatedAt: now(), by: acc.displayName(req.acct) });
    savePrices();
    audit(req.acct.email, 'price-edit', `${x.code} ${x.price ?? ''} ${x.active ? '' : 'inactive'}`);
    res.json({ ok: true, price: x });
  });
  const PRICE_COLS = ['Code', 'Name', 'Category', 'Price', 'Active'];
  app.get('/api/b/prices.csv', staffPrices, (req, res) => {
    ensureSeed();
    res.type('text/csv').attachment('price-list.csv').send(csv(PRICE_COLS, prices.map((x) => [x.code, x.name, x.category, x.price ?? '', x.active ? 'yes' : 'no'])));
  });
  // Upload: JSON { csv: "<the file's text>" }. Same columns; rows are matched by Code (new code → new item).
  app.post('/api/b/prices/import', editor, (req, res) => {
    ensureSeed();
    const rows = csvParse(String((req.body || {}).csv || '').slice(0, 2e6));
    if (!rows.length) return res.status(400).json({ error: 'The file is empty' });
    const head = rows[0].map((h) => h.trim().toLowerCase()), col = (n) => head.indexOf(n.toLowerCase());
    if (col('Name') < 0 || col('Category') < 0) return res.status(400).json({ error: `The first row must have the columns ${PRICE_COLS.join(', ')}` });
    const out = { added: 0, updated: 0, errors: [] };
    rows.slice(1).forEach((r, i) => {
      const get = (n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : undefined);
      const code = (get('Code') || '').replace(/^'/, '').toUpperCase();
      const cur = code ? prices.find((x) => x.code === code) : null;
      const b = { name: get('Name'), category: CATEGORIES.find((c) => c.toLowerCase() === String(get('Category') || '').toLowerCase()) || get('Category'), price: get('Price'), code: code || undefined };
      if (get('Active') !== undefined) b.active = !/^(no|false|0|inactive)$/i.test(get('Active'));
      const x = readPrice(b, cur);
      if (x.error) { out.errors.push(`Row ${i + 2}: ${x.error}`); return; }
      if (cur) { Object.assign(cur, x.p, { updatedAt: now(), by: acc.displayName(req.acct) }); out.updated += 1; }
      else { const n = Object.assign({ id: rid('PR'), code: '', active: true }, x.p, { updatedAt: now(), by: acc.displayName(req.acct) }); if (!n.code) n.code = nextCode(n.category); prices.push(n); out.added += 1; }
    });
    savePrices();
    audit(req.acct.email, 'price-import', `+${out.added} ~${out.updated} !${out.errors.length}`);
    res.json(Object.assign({ ok: true }, out));
  });

  // --------------------------------------------------------------- bills
  function patientOf(id) { return ctx.counter && id ? ctx.counter.patient(String(id)) : null; }
  // input: { hpatientId | walkIn: { name, age, sex, phone }, items: [{ priceId?, name, category, qty, rate }], discount | discountPct,
  //          discountReason, payments: [{ amount, mode, ref }], note, visitId }. opts: { kind: 'pharmacy' } from the pharmacy module.
  function createBill(input, a, opts) {
    opts = opts || {};
    const b = input || {}, kind = opts.kind === 'pharmacy' ? 'pharmacy' : opts.kind === 'advance' ? 'advance' : opts.kind === 'client' ? 'client' : 'general';
    // Phase 6: the lab portal bills its own tests (opts.labDesk: lab reception staff, Lab items only) and makes the
    // periodic invoice of a client centre (kind 'client': no register patient, the client's name instead).
    const labDesk = !!opts.labDesk && (acc.seesAll(a) || acc.activeStaff(a, 'lab'));
    if (kind === 'pharmacy' ? !(acc.seesAll(a) || acc.activeStaff(a, 'pharmacy')) : !((cashier(a) && !pharmacyOnly(a)) || labDesk)) return { status: 403, error: 'You cannot make this kind of bill.' };
    if ((kind === 'advance' || opts.applyAdvance) && !opts.admissionId) return { status: 400, error: 'An advance belongs to an admission' };
    let pt = null, walk = null;
    if (kind === 'client') { if (!opts.client || clean(opts.client.name, 80).length < 2) return { status: 400, error: 'A client invoice needs the client' }; walk = { name: clean(opts.client.name, 80), age: '', sex: '', phone: clean(opts.client.phone, 20) }; }
    else if (b.hpatientId) { pt = patientOf(b.hpatientId); if (!pt) return { status: 400, error: 'Patient not found in the hospital register' }; }
    else if (kind === 'pharmacy' && b.walkIn && clean(b.walkIn.name, 80).length >= 2) walk = { name: clean(b.walkIn.name, 80), age: clean(b.walkIn.age, 12), sex: ['Male', 'Female', 'Other'].includes(b.walkIn.sex) ? b.walkIn.sex : '', phone: clean(b.walkIn.phone, 20) };
    else return { status: 400, error: kind === 'pharmacy' ? 'Choose the patient, or type the walk-in customer’s name' : 'Choose the patient from the hospital register (register a new patient first)' };
    if (!Array.isArray(b.items) || !b.items.length) return { status: 400, error: 'Add at least one item' };
    if (b.items.length > 100) return { status: 400, error: 'Too many items on one bill' };
    const items = [];
    for (const raw of b.items) {
      const it = raw || {};
      const pr = it.priceId ? prices.find((x) => x.id === it.priceId) : null;
      if (it.priceId && !pr) return { status: 400, error: 'An item is no longer in the price list. Search it again.' };
      const name = pr ? pr.name : clean(it.name, 160), category = pr ? pr.category : it.category;
      if (!name || name.length < 2) return { status: 400, error: 'Every item needs a name' };
      if (!CATEGORIES.includes(category)) return { status: 400, error: `Choose the category of “${name}”` };
      if (category === 'Pharmacy' && kind !== 'pharmacy') return { status: 400, error: 'Medicines are billed from Dashboard → Pharmacy → Dispense, so the stock stays right.' };
      if (kind === 'pharmacy' && category !== 'Pharmacy') return { status: 400, error: 'A pharmacy bill has medicines only.' };
      if ((labDesk && !cashier(a) || kind === 'client') && category !== 'Lab') return { status: 400, error: 'A lab bill has lab tests only.' };
      const qty = Math.round(Number(it.qty) * 1000) / 1000;
      if (!(qty > 0 && qty <= 10000)) return { status: 400, error: `Check the quantity of “${name}”` };
      const typed = it.rate === '' || it.rate == null ? null : Number(it.rate);
      if (typed !== null && !(typed >= 0 && typed < 1e7)) return { status: 400, error: `Check the rate of “${name}”` };
      let rate = typed;
      if (pr && pr.price != null) {
        if (rate === null) rate = pr.price;
        else if (P(rate) !== P(pr.price) && !managerView(a) && !opts.trustedRate) return { status: 403, error: `“${name}” has a fixed price of ${RC.rs(pr.price)}. Only management can change it — give a discount instead.` };
      }
      if (rate === null) return { status: 400, error: `Type the rate of “${name}”` };
      const rateP = P(rate);
      // Phase 7 (doctor share): whose work the item is, when the cashier picks a doctor (or a ward charge names one),
      // and the lab number of an in-patient's lab charge. Both optional, both only added — older bills have neither.
      let doctorId;
      if (it.doctorId) { const d = ctx.doctors().find((x) => x.id === String(it.doctorId)); if (!d) return { status: 400, error: `Choose the doctor of “${name}” from the list` }; doctorId = d.id; }
      items.push({ priceId: pr ? pr.id : undefined, code: pr ? pr.code : clean(it.code, 30), name, category, qty, rate: R(rateP), amount: R(Math.round(qty * rateP)), batch: opts.kind === 'pharmacy' ? it.batch : undefined, doctorId, lisRef: it.lisRef ? clean(it.lisRef, 40) : undefined });
    }
    const subP = items.reduce((s, x) => s + P(x.amount), 0);
    let discP = b.discountPct !== undefined && b.discountPct !== '' && b.discountPct !== null ? Math.round(subP * Number(b.discountPct) / 100) : P(b.discount);
    if (!(discP >= 0) || discP > subP) return { status: 400, error: 'The discount cannot be more than the bill' };
    const reason = clean(b.discountReason, 200);
    if (discP > 0 && discP * 100 > subP * DISCOUNT_REASON_PCT && reason.length < 3) return { status: 400, error: `Give the reason for a discount above ${DISCOUNT_REASON_PCT}%` };
    if (discP * 100 > subP * DISCOUNT_STAFF_MAX_PCT && !managerView(a)) return { status: 403, error: `A discount above ${DISCOUNT_STAFF_MAX_PCT}% needs the Director, owner or management.` };
    const totalP = subP - discP;
    const pays = readPayments(b.payments, a);
    if (pays.error) return { status: 400, error: pays.error };
    // the in-patient final bill: what is left of the admission's deposits is applied first (not money taken again)
    if (opts.applyAdvance) {
      const useP = Math.min(advanceBalanceP(opts.admissionId), totalP);
      if (useP > 0) pays.list.unshift({ at: now(), amount: R(useP), mode: 'advance', ref: 'Advance deposits', by: acc.displayName(a) });
    }
    if (kind === 'advance' && (totalP <= 0 || sumP(pays.list) !== totalP)) return { status: 400, error: 'An advance is paid in full when it is taken' };
    if (sumP(pays.list) > totalP) return { status: 400, error: `The payment (${RC.rs(R(sumP(pays.list)))}) is more than the bill total (${RC.rs(R(totalP))})` };
    const date = ctx.today(), fy = fiscalYear(date);
    const who = pt || walk;
    const bill = {
      id: rid('BL'), no: '', fy: fy.code, fyLabel: fy.label, date, at: now(), kind,
      hpatientId: pt ? pt.id : '', hn: pt ? pt.hn : '', name: who.name, age: pt ? (pt.age ? `${pt.age} ${pt.ageUnit || 'Y'}` : '') : walk.age, sex: who.sex || '', phone: who.phone || '', address: pt ? pt.address || '' : '',
      visitId: b.visitId ? clean(b.visitId, 40) : undefined, admissionId: opts.admissionId || undefined, ipNo: opts.ipNo || undefined,
      clientId: kind === 'client' ? clean(opts.client.id, 30) : undefined, lisRef: opts.lisRef ? clean(opts.lisRef, 60) : undefined,
      items, subtotal: R(subP), discount: R(discP), discountReason: discP ? reason : '', discountBy: discP ? acc.displayName(a) : '', total: R(totalP),
      payments: pays.list, paid: 0, due: 0, status: 'due', refunds: [], by: acc.displayName(a), byId: a.id, note: clean(b.note, 300),
    };
    totals(bill);
    bill.dueAtStart = bill.due;
    bill.no = billNumber(fy.code);
    bills.push(bill); save();
    audit(a.email, 'bill', `${bill.no} ${bill.hn || bill.name} total=${bill.total} paid=${bill.paid}`);
    return { bill };
  }
  function readPayments(list, a) {
    if (list === undefined || list === null) return { list: [] };
    if (!Array.isArray(list)) list = [list];
    const out = [];
    for (const x of list.slice(0, 10)) {
      if (!x || x.mode === 'credit') continue; // "credit" = left as due, nothing taken now
      const amt = Number(x.amount);
      if (!x.amount && x.amount !== 0) continue;
      if (!(amt > 0 && amt < 1e8)) return { error: 'Check the amount paid' };
      if (!PAY_MODES.includes(x.mode)) return { error: 'Choose how it was paid (cash, Fonepay, eSewa, card or bank)' };
      out.push({ at: now(), amount: R(P(amt)), mode: x.mode, ref: clean(x.ref, 60), by: acc.displayName(a) });
    }
    return { list: out };
  }
  function pay(bill, list, a) {
    if (bill.status === 'cancelled') return { status: 409, error: 'This bill is cancelled' };
    const pays = readPayments(list, a);
    if (pays.error) return { status: 400, error: pays.error };
    if (!pays.list.length) return { status: 400, error: 'Enter the amount paid' };
    const dueP = P(bill.total) - sumP(bill.payments);
    if (sumP(pays.list) > dueP) return { status: 400, error: `Only ${RC.rs(R(dueP))} is due on this bill` };
    bill.payments.push(...pays.list); totals(bill); save();
    audit(a.email, 'pay', `${bill.no} ${R(sumP(pays.list))}`);
    return { bill };
  }
  // opts.pharmacyReturn: a medicine return by pharmacy staff (the one case where a refund needs no management).
  function refund(bill, amount, mode, reason, a, opts) {
    opts = opts || {};
    const allowed = managerView(a) || (opts.pharmacyReturn && isPharmacyBill(bill) && (acc.seesAll(a) || acc.activeStaff(a, 'pharmacy')));
    if (!allowed) return { status: 403, error: 'Only the Director, owner or management can give a refund.' };
    if (bill.status === 'cancelled' && !opts.onCancel) return { status: 409, error: 'This bill is cancelled' };
    reason = clean(reason, 200);
    if (reason.length < 3) return { status: 400, error: 'Give the reason for the refund' };
    const amtP = P(amount);
    if (!(amtP > 0)) return { status: 400, error: 'Enter the amount to refund' };
    if (!PAY_MODES.includes(mode)) return { status: 400, error: 'Choose how the money was given back' };
    const canP = cashP(bill.payments) - sumP(bill.refunds); // a deposit applied to a bill is given back from the advance itself
    if (amtP > canP) return { status: 400, error: `Only ${RC.rs(R(canP))} was paid and not yet refunded on this bill` };
    if (bill.kind === 'advance' && amtP > advanceBalanceP(bill.admissionId)) return { status: 409, error: `Only ${RC.rs(R(advanceBalanceP(bill.admissionId)))} of the deposits is not yet used on the final bill` };
    bill.refunds.push({ at: now(), amount: R(amtP), mode, reason, by: acc.displayName(a) });
    totals(bill); save();
    audit(a.email, 'refund', `${bill.no} ${R(amtP)} ${reason}`);
    return { bill };
  }
  function cancel(bill, reason, refundMode, a) {
    if (!managerView(a)) return { status: 403, error: 'Only the Director, owner or management can cancel a bill.' };
    if (bill.status === 'cancelled') return { status: 409, error: 'Already cancelled' };
    reason = clean(reason, 200);
    if (reason.length < 3) return { status: 400, error: 'Give the reason for cancelling' };
    // money already taken is given back with the cancellation, so the cash count stays right
    const netP = cashP(bill.payments) - sumP(bill.refunds);
    if (bill.kind === 'advance' && netP > advanceBalanceP(bill.admissionId)) return { status: 409, error: 'This deposit is already used on the final bill. Cancel the final bill first.' };
    const mode = PAY_MODES.includes(refundMode) ? refundMode : (bill.payments[0] && bill.payments[0].mode) || 'cash';
    for (const h of hooks.cancel) { const e = h(bill, a); if (e && e.error) return e; }
    if (netP > 0) bill.refunds.push({ at: now(), amount: R(netP), mode, reason: `Bill cancelled: ${reason}`, by: acc.displayName(a) });
    bill.status = 'cancelled'; bill.cancel = { at: now(), by: acc.displayName(a), reason };
    totals(bill); save();
    audit(a.email, 'cancel', `${bill.no} ${reason}`);
    return { bill };
  }

  // Patients see the final amounts, items and payments of their own bills.
  function patientView(b) {
    const v = JSON.parse(JSON.stringify(b));
    delete v.discountBy; delete v.note; delete v.byId; delete v.visitId; delete v.admissionId;
    (v.items || []).forEach((x) => { delete x.priceId; delete x.batch; delete x.doctorId; delete x.lisRef; });
    if (v.cancel) v.cancel = { at: v.cancel.at, reason: v.cancel.reason };
    return v;
  }
  const mineIds = (a) => new Set(ctx.counter && ctx.counter.forAccount ? ctx.counter.forAccount(a.id) : []);
  function staff(req, res, next) {
    res.set('Cache-Control', 'no-store');
    acc.need(req, res, () => (viewer(req.acct) ? next() : res.status(403).json({ error: 'Only billing staff can do this.' })));
  }
  const canSee = (a, b) => viewer(a) && (!pharmacyOnly(a) || isPharmacyBill(b));
  function inRange(req) {
    const q = req.query;
    if (ymd(q.from) || ymd(q.to)) { const from = ymd(q.from) ? q.from : q.to, to = ymd(q.to) ? q.to : q.from; return from <= to ? { from, to } : { from: to, to: from }; }
    const d = ymd(q.date) ? q.date : ctx.today();
    return { from: d, to: d };
  }
  function listBills(a, q) {
    let list = bills.filter((b) => canSee(a, b));
    if (q.hpatientId) list = list.filter((b) => b.hpatientId === q.hpatientId);
    if (ymd(q.date)) list = list.filter((b) => b.date === q.date);
    if (ymd(q.from)) list = list.filter((b) => b.date >= q.from);
    if (ymd(q.to)) list = list.filter((b) => b.date <= q.to);
    if (['paid', 'partial', 'due', 'cancelled'].includes(q.status)) list = list.filter((b) => b.status === q.status);
    if (q.status === 'open') list = list.filter((b) => b.due > 0);
    if (q.kind === 'pharmacy' || q.kind === 'general' || q.kind === 'advance' || q.kind === 'client') list = list.filter((b) => b.kind === q.kind);
    const s = String(q.q || '').toLowerCase().trim();
    if (s) { const d = s.replace(/\D/g, ''); list = list.filter((b) => `${b.no} ${b.name} ${b.hn}`.toLowerCase().includes(s) || (d.length >= 4 && String(b.phone || '').replace(/\D/g, '').includes(d))); }
    return list.slice(-500).reverse();
  }

  app.get('/api/b/my', acc.need, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const mine = mineIds(req.acct);
    res.json(bills.filter((b) => b.hpatientId && mine.has(b.hpatientId)).slice().reverse().map(patientView));
  });
  app.post('/api/b/bills', staff, (req, res) => {
    if (pharmacyOnly(req.acct)) return res.status(403).json({ error: 'Pharmacy bills are made from Dashboard → Pharmacy → Dispense.' });
    if (!cashier(req.acct)) return res.status(403).json({ error: 'Nursing staff can look at bills but not make them.' });
    const r = createBill(req.body, req.acct, {});
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true, bill: r.bill });
  });
  app.get('/api/b/bills', staff, (req, res) => res.json(listBills(req.acct, req.query)));
  app.get('/api/b/bills/:id', staff, (req, res) => {
    const b = byId(req.params.id);
    if (!b || !canSee(req.acct, b)) return res.status(404).json({ error: 'Not found' });
    res.json({ bill: b, can: { pay: cashier(req.acct) && b.status !== 'cancelled' && b.due > 0, cancel: managerView(req.acct) && b.status !== 'cancelled', refund: managerView(req.acct) && b.status !== 'cancelled' && b.paid - b.refunded > 0 } });
  });
  app.post('/api/b/bills/:id/pay', staff, (req, res) => {
    const b = byId(req.params.id);
    if (!b || !canSee(req.acct, b)) return res.status(404).json({ error: 'Not found' });
    if (!cashier(req.acct)) return res.status(403).json({ error: 'Nursing staff can look at bills but not take payments.' });
    const body = req.body || {};
    const r = pay(b, body.payments !== undefined ? body.payments : [{ amount: body.amount, mode: body.mode, ref: body.ref }], req.acct);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true, bill: r.bill });
  });
  app.post('/api/b/bills/:id/cancel', staff, (req, res) => {
    const b = byId(req.params.id);
    if (!b || !canSee(req.acct, b)) return res.status(404).json({ error: 'Not found' });
    const r = cancel(b, (req.body || {}).reason, (req.body || {}).refundMode, req.acct);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true, bill: r.bill });
  });
  app.post('/api/b/bills/:id/refund', staff, (req, res) => {
    const b = byId(req.params.id);
    if (!b || !canSee(req.acct, b)) return res.status(404).json({ error: 'Not found' });
    const x = req.body || {};
    const r = refund(b, x.amount, x.mode, x.reason, req.acct, {});
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true, bill: r.bill });
  });
  app.get('/api/b/bills/:id/pdf', acc.need, (req, res) => {
    const b = byId(req.params.id), a = req.acct;
    if (!b || !(canSee(a, b) || (b.hpatientId && mineIds(a).has(b.hpatientId)))) return res.status(404).json({ error: 'Not found' });
    if (!labpdf.PDFDocument) return res.type('text/plain').send('PDF library is not installed on the server.');
    res.set('Cache-Control', 'private, no-store');
    res.type('application/pdf');
    res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${b.no}.pdf"`);
    labpdf.ready.then(() => writePdf(res, b));
  });
  app.get('/api/b/dues', staff, (req, res) => {
    const groups = {};
    bills.filter((b) => b.status !== 'cancelled' && b.due > 0 && canSee(req.acct, b)).forEach((b) => {
      const k = b.hpatientId || `walk:${b.name}:${b.phone}`;
      const g = groups[k] || (groups[k] = { hpatientId: b.hpatientId, hn: b.hn, name: b.name, phone: b.phone, due: 0, bills: [] });
      g.due = R(P(g.due) + P(b.due)); g.bills.push({ id: b.id, no: b.no, date: b.date, total: b.total, due: b.due });
    });
    res.json(Object.values(groups).sort((x, y) => y.due - x.due));
  });

  // ------------------------------------------------------------ summary
  function summary(from, to) {
    const inR = (d) => d >= from && d <= to;
    const out = { from, to, collected: 0, refunds: 0, net: 0, byMode: {}, refundsByMode: {}, byCashier: {}, byCategory: {}, bills: 0, billed: 0, discounts: { count: 0, amount: 0 }, cancelled: 0, duesCreated: 0, duesOpen: 0, advances: { count: 0, amount: 0 }, advanceApplied: 0 };
    const mode = (o, m) => o[m] || (o[m] = { count: 0, amount: 0 });
    const cashierOf = (n) => out.byCashier[n] || (out.byCashier[n] = { collected: 0, refunds: 0, bills: 0 });
    bills.forEach((b) => {
      (b.payments || []).forEach((p) => {
        if (!inR(nepalDay(p.at))) return;
        if (p.mode === 'advance') { out.advanceApplied = R(P(out.advanceApplied) + P(p.amount)); return; } // counted when the deposit was taken
        const m = mode(out.byMode, p.mode); m.count += 1; m.amount = R(P(m.amount) + P(p.amount)); out.collected = R(P(out.collected) + P(p.amount)); const c = cashierOf(p.by || '-'); c.collected = R(P(c.collected) + P(p.amount)); });
      (b.refunds || []).forEach((p) => { if (!inR(nepalDay(p.at))) return; const m = mode(out.refundsByMode, p.mode); m.count += 1; m.amount = R(P(m.amount) + P(p.amount)); out.refunds = R(P(out.refunds) + P(p.amount)); const c = cashierOf(p.by || '-'); c.refunds = R(P(c.refunds) + P(p.amount)); });
      if (!inR(b.date)) return;
      if (b.status === 'cancelled') { out.cancelled += 1; return; }
      if (b.kind === 'advance') { out.advances.count += 1; out.advances.amount = R(P(out.advances.amount) + P(b.total)); return; } // a deposit, not a sale
      out.bills += 1; out.billed = R(P(out.billed) + P(b.total)); cashierOf(b.by || '-').bills += 1;
      b.items.forEach((x) => { const c = mode(out.byCategory, x.category); c.count += 1; c.amount = R(P(c.amount) + P(x.amount)); });
      if (P(b.discount) > 0) { out.discounts.count += 1; out.discounts.amount = R(P(out.discounts.amount) + P(b.discount)); }
      out.duesCreated = R(P(out.duesCreated) + P(b.dueAtStart || 0));
      out.duesOpen = R(P(out.duesOpen) + P(b.due));
    });
    out.net = R(P(out.collected) - P(out.refunds));
    return out;
  }
  function manager(req, res, next) {
    res.set('Cache-Control', 'no-store');
    acc.need(req, res, () => (managerView(req.acct) ? next() : res.status(403).json({ error: 'Only the Director, owner or management can see the money summary.' })));
  }
  app.get('/api/b/summary', manager, (req, res) => { const r = inRange(req); res.json(summary(r.from, r.to)); });
  const bsd = (d) => (d ? BS.date(d, 'en') : '');
  const hm = (iso) => new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(11, 16);
  app.get('/api/b/bills.csv', manager, (req, res) => {
    const { from, to } = inRange(req);
    const rows = bills.filter((b) => b.date >= from && b.date <= to).map((b) => [b.no, bsd(b.date), b.date, hm(b.at), b.hn, b.name, b.kind, b.items.map((x) => `${x.name} x${x.qty}`).join('; '), b.subtotal, b.discount, b.discountReason, b.discountBy, b.total, b.paid, b.refunded, b.due, b.status, b.by, b.cancel ? b.cancel.reason : '']);
    audit(req.acct.email, 'bills-csv', `${from}..${to}`);
    res.type('text/csv').attachment(`bills-${from}-to-${to}.csv`).send(csv(['Bill no', 'Date (BS)', 'Date (AD)', 'Time', 'HN', 'Patient', 'Kind', 'Items', 'Subtotal', 'Discount', 'Discount reason', 'Discount by', 'Total', 'Paid', 'Refunded', 'Due', 'Status', 'Cashier', 'Cancel reason'], rows));
  });
  app.get('/api/b/payments.csv', manager, (req, res) => {
    const { from, to } = inRange(req), rows = [];
    bills.forEach((b) => {
      (b.payments || []).forEach((p) => { const d = nepalDay(p.at); if (p.mode !== 'advance' && d >= from && d <= to) rows.push([p.at, bsd(d), d, hm(p.at), b.no, b.hn, b.name, 'payment', p.mode, p.amount, p.ref, p.by]); });
      (b.refunds || []).forEach((p) => { const d = nepalDay(p.at); if (d >= from && d <= to) rows.push([p.at, bsd(d), d, hm(p.at), b.no, b.hn, b.name, 'refund', p.mode, -p.amount, p.reason, p.by]); });
    });
    rows.sort((x, y) => String(x[0]).localeCompare(String(y[0])));
    audit(req.acct.email, 'payments-csv', `${from}..${to}`);
    res.type('text/csv').attachment(`payments-${from}-to-${to}.csv`).send(csv(['Date (BS)', 'Date (AD)', 'Time', 'Bill no', 'HN', 'Patient', 'Type', 'Mode', 'Amount', 'Reference / reason', 'By'], rows.map((r) => r.slice(1))));
  });

  // ---------------------------------------------------------------- PDF
  function writePdf(res, b) {
    const T = (...x) => labpdf.text(doc, ...x);
    const doc = new labpdf.PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: `Bill ${b.no}`, Author: 'NIKO Hospital' } });
    doc.pipe(res);
    const blue = '#1f5fae', L0 = 42, W = 511, num = RC.num;
    labpdf.letterhead(doc, C(), b.status === 'cancelled' ? 'CANCELLED BILL' : b.kind === 'advance' ? 'ADVANCE DEPOSIT RECEIPT' : 'BILL / RECEIPT');
    const pan = (C().billing || {}).pan;
    if (pan) doc.fillColor('#333').font('Helvetica').fontSize(8.5).text(`PAN ${pan}`, 380, 78, { width: 173, align: 'right' });
    doc.fillColor('#000').fontSize(10);
    const y0 = 106;
    const left = [['Patient', b.name || '—'], ['Hospital no.', b.hn || 'Walk-in'], ['Age / Sex', [b.age, b.sex].filter(Boolean).join(' / ') || '—']];
    if (b.phone) left.push(['Phone', b.phone]);
    if (b.address) left.push(['Address', b.address]);
    const right = [['Bill no.', b.no], ['Date', `${BS.date(b.date, 'en')} BS (${b.date})`], ['Time', hm(b.at)], ['Cashier', b.by || '']];
    left.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, L0, y0 + i * 15, { continued: true, width: 260 }); T(` ${x[1]}`); });
    right.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, 320, y0 + i * 15, { continued: true, width: 233 }); T(` ${x[1]}`); });
    let y = y0 + Math.max(left.length, right.length) * 15 + 12;
    const cols = [L0, 64, 300, 380, 420, 480, L0 + W];
    const head = () => {
      doc.rect(L0, y, W, 18).fill('#eaf1fb'); doc.fillColor(blue).font('Helvetica-Bold').fontSize(9.5);
      ['#', 'Item', 'Category', 'Qty', 'Rate', 'Amount'].forEach((t, i) => doc.text(t, cols[i] + 4, y + 5, { width: cols[i + 1] - cols[i] - 8, align: i >= 3 ? 'right' : 'left' }));
      y += 22; doc.fillColor('#000').font('Helvetica').fontSize(9.5);
    };
    head();
    b.items.forEach((it, i) => {
      const cells = [String(i + 1), it.name, it.category, num(it.qty), num(it.rate), num(it.amount)];
      const h = Math.max(...cells.map((c, k) => labpdf.heightOf(doc, c, { width: cols[k + 1] - cols[k] - 8 })));
      if (y + h > 720) { doc.addPage(); y = 50; head(); }
      cells.forEach((c, k) => T(c, cols[k] + 4, y, { width: cols[k + 1] - cols[k] - 8, align: k >= 3 ? 'right' : 'left' }));
      y += h + 5; doc.moveTo(L0, y - 2).lineTo(L0 + W, y - 2).strokeColor('#e4e9f1').lineWidth(0.5).stroke();
    });
    if (y > 620) { doc.addPage(); y = 50; }
    y += 6;
    const tot = [['Subtotal', num(b.subtotal)]];
    if (b.discount) tot.push([`Discount${b.discountReason ? ` (${b.discountReason})` : ''}`, `-${num(b.discount)}`]);
    tot.push(['TOTAL', RC.rs(b.total)], ['Paid', num(b.paid)]);
    if (b.refunded) tot.push(['Refunded', `-${num(b.refunded)}`]);
    tot.push(['Due', RC.rs(b.due)]);
    tot.forEach((x) => {
      const big = x[0] === 'TOTAL';
      doc.fontSize(big ? 11.5 : 10);
      T(x[0], 300, y, { width: 170, align: 'right', bold: big || x[0] === 'Due' });
      doc.font(big ? 'Helvetica-Bold' : 'Helvetica').text(x[1], 474, y, { width: L0 + W - 474, align: 'right' });
      y += big ? 17 : 14;
    });
    doc.fontSize(9.5).font('Helvetica-Oblique').fillColor('#222').text(`In words: ${RC.words(b.total)}`, L0, y + 4, { width: W }); y = doc.y + 8;
    // PAID / DUE stamp
    if (b.status !== 'cancelled') {
      const paid = b.due <= 0, label = paid ? 'PAID' : `DUE ${RC.rs(b.due)}`, color = paid ? '#17603a' : '#b42318';
      doc.font('Helvetica-Bold').fontSize(14); const w = doc.widthOfString(label) + 20;
      doc.save().lineWidth(1.6).strokeColor(color).roundedRect(L0, y, w, 24, 4).stroke().restore();
      doc.fillColor(color).text(label, L0 + 10, y + 6); y += 34;
    }
    const list = (title, rows) => {
      if (!rows.length) return;
      if (y > 700) { doc.addPage(); y = 50; }
      doc.fillColor(blue).font('Helvetica-Bold').fontSize(10).text(title, L0, y); y += 15;
      doc.fillColor('#000').font('Helvetica').fontSize(9);
      rows.forEach((r) => { if (y > 770) { doc.addPage(); y = 50; } T(r, L0, y, { width: W }); y = doc.y + 3; });
      y += 4;
    };
    list('Payments', (b.payments || []).map((p) => `${BS.when(p.at, 'en')} · ${RC.MODES[p.mode] || p.mode}${p.ref ? ` (${p.ref})` : ''} · ${RC.rs(p.amount)} · ${p.by}`));
    list('Refunds', (b.refunds || []).map((p) => `${BS.when(p.at, 'en')} · ${RC.MODES[p.mode] || p.mode} · ${RC.rs(p.amount)} · ${p.reason} · ${p.by}`));
    if (b.cancel) list('Cancelled', [`${BS.when(b.cancel.at, 'en')} by ${b.cancel.by}: ${b.cancel.reason}`]);
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (b.status === 'cancelled') { doc.save(); doc.rotate(-35, { origin: [300, 420] }).font('Helvetica-Bold').fontSize(86).fillColor('#c62828').opacity(0.18).text('CANCELLED', 40, 380, { lineBreak: false }); doc.restore(); doc.opacity(1); }
      doc.page.margins.bottom = 0;
      doc.fontSize(7.5).fillColor('#666').font('Helvetica').text(`Computer-made bill of NIKO Hospital. Fiscal year ${b.fyLabel || ''}.${range.count > 1 ? `  Page ${i - range.start + 1} of ${range.count}` : ''}`, L0, 792, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  }

  // ------------------------------------------------ in-patient deposits
  // Deposits of an admission not yet used: advance bills' money (less refunds) less what final bills applied.
  function advanceBalanceP(admissionId) {
    if (!admissionId) return 0;
    let p = 0;
    bills.forEach((b) => {
      if (b.admissionId !== admissionId || b.status === 'cancelled') return;
      if (b.kind === 'advance') p += cashP(b.payments) - sumP(b.refunds);
      else p -= (b.payments || []).filter((x) => x.mode === 'advance').reduce((s, x) => s + P(x.amount), 0);
    });
    return Math.max(0, p);
  }
  function forAdmission(admissionId) { return bills.filter((b) => b.admissionId === admissionId).slice().reverse(); }

  // --------------------------------------------------- counter desk tie-in
  // A desk visit with a fee becomes a bill: paid (cash / Fonepay / eSewa) or due (credit). "free" makes no bill.
  function forVisit(v, a) {
    const fee = Number(v.fee);
    if (!(fee > 0) || v.payMode === 'free') return { none: true };
    if (!cashier(a) || pharmacyOnly(a)) return { status: 403, error: 'Only the counter cashier, management, the Director or owner can take a fee. Save the visit with no fee, and the counter makes the bill.' };
    if (v.billId && byId(v.billId)) return { status: 409, error: `This visit is already billed (${byId(v.billId).no})` };
    if (bills.some((b) => b.visitId === v.id && b.status !== 'cancelled')) return { status: 409, error: 'This visit is already billed' };
    ensureSeed();
    const code = v.doctorId ? ({ new: 'CON-NEW', followup: 'CON-FU', emergency: 'CON-EM' })[v.type] || 'CON-NEW' : null;
    const pr = code ? prices.find((x) => x.code === code) : null;
    const svcCat = { USG: 'USG', Echo: 'Echo', ECG: 'ECG', 'X-ray': 'X-ray', Lab: 'Lab' }[v.service] || 'Other';
    const item = v.doctorId
      ? { code: pr ? pr.code : '', name: `${pr ? pr.name : 'Consultation'}${v.doctorName ? ` – ${v.doctorName}` : ''}`, category: 'Consultation', qty: 1, rate: fee }
      : { name: `${v.service || 'Service'} (desk visit)`, category: svcCat, qty: 1, rate: fee };
    if (!v.doctorId && v.type === 'new') item.name = `${v.service || 'Service'} – new patient (desk visit)`;
    return createBill({ hpatientId: v.patientId, items: [item], payments: v.payMode === 'credit' ? [] : [{ amount: fee, mode: v.payMode }], visitId: v.id }, a, { trustedRate: true });
  }
  // Money taken on a Nepal day (payments less refunds), by mode: what the counter day summary and "Hospital today" show.
  function dayMoney(date) {
    const s = summary(date, date), money = {};
    Object.keys(s.byMode).forEach((m) => { money[m] = { count: s.byMode[m].count, amount: s.byMode[m].amount }; });
    Object.keys(s.refundsByMode).forEach((m) => { const x = money[m] || (money[m] = { count: 0, amount: 0 }); x.amount = R(P(x.amount) - P(s.refundsByMode[m].amount)); });
    return { money, collected: s.collected, refunds: s.refunds, net: s.net, billed: s.billed, bills: s.bills, duesCreated: s.duesCreated, discounts: s.discounts };
  }

  // Phase 6: the lab portal keeps its test / profile prices in this price list (category Lab), one row each.
  function upsertPrice(x, by) {
    ensureSeed();
    let row = x.id ? prices.find((p) => p.id === x.id) : null;
    if (!row && x.code) row = prices.find((p) => p.code === String(x.code).toUpperCase());
    const price = x.price === null || x.price === '' || x.price === undefined ? null : Number(x.price) >= 0 && Number(x.price) < 1e7 ? R(P(x.price)) : null;
    if (!row) {
      let code = clean(x.code, 30).toUpperCase().replace(/[^A-Z0-9._-]+/g, '-') || nextCode('Lab');
      while (prices.some((p) => p.code === code)) code += 'X';
      row = { id: rid('PR'), code, name: clean(x.name, 120), category: 'Lab', price, active: x.active !== false, updatedAt: now(), by: by || 'Lab portal' };
      prices.push(row);
    } else {
      const was = `${row.name}|${row.price}|${row.active}`;
      row.name = clean(x.name, 120) || row.name; row.price = price; row.active = x.active !== false;
      if (was === `${row.name}|${row.price}|${row.active}`) return row;
      row.updatedAt = now(); row.by = by || 'Lab portal';
    }
    savePrices();
    audit('lab-portal', 'price-sync', `${row.code} ${row.price ?? ''} ${by || ''}`);
    return row;
  }
  const api = {
    createBill, upsertPrice, forClient: (clientId) => bills.filter((b) => b.kind === 'client' && b.clientId === clientId), pay, refund, cancel, byId, forVisit, dayMoney, summary, hooks, cashier, viewer, managerView, fiscalYear, isPharmacyBill, canSee,
    advanceBalance: (id) => R(advanceBalanceP(id)), forAdmission,
    prices: () => { ensureSeed(); return prices; },
    all: () => bills, view: (b) => b, forPatient: (hpatientId) => bills.filter((b) => b.hpatientId === hpatientId).slice().reverse(),
    overview(a) {
      if (!managerView(a)) return {};
      return { billDues: new Set(bills.filter((b) => b.status !== 'cancelled' && b.due > 0).map((b) => b.hpatientId || b.name)).size };
    },
  };
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push(api.overview);
  return api;
}

module.exports = { mount, cashier, viewer, managerView, fiscalYear, csvParse, CATEGORIES, PAY_MODES };
