// Lab portal — results: entry per order (L / H flags from the patient's age + sex range, critical values, delta check
// against the patient's previous verified result, formulas re-computed here on the server), culture & sensitivity and
// narrative (histopathology / cytology) layouts, files; two-tier verification (technician completes, verifier
// verifies; locked after that; an amendment keeps the old values and needs a reason); analyzer results (import screen
// and the machine endpoint with a per-analyzer token, never auto-verified) and the host-query answer.
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const acc = require('./accounts');
const PARSE = require('./lis-parse');

function mount(app, L) {
  const { ctx, S, M, save, audit, whoOf, G, now, rid, clean, text, isObj, core } = L;
  const label = (a) => acc.displayName(a);
  const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

  // ------------------------------------------------------------- compute
  function patientVars(o) {
    const yrs = o.patient.ageDays != null ? o.patient.ageDays / 365.25 : null, sx = core.sexCode(o.patient.sex);
    return { AGE: yrs, FEMALE: sx === 'F' ? 1 : 0, MALE: sx === 'M' ? 1 : 0 };
  }
  // numbers already entered anywhere in the order (this item's new values win)
  function orderVars(o, except) {
    const v = patientVars(o);
    o.items.forEach((i) => { if (i === except || i.status === 'cancelled') return; Object.keys(i.results || {}).forEach((k) => { const n = core.num(i.results[k].v); if (n != null && v[k] == null) v[k] = n; }); });
    return v;
  }
  function previousOf(o, code) {
    // the patient's latest verified value of this parameter before this order
    let best = null;
    S.orders.forEach((x) => {
      if (x === o || x.cancelled || x.patient.hpatientId !== o.patient.hpatientId || x.at >= o.at) return;
      x.items.forEach((i) => { const r = i.results && i.results[code]; if (r && ['verified', 'sent'].includes(i.status) && core.num(r.v) != null && (!best || i.verifiedAt > best.at)) best = { value: r.v, at: i.verifiedAt || x.at, labNo: x.labNo }; });
    });
    return best;
  }
  function trendOf(o, code) {
    const pts = [];
    S.orders.forEach((x) => { if (x.cancelled || x.patient.hpatientId !== o.patient.hpatientId) return; x.items.forEach((i) => { const r = i.results && i.results[code]; if (r && (['verified', 'sent'].includes(i.status) || x === o) && core.num(r.v) != null) pts.push({ at: i.verifiedAt || x.at, v: core.num(r.v), labNo: x.labNo }); }); });
    return pts.sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-5);
  }
  // New values → the item's results with flags, ranges, formula values, delta; returns the critical parameters.
  function compute(o, item, values, notes, src, a) {
    const t = L.testById(item.testId) || { params: [] };
    const old = item.results || {}, res = {};
    const vars = orderVars(o, item);
    (t.params || []).forEach((p) => {
      if (p.type === 'formula') return;
      let v = values && values[p.code] !== undefined ? text(values[p.code], 60) : old[p.code] ? old[p.code].v : '';
      if (v === '' && p.default !== '' && p.default != null && values && values[p.code] === undefined && !old[p.code]) v = String(p.default);
      if (p.type === 'choice' && v && !(p.choices || []).includes(v)) { const hit = (p.choices || []).find((c) => c.toLowerCase() === v.toLowerCase()); v = hit || v; }
      if (p.type === 'num' && v && core.num(v) == null) v = text(v, 30); // e.g. ">1000", "Hemolysed" kept as text
      if (v === '') return;
      res[p.code] = { v };
      const n = core.num(v); if (n != null) vars[p.code] = n;
    });
    (t.params || []).forEach((p) => {
      if (p.type !== 'formula') return;
      const r = core.evalFormula(p.formula, vars);
      if (r.value == null) return;
      const v = core.fmtNum(r.value, p.dec);
      res[p.code] = { v, calc: true };
      vars[p.code] = Number(v);
    });
    const crit = [];
    Object.keys(res).forEach((code) => {
      const p = (t.params || []).find((x) => x.code === code), x = res[code];
      const range = core.pickRange(p, o.patient.sex, o.patient.ageDays, o.patient.pregnant);
      x.flag = core.flagOf(p, x.v, range);
      x.range = core.rangeText(range, p);
      const note = notes && notes[code] !== undefined ? text(notes[code], 200) : old[code] ? old[code].note || '' : '';
      if (note) x.note = note;
      x.src = old[code] && old[code].v === x.v ? old[code].src || '' : src || 'manual';
      x.by = old[code] && old[code].v === x.v ? old[code].by : label(a);
      x.at = old[code] && old[code].v === x.v ? old[code].at : now();
      if (core.isCritical(x.flag)) crit.push({ code, name: p.name, value: x.v, flag: x.flag });
      if (Number(p.deltaPct) > 0) { const d = core.delta(x.v, previousOf(o, code), p.deltaPct, p.deltaDays, o.at); if (d) x.delta = d; }
    });
    item.results = res;
    item.anyFlag = Object.values(res).some((x) => core.isCritical(x.flag)) ? 'C' : Object.values(res).some((x) => x.flag) ? 'A' : '';
    item.critical = crit;
    return crit;
  }
  // When a value of one test changes, formulas of the other tests of the order that use it are worked out again.
  function recomputeOthers(o, item, a) {
    o.items.forEach((i) => { if (i === item || ['verified', 'sent', 'cancelled'].includes(i.status) || !Object.keys(i.results || {}).length) return; const t = L.testById(i.testId); if (t && (t.params || []).some((p) => p.type === 'formula')) compute(o, i, {}, {}, null, a); });
  }
  function readCulture(b) {
    if (!isObj(b)) return null;
    const out = { specimen: clean(b.specimen, 80), growth: ['No growth', 'Growth', 'Contaminants', 'Mixed growth'].includes(b.growth) ? b.growth : '', incubation: text(b.incubation, 60), comment: text(b.comment, 600), organisms: [] };
    (Array.isArray(b.organisms) ? b.organisms : []).slice(0, 4).filter(isObj).forEach((x) => {
      const org = { name: clean(x.name, 80), count: text(x.count, 60), abx: [] };
      (Array.isArray(x.abx) ? x.abx : []).slice(0, 40).filter(isObj).forEach((y) => { const sir = ['S', 'I', 'R'].includes(y.sir) ? y.sir : ''; if (y.name && sir) org.abx.push({ name: clean(y.name, 60), sir, zone: clean(y.zone, 10), mic: text(y.mic, 12) }); });
      if (org.name) out.organisms.push(org);
    });
    if (out.growth === 'Growth' && !out.organisms.length) return { error: 'Name the organism (or choose “No growth”)' };
    return out;
  }
  function readNarrative(b) {
    if (!isObj(b)) return null;
    return { template: clean(b.template, 20), gross: text(b.gross, 4000), micro: text(b.micro, 6000), impression: text(b.impression, 2000) };
  }

  // -------------------------------------------------------------- views
  function fullView(o, a) {
    // what this person may do: the lab roles, or the lab admin's permission matrix when it is on (L.canDo)
    const roles = L.labRoles(a), canEnter = L.canDo(a, 'enter'), canVerify = L.canDo(a, 'approve');
    const items = o.items.map((i) => {
      const t = L.testById(i.testId) || { params: [] };
      const params = (t.params || []).map((p) => {
        const range = core.pickRange(p, o.patient.sex, o.patient.ageDays, o.patient.pregnant);
        const x = { code: p.code, name: p.name, unit: p.unit, type: p.type, choices: p.choices, dec: p.dec, group: p.group || '', hidden: !!p.hidden, formula: p.formula, default: p.default, range: core.rangeText(range, p), low: range ? range.low : '', high: range ? range.high : '', critLow: p.critLow, critHigh: p.critHigh, normal: p.normal, normalText: p.normalText || '', reviewNeeded: !!p.reviewNeeded };
        if (p.type !== 'text' && p.type !== 'choice') { const prev = previousOf(o, p.code); if (prev) x.prev = prev; const tr = trendOf(o, p.code); if (tr.length > 1) x.trend = tr; }
        return x;
      });
      return Object.assign({}, i, { params, testGroup: t.group || '', method: t.method || '', notes: t.notes || '', template: t.template || '', locked: ['verified', 'sent'].includes(i.status) });
    });
    const sentTo = (o.report && o.report.dispatch) || [];
    return Object.assign({}, o, { items, status: L.orderStatus(o), can: { enter: canEnter, verify: canVerify, amend: L.canDo(a, 'amend'), cancel: L.canDo(a, 'cancel'), reception: roles.includes('reception'), selfVerify: !!M.settings.allowSelfVerify, approvers: !canVerify && L.approverNames ? L.approverNames() : [] }, client: o.clientId ? (S.clients.find((c) => c.id === o.clientId) || {}).name || '' : '',
      report: { version: o.report.version, firstVerifiedAt: o.report.firstVerifiedAt || '', amendedAt: o.report.amendedAt || '', dispatch: sentTo, downloads: (o.report.downloads || []).length, verifyUrl: o.report.vtoken ? `${L.siteBase()}/v/${o.report.vtoken}` : '' } });
  }
  L.fullView = fullView; L.compute = compute;
  L.siteBase = () => ctx.siteUrl() || '';

  // --------------------------------------------------------------- routes
  function itemOf(req, res) {
    const o = L.orderById(req.params.id); if (!o) { res.status(404).json({ error: 'Order not found' }); return null; }
    const i = o.items.find((x) => x.id === req.params.itemId); if (!i) { res.status(404).json({ error: 'Test not found on this order' }); return null; }
    return { o, i };
  }
  const enter = G.any(['technician', 'verifier'], 'Results are entered by lab technicians (or a verifier).');
  // Result entry for one test of an order (the results route and Quick Report both use this). Returns { ok } or
  // { status, error }. The caller saves the orders store.
  function enterResult(o, i, b, a) {
    b = b || {};
    if (['verified', 'sent'].includes(i.status)) return { status: 409, error: 'This result is verified and locked. Use “Amend” (with a reason).' };
    if (i.status === 'cancelled') return { status: 409, error: 'This test is cancelled' };
    const s = o.samples.find((x) => x.id === i.sampleId);
    if (!s || s.status === 'ordered') return { status: 409, error: 'The sample is not collected yet' };
    if (s.status === 'rejected') return { status: 409, error: 'The sample was rejected; wait for the redraw' };
    if (s.status === 'collected') L.receive(o, s, a);
    const before = JSON.stringify(i.results || {});
    if (i.layout === 'culture') { const c = readCulture(b.culture); if (c && c.error) return { status: 400, error: c.error }; if (c) i.culture = c; }
    if (i.layout === 'narrative') { const n = readNarrative(b.narrative); if (n) i.narrative = n; }
    compute(o, i, isObj(b.values) ? b.values : {}, isObj(b.notes) ? b.notes : {}, 'manual', a);
    if (b.remark !== undefined) i.remark = text(b.remark, 800);
    recomputeOthers(o, i, a);
    const hasAny = Object.keys(i.results).length || (i.culture && i.culture.growth) || (i.narrative && i.narrative.impression);
    if (b.complete) {
      if (!hasAny) return { status: 400, error: 'Enter the result first' };
      i.status = 'resulted'; i.completedAt = now(); i.completedBy = label(a); i.completedById = a.id;
      // sent back by the approver (lis-approve.js): completing again answers it; the reason stays in the test's list
      if (i.sentBack) { i.sentBack.answeredAt = now(); i.sentBack.answeredBy = label(a); (i.sendBacks = i.sendBacks || []).push(i.sentBack); delete i.sentBack; }
    } else if (hasAny) i.status = 'running';
    i.enteredAt = now(); i.enteredBy = label(a);
    L.history(o, a, `${i.code} ${b.complete ? 'completed' : 'saved'}${b.via ? ` (${b.via})` : ''}`);
    audit(whoOf(a), b.complete ? 'result-complete' : 'result-save', `${o.labNo} ${i.code}`, `${before} → ${JSON.stringify(i.results)}`);
    return { ok: true };
  }
  L.enterResult = enterResult;
  app.post('/api/l/orders/:id/items/:itemId/results', enter, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, a = req.acct;
    const r = enterResult(o, i, req.body || {}, a);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    save('orders');
    res.json({ ok: true, item: fullView(o, a).items.find((x) => x.id === i.id), critical: i.critical, needsCriticalNote: i.critical.length > 0 && !i.criticalNote });
  });
  app.post('/api/l/orders/:id/items/:itemId/critical', enter, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, b = req.body || {};
    const to = clean(b.to, 120), at = b.at && Date.parse(b.at) ? new Date(b.at).toISOString() : now();
    if (to.length < 2) return res.status(400).json({ error: 'Who was the critical value told to (doctor / nurse / patient)?' });
    i.criticalNote = { to, at, by: clean(b.by, 80) || label(req.acct), note: clean(b.note, 300), recordedBy: label(req.acct), recordedAt: now(), values: (i.critical || []).map((c) => `${c.name} ${c.value} ${c.flag}`).join(', ') };
    L.history(o, req.acct, `critical value of ${i.code} told to ${to}`);
    save('orders');
    audit(whoOf(req.acct), 'critical-informed', `${o.labNo} ${i.code}`, `${i.criticalNote.values} → ${to} at ${at}`);
    res.json({ ok: true, criticalNote: i.criticalNote });
  });
  // Files on a test (a scanned report from a partner lab, a picture) — private, lab staff only.
  app.post('/api/l/orders/:id/items/:itemId/files', enter, L.priv.single('file'), (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    if (!req.file) return res.status(400).json({ error: 'Choose a PDF or picture (up to 10 MB)' });
    f.i.files = f.i.files || [];
    f.i.files.push({ file: req.file.filename, name: clean(req.file.originalname, 120), type: req.file.mimetype, at: now(), by: label(req.acct) });
    save('orders'); audit(whoOf(req.acct), 'file-attach', `${f.o.labNo} ${f.i.code}`, req.file.originalname);
    res.json({ ok: true, files: f.i.files });
  });
  app.get('/api/l/orders/:id/items/:itemId/files/:file', G.lab, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    L.sendPrivate(res, (f.i.files || []).find((x) => x.file === req.params.file), !!req.query.download);
  });

  // Verify (verifier). Not the same step as completing: the person who completed may verify only if they also hold
  // the verifier role and the lab setting allows self-verification. Critical values need the "informed" note.
  function verifyItem(o, i, a, opts) {
    if (i.status !== 'resulted') return { error: `${i.code}: complete the result first` };
    if (L.heldNote && L.heldNote(i)) return { status: 409, error: `${i.code}: on hold (${L.heldNote(i)}). Release it first.`, held: true };
    if ((i.critical || []).length && !i.criticalNote) return { status: 409, error: `${i.code}: record who the critical value was told to before verifying`, critical: true };
    const granted = (k) => !!(L.permGranted && L.permGranted(a, k)); // the lab admin's permission matrix gave this role the step
    if (i.completedById === a.id && !(M.settings.allowSelfVerify && (L.can(a, 'technician') || granted('enter')) && (L.can(a, 'verifier') || granted('approve')))) return { status: 403, error: `${i.code}: you completed this result — another person verifies it (the lab admin can allow self-verification in Settings)` };
    const qc = L.qcCheck ? L.qcCheck(i.testId) : { ok: true };
    if (!qc.ok && M.settings.qcGate === 'block') return { status: 409, error: `${i.code}: ${qc.note}. Verification is blocked until QC passes (lab setting).`, qc };
    if (!qc.ok && M.settings.qcGate === 'warn') { i.qcWarning = qc.note; opts.warnings.push(`${i.code}: ${qc.note}`); }
    i.status = 'verified'; i.verifiedAt = now(); i.verifiedBy = label(a); i.verifiedById = a.id;
    return { ok: true };
  }
  // Verify the given (or every completed) test of an order: the verify route and Quick Report both use this.
  // Returns { done, errors, warnings } or, when nothing was verified, { status, error, body }. Saves when done.
  function verifyOrder(o, b, a) {
    b = b || {};
    const ids = Array.isArray(b.itemIds) && b.itemIds.length ? b.itemIds : o.items.filter((i) => i.status === 'resulted').map((i) => i.id);
    const opts = { warnings: [] }, done = [], errors = [];
    ids.forEach((id) => { const i = o.items.find((x) => x.id === id); if (!i) return; const r = verifyItem(o, i, a, opts); if (r.error) errors.push(r); else done.push(i); });
    if (!done.length) { const e = errors[0] || { error: 'Nothing to verify' }; return { status: e.status || 400, error: e.error, body: Object.assign({ errors: errors.map((x) => x.error) }, e) }; }
    if (b.comment !== undefined) o.verifierComment = text(b.comment, 600);
    L.history(o, a, `verified ${done.map((i) => i.code).join(', ')}${b.via ? ` (${b.via})` : ''}${opts.warnings.length ? ` (QC warning: ${opts.warnings.join('; ')})` : ''}`);
    if (L.sigSnapshot) L.sigSnapshot(o); // who signs this report, from the signature defaults (lis-sign.js)
    save('orders');
    audit(whoOf(a), 'verify', o.labNo, done.map((i) => `${i.code}=${JSON.stringify(Object.fromEntries(Object.entries(i.results || {}).map(([k, v]) => [k, v.v])))}`).join(' '));
    L.afterVerify(o, done, a, { req: b.req });
    return { done, errors: errors.map((x) => x.error), warnings: opts.warnings };
  }
  L.verifyOrder = verifyOrder;
  app.post('/api/l/orders/:id/verify', G.role('verifier', 'Only a verifier / pathologist can verify results.'), (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    const r = verifyOrder(o, Object.assign({}, req.body || {}, { req }), req.acct);
    if (r.error) return res.status(r.status).json(r.body);
    res.json({ ok: true, verified: r.done.map((i) => i.code), errors: r.errors, warnings: r.warnings, order: fullView(o, req.acct) });
  });
  app.post('/api/l/orders/:id/items/:itemId/amend', G.role('verifier', 'Only a verifier / pathologist can amend a verified result.'), (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, b = req.body || {}, a = req.acct;
    if (!['verified', 'sent'].includes(i.status)) return res.status(409).json({ error: 'Only a verified result is amended. Edit it normally.' });
    const reason = clean(b.reason, 300);
    if (reason.length < 5) return res.status(400).json({ error: 'Give the reason for the amendment' });
    const old = { results: JSON.parse(JSON.stringify(i.results || {})), remark: i.remark || '', culture: i.culture ? JSON.parse(JSON.stringify(i.culture)) : null, narrative: i.narrative ? JSON.parse(JSON.stringify(i.narrative)) : null, verifiedAt: i.verifiedAt, verifiedBy: i.verifiedBy };
    if (i.layout === 'culture' && b.culture) { const c = readCulture(b.culture); if (c && c.error) return res.status(400).json({ error: c.error }); i.culture = c; }
    if (i.layout === 'narrative' && b.narrative) i.narrative = readNarrative(b.narrative);
    compute(o, i, isObj(b.values) ? b.values : {}, isObj(b.notes) ? b.notes : {}, 'manual', a);
    if (b.remark !== undefined) i.remark = text(b.remark, 800);
    if ((i.critical || []).length && !i.criticalNote) { Object.assign(i, { results: old.results }); return res.status(409).json({ error: 'The amended value is critical: record who it was told to first (Critical value informed), then amend.' }); }
    i.amendments = i.amendments || [];
    i.amendments.push({ at: now(), by: label(a), byId: a.id, reason, old });
    i.status = 'verified'; i.verifiedAt = now(); i.verifiedBy = label(a); i.verifiedById = a.id;
    o.report.amendedAt = now();
    L.history(o, a, `${i.code} amended: ${reason}`);
    if (L.sigSnapshot) L.sigSnapshot(o);
    save('orders');
    audit(whoOf(a), 'amend', `${o.labNo} ${i.code}`, `${JSON.stringify(Object.fromEntries(Object.entries(old.results).map(([k, v]) => [k, v.v])))} → ${JSON.stringify(Object.fromEntries(Object.entries(i.results).map(([k, v]) => [k, v.v])))} (${reason})`);
    L.afterVerify(o, [i], a, { amended: true, reason, req });
    res.json({ ok: true, order: fullView(o, a) });
  });

  // -------------------------------------------------------------- worklist
  // Tests by department / test / status, oldest first (STAT first), with the TAT clock from collection.
  app.get('/api/l/worklist', G.lab, (req, res) => {
    const q = req.query, out = [], t = now();
    const statuses = q.status ? String(q.status).split(',') : ['received', 'running', 'resulted', 'outsourced', 'collected'];
    S.orders.forEach((o) => {
      if (o.cancelled) return;
      if (q.date && o.date !== q.date) return;
      o.items.forEach((i) => {
        if (!statuses.includes(i.status) || (q.dept && i.dept !== q.dept) || (q.test && i.testId !== q.test)) return;
        const s = o.samples.find((x) => x.id === i.sampleId) || {};
        const tt = core.tat(s.collectedAt, i.verifiedAt, i.tat, t);
        out.push({ orderId: o.id, labNo: o.labNo, itemId: i.id, code: i.code, name: i.name, dept: i.dept, status: i.status, sampleId: i.sampleId, sampleStatus: s.status, priority: o.priority, patient: { name: o.patient.name, hn: o.patient.hn, age: o.patient.age, ageUnit: o.patient.ageUnit, sex: o.patient.sex },
          tat: tt, flag: i.anyFlag || '', critical: (i.critical || []).length > 0, criticalNote: !!i.criticalNote, completedBy: i.completedBy || '', completedById: i.completedById || '', outsource: i.outsource || null, at: o.at });
      });
    });
    const rank = { stat: 0, urgent: 1, routine: 2 };
    res.json(out.sort((x, y) => (rank[x.priority] - rank[y.priority]) || ((y.tat && y.tat.over ? 1 : 0) - (x.tat && x.tat.over ? 1 : 0)) || String(x.at).localeCompare(String(y.at))));
  });

  // ------------------------------------------------------------ analyzers
  const aById = (id) => S.analyzers.find((x) => x.id === id);
  const aView = (x, full) => Object.assign({ id: x.id, name: x.name, model: x.model, protocol: x.protocol, active: x.active !== false, lastSeen: x.lastSeen || '', received: x.received || 0, tokenSet: !!x.tokenHash, tokenAt: x.tokenAt || '' }, full ? { codeMap: x.codeMap || [] } : {});
  app.get('/api/l/analyzers', G.lab, (req, res) => res.json(S.analyzers.map((x) => aView(x, true))));
  app.post('/api/l/analyzers', G.admin, (req, res) => {
    const b = req.body || {}, name = clean(b.name, 60);
    if (name.length < 2) return res.status(400).json({ error: 'Name the analyzer' });
    const token = crypto.randomBytes(24).toString('base64url');
    const x = { id: rid('AN'), name, model: clean(b.model, 80), protocol: ['astm', 'hl7', 'csv'].includes(b.protocol) ? b.protocol : 'astm', codeMap: [], active: true, tokenHash: sha(token), tokenAt: now(), createdAt: now() };
    S.analyzers.push(x); save('analyzers'); audit(whoOf(req.acct), 'analyzer-add', x.name);
    res.json({ ok: true, analyzer: aView(x, true), token });
  });
  app.put('/api/l/analyzers/:id', G.admin, (req, res) => {
    const x = aById(req.params.id); if (!x) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {};
    if (b.name !== undefined) x.name = clean(b.name, 60) || x.name;
    if (b.model !== undefined) x.model = clean(b.model, 80);
    if (['astm', 'hl7', 'csv'].includes(b.protocol)) x.protocol = b.protocol;
    if (b.active !== undefined) x.active = !!b.active;
    if (Array.isArray(b.codeMap)) {
      const map = [];
      for (const m of b.codeMap.slice(0, 400)) {
        if (!isObj(m) || !clean(m.code, 30)) continue;
        const t = L.testByCode(m.test); const p = t && (t.params || []).find((y) => y.code === String(m.param || '').toUpperCase());
        if (!t || !p) return res.status(400).json({ error: `Code ${clean(m.code, 30)}: choose our test and parameter` });
        if (p.type === 'formula') return res.status(400).json({ error: `${p.name} is worked out by a formula — map its inputs instead` });
        map.push({ code: clean(m.code, 30), test: t.code, param: p.code });
      }
      x.codeMap = map;
    }
    save('analyzers'); audit(whoOf(req.acct), 'analyzer-edit', x.name, `${(x.codeMap || []).length} codes`);
    res.json({ ok: true, analyzer: aView(x, true) });
  });
  app.post('/api/l/analyzers/:id/token', G.admin, (req, res) => {
    const x = aById(req.params.id); if (!x) return res.status(404).json({ error: 'Not found' });
    const token = crypto.randomBytes(24).toString('base64url');
    x.tokenHash = sha(token); x.tokenAt = now(); save('analyzers');
    audit(whoOf(req.acct), 'analyzer-token-rotate', x.name);
    res.json({ ok: true, token });
  });
  // Match parsed messages to our samples and parameters. Sample IDs are compared without dashes / spaces (some
  // analyzers drop them from the barcode). Returns rows for the preview; with apply, writes the values.
  const squash = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  function matchParsed(x, parsed) {
    const rows = [];
    parsed.messages.forEach((m) => {
      const want = squash(m.sampleId);
      let hit = null;
      for (const o of S.orders) { const s = o.samples.find((y) => squash(y.id) === want || squash(o.labNo) === want); if (s) { hit = { o, s: squash(o.labNo) === want ? null : s }; break; } }
      m.results.forEach((r) => {
        const row = { sampleId: m.sampleId, code: r.code, value: r.value, unit: r.unit, flag: r.flag };
        if (!hit) return rows.push(Object.assign(row, { status: 'no-sample' }));
        row.labNo = hit.o.labNo; row.patient = hit.o.patient.name;
        const map = (x.codeMap || []).find((c) => c.code.toUpperCase() === String(r.code).toUpperCase());
        if (!map) return rows.push(Object.assign(row, { status: 'no-map' }));
        const item = hit.o.items.find((i) => i.code === map.test && i.status !== 'cancelled' && (!hit.s || hit.s.items.includes(i.id)));
        row.test = map.test; row.param = map.param;
        if (!item) return rows.push(Object.assign(row, { status: 'not-ordered' }));
        if (['verified', 'sent'].includes(item.status)) return rows.push(Object.assign(row, { status: 'locked' }));
        rows.push(Object.assign(row, { status: 'ok', orderId: hit.o.id, itemId: item.id }));
      });
    });
    return rows;
  }
  function applyRows(x, rows, a, by) {
    const byItem = new Map();
    rows.filter((r) => r.status === 'ok').forEach((r) => { const k = `${r.orderId}|${r.itemId}`; if (!byItem.has(k)) byItem.set(k, {}); byItem.get(k)[r.param] = r.value; });
    let n = 0;
    byItem.forEach((vals, k) => {
      const [oid, iid] = k.split('|'), o = L.orderById(oid), i = o && o.items.find((y) => y.id === iid);
      if (!o || !i || ['verified', 'sent', 'cancelled'].includes(i.status)) return;
      const s = o.samples.find((y) => y.id === i.sampleId);
      if (s && s.status === 'ordered') L.collect(o, s, a);
      if (s && s.status === 'collected') L.receive(o, s, a);
      compute(o, i, vals, {}, `analyzer:${x.name}`, a);
      recomputeOthers(o, i, a);
      const t = L.testById(i.testId) || { params: [] };
      const all = (t.params || []).filter((p) => p.type !== 'formula' && !p.hidden).every((p) => i.results[p.code]);
      i.status = all ? 'resulted' : 'running';
      if (all) { i.completedAt = now(); i.completedBy = `${x.name} (analyzer)`; i.completedById = `analyzer:${x.id}`; }
      i.enteredAt = now(); i.enteredBy = by;
      L.history(o, a, `${i.code}: ${Object.keys(vals).length} value(s) from ${x.name}${all ? ' — ready to verify' : ''}`);
      audit(by, 'analyzer-result', `${o.labNo} ${i.code}`, JSON.stringify(vals));
      n += Object.keys(vals).length;
    });
    if (n) save('orders');
    return n;
  }
  app.post('/api/l/analyzer/import', G.any(['technician', 'verifier']), (req, res) => {
    const b = req.body || {}, x = aById(String(b.analyzerId || ''));
    if (!x) return res.status(400).json({ error: 'Choose the analyzer (its code map is used)' });
    const parsed = PARSE.parse(String(b.text || ''), b.kind || 'auto');
    const rows = matchParsed(x, parsed);
    if (!b.apply) return res.json({ kind: parsed.kind, errors: parsed.errors, rows, ok: rows.filter((r) => r.status === 'ok').length });
    const n = applyRows(x, rows, req.acct, `${whoOf(req.acct)} via ${x.name} import`);
    res.json({ ok: true, applied: n, kind: parsed.kind, errors: parsed.errors, rows });
  });
  // The machine endpoint: POST the raw ASTM / HL7 / CSV text (or JSON { text }) with Authorization: Bearer <token>.
  const machineLimiter = rateLimit({ windowMs: 60e3, limit: 240, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' } });
  function machine(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const x = aById(req.params.id);
    const tok = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '') || String(req.get('x-analyzer-token') || '');
    const ok = x && x.active !== false && x.tokenHash && tok && crypto.timingSafeEqual(Buffer.from(sha(tok)), Buffer.from(x.tokenHash));
    if (!ok) { audit(`machine:${req.ip}`, 'analyzer-auth-fail', req.params.id); return res.status(401).json({ error: 'Unknown analyzer or wrong token' }); }
    req.analyzer = x; next();
  }
  const SYSTEM = { id: 'system-analyzer', email: 'analyzer', profile: { name: 'Analyzer' } };
  app.post('/api/l/analyzer/:id/results', machineLimiter, machine, express.text({ type: () => true, limit: '2mb' }), (req, res) => {
    const x = req.analyzer;
    const text = typeof req.body === 'string' ? req.body : isObj(req.body) ? String(req.body.text || '') : '';
    const parsed = PARSE.parse(text, x.protocol === 'csv' ? 'csv' : 'auto');
    const rows = matchParsed(x, parsed);
    const n = applyRows(x, rows, Object.assign({}, SYSTEM, { profile: { name: `${x.name} (analyzer)` } }), `machine:${x.name}`);
    x.lastSeen = now(); x.received = (x.received || 0) + 1; save('analyzers');
    const skipped = rows.filter((r) => r.status !== 'ok').map((r) => ({ sampleId: r.sampleId, code: r.code, status: r.status }));
    res.json({ ok: true, applied: n, skipped, errors: parsed.errors, ack: parsed.kind === 'hl7' ? PARSE.hl7Ack(text, parsed.errors.length && !n ? 'AE' : 'AA') : undefined });
  });
  // Host query: the pending tests of a sample, as the analyzer's own codes (and as ASTM order records).
  app.get('/api/l/analyzer/:id/orders', machineLimiter, machine, (req, res) => {
    const x = req.analyzer, f = L.findSample(String(req.query.sample || ''));
    if (!f) return res.status(404).json({ error: 'Sample not found', sample: clean(req.query.sample, 40), codes: [] });
    const items = f.o.items.filter((i) => f.s.items.includes(i.id) && !['verified', 'sent', 'cancelled', 'resulted'].includes(i.status));
    const codes = [];
    items.forEach((i) => (x.codeMap || []).filter((c) => c.test === i.code && !(i.results || {})[c.param]).forEach((c) => { if (!codes.includes(c.code)) codes.push(c.code); }));
    x.lastSeen = now(); save('analyzers');
    res.json({ sample: f.s.id, codes, patient: f.o.patient.name, astm: PARSE.astmOrder(f.s.id, codes, f.o.patient.name) });
  });
}

module.exports = { mount };
