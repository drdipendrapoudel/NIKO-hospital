// The patient's whole record: one timeline for a hospital patient (NH-…) on the staff side — desk visits, bills, lab
// reports, USG / Echo reports, Emergency visits, admissions and discharge summaries — each item following the rules
// of the module it comes from (e.g. the counter sees that a USG report exists and prints final ones, never notes).
// The patient's side ("My hospital record"): hospital number card, visits, bills, reports, discharge summaries and
// the next follow-up date, for every register entry linked to their website account. Linking an account: desk staff
// type the patient's account email (only an existing patient account; its name is shown to confirm; audited);
// unlinking is for the Director, owner or management.
// Lab reports: only those reliably linked — on the website account that the register entry is linked to (the same
// rule that puts them in the patient's own dashboard). Reports matched by name alone are not guessed here.
const acc = require('./accounts');
const counterLib = require('./counter');
const ipdLib = require('./ipd');
const imagingLib = require('./imaging');

function mount(app, ctx) {
  const B = () => ctx.billing;
  const staffAny = (a) => acc.seesAll(a) || acc.activeStaff(a);
  const deskStaff = (a) => counterLib.deskStaff(a);
  const cashier = (a) => acc.seesAll(a) || acc.activeStaff(a, 'counter') || acc.activeStaff(a, 'management');
  const labStaff = (a) => acc.seesAll(a) || acc.activeStaff(a, 'lab');
  const pharmacy = (a) => acc.activeStaff(a, 'pharmacy');
  const manager = (a) => acc.seesAll(a) || acc.activeStaff(a, 'management');
  function guard(test, msg) { return (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg }))); }; }
  const staff = guard(staffAny, 'Staff only');
  const billLite = (b) => ({ id: b.id, no: b.no, date: b.date, at: b.at, kind: b.kind, total: b.total, paid: b.paid, refunded: b.refunded, due: b.due, status: b.status, items: (b.items || []).map((x) => x.name).join(', ').slice(0, 160) });

  // What this person may see of one hospital patient. Every section is built only for the roles allowed to see it.
  function staffRecord(p, a) {
    const idOnly = { id: p.id, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit, sex: p.sex, provisional: p.provisional };
    const out = { patient: deskStaff(a) || ipdLib.wardStaff(a) ? ctx.counter.full(p.id) : idOnly, sections: {}, can: {} };
    const ward = ipdLib.wardStaff(a), desk = deskStaff(a), doctor = acc.activeStaff(a, 'doctor') || acc.seesAll(a);
    out.can = { link: desk, unlink: manager(a), admit: ipdLib.bedDesk(a) && !(ctx.ipd && ctx.ipd.openFor(p.id)), bill: cashier(a) };
    if (desk || doctor) out.sections.visits = ctx.counter.visitsOf(p.id).map((v) => {
      const x = { id: v.id, date: v.date, at: v.at, type: v.type, doctorName: v.doctorName, service: v.service, token: v.token, status: v.status, reason: v.reason || '', billNo: v.billNo || '' };
      if (cashier(a)) { x.fee = v.fee; x.payMode = v.payMode; }
      if (ward) x.vitals = v.vitals || null;
      return x;
    });
    if (B() && cashier(a)) out.sections.bills = B().forPatient(p.id).map(billLite);
    else if (B() && pharmacy(a)) out.sections.bills = B().forPatient(p.id).filter((b) => b.kind === 'pharmacy').map(billLite);
    const accountId = ctx.counter.patient(p.id).accountId;
    if (ctx.labReports && (labStaff(a) || ward || desk)) {
      out.sections.lab = ctx.labReports.forAccount(accountId).filter((r) => !(r.lisOrderId && ctx.lis)).map((r) => Object.assign(r, { pdf: labStaff(a) || ward }));
      out.sections.labNote = accountId ? '' : 'Lab reports show here once the patient’s website account is linked.';
    }
    // Phase 6: lab portal orders by hospital number. Results for lab staff, doctors and nurses; the counter and
    // management see that the order exists and can print the verified report.
    if (ctx.lis && (labStaff(a) || ward || desk || doctor || manager(a))) out.sections.lisOrders = ctx.lis.forPatient(p.id, a);
    // Reports carried over from MediMaster (same phone and first name); results only for lab staff, doctors and nurses.
    if (ctx.lis && ctx.lis.mmForPatient && (labStaff(a) || ward || doctor)) out.sections.mmReports = ctx.lis.mmForPatient(ctx.counter.patient(p.id));
    // USG / Echo and the Director's other kinds of report: each report as its own reading rule allows (drafts only
    // for the writers of that kind; final reports for doctors, nurses, the desk and every writer)
    if (ctx.imaging && (imagingLib.imagingStaff(a) || desk || ctx.imaging.readsAny(a))) {
      out.sections.imaging = ctx.imaging.forPatientFor(p.id, a).map((r) => Object.assign(r, { pdf: true }));
    }
    if (ctx.er && (ward || ipdLib.deskSide(a))) out.sections.er = ctx.er.forPatient(p.id, a, false);
    if (ctx.ipd && (ward || ipdLib.deskSide(a))) out.sections.admissions = ctx.ipd.forPatient(p.id, a, false).map((x) => Object.assign(x, { summaryPdf: ward && !!x.summary }));
    return out;
  }
  app.get('/api/r/patients', staff, (req, res) => res.json(ctx.counter && String(req.query.q || '').trim().length >= 2 ? ctx.counter.lookup(req.query.q) : []));
  app.get('/api/r/patients/:id', staff, (req, res) => {
    const p = ctx.counter && ctx.counter.patient(req.params.id);
    if (!p) return res.status(404).json({ error: 'Patient not found' });
    res.json(staffRecord(p, req.acct));
  });
  // Link: step 1 (no confirm) shows the account's name; step 2 (confirm) links. Already linked to another account →
  // only management may change it (that is an unlink).
  app.post('/api/r/patients/:id/link', guard(deskStaff, 'Only the counter desk staff can link an account.'), (req, res) => {
    const p = ctx.counter.patient(req.params.id), b = req.body || {};
    if (!p) return res.status(404).json({ error: 'Patient not found' });
    const ac = acc.byEmail(String(b.email || ''));
    if (!ac || !ac.hash) return res.status(404).json({ error: 'No website account with that email. The patient signs up on the website first.' });
    if (ac.type !== 'patient') return res.status(400).json({ error: 'That account is not a patient account' });
    if (p.accountId === ac.id) return res.status(409).json({ error: 'Already linked to this account' });
    if (p.accountId && !manager(req.acct)) return res.status(403).json({ error: 'This patient is linked to another account. Management unlinks it first.' });
    const show = { id: ac.id, email: ac.email, name: (ac.profile && ac.profile.name) || '', age: (ac.profile && ac.profile.age) || '', gender: (ac.profile && ac.profile.gender) || '' };
    if (!b.confirm) return res.json({ confirm: true, account: show });
    const r = ctx.counter.setAccount(p.id, ac.id, req.acct);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    if (ctx.notify) ctx.notify({ users: [ac.id] }, { title: 'Your hospital record is linked', body: `Your hospital number ${p.hn} is now linked to this account. Your visits, bills, reports and discharge summaries show in Dashboard → My hospital record.`, link: '#/dashboard/myrecord' });
    res.json({ ok: true, account: show, patient: r.patient });
  });
  app.post('/api/r/patients/:id/unlink', guard(manager, 'Only the Director, owner or management can unlink an account.'), (req, res) => {
    const p = ctx.counter.patient(req.params.id);
    if (!p) return res.status(404).json({ error: 'Patient not found' });
    if (!p.accountId) return res.status(409).json({ error: 'Not linked' });
    const r = ctx.counter.setAccount(p.id, '', req.acct);
    if (r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true, patient: r.patient });
  });
  // Lab report PDF for clinical staff (doctors, nurses) when the report is linked to a hospital patient.
  app.get('/api/r/lab/:id/pdf', staff, (req, res) => {
    const r = ctx.labReports && ctx.labReports.byId(req.params.id), a = req.acct;
    const linked = r && r.patientId && ctx.counter.forAccount(r.patientId).length;
    if (!r || !(labStaff(a) || (ipdLib.wardStaff(a) && linked))) return res.status(404).json({ error: 'Not found' });
    ctx.labReports.sendPdf(res, r);
  });

  // ------------------------------------------------------- the patient
  function mine(a) { return a && a.type === 'patient' ? ctx.counter.forAccount(a.id).map((id) => ctx.counter.full(id)).filter(Boolean) : []; }
  app.get('/api/r/my', acc.need, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const a = req.acct, list = mine(a), today = ctx.today();
    const cards = list.map((p) => {
      const adm = ctx.ipd ? ctx.ipd.forPatient(p.id, a, true) : [];
      return {
        patient: { id: p.id, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit, sex: p.sex, createdAt: p.createdAt },
        visits: ctx.counter.visitsOf(p.id).filter((v) => v.status !== 'cancelled').map((v) => ({ date: v.date, type: v.type, doctorName: v.doctorName, service: v.service, status: v.status })),
        bills: B() ? B().forPatient(p.id).map(billLite) : [],
        imaging: ctx.imaging ? ctx.imaging.forPatient(p.id, true).map((r) => ({ id: r.id, title: r.title, date: r.date, amended: r.amended, kind: r.kind, kindName: r.kindName })) : [],
        admissions: adm,
        er: ctx.er ? ctx.er.forPatient(p.id, a, true) : [],
      };
    });
    const fu = [];
    cards.forEach((c) => c.admissions.forEach((x) => { if (x.summary && x.summary.followUpAd && x.summary.followUpAd >= today) fu.push({ date: x.summary.followUpAd, bs: x.summary.followUp, ipNo: x.ipNo }); }));
    fu.sort((x, y) => x.date.localeCompare(y.date));
    // lab reports on the account, plus verified lab portal reports of the linked hospital numbers not on it yet
    const lab = ctx.labReports ? ctx.labReports.forAccount(a.id) : [];
    if (ctx.lis) ctx.lis.forAccount(a.id).forEach((o) => { if (!lab.some((r) => r.lisOrderId === o.id)) lab.push({ id: o.id, title: o.title, date: o.date, source: 'lis', pdfUrl: `api/r/lis/${o.id}/pdf` }); });
    res.json({ cards, lab, followUp: fu[0] || null, today });
  });
  // A verified lab portal report of one of the patient's own register entries.
  app.get('/api/r/lis/:id/pdf', acc.need, (req, res) => {
    const own = ctx.lis && ctx.lis.forAccount(req.acct.id).some((o) => o.id === req.params.id);
    if (!own) return res.status(404).json({ error: 'Not found' });
    res.set('Cache-Control', 'private, no-store');
    ctx.lisPdf(res, req.params.id, { download: true, who: req.acct });
  });
  // A final USG / Echo report of one of the patient's own register entries (even one finalised before the link).
  app.get('/api/r/imaging/:id/pdf', acc.need, (req, res) => {
    const r = ctx.imaging && ctx.imaging.byId(req.params.id);
    const own = r && r.status === 'final' && r.hpatientId && mine(req.acct).some((p) => p.id === r.hpatientId);
    if (!own) return res.status(404).json({ error: 'Not found' });
    ctx.imaging.sendPdf(res, r.id);
  });
}

module.exports = { mount };
