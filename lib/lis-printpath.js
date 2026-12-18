// Lab portal — one obvious path from typing results to a printed report (the owner could not find Print in front of the
// lab head: the screens offered only "Preview" until someone approved the results somewhere else).
//   POST /api/l/orders/:id/approve-print     "Approve & print": approve every entered (resulted) test of the order through
//                                             the same code as Verify (L.verifyOrder: self-approval rule, critical-value
//                                             rule, QC gate, audit), then the browser opens the Print options / PDF.
//                                             Who: anyone allowed to approve (verifier, or the lab's permission matrix).
//   GET  /api/l/mm/reports/:id/niko          a bill copied from MediMaster (lis-mm.js) that is still pending there:
//                                             the hospital patient it would use and its tests matched to ours
//   POST /api/l/mm/reports/:id/niko          { items: [{ kind, id }], hpatientId?, patient? } → a NIKO order for the same
//                                             patient and tests, so the results are typed, approved and printed here.
//                                             The order carries the MediMaster bill no. (o.money.billNo) and o.mmBill, so
//                                             the Investigation list and the Lab Dashboard show it instead of MediMaster's
//                                             copy (lis-inv.js: "a NIKO order with the same bill no. wins") — never twice.
//                                             No new bill: the patient paid in MediMaster (money.mode 'nobill').
// L.approverNames(): who may approve, for "Waiting for approval by …" on the screens of staff who cannot.
const acc = require('./accounts');

function mount(app, L) {
  const { ctx, S, save, audit, whoOf, clean, isObj } = L;
  const approve = L.guard((a) => L.labStaff(a) && L.canDo(a, 'approve'), 'Only a verifier (pathologist) can approve. Ask them to approve, or print the preliminary copy.');
  const enter = L.guard((a) => L.labStaff(a) && L.canDo(a, 'enter'), 'Only lab staff who may enter results can do this.');
  const DONE = ['verified', 'sent'];

  // ------------------------------------------------------------ who can approve
  L.approverNames = () => {
    // lab staff who may approve first, then the Director / owner (they may approve too)
    const lab = acc.all().filter((a) => acc.activeStaff(a, 'lab') && L.canDo(a, 'approve'));
    const top = acc.all().filter((a) => a.status !== 'disabled' && acc.seesAll(a) && !lab.includes(a));
    const names = lab.concat(top).map(acc.displayName).filter(Boolean);
    return [...new Set(names)].slice(0, 4);
  };

  // ------------------------------------------------------------ approve & print
  app.post('/api/l/orders/:id/approve-print', approve, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'This order was not found. Open it again.' });
    if (o.cancelled) return res.status(409).json({ error: 'This order is cancelled.' });
    const live = o.items.filter((i) => i.status !== 'cancelled');
    const waiting = live.filter((i) => i.status === 'resulted' && !i.hold);
    let out = { verified: [], errors: [], warnings: [] };
    if (waiting.length) {
      const v = L.verifyOrder(o, { itemIds: waiting.map((i) => i.id), via: 'Approve & print', req }, req.acct);
      if (v.error) out.errors = v.body && v.body.errors && v.body.errors.length ? v.body.errors : [v.error];
      else out = { verified: v.done.map((i) => i.code), errors: v.errors, warnings: v.warnings };
    }
    const printable = live.some((i) => DONE.includes(i.status) && !i.hold);
    const notEntered = live.filter((i) => !DONE.includes(i.status) && i.status !== 'resulted' && !(L.allRowsOff && L.allRowsOff(i))).map((i) => i.short || i.code);
    if (!printable && !out.errors.length) out.errors.push(notEntered.length ? `No results are entered yet (${notEntered.join(', ')}). Type the results first.` : 'Nothing to approve yet.');
    res.json(Object.assign({ ok: true, printable, notEntered, order: L.fullView(o, req.acct) }, out));
  });

  // ------------------------------------------------------------ MediMaster bill → NIKO order
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const bare = (s) => norm(String(s || '').replace(/\([^)]*\)/g, ' '));
  const paren = (s) => { const m = /\(([^)]+)\)/.exec(String(s || '')); return m ? norm(m[1]) : ''; };
  const digits = (s) => String(s || '').replace(/\D+/g, '').slice(-10);
  const first = (s) => norm(String(s || '').replace(/^(mr|mrs|ms|miss|master|baby|dr)\.?\s+/i, '')).split(' ')[0] || '';
  const mmById = (id) => (L.mmById ? L.mmById(id) : null);
  // the NIKO order already made for this MediMaster bill (by the link, or the same bill no.)
  const linkedOrder = (r) => S.orders.find((o) => !o.cancelled && ((o.mmBill && o.mmBill.id === r.id) || (r.billNo && o.money && String(o.money.billNo || '').toLowerCase() === String(r.billNo).toLowerCase())));
  L.mmLinkedIds = () => new Set(S.orders.filter((o) => o.mmBill && !o.cancelled).map((o) => o.mmBill.id));

  // MediMaster's test names on a bill, as the Investigation list shows them (lis-inv.js mmTests)
  function mmNames(r) {
    const rows = (r.tests || []).filter((t) => t.print !== false || t.finding);
    let names = String(r.groups || '').split(/\s*,\s*/).filter(Boolean);
    if (!names.length) names = rows.filter((t) => t.header && t.test).map((t) => t.test);
    if (!names.length) names = rows.filter((t) => !t.header && t.test).map((t) => t.test);
    return [...new Set(names)];
  }
  // one of ours for a MediMaster test name: the test carried over from MediMaster (t.mm), then the same name / code /
  // short name, then the name without its bracket ("Complete blood count (CBC)" = "Complete Blood Count"), then a panel
  function matchTest(name) {
    const n = norm(name), b = bare(name), live = S.tests.filter((t) => t.active !== false);
    const hit = live.find((t) => t.mm && [t.mm.name, t.mm.alt, t.mm.code].some((v) => v && norm(v) === n))
      || live.find((t) => [t.name, t.code, t.short].some((v) => v && norm(v) === n))
      || live.find((t) => b && (bare(t.name) === b || paren(t.name) === b || (paren(name) && [t.code, t.short].some((v) => norm(v) === paren(name)))));
    if (hit) return { kind: 'test', id: hit.id, code: hit.code, name: hit.name };
    const p = S.panels.find((x) => x.active !== false && [x.name, x.code].some((v) => v && (norm(v) === n || bare(v) === b)));
    return p ? { kind: 'panel', id: p.id, code: p.code, name: p.name } : null;
  }
  const SEX = (s) => (/^f/i.test(s) ? 'Female' : /^m/i.test(s) ? 'Male' : /^o/i.test(s) ? 'Other' : '');
  const AGEU = (s) => (/^m/i.test(s) ? 'M' : /^d/i.test(s) ? 'D' : 'Y');
  // the hospital patient for this bill: one used before for the same MediMaster patient id, else the same phone and first
  // name in the hospital register; else none (a provisional walk-in is registered, as Quick Report's New report does)
  function patientOf(r) {
    if (r.patientCode) {
      const o = S.orders.slice().reverse().find((x) => x.mmBill && x.mmBill.patientCode && x.mmBill.patientCode === r.patientCode);
      if (o) { const p = L.patientFor(o.patient.hpatientId); if (p) return { p, why: `used before for MediMaster patient ${r.patientCode}` }; }
    }
    const ph = digits(r.mobile);
    if (ctx.counter && ph.length >= 9) {
      const hit = ctx.counter.lookup(ph).find((x) => digits(x.phone) === ph && first(x.name) === first(r.name));
      if (hit) { const p = L.patientFor(hit.id); if (p) return { p, why: 'same phone and name in the hospital register' }; }
    }
    return null;
  }
  const pView = (p) => ({ hpatientId: p.hpatientId, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit, sex: p.sex, phone: p.phone || '' });

  function load(req, res) {
    const r = mmById(req.params.id);
    if (!r) { res.status(404).json({ error: 'This MediMaster bill was not found. The list may be out of date: reload it.' }); return null; }
    return r;
  }
  app.get('/api/l/mm/reports/:id/niko', enter, (req, res) => {
    const r = load(req, res); if (!r) return;
    const o = linkedOrder(r);
    const pm = patientOf(r);
    res.json({
      id: r.id, billNo: r.billNo, labNo: r.labNo, status: r.status, date: r.date, referredBy: r.referredBy || '', client: r.client || '',
      done: r.status === 'completed' || r.status === 'dispatched', cancelled: r.status === 'cancelled',
      order: o ? { id: o.id, labNo: o.labNo } : null,
      mm: { name: r.name, age: r.age, ageType: r.ageType, sex: r.sex, mobile: r.mobile, address: r.address, patientCode: r.patientCode },
      patient: pm ? Object.assign(pView(pm.p), { why: pm.why }) : null,
      newPatient: pm ? null : { name: r.name, age: String(r.age || '').replace(/\D/g, ''), ageUnit: AGEU(r.ageType), sex: SEX(r.sex), phone: r.mobile || '', address: r.address || '' },
      tests: mmNames(r).map((n) => ({ mm: n, match: matchTest(n) })),
      choices: S.tests.filter((t) => t.active !== false).map((t) => ({ kind: 'test', id: t.id, code: t.code, name: t.name }))
        .concat(S.panels.filter((x) => x.active !== false).map((x) => ({ kind: 'panel', id: x.id, code: x.code, name: `${x.name} (package)` })))
        .sort((x, y) => x.name.localeCompare(y.name)),
    });
  });
  app.post('/api/l/mm/reports/:id/niko', enter, (req, res) => {
    const r = load(req, res); if (!r) return;
    const b = req.body || {}, a = req.acct;
    if (r.status === 'cancelled') return res.status(409).json({ error: 'This bill is cancelled in MediMaster.' });
    const had = linkedOrder(r);
    if (had) return res.json({ ok: true, id: had.id, labNo: had.labNo, existed: true });
    if (!ctx.counter) return res.status(503).json({ error: 'The hospital patient register is not available. Try again in a minute.' });
    const items = (Array.isArray(b.items) ? b.items : []).filter(isObj).slice(0, 60).map((x) => ({ kind: x.kind === 'panel' ? 'panel' : 'test', id: String(x.id || '') }));
    if (!L.expand(items, null).items.length) return res.status(400).json({ error: 'Choose at least one of our tests for this bill.' });
    // the patient: the one shown (or chosen), else a provisional walk-in from MediMaster's details
    let hp = b.hpatientId ? L.patientFor(String(b.hpatientId)) : null, registered = null;
    if (b.hpatientId && !hp) return res.status(400).json({ error: 'That hospital patient was not found. Reload and try again.' });
    if (!hp) {
      const pm = patientOf(r);
      if (pm) hp = pm.p;
      else {
        const pb = isObj(b.patient) ? b.patient : {};
        const nb = { name: clean(pb.name || r.name, 80), age: String(pb.age ?? r.age ?? '').replace(/\D/g, ''), ageUnit: ['Y', 'M', 'D'].includes(pb.ageUnit) ? pb.ageUnit : AGEU(r.ageType), sex: SEX(pb.sex || r.sex), phone: clean(pb.phone || r.mobile, 20), address: clean(pb.address || r.address, 200) };
        if (!nb.sex) return res.status(400).json({ error: 'MediMaster did not give the sex. Choose it.', field: 'sex' });
        if (!nb.age) return res.status(400).json({ error: 'MediMaster did not give the age. Type it.', field: 'age' });
        const q = ctx.counter.quickRegister(nb, a);
        if (q.error) return res.status(400).json({ error: q.error });
        registered = q.patient; hp = L.patientFor(q.patient.id);
        audit(whoOf(a), 'register', hp.hn, `${hp.name} (provisional, from MediMaster bill ${r.billNo || r.labNo}${r.patientCode ? `, MediMaster patient ${r.patientCode}` : ''})`);
      }
    }
    const made = L.createOrder({
      hpatientId: hp.hpatientId, items, refDoctor: r.referredBy && !/^self$/i.test(r.referredBy) ? { name: r.referredBy } : '', priority: 'routine', collection: 'walkin',
      source: { kind: 'mm', ref: `MediMaster bill ${r.billNo || r.labNo}`, doc: clean(r.mmId, 32), pid: clean(r.patientCode, 32) },
    }, a, { noBill: true });
    if (made.error) return res.status(made.status || 400).json({ error: made.error });
    const o = made.order;
    o.mmBill = { id: r.id, mmId: r.mmId, billNo: r.billNo || '', labNo: r.labNo || '', patientCode: r.patientCode || '' };
    o.money.billNo = r.billNo || '';
    o.money.mmBill = true;
    // the sample was taken when MediMaster billed it; typing results marks it received (Quick Report)
    o.samples.forEach((s) => { if (s.status === 'ordered') L.collect(o, s, a); });
    L.history(o, a, `made from MediMaster bill ${r.billNo || r.labNo} (billed and paid in MediMaster; no NIKO bill)`);
    save('orders');
    audit(whoOf(a), 'mm-to-niko', o.labNo, `MediMaster ${r.billNo || r.labNo} #${r.mmId} → ${hp.hn} ${o.items.map((i) => i.code).join(',')}${registered ? '; new provisional patient' : ''}`);
    res.json({ ok: true, id: o.id, labNo: o.labNo, hn: hp.hn, registered: !!registered });
  });
}

module.exports = { mount };
