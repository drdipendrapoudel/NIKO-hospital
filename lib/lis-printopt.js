// Lab portal — "Print options" (feature labPrintOpts): the small panel every staff Print / View button of the lab portal
// opens first (public/assets/lab13.js). The owner's rule: while printing, staff tick which of the lab personnel show on
// the report (name, and signature picture) and switch each test's remarks on or off. The choices are saved on the order,
// so a later print, the sent links and the patient's and doctors' copies use them too (those never ask):
//   names     the same per-report ticks as "Signatures on this report" (o.approvers, L.setSigTicks in lis-approve.js;
//             defaults from lis-sign.js). Here they apply whatever the labApproval switch says.
//   remarks   per test: the "No comments on report" switch of the row controls (item.noInterp, lis-pad.js): the test's
//             interpretation, its note, row notes and culture comment. Here they apply whatever labRowCtl says.
//   comment   the order's pathologist's comment (o.noComment).
// Who may: every lab staff member who may print (lab permission "print"; the Director / owner always). Printing is
// what these choices are for, so they are not kept for verifiers here — results are not touched. Every change goes into
// the order's history and the lab audit log (approver-ticks / report-rows / report-comment, "via print options").
//   GET  /api/l/print-options?ids=a,b  or  ?date=YYYY-MM-DD[&unsent=1]   (the orders a print would print)
//   POST /api/l/print-options   { ids, ticks: { signatoryId: { print, sign } }, remarks: { "orderId:itemId": bool },
//                                 allRemarks: bool, comment: { orderId: bool } }   true = printed
const acc = require('./accounts');

function mount(app, L) {
  const { S, M, save, audit, whoOf, isObj } = L;
  const may = L.guard((a) => L.labStaff(a) && L.canDo(a, 'print'), 'Your lab role may not print reports.');
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const isDone = (i) => ['verified', 'sent'].includes(i.status);
  const isOut = (i) => isDone(i) && !(L.heldNote && L.heldNote(i));
  const MAX = 200, SHOW = 60;

  // the orders of a print request, as /api/l/print and /api/l/orders/:id/pdf pick them
  function ordersOf(q) {
    const ids = [...new Set((Array.isArray(q.ids) ? q.ids : String(q.ids || '').split(',')).map(String).filter(Boolean))].slice(0, MAX);
    const day = L.ymd(q.date) ? q.date : '';
    const list = ids.length ? ids.map((id) => L.orderById(id)).filter(Boolean) : day ? S.orders.filter((o) => o.date === day) : [];
    return list.filter((o) => !o.cancelled && live(o).some(isDone) && (!q.unsent || !(o.report.dispatch || []).length)).slice(0, MAX);
  }
  // what a test has that the remarks tick leaves off
  function remarksOf(i) {
    const t = L.testById(i.testId) || {}, out = [];
    if (String(t.interp || '').trim() && !t.interpOff) out.push('interpretation');
    if (i.remark) out.push('note');
    if (Object.values(i.results || {}).some((r) => r && r.note)) out.push('row notes');
    if (i.culture && i.culture.comment) out.push('comment');
    return out;
  }
  const people = () => M.signatories.filter((s) => s.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));

  app.get('/api/l/print-options', may, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const list = ordersOf(req.query);
    if (!list.length) return res.status(404).json({ error: 'No approved reports to print.' });
    const ppl = people();
    res.json({
      ids: list.map((o) => o.id),
      people: ppl.map((s) => ({ id: s.id, name: s.name, designation: s.designation || '', roleLabel: (L.SIG_ROLES || {})[s.role] || '', hasSignature: !!s.signature })),
      orders: list.slice(0, SHOW).map((o) => ({
        id: o.id, labNo: o.labNo, patient: o.patient.name, comment: !!o.verifierComment, noComment: !!o.noComment,
        ticks: Object.fromEntries(ppl.map((s) => { const t = L.sigTicks(o, s.id); return [s.id, { print: !!t.print, sign: !!t.sign, chosen: !!t.chosen }]; })),
        items: live(o).filter(isOut).map((i) => ({ id: i.id, code: i.code, name: i.name, remarks: remarksOf(i), noInterp: !!i.noInterp })),
      })),
      more: Math.max(0, list.length - SHOW),
    });
  });

  app.post('/api/l/print-options', may, (req, res) => {
    const b = req.body || {}, a = req.acct, list = ordersOf({ ids: b.ids });
    if (!list.length) return res.status(404).json({ error: 'No approved reports to print.' });
    const remarks = isObj(b.remarks) ? b.remarks : {}, comment = isObj(b.comment) ? b.comment : {};
    const all = typeof b.allRemarks === 'boolean' ? b.allRemarks : null;
    let changed = 0;
    list.forEach((o) => {
      const sig = L.setSigTicks(o, b.ticks, a);
      if (sig.length) { changed += 1; audit(whoOf(a), 'approver-ticks', o.labNo, `${sig.join('; ')} (via print options)`); }
      const what = [];
      live(o).filter(isOut).forEach((i) => {
        const k = `${o.id}:${i.id}`, want = typeof remarks[k] === 'boolean' ? remarks[k] : all;
        if (want === null || want === !i.noInterp) return;
        const was = !i.noInterp;
        if (want) delete i.noInterp; else i.noInterp = true;
        what.push(`${i.code} remarks ${want ? 'printed' : 'left off'}`);
        audit(whoOf(a), 'report-rows', `${o.labNo} ${i.code}`, `noInterp ${was ? 'off' : 'on'} → ${want ? 'off' : 'on'} (via print options)`);
      });
      if (typeof comment[o.id] === 'boolean' && o.verifierComment && comment[o.id] === !!o.noComment) {
        if (comment[o.id]) delete o.noComment; else o.noComment = true;
        what.push(`pathologist’s comment ${comment[o.id] ? 'printed' : 'left off'}`);
        audit(whoOf(a), 'report-comment', o.labNo, `${comment[o.id] ? 'printed' : 'left off'} (via print options)`);
      }
      if (what.length) { changed += 1; L.history(o, a, `print: ${what.join(', ')}`); }
    });
    if (changed) save('orders');
    res.json({ ok: true, changed, by: acc.displayName(a) });
  });
}

module.exports = { mount };
