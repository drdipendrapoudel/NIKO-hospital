// Lab portal — lab personnel signatures, as MediMaster's Master → Signature List and each report's
// ReportApproverDetails (IncludeInReport / IncludeSign / duty hours). The people are the signatories of
// Signature / Approver Setup (M.signatories, saved through PUT /api/l/masters/signatories in lis.js) with, per person:
//   role         performed | verified | approved — the caption printed above the name ("Approved by")
//   onReport     "Show on reports by default"
//   signDefault  "Print signature image by default"
//   dutyFrom/To  optional duty hours (Nepal time): with "show by default", the person is put on a report only when on
//                duty at the time it is approved
//   acctId       the person's NIKO staff account: whoever actually entered or approved a test of the report is put on
//                it (with their signature default), on duty or not
//   active       off = never on a report
// Who is on a report: when an order is approved (L.verifyOrder → L.sigSnapshot), the defaults above are worked out
// and saved on the order (o.sigAuto); the order page / Quick Report picker (lis-approve.js, feature labApproval)
// changes them for that report (o.approvers). Per-test approvers (Test Approver Setup) still decide whose
// "show by default" applies to a test: L.signatoriesFor in lis-report.js. An order approved before this existed
// (no o.sigAuto) is worked out live from the time it was approved.
//   GET  /api/l/signatories/staff       (lab admin) NIKO staff accounts that can be linked to a person
//   POST /api/l/signatories/import-mm   (lab admin) people from the approvers of the copied MediMaster reports
const acc = require('./accounts');

const ROLE_LABEL = { performed: 'Performed by', verified: 'Verified by', approved: 'Approved by' };
// default role from the designation: technologist / pathologist → approved, technician → verified, assistant → performed
function roleFor(designation) {
  const d = String(designation || '').toLowerCase();
  if (/assistant|helper|phlebotom|aide/.test(d)) return 'performed';
  if (/technician|tech\.?\s*officer/.test(d)) return 'verified';
  return 'approved';
}
const nameKey = (n) => String(n || '').toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();

function mount(app, L) {
  const { S, M, G, save, audit, whoOf, now, clean, isObj } = L;
  L.SIG_ROLES = ROLE_LABEL; L.sigRoleFor = roleFor;
  const active = (s) => s && s.active !== false;
  const hm = (t) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(t || '') ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
  // on duty at this time (Nepal time); no hours set = always
  function onDuty(s, iso) {
    const f = hm(s.dutyFrom), t = hm(s.dutyTo);
    if (f == null || t == null || f === t) return true;
    const np = new Date((Date.parse(iso) || Date.now()) + 345 * 60e3), m = np.getUTCHours() * 60 + np.getUTCMinutes();
    return f < t ? m >= f && m < t : m >= f || m < t;
  }
  L.sigOnDuty = onDuty;
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const approvedAt = (o) => live(o).map((i) => i.verifiedAt || '').filter(Boolean).sort().pop() || '';
  // the defaults of every active person for this report
  function compute(o) {
    const items = live(o), applies = new Set((L.signatoriesFor ? L.signatoriesFor(items) : []).map((s) => s.id)), at = approvedAt(o) || now();
    const worked = new Set(); items.forEach((i) => { if (i.completedById) worked.add(i.completedById); if (i.verifiedById) worked.add(i.verifiedById); });
    const out = {};
    M.signatories.forEach((s) => {
      if (!active(s)) return;
      if (s.acctId && worked.has(s.acctId)) { out[s.id] = { print: true, sign: s.signDefault !== false, why: 'entered or approved this report' }; return; }
      if (!applies.has(s.id)) { out[s.id] = { print: false, sign: false, why: 'not a signatory of these tests' }; return; }
      if (s.onReport === false) { out[s.id] = { print: false, sign: false, why: 'not shown by default' }; return; }
      if (!onDuty(s, at)) { out[s.id] = { print: false, sign: false, why: `off duty when approved (duty ${s.dutyFrom}–${s.dutyTo})` }; return; }
      out[s.id] = { print: true, sign: s.signDefault !== false, why: 'shown by default' };
    });
    return out;
  }
  // On each approval: the defaults are saved on the order. Someone already on it stays on (a later approval of
  // another test by someone else adds that person).
  L.sigSnapshot = (o) => {
    const next = compute(o), old = isObj(o.sigAuto) && isObj(o.sigAuto.ticks) ? o.sigAuto.ticks : {};
    Object.keys(old).forEach((id) => { if (next[id] && old[id].print && !next[id].print) next[id] = old[id]; });
    o.sigAuto = { at: now(), ticks: next };
  };
  // the default of one person on this report (before the order's own picker ticks)
  L.sigDefault = (o, s) => {
    if (!active(s)) return { print: false, sign: false, why: 'not active' };
    const snap = o && isObj(o.sigAuto) && isObj(o.sigAuto.ticks) ? o.sigAuto.ticks : null;
    if (snap) { const t = snap[s.id]; return t ? { print: !!t.print, sign: !!t.sign, why: t.why || '' } : { print: false, sign: false, why: 'added after this report was approved' }; }
    return compute(o)[s.id] || { print: false, sign: false, why: '' };
  };

  app.get('/api/l/signatories/staff', G.admin, (req, res) => {
    res.json({ list: acc.all().filter((a) => a.status !== 'disabled' && a.status !== 'rejected' && L.labStaff(a)).map((a) => ({ id: a.id, name: acc.displayName(a), email: a.email || '' }))
      .sort((x, y) => x.name.localeCompare(y.name)) });
  });

  // MediMaster's approvers on the copied reports (lisMM.json, report.approvers [{ name, designation, reg, role }]):
  // one person per name, in the order they first appear; anyone already in the list (same name) is left as it is.
  app.post('/api/l/signatories/import-mm', G.admin, (req, res) => {
    const reports = L.mmAllReports ? L.mmAllReports() : [];
    const seen = new Map();
    reports.forEach((r) => (Array.isArray(r.approvers) ? r.approvers : []).forEach((a, k) => {
      const key = nameKey(a && a.name); if (!key) return;
      const cur = seen.get(key);
      if (!cur) seen.set(key, { name: clean(a.name, 80), designation: clean(a.designation, 80), reg: clean(a.reg, 40), pos: k, n: 1 });
      else { cur.n += 1; if (!cur.designation && a.designation) cur.designation = clean(a.designation, 80); if (!cur.reg && a.reg) cur.reg = clean(a.reg, 40); }
    }));
    if (!seen.size) return res.status(404).json({ error: reports.length ? 'The copied MediMaster reports name no approvers.' : 'No MediMaster reports are copied yet (Lab → MediMaster reports).' });
    const have = new Set(M.signatories.map((s) => nameKey(s.name)));
    let order = M.signatories.reduce((m, s) => Math.max(m, Number(s.order) || 0), 0);
    const added = [], skipped = [];
    [...seen.values()].sort((a, b) => a.pos - b.pos).forEach((p) => {
      if (have.has(nameKey(p.name))) { skipped.push(p.name); return; }
      if (M.signatories.length >= 60) { skipped.push(p.name); return; }
      order += 1;
      M.signatories.push({ id: L.rid('SG'), name: p.name, qualification: '', regNo: p.reg, designation: p.designation, email: '', note: `From MediMaster (on ${p.n} report${p.n === 1 ? '' : 's'})`,
        depts: [], signature: null, order, active: true, onReport: true, signDefault: true, role: roleFor(p.designation), acctId: '', dutyFrom: '', dutyTo: '', source: 'medimaster' });
      added.push(p.name);
    });
    if (added.length) { save('masters'); audit(whoOf(req.acct), 'signatories-import-mm', '', `+${added.length}: ${added.join(', ')}`); }
    res.json({ ok: true, added, skipped, list: M.signatories.map((s) => Object.assign({}, s, { signature: s.signature ? { has: true, at: s.signature.at } : null })) });
  });
}

module.exports = { mount, roleFor, nameKey };
