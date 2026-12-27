// Makes a simple, printable PDF lab report from result rows, and holds what every PDF of the website shares: the
// letterhead and text that may be in Nepali (Devanagari).
const path = require('path');
const fs = require('fs');
let PDFDocument = null;
try { PDFDocument = require('pdfkit'); } catch (_) { /* optional */ }

// ------------------------------------------------------------ Nepali text
// pdfkit's built-in fonts (Helvetica) have no Devanagari, so names and notes typed in Nepali printed as "?".
// public/fonts has Mukta (Devanagari only: no Latin letters, digits or punctuation) as WOFF2. pdfkit can shape WOFF2
// (fontkit lays out conjuncts and matras from the font's GSUB/GPOS), but the subset it embeds copies the WOFF2's
// *transformed* glyf/loca tables as they are, so the PDF shows nothing. So once, at start-up, the WOFF2 is rebuilt as a
// plain TrueType font in memory: outlines re-encoded from fontkit's decoded contours (same glyph order; fontkit's own
// TTFGlyphEncoder is not used because it garbles some glyphs, e.g. the प्प of टिप्पणी), every other table (GSUB, GPOS,
// GDEF, cmap, name, post, OS/2) copied byte for byte. No extra packages, no extra font files.
// Strings are then drawn in runs: Devanagari with Mukta, everything else with Helvetica.
const DEVA = /[\u0900-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF\u200C\u200D]/;
let NE = null; // { regular, bold } TrueType buffers once ready
function woff2ToTtf(buf) {
  const fontkit = require('fontkit');
  return new Promise((resolve, reject) => {
    const f = fontkit.create(buf);
    if (f.type !== 'WOFF2') return resolve(buf);
    const sub = f.createSubset();
    sub._addGlyph = function addGlyph(gid) { // like fontkit's TTFSubset._addGlyph, but from the decoded outline
      const g = this.font.getGlyph(gid);
      const out = encodeGlyph(g._getContours());
      this.glyf.push(out); this.loca.offsets.push(this.offset);
      this.hmtx.metrics.push({ advance: g.advanceWidth, bearing: g._getMetrics().leftBearing });
      this.offset += out.length;
      return this.glyf.length - 1;
    };
    for (let i = 0; i < f.numGlyphs; i++) sub.includeGlyph(i);
    const chunks = [], s = sub.encodeStream();
    s.on('data', (c) => chunks.push(c)); s.on('error', reject);
    s.on('end', () => {
      try {
        const base = Buffer.concat(chunks), tables = {};
        for (let i = 0, n = base.readUInt16BE(4); i < n; i++) {
          const o = 12 + i * 16, off = base.readUInt32BE(o + 8);
          tables[base.toString('latin1', o, o + 4)] = base.slice(off, off + base.readUInt32BE(o + 12));
        }
        f._decompress();
        const raw = f.stream.buffer;
        ['GDEF', 'GPOS', 'GSUB', 'OS/2', 'cmap', 'name', 'post', 'gasp'].forEach((tag) => {
          const e = f.directory.tables[tag];
          if (e && !e.transformed) tables[tag] = raw.slice(e.offset, e.offset + e.length);
        });
        resolve(sfnt(tables));
      } catch (e) { reject(e); }
    });
  });
}
// A TrueType simple glyph (composites come flattened from fontkit) without hinting; no flag compression needed.
function encodeGlyph(contours) {
  const pts = [], ends = [];
  (contours || []).forEach((c) => { if (!c.length) return; c.forEach((p) => pts.push({ x: Math.round(p.x), y: Math.round(p.y), on: !!p.onCurve })); ends.push(pts.length - 1); });
  if (!pts.length) return Buffer.alloc(0);
  const flags = [], xs = [], ys = [];
  let lx = 0, ly = 0;
  const coord = (d, bytes, SHORT, SAME) => {
    if (d === 0) return SAME;
    if (Math.abs(d) <= 255) { bytes.push(Buffer.from([Math.abs(d)])); return SHORT | (d > 0 ? SAME : 0); }
    const b = Buffer.alloc(2); b.writeInt16BE(d); bytes.push(b); return 0;
  };
  pts.forEach((p) => {
    let f = p.on ? 1 : 0;
    f |= coord(p.x - lx, xs, 0x02, 0x10); f |= coord(p.y - ly, ys, 0x04, 0x20);
    flags.push(f); lx = p.x; ly = p.y;
  });
  const head = Buffer.alloc(10 + 2 * ends.length + 2);
  head.writeInt16BE(ends.length, 0);
  head.writeInt16BE(Math.min(...pts.map((p) => p.x)), 2); head.writeInt16BE(Math.min(...pts.map((p) => p.y)), 4);
  head.writeInt16BE(Math.max(...pts.map((p) => p.x)), 6); head.writeInt16BE(Math.max(...pts.map((p) => p.y)), 8);
  ends.forEach((e, i) => head.writeUInt16BE(e, 10 + 2 * i));
  head.writeUInt16BE(0, 10 + 2 * ends.length); // no instructions
  const body = Buffer.concat([head, Buffer.from(flags), ...xs, ...ys]);
  return Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]);
}
function sfnt(tables) {
  const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (b.length - i >= 4 ? b.readUInt32BE(i) : Buffer.concat([b.slice(i), Buffer.alloc(4)]).readUInt32BE(0))) >>> 0; return s; };
  const tags = Object.keys(tables).sort(), n = tags.length;
  let es = 1; while (es * 2 <= n) es *= 2;
  const dir = Buffer.alloc(12 + 16 * n);
  dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(n, 4); dir.writeUInt16BE(es * 16, 6); dir.writeUInt16BE(Math.log2(es), 8); dir.writeUInt16BE(n * 16 - es * 16, 10);
  const parts = [dir]; let off = dir.length;
  tags.forEach((t, i) => {
    const b = tables[t], o = 12 + i * 16, pad = Buffer.alloc((4 - (b.length % 4)) % 4);
    dir.write(t, o, 'latin1'); dir.writeUInt32BE(sum(b), o + 4); dir.writeUInt32BE(off, o + 8); dir.writeUInt32BE(b.length, o + 12);
    parts.push(b, pad); off += b.length + pad.length;
  });
  return Buffer.concat(parts);
}
const FONT_DIR = path.join(__dirname, '..', 'public', 'fonts');
const ready = (async () => {
  if (!PDFDocument) return;
  try {
    NE = { regular: await woff2ToTtf(fs.readFileSync(path.join(FONT_DIR, 'mukta-devanagari-400-normal.woff2'))), bold: await woff2ToTtf(fs.readFileSync(path.join(FONT_DIR, 'mukta-devanagari-700-normal.woff2'))) };
  } catch (e) { NE = null; console.error('[pdf] Nepali font not available, Devanagari prints as ?:', e.message); }
})();
// Helvetica (WinAnsi) cannot print other scripts: keep what it has, write ≥ ≤ ′ in ASCII, "?" for the rest.
function latinSafe(v) {
  return String(v ?? '').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/[′]/g, "'").replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\u00ff–—•…×‘’“”€]/g, '?');
}
function hasNepali(s) { return DEVA.test(String(s ?? '')); }
// Register the Nepali fonts on a document (once). Their ascender is set to Helvetica's so that a line mixing the two
// scripts keeps one baseline (pdfkit places each run from the top by its font's ascender).
function useFonts(doc) {
  if (!NE || doc._nikoNe) return !!NE;
  doc.registerFont('NE', NE.regular); doc.registerFont('NE-B', NE.bold);
  const was = doc._font, size = doc._fontSize;
  doc.font('NE'); doc._font.ascender = 718; doc.font('NE-B'); doc._font.ascender = 718;
  doc._font = was; doc.fontSize(size);
  doc._nikoNe = true;
  return true;
}
function runs(s) {
  const out = [];
  for (const ch of s) {
    const kind = DEVA.test(ch) ? 1 : /\s/.test(ch) ? 0 : 2; // spaces stay with the run they are in
    const last = out[out.length - 1];
    if (last && (kind === 0 || last.k === kind)) last.t += ch; else out.push({ k: kind || 2, t: ch });
  }
  return out;
}
// doc.text() for text that may contain Nepali: same arguments (x, y may be null to continue where the text is).
// opts.bold picks the bold faces. Leaves the Latin font selected afterwards.
function text(doc, s, x, y, opts) {
  opts = Object.assign({}, opts || {});
  const bold = !!opts.bold; delete opts.bold;
  const latin = bold ? 'Helvetica-Bold' : 'Helvetica';
  s = String(s ?? '');
  const pos = (str, o) => (x == null ? doc.text(str, o) : doc.text(str, x, y, o));
  if (!hasNepali(s) || !useFonts(doc)) { doc.font(latin); pos(latinSafe(s), opts); return doc; }
  const rs = runs(s), cont = !!opts.continued;
  rs.forEach((r, i) => {
    doc.font(r.k === 1 ? (bold ? 'NE-B' : 'NE') : latin);
    const o = Object.assign({}, opts, { continued: i < rs.length - 1 || cont });
    const str = r.k === 1 ? r.t : latinSafe(r.t);
    if (i === 0) pos(str, o); else doc.text(str, o);
  });
  doc.font(latin);
  return doc;
}
// Height of such text in a box of the given width (for table rows): measured with the font of the script it uses most.
function heightOf(doc, s, opts) {
  opts = Object.assign({}, opts || {});
  const bold = !!opts.bold; delete opts.bold;
  s = String(s ?? '');
  const was = doc._font, size = doc._fontSize;
  doc.font(hasNepali(s) && useFonts(doc) ? (bold ? 'NE-B' : 'NE') : bold ? 'Helvetica-Bold' : 'Helvetica');
  const h = doc.heightOfString(hasNepali(s) ? s : latinSafe(s), opts);
  // the size is put back as it was, not through doc.fontSize (a report's font scale patches that, see lis-report.js)
  doc._font = was; doc._fontSize = size;
  return h;
}

// The hospital letterhead shared by every PDF the website makes (lab and USG / Echo reports). Returns the y below the rule.
function letterhead(doc, content, title) {
  const h = (content && content.hospital) || {};
  const blue = '#1f5fae';
  const logo = path.join(__dirname, '..', 'public', 'img', 'logo.png');
  if (fs.existsSync(logo)) { try { doc.image(logo, 42, 36, { width: 46 }); } catch (_) { /* ignore */ } }
  doc.fillColor(blue).fontSize(17).font('Helvetica-Bold').text((h.name && h.name.en) || 'NIKO Hospital Pvt. Ltd.', 98, 38);
  doc.fillColor('#333').fontSize(9).font('Helvetica').text(`${(h.address && h.address.en) || 'Hetauda-2, Makawanpur'} · ${h.phone24 || '057-520223'}`, 98, 60);
  doc.fillColor(blue).fontSize(12).font('Helvetica-Bold').text(title, 98, 74);
  doc.moveTo(42, 96).lineTo(553, 96).strokeColor(blue).lineWidth(1.2).stroke();
  return 96;
}

// The laboratory's own letterhead, as printed on its paper: logo, the name in English and Nepali, "Laboratory Service",
// address and phones, on a pale tint that fades out. Used by lab reports; every other document keeps letterhead().
const LAB_PAPER = { name: 'NIKO ASPATAL PVT. LTD.', nameNe: 'निको अस्पताल प्रा. लि.', address: 'Hetauda-2, Makawanpur', tel: '057-520223', cell: '9855073709' };
function centred(doc, s, x, y, w, bold) {
  const width = runs(s).reduce((n, r) => { doc.font(r.k === 1 && useFonts(doc) ? (bold ? 'NE-B' : 'NE') : bold ? 'Helvetica-Bold' : 'Helvetica'); return n + doc.widthOfString(r.t); }, 0);
  text(doc, s, x + (w - width) / 2, y, { bold, lineBreak: false });
}
function labLetterhead(doc, content, title) {
  const h = (content && content.hospital) || {};
  const navy = '#2b2f6b', red = '#b3202a', W = doc.page.width, H = 100;
  const tint = doc.linearGradient(0, 0, 0, H); tint.stop(0, '#dde2c4').stop(1, '#ffffff');
  doc.rect(0, 0, W, H).fill(tint);
  const logo = path.join(__dirname, '..', 'public', 'img', 'logo.png');
  if (fs.existsSync(logo)) {
    doc.save(); doc.circle(72, 50, 28).clip();
    try { doc.image(logo, 42, 20, { width: 60 }); } catch (_) { /* ignore */ }
    doc.restore();
  }
  const x = 112, w = 290;
  doc.fillColor(navy).font('Times-Bold').fontSize(22).text(LAB_PAPER.name, x, 19, { width: w, align: 'center', lineBreak: false });
  doc.fillColor(red).fontSize(17); centred(doc, NE ? LAB_PAPER.nameNe : '', x, 43, w, true);
  doc.fillColor(navy).font('Helvetica-Bold').fontSize(11.5).text(title || 'Laboratory Service', x, 69, { width: w, align: 'center' });
  doc.fillColor('#333').font('Helvetica').fontSize(8.8);
  [LAB_PAPER.address, `Tel.: ${h.phone24 || LAB_PAPER.tel}`, `Cell: ${LAB_PAPER.cell}`].forEach((t, i) => doc.text(t, 408, 34 + i * 13, { width: 145, align: 'right' }));
  doc.moveTo(42, 92).lineTo(553, 92).strokeColor(navy).lineWidth(1).stroke();
  return 92;
}
// A lab person's registration number with its council: "A-3250 MLT" → "NHPC No. A-3250 MLT" (Nepal Health Professional
// Council classes A to D); a number typed with its own label (NHPC, NMC …) is printed as typed.
function regLabel(no) {
  const s = String(no || '').trim();
  if (!s) return '';
  if (/^[a-z]*\s*(nhpc|nmc|reg)/i.test(s)) return s;
  return `${/^[A-D]\s*-?\s*\d/i.test(s) ? 'NHPC No.' : 'Reg. no.'} ${s}`;
}

// ------------------------------------------------------------ pre-printed pads (feature labPad)
// A print design "without letterhead" leaves blank space at the top / bottom / left / right of the paper for the lab's
// pre-printed letter pad. Reports are drawn as usual (content from x 42 to 553, the top at y 36) and placed inside the
// pad's printable box by a transform applied to every page: moved, and shrunk evenly (never enlarged) when the box is
// narrower than the usual 511 pt. frame.vBottom is the bottom of the box in the report's own coordinates.
const MMPT = 72 / 25.4;
const PAGE = { w: 595.28, h: 841.89 };
function frameOf(d) {
  if (!d || d.letterhead) return null;
  const mm = (v) => Math.max(0, Number(v) || 0) * MMPT;
  const x0 = mm(d.left), x1 = PAGE.w - mm(d.right), y0 = mm(d.top), y1 = PAGE.h - mm(d.bottom);
  const s = Math.max(0.5, Math.min(1, (x1 - x0) / 511));
  return { s, x0, x1, y0, y1, dx: x0 - 42 * s, dy: y0 - 36 * s, vBottom: 36 + (y1 - y0) / s };
}
// Puts the current page into the frame and keeps pdfkit's own page breaks (long text) above the box's bottom.
function applyFrame(doc, f) {
  if (!f) return;
  doc.transform(f.s, 0, 0, f.s, f.dx, f.dy);
  doc.page.margins.bottom = doc.page.height - f.vBottom;
}
// Every page added while fn runs gets the frame too (pdfkit starts each page with a fresh transform).
function withFrame(doc, f, fn) {
  if (!f) return fn();
  const on = () => applyFrame(doc, f);
  applyFrame(doc, f); doc.on('pageAdded', on);
  try { return fn(); } finally { doc.removeListener('pageAdded', on); }
}

// The particulars of a lab report in two columns (labels in bold, long values wrap) with a line under them. rw: the
// width of the right column's values (narrower beside a QR code). Returns the y below the line; minY: at least this.
function particulars(doc, d, y, rw, minY) {
  let ly = y, ry = y;
  const put = (list, x, lw, vw, at) => {
    (list || []).filter((e) => e && e[1]).forEach((e) => {
      doc.fontSize(9.5).fillColor('#000').font('Helvetica-Bold').text(`${e[0]}:`, x, at, { width: lw });
      const bold = e[0] === 'Name';
      text(doc, e[1], x + lw, at, { width: vw, bold });
      at += Math.max(13, heightOf(doc, e[1], { width: vw, bold }) + 2);
    });
    return at;
  };
  ly = put(d.left, 42, 80, 180, ly);
  ry = put(d.right, 310, 94, rw || 149, ry);
  y = Math.max(ly, ry, minY || 0) + 6;
  doc.moveTo(42, y).lineTo(553, y).strokeColor('#c9d5e6').lineWidth(0.8).stroke();
  return y + 6;
}

function write(res, r, content) {
  if (!PDFDocument) { res.type('text/plain').send('PDF library is not installed on the server.'); return; }
  ready.then(() => writeNow(res, r, content));
}
function writeNow(res, r, content) {
  const doc = new PDFDocument({ size: 'A4', margin: 42, info: { Title: r.title || 'Lab report', Author: 'NIKO Hospital' } });
  doc.pipe(res);
  const blue = '#1f5fae';
  // r.design: a print design (feature labPad); one without letterhead prints inside the pad's blank box
  const fr = frameOf(r.design);
  const bottom = fr ? fr.vBottom - 40 : 760, footY = fr ? fr.vBottom - 12 : 790;
  if (fr) { doc.on('pageAdded', () => applyFrame(doc, fr)); applyFrame(doc, fr); }
  const left = [['Patient', r.name || '—'], ['Age / Sex', `${r.age || '—'}${r.sex ? ` / ${r.sex}` : ''}`]];
  const right = [['Report date', r.date ? `${require('../public/assets/bs.js').date(String(r.date).slice(0, 10), 'en')} BS` : ''], ['Reference', r.title || '']];
  if (r.doctorName) right.push(['Requested by', r.doctorName]);
  let y = 0;
  // r.sigs: the people who signed, as the lab's own reports print them (lis-report.js): caption, signature picture above
  // a line, name, designation, reg. no.; up to 5 in a row. Each { caption, name, lines: [..], img: file path or null }.
  const sigs = (r.sigs || []).slice(0, 15);
  // r.details(row): the particulars at the top, { left, right } lists of [label, value], for the page that starts with
  // this row (a department's page names its own specimen); without it, the short list above
  // the top of a page: the letterhead (or the pad's title) and the patient block; again on each department's page
  function pageHead(row) {
    if (fr) doc.fillColor(blue).fontSize(12).font('Helvetica-Bold').text('LABORATORY REPORT', 42, 40);
    else labLetterhead(doc, content);
    doc.fillColor('#000').fontSize(10).font('Helvetica');
    const y0 = fr ? 62 : 104;
    if (r.details) { y = particulars(doc, r.details(row), y0) + 6; return; }
    left.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, 42, y0 + i * 15, { continued: true }); text(doc, ` ${x[1]}`); });
    right.forEach((x, i) => { doc.font('Helvetica-Bold').text(`${x[0]}:`, 310, y0 + i * 15, { continued: true }); text(doc, ` ${x[1]}`); });
    y = y0 + Math.max(left.length, right.length) * 15 + 14;
  }
  pageHead((r.rows || [])[0]);
  const cols = [42, 250, 360, 420, 553];
  function headerRow() {
    doc.rect(42, y, 511, 18).fill('#eaf1fb');
    doc.fillColor(blue).font('Helvetica-Bold').fontSize(9.5);
    ['Test', 'Result', 'Unit', 'Reference range'].forEach((t, i) => doc.text(t, cols[i] + 4, y + 5, { width: cols[i + 1] - cols[i] - 8 }));
    y += 22; doc.fillColor('#000').font('Helvetica').fontSize(9.5);
  }
  headerRow();
  let panel = null, dept = null, dkey = null, test = null, n = 0, onPage = 0, headAgain = false;
  // r.gaps { test, dept } in mm (the print design's "Space between tests / departments", lis-pad.js): extra blank space
  // where one test ends and the next begins (CBC → CRP; row.test, else row.panel) and, on top, before a new department
  const gp = (v) => Math.min(30, Math.max(0, Number(v) || 0)) * MMPT / (fr ? fr.s : 1);
  const tGap = gp(r.gaps && r.gaps.test), dGap = gp(r.gaps && r.gaps.dept);
  // a new page with the letterhead / patient block, after the signatures and footer of the page ending
  const freshPage = (row) => { sigBlock(); footLine(); doc.addPage(); pageHead(row); headerRow(); onPage = 0; headAgain = true; };
  (r.rows || []).forEach((row) => {
    const tk = row.test !== undefined ? row.test : row.panel || '';
    // row.deptKey: what tells one department from the next (a MediMaster test group id); row.dept: its heading
    const dk = row.deptKey !== undefined ? row.deptKey : row.dept || '';
    const newDept = !!dk && dk !== dkey;
    if (n++) {
      const g = (tk !== test ? tGap : 0) + (newDept && dkey ? dGap : 0);
      if (g) y += g;
    }
    // r.deptPage (Print Design "Start each department on a new page", as MediMaster printed): the department ending
    // gets the signatures and the footer line, the next one a page of its own with the letterhead and patient block;
    // row.newPage (MediMaster's PageBreak on a test) does the same unless the page holds nothing yet
    if ((r.deptPage && newDept && dkey) || (row.newPage && tk !== test && onPage)) freshPage(row);
    else if (y > bottom) { doc.addPage(); y = 50; headerRow(); }
    test = tk;
    // row.dept: a department heading ("DEPARTMENT OF HEMATOLOGY"), printed centred when it changes
    // (again at the top of a page a test's PageBreak started, for the same department)
    if (newDept || headAgain || (!dk && row.dept && row.dept !== dept)) {
      dkey = dk; panel = null; headAgain = false;
      if (row.dept) {
        dept = row.dept;
        doc.font('Helvetica-Bold').fontSize(10).fillColor(blue); text(doc, dept.toUpperCase(), 42, y + 2, { width: 511, align: 'center', bold: true }); y = doc.y + 6;
        doc.font('Helvetica').fontSize(9.5).fillColor('#000');
      }
    }
    onPage += 1;
    if (row.panel && row.panel !== panel) {
      panel = row.panel;
      doc.font('Helvetica-Bold').fillColor('#333'); text(doc, panel.toUpperCase(), 46, y, { width: 503, bold: true }); y = Math.max(y + 14, doc.y + 2); doc.font('Helvetica').fillColor('#000');
    }
    // row.sub: a small bold sub-heading inside a test ("Differential Count")
    if (row.sub) {
      doc.font('Helvetica-Bold').fontSize(8.8).fillColor('#333'); text(doc, row.sub, 52, y, { width: 500, bold: true }); y = Math.max(y + 12, doc.y + 1);
      doc.font('Helvetica').fontSize(9.5).fillColor('#000');
      return;
    }
    // row.note: a test's interpretation under it (row.noteTitle), as the lab's own reports print it (lis-report.js);
    // paragraphs that do not fit go on to the next page
    if (row.note) {
      const paras = String(row.note).split(/\n[ \t]*\n+/).map((x) => x.trim()).filter(Boolean);
      doc.fontSize(8.4);
      if (y + 14 + Math.min(heightOf(doc, paras[0] || '', { width: 500 }), 32) > bottom) { doc.addPage(); y = 50; }
      doc.fontSize(8.6).fillColor('#333'); text(doc, row.noteTitle || 'Interpretation', 46, y + 2, { width: 500, bold: true }); y = doc.y + 1;
      paras.forEach((x, k) => {
        if (k) y += 3;
        doc.fontSize(8.4);
        const h = heightOf(doc, x, { width: 500 });
        if (y + Math.min(h, 40) > bottom) { doc.addPage(); y = 50; }
        doc.fontSize(8.4).fillColor('#444'); text(doc, x, 46, y, { width: 500 }); y = doc.y;
      });
      y += 6; doc.fontSize(9.5).fillColor('#000');
      return;
    }
    const flagged = /h|l|abn|\*/i.test(row.flag || '');
    const cells = [row.param, `${row.val || ''}${row.flag ? ` ${row.flag}` : ''}`, row.unit || '', row.ref || ''];
    const hgt = Math.max(...cells.map((c, i) => heightOf(doc, c, { width: cols[i + 1] - cols[i] - 8, bold: i === 0 && !!row.bold })));
    // row.bold: a single-value test (H.Pylori, CRP) printed as its own heading row, the test's name in bold
    cells.forEach((c, i) => { doc.fillColor(i === 1 && flagged ? '#b42318' : '#000'); text(doc, c, cols[i] + 4, y, { width: cols[i + 1] - cols[i] - 8, bold: (i === 1 && flagged) || (i === 0 && !!row.bold) }); });
    y += hgt + 5;
    doc.moveTo(42, y - 2).lineTo(553, y - 2).strokeColor('#e4e9f1').lineWidth(0.5).stroke();
  });
  if (!(r.rows || []).length) { doc.text('See the attached report.', 46, y); y += 16; }
  if (r.note) { y += 8; doc.font('Helvetica-Bold').fillColor('#000').text(`${r.noteLabel || 'Note'}:`, 42, y); text(doc, r.note, 42, y + 13, { width: 511 }); y = doc.y + 4; }
  sigBlock(); footLine();
  doc.end();
  function sigBlock() {
    if (!sigs.length) return;
    const RH = 84, nrows = Math.ceil(sigs.length / 5), per = Math.ceil(sigs.length / nrows);
    y += 10;
    for (let k = 0; k < nrows; k++) {
      if (y + RH > footY - 6) { doc.addPage(); y = 50; }
      const row = sigs.slice(k * per, k * per + per), w = per > 3 ? 511 / per : Math.min(170, 511 / per);
      row.forEach((g, j) => {
        const x0 = 42 + j * w, cw = w - 12;
        if (g.caption) { doc.fillColor('#666').font('Helvetica').fontSize(7); text(doc, g.caption, x0 + 6, y, { width: cw, lineBreak: false }); }
        if (g.img && fs.existsSync(g.img)) { try { doc.image(g.img, x0 + 6, y + 9, { fit: [Math.min(cw, 120), 28], align: 'left', valign: 'bottom' }); } catch (_) { /* a broken picture prints no signature */ } }
        doc.moveTo(x0 + 6, y + 39).lineTo(x0 + w - 8, y + 39).strokeColor('#999').lineWidth(0.5).stroke();
        doc.fillColor('#000').font('Helvetica-Bold').fontSize(per > 4 ? 7.8 : 8.5); text(doc, g.name, x0 + 6, y + 42, { width: cw, bold: true, height: 20, ellipsis: true });
        doc.font('Helvetica').fontSize(per > 4 ? 6.8 : 7.3).fillColor('#444');
        (g.lines || []).filter(Boolean).slice(0, 2).forEach((l) => { const ly = doc.y; text(doc, l, x0 + 6, ly, { width: cw, height: 18, ellipsis: true }); });
      });
      y += RH;
    }
  }
  function footLine() { doc.fontSize(8).fillColor('#666').text('This report was produced electronically by NIKO Hospital. Please discuss your results with your doctor.', 42, footY, { width: 511, align: 'center' }); }
}

module.exports = { write, letterhead, labLetterhead, particulars, regLabel, PDFDocument, ready, text, heightOf, hasNepali, latinSafe, useFonts, woff2ToTtf, frameOf, applyFrame, withFrame, MMPT, PAGE };
