// Lab portal (Phase 6): the hospital's own laboratory information system at /lab.html and /api/l/*.
// This file holds what every part shares — stores, roles, the audit log — and the masters (tests, parameters,
// reference ranges, profiles / packages, specimens, containers, departments, referring doctors, signatories, report
// settings, antibiotic panels). The work itself is in lis-orders.js (intake, samples, inbound sources), lis-results.js
// (results, verification, analyzers), lis-report.js (PDF, QR verification, delivery), lis-b2b.js (clients, riders,
// statements, outsourcing, commission) and lis-qc.js (QC, stock, logs, dashboard and MIS reports).
// Who: lab staff (active "lab" staff accounts) and the Director / owner. Finer lab roles per account (`labRoles`, set by
// the Director in People & access): reception, phlebotomy, technician, verifier, lab-admin, rider. A lab account with
// no labRoles has reception + phlebotomy + technician; verifying needs "verifier", masters need "lab-admin"; the
// Director and owner have every role. Clients / centres (staff type "labclient") and riders (staff type "rider") only
// reach their own desk routes (/api/l/client/*, /api/l/rider/*), never the lab's.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const store = require('./store');
const acc = require('./accounts');
const core = require('./lis-core');
const STARTER = require('../content/lis-starter');
const { MARGIN_MAX } = require('./lis-pad'); // one set of margin limits for settings, layout and print designs

const LAB_ROLES = ['reception', 'phlebotomy', 'technician', 'verifier', 'lab-admin', 'rider'];
const DEFAULT_ROLES = ['reception', 'phlebotomy', 'technician'];
const LAYOUTS = ['table', 'culture', 'narrative'];
const TYPES = ['num', 'text', 'choice', 'formula'];
const AUDIT = path.join(store.DATA_DIR, 'lis-audit.log');
const SETTINGS = { allowSelfVerify: true, qcGate: 'warn', letterhead: true, marginTop: 0, marginBottom: 0, footerNote: 'Results relate only to the sample tested. Please correlate clinically.', showQr: true, showMethod: false, linkDays: 14, sendToDoctor: true, autoNotify: true };

const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f<>]/g, ' ').trim().slice(0, max);
// Clinical text keeps < and > ("< 5.7 normal", a result "<0.5", "> 10^5 CFU/mL"); every page escapes it when shown.
const text = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const nepalDay = (iso) => new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10);
const P = (x) => Math.round((Number(x) || 0) * 100 + 1e-7);
const R = (p) => Math.round(p) / 100;
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
// Report interpretation of a test (printed under its results): plain text, line breaks and blank-line paragraphs kept.
const INTERP_MAX = 6000;
const interpText = (s) => text(String(s ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n'), INTERP_MAX);
const csv = (head, rows) => `﻿${[head.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n')}`;

function labStaff(a) { return acc.seesAll(a) || acc.activeStaff(a, 'lab'); }
function labRoles(a) {
  if (acc.seesAll(a)) return LAB_ROLES.slice();
  if (acc.activeStaff(a, 'lab')) return Array.isArray(a.labRoles) && a.labRoles.length ? a.labRoles.filter((r) => LAB_ROLES.includes(r)) : DEFAULT_ROLES.slice();
  if (acc.activeStaff(a, 'rider')) return ['rider'];
  return [];
}
function can(a, role) { return labRoles(a).includes(role); }
// Lab results may be read by doctors, nurses and lab staff; counter / management only see that a report exists.
function clinicalReader(a) { return labStaff(a) || acc.activeStaff(a, 'doctor') || acc.activeStaff(a, 'nursing'); }

function mount(app, ctx) {
  const S = {
    tests: store.read('lisTests', []), panels: store.read('lisPanels', []), masters: store.read('lisMasters', {}), clients: store.read('lisClients', []),
    orders: store.read('lisOrders', []), seq: store.read('lisSeq', { fy: {}, inv: {} }), analyzers: store.read('lisAnalyzers', []), pickups: store.read('lisPickups', []),
    batches: store.read('lisBatches', []), invoices: store.read('lisInvoices', []), qc: store.read('lisQc', { materials: [], runs: [], eqa: [] }), stock: store.read('lisStock', { items: [], lots: [], moves: [], equipment: [], logs: [] }),
    logs: store.read('lisLogs', { nc: [], temps: [], payouts: [] }), keys: store.read('lisKeys', {}),
  };
  const STORE_NAMES = { tests: 'lisTests', panels: 'lisPanels', masters: 'lisMasters', clients: 'lisClients', orders: 'lisOrders', seq: 'lisSeq', analyzers: 'lisAnalyzers', pickups: 'lisPickups', batches: 'lisBatches', invoices: 'lisInvoices', qc: 'lisQc', stock: 'lisStock', logs: 'lisLogs', keys: 'lisKeys' };
  const save = (k) => store.write(STORE_NAMES[k], S[k]);
  if (!S.keys.hmac) { S.keys.hmac = crypto.randomBytes(32).toString('hex'); save('keys'); }
  const M = S.masters;
  ['specimens', 'containers', 'departments', 'groups', 'units', 'outsideDoctors', 'signatories', 'antibiotics', 'canned', 'findings'].forEach((k) => { if (!Array.isArray(M[k])) M[k] = []; });
  if (!isObj(M.narrative)) M.narrative = {};
  M.settings = Object.assign({}, SETTINGS, isObj(M.settings) ? M.settings : {});
  // Owner's decision (Dec 2026): one person may enter and verify a report. Switched on once for existing data; the lab
  // admin can still switch it off in Masters → Settings, and that choice then stays.
  if (!M.settings.selfVerifyDefaultApplied) { M.settings.allowSelfVerify = true; M.settings.selfVerifyDefaultApplied = true; save('masters'); }

  function audit(who, action, id, detail) {
    const line = [now(), String(who || '-').replace(/\s+/g, ' '), action, id || '', String(detail || '').replace(/[\t\r\n]+/g, ' ').slice(0, 600)].join('\t');
    fs.appendFile(AUDIT, `${line}\n`, () => { /* never block the lab */ });
  }
  const whoOf = (a) => (a ? a.email || acc.displayName(a) : '-');
  const today = () => ctx.today();
  // req.labGrant: the lab admin's permission matrix (lis-perms.js, feature labPerms) gave this person's role the action
  // this route belongs to, so the usual role rule is passed over for this one request.
  function guard(test, msg) {
    return (req, res, next) => {
      res.set('Cache-Control', 'private, no-store');
      acc.need(req, res, () => (test(req.acct) || (req.labGrant && labStaff(req.acct)) ? next() : res.status(403).json({ error: msg || 'Not allowed in the lab portal' })));
    };
  }
  // The permission matrix (lis-perms.js) checks every /api/l request before its route; it is filled in after the
  // routes are mounted, so this front gate only calls it once it is there.
  const permsHook = { gate: null };
  app.use('/api/l', (req, res, next) => (permsHook.gate ? permsHook.gate(req, res, next) : next()));
  const G = {
    lab: guard(labStaff, 'Only lab staff can do this.'),
    role: (r, msg) => guard((a) => labStaff(a) && can(a, r), msg || `This needs the lab role “${r}”.`),
    any: (roles, msg) => guard((a) => labStaff(a) && roles.some((r) => can(a, r)), msg || `This needs one of the lab roles: ${roles.join(', ')}.`),
    admin: guard((a) => labStaff(a) && can(a, 'lab-admin'), 'Only the lab admin (or the Director / owner) can change the lab masters.'),
  };
  const priv = multer({
    storage: multer.diskStorage({ destination: ctx.privateDir, filename: (req, f, cb) => cb(null, `lis-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${{ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' }[f.mimetype] || ''}`) }),
    limits: { fileSize: 10 * 1024 * 1024, files: 5 },
    fileFilter: (req, f, cb) => cb(null, /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mimetype)),
  });
  function sendPrivate(res, f, download) {
    if (!f || !/^[\w.-]+$/.test(f.file || '')) return res.status(404).json({ error: 'Not found' });
    res.set('Cache-Control', 'private, no-store'); res.set('X-Content-Type-Options', 'nosniff');
    res.type(f.type || 'application/octet-stream');
    if (download) res.attachment(f.name || f.file);
    res.sendFile(path.join(ctx.privateDir, f.file));
  }

  // ------------------------------------------------------- test master
  const testById = (id) => S.tests.find((t) => t.id === id);
  const testByCode = (code) => S.tests.find((t) => t.code === String(code || '').toUpperCase());
  const panelById = (id) => S.panels.find((p) => p.id === id);
  function priceRow(id) { return id && ctx.billing ? ctx.billing.prices().find((x) => x.id === id) : null; }
  function priceOf(x) { const r = priceRow(x.priceId); return r && r.price != null ? r.price : null; }
  // Keep the billing price list row (category Lab) in step with the test / panel: one row each, matched by its id.
  function linkPrice(x, price, by) {
    if (!ctx.billing || !ctx.billing.upsertPrice) return;
    const r = ctx.billing.upsertPrice({ id: x.priceId, code: x.priceCode || `LAB-${x.code}`, name: x.name, category: 'Lab', price, active: x.active !== false }, by);
    if (r) { x.priceId = r.id; x.priceCode = r.code; }
  }
  function readParam(b, known) {
    const p = { id: clean(b.id, 20) || rid('PA'), code: clean(b.code, 12).toUpperCase().replace(/[^A-Z0-9_]/g, ''), name: clean(b.name, 80), unit: clean(b.unit, 24), type: TYPES.includes(b.type) ? b.type : 'num' };
    if (!p.code || !p.name) return { error: 'Every parameter needs a code (letters / numbers) and a name' };
    const dec = Number(b.dec); p.dec = Number.isInteger(dec) && dec >= 0 && dec <= 4 ? dec : 1;
    p.choices = (Array.isArray(b.choices) ? b.choices : String(b.choices || '').split(/[|\n]/)).map((x) => text(x, 40)).filter(Boolean).slice(0, 30);
    p.normal = (Array.isArray(b.normal) ? b.normal : String(b.normal || '').split(/[|\n]/)).map((x) => text(x, 40)).filter(Boolean).slice(0, 30);
    if (p.type === 'choice' && !p.choices.length) return { error: `“${p.name}”: a choice list needs its answers` };
    p.formula = p.type === 'formula' ? clean(b.formula, 400) : '';
    p.normalText = text(b.normalText, 160); p.group = clean(b.group, 30); p.default = clean(b.default, 20);
    ['critLow', 'critHigh', 'deltaPct', 'deltaDays'].forEach((k) => { const s = String(b[k] ?? '').trim(); p[k] = s === '' || !Number.isFinite(Number(s)) ? '' : Number(s); });
    p.reviewNeeded = !!b.reviewNeeded; p.hidden = !!b.hidden;
    p.ranges = (Array.isArray(b.ranges) ? b.ranges : []).slice(0, 30).filter(isObj).map((r) => {
      const n = (v) => { const s = String(v ?? '').trim(); return s === '' || !Number.isFinite(Number(s)) ? '' : Number(s); };
      return { sex: ['M', 'F'].includes(core.sexCode(r.sex)) ? core.sexCode(r.sex) : '', ageFrom: n(r.ageFrom), ageTo: n(r.ageTo), ageUnit: ['D', 'M', 'Y'].includes(r.ageUnit) ? r.ageUnit : 'Y', low: n(r.low), high: n(r.high), text: text(r.text, 80), preg: !!r.preg };
    }).filter((r) => r.low !== '' || r.high !== '' || r.text);
    if (known) known.add(p.code);
    return { p };
  }
  function readTest(b, cur) {
    const t = Object.assign({}, cur || {});
    t.code = clean(b.code ?? t.code, 16).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    t.name = clean(b.name ?? t.name, 120); t.short = clean(b.short ?? t.short, 20) || t.code;
    if (!t.code || t.name.length < 2) return { error: 'The test needs a code and a name' };
    if (S.tests.some((x) => x.code === t.code && (!cur || x.id !== cur.id)) || S.panels.some((x) => x.code === t.code)) return { error: `Code ${t.code} is already used` };
    const depts = M.departments.length ? M.departments : STARTER.DEPARTMENTS;
    t.dept = depts.includes(b.dept ?? t.dept) ? (b.dept ?? t.dept) : 'Other';
    ['specimen', 'container', 'method', 'volume'].forEach((k) => { t[k] = clean(b[k] ?? t[k], 60); });
    t.group = clean(b.group ?? t.group, 60); // test group (entry filter, print grouping); list M.groups
    // MediMaster's category and service type (free words, suggested from the tests already set up)
    t.category = clean(b.category ?? t.category, 60); t.serviceType = clean(b.serviceType ?? t.serviceType, 60);
    // Test Approver Setup: who signs this test's report; when set, these replace the department signatories
    if (b.approvers !== undefined || !Array.isArray(t.approvers)) t.approvers = [...new Set((Array.isArray(b.approvers ?? t.approvers) ? (b.approvers ?? t.approvers) : []).map(String))].filter((id) => M.signatories.some((x) => x.id === id)).slice(0, 4);
    t.notes = text(b.notes ?? t.notes, 1500);
    // interpretation printed on the report under this test's results (MediMaster's Test_Remarks / Test_Comments), and
    // a switch to leave it off; t.interpFromMM (lis-mm-masters.js) is the hash of the text MediMaster put there
    t.interp = interpText(b.interp ?? t.interp); t.interpOff = !!(b.interpOff ?? t.interpOff);
    t.reportable = clean(b.reportable ?? t.reportable, 20);
    const tat = Number(b.tat ?? t.tat); t.tat = tat > 0 && tat < 2000 ? tat : 24;
    t.fasting = !!(b.fasting ?? t.fasting); t.active = (b.active ?? t.active) !== false;
    t.layout = LAYOUTS.includes(b.layout ?? t.layout) ? (b.layout ?? t.layout) : 'table';
    t.template = clean(b.template ?? t.template, 20);
    t.outsource = clean(b.outsource ?? t.outsource, 20); // default partner (lisClients id of type outsource)
    const ord = Number(b.order ?? t.order); t.order = Number.isFinite(ord) ? ord : 999;
    if (b.params !== undefined || !cur) {
      const known = new Set(), params = [];
      for (const x of (Array.isArray(b.params) ? b.params : []).slice(0, 60)) { const r = readParam(x || {}, known); if (r.error) return r; params.push(r.p); }
      if (new Set(params.map((p) => p.code)).size !== params.length) return { error: 'Two parameters have the same code' };
      // formulas may use this test's codes, any other test's codes (same order), AGE, FEMALE and MALE
      const all = new Set(['AGE', 'FEMALE', 'MALE', ...known]); S.tests.forEach((x) => (x.params || []).forEach((p) => all.add(p.code)));
      for (const p of params.filter((q) => q.type === 'formula')) { const e = core.checkFormula(p.formula, all); if (e) return { error: `${p.name}: ${e}` }; }
      if (t.layout === 'table' && !params.length) return { error: 'Add at least one parameter (or choose the culture / narrative layout)' };
      t.params = params;
    }
    return { t };
  }
  function testView(t, full) {
    const v = { id: t.id, code: t.code, name: t.name, short: t.short, adhoc: !!t.adhoc, dept: t.dept, group: t.group || '', category: t.category || '', serviceType: t.serviceType || '', approvers: t.approvers || [], specimen: t.specimen, container: t.container, tat: t.tat, fasting: t.fasting, layout: t.layout, active: t.active !== false, price: priceOf(t), priceId: t.priceId || '', outsource: t.outsource || '', order: t.order, template: t.template || '', reportable: t.reportable || '' };
    if (full) Object.assign(v, { method: t.method, volume: t.volume, notes: t.notes, interp: t.interp || '', interpOff: !!t.interpOff, interpFromMM: !!t.interpFromMM, params: t.params, reviewNeeded: (t.params || []).some((p) => p.reviewNeeded), contentId: t.contentId || '' });
    else v.params = (t.params || []).map((p) => ({ code: p.code, name: p.name, unit: p.unit, type: p.type, choices: p.choices, dec: p.dec, group: p.group, default: p.default, hidden: !!p.hidden, formula: p.formula }));
    return v;
  }
  function panelView(p) { return { id: p.id, code: p.code, name: p.name, title: p.title || '', kind: p.kind, tests: p.tests, lines: p.lines || [], discount: p.discount || 0, gross: p.lines && p.lines.length ? panelNet(p).gross : null, net: p.lines && p.lines.length ? panelNet(p).net : null, price: priceOf(p), priceId: p.priceId || '', active: p.active !== false }; }
  // Test Package as MediMaster sets it up: each test with its rate and discount (Rs), less a package discount → net.
  function panelNet(p) {
    const gross = (p.lines || []).reduce((s, l) => s + P(l.rate), 0), lineDisc = (p.lines || []).reduce((s, l) => s + P(l.disc), 0);
    return { gross: R(gross), lineDisc: R(lineDisc), net: R(Math.max(0, gross - lineDisc - P(p.discount || 0))) };
  }
  // what a test of the package is worth inside it (its line net, before the package discount is shared out)
  const lineNet = (p, testId) => { const l = (p.lines || []).find((x) => x.testId === testId); return l ? Math.max(0, P(l.rate) - P(l.disc)) : null; };

  // ---------------------------------------------------- the first time
  // Starter tests (content/lis-starter.js) + every other test of the website's lab list as a one-result test, linked to
  // the billing price list rows the price list already made for them (LAB-<website id>); profiles from "full panel" rows.
  function ensureSeed() {
    if (S.seq.seeded) return;
    const c = ctx.content() || {}, site = (c.lab && Array.isArray(c.lab.tests) ? c.lab.tests : []).filter((x) => x && x.visible !== false);
    const st = STARTER.expand();
    const prices = ctx.billing ? ctx.billing.prices() : [];
    const byCode = (code) => prices.find((x) => x.code === code);
    const siteRow = (cid) => { const s = site.find((x) => x.id === cid); if (!s) return null; return { s, row: byCode(`LAB-${String(s.id).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24)}`) }; };
    const used = new Set();
    if (!M.departments.length) M.departments = st.departments;
    if (!M.containers.length) M.containers = st.containers;
    if (!M.specimens.length) M.specimens = ['Whole blood', 'Serum', 'Citrated plasma', 'Fluoride plasma', 'Capillary blood', 'Urine', 'Urine (mid-stream)', 'Stool', 'Sputum', 'Swab / pus', 'Blood (culture bottle)', 'Cervical smear', 'Aspirate', 'Tissue', 'Body fluid', 'CSF'];
    if (!M.antibiotics.length) M.antibiotics = st.antibiotics.map((x) => ({ id: rid('AB'), name: x.name, list: x.list }));
    if (!M.canned.length) M.canned = st.canned;
    M.narrative = Object.assign({}, st.narrative, M.narrative);
    st.tests.forEach((x) => {
      const t = Object.assign({ id: rid('T'), active: true, createdAt: now() }, x);
      const sr = x.contentId ? siteRow(x.contentId) : null;
      if (sr) { used.add(x.contentId); if (sr.row) { t.priceId = sr.row.id; t.priceCode = sr.row.code; } t.fasting = t.fasting || !!sr.s.fasting; }
      if (!t.priceId) linkPrice(t, null, 'Lab portal set up');
      S.tests.push(t);
    });
    let order = 1000;
    site.forEach((s) => {
      if (used.has(s.id) || /full panel/i.test(s.name)) return;
      const code = String(s.id).toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 10) || rid('X').toUpperCase();
      if (S.tests.some((x) => x.code === code)) return;
      const micro = /culture|stain|koh|mantoux/i.test(`${s.name} ${s.category}`);
      const t = { id: rid('T'), code, name: s.name, short: code.slice(0, 8), dept: /hormone|thyroid|fertility|vitamin|tumour/i.test(s.category) ? 'Hormones' : /serolog|arthritis|autoimm/i.test(s.category) ? 'Serology/Immunology' : micro ? 'Microbiology' : /haemat/i.test(s.category) ? 'Haematology' : /urine|stool/i.test(s.category) ? 'Clinical pathology' : 'Biochemistry',
        specimen: /urine/i.test(s.sample) ? 'Urine' : /stool/i.test(s.sample) ? 'Stool' : s.sample && !/blood/i.test(s.sample) ? clean(s.sample, 40) : 'Serum', container: /urine/i.test(s.sample) ? 'Urine container' : /stool/i.test(s.sample) ? 'Stool container' : /blood/i.test(s.sample) ? 'Gel SST (yellow)' : 'Sterile container',
        tat: 24, fasting: !!s.fasting, layout: 'table', method: '', volume: '', notes: '', order: order += 10, active: true, contentId: s.id, createdAt: now(),
        params: [{ id: rid('PA'), code: code.slice(0, 12), name: s.name, unit: '', dec: 2, type: 'num', ranges: [], choices: [], normal: [], formula: '', normalText: '', critLow: '', critHigh: '', deltaPct: '', deltaDays: '', default: '', group: '', reviewNeeded: true }] };
      if (micro) t.params[0].type = 'text';
      const sr = siteRow(s.id); if (sr && sr.row) { t.priceId = sr.row.id; t.priceCode = sr.row.code; } else linkPrice(t, Number(s.price) > 0 ? Number(s.price) : null, 'Lab portal set up');
      S.tests.push(t);
    });
    st.profiles.forEach((p) => {
      const tests = p.tests.map((code) => (testByCode(code) || {}).id).filter(Boolean);
      const x = { id: rid('PN'), code: p.code, name: p.name, kind: 'profile', tests, active: true, createdAt: now() };
      const sr = p.contentId ? siteRow(p.contentId) : null;
      if (sr && sr.row) { x.priceId = sr.row.id; x.priceCode = sr.row.code; } else linkPrice(x, null, 'Lab portal set up');
      S.panels.push(x);
    });
    // health check-up packages of the website: tests found by name; the doctor consultation is not a lab test
    (c.packages || []).forEach((pk) => {
      const ids = [];
      (pk.tests || []).forEach((name) => { const m = matchText(String(name)); m.tests.forEach((id) => { if (!ids.includes(id)) ids.push(id); }); });
      if (ids.length < 2) return;
      const x = { id: rid('PN'), code: `PKG-${String(pk.id || '').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 10)}`, name: `${(pk.name && pk.name.en) || pk.id} (package)`, kind: 'package', tests: ids, active: true, createdAt: now() };
      linkPrice(x, Number(String(pk.price || '').replace(/[^\d.]/g, '')) > 0 ? Number(String(pk.price).replace(/[^\d.]/g, '')) : null, 'Lab portal set up');
      S.panels.push(x);
    });
    S.seq.seeded = now();
    save('tests'); save('panels'); save('masters'); save('seq');
  }

  // Fuzzy match of free text (an OPD order "CBC, FBS, lipid", a package line "Kidney function (urea, creatinine)") to
  // tests and profiles: exact code / short name / name, then known aliases, then words. Returns { tests, panels, unmatched }.
  const ALIAS = { 'blood sugar fasting': 'FBS', 'fasting blood sugar': 'FBS', 'fasting sugar': 'FBS', fbs: 'FBS', 'pp sugar': 'PPBS', ppbs: 'PPBS', 'post prandial': 'PPBS', rbs: 'RBS', 'random sugar': 'RBS', 'random blood sugar': 'RBS',
    'complete blood count': 'CBC', 'blood count': 'CBC', hemogram: 'CBC', haemogram: 'CBC', tc: 'TLC', dc: 'CBC', 'tc dc': 'CBC', hb: 'HB', hemoglobin: 'HB', haemoglobin: 'HB', 'kidney function': 'RFT', 'renal function': 'RFT', kft: 'RFT', rft: 'RFT',
    'liver function': 'LFT', lft: 'LFT', 'thyroid function': 'TFT', tft: 'TFT', 'lipid profile': 'LIPID', lipid: 'LIPID', cholesterol: 'CHOL', 'urine routine': 'URE', 'urine re': 'URE', 'urine r e': 'URE', 'urine rme': 'URE', ure: 'URE', 'u re': 'URE',
    'stool routine': 'SRE', 'stool re': 'SRE', 'stool r e': 'SRE', 'urine culture': 'UCS', 'urine c s': 'UCS', widal: 'WIDAL', typhoid: 'WIDAL', 'blood group': 'BG', 'blood grouping': 'BG', esr: 'ESR', crp: 'CRP', 'ra factor': 'RA', ra: 'RA', aso: 'ASO', 'uric acid': 'UA',
    hba1c: 'HBA1C', 'hb a1c': 'HBA1C', 'sodium': 'NA', 'potassium': 'K', 'na k': 'NA', electrolytes: 'NA', creatinine: 'CREA', 'serum creatinine': 'CREA', urea: 'UREA', 'blood urea': 'UREA', 'urine microalbumin': 'URINEMICRO', mp: 'MP', malaria: 'MP', dengue: 'DENGUE',
    hbsag: 'HBSAG', hiv: 'HIV', hcv: 'HCV', vdrl: 'VDRL', upt: 'UPT', 'pregnancy test': 'UPT', 'urine pregnancy': 'UPT', afb: 'AFB', 'sputum afb': 'AFB', 'pt inr': 'PTINR', inr: 'PTINR', 'pt': 'PTINR', aptt: 'APTT', 'bt ct': 'BT', calcium: 'CA', amylase: 'AMY', 'trop i': 'TROPI', troponin: 'TROPI',
    'vitamin d': 'VITD', 'vit d': 'VITD', b12: 'B12', 'vitamin b12': 'B12', psa: 'PSA', tsh: 'TSH', t3: 'T3', t4: 'T4', 'sgpt': 'SGPT', alt: 'SGPT', sgot: 'SGOT', ast: 'SGOT', alp: 'ALP', bilirubin: 'BIL', albumin: 'ALB', 'fasting pp blood sugar': 'DIAB', 'fasting pp': 'DIAB', 'diabetic profile': 'DIAB', 'fever panel': 'FEVER', pbs: 'PBS', 'peripheral smear': 'PBS', fnac: 'FNAC', biopsy: 'HPE', histopathology: 'HPE', pap: 'PAP', 'pap smear': 'PAP' };
  const normT = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function matchOne(tok) {
    const n = normT(tok);
    if (!n) return null;
    const byCode = (code) => { const p = S.panels.find((x) => x.code === code && x.active !== false); if (p) return { panel: p.id }; const t = testByCode(code); return t && t.active !== false ? { test: t.id } : null; };
    const up = n.toUpperCase().replace(/\s+/g, '');
    let m = byCode(up); if (m) return m;
    const act = S.tests.filter((t) => t.active !== false), pnl = S.panels.filter((p) => p.active !== false);
    const t1 = act.find((t) => normT(t.name) === n || normT(t.short) === n); if (t1) return { test: t1.id };
    const p1 = pnl.find((p) => normT(p.name) === n); if (p1) return { panel: p1.id };
    if (ALIAS[n]) { m = byCode(ALIAS[n]); if (m) return m; }
    const keys = Object.keys(ALIAS).filter((k) => k.length > 3 && ` ${n} `.includes(` ${k} `)).sort((a, b) => b.length - a.length);
    for (const k of keys) { m = byCode(ALIAS[k]); if (m) return m; }
    const t2 = act.find((t) => normT(t.name).length > 3 && (n.includes(normT(t.name)) || normT(t.name).startsWith(n))); if (t2 && n.length >= 3) return { test: t2.id };
    return null;
  }
  function matchText(text, rows) {
    const out = { tests: [], panels: [], unmatched: [] };
    const add = (m, tok) => { if (!m) { if (tok && !out.unmatched.includes(tok)) out.unmatched.push(tok); return; } if (m.test && !out.tests.includes(m.test)) out.tests.push(m.test); if (m.panel && !out.panels.includes(m.panel)) out.panels.push(m.panel); };
    const toks = String(text || '').split(/[,;\n+/]+|\band\b/i).map((x) => clean(x, 80)).filter(Boolean);
    const panels = [...new Set((rows || []).map((r) => r.panel).filter((p) => p && p !== 'Lab'))];
    panels.forEach((p) => add(matchOne(p), p));
    toks.forEach((tok) => { if (panels.some((p) => normT(p) === normT(tok))) return; const inner = /\(([^)]+)\)/.exec(tok); const m = matchOne(tok.replace(/\(.*\)/, '')) || (inner ? null : matchOne(tok)); if (m) add(m); else if (inner) inner[1].split(/,|\band\b/).forEach((x) => add(matchOne(x), clean(x, 60))); else add(null, tok); });
    return out;
  }

  // ------------------------------------------------------------- routes: who am I
  function clientOf(a) {
    if (!acc.activeStaff(a, 'labclient')) return null;
    return S.clients.find((c) => c.active !== false && (c.accountIds || []).includes(a.id)) || null;
  }
  app.get('/api/l/me', acc.need, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const a = req.acct, cl = clientOf(a), roles = labRoles(a);
    if (!labStaff(a) && !cl && !roles.includes('rider')) return res.status(403).json({ error: acc.activeStaff(a, 'labclient') ? 'Your client account is not linked to a collection centre yet. The lab admin links it.' : 'The lab portal is for lab staff, riders and the lab’s client centres.', pending: a.type === 'staff' && a.status !== 'active' });
    if (labStaff(a)) ensureSeed();
    res.json({ me: { id: a.id, name: acc.displayName(a), email: a.email }, roles, lab: labStaff(a), client: cl ? { id: cl.id, name: cl.name, code: cl.code } : null, rider: roles.includes('rider'), today: today(), settings: labStaff(a) ? M.settings : undefined, perms: labStaff(a) && L.permMap ? L.permMap(a) : undefined,
      hospital: hospitalInfo() });
  });
  function hospitalInfo() { const h = ctx.content().hospital || {}; return { name: (h.name && h.name.en) || 'NIKO Hospital Pvt. Ltd.', address: (h.address && h.address.en) || 'Hetauda-2, Makawanpur', phone: h.phone24 || '', logo: 'img/logo.png' }; }
  app.get('/api/l/meta', G.lab, (req, res) => {
    ensureSeed();
    const docs = ctx.doctors().filter((d) => d.visible !== false).map((d) => ({ id: d.id, name: d.name.en }));
    res.json({ today: today(), tests: S.tests.filter((t) => t.active !== false || req.query.all).map((t) => testView(t)), panels: S.panels.filter((p) => p.active !== false || req.query.all).map(panelView),
      departments: M.departments, units: M.units, categories: [...new Set(S.tests.map((t) => t.category).filter(Boolean))].sort(), serviceTypes: [...new Set(S.tests.map((t) => t.serviceType).filter(Boolean))].sort(), groups: [...new Set(M.groups.concat(S.tests.map((t) => t.group).filter(Boolean)))].sort(), specimens: M.specimens, containers: M.containers, doctors: docs, outsideDoctors: M.outsideDoctors.filter((d) => d.active !== false).map((d) => ({ id: d.id, name: d.name, phone: d.phone, commissionPct: d.commissionPct })),
      // MediMaster's doctors (lis-mm-people.js) not already ours by name: offered as typed "Referred by" names only
      mmDoctors: L.mmDoctorNames ? L.mmDoctorNames(docs.map((d) => d.name).concat(M.outsideDoctors.filter((d) => d.active !== false).map((d) => d.name))) : [],
      clients: S.clients.filter((c) => c.active !== false).map((c) => ({ id: c.id, code: c.code, name: c.name, type: c.type, creditLimit: c.creditLimit, pct: c.ratePct || 0 })),
      signatories: M.signatories.map((s) => ({ id: s.id, name: s.name, qualification: s.qualification, depts: s.depts })), antibiotics: M.antibiotics, canned: M.canned, narrative: M.narrative, settings: M.settings, rejectReasons: core.REJECT_REASONS, roles: labRoles(req.acct) });
  });

  // ------------------------------------------------------------ routes: masters
  app.get('/api/l/tests', G.lab, (req, res) => { ensureSeed(); res.json(S.tests.slice().sort((a, b) => a.order - b.order).map((t) => testView(t, true))); });
  app.get('/api/l/tests/:id', G.lab, (req, res) => { const t = testById(req.params.id); if (!t) return res.status(404).json({ error: 'Not found' }); res.json(testView(t, true)); });
  app.post('/api/l/tests', G.admin, (req, res) => {
    ensureSeed();
    const r = readTest(req.body || {}, null);
    if (r.error) return res.status(400).json({ error: r.error });
    const t = Object.assign({ id: rid('T'), createdAt: now() }, r.t);
    linkPrice(t, req.body.price === '' || req.body.price == null ? null : Number(req.body.price), acc.displayName(req.acct));
    S.tests.push(t); save('tests');
    audit(whoOf(req.acct), 'test-add', t.code, t.name);
    res.json({ ok: true, test: testView(t, true) });
  });
  app.put('/api/l/tests/:id', G.admin, (req, res) => {
    const t = testById(req.params.id); if (!t) return res.status(404).json({ error: 'Not found' });
    const before = JSON.stringify(t);
    const r = readTest(req.body || {}, t);
    if (r.error) return res.status(400).json({ error: r.error });
    Object.assign(t, r.t, { updatedAt: now(), updatedBy: acc.displayName(req.acct) });
    if (req.body.price !== undefined || req.body.name !== undefined || req.body.active !== undefined) linkPrice(t, req.body.price === undefined ? priceOf(t) : req.body.price === '' || req.body.price == null ? null : Number(req.body.price), acc.displayName(req.acct));
    save('tests');
    audit(whoOf(req.acct), 'test-edit', t.code, `${before.length}→${JSON.stringify(t).length} bytes; price ${priceOf(t) ?? '-'}`);
    res.json({ ok: true, test: testView(t, true) });
  });
  app.post('/api/l/panels', G.admin, (req, res) => upsertPanel(req, res, null));
  app.put('/api/l/panels/:id', G.admin, (req, res) => { const p = panelById(req.params.id); if (!p) return res.status(404).json({ error: 'Not found' }); upsertPanel(req, res, p); });
  function upsertPanel(req, res, cur) {
    ensureSeed();
    const b = req.body || {}, p = cur || { id: rid('PN'), createdAt: now() };
    const code = clean(b.code ?? p.code, 16).toUpperCase().replace(/[^A-Z0-9_-]/g, ''), name = clean(b.name ?? p.name, 120);
    if (!code || name.length < 2) return res.status(400).json({ error: 'Give the code and the name' });
    if (S.panels.some((x) => x.code === code && x.id !== p.id) || S.tests.some((x) => x.code === code)) return res.status(400).json({ error: `Code ${code} is already used` });
    const tests = (Array.isArray(b.tests) ? b.tests : p.tests || []).map(String).filter((id) => testById(id));
    if (tests.length < 1) return res.status(400).json({ error: 'Choose the tests in it' });
    // per-test rate and discount lines (optional): with them the package's price is its net. Worked out (and checked)
    // before anything on the package changes.
    let lines = p.lines || [], discount = p.discount || 0;
    if (b.lines !== undefined) {
      const n = (v) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? R(P(x)) : 0; };
      const given = Array.isArray(b.lines) ? b.lines.filter(isObj) : [];
      lines = given.length ? tests.map((id) => { const l = given.find((x) => String(x.testId) === id) || {}; const rate = l.rate === undefined || l.rate === '' ? (priceOf(testById(id)) || 0) : n(l.rate); return { testId: id, rate, disc: Math.min(rate, n(l.disc)) }; }) : [];
      discount = lines.length ? n(b.discount) : 0;
      if (lines.length && P(discount) > P(panelNet({ lines, discount: 0 }).net)) return res.status(400).json({ error: 'The package discount is more than the tests come to' });
    } else if (lines.length) { const keep = lines.filter((l) => tests.includes(l.testId)); tests.filter((id) => !keep.some((l) => l.testId === id)).forEach((id) => keep.push({ testId: id, rate: priceOf(testById(id)) || 0, disc: 0 })); lines = keep; }
    Object.assign(p, { code, name, title: clean(b.title ?? p.title, 120), kind: b.kind === 'package' ? 'package' : (b.kind || p.kind) === 'package' ? 'package' : 'profile', tests, lines, discount, active: (b.active ?? p.active) !== false, updatedAt: now() });
    const lined = p.lines && p.lines.length;
    linkPrice(p, lined ? panelNet(p).net : b.price === undefined ? priceOf(p) : b.price === '' || b.price == null ? null : Number(b.price), acc.displayName(req.acct));
    if (!cur) S.panels.push(p);
    save('panels');
    audit(whoOf(req.acct), cur ? 'panel-edit' : 'panel-add', p.code, `${p.tests.length} tests, price ${priceOf(p) ?? '-'}${lined ? ` (lines gross ${panelNet(p).gross}, discount ${panelNet(p).lineDisc}+${p.discount || 0})` : ''}`);
    res.json({ ok: true, panel: panelView(p) });
  }
  // Bulk price change for a department: % or amount, rounded to the rupee (or 5 / 10).
  app.post('/api/l/prices/bulk', G.admin, (req, res) => {
    ensureSeed();
    const b = req.body || {}, pct = Number(b.pct), amt = Number(b.amount), round = [1, 5, 10].includes(Number(b.round)) ? Number(b.round) : 1;
    if (!(Number.isFinite(pct) && pct !== 0) && !(Number.isFinite(amt) && amt !== 0)) return res.status(400).json({ error: 'Give a % or an amount' });
    const list = S.tests.filter((t) => (!b.dept || t.dept === b.dept) && priceOf(t) != null);
    const changes = list.map((t) => {
      const was = priceOf(t), raw = Number.isFinite(pct) && pct !== 0 ? was * (1 + pct / 100) : was + amt;
      return { t, was, to: Math.max(0, Math.round(raw / round) * round) };
    });
    if (!b.apply) return res.json({ preview: changes.map((x) => ({ code: x.t.code, name: x.t.name, was: x.was, to: x.to })) });
    changes.forEach((x) => linkPrice(x.t, x.to, acc.displayName(req.acct)));
    audit(whoOf(req.acct), 'price-bulk', b.dept || 'all', `${changes.length} tests ${pct ? `${pct}%` : `${amt} Rs`}`);
    res.json({ ok: true, changed: changes.length });
  });
  // CSV: one row per reference range (a parameter with no ranges is one row). Import matches tests by code and
  // parameters by code; the ranges of every parameter in the file are replaced by the file's rows.
  const CSV_COLS = ['Test code', 'Test name', 'Short', 'Department', 'Specimen', 'Container', 'TAT hours', 'Fasting', 'Layout', 'Price', 'Active', 'Param code', 'Param name', 'Unit', 'Decimals', 'Type', 'Choices', 'Normal answers', 'Formula', 'Normal text', 'Critical low', 'Critical high', 'Delta %', 'Delta days', 'Group', 'Sex', 'Age from', 'Age to', 'Age unit', 'Low', 'High', 'Range text', 'Pregnancy', 'Review needed'];
  app.get('/api/l/tests.csv', G.lab, (req, res) => {
    ensureSeed();
    const rows = [];
    S.tests.forEach((t) => {
      const head = [t.code, t.name, t.short, t.dept, t.specimen, t.container, t.tat, t.fasting ? 'yes' : 'no', t.layout, priceOf(t) ?? '', t.active !== false ? 'yes' : 'no'];
      if (!(t.params || []).length) rows.push(head.concat(Array(CSV_COLS.length - head.length).fill('')));
      (t.params || []).forEach((p) => {
        const ph = [p.code, p.name, p.unit, p.dec, p.type, (p.choices || []).join('|'), (p.normal || []).join('|'), p.formula, p.normalText, p.critLow, p.critHigh, p.deltaPct, p.deltaDays, p.group];
        const rs = (p.ranges || []).length ? p.ranges : [null];
        rs.forEach((r) => rows.push(head.concat(ph, r ? [r.sex, r.ageFrom, r.ageTo, r.ageUnit, r.low, r.high, r.text, r.preg ? 'yes' : '', p.reviewNeeded ? 'yes' : ''] : ['', '', '', '', '', '', '', '', p.reviewNeeded ? 'yes' : ''])));
      });
    });
    audit(whoOf(req.acct), 'tests-csv', '', `${rows.length} rows`);
    res.type('text/csv').attachment('lab-tests.csv').send(csv(CSV_COLS, rows));
  });
  app.post('/api/l/tests/import', G.admin, (req, res) => {
    ensureSeed();
    const rows = require('./lis-parse').parseCsvRows(String((req.body || {}).csv || '').slice(0, 4e6));
    if (rows.length < 2) return res.status(400).json({ error: 'The file is empty' });
    const head = rows[0].map((h) => String(h).trim().toLowerCase()), col = (n) => head.indexOf(n.toLowerCase());
    if (col('Test code') < 0 || col('Param code') < 0) return res.status(400).json({ error: `The first row must have the columns of the export (${CSV_COLS.slice(0, 4).join(', ')}, …)` });
    const get = (r, n) => (col(n) >= 0 ? String(r[col(n)] ?? '').trim().replace(/^'/, '') : undefined);
    const byTest = new Map();
    rows.slice(1).forEach((r, i) => { const code = (get(r, 'Test code') || '').toUpperCase(); if (!code) return; if (!byTest.has(code)) byTest.set(code, []); byTest.get(code).push({ r, line: i + 2 }); });
    const out = { added: 0, updated: 0, errors: [] };
    const yes = (v) => /^(yes|y|true|1)$/i.test(v || '');
    byTest.forEach((list, code) => {
      const first = list[0].r, cur = testByCode(code);
      const params = cur ? JSON.parse(JSON.stringify(cur.params || [])) : [];
      const seen = new Set();
      list.forEach(({ r }) => {
        const pc = (get(r, 'Param code') || '').toUpperCase(); if (!pc) return;
        let p = params.find((x) => x.code === pc);
        if (!p) { p = { code: pc, ranges: [] }; params.push(p); }
        if (!seen.has(pc)) { seen.add(pc); p.ranges = []; Object.assign(p, { name: get(r, 'Param name') || p.name, unit: get(r, 'Unit') ?? p.unit, dec: get(r, 'Decimals') ?? p.dec, type: get(r, 'Type') || p.type, choices: get(r, 'Choices') ?? p.choices, normal: get(r, 'Normal answers') ?? p.normal, formula: get(r, 'Formula') ?? p.formula, normalText: get(r, 'Normal text') ?? p.normalText, critLow: get(r, 'Critical low') ?? p.critLow, critHigh: get(r, 'Critical high') ?? p.critHigh, deltaPct: get(r, 'Delta %') ?? p.deltaPct, deltaDays: get(r, 'Delta days') ?? p.deltaDays, group: get(r, 'Group') ?? p.group, reviewNeeded: yes(get(r, 'Review needed')) }); }
        if (get(r, 'Low') || get(r, 'High') || get(r, 'Range text')) p.ranges.push({ sex: get(r, 'Sex'), ageFrom: get(r, 'Age from'), ageTo: get(r, 'Age to'), ageUnit: get(r, 'Age unit') || 'Y', low: get(r, 'Low'), high: get(r, 'High'), text: get(r, 'Range text'), preg: yes(get(r, 'Pregnancy')) });
      });
      const b = { code, name: get(first, 'Test name'), short: get(first, 'Short'), dept: get(first, 'Department'), specimen: get(first, 'Specimen'), container: get(first, 'Container'), tat: get(first, 'TAT hours'), fasting: yes(get(first, 'Fasting')), layout: get(first, 'Layout') || 'table', active: get(first, 'Active') === undefined ? true : yes(get(first, 'Active')), params };
      const r = readTest(b, cur);
      if (r.error) { out.errors.push(`${code} (row ${list[0].line}): ${r.error}`); return; }
      const price = get(first, 'Price');
      if (cur) { Object.assign(cur, r.t, { updatedAt: now() }); if (price !== undefined) linkPrice(cur, price === '' ? null : Number(price), acc.displayName(req.acct)); out.updated += 1; }
      else { const t = Object.assign({ id: rid('T'), createdAt: now() }, r.t); linkPrice(t, price === '' || price === undefined ? null : Number(price), acc.displayName(req.acct)); S.tests.push(t); out.added += 1; }
    });
    save('tests');
    audit(whoOf(req.acct), 'tests-import', '', `+${out.added} ~${out.updated} !${out.errors.length}`);
    res.json(Object.assign({ ok: true }, out));
  });
  // Lab personnel signatures (Signature / Approver Setup), as MediMaster's Master → Signature List: a field left out of
  // the request keeps its saved value. role: who this person is on the report (performed / verified / approved by);
  // onReport / signDefault: shown on reports by default / signature picture printed by default (lis-sign.js);
  // acctId: the NIKO staff account of this person (so the one who enters / approves is recognised); duty: HH:MM.
  const SIG_ROLES = ['performed', 'verified', 'approved'];
  const hhmm = (x) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x || '')) ? String(x) : '');
  function readSignatory(s, old, strList) {
    const pick = (f) => (s[f] !== undefined ? s[f] : old[f]);
    const designation = clean(pick('designation'), 80);
    const role = SIG_ROLES.includes(pick('role')) ? pick('role') : L.sigRoleFor ? L.sigRoleFor(designation) : 'approved';
    const acctId = clean(pick('acctId'), 40);
    return { id: old.id || rid('SG'), name: clean(pick('name'), 80), qualification: clean(pick('qualification'), 120), regNo: clean(pick('regNo'), 40), designation,
      email: clean(pick('email'), 120), note: clean(pick('note'), 200), depts: strList(pick('depts'), 40), signature: old.signature || null, order: Number(pick('order')) || 0,
      active: pick('active') !== false, onReport: pick('onReport') !== false, signDefault: pick('signDefault') !== false, role,
      acctId: acctId && acc.byId && acc.byId(acctId) ? acctId : '', dutyFrom: hhmm(pick('dutyFrom')), dutyTo: hhmm(pick('dutyTo')), source: clean(old.source || s.source, 20) };
  }
  // Lists and settings: specimens, containers, departments, outside doctors, signatories, antibiotics, canned, narrative, settings.
  app.get('/api/l/masters', G.lab, (req, res) => { ensureSeed(); res.json(Object.assign({}, M, { signatories: M.signatories.map((s) => Object.assign({}, s, { signature: s.signature ? { has: true, at: s.signature.at || '' } : null })), sigRoles: L.SIG_ROLES || {} })); });
  app.put('/api/l/masters/:key', G.admin, (req, res) => {
    const k = req.params.key, b = req.body || {}, v = b.value;
    const strList = (x, n) => (Array.isArray(x) ? x : []).map((s) => (k === 'canned' ? text : clean)(s, n || 60)).filter(Boolean).slice(0, 200);
    if (['specimens', 'containers', 'departments', 'groups', 'units', 'canned'].includes(k)) M[k] = strList(v, k === 'canned' ? 300 : 60);
    else if (k === 'outsideDoctors') M[k] = (Array.isArray(v) ? v : []).filter(isObj).slice(0, 500).map((d) => ({ id: clean(d.id, 20) || rid('OD'), name: clean(d.name, 80), phone: clean(d.phone, 20), email: clean(d.email, 120), place: clean(d.place, 80), commissionPct: Math.min(100, Math.max(0, Number(d.commissionPct) || 0)), overrides: isObj(d.overrides) ? Object.fromEntries(Object.entries(d.overrides).filter(([t, p]) => testById(t) && Number(p) >= 0 && Number(p) <= 100).map(([t, p]) => [t, Number(p)])) : {}, active: d.active !== false })).filter((d) => d.name.length >= 2);
    else if (k === 'inhouseCommission') M[k] = isObj(v) ? Object.fromEntries(Object.entries(v).filter(([id, p]) => ctx.doctors().some((d) => d.id === id) && Number(p) >= 0 && Number(p) <= 100).map(([id, p]) => [id, Number(p)])) : {};
    else if (k === 'signatories') M[k] = (Array.isArray(v) ? v : []).filter(isObj).slice(0, 60).map((s) => readSignatory(s, M.signatories.find((x) => x.id === s.id) || {}, strList)).filter((s) => s.name.length >= 2);
    else if (k === 'antibiotics') M[k] = (Array.isArray(v) ? v : []).filter(isObj).slice(0, 30).map((x) => ({ id: clean(x.id, 20) || rid('AB'), name: clean(x.name, 60), list: strList(x.list, 60) })).filter((x) => x.name);
    else if (k === 'narrative') M[k] = isObj(v) ? Object.fromEntries(Object.entries(v).slice(0, 40).map(([key, t]) => [clean(key, 20).toLowerCase(), { gross: text(t && t.gross, 3000), micro: text(t && t.micro, 3000), impression: text(t && t.impression, 1000) }])) : M[k];
    else if (k === 'settings') {
      const s = M.settings, x = isObj(v) ? v : {};
      ['allowSelfVerify', 'letterhead', 'showQr', 'showMethod', 'sendToDoctor', 'autoNotify'].forEach((f) => { if (x[f] !== undefined) s[f] = !!x[f]; });
      if (['off', 'warn', 'block'].includes(x.qcGate)) s.qcGate = x.qcGate;
      ['marginTop', 'marginBottom'].forEach((f) => { if (x[f] !== undefined) s[f] = Math.min(f === 'marginTop' ? MARGIN_MAX.top : MARGIN_MAX.bottom, Math.max(0, Number(x[f]) || 0)); });
      if (x.linkDays !== undefined) s.linkDays = Math.min(90, Math.max(1, Number(x.linkDays) || 14));
      if (x.footerNote !== undefined) s.footerNote = clean(x.footerNote, 300);
    } else return res.status(404).json({ error: 'Unknown list' });
    save('masters');
    audit(whoOf(req.acct), 'master-edit', k, JSON.stringify(k === 'settings' ? M.settings : (M[k] || []).length));
    res.json({ ok: true, value: M[k] });
  });
  // Master → Unit: the managed list of units (suggested in every parameter's unit box) with how many parameters use
  // each, and rename (the list and every parameter that has the old unit).
  app.get('/api/l/masters/units/used', G.lab, (req, res) => {
    ensureSeed();
    const used = {};
    S.tests.forEach((t) => (t.params || []).forEach((p) => { if (p.unit) used[p.unit] = (used[p.unit] || 0) + 1; }));
    res.json({ units: M.units, used });
  });
  app.post('/api/l/masters/units/rename', G.admin, (req, res) => {
    const b = req.body || {}, from = clean(b.from, 24), to = clean(b.to, 24);
    if (!from || !to || from === to) return res.status(400).json({ error: 'Give the old and the new unit' });
    let n = 0;
    S.tests.forEach((t) => (t.params || []).forEach((p) => { if (p.unit === from) { p.unit = to; n += 1; } }));
    const list = M.units.map((u) => (u === from ? to : u));
    if (!list.includes(to)) list.push(to);
    M.units = [...new Set(list)];
    save('masters'); if (n) save('tests');
    audit(whoOf(req.acct), 'unit-rename', from, `→ ${to}; ${n} parameter${n === 1 ? '' : 's'}`);
    res.json({ ok: true, units: M.units, changed: n });
  });
  app.post('/api/l/signatories/:id/signature', G.admin, priv.single('file'), (req, res) => {
    const s = M.signatories.find((x) => x.id === req.params.id);
    if (!s) return res.status(404).json({ error: 'Not found' });
    const drop = () => { if (req.file) fs.unlink(req.file.path, () => {}); };
    if (!req.file || !/^image\/(png|jpeg)$/.test(req.file.mimetype)) { drop(); return res.status(400).json({ error: 'Upload the signature as a PNG or JPG picture' }); }
    if (req.file.size > 200 * 1024) { drop(); return res.status(400).json({ error: 'The signature picture is too big (over 200 KB). Crop it to the signature and save it smaller.' }); }
    if (s.signature && /^[\w.-]+$/.test(s.signature.file || '')) fs.unlink(path.join(ctx.privateDir, s.signature.file), () => {});
    s.signature = { file: req.file.filename, type: req.file.mimetype, name: clean(req.file.originalname, 80), at: now() };
    save('masters'); audit(whoOf(req.acct), 'signature-upload', s.name);
    res.json({ ok: true });
  });
  app.get('/api/l/signatories/:id/signature', G.lab, (req, res) => { const s = M.signatories.find((x) => x.id === req.params.id); sendPrivate(res, s && s.signature); });

  const L = {
    ctx, S, M, save, audit, whoOf, today, G, guard, priv, sendPrivate, now, rid, clean, text, isObj, ymd, nepalDay, P, R, csv, core,
    labStaff, labRoles, can, clinicalReader, clientOf, testById, testByCode, panelById, priceOf, priceRow, ensureSeed, matchText, hospitalInfo, LAB_ROLES, DEFAULT_ROLES,
    readTest, readParam, linkPrice, testView, normT, permsHook, panelNet, lineNet, interpText, INTERP_MAX,
    // what a person may do: the permission matrix when it is on (lis-perms.js), else the usual roles
    canDo: (a, action) => (L.permAllows ? L.permAllows(a, action) : ({ enter: can(a, 'technician') || can(a, 'verifier'), approve: can(a, 'verifier'), amend: can(a, 'verifier') }[action] ?? labStaff(a))),
  };
  require('./lis-orders').mount(app, L);
  require('./lis-results').mount(app, L);
  require('./lis-report').mount(app, L);
  require('./lis-b2b').mount(app, L);
  require('./lis-qc').mount(app, L);
  require('./lis-mm').mount(app, L); // reports carried over from MediMaster (feature labArchive)
  require('./lis-tools').mount(app, L); // Phase 7: lab home figures, to-do, test-wise entry, print list, EOD, message settings, layout
  require('./lis-quick').mount(app, L); // Quick Report: whole-bill result entry (feature labQuick)
  require('./lis-quick-new').mount(app, L); // Quick Report → New report (no bill): type patient + tests, no billing (labQuickNew)
  require('./lis-printpath').mount(app, L); // Approve & print in one click; a pending MediMaster bill → a NIKO order to type and print
  require('./lis-pad').mount(app, L); // print designs + pad calibration, row controls, combined report, PDF as the report, finding templates
  require('./lis-perms').mount(app, L); // permission matrix per lab role (feature labPerms)
  require('./lis-approve').mount(app, L); // hold / send back / release, approvals list, signature ticks (feature labApproval)
  require('./lis-analysis').mount(app, L); // test-wise analysis, abnormal report, result search (labAnalysis), day register (labRegister)
  require('./lis-sign').mount(app, L); // lab personnel signatures: defaults per person, who is on each report, import from MediMaster
  require('./lis-printopt').mount(app, L); // Print options panel: names and remarks on the report, ticked while printing
  require('./lis-inv').mount(app, L); // MediMaster-style Investigation list (/api/l/inv) and Lab Dashboard (/api/l/x/dash, labTools)
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push((a) => (L.overview ? L.overview(a) : {}));
  return L;
}

module.exports = { mount, labStaff, labRoles, can, clinicalReader, LAB_ROLES, DEFAULT_ROLES };
