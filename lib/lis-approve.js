// Lab portal — approvals (feature "labApproval"), as MediMaster's To Do list and "Approval details" did:
//   hold      a test is put on hold with a reason: it cannot be approved (verified) and, if it was approved already,
//             it is left off the printed / sent report (listed as pending) until it is released
//   send back the approver sends a test that waits for approval back to result entry with a reason; the test is
//             "running" again with its results kept, and the technician sees the reason on the order page and in
//             Approvals until the test is completed again
//   release   takes the hold off
//   ticks     per approved report: for each person, "sign" (the signature picture prints) and "print" (the name
//             prints at all); the defaults come from the person's Signature setup (lis-sign.js) and are saved on the
//             order when it is approved; { reset: true } goes back to those defaults
// Approve itself is the usual verify (L.verifyOrder in lis-results.js) — there is no second path.
//   POST /api/l/orders/:id/items/:itemId/hold      { reason }   (verifier)
//   POST /api/l/orders/:id/items/:itemId/release   { note }     (verifier)
//   POST /api/l/orders/:id/items/:itemId/sendback  { reason }   (verifier)
//   GET  /api/l/orders/:id/approvers                the signatories of this report with their ticks (lab staff)
//   POST /api/l/orders/:id/approvers               { ticks: { signatoryId: { sign, print } } } or { reset: true } (verifier)
//   GET  /api/l/approvals?view=waiting|held|sentback|approved|all&dept=&group=&from=&to=&q=   the approvals list
// Every step goes into the order's history and the lab audit log.
const acc = require('./accounts');

function mount(app, L) {
  const { ctx, S, M, G, save, audit, whoOf, now, clean, ymd, isObj } = L;
  const on = () => (ctx.feature ? ctx.feature('labApproval') : true);
  const label = (a) => acc.displayName(a);
  const DONE = ['verified', 'sent'];
  const approver = G.role('verifier', 'Only a verifier / pathologist can hold, send back or release a test.');

  L.heldNote = (i) => (on() && i && i.hold ? i.hold.reason || 'on hold' : '');
  // A person on this report: the order's own ticks (the picker, or the Print options panel — lis-printopt.js) when set,
  // else the person's defaults (lis-sign.js: show on reports / print signature by default, duty hours, linked account,
  // saved at approval). The ticks apply whether or not labApproval is on: staff set them when they print.
  L.sigTicks = (o, sid) => {
    const t = o && isObj(o.approvers) && isObj(o.approvers[sid]) ? o.approvers[sid] : null;
    if (t) return { sign: t.print !== false && t.sign !== false, print: t.print !== false, chosen: true };
    const s = M.signatories.find((x) => x.id === sid);
    const d = L.sigDefault && s ? L.sigDefault(o, s) : { print: true, sign: true };
    return { sign: !!(d.print && d.sign), print: !!d.print, why: d.why || '' };
  };

  function itemOf(req, res) {
    const o = L.orderById(req.params.id); if (!o) { res.status(404).json({ error: 'Order not found' }); return null; }
    const i = o.items.find((x) => x.id === req.params.itemId); if (!i) { res.status(404).json({ error: 'Test not found on this order' }); return null; }
    if (o.cancelled || i.status === 'cancelled') { res.status(409).json({ error: 'This test is cancelled' }); return null; }
    return { o, i };
  }
  const reasonOf = (b) => clean((b || {}).reason, 300);
  const answer = (res, o, a) => res.json({ ok: true, order: L.fullView(o, a) });

  app.post('/api/l/orders/:id/items/:itemId/hold', approver, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, a = req.acct, reason = reasonOf(req.body);
    if (reason.length < 3) return res.status(400).json({ error: 'Write why the test is held (for example: “repeat the sample”, “check with the doctor”).' });
    if (i.hold) return res.status(409).json({ error: `${i.name} is already on hold: ${i.hold.reason}` });
    i.hold = { reason, by: label(a), byId: a.id, at: now(), status: i.status };
    L.history(o, a, `${i.code} put on hold: ${reason}`);
    save('orders'); audit(whoOf(a), 'hold', `${o.labNo} ${i.code}`, `${i.status}: ${reason}`);
    answer(res, o, a);
  });
  app.post('/api/l/orders/:id/items/:itemId/release', approver, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, a = req.acct, note = clean((req.body || {}).note, 300);
    if (!i.hold) return res.status(409).json({ error: `${i.name} is not on hold` });
    (i.holds = i.holds || []).push(Object.assign({}, i.hold, { releasedAt: now(), releasedBy: label(a), note }));
    const was = i.hold.reason; delete i.hold;
    L.history(o, a, `${i.code} released from hold${note ? `: ${note}` : ''} (held for: ${was})`);
    save('orders'); audit(whoOf(a), 'release', `${o.labNo} ${i.code}`, `${was}${note ? ` → ${note}` : ''}`);
    answer(res, o, a);
  });
  app.post('/api/l/orders/:id/items/:itemId/sendback', approver, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, a = req.acct, reason = reasonOf(req.body);
    if (DONE.includes(i.status)) return res.status(409).json({ error: `${i.name} is already approved. To correct it, use Amend (with a reason).` });
    if (i.status !== 'resulted') return res.status(409).json({ error: `${i.name} is not waiting for approval (it is ${i.status}).` });
    if (reason.length < 3) return res.status(400).json({ error: 'Write why the test goes back to entry, so the technician knows what to check.' });
    if (i.hold) { (i.holds = i.holds || []).push(Object.assign({}, i.hold, { releasedAt: now(), releasedBy: label(a), note: 'sent back to entry' })); delete i.hold; }
    i.sentBack = { reason, by: label(a), byId: a.id, at: now(), completedBy: i.completedBy || '' };
    i.status = 'running'; delete i.completedAt; delete i.completedBy; delete i.completedById;
    L.history(o, a, `${i.code} sent back to entry: ${reason}`);
    save('orders'); audit(whoOf(a), 'send-back', `${o.labNo} ${i.code}`, reason);
    answer(res, o, a);
  });

  // ------------------------------------------------------------ signatory ticks
  // Saves { signatoryId: { sign, print } } on the order (only who differs from what prints now) and writes the order's
  // history; returns the changes (the caller saves and audits). Also used by the Print options panel (lis-printopt.js).
  L.setSigTicks = (o, t, a) => {
    t = isObj(t) ? t : {};
    const changes = [], next = Object.assign({}, o.approvers || {});
    M.signatories.forEach((s) => {
      const x = t[s.id]; if (!isObj(x)) return;
      const was = L.sigTicks(o, s.id), want = { sign: x.sign !== false, print: x.print !== false };
      if (!want.print) want.sign = false;
      if (want.sign === was.sign && want.print === was.print) return;
      next[s.id] = Object.assign(want, { by: label(a), at: now() });
      changes.push(`${s.name}: sign ${want.sign ? 'yes' : 'no'}, print ${want.print ? 'yes' : 'no'}`);
    });
    if (changes.length) { o.approvers = next; L.history(o, a, `signatures on the report: ${changes.join('; ')}`); }
    return changes;
  };
  // every active person (anyone can be added to a report); applies: a signatory of these tests' departments / tests
  function approversOf(o) {
    const live = o.items.filter((i) => i.status !== 'cancelled'), applies = new Set(L.signatoriesFor ? L.signatoriesFor(live).map((s) => s.id) : []);
    return M.signatories.filter((s) => s.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0)).map((s) => Object.assign({ id: s.id, name: s.name, qualification: s.qualification || '', designation: s.designation || '', regNo: s.regNo || '', depts: s.depts || [], hasSignature: !!s.signature,
      role: s.role || '', roleLabel: (L.SIG_ROLES || {})[s.role] || '', linked: !!s.acctId,
      tests: S.tests.filter((t) => (t.approvers || []).includes(s.id)).map((t) => t.code), applies: applies.has(s.id) }, L.sigTicks(o, s.id)));
  }
  app.get('/api/l/orders/:id/approvers', G.lab, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    const verified = [...new Set(o.items.filter((i) => DONE.includes(i.status)).map((i) => i.verifiedBy).filter(Boolean))];
    res.json({ list: approversOf(o), verifiedBy: verified, ticks: o.approvers || {} });
  });
  app.post('/api/l/orders/:id/approvers', approver, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    if ((req.body || {}).reset) {
      if (!o.approvers || !Object.keys(o.approvers).length) return res.json({ ok: true, unchanged: true, list: approversOf(o) });
      delete o.approvers;
      L.history(o, req.acct, 'signatures on the report: back to the defaults');
      save('orders'); audit(whoOf(req.acct), 'approver-ticks', o.labNo, 'reset to defaults');
      return res.json({ ok: true, list: approversOf(o) });
    }
    const a = req.acct, changes = L.setSigTicks(o, (req.body || {}).ticks, a);
    if (!changes.length) return res.json({ ok: true, unchanged: true, list: approversOf(o) });
    save('orders'); audit(whoOf(a), 'approver-ticks', o.labNo, changes.join('; '));
    res.json({ ok: true, list: approversOf(o) });
  });

  // ------------------------------------------------------------ the approvals list
  app.get('/api/l/approvals', G.lab, (req, res) => {
    const q = req.query, t = L.today();
    const from = ymd(q.from) ? q.from : L.addDays(t, -30), to = ymd(q.to) ? q.to : t;
    const view = ['waiting', 'held', 'sentback', 'approved', 'all'].includes(q.view) ? q.view : 'waiting';
    const words = String(q.q || '').toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 5);
    const counts = { waiting: 0, held: 0, sentback: 0, approved: 0 }, rows = [];
    const kindOf = (i) => (i.hold ? 'held' : i.sentBack && !DONE.includes(i.status) ? 'sentback' : i.status === 'resulted' ? 'waiting' : DONE.includes(i.status) ? 'approved' : '');
    S.orders.forEach((o) => {
      if (o.cancelled || o.date < from || o.date > to) return;
      const hay = words.length ? `${o.labNo} ${o.patient.name} ${o.patient.hn || ''}`.toLowerCase() : '';
      o.items.forEach((i) => {
        if (i.status === 'cancelled') return;
        const tt = L.testById(i.testId) || {}, grp = tt.group || '';
        if (q.dept && i.dept !== q.dept) return;
        if (q.group && grp !== q.group) return;
        if (words.length && !words.every((w) => `${hay} ${i.code} ${i.name}`.toLowerCase().includes(w))) return;
        const k = kindOf(i); if (!k) return;
        counts[k] += 1;
        if (view !== 'all' && view !== k) return;
        rows.push({ orderId: o.id, itemId: i.id, labNo: o.labNo, date: o.date, at: o.at, priority: o.priority, patient: o.patient.name, hn: o.patient.hn || '', ageSex: `${o.patient.age || ''}${o.patient.ageUnit || 'Y'}/${(o.patient.sex || '').slice(0, 1)}`,
          code: i.code, name: i.name, dept: i.dept, group: grp, status: i.status, kind: k, flag: i.anyFlag || '', critical: (i.critical || []).length > 0, criticalNote: !!i.criticalNote,
          completedBy: i.completedBy || '', completedAt: i.completedAt || '', verifiedBy: i.verifiedBy || '', verifiedAt: i.verifiedAt || '', hold: i.hold || null, sentBack: i.sentBack || null,
          summary: Object.keys(i.results || {}).slice(0, 4).map((c) => `${c} ${i.results[c].v}${i.results[c].flag ? ` ${i.results[c].flag}` : ''}`).join(', ') });
      });
    });
    rows.sort((x, y) => (({ stat: 0, urgent: 1 })[x.priority] ?? 2) - (({ stat: 0, urgent: 1 })[y.priority] ?? 2) || String(x.at).localeCompare(String(y.at)));
    res.json({ from, to, view, counts, rows: rows.slice(0, 1000), more: rows.length > 1000, depts: M.departments, groups: [...new Set((M.groups || []).concat(S.tests.map((x) => x.group).filter(Boolean)))].sort(),
      can: { approve: L.canDo(req.acct, 'approve'), enter: L.canDo(req.acct, 'enter') }, selfVerify: !!M.settings.allowSelfVerify });
  });
}

module.exports = { mount };
