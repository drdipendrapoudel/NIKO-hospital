// Lab portal — Quick Report (feature "labQuick"): the whole bill in one grid, as MediMaster's Quick Report / pen page
// did, but through our own result-entry and verify code (L.enterResult, L.verifyOrder in lis-results.js), so the
// same checks, critical-value rule, audit log and order history apply. The only difference from the order page:
// typing results here marks the sample collected and received (recorded in the order history), because the lab
// writes the result after the test is done and the tube is already in the lab.
function mount(app, L) {
  const { S, G, save, audit, whoOf, today, clean, text, isObj } = L;
  const DONE = ['verified', 'sent'];
  const enter = G.any(['technician', 'verifier'], 'Results are entered by lab technicians (or a verifier).');

  // ------------------------------------------------------------- find
  // q: lab no. (full, or just its number: "12" → L-…-000012), sample ID, bill no., patient name, phone or HN.
  // Today's orders first, then the ones still waiting for results; finished (verified) orders last.
  function pending(o) { return o.items.some((i) => !['cancelled', 'verified', 'sent'].includes(i.status)); }
  function row(o) {
    const live = o.items.filter((i) => i.status !== 'cancelled');
    return { id: o.id, labNo: o.labNo, date: o.date, at: o.at, billNo: (o.money && o.money.billNo) || '', status: L.orderStatus(o), priority: o.priority,
      patient: { name: o.patient.name, hn: o.patient.hn, age: o.patient.age, ageUnit: o.patient.ageUnit, sex: o.patient.sex, phone: o.patient.phone },
      tests: live.map((i) => i.short || i.code), done: live.filter((i) => DONE.includes(i.status)).length, total: live.length, today: o.date === today() };
  }
  app.get('/api/l/quick/find', enter, (req, res) => {
    const raw = String(req.query.q || '').trim().slice(0, 60), q = raw.toLowerCase(), digits = /^\d{1,6}$/.test(raw) ? raw.padStart(6, '0') : '';
    const t = today();
    let list = S.orders.filter((o) => !o.cancelled && o.items.some((i) => i.status !== 'cancelled'));
    if (!q) list = list.filter((o) => pending(o) && (o.date === t || o.date >= L.addDays(t, -7)));
    else {
      list = list.filter((o) => {
        if (digits && o.labNo.endsWith(`-${digits}`)) return true;
        const hay = `${o.labNo} ${(o.money && o.money.billNo) || ''} ${o.patient.name} ${o.patient.hn} ${o.patient.phone || ''} ${o.samples.map((s) => s.id).join(' ')}`.toLowerCase();
        return q.split(/\s+/).every((w) => hay.includes(w));
      });
    }
    list = list.slice(-2000).sort((x, y) => ((y.date === t) - (x.date === t)) || (pending(y) - pending(x)) || String(y.at).localeCompare(String(x.at)));
    res.json({ today: t, list: list.slice(0, 20).map(row) });
  });

  // ------------------------------------------------------------- save
  // Body: { items: { [itemId]: { values: { CODE: '…' }, remark, narrative } }, verify, comment }.
  // A table test is completed (ready to approve) when every shown number / choice parameter has a value; otherwise it
  // is saved as partial. With verify, every completed test of the order is then verified (approved).
  function filled(v) { return v != null && String(v).trim() !== ''; }
  // The rows of a test that must have a value before it counts as complete: the shown number / choice parameters,
  // except the ones whose Print tick is off on this order (item.hide, lis-pad.js row controls) — a row left off the
  // report is not needed (the owner: "if a parameter is not filled and we uncheck print, the rest is printed").
  const offRows = (i) => (L.rowCtlOn && L.rowCtlOn() && Array.isArray(i.hide) ? i.hide : []);
  L.offRows = offRows;
  L.needParams = (i, t) => (t.params || []).filter((p) => !p.hidden && (p.type === 'num' || p.type === 'choice') && !offRows(i).includes(p.code));
  // a table test whose every shown row is unticked: it is simply left off the report (never "not entered" / pending)
  L.allRowsOff = (i) => {
    if (i.layout !== 'table') return false;
    const t = L.testById(i.testId) || { params: [] }, shown = (t.params || []).filter((p) => !p.hidden).map((p) => p.code);
    return shown.length > 0 && shown.every((c) => offRows(i).includes(c));
  };
  // a table test with results whose every needed row has a value (null when the test has no needed row)
  L.rowsComplete = (i) => {
    const t = L.testById(i.testId) || { params: [] }, need = L.needParams(i, t);
    if (!need.length) return null;
    return need.every((p) => filled(i.results && i.results[p.code] ? i.results[p.code].v : ''));
  };
  app.post('/api/l/quick/:id/save', enter, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'This order was not found. Open it again.' });
    const b = req.body || {}, a = req.acct, items = isObj(b.items) ? b.items : {};
    if (o.cancelled) return res.status(409).json({ error: 'This order is cancelled.' });
    if (b.verify && !L.canDo(a, 'approve')) return res.status(403).json({ error: 'Only a verifier (pathologist) can approve. Press Ctrl+Enter to save without approving.' });
    const out = { unchanged: [], saved: [], completed: [], partial: [], received: [], errors: [], verified: [], verifyErrors: [], warnings: [], critical: [] };
    Object.keys(items).slice(0, 80).forEach((id) => {
      const i = o.items.find((x) => x.id === id), x = items[id];
      if (!i || !isObj(x)) return;
      if (i.status === 'cancelled') return out.errors.push(`${i.name}: this test is cancelled.`);
      if (DONE.includes(i.status)) return out.errors.push(`${i.name}: already approved, so it was not changed. To correct it, open the order and use Amend.`);
      const t = L.testById(i.testId) || { params: [] }, values = {};
      if (isObj(x.values)) (t.params || []).forEach((p) => { if (p.type !== 'formula' && x.values[p.code] !== undefined) values[p.code] = text(x.values[p.code], 4000); });
      const val = (p) => (values[p.code] !== undefined ? values[p.code] : i.results && i.results[p.code] ? i.results[p.code].v : '');
      const narrative = i.layout === 'narrative' && isObj(x.narrative) ? x.narrative : null;
      const any = (t.params || []).some((p) => filled(val(p))) || (narrative && ['gross', 'micro', 'impression'].some((k) => filled(narrative[k])));
      if (!any && !Object.keys(i.results || {}).length && !(i.narrative && i.narrative.impression)) return; // nothing typed: leave the test (and its sample) alone
      if (i.layout === 'culture') return out.errors.push(`${i.name}: culture reports are entered on the order page.`);
      const s = o.samples.find((y) => y.id === i.sampleId);
      if (!s) return out.errors.push(`${i.name}: no sample on this order.`);
      if (s.status === 'rejected') return out.errors.push(`${i.name}: sample ${s.id} was rejected, so wait for the new sample.`);
      if (s.status === 'ordered' || s.status === 'collected') {
        const was = s.status, r = L.receive(o, s, a);
        if (r.error) return out.errors.push(`${i.name}: ${r.error}`);
        L.history(o, a, `Quick Report: sample ${s.id} marked ${was === 'ordered' ? 'collected and ' : ''}received when the results were typed`);
        out.received.push(s.id);
      }
      const need = L.needParams(i, t);
      const complete = i.layout === 'narrative' ? !!(narrative ? filled(narrative.impression) : i.narrative && i.narrative.impression) : need.length ? need.every((p) => filled(val(p))) : !!any;
      // nothing changed since the last save: leave the test as it is (no new history line)
      const same = (t.params || []).every((p) => p.type === 'formula' || values[p.code] === undefined || values[p.code] === (i.results && i.results[p.code] ? i.results[p.code].v : ''))
        && (!narrative || ['gross', 'micro', 'impression'].every((k) => text(narrative[k] || '', 6000) === ((i.narrative || {})[k] || ''))) && x.remark === undefined;
      if (same && i.status === (complete ? 'resulted' : 'running')) { out.unchanged.push(i.code); return; }
      const body = { values, complete, via: 'Quick Report' };
      if (x.remark !== undefined) body.remark = x.remark;
      if (narrative) body.narrative = narrative;
      const r = L.enterResult(o, i, body, a);
      if (r.error) return out.errors.push(`${i.name}: ${r.error}`);
      out.saved.push(i.code);
      (complete ? out.completed : out.partial).push(i.code);
    });
    o.items.forEach((i) => { if ((i.critical || []).length && !i.criticalNote && !DONE.includes(i.status) && i.status !== 'cancelled') out.critical.push({ itemId: i.id, code: i.code, name: i.name, values: i.critical.map((c) => `${c.name} ${c.value}`).join(', ') }); });
    if (out.saved.length || out.received.length) save('orders');
    if (b.verify) {
      const ids = o.items.filter((i) => i.status === 'resulted').map((i) => i.id);
      if (!ids.length) out.verifyErrors.push(out.partial.length ? 'Nothing approved: fill every result of a test first (the partly filled tests were saved).' : 'Nothing to approve yet.');
      else {
        const v = L.verifyOrder(o, { itemIds: ids, comment: b.comment !== undefined ? clean(b.comment, 600) : undefined, via: 'Quick Report', req }, a);
        if (v.error) out.verifyErrors.push(...(v.body.errors && v.body.errors.length ? v.body.errors : [v.error]));
        else { out.verified = v.done.map((i) => i.code); out.verifyErrors.push(...v.errors); out.warnings.push(...v.warnings); }
      }
    }
    if (out.saved.length || out.verified.length) audit(whoOf(a), 'quick-report', o.labNo, `saved ${out.saved.join(',') || '-'}; verified ${out.verified.join(',') || '-'}${out.received.length ? `; received ${out.received.join(',')}` : ''}`);
    const view = L.fullView(o, a);
    res.json(Object.assign({ ok: true, order: view, printable: o.items.some((i) => DONE.includes(i.status)) }, out));
  });
}

module.exports = { mount };
