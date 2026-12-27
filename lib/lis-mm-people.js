// Lab portal — MediMaster's patients and doctors copied into NIKO (feature "labArchive"), so the lab can switch over fully
// and check NIKO's totals against MediMaster's dashboard. MediMaster stays read only (nothing here calls it):
//   1. A script in the lab's signed-in MediMaster tab reads GET /api/Doctor/GetDoctorList and the pages of
//      /api/Patient/PatientDetails (DataTables) and posts the raw rows here; they are shaped and kept by MediMaster id.
//   2. Lab staff see the totals next to MediMaster's dashboard figures, the doctors and the patients with their copied
//      bills (screen "MediMaster data", lab12.js). The doctors are offered as "Referred by" names and the registered
//      patients as type-ahead suggestions (lib/suggest.js kind mmpatient) — no NIKO account or NH- record is made.
//   POST /api/l/mm/people                     { doctors?: [≤ 200 raw], patients?: [≤ 500 raw], page?, total?, reset? }
//                                             sync key (X-Sync-Key) from MediMaster (CORS) or a signed-in lab admin
//   GET  /api/l/mm/people/summary             lab staff: counts and the comparison with MediMaster's dashboard
//   POST /api/l/mm/people/dashboard           lab admin: MediMaster's dashboard figures as typed { patients, doctors,
//                                             total, month, today, pending }
//   GET  /api/l/mm/people/doctors             lab staff: the copied doctors (?q=, ?all=1 for inactive too)
//   GET  /api/l/mm/people/patients            lab staff: registered patients, search (q) and pages (page)
//   GET  /api/l/mm/people/patients/:id        lab staff: one patient with the bills copied for them (lisMM reports)
// Store lisMMPeople.json { doctors: { [id]: shaped }, patients: { [id]: shaped }, dash, at, by, last }.
const store = require('./store');
const BS = require('../public/assets/bs.js');

const sv = (v) => (v == null ? '' : String(v).replace(/\u0000/g, '').trim());
const cut = (v, n) => sv(v).replace(/\s+/g, ' ').slice(0, n);
const num = (v) => { const n = Number(sv(v).replace(/,/g, '')); return sv(v) !== '' && Number.isFinite(n) ? n : null; };
const yes = (v) => !(v === false || v === 0 || /^(false|0|no|n|inactive)$/i.test(sv(v)));
const pad2 = (n) => String(n).padStart(2, '0');
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const fold = (s) => String(s || '').toLowerCase().replace(/^(mr|mrs|ms|miss|master|baby|dr)\.?\s+/, '').replace(/[^a-z\u0900-\u097f ]/g, ' ').replace(/\s+/g, ' ').trim();
const docKey = (s) => String(s || '').toLowerCase().replace(/^\s*(dr|prof|mr|mrs|ms)\.?\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const FIGS = ['patients', 'doctors', 'total', 'month', 'today', 'pending'];

function shapeDoctor(x) {
  const id = sv(x.id ?? x.Id);
  if (!/^\d{1,12}$/.test(id)) return null;
  return {
    id, name: cut(x.docName ?? x.DocName, 120), qualification: cut(x.qualification, 160), department: cut(x.department, 80), departmentId: cut(x.departmentId, 12),
    address: cut(x.address, 160), mobile: cut(x.mobileNo, 40), email: cut(x.email_Id ?? x.email, 120), gender: cut(x.gender, 12), dob: cut(x.dateOfBirth, 30),
    regNo: cut(x.registration_No, 60), rate: num(x.rate), active: x.active === undefined ? true : yes(x.active),
    inHouseDiscountPct: num(x.inHouseDiscountPct), inHouseCommission: num(x.inHouseCommission), outSourceDiscountPct: num(x.outSourceDiscountPct), outSourceCommission: num(x.outSourceCommission), doctorDiscount: num(x.doctorDiscount),
    bio: cut(x.bio, 500), disableInterpretation: !!x.disableInterpretation && yes(x.disableInterpretation),
  };
}
function shapePatient(x, mmDate) {
  const id = sv(x.Id ?? x.id);
  if (!/^\d{1,12}$/.test(id)) return null;
  return {
    id, code: cut(x.P_code ?? x.P_Code, 40), name: cut(x.P_Name, 120), email: cut(x.P_Email, 120), age: cut(x.Age, 12), ageType: cut(x.AgeType, 12), sex: cut(x.P_Sex, 12),
    father: cut(x.P_father, 120), husband: cut(x.P_husband, 120), address: cut(x.P_address, 160), phone: cut(x.P_phone, 40), mobile: cut(x.P_mobile, 40),
    scheme: cut(x.Scheme, 60), type: cut(x.P_Type, 40), regDate: mmDate(x.RegistrationDate, x.RegistrationDateBS), regDateBS: cut(x.RegistrationDateBS, 20), regTime: cut(x.RegistrationTime, 20),
    district: cut(x.District, 60), municipality: cut(x.Municipality, 80), ethnicity: cut(x.Ethnicity, 40), pan: cut(x.PAN, 30), employer: cut(x.Employer, 120),
    balance: num(x.Balance), active: x.Active === undefined ? true : yes(x.Active), collectionCenter: cut(x.CollectionCenter, 120),
  };
}
const ageUnit = (t) => { const c = sv(t).charAt(0).toUpperCase(); return c === 'M' || c === 'D' ? c : 'Y'; };
const sexOf = (s) => { const c = sv(s).charAt(0).toUpperCase(); return c === 'M' ? 'Male' : c === 'F' ? 'Female' : c === 'O' ? 'Other' : ''; };

function mount(app, L, mm) {
  const { G, audit, whoOf, now, isObj } = L;
  const D = store.read('lisMMPeople', { doctors: {}, patients: {}, dash: null, at: '', by: '' });
  if (!isObj(D.doctors)) D.doctors = {};
  if (!isObj(D.patients)) D.patients = {};
  const save = () => store.write('lisMMPeople', D);
  const reports = () => (mm.reports ? mm.reports() : []);

  // ------------------------------------------------------------------ copy in
  app.post('/api/l/mm/people', (req, res) => {
    mm.cors(req, res); res.set('Cache-Control', 'no-store');
    const go = (who) => {
      const b = req.body || {};
      const list = (v, max) => (v === undefined ? [] : Array.isArray(v) && v.length <= max ? v : null);
      const docs = list(b.doctors, 200), pats = list(b.patients, 500);
      if (!docs) return res.status(400).json({ error: 'Send at most 200 doctors at a time' });
      if (!pats) return res.status(400).json({ error: 'Send at most 500 patients at a time' });
      if (!docs.length && !pats.length && !b.reset) return res.status(400).json({ error: 'Nothing to copy' });
      if (b.reset === 'doctors' || b.reset === true) D.doctors = {};
      if (b.reset === 'patients' || b.reset === true) D.patients = {};
      const c = { doctors: { added: 0, updated: 0, bad: 0 }, patients: { added: 0, updated: 0, bad: 0 } };
      const put = (raw, shape, into, k) => {
        const x = isObj(raw) ? shape(raw) : null;
        if (!x) { c[k].bad += 1; return; }
        if (into[x.id]) c[k].updated += 1; else c[k].added += 1;
        into[x.id] = Object.assign(x, { at: now() });
      };
      docs.forEach((x) => put(x, shapeDoctor, D.doctors, 'doctors'));
      pats.forEach((x) => put(x, (r) => shapePatient(r, mm.mmDate), D.patients, 'patients'));
      D.at = now(); D.by = who;
      D.last = { at: D.at, by: who, page: num(b.page), total: num(b.total), doctors: c.doctors, patients: c.patients };
      save();
      const totals = { doctors: Object.keys(D.doctors).length, patients: Object.keys(D.patients).length };
      audit(who, 'mm-people', '', `${b.reset ? `reset ${b.reset === true ? 'all' : b.reset}; ` : ''}doctors +${c.doctors.added} ~${c.doctors.updated} !${c.doctors.bad}; patients +${c.patients.added} ~${c.patients.updated} !${c.patients.bad}${b.page != null ? ` (page ${sv(b.page)}${b.total != null ? ` of ${sv(b.total)} rows` : ''})` : ''} = ${totals.doctors} / ${totals.patients}`);
      res.json(Object.assign({ ok: true, at: D.at }, c, { totals }));
    };
    if (mm.keyOk(req)) return go('medimaster-sync');
    if (req.get('X-Sync-Key')) return res.status(403).json({ error: 'The sync key is wrong or was replaced. Make a new one in Lab portal → Old reports.' });
    return G.admin(req, res, () => go(whoOf(req.acct)));
  });

  // -------------------------------------------------------------- the totals
  const pKey = (r) => (r.patientCode ? `c:${String(r.patientCode).toLowerCase()}` : `n:${fold(r.name)}|${digits(r.mobile)}`);
  const day = (r) => (/^\d{4}-\d{2}-\d{2}/.test(r.date || '') ? r.date.slice(0, 10) : '');
  function counts() {
    const t = L.today(), b = BS.toBS(t), mFrom = BS.toAD(b.y, b.m, 1);
    const all = reports(), live = all.filter((r) => r.status !== 'cancelled');
    const docs = Object.values(D.doctors);
    const inMonth = (r) => { const d = day(r); return d && d >= mFrom && d <= t; };
    return {
      today: t, bsToday: `${b.y}-${pad2(b.m)}-${pad2(b.d)}`, bsMonth: `${b.y}-${pad2(b.m)}`, monthName: BS.monthName ? BS.monthName(b.m, 'en') : '', monthFrom: mFrom,
      doctors: { all: docs.length, active: docs.filter((d) => d.active).length },
      patients: { registered: Object.keys(D.patients).length, billPatients: new Set(all.map(pKey)).size, billPatientsLive: new Set(live.map(pKey)).size },
      bills: {
        total: all.length, cancelled: all.length - live.length,
        month: all.filter(inMonth).length, monthLive: live.filter(inMonth).length,
        today: all.filter((r) => day(r) === t).length, todayLive: live.filter((r) => day(r) === t).length,
        pending: all.filter((r) => r.status === 'pending' || !r.status).length, noDate: all.filter((r) => !day(r)).length,
      },
    };
  }
  // ours next to MediMaster's typed figure: same, or how far apart (ours − MediMaster's)
  function compare(c) {
    const d = D.dash || {};
    const rows = [
      ['patients', 'Patients', c.patients.billPatients, 'different patients on the copied bills (MediMaster patient id, else name + mobile)'],
      ['doctors', 'Doctors', c.doctors.all, `doctors copied (${c.doctors.active} active)`],
      ['total', 'Bills in all', c.bills.total, `every copied bill${c.bills.cancelled ? `, ${c.bills.cancelled} cancelled among them` : ''}`],
      ['month', `Bills this month (${c.monthName} ${c.bsMonth.slice(0, 4)})`, c.bills.month, `bill date from ${c.monthFrom} to ${c.today}`],
      ['today', 'Bills today', c.bills.today, `bill date ${c.today} (${c.bsToday} BS)`],
      ['pending', 'Pending bills', c.bills.pending, 'status pending in MediMaster when copied'],
    ];
    return rows.map(([k, label, ours, how]) => {
      const mmv = d[k] == null || d[k] === '' ? null : Number(d[k]);
      return { key: k, label, niko: ours, how, mm: mmv, state: mmv == null ? 'none' : mmv === ours ? 'match' : 'differs', diff: mmv == null ? null : ours - mmv };
    });
  }
  app.get('/api/l/mm/people/summary', G.lab, (req, res) => {
    const c = counts();
    res.json(Object.assign(c, { compare: compare(c), dash: D.dash || null, copied: { at: D.at || '', by: D.by || '', last: D.last || null }, reportsSync: L.mmSync ? L.mmSync() : null, canAdmin: L.can(req.acct, 'lab-admin') }));
  });
  app.post('/api/l/mm/people/dashboard', G.admin, (req, res) => {
    const b = req.body || {}, out = {};
    for (const k of FIGS) {
      const v = b[k];
      if (v === undefined || v === null || sv(v) === '') { out[k] = null; continue; }
      const n = Number(sv(v).replace(/,/g, ''));
      if (!Number.isInteger(n) || n < 0 || n > 1e8) return res.status(400).json({ error: `“${k}” must be a whole number` });
      out[k] = n;
    }
    D.dash = Object.assign(out, { at: now(), by: whoOf(req.acct) }); save();
    audit(whoOf(req.acct), 'mm-people-dash', '', JSON.stringify(out));
    const c = counts();
    res.json({ ok: true, dash: D.dash, compare: compare(c) });
  });

  // ------------------------------------------------------------------ lists
  app.get('/api/l/mm/people/doctors', G.lab, (req, res) => {
    const q = docKey(req.query.q || '');
    let list = Object.values(D.doctors).sort((a, b) => (b.active - a.active) || a.name.localeCompare(b.name));
    if (!req.query.all) list = list.filter((d) => d.active);
    if (q) list = list.filter((d) => docKey(`${d.name} ${d.qualification} ${d.department} ${d.regNo}`).includes(q) || (digits(q).length >= 4 && digits(d.mobile).includes(digits(q))));
    const bills = {}; reports().forEach((r) => { const k = docKey(r.referredBy); if (k) bills[k] = (bills[k] || 0) + 1; });
    res.json({ total: list.length, list: list.map((d) => Object.assign({}, d, { bills: bills[docKey(d.name)] || 0 })) });
  });
  // the bills copied for a patient: MediMaster's patient id on the bill is the patient's code (or its number)
  const billsOf = (p) => reports().filter((r) => r.patientCode && (r.patientCode === p.code || r.patientCode === p.id))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((r) => ({ id: r.id, billNo: r.billNo, labNo: r.labNo, date: r.date, miti: r.miti, status: r.status, groups: r.groups, referredBy: r.referredBy, tests: (r.tests || []).filter((t) => !t.header && t.finding).length, flagged: (r.tests || []).filter((t) => t.flag).length }));
  const sorted = () => Object.values(D.patients).sort((a, b) => Number(b.id) - Number(a.id));
  app.get('/api/l/mm/people/patients', G.lab, (req, res) => {
    const raw = sv(req.query.q).toLowerCase().slice(0, 60), words = fold(raw).split(' ').filter(Boolean), d = digits(raw);
    let list = sorted();
    if (raw) {
      list = list.filter((p) => p.code.toLowerCase().includes(raw) || p.id === raw
        || (d.length >= 4 && d.length === raw.replace(/[\s+\-()]/g, '').length && [p.mobile, p.phone].some((x) => digits(x).includes(d)))
        || (words.length && words.every((w) => fold(`${p.name} ${p.address} ${p.municipality} ${p.district}`).includes(w))));
    }
    const counts2 = {}; reports().forEach((r) => { if (r.patientCode) counts2[r.patientCode] = (counts2[r.patientCode] || 0) + 1; });
    const page = Math.max(0, Number(req.query.page) || 0), size = 50;
    res.json({ total: list.length, page, size, list: list.slice(page * size, page * size + size).map((p) => Object.assign({}, p, { bills: (counts2[p.code] || 0) + (p.code !== p.id ? counts2[p.id] || 0 : 0) })) });
  });
  app.get('/api/l/mm/people/patients/:id', G.lab, (req, res) => {
    const p = D.patients[String(req.params.id)];
    if (!p) return res.status(404).json({ error: 'Not found' });
    res.json(Object.assign({}, p, { ageUnit: ageUnit(p.ageType), sexName: sexOf(p.sex), bills: billsOf(p) }));
  });

  // --------------------------------------------------- used by other screens
  // registered patients for the type-ahead (lib/suggest.js), oldest first as the other sources are
  L.mmPatients = () => Object.values(D.patients).sort((a, b) => Number(a.id) - Number(b.id));
  // the degrees MediMaster holds for a doctor of this name ('' when unknown), for "Referred by" on reports
  L.mmDegreesOf = (name) => { const k = docKey(name), d = k && Object.values(D.doctors).find((x) => docKey(x.name) === k && x.qualification); return d ? d.qualification : ''; };
  // active doctors' names not already in `have` (our doctors and outside doctors), for "Referred by"
  L.mmDoctorNames = (have) => {
    const seen = new Set((have || []).map(docKey));
    const out = [];
    Object.values(D.doctors).filter((d) => d.active && d.name).sort((a, b) => a.name.localeCompare(b.name)).forEach((d) => { const k = docKey(d.name); if (k && !seen.has(k)) { seen.add(k); out.push(d.name); } });
    return out;
  };
}

module.exports = { mount, shapeDoctor, shapePatient };
