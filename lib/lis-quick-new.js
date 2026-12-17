// Lab portal — Quick Report → New report (no bill) (feature "labQuickNew", under "labQuick"). For a report the lab
// writes by hand: staff type the patient (or link a hospital patient found by phone / name), add tests and panels from
// the test list or type a new investigation with its rows on the spot, and the order is made through the usual order
// code (L.createOrder(…, { noBill: true }): lab no. per fiscal year, one sample ID per tube) — but with no bill and no
// price. The order is marked money.mode 'nobill' (o.noBill, source 'quick-manual'), so billing summaries leave it out, and it can never be
// billed from the order page. Then Quick Report's grid opens for it: saving there marks the samples received and
// approving goes through L.verifyOrder as for every other order.
//   GET  /api/l/quick/new/match?name=&phone=   hospital patients that may be this person (phone first, then name)
//   GET  /api/l/quick/new/referrers            names for "Referred by" (our doctors, outside doctors, MediMaster's doctors, names typed before)
//   POST /api/l/quick/new                      { patient, refDoctor, sampleAt, clinical, priority, items, adhoc }
// A typed investigation becomes a real test (adhoc: true, no price, every range "under review", code ADH001 …), so it
// is offered in the test list next time and the lab admin can tidy it up in Test Setup.
const SEXES = ['Male', 'Female', 'Other'];

function mount(app, L) {
  const { ctx, S, M, save, audit, whoOf, now, rid, clean, text, isObj } = L;
  // who may: lab staff who may enter results (the lab admin's permission matrix when it is on)
  const may = L.guard((a) => L.labStaff(a) && L.canDo(a, 'enter'), 'Only lab staff who may enter results can make a report here.');
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // ------------------------------------------------------------- patient match
  app.get('/api/l/quick/new/match', may, (req, res) => {
    if (!ctx.counter) return res.json({ list: [] });
    const name = clean(req.query.name, 80), phone = digits(req.query.phone).slice(-10), seen = new Map();
    const add = (list, why) => list.forEach((x) => {
      if (seen.has(x.id)) return;
      const p = ctx.counter.patient(x.id); if (!p) return;
      if (why === 'phone' && digits(p.phone).slice(-10) !== phone) return;
      if (why === 'name' && norm(p.name) !== norm(name) && !norm(p.name).startsWith(norm(name))) return;
      seen.set(x.id, { id: p.id, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit || 'Y', sex: p.sex, phone: p.phone || '', address: p.address || '', provisional: !!p.provisional, why });
    });
    if (phone.length >= 7) add(ctx.counter.lookup(phone), 'phone');
    if (norm(name).length >= 3) add(ctx.counter.lookup(name), 'name');
    res.json({ list: [...seen.values()].slice(0, 6) });
  });

  // ------------------------------------------------------------- referred by
  function referrers() {
    const out = [], seen = new Set();
    const push = (kind, id, name) => { const k = norm(name); if (!k || seen.has(k)) return; seen.add(k); out.push({ kind, id, name }); };
    ctx.doctors().filter((d) => d.visible !== false).forEach((d) => push('inhouse', d.id, d.name.en));
    M.outsideDoctors.filter((d) => d.active !== false).forEach((d) => push('outside', d.id, d.name));
    // MediMaster's doctors not already ours (by name, "Dr." ignored): a typed name, no account (lis-mm-people.js)
    if (L.mmDoctorNames) L.mmDoctorNames(out.map((r) => r.name)).forEach((n) => push('mm', '', n));
    S.orders.slice(-3000).reverse().forEach((o) => { if (o.refDoctor && !o.refDoctor.kind && o.refDoctor.name) push('', '', o.refDoctor.name); });
    return out.slice(0, 400);
  }
  app.get('/api/l/quick/new/referrers', may, (req, res) => res.json({ list: referrers() }));
  function refOf(v) {
    const name = clean(isObj(v) ? v.name : v, 80);
    if (!name) return { kind: '', id: '', name: '' };
    const hit = referrers().find((r) => (r.kind === 'inhouse' || r.kind === 'outside') && norm(r.name) === norm(name));
    return hit ? { kind: hit.kind, id: hit.id, name: hit.name } : { kind: '', id: '', name };
  }

  // ------------------------------------------------------------- typed investigations
  // "4 - 11", "4.5–11", "<5", "> 40", "up to 200" → low / high; anything else ("Negative", "Non reactive") is kept as text
  function readRange(s) {
    const t = String(s || '').trim().replace(/[–—]/g, '-').replace(/,/g, '');
    let m = /^(-?\d*\.?\d+)\s*(?:-|to)\s*(-?\d*\.?\d+)$/i.exec(t);
    if (m && Number(m[1]) <= Number(m[2])) return { low: Number(m[1]), high: Number(m[2]), text: '' };
    m = /^(?:<|<=|≤|up ?to|less than)\s*(-?\d*\.?\d+)$/i.exec(t); if (m) return { low: '', high: Number(m[1]), text: '' };
    m = /^(?:>|>=|≥|more than|above)\s*(-?\d*\.?\d+)$/i.exec(t); if (m) return { low: Number(m[1]), high: '', text: '' };
    return t ? { low: '', high: '', text: text(t, 80) } : null;
  }
  function nextAdhocCode() {
    S.seq.adhoc = Number(S.seq.adhoc) || 0;
    let code;
    do { S.seq.adhoc += 1; code = `ADH${String(S.seq.adhoc).padStart(3, '0')}`; } while (S.tests.some((t) => t.code === code) || S.panels.some((p) => p.code === code));
    return code;
  }
  function paramCode(name, used) {
    const base = String(name).toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 9) || 'R';
    let c = base, n = 1;
    while (used.has(c)) { n += 1; c = `${base.slice(0, 9)}${n}`; }
    used.add(c); return c;
  }
  // check a typed investigation: { name, specimen, rows: [{ name, unit, range, result }] }
  function readAdhoc(x, k) {
    if (!isObj(x)) return { error: `New investigation ${k + 1}: type its name and rows.` };
    const name = clean(x.name, 120);
    if (name.length < 2) return { error: `New investigation ${k + 1}: type its name.` };
    const n = norm(name), same = S.tests.find((t) => t.active !== false && [t.name, t.code, t.short].some((v) => norm(v) === n)) || S.panels.find((x) => x.active !== false && [x.name, x.code].some((v) => norm(v) === n));
    if (same) return { error: `“${name}” is already in the test list (${same.code}: ${same.name}). Pick it from the search instead of typing it again.` };
    const rows = (Array.isArray(x.rows) ? x.rows : []).filter(isObj).map((r) => ({ name: clean(r.name, 80), unit: clean(r.unit, 24), range: text(r.range, 80), result: text(r.result, 60) })).filter((r) => r.name || r.result || r.range);
    if (!rows.length) return { error: `“${name}”: type at least one row (what is measured).` };
    if (rows.length > 40) return { error: `“${name}”: at most 40 rows.` };
    const bad = rows.find((r) => r.name.length < 1);
    if (bad) return { error: `“${name}”: every row needs a name (what is measured).` };
    if (new Set(rows.map((r) => norm(r.name))).size !== rows.length) return { error: `“${name}”: two rows have the same name.` };
    return { name, specimen: clean(x.specimen, 60) || 'Blood', rows };
  }
  function makeAdhoc(x, a) {
    const used = new Set(), params = x.rows.map((r) => {
      const rg = readRange(r.range), numeric = !!rg && !rg.text;
      return { code: paramCode(r.name, used), name: r.name, unit: r.unit, type: numeric || (!rg && L.core.num(r.result) != null) ? 'num' : 'text', dec: 2,
        // a word range ("Negative") is the normal answer: any other answer is flagged A
        normalText: rg && rg.text ? rg.text : '', normal: rg && rg.text && rg.text.length <= 40 ? [rg.text] : [], ranges: rg ? [{ sex: '', ageFrom: '', ageTo: '', ageUnit: 'Y', low: rg.low, high: rg.high, text: rg.text }] : [], reviewNeeded: true };
    });
    const code = nextAdhocCode();
    const r = L.readTest({ code, name: x.name, short: code, dept: 'Other', specimen: x.specimen, container: '', layout: 'table', tat: 24, order: 9000 + (Number(S.seq.adhoc) || 0), params }, null);
    if (r.error) return r;
    const t = Object.assign(r.t, { id: rid('T'), adhoc: true, active: true, createdAt: now(), createdBy: whoOf(a), note: 'Typed in Quick Report (New report). Check the rows and ranges in Test Setup.' });
    S.tests.push(t);
    return { t, rows: x.rows };
  }

  // ------------------------------------------------------------- sample time
  // "2026-12-17T10:30" typed on a Nepal clock → ISO; not more than 10 minutes ahead, not older than 60 days
  function readWhen(v) {
    const s = String(v || '').trim();
    if (!s) return now();
    const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})$/.exec(s);
    const t = m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:00+05:45`) : Date.parse(s);
    if (!Number.isFinite(t)) return null;
    if (t > Date.now() + 10 * 60e3 || t < Date.now() - 60 * 864e5) return null;
    return new Date(t).toISOString();
  }

  // ------------------------------------------------------------- make the order
  app.post('/api/l/quick/new', may, (req, res) => {
    const b = req.body || {}, a = req.acct, pb = isObj(b.patient) ? b.patient : {};
    if (!ctx.counter) return res.status(503).json({ error: 'The hospital patient register is not available. Try again in a minute.' });
    // 1. the patient: a hospital patient chosen from the matches, or a new walk-in typed here
    let hp = null;
    if (pb.hpatientId) { hp = L.patientFor(pb.hpatientId); if (!hp) return res.status(400).json({ error: 'That hospital patient was not found. Search again or type the patient as new.' }); }
    else {
      if (clean(pb.name, 80).length < 2) return res.status(400).json({ error: 'Type the patient’s name.', field: 'name' });
      const age = String(pb.age ?? '').replace(/\D/g, '');
      if (!age || Number(age) < 0 || Number(age) > 130) return res.status(400).json({ error: 'Type the age (reference ranges depend on it).', field: 'age' });
      if (!SEXES.includes(pb.sex)) return res.status(400).json({ error: 'Choose the sex (reference ranges depend on it).', field: 'sex' });
      if (pb.phone && digits(pb.phone).length < 7) return res.status(400).json({ error: 'Check the phone number, or leave it empty.', field: 'phone' });
    }
    // 2. the investigations
    const pick = (Array.isArray(b.items) ? b.items : []).filter(isObj).slice(0, 60).map((x) => ({ kind: x.kind === 'panel' ? 'panel' : 'test', id: String(x.id || '') }));
    const known = L.expand(pick, null);
    const typed = [];
    for (const [k, x] of (Array.isArray(b.adhoc) ? b.adhoc : []).slice(0, 10).entries()) { const r = readAdhoc(x, k); if (r.error) return res.status(400).json({ error: r.error }); typed.push(r); }
    if (new Set(typed.map((x) => norm(x.name))).size !== typed.length) return res.status(400).json({ error: 'Two new investigations have the same name.' });
    if (!known.items.length && !typed.length) return res.status(400).json({ error: 'Add at least one investigation: search the test list, or type a new one.' });
    const sampleAt = readWhen(b.sampleAt);
    if (!sampleAt) return res.status(400).json({ error: 'Check the sample date and time (not in the future, not older than 60 days).', field: 'sampleAt' });
    // 3. a walk-in who is not in the hospital register yet: a provisional register entry (the desk completes it later)
    let registered = null;
    if (!hp) {
      const r = ctx.counter.quickRegister({ name: pb.name, age: pb.age, ageUnit: pb.ageUnit, sex: pb.sex, phone: pb.phone, address: pb.address }, a);
      if (r.error) return res.status(400).json({ error: r.error });
      registered = r.patient; hp = L.patientFor(r.patient.id);
      audit(whoOf(a), 'register', hp.hn, `${hp.name} (provisional, Quick Report new report)`);
    }
    // 4. the typed investigations become tests of the test list (reusable)
    const made = [];
    for (const x of typed) { const r = makeAdhoc(x, a); if (r.error) { if (made.length) save('tests'); save('seq'); return res.status(400).json({ error: `${x.name}: ${r.error}` }); } made.push(r); }
    if (made.length) {
      save('tests'); save('seq');
      made.forEach((m) => audit(whoOf(a), 'test-adhoc', m.t.code, `${m.t.name}: ${m.t.params.map((p) => p.name).join(', ')} (typed in Quick Report, no price, ranges under review)`));
    }
    // 5. the order, through the usual order code, with "bill later" — then marked as "no bill"
    const r = L.createOrder({
      hpatientId: hp.hpatientId, items: pick.concat(made.map((m) => ({ kind: 'test', id: m.t.id }))), refDoctor: refOf(b.refDoctor),
      priority: ['routine', 'urgent', 'stat'].includes(b.priority) ? b.priority : 'routine', collection: 'walkin', clinical: clean(b.clinical, 500),
      source: { kind: 'quick-manual', ref: 'Quick Report: new report, no bill' },
    }, a, { noBill: true });
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    const o = r.order;
    // the sample was taken at the time typed (the report shows it); typing results then marks it received
    o.samples.forEach((s) => { if (s.status === 'ordered') L.collect(o, s, a, sampleAt); });
    save('orders');
    audit(whoOf(a), 'quick-new', o.labNo, `${hp.hn} ${o.patient.name}: ${o.items.map((i) => i.code).join(',')}; no bill${registered ? '; new provisional patient' : ''}${made.length ? `; new tests ${made.map((m) => m.t.code).join(',')}` : ''}`);
    // results typed with the new investigations go into the grid (saved there with the rest)
    const prefill = {};
    made.forEach((m) => {
      const it = o.items.find((i) => i.testId === m.t.id); if (!it) return;
      m.rows.forEach((row, k) => { if (row.result) { prefill[it.id] = prefill[it.id] || {}; prefill[it.id][m.t.params[k].code] = row.result; } });
    });
    res.json({ ok: true, id: o.id, labNo: o.labNo, hn: hp.hn, registered: !!registered, samples: o.samples.map((s) => s.id), adhoc: made.map((m) => ({ id: m.t.id, code: m.t.code, name: m.t.name })), prefill,
      tests: S.tests.filter((t) => made.some((m) => m.t.id === t.id)).map((t) => L.testView(t)) });
  });
}

module.exports = { mount };
