// Certificates & letters (Phase 7, feature "certs"): medical / sick-leave, fitness, referral letter, attendance slip.
// Store `certs` (new): [{ id, no ('MC-2083/84-0001'), fy, type, hpatientId, patient { hn, name, age, sex }, doctorId,
// doctor { name, degrees, nmc }, fields {…}, issuedAt, by, vtoken, void? }].
// - Only a doctor issues (signs) a certificate, in their own name; the Director may void one (with a reason).
// - Numbers run per Nepali fiscal year and type, never reused.
// - The PDF is on the hospital letterhead with a QR code to /v/c/<token>; that page says the certificate is genuine and
//   shows its number, type, date, the patient's initials and the doctor — never the diagnosis or any clinical text.
// - Readers: the issuing doctor, other doctors and nurses, the Director / owner; counter / management can list and
//   see the list (number, patient, doctor, dates) without clinical text, and do not open the PDF.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const store = require('./store');
const acc = require('./accounts');
const labpdf = require('./labpdf');
const QR = require('./qr');
const BS = require('../public/assets/bs.js');

const AUDIT = path.join(store.DATA_DIR, 'cert-audit.log');
const TYPES = {
  sick: { code: 'MC', name: 'Medical certificate (sick leave)', title: 'MEDICAL CERTIFICATE' },
  fitness: { code: 'FC', name: 'Fitness certificate', title: 'CERTIFICATE OF FITNESS' },
  referral: { code: 'RL', name: 'Referral letter', title: 'REFERRAL LETTER' },
  attendance: { code: 'AS', name: 'Attendance slip', title: 'ATTENDANCE CERTIFICATE' },
};
const CLINICAL = ['diagnosis', 'findings', 'treatment', 'reason', 'remarks'];
const now = () => new Date().toISOString();
const text = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const hm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (n) => String(n || '').split(/\s+/).filter(Boolean).map((w) => `${[...w][0].toUpperCase()}.`).join(' ');
const bsDate = (ad) => (ad ? BS.date(ad, 'en') : '');
const nepalDay = (iso) => new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10);
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }
function fyOf(ad) { const b = BS.toBS(ad); const s = b.m >= 4 ? b.y : b.y - 1; return `${s}/${String(s + 1).slice(-2)}`; }

function mount(app, ctx) {
  const certs = store.read('certs', []);
  const save = () => store.write('certs', certs);
  const clinical = (a) => acc.seesAll(a) || acc.activeStaff(a, 'doctor') || acc.activeStaff(a, 'nursing');
  const desk = (a) => acc.activeStaff(a, 'counter') || acc.activeStaff(a, 'management');
  function need(test, msg) { return (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg }))); }; }
  const R = need((a) => clinical(a) || desk(a), 'Only hospital staff can see certificates.');
  const D = need((a) => acc.isDoctor(a), 'Only a doctor can issue a certificate (in their own name).');
  const base = (req) => ctx.siteUrl() || `${req.protocol}://${req.get('host')}`;
  function view(c, a) {
    if (clinical(a)) return c;
    const f = Object.assign({}, c.fields); CLINICAL.forEach((k) => delete f[k]);
    return Object.assign({}, c, { fields: f, vtoken: undefined });
  }
  function readFields(type, b) {
    const f = {};
    if (type === 'sick') {
      if (!ymd(b.from) || !ymd(b.to || b.from)) return { error: 'Give the rest dates' };
      f.from = b.from; f.to = b.to || b.from; if (f.to < f.from) return { error: 'The last day is before the first day' };
      f.diagnosis = text(b.diagnosis, 300); if (!f.diagnosis) return { error: 'Write the diagnosis / condition' };
      f.remarks = text(b.remarks, 600);
    } else if (type === 'fitness') {
      f.fitFor = text(b.fitFor, 200); if (!f.fitFor) return { error: 'Write what the person is fit for (e.g. duty, travel, sports)' };
      f.findings = text(b.findings, 600); f.from = ymd(b.from) ? b.from : '';
    } else if (type === 'referral') {
      f.referTo = text(b.referTo, 200); if (!f.referTo) return { error: 'Write where / to whom the patient is referred' };
      f.reason = text(b.reason, 600); if (!f.reason) return { error: 'Write the reason for referral' };
      f.diagnosis = text(b.diagnosis, 300); f.findings = text(b.findings, 2000); f.treatment = text(b.treatment, 2000);
    } else if (type === 'attendance') {
      if (!ymd(b.date)) return { error: 'Give the date of the visit' };
      f.date = b.date; f.timeIn = hm(b.timeIn) ? b.timeIn : ''; f.timeOut = hm(b.timeOut) ? b.timeOut : ''; f.purpose = text(b.purpose, 120) || 'Consultation';
      f.companion = text(b.companion, 80);
    }
    return { f };
  }
  app.get('/api/cert/meta', R, (req, res) => res.json({ types: Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, v.name])), canIssue: acc.isDoctor(req.acct), clinical: clinical(req.acct), today: ctx.today() }));
  app.get('/api/cert', R, (req, res) => {
    const q = String(req.query.q || '').toLowerCase();
    const out = certs.filter((c) => !q || `${c.no} ${c.patient.name} ${c.patient.hn}`.toLowerCase().includes(q)).slice(-300).reverse().map((c) => view(c, req.acct));
    res.json({ list: out });
  });
  app.post('/api/cert', D, (req, res) => {
    const b = req.body || {}, a = req.acct, t = TYPES[b.type];
    if (!t) return res.status(400).json({ error: 'Choose the type' });
    const p = ctx.counter && ctx.counter.patient ? ctx.counter.patient(String(b.hpatientId || '')) : null;
    if (!p) return res.status(400).json({ error: 'Choose the patient from the register' });
    const r = readFields(b.type, b);
    if (r.error) return res.status(400).json({ error: r.error });
    const d = ctx.doctors().find((x) => x.id === a.doctorId) || { name: { en: acc.displayName(a) } };
    const today = ctx.today(), fy = fyOf(today);
    const n = certs.filter((c) => c.fy === fy && c.type === b.type).reduce((m, c) => Math.max(m, c.seq || 0), 0) + 1;
    const c = { id: `CT${crypto.randomBytes(5).toString('hex')}`, type: b.type, fy, seq: n, no: `${t.code}-${fy}-${String(n).padStart(4, '0')}`, date: today,
      hpatientId: p.id, patient: { hn: p.hn, name: p.name, age: p.age ? `${p.age} ${p.ageUnit || 'Y'}` : '', sex: p.sex || '', address: p.address || '' },
      doctorId: d.id || a.doctorId, doctor: { name: d.name.en, degrees: d.degrees || '', nmc: d.nmc || '', title: (d.title && d.title.en) || '' }, fields: r.f, issuedAt: now(), by: acc.displayName(a), byId: a.id, vtoken: crypto.randomBytes(16).toString('hex') };
    certs.push(c); save(); audit(a.email, 'cert-issue', `${c.no} ${p.hn}`);
    res.json({ ok: true, cert: c });
  });
  app.post('/api/cert/:id/void', need((a) => acc.seesAll(a) || acc.isDoctor(a), 'Only the issuing doctor or the Director can void a certificate.'), (req, res) => {
    const c = certs.find((x) => x.id === req.params.id), reason = text((req.body || {}).reason, 200);
    if (!c) return res.status(404).json({ error: 'Not found' });
    if (!acc.seesAll(req.acct) && c.byId !== req.acct.id) return res.status(403).json({ error: 'Only the issuing doctor or the Director can void it.' });
    if (!reason) return res.status(400).json({ error: 'Write the reason' });
    if (c.void) return res.status(409).json({ error: 'Already void' });
    c.void = { at: now(), by: acc.displayName(req.acct), reason }; save(); audit(req.acct.email, 'cert-void', c.no);
    res.json({ ok: true });
  });
  // the PDF on the letterhead
  // The PDF carries the clinical text, so only clinical readers (the doctor, nurses, Director) open it.
  app.get('/api/cert/:id/pdf', need(clinical, 'Only doctors, nurses and the Director open certificates (they hold clinical text).'), (req, res) => {
    const c = certs.find((x) => x.id === req.params.id);
    if (!c) return res.status(404).json({ error: 'Not found' });
    if (!labpdf.PDFDocument) return res.status(500).json({ error: 'PDF library is not installed' });
    audit(req.acct.email, 'cert-pdf', c.no);
    labpdf.ready.then(() => {
      const doc = new labpdf.PDFDocument({ size: 'A4', margin: 42, info: { Title: c.no, Author: 'NIKO Hospital' } });
      res.type('application/pdf').set('Cache-Control', 'private, no-store').set('Content-Disposition', `inline; filename="${c.no.replace(/[^\w.-]/g, '_')}.pdf"`);
      doc.pipe(res);
      draw(doc, c, `${base(req)}/v/c/${c.vtoken}`);
      doc.end();
    }).catch((e) => { console.error('cert pdf', e); if (!res.headersSent) res.status(500).json({ error: 'Could not make the PDF' }); else res.end(); });
  });
  function draw(doc, c, url) {
    const t = TYPES[c.type], BLUE = '#1f5fae', p = c.patient, f = c.fields;
    let y = labpdf.letterhead(doc, ctx.content(), t.title) + 10;
    doc.fillColor('#000').font('Helvetica').fontSize(10);
    labpdf.text(doc, `No. ${c.no}`, 42, y, { width: 300 }); labpdf.text(doc, `Date: ${bsDate(c.date)} (${c.date})`, 330, y, { width: 220 });
    QR.drawPdf(doc, url, 553 - 64, y - 4, 64); doc.fontSize(6).fillColor('#555').text('Scan to verify', 553 - 64, y + 61, { width: 64, align: 'center' });
    y += 76;
    if (c.void) { doc.rect(42, y, 511, 18).fill('#fde8e7'); doc.fillColor('#b42318').font('Helvetica-Bold').fontSize(10).text(`VOID — ${c.void.reason}`, 48, y + 5); y += 26; }
    const who = `${p.name}${p.age || p.sex ? ` (${[p.age, p.sex].filter(Boolean).join(', ')})` : ''}, hospital no. ${p.hn}${p.address ? `, ${p.address}` : ''}`;
    const para = (s, opt) => { doc.fillColor('#000').font('Helvetica').fontSize(11); labpdf.text(doc, s, 42, y, Object.assign({ width: 511, lineGap: 3 }, opt || {})); y = doc.y + 10; };
    const row = (k, v) => { if (!v) return; doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#000').text(`${k}:`, 42, y, { width: 130 }); labpdf.text(doc, v, 175, y, { width: 378 }); y = Math.max(doc.y, y + 14) + 4; };
    if (c.type === 'sick') {
      const days = Math.round((Date.parse(f.to) - Date.parse(f.from)) / 864e5) + 1;
      para(`This is to certify that ${who} was examined by me and is advised rest from ${bsDate(f.from)} to ${bsDate(f.to)} (${days} day${days > 1 ? 's' : ''}) on medical grounds.`);
      row('Diagnosis / condition', f.diagnosis); row('Remarks', f.remarks);
    } else if (c.type === 'fitness') {
      para(`This is to certify that I have examined ${who} and found the person medically fit for: ${f.fitFor}${f.from ? `, from ${bsDate(f.from)}` : ''}.`);
      row('Findings', f.findings);
    } else if (c.type === 'referral') {
      para(`To: ${f.referTo}`, { width: 420 });
      para(`I am referring ${who} for your kind evaluation and management.`);
      row('Reason for referral', f.reason); row('Diagnosis', f.diagnosis); row('Findings', f.findings); row('Treatment given', f.treatment);
      para('Thank you.');
    } else {
      para(`This is to certify that ${who} attended NIKO Hospital on ${bsDate(f.date)} (${f.date})${f.timeIn ? ` from ${f.timeIn}` : ''}${f.timeOut ? ` to ${f.timeOut}` : ''} for ${f.purpose}.${f.companion ? ` Accompanied by ${f.companion}.` : ''}`);
    }
    y = Math.max(y + 30, doc.y + 30);
    doc.moveTo(353, y + 26).lineTo(553, y + 26).strokeColor('#555').lineWidth(0.6).stroke();
    doc.fillColor('#000').font('Helvetica-Bold').fontSize(10.5); labpdf.text(doc, c.doctor.name, 353, y + 30, { width: 200, bold: true });
    doc.font('Helvetica').fontSize(9); labpdf.text(doc, [c.doctor.degrees, c.doctor.title, c.doctor.nmc ? `NMC No. ${c.doctor.nmc}` : ''].filter(Boolean).join(' · '), 353, doc.y + 1, { width: 200 });
    doc.fontSize(8.5).fillColor('#555'); labpdf.text(doc, `Signed electronically by ${c.by} on ${bsDate(nepalDay(c.issuedAt))} ${new Date(Date.parse(c.issuedAt) + 345 * 60e3).toISOString().slice(11, 16)}. Hospital seal:`, 42, y + 30, { width: 290 });
    doc.fontSize(7.5).fillColor('#777').text(`Check this certificate: scan the QR code or open ${url.replace(/^https?:\/\//, '').replace(/\/v\/c\/.*/, '')}/v/c/… . This certificate is not valid if altered.`, 42, 790, { width: 511, align: 'center', lineBreak: false });
  }
  // public check (QR): genuine or not, no clinical text
  const vLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 60, standardHeaders: true, legacyHeaders: false, message: 'Too many requests. Please try again later.' });
  app.get('/v/c/:token', vLimiter, (req, res) => {
    const tok = String(req.params.token || ''), c = /^[a-f0-9]{32}$/.test(tok) ? certs.find((x) => x.vtoken === tok) : null;
    const h = (ctx.content() || {}).hospital || {}, hn = (h.name && h.name.en) || 'NIKO Hospital';
    const pageOut = (code, body) => res.status(code).set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex, nofollow').type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>Certificate check</title><link rel="stylesheet" href="/assets/lab.css"></head><body class="vpage"><main class="vcard"><div class="vhead"><img src="/img/logo.png" alt="" width="40" height="40"><div><b>${esc(hn)}</b><br><small>${esc((h.address && (h.address.en || h.address)) || '')}</small></div></div>${body}</main></body></html>`);
    if (!c) return pageOut(404, '<h1 class="vbad">Not found</h1><p>This code does not match a certificate of our hospital. Please call the hospital to check it.</p>');
    if (c.void) return pageOut(200, `<h1 class="vbad">✗ Not valid</h1><p>Certificate ${esc(c.no)} was withdrawn by the hospital on ${esc(bsDate(nepalDay(c.void.at)))}.</p>`);
    pageOut(200, `<h1 class="vok">✓ Genuine certificate</h1><p>This certificate was issued by our hospital.</p><dl><dt>Number</dt><dd>${esc(c.no)}</dd><dt>Type</dt><dd>${esc(TYPES[c.type].name)}</dd><dt>Date</dt><dd>${esc(bsDate(c.date))} BS</dd><dt>Patient</dt><dd>${esc(initials(c.patient.name))}</dd><dt>Doctor</dt><dd>${esc(c.doctor.name)}${c.doctor.nmc ? ` (NMC ${esc(c.doctor.nmc)})` : ''}</dd>${c.type === 'sick' ? `<dt>Rest</dt><dd>${esc(bsDate(c.fields.from))} – ${esc(bsDate(c.fields.to))}</dd>` : ''}</dl><p class="vnote">Medical details are not shown here. Compare the number and dates with the paper certificate.</p>`);
  });
  return { TYPES };
}

module.exports = { mount, TYPES, CLINICAL };
