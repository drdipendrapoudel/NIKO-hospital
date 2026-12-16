/* Lab portal (Phase 6) — the parts that are plain arithmetic and rules, with no store and no HTTP, so they can be
   tested on their own: patient age in days, the reference range for an age + sex, L / H / critical flags, the safe
   formula evaluator (no eval / Function), delta checks, Westgard rules for internal QC, lab numbers and tube grouping.
   Shared by the server (lib/lis-core.js) and the lab page (window.NikoLis). No inline scripts. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NikoLis = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = { D: 1, W: 7, M: 30.4375, Y: 365.25 };

  // Age in days from "34" + "Y" (the register's age) or from a date of birth (AD) when known.
  function ageDays(age, unit, dobAd, on) {
    if (dobAd && /^\d{4}-\d{2}-\d{2}$/.test(dobAd)) {
      const d = Math.floor((Date.parse(on || new Date().toISOString().slice(0, 10)) - Date.parse(dobAd)) / 864e5);
      if (d >= 0) return d;
    }
    const n = Number(String(age ?? '').replace(/[^\d.]/g, ''));
    if (!(n >= 0) || String(age ?? '').trim() === '') return null;
    return Math.floor(n * (DAY[String(unit || 'Y').toUpperCase()] || DAY.Y));
  }
  // Whole days, rounded down like ageDays, so bands written in different units meet: 30 D = 1 M, 144 M = 12 Y.
  const bandDays = (v, unit) => (v === '' || v == null ? null : Math.floor(Number(v) * (DAY[String(unit || 'Y').toUpperCase()] || DAY.Y)));

  // A range applies when the sex matches (or is "any") and the age is in [from, to) — "to" not included, so bands that
  // meet (0–7 D, 7 D–1 M) never both apply. Pregnancy ranges apply only to pregnant patients (and are then preferred).
  // Of the ranges that apply, the most specific wins: pregnancy, then own sex over "any", then the narrowest age band.
  function pickRange(param, sex, days, pregnant) {
    const s = sexCode(sex);
    if (days == null) days = 30 * 365.25; // age not known: adult ranges
    const list = (param && Array.isArray(param.ranges) ? param.ranges : []).filter((r) => {
      if (r.preg && !pregnant) return false;
      const rs = sexCode(r.sex);
      if (rs && rs !== s) return false;
      const from = bandDays(r.ageFrom, r.ageUnit), to = bandDays(r.ageTo, r.ageUnit);
      if (from != null && days < from) return false;
      if (to != null && days >= to) return false;
      return true;
    });
    if (!list.length) return null;
    const span = (r) => { const f = bandDays(r.ageFrom, r.ageUnit), t = bandDays(r.ageTo, r.ageUnit); return (t == null ? 1e7 : t) - (f == null ? 0 : f); };
    list.sort((a, b) => (b.preg ? 1 : 0) - (a.preg ? 1 : 0) || (sexCode(b.sex) ? 1 : 0) - (sexCode(a.sex) ? 1 : 0) || span(a) - span(b));
    return list[0];
  }
  function sexCode(s) { const x = String(s || '').trim().toUpperCase(); return x.startsWith('M') ? 'M' : x.startsWith('F') ? 'F' : ''; }

  function num(v) {
    if (v === null || v === undefined) return null;
    const s = String(v).trim().replace(/,/g, '');
    if (!/^[<>]?=?\s*-?\d*\.?\d+(e-?\d+)?$/i.test(s)) return null;
    const n = Number(s.replace(/^[<>]=?\s*/, ''));
    return Number.isFinite(n) ? n : null;
  }
  function fmtNum(n, dec) {
    if (n == null || !Number.isFinite(n)) return '';
    const d = Number.isInteger(Number(dec)) && dec >= 0 && dec <= 6 ? Number(dec) : (Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2);
    return n.toFixed(d);
  }
  function rangeText(r, param) {
    if (!r) return param && param.normalText ? param.normalText : '';
    if (r.text) return r.text;
    const lo = r.low === '' || r.low == null ? null : Number(r.low), hi = r.high === '' || r.high == null ? null : Number(r.high);
    if (lo != null && hi != null) return `${lo} - ${hi}`;
    if (hi != null) return `< ${hi}`;
    if (lo != null) return `> ${lo}`;
    return param && param.normalText ? param.normalText : '';
  }

  // Flag of one result: '' normal, 'L' / 'H' outside the range, 'LL' / 'HH' at or beyond the critical (panic) limits,
  // 'A' abnormal for a choice / text result that is not one of the normal answers.
  function flagOf(param, value, range) {
    if (value === '' || value == null) return '';
    const t = param && param.type;
    if (t === 'choice' || t === 'text') {
      const normal = (param.normal || []).map((x) => String(x).toLowerCase());
      if (!normal.length) return '';
      return normal.includes(String(value).trim().toLowerCase()) ? '' : 'A';
    }
    const v = num(value);
    if (v == null) return '';
    const cl = param.critLow === '' || param.critLow == null ? null : Number(param.critLow);
    const ch = param.critHigh === '' || param.critHigh == null ? null : Number(param.critHigh);
    if (cl != null && v <= cl) return 'LL';
    if (ch != null && v >= ch) return 'HH';
    if (!range) return '';
    const lo = range.low === '' || range.low == null ? null : Number(range.low), hi = range.high === '' || range.high == null ? null : Number(range.high);
    if (lo != null && v < lo) return 'L';
    if (hi != null && v > hi) return 'H';
    return '';
  }
  const isCritical = (f) => f === 'LL' || f === 'HH';

  // ------------------------------------------------------------- formulas
  // Grammar: expr := term (('+'|'-') term)* ; term := power (('*'|'/') power)* ; power := unary ('^' power)? ;
  // unary := '-' unary | atom ; atom := number | NAME | FUNC '(' expr (',' expr)* ')' | '(' expr ')'.
  // × ÷ − are read as * / -. Names are parameter codes (and AGE, FEMALE, MALE); functions only min, max, abs, ln, log10.
  const FUNCS = { min: Math.min, max: Math.max, abs: Math.abs, ln: Math.log, log10: Math.log10 };
  function tokenize(src) {
    const s = String(src || '').replace(/[×✕]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-');
    if (s.length > 400) throw new Error('Formula too long');
    const out = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      const m = /^(\d+\.?\d*|\.\d+)(e-?\d+)?/i.exec(s.slice(i));
      if (m) { out.push({ t: 'n', v: Number(m[0]) }); i += m[0].length; continue; }
      const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      if (id) { out.push({ t: 'id', v: id[0] }); i += id[0].length; continue; }
      if ('+-*/^(),'.includes(c)) { out.push({ t: c }); i++; continue; }
      throw new Error(`Not allowed in a formula: “${c}”`);
    }
    return out;
  }
  function parseFormula(src) {
    const tk = tokenize(src);
    let p = 0;
    const peek = () => tk[p] && tk[p].t, take = (t) => { if (peek() !== t) throw new Error(`Expected “${t}” in the formula`); return tk[p++]; };
    function expr() { let n = term(); while (peek() === '+' || peek() === '-') { const op = tk[p++].t; n = { op, a: n, b: term() }; } return n; }
    function term() { let n = power(); while (peek() === '*' || peek() === '/') { const op = tk[p++].t; n = { op, a: n, b: power() }; } return n; }
    function power() { const n = unary(); if (peek() === '^') { p++; return { op: '^', a: n, b: power() }; } return n; }
    function unary() { if (peek() === '-') { p++; return { op: 'neg', a: unary() }; } if (peek() === '+') { p++; return unary(); } return atom(); }
    function atom() {
      const x = tk[p];
      if (!x) throw new Error('The formula ends too early');
      if (x.t === 'n') { p++; return { num: x.v }; }
      if (x.t === 'id') {
        p++;
        if (peek() === '(') {
          const f = x.v.toLowerCase();
          if (!FUNCS[f]) throw new Error(`Unknown function “${x.v}”`);
          p++; const args = [expr()]; while (peek() === ',') { p++; args.push(expr()); } take(')');
          return { fn: f, args };
        }
        return { name: x.v.toUpperCase() };
      }
      if (x.t === '(') { p++; const n = expr(); take(')'); return n; }
      throw new Error(`Unexpected “${x.t}” in the formula`);
    }
    const tree = expr();
    if (p !== tk.length) throw new Error('Unexpected text at the end of the formula');
    return tree;
  }
  function namesIn(tree, out) {
    out = out || new Set();
    if (!tree) return out;
    if (tree.name) out.add(tree.name);
    if (tree.a) namesIn(tree.a, out);
    if (tree.b) namesIn(tree.b, out);
    (tree.args || []).forEach((x) => namesIn(x, out));
    return out;
  }
  function evalTree(n, vars) {
    if ('num' in n) return n.num;
    if (n.name) { const v = vars[n.name]; if (v == null || !Number.isFinite(Number(v))) throw new Error(`missing ${n.name}`); return Number(v); }
    if (n.fn) return FUNCS[n.fn](...n.args.map((x) => evalTree(x, vars)));
    const a = evalTree(n.a, vars);
    if (n.op === 'neg') return -a;
    const b = evalTree(n.b, vars);
    switch (n.op) { case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case '^': return Math.pow(a, b); default: throw new Error('bad op'); }
  }
  // Returns { value } (a finite number), { missing: true } when an input is not entered yet, or { error } for a bad formula.
  function evalFormula(src, vars) {
    let tree;
    try { tree = parseFormula(src); } catch (e) { return { error: e.message }; }
    try {
      const v = evalTree(tree, vars || {});
      return Number.isFinite(v) ? { value: v } : { missing: true };
    } catch (e) { return /^missing /.test(e.message) ? { missing: true } : { error: e.message }; }
  }
  function checkFormula(src, known) {
    try { const names = namesIn(parseFormula(src)); const bad = [...names].filter((n) => !known.has(n)); return bad.length ? `Unknown code in the formula: ${bad.join(', ')}` : ''; }
    catch (e) { return e.message; }
  }

  // ---------------------------------------------------------------- delta
  // The previous verified value of the same parameter within the window: % change and whether it is past the threshold.
  function delta(cur, prev, pct, days, curAt) {
    const c = num(cur), p = prev ? num(prev.value) : null;
    if (c == null || p == null || !(Number(pct) > 0)) return null;
    if (Number(days) > 0 && curAt && prev.at && Date.parse(curAt) - Date.parse(prev.at) > Number(days) * 864e5) return null;
    const change = p === 0 ? (c === 0 ? 0 : 100) : ((c - p) / Math.abs(p)) * 100;
    return { prev: prev.value, prevAt: prev.at, change: Math.round(change * 10) / 10, fail: Math.abs(change) > Number(pct) };
  }

  // --------------------------------------------------------- Westgard rules
  // values: QC results in time order, newest last. Rules on the newest point (and the points before it on the same
  // material + level): 1-2s warning; 1-3s, 2-2s, R-4s, 4-1s, 10-x reject.
  function westgard(values, mean, sd) {
    mean = Number(mean); sd = Number(sd);
    const out = { warn: [], reject: [], z: null };
    if (!(sd > 0) || !values.length) return out;
    const z = values.map((v) => (Number(v) - mean) / sd);
    const n = z.length, last = z[n - 1];
    out.z = Math.round(last * 100) / 100;
    if (Math.abs(last) > 3) out.reject.push('1-3s');
    if (n >= 2 && ((z[n - 2] > 2 && last > 2) || (z[n - 2] < -2 && last < -2))) out.reject.push('2-2s');
    if (n >= 2 && Math.abs(last - z[n - 2]) > 4 && Math.sign(last) !== Math.sign(z[n - 2]) && (Math.abs(last) > 2 || Math.abs(z[n - 2]) > 2)) out.reject.push('R-4s');
    if (n >= 4 && (z.slice(-4).every((x) => x > 1) || z.slice(-4).every((x) => x < -1))) out.reject.push('4-1s');
    if (n >= 10 && (z.slice(-10).every((x) => x > 0) || z.slice(-10).every((x) => x < 0))) out.reject.push('10-x');
    if (Math.abs(last) > 2 && !out.reject.length) out.warn.push('1-2s');
    return out;
  }

  // ------------------------------------------------------------ numbering
  // Lab numbers per Nepali fiscal year: L-8384-000001. Sample IDs per tube: <labno>-A, -B, … (then -AA after -Z).
  function labNumber(fyCode, n) { return `L-${fyCode}-${String(n).padStart(6, '0')}`; }
  function tubeLetter(i) { let s = '', x = i; do { s = String.fromCharCode(65 + (x % 26)) + s; x = Math.floor(x / 26) - 1; } while (x >= 0); return s; }
  // Tests that share a specimen + container go in one tube (one barcode label each tube). Returns [{ key, specimen, container, items }].
  function groupTubes(items) {
    const groups = [], by = {};
    items.forEach((it) => {
      const key = `${String(it.specimen || 'Blood').toLowerCase()}|${String(it.container || '').toLowerCase()}`;
      if (!by[key]) { by[key] = { key, specimen: it.specimen || 'Blood', container: it.container || '', items: [] }; groups.push(by[key]); }
      by[key].items.push(it);
    });
    return groups;
  }

  // -------------------------------------------------------- status machine
  const ITEM_FLOW = ['ordered', 'collected', 'received', 'running', 'resulted', 'verified', 'sent'];
  const ITEM_OTHER = ['rejected', 'cancelled', 'outsourced'];
  const SAMPLE_FLOW = ['ordered', 'collected', 'received'];
  const REJECT_REASONS = ['Haemolysed', 'Clotted', 'Insufficient quantity', 'Wrong tube / container', 'Unlabelled / mislabelled', 'Leaked / broken', 'Other'];
  const sampleNext = { ordered: ['collected', 'cancelled'], collected: ['received', 'rejected', 'cancelled'], received: ['rejected'], rejected: [], cancelled: [] };
  function canMoveSample(from, to) { return (sampleNext[from] || []).includes(to); }

  // Minutes from collection to verification and whether that is past the test's TAT (hours).
  function tat(collectedAt, verifiedAt, tatHours, nowIso) {
    if (!collectedAt) return null;
    const end = verifiedAt || nowIso || new Date().toISOString();
    const mins = Math.max(0, Math.round((Date.parse(end) - Date.parse(collectedAt)) / 60e3));
    const limit = Number(tatHours) > 0 ? Number(tatHours) * 60 : null;
    return { mins, limit, over: limit != null && mins > limit, done: !!verifiedAt };
  }

  return {
    ageDays, pickRange, sexCode, num, fmtNum, rangeText, flagOf, isCritical,
    parseFormula, evalFormula, checkFormula, namesIn, tokenize,
    delta, westgard, labNumber, tubeLetter, groupTubes, tat,
    ITEM_FLOW, ITEM_OTHER, SAMPLE_FLOW, REJECT_REASONS, canMoveSample, DAY,
  };
}));
