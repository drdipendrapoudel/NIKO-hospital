// Lab portal — print designs and report extras (MediMaster's Print Design, Perform Report row ticks, Reference
// templates, Combined Report and "PDF as the report"), each behind its own feature switch (lib/features.js, group lab):
//   labPad        named print designs: "With letterhead" (the usual PDF) and "Without letterhead (pre-printed pad)"
//                 with blank space at the top / bottom / left / right in mm and an optional font size; a calibration
//                 page with millimetre rulers to line the print up with the real pad.
//                 Two intents (the owner's rule): PRINTING is on paper that already has the letterhead printed, so it
//                 uses the lab's print design (printDesign, default 'pad': no hospital header, the pad's blank gaps);
//                 VIEWING or SENDING (on screen, links, the patient's and the doctors' copies) always has the hospital
//                 letterhead (viewDesign, fixed 'letterhead'). See L.reportOpts in lis-report.js.
//                   GET  /api/l/pad/designs            the designs (lab staff), POST (lab admin) saves them
//                   GET  /api/l/pad/calibration.pdf    ?id= or ?d={unsaved design} — rulers and the printable box
//                   GET  /api/l/pad/preview.pdf        ?d={design} — a made-up report printed with the design
//                   GET  /api/l/pad/mm-designs         (lab admin) MediMaster's staged print designs, raw, with the
//                                                      margins read from their HTML (lib/lis-mmmargin.js)
//                 Report PDF routes print with ?print=1 (the lab's print design) or ?design=<id> (that design).
//   labRowCtl     per test on an order: rows left off the report (item.hide = [param codes]), a new page before the
//                 test (item.pageBreak), no comment / interpretation lines (item.noInterp — also set from the Print
//                 options panel, lis-printopt.js, and printed that way whatever this switch says).
//                   POST /api/l/orders/:id/items/:itemId/rowctl
//   labCombined   one report for several orders of the same patient.
//                   GET  /api/l/combined/:orderId       the patient's orders that have approved tests
//                   GET  /api/l/combined.pdf?ids=a,b&design=
//   labPdfReport  a PDF uploaded to a test (an outside lab's report, a scan) is delivered as its report: after our
//                 pages, or alone. Files are kept private like the other lab uploads (ctx.privateDir, lis-*.pdf).
//                   POST/DELETE/GET /api/l/orders/:id/items/:itemId/report-pdf
//   labFindings   finding templates per test (MediMaster's "Reference"): named texts for the test's note, narrative
//                 fields or a parameter, picked from a menu or typed as ".code" + Tab.  Stored in masters (M.findings).
//                   GET /api/l/findings (lab staff), POST /api/l/findings and DELETE /api/l/findings/:id (lab admin)
// Every change is written to the lab audit log and, on an order, to its history.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const labpdf = require('./labpdf');
const pdfmerge = require('./pdfmerge');
const mmMargin = require('./lis-mmmargin');

// The margin limits shared by every place that sets report margins (lis.js settings, lis-tools.js layout, designs):
// top / bottom up to 100 mm each (A4 is 297 mm tall), left / right up to 50 mm each.
const MARGIN_MAX = { top: 100, bottom: 100, left: 50, right: 50 };
const clampMm = (v, side) => Math.min(MARGIN_MAX[side] || 100, Math.max(0, Math.round((Number(v) || 0) * 2) / 2));
// Extra blank space between two tests on a report (testGap: e.g. between CBC and CRP) and, on top of it, before each
// further department (deptGap), in mm, 0–30. 0 is the spacing reports always had, so existing reports do not change.
// Used by our own reports (lis-report.js) and MediMaster's copied reports (lis-mm.js → labpdf.write).
const GAP_MAX = 30;
const clampGap = (v) => Math.min(GAP_MAX, Math.max(0, Math.round((Number(v) || 0) * 2) / 2));

const BUILT_IN = [
  { id: 'letterhead', name: 'With letterhead', letterhead: true, top: 0, bottom: 0, left: 0, right: 0, fontScale: 0, testGap: 0, deptGap: 0, deptPage: true, builtIn: true },
  { id: 'pad', name: 'Without letterhead (pre-printed pad)', letterhead: false, top: 45, bottom: 30, left: 15, right: 15, fontScale: 0, testGap: 0, deptGap: 0, deptPage: true, builtIn: true },
];

function mount(app, L) {
  const { ctx, S, M, G, save, audit, whoOf, now, rid, clean, text, isObj } = L;
  const acc = require('./accounts');
  const label = (a) => acc.displayName(a);
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const isDone = (i) => ['verified', 'sent'].includes(i.status);
  const feature = (id) => (ctx.feature ? ctx.feature(id) : true);
  const enter = G.any(['technician', 'verifier'], 'Only lab technicians or verifiers can change this.');

  // ---------------------------------------------------------------- designs
  const D = store.read('lisDesigns', null) || {};
  function readDesign(b, cur) {
    const d = Object.assign({}, cur || {});
    d.name = clean(b.name ?? d.name, 60) || d.name || 'Design';
    if (!d.builtIn) d.letterhead = !!(b.letterhead ?? d.letterhead);
    ['top', 'bottom', 'left', 'right'].forEach((k) => { if (b[k] !== undefined) d[k] = clampMm(b[k], k); else d[k] = clampMm(d[k], k); });
    const f = Number(b.fontScale ?? d.fontScale);
    d.fontScale = f >= 0.85 && f <= 1.15 ? Math.round(f * 100) / 100 : 0;
    ['testGap', 'deptGap'].forEach((k) => { d[k] = clampGap(b[k] !== undefined ? b[k] : d[k]); });
    // "Start each department on a new page": on unless the lab admin unticked it (designs saved before it existed: on)
    const dp = b.deptPage !== undefined ? b.deptPage : d.deptPage;
    d.deptPage = !(dp === false || dp === 0 || dp === '0' || dp === 'false');
    d.note = clean(b.note ?? d.note ?? '', 200);
    return d;
  }
  // First run: the two built-in designs; the pad's top / bottom start from the old plain-paper margins if they were set.
  if (!Array.isArray(D.list) || !D.list.length) {
    D.list = BUILT_IN.map((x) => Object.assign({}, x));
    const st = M.settings || {};
    if (st.letterhead === false && (Number(st.marginTop) || Number(st.marginBottom))) Object.assign(D.list[1], { top: clampMm(st.marginTop, 'top'), bottom: clampMm(st.marginBottom, 'bottom') });
    store.write('lisDesigns', D);
  }
  // The design used when printing: the pre-printed pad unless the lab admin chose another (the old "lab default",
  // which was the letterhead on most labs, is not carried over: printing is on the pad now).
  if (!D.printDesign) { D.printDesign = 'pad'; delete D.default; store.write('lisDesigns', D); }
  BUILT_IN.forEach((b) => { if (!D.list.some((x) => x.id === b.id)) D.list.push(Object.assign({}, b)); });
  const designById = (id) => D.list.find((x) => x.id === id);
  const printId = () => (designById(D.printDesign) ? D.printDesign : 'pad');
  // The gaps a report uses: its design's, else (viewing / sending, which always has the letterhead) the "With
  // letterhead" design's — the view design. { test, dept } in mm; zeros keep the old spacing.
  L.gapsOf = (design) => {
    const d = design || designById('letterhead') || {};
    return { test: clampGap(d.testGap), dept: clampGap(d.deptGap) };
  };
  // Each department (Haematology, Biochemistry, Serology …) on a page of its own, with the report's header, signatures
  // and footer note, as MediMaster printed: the design's tick, else the "With letterhead" design's. On by default.
  L.deptPageOf = (design) => {
    const d = design || designById('letterhead') || {};
    return d.deptPage !== false;
  };
  // A design for a print route: only while labPad is on, else the usual PDF (null).
  L.designFor = (id) => {
    if (!feature('labPad') || !id) return null;
    const d = designById(String(id));
    return d ? Object.assign({}, d) : null;
  };
  // The design a PRINT uses: the one asked for (?design=, staff picked it), else the lab's print design.
  L.printDesignFor = (id) => {
    if (!feature('labPad')) return null;
    const d = (id && designById(String(id))) || designById(printId());
    return d ? Object.assign({}, d) : null;
  };
  function designsView() {
    const mm = store.read('lisMMMasters', null);
    const mmDesigns = mm && mm.ref && Array.isArray(mm.ref.printDesign) ? mm.ref.printDesign.map((x) => clean(x && (x.design_Name || x.designName || x.name), 80)).filter(Boolean) : [];
    return { list: D.list, printDesign: printId(), viewDesign: 'letterhead', default: printId(), caps: Object.assign({ gap: GAP_MAX }, MARGIN_MAX), mmDesigns, at: D.at || '', by: D.by || '' };
  }
  app.get('/api/l/pad/designs', G.lab, (req, res) => res.json(designsView()));
  app.post('/api/l/pad/designs', G.admin, (req, res) => {
    const b = req.body || {};
    if (!Array.isArray(b.list)) return res.status(400).json({ error: 'Nothing to save' });
    const out = [], names = new Set();
    for (const x of b.list.slice(0, 20)) {
      if (!isObj(x)) continue;
      const cur = designById(String(x.id || '')) || null;
      const d = readDesign(x, cur || { id: rid('PD'), letterhead: false });
      if (!cur) delete d.builtIn;
      if (names.has(d.name.toLowerCase())) return res.status(400).json({ error: `Two designs are called “${d.name}”. Give each its own name.` });
      if (!d.letterhead && d.top + d.bottom > 200) return res.status(400).json({ error: `${d.name}: the top and bottom blank space together leave too little room (at most 200 mm together).` });
      names.add(d.name.toLowerCase());
      out.push(d);
    }
    BUILT_IN.forEach((bi) => { if (!out.some((x) => x.id === bi.id)) out.unshift(Object.assign({}, designById(bi.id) || bi)); });
    D.list = out;
    const want = b.printDesign !== undefined ? b.printDesign : b.default;
    if (want !== undefined) D.printDesign = designById(String(want)) ? String(want) : 'pad';
    D.at = now(); D.by = label(req.acct);
    store.write('lisDesigns', D);
    audit(whoOf(req.acct), 'print-designs', `print: ${printId()}`, JSON.stringify(D.list.map((x) => [x.name, x.letterhead ? 'LH' : `${x.top}/${x.bottom}/${x.left}/${x.right}`, x.fontScale || '', `gap ${x.testGap || 0}/${x.deptGap || 0}`, x.deptPage === false ? 'dept same page' : 'dept new page'])));
    res.json(Object.assign({ ok: true }, designsView()));
  });
  // MediMaster's own print designs as staged (lab admin only): name, page size, type, extra, the HTML and the margins
  // read from it. The pad design takes the suggestion of "Without LetterHead" (the one the lab printed with).
  app.get('/api/l/pad/mm-designs', G.admin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const mm = store.read('lisMMMasters', null);
    const raw = mm && mm.ref && Array.isArray(mm.ref.printDesign) ? mm.ref.printDesign.filter(isObj).slice(0, 50) : [];
    const str = (v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));
    const list = raw.map((x) => {
      const html = typeof x.design_Data === 'string' ? x.design_Data : str(x.design_Data);
      const p = mmMargin.parse(html, x.design_Extra);
      return { name: clean(x.design_Name || x.designName || x.name, 120) || '(no name)', pageSize: str(x.pageSize).slice(0, 80), design_Type: str(x.design_Type).slice(0, 200), design_Extra: str(x.design_Extra).slice(0, 4000), length: html.length, design_Data: html, suggested: p.suggested, found: p.found.slice(0, 20) };
    });
    let pick = list.findIndex((x) => /without\s*letter\s*head/i.test(x.name));
    if (pick < 0) pick = list.findIndex((x) => Object.values(x.suggested).some((v) => v !== null));
    audit(whoOf(req.acct), 'mm-print-designs', String(list.length), pick >= 0 ? list[pick].name : '');
    res.json({ list, pick, at: (mm && mm.at) || '' });
  });

  // A design from the query: ?d={…unsaved values…} (the editor), else ?id=
  function designOfQuery(req) {
    let b = null;
    try { b = req.query.d ? JSON.parse(String(req.query.d).slice(0, 2000)) : null; } catch (_) { b = null; }
    const cur = designById(String(req.query.id || (b && b.id) || '')) || null;
    if (!b) return cur ? Object.assign({}, cur) : null;
    return readDesign(b, cur || { id: 'unsaved', letterhead: false });
  }

  // ---------------------------------------------------------------- calibration page
  // Millimetre rulers along the top and left edges of the paper, the printable box of the design with its offsets
  // written beside it, a 100 mm line to check the printer does not shrink the page, and how to use it.
  app.get('/api/l/pad/calibration.pdf', G.lab, (req, res) => {
    const d = designOfQuery(req) || Object.assign({}, designById('pad'));
    const pad = d.letterhead ? Object.assign({}, d, { letterhead: false }) : d;
    const fr = labpdf.frameOf(pad), MMPT = labpdf.MMPT, W = labpdf.PAGE.w, H = labpdf.PAGE.h;
    audit(whoOf(req.acct), 'pad-calibration', d.name, `${pad.top}/${pad.bottom}/${pad.left}/${pad.right}`);
    L.pdfJob(res, () => {
      const doc = new labpdf.PDFDocument({ size: 'A4', margin: 0, info: { Title: `Calibration page — ${d.name}`, Author: 'NIKO Hospital laboratory' } });
      res.type('application/pdf'); res.set('Cache-Control', 'private, no-store'); res.set('Content-Disposition', 'inline; filename="pad-calibration.pdf"');
      doc.pipe(res);
      const blue = '#1f5fae', red = '#b42318';
      // the blank (pre-printed) areas, lightly shaded
      doc.save().fillOpacity(0.08);
      doc.rect(0, 0, W, fr.y0).fill(blue); doc.rect(0, fr.y1, W, H - fr.y1).fill(blue);
      doc.rect(0, fr.y0, fr.x0, fr.y1 - fr.y0).fill(blue); doc.rect(fr.x1, fr.y0, W - fr.x1, fr.y1 - fr.y0).fill(blue);
      doc.restore();
      // rulers: a tick every mm, longer every 5 mm, numbered every 10 mm
      doc.lineWidth(0.4).strokeColor('#000').fillColor('#000').font('Helvetica').fontSize(5.5);
      for (let mm = 0; mm * MMPT <= W; mm++) {
        const x = mm * MMPT, len = mm % 10 === 0 ? 6 : mm % 5 === 0 ? 4 : 2;
        doc.moveTo(x, 0).lineTo(x, len * MMPT).stroke();
        if (mm % 10 === 0 && mm) doc.text(String(mm), x - 8, 6.4 * MMPT, { width: 16, align: 'center', lineBreak: false });
      }
      for (let mm = 0; mm * MMPT <= H; mm++) {
        const y = mm * MMPT, len = mm % 10 === 0 ? 6 : mm % 5 === 0 ? 4 : 2;
        doc.moveTo(0, y).lineTo(len * MMPT, y).stroke();
        if (mm % 10 === 0 && mm) doc.text(String(mm), 6.4 * MMPT, y - 2.5, { width: 16, lineBreak: false });
      }
      // the printable box and its corner marks
      doc.save().lineWidth(1).strokeColor(red).dash(4, { space: 3 }).rect(fr.x0, fr.y0, fr.x1 - fr.x0, fr.y1 - fr.y0).stroke().undash().restore();
      [[fr.x0, fr.y0], [fr.x1, fr.y0], [fr.x0, fr.y1], [fr.x1, fr.y1]].forEach(([x, y]) => { doc.lineWidth(0.8).strokeColor(red).moveTo(x - 8, y).lineTo(x + 8, y).stroke().moveTo(x, y - 8).lineTo(x, y + 8).stroke(); });
      // offsets, written beside the box
      const lab = (t, x, y, w, align) => { doc.fillColor(red).font('Helvetica-Bold').fontSize(8).text(t, x, y, { width: w, align: align || 'center', lineBreak: false }); };
      const cx = (fr.x0 + fr.x1) / 2;
      if (fr.y0 > 30) { doc.save().strokeColor(red).lineWidth(0.6).moveTo(cx, 22).lineTo(cx, fr.y0).stroke().restore(); lab(`Top blank space ${pad.top} mm`, cx + 4, Math.max(24, fr.y0 / 2 - 4), 150, 'left'); }
      else lab(`Top blank space ${pad.top} mm`, cx - 75, fr.y0 + 4, 150);
      lab(`Bottom blank space ${pad.bottom} mm`, cx - 90, fr.y1 + 6 < H - 12 ? fr.y1 + 6 : fr.y1 - 14, 180);
      doc.save().rotate(-90, { origin: [fr.x0 + 10, (fr.y0 + fr.y1) / 2] });
      lab(`Left ${pad.left} mm`, fr.x0 + 10 - 50, (fr.y0 + fr.y1) / 2, 100);
      doc.restore();
      doc.save().rotate(90, { origin: [fr.x1 - 10, (fr.y0 + fr.y1) / 2] });
      lab(`Right ${pad.right} mm`, fr.x1 - 10 - 50, (fr.y0 + fr.y1) / 2, 100);
      doc.restore();
      // inside the box: what this is and how to use it
      const ix = fr.x0 + 26, iw = Math.max(120, fr.x1 - fr.x0 - 52);
      let y = fr.y0 + 20;
      doc.fillColor(blue).font('Helvetica-Bold').fontSize(13); labpdf.text(doc, `Calibration page — ${d.name}`, ix, y, { width: iw, bold: true }); y = doc.y + 4;
      doc.fillColor('#333').font('Helvetica').fontSize(9).text(`Printed ${L.bsTime(now())} BS. The report prints only inside the red dashed box.`, ix, y, { width: iw }); y = doc.y + 10;
      const steps = [
        'Print this page at 100 % (“Actual size”). Do not choose “Fit to page”.',
        'Check the 100 mm line below with a ruler. If it is shorter, the printer is shrinking the page: switch off scaling.',
        'Lay this page on top of a sheet of the letter pad (or print it on a pad sheet) and hold both against the light.',
        'Read on the rulers where the pad’s printed header ends and where its footer starts. Add a few mm of room.',
        'Type those numbers as the top and bottom blank space of the design, save, and print this page again to check.',
        'The rulers start at the very edge of the paper. If the first millimetres are missing, the printer cannot print there.',
      ];
      steps.forEach((t, k) => { doc.fillColor('#000').fontSize(9.5); labpdf.text(doc, `${k + 1}. ${t}`, ix, y, { width: iw }); y = doc.y + 4; });
      y += 10;
      // the 100 mm check line
      const lx = ix, lw = 100 * MMPT;
      if (lx + lw < fr.x1 - 4) {
        doc.lineWidth(1).strokeColor('#000').moveTo(lx, y + 6).lineTo(lx + lw, y + 6).stroke();
        for (let k = 0; k <= 10; k++) doc.moveTo(lx + k * 10 * MMPT, y + (k % 5 ? 3 : 0)).lineTo(lx + k * 10 * MMPT, y + 12).stroke();
        doc.fillColor('#000').font('Helvetica').fontSize(8).text('This line is exactly 100 mm long', lx, y + 15, { width: lw, align: 'center' });
        y += 34;
      }
      // the settings in one line
      doc.fillColor('#555').fontSize(8.5).text(`Design settings: top ${pad.top} mm · bottom ${pad.bottom} mm · left ${pad.left} mm · right ${pad.right} mm${fr.s < 0.99 ? ` · the report is shrunk to ${Math.round(fr.s * 100)} % to fit the width` : ''}.`, ix, y, { width: iw });
      doc.end();
    });
  });
  // A made-up report printed with a design (the editor's preview); nothing is saved or logged.
  app.get('/api/l/pad/preview.pdf', G.lab, (req, res) => {
    const d = designOfQuery(req);
    if (!d) return res.status(404).json({ error: 'Choose a design' });
    const t = S.tests.find((x) => x.layout === 'table' && (x.params || []).length >= 3) || S.tests.find((x) => x.layout === 'table');
    if (!t) return res.status(404).json({ error: 'Add a test first' });
    const results = {};
    (t.params || []).filter((p) => !p.hidden).forEach((p, k) => { const r = p.ranges && p.ranges[0]; const lo = r && Number(r.low), hi = r && Number(r.high); results[p.code] = { v: p.type === 'num' || p.type === 'formula' ? String(lo >= 0 && hi > lo ? Math.round(((lo + hi) / 2) * 10) / 10 : 5 + k) : (p.choices && p.choices[0]) || 'Nil', flag: k === 1 ? 'H' : '', range: lo >= 0 && hi > lo ? `${lo} - ${hi}` : '' }; });
    const at = now();
    const o = { id: 'PREVIEW', labNo: 'SAMPLE-0001', date: L.today(), patient: { name: 'Sample Patient (preview)', age: 35, ageUnit: 'Y', sex: 'Female', hn: 'NH-PREVIEW' }, refDoctor: { name: 'Dr. Example' }, clinical: '',
      samples: [{ id: 'S1', collectedAt: at, receivedAt: at, status: 'received' }], report: { vtoken: 'PREVIEW' },
      items: [{ id: 'I1', testId: t.id, code: t.code, name: t.name, dept: t.dept, layout: 'table', status: 'verified', results, verifiedAt: at, verifiedBy: 'Lab verifier', sampleId: 'S1' }] };
    L.previewPdf(res, o, { design: d, req });
  });

  // ---------------------------------------------------------------- row controls
  L.rowCtlOn = () => feature('labRowCtl');
  function itemOf(req, res) {
    const o = L.orderById(req.params.id); if (!o) { res.status(404).json({ error: 'This order was not found.' }); return null; }
    const i = o.items.find((x) => x.id === req.params.itemId); if (!i) { res.status(404).json({ error: 'This test was not found on the order.' }); return null; }
    if (i.status === 'cancelled') { res.status(409).json({ error: 'This test is cancelled.' }); return null; }
    return { o, i };
  }
  const rowView = (i) => ({ id: i.id, hide: i.hide || [], pageBreak: !!i.pageBreak, noInterp: !!i.noInterp });
  app.post('/api/l/orders/:id/items/:itemId/rowctl', enter, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, b = req.body || {}, a = req.acct;
    if (isDone(i) && !L.can(a, 'verifier')) return res.status(403).json({ error: 'This test is approved. Only a verifier can change how it prints.' });
    const t = L.testById(i.testId) || { params: [] }, codes = (t.params || []).map((p) => p.code), was = JSON.stringify(rowView(i)), what = [];
    let hide = Array.isArray(i.hide) ? i.hide.slice() : [];
    if (Array.isArray(b.hide)) hide = b.hide.map((c) => String(c).toUpperCase()).filter((c) => codes.includes(c));
    if (b.code !== undefined) {
      const c = String(b.code).toUpperCase();
      if (!codes.includes(c)) return res.status(400).json({ error: 'This row is not part of the test.' });
      const p = t.params.find((x) => x.code === c);
      hide = hide.filter((x) => x !== c); if (b.show === false) hide.push(c);
      what.push(`${p.name} ${b.show === false ? 'left off' : 'shown on'} the report`);
    }
    if (hide.length) i.hide = [...new Set(hide)]; else delete i.hide;
    if (b.pageBreak !== undefined) { if (b.pageBreak) i.pageBreak = true; else delete i.pageBreak; what.push(b.pageBreak ? 'new page before it' : 'no new page before it'); }
    if (b.noInterp !== undefined) { if (b.noInterp) i.noInterp = true; else delete i.noInterp; what.push(b.noInterp ? 'comments left off the report' : 'comments printed'); }
    if (JSON.stringify(rowView(i)) === was) return res.json({ ok: true, item: rowView(i), unchanged: true });
    L.history(o, a, `${i.code} print: ${what.join(', ') || 'rows changed'}`);
    // a row left off the report is not needed: a partly typed test whose only empty rows are now unticked is complete
    // (ready to approve), so "Approve & print" approves and prints the rest of it
    const grew = (i.hide || []).some((c) => !JSON.parse(was).hide.includes(c));
    if (grew && i.status === 'running' && i.layout === 'table' && L.rowsComplete && L.rowsComplete(i)) {
      i.status = 'resulted'; i.completedAt = now(); i.completedBy = label(a); i.completedById = a.id;
      L.history(o, a, `${i.code} completed (the empty rows are left off the report)`);
    }
    save('orders');
    audit(whoOf(a), 'report-rows', `${o.labNo} ${i.code}`, `${was} → ${JSON.stringify(rowView(i))}`);
    res.json({ ok: true, item: rowView(i), status: i.status });
  });

  // The order of the tests on the report (Quick Report: "Reorder" drag / Ctrl+↑↓, "Reset order"). The tests of the order
  // are kept in this order (o.items), so the grid, the order page and the PDF all follow it; the first order is kept in
  // o.itemOrig for "Reset order". Body: { ids: [itemId, …] } or { reset: true }.
  app.post('/api/l/orders/:id/item-order', enter, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'This order was not found.' });
    if (o.cancelled) return res.status(409).json({ error: 'This order is cancelled.' });
    const b = req.body || {}, a = req.acct, was = o.items.map((i) => i.id).join(',');
    if (!Array.isArray(o.itemOrig)) o.itemOrig = o.items.map((i) => i.id);
    let want;
    if (b.reset) want = o.itemOrig.slice();
    else if (Array.isArray(b.ids)) want = b.ids.map(String).slice(0, 200);
    else return res.status(400).json({ error: 'Send the new order of the tests.' });
    const pos = (id) => { const k = want.indexOf(id); return k < 0 ? want.length + o.itemOrig.indexOf(id) : k; };
    o.items.sort((x, y) => pos(x.id) - pos(y.id));
    const now2 = o.items.map((i) => i.id).join(',');
    if (now2 === was) return res.json({ ok: true, ids: o.items.map((i) => i.id), unchanged: true });
    L.history(o, a, b.reset ? 'tests back in their first order on the report' : `order of the tests on the report: ${o.items.filter((i) => i.status !== 'cancelled').map((i) => i.short || i.code).join(', ')}`);
    save('orders');
    audit(whoOf(a), 'report-order', o.labNo, now2);
    res.json({ ok: true, ids: o.items.map((i) => i.id) });
  });

  // ---------------------------------------------------------------- combined report
  function patientOrders(o) {
    return S.orders.filter((x) => !x.cancelled && x.patient.hpatientId === o.patient.hpatientId && live(x).some(isDone)).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  }
  app.get('/api/l/combined/:orderId', G.lab, (req, res) => {
    const o = L.orderById(req.params.orderId); if (!o) return res.status(404).json({ error: 'This order was not found.' });
    res.json({ patient: { name: o.patient.name, hn: o.patient.hn }, orders: patientOrders(o).slice(-60).reverse().map((x) => ({ id: x.id, labNo: x.labNo, date: x.date, at: x.at, tests: live(x).filter(isDone).map((i) => i.short || i.code), pending: live(x).filter((i) => !isDone(i)).map((i) => i.short || i.code), current: x.id === o.id })) });
  });
  app.get('/api/l/combined.pdf', G.lab, (req, res) => {
    const ids = [...new Set(String(req.query.ids || '').split(',').filter(Boolean))].slice(0, 20);
    const list = ids.map((id) => L.orderById(id)).filter(Boolean);
    if (list.length < 2) return res.status(400).json({ error: 'Choose at least two orders for a combined report.' });
    if (list.some((x) => x.patient.hpatientId !== list[0].patient.hpatientId)) return res.status(400).json({ error: 'A combined report is for one patient: the chosen orders belong to different patients.' });
    if (list.some((x) => x.cancelled || !live(x).some(isDone))) return res.status(409).json({ error: 'Every chosen order needs at least one approved test.' });
    list.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const multiDate = new Set(list.map((x) => x.date)).size > 1, last = list[list.length - 1];
    const m = {
      id: 'COMBINED', labNo: list.map((x) => x.labNo).join(', '), date: last.date, at: last.at, patient: Object.assign({}, last.patient),
      refDoctor: (list.slice().reverse().find((x) => x.refDoctor && x.refDoctor.name) || {}).refDoctor || null, clientId: '', clinical: [...new Set(list.map((x) => x.clinical).filter(Boolean))].join('; '),
      samples: [].concat(...list.map((x) => x.samples)), report: {}, verifierComment: [...new Set(list.filter((x) => !x.noComment).map((x) => x.verifierComment).filter(Boolean))].join(' '),
      // the people on it: everyone printed on at least one of the orders (their own ticks, Print options)
      approvers: L.sigTicks ? Object.fromEntries(M.signatories.map((s) => { const ts = list.map((x) => L.sigTicks(x, s.id)); return [s.id, { print: ts.some((t) => t.print), sign: ts.some((t) => t.sign) }]; })) : undefined,
      items: [].concat(...list.map((x) => live(x).filter(isDone).map((i) => Object.assign({}, i, { name: multiDate ? `${i.name} (${L.bsDay(x.date)})` : i.name })))),
    };
    list.forEach((x) => L.logDownload(x, 'combined', whoOf(req.acct), req));
    // printed from the order page: a print (the lab's print design unless ?design= says otherwise); ?view=1 views it
    const ro = L.reportOpts(req, req.query.view === '1' ? 'view' : 'print');
    audit(whoOf(req.acct), 'combined-report', m.labNo, ro.design ? `design: ${ro.design.name}` : ro.intent);
    L.sendReports(res, [m], Object.assign(ro, { req, download: !!req.query.download }), `combined-${last.patient.hn || 'report'}.pdf`);
  });

  // ---------------------------------------------------------------- PDF as the report
  L.reportPdfPath = (rp) => (rp && /^[\w.-]+\.pdf$/.test(rp.file || '') ? path.join(ctx.privateDir, rp.file) : null);
  const MODES = { append: 'after our report page', only: 'alone, instead of our report page' };
  app.post('/api/l/orders/:id/items/:itemId/report-pdf', enter, (req, res) => {
    L.priv.single('file')(req, res, (err) => {
      const drop = () => { if (req.file) fs.unlink(req.file.path, () => {}); };
      if (err) { drop(); return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The PDF is bigger than 10 MB. Scan it in black and white or at a lower resolution and try again.' : 'The file could not be received. Try again.' }); }
      const f = itemOf(req, res); if (!f) return drop();
      const { o, i } = f, a = req.acct;
      if (!req.file) return res.status(400).json({ error: 'Choose a PDF file (up to 10 MB).' });
      if (isDone(i)) { drop(); return res.status(409).json({ error: 'This test is already approved. Amend it first, or ask a verifier.' }); }
      let head = Buffer.alloc(0), pages = 0;
      try { const fd = fs.openSync(req.file.path, 'r'); head = Buffer.alloc(1024); const n = fs.readSync(fd, head, 0, 1024, 0); fs.closeSync(fd); head = head.subarray(0, n); } catch (_) { head = Buffer.alloc(0); }
      if (req.file.mimetype !== 'application/pdf' || !head.toString('latin1').replace(/^\uFEFF?\s*/, '').startsWith('%PDF-')) { drop(); return res.status(400).json({ error: 'This is not a PDF file. Choose the PDF of the report (a picture can be attached as a file instead).' }); }
      try { pages = pdfmerge.pageCount(fs.readFileSync(req.file.path)); } catch (e) {
        drop();
        return res.status(400).json({ error: e.message === 'encrypted' ? 'This PDF is password-protected. Ask for a copy without a password, or print it to a new PDF and upload that.' : 'This PDF could not be read. Open it and save (or print) it again as a PDF, then upload that.' });
      }
      if (!pages) { drop(); return res.status(400).json({ error: 'This PDF has no pages.' }); }
      const mode = MODES[req.body && req.body.mode] ? req.body.mode : 'append';
      if (i.reportPdf) { i.files = i.files || []; i.files.push({ file: i.reportPdf.file, name: `(replaced report) ${i.reportPdf.name}`, type: 'application/pdf', at: i.reportPdf.at, by: i.reportPdf.by }); }
      i.reportPdf = { file: req.file.filename, name: clean(req.file.originalname, 120) || 'report.pdf', size: req.file.size, pages, mode, at: now(), by: label(a) };
      // the uploaded report is the result: the sample is taken as received and the test as complete (ready to approve)
      const s = o.samples.find((y) => y.id === i.sampleId);
      if (s && (s.status === 'ordered' || s.status === 'collected')) L.receive(o, s, a);
      if (!['resulted'].includes(i.status)) { i.status = 'resulted'; i.completedAt = now(); i.completedBy = label(a); i.completedById = a.id; }
      i.enteredAt = now(); i.enteredBy = label(a);
      L.history(o, a, `${i.code}: PDF uploaded as the report (${pages} page${pages === 1 ? '' : 's'}, printed ${MODES[mode]})`);
      save('orders');
      audit(whoOf(a), 'report-pdf', `${o.labNo} ${i.code}`, `${i.reportPdf.name} ${req.file.size} bytes, ${pages} pages, ${mode}`);
      res.json({ ok: true, order: L.fullView(o, a) });
    });
  });
  app.delete('/api/l/orders/:id/items/:itemId/report-pdf', enter, (req, res) => {
    const f = itemOf(req, res); if (!f) return;
    const { o, i } = f, a = req.acct;
    if (!i.reportPdf) return res.status(404).json({ error: 'No PDF report on this test.' });
    if (isDone(i)) return res.status(409).json({ error: 'This test is already approved. Amend it first, or ask a verifier.' });
    // kept as an ordinary attached file, so nothing is lost
    i.files = i.files || [];
    i.files.push({ file: i.reportPdf.file, name: `(removed report) ${i.reportPdf.name}`, type: 'application/pdf', at: i.reportPdf.at, by: i.reportPdf.by });
    delete i.reportPdf;
    const hasAny = Object.keys(i.results || {}).length || (i.culture && i.culture.growth) || (i.narrative && i.narrative.impression);
    if (i.status === 'resulted' && !hasAny) i.status = 'received';
    L.history(o, a, `${i.code}: PDF report taken off (kept in the test's files)`);
    save('orders');
    audit(whoOf(a), 'report-pdf-remove', `${o.labNo} ${i.code}`, '');
    res.json({ ok: true, order: L.fullView(o, a) });
  });
  app.get('/api/l/orders/:id/items/:itemId/report-pdf', G.lab, (req, res) => {
    const o = L.orderById(req.params.id), i = o && o.items.find((x) => x.id === req.params.itemId);
    if (!i || !i.reportPdf) return res.status(404).json({ error: 'Not found' });
    L.sendPrivate(res, { file: i.reportPdf.file, type: 'application/pdf', name: i.reportPdf.name }, !!req.query.download);
  });

  // ---------------------------------------------------------------- finding templates
  if (!Array.isArray(M.findings)) M.findings = [];
  const TARGETS = ['note', 'gross', 'micro', 'impression'];
  function readFinding(b, cur) {
    const t = L.testById(String(b.testId || (cur && cur.testId) || ''));
    if (!t) return { error: 'Choose the test this template is for.' };
    let target = String(b.target ?? (cur && cur.target) ?? 'note');
    if (target.startsWith('P:')) { const c = target.slice(2).toUpperCase(); if (!(t.params || []).some((p) => p.code === c && p.type !== 'formula')) return { error: 'Choose where the text goes.' }; target = `P:${c}`; }
    else if (!TARGETS.includes(target)) target = t.layout === 'narrative' ? 'impression' : 'note';
    const name = clean(b.name ?? (cur && cur.name), 80);
    if (name.length < 2) return { error: 'Give the template a name.' };
    const body = text(b.text ?? (cur && cur.text), 4000);
    if (!body.trim()) return { error: 'Type the text of the template.' };
    const code = clean(b.code ?? (cur && cur.code) ?? '', 12).toLowerCase().replace(/^\./, '');
    if (code && !/^[a-z0-9]{1,12}$/.test(code)) return { error: 'The short code may have only letters and digits (for example “nad”).' };
    if (code && M.findings.some((x) => x.testId === t.id && x.code === code && (!cur || x.id !== cur.id))) return { error: `The short code “.${code}” is already used for ${t.name}.` };
    return { f: { id: (cur && cur.id) || rid('FT'), testId: t.id, target, name, code, text: body, at: now() } };
  }
  app.get('/api/l/findings', G.lab, (req, res) => {
    const tid = String(req.query.testId || '');
    res.json({ list: M.findings.filter((x) => !tid || x.testId === tid) });
  });
  app.post('/api/l/findings', G.admin, (req, res) => {
    const b = req.body || {}, cur = b.id ? M.findings.find((x) => x.id === b.id) : null;
    if (b.id && !cur) return res.status(404).json({ error: 'This template was not found. Reload the page.' });
    if (!cur && M.findings.length >= 2000) return res.status(400).json({ error: 'There are too many templates. Remove some first.' });
    const r = readFinding(b, cur);
    if (r.error) return res.status(400).json({ error: r.error });
    r.f.by = label(req.acct);
    if (cur) Object.assign(cur, r.f); else M.findings.push(r.f);
    save('masters');
    audit(whoOf(req.acct), cur ? 'finding-edit' : 'finding-add', r.f.name, `${(L.testById(r.f.testId) || {}).code} ${r.f.target}${r.f.code ? ` .${r.f.code}` : ''}`);
    res.json({ ok: true, finding: cur || r.f, list: M.findings });
  });
  app.delete('/api/l/findings/:id', G.admin, (req, res) => {
    const k = M.findings.findIndex((x) => x.id === req.params.id);
    if (k < 0) return res.status(404).json({ error: 'This template was not found.' });
    const [f] = M.findings.splice(k, 1);
    save('masters');
    audit(whoOf(req.acct), 'finding-remove', f.name, (L.testById(f.testId) || {}).code || '');
    res.json({ ok: true, list: M.findings });
  });
}

module.exports = { mount, MARGIN_MAX, clampMm, BUILT_IN };
