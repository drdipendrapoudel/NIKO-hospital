// USG and 2D Echo reports — and, since Dec 2026, any other kind of report the Director adds (X-ray, ECG, CT …):
// written from templates (built-in ones in public/assets/imaging-templates.js, the Director's own in the store
// `reportFormats`), saved as drafts, finalised (then locked; changes only as an "amendment" with a reason, printed on
// the report) and given to the patient's account like lab reports.
// Report kinds (store `reportKinds`; `usg` and `echo` always exist): each names its default writers (staff types and
// doctors' departments). A person's own `reportAccess` (set by the Director in People & access) replaces the defaults:
// an array of kind ids, [] = none. The Director / owner can always write every kind.
// Reading: final reports — the Director / owner, anyone who writes a kind, every active doctor and nursing staff, the
// counter desk (to print) and the patient (own). Drafts — the Director / owner and the writers of that kind, and the
// author of a draft who can no longer write its kind (to finish or delete it).
// Old reports never change when a format is edited or removed: a new report keeps a snapshot of its format (tplSnap);
// reports made before that keep using the built-in template by id.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const labpdf = require('./labpdf');
const BS = require('../public/assets/bs.js');
const TPL = require('../public/assets/imaging-templates.js');
const LIS = require('./lis-core');
const counterLib = require('./counter');

const reports = store.read('imaging', []);
const kinds = store.read('reportKinds', []);
const formats = store.read('reportFormats', []);
const hiddenBuiltins = store.read('reportFormatsHidden', []); // [{ id, at, by }]: built-in formats the Director hid
const AUDIT = path.join(store.DATA_DIR, 'imaging-audit.log');
const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f<>]/g, ' ').trim().slice(0, max);
const line = (s, max) => clean(String(s ?? '').replace(/[\r\n\t]+/g, ' '), max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${String(id || '').replace(/[\t\n]/g, ' ')}\n`, () => {}); }

// The two built-in kinds. heading / file are what the PDF printed before kinds existed (kept for old reports).
const BUILTIN = { usg: { name: 'USG', heading: 'ULTRASOUND REPORT', code: 'USG', file: 'USG' }, echo: { name: 'Echo', heading: 'ECHOCARDIOGRAPHY REPORT', code: 'ECHO', file: 'Echo' } };
const WRITER_ROLES = ['doctor', 'radiology', 'nursing', 'counter', 'management', 'lab', 'pharmacy'];
const LIMITS = { measures: 60, doppler: 20, selects: 30, options: 20, sections: 40, valves: 8 };
const KIND_ID = /^[a-z][a-z0-9-]{1,23}$/;
const KEY = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

let K = null; // set by mount(): the capability helpers, so other modules can ask before / without a ctx
// Can write at least one kind of report (kept under its old name for the modules that ask it).
function imagingStaff(a) { return acc.seesAll(a) || !!(K && K.writesAnyKind(a)); }

const kindById = (id) => kinds.find((k) => k.id === id) || null;
const fmtById = (id) => formats.find((f) => f.id === id) || null;
const isHidden = (id) => hiddenBuiltins.some((h) => h.id === id);
const liveReports = () => reports.filter((r) => !r.deletedAt);

// The template a report is written on: its own snapshot, else (reports made before snapshots) the built-in by id.
function tplOf(r) { return (r && r.tplSnap) || TPL.byId(r && r.template) || null; }
// What a new report keeps of its format: the structure and labels (no patient text).
function snapOf(t) {
  const m = (x) => { const o = { k: x.k, l: x.l, u: x.u || '', ref: x.ref || '', type: x.type === 'text' ? 'text' : 'num' }; if (x.fx) o.fx = x.fx; return o; };
  const s = { id: t.id, v: t.version || 0, kind: t.kind, title: t.title, calc: t.calc !== undefined ? t.calc : (t.kind === 'echo' ? 'echo' : ''), measures: (t.measures || []).map(m) };
  if (t.doppler && t.doppler.length) s.doppler = t.doppler.map(m);
  if (t.valves && t.valves.length) s.valves = t.valves.map((v) => ({ k: v.k, l: v.l }));
  s.selects = (t.selects || []).map((x) => ({ k: x.k, l: x.l, o: x.o.slice() }));
  s.sections = (t.sections || []).map((x) => ({ k: x.k, l: x.l }));
  s.impression = t.impression || '';
  return s;
}

// Only the fields the template knows, each cut to a sensible length; derived numbers (FS, E/A, E/e′, formulas)
// recalculated.
function cleanFields(tpl, f) {
  f = f && typeof f === 'object' ? f : {};
  const out = {};
  if (!tpl) return out;
  const get = (k) => (own(f, k) ? f[k] : '');
  (tpl.measures || []).concat(tpl.doppler || []).forEach((m) => { const v = clean(get(m.k), 40); if (v) out[m.k] = v; });
  (tpl.selects || []).forEach((x) => { const v = clean(get(x.k), 60); if (v && x.o.includes(v)) out[x.k] = v; });
  (tpl.sections || []).forEach((x) => { const v = clean(get(`s_${x.k}`), 3000); if (v) out[`s_${x.k}`] = v; });
  (tpl.valves || []).forEach((v) => {
    const m = clean(get(`${v.k}_morph`), 200); if (m) out[`${v.k}_morph`] = m;
    ['sten', 'regur'].forEach((k) => { const g = clean(get(`${v.k}_${k}`), 20); if (TPL.GRADES.includes(g)) out[`${v.k}_${k}`] = g; });
  });
  const d = TPL.derived(tpl, out, LIS);
  Object.keys(d).forEach((k) => { if (d[k] === '') delete out[k]; else out[k] = d[k]; });
  return out;
}

// ---------------------------------------------------------------- formats: checking what the Director typed
function keyFrom(label, used) {
  const words = String(label || '').normalize('NFKD').replace(/[^A-Za-z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 4);
  let base = words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join('').slice(0, 24);
  if (!/^[A-Za-z]/.test(base)) base = `f${base}`;
  let k = base, n = 2;
  while (used.has(k.toLowerCase()) || k in Object.prototype) k = `${base}${n++}`;
  used.add(k.toLowerCase());
  return k;
}
function keepKey(k, used) {
  if (typeof k !== 'string' || !KEY.test(k) || k in Object.prototype || used.has(k.toLowerCase())) return '';
  used.add(k.toLowerCase());
  return k;
}
// → { format } or { error }. prev: the stored format being edited (its keys stay), or the copy's source.
function checkFormat(b, prev) {
  b = b && typeof b === 'object' ? b : {};
  const title = line(b.title, 100);
  if (title.length < 2) return { error: 'Give the format a title' };
  const used = new Set();
  const list = (v) => (Array.isArray(v) ? v : []);
  const over = (name, v, max) => (list(v).length > max ? `At most ${max} ${name}` : '');
  const tooMany = over('measurement fields', b.measures, LIMITS.measures) || over('Doppler fields', b.doppler, LIMITS.doppler) || over('choice fields', b.selects, LIMITS.selects) || over('sections', b.sections, LIMITS.sections) || over('valves', b.valves, LIMITS.valves);
  if (tooMany) return { error: tooMany };
  const meas = (x) => {
    x = x && typeof x === 'object' ? x : {};
    const l = line(x.l, 80); if (!l) return null;
    const m = { k: keepKey(x.k, used) || keyFrom(l, used), l, u: line(x.u, 20), ref: line(x.ref, 40), type: x.type === 'text' ? 'text' : 'num' };
    const fx = line(x.fx, 200); if (fx && m.type === 'num') m.fx = fx;
    return m;
  };
  const measures = list(b.measures).map(meas).filter(Boolean);
  const doppler = list(b.doppler).map(meas).filter(Boolean);
  const selects = [];
  for (const x0 of list(b.selects)) {
    const x = x0 && typeof x0 === 'object' ? x0 : {};
    const l = line(x.l, 80); if (!l) continue;
    const raw = Array.isArray(x.o) ? x.o : Array.isArray(x.options) ? x.options : String(x.options ?? x.o ?? '').split(/\r?\n/);
    if (raw.length > LIMITS.options + 1) return { error: `“${l}”: at most ${LIMITS.options} choices` };
    const o = [];
    raw.forEach((v, i) => { const c = line(v, 60); if ((c || (i === 0 && v === '')) && !o.includes(c)) o.push(c); });
    const real = o.filter(Boolean);
    if (!real.length) return { error: `“${l}”: type the choices, one per line` };
    if (real.length > LIMITS.options) return { error: `“${l}”: at most ${LIMITS.options} choices` };
    const d = line(x.d, 60);
    selects.push({ k: keepKey(x.k, used) || keyFrom(l, used), l, o, d: o.includes(d) ? d : '' });
  }
  const secUsed = new Set();
  const sections = list(b.sections).map((x) => {
    x = x && typeof x === 'object' ? x : {};
    const l = line(x.l, 80); if (!l) return null;
    return { k: keepKey(x.k, secUsed) || keyFrom(l, secUsed), l, t: clean(x.t, 1000) };
  }).filter(Boolean);
  // valves only as the echo format has them (a copy keeps them): fixed short keys, labels may change
  const valves = list(b.valves).map((v) => (v && /^[a-z]{1,8}$/.test(v.k) && line(v.l, 60) ? { k: v.k, l: line(v.l, 60) } : null)).filter(Boolean);
  if (new Set(valves.map((v) => v.k)).size !== valves.length) return { error: 'Two valves have the same key' };
  // formulas: only over other numeric fields without a formula of this format
  const all = measures.concat(doppler), plain = new Set(all.filter((m) => m.type === 'num' && !m.fx).map((m) => m.k.toUpperCase()));
  for (const m of all) if (m.fx) { const e = LIS.checkFormula(m.fx, plain); if (e) return { error: `“${m.l}”: ${e}` }; }
  const out = { title, measures, selects, sections, impression: clean(b.impression, 1000), advice: clean(b.advice, 1000) };
  if (doppler.length) out.doppler = doppler;
  if (valves.length) out.valves = valves;
  out.calc = prev && prev.calc === 'echo' ? 'echo' : '';
  return { format: out };
}
function checkKind(b, old, depts) {
  b = b && typeof b === 'object' ? b : {};
  const out = {};
  if (b.name !== undefined || !old) { out.name = line(b.name, 40); if (out.name.length < 2) return { error: 'Give the kind a name (e.g. X-ray)' }; }
  if (b.heading !== undefined || !old) { out.heading = line(b.heading, 60) || `${(out.name || old.name).toUpperCase()} REPORT`; if (out.heading.length < 2) return { error: 'Give the PDF heading' }; }
  if (b.code !== undefined || !old) {
    out.code = String(b.code ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8) || (out.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (!out.code) return { error: 'Give a short code (letters, e.g. XR)' };
  }
  if (b.active !== undefined) out.active = !!b.active;
  if (b.writers !== undefined) {
    const w = b.writers && typeof b.writers === 'object' ? b.writers : {};
    out.writers = { staffRoles: [...new Set((Array.isArray(w.staffRoles) ? w.staffRoles : []).filter((r) => WRITER_ROLES.includes(r)))], depts: [...new Set((Array.isArray(w.depts) ? w.depts : []).map(String).filter((d) => depts.includes(d)))] };
  }
  return { kind: out };
}
function slug(s) { return String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24); }

// Starter suggestions: one click makes the kind and one simple format. Neutral wording to edit — no conclusions.
const STARTERS = {
  xray: { name: 'X-ray', heading: 'X-RAY REPORT', code: 'XR', writers: 'radiology', format: { title: 'X-ray report', measures: [], selects: [], sections: [{ l: 'Examination / view', t: '' }, { l: 'Findings', t: '' }], impression: '', advice: '' } },
  ecg: { name: 'ECG', heading: 'ECG REPORT', code: 'ECG', writers: 'heart', format: { title: 'ECG report', measures: [{ l: 'Heart rate', u: 'bpm' }, { l: 'Rhythm', type: 'text' }, { l: 'Axis', type: 'text' }, { l: 'PR interval', u: 'ms' }, { l: 'QRS duration', u: 'ms' }, { l: 'QTc', u: 'ms' }], selects: [], sections: [{ l: 'Interpretation', t: '' }], impression: '', advice: '' } },
  endoscopy: { name: 'Endoscopy', heading: 'ENDOSCOPY REPORT', code: 'ENDO', writers: 'none', format: { title: 'Endoscopy report', measures: [], selects: [], sections: [{ l: 'Indication', t: '' }, { l: 'Procedure', t: '' }, { l: 'Oesophagus', t: '' }, { l: 'Stomach', t: '' }, { l: 'Duodenum', t: '' }], impression: '', advice: '' } },
  pft: { name: 'PFT', heading: 'PULMONARY FUNCTION TEST REPORT', code: 'PFT', writers: 'chest', format: { title: 'Pulmonary function test (spirometry)', measures: [{ k: 'fvcPre', l: 'FVC (pre)', u: 'L' }, { k: 'fvcPost', l: 'FVC (post)', u: 'L' }, { k: 'fev1Pre', l: 'FEV1 (pre)', u: 'L' }, { k: 'fev1Post', l: 'FEV1 (post)', u: 'L' }, { k: 'ratioPre', l: 'FEV1/FVC (pre)', u: '%', fx: 'fev1Pre / fvcPre * 100' }, { k: 'ratioPost', l: 'FEV1/FVC (post)', u: '%', fx: 'fev1Post / fvcPost * 100' }, { k: 'pefPre', l: 'PEF (pre)', u: 'L/s' }, { k: 'pefPost', l: 'PEF (post)', u: 'L/s' }], selects: [], sections: [{ l: 'Interpretation', t: '' }], impression: '', advice: '' } },
};

function mount(app, ctx) {
  const C = () => ctx.content();
  const save = () => store.write('imaging', reports);
  const saveKinds = () => store.write('reportKinds', kinds);
  const saveFormats = () => store.write('reportFormats', formats);
  const deskStaff = (a) => counterLib.deskStaff(a);
  const doctorById = (id) => ctx.doctors().find((d) => d.id === id);
  const customOn = () => !ctx.feature || ctx.feature('reportFormats');
  const deptList = () => (C().departments || []).map((d) => ({ id: String(d.id), name: (d.name && (d.name.en || d.name)) || String(d.id) }));
  const deptsLike = (test) => deptList().filter((d) => test(`${d.id} ${d.name}`.toLowerCase())).map((d) => d.id);
  const radiologyDepts = () => deptsLike((s) => /radiol|imaging/.test(s));
  const heartDepts = () => deptsLike((s) => /cardio/.test(s) || (/medicine/.test(s) && !/emergency|nuclear/.test(s)));
  const chestDepts = () => deptsLike((s) => /pulmon|chest|lung/.test(s) || (/medicine/.test(s) && !/emergency|nuclear/.test(s)));

  // first run: the two built-in kinds, with the departments their default writers come from
  let seeded = false;
  [['usg', { staffRoles: ['radiology'], depts: radiologyDepts() }], ['echo', { staffRoles: [], depts: heartDepts() }]].forEach(([id, writers]) => {
    if (kindById(id)) return;
    const B = BUILTIN[id];
    kinds.push({ id, name: B.name, heading: B.heading, code: B.code, active: true, builtin: true, writers, createdAt: now(), updatedAt: now(), by: 'system (first run)' });
    seeded = true;
  });
  if (seeded) saveKinds();

  // ------------------------------------------------------------ who can do what
  function writes(a, k) {
    if (!a || !k || k.removed) return false;
    if (acc.seesAll(a)) return true;
    if (!acc.activeStaff(a)) return false;
    if (Array.isArray(a.reportAccess)) return a.reportAccess.includes(k.id);
    const w = k.writers || {};
    if ((w.staffRoles || []).includes(a.staffRole) && (a.staffRole !== 'doctor' || acc.isDoctor(a))) return true;
    if (acc.isDoctor(a) && (w.depts || []).length) { const d = doctorById(a.doctorId); return !!(d && w.depts.includes(String(d.dept))); }
    return false;
  }
  const offered = (k) => !!(k && k.active && !k.removed && (k.builtin || customOn()));
  function canWrite(a, kindId) { return writes(a, kindById(kindId)); }
  function canStart(a, kindId) { const k = kindById(kindId); return offered(k) && writes(a, k); }
  function writesAnyKind(a) { return kinds.some((k) => !k.removed && writes(a, k)); }
  function startKinds(a) { return kinds.filter((k) => offered(k) && writes(a, k)).map((k) => k.id); }
  function canDraft(a, r) { return r.status === 'draft' && !r.deletedAt && (writes(a, kindById(r.kind)) || (r.reportedByAccount === a.id && acc.activeStaff(a))); }
  function canAmend(a, r) { return r.status === 'final' && !r.deletedAt && writes(a, kindById(r.kind)); }
  function readsFinals(a) { return acc.seesAll(a) || writesAnyKind(a) || acc.activeStaff(a, 'doctor') || acc.activeStaff(a, 'nursing') || deskStaff(a); }
  function canReadReport(a, r) {
    if (!a || !r || r.deletedAt) return false;
    if (acc.seesAll(a)) return true;
    if (r.status !== 'final') return canDraft(a, r);
    return readsFinals(a) || (!!r.accountId && r.accountId === a.id);
  }
  const canEdit = (a, r) => canDraft(a, r) || canAmend(a, r);
  K = { writesAnyKind };

  // ------------------------------------------------------------ formats on offer for a new report
  function startable(id) {
    let t = TPL.byId(id);
    if (t) { if (customOn() && isHidden(id)) return null; }
    else { const f = customOn() ? fmtById(id) : null; t = f && f.active && !f.removed ? f : null; }
    return t && offered(kindById(t.kind)) ? t : null;
  }
  function offeredFormats(a) {
    const ks = startKinds(a);
    const custom = customOn() ? formats.filter((f) => f.active && !f.removed).sort((x, y) => (x.order || 0) - (y.order || 0)) : [];
    return TPL.templates.filter((t) => !(customOn() && isHidden(t.id))).concat(custom).filter((t) => ks.includes(t.kind) && offered(kindById(t.kind)));
  }
  const kindLite = (k) => ({ id: k.id, name: k.name, code: k.code, heading: k.heading, active: !!k.active, builtin: !!k.builtin, removed: !!k.removed });
  const hasCustom = () => customOn() && kinds.some((k) => !k.builtin && !k.removed && k.active);
  // what the dashboard needs to know about this person (in /api/acct/me)
  ctx.imagingMe = (a) => ({ write: startKinds(a), read: readsFinals(a) || a.type === 'patient', drafts: reports.some((r) => r.status === 'draft' && !r.deletedAt && r.reportedByAccount === a.id), custom: hasCustom() });
  ctx.reportKindIds = () => kinds.filter((k) => !k.removed).map((k) => k.id);
  ctx.imagingWho = (a) => kinds.filter((k) => !k.removed && writes(a, k)).map((k) => k.id);

  const kindName = (r) => { const k = kindById(r.kind); return (k && !k.removed && k.name) || r.kindName || (BUILTIN[r.kind] && BUILTIN[r.kind].name) || r.kind; };
  const kindCode = (r) => { const k = kindById(r.kind); return (k && !k.removed && k.code) || r.kindCode || (BUILTIN[r.kind] && BUILTIN[r.kind].code) || String(r.kind || '').toUpperCase(); };
  function view(r) {
    const tpl = tplOf(r);
    return { id: r.id, kind: r.kind, template: r.template, title: tpl ? tpl.title : r.template, hpatientId: r.hpatientId || '', hn: r.hn || '', name: r.name, age: r.age, sex: r.sex,
      date: r.date, status: r.status, reportedBy: r.reportedBy, finalAt: r.finalAt || '', amended: (r.amendments || []).length, referredBy: r.referredBy || '', accountId: r.accountId || '', kindName: kindName(r), kindCode: kindCode(r) };
  }
  function fileName(r) {
    const pre = BUILTIN[r.kind] ? BUILTIN[r.kind].file : kindCode(r).replace(/[^\w-]/g, '') || 'Report';
    return `${pre}-${String(r.name).replace(/[^\w -]/g, '').trim() || 'report'}.pdf`;
  }
  function readBody(b, r) {
    const tpl = tplOf(r);
    if (b.hpatientId !== undefined && b.hpatientId && ctx.counter) {
      const p = ctx.counter.patient(String(b.hpatientId));
      if (!p) return 'Patient not found in the hospital register';
      Object.assign(r, { hpatientId: p.id, hn: p.hn, name: p.name, age: p.age ? `${p.age} ${p.ageUnit || 'Y'}` : '', sex: p.sex, phone: p.phone || '' });
      if (p.accountId) r.accountId = p.accountId;
    } else {
      if (b.hpatientId !== undefined && !b.hpatientId) { r.hpatientId = ''; r.hn = ''; }
      if (b.name !== undefined) r.name = clean(b.name, 80);
      if (b.age !== undefined) r.age = clean(b.age, 12);
      if (b.sex !== undefined) r.sex = ['Male', 'Female', 'Other'].includes(b.sex) ? b.sex : '';
      if (b.phone !== undefined) r.phone = clean(b.phone, 20);
    }
    if (b.referredBy !== undefined) r.referredBy = clean(b.referredBy, 120);
    if (b.date !== undefined && ymd(b.date)) r.date = b.date;
    if (b.fields !== undefined) r.fields = cleanFields(tpl, b.fields);
    ['findings', 'impression', 'advice'].forEach((k) => { if (b[k] !== undefined) r[k] = clean(b[k], 4000); });
    if (b.reportedByDoctorId !== undefined) r.reportedByDoctorId = b.reportedByDoctorId && doctorById(String(b.reportedByDoctorId)) ? String(b.reportedByDoctorId) : '';
    if (!r.name || r.name.length < 2) return 'Choose the patient or type the name';
    return null;
  }
  const NOPE = 'You are not set up to write this kind of report. The Director gives access in People & access.';
  function writerAny(req, res, next) { acc.need(req, res, () => (acc.seesAll(req.acct) || startKinds(req.acct).length ? next() : res.status(403).json({ error: NOPE }))); }
  // a report this person may change: drafts (writers of the kind, or the draft's own author) or amendments (writers)
  function editable(test) {
    return (req, res, next) => acc.need(req, res, () => {
      const r = reports.find((x) => x.id === req.params.id && !x.deletedAt);
      if (!r || !canReadReport(req.acct, r)) return res.status(404).json({ error: 'Not found' });
      if (!test(req.acct, r)) return res.status(403).json({ error: NOPE });
      req.report = r; next();
    });
  }
  const draftOrFinal = (a, r) => (r.status === 'final' ? canAmend(a, r) : canDraft(a, r));
  app.use('/api/p/imaging', (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

  // patient picker: the hospital register (identity only)
  app.get('/api/p/imaging/patients', writerAny, (req, res) => res.json(ctx.counter ? ctx.counter.lookup(req.query.q) : []));
  // the kinds and formats this person may start a report with, and the names of every kind (for lists)
  app.get('/api/p/imaging/meta', acc.need, (req, res) => {
    const a = req.acct, ks = startKinds(a);
    res.json({ kinds: kinds.filter((k) => !k.removed).map((k) => Object.assign(kindLite(k), { canStart: ks.includes(k.id), offered: offered(k) })), formats: offeredFormats(a), custom: hasCustom(), canWrite: ks.length > 0 });
  });
  app.get('/api/p/imaging', acc.need, (req, res) => {
    const a = req.acct, q = String(req.query.q || '').toLowerCase().trim(), kind = String(req.query.kind || ''), date = String(req.query.date || '');
    let list = reports.filter((r) => canReadReport(a, r));
    if (kind) list = list.filter((r) => r.kind === kind);
    if (ymd(date)) list = list.filter((r) => r.date === date);
    if (q) list = list.filter((r) => `${r.name} ${r.hn || ''} ${r.phone || ''} ${r.referredBy || ''}`.toLowerCase().includes(q));
    res.json(list.slice(-300).reverse().map((r) => Object.assign(view(r), { canEdit: canEdit(a, r) })));
  });
  app.post('/api/p/imaging', writerAny, (req, res) => {
    const a = req.acct, b = req.body || {}, tpl = startable(String(b.template || ''));
    if (!tpl) return res.status(400).json({ error: 'Choose a report template' });
    const k = kindById(tpl.kind);
    if (!canStart(a, k.id)) return res.status(403).json({ error: NOPE });
    const start = TPL.blankOf(tpl);
    const r = { id: rid('IM'), kind: tpl.kind, template: tpl.id, name: '', age: '', sex: '', phone: '', referredBy: '', date: ctx.today(), fields: start.fields, findings: '', impression: start.impression, advice: start.advice || '',
      status: 'draft', reportedBy: acc.displayName(a), reportedByDoctorId: acc.isDoctor(a) ? a.doctorId : '', reportedByAccount: a.id, createdAt: now(), updatedAt: now(), amendments: [],
      kindName: k.name, kindCode: k.code, kindHeading: k.heading, tplSnap: snapOf(tpl) };
    const err = readBody(b, r);
    if (err) return res.status(400).json({ error: err });
    reports.push(r); save();
    res.json({ ok: true, report: r });
  });
  app.get('/api/p/imaging/:id', acc.need, (req, res) => {
    const r = reports.find((x) => x.id === req.params.id);
    if (!r || !canReadReport(req.acct, r)) return res.status(404).json({ error: 'Not found' });
    res.json({ report: r, canEdit: canEdit(req.acct, r), kindName: kindName(r) });
  });
  app.put('/api/p/imaging/:id', acc.need, (req, res) => {
    const r = reports.find((x) => x.id === req.params.id && !x.deletedAt);
    if (!r || !canReadReport(req.acct, r)) return res.status(404).json({ error: 'Not found' });
    if (r.status === 'final') return res.status(canAmend(req.acct, r) ? 409 : 403).json({ error: canAmend(req.acct, r) ? 'This report is final. Use “Amend” and give a reason.' : NOPE });
    if (!canDraft(req.acct, r)) return res.status(403).json({ error: NOPE });
    const err = readBody(req.body || {}, r);
    if (err) return res.status(400).json({ error: err });
    r.updatedAt = now(); save();
    res.json({ ok: true, report: r });
  });
  // a draft can be deleted (kept in the file, marked deleted; a final report never)
  app.delete('/api/p/imaging/:id', editable((a, r) => r.status === 'draft' && canDraft(a, r)), (req, res) => {
    const r = req.report;
    r.deletedAt = now(); r.deletedBy = acc.displayName(req.acct); r.updatedAt = r.deletedAt; save();
    audit(req.acct.email, 'report-draft-delete', `${r.id} ${r.kind} ${r.name}`);
    res.json({ ok: true });
  });
  function linkAccount(r) {
    if (r.accountId) return r.accountId;
    const m = String(r.age || '').match(/^(\d+)\s*(Y|yrs?|years?)?$/i);
    if (!m || !ctx.matchPatient) return '';
    const found = ctx.matchPatient(`${r.name} age ${m[1]}`, r.name, m[1]);
    return found.length === 1 ? found[0].id : '';
  }
  function tellPatient(r, amended) {
    if (!r.accountId || !ctx.notify) return;
    const what = r.kind === 'echo' ? 'echo (2D echocardiography)' : r.kind === 'usg' ? 'ultrasound (USG)' : kindName(r);
    ctx.notify({ users: [r.accountId] }, { title: amended ? `Your ${what} report was updated` : `Your ${what} report is ready`, body: `Your ${what} report of ${BS.date(r.date, 'en')} ${amended ? 'was amended' : 'is ready'}. You can view and download it as a PDF from your dashboard → Reports.`, link: '#/dashboard/reports' });
  }
  app.post('/api/p/imaging/:id/final', editable(draftOrFinal), (req, res) => {
    const r = req.report;
    if (r.status === 'final') return res.status(409).json({ error: 'Already final' });
    const err = readBody(req.body || {}, r);
    if (err) return res.status(400).json({ error: err });
    if (!clean(r.impression, 10)) return res.status(400).json({ error: 'Write the impression before finalising' });
    const a = req.acct;
    r.status = 'final'; r.finalAt = now(); r.updatedAt = r.finalAt;
    r.reportedBy = acc.displayName(a); r.reportedByAccount = a.id;
    if (!r.reportedByDoctorId && acc.isDoctor(a)) r.reportedByDoctorId = a.doctorId;
    r.accountId = linkAccount(r) || '';
    save();
    tellPatient(r, false);
    res.json({ ok: true, report: r, linkedToAccount: !!r.accountId });
  });
  app.post('/api/p/imaging/:id/amend', editable((a, r) => (r.status === 'final' ? canAmend(a, r) : canDraft(a, r))), (req, res) => {
    const r = req.report, b = req.body || {};
    if (r.status !== 'final') return res.status(400).json({ error: 'Only a final report is amended. Edit the draft instead.' });
    const reason = clean(b.reason, 300);
    if (reason.length < 3) return res.status(400).json({ error: 'Give the reason for the amendment' });
    const before = JSON.stringify(r);
    const err = readBody(b, r);
    if (err) { Object.assign(r, JSON.parse(before)); return res.status(400).json({ error: err }); }
    r.amendments = (r.amendments || []).concat([{ at: now(), by: acc.displayName(req.acct), reason }]);
    r.updatedAt = now();
    if (!r.accountId) r.accountId = linkAccount(r) || '';
    save();
    tellPatient(r, true);
    res.json({ ok: true, report: r });
  });
  app.get('/api/p/imaging/:id/pdf', acc.need, (req, res) => {
    const r = reports.find((x) => x.id === req.params.id);
    if (!r || !canReadReport(req.acct, r)) return res.status(404).json({ error: 'Not found' });
    if (!labpdf.PDFDocument) return res.type('text/plain').send('PDF library is not installed on the server.');
    res.type('application/pdf');
    res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${fileName(r)}"`);
    labpdf.ready.then(() => writePdf(res, r));
  });

  // ------------------------------------------------------------- Report formats (the Director)
  // Kinds (add, rename, PDF heading, code, default writers, switch off, remove when unused) and formats (add, edit,
  // copy a built-in one, duplicate, reorder, switch off, remove — kept for old reports; hide a built-in one).
  // Feature "reportFormats" gates /api/p/imaging/admin.
  const director = (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (acc.isDirector(req.acct) ? next() : res.status(403).json({ error: 'Only the Director can do this' }))); };
  const counts = () => { const o = {}; reports.forEach((r) => { if (!r.deletedAt) o[r.kind] = (o[r.kind] || 0) + 1; }); return o; };
  const fmtCounts = () => { const o = {}; reports.forEach((r) => { if (!r.deletedAt) o[r.template] = (o[r.template] || 0) + 1; }); return o; };
  function adminState() {
    const n = counts(), nf = fmtCounts();
    return {
      kinds: kinds.map((k) => Object.assign({}, k, { reports: n[k.id] || 0 })),
      formats: formats.map((f) => Object.assign({}, f, { reports: nf[f.id] || 0 })).sort((x, y) => (x.order || 0) - (y.order || 0)),
      builtins: TPL.templates.map((t) => ({ id: t.id, kind: t.kind, title: t.title, hidden: isHidden(t.id), reports: nf[t.id] || 0, measures: (t.measures || []).length, sections: (t.sections || []).length })),
      depts: deptList(), staffRoles: WRITER_ROLES.map((r) => ({ id: r, name: acc.ROLE_NAMES[r] || r })), limits: LIMITS,
      starters: Object.keys(STARTERS).map((id) => ({ id, name: STARTERS[id].name, taken: !!kindById(id) })),
    };
  }
  const by = (req) => acc.displayName(req.acct) || req.acct.email;
  app.get('/api/p/imaging/admin/state', director, (req, res) => res.json(adminState()));
  app.get('/api/p/imaging/admin/builtin/:id', director, (req, res) => { const t = TPL.byId(req.params.id); return t ? res.json(t) : res.status(404).json({ error: 'Not found' }); });
  function newFormat(kind, f, req, extra) {
    const order = formats.filter((x) => x.kind === kind).reduce((m, x) => Math.max(m, x.order || 0), 0) + 1;
    const rec = Object.assign({ id: rid('rf_'), kind }, f, { active: true, order }, extra || {}, { createdAt: now(), updatedAt: now(), by: by(req), version: 1 });
    formats.push(rec); saveFormats();
    audit(req.acct.email, 'report-format-add', `${rec.id} ${kind} ${rec.title}${rec.basedOn ? ` from:${rec.basedOn}` : ''}`);
    return rec;
  }
  app.post('/api/p/imaging/admin/kinds', director, (req, res) => {
    const b = req.body || {}, st = b.starter ? STARTERS[String(b.starter)] : null;
    if (b.starter && !st) return res.status(400).json({ error: 'Unknown starter' });
    const src = st ? { name: st.name, heading: st.heading, code: st.code, writers: { staffRoles: st.writers === 'radiology' ? ['radiology'] : [], depts: st.writers === 'radiology' ? radiologyDepts() : st.writers === 'heart' ? heartDepts() : st.writers === 'chest' ? chestDepts() : [] } } : b;
    const c = checkKind(Object.assign({ writers: { staffRoles: [], depts: [] } }, src), null, deptList().map((d) => d.id));
    if (c.error) return res.status(400).json(c);
    const id = st ? String(b.starter) : (KIND_ID.test(String(b.id || '')) ? String(b.id) : slug(c.kind.name).replace(/^[^a-z]+/, ''));
    if (!KIND_ID.test(id)) return res.status(400).json({ error: 'Use a name that starts with a letter (English letters), e.g. X-ray' });
    if (kindById(id)) return res.status(409).json({ error: kindById(id).removed ? 'A kind with this name was removed earlier; its id is not used again. Choose another name.' : 'This kind already exists' });
    if (kinds.some((k) => !k.removed && k.name.toLowerCase() === c.kind.name.toLowerCase())) return res.status(409).json({ error: 'A kind with this name already exists' });
    const k = Object.assign({ id }, c.kind, { active: true, builtin: false, createdAt: now(), updatedAt: now(), by: by(req) });
    kinds.push(k); saveKinds();
    audit(req.acct.email, 'report-kind-add', `${id} “${k.name}” writers:${k.writers.staffRoles.join(',') || '-'}/${k.writers.depts.join(',') || '-'}${st ? ' starter' : ''}`);
    let format = null;
    if (st) { const f = checkFormat(st.format, null); format = newFormat(id, f.format, req); }
    res.json({ ok: true, kind: k, format, state: adminState() });
  });
  app.patch('/api/p/imaging/admin/kinds/:id', director, (req, res) => {
    const k = kindById(req.params.id);
    if (!k || k.removed) return res.status(404).json({ error: 'Not found' });
    const c = checkKind(req.body || {}, k, deptList().map((d) => d.id));
    if (c.error) return res.status(400).json(c);
    if (c.kind.name && kinds.some((x) => x !== k && !x.removed && x.name.toLowerCase() === c.kind.name.toLowerCase())) return res.status(409).json({ error: 'A kind with this name already exists' });
    const was = JSON.stringify({ name: k.name, heading: k.heading, code: k.code, active: k.active, writers: k.writers });
    Object.assign(k, c.kind, { updatedAt: now(), by: by(req) });
    saveKinds();
    audit(req.acct.email, 'report-kind-change', `${k.id} ${was} → ${JSON.stringify({ name: k.name, heading: k.heading, code: k.code, active: k.active, writers: k.writers })}`);
    res.json({ ok: true, kind: k, state: adminState() });
  });
  app.delete('/api/p/imaging/admin/kinds/:id', director, (req, res) => {
    const k = kindById(req.params.id);
    if (!k || k.removed) return res.status(404).json({ error: 'Not found' });
    if (k.builtin) return res.status(400).json({ error: 'USG and Echo cannot be removed. Switch them off instead.' });
    if (counts()[k.id]) return res.status(409).json({ error: 'This kind has reports. Switch it off instead (the reports stay readable).' });
    k.removed = true; k.active = false; k.removedAt = now(); k.updatedAt = k.removedAt; k.by = by(req);
    formats.filter((f) => f.kind === k.id && !f.removed).forEach((f) => { f.removed = true; f.active = false; f.removedAt = now(); });
    saveKinds(); saveFormats();
    audit(req.acct.email, 'report-kind-remove', `${k.id} “${k.name}”`);
    res.json({ ok: true, state: adminState() });
  });
  app.post('/api/p/imaging/admin/formats', director, (req, res) => {
    const b = req.body || {}, k = kindById(String(b.kind || ''));
    if (!k || k.removed) return res.status(400).json({ error: 'Choose the kind of report' });
    const c = checkFormat(b.format || b, null);
    if (c.error) return res.status(400).json(c);
    res.json({ ok: true, format: newFormat(k.id, c.format, req), state: adminState() });
  });
  // copy a built-in format (to customise it) or duplicate one of the Director's own
  app.post('/api/p/imaging/admin/formats/copy', director, (req, res) => {
    const from = String((req.body || {}).from || ''), src = TPL.byId(from) || fmtById(from);
    if (!src || src.removed) return res.status(404).json({ error: 'Not found' });
    const base = JSON.parse(JSON.stringify(src));
    base.title = `${src.title} (${TPL.byId(from) ? 'customised' : 'copy'})`.slice(0, 100);
    (base.selects || []).forEach((x) => { if (x.options && !x.o) x.o = x.options; });
    const calcSrc = { calc: src.calc === 'echo' || (TPL.byId(from) && src.kind === 'echo') ? 'echo' : '' };
    const c = checkFormat(base, calcSrc);
    if (c.error) return res.status(400).json(c);
    res.json({ ok: true, format: newFormat(src.kind, c.format, req, { basedOn: from }), state: adminState() });
  });
  app.put('/api/p/imaging/admin/formats/:id', director, (req, res) => {
    const f = fmtById(req.params.id);
    if (!f || f.removed) return res.status(404).json({ error: 'Not found' });
    const c = checkFormat((req.body || {}).format || req.body, f);
    if (c.error) return res.status(400).json(c);
    ['doppler', 'valves'].forEach((k) => { delete f[k]; });
    Object.assign(f, c.format, { updatedAt: now(), by: by(req), version: (f.version || 1) + 1 });
    saveFormats();
    audit(req.acct.email, 'report-format-edit', `${f.id} v${f.version} ${f.title}`);
    res.json({ ok: true, format: f, state: adminState() });
  });
  app.patch('/api/p/imaging/admin/formats/:id', director, (req, res) => {
    const f = fmtById(req.params.id), b = req.body || {};
    if (!f || f.removed) return res.status(404).json({ error: 'Not found' });
    if (b.active !== undefined) { f.active = !!b.active; audit(req.acct.email, f.active ? 'report-format-on' : 'report-format-off', `${f.id} ${f.title}`); }
    if (b.move === -1 || b.move === 1) {
      const list = formats.filter((x) => x.kind === f.kind && !x.removed).sort((x, y) => (x.order || 0) - (y.order || 0));
      list.forEach((x, i) => { x.order = i + 1; });
      const i = list.indexOf(f), j = i + b.move;
      if (j >= 0 && j < list.length) { const o = list[j].order; list[j].order = f.order; f.order = o; audit(req.acct.email, 'report-format-move', `${f.id} ${b.move < 0 ? 'up' : 'down'}`); }
    }
    f.updatedAt = now(); saveFormats();
    res.json({ ok: true, format: f, state: adminState() });
  });
  app.delete('/api/p/imaging/admin/formats/:id', director, (req, res) => {
    const f = fmtById(req.params.id);
    if (!f || f.removed) return res.status(404).json({ error: 'Not found' });
    f.removed = true; f.active = false; f.removedAt = now(); f.updatedAt = f.removedAt; f.by = by(req); saveFormats();
    audit(req.acct.email, 'report-format-remove', `${f.id} ${f.title}`);
    res.json({ ok: true, state: adminState() });
  });
  app.post('/api/p/imaging/admin/builtin/:id', director, (req, res) => {
    const t = TPL.byId(req.params.id); if (!t) return res.status(404).json({ error: 'Not found' });
    const hide = !!(req.body || {}).hidden, i = hiddenBuiltins.findIndex((h) => h.id === t.id);
    if (hide && i < 0) hiddenBuiltins.push({ id: t.id, at: now(), by: by(req) });
    if (!hide && i >= 0) hiddenBuiltins.splice(i, 1);
    store.write('reportFormatsHidden', hiddenBuiltins);
    audit(req.acct.email, hide ? 'report-builtin-hide' : 'report-builtin-show', t.id);
    res.json({ ok: true, state: adminState() });
  });
  // Preview: a sample report (no patient) through the real PDF code, from the format as it is in the editor. Nothing
  // is saved: the format waits in memory for 10 minutes under a random token (only for the Director who asked).
  const previews = new Map();
  app.post('/api/p/imaging/admin/preview', director, (req, res) => {
    const b = req.body || {}, k = kindById(String(b.kind || ''));
    if (!k || k.removed) return res.status(400).json({ error: 'Choose the kind of report' });
    const prev = b.id ? fmtById(String(b.id)) : null;
    const c = checkFormat(b.format || {}, prev || (b.basedOn && (TPL.byId(b.basedOn) || {}).kind === 'echo' ? { calc: 'echo' } : null));
    if (c.error) return res.status(400).json(c);
    for (const [t, p] of previews) if (p.expires < Date.now()) previews.delete(t);
    if (previews.size > 50) previews.delete(previews.keys().next().value);
    const token = crypto.randomBytes(16).toString('hex');
    previews.set(token, { uid: req.acct.id, kind: k, format: Object.assign({ id: 'preview', kind: k.id, version: 0 }, c.format), expires: Date.now() + 10 * 60e3 });
    res.json({ ok: true, url: `api/p/imaging/admin/preview/${token}.pdf` });
  });
  app.get('/api/p/imaging/admin/preview/:token.pdf', director, (req, res) => {
    const p = previews.get(req.params.token);
    if (!p || p.uid !== req.acct.id || p.expires < Date.now()) return res.status(404).json({ error: 'This preview has expired. Press Preview PDF again.' });
    if (!labpdf.PDFDocument) return res.type('text/plain').send('PDF library is not installed on the server.');
    const t = p.format, start = TPL.blankOf(t), f = start.fields;
    (t.measures || []).concat(t.doppler || []).forEach((m) => { if (!m.fx) f[m.k] = '…'; });
    (t.sections || []).forEach((x) => { if (!f[`s_${x.k}`]) f[`s_${x.k}`] = '…'; });
    (t.selects || []).forEach((x) => { if (!f[x.k]) f[x.k] = x.o.find(Boolean) || ''; });
    const r = { id: 'SAMPLE', kind: p.kind.id, template: 'preview', name: 'Sample Patient', age: '40 Y', sex: 'Female', hn: 'NH-000000', referredBy: '—', date: ctx.today(), fields: f, findings: '',
      impression: start.impression || '…', advice: start.advice || '', status: 'draft', reportedBy: acc.displayName(req.acct), reportedByDoctorId: '', amendments: [],
      kindHeading: p.kind.heading, tplSnap: snapOf(t) };
    res.type('application/pdf'); res.set('Content-Disposition', 'inline; filename="preview.pdf"');
    labpdf.ready.then(() => writePdf(res, r, 'SAMPLE'));
  });

  // ------------------------------------------------------------- PDF
  // The built-in PDF fonts only have Western characters: write ≥ ≤ ′ in plain ASCII and drop what cannot print.
  // Nepali (Devanagari) is kept: labpdf.text() draws it with the Mukta font.
  const safe = (v) => String(v ?? '').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[′’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\u00ff–—•…×\u0900-\u097f\u200c\u200d]/g, '?');
  function headingOf(r) {
    if (r.kindHeading) return r.kindHeading;
    if (BUILTIN[r.kind]) return BUILTIN[r.kind].heading; // reports made before kinds existed print as they always did
    const k = kindById(r.kind); return (k && k.heading) || 'REPORT';
  }
  function writePdf(res, r0, mark) {
    const tpl0 = tplOf(r0) || { title: r0.template, measures: [], sections: [] };
    const deep = (o) => (Array.isArray(o) ? o.map(deep) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, deep(v)])) : typeof o === 'string' ? safe(o) : o);
    const r = deep(r0), tpl = deep(tpl0);
    const f = r.fields || {};
    const doc = new labpdf.PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: `${tpl.title} – ${r.name}`, Author: 'NIKO Hospital' } });
    doc.pipe(res);
    const T = (...a) => labpdf.text(doc, ...a);
    const blue = '#1f5fae', W = 511, L0 = 42;
    labpdf.letterhead(doc, C(), safe(headingOf(r0)));
    doc.fillColor('#000').fontSize(10).font('Helvetica');
    const y0 = 106;
    const left = [['Patient', r.name || '—'], ['Age / Sex', `${r.age || '—'}${r.sex ? ` / ${r.sex}` : ''}`]];
    if (r.hn) left.push(['Hospital no.', r.hn]);
    const right = [['Date', r.date ? `${BS.date(r.date, 'en')} BS` : ''], ['Referred by', r.referredBy || '—'], ['Report no.', r.id]];
    left.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, L0, y0 + i * 15, { continued: true }); T(` ${x[1]}`); });
    right.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, 310, y0 + i * 15, { continued: true, width: 243 }); T(` ${x[1]}`); });
    doc.y = y0 + Math.max(left.length, right.length) * 15 + 8;
    doc.moveTo(L0, doc.y).lineTo(L0 + W, doc.y).strokeColor('#d6e0ee').lineWidth(0.6).stroke();
    doc.moveDown(0.6);
    // labels typed by the Director may be Nepali: those go through labpdf.text(); English ones print exactly as before
    const bold = (s, x, y, o) => (labpdf.hasNepali(s) ? T(s, x, y, Object.assign({}, o, { bold: true })) : doc.font('Helvetica-Bold').text(s, x, y, o));
    doc.fillColor(blue).fontSize(12.5); bold(tpl.title.toUpperCase(), L0, doc.y, { width: W, align: 'center' });
    doc.moveDown(0.5);
    const room = (h) => { if (doc.y + h > 760) doc.addPage(); };
    function heading(t) { room(40); doc.moveDown(0.4); doc.fillColor(blue).font('Helvetica-Bold').fontSize(10.5).text(t.toUpperCase(), L0, doc.y, { width: W }); doc.moveDown(0.2); doc.fillColor('#000').font('Helvetica').fontSize(10); }
    function table(head, rows, cols) {
      if (!rows.length) return;
      const hdr = () => {
        room(40); const y = doc.y;
        doc.rect(L0, y, W, 17).fill('#eaf1fb'); doc.fillColor(blue).font('Helvetica-Bold').fontSize(9.5);
        head.forEach((t, i) => doc.text(t, cols[i] + 4, y + 4, { width: cols[i + 1] - cols[i] - 8 }));
        doc.y = y + 20; doc.fillColor('#000').font('Helvetica').fontSize(9.5);
      };
      hdr();
      rows.forEach((row) => {
        const h = Math.max(...row.map((c, i) => labpdf.heightOf(doc, c, { width: cols[i + 1] - cols[i] - 8, bold: i === 1 })));
        if (doc.y + h > 760) { doc.addPage(); hdr(); }
        const y = doc.y;
        row.forEach((c, i) => T(c, cols[i] + 4, y, { width: cols[i + 1] - cols[i] - 8, bold: i === 1 }));
        doc.y = y + h + 3;
        doc.moveTo(L0, doc.y - 2).lineTo(L0 + W, doc.y - 2).strokeColor('#e4e9f1').lineWidth(0.5).stroke();
      });
      doc.x = L0;
    }
    const mrows = (list) => (list || []).filter((m) => f[m.k]).map((m) => [m.l, f[m.k], m.u, m.ref]);
    const cols4 = [L0, 250, 350, 420, L0 + W];
    // the echo layout (M-mode / 2D, Doppler, valves) for templates that have Doppler or valves: the built-in echo
    // format and its copies
    if ((tpl.valves && tpl.valves.length) || (tpl.doppler && tpl.doppler.length)) {
      heading('M-mode / 2D measurements'); table(['Measurement', 'Value', 'Unit', 'Adult reference'], mrows(tpl.measures), cols4);
      if (mrows(tpl.doppler).length) { heading('Doppler'); table(['Measurement', 'Value', 'Unit', 'Adult reference'], mrows(tpl.doppler), cols4); }
      const vrows = (tpl.valves || []).map((v) => [v.l, f[`${v.k}_morph`] || '—', f[`${v.k}_sten`] || '—', f[`${v.k}_regur`] || '—']);
      heading('Valves'); table(['Valve', 'Morphology', 'Stenosis', 'Regurgitation'], vrows, [L0, 150, 360, 455, L0 + W]);
    } else if (mrows(tpl.measures).length) {
      heading('Measurements'); table(['Measurement', 'Value', 'Unit', 'Reference'], mrows(tpl.measures), cols4);
    }
    const sel = (tpl.selects || []).filter((x) => f[x.k]);
    const secs = (tpl.sections || []).filter((x) => f[`s_${x.k}`]);
    if (secs.length || sel.length || r.findings) {
      heading('Findings');
      sel.forEach((x) => { room(16); bold(`${x.l}: `, L0, doc.y, { continued: true, width: W }); T(f[x.k]); doc.moveDown(0.25); });
      secs.forEach((x) => { room(28); bold(`${x.l}: `, L0, doc.y, { continued: true, width: W }); T(f[`s_${x.k}`]); doc.moveDown(0.25); });
      if (r.findings) { room(28); doc.font('Helvetica-Bold').text('Other findings: ', L0, doc.y, { continued: true, width: W }); T(r.findings); }
    }
    if (r.impression) {
      heading('Impression');
      doc.fontSize(10.5); T(r.impression, L0, doc.y, { width: W, bold: true }); doc.font('Helvetica').fontSize(10);
    }
    if (r.advice) { heading('Advice'); T(r.advice, L0, doc.y, { width: W }); }
    // signature
    room(90); doc.moveDown(2.2);
    const d = r.reportedByDoctorId ? doctorById(r.reportedByDoctorId) : null;
    const sy = doc.y, sx = 340;
    doc.moveTo(sx, sy).lineTo(L0 + W, sy).strokeColor('#333').lineWidth(0.6).stroke();
    doc.fillColor('#000').fontSize(10); T(d ? d.name.en : r.reportedBy || '', sx, sy + 4, { width: L0 + W - sx, bold: true });
    doc.font('Helvetica').fontSize(9);
    if (d && d.degrees) doc.text(safe(d.degrees), sx, doc.y, { width: L0 + W - sx });
    if (d && d.title && d.title.en) doc.text(safe(d.title.en), sx, doc.y, { width: L0 + W - sx });
    if (d && d.nmc) doc.text(`NMC No. ${d.nmc}`, sx, doc.y, { width: L0 + W - sx });
    if (r.status === 'final' && r.finalAt) doc.fillColor('#555').text(`Finalised ${BS.when(r.finalAt, 'en')}`, sx, doc.y, { width: L0 + W - sx });
    doc.x = L0;
    if ((r.amendments || []).length) {
      doc.moveDown(1); room(30);
      doc.fillColor('#9b1c1c').font('Helvetica-Bold').fontSize(9).text('Amendments', L0, doc.y, { width: W });
      doc.font('Helvetica').fillColor('#333');
      r.amendments.forEach((x) => { room(14); T(`Amended on ${BS.when(x.at, 'en')} by ${x.by}: ${x.reason}`, L0, doc.y, { width: W }); });
    }
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (r.status !== 'final') { doc.save(); doc.rotate(-30, { origin: [300, 420] }).fontSize(90).fillColor('#e0e0e0').opacity(0.5).text(mark || 'DRAFT', 80, 380, { lineBreak: false }); doc.restore(); doc.opacity(1); }
      doc.page.margins.bottom = 0; // the footer sits below the text area; without this pdfkit starts a new page
      doc.fontSize(7.5).fillColor('#666').font('Helvetica').text(`This report was produced electronically by NIKO Hospital and is to be read with the clinical findings.${range.count > 1 ? `  Page ${i - range.start + 1} of ${range.count}` : ''}`, L0, 792, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  }

  const imagingApi = {
    // Phase 5: the patient's hospital record serves a final report to the patient whose register entry it belongs to
    byId(id) { const r = reports.find((x) => x.id === id && !x.deletedAt); return r ? Object.assign(view(r), { status: r.status }) : null; },
    sendPdf(res, id) {
      const r = reports.find((x) => x.id === id);
      res.set('Cache-Control', 'private, no-store'); res.type('application/pdf');
      res.set('Content-Disposition', `inline; filename="${fileName(r)}"`);
      labpdf.ready.then(() => writePdf(res, r));
    },
    forPatient(hpatientId, finalOnly) { return liveReports().filter((r) => r.hpatientId === hpatientId && (!finalOnly || r.status === 'final')).slice().reverse().map(view); },
    // the reports of one hospital patient that this person may read (the patient record timeline)
    forPatientFor(hpatientId, a) { return liveReports().filter((r) => r.hpatientId === hpatientId && canReadReport(a, r)).slice().reverse().map(view); },
    readsAny(a) { return readsFinals(a); },
    countForDate(date) {
      const l = liveReports().filter((r) => r.date === date), by = {};
      l.forEach((r) => { by[r.kind] = (by[r.kind] || 0) + 1; });
      return { total: l.length, final: l.filter((r) => r.status === 'final').length, usg: by.usg || 0, echo: by.echo || 0,
        kinds: Object.keys(by).map((id) => ({ id, name: kindName({ kind: id, kindName: (l.find((r) => r.kind === id) || {}).kindName }), count: by[id] })), custom: hasCustom() };
    },
    overview(a) {
      const all = acc.seesAll(a), drafts = liveReports().filter((r) => r.status === 'draft');
      const mine = drafts.filter((r) => all || r.reportedByAccount === a.id || (!acc.isDoctor(a) && writes(a, kindById(r.kind))));
      if (!all && !writesAnyKind(a) && !mine.length) return {};
      return { imagingDrafts: mine.length };
    },
    canWrite, canReadReport, canStart, kindName,
  };
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push(imagingApi.overview);
  return imagingApi;
}

module.exports = { mount, imagingStaff, cleanFields, checkFormat, snapOf, tplOf };
