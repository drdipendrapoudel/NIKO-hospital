// Lab portal — reports: the PDF (letterhead or plain paper for pre-printed stationery, a client centre's own header,
// departments with their tests, flags in bold, the range that matched the patient, culture and narrative layouts,
// signatories by department, "Page x of y", "End of report", the amended mark and a QR code to the
// public verification page), tube labels (Code 39), the verification page /v/<token> (says the report is genuine and
// shows nothing of the results), signed time-limited download links /r/<token> (downloads logged), delivery (the
// patient's website account, email, WhatsApp one-tap or automatic when the Meta keys are set, SMS, the referring
// doctor, the client centre), bulk print / send of the day's verified reports and the cumulative report of a patient.
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const acc = require('./accounts');
const labpdf = require('./labpdf');
const QR = require('./qr');
const C39 = require('../public/assets/code39.js');
const BS = require('../public/assets/bs.js');
const notifyLib = require('./notify');

const MM = 72 / 25.4;
const BLUE = '#1f5fae';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => (n < 10 ? '0' : '') + n;
// "2083-09-01 14:05" (BS date, Nepal time) from an ISO time
function bsTime(iso, noTime) {
  if (!iso) return '';
  const np = new Date(Date.parse(iso) + 345 * 60e3), ymd = np.toISOString().slice(0, 10), b = BS.toBS(ymd);
  const d = b ? `${b.y}-${pad(b.m)}-${pad(b.d)}` : ymd;
  return noTime ? d : `${d} ${np.toISOString().slice(11, 16)}`;
}
const bsDay = (ymd) => { const b = BS.toBS(ymd); return b ? `${b.y}-${pad(b.m)}-${pad(b.d)}` : ymd; };
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).map((w) => `${[...w][0].toUpperCase()}.`).join(' ');

function mount(app, L) {
  const { ctx, S, M, save, audit, whoOf, G, now, clean, core } = L;
  const label = (a) => acc.displayName(a);
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const isDone = (i) => ['verified', 'sent'].includes(i.status);
  // a test on hold (lis-approve.js, feature labApproval) is not printed until it is released
  const isOut = (i) => isDone(i) && !(L.heldNote && L.heldNote(i));
  // Who signs a report of these tests: per test, the test's own approvers (Test Approver Setup) when set, else the
  // signatories of its department (a signatory with no department signs every report).
  L.signatoriesFor = (items) => {
    const ids = new Set();
    items.forEach((i) => {
      const own = ((L.testById(i.testId) || {}).approvers || []).filter((id) => M.signatories.some((x) => x.id === id));
      if (own.length) own.forEach((id) => ids.add(id));
      else M.signatories.forEach((x) => { if (!(x.depts || []).length || (x.depts || []).includes(i.dept)) ids.add(x.id); });
    });
    return M.signatories.filter((x) => ids.has(x.id));
  };
  // "Referred by" with the doctor's degrees: from our doctor's website profile, else MediMaster's doctor of that name
  L.refLine = (ref) => {
    const name = String((ref && ref.name) || '').trim();
    if (!name) return '';
    const own = ref.kind === 'inhouse' ? ctx.doctors().find((d) => d.id === ref.id) : null;
    const deg = String((own && own.degrees) || (L.mmDegreesOf ? L.mmDegreesOf(name) : '') || '').trim();
    return deg && !name.toLowerCase().includes(deg.toLowerCase()) ? `${name}, ${deg}` : name;
  };
  // Final once every test of the order is approved and released (a test whose rows are all left off does not count)
  const statusOf = (o, draft) => {
    if (draft) return 'Preliminary';
    if (!live(o).every((i) => isOut(i) || (L.allRowsOff && L.allRowsOff(i)))) return 'Partial';
    return o.report && o.report.amendedAt ? 'Final (amended)' : 'Final';
  };
  L.siteBase = (req) => ctx.siteUrl() || (req ? `${req.protocol}://${req.get('host')}` : '');
  const verifyUrl = (o, req) => (o.report && o.report.vtoken ? `${L.siteBase(req)}/v/${o.report.vtoken}` : '');

  // ---------------------------------------------------------- signed links
  // /r/<orderId>.<expiry seconds base36>.<HMAC-SHA256, 128 bits base64url>; the key is the lab's own (lisKeys).
  function sign(payload) { return crypto.createHmac('sha256', Buffer.from(S.keys.hmac, 'hex')).update(payload).digest('base64url').slice(0, 22); }
  function signedLink(o, days, req) {
    const exp = Math.floor(Date.now() / 1000) + Math.round((days || M.settings.linkDays || 14) * 86400);
    const payload = `${o.id}.${exp.toString(36)}`;
    return { url: `${L.siteBase(req)}/r/${payload}.${sign(payload)}`, expires: new Date(exp * 1000).toISOString() };
  }
  function checkLink(tok) {
    const m = /^([A-Za-z0-9]{4,40})\.([0-9a-z]{1,10})\.([A-Za-z0-9_-]{22})$/.exec(String(tok || ''));
    if (!m) return { error: 'bad' };
    const want = sign(`${m[1]}.${m[2]}`);
    if (!crypto.timingSafeEqual(Buffer.from(want), Buffer.from(m[3]))) return { error: 'bad' };
    if (parseInt(m[2], 36) * 1000 < Date.now()) return { error: 'expired' };
    const o = L.orderById(m[1]);
    if (!o || !live(o).some(isDone)) return { error: 'bad' };
    return { o };
  }
  L.signedLink = signedLink; L.checkLink = checkLink;

  // --------------------------------------------------------------- the PDF
  function signatureFile(s) { return s && s.signature && /^[\w.-]+$/.test(s.signature.file) ? path.join(ctx.privateDir, s.signature.file) : null; }
  function clientHeader(doc, cl) {
    doc.fillColor(BLUE).fontSize(16).font('Helvetica-Bold'); labpdf.text(doc, cl.name, 42, 38, { width: 420, bold: true });
    doc.fillColor('#333').fontSize(9); labpdf.text(doc, [cl.address, cl.phone].filter(Boolean).join(' · '), 42, 60, { width: 420 });
    doc.fillColor(BLUE).fontSize(12).font('Helvetica-Bold').text('LABORATORY REPORT', 42, 74);
    doc.moveTo(42, 96).lineTo(553, 96).strokeColor(BLUE).lineWidth(1.2).stroke();
    return 96;
  }
  // Draws one order's report from a fresh page. opts: letterhead (bool), clientHeader (bool), draft (lab preview of
  // unverified results), req. Returns nothing; page numbers are written by finish().
  // opts.design: a named print design (lis-pad.js, feature labPad): with the letterhead, or without it for the lab's
  // pre-printed pad (blank space kept at the top / bottom / sides, see labpdf.frameOf), with its own font size.
  function drawReport(doc, o, opts) {
    opts = opts || {};
    const design = opts.design || null, frame = labpdf.frameOf(design);
    if (design) opts = Object.assign({}, opts, { frame, letterhead: !!design.letterhead });
    // Phase 7 report layout (lis-tools.js, store lisLayout; a preview passes its own): font size, columns, signature place
    let lay = Object.assign({ fontScale: 1, showUnit: true, showRange: true, sigAlign: 'spread', showEnd: true }, L.layout ? L.layout() : {}, opts.layout || {}, design && design.fontScale ? { fontScale: design.fontScale } : {});
    const fs0 = doc.fontSize, scale = Math.min(1.15, Math.max(0.85, Number(lay.fontScale) || 1));
    // the size applies to the results (from the first department on); the header and patient block keep their size
    lay = Object.assign({}, lay, { fs0, startScale: () => { if (scale !== 1) doc.fontSize = function (n) { return fs0.call(this, n * scale); }; } });
    try { return labpdf.withFrame(doc, frame, () => drawReportBody(doc, o, opts, lay)); } finally { doc.fontSize = fs0; }
  }
  // A test's approver is one of the lab personnel (linked account, else the same name) who is unticked on this report:
  // the "Verified by" line leaves the name off too.
  function sigOff(o, i) {
    if (!L.sigTicks || !i.verifiedBy) return false;
    const key = (n) => String(n || '').toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const s = M.signatories.find((x) => x.acctId && x.acctId === i.verifiedById) || M.signatories.find((x) => key(x.name) && key(x.name) === key(i.verifiedBy));
    return !!(s && s.active !== false && !L.sigTicks(o, s.id).print);
  }
  function drawReportBody(doc, o, opts, lay) {
    const st = Object.assign({}, M.settings, opts.settings || {}), cl = o.clientId ? S.clients.find((c) => c.id === o.clientId) : null;
    const useClient = !!(opts.clientHeader && cl && cl.reportHeader);
    const fr = opts.frame || null;
    const lh = opts.letterhead === undefined ? st.letterhead !== false : !!opts.letterhead;
    const top = lh || useClient || fr ? 0 : Math.max(0, Number(st.marginTop) || 0) * MM;
    const bottom = fr ? fr.vBottom - 34 : 800 - Math.max(0, Number(st.marginBottom) || 0) * MM - 34;
    // report row controls (feature labRowCtl): rows left off the report, a new page before a test. The "no comments"
    // switch of a test (item.noInterp) is also the Print options panel's remarks tick (lis-printopt.js), so it applies
    // whatever the labRowCtl switch says.
    const rc = !!(L.rowCtlOn && L.rowCtlOn());
    const hiddenOf = (i) => (rc && Array.isArray(i.hide) ? i.hide : []);
    const noInterp = (i) => !!i.noInterp;
    const startPage = doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1;
    let y;
    const shown = live(o).filter((i) => opts.draft || isOut(i));
    const p = o.patient, coll = o.samples.filter((s) => s.collectedAt).map((s) => s.collectedAt).sort()[0], recv = o.samples.filter((s) => s.receivedAt).map((s) => s.receivedAt).sort()[0];
    const repAt = shown.map((i) => i.verifiedAt).filter(Boolean).sort().pop();
    const qrUrl = !opts.draft && st.showQr !== false ? verifyUrl(o, opts.req) : '';
    // The top of a report page: the letterhead (or the client's header, or the pad's title), the amended / preliminary
    // marks, the patient block and the QR code. Drawn on the first page, and again on the page each further department
    // starts on (Print Design: "Start each department on a new page").
    // dept: the department this page is for (its specimens are named); '' = the whole report
    function head(dept) {
      if (useClient) y = clientHeader(doc, cl) + 8;
      else if (lh) y = labpdf.labLetterhead(doc, ctx.content()) + 10;
      else { y = 40 + top; doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(12).text('LABORATORY REPORT', 42, y); y += 20; }
      if (o.report.amendedAt && !opts.draft) { doc.rect(42, y, 511, 16).fill('#fde8e7'); doc.fillColor('#b42318').font('Helvetica-Bold').fontSize(9.5).text(`AMENDED REPORT — version ${o.report.version || 1}, amended ${bsTime(o.report.amendedAt)}. This replaces every earlier copy.`, 46, y + 4, { width: 500 }); y += 22; }
      if (opts.draft) { doc.rect(42, y, 511, 16).fill('#fff4d6'); doc.fillColor('#8a5a00').font('Helvetica-Bold').fontSize(9.5).text('PRELIMINARY — NOT VERIFIED. For the lab only; not for the patient.', 46, y + 4); y += 22; }
      // the particulars (as on the lab's own paper) and the QR code
      const its = shown.filter((i) => (!dept || i.dept === dept) && i.layout !== 'culture'); // a culture names its own specimen
      const left = [['Name', p.name], ['Age / Sex', `${p.age || '—'}${p.ageUnit && p.ageUnit !== 'Y' ? ` ${p.ageUnit}` : ' Y'} / ${p.sex || '—'}`], ['Hospital no.', p.hn || '—'], ['Address', p.address], ['Referred by', L.refLine(o.refDoctor) || 'Self'], ['Specimen', [...new Set(its.map((i) => i.specimen).filter(Boolean))].join(', ')]];
      if (cl) left.push(['Client / centre', cl.name]);
      const right = [['Lab no.', o.labNo], ['Registration date', bsTime(o.at) || bsDay(o.date)], ['Collection date', bsTime(coll) || '—'], ['Received date', bsTime(recv) || '—'], ['Reported date', bsTime(repAt) || (opts.draft ? 'not yet' : '—')], ['Report status', statusOf(o, opts.draft)]];
      if (o.clinical) right.push(['Clinical notes', o.clinical]);
      if (qrUrl) { QR.drawPdf(doc, qrUrl, 553 - 58, y - 2, 58); doc.fillColor('#555').font('Helvetica').fontSize(6).text('Scan to verify', 553 - 58, y + 57, { width: 58, align: 'center' }); }
      y = labpdf.particulars(doc, { left, right }, y, qrUrl ? 88 : 149, qrUrl ? y + 66 : 0);
    }
    const deptOrder = (a, b) => (M.departments.indexOf(a) + 99) % 999 - (M.departments.indexOf(b) + 99) % 999;
    head(L.deptPageOf && L.deptPageOf(opts.design || null) ? [...new Set(shown.map((i) => i.dept))].sort(deptOrder)[0] : '');
    // the people who sign (see sigBlock below)
    let sigs = L.sigTicks ? M.signatories.filter((s) => s.active !== false && L.sigTicks(o, s.id).print) : L.signatoriesFor(shown);
    sigs = sigs.sort((a, b) => (a.order || 0) - (b.order || 0)).slice(0, 15);

    const method = !!st.showMethod;
    // the columns shown (the layout may hide Unit and Reference range); widths are shared out again
    const mask = [true, true, lay.showUnit !== false, lay.showRange !== false, method];
    const W0 = [190, 85, 65, 110, 83], used = W0.filter((w, k) => mask[k]), sum = used.reduce((a, b) => a + b, 0);
    const cols = [42]; used.forEach((w) => cols.push(cols[cols.length - 1] + (w * 511) / sum));
    cols[cols.length - 1] = 553;
    const heads = ['Test', 'Result', 'Unit', 'Reference range', 'Method'].filter((h, k) => mask[k]);
    function newPage() {
      doc.addPage(); y = 40 + top;
      doc.fillColor('#555').font('Helvetica').fontSize(8.5); labpdf.text(doc, `${p.name} · ${o.labNo} (continued)`, 42, y, { width: 511 }); y += 16;
    }
    function ensure(h) { if (y + h > bottom) { newPage(); return true; } return false; }
    function tableHead() { ensure(40); doc.rect(42, y, 511, 15).fill('#eaf1fb'); doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(8.5); heads.forEach((t, k) => doc.text(t, cols[k] + 3, y + 4, { width: cols[k + 1] - cols[k] - 6 })); y += 18; }
    function row(all, o2) {
      o2 = o2 || {};
      const cells = all.concat(['', '', '', '', '']).slice(0, 5).filter((c, k) => mask[k]);
      doc.fontSize(9);
      const h = Math.max(...cells.map((c, k) => labpdf.heightOf(doc, c, { width: cols[k + 1] - cols[k] - 6, bold: k === 1 && o2.flag }))) + 4;
      if (ensure(h)) tableHead();
      cells.forEach((c, k) => { doc.fillColor(k === 1 && o2.flag ? (o2.crit ? '#b42318' : '#000') : '#000').fontSize(k === 0 && o2.indent ? 8.8 : 9); labpdf.text(doc, c, cols[k] + 3 + (k === 0 && o2.indent ? 8 : 0), y, { width: cols[k + 1] - cols[k] - 6 - (k === 0 && o2.indent ? 8 : 0), bold: (k === 1 && o2.flag) || (k === 0 && o2.bold) }); });
      y += h;
    }
    function para(title, body, bold) {
      if (!body) return;
      doc.fontSize(9);
      const h = labpdf.heightOf(doc, body, { width: 500 }) + 16; ensure(Math.min(h, 120));
      doc.fillColor(BLUE).font('Helvetica-Bold').text(title, 46, y); y += 12;
      doc.fillColor('#000'); labpdf.text(doc, body, 46, y, { width: 500, bold }); y = doc.y + 6;
    }
    // A text that may be longer than the room left on the page (a test's interpretation): drawn in pieces that fit,
    // each further piece on a new page, so pdfkit never breaks the page itself (that would skip our page header).
    // Every measure sets the size again: heightOf restores the size through the scaled fontSize of the layout.
    function flow(str, x, w, size, color) {
      const meas = (t) => { doc.fontSize(size); return labpdf.heightOf(doc, t, { width: w }); };
      let rest = String(str || '');
      while (rest) {
        const room = bottom - y;
        if (meas(rest) <= room) { doc.fontSize(size).fillColor(color); labpdf.text(doc, rest, x, y, { width: w }); y = doc.y; return; }
        const parts = rest.split(/(?<=\s)/);
        let lo = 0, hi = parts.length;
        while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (meas(parts.slice(0, mid).join('').trimEnd()) <= room) lo = mid; else hi = mid - 1; }
        if (!lo) { if (pageTop()) lo = 1; else { newPage(); continue; } }
        doc.fontSize(size).fillColor(color); labpdf.text(doc, parts.slice(0, lo).join('').trimEnd(), x, y, { width: w });
        rest = parts.slice(lo).join('').replace(/^\s+/, '');
        if (rest) newPage();
      }
    }
    // The test's interpretation (test master: interp, interpOff), once per test on a report; the order's "No comments
    // on report" switch of a test (item.noInterp) leaves it off too.
    const interpDone = new Set();
    let headAgain = false; // a long interpretation went on to a new page: the next table test there gets the column heads
    const pageNo = () => doc.bufferedPageRange().start + doc.bufferedPageRange().count;
    function interpretation(i, t) {
      const body = String((t && t.interp) || '').trim();
      if (!body || t.interpOff || noInterp(i) || interpDone.has(t.id || i.testId)) return;
      interpDone.add(t.id || i.testId);
      const pg = pageNo();
      const paras = body.split(/\n[ \t]*\n+/).map((x) => x.trim()).filter(Boolean);
      doc.fontSize(8.4);
      const first = Math.min(labpdf.heightOf(doc, paras[0], { width: 500 }), 32);
      ensure(14 + first);
      doc.fontSize(8.6).fillColor('#333'); labpdf.text(doc, 'Interpretation', 46, y + 2, { width: 500, bold: true }); y = doc.y + 1;
      paras.forEach((x, k) => { if (k) y += 3; flow(x, 46, 500, 8.4, '#444'); });
      y += 5;
      if (pageNo() !== pg) headAgain = true;
    }
    lay.startScale();
    const depts = [...new Set(shown.map((i) => i.dept))].sort(deptOrder);
    const anyFlag = { v: false };
    // a table test whose every row is left off the report (and has no attached PDF) is not printed at all
    const printable = (i) => i.layout !== 'table' || i.reportPdf || ((L.testById(i.testId) || {}).params || []).some((x) => !x.hidden && i.results[x.code] && !hiddenOf(i).includes(x.code));
    const pageTop = () => y <= 40 + top + 20;
    // the design's extra blank space between two tests (CBC → CRP) and before each further department (Print Design,
    // lis-pad.js: testGap / deptGap in mm; 0 = as always). In the pad's frame the page is scaled by fr.s.
    const gaps = L.gapsOf ? L.gapsOf(opts.design || null) : { test: 0, dept: 0 };
    const gapPt = (v) => (Number(v) || 0) * labpdf.MMPT / (fr ? fr.s : 1);
    const testGap = gapPt(gaps.test), deptGap = gapPt(gaps.dept);
    const addGap = (h) => { if (h > 0 && !pageTop()) { if (y + h > bottom) newPage(); else y += h; } };
    // Print Design "Start each department on a new page" (lis-pad.js, on by default, as MediMaster printed): the
    // department ending gets the signatures and the footer note, the next one starts a page with the report's header.
    const deptPage = L.deptPageOf ? L.deptPageOf(opts.design || null) : false;
    function deptBreak(dept) {
      sigBlock(); footNote();
      doc.addPage(); doc.fontSize = lay.fs0; head(dept); lay.startScale();
      headAgain = false;
    }
    let deptN = 0;
    depts.forEach((dept) => {
      const its = shown.filter((i) => i.dept === dept && printable(i)).sort((a, b) => ((L.testById(a.testId) || {}).order || 999) - ((L.testById(b.testId) || {}).order || 999));
      if (!its.length) return;
      if (deptN++ && deptPage) deptBreak(dept);
      else {
        if (rc && its[0].pageBreak && !pageTop()) newPage();
        if (deptN > 1) addGap(testGap + deptGap);
      }
      ensure(60);
      doc.rect(42, y, 511, 17).fill(BLUE); doc.fillColor('#fff').font('Helvetica-Bold').fontSize(10).text(dept.toUpperCase(), 48, y + 4); y += 21;
      headAgain = false;
      const tableIts = its.filter((i) => i.layout === 'table');
      if (tableIts.length) tableHead();
      its.forEach((i, k) => {
        const t = L.testById(i.testId) || { params: [] };
        if (rc && k && i.pageBreak) { newPage(); if (i.layout === 'table') tableHead(); headAgain = false; }
        else if (k && testGap) { const pg = pageNo(); addGap(testGap); if (pageNo() !== pg) headAgain = true; }
        if (headAgain) { headAgain = false; if (i.layout === 'table') tableHead(); }
        if (i.layout === 'table') {
          const ps = (t.params || []).filter((x) => !x.hidden && i.results[x.code] && !hiddenOf(i).includes(x.code));
          if (!ps.length) row([i.name, i.reportPdf ? 'See the attached report' : '', '', '', ...(method ? [t.method || ''] : [])], { bold: true });
          const single = ps.length === 1 && (t.params || []).length === 1;
          if (!single && ps.length) row([i.name, '', '', '', ...(method ? [t.method || ''] : [])], { bold: true });
          let grp = '';
          ps.forEach((x) => {
            if (x.group && x.group !== grp) { grp = x.group; row([x.group, '', '', '', ...(method ? [''] : [])], { bold: true, indent: true }); }
            const r = i.results[x.code], fl = r.flag || '';
            if (fl) anyFlag.v = true;
            row([single ? i.name : x.name, `${r.v}${fl ? `  ${fl}` : ''}`, x.unit || '', r.range || '', ...(method ? [single ? t.method || '' : ''] : [])], { flag: !!fl, crit: core.isCritical(fl), indent: !single });
            if (r.note && !noInterp(i)) { doc.fontSize(8).fillColor('#444'); labpdf.text(doc, `   ${r.note}`, cols[0] + 12, y - 2, { width: 480 }); y = doc.y + 2; }
          });
        } else if (i.layout === 'culture') {
          const c = i.culture || {};
          ensure(50); doc.fillColor('#000').font('Helvetica-Bold').fontSize(10); labpdf.text(doc, i.name, 46, y, { bold: true }); y += 14;
          // "No growth after 48 hrs. of incubation at 37 °C" in one line, as the lab writes it
          const none = c.growth === 'No growth' && c.incubation;
          doc.fontSize(9); [['Specimen', c.specimen || i.specimen], ['Incubation', none ? '' : c.incubation], ['Result', none ? `No growth after ${c.incubation}${/incubat/i.test(c.incubation) ? '' : ' incubation'}` : c.growth === 'Growth' ? `Growth of ${c.organisms.map((g) => g.name).join(', ')}` : c.growth]].filter((x) => x[1]).forEach((x) => { ensure(13); doc.font('Helvetica-Bold').text(`${x[0]}:`, 46, y, { width: 80 }); labpdf.text(doc, x[1], 126, y, { width: 420, bold: x[0] === 'Result' }); y = Math.max(doc.y, y + 12) + 1; });
          (c.organisms || []).forEach((g) => {
            ensure(40); doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#000'); labpdf.text(doc, `Organism: ${g.name}${g.count ? ` — ${g.count}` : ''}`, 46, y, { bold: true }); y += 14;
            if (!g.abx.length) return;
            const half = Math.ceil(g.abx.length / 2);
            const headRow = (x0) => { doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(8.5).text('Antibiotic', x0, y, { width: 136 }).text('Result', x0 + 140, y, { width: 62 }).text('Zone/MIC', x0 + 204, y, { width: 44 }); };
            ensure(14); headRow(46); if (g.abx.length > 1) headRow(300); y += 12;
            for (let k = 0; k < half; k++) {
              ensure(12);
              [g.abx[k], g.abx[k + half]].forEach((ab, side) => { if (!ab) return; const x0 = side ? 300 : 46; doc.fillColor('#000').font('Helvetica').fontSize(8.8).text(ab.name, x0, y, { width: 136, lineBreak: false }); doc.font(ab.sir === 'S' ? 'Helvetica' : 'Helvetica-Bold').text({ S: 'Sensitive', I: 'Intermediate', R: 'Resistant' }[ab.sir], x0 + 140, y, { width: 62, lineBreak: false }); doc.font('Helvetica').text(ab.zone || ab.mic || '', x0 + 204, y, { width: 44, lineBreak: false }); });
              y += 11.5;
            }
            y += 4;
          });
          if (c.comment && !noInterp(i)) para('Comment', c.comment);
          y += 4;
        } else {
          const n = i.narrative || {};
          ensure(40); doc.fillColor('#000').font('Helvetica-Bold').fontSize(10); labpdf.text(doc, i.name, 46, y, { bold: true }); y += 15;
          para('Specimen / gross', n.gross); para('Microscopy', n.micro); para('Impression', n.impression, true);
        }
        if (i.reportPdf) { const a = `Attached: the full report of ${i.name}${i.reportPdf.pages ? ` (${i.reportPdf.pages} page${i.reportPdf.pages === 1 ? '' : 's'})` : ''} follows this report.`; doc.fontSize(8.6).fillColor('#1f5fae').font('Helvetica-Bold'); ensure(14); labpdf.text(doc, a, 46, y, { width: 500, bold: true }); y = doc.y + 4; }
        if (i.remark && !noInterp(i)) { doc.fontSize(8.6).fillColor('#333'); const h = labpdf.heightOf(doc, `Note: ${i.remark}`, { width: 500 }); ensure(h + 4); labpdf.text(doc, `Note: ${i.remark}`, 46, y, { width: 500 }); y = doc.y + 4; }
        interpretation(i, L.testById(i.testId));
        if (i.criticalNote && !opts.patientCopy) { doc.fontSize(8).fillColor('#b42318'); ensure(12); doc.font('Helvetica').text(`Critical value informed to ${i.criticalNote.to} at ${bsTime(i.criticalNote.at)} by ${i.criticalNote.by}.`, 46, y, { width: 500 }); y = doc.y + 3; }
        if (i.outsource && i.outsource.partnerName && i.outsource.status === 'received') { doc.fontSize(8).fillColor('#555'); ensure(12); doc.text(`Tested at ${i.outsource.partnerName}.`, 46, y); y = doc.y + 2; }
      });
      // the approver's name, unless that person was unticked for this report (Print options / Signatures on this report)
      const vb = [...new Set(its.filter((i) => !sigOff(o, i)).map((i) => i.verifiedBy).filter(Boolean))];
      if (vb.length && !opts.draft) { ensure(14); doc.fontSize(8).fillColor('#555').font('Helvetica').text(`Verified by ${vb.join(', ')}`, 46, y + 2, { width: 500, align: 'right' }); y += 14; }
      y += 6;
    });
    if (anyFlag.v) { ensure(12); doc.fontSize(7.5).fillColor('#555').font('Helvetica').text('L / H: below / above the reference range. LL / HH: critical value. A: abnormal.', 42, y); y += 11; }
    // No "Pending … will follow in the updated report" line (the owner: tests or rows not printed are simply left off;
    // the portal still shows what is waiting).
    if (o.verifierComment && !o.noComment) para('Pathologist’s comment', o.verifierComment);
    const amends = [];
    shown.forEach((i) => (i.amendments || []).forEach((m) => amends.push({ code: i.name, at: m.at, reason: m.reason, by: m.by })));
    if (amends.length && !opts.draft) { ensure(20); doc.fontSize(8.5).fillColor('#b42318').font('Helvetica-Bold').text('Amendments', 42, y); y += 11; amends.forEach((m) => { ensure(11); doc.font('Helvetica').fontSize(8); labpdf.text(doc, `${bsTime(m.at)} — ${m.code}: ${m.reason} (${m.by})`, 42, y, { width: 511 }); y = doc.y + 1; }); y += 4; }
    // Lab personnel on this report (Signature / Approver Setup, lis-sign.js): the people shown by default (signatories
    // of these tests' departments, or a test's own approvers — Test Approver Setup — on duty when approved) and the
    // linked people who entered / approved, saved at approval; the order's picker ticks (lis-approve.js) change that:
    // "print" off leaves the person off, "sign" off prints the name without the signature picture.
    // One block for print and view: caption (Approved by …), signature picture above a line, name, designation, reg no.;
    // up to 5 in a row, more wrap into further rows (7 people: 4 + 3).
    function sigBlock() {
      if (!sigs.length || opts.draft) return;
      const rows = Math.ceil(sigs.length / 5), per = Math.ceil(sigs.length / rows), RH = 84;
      y += 6;
      for (let r = 0; r < rows; r++) {
        const row = sigs.slice(r * per, r * per + per);
        ensure(RH);
        const w = lay.sigAlign === 'spread' || per > 3 ? 511 / per : Math.min(170, 511 / per);
        const x00 = lay.sigAlign === 'right' ? 553 - w * row.length : lay.sigAlign === 'center' ? 42 + (511 - w * row.length) / 2 : 42;
        row.forEach((s, k) => {
          const x0 = x00 + k * w, cw = w - 12, f = !L.sigTicks || L.sigTicks(o, s.id).sign ? signatureFile(s) : null, cap = (L.SIG_ROLES || {})[s.role] || '';
          if (cap) { doc.fillColor('#666').font('Helvetica').fontSize(7); labpdf.text(doc, cap, x0 + 6, y, { width: cw, lineBreak: false }); }
          if (f && fs.existsSync(f)) { try { doc.image(f, x0 + 6, y + 9, { fit: [Math.min(cw, 120), 28], align: 'left', valign: 'bottom' }); } catch (_) { /* a broken picture prints no signature */ } }
          doc.moveTo(x0 + 6, y + 39).lineTo(x0 + w - 8, y + 39).strokeColor('#999').lineWidth(0.5).stroke();
          doc.fillColor('#000').font('Helvetica-Bold').fontSize(per > 4 ? 7.8 : 8.5); labpdf.text(doc, s.name, x0 + 6, y + 42, { width: cw, bold: true, height: 20, ellipsis: true });
          const ny = doc.y;
          doc.font('Helvetica').fontSize(per > 4 ? 6.8 : 7.3).fillColor('#444');
          labpdf.text(doc, [s.qualification, s.designation].filter(Boolean).join(', '), x0 + 6, ny, { width: cw, height: 18, ellipsis: true });
          if (s.regNo) { const ry = doc.y; labpdf.text(doc, labpdf.regLabel(s.regNo), x0 + 6, ry, { width: cw, height: 9, ellipsis: true }); }
        });
        y += RH;
      }
    }
    // the footer note of Lab settings (Report layout), centred under the signatures
    function footNote() { if (st.footerNote && lay.showFooter !== false) { doc.font('Helvetica').fontSize(7.5).fillColor('#666'); labpdf.text(doc, st.footerNote, 42, y, { width: 511, align: 'center' }); y = doc.y + 4; } }
    sigBlock();
    ensure(30);
    if (lay.showEnd !== false) { doc.fontSize(8.5).fillColor('#333').font('Helvetica-Bold').text('— End of report —', 42, y + 4, { width: 511, align: 'center' }); y += 18; }
    footNote();
    return { startPage, foot: `${o.labNo} · ${p.name}`, bottom, noFoot: lay.showFooter === false, footY: fr ? fr.vBottom - 12 : 812 };
  }
  // Page numbers (per report) once all pages are laid out.
  function finish(doc, parts) {
    const range = doc.bufferedPageRange(), end = range.start + range.count;
    parts.forEach((pt, k) => {
      const last = k + 1 < parts.length ? parts[k + 1].startPage : end;
      const n = last - pt.startPage;
      if (pt.noFoot) return;
      for (let i = pt.startPage; i < last; i++) {
        doc.switchToPage(i);
        const old = doc.page.margins.bottom; doc.page.margins.bottom = 0;
        doc.fontSize(7.5).fillColor('#777').font('Helvetica');
        const fy = pt.footY || 812;
        labpdf.text(doc, pt.foot, 42, fy, { width: 380, lineBreak: false });
        doc.text(`Page ${i - pt.startPage + 1} of ${n}`, 433, fy, { width: 120, align: 'right', lineBreak: false });
        doc.page.margins.bottom = old;
      }
    });
  }
  function newDoc(title) { return new labpdf.PDFDocument({ size: 'A4', margin: 36, bufferPages: true, autoFirstPage: true, info: { Title: title, Author: 'NIKO Hospital laboratory' } }); }
  // Every PDF is made inside this: a drawing error answers 500 (or ends the stream) instead of stopping the server.
  function pdfJob(res, fn) {
    return labpdf.ready.then(fn).catch((e) => { console.error('lab pdf', e && e.stack ? e.stack : e); if (!res.headersSent) res.status(500).json({ error: 'Could not make the PDF' }); else res.end(); });
  }
  // PDFs uploaded as the report of a test (lis-pad.js, feature labPdfReport) on the tests this copy shows
  function attachmentsOf(o, opts) {
    return live(o).filter((i) => i.reportPdf && (opts.draft || isOut(i))).map((i) => ({ i, file: L.reportPdfPath ? L.reportPdfPath(i.reportPdf) : null })).filter((x) => x.file && fs.existsSync(x.file));
  }
  // An order whose every shown test is "the uploaded PDF alone" prints no page of ours.
  const pdfOnly = (o, opts) => { const sh = live(o).filter((i) => opts.draft || isOut(i)); return sh.length > 0 && sh.every((i) => i.reportPdf && i.reportPdf.mode === 'only'); };
  function headers(res, opts, filename) {
    res.type('application/pdf'); res.set('Cache-Control', 'private, no-store');
    res.set('Content-Disposition', `${opts.download ? 'attachment' : 'inline'}; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  }
  // Streams a PDF of one or more orders to res. With uploaded report PDFs each order's pages are followed by its
  // uploaded PDFs (merged by lib/pdfmerge.js); if merging fails our own pages are sent (they say a file is attached).
  function sendReports(res, orders, opts, filename) {
    if (!labpdf.PDFDocument) return res.status(500).type('text/plain').send('PDF library is not installed on the server.');
    const atts = orders.map((o) => attachmentsOf(o, opts));
    if (!atts.some((a) => a.length)) {
      return pdfJob(res, () => {
        const doc = newDoc(filename);
        headers(res, opts, filename);
        doc.pipe(res);
        const parts = [];
        orders.forEach((o, k) => { if (k) doc.addPage(); parts.push(drawReport(doc, o, opts)); });
        finish(doc, parts);
        doc.end();
      });
    }
    pdfJob(res, async () => {
      const bufs = [], ours = [];
      for (let k = 0; k < orders.length; k++) {
        const o = orders[k];
        if (!pdfOnly(o, opts) || !atts[k].length) {
          const doc = newDoc(filename), chunks = [];
          doc.on('data', (c) => chunks.push(c));
          const done = new Promise((resolve) => doc.on('end', resolve));
          finish(doc, [drawReport(doc, o, opts)]);
          doc.end(); await done;
          const b = Buffer.concat(chunks); bufs.push(b); ours.push(b);
        }
        atts[k].forEach((x) => bufs.push(fs.readFileSync(x.file)));
      }
      let out;
      try { out = require('./pdfmerge').merge(bufs, { title: filename }).pdf; } catch (e) {
        console.error('lab pdf merge', e.message);
        out = ours.length === 1 ? ours[0] : ours.length ? require('./pdfmerge').merge(ours, { title: filename }).pdf : bufs[0];
      }
      headers(res, opts, filename);
      res.send(out);
    });
  }
  function logDownload(o, via, who, req) {
    o.report.downloads = o.report.downloads || [];
    o.report.downloads.push({ at: now(), via, who: who || '', ip: req ? req.ip : '' });
    if (o.report.downloads.length > 300) o.report.downloads.splice(0, o.report.downloads.length - 300);
    save('orders');
  }
  // Phase 7: a preview of the report layout with made-up results (lis-tools.js) — nothing is saved or logged
  L.previewPdf = (res, o, opts) => sendReports(res, [o], Object.assign({ preview: true }, opts), 'layout-preview.pdf');
  // ------------------------------------------------- print or view (the owner's rule)
  // PRINT: staff print on the lab's letter pad, which already has the hospital letterhead printed on it, so the PDF has
  // no hospital header and keeps the pad's blank top / bottom gaps: the lab's print design (lis-pad.js, default 'pad';
  // ?design=<id> picks another for an odd case). VIEW / SEND: on screen, sent links, the patient's and doctors' copies:
  // always the hospital letterhead (the view design), whatever the print design or the old plain-paper setting says.
  // A route is a print when the lab portal's print buttons ask for it (?print=1 or ?design=); everything else is a view.
  L.intentOf = (req) => (req && req.query && (req.query.print === '1' || req.query.design) ? 'print' : 'view');
  L.reportOpts = (req, intent) => {
    intent = intent || L.intentOf(req);
    if (intent !== 'print') return { intent: 'view', design: null, letterhead: true };
    const q = (req && req.query) || {};
    const design = L.printDesignFor ? L.printDesignFor(q.design) : null;
    // labPad switched off: the old way (Lab settings' letterhead / plain-paper margins, or ?lh=)
    return { intent: 'print', design, letterhead: design || q.lh === undefined ? undefined : q.lh === '1' };
  };
  // used by the patient's dashboard and the records page (portal.js / records.js): a view, with the letterhead
  ctx.lisPdf = (res, orderId, opts) => {
    const o = L.orderById(orderId);
    if (!o || !live(o).some(isDone)) return res.status(404).json({ error: 'The report is not ready' });
    logDownload(o, 'account', opts && opts.who ? whoOf(opts.who) : '', null);
    sendReports(res, [o], Object.assign(L.reportOpts(null, 'view'), { download: !!(opts && opts.download), patientCopy: true }), `${o.labNo}.pdf`);
  };

  // Who may print a report: lab staff (also preliminary copies), doctors and nurses, and the counter / management
  // (who see only that a report exists and can print the verified copy).
  const printer = (a) => L.labStaff(a) || ['doctor', 'nursing', 'counter', 'management'].some((r) => acc.activeStaff(a, r));
  const G_print = L.guard(printer, 'Not allowed');
  app.get('/api/l/orders/:id/pdf', G_print, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    const draft = !!req.query.draft && L.labStaff(req.acct);
    if (!draft && !live(o).some(isDone)) return res.status(409).json({ error: 'Nothing is verified on this order yet' });
    if (!draft && !live(o).some(isOut)) return res.status(409).json({ error: 'Every approved test of this order is on hold. Release it first (Approvals).' });
    const ro = L.reportOpts(req);
    if (!draft) logDownload(o, ro.intent === 'print' ? 'staff-print' : 'staff', whoOf(req.acct), req);
    if (ro.intent === 'print' && !draft) audit(whoOf(req.acct), 'report-print', o.labNo, ro.design ? `design: ${ro.design.name}` : 'labPad off');
    sendReports(res, [o], Object.assign(ro, { draft, clientHeader: req.query.client === '1', req, download: !!req.query.download }), `${o.labNo}${draft ? '-preliminary' : ''}.pdf`);
  });
  // Bulk print: today's (or the given day's) verified reports in one PDF, or the given orders.
  app.get('/api/l/print', G.lab, (req, res) => {
    const ids = String(req.query.ids || '').split(',').filter(Boolean);
    const day = L.ymd(req.query.date) ? req.query.date : L.today();
    let list = ids.length ? ids.map((id) => L.orderById(id)).filter(Boolean) : S.orders.filter((o) => o.date === day);
    list = list.filter((o) => !o.cancelled && live(o).some(isDone) && (!req.query.unsent || !(o.report.dispatch || []).length)).slice(0, 200);
    if (!list.length) return res.status(404).json({ error: 'No verified reports to print' });
    list.forEach((o) => logDownload(o, 'bulk-print', whoOf(req.acct), req));
    audit(whoOf(req.acct), 'bulk-print', day, list.map((o) => o.labNo).join(','));
    // bulk print is always a print (the lab's print design unless ?design= says otherwise)
    sendReports(res, list, Object.assign(L.reportOpts(req, 'print'), { req }), `lab-reports-${day}.pdf`);
  });

  // ----------------------------------------------------------- tube labels
  // Code 39 labels for each sample tube: 50 × 25 mm (default) or 38 × 25 mm, one label per page (thermal printers).
  app.get('/api/l/orders/:id/labels', G.lab, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    const small = req.query.size === '38x25', W = (small ? 38 : 50) * MM, H = 25 * MM;
    const only = String(req.query.samples || '').split(',').filter(Boolean);
    const samples = o.samples.filter((s) => (only.length ? only.includes(s.id) : !['cancelled', 'rejected'].includes(s.status)));
    if (!samples.length) return res.status(404).json({ error: 'No samples' });
    // copies: ?copies= for every tube, else each tube's own label count from the Collect dialog (s.labels, 1 to 10)
    const copiesOf = (s) => Math.min(10, Math.max(1, Number(req.query.copies) || Number(s.labels) || 1));
    pdfJob(res, () => {
      const doc = new labpdf.PDFDocument({ size: [W, H], margin: 0, autoFirstPage: false, info: { Title: `${o.labNo} labels` } });
      res.type('application/pdf'); res.set('Cache-Control', 'private, no-store'); res.set('Content-Disposition', `inline; filename="${o.labNo}-labels.pdf"`);
      doc.pipe(res);
      samples.forEach((s) => {
        for (let c = 0, copies = copiesOf(s); c < copies; c++) {
          doc.addPage({ size: [W, H], margin: 0 });
          const pt = o.patient, m = 2.2 * MM;
          doc.fillColor('#000').fontSize(small ? 6 : 7); labpdf.text(doc, `${pt.name}`.slice(0, 40), m, m, { width: W - 2 * m, lineBreak: false, bold: true });
          doc.font('Helvetica').fontSize(small ? 5.2 : 6).text(`${pt.age || ''}${pt.ageUnit && pt.ageUnit !== 'Y' ? pt.ageUnit : 'Y'}/${(pt.sex || '').slice(0, 1)}  ${pt.hn || ''}  ${bsDay(o.date)}`, m, m + 8, { width: W - 2 * m, lineBreak: false });
          const bars = C39.code39Bars(s.id), bw = (W - 2 * m) / bars.width, by = m + 15, bh = H - by - 10;
          bars.bars.forEach((b) => doc.rect(m + b[0] * bw, by, b[1] * bw, bh).fill('#000'));
          const its = o.items.filter((i) => s.items.includes(i.id) && i.status !== 'cancelled').map((i) => i.short || i.code).join(' ');
          doc.fillColor('#000').font('Helvetica-Bold').fontSize(small ? 5.6 : 6.4).text(s.id, m, H - 9, { width: (W - 2 * m) * 0.55, lineBreak: false });
          doc.font('Helvetica').fontSize(small ? 4.8 : 5.4).text(`${o.priority === 'stat' ? 'STAT ' : ''}${its}`.slice(0, small ? 22 : 34), m + (W - 2 * m) * 0.52, H - 8.6, { width: (W - 2 * m) * 0.48, align: 'right', lineBreak: false });
        }
      });
      doc.end();
    });
  });

  // ------------------------------------------------------ verification page
  const vLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 60, standardHeaders: true, legacyHeaders: false, message: 'Too many requests. Please try again later.' });
  function page(res, code, title, body) {
    const h = L.hospitalInfo();
    res.status(code).set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex, nofollow').type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/assets/lab.css"></head><body class="vpage"><main class="vcard"><div class="vhead"><img src="/img/logo.png" alt="" width="40" height="40"><div><b>${esc(h.name)}</b><br><small>${esc(h.address)}</small></div></div>${body}</main></body></html>`);
  }
  app.get('/v/:token', vLimiter, (req, res) => {
    const tok = String(req.params.token || '');
    const o = /^[a-f0-9]{32}$/.test(tok) ? S.orders.find((x) => x.report && x.report.vtoken === tok) : null;
    if (!o || !live(o).some(isDone)) return page(res, 404, 'Report not found', '<h1 class="vbad">Not found</h1><p>This code does not match a report of our laboratory. If you were given this report, please call the hospital to check it.</p>');
    const p = o.patient, all = live(o).every((i) => isDone(i) || (L.allRowsOff && L.allRowsOff(i)));
    const status = o.report.amendedAt ? `Amended on ${bsTime(o.report.amendedAt, true)} BS (only the newest copy is valid)` : all ? 'Final — all tests verified' : 'Partial — some tests still pending';
    page(res, 200, 'Report verified', `<h1 class="vok">✓ Genuine report</h1><p>This laboratory report was issued by our laboratory.</p><dl><dt>Patient</dt><dd>${esc(initials(p.name))}</dd><dt>Age / Sex</dt><dd>${esc(`${p.age || '—'}${p.ageUnit && p.ageUnit !== 'Y' ? ` ${p.ageUnit}` : ' Y'} / ${p.sex || '—'}`)}</dd><dt>Lab no.</dt><dd>${esc(o.labNo)}</dd><dt>Date</dt><dd>${esc(bsDay(o.date))} BS</dd><dt>Status</dt><dd>${esc(status)}</dd></dl><p class="vnote">Results are not shown here. Compare the lab number and date with the printed report.</p>`);
  });
  const rLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 40, standardHeaders: true, legacyHeaders: false, message: 'Too many requests. Please try again later.' });
  app.get('/r/:token', rLimiter, (req, res) => {
    const r = checkLink(req.params.token);
    if (r.error === 'expired') return page(res, 410, 'Link expired', '<h1 class="vbad">This link has expired</h1><p>For your privacy report links work for a limited time. Ask the laboratory to send it again, or sign in to your account on our website.</p>');
    if (r.error) return page(res, 404, 'Not found', '<h1 class="vbad">Link not valid</h1><p>Please check the link, or ask the laboratory to send it again.</p>');
    logDownload(r.o, 'link', '', req);
    audit(`link:${req.ip}`, 'report-download', r.o.labNo);
    sendReports(res, [r.o], Object.assign(L.reportOpts(req, 'view'), { patientCopy: true, clientHeader: true, req, download: false }), `${r.o.labNo}.pdf`);
  });

  // -------------------------------------------------------------- after verify
  // The patient's website account (one entry per order, replaced on amendment), the OPD card the order came from, the
  // website booking's status, notices to the referring doctor; a verification token for the QR code.
  // The website account that gets the report: the hospital record's linked account, else (a website home-collection
  // booking) the account that booked it — as the old lab tab did when a booking was marked done.
  function accountOf(o) {
    const p = ctx.counter && ctx.counter.patient(o.patient.hpatientId);
    if (p && p.accountId) return p.accountId;
    const bk = o.source && o.source.kind === 'online' && ctx.labOnline ? ctx.labOnline.byId(o.source.ref) : null;
    return bk && bk.patientId ? bk.patientId : '';
  }
  function pushOpd(o, a) {
    if (!(o.source && o.source.kind === 'opd' && ctx.opd)) return;
    if (!live(o).every(isDone)) return;
    const cur = ctx.opd.labOrder(o.source.doc, o.source.pid); if (!cur) return;
    const norm = (s) => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    const rows = (cur.rows || []).map((r) => Object.assign({}, r));
    const used = new Set();
    live(o).forEach((i) => {
      const t = L.testById(i.testId) || { params: [] };
      const lines = [];
      // a one-parameter test is also known by its test code / short name ("FBS", "TSH") as doctors write it
      if (i.layout === 'table') (t.params || []).filter((x) => !x.hidden && i.results[x.code]).forEach((x) => { const r = i.results[x.code], one = t.params.filter((q) => !q.hidden).length === 1; lines.push({ param: (one ? i.name : x.name), code: x.code, alias: one ? [i.code, i.short, x.name] : [], val: r.v, unit: x.unit || '', ref: r.range || '', flag: r.flag ? (core.isCritical(r.flag) ? r.flag.slice(0, 1) : r.flag) : '' }); });
      else if (i.layout === 'culture') { const c = i.culture || {}; lines.push({ param: i.name, val: c.growth === 'Growth' ? `Growth of ${c.organisms.map((g) => g.name).join(', ')}` : c.growth || 'See report', unit: '', ref: '', flag: c.growth === 'Growth' ? 'A' : '' }); }
      else { const n = i.narrative || {}; lines.push({ param: i.name, val: (n.impression || 'See report').slice(0, 118), unit: '', ref: '', flag: '' }); }
      lines.forEach((ln) => {
        const k = rows.findIndex((r, idx) => !used.has(idx) && !r.val && (norm(r.param) === norm(ln.param) || norm(r.param) === norm(ln.code) || (ln.alias || []).some((x) => x && norm(r.param) === norm(x)) || (norm(ln.param).length > 3 && norm(r.param).startsWith(norm(ln.param)))));
        if (k >= 0) { used.add(k); Object.assign(rows[k], { val: ln.val, unit: rows[k].unit || ln.unit, ref: ln.ref || rows[k].ref, flag: ln.flag }); }
        else rows.push({ panel: i.name, param: ln.param, val: ln.val, unit: ln.unit, ref: ln.ref, flag: ln.flag, extra: true });
      });
    });
    const r = ctx.opd.saveLab(o.source.doc, o.source.pid, { rows, note: `Lab ${o.labNo}${o.report.amendedAt ? ' (amended)' : ''}. Full report: Lab portal.`, done: true }, `${label(a)} (lab portal)`);
    o.report.opd = { at: now(), ok: !r.error, error: r.error || '' };
  }
  L.afterVerify = (o, done, a, opts) => {
    opts = opts || {};
    const rep = o.report;
    if (!rep.vtoken) rep.vtoken = crypto.randomBytes(16).toString('hex');
    rep.version = (rep.version || 0) + 1;
    if (!rep.firstVerifiedAt) rep.firstVerifiedAt = now();
    rep.lastVerifiedAt = now();
    if (opts.amended) { (rep.dispatch || []).length && (rep.needsResend = true); o.items.forEach((i) => { if (i.status === 'sent' && done.includes(i)) i.status = 'verified'; }); }
    const all = live(o).every((i) => isDone(i) || (L.allRowsOff && L.allRowsOff(i))); // a test with every row unticked is left off: it does not hold the bill back
    const acct = accountOf(o);
    if (acct && ctx.labReports && ctx.labReports.upsert) {
      ctx.labReports.upsert({ lisOrderId: o.id, patientId: acct, title: `Lab report ${o.labNo}${all ? '' : ' (partial)'}`, source: 'lis', name: o.patient.name, age: o.patient.age, sex: o.patient.sex, date: L.today(), doctorName: (o.refDoctor && o.refDoctor.name) || '', amended: !!opts.amended, rows: [] });
      rep.account = { at: now(), accountId: acct };
    }
    try { pushOpd(o, a); } catch (e) { rep.opd = { at: now(), ok: false, error: e.message }; }
    if (all && o.source && o.source.kind === 'online' && ctx.labOnline) ctx.labOnline.setStatus(o.source.ref, 'done', label(a), { lisOrderId: o.id, lisLabNo: o.labNo });
    if (all && M.settings.sendToDoctor && o.refDoctor && o.refDoctor.kind === 'inhouse' && ctx.notify) ctx.notify({ doctors: [o.refDoctor.id] }, { title: `Lab report ${opts.amended ? 'amended' : 'ready'}: ${o.patient.name} (${o.labNo})`, body: `${live(o).map((i) => i.short || i.code).join(', ')}. Open it from the patient record.`, link: `#/dashboard/record?hp=${o.patient.hpatientId}`, email: false });
    // Notify by WhatsApp (automatic), as MediMaster's "Notify by WhatsApp": when the whole bill is approved and the lab
    // setting "send automatically" is on, the report link goes on WhatsApp through the Meta Cloud API keys
    // (WHATSAPP_TOKEN, WHATSAPP_PHONE_ID). Without the keys nothing is sent here and the desk keeps the one-tap link.
    // Once per report version (an amended report is sent again).
    if (all && M.settings.autoNotify && notifyLib.configured().whatsapp && String(o.patient.phone || '').replace(/\D/g, '').length >= 10 && rep.autoWaVersion !== rep.version) {
      rep.autoWaVersion = rep.version;
      Promise.resolve().then(() => dispatch(o, { channels: ['whatsapp'], auto: true }, a, opts.req || null))
        .then((r) => audit(whoOf(a), 'report-auto-whatsapp', o.labNo, r.results.map((x) => (x.ok ? 'sent' : x.note)).join(' ')))
        .catch((e) => audit(whoOf(a), 'report-auto-whatsapp', o.labNo, `failed: ${e.message}`));
    }
    if (opts.amended && ctx.notify) ctx.notify({ staff: ['lab'] }, { title: `Amended report: ${o.labNo}`, body: `${done.map((i) => i.code).join(', ')}: ${opts.reason || ''}. Send the corrected report again.`, link: `/lab.html#ord/${o.id}`, email: false });
    save('orders');
  };

  // ----------------------------------------------------------------- delivery
  // channels: account (website account — done at verification; re-done here), email (secure link), whatsapp (wa.me
  // one-tap link for the desk; sent automatically when the WhatsApp keys are set and "auto" is asked), sms, doctor,
  // client. Every attempt goes in the dispatch log; verified tests become "sent" after the first successful one.
  async function dispatch(o, b, a, req) {
    const out = [], link = signedLink(o, Number(b.days) || M.settings.linkDays, req), h = L.hospitalInfo();
    const msg = `${h.name}: the lab report of ${o.patient.name} (${o.labNo}) is ready. Download (valid till ${bsTime(link.expires, true)} BS): ${link.url}`;
    const chans = (Array.isArray(b.channels) ? b.channels : []).filter((c) => ['account', 'email', 'whatsapp', 'sms', 'doctor', 'client'].includes(c));
    for (const ch of chans) {
      const rec = { at: now(), by: label(a), channel: ch, to: '', ok: false, note: '' };
      try {
        if (ch === 'account') { const acct = accountOf(o); if (acct && ctx.labReports) { ctx.labReports.upsert({ lisOrderId: o.id, patientId: acct, title: `Lab report ${o.labNo}`, source: 'lis', name: o.patient.name, age: o.patient.age, sex: o.patient.sex, date: L.today(), rows: [] }); rec.ok = true; rec.to = 'website account'; } else rec.note = 'The patient’s hospital record is not linked to a website account'; }
        else if (ch === 'email') {
          const to = clean(b.email || '', 120); rec.to = to;
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) rec.note = 'No valid email';
          else { const r = await ctx.mailer.send(to, `Lab report ${o.labNo} – ${h.name}`, `${msg}\n\nThe link is personal: please do not forward it.`, { link: { text: 'Download the report', url: link.url } }); rec.ok = !!r.ok; rec.note = r.ok ? '' : r.queued ? 'queued (daily email limit)' : r.skipped ? 'email not configured' : r.error || 'not sent'; }
        } else if (ch === 'whatsapp' || ch === 'sms') {
          const phone = clean(b.phone || o.patient.phone, 20).replace(/[^\d+]/g, ''); rec.to = phone;
          if (phone.replace(/\D/g, '').length < 10) rec.note = 'No mobile number';
          else if (ch === 'whatsapp' && !(b.auto && notifyLib.configured().whatsapp)) { const d = phone.replace(/\D/g, ''); rec.waUrl = `https://wa.me/${d.length === 10 ? `977${d}` : d}?text=${encodeURIComponent(msg)}`; rec.ok = true; rec.note = 'one-tap link for the desk'; }
          else { const r = ch === 'sms' ? await notifyLib.sms(phone, msg) : await notifyLib.whatsapp(phone, msg); rec.ok = !!r.ok; rec.note = r.skipped ? `${ch} is not configured (needs the keys in .env)` : r.error || ''; }
        } else if (ch === 'doctor') {
          const d = o.refDoctor || {};
          if (d.kind === 'inhouse' && ctx.notify) { const n = ctx.notify({ doctors: [d.id] }, { title: `Lab report: ${o.patient.name} (${o.labNo})`, body: 'Open it from the patient record.', link: `#/dashboard/record?hp=${o.patient.hpatientId}`, email: false }); rec.ok = !!n; rec.to = d.name; if (!n) rec.note = 'The doctor has no active website account'; }
          else if (d.kind === 'outside') { const od = M.outsideDoctors.find((x) => x.id === d.id) || {}; rec.to = od.name || d.name; if (od.email) { const r = await ctx.mailer.send(od.email, `Lab report ${o.labNo} – ${o.patient.name}`, msg, { link: { text: 'Download the report', url: link.url } }); rec.ok = !!r.ok; rec.note = r.ok ? '' : 'email not sent'; } else if (od.phone) { const dd = od.phone.replace(/\D/g, ''); rec.waUrl = `https://wa.me/${dd.length === 10 ? `977${dd}` : dd}?text=${encodeURIComponent(msg)}`; rec.ok = true; rec.note = 'one-tap link'; } else rec.note = 'No email or phone for the doctor'; }
          else rec.note = 'No referring doctor on the order';
        } else if (ch === 'client') {
          const cl = o.clientId && S.clients.find((c) => c.id === o.clientId);
          if (!cl) rec.note = 'Not a client order';
          else { rec.to = cl.name; if (L.clientNotify) L.clientNotify(cl, `Report ready: ${o.patient.name} (${o.labNo})`, 'Download it from your lab desk.', `/lab.html#client/reports`); rec.ok = true; if (cl.email) { const r = await ctx.mailer.send(cl.email, `Lab report ${o.labNo} – ${o.patient.name}`, msg, { link: { text: 'Download the report', url: link.url } }); if (!r.ok) rec.note = 'in the client desk; email not sent'; } }
        }
      } catch (e) { rec.note = e.message; }
      o.report.dispatch = o.report.dispatch || []; o.report.dispatch.push(rec);
      out.push(rec);
    }
    if (out.some((r) => r.ok)) { o.items.forEach((i) => { if (i.status === 'verified') i.status = 'sent'; }); o.report.needsResend = false; }
    L.history(o, a, `report sent: ${out.map((r) => `${r.channel}${r.ok ? '' : ' (failed)'}`).join(', ')}`);
    save('orders');
    audit(whoOf(a), 'report-send', o.labNo, out.map((r) => `${r.channel}:${r.ok ? 'ok' : r.note}`).join(' '));
    return { results: out, link: link.url, expires: link.expires };
  }
  const sender = G.any(['reception', 'verifier', 'technician'], 'Not allowed');
  app.post('/api/l/orders/:id/send', sender, async (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    if (!live(o).some(isDone)) return res.status(409).json({ error: 'Nothing is verified on this order yet' });
    res.json(await dispatch(o, req.body || {}, req.acct, req));
  });
  app.post('/api/l/orders/:id/link', sender, (req, res) => {
    const o = L.orderById(req.params.id); if (!o) return res.status(404).json({ error: 'Not found' });
    if (!live(o).some(isDone)) return res.status(409).json({ error: 'Nothing is verified on this order yet' });
    const l = signedLink(o, Number((req.body || {}).days) || M.settings.linkDays, req);
    audit(whoOf(req.acct), 'report-link', o.labNo, l.expires);
    res.json(l);
  });
  // The day's verified reports not sent yet; with send, each goes to the account + the given default channels.
  app.get('/api/l/unsent', G.lab, (req, res) => {
    const day = L.ymd(req.query.date) ? req.query.date : L.today();
    res.json(S.orders.filter((o) => !o.cancelled && (o.date === day || req.query.all) && live(o).some((i) => i.status === 'verified')).slice(-300).map((o) => Object.assign(L.listView(o), { needsResend: !!o.report.needsResend, phone: o.patient.phone, account: !!accountOf(o) })));
  });
  app.post('/api/l/send/bulk', sender, async (req, res) => {
    const b = req.body || {}, ids = Array.isArray(b.ids) ? b.ids : [];
    const out = [];
    for (const id of ids.slice(0, 200)) {
      const o = L.orderById(id); if (!o || !live(o).some(isDone)) continue;
      const r = await dispatch(o, { channels: (Array.isArray(b.channels) ? b.channels : ['account', 'whatsapp']), auto: b.auto }, req.acct, req);
      out.push({ id: o.id, labNo: o.labNo, name: o.patient.name, results: r.results });
    }
    res.json({ ok: true, sent: out });
  });

  // ------------------------------------------------------------- cumulative
  // A patient's values of the chosen parameters across verified orders (table + chart), as JSON or PDF.
  function cumulative(hpatientId, codes) {
    const pts = [];
    S.orders.filter((o) => !o.cancelled && o.patient.hpatientId === hpatientId).forEach((o) => o.items.forEach((i) => {
      if (!isDone(i)) return;
      Object.entries(i.results || {}).forEach(([code, r]) => { if (codes.length && !codes.includes(code)) return; pts.push({ code, at: i.verifiedAt || o.at, labNo: o.labNo, v: r.v, n: core.num(r.v), flag: r.flag || '', range: r.range || '', test: i.code }); });
    }));
    const params = {};
    pts.forEach((x) => { const t = L.testByCode(x.test), p = t && (t.params || []).find((q) => q.code === x.code); (params[x.code] = params[x.code] || { code: x.code, name: p ? p.name : x.code, unit: p ? p.unit : '', points: [] }).points.push(x); });
    Object.values(params).forEach((p) => p.points.sort((a, b) => String(a.at).localeCompare(String(b.at))));
    return Object.values(params).filter((p) => p.points.length);
  }
  app.get('/api/l/patients/:id/cumulative', G_print, (req, res) => {
    if (!L.clinicalReader(req.acct)) return res.status(403).json({ error: 'Results are for the lab, doctors and nurses' });
    const p = L.patientFor(req.params.id); if (!p) return res.status(404).json({ error: 'Not found' });
    const codes = String(req.query.codes || '').toUpperCase().split(',').filter(Boolean);
    const data = cumulative(p.hpatientId, codes);
    if (req.query.format !== 'pdf') return res.json({ patient: p, params: data });
    audit(whoOf(req.acct), 'cumulative', p.hn, codes.join(','));
    pdfJob(res, () => {
      const doc = newDoc(`Cumulative ${p.hn}`);
      res.type('application/pdf'); res.set('Cache-Control', 'private, no-store'); res.set('Content-Disposition', `inline; filename="cumulative-${p.hn}.pdf"`);
      doc.pipe(res);
      let y = labpdf.labLetterhead(doc, ctx.content(), 'Cumulative Lab Report') + 12;
      doc.fillColor('#000').fontSize(10); labpdf.text(doc, `${p.name} · ${p.age || ''} ${p.ageUnit || 'Y'} / ${p.sex || ''} · ${p.hn}`, 42, y, { bold: true }); y += 20;
      const numeric = data.filter((x) => x.points.some((q) => q.n != null));
      numeric.forEach((x) => {
        const pts = x.points.slice(-12), h = 150 + 14 * Math.ceil(pts.length / 6) * 2;
        if (y + h > 770) { doc.addPage(); y = 50; }
        doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(10).text(`${x.name}${x.unit ? ` (${x.unit})` : ''}`, 42, y); y += 14;
        // chart
        const cx = 70, cw = 460, cy = y + 6, ch = 90, ns = pts.map((q) => q.n).filter((n) => n != null);
        const r0 = /(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)/.exec(pts[pts.length - 1].range || '');
        let lo = Math.min(...ns, r0 ? Number(r0[1]) : Infinity), hi = Math.max(...ns, r0 ? Number(r0[2]) : -Infinity);
        if (hi === lo) { hi += 1; lo -= 1; } const padv = (hi - lo) * 0.1; lo -= padv; hi += padv;
        const Y = (v) => cy + ch - ((v - lo) / (hi - lo)) * ch, X = (k) => cx + (pts.length === 1 ? cw / 2 : (k * cw) / (pts.length - 1));
        doc.rect(cx, cy, cw, ch).strokeColor('#ccd').lineWidth(0.5).stroke();
        if (r0) { doc.rect(cx, Y(Number(r0[2])), cw, Y(Number(r0[1])) - Y(Number(r0[2]))).fillOpacity(0.12).fill('#2e7d32').fillOpacity(1); }
        doc.fontSize(7).fillColor('#555').font('Helvetica').text(core.fmtNum(hi, 2), 30, cy - 3, { width: 36, align: 'right' }).text(core.fmtNum(lo, 2), 30, cy + ch - 5, { width: 36, align: 'right' });
        let first = true;
        pts.forEach((q, k) => { if (q.n == null) return; if (first) { doc.moveTo(X(k), Y(q.n)); first = false; } else doc.lineTo(X(k), Y(q.n)); });
        doc.strokeColor(BLUE).lineWidth(1.2).stroke();
        pts.forEach((q, k) => { if (q.n == null) return; doc.circle(X(k), Y(q.n), 2.4).fill(q.flag ? '#b42318' : BLUE); });
        y = cy + ch + 8;
        // table
        doc.fontSize(8).fillColor('#000');
        for (let s = 0; s < pts.length; s += 6) {
          const row = pts.slice(s, s + 6), w = 511 / 6;
          row.forEach((q, k) => { doc.font('Helvetica').fillColor('#555').text(`${bsTime(q.at, true)}`, 42 + k * w, y, { width: w - 4 }); doc.font(q.flag ? 'Helvetica-Bold' : 'Helvetica').fillColor(q.flag ? '#b42318' : '#000').text(`${q.v}${q.flag ? ` ${q.flag}` : ''}`, 42 + k * w, y + 10, { width: w - 4 }); });
          y += 26;
        }
        doc.fontSize(7).fillColor('#777').font('Helvetica').text(`Reference: ${pts[pts.length - 1].range || '—'}`, 42, y); y += 18;
      });
      if (!numeric.length) doc.fontSize(10).text('No verified numeric results for this patient.', 42, y);
      finish(doc, [{ startPage: 0, foot: `${p.hn} · ${p.name} · cumulative` }]);
      doc.end();
    });
  });

  // -------------------------------------------------------- records / my record
  // Lab orders of a hospital patient for the records page; results only for clinical readers.
  L.forPatient = (hpatientId, a) => {
    const clinical = L.clinicalReader(a);
    return S.orders.filter((o) => o.patient.hpatientId === hpatientId && !o.cancelled).slice().reverse().map((o) => {
      const v = { id: o.id, labNo: o.labNo, date: o.date, status: L.orderStatus(o), tests: live(o).map((i) => i.short || i.code), verified: live(o).some(isDone), pdf: live(o).some(isDone) ? `/api/l/orders/${o.id}/pdf` : '' };
      if (clinical) v.results = live(o).filter(isDone).map((i) => ({ code: i.code, name: i.name, values: Object.entries(i.results || {}).map(([k, r]) => ({ code: k, v: r.v, flag: r.flag || '', range: r.range || '' })), culture: i.culture ? i.culture.growth : '', impression: i.narrative ? i.narrative.impression : '' }));
      return v;
    });
  };
  // The patient's own verified reports (by the hospital records linked to their account).
  L.forAccount = (accountId) => {
    const ids = ctx.counter && ctx.counter.forAccount ? ctx.counter.forAccount(accountId) : [];
    return S.orders.filter((o) => ids.includes(o.patient.hpatientId) && !o.cancelled && live(o).some(isDone)).slice().reverse().map((o) => ({ id: o.id, labNo: o.labNo, date: o.date, title: `Lab report ${o.labNo}`, tests: live(o).filter(isDone).map((i) => i.short || i.code), partial: !live(o).every(isDone), amended: !!o.report.amendedAt }));
  };
  // ---------------------------------------------------------- client statement
  // A client's statement as a PDF (lis-b2b.js works out the numbers): ageing, open invoices, unbilled orders, ledger.
  const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  L.statementPdf = (res, st, filename) => {
    pdfJob(res, () => {
      const doc = newDoc(`Statement ${st.client.code}`);
      res.type('application/pdf'); res.set('Cache-Control', 'private, no-store'); res.set('Content-Disposition', `inline; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
      doc.pipe(res);
      let y = labpdf.letterhead(doc, ctx.content(), 'CLIENT STATEMENT') + 10;
      const c = st.client, W = 511, X = 42;
      doc.fillColor('#000').fontSize(11); labpdf.text(doc, `${c.name} (${c.code})`, X, y, { bold: true }); y += 15;
      doc.font('Helvetica').fontSize(8.5).fillColor('#444').text(`${[c.address, c.phone, c.pan ? `PAN ${c.pan}` : ''].filter(Boolean).join(' · ')}`, X, y); y += 12;
      doc.text(`Period: ${st.from ? bsDay(st.from) : 'all'} to ${bsDay(st.to || L.today())} BS · Printed ${bsTime(now())} BS · Credit limit ${c.creditLimit ? rs(c.creditLimit) : 'none'}, ${c.creditDays || 30} days`, X, y); y += 18;
      // summary boxes
      const boxes = [['Due on invoices', rs(st.due)], ['Not invoiced yet', rs(st.unbilledTotal)], ['0-30 days', rs(st.aging['0-30'])], ['31-60 days', rs(st.aging['31-60'])], ['61-90 days', rs(st.aging['61-90'])], ['Over 90 days', rs(st.aging['90+'])]];
      const bw = W / boxes.length;
      boxes.forEach(([k, v], i) => { doc.rect(X + i * bw, y, bw - 4, 34).strokeColor('#ccd').lineWidth(0.6).stroke(); doc.fontSize(7).fillColor('#666').text(k, X + i * bw + 4, y + 4, { width: bw - 12 }); doc.font('Helvetica-Bold').fontSize(9.5).fillColor(i === 5 && st.aging['90+'] > 0 ? '#b42318' : '#000').text(v, X + i * bw + 4, y + 17, { width: bw - 12 }); doc.font('Helvetica'); });
      y += 44;
      if (st.overLimit) { doc.fontSize(8.5).fillColor('#b42318').font('Helvetica-Bold').text('Dues are over the credit limit.', X, y); doc.font('Helvetica'); y += 14; }
      const table = (title, head, widths, rows, aligns) => {
        if (y > 720) { doc.addPage(); y = 50; }
        doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(10).text(title, X, y); y += 14;
        const row = (cells, bold, fill) => {
          doc.fontSize(8); const h = Math.max(12, ...cells.map((t, i) => labpdf.heightOf(doc, String(t), { width: widths[i] - 6, bold }))) + 4;
          if (y + h > 790) { doc.addPage(); y = 50; }
          if (fill) doc.rect(X, y - 2, W, h).fill(fill);
          let x = X; cells.forEach((t, i) => { doc.fillColor('#000').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8); labpdf.text(doc, String(t), x + 3, y, { width: widths[i] - 6, align: aligns[i] || 'left' }); x += widths[i]; });
          y += h;
        };
        row(head, true, '#eef2f7');
        if (!rows.length) row(['—'].concat(head.slice(1).map(() => '')), false);
        rows.forEach((r) => row(r, false));
        y += 10;
      };
      table('Invoices', ['Invoice', 'Date (BS)', 'Period', 'Orders', 'Amount', 'Paid', 'Due'], [80, 62, 120, 45, 68, 68, 68], st.invoices.map((r) => [r.no, bsDay(r.date), `${bsDay(r.from)} – ${bsDay(r.to)}`, r.orders, rs(r.total), rs(r.paid), rs(r.due)]), ['left', 'left', 'left', 'right', 'right', 'right', 'right']);
      table('Not invoiced yet', ['Lab no.', 'Date (BS)', 'Patient', 'Tests', 'Amount'], [90, 62, 140, 151, 68], st.unbilled.map((r) => [r.labNo, bsDay(r.date), r.patient, r.tests, rs(r.amount)]), ['left', 'left', 'left', 'left', 'right']);
      table('Ledger', ['Date (BS)', 'Entry', 'Debit', 'Credit', 'Balance'], [62, 245, 68, 68, 68], st.ledger.map((l) => [bsDay(l.date), l.text, l.debit ? rs(l.debit) : '', l.credit ? rs(l.credit) : '', rs(l.balance)]), ['left', 'left', 'right', 'right', 'right']);
      finish(doc, [{ startPage: 0, foot: `${c.code} · statement` }]);
      doc.end();
    });
  };

  L.bsTime = bsTime; L.bsDay = bsDay; L.drawReport = drawReport; L.sendReports = sendReports; L.logDownload = logDownload; L.pdfJob = pdfJob; L.newDoc = newDoc; L.finishPdf = finish;
}

module.exports = { mount, bsTime, initials };
