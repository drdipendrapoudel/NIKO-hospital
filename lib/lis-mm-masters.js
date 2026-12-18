// Lab portal — MediMaster's test setup carried over into our own test list (feature "labMasterImport").
// Two steps, and MediMaster stays read only (nothing here calls it):
//   1. A script in the lab's signed-in MediMaster tab reads its test setup (GetTestReferanceData and GetEditDetails of
//      each test) and posts the raw answers here. They are only staged, in lisMMMasters.json.
//   2. The lab admin previews every staged test against our tests (new / matches one of ours / already carried over /
//      inactive in MediMaster / has a problem) and applies the chosen rows through readTest / readParam of lib/lis.js.
//   POST /api/l/mm/masters                 stage { ref?, tests?: [≤ 40 raw GetEditDetails], reset? } — sync key (X-Sync-Key)
//                                          from https://app.medimastererp.com (CORS) or a signed-in lab admin
//   GET  /api/l/mm/masters/preview         lab admin: counts and a filtered, paged list (q, status, group, page)
//   GET  /api/l/mm/masters/test/:id        lab admin: one staged test — MediMaster's parameters next to ours
//   POST /api/l/mm/masters/apply           lab admin: { ids: [MediMaster ids] } or { all: 'new' | 'match' }
// Owner's rules: our own prices win — MediMaster's rate is kept as reference only (t.mm.rate) and new tests get no price
// (the admin sets it); every parameter written from MediMaster is marked reviewNeeded for the pathologist; each test
// carried over keeps t.mm = { id, hash, at, rate }, so a second run with the same data changes nothing.
// Store lisMMMasters.json { ref, tests: { [Id]: raw }, findings: [], at, by } (MediMaster has no finding templates yet).
const crypto = require('crypto');
const store = require('./store');

const MAPV = 1; // bump when the mapping below changes, so "already carried over" rows are offered again
const MARK = '— From MediMaster';
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const sv = (v) => (v == null ? '' : String(v).trim());
const off = (v) => v === false || v === 0 || /^(false|0|no)$/i.test(String(v == null ? '' : v));
const numOf = (s) => { const x = String(s ?? '').trim().replace(/,/g, ''); return /^-?\d+(\.\d+)?$/.test(x) ? Number(x) : null; };
const decOf = (n) => { const m = /\.(\d+)$/.exec(String(n)); return m ? m[1].length : 0; };
const htmlText = (s) => String(s || '').replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
// MediMaster's rich text as plain text with its paragraphs kept: blocks (<p>, <div>, headings, table rows) and blank
// lines become paragraphs, <br> a line break, list items "• " lines (one list, one paragraph). Text without tags keeps
// its own line breaks.
// (htmlText above, used for the notes block, stays as it was: one line per block.)
const ENT = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', bull: '•', middot: '·', ndash: '–', mdash: '—', deg: '°', micro: 'µ', plusmn: '±', times: '×', le: '≤', ge: '≥', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
function htmlParas(s) {
  let x = String(s || '').replace(/\r\n?/g, '\n');
  if (/<\s*\/?\s*[a-z][^>]*>/i.test(x)) {
    x = x.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ').replace(/\s*\n\s*/g, ' ')
      .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\s*li\b[^>]*>/gi, '\n• ')
      .replace(/<\/?\s*(p|div|h\d|tr|table|ul|ol|blockquote|section)\b[^>]*>/gi, '\n\n').replace(/<\/\s*t[dh]\s*>/gi, ' \t ')
      .replace(/<[^>]*>/g, '');
  }
  x = x.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ' '; }
    const v = ENT[e.toLowerCase()]; return v === undefined ? m : v;
  });
  return x.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// The report interpretation of a MediMaster test, as MediMaster prints it under the test: its remarks, comments, the
// test's paragraph text (Test_Paragraph) and every sub-test's paragraph text (Paragraph: the typhoid table "Detectable
// IgM response … Comment - …", in parameter order), one after the other; the same text twice is kept once. (The
// paragraphs were only in the notes before; lib/lis.js caps the result at INTERP_MAX, 6000 characters.)
function interpOfRaw(raw) {
  if (!raw || typeof raw !== 'object') return '';
  const subs = (Array.isArray(raw.dynamicTestDetl) ? raw.dynamicTestDetl : []).filter((x) => x && typeof x === 'object' && !Array.isArray(x) && !off(x.Active))
    .sort((a, b) => (numOf(a.Test_Index) ?? 1e9) - (numOf(b.Test_Index) ?? 1e9) || (numOf(a.Id) || 0) - (numOf(b.Id) || 0));
  const out = [];
  [raw.Test_Remarks, raw.Test_Comments, raw.Test_Paragraph, ...subs.map((x) => x.Paragraph)].forEach((v) => {
    const x = htmlParas(v);
    if (x && !out.includes(x)) out.push(x);
  });
  return out.join('\n\n');
}
const titled = (s) => (/[a-z]/.test(s) ? s : s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()));

// MediMaster's answers, kept as plain JSON: no prototype keys, bounded depth / lists / strings (print designs ~200 KB).
function plain(v, depth, key) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v === 'string') return v.replace(/\u0000/g, '').slice(0, key === 'design_Data' ? 200000 : 20000);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v;
  if (typeof v !== 'object' || depth > 6) return null;
  if (Array.isArray(v)) return v.slice(0, 1500).map((x) => plain(x, depth + 1, '')).map((x) => (x === undefined ? null : x));
  const o = {};
  Object.keys(v).slice(0, 200).forEach((k) => {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype' || !/^[\w$. -]{1,80}$/.test(k)) return;
    const x = plain(v[k], depth + 1, k);
    if (x !== undefined) o[k] = x;
  });
  return o;
}

function mount(app, L, mm) {
  const { S, M, G, audit, whoOf, now, rid, clean, text, isObj, normT } = L;
  const D = store.read('lisMMMasters', { ref: null, tests: {}, findings: [], at: '', by: '' });
  if (!isObj(D.tests)) D.tests = {};
  if (!Array.isArray(D.findings)) D.findings = [];
  const save = () => store.write('lisMMMasters', D);

  // ------------------------------------------------------------- step 1: stage
  app.post('/api/l/mm/masters', (req, res) => {
    mm.cors(req, res); res.set('Cache-Control', 'no-store');
    const go = (who) => {
      const b = req.body || {};
      const tests = b.tests === undefined ? [] : Array.isArray(b.tests) ? b.tests : null;
      if (!tests || tests.length > 40) return res.status(400).json({ error: 'Send at most 40 tests at a time' });
      if (b.ref !== undefined && b.ref !== null && !isObj(b.ref)) return res.status(400).json({ error: 'ref must be the object MediMaster returns' });
      if (!b.ref && !tests.length && !b.reset) return res.status(400).json({ error: 'Nothing to stage' });
      if (b.reset) D.tests = {};
      if (b.ref) D.ref = plain(b.ref, 0, '');
      let added = 0, replaced = 0, bad = 0;
      tests.forEach((x) => {
        const id = isObj(x) ? sv(x.Id ?? x.id) : '';
        if (!/^\d{1,12}$/.test(id)) { bad += 1; return; }
        if (D.tests[id]) replaced += 1; else added += 1;
        D.tests[id] = plain(x, 0, '');
      });
      D.at = now(); D.by = who; save();
      const total = Object.keys(D.tests).length;
      audit(who, 'mm-masters-stage', '', `${b.reset ? 'reset; ' : ''}${b.ref ? 'ref; ' : ''}+${added} ~${replaced} !${bad} = ${total}`);
      res.json({ ok: true, added, replaced, bad, total, ref: !!D.ref, at: D.at });
    };
    if (mm.keyOk(req)) return go('medimaster-sync');
    if (req.get('X-Sync-Key')) return res.status(403).json({ error: 'The sync key is wrong or was replaced. Make a new one in Lab portal → Old reports.' });
    return G.admin(req, res, () => go(whoOf(req.acct)));
  });

  // ---------------------------------------------------- MediMaster → our shape
  function refIndex() {
    const ref = isObj(D.ref) ? D.ref : {};
    const map = (list, name) => new Map((Array.isArray(list) ? list : []).filter(isObj).map((x) => [sv(x.id), sv(x[name])]));
    return { units: map(ref.unit, 'unit_Name'), depts: map(ref.department, 'department_Name'), groups: map(ref.testGroup, 'testGroup_Name') };
  }
  // For the copied reports' print (lis-mm.js): MediMaster's test group name of an id (ref.testGroup — HAEMATOLOGY,
  // BIOCHEMISTRY …) and the staged tests (raw GetEditDetails by MediMaster id: Test_Name, Test_Group, interpretation).
  L.mmGroupName = (id) => { const k = sv(id); return k ? refIndex().groups.get(k) || '' : ''; };
  L.mmStagedTests = () => D.tests;
  L.mmInterpOfRaw = interpOfRaw;
  function unitName(v, R, flags) {
    const s = sv(v);
    if (!s || s === '0') return '';
    if (/^\d+$/.test(s)) { if (R.units.has(s)) return R.units.get(s); flags.add('unknown unit'); return ''; }
    return s;
  }
  // A range: both numeric → low / high; "10 - 20" typed in one box → low / high; anything else → text.
  function rangeOf(from, to) {
    let f = sv(from), t = sv(to);
    if (f && !t) { const m = /^(-?\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(-?\d+(?:\.\d+)?)$/i.exec(f); if (m) { f = m[1]; t = m[2]; } }
    if (!f && !t) return null;
    const a = numOf(f), b = numOf(t);
    if ((!f || a != null) && (!t || b != null)) {
      if (!a && !b) return null; // 0 - 0: no range
      return { num: true, low: a == null ? '' : a, high: b == null ? '' : b };
    }
    return { num: false, text: [f, t].filter(Boolean).join(' - ') };
  }
  const opts = (v) => (Array.isArray(v) ? v : String(v || '').split(/[|\n;,]/)).map((x) => sv(isObj(x) ? x.Name || x.name || x.value : x)).filter(Boolean).slice(0, 30);
  const SECTION = /:\s*$|\b(examination|exam|findings|parameters|section)\b/i;
  function pcode(raw, name, used) {
    let c = String(raw || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12);
    if (!/^[A-Z]/.test(c)) {
      const w = String(name || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
      c = (w.length === 1 ? w[0] : w.map((x) => x.slice(0, 4)).join('')).slice(0, 12);
      if (!/^[A-Z]/.test(c)) c = `P${c}`.slice(0, 12);
    }
    let k = c, i = 2;
    while (used.has(k)) { const sfx = String(i); i += 1; k = c.slice(0, 12 - sfx.length) + sfx; }
    used.add(k); return k;
  }
  // [from, to) bands are not used: MediMaster's advance range gives only "up to <age>" without the unit. One row → male
  // and female ranges for every age; more rows → written out in the test notes for the pathologist.
  function advance(rows, name, p, notes, flags) {
    rows = rows.filter((r) => isObj(r) && !off(r.Active));
    if (!rows.length) return;
    const ln = (r) => `up to ${sv(r.Age)}: male ${[sv(r.RangeFrom_Male), sv(r.RangeTo_Male)].filter(Boolean).join(' - ') || '—'}, female ${[sv(r.RangeFrom_Female), sv(r.RangeTo_Female)].filter(Boolean).join(' - ') || '—'}`;
    const m = rangeOf(rows[0].RangeFrom_Male, rows[0].RangeTo_Male), f = rangeOf(rows[0].RangeFrom_Female, rows[0].RangeTo_Female);
    if (rows.length === 1 && p && (m || f) && (!m || m.num) && (!f || f.num)) {
      if (m) p.ranges.push({ sex: 'M', low: m.low, high: m.high });
      if (f) p.ranges.push({ sex: 'F', low: f.low, high: f.high });
      if (p.type === 'text') p.type = 'num';
      notes.push(`Male / female range of ${name} ${ln(rows[0])} (age unit not given in MediMaster).`);
      return;
    }
    flags.add('age ranges');
    notes.push(`Age ranges of ${name} (age unit not given in MediMaster; set them by hand): ${rows.sort((a, b) => (numOf(a.Age) || 0) - (numOf(b.Age) || 0)).map(ln).join('; ')}.`);
  }
  function param(src, R, used, group, flags, notes, rows) {
    const name = clean(src.name, 80), unit = unitName(src.unit, R, flags), range = rangeOf(src.from, src.to), choices = opts(src.options);
    const formula = sv(src.formula), para = htmlText(src.paragraph);
    if (!unit && !range && !formula && !choices.length && !para && SECTION.test(name)) return { heading: name.replace(/:\s*$/, '') };
    const p = { code: pcode(src.code, name, used), name, unit, type: choices.length ? 'choice' : (range && range.num) || unit ? 'num' : 'text', choices, normal: [], ranges: [], normalText: '', group: clean(group, 30), hidden: !!src.hidden, reviewNeeded: true };
    if (range && range.num) {
      p.ranges.push({ low: range.low, high: range.high });
      const big = Math.max(Math.abs(Number(range.low) || 0), Math.abs(Number(range.high) || 0));
      p.dec = Math.min(4, Math.max(big >= 100 ? 0 : 1, decOf(range.low), decOf(range.high)));
    } else if (range) p.normalText = text(range.text, 160);
    if (formula) { flags.add('formula'); notes.push(`Formula of ${name} in MediMaster (not worked out here; enter the result or set a NIKO formula): ${formula}`); }
    if (para) notes.push(`Text of ${name}: ${para}`);
    advance(rows || [], name, p, notes, flags);
    return { p };
  }
  function mapRaw(raw, R) {
    const id = sv(raw.Id ?? raw.id), flags = new Set(), notes = [], units = [];
    const group = R.groups.get(sv(raw.Test_Group)) || (/^\d+$/.test(sv(raw.Test_Group)) ? '' : sv(raw.Test_Group));
    const mmDept = R.depts.get(sv(raw.Test_Deprt)) || (/^\d+$/.test(sv(raw.Test_Deprt)) ? '' : sv(raw.Test_Deprt));
    const name = clean(raw.Test_Name || raw.Test_AltName, 120), alt = clean(raw.Test_AltName, 20);
    let code = clean(raw.Test_Code, 16).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) code = `MM${id}`.slice(0, 16);
    const advAll = [].concat(Array.isArray(raw.advanceRange) ? raw.advanceRange : []);
    const subs = (Array.isArray(raw.dynamicTestDetl) ? raw.dynamicTestDetl : []).filter(isObj)
      .sort((a, b) => (numOf(a.Test_Index) ?? 1e9) - (numOf(b.Test_Index) ?? 1e9) || (numOf(a.Id) || 0) - (numOf(b.Id) || 0));
    subs.forEach((s) => (Array.isArray(s.advanceRange) ? s.advanceRange : []).forEach((r) => { if (!advAll.some((x) => isObj(x) && sv(x.Id) && sv(x.Id) === sv(r && r.Id))) advAll.push(r); }));
    const used = new Set(), params = [];
    let heading = '', headings = 0;
    const subIds = new Set(subs.map((s) => sv(s.Id)));
    subs.forEach((s) => {
      const r = param({ code: s.Test_Code, name: s.Name, unit: s.Unit, from: s.RangeFrom, to: s.RangeTo, options: s.ResultOptions, formula: s.Formulla, paragraph: s.Paragraph, hidden: off(s.Active) }, R, used, heading, flags, notes, advAll.filter((a) => isObj(a) && sv(a.Details_Id) === sv(s.Id)));
      if (r.heading) { heading = r.heading; headings += 1; } else if (r.p.name) params.push(r.p);
    });
    const loose = advAll.filter((a) => isObj(a) && !subIds.has(sv(a.Details_Id)));
    if (!params.length) {
      const r = param({ code, name: name || code, unit: raw.Test_Unit, from: raw.Test_RangeFrom, to: raw.Test_RangeTo, options: raw.Test_ResultOptions, formula: raw.Test_Formula, paragraph: raw.Test_Paragraph }, R, used, '', flags, notes, loose);
      params.push(r.p || { code: pcode(code, name, used), name: name || code, unit: '', type: 'text', choices: [], normal: [], ranges: [], normalText: '', group: '', reviewNeeded: true });
    } else {
      if (loose.length) advance(loose, name, null, notes, flags);
      if (sv(raw.Test_Formula)) { flags.add('formula'); notes.push(`Test formula in MediMaster: ${sv(raw.Test_Formula)}`); }
      if (htmlText(raw.Test_Paragraph)) notes.push(`Text: ${htmlText(raw.Test_Paragraph)}`);
    }
    if (sv(raw.Test_CalcScript)) { flags.add('formula'); notes.push(`Calculation script in MediMaster: ${sv(raw.Test_CalcScript).slice(0, 300)}`); }
    if (params.length > 60) flags.add('more than 60 parameters');
    params.forEach((p) => { if (p.unit && !units.includes(p.unit)) units.push(p.unit); });
    const head = [htmlText(raw.Test_Remarks) && `Remarks: ${htmlText(raw.Test_Remarks)}`, htmlText(raw.Test_Comments) && `Comments: ${htmlText(raw.Test_Comments)}`, sv(raw.ServiceVendor) && `Sent out to: ${sv(raw.ServiceVendor)}`, sv(raw.Test_CollDays) && `Collection days: ${sv(raw.Test_CollDays)}`, sv(raw.Test_Time) && `Reporting time in MediMaster: ${sv(raw.Test_Time)}`].filter(Boolean);
    const block = head.length || notes.length ? [`${MARK} (test #${id}) —`, ...head, ...notes].join('\n').slice(0, 1300) : '';
    const tat = numOf(raw.ReportingTime);
    const method = clean(raw.Test_Methods, 60) || clean((subs.find((s) => sv(s.Method)) || {}).Method, 60);
    const b = { code, name, group: clean(group, 60), specimen: clean(raw.Specimen, 60), method, notes: block, layout: 'table', params, order: 3000 + (numOf(raw.TestRank) || 0) };
    if (alt && normT(alt) !== normT(name)) b.short = alt;
    if (tat > 0 && tat < 2000) b.tat = tat;
    const hash = sha(JSON.stringify([MAPV, raw, group, mmDept, units]));
    return { id, raw, b, flags, group, mmDept, units, headings, block, hash, interp: L.interpText ? L.interpText(interpOfRaw(raw)) : interpOfRaw(raw), active: !off(raw.IsActive), rate: raw.Test_Rate == null ? '' : sv(raw.Test_Rate) };
  }

  // Our department for a MediMaster test: the test group or MediMaster's department when it names one of ours
  // (Haematology, Biochemistry …), otherwise MediMaster's department (added to our list when applied).
  const depKey = (s) => normT(s).replace(/hema/g, 'haema');
  function deptFor(m) {
    const list = M.departments || [];
    for (const n of [m.group, m.mmDept]) {
      if (!n) continue;
      const k = depKey(n), w = k.split(' ')[0];
      const hit = list.find((d) => depKey(d) === k) || (w.length >= 5 ? list.find((d) => String(d).split('/').some((part) => { const a = depKey(part).split(' ')[0]; return a.length >= 5 && (a.startsWith(w.slice(0, 6)) || w.startsWith(a.slice(0, 6))); })) : null);
      if (hit) return hit;
    }
    return m.mmDept ? clean(titled(m.mmDept), 60) : 'Other';
  }
  // The interpretation is MediMaster's to set while the lab has not written its own: empty and never filled from
  // MediMaster, or still exactly the text MediMaster put there (t.interpFromMM = its hash). The lab's own words stay.
  const interpMine = (t) => (t.interpFromMM ? sha(String(t.interp || '')) !== t.interpFromMM : !!String(t.interp || '').trim());
  const stampInterp = (t) => { if (t.interp) t.interpFromMM = sha(t.interp); else delete t.interpFromMM; };
  const stripMark = (notes) => { const s = String(notes || ''), i = s.indexOf(MARK); return (i >= 0 ? s.slice(0, i) : s).trim(); };
  function newBody(m, codes) {
    const b = Object.assign({}, m.b, { dept: deptFor(m), active: m.active, interp: m.interp });
    const taken = (c) => codes.has(c) || S.tests.some((t) => t.code === c) || S.panels.some((p) => p.code === c);
    if (taken(b.code)) { b.code = `MM${m.id}`.slice(0, 16); let i = 2; while (taken(b.code)) { b.code = `MM${m.id}-${i}`.slice(0, 16); i += 1; } }
    return b;
  }
  // Update one of ours: keep our id, code, price, active state and layout; keep our parameter codes (formulas use them),
  // ids, decimals, critical / delta limits, formulas and choice lists; MediMaster brings names, units, ranges, groups.
  function mergeBody(m, cur) {
    const b = Object.assign({}, m.b);
    delete b.code; delete b.layout; delete b.order;
    if (normT(b.name) === normT(cur.name)) delete b.name;
    if (!b.short || normT(b.short) === normT(cur.short)) delete b.short;
    if (!cur.dept || cur.dept === 'Other') b.dept = deptFor(m);
    ['group', 'specimen', 'method'].forEach((k) => { if (!b[k]) delete b[k]; });
    const mine = stripMark(cur.notes);
    b.notes = [mine, m.block].filter(Boolean).join('\n');
    if (!interpMine(cur)) b.interp = m.interp;
    if ((cur.layout || 'table') !== 'table') { delete b.params; return b; }
    const old = cur.params || [], taken = new Set(), used = new Set(old.map((p) => p.code)), out = [];
    // same name first; then without the part in brackets, the part in brackets or our code ("PCV" ~ "Haematocrit (PCV)")
    const bare = (s) => normT(String(s || '').replace(/\([^)]*\)/g, ' '));
    const keys = (q) => [bare(q.name), normT((/\(([^)]*)\)/.exec(q.name || '') || [])[1]), normT(q.code)].filter(Boolean);
    m.b.params.forEach((p) => {
      let o = old.find((q) => !taken.has(q.code) && normT(q.name) === normT(p.name))
        || old.find((q) => !taken.has(q.code) && [normT(p.name), bare(p.name)].some((k) => k && keys(q).includes(k)));
      if (!o && m.b.params.length === 1 && old.length === 1) o = old[0];
      if (o) {
        taken.add(o.code);
        out.push(Object.assign({}, o, {
          name: p.name || o.name, unit: p.unit || o.unit, group: p.group || o.group || '', hidden: p.hidden,
          ranges: p.ranges.length ? p.ranges : o.ranges || [], normalText: p.normalText || o.normalText || '',
          type: p.type === 'choice' ? 'choice' : o.type === 'formula' || o.type === 'choice' ? o.type : p.type,
          choices: p.type === 'choice' ? p.choices : o.choices || [], reviewNeeded: true,
        }));
      } else {
        const q = Object.assign({}, p);
        if (used.has(q.code)) q.code = pcode(q.code, q.name, used); else used.add(q.code);
        out.push(q);
      }
    });
    old.filter((q) => !taken.has(q.code)).forEach((q) => out.push(q));
    b.params = out;
    return b;
  }
  const rangeStr = (p) => (p.ranges || []).map((r) => `${r.sex ? `${r.sex} ` : ''}${r.low}${r.high !== '' ? ` - ${r.high}` : ''}${r.text ? ` ${r.text}` : ''}`).join(', ') || p.normalText || '—';
  function diffOf(cur, next) {
    const out = [];
    [['name', 'Name'], ['short', 'Short name'], ['dept', 'Department'], ['group', 'Group'], ['specimen', 'Specimen'], ['method', 'Method'], ['tat', 'Report in (hours)']].forEach(([k, l]) => {
      if (String(cur[k] ?? '') !== String(next[k] ?? '')) out.push(`${l}: ${cur[k] || '—'} → ${next[k] || '—'}`);
    });
    const was = cur.params || [], now2 = next.params || [];
    now2.forEach((p) => {
      const o = was.find((q) => q.code === p.code);
      if (!o) { out.push(`New parameter: ${p.name}${p.unit ? ` (${p.unit})` : ''}`); return; }
      if (o.name !== p.name) out.push(`${o.name}: name → ${p.name}`);
      if ((o.unit || '') !== (p.unit || '')) out.push(`${p.name}: unit ${o.unit || '—'} → ${p.unit || '—'}`);
      if (rangeStr(o) !== rangeStr(p)) out.push(`${p.name}: range ${rangeStr(o)} → ${rangeStr(p)}`);
      if (o.type !== p.type) out.push(`${p.name}: kind ${o.type} → ${p.type}`);
    });
    if (String(cur.notes || '') !== String(next.notes || '')) out.push('Notes: MediMaster remarks added');
    if (String(cur.interp || '') !== String(next.interp || '')) out.push(next.interp ? 'Interpretation on the report: MediMaster\'s text' : 'Interpretation on the report: removed (MediMaster has none)');
    return out;
  }

  // Every staged test, in MediMaster id order. A test of ours is matched once: by an earlier carry-over (t.mm.id),
  // then the same code, then the same name / short name (case, spaces and punctuation ignored).
  function planAll() {
    L.ensureSeed();
    const R = refIndex();
    const linked = new Map(); S.tests.forEach((t) => { if (t.mm && t.mm.id != null) linked.set(String(t.mm.id), t); });
    const claimed = new Set([...linked.values()].map((t) => t.id)), codes = new Set();
    const free = (t) => t && !claimed.has(t.id) && !t.mm;
    return Object.keys(D.tests).sort((a, b) => Number(a) - Number(b)).map((id) => {
      const raw = D.tests[id];
      const m = mapRaw(raw, R);
      const out = { id, m, target: null, status: '', error: '', diff: [], body: null, result: null };
      let t = linked.get(id);
      if (t && t.mm.hash === m.hash) { out.target = t; out.status = 'same'; return out; }
      if (!t) {
        const names = [normT(m.b.name), normT(raw.Test_AltName)].filter(Boolean);
        t = [L.testByCode(m.b.code)].find(free) || S.tests.find((x) => free(x) && names.some((n) => n === normT(x.name) || n === normT(x.short))) || null;
        if (t) claimed.add(t.id);
      }
      out.target = t;
      const body = t ? mergeBody(m, t) : newBody(m, codes);
      const r = L.readTest(body, t);
      out.body = body;
      if (r.error) { out.status = 'problem'; out.error = r.error; return out; }
      if (!t) codes.add(r.t.code);
      out.result = r.t;
      out.status = !m.active ? 'inactive' : t ? 'match' : 'new';
      if (t) out.diff = diffOf(t, r.t);
      return out;
    });
  }
  const STATUSES = ['new', 'match', 'same', 'inactive', 'problem'];
  function rowView(p) {
    const m = p.m, raw = m.raw, dept = (p.body && p.body.dept) || (p.target && p.target.dept) || deptFor(m);
    const flags = [...m.flags];
    if (dept && dept !== 'Other' && !(M.departments || []).includes(dept)) flags.push('new department');
    return {
      mmId: p.id, code: sv(raw.Test_Code), name: m.b.name, alt: sv(raw.Test_AltName), group: m.group, dept, mmDept: m.mmDept, specimen: m.b.specimen,
      rate: m.rate, params: m.b.params.length, headings: m.headings, status: p.status, error: p.error, flags,
      niko: p.target ? { id: p.target.id, code: p.target.code, name: p.target.name } : null, diff: p.diff.slice(0, 4), diffCount: p.diff.length,
    };
  }
  function staged() {
    const ref = isObj(D.ref) ? D.ref : {}, n = (k) => (Array.isArray(ref[k]) ? ref[k].length : 0);
    return { at: D.at || '', by: D.by || '', tests: Object.keys(D.tests).length, ref: D.ref ? { units: n('unit'), departments: n('department'), groups: n('testGroup'), printDesigns: n('printDesign'), doctors: n('doctor'), templates: n('testTempaltes') } : null, findings: D.findings.length };
  }

  // ------------------------------------------- interpretation of tests already carried over
  // Tests carried over before the interpretation existed got MediMaster's remarks / comments only in their notes. This
  // fills their empty interpretation from the staged MediMaster test they came from. A test is linked by the stamp of
  // its carry-over (t.mm.id), else by the "— From MediMaster (test #<id>) —" line of its notes. Safe to run again:
  // only an interpretation that is empty (and was never emptied by the lab) or still MediMaster's own text is written.
  const MARK_ID = /— From MediMaster \(test #(\d{1,12})\)/;
  const mmIdOf = (t) => (t.mm && t.mm.id != null && String(t.mm.id) !== '' ? String(t.mm.id) : ((MARK_ID.exec(String(t.notes || '')) || [])[1] || ''));
  // Also the tests of ours that a staged MediMaster test matches (same code, else the same name / short name — as the
  // preview matches them, planAll) but that the lab admin has not carried over yet: NIKO's seeded "CRP" for MediMaster's
  // "CRP, Quantitative". Those get MediMaster's text only while their own interpretation is empty (or is still the
  // text this backfill put there); nothing else of the test changes and it stays a "match" in the preview.
  // The interpretation is printed by default (interpOff is never set here).
  function matchedTests(linkedIds) {
    if (!S.seq || !S.seq.seeded) return [];
    const linked = new Set(S.tests.filter((t) => t.mm && t.mm.id != null).map((t) => String(t.mm.id)));
    const claimed = new Set(S.tests.filter((t) => t.mm && t.mm.id != null).map((t) => t.id));
    const free = (t) => t && !claimed.has(t.id) && !t.mm && !linkedIds.has(t.id);
    const out = [];
    Object.keys(D.tests).sort((a, b) => Number(a) - Number(b)).forEach((id) => {
      const raw = D.tests[id];
      if (!isObj(raw) || linked.has(id)) return;
      let code = clean(raw.Test_Code, 16).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!code) code = `MM${id}`.slice(0, 16);
      const names = [normT(clean(raw.Test_Name || raw.Test_AltName, 120)), normT(raw.Test_AltName)].filter(Boolean);
      const t = [L.testByCode(code)].find(free) || S.tests.find((x) => free(x) && names.some((n) => n === normT(x.name) || n === normT(x.short))) || null;
      if (!t) return;
      claimed.add(t.id);
      if (!off(raw.IsActive)) out.push({ t, raw });
    });
    return out;
  }
  function backfillInterp(who) {
    const out = { linked: 0, filled: 0, updated: 0, kept: 0, none: 0, stamped: 0, matched: 0, matchFilled: 0, matchKept: 0 };
    const seen = new Set();
    const put = (t, want) => { t.interp = want; stampInterp(t); if (who) { t.updatedAt = now(); t.updatedBy = who; } };
    S.tests.forEach((t) => {
      const id = mmIdOf(t), raw = id && D.tests[id];
      if (!isObj(raw)) return;
      out.linked += 1; seen.add(t.id);
      const want = L.interpText(interpOfRaw(raw));
      if (!want) { out.none += 1; return; }
      if (String(t.interp || '') === want) { if (t.interpFromMM !== sha(want)) { stampInterp(t); out.stamped += 1; } return; }
      if (interpMine(t)) { out.kept += 1; return; }
      if (t.interp) out.updated += 1; else out.filled += 1;
      put(t, want);
    });
    matchedTests(seen).forEach(({ t, raw }) => {
      out.matched += 1;
      const want = L.interpText(interpOfRaw(raw));
      if (!want || String(t.interp || '') === want) return;
      if (interpMine(t)) { out.matchKept += 1; return; }
      out.matchFilled += 1; put(t, want);
    });
    if (out.filled || out.updated || out.stamped || out.matchFilled) L.save('tests');
    return out;
  }
  {
    const r = backfillInterp('');
    if (r.linked || r.matched) console.log(`[lab] MediMaster interpretation backfill: ${r.filled} filled, ${r.updated} updated, ${r.kept} kept as the lab wrote them, ${r.none} with no MediMaster text (${r.linked} linked tests); matched not yet carried over: ${r.matchFilled} filled, ${r.matchKept} kept (${r.matched} matched tests)`);
  }
  app.post('/api/l/mm/masters/interp-backfill', G.admin, (req, res) => {
    const who = whoOf(req.acct), r = backfillInterp(who);
    audit(who, 'mm-masters-interp', '', `linked ${r.linked}: +${r.filled} ~${r.updated} kept ${r.kept} none ${r.none}; matched ${r.matched}: +${r.matchFilled} kept ${r.matchKept}`);
    res.json(Object.assign({ ok: true }, r));
  });

  // ------------------------------------------------------ step 2: preview / apply
  app.get('/api/l/mm/masters/preview', G.admin, (req, res) => {
    const plans = planAll(), counts = {};
    STATUSES.forEach((s) => { counts[s] = 0; });
    plans.forEach((p) => { counts[p.status] = (counts[p.status] || 0) + 1; });
    const groups = [...new Set(plans.map((p) => p.m.group).filter(Boolean))].sort();
    const q = normT(req.query.q || ''), st = String(req.query.status || ''), grp = String(req.query.group || '');
    let list = plans;
    if (st) list = list.filter((p) => p.status === st);
    if (grp) list = list.filter((p) => p.m.group === grp);
    if (q) list = list.filter((p) => normT(`${p.id} ${p.m.raw.Test_Code} ${p.m.b.name} ${p.m.raw.Test_AltName} ${p.target ? `${p.target.code} ${p.target.name}` : ''}`).includes(q));
    const size = Math.min(200, Math.max(10, Number(req.query.size) || 50)), page = Math.max(0, Number(req.query.page) || 0);
    res.json({ staged: staged(), counts, total: list.length, page, size, groups, list: list.slice(page * size, page * size + size).map(rowView) });
  });
  app.get('/api/l/mm/masters/test/:id', G.admin, (req, res) => {
    const p = planAll().find((x) => x.id === String(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    const raw = p.m.raw;
    res.json({
      row: rowView(p), diff: p.diff,
      mm: { code: sv(raw.Test_Code), name: sv(raw.Test_Name), alt: sv(raw.Test_AltName), rate: p.m.rate, specimen: sv(raw.Specimen), method: sv(raw.Test_Methods), reportingTime: sv(raw.ReportingTime), active: p.m.active, notes: p.m.block, interp: p.m.interp, params: p.m.b.params },
      niko: p.target ? L.testView(p.target, true) : null,
      after: p.result ? { params: p.result.params, notes: p.result.notes, interp: p.result.interp || '' } : null,
      interpKept: !!(p.target && interpMine(p.target) && p.m.interp && String(p.target.interp || '') !== p.m.interp),
    });
  });
  const addTo = (k, v) => { v = clean(v, 60); if (!v) return false; if (!Array.isArray(M[k])) M[k] = []; if (M[k].some((x) => normT(x) === normT(v))) return false; M[k].push(v); return true; };
  // a price list row of its own for a new test (never an existing row: that would change one of our prices)
  function freshPriceCode(t, mmId) {
    const prices = L.ctx.billing && L.ctx.billing.prices ? L.ctx.billing.prices() : [], has = (c) => prices.some((x) => x.code === c);
    let c = `LAB-${t.code}`.toUpperCase();
    if (has(c)) { c = `LAB-MM${mmId}`; let i = 2; while (has(c)) { c = `LAB-MM${mmId}-${i}`; i += 1; } }
    t.priceCode = c;
  }
  app.post('/api/l/mm/masters/apply', G.admin, (req, res) => {
    const b = req.body || {}, who = whoOf(req.acct);
    const ids = Array.isArray(b.ids) ? new Set(b.ids.slice(0, 2000).map((x) => sv(x))) : null, all = ['new', 'match'].includes(b.all) ? b.all : '';
    if ((!ids || !ids.size) && !all) return res.status(400).json({ error: 'Choose the tests to carry over' });
    const out = { added: 0, updated: 0, same: 0, skipped: 0, problems: [] };
    let mastersChanged = false;
    planAll().forEach((p) => {
      if (ids ? !ids.has(p.id) : p.status !== all) return;
      if (p.status === 'same') { out.same += 1; return; }
      if (p.status === 'problem') { out.problems.push({ mmId: p.id, name: p.m.b.name, error: p.error }); return; }
      const body = p.body;
      if (body.dept && addTo('departments', body.dept)) mastersChanged = true;
      if (body.group && addTo('groups', body.group)) mastersChanged = true;
      p.m.units.forEach((u) => { if (addTo('units', u)) mastersChanged = true; });
      const cur = p.target ? S.tests.find((x) => x.id === p.target.id) : null;
      const r = L.readTest(body, cur);
      if (r.error) { out.problems.push({ mmId: p.id, name: p.m.b.name, error: r.error }); return; }
      const stamp = { id: p.id, hash: p.m.hash, at: now(), rate: p.m.rate };
      if (cur) {
        const renamed = r.t.name !== cur.name;
        Object.assign(cur, r.t, { updatedAt: now(), updatedBy: who, mm: stamp });
        if (body.interp !== undefined) stampInterp(cur);
        if (renamed) L.linkPrice(cur, L.priceOf(cur), who); // the price row follows the name; its price stays ours
        out.updated += 1;
        audit(who, 'mm-masters-update', cur.code, `MediMaster #${p.id} ${cur.name}`);
      } else {
        const t = Object.assign({ id: rid('T'), createdAt: now(), createdBy: who }, r.t, { mm: stamp });
        stampInterp(t);
        freshPriceCode(t, p.id);
        L.linkPrice(t, null, who); // no price: the lab admin sets ours
        S.tests.push(t);
        out.added += 1;
        audit(who, 'mm-masters-add', t.code, `MediMaster #${p.id} ${t.name}`);
      }
    });
    if (out.added || out.updated) L.save('tests');
    if (mastersChanged) L.save('masters');
    audit(who, 'mm-masters-apply', all || 'chosen', `+${out.added} ~${out.updated} =${out.same} !${out.problems.length}`);
    res.json(Object.assign({ ok: true }, out));
  });
}

module.exports = { mount, plain, htmlText, htmlParas, interpOfRaw };
