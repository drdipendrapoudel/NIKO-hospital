// A small PDF page merger with no extra packages, for "PDF as the report" (lab portal, feature labPdfReport): the lab's
// own report (made by pdfkit) and PDFs uploaded to a test (a partner lab's report, a scan) become one file.
// It reads classic xref tables, xref streams (with PNG predictors), object streams and hybrid files, and rebuilds the
// xref by scanning for "n g obj" when the table is broken. Pages are copied with the objects they use (fonts, images,
// content streams); stream bytes are copied as they are (never decoded). Inherited page attributes (Resources,
// MediaBox, CropBox, Rotate) are written onto each page. Links and other annotations on uploaded pages are dropped.
// Encrypted (password-protected) PDFs are refused.
const zlib = require('zlib');

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);

class PdfError extends Error {}

class PdfDoc {
  constructor(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 20) throw new PdfError('not a PDF');
    const head = buf.indexOf('%PDF-');
    if (head < 0 || head > 1024) throw new PdfError('not a PDF');
    this.b = buf; this.s = buf.toString('latin1'); this.base = head;
    this.xref = new Map(); this.cache = new Map(); this.objStms = new Map(); this.trailer = null;
    try { this.readXref(); } catch (_) { this.scan(); }
    if (!this.trailer || !this.trailer.m.Root) this.scan();
    if (this.trailer.m.Encrypt) throw new PdfError('encrypted');
  }

  // ------------------------------------------------------------ tokens
  ws(p) {
    const s = this.s;
    for (;;) {
      while (p < s.length && WS.has(s.charCodeAt(p))) p++;
      if (s[p] === '%') { while (p < s.length && s[p] !== '\n' && s[p] !== '\r') p++; continue; }
      return p;
    }
  }
  word(p) { const s = this.s; let e = p; while (e < s.length && !WS.has(s.charCodeAt(e)) && !DELIM.has(s[e])) e++; return [s.slice(p, e), e]; }
  // value at p → [value, end]. Values: { T: 'd', m } dict, Array, { T: 'n', v } name, { T: 's', v } literal string
  // (raw), { T: 'h', v } hex string, { T: 'r', n, g } reference, { T: 'x', v } number / keyword (raw text).
  val(p) {
    const s = this.s;
    p = this.ws(p);
    const c = s[p];
    if (c === '<' && s[p + 1] === '<') {
      const m = Object.create(null); p += 2;
      for (;;) {
        p = this.ws(p);
        if (s[p] === '>' && s[p + 1] === '>') return [{ T: 'd', m }, p + 2];
        if (s[p] !== '/') throw new PdfError(`bad dictionary at ${p}`);
        const [k, e] = this.word(p + 1);
        const [v, e2] = this.val(e);
        m[k] = v; p = e2;
      }
    }
    if (c === '<') { const e = s.indexOf('>', p); if (e < 0) throw new PdfError('bad hex string'); return [{ T: 'h', v: s.slice(p + 1, e) }, e + 1]; }
    if (c === '(') {
      let d = 0, q = p;
      for (; q < s.length; q++) {
        const ch = s[q];
        if (ch === '\\') { q++; continue; }
        if (ch === '(') d++;
        else if (ch === ')') { d--; if (!d) break; }
      }
      return [{ T: 's', v: s.slice(p + 1, q) }, q + 1];
    }
    if (c === '[') {
      const a = []; p++;
      for (;;) {
        p = this.ws(p);
        if (s[p] === ']') return [a, p + 1];
        if (p >= s.length) throw new PdfError('bad array');
        const [v, e] = this.val(p); a.push(v); p = e;
      }
    }
    if (c === '/') { const [w, e] = this.word(p + 1); return [{ T: 'n', v: w }, e]; }
    const [w, e] = this.word(p);
    if (!w) throw new PdfError(`unexpected "${c}" at ${p}`);
    if (/^\d+$/.test(w)) { // maybe "n g R"
      const p2 = this.ws(e), [w2, e2] = this.word(p2);
      if (/^\d+$/.test(w2)) { const p3 = this.ws(e2), [w3, e3] = this.word(p3); if (w3 === 'R') return [{ T: 'r', n: +w, g: +w2 }, e3]; }
    }
    return [{ T: 'x', v: w }, e];
  }
  num(v) { v = this.resolve(v); return v && v.T === 'x' ? Number(v.v) : NaN; }

  // ------------------------------------------------------------ objects
  // "n g obj <value> [stream … endstream]" at p → { n, v, data }
  indirect(p) {
    const s = this.s;
    p = this.ws(p);
    const m = /^(\d+)\s+(\d+)\s+obj/.exec(s.slice(p, p + 40));
    if (!m) throw new PdfError(`no object at ${p}`);
    let [v, e] = this.val(p + m[0].length);
    e = this.ws(e);
    let data = null;
    if (s.startsWith('stream', e)) {
      e += 6;
      if (s[e] === '\r' && s[e + 1] === '\n') e += 2; else if (s[e] === '\n' || s[e] === '\r') e++;
      let len = v && v.T === 'd' ? this.num(v.m.Length) : NaN;
      const after = Number.isFinite(len) && len >= 0 ? this.ws(e + len) : -1;
      if (!(after >= 0 && s.startsWith('endstream', after))) {
        const end = s.indexOf('endstream', e);
        if (end < 0) throw new PdfError('stream without end');
        len = end - e;
        if (s[e + len - 1] === '\n') len--;
        if (s[e + len - 1] === '\r') len--;
      }
      data = this.b.subarray(e, e + len);
    }
    return { n: +m[1], v, data };
  }
  get(n) {
    if (this.cache.has(n)) return this.cache.get(n);
    const x = this.xref.get(n);
    let o = null;
    if (x && x.type === 1) {
      try { o = this.indirect(x.off); if (o.n !== n) o = null; } catch (_) { o = null; }
      if (!o) { const off = this.find(n); if (off >= 0) o = this.indirect(off); }
    } else if (x && x.type === 2) {
      const st = this.objStm(x.stm);
      const at = st.offs.get(n);
      if (at != null) { const d = new PdfDoc.Sub(st.text); o = { n, v: d.val(at)[0], data: null }; }
    }
    this.cache.set(n, o);
    return o;
  }
  find(n) { const re = new RegExp(`(^|[^0-9])${n}\\s+\\d+\\s+obj\\b`, 'g'); let m, last = -1; while ((m = re.exec(this.s))) last = m.index + m[1].length; return last; }
  resolve(v) { let k = 0; while (v && v.T === 'r' && k++ < 32) { const o = this.get(v.n); v = o ? o.v : null; } return v; }
  decode(o) {
    const d = o.v.m;
    let f = this.resolve(d.Filter), parms = this.resolve(d.DecodeParms);
    f = Array.isArray(f) ? f.map((x) => this.resolve(x)) : f ? [f] : [];
    if (Array.isArray(parms)) parms = this.resolve(parms[0]);
    let data = Buffer.from(o.data);
    f.forEach((x) => {
      if (x.v !== 'FlateDecode' && x.v !== 'Fl') throw new PdfError(`filter ${x.v}`);
      try { data = zlib.inflateSync(data); } catch (_) { data = zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); }
    });
    const pred = parms && parms.T === 'd' ? this.num(parms.m.Predictor) : 1;
    if (pred >= 10) {
      const cols = (parms && this.num(parms.m.Columns)) || 1, colors = (parms && this.num(parms.m.Colors)) || 1, bpc = (parms && this.num(parms.m.BitsPerComponent)) || 8;
      const bpp = Math.max(1, Math.ceil((colors * bpc) / 8)), row = Math.ceil((cols * colors * bpc) / 8);
      const out = Buffer.alloc(Math.floor(data.length / (row + 1)) * row);
      let prev = Buffer.alloc(row);
      for (let r = 0, i = 0; i + row + 1 <= data.length; r++, i += row + 1) {
        const t = data[i], cur = Buffer.from(data.subarray(i + 1, i + 1 + row));
        for (let k = 0; k < row; k++) {
          const a = k >= bpp ? cur[k - bpp] : 0, b = prev[k], c = k >= bpp ? prev[k - bpp] : 0;
          if (t === 1) cur[k] = (cur[k] + a) & 255;
          else if (t === 2) cur[k] = (cur[k] + b) & 255;
          else if (t === 3) cur[k] = (cur[k] + ((a + b) >> 1)) & 255;
          else if (t === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); cur[k] = (cur[k] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
        }
        cur.copy(out, r * row); prev = cur;
      }
      data = out;
    }
    return data;
  }
  objStm(n) {
    if (this.objStms.has(n)) return this.objStms.get(n);
    const o = this.get(n);
    if (!o || !o.data) throw new PdfError('object stream missing');
    const text = this.decode(o).toString('latin1'), count = this.num(o.v.m.N), first = this.num(o.v.m.First);
    const nums = text.slice(0, first).trim().split(/\s+/).map(Number), offs = new Map();
    for (let k = 0; k < count; k++) offs.set(nums[2 * k], first + nums[2 * k + 1]);
    const st = { text, offs };
    this.objStms.set(n, st);
    return st;
  }

  // ------------------------------------------------------------ xref
  readXref() {
    const s = this.s, k = s.lastIndexOf('startxref');
    if (k < 0) throw new PdfError('no startxref');
    let off = parseInt(s.slice(k + 9, k + 40).trim(), 10);
    const seen = new Set();
    while (Number.isFinite(off) && !seen.has(off) && seen.size < 64) {
      seen.add(off);
      let p = this.ws(off);
      if (!s.startsWith('xref', p) && !/^\d+\s+\d+\s+obj/.test(s.slice(p, p + 30))) p = this.ws(off + this.base);
      let tr;
      if (s.startsWith('xref', p)) {
        p += 4;
        for (;;) {
          p = this.ws(p);
          if (s.startsWith('trailer', p)) { tr = this.val(p + 7)[0]; break; }
          const m = /^(\d+)\s+(\d+)/.exec(s.slice(p, p + 40));
          if (!m) throw new PdfError('bad xref');
          p += m[0].length;
          const start = +m[1], cnt = +m[2];
          for (let i = 0; i < cnt; i++) {
            p = this.ws(p);
            const e = /^(\d{1,10})\s+(\d{1,5})\s+([nf])/.exec(s.slice(p, p + 24));
            if (!e) throw new PdfError('bad xref entry');
            p += e[0].length;
            if (!this.xref.has(start + i) && e[3] === 'n') this.xref.set(start + i, { type: 1, off: +e[1] + this.base });
          }
        }
        if (tr.m.XRefStm) this.xrefStream(this.num(tr.m.XRefStm));
      } else tr = this.xrefStream(p).v;
      if (!this.trailer) this.trailer = tr;
      off = tr.m.Prev ? this.num(tr.m.Prev) : NaN;
    }
    if (!this.trailer) throw new PdfError('no trailer');
  }
  xrefStream(p) {
    const o = this.indirect(p), d = o.v.m;
    const W = this.resolve(d.W).map((x) => this.num(x)), size = this.num(d.Size);
    const idx = d.Index ? this.resolve(d.Index).map((x) => this.num(x)) : [0, size];
    const data = this.decode(o), w = W[0] + W[1] + W[2];
    const field = (q, n, def) => { if (!n) return def; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + data[q + i]; return v; };
    let q = 0;
    for (let k = 0; k < idx.length; k += 2) {
      for (let i = 0; i < idx[k + 1] && q + w <= data.length; i++, q += w) {
        const n = idx[k] + i, t = field(q, W[0], 1), a = field(q + W[0], W[1], 0), b = field(q + W[0] + W[1], W[2], 0);
        if (this.xref.has(n)) continue;
        if (t === 1) this.xref.set(n, { type: 1, off: a + this.base });
        else if (t === 2) this.xref.set(n, { type: 2, stm: a, idx: b });
      }
    }
    return o;
  }
  // Broken or missing xref: find every "n g obj" (the last one of a number wins) and the catalog.
  scan() {
    this.xref = new Map(); this.cache = new Map(); this.objStms = new Map();
    const re = /(^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g; let m;
    while ((m = re.exec(this.s))) this.xref.set(+m[2], { type: 1, off: m.index + m[1].length });
    // objects inside object streams
    [...this.xref.keys()].forEach((n) => {
      let o; try { o = this.get(n); } catch (_) { return; }
      if (o && o.v && o.v.T === 'd' && o.v.m.Type && o.v.m.Type.v === 'ObjStm') {
        try { const st = this.objStm(n); st.offs.forEach((_, k) => { if (!this.xref.has(k)) this.xref.set(k, { type: 2, stm: n }); }); } catch (_) { /* skip it */ }
      }
    });
    this.cache = new Map();
    let tr = null;
    const t = this.s.lastIndexOf('trailer');
    if (t >= 0) { try { tr = this.val(t + 7)[0]; } catch (_) { tr = null; } }
    if (!tr || !tr.m || !tr.m.Root) {
      for (const n of this.xref.keys()) {
        let o; try { o = this.get(n); } catch (_) { continue; }
        if (o && o.v && o.v.T === 'd' && o.v.m.Type && o.v.m.Type.v === 'Catalog') { tr = { T: 'd', m: Object.assign(Object.create(null), (tr && tr.m) || {}, { Root: { T: 'r', n, g: 0 } }) }; break; }
      }
    }
    if (!tr || !tr.m || !tr.m.Root) throw new PdfError('no catalog');
    this.trailer = tr;
  }

  // ------------------------------------------------------------ pages
  pages() {
    const out = [], seen = new Set();
    const root = this.resolve(this.trailer.m.Root);
    if (!root || root.T !== 'd') throw new PdfError('no catalog');
    const walk = (ref, inh, depth) => {
      if (depth > 64 || out.length > 5000) return;
      const key = ref && ref.T === 'r' ? ref.n : null;
      if (key != null) { if (seen.has(key)) return; seen.add(key); }
      const node = this.resolve(ref);
      if (!node || node.T !== 'd') return;
      const type = node.m.Type && this.resolve(node.m.Type);
      const kids = node.m.Kids && this.resolve(node.m.Kids);
      if ((type && type.v === 'Pages') || (Array.isArray(kids) && !(type && type.v === 'Page'))) {
        const next = Object.assign({}, inh);
        ['Resources', 'MediaBox', 'CropBox', 'Rotate'].forEach((k) => { if (node.m[k]) next[k] = node.m[k]; });
        (Array.isArray(kids) ? kids : []).forEach((k) => walk(k, next, depth + 1));
      } else out.push({ ref: key, dict: node, inh });
    };
    walk(root.m.Pages, {}, 0);
    return out;
  }
}
// a parser over a piece of text (an object stream's contents), without PdfDoc's file reading
PdfDoc.Sub = function Sub(text) { this.s = text; };
PdfDoc.Sub.prototype = Object.create(PdfDoc.prototype);

// ------------------------------------------------------------ writing
function ser(v, refOf) {
  if (v == null) return 'null';
  if (Array.isArray(v)) return `[${v.map((x) => ser(x, refOf)).join(' ')}]`;
  switch (v.T) {
    case 'd': return `<<${Object.keys(v.m).map((k) => `/${k} ${ser(v.m[k], refOf)}`).join(' ')}>>`;
    case 'n': return `/${v.v}`;
    case 's': return `(${v.v})`;
    case 'h': return `<${v.v}>`;
    case 'r': return `${refOf(v.n)} 0 R`;
    case 'R': return `${v.n} 0 R`; // already a number in the new file
    default: return String(v.v);
  }
}

// Count the pages of a PDF (throws a PdfError with .message 'encrypted' / 'not a PDF' / … when it cannot be read).
function pageCount(buf) { return new PdfDoc(buf).pages().length; }

// One PDF from several: every page of each, in order. opts.title for the document information.
function merge(buffers, opts) {
  opts = opts || {};
  const parts = []; let next = 1;
  const alloc = () => next++;
  const objs = new Map(); // new number → Buffer (whole "n 0 obj … endobj")
  const pagesNum = alloc(), catNum = alloc(), infoNum = alloc(), kids = [];
  buffers.forEach((buf) => {
    const d = new PdfDoc(buf);
    const map = new Map(), queue = [];
    const refOf = (n) => { if (!map.has(n)) { map.set(n, alloc()); queue.push(n); } return map.get(n); };
    const pages = d.pages();
    if (!pages.length) throw new PdfError('no pages');
    pages.forEach((pg) => { const nn = alloc(); kids.push(nn); if (pg.ref != null) map.set(pg.ref, nn); pg.num = nn; });
    pages.forEach((pg) => {
      const m = Object.create(null);
      Object.keys(pg.inh).forEach((k) => { m[k] = pg.inh[k]; });
      Object.keys(pg.dict.m).forEach((k) => { m[k] = pg.dict.m[k]; });
      ['Parent', 'Annots', 'StructParents', 'B', 'Thumb', 'PieceInfo'].forEach((k) => delete m[k]);
      m.Type = { T: 'n', v: 'Page' };
      if (!m.MediaBox) m.MediaBox = [595.28, 841.89].reduce((a, x) => a.concat({ T: 'x', v: String(x) }), [{ T: 'x', v: '0' }, { T: 'x', v: '0' }]);
      if (!m.Resources) m.Resources = { T: 'd', m: Object.create(null) };
      m.Parent = { T: 'R', n: pagesNum };
      objs.set(pg.num, Buffer.from(`${pg.num} 0 obj\n${ser({ T: 'd', m }, refOf)}\nendobj\n`, 'latin1'));
    });
    while (queue.length) {
      const old = queue.shift(), nn = map.get(old);
      let o = null; try { o = d.get(old); } catch (_) { o = null; }
      if (!o) { objs.set(nn, Buffer.from(`${nn} 0 obj\nnull\nendobj\n`, 'latin1')); continue; }
      if (o.data) {
        const m = Object.assign(Object.create(null), o.v.m);
        m.Length = { T: 'x', v: String(o.data.length) };
        objs.set(nn, Buffer.concat([Buffer.from(`${nn} 0 obj\n${ser({ T: 'd', m }, refOf)}\nstream\n`, 'latin1'), o.data, Buffer.from('\nendstream\nendobj\n', 'latin1')]));
      } else objs.set(nn, Buffer.from(`${nn} 0 obj\n${ser(o.v, refOf)}\nendobj\n`, 'latin1'));
    }
    parts.push(pages.length);
  });
  const pdfStr = (t) => `(${String(t || '').replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?')})`;
  objs.set(pagesNum, Buffer.from(`${pagesNum} 0 obj\n<</Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}]>>\nendobj\n`, 'latin1'));
  objs.set(catNum, Buffer.from(`${catNum} 0 obj\n<</Type /Catalog /Pages ${pagesNum} 0 R>>\nendobj\n`, 'latin1'));
  objs.set(infoNum, Buffer.from(`${infoNum} 0 obj\n<</Title ${pdfStr(opts.title || 'Report')} /Producer (NIKO Hospital) /Author ${pdfStr(opts.author || 'NIKO Hospital laboratory')}>>\nendobj\n`, 'latin1'));
  const chunks = [Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  let pos = chunks[0].length;
  const offs = [];
  for (let n = 1; n < next; n++) { const b = objs.get(n) || Buffer.from(`${n} 0 obj\nnull\nendobj\n`, 'latin1'); offs[n] = pos; chunks.push(b); pos += b.length; }
  let x = `xref\n0 ${next}\n0000000000 65535 f \n`;
  for (let n = 1; n < next; n++) x += `${String(offs[n]).padStart(10, '0')} 00000 n \n`;
  x += `trailer\n<</Size ${next} /Root ${catNum} 0 R /Info ${infoNum} 0 R>>\nstartxref\n${pos}\n%%EOF\n`;
  chunks.push(Buffer.from(x, 'latin1'));
  return { pdf: Buffer.concat(chunks), pages: parts };
}

module.exports = { merge, pageCount, PdfDoc, PdfError };
