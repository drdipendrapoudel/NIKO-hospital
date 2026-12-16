// USG and 2D Echo reports: written from templates (public/assets/imaging-templates.js), saved as drafts, finalised
// (then locked; changes only as an "amendment" with a reason, printed on the report) and given to the patient's
// account like lab reports. Reporting staff: Director/owner, active USG / Echo staff and active doctors.
// Counter desk staff may list and print final reports; patients see only their own final reports.
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const labpdf = require('./labpdf');
const BS = require('../public/assets/bs.js');
const TPL = require('../public/assets/imaging-templates.js');
const counterLib = require('./counter');

const reports = store.read('imaging', []);
const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f<>]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

function imagingStaff(a) { return acc.seesAll(a) || acc.activeStaff(a, 'radiology') || acc.isDoctor(a); }

// Only the fields the template knows, each cut to a sensible length; derived numbers (FS, E/A, E/e′) recalculated.
function cleanFields(tpl, f) {
  f = f && typeof f === 'object' ? f : {};
  const out = {};
  (tpl.measures || []).concat(tpl.doppler || []).forEach((m) => { const v = clean(f[m.k], 40); if (v) out[m.k] = v; });
  (tpl.selects || []).forEach((x) => { const v = clean(f[x.k], 60); if (v && x.o.includes(v)) out[x.k] = v; });
  (tpl.sections || []).forEach((x) => { const v = clean(f[`s_${x.k}`], 3000); if (v) out[`s_${x.k}`] = v; });
  (tpl.valves || []).forEach((v) => {
    const m = clean(f[`${v.k}_morph`], 200); if (m) out[`${v.k}_morph`] = m;
    ['sten', 'regur'].forEach((k) => { const g = clean(f[`${v.k}_${k}`], 20); if (TPL.GRADES.includes(g)) out[`${v.k}_${k}`] = g; });
  });
  if (tpl.kind === 'echo') Object.assign(out, TPL.calc(out));
  return out;
}

function mount(app, ctx) {
  const C = () => ctx.content();
  const save = () => store.write('imaging', reports);
  const deskStaff = (a) => counterLib.deskStaff(a);
  const doctorById = (id) => ctx.doctors().find((d) => d.id === id);
  function canRead(a, r) {
    if (imagingStaff(a)) return true;
    if (r.status !== 'final') return false;
    return deskStaff(a) || (!!r.accountId && r.accountId === a.id);
  }
  function view(r) {
    const tpl = TPL.byId(r.template);
    return { id: r.id, kind: r.kind, template: r.template, title: tpl ? tpl.title : r.template, hpatientId: r.hpatientId || '', hn: r.hn || '', name: r.name, age: r.age, sex: r.sex,
      date: r.date, status: r.status, reportedBy: r.reportedBy, finalAt: r.finalAt || '', amended: (r.amendments || []).length, referredBy: r.referredBy || '', accountId: r.accountId || '' };
  }
  function readBody(b, r) {
    const tpl = TPL.byId(r.template);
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
  function staffOnly(req, res, next) { acc.need(req, res, () => (imagingStaff(req.acct) ? next() : res.status(403).json({ error: 'Only the USG / Echo staff and doctors can do this.' }))); }
  app.use('/api/p/imaging', (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

  // patient picker: the hospital register (identity only)
  app.get('/api/p/imaging/patients', staffOnly, (req, res) => res.json(ctx.counter ? ctx.counter.lookup(req.query.q) : []));
  app.get('/api/p/imaging', acc.need, (req, res) => {
    const a = req.acct, q = String(req.query.q || '').toLowerCase().trim(), kind = String(req.query.kind || ''), date = String(req.query.date || '');
    let list = reports.filter((r) => canRead(a, r));
    if (!imagingStaff(a) && !deskStaff(a)) list = list.filter((r) => r.accountId === a.id);
    if (kind) list = list.filter((r) => r.kind === kind);
    if (ymd(date)) list = list.filter((r) => r.date === date);
    if (q) list = list.filter((r) => `${r.name} ${r.hn || ''} ${r.phone || ''} ${r.referredBy || ''}`.toLowerCase().includes(q));
    res.json(list.slice(-300).reverse().map(view));
  });
  app.post('/api/p/imaging', staffOnly, (req, res) => {
    const a = req.acct, b = req.body || {}, tpl = TPL.byId(String(b.template || ''));
    if (!tpl) return res.status(400).json({ error: 'Choose a report template' });
    const start = TPL.blank(tpl.id);
    const r = { id: rid('IM'), kind: tpl.kind, template: tpl.id, name: '', age: '', sex: '', phone: '', referredBy: '', date: ctx.today(), fields: start.fields, findings: '', impression: start.impression, advice: '',
      status: 'draft', reportedBy: acc.displayName(a), reportedByDoctorId: acc.isDoctor(a) ? a.doctorId : '', reportedByAccount: a.id, createdAt: now(), updatedAt: now(), amendments: [] };
    const err = readBody(b, r);
    if (err) return res.status(400).json({ error: err });
    reports.push(r); save();
    res.json({ ok: true, report: r });
  });
  app.get('/api/p/imaging/:id', acc.need, (req, res) => {
    const r = reports.find((x) => x.id === req.params.id);
    if (!r || !canRead(req.acct, r)) return res.status(404).json({ error: 'Not found' });
    res.json({ report: r, canEdit: imagingStaff(req.acct) });
  });
  app.put('/api/p/imaging/:id', staffOnly, (req, res) => {
    const r = reports.find((x) => x.id === req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
    if (r.status === 'final') return res.status(409).json({ error: 'This report is final. Use “Amend” and give a reason.' });
    const err = readBody(req.body || {}, r);
    if (err) return res.status(400).json({ error: err });
    r.updatedAt = now(); save();
    res.json({ ok: true, report: r });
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
    const what = r.kind === 'echo' ? 'echo (2D echocardiography)' : 'ultrasound (USG)';
    ctx.notify({ users: [r.accountId] }, { title: amended ? `Your ${what} report was updated` : `Your ${what} report is ready`, body: `Your ${what} report of ${BS.date(r.date, 'en')} ${amended ? 'was amended' : 'is ready'}. You can view and download it as a PDF from your dashboard → Reports.`, link: '#/dashboard/reports' });
  }
  app.post('/api/p/imaging/:id/final', staffOnly, (req, res) => {
    const r = reports.find((x) => x.id === req.params.id);
    if (!r) return res.status(404).json({ error: 'Not found' });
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
  app.post('/api/p/imaging/:id/amend', staffOnly, (req, res) => {
    const r = reports.find((x) => x.id === req.params.id), b = req.body || {};
    if (!r) return res.status(404).json({ error: 'Not found' });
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
    if (!r || !canRead(req.acct, r)) return res.status(404).json({ error: 'Not found' });
    if (!labpdf.PDFDocument) return res.type('text/plain').send('PDF library is not installed on the server.');
    res.type('application/pdf');
    res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${(r.kind === 'echo' ? 'Echo' : 'USG')}-${String(r.name).replace(/[^\w -]/g, '').trim() || 'report'}.pdf"`);
    labpdf.ready.then(() => writePdf(res, r));
  });

  // ------------------------------------------------------------- PDF
  // The built-in PDF fonts only have Western characters: write ≥ ≤ ′ in plain ASCII and drop what cannot print.
  // Nepali (Devanagari) is kept: labpdf.text() draws it with the Mukta font.
  const safe = (v) => String(v ?? '').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[′’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\u00ff–—•…×\u0900-\u097f\u200c\u200d]/g, '?');
  function writePdf(res, r0) {
    const tpl0 = TPL.byId(r0.template) || { title: r0.template, measures: [], sections: [] };
    const deep = (o) => (Array.isArray(o) ? o.map(deep) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, deep(v)])) : typeof o === 'string' ? safe(o) : o);
    const r = deep(r0), tpl = deep(tpl0);
    const f = r.fields || {};
    const doc = new labpdf.PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: { Title: `${tpl.title} – ${r.name}`, Author: 'NIKO Hospital' } });
    doc.pipe(res);
    const T = (...a) => labpdf.text(doc, ...a);
    const blue = '#1f5fae', W = 511, L0 = 42;
    labpdf.letterhead(doc, C(), r.kind === 'echo' ? 'ECHOCARDIOGRAPHY REPORT' : 'ULTRASOUND REPORT');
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
    doc.fillColor(blue).font('Helvetica-Bold').fontSize(12.5).text(tpl.title.toUpperCase(), L0, doc.y, { width: W, align: 'center' });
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
    if (r.kind === 'echo') {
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
      sel.forEach((x) => { room(16); doc.font('Helvetica-Bold').text(`${x.l}: `, L0, doc.y, { continued: true, width: W }).font('Helvetica').text(f[x.k]); doc.moveDown(0.25); });
      secs.forEach((x) => { room(28); doc.font('Helvetica-Bold').text(`${x.l}: `, L0, doc.y, { continued: true, width: W }); T(f[`s_${x.k}`]); doc.moveDown(0.25); });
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
      if (r.status !== 'final') { doc.save(); doc.rotate(-30, { origin: [300, 420] }).fontSize(90).fillColor('#e0e0e0').opacity(0.5).text('DRAFT', 80, 380, { lineBreak: false }); doc.restore(); doc.opacity(1); }
      doc.page.margins.bottom = 0; // the footer sits below the text area; without this pdfkit starts a new page
      doc.fontSize(7.5).fillColor('#666').font('Helvetica').text(`This report was produced electronically by NIKO Hospital and is to be read with the clinical findings.${range.count > 1 ? `  Page ${i - range.start + 1} of ${range.count}` : ''}`, L0, 792, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  }

  const imagingApi = {
    // Phase 5: the patient's hospital record serves a final report to the patient whose register entry it belongs to
    byId(id) { const r = reports.find((x) => x.id === id); return r ? Object.assign(view(r), { status: r.status }) : null; },
    sendPdf(res, id) {
      const r = reports.find((x) => x.id === id);
      res.set('Cache-Control', 'private, no-store'); res.type('application/pdf');
      res.set('Content-Disposition', `inline; filename="${(r.kind === 'echo' ? 'Echo' : 'USG')}-${String(r.name).replace(/[^\w -]/g, '').trim() || 'report'}.pdf"`);
      labpdf.ready.then(() => writePdf(res, r));
    },
    forPatient(hpatientId, finalOnly) { return reports.filter((r) => r.hpatientId === hpatientId && (!finalOnly || r.status === 'final')).slice().reverse().map(view); },
    countForDate(date) { const l = reports.filter((r) => r.date === date); return { total: l.length, final: l.filter((r) => r.status === 'final').length, usg: l.filter((r) => r.kind === 'usg').length, echo: l.filter((r) => r.kind === 'echo').length }; },
    overview(a) {
      if (!imagingStaff(a)) return {};
      const mine = acc.seesAll(a) || acc.activeStaff(a, 'radiology');
      return { imagingDrafts: reports.filter((r) => r.status === 'draft' && (mine || r.reportedByAccount === a.id)).length };
    },
  };
  (ctx.overviewHooks || (ctx.overviewHooks = [])).push(imagingApi.overview);
  return imagingApi;
}

module.exports = { mount, imagingStaff };
