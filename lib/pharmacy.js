// Pharmacy: medicine items, stock in batches (expiry, MRP, cost), purchase entries, dispensing first-expiry-first-out
// with a Pharmacy bill made through billing, sale returns, write-offs, alerts and reports.
// Stores: phItems, phBatches, phMoves (append-only stock ledger), phSales, phPurchases. The quantity on each batch is
// kept with the batch AND always equals the sum of its ledger lines (ledgerCheck()).
// Who: Director/owner and active Pharmacy staff work here; Management staff see stock, alerts and reports (read only).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const billingLib = require('./billing');

const items = store.read('phItems', []);
const batches = store.read('phBatches', []);
const moves = store.read('phMoves', []);
const sales = store.read('phSales', []);
const purchases = store.read('phPurchases', []);

const FORMS = ['Tab', 'Cap', 'Syp', 'Inj', 'Cream', 'Drop', 'Inhaler', 'Other'];
const AUDIT = path.join(store.DATA_DIR, 'pharmacy-audit.log');
const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const ym = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
const P = (x) => Math.round((Number(x) || 0) * 100 + 1e-7);
const R = (p) => Math.round(p) / 100;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').trim();

function pharm(a) { return acc.seesAll(a) || acc.activeStaff(a, 'pharmacy'); }
function phRead(a) { return pharm(a) || acc.activeStaff(a, 'management'); }
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }
function label(it) { return [it.name, it.strength, it.form && it.form !== 'Other' ? it.form : ''].filter(Boolean).join(' '); }
// Expiry is a month (YYYY-MM): the medicine can be sold until the end of that month.
function monthEnd(e) { const [y, m] = e.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }

// Every batch's quantity must equal the sum of its ledger lines. Returns the batches that do not (empty = all right).
function ledgerCheck() {
  const sum = {};
  moves.forEach((m) => { sum[m.batchId] = (sum[m.batchId] || 0) + m.qty; });
  return batches.filter((b) => (sum[b.id] || 0) !== b.qty).map((b) => ({ batchId: b.id, itemId: b.itemId, batchNo: b.batchNo, qty: b.qty, ledger: sum[b.id] || 0 }));
}

function mount(app, ctx) {
  const saveItems = () => store.write('phItems', items);
  const saveBatches = () => store.write('phBatches', batches);
  const saveMoves = () => store.write('phMoves', moves);
  const saveSales = () => store.write('phSales', sales);
  const savePurchases = () => store.write('phPurchases', purchases);
  const itemById = (id) => items.find((x) => x.id === id);
  const batchById = (id) => batches.find((x) => x.id === id);
  const curYM = () => ctx.today().slice(0, 7);
  const expired = (b) => b.expiry < curYM();
  function move(type, b, qty, ref, a, reason) {
    const m = { id: rid('MV'), at: now(), type, itemId: b.itemId, batchId: b.id, qty, ref: ref || '', by: a ? acc.displayName(a) : '', reason: reason || undefined };
    moves.push(m);
    return m;
  }
  function stockOf(itemId) {
    const bs = batches.filter((b) => b.itemId === itemId && b.qty > 0);
    const good = bs.filter((b) => !expired(b)).sort((x, y) => x.expiry.localeCompare(y.expiry) || String(x.receivedAt).localeCompare(String(y.receivedAt)));
    return { qty: good.reduce((s, b) => s + b.qty, 0), expiredQty: bs.filter(expired).reduce((s, b) => s + b.qty, 0), nextExpiry: good[0] ? good[0].expiry : '', mrp: good[0] ? good[0].mrp : null, batches: good.length, tiers: good.map((b) => [b.qty, b.mrp]) };
  }
  function itemView(it) { return Object.assign({}, it, { label: label(it) }, { stock: stockOf(it.id) }); }

  function guard(write) {
    return (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      acc.need(req, res, () => {
        if (write ? pharm(req.acct) : phRead(req.acct)) return next();
        res.status(403).json({ error: write && phRead(req.acct) ? 'Management can see the pharmacy but not change it.' : 'Only the pharmacy staff can do this.' });
      });
    };
  }
  const R_ = guard(false), W_ = guard(true);

  // ------------------------------------------------------------ items
  function readItem(b, cur) {
    const x = {}, has = (k) => b[k] !== undefined;
    if (!cur || has('name')) { x.name = clean(b.name, 100); if (x.name.length < 2) return { error: 'Enter the medicine name' }; }
    if (!cur || has('generic')) x.generic = clean(b.generic, 120);
    if (!cur || has('form')) x.form = FORMS.find((f) => f.toLowerCase() === String(b.form || '').toLowerCase()) || 'Other';
    if (!cur || has('strength')) x.strength = clean(b.strength, 40);
    if (!cur || has('unit')) x.unit = clean(b.unit, 20) || 'unit';
    if (!cur || has('rack')) x.rack = clean(b.rack, 20);
    if (!cur || has('reorderLevel')) { const n = Number(b.reorderLevel || 0); if (!(n >= 0 && n < 1e6)) return { error: 'Check the re-order level' }; x.reorderLevel = Math.floor(n); }
    if (!cur || has('mrpDefault')) { const s = String(b.mrpDefault ?? '').trim(); if (s === '') x.mrpDefault = null; else { const n = Number(s); if (!(n >= 0 && n < 1e6)) return { error: 'Check the MRP' }; x.mrpDefault = R(P(n)); } }
    if (has('active')) x.active = b.active !== false && b.active !== 'false';
    const m = Object.assign({}, cur || {}, x);
    const dup = items.find((i) => i.id !== (cur && cur.id) && norm(label(i)) === norm(label(m)));
    if (dup) return { error: `${label(dup)} is already in the list` };
    return { x };
  }
  app.get('/api/ph/items', R_, (req, res) => {
    const q = norm(req.query.q), all = req.query.all === '1';
    let list = items.filter((i) => all || i.active !== false);
    if (q) list = list.filter((i) => norm(`${label(i)} ${i.generic} ${i.rack}`).includes(q));
    res.json({ forms: FORMS, list: list.slice(0, 500).map(itemView) });
  });
  app.post('/api/ph/items', W_, (req, res) => {
    const r = readItem(req.body || {}, null);
    if (r.error) return res.status(400).json({ error: r.error });
    const it = Object.assign({ id: rid('IT'), active: true, createdAt: now() }, r.x, { updatedAt: now() });
    items.push(it); saveItems(); audit(req.acct.email, 'item-add', label(it));
    res.json({ ok: true, item: itemView(it) });
  });
  app.patch('/api/ph/items/:id', W_, (req, res) => {
    const it = itemById(req.params.id); if (!it) return res.status(404).json({ error: 'Not found' });
    const r = readItem(req.body || {}, it);
    if (r.error) return res.status(400).json({ error: r.error });
    Object.assign(it, r.x, { updatedAt: now() }); saveItems(); audit(req.acct.email, 'item-edit', it.id);
    res.json({ ok: true, item: itemView(it) });
  });
  app.get('/api/ph/items/:id/ledger', R_, (req, res) => {
    const it = itemById(req.params.id); if (!it) return res.status(404).json({ error: 'Not found' });
    let bal = 0;
    const lines = moves.filter((m) => m.itemId === it.id).map((m) => { bal += m.qty; const b = batchById(m.batchId) || {}; return Object.assign({}, m, { batchNo: b.batchNo, expiry: b.expiry, balance: bal }); });
    res.json({ item: itemView(it), lines: lines.reverse(), batches: batches.filter((b) => b.itemId === it.id) });
  });

  // ----------------------------------------------------------- stock
  app.get('/api/ph/stock', R_, (req, res) => {
    const q = norm(req.query.q);
    const list = items.filter((i) => !q || norm(`${label(i)} ${i.generic}`).includes(q)).map((it) => Object.assign(itemView(it), {
      batchList: batches.filter((b) => b.itemId === it.id && b.qty > 0).sort((x, y) => x.expiry.localeCompare(y.expiry)).map((b) => Object.assign({}, b, { expired: expired(b) })),
    }));
    res.json(list);
  });
  app.post('/api/ph/purchases', W_, (req, res) => {
    const b = req.body || {}, a = req.acct;
    const supplier = clean(b.supplier, 120), invoiceNo = clean(b.invoiceNo, 60), date = ymd(b.date) ? b.date : ctx.today();
    if (supplier.length < 2) return res.status(400).json({ error: 'Enter the supplier' });
    if (!Array.isArray(b.lines) || !b.lines.length) return res.status(400).json({ error: 'Add at least one line' });
    if (b.lines.length > 200) return res.status(400).json({ error: 'Too many lines in one entry' });
    const ready = [];
    for (const [i, l] of b.lines.entries()) {
      const it = itemById(String((l || {}).itemId || '')), n = `Line ${i + 1}`;
      if (!it) return res.status(400).json({ error: `${n}: choose the medicine` });
      const batchNo = clean(l.batchNo, 40), qty = Number(l.qty), cost = Number(l.costRate), mrp = Number(l.mrp);
      if (!batchNo) return res.status(400).json({ error: `${n} (${label(it)}): enter the batch number` });
      if (!ym(l.expiry)) return res.status(400).json({ error: `${n} (${label(it)}): enter the expiry month (YYYY-MM)` });
      if (l.expiry < curYM()) return res.status(400).json({ error: `${n} (${label(it)}): this batch has already expired` });
      if (!(Number.isInteger(qty) && qty > 0 && qty <= 1e6)) return res.status(400).json({ error: `${n} (${label(it)}): the quantity must be a whole number` });
      if (!(cost >= 0 && cost < 1e6)) return res.status(400).json({ error: `${n} (${label(it)}): check the cost rate` });
      if (!(mrp > 0 && mrp < 1e6)) return res.status(400).json({ error: `${n} (${label(it)}): enter the MRP` });
      ready.push({ it, batchNo, expiry: l.expiry, qty, costRate: R(P(cost)), mrp: R(P(mrp)) });
    }
    const pu = { id: rid('PU'), supplier, invoiceNo, date, at: now(), by: acc.displayName(a), lines: [] };
    ready.forEach((l) => {
      const bt = { id: rid('BT'), itemId: l.it.id, batchNo: l.batchNo, expiry: l.expiry, qty: 0, costRate: l.costRate, mrp: l.mrp, supplier, invoiceNo, receivedAt: date, by: acc.displayName(a), purchaseId: pu.id };
      batches.push(bt);
      bt.qty += l.qty; move('in', bt, l.qty, `Purchase ${invoiceNo || pu.id} (${supplier})`, a);
      if (l.it.mrpDefault == null) l.it.mrpDefault = l.mrp;
      pu.lines.push({ batchId: bt.id, itemId: l.it.id, qty: l.qty, costRate: l.costRate, mrp: l.mrp });
    });
    pu.cost = R(pu.lines.reduce((s, l) => s + Math.round(l.qty * P(l.costRate)), 0));
    purchases.push(pu);
    saveBatches(); saveMoves(); saveItems(); savePurchases();
    audit(a.email, 'purchase', `${pu.id} ${supplier} ${invoiceNo} lines=${pu.lines.length}`);
    res.json({ ok: true, purchase: pu });
  });
  app.get('/api/ph/purchases', R_, (req, res) => res.json(purchases.slice(-200).reverse().map((p) => Object.assign({}, p, { lines: p.lines.map((l) => Object.assign({}, l, { label: itemById(l.itemId) ? label(itemById(l.itemId)) : '' })) }))));
  function adjustBatch(req, res, writeOff) {
    const b = batchById(req.params.id); if (!b) return res.status(404).json({ error: 'Not found' });
    const body = req.body || {}, reason = clean(body.reason, 200);
    if (reason.length < 3) return res.status(400).json({ error: 'Give the reason' });
    let delta;
    if (writeOff) { delta = -b.qty; if (!delta) return res.status(400).json({ error: 'Nothing left in this batch' }); }
    else { delta = Number(body.delta); if (!(Number.isInteger(delta) && delta !== 0)) return res.status(400).json({ error: 'Enter the change as a whole number (e.g. -2 or 5)' }); if (b.qty + delta < 0) return res.status(400).json({ error: `Only ${b.qty} in this batch` }); }
    b.qty += delta;
    move(writeOff && expired(b) ? 'expired-writeoff' : 'adjust', b, delta, writeOff ? 'Write-off' : 'Stock count', req.acct, reason);
    saveBatches(); saveMoves();
    audit(req.acct.email, writeOff ? 'writeoff' : 'adjust', `${b.id} ${delta} ${reason}`);
    res.json({ ok: true, batch: b });
  }
  app.post('/api/ph/batches/:id/writeoff', W_, (req, res) => adjustBatch(req, res, true));
  app.post('/api/ph/batches/:id/adjust', W_, (req, res) => adjustBatch(req, res, false));

  // ----------------------------------------------------------- dispense
  // First expiry first out, never an expired batch. Returns { alloc } or { error } naming the item and what is there.
  function allocate(lines) {
    const need = new Map();
    for (const l of lines) {
      const it = itemById(String((l || {}).itemId || ''));
      if (!it) return { error: 'A medicine is not in the list. Search it again.' };
      const q = Number(l.qty);
      if (!(Number.isInteger(q) && q > 0 && q <= 1e5)) return { error: `Enter a whole-number quantity for ${label(it)}` };
      need.set(it.id, (need.get(it.id) || 0) + q);
    }
    const alloc = [];
    for (const [itemId, qty] of need) {
      const it = itemById(itemId), s = stockOf(itemId);
      if (s.qty < qty) return { error: `Not enough ${label(it)}: ${s.qty} ${it.unit || 'unit'}${s.qty === 1 ? '' : 's'} available${s.expiredQty ? ` (${s.expiredQty} more are expired and cannot be sold)` : ''}, ${qty} asked.`, itemId, available: s.qty };
      const good = batches.filter((b) => b.itemId === itemId && b.qty > 0 && !expired(b)).sort((x, y) => x.expiry.localeCompare(y.expiry) || String(x.receivedAt).localeCompare(String(y.receivedAt)));
      let left = qty; const parts = [];
      for (const b of good) { if (!left) break; const q = Math.min(left, b.qty); parts.push({ batch: b, qty: q }); left -= q; }
      alloc.push({ it, qty, parts });
    }
    return { alloc };
  }
  app.post('/api/ph/sales', W_, (req, res) => {
    const b = req.body || {}, a = req.acct;
    if (!Array.isArray(b.lines) || !b.lines.length) return res.status(400).json({ error: 'Add at least one medicine' });
    if (b.lines.length > 60) return res.status(400).json({ error: 'Too many lines on one sale' });
    const al = allocate(b.lines);
    if (al.error) return res.status(409).json(al);
    // One step: the bill first. If billing refuses (discount rule, payment more than the total…), no stock has moved.
    const billItems = [];
    al.alloc.forEach((x) => x.parts.forEach((p) => billItems.push({ name: `${label(x.it)} · Batch ${p.batch.batchNo} · Exp ${p.batch.expiry}`, category: 'Pharmacy', qty: p.qty, rate: p.batch.mrp, code: '', batch: p.batch.id })));
    const r = ctx.billing.createBill({ hpatientId: b.hpatientId, walkIn: b.walkIn, items: billItems, discount: b.discount, discountPct: b.discountPct, discountReason: b.discountReason, payments: b.payments, note: b.note }, a, { kind: 'pharmacy', trustedRate: true });
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    const bill = r.bill;
    const sale = { id: rid('SL'), billId: bill.id, billNo: bill.no, date: bill.date, at: bill.at, hpatientId: bill.hpatientId, hn: bill.hn, name: bill.name, by: acc.displayName(a), returns: [],
      rx: b.rx && typeof b.rx === 'object' ? { doctorId: clean(b.rx.doctorId, 40), opdId: clean(b.rx.opdId, 40) } : undefined,
      lines: al.alloc.map((x) => ({ itemId: x.it.id, name: label(x.it), qty: x.qty, alloc: x.parts.map((p) => ({ batchId: p.batch.id, batchNo: p.batch.batchNo, expiry: p.batch.expiry, qty: p.qty, rate: p.batch.mrp, returned: 0 })) })) };
    al.alloc.forEach((x) => x.parts.forEach((p) => { p.batch.qty -= p.qty; move('sale', p.batch, -p.qty, bill.no, a); }));
    sales.push(sale);
    saveBatches(); saveMoves(); saveSales();
    audit(a.email, 'sale', `${bill.no} lines=${sale.lines.length}`);
    res.json({ ok: true, sale, bill });
  });
  app.get('/api/ph/sales', R_, (req, res) => {
    const q = norm(req.query.q);
    let list = sales;
    if (ymd(req.query.date)) list = list.filter((s) => s.date === req.query.date);
    if (ymd(req.query.from)) list = list.filter((s) => s.date >= req.query.from);
    if (ymd(req.query.to)) list = list.filter((s) => s.date <= req.query.to);
    if (q) list = list.filter((s) => norm(`${s.billNo} ${s.name} ${s.hn}`).includes(q));
    res.json(list.slice(-300).reverse().map((s) => Object.assign({}, s, { bill: ctx.billing.byId(s.billId) })));
  });
  app.get('/api/ph/sales/:id', R_, (req, res) => {
    const s = sales.find((x) => x.id === req.params.id); if (!s) return res.status(404).json({ error: 'Not found' });
    res.json({ sale: s, bill: ctx.billing.byId(s.billId) });
  });
  // Return: per batch line, no more than sold − already returned. Stock goes back to the same batch; the money is a
  // refund on the bill (the discount of the bill is shared out over the lines).
  app.post('/api/ph/sales/:id/return', W_, (req, res) => {
    const s = sales.find((x) => x.id === req.params.id), a = req.acct, b = req.body || {};
    if (!s) return res.status(404).json({ error: 'Not found' });
    const bill = ctx.billing.byId(s.billId);
    if (!bill || bill.status === 'cancelled') return res.status(409).json({ error: 'The bill of this sale is cancelled' });
    if (!Array.isArray(b.lines) || !b.lines.length) return res.status(400).json({ error: 'Choose what comes back' });
    const reason = clean(b.reason, 200);
    if (reason.length < 3) return res.status(400).json({ error: 'Give the reason for the return' });
    const plan = []; let valueP = 0;
    for (const l of b.lines) {
      const q = Number((l || {}).qty);
      if (!q) continue;
      const line = s.lines.find((x) => x.alloc.some((p) => p.batchId === l.batchId));
      const p = line && line.alloc.find((x) => x.batchId === l.batchId);
      if (!p) return res.status(400).json({ error: 'That batch is not on this sale' });
      if (!(Number.isInteger(q) && q > 0)) return res.status(400).json({ error: 'Return quantities are whole numbers' });
      if (q > p.qty - p.returned) return res.status(400).json({ error: `${line.name} (batch ${p.batchNo}): only ${p.qty - p.returned} can come back` });
      plan.push({ p, q, line }); valueP += Math.round(q * P(p.rate));
    }
    if (!plan.length) return res.status(400).json({ error: 'Enter the quantities that come back' });
    const subP = P(bill.subtotal), amountP = subP ? Math.round(valueP * P(bill.total) / subP) : 0;
    const canP = P(bill.paid) - P(bill.refunded);
    if (amountP > canP) return res.status(409).json({ error: `Only ${R(canP)} was paid on bill ${bill.no}. Take the payment first, or ask management to cancel the bill.` });
    if (amountP > 0) {
      const r = ctx.billing.refund(bill, R(amountP), ['cash', 'fonepay', 'esewa', 'card', 'bank'].includes(b.mode) ? b.mode : 'cash', `Medicine return: ${reason}`, a, { pharmacyReturn: true });
      if (r.error) return res.status(r.status || 400).json({ error: r.error });
    }
    const ret = { at: now(), by: acc.displayName(a), reason, amount: R(amountP), lines: [] };
    plan.forEach(({ p, q, line }) => {
      const bt = batchById(p.batchId);
      p.returned += q; bt.qty += q; move('return', bt, q, `${bill.no} return`, a, reason);
      ret.lines.push({ itemId: line.itemId, batchId: p.batchId, batchNo: p.batchNo, qty: q });
    });
    s.returns.push(ret);
    saveBatches(); saveMoves(); saveSales();
    audit(a.email, 'return', `${bill.no} ${R(amountP)}`);
    res.json({ ok: true, sale: s, bill: ctx.billing.byId(s.billId), refund: R(amountP) });
  });
  // A cancelled Pharmacy bill (management) puts back what was not returned yet.
  ctx.billing.hooks.cancel.push((bill, a) => {
    if (bill.kind !== 'pharmacy') return null;
    const s = sales.find((x) => x.billId === bill.id); if (!s) return null;
    s.lines.forEach((line) => line.alloc.forEach((p) => {
      const q = p.qty - p.returned, bt = batchById(p.batchId);
      if (q > 0 && bt) { p.returned += q; bt.qty += q; move('return', bt, q, `${bill.no} cancelled`, a, 'Bill cancelled'); }
    }));
    s.cancelled = now();
    saveBatches(); saveMoves(); saveSales();
    return null;
  });

  // ------------------------------------------------- doctor prescriptions
  function matchItem(line) {
    const brand = norm(line.brand), gen = norm(line.generic), str = (norm(line.strength).match(/\d+(\.\d+)?/) || [''])[0];
    let best = null;
    items.filter((i) => i.active !== false).forEach((it) => {
      const nm = norm(it.name), g = norm(it.generic), s2 = (norm(it.strength).match(/\d+(\.\d+)?/) || [''])[0];
      let sc = 0;
      if (brand && nm === brand) sc += 10;
      else if (brand && nm && (brand.startsWith(nm) || nm.startsWith(brand))) sc += 6;
      else if (brand && nm && brand.split(' ')[0].length >= 4 && brand.split(' ')[0] === nm.split(' ')[0]) sc += 5;
      if (g && (gen === g || brand.includes(g) || (gen && g.includes(gen)))) sc += 4;
      if (str && s2) sc += str === s2 ? 2 : -4;
      if (sc >= 5 && (!best || sc > best.score || (sc === best.score && stockOf(it.id).qty > stockOf(best.itemId).qty))) best = { itemId: it.id, label: label(it), score: sc, stock: stockOf(it.id).qty };
    });
    return best;
  }
  // Identity-only lookup in the hospital register, to put a dispensing on the right patient's bill.
  app.get('/api/ph/patients', W_, (req, res) => res.json(ctx.counter && String(req.query.q || '').trim().length >= 2 ? ctx.counter.lookup(req.query.q) : []));
  app.get('/api/ph/rx', W_, (req, res) => {
    const date = ymd(req.query.date) ? req.query.date : ctx.today();
    const list = ctx.opd && ctx.opd.prescriptions ? ctx.opd.prescriptions(date) : [];
    const dispensed = new Set(sales.filter((s) => s.rx).map((s) => `${s.rx.doctorId}:${s.rx.opdId}:${s.date}`));
    res.json(list.map((p) => Object.assign({}, p, { dispensed: dispensed.has(`${p.doctorId}:${p.opdId}:${date}`), lines: p.lines.map((l) => Object.assign({}, l, { match: matchItem(l) })) })));
  });

  // ------------------------------------------------------ alerts & reports
  function alerts() {
    const ym0 = curYM(), soon = new Date(Date.parse(ctx.today()) + 90 * 864e5).toISOString().slice(0, 10);
    const low = items.filter((i) => i.active !== false && Number(i.reorderLevel) > 0).map(itemView).filter((i) => i.stock.qty <= i.reorderLevel);
    const live = batches.filter((b) => b.qty > 0);
    const withItem = (b) => Object.assign({}, b, { label: itemById(b.itemId) ? label(itemById(b.itemId)) : '' });
    return {
      low,
      expiring: live.filter((b) => b.expiry >= ym0 && monthEnd(b.expiry) <= soon).sort((x, y) => x.expiry.localeCompare(y.expiry)).map(withItem),
      expired: live.filter((b) => b.expiry < ym0).sort((x, y) => x.expiry.localeCompare(y.expiry)).map(withItem),
    };
  }
  app.get('/api/ph/alerts', R_, (req, res) => res.json(alerts()));
  app.get('/api/ph/reports/valuation', R_, (req, res) => {
    let cost = 0, mrp = 0, expiredCost = 0;
    const rows = items.map((it) => {
      const bs = batches.filter((b) => b.itemId === it.id && b.qty > 0);
      const good = bs.filter((b) => !expired(b)), bad = bs.filter(expired);
      const c = good.reduce((s, b) => s + Math.round(b.qty * P(b.costRate)), 0), m = good.reduce((s, b) => s + Math.round(b.qty * P(b.mrp)), 0), x = bad.reduce((s, b) => s + Math.round(b.qty * P(b.costRate)), 0);
      cost += c; mrp += m; expiredCost += x;
      return { itemId: it.id, label: label(it), qty: good.reduce((s, b) => s + b.qty, 0), expiredQty: bad.reduce((s, b) => s + b.qty, 0), cost: R(c), mrp: R(m), expiredCost: R(x) };
    }).filter((r) => r.qty || r.expiredQty);
    res.json({ rows, cost: R(cost), mrp: R(mrp), expiredCost: R(expiredCost) });
  });
  app.get('/api/ph/reports/sales', R_, (req, res) => {
    const from = ymd(req.query.from) ? req.query.from : ctx.today(), to = ymd(req.query.to) ? req.query.to : from;
    const list = sales.filter((s) => s.date >= from && s.date <= to);
    const byItem = {};
    let billed = 0, returned = 0, cancelled = 0;
    list.forEach((s) => {
      const bill = ctx.billing.byId(s.billId) || {};
      if (bill.status === 'cancelled') { cancelled += 1; return; }
      billed += P(bill.total); returned += (s.returns || []).reduce((t, r) => t + P(r.amount), 0);
      s.lines.forEach((l) => {
        const o = byItem[l.itemId] || (byItem[l.itemId] = { itemId: l.itemId, label: l.name, qty: 0, returned: 0, amount: 0 });
        l.alloc.forEach((p) => { o.qty += p.qty; o.returned += p.returned; o.amount = R(P(o.amount) + Math.round((p.qty - p.returned) * P(p.rate))); });
      });
    });
    const rows = Object.values(byItem).sort((x, y) => y.amount - x.amount);
    if (req.query.csv) {
      const q = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
      return res.type('text/csv').attachment(`pharmacy-sales-${from}-to-${to}.csv`).send(`﻿${[['Medicine', 'Sold', 'Returned', 'Amount (MRP, before bill discounts)'].map(q).join(','), ...rows.map((r) => [r.label, r.qty, r.returned, r.amount].map(q).join(','))].join('\n')}`);
    }
    res.json({ from, to, sales: list.length, cancelled, billed: R(billed), returned: R(returned), net: R(billed - returned), rows });
  });
  app.get('/api/ph/check', R_, (req, res) => res.json({ mismatches: ledgerCheck(), batches: batches.length, moves: moves.length }));

  // ------------------------------------------ opening stock (CSV import)
  const IMPORT_COLS = ['Name', 'Generic', 'Form', 'Strength', 'Unit', 'Rack', 'Reorder level', 'MRP', 'Batch no', 'Expiry (YYYY-MM)', 'Qty', 'Cost rate', 'Supplier'];
  app.get('/api/ph/import-template.csv', R_, (req, res) => {
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    res.type('text/csv').attachment('pharmacy-opening-stock.csv').send(`﻿${[IMPORT_COLS, ['Paracetamol', 'Paracetamol', 'Tab', '500 mg', 'tab', 'A1', '100', '2', 'PCM2401', '2027-06', '1000', '1.2', 'Opening stock'], ['Amoxicillin', 'Amoxicillin', 'Cap', '500 mg', 'cap', 'B2', '50', '12', 'AMX118', '2027-01', '200', '8.5', 'Opening stock']].map((r) => r.map(q).join(',')).join('\n')}`);
  });
  app.post('/api/ph/import', W_, (req, res) => {
    const rows = billingLib.csvParse(String((req.body || {}).csv || '').slice(0, 4e6));
    if (rows.length < 2) return res.status(400).json({ error: 'The file has no rows' });
    const head = rows[0].map((h) => h.trim().toLowerCase()), col = (n) => head.findIndex((h) => h === n.toLowerCase() || h.split(' (')[0] === n.toLowerCase().split(' (')[0]);
    if (col('Name') < 0) return res.status(400).json({ error: `Use the template: the first row must have ${IMPORT_COLS.join(', ')}` });
    const out = { itemsAdded: 0, itemsUpdated: 0, batches: 0, errors: [] }, a = req.acct;
    rows.slice(1).forEach((r, i) => {
      const get = (n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim() : '');
      const line = `Row ${i + 2}`;
      const b = { name: get('Name'), generic: get('Generic'), form: get('Form'), strength: get('Strength'), unit: get('Unit'), rack: get('Rack'), reorderLevel: get('Reorder level') || 0, mrpDefault: get('MRP') };
      const key = norm(label({ name: b.name, strength: b.strength, form: FORMS.find((f) => f.toLowerCase() === b.form.toLowerCase()) || 'Other' }));
      let it = items.find((x) => norm(label(x)) === key);
      if (it) {
        const upd = {}; ['generic', 'unit', 'rack'].forEach((k) => { if (b[k]) upd[k] = b[k]; }); if (get('Reorder level')) upd.reorderLevel = b.reorderLevel; if (b.mrpDefault) upd.mrpDefault = b.mrpDefault;
        const x = readItem(upd, it); if (x.error) { out.errors.push(`${line}: ${x.error}`); return; }
        Object.assign(it, x.x, { updatedAt: now() }); out.itemsUpdated += 1;
      } else {
        const x = readItem(b, null); if (x.error) { out.errors.push(`${line}: ${x.error}`); return; }
        it = Object.assign({ id: rid('IT'), active: true, createdAt: now() }, x.x, { updatedAt: now() }); items.push(it); out.itemsAdded += 1;
      }
      if (!get('Qty') || Number(get('Qty')) === 0) return;
      const qty = Number(get('Qty'));
      const exp = get('Expiry (YYYY-MM)'), mrp = Number(get('MRP') || it.mrpDefault), cost = Number(get('Cost rate') || 0), bno = get('Batch no');
      if (!(Number.isInteger(qty) && qty > 0)) { out.errors.push(`${line}: the quantity must be a whole number`); return; }
      if (!bno || !ym(exp)) { out.errors.push(`${line}: stock needs a batch number and the expiry month (YYYY-MM)`); return; }
      if (!(mrp > 0) || !(cost >= 0)) { out.errors.push(`${line}: check the MRP and cost rate`); return; }
      const bt = { id: rid('BT'), itemId: it.id, batchNo: clean(bno, 40), expiry: exp, qty: 0, costRate: R(P(cost)), mrp: R(P(mrp)), supplier: clean(get('Supplier'), 120) || 'Opening stock', invoiceNo: 'OPENING', receivedAt: ctx.today(), by: acc.displayName(a) };
      batches.push(bt); bt.qty += qty; move('in', bt, qty, 'Opening stock', a); out.batches += 1;
    });
    saveItems(); saveBatches(); saveMoves();
    audit(a.email, 'import', `+${out.itemsAdded} ~${out.itemsUpdated} batches=${out.batches} !${out.errors.length}`);
    res.json(Object.assign({ ok: true }, out));
  });

  const api = {
    ledgerCheck, alerts,
    overview(a) {
      if (!phRead(a)) return {};
      const x = alerts();
      return { phLow: x.low.length, phExpiring: x.expiring.length, phExpired: x.expired.length };
    },
  };
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push(api.overview);
  return api;
}

module.exports = { mount, pharm, phRead, ledgerCheck };
