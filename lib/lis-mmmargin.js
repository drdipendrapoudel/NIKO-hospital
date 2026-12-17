// Lab portal — reads the page margins out of a MediMaster print design (store lisMMMasters → ref.printDesign[], its
// design_Data is the HTML / CSS MediMaster printed with). Best effort: the pad design gets them as a suggestion
// (Print designs → "Use MediMaster's margins"); the lab admin checks them on the calibration page and saves.
// What it looks for, all summed per side because the browser adds them up when it prints:
//   @page { margin … }                         the paper margins (also `size:` is reported)
//   html / body { margin … padding … }          CSS rules and <body style="…">
//   a spacer for the pre-printed header / footer: a CSS rule or an element whose class / id says header / top /
//   footer / bottom and that has a height (".header-space { height: 45mm }", <tr class="footer-gap" height="110">),
//   or an empty element with a height (or a margin-top / padding-top) before the first text / after the last text.
//   design_Extra: JSON keys such as marginTop / headerHeight (a number without a unit is taken as mm), only for the
//   sides the HTML says nothing about.
// Lengths in mm, cm, in, pt, pc, Q or px (96 px to the inch, as browsers print); a number without a unit in an HTML
// height="…" attribute is px. Results are rounded to 0.5 mm.

const UNIT = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, q: 0.25, px: 25.4 / 96 };
const SIDES = ['top', 'right', 'bottom', 'left'];
const r05 = (v) => Math.round(v * 2) / 2;

// "45mm" → 45, "1.5in" → 38.1, "120px" → 31.75, "0" → 0; bare numbers use defUnit (px unless said)
function toMm(s, defUnit) {
  const m = /^\s*(-?\d*\.?\d+)\s*(mm|cm|in|pt|pc|q|px)?\s*(!important)?\s*$/i.exec(String(s == null ? '' : s));
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (!m[2]) return n === 0 ? 0 : n * (UNIT[defUnit || 'px']);
  return n * UNIT[m[2].toLowerCase()];
}
// "a:b; c:d" → { a: 'b', c: 'd' } (lower-case names, last one wins)
function decls(s) {
  const out = {};
  String(s || '').split(';').forEach((d) => {
    const k = d.indexOf(':'); if (k < 0) return;
    const name = d.slice(0, k).trim().toLowerCase(), val = d.slice(k + 1).trim();
    if (name) out[name] = val;
  });
  return out;
}
// margin / padding of a declaration block per side, in mm (only the sides that are set)
function boxOf(d, prop) {
  const out = {};
  if (d[prop] !== undefined) {
    const v = d[prop].replace(/!important/i, '').trim().split(/\s+/).map((x) => toMm(x));
    if (v.length && v.every((x) => x !== null)) {
      const [t, r = t, b = t, l = r] = v;
      Object.assign(out, { top: t, right: r, bottom: b, left: l });
    }
  }
  SIDES.forEach((s) => { const x = d[`${prop}-${s}`] !== undefined ? toMm(d[`${prop}-${s}`]) : null; if (x !== null) out[s] = x; });
  return out;
}
const heightOf = (d) => { const h = d.height !== undefined ? toMm(d.height) : null; const mh = d['min-height'] !== undefined ? toMm(d['min-height']) : null; return Math.max(h || 0, mh || 0) || null; };
const fmt = (mm) => `${r05(mm)} mm`;
const attr = (tag, name) => { const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };
const TOPW = /head|top|letter/i, BOTW = /foot|bottom/i;

function parse(html, extra) {
  const found = [], src = String(html || '').replace(/<!--[\s\S]*?-->/g, ' ');
  const sum = { top: 0, right: 0, bottom: 0, left: 0 }, seen = { top: false, right: false, bottom: false, left: false };
  const add = (box, what) => {
    const parts = SIDES.filter((s) => box[s] !== undefined && box[s] !== null);
    if (!parts.length) return;
    parts.forEach((s) => { sum[s] += box[s]; seen[s] = true; });
    found.push(`${what}: ${parts.map((s) => `${s} ${fmt(box[s])}`).join(', ')}`);
  };
  // all CSS: <style> blocks (comments out), @media wrappers opened up
  let css = '';
  src.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_, c) => { css += `\n${c}`; return ''; });
  css = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  // @page
  css = css.replace(/@page\s*(:[\w-]+\s*)?\{((?:[^{}]|\{[^{}]*\})*)\}/gi, (_, pseudo, body) => {
    const d = decls(body.replace(/@[\w-]+\s*\{[^{}]*\}/g, ' '));
    if (pseudo && !/first/i.test(pseudo)) return ' ';
    if (!pseudo) {
      add(boxOf(d, 'margin'), '@page margin');
      if (d.size) found.push(`@page size: ${d.size}`);
    }
    return ' ';
  });
  css = css.replace(/@media[^{]*\{/gi, ' ');
  // rules: html / body margin and padding, and header / footer spacers
  const spacers = { top: [], bottom: [] };
  const rule = /([^{}@;]+)\{([^{}]*)\}/g;
  let m;
  while ((m = rule.exec(css))) {
    const sel = m[1].trim(), d = decls(m[2]);
    if (/(^|,)\s*(html|body)\s*(,|$)/i.test(sel)) {
      add(boxOf(d, 'margin'), `${sel} margin`);
      add(boxOf(d, 'padding'), `${sel} padding`);
      continue;
    }
    const h = heightOf(d);
    if (!h) continue;
    const t = TOPW.test(sel) && !BOTW.test(sel), b = BOTW.test(sel) && !TOPW.test(sel);
    if (t) spacers.top.push({ mm: h, what: `CSS ${sel} height` });
    else if (b) spacers.bottom.push({ mm: h, what: `CSS ${sel} height` });
  }
  // <body style="…">
  const bodyTag = /<body\b[^>]*>/i.exec(src);
  if (bodyTag) {
    const d = decls(attr(bodyTag[0], 'style') || '');
    add(boxOf(d, 'margin'), '<body> margin'); add(boxOf(d, 'padding'), '<body> padding');
    const tm = attr(bodyTag[0], 'topmargin'), lm = attr(bodyTag[0], 'leftmargin');
    if (tm !== null && toMm(tm) !== null) add({ top: toMm(tm) }, '<body topmargin>');
    if (lm !== null && toMm(lm) !== null) add({ left: toMm(lm) }, '<body leftmargin>');
  }
  // elements: spacers named header / footer, or empty ones before the first / after the last text
  const body = bodyTag ? src.slice(bodyTag.index + bodyTag[0].length) : src.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<head[\s\S]*?<\/head>/gi, ' ');
  const noScript = body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, (x) => ' '.repeat(x.length));
  const textAt = [];
  noScript.replace(/>([^<]*)/g, (all, txt, k) => { if (txt.replace(/&nbsp;|&#160;/gi, ' ').trim()) textAt.push(k + 1); return all; });
  const firstText = textAt.length ? textAt[0] : Infinity, lastText = textAt.length ? textAt[textAt.length - 1] : -Infinity;
  const tagRe = /<(div|tr|td|th|table|tbody|thead|tfoot|p|span|section|header|footer|img|br)\b[^>]*>/gi;
  while ((m = tagRe.exec(noScript))) {
    const tag = m[0], name = m[1].toLowerCase(), d = decls(attr(tag, 'style') || '');
    const hAttr = attr(tag, 'height');
    const h = heightOf(d) || (hAttr !== null && !/%/.test(hAttr) ? toMm(hAttr, 'px') : null);
    const label = `${attr(tag, 'class') || ''} ${attr(tag, 'id') || ''}`.trim();
    const desc = `<${name}${label ? ` ${label}` : ''}>`;
    if (h) {
      const t = TOPW.test(label) && !BOTW.test(label), b = BOTW.test(label) && !TOPW.test(label);
      if (t) { spacers.top.push({ mm: h, what: `${desc} height` }); continue; }
      if (b) { spacers.bottom.push({ mm: h, what: `${desc} height` }); continue; }
      if (name === 'img') continue;
      const after = noScript.slice(m.index + tag.length, m.index + tag.length + 300);
      const empty = /^(\s|&nbsp;|&#160;|<br\s*\/?>)*<\/\w+>/i.test(after) || (name === 'tr' && /^\s*<t[dh]\b[^>]*>(\s|&nbsp;|&#160;|<br\s*\/?>)*<\/t[dh]>/i.test(after));
      if (!empty) { /* a box with content: not a spacer */ }
      else if (m.index < firstText) spacers.top.push({ mm: h, what: `empty ${desc} height before the report` });
      else if (m.index > lastText) spacers.bottom.push({ mm: h, what: `empty ${desc} height after the report` });
    }
    if (m.index < firstText && name !== 'img') {
      const mt = boxOf(d, 'margin').top, pt = boxOf(d, 'padding').top, v = (mt || 0) + (pt || 0);
      if (v > 0) spacers.top.push({ mm: v, what: `${desc} margin / padding at the top` });
    }
  }
  // design_Extra (JSON, if it is): marginTop, headerHeight, …
  let ex = extra;
  if (typeof ex === 'string') { try { ex = JSON.parse(ex); } catch (_) { ex = null; } }
  if (ex && typeof ex === 'object' && !Array.isArray(ex)) {
    const box = {};
    Object.keys(ex).slice(0, 100).forEach((k) => {
      const key = k.toLowerCase().replace(/[^a-z]/g, ''), v = ex[k];
      if (!(typeof v === 'number' || typeof v === 'string')) return;
      const mm = toMm(v, 'mm'); if (mm === null || mm < 0) return;
      let s = null;
      if (/^(margintop|topmargin|top|headerheight|headerspace|headergap|topspace|topgap)$/.test(key)) s = 'top';
      else if (/^(marginbottom|bottommargin|bottom|footerheight|footerspace|footergap|bottomspace|bottomgap)$/.test(key)) s = 'bottom';
      else if (/^(marginleft|leftmargin|left)$/.test(key)) s = 'left';
      else if (/^(marginright|rightmargin|right)$/.test(key)) s = 'right';
      if (s && box[s] === undefined) box[s] = mm;
    });
    // only for the sides the HTML said nothing about (MediMaster may write the same margin in both places)
    SIDES.forEach((s) => { if (seen[s] || (s === 'top' && spacers.top.length) || (s === 'bottom' && spacers.bottom.length)) delete box[s]; });
    add(box, 'design_Extra');
  }
  ['top', 'bottom'].forEach((s) => {
    const l = spacers[s]; if (!l.length) return;
    const best = l.reduce((a, b) => (b.mm > a.mm ? b : a));
    sum[s] += best.mm; seen[s] = true;
    found.push(`${best.what}: ${fmt(best.mm)} (${s === 'top' ? 'header' : 'footer'} gap)`);
  });
  const suggested = {};
  SIDES.forEach((s) => { suggested[s] = seen[s] ? r05(Math.max(0, sum[s])) : null; });
  return { suggested, found };
}

module.exports = { parse, toMm };
