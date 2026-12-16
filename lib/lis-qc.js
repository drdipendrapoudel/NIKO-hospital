// Lab portal — quality and management: internal QC (control materials, daily runs, Levey-Jennings data, Westgard rules
// worked out here on the server, the verification gate: off / warn / block), EQA log, reagents and consumables (lots,
// expiry, stock in / out, consumption per test, low-stock and expiry alerts), equipment (maintenance and calibration
// due), non-conformance / incident log, temperature logs (out-of-range flagged); the dashboard and the MIS reports
// (BS date range, CSV) and the lab audit log (lis-audit.log).
const fs = require('fs');
const path = require('path');
const store = require('./store');

const NC_KINDS = ['Pre-analytical', 'Analytical', 'Post-analytical', 'Complaint', 'Safety', 'Equipment', 'Other'];
const PLACES = { Fridge: [2, 8], Freezer: [-30, -15], Room: [15, 30], Incubator: [35, 37.5] };

function mount(app, L) {
  const { ctx, S, M, save, audit, whoOf, G, now, rid, clean, isObj, ymd, nepalDay, P, R, csv, core } = L;
  const label = (a) => require('./accounts').displayName(a);
  const n = (v) => { const s = String(v ?? '').trim(); return s === '' || !Number.isFinite(Number(s)) ? null : Number(s); };
  const day = () => L.today();
  const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const isDone = (i) => ['verified', 'sent'].includes(i.status);
  const qcRole = G.any(['technician', 'verifier', 'lab-admin']);

  // ------------------------------------------------------------------ QC
  const matById = (id) => S.qc.materials.find((m) => m.id === id);
  function readMaterial(b, cur) {
    const m = Object.assign({}, cur || { id: rid('QM'), createdAt: now(), active: true });
    m.name = clean(b.name ?? m.name, 80); m.lot = clean(b.lot ?? m.lot, 40); m.level = clean(b.level ?? m.level, 20);
    m.test = clean(b.test ?? m.test, 16).toUpperCase(); m.param = clean(b.param ?? m.param, 12).toUpperCase();
    const t = L.testByCode(m.test), p = t && (t.params || []).find((x) => x.code === m.param);
    if (!m.name || !t || !p) return { error: 'Name the control and choose its test and parameter' };
    m.mean = n(b.mean ?? m.mean); m.sd = n(b.sd ?? m.sd);
    if (m.mean == null || !(m.sd > 0)) return { error: 'Give the target mean and SD (from the insert or your own 20 runs)' };
    m.expiry = ymd(b.expiry ?? m.expiry) ? (b.expiry ?? m.expiry) : ''; m.unit = p.unit || ''; m.active = (b.active ?? m.active) !== false;
    return { m };
  }
  function runsOf(m) { return S.qc.runs.filter((r) => r.materialId === m.id && !r.deleted).sort((a, b) => String(a.at).localeCompare(String(b.at))); }
  // QC state of a test today: every active material of its parameters needs an accepted run today with no rejection.
  L.qcCheck = (testId) => {
    const t = L.testById(testId); if (!t) return { ok: true };
    const mats = S.qc.materials.filter((m) => m.active !== false && m.test === t.code);
    if (!mats.length) return { ok: true };
    const bad = [];
    mats.forEach((m) => {
      const today = runsOf(m).filter((r) => r.date === day());
      if (!today.length) bad.push(`no QC run today for ${m.name} ${m.level}`);
      else { const last = today[today.length - 1]; if (last.reject.length) bad.push(`QC ${m.name} ${m.level} rejected (${last.reject.join(', ')})`); }
    });
    return bad.length ? { ok: false, note: bad.join('; ') } : { ok: true };
  };
  app.get('/api/l/qc', G.lab, (req, res) => {
    res.json({ materials: S.qc.materials.map((m) => { const rs = runsOf(m), last = rs[rs.length - 1]; return Object.assign({}, m, { runs: rs.length, last: last || null, today: rs.some((r) => r.date === day()) }); }), eqa: S.qc.eqa.slice(-200).reverse(), gate: M.settings.qcGate });
  });
  app.post('/api/l/qc/materials', G.admin, (req, res) => { const r = readMaterial(req.body || {}); if (r.error) return res.status(400).json(r); S.qc.materials.push(r.m); save('qc'); audit(whoOf(req.acct), 'qc-material', r.m.name, `${r.m.test}/${r.m.param} ${r.m.mean}±${r.m.sd}`); res.json({ ok: true, material: r.m }); });
  app.put('/api/l/qc/materials/:id', G.admin, (req, res) => { const cur = matById(req.params.id); if (!cur) return res.status(404).json({ error: 'Not found' }); const r = readMaterial(req.body || {}, cur); if (r.error) return res.status(400).json(r); Object.assign(cur, r.m); save('qc'); audit(whoOf(req.acct), 'qc-material-edit', cur.name, `${cur.mean}±${cur.sd}`); res.json({ ok: true, material: cur }); });
  // A run: the value is judged with the earlier runs of the same material (Westgard multi-rule).
  app.post('/api/l/qc/runs', qcRole, (req, res) => {
    const b = req.body || {}, m = matById(String(b.materialId || ''));
    if (!m) return res.status(404).json({ error: 'Choose the control material' });
    const v = n(b.value); if (v == null) return res.status(400).json({ error: 'Enter the control value' });
    const vals = runsOf(m).map((r) => r.value).concat([v]);
    const w = core.westgard(vals, m.mean, m.sd);
    const run = { id: rid('QR'), materialId: m.id, at: now(), date: day(), value: v, z: w.z, warn: w.warn, reject: w.reject, by: label(req.acct), note: clean(b.note, 200), action: clean(b.action, 300) };
    S.qc.runs.push(run); save('qc');
    audit(whoOf(req.acct), 'qc-run', `${m.name} ${m.level}`, `${v} z=${w.z} ${w.reject.concat(w.warn).join(',')}`);
    if (w.reject.length && ctx.notify) ctx.notify({ staff: ['lab'] }, { title: `QC rejected: ${m.name} ${m.level} (${w.reject.join(', ')})`, body: `${m.test} ${m.param}: ${v} (z ${w.z}). Check and repeat before verifying patient results.`, link: '/lab.html#qc', email: false });
    res.json({ ok: true, run });
  });
  // Levey-Jennings data for a material (the page draws it as SVG).
  app.get('/api/l/qc/materials/:id/lj', G.lab, (req, res) => {
    const m = matById(req.params.id); if (!m) return res.status(404).json({ error: 'Not found' });
    res.json({ material: m, runs: runsOf(m).slice(-60) });
  });
  app.post('/api/l/qc/eqa', G.any(['verifier', 'lab-admin']), (req, res) => {
    const b = req.body || {};
    const x = { id: rid('EQ'), date: ymd(b.date) ? b.date : day(), scheme: clean(b.scheme, 80), cycle: clean(b.cycle, 40), test: clean(b.test, 60), our: clean(b.our, 30), target: clean(b.target, 30), sdi: n(b.sdi), result: ['Acceptable', 'Not acceptable', 'Pending'].includes(b.result) ? b.result : 'Pending', action: clean(b.action, 400), by: label(req.acct), at: now() };
    if (!x.scheme || !x.test) return res.status(400).json({ error: 'Give the scheme and the test' });
    S.qc.eqa.push(x); save('qc'); audit(whoOf(req.acct), 'eqa', x.scheme, `${x.test} ${x.result}`);
    res.json({ ok: true, eqa: x });
  });

  // ---------------------------------------------------------------- stock
  const ST = S.stock;
  ['items', 'lots', 'moves', 'equipment', 'logs'].forEach((k) => { if (!Array.isArray(ST[k])) ST[k] = []; });
  const itemById = (id) => ST.items.find((x) => x.id === id);
  function leftOf(it) { return ST.lots.filter((l) => l.itemId === it.id).reduce((s, l) => s + (Number(l.left) || 0), 0); }
  function stockAlerts() {
    const out = [], soon = L.addDays(day(), 30);
    ST.items.filter((i) => i.active !== false).forEach((i) => { const left = leftOf(i); if (Number(i.minQty) > 0 && left <= Number(i.minQty)) out.push({ kind: 'warn', text: `Low stock: ${i.name} — ${left} ${i.unit || ''} left (minimum ${i.minQty})` }); });
    ST.lots.filter((l) => Number(l.left) > 0 && l.expiry).forEach((l) => { const it = itemById(l.itemId); if (!it) return; if (l.expiry < day()) out.push({ kind: 'err', text: `Expired: ${it.name} lot ${l.lot} (${l.left} left) — remove it` }); else if (l.expiry <= soon) out.push({ kind: 'warn', text: `Expires ${l.expiry}: ${it.name} lot ${l.lot} (${l.left} left)` }); });
    ST.equipment.filter((e) => e.active !== false).forEach((e) => { [['maint', 'Maintenance'], ['cal', 'Calibration']].forEach(([k, name]) => { const due = dueOf(e, k); if (due && due <= L.addDays(day(), 7)) out.push({ kind: due < day() ? 'err' : 'warn', text: `${name} ${due < day() ? 'overdue' : 'due'} (${due}): ${e.name}` }); }); });
    S.qc.materials.filter((m) => m.active !== false && m.expiry && m.expiry <= soon).forEach((m) => out.push({ kind: m.expiry < day() ? 'err' : 'warn', text: `QC material ${m.name} ${m.level} lot ${m.lot} expires ${m.expiry}` }));
    return out;
  }
  function dueOf(e, k) { const every = Number(e[`${k}Every`]) || 0, last = e[`${k}Last`] || e.installedOn || ''; return every > 0 && last ? L.addDays(last, every) : ''; }
  app.get('/api/l/stock', G.lab, (req, res) => {
    res.json({ items: ST.items.map((i) => Object.assign({}, i, { left: leftOf(i), lots: ST.lots.filter((l) => l.itemId === i.id && Number(l.left) > 0) })), moves: ST.moves.slice(-300).reverse(), equipment: ST.equipment.map((e) => Object.assign({}, e, { maintDue: dueOf(e, 'maint'), calDue: dueOf(e, 'cal') })), alerts: stockAlerts(),
      consumption: consumption(req.query.from || L.addDays(day(), -30), req.query.to || day()) });
  });
  app.post('/api/l/stock/items', G.admin, (req, res) => {
    const b = req.body || {}, cur = b.id ? itemById(b.id) : null;
    const x = Object.assign(cur || { id: rid('SI'), createdAt: now() }, { name: clean(b.name, 80), kind: b.kind === 'consumable' ? 'consumable' : 'reagent', unit: clean(b.unit, 20) || 'unit', minQty: Math.max(0, Number(b.minQty) || 0), active: b.active !== false,
      perTest: isObj(b.perTest) ? Object.fromEntries(Object.entries(b.perTest).filter(([c, q]) => L.testByCode(c) && Number(q) > 0).map(([c, q]) => [c.toUpperCase(), Number(q)])) : (cur && cur.perTest) || {} });
    if (x.name.length < 2) return res.status(400).json({ error: 'Name the item' });
    if (!cur) ST.items.push(x);
    save('stock'); audit(whoOf(req.acct), cur ? 'stock-item-edit' : 'stock-item', x.name);
    res.json({ ok: true, item: x });
  });
  // in: a new lot (lot no., expiry, qty); out / adjust: from a lot (default: the one that expires first).
  app.post('/api/l/stock/move', G.any(['technician', 'lab-admin', 'verifier']), (req, res) => {
    const b = req.body || {}, it = itemById(String(b.itemId || '')), q = Number(b.qty);
    if (!it) return res.status(404).json({ error: 'Choose the item' });
    if (!(q > 0)) return res.status(400).json({ error: 'Give the quantity' });
    const kind = ['in', 'out', 'adjust'].includes(b.kind) ? b.kind : 'out';
    let lot;
    if (kind === 'in') {
      lot = { id: rid('SL'), itemId: it.id, lot: clean(b.lot, 40) || '-', expiry: ymd(b.expiry) ? b.expiry : '', qty: q, left: q, supplier: clean(b.supplier, 80), at: now() };
      ST.lots.push(lot);
    } else {
      lot = b.lotId ? ST.lots.find((l) => l.id === b.lotId && l.itemId === it.id) : ST.lots.filter((l) => l.itemId === it.id && Number(l.left) > 0).sort((x, y) => String(x.expiry || '9999').localeCompare(String(y.expiry || '9999')))[0];
      if (!lot) return res.status(409).json({ error: 'No stock of this item' });
      if (kind === 'out' && q > Number(lot.left)) return res.status(409).json({ error: `Only ${lot.left} ${it.unit} left in lot ${lot.lot}` });
      lot.left = kind === 'out' ? R(P(lot.left) - P(q)) : q;
    }
    const mv = { id: rid('SM'), at: now(), date: day(), itemId: it.id, lotId: lot.id, kind, qty: q, note: clean(b.note, 200), by: label(req.acct) };
    ST.moves.push(mv); save('stock');
    audit(whoOf(req.acct), `stock-${kind}`, it.name, `${q} ${it.unit} lot ${lot.lot}`);
    res.json({ ok: true, move: mv, left: leftOf(it) });
  });
  // expected use from the tests done (verified) and the per-test quantities, against what was taken out
  function consumption(from, to) {
    const done = {};
    S.orders.forEach((o) => { if (o.cancelled || !inRange(o.date, from, to)) return; o.items.forEach((i) => { if (isDone(i) || i.status === 'resulted') done[i.code] = (done[i.code] || 0) + 1; }); });
    return ST.items.filter((i) => Object.keys(i.perTest || {}).length).map((i) => {
      const expected = Object.entries(i.perTest).reduce((s, [c, q]) => s + (done[c] || 0) * q, 0);
      const out = ST.moves.filter((m) => m.itemId === i.id && m.kind === 'out' && inRange(m.date, from, to)).reduce((s, m) => s + m.qty, 0);
      return { item: i.name, unit: i.unit, expected: R(P(expected)), takenOut: R(P(out)), tests: Object.keys(i.perTest).map((c) => `${c}×${done[c] || 0}`).join(', ') };
    });
  }
  app.post('/api/l/equipment', G.admin, (req, res) => {
    const b = req.body || {}, cur = b.id ? ST.equipment.find((e) => e.id === b.id) : null;
    const e = Object.assign(cur || { id: rid('EQ'), createdAt: now(), log: [] }, { name: clean(b.name, 80), model: clean(b.model, 80), serial: clean(b.serial, 60), location: clean(b.location, 60), installedOn: ymd(b.installedOn) ? b.installedOn : '', maintEvery: Math.max(0, Number(b.maintEvery) || 0), calEvery: Math.max(0, Number(b.calEvery) || 0), vendor: clean(b.vendor, 120), active: b.active !== false });
    if (e.name.length < 2) return res.status(400).json({ error: 'Name the equipment' });
    if (!cur) ST.equipment.push(e);
    save('stock'); audit(whoOf(req.acct), cur ? 'equipment-edit' : 'equipment', e.name);
    res.json({ ok: true, equipment: e });
  });
  app.post('/api/l/equipment/:id/log', G.any(['technician', 'lab-admin', 'verifier']), (req, res) => {
    const e = ST.equipment.find((x) => x.id === req.params.id); if (!e) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {}, kind = ['maint', 'cal', 'breakdown', 'repair'].includes(b.kind) ? b.kind : 'maint';
    const d = ymd(b.date) ? b.date : day();
    e.log = e.log || []; e.log.push({ at: now(), date: d, kind, note: clean(b.note, 300), by: label(req.acct) });
    if (kind === 'maint') e.maintLast = d; if (kind === 'cal') e.calLast = d;
    save('stock'); audit(whoOf(req.acct), `equipment-${kind}`, e.name, b.note);
    res.json({ ok: true, equipment: e });
  });

  // ----------------------------------------------------------- NC and temperature logs
  const LG = S.logs; ['nc', 'temps', 'payouts'].forEach((k) => { if (!Array.isArray(LG[k])) LG[k] = []; });
  app.get('/api/l/logs', G.lab, (req, res) => res.json({ nc: LG.nc.slice(-300).reverse(), temps: LG.temps.slice(-300).reverse(), kinds: NC_KINDS, places: PLACES }));
  app.post('/api/l/nc', G.lab, (req, res) => {
    const b = req.body || {};
    if (b.id) {
      const x = LG.nc.find((y) => y.id === b.id); if (!x) return res.status(404).json({ error: 'Not found' });
      x.action = clean(b.action ?? x.action, 600); if (['open', 'closed'].includes(b.status)) { x.status = b.status; if (b.status === 'closed') { x.closedAt = now(); x.closedBy = label(req.acct); } }
      save('logs'); audit(whoOf(req.acct), 'nc-edit', x.id, x.status); return res.json({ ok: true, nc: x });
    }
    const x = { id: rid('NC'), at: now(), date: day(), kind: NC_KINDS.includes(b.kind) ? b.kind : 'Other', text: clean(b.text, 800), labNo: clean(b.labNo, 30), action: clean(b.action, 600), status: 'open', by: label(req.acct) };
    if (x.text.length < 5) return res.status(400).json({ error: 'Describe what happened' });
    LG.nc.push(x); save('logs'); audit(whoOf(req.acct), 'nc', x.kind, x.text);
    res.json({ ok: true, nc: x });
  });
  app.post('/api/l/temps', G.lab, (req, res) => {
    const b = req.body || {}, v = n(b.value);
    const place = clean(b.place, 40) || 'Fridge', lim = PLACES[place] || [n(b.min), n(b.max)];
    if (v == null) return res.status(400).json({ error: 'Enter the temperature' });
    const x = { id: rid('TL'), at: now(), date: day(), place, unit: clean(b.unit, 30), value: v, min: lim[0], max: lim[1], out: (lim[0] != null && v < lim[0]) || (lim[1] != null && v > lim[1]), note: clean(b.note, 200), by: label(req.acct) };
    LG.temps.push(x); save('logs'); audit(whoOf(req.acct), 'temp', `${place} ${x.unit}`, `${v}${x.out ? ' OUT OF RANGE' : ''}`);
    if (x.out && ctx.notify) ctx.notify({ staff: ['lab'] }, { title: `Temperature out of range: ${place} ${x.unit} ${v} °C`, body: `Allowed ${lim[0]} to ${lim[1]} °C. Check the samples / reagents and record the action in the NC log.`, link: '/lab.html#qc', email: false });
    res.json({ ok: true, temp: x });
  });

  // ----------------------------------------------------------------- dashboard
  function dashboard() {
    const d = day(), t = now();
    const today = S.orders.filter((o) => o.date === d && !o.cancelled);
    const open = S.orders.filter((o) => !o.cancelled && o.date >= L.addDays(d, -7));
    const its = [];
    open.forEach((o) => live(o).forEach((i) => its.push({ o, i })));
    const pend = its.filter(({ i }) => ['collected', 'received', 'running', 'outsourced', 'resulted'].includes(i.status));
    const over = pend.filter(({ o, i }) => { const s = o.samples.find((x) => x.id === i.sampleId) || {}; const tt = core.tat(s.collectedAt, null, i.tat, t); return tt && tt.over; });
    const depts = {};
    pend.forEach(({ i }) => { depts[i.dept] = depts[i.dept] || { dept: i.dept, pending: 0, overdue: 0 }; depts[i.dept].pending += 1; });
    over.forEach(({ i }) => { depts[i.dept].overdue += 1; });
    let revenue = 0;
    today.forEach((o) => { if (o.money && o.money.mode !== 'later') revenue += P(o.money.net); });
    return {
      orders: today.length, toCollect: open.reduce((s, o) => s + o.samples.filter((x) => x.status === 'ordered').length, 0), collected: open.reduce((s, o) => s + o.samples.filter((x) => x.status === 'collected').length, 0),
      pending: pend.length, overdue: over.length, unverified: its.filter(({ i }) => i.status === 'resulted').length, criticalOpen: its.filter(({ i }) => (i.critical || []).length && !i.criticalNote && !isDone(i)).length,
      unsent: open.filter((o) => live(o).some((i) => i.status === 'verified')).length, rejected: today.reduce((s, o) => s + o.samples.filter((x) => x.status === 'rejected').length, 0) + S.orders.filter((o) => o.date !== d).reduce((s, o) => s + o.samples.filter((x) => x.rejected && nepalDay(x.rejected.at) === d).length, 0),
      revenue: R(revenue), byDept: Object.values(depts).sort((a, b) => b.pending - a.pending), alerts: stockAlerts().concat(qcAlerts()).slice(0, 20),
    };
  }
  function qcAlerts() {
    const out = [];
    S.qc.materials.filter((m) => m.active !== false).forEach((m) => { const rs = runsOf(m).filter((r) => r.date === day()); const last = rs[rs.length - 1]; if (!last) out.push({ kind: 'warn', text: `QC not run today: ${m.name} ${m.level} (${m.test})` }); else if (last.reject.length) out.push({ kind: 'err', text: `QC rejected: ${m.name} ${m.level} — ${last.reject.join(', ')}` }); });
    LG.temps.filter((x) => x.date === day() && x.out).forEach((x) => out.push({ kind: 'err', text: `Temperature out of range: ${x.place} ${x.unit} ${x.value} °C at ${x.at.slice(11, 16)} UTC` }));
    return out;
  }
  app.get('/api/l/dashboard', G.lab, (req, res) => res.json(dashboard()));
  L.overview = (a) => {
    if (!L.labStaff(a)) return {};
    const d = dashboard();
    return { lisPending: d.pending, lisOverdue: d.overdue, lisUnverified: d.unverified, lisCritical: d.criticalOpen };
  };

  // ------------------------------------------------------------------- MIS
  // Every report: ?from=&to= (AD dates of Nepal days; the page picks them in BS), &format=csv for a spreadsheet.
  const MIS = {
    tests(from, to) {
      const by = {};
      S.orders.forEach((o) => { if (o.cancelled || !inRange(o.date, from, to)) return; live(o).forEach((i) => { const k = i.code; by[k] = by[k] || { code: i.code, name: i.name, dept: i.dept, count: 0, revenue: 0 }; by[k].count += 1; by[k].revenue += P(i.price || 0); }); });
      const rows = Object.values(by).sort((a, b) => b.count - a.count).map((x) => [x.code, x.name, x.dept, x.count, R(x.revenue)]);
      const dep = {}; rows.forEach((r) => { dep[r[2]] = dep[r[2]] || [0, 0]; dep[r[2]][0] += r[3]; dep[r[2]][1] += P(r[4]); });
      return { head: ['Code', 'Test', 'Department', 'Tests', 'Revenue (Rs)'], rows, foot: Object.entries(dep).map(([k, v]) => [k, v[0], R(v[1])]), footHead: ['Department', 'Tests', 'Revenue (Rs)'] };
    },
    tat(from, to) {
      const by = {};
      S.orders.forEach((o) => { if (o.cancelled || !inRange(o.date, from, to)) return; live(o).filter(isDone).forEach((i) => { const s = o.samples.find((x) => x.id === i.sampleId) || {}; const t = core.tat(s.collectedAt, i.verifiedAt, i.tat); if (!t) return; const k = i.code; by[k] = by[k] || { code: k, name: i.name, n: 0, within: 0, sum: 0, limit: t.limit }; by[k].n += 1; by[k].sum += t.mins; if (!t.over) by[k].within += 1; }); });
      return { head: ['Code', 'Test', 'Reported', 'Within TAT', 'Compliance %', 'Average (min)', 'TAT (min)'], rows: Object.values(by).map((x) => [x.code, x.name, x.n, x.within, Math.round((x.within / x.n) * 1000) / 10, Math.round(x.sum / x.n), x.limit]) };
    },
    rejection(from, to) {
      let total = 0; const by = {};
      S.orders.forEach((o) => { if (!inRange(o.date, from, to)) return; o.samples.forEach((s) => { total += 1; if (s.rejected) by[s.rejected.reason] = (by[s.rejected.reason] || 0) + 1; }); });
      return { head: ['Reason', 'Rejected', '% of all samples'], rows: Object.entries(by).map(([k, v]) => [k, v, total ? Math.round((v / total) * 1000) / 10 : 0]).concat([['All samples', total, '']]) };
    },
    critical(from, to) {
      const rows = [];
      S.orders.forEach((o) => { if (!inRange(o.date, from, to)) return; o.items.forEach((i) => { if (!(i.critical || []).length) return; rows.push([o.date, o.labNo, o.patient.name, i.code, i.critical.map((c) => `${c.name} ${c.value} ${c.flag}`).join('; '), i.criticalNote ? i.criticalNote.to : 'NOT INFORMED', i.criticalNote ? i.criticalNote.at : '', i.criticalNote ? i.criticalNote.recordedBy : '']); }); });
      return { head: ['Date', 'Lab no.', 'Patient', 'Test', 'Values', 'Informed to', 'Informed at', 'Recorded by'], rows };
    },
    amended(from, to) {
      const rows = [];
      S.orders.forEach((o) => o.items.forEach((i) => (i.amendments || []).forEach((m) => { const d = nepalDay(m.at); if (inRange(d, from, to)) rows.push([d, o.labNo, o.patient.name, i.code, m.reason, m.by, Object.entries(m.old.results || {}).map(([k, v]) => `${k} ${v.v}`).join('; '), Object.entries(i.results || {}).map(([k, v]) => `${k} ${v.v}`).join('; ')]); })));
      return { head: ['Date', 'Lab no.', 'Patient', 'Test', 'Reason', 'By', 'Before', 'Now'], rows };
    },
    workload(from, to) {
      const by = {}, add = (who, k) => { if (!who) return; by[who] = by[who] || { who, completed: 0, verified: 0, collected: 0 }; by[who][k] += 1; };
      S.orders.forEach((o) => { if (!inRange(o.date, from, to)) return; o.items.forEach((i) => { add(i.completedBy, 'completed'); add(i.verifiedBy, 'verified'); }); o.samples.forEach((s) => add(s.collectedBy, 'collected')); });
      return { head: ['Staff', 'Samples collected', 'Tests completed', 'Tests verified'], rows: Object.values(by).map((x) => [x.who, x.collected, x.completed, x.verified]) };
    },
    clients(from, to) {
      return { head: ['Client / centre', 'Orders', 'Tests', 'Revenue (Rs)', 'Dues now (Rs)'], rows: S.clients.filter((c) => c.type !== 'outsource').map((c) => { const os = S.orders.filter((o) => o.clientId === c.id && !o.cancelled && inRange(o.date, from, to)); return [c.name, os.length, os.reduce((s, o) => s + live(o).length, 0), R(os.reduce((s, o) => s + P(o.money ? o.money.net : 0), 0)), L.clientDue(c.id)]; }) };
    },
    doctors(from, to) {
      const by = {};
      S.orders.forEach((o) => { if (o.cancelled || !inRange(o.date, from, to) || !o.refDoctor || !o.refDoctor.name) return; const k = o.refDoctor.name; by[k] = by[k] || { name: k, kind: o.refDoctor.kind || 'other', orders: 0, tests: 0, revenue: 0, commission: 0 }; by[k].orders += 1; by[k].tests += live(o).length; by[k].revenue += P(o.money ? o.money.net : 0); by[k].commission += P(L.commissionOf ? L.commissionOf(o) : 0); });
      return { head: ['Doctor', 'In-house / outside', 'Orders', 'Tests', 'Revenue (Rs)', 'Commission (Rs)'], rows: Object.values(by).sort((a, b) => b.orders - a.orders).map((x) => [x.name, x.kind, x.orders, x.tests, R(x.revenue), R(x.commission)]) };
    },
    outsource(from, to) {
      const rows = [];
      S.orders.forEach((o) => { if (o.cancelled || !inRange(o.date, from, to)) return; o.items.forEach((i) => { if (!i.outsource || i.status === 'cancelled') return; rows.push([o.date, o.labNo, i.code, i.outsource.partnerName || i.outsource.partnerId, i.outsource.status, i.price || 0, i.outsource.cost || 0, R(P(i.price || 0) - P(i.outsource.cost || 0))]); }); });
      return { head: ['Date', 'Lab no.', 'Test', 'Partner', 'Status', 'Charged (Rs)', 'Partner cost (Rs)', 'Margin (Rs)'], rows };
    },
    positivity(from, to) {
      const by = {};
      S.orders.forEach((o) => { if (o.cancelled || !inRange(o.date, from, to)) return; o.items.filter(isDone).forEach((i) => { const t = L.testById(i.testId); const tag = t && t.reportable; if (!tag) return; const mon = (() => { const b = require('../public/assets/bs.js').toBS(o.date); return b ? `${b.y}-${String(b.m).padStart(2, '0')}` : o.date.slice(0, 7); })(); const k = `${mon}|${tag}`; by[k] = by[k] || { mon, tag, n: 0, pos: 0 }; by[k].n += 1; const pos = Object.values(i.results || {}).some((r) => r.flag && r.flag !== 'L') || (i.culture && i.culture.growth === 'Growth'); if (pos) by[k].pos += 1; }); });
      return { head: ['Month (BS)', 'Test group', 'Tested', 'Positive', 'Positivity %'], rows: Object.values(by).sort((a, b) => a.mon.localeCompare(b.mon) || a.tag.localeCompare(b.tag)).map((x) => [x.mon, x.tag, x.n, x.pos, Math.round((x.pos / x.n) * 1000) / 10]) };
    },
    register(from, to) {
      return { head: ['Date', 'Lab no.', 'NH no.', 'Patient', 'Age/Sex', 'Tests', 'Referred by', 'Client', 'Bill', 'Mode', 'Amount (Rs)', 'Status'], rows: S.orders.filter((o) => inRange(o.date, from, to)).map((o) => [o.date, o.labNo, o.patient.hn, o.patient.name, `${o.patient.age || ''}${o.patient.ageUnit || 'Y'}/${(o.patient.sex || '').slice(0, 1)}`, live(o).map((i) => i.code).join(' '), (o.refDoctor && o.refDoctor.name) || '', o.clientId ? (S.clients.find((c) => c.id === o.clientId) || {}).name || '' : '', o.money && o.money.billNo || '', o.money ? o.money.mode : '', o.money ? o.money.net : '', L.orderStatus(o)]) };
    },
    audit(from, to) {
      let lines = [];
      try { lines = fs.readFileSync(path.join(store.DATA_DIR, 'lis-audit.log'), 'utf8').split('\n').filter(Boolean); } catch (_) { lines = []; }
      const rows = lines.map((l) => l.split('\t')).filter((r) => r.length >= 3 && inRange(nepalDay(r[0]), from, to)).slice(-5000).reverse();
      return { head: ['Time (UTC)', 'Who', 'Action', 'Item', 'Detail'], rows };
    },
  };
  L.MIS = MIS;
  app.get('/api/l/mis/:kind', G.any(['lab-admin', 'verifier', 'reception']), (req, res) => {
    const f = MIS[req.params.kind]; if (!f) return res.status(404).json({ error: 'Unknown report' });
    if (req.params.kind === 'audit' && !L.can(req.acct, 'lab-admin')) return res.status(403).json({ error: 'The audit log is for the lab admin and the Director' });
    const from = ymd(req.query.from) ? req.query.from : L.addDays(day(), -30), to = ymd(req.query.to) ? req.query.to : day();
    const r = f(from, to);
    audit(whoOf(req.acct), 'mis', req.params.kind, `${from}..${to}${req.query.format === 'csv' ? ' csv' : ''}`);
    if (req.query.format === 'csv') return res.type('text/csv').attachment(`lab-${req.params.kind}-${from}-${to}.csv`).send(csv(r.head, r.rows.concat(r.foot ? [[], r.footHead, ...r.foot] : [])));
    res.json(Object.assign({ from, to }, r));
  });
}

module.exports = { mount, NC_KINDS, PLACES };
