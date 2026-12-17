// Lab portal — order intake and samples: one order screen for every patient (hospital register, HN), prices from the
// test master (or a client centre's own rate list), the bill made through billing (cash / client credit / the
// admission's charges / later), lab numbers per fiscal year (L-8384-000001), one sample ID per tube (L-…-A, -B) with
// the tests that share a specimen and container, and the sample statuses: ordered → collected → received (or rejected
// → a redraw sample goes back to phlebotomy). Inbound sources (OPD doctors' orders, website home collections, ward
// investigation orders, client pickups) are accepted into the same queue.
const acc = require('./accounts');

const PRIORITY = ['routine', 'urgent', 'stat'];
const COLLECTION = ['walkin', 'ward', 'home', 'centre'];

function mount(app, L) {
  const { ctx, S, M, save, audit, whoOf, today, G, now, rid, clean, isObj, ymd, nepalDay, P, R, core } = L;
  const orderById = (id) => S.orders.find((o) => o.id === id);
  const label = (a) => acc.displayName(a);

  // ------------------------------------------------------------- helpers
  function patientFor(hpatientId) {
    const p = ctx.counter ? ctx.counter.full(String(hpatientId || '')) : null;
    if (!p) return null;
    let dobAd = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(p.dobBs || '')) { try { const BS = require('../public/assets/bs.js'); const m = p.dobBs.split('-').map(Number); dobAd = BS.toAD(m[0], m[1], m[2]); } catch (_) { dobAd = ''; } }
    return { hpatientId: p.id, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit || 'Y', sex: p.sex, phone: p.phone || '', address: p.address || '', ageDays: core.ageDays(p.age, p.ageUnit, dobAd, today()) };
  }
  function orderStatus(o) {
    if (o.cancelled) return 'cancelled';
    const live = o.items.filter((i) => i.status !== 'cancelled');
    if (!live.length) return 'cancelled';
    if (live.every((i) => i.status === 'sent')) return 'sent';
    if (live.every((i) => ['verified', 'sent'].includes(i.status))) return 'verified';
    if (live.some((i) => ['verified', 'sent'].includes(i.status))) return 'partial';
    if (live.some((i) => ['resulted'].includes(i.status))) return 'resulted';
    if (live.some((i) => ['received', 'running', 'outsourced'].includes(i.status))) return 'in-lab';
    if (live.some((i) => i.status === 'collected')) return 'collected';
    return 'ordered';
  }
  function refDoctor(b) {
    if (!isObj(b)) return { kind: '', id: '', name: clean(b, 80) };
    if (b.kind === 'inhouse' || (b.id && ctx.doctors().some((d) => d.id === b.id))) { const d = ctx.doctors().find((x) => x.id === b.id); if (d) return { kind: 'inhouse', id: d.id, name: d.name.en }; }
    if (b.kind === 'outside' && b.id) { const d = M.outsideDoctors.find((x) => x.id === b.id); if (d) return { kind: 'outside', id: d.id, name: d.name }; }
    return { kind: '', id: '', name: clean(b.name, 80) };
  }
  // Expand the asked tests / panels into billing lines and order items. A profile or package is one billing line at its
  // own price; its tests share that price in proportion to their own prices (for test-wise revenue). A client centre's
  // rate list (a price per code) or its % off the hospital price applies line by line.
  function price(code, base, client) {
    if (client) {
      const list = client.rates || {};
      if (list[code] !== undefined && list[code] !== '' && Number(list[code]) >= 0) return Number(list[code]);
      if (base != null && Number(client.ratePct) > 0) return R(Math.round(P(base) * (100 - Number(client.ratePct)) / 100));
    }
    return base;
  }
  function expand(reqItems, client) {
    const lines = [], items = [], missing = [], seen = new Set();
    (Array.isArray(reqItems) ? reqItems : []).slice(0, 80).forEach((x) => {
      const pid = x && (x.panelId || (x.kind === 'panel' && x.id)), tid = x && (x.testId || (x.kind !== 'panel' && x.id));
      if (pid) {
        const p = L.panelById(String(pid)); if (!p || p.active === false) return;
        const base = L.priceOf(p), rate = price(p.code, base, client);
        if (rate == null) missing.push(p.name);
        lines.push({ kind: 'panel', refId: p.id, code: p.code, name: p.name, priceId: p.priceId || '', base, rate });
        const tests = p.tests.map((id) => L.testById(id)).filter((t) => t && !seen.has(t.id));
        // a package with per-test rate / discount lines shares its price by the lines' nets, else by the single prices
        const worth = (t) => (p.lines && p.lines.length && L.lineNet ? (L.lineNet(p, t.id) ?? 0) / 100 : L.priceOf(t) || 0);
        const sum = tests.reduce((s, t) => s + worth(t), 0);
        tests.forEach((t) => { seen.add(t.id); items.push({ t, panelId: p.id, panelName: p.name, price: rate == null ? 0 : sum ? R(Math.round(P(rate) * worth(t) / sum)) : R(Math.round(P(rate) / tests.length)) }); });
      } else if (tid) {
        const t = L.testById(String(tid)); if (!t || t.active === false || seen.has(t.id)) return;
        seen.add(t.id);
        const base = L.priceOf(t), rate = x.rate !== undefined && x.rate !== '' && x.rate !== null && Number(x.rate) >= 0 ? Number(x.rate) : price(t.code, base, client);
        if (rate == null) missing.push(t.name);
        lines.push({ kind: 'test', refId: t.id, code: t.code, name: t.name, priceId: t.priceId || '', base, rate });
        items.push({ t, price: rate == null ? 0 : rate });
      }
    });
    const total = R(lines.reduce((s, l) => s + P(l.rate || 0), 0));
    return { lines, items, missing, total };
  }
  function nextLabNo() {
    const fy = ctx.billing ? ctx.billing.fiscalYear(today()) : { code: '0000', label: '' };
    const used = S.orders.filter((o) => o.fy === fy.code).reduce((m, o) => Math.max(m, Number(String(o.labNo).split('-')[2]) || 0), 0);
    const n = Math.max(Number(S.seq.fy[fy.code]) || 0, used) + 1;
    S.seq.fy[fy.code] = n; save('seq');
    return { labNo: core.labNumber(fy.code, n), fy: fy.code, fyLabel: fy.label };
  }
  function makeSamples(o, items) {
    const groups = core.groupTubes(items.map((i) => ({ id: i.id, specimen: i.specimen, container: i.container })));
    const start = o.samples.length;
    groups.forEach((g, k) => {
      const s = { id: `${o.labNo}-${core.tubeLetter(start + k)}`, specimen: g.specimen, container: g.container, items: g.items.map((x) => x.id), status: 'ordered', createdAt: now() };
      o.samples.push(s);
      g.items.forEach((x) => { const it = o.items.find((i) => i.id === x.id); it.sampleId = s.id; });
    });
  }
  function history(o, a, action) { o.history.push({ at: now(), by: a ? label(a) : 'system', action }); }
  function clientUnbilled(clientId) {
    return R(S.orders.filter((o) => !o.cancelled && o.money && o.money.mode === 'credit' && o.money.creditClientId === clientId && !o.money.invoiceId).reduce((s, o) => s + P(o.money.net), 0));
  }
  function clientDue(clientId) {
    const inv = S.invoices.filter((x) => x.clientId === clientId && x.status !== 'cancelled').reduce((s, x) => { const b = ctx.billing && x.billId ? ctx.billing.byId(x.billId) : null; return s + P(b ? b.due : x.due || 0); }, 0);
    return R(inv + P(clientUnbilled(clientId)));
  }
  L.clientUnbilled = clientUnbilled; L.clientDue = clientDue;

  // Billing of an order (or the part not billed yet). mode: cash (a bill now, paid in full / part / left due),
  // credit (a client centre's account — no bill now, on the client's periodic invoice), admission (charges of the
  // patient's open admission, on its final bill), later (not billed yet).
  function bill(o, b, a, lines) {
    const mode = ['cash', 'credit', 'admission', 'later'].includes(b.mode) ? b.mode : 'cash';
    const total = R(lines.reduce((s, l) => s + P(l.rate || 0), 0));
    if (mode === 'later' || !lines.length) return { money: { mode: 'later', total, net: total, discount: 0 } };
    if (lines.some((l) => l.rate == null)) return { status: 400, error: `Type the price of: ${lines.filter((l) => l.rate == null).map((l) => l.name).join(', ')}` };
    if (mode === 'credit') {
      const cl = S.clients.find((c) => c.id === (b.clientId || o.clientId) && c.active !== false);
      if (!cl) return { status: 400, error: 'Credit is only for a client centre / corporate account. Choose the client.' };
      const limit = Number(cl.creditLimit) || 0, after = R(P(clientDue(cl.id)) + P(total));
      if (limit > 0 && after > limit && !b.force) return { status: 409, error: `Credit limit of ${cl.name} is Rs ${limit}; with this order the dues would be Rs ${after}.`, creditWarning: { limit, after } };
      return { money: { mode, total, net: total, discount: 0, creditClientId: cl.id, at: now() } };
    }
    if (mode === 'admission') {
      if (!ctx.ipd || !ctx.ipd.addCharge) return { status: 400, error: 'Admission charges are not available' };
      const ad = ctx.ipd.admissionOf(o.patient.hpatientId);
      if (!ad) return { status: 400, error: 'This patient has no open admission' };
      const ids = [];
      for (const l of lines) { const r = ctx.ipd.addCharge(ad.id, { priceId: l.rate === l.base ? l.priceId : '', code: l.code, name: `${l.name} (${o.labNo})`, rate: l.rate, lisRef: o.labNo }, a); if (r.error) return r; ids.push(r.charge.id); }
      return { money: { mode, total, net: total, discount: 0, admissionId: ad.id, ipNo: ad.ipNo, chargeIds: ids, at: now() } };
    }
    if (!ctx.billing) return { status: 400, error: 'Billing is not available' };
    const r = ctx.billing.createBill({ hpatientId: o.patient.hpatientId, items: lines.map((l) => ({ priceId: l.rate === l.base && l.priceId ? l.priceId : undefined, code: l.code, name: `${l.name}`, category: 'Lab', qty: 1, rate: l.rate })),
      discount: b.discount, discountPct: b.discountPct, discountReason: b.discountReason, payments: b.payments, note: `Lab ${o.labNo}` }, a, { labDesk: true, trustedRate: true, lisRef: o.labNo });
    if (r.error) return r;
    return { money: { mode, total, discount: r.bill.discount, net: r.bill.total, billId: r.bill.id, billNo: r.bill.no, at: now() } };
  }

  // --------------------------------------------------------------- patients
  app.get('/api/l/patients', G.lab, (req, res) => res.json(ctx.counter && String(req.query.q || '').trim().length >= 2 ? ctx.counter.lookup(req.query.q).map((p) => Object.assign(p, { admission: ctx.ipd && ctx.ipd.admissionOf ? ctx.ipd.admissionOf(p.id) : null })) : []));
  app.post('/api/l/patients', G.role('reception'), (req, res) => {
    const r = ctx.counter.register(req.body || {}, req.acct);
    if (r.error) return res.status(r.status || 400).json(r);
    audit(whoOf(req.acct), 'register', r.patient.hn, r.patient.name);
    res.json({ ok: true, patient: r.patient });
  });
  app.get('/api/l/patients/:id', G.lab, (req, res) => {
    const p = patientFor(req.params.id); if (!p) return res.status(404).json({ error: 'Patient not found' });
    res.json({ patient: p, admission: ctx.ipd && ctx.ipd.admissionOf ? ctx.ipd.admissionOf(p.hpatientId) : null, orders: S.orders.filter((o) => o.patient.hpatientId === p.hpatientId).slice(-30).reverse().map(listView) });
  });

  // ----------------------------------------------------------------- orders
  function listView(o) {
    return { id: o.id, labNo: o.labNo, date: o.date, at: o.at, patient: { hpatientId: o.patient.hpatientId, hn: o.patient.hn, name: o.patient.name, age: o.patient.age, ageUnit: o.patient.ageUnit, sex: o.patient.sex, phone: o.patient.phone },
      priority: o.priority, collection: o.collection, clientId: o.clientId || '', refDoctor: o.refDoctor, status: orderStatus(o), source: o.source, money: o.money,
      tests: o.items.filter((i) => i.status !== 'cancelled').map((i) => ({ id: i.id, code: i.code, short: i.short, dept: i.dept, status: i.status, flag: i.anyFlag || '', critical: !!(i.critical && i.critical.length) })),
      samples: o.samples.map((s) => ({ id: s.id, status: s.status, specimen: s.specimen, container: s.container })), sent: (o.report && o.report.dispatch || []).length };
  }
  L.listView = listView; L.orderStatus = orderStatus; L.orderById = orderById; L.patientFor = patientFor; L.history = history; L.expand = expand; L.bill = bill;
  app.post('/api/l/estimate', G.lab, (req, res) => {
    const b = req.body || {}, cl = b.clientId ? S.clients.find((c) => c.id === b.clientId) : null;
    const x = expand(b.items, cl);
    res.json({ lines: x.lines, total: x.total, missing: x.missing, tests: x.items.map((i) => ({ code: i.t.code, name: i.t.name, specimen: i.t.specimen, container: i.t.container, fasting: !!i.t.fasting, tat: i.t.tat })), client: cl ? cl.name : '', fasting: x.items.some((i) => i.t.fasting) });
  });
  // opts (server code only, never from a request body): { noBill } — Quick Report's new report (lis-quick-new.js):
  // no bill, no price on the order, money.mode 'nobill', so billing summaries leave it out.
  function createOrder(b, a, opts) {
    const noBill = !!(opts && opts.noBill);
    const p = patientFor(b.hpatientId);
    if (!p) return { status: 400, error: 'Choose the patient from the hospital register (or register them first)' };
    const cl = b.clientId ? S.clients.find((c) => c.id === b.clientId && c.active !== false && c.type !== 'outsource') : null;
    if (b.clientId && !cl) return { status: 400, error: 'Choose the client centre from the list' };
    const x = expand(b.items, cl);
    if (!x.items.length) return { status: 400, error: 'Add at least one test' };
    const lab = nextLabNo();
    const o = {
      id: rid('LO'), labNo: lab.labNo, fy: lab.fy, fyLabel: lab.fyLabel, date: today(), at: now(), by: label(a), byId: a.id,
      patient: Object.assign(p, { pregnant: !!b.pregnant }), refDoctor: refDoctor(b.refDoctor), clientId: cl ? cl.id : '', priority: PRIORITY.includes(b.priority) ? b.priority : 'routine',
      collection: COLLECTION.includes(b.collection) ? b.collection : 'walkin', location: clean(b.location, 160), clinical: clean(b.clinical, 500), fasting: ['yes', 'no', ''].includes(b.fasting) ? b.fasting : '',
      source: isObj(b.source) ? { kind: clean(b.source.kind, 12), ref: clean(b.source.ref, 80), doc: clean(b.source.doc, 32), pid: clean(b.source.pid, 32), admissionId: clean(b.source.admissionId, 30) } : { kind: 'desk' },
      items: [], samples: [], lines: x.lines, money: null, report: { version: 0, dispatch: [], downloads: [] }, history: [],
    };
    if (b.collection === 'ward' && !o.location && ctx.ipd && ctx.ipd.admissionOf) { const ad = ctx.ipd.admissionOf(p.hpatientId); if (ad) o.location = `Ward bed ${ad.bedName} (${ad.ipNo})`; }
    if (noBill) { o.noBill = true; o.lines = o.lines.map((l) => Object.assign({}, l, { rate: 0 })); }
    x.items.forEach((i) => o.items.push({ id: rid('LI'), testId: i.t.id, code: i.t.code, name: i.t.name, short: i.t.short, dept: i.t.dept, layout: i.t.layout, specimen: i.t.specimen, container: i.t.container, tat: i.t.tat, panelId: i.panelId || '', panelName: i.panelName || '', price: noBill ? 0 : i.price, status: 'ordered', results: {}, history: [] }));
    // tests with a default outsource partner are marked; they still get a sample here (sent on the manifest)
    o.items.forEach((it) => { const t = L.testById(it.testId); if (t && t.outsource && S.clients.some((c) => c.id === t.outsource)) it.outsource = { partnerId: t.outsource, status: 'to-send' }; });
    makeSamples(o, o.items);
    const bl = noBill ? { money: { mode: 'nobill', noBill: true, total: 0, net: 0, discount: 0, at: now() } } : bill(o, Object.assign({}, b.billing || {}, { clientId: o.clientId }), a, x.lines);
    if (bl.error) { S.seq.fy[o.fy] -= 1; save('seq'); return bl; }
    o.money = bl.money;
    history(o, a, `ordered ${o.items.length} test(s)${noBill ? ' in Quick Report (new report, no bill)' : o.money.billNo ? `, bill ${o.money.billNo}` : o.money.mode === 'credit' ? ', on client credit' : o.money.mode === 'admission' ? `, on ${o.money.ipNo} charges` : ', not billed yet'}`);
    if (b.collection === 'walkin' && b.collectNow) o.samples.forEach((s) => { s.status = 'collected'; s.collectedAt = now(); s.collectedBy = label(a); o.items.filter((i) => s.items.includes(i.id)).forEach((i) => { i.status = 'collected'; }); });
    S.orders.push(o); save('orders');
    audit(whoOf(a), 'order', o.labNo, `${p.hn} ${o.items.map((i) => i.code).join(',')} ${o.money.mode} ${o.money.net}`);
    L.afterCreate && L.afterCreate(o, a);
    return { order: o };
  }
  L.createOrder = createOrder;
  app.post('/api/l/orders', G.role('reception'), (req, res) => {
    const r = createOrder(req.body || {}, req.acct);
    if (r.error) return res.status(r.status || 400).json(r);
    res.json({ ok: true, order: L.fullView(r.order, req.acct) });
  });
  app.get('/api/l/orders', G.lab, (req, res) => {
    const q = req.query, s = String(q.q || '').trim().toLowerCase();
    let list = S.orders;
    if (ymd(q.from) || ymd(q.to)) { const f = ymd(q.from) ? q.from : q.to, t = ymd(q.to) ? q.to : q.from; list = list.filter((o) => o.date >= f && o.date <= t); }
    else if (ymd(q.date)) list = list.filter((o) => o.date === q.date);
    else if (!s) list = list.filter((o) => o.date >= addDays(today(), -2) || !['verified', 'sent', 'cancelled'].includes(orderStatus(o)));
    if (q.status) list = list.filter((o) => orderStatus(o) === q.status);
    if (q.dept) list = list.filter((o) => o.items.some((i) => i.dept === q.dept && i.status !== 'cancelled'));
    if (q.test) list = list.filter((o) => o.items.some((i) => i.testId === q.test));
    if (q.clientId) list = list.filter((o) => o.clientId === q.clientId);
    if (s) list = list.filter((o) => `${o.labNo} ${o.patient.name} ${o.patient.hn} ${o.patient.phone} ${o.samples.map((x) => x.id).join(' ')}`.toLowerCase().includes(s));
    const rank = { stat: 0, urgent: 1, routine: 2 };
    res.json(list.slice(-600).map(listView).sort((x, y) => (rank[x.priority] - rank[y.priority]) || String(y.at).localeCompare(String(x.at))));
  });
  function addDays(d, n) { return new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10); }
  L.addDays = addDays;
  // Scan or type: a lab number or a sample ID (barcode) opens the order.
  app.get('/api/l/find', G.lab, (req, res) => {
    const code = String(req.query.code || '').trim().toUpperCase().replace(/^\*|\*$/g, '');
    if (!code) return res.status(400).json({ error: 'Scan or type a lab number or sample ID' });
    const o = S.orders.find((x) => x.labNo === code || x.samples.some((s) => s.id === code)) || S.orders.find((x) => x.labNo.endsWith(`-${code.padStart(6, '0')}`) && x.fy === S.orders[S.orders.length - 1].fy);
    if (!o) return res.status(404).json({ error: `Nothing found for ${code}` });
    res.json({ id: o.id, labNo: o.labNo, sampleId: o.samples.some((s) => s.id === code) ? code : '' });
  });
  app.get('/api/l/orders/:id', G.lab, (req, res) => { const o = orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' }); res.json(L.fullView(o, req.acct)); });
  app.post('/api/l/orders/:id/bill', G.role('reception'), (req, res) => {
    const o = orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    if (o.noBill) return res.status(409).json({ error: 'This report was made in Quick Report without a bill, so it is not billed. Make a new order to bill the tests.' });
    if (o.money && o.money.mode !== 'later') return res.status(409).json({ error: `Already billed (${o.money.billNo || o.money.mode})` });
    const live = new Set(o.items.filter((i) => i.status !== 'cancelled').map((i) => i.panelId || i.testId));
    const lines = o.lines.filter((l) => live.has(l.refId)).map((l) => Object.assign({}, l, (req.body || {}).rates && req.body.rates[l.refId] !== undefined && l.rate == null ? { rate: Number(req.body.rates[l.refId]) } : {}));
    const bl = bill(o, req.body || {}, req.acct, lines);
    if (bl.error) return res.status(bl.status || 400).json(bl);
    o.money = bl.money; o.lines = lines; history(o, req.acct, `billed: ${bl.money.billNo || bl.money.mode}`); save('orders');
    audit(whoOf(req.acct), 'order-bill', o.labNo, `${bl.money.mode} ${bl.money.net}`);
    res.json({ ok: true, order: L.fullView(o, req.acct) });
  });
  app.post('/api/l/orders/:id/cancel', G.role('reception'), (req, res) => {
    const o = orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    const reason = clean((req.body || {}).reason, 200);
    if (reason.length < 3) return res.status(400).json({ error: 'Give the reason' });
    const ids = Array.isArray(req.body.itemIds) && req.body.itemIds.length ? req.body.itemIds : o.items.map((i) => i.id);
    const items = o.items.filter((i) => ids.includes(i.id) && i.status !== 'cancelled');
    if (items.some((i) => ['verified', 'sent'].includes(i.status))) return res.status(409).json({ error: 'A verified test cannot be cancelled (amend it instead)' });
    items.forEach((i) => { i.status = 'cancelled'; i.cancelled = { at: now(), by: label(req.acct), reason }; });
    o.samples.forEach((s) => { if (s.items.every((id) => (o.items.find((i) => i.id === id) || {}).status === 'cancelled') && !['rejected'].includes(s.status)) s.status = 'cancelled'; });
    if (o.items.every((i) => i.status === 'cancelled')) o.cancelled = { at: now(), by: label(req.acct), reason };
    history(o, req.acct, `cancelled ${items.map((i) => i.code).join(', ')}: ${reason}${o.money && o.money.billNo ? ` (bill ${o.money.billNo}: refund / cancel it in Billing)` : ''}`);
    save('orders');
    audit(whoOf(req.acct), 'order-cancel', o.labNo, `${items.map((i) => i.code).join(',')} ${reason}`);
    if (o.source && o.source.kind === 'online' && o.cancelled && ctx.labOnline) ctx.labOnline.setStatus(o.source.ref, 'cancelled', label(req.acct));
    res.json({ ok: true, order: L.fullView(o, req.acct), billNote: o.money && o.money.billNo ? `Bill ${o.money.billNo} is not changed by this. Management cancels or refunds it in Billing.` : '' });
  });

  // ---------------------------------------------------------------- samples
  function findSample(sid) {
    sid = String(sid || '').trim().toUpperCase();
    for (const o of S.orders) { const s = o.samples.find((x) => x.id === sid); if (s) return { o, s }; }
    return null;
  }
  L.findSample = findSample;
  const itemsOf = (o, s) => o.items.filter((i) => s.items.includes(i.id) && i.status !== 'cancelled');
  function collect(o, s, a, at) {
    if (!core.canMoveSample(s.status, 'collected')) return { status: 409, error: `Sample ${s.id} is ${s.status}` };
    s.status = 'collected'; s.collectedAt = at || now(); s.collectedBy = label(a); s.collectedById = a.id;
    itemsOf(o, s).forEach((i) => { if (i.status === 'ordered') i.status = 'collected'; });
    history(o, a, `sample ${s.id} collected`);
    if (o.source && o.source.kind === 'online' && ctx.labOnline) ctx.labOnline.setStatus(o.source.ref, 'collected', label(a));
    L.afterCollect && L.afterCollect(o, s, a);
    return { ok: true };
  }
  function receive(o, s, a) {
    if (s.status === 'ordered') { const c = collect(o, s, a); if (c.error) return c; }
    if (!core.canMoveSample(s.status, 'received')) return { status: 409, error: `Sample ${s.id} is ${s.status}` };
    s.status = 'received'; s.receivedAt = now(); s.receivedBy = label(a);
    itemsOf(o, s).forEach((i) => { if (['ordered', 'collected'].includes(i.status)) i.status = i.outsource && i.outsource.status === 'to-send' ? 'outsourced' : 'received'; });
    history(o, a, `sample ${s.id} received in the lab`);
    if (o.source && o.source.kind === 'online' && ctx.labOnline) ctx.labOnline.setStatus(o.source.ref, 'processing', label(a));
    return { ok: true };
  }
  L.receive = receive; L.collect = collect;
  // qty / labels / remarks on a sample (any of them may be left out; an empty string clears qty and remarks)
  L.sampleDetails = (s, b) => {
    if (b.qty !== undefined) { const q = clean(b.qty, 30); if (q) s.qty = q; else delete s.qty; }
    if (b.labels !== undefined && b.labels !== '') { const n = Number(b.labels); if (!Number.isInteger(n) || n < 1 || n > 10) return { error: 'Labels to print: 1 to 10' }; s.labels = n; }
    if (b.remarks !== undefined) { const r = clean(b.remarks, 200); if (r) s.remarks = r; else delete s.remarks; }
    return { ok: true };
  };
  app.get('/api/l/samples', G.lab, (req, res) => {
    const st = String(req.query.status || 'ordered'), out = [];
    S.orders.forEach((o) => {
      if (o.cancelled) return;
      o.samples.forEach((s) => {
        if (st !== 'all' && s.status !== st) return;
        if (st === 'all' && o.date < addDays(today(), -1)) return;
        const its = itemsOf(o, s);
        if (!its.length) return;
        out.push({ id: s.id, orderId: o.id, labNo: o.labNo, status: s.status, specimen: s.specimen, container: s.container, tests: its.map((i) => i.short || i.code), priority: o.priority, collection: o.collection, location: o.location || (o.collection === 'walkin' ? 'Lab collection room' : ''),
          patient: { name: o.patient.name, hn: o.patient.hn, age: o.patient.age, ageUnit: o.patient.ageUnit, sex: o.patient.sex, phone: o.patient.phone, address: o.patient.address }, at: o.at, collectedAt: s.collectedAt || '', redrawOf: s.redrawOf || '', fasting: o.fasting, clientId: o.clientId, qty: s.qty || '', labels: s.labels || 1, remarks: s.remarks || '' });
      });
    });
    const rank = { stat: 0, urgent: 1, routine: 2 };
    res.json(out.sort((x, y) => (rank[x.priority] - rank[y.priority]) || String(x.at).localeCompare(String(y.at))));
  });
  app.post('/api/l/samples/:sid/:action', G.lab, (req, res) => {
    const f = findSample(req.params.sid), a = req.acct, act = req.params.action;
    if (!f) return res.status(404).json({ error: `Sample ${req.params.sid} not found` });
    const { o, s } = f;
    let r;
    // MediMaster's Collect Sample dialog: quantity (e.g. "3 mL", "2 tubes"), how many labels to print, remarks per tube
    if (['collect', 'receive', 'details'].includes(act) && L.sampleDetails) { const d = L.sampleDetails(s, req.body || {}); if (d.error) return res.status(400).json(d); }
    if (act === 'details') {
      if (!['phlebotomy', 'technician', 'reception'].some((x) => L.can(a, x))) return res.status(403).json({ error: 'Not allowed' });
      history(o, a, `sample ${s.id} details: qty ${s.qty || '-'}, labels ${s.labels || 1}${s.remarks ? `, ${s.remarks}` : ''}`);
      save('orders'); audit(whoOf(a), 'sample-details', s.id, `${s.qty || ''} ×${s.labels || 1} ${s.remarks || ''}`);
      return res.json({ ok: true, order: listView(o), sample: { id: s.id, qty: s.qty || '', labels: s.labels || 1, remarks: s.remarks || '' } });
    }
    if (act === 'collect') { if (!L.can(a, 'phlebotomy')) return res.status(403).json({ error: 'This needs the lab role “phlebotomy”.' }); const at = req.body && req.body.at && Date.parse(req.body.at) <= Date.now() + 60e3 ? new Date(req.body.at).toISOString() : null; r = collect(o, s, a, at); }
    else if (act === 'receive') { if (!['phlebotomy', 'technician', 'reception'].some((x) => L.can(a, x))) return res.status(403).json({ error: 'Not allowed' }); r = receive(o, s, a); }
    else if (act === 'reject') {
      if (!['technician', 'phlebotomy', 'verifier'].some((x) => L.can(a, x))) return res.status(403).json({ error: 'Not allowed' });
      const reason = core.REJECT_REASONS.includes((req.body || {}).reason) ? req.body.reason : '';
      if (!reason) return res.status(400).json({ error: 'Choose the reason' });
      if (!['collected', 'received'].includes(s.status)) return res.status(409).json({ error: `Sample ${s.id} is ${s.status}` });
      const its = itemsOf(o, s);
      if (its.some((i) => ['resulted', 'verified', 'sent'].includes(i.status))) return res.status(409).json({ error: 'Results are already entered on this sample' });
      s.status = 'rejected'; s.rejected = { at: now(), by: label(a), reason, note: clean(req.body.note, 200) };
      // the redraw: a new tube for the same tests, back on the phlebotomy list
      const n = { id: `${o.labNo}-${core.tubeLetter(o.samples.length)}`, specimen: s.specimen, container: s.container, items: its.map((i) => i.id), status: 'ordered', createdAt: now(), redrawOf: s.id };
      o.samples.push(n); s.redrawId = n.id;
      its.forEach((i) => { i.status = 'ordered'; i.sampleId = n.id; i.history = i.history || []; i.history.push({ at: now(), action: `sample ${s.id} rejected (${reason}); redraw ${n.id}` }); });
      history(o, a, `sample ${s.id} rejected: ${reason}${s.rejected.note ? ` (${s.rejected.note})` : ''}; redraw requested as ${n.id}`);
      audit(whoOf(a), 'sample-reject', s.id, `${reason} → ${n.id}`);
      if (ctx.notify) ctx.notify({ staff: ['lab'] }, { title: `Redraw needed: ${o.patient.name} (${n.id})`, body: `Sample ${s.id} was rejected: ${reason}. Collect a new ${s.container || s.specimen} sample.`, link: '/lab.html#samples', email: false });
      r = { ok: true, redraw: n.id };
    } else return res.status(404).json({ error: 'Unknown action' });
    if (r.error) return res.status(r.status || 400).json(r);
    save('orders');
    if (act !== 'reject') audit(whoOf(a), `sample-${act}`, s.id, `${o.labNo}${s.qty ? ` qty ${s.qty}` : ''}${s.labels > 1 ? ` labels ${s.labels}` : ''}${s.remarks ? ` · ${s.remarks}` : ''}`);
    res.json(Object.assign({ order: listView(o) }, r));
  });

  // ------------------------------------------------------- inbound sources
  // Open orders from elsewhere, not yet accepted into the lab: OPD doctors' lab orders, website home-collection
  // bookings, ward investigation orders (read-only: identity + the order text) and client centre pickups.
  function accepted(kind, ref) { return S.orders.some((o) => !o.cancelled && o.source && o.source.kind === kind && o.source.ref === ref); }
  app.get('/api/l/inbound', G.lab, (req, res) => {
    const opd = ctx.opd ? ctx.opd.labOrders().filter((x) => x.status === 'pending' && !accepted('opd', `${x.doctorId}/${x.id}`)).map((x) => Object.assign({}, x, { ref: `${x.doctorId}/${x.id}`, hpatient: ctx.counter ? (ctx.counter.linkedPatient(x.doctorId, x.id) ? ctx.counter.patient(ctx.counter.linkedPatient(x.doctorId, x.id).id) : null) : null })) : [];
    const online = ctx.labOnline ? ctx.labOnline.all().filter((x) => !['done', 'cancelled'].includes(x.status) && !accepted('online', x.id)).map((x) => ({ id: x.id, code: x.code, name: x.name, age: x.age, sex: x.sex, phone: x.phone, address: x.address, date: x.date, slot: x.slot, tests: x.tests, status: x.status, payMethod: x.payMethod, payStatus: x.payStatus, total: x.total, note: x.note })) : [];
    const ward = ctx.ipd && ctx.ipd.investigationOrders ? ctx.ipd.investigationOrders(today()).filter((x) => !accepted('ward', x.id)) : [];
    const pickups = S.pickups.filter((p) => p.clientId && ['requested', 'assigned', 'reached', 'collected'].includes(p.status) && !p.orderId).map((p) => ({ id: p.id, code: p.code, clientId: p.clientId, client: (S.clients.find((c) => c.id === p.clientId) || {}).name || '', patient: p.patient, tests: p.tests, refDoctor: p.refDoctor }));
    res.json({ opd, online, ward, pickups });
  });
  // Tests for an order text: matched ones and the words that need a manual pick.
  app.post('/api/l/inbound/match', G.lab, (req, res) => {
    const b = req.body || {};
    if (b.kind === 'opd') { const x = ctx.opd && ctx.opd.labOrder(String(b.doc || ''), String(b.pid || '')); if (!x) return res.status(404).json({ error: 'This OPD order no longer exists' }); return res.json(Object.assign({ order: x }, L.matchText(x.orderText, x.rows))); }
    if (b.kind === 'online') { const x = ctx.labOnline && ctx.labOnline.byId(String(b.id || '')); if (!x) return res.status(404).json({ error: 'Not found' }); const m = { tests: [], panels: [], unmatched: [] }; x.tests.forEach((t) => { const r = L.matchText(t.name); r.tests.forEach((id) => m.tests.includes(id) || m.tests.push(id)); r.panels.forEach((id) => m.panels.includes(id) || m.panels.push(id)); m.unmatched.push(...r.unmatched); }); return res.json(Object.assign({ order: x }, m)); }
    res.json(L.matchText(String(b.text || '').slice(0, 2000)));
  });
  // Accept an inbound order: the same as a new order, with the source kept (so results flow back to it).
  app.post('/api/l/inbound/accept', G.role('reception'), (req, res) => {
    const b = req.body || {}, src = isObj(b.source) ? b.source : {};
    const kind = src.kind, ref = kind === 'opd' ? `${clean(src.doc, 32)}/${clean(src.pid, 32)}` : clean(src.ref, 60);
    if (!['opd', 'online', 'ward', 'pickup'].includes(kind)) return res.status(400).json({ error: 'Unknown source' });
    if (accepted(kind, ref)) return res.status(409).json({ error: 'This order was already accepted' });
    if (kind === 'opd' && !(ctx.opd && ctx.opd.labOrder(clean(src.doc, 32), clean(src.pid, 32)))) return res.status(404).json({ error: 'This OPD order no longer exists' });
    if (kind === 'online' && !(ctx.labOnline && ctx.labOnline.byId(ref))) return res.status(404).json({ error: 'Booking not found' });
    if (kind === 'ward') { const w = ctx.ipd.investigationOrders().find((x) => x.id === ref); if (!w) return res.status(404).json({ error: 'Ward order not found or not open' }); b.hpatientId = w.hpatientId; b.collection = 'ward'; }
    const pk = kind === 'pickup' ? S.pickups.find((p) => p.id === ref) : null;
    if (kind === 'pickup') { if (!pk) return res.status(404).json({ error: 'Pickup not found' }); b.clientId = pk.clientId; b.collection = 'centre'; if (!b.refDoctor && pk.refDoctor) b.refDoctor = { name: pk.refDoctor }; }
    b.source = { kind, ref, doc: kind === 'opd' ? clean(src.doc, 32) : '', pid: kind === 'opd' ? clean(src.pid, 32) : '' };
    if (kind === 'opd' && !b.refDoctor) b.refDoctor = { kind: 'inhouse', id: clean(src.doc, 32) };
    const r = createOrder(b, req.acct);
    if (r.error) return res.status(r.status || 400).json(r);
    const o = r.order;
    if (kind === 'online' && ctx.labOnline) ctx.labOnline.setStatus(ref, 'scheduled', label(req.acct), { lisOrderId: o.id, lisLabNo: o.labNo });
    if (pk) { pk.orderId = o.id; pk.labNo = o.labNo; L.pickupStage && L.pickupStage(pk, 'received', req.acct, `lab no. ${o.labNo}`); o.samples.forEach((s) => { s.status = 'collected'; s.collectedAt = pk.collectedAt || now(); s.collectedBy = pk.riderName || 'centre'; }); o.items.forEach((i) => { if (i.status === 'ordered') i.status = 'collected'; }); save('pickups'); save('orders'); }
    audit(whoOf(req.acct), 'inbound-accept', o.labNo, `${kind} ${ref}`);
    res.json({ ok: true, order: L.fullView(o, req.acct) });
  });
}

module.exports = { mount, PRIORITY, COLLECTION };
