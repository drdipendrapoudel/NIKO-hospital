// OT / procedure schedule (Phase 7, feature "ot"). Store `otList` (new): one entry per planned operation:
//   { id, date (AD), start, end ('HH:MM'), theatre, hpatientId, patient {hn, name, age, sex}, admissionId, ipNo,
//     procedure, side, anaesthesia, surgeonId, surgeon, anaesthetist, assistant, nurse, status, checklist
//     { signIn | timeOut | signOut: { items: { key: true }, by, at } }, postOp: [{ note, by, at }], cancel, history[] }
// Who: ward staff (doctors, nurses, Director / owner) read and write everything. Counter and management see the day list
// without clinical text (no procedure, checklist or notes) so the desk can plan rooms and bills.
// Rules: end after start; no two cases in one theatre, and no surgeon in two cases, at overlapping times; status
// planned → in (needs the Sign in part of the WHO checklist) → done (needs Time out and Sign out); planned / in →
// cancelled (with a reason); a done or cancelled case is not edited (post-op notes are added, never changed).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');

const AUDIT = path.join(store.DATA_DIR, 'ot-audit.log');
const CHECK = {
  signIn: { name: 'Sign in (before anaesthesia)', items: [['identity', 'Patient has confirmed identity, site, procedure and consent'], ['site', 'Site marked (or not applicable)'], ['anaesthesia', 'Anaesthesia machine and medicine check complete'], ['oximeter', 'Pulse oximeter on the patient and working'], ['allergy', 'Known allergy checked'], ['airway', 'Difficult airway / aspiration risk assessed'], ['blood', 'Risk of more than 500 ml blood loss (7 ml/kg in children) assessed']] },
  timeOut: { name: 'Time out (before skin incision)', items: [['team', 'All team members introduced by name and role'], ['confirm', 'Patient, site and procedure confirmed'], ['antibiotic', 'Antibiotic prophylaxis given within the last 60 minutes (or not applicable)'], ['events', 'Anticipated critical events reviewed (surgeon, anaesthesia, nursing)'], ['sterility', 'Sterility confirmed, equipment issues addressed'], ['imaging', 'Essential imaging displayed (or not applicable)']] },
  signOut: { name: 'Sign out (before the patient leaves the theatre)', items: [['recorded', 'Name of the procedure recorded'], ['counts', 'Instrument, sponge and needle counts correct'], ['specimen', 'Specimen labelled (including patient name)'], ['equipment', 'Equipment problems to be addressed'], ['recovery', 'Key concerns for recovery and management reviewed']] },
};
const STATUS = ['planned', 'in', 'done', 'cancelled'];
const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
// Clinical text keeps < and > ("< 5 mm"); every page and PDF escapes it when shown.
const text = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const hm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const mins = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }
const complete = (c, part) => !!(c && c[part] && CHECK[part].items.every(([k]) => c[part].items && c[part].items[k]));

function mount(app, ctx) {
  const list = store.read('otList', []);
  const save = () => store.write('otList', list);
  const ward = (a) => acc.seesAll(a) || acc.activeStaff(a, 'nursing') || acc.activeStaff(a, 'doctor');
  const desk = (a) => acc.activeStaff(a, 'counter') || acc.activeStaff(a, 'management');
  function need(test, msg) { return (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg }))); }; }
  const W = need(ward, 'Only doctors, nurses and the Director can do this in the OT schedule.');
  const R = need((a) => ward(a) || desk(a), 'Only hospital staff on the ward or desk can see the OT schedule.');
  const who = (a) => acc.displayName(a);
  const doctorName = (id) => { const d = ctx.doctors().find((x) => x.id === id); return d ? d.name.en : ''; };
  function view(o, a) {
    if (ward(a)) return o;
    // desk / management: the plan only, no clinical text
    return { id: o.id, date: o.date, start: o.start, end: o.end, theatre: o.theatre, patient: o.patient, ipNo: o.ipNo || '', surgeon: o.surgeon, status: o.status, cancelled: !!o.cancel };
  }
  function clash(o) {
    const s = mins(o.start), e = mins(o.end);
    return list.find((x) => x.id !== o.id && x.date === o.date && x.status !== 'cancelled' && mins(x.start) < e && mins(x.end) > s && (x.theatre === o.theatre || (o.surgeonId && x.surgeonId === o.surgeonId)));
  }
  function read(b, cur) {
    const o = Object.assign({}, cur || {});
    if (b.date !== undefined) { if (!ymd(b.date)) return { error: 'Choose the date' }; o.date = b.date; }
    if (b.start !== undefined) { if (!hm(b.start)) return { error: 'Check the start time (HH:MM)' }; o.start = b.start; }
    if (b.end !== undefined) { if (!hm(b.end)) return { error: 'Check the end time (HH:MM)' }; o.end = b.end; }
    if (!o.date || !o.start || !o.end) return { error: 'Give the date, start and end' };
    if (mins(o.end) <= mins(o.start)) return { error: 'The end is before the start' };
    if (b.theatre !== undefined) o.theatre = text(b.theatre, 40) || 'OT 1';
    if (!o.theatre) o.theatre = 'OT 1';
    if (b.hpatientId !== undefined) {
      const p = ctx.counter && ctx.counter.patient ? ctx.counter.patient(String(b.hpatientId)) : null;
      if (!p) return { error: 'Choose the patient from the register' };
      o.hpatientId = p.id; o.patient = { hn: p.hn, name: p.name, age: p.age ? `${p.age} ${p.ageUnit || 'Y'}` : '', sex: p.sex || '' };
      const ad = ctx.ipd && ctx.ipd.openFor ? ctx.ipd.openFor(p.id) : null;
      o.admissionId = ad ? ad.id : ''; o.ipNo = ad ? ad.ipNo : '';
    }
    if (!o.hpatientId) return { error: 'Choose the patient from the register' };
    ['procedure', 'side', 'anaesthesia', 'anaesthetist', 'assistant', 'nurse'].forEach((f) => { if (b[f] !== undefined) o[f] = text(b[f], f === 'procedure' ? 200 : 80); });
    if (!o.procedure) return { error: 'Write the procedure' };
    if (b.surgeonId !== undefined) { if (!ctx.doctors().some((d) => d.id === b.surgeonId)) return { error: 'Choose the surgeon' }; o.surgeonId = b.surgeonId; o.surgeon = doctorName(b.surgeonId); }
    if (!o.surgeonId) return { error: 'Choose the surgeon' };
    return { o };
  }
  app.get('/api/ot/meta', R, (req, res) => res.json({ checklist: CHECK, statuses: STATUS, today: ctx.today(), clinical: ward(req.acct), doctors: ctx.doctors().map((d) => ({ id: d.id, name: d.name.en, dept: d.dept || '' })) }));
  app.get('/api/ot', R, (req, res) => {
    const d = ymd(req.query.date) ? req.query.date : ctx.today();
    const to = ymd(req.query.to) && req.query.to >= d ? req.query.to : d;
    res.json({ date: d, to, list: list.filter((o) => o.date >= d && o.date <= to).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start)).map((o) => view(o, req.acct)) });
  });
  app.get('/api/ot/:id', R, (req, res) => {
    const o = list.find((x) => x.id === req.params.id);
    if (!o) return res.status(404).json({ error: 'Not found' });
    res.json({ case: view(o, req.acct) });
  });
  app.post('/api/ot', W, (req, res) => {
    const r = read(req.body || {}, null);
    if (r.error) return res.status(400).json({ error: r.error });
    const o = Object.assign(r.o, { id: rid('OT'), status: 'planned', checklist: {}, postOp: [], at: now(), by: who(req.acct), history: [{ at: now(), by: who(req.acct), action: 'planned' }] });
    const c = clash(o); if (c) return res.status(409).json({ error: `Overlaps ${c.theatre} ${c.start}–${c.end} (${c.patient.name}, ${c.surgeon})` });
    list.push(o); save(); audit(who(req.acct), 'ot-plan', `${o.id} ${o.date} ${o.theatre}`);
    res.json({ ok: true, case: o });
  });
  app.post('/api/ot/:id', W, (req, res) => {
    const o = list.find((x) => x.id === req.params.id);
    if (!o) return res.status(404).json({ error: 'Not found' });
    if (o.status === 'done' || o.status === 'cancelled') return res.status(409).json({ error: `This case is ${o.status}; it is not changed (add a post-op note instead).` });
    const r = read(req.body || {}, o);
    if (r.error) return res.status(400).json({ error: r.error });
    const c = clash(r.o); if (c) return res.status(409).json({ error: `Overlaps ${c.theatre} ${c.start}–${c.end} (${c.patient.name}, ${c.surgeon})` });
    Object.assign(o, r.o); o.history.push({ at: now(), by: who(req.acct), action: 'edited' }); save(); audit(who(req.acct), 'ot-edit', o.id);
    res.json({ ok: true, case: o });
  });
  app.post('/api/ot/:id/checklist', W, (req, res) => {
    const o = list.find((x) => x.id === req.params.id), b = req.body || {};
    if (!o) return res.status(404).json({ error: 'Not found' });
    if (!CHECK[b.part]) return res.status(400).json({ error: 'Choose the checklist part' });
    if (o.status === 'cancelled' || o.status === 'done') return res.status(409).json({ error: `This case is ${o.status}` });
    if (b.part === 'timeOut' && !complete(o.checklist, 'signIn')) return res.status(409).json({ error: 'Complete Sign in first' });
    if (b.part === 'signOut' && !complete(o.checklist, 'timeOut')) return res.status(409).json({ error: 'Complete Time out first' });
    const items = {};
    CHECK[b.part].items.forEach(([k]) => { if (b.items && b.items[k] === true) items[k] = true; });
    o.checklist[b.part] = { items, by: who(req.acct), at: now(), note: text(b.note, 300) };
    o.history.push({ at: now(), by: who(req.acct), action: `${b.part} ${Object.keys(items).length}/${CHECK[b.part].items.length}` });
    save(); audit(who(req.acct), 'ot-check', `${o.id} ${b.part}`);
    res.json({ ok: true, case: o, complete: complete(o.checklist, b.part) });
  });
  app.post('/api/ot/:id/status', W, (req, res) => {
    const o = list.find((x) => x.id === req.params.id), b = req.body || {};
    if (!o) return res.status(404).json({ error: 'Not found' });
    const to = b.status, from = o.status;
    const ok = { planned: ['in', 'cancelled'], in: ['done', 'cancelled'] }[from] || [];
    if (!ok.includes(to)) return res.status(409).json({ error: `A case that is ${from} cannot become ${to}` });
    if (to === 'in' && !complete(o.checklist, 'signIn')) return res.status(409).json({ error: 'Complete the Sign in checklist before starting' });
    if (to === 'done' && !(complete(o.checklist, 'timeOut') && complete(o.checklist, 'signOut'))) return res.status(409).json({ error: 'Complete Time out and Sign out before marking done' });
    if (to === 'cancelled') { const reason = text(b.reason, 300); if (!reason) return res.status(400).json({ error: 'Write why it is cancelled' }); o.cancel = { at: now(), by: who(req.acct), reason }; }
    o.status = to; if (to === 'in') o.startedAt = now(); if (to === 'done') o.doneAt = now();
    o.history.push({ at: now(), by: who(req.acct), action: to }); save(); audit(who(req.acct), `ot-${to}`, o.id);
    res.json({ ok: true, case: o });
  });
  app.post('/api/ot/:id/postop', W, (req, res) => {
    const o = list.find((x) => x.id === req.params.id), note = text((req.body || {}).note, 4000);
    if (!o) return res.status(404).json({ error: 'Not found' });
    if (o.status !== 'in' && o.status !== 'done') return res.status(409).json({ error: 'Post-op notes are for a case that has started' });
    if (!note) return res.status(400).json({ error: 'Write the note' });
    o.postOp.push({ note, by: who(req.acct), at: now() }); save(); audit(who(req.acct), 'ot-postop', o.id);
    res.json({ ok: true, case: o });
  });
  return { CHECK, complete };
}

module.exports = { mount, CHECK, complete };
