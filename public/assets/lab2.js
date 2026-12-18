/* NIKO Hospital — lab portal, part 2: the masters (tests with parameters and reference ranges, profiles / packages,
   lists, referring doctors, signatories, report settings, CSV import / export, bulk price change) and the analyzers
   (code maps, machine tokens, the import screen for ASTM / HL7 / CSV results). Uses window.NikoLab from lab.js. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, esc = L.esc, opt = L.opt, api = L.api, money = L.money, flash = L.flash, fail = L.fail, has = L.has, chip = L.chip;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  var lab = function () { return S.me && S.me.lab; };
  L.NAV.push({ k: 'masters', label: 'Masters', show: lab }, { k: 'analyzers', label: 'Analyzers', show: function () { return lab() && (has('technician') || has('verifier') || has('lab-admin')); } });
  var admin = function () { return has('lab-admin'); };
  var TABS = [['tests', 'Tests'], ['panels', 'Profiles & packages'], ['lists', 'Lists & test groups'], ['doctors', 'Referring doctors'], ['signatories', 'Lab staff & signatures'], ['settings', 'Report settings'], ['csv', 'Import / export'], ['prices', 'Bulk prices']];
  function tabs(cur) { return '<h1>Masters</h1>' + (admin() ? '' : '<div class="alert">Read only — the lab admin (or the Director) changes the masters.</div>') + '<div class="tabs2">' + TABS.map(function (t) { return '<button type="button" data-go="masters/' + t[0] + '"' + (t[0] === cur ? ' aria-current="page"' : '') + '>' + t[1] + '</button>'; }).join('') + '</div>'; }

  V.masters = function (parts) {
    var t = parts[0] || 'tests';
    if (t === 'test') return testEditor(parts[1]);
    if (t === 'panel') return panelEditor(parts[1]);
    ({ tests: mTests, panels: mPanels, lists: mLists, doctors: mDoctors, signatories: mSigs, settings: mSettings, csv: mCsv, prices: mPrices }[t] || mTests)();
  };

  // ----------------------------------------------------------- tests list
  function mTests() {
    L.loading();
    api('GET', '/api/l/tests').then(function (list) {
      S.mtests = list;
      var cats = uniq(list, 'category'), svs = uniq(list, 'serviceType');
      L.app(tabs('tests') + '<div class="card row"><input class="inp" style="max-width:300px" data-c="mtq" placeholder="Search tests" value="' + esc(S.filt.mtq || '') + '">' +
        '<select class="inp" style="max-width:190px" data-c="mtcat" aria-label="Category">' + opt('', 'All categories', S.filt.mtcat) + cats.map(function (x) { return opt(x, x, S.filt.mtcat); }).join('') + '</select>' +
        '<select class="inp" style="max-width:190px" data-c="mtsvc" aria-label="Service type">' + opt('', 'All service types', S.filt.mtsvc) + svs.map(function (x) { return opt(x, x, S.filt.mtsvc); }).join('') + '</select>' + (admin() ? '<button class="btn" type="button" data-go="masters/test/new">+ New test</button>' : '') + '<span class="small muted">' + list.length + ' tests · <span class="chip urgent">review</span> = starter range, the pathologist must check it</span></div><div id="mtl"></div>');
      drawTestList();
    }).catch(fail($('#app')));
  }
  function uniq(list, k) { var o = {}; list.forEach(function (t) { if (t[k]) o[t[k]] = 1; }); return Object.keys(o).sort(); }
  function drawTestList() {
    var q = String(S.filt.mtq || '').toLowerCase(), cat = S.filt.mtcat || '', svc = S.filt.mtsvc || '';
    var list = S.mtests.filter(function (t) { return (!q || (t.code + ' ' + t.name + ' ' + t.dept + ' ' + (t.category || '') + ' ' + (t.serviceType || '')).toLowerCase().indexOf(q) >= 0) && (!cat || t.category === cat) && (!svc || t.serviceType === svc); });
    $('#mtl').innerHTML = '<div class="card tw"><table class="t"><tr><th>Code</th><th>Test</th><th>Department</th><th>Category</th><th>Service type</th><th>Tube</th><th>TAT</th><th>Price</th><th></th></tr>' + list.map(function (t) {
      return '<tr data-go="masters/test/' + esc(t.id) + '" style="cursor:pointer" class="' + (t.active ? '' : 'dim') + '"><td class="mono">' + esc(t.code) + '</td><td>' + esc(t.name) + ' <span class="small muted">' + esc(t.layout !== 'table' ? t.layout : (t.params || []).length + ' param.') + '</span></td><td class="small">' + esc(t.dept) + '</td><td class="small">' + esc(t.category || '—') + '</td><td class="small">' + esc(t.serviceType || '—') + '</td><td class="small">' + L.tube(t.container) + esc(t.container) + '</td><td>' + esc(t.tat) + ' h</td><td>' + (t.price != null ? money(t.price) : '<span class="duetxt">—</span>') + '</td><td>' + (t.reviewNeeded ? chip('urgent', 'review') : '') + (t.active ? '' : chip('cancelled', 'off')) + '</td></tr>';
    }).join('') + '</table></div>';
  }
  IN.mtq = function (el) { S.filt.mtq = el.value; drawTestList(); };
  IN['ch:mtcat'] = function (el) { S.filt.mtcat = el.value; drawTestList(); };
  IN['ch:mtsvc'] = function (el) { S.filt.mtsvc = el.value; drawTestList(); };

  // ---------------------------------------------------------- test editor
  function blankParam() { return { code: '', name: '', unit: '', dec: 1, type: 'num', choices: [], normal: [], formula: '', normalText: '', critLow: '', critHigh: '', deltaPct: '', deltaDays: '', group: '', default: '', hidden: false, reviewNeeded: false, ranges: [] }; }
  function testEditor(id) {
    var m = S.meta;
    var done = function (t) { S.mt = t; drawTestEditor(); };
    if (id === 'new') done({ code: '', name: '', short: '', dept: m.departments[0], specimen: 'Serum', container: m.containers[0], tat: 24, fasting: false, layout: 'table', method: '', volume: '', notes: '', interp: '', interpOff: false, active: true, price: '', order: 999, template: '', reportable: '', outsource: '', params: [blankParam()] });
    else { L.loading(); api('GET', '/api/l/tests/' + encodeURIComponent(id)).then(done).catch(fail($('#app'))); }
  }
  function fld(label, k, v, extra) { return '<label class="f">' + label + '<input class="inp" data-mt="' + k + '" value="' + esc(v == null ? '' : v) + '"' + (extra || '') + '></label>'; }
  function sel(label, k, v, list) { return '<label class="f">' + label + '<select class="inp" data-mt="' + k + '">' + list.map(function (x) { return Array.isArray(x) ? opt(x[0], x[1], v) : opt(x, x, v); }).join('') + '</select></label>'; }
  function drawTestEditor() {
    var t = S.mt, m = S.meta, ro = !admin();
    var params = t.layout === 'table' || (t.params || []).length ? (t.params || []).map(function (p, pi) {
      var pf = function (label, k, w, extra) { return '<label class="f" style="' + (w ? 'max-width:' + w : '') + '">' + label + '<input class="inp" data-mp="' + pi + '.' + k + '" value="' + esc(Array.isArray(p[k]) ? p[k].join('|') : p[k] == null ? '' : p[k]) + '"' + (extra || '') + '></label>'; };
      return '<div class="item"><div class="row" style="justify-content:space-between"><b>' + (pi + 1) + '. ' + esc(p.name || 'New parameter') + '</b>' + (p.reviewNeeded ? chip('urgent', 'review') : '') + (ro ? '' : '<span class="row"><button class="btn sm ghost" type="button" data-a="mp-up" data-i="' + pi + '" title="Move this parameter up" aria-label="Move up">↑</button><button class="btn sm link red" type="button" data-a="mp-del" data-i="' + pi + '">Remove</button></span>') + '</div>' +
        '<div class="grid g6">' + pf('Code', 'code', '', ' maxlength="12"') + pf('Name', 'name') + pf('Unit', 'unit', '', ' list="l12units" autocomplete="off"') + pf('Decimals', 'dec', '', ' inputmode="numeric"') +
        '<label class="f">Type<select class="inp" data-mp="' + pi + '.type">' + [['num', 'Number'], ['text', 'Text'], ['choice', 'Choice list'], ['formula', 'Formula']].map(function (x) { return opt(x[0], x[1], p.type); }).join('') + '</select></label>' + pf('Group heading', 'group') + '</div>' +
        '<div class="grid g6">' + (p.type === 'formula' ? '<label class="f" style="grid-column:span 3">Formula (codes, + − * / ^ ( ), min max abs ln log10, AGE FEMALE MALE)<input class="inp mono" data-mp="' + pi + '.formula" value="' + esc(p.formula) + '"></label>' : '') +
        (p.type === 'choice' ? pf('Answers (a|b|c)', 'choices') : '') + (p.type === 'choice' || p.type === 'text' ? pf('Normal answers (a|b)', 'normal') : '') +
        pf('Critical low', 'critLow') + pf('Critical high', 'critHigh') + pf('Delta %', 'deltaPct') + pf('Delta within days', 'deltaDays') + pf('Default', 'default') + pf('Range text (all)', 'normalText') +
        '<label class="row small"><input type="checkbox" data-mp="' + pi + '.hidden"' + (p.hidden ? ' checked' : '') + '> Hidden (input for a formula only)</label><label class="row small"><input type="checkbox" data-mp="' + pi + '.reviewNeeded"' + (p.reviewNeeded ? ' checked' : '') + '> Needs review</label></div>' +
        '<div class="tw"><table class="rg ranges"><tr><th>Sex</th><th>Age from</th><th>Age to (not incl.)</th><th>In</th><th>Low</th><th>High</th><th>Text</th><th>Pregnancy</th><th></th></tr>' + (p.ranges || []).map(function (r, ri) {
          var rf = function (k, w) { return '<td><input data-mr="' + pi + '.' + ri + '.' + k + '" value="' + esc(r[k] == null ? '' : r[k]) + '"' + (w ? ' style="max-width:' + w + '"' : '') + '></td>'; };
          return '<tr><td><select data-mr="' + pi + '.' + ri + '.sex">' + opt('', 'Any', r.sex) + opt('M', 'M', r.sex) + opt('F', 'F', r.sex) + '</select></td>' + rf('ageFrom') + rf('ageTo') + '<td><select data-mr="' + pi + '.' + ri + '.ageUnit">' + ['D', 'M', 'Y'].map(function (u) { return opt(u, { D: 'days', M: 'months', Y: 'years' }[u], r.ageUnit); }).join('') + '</select></td>' + rf('low') + rf('high') + rf('text') + '<td><input type="checkbox" data-mr="' + pi + '.' + ri + '.preg"' + (r.preg ? ' checked' : '') + '></td><td>' + (ro ? '' : '<button class="btn sm red" type="button" data-a="mr-del" data-i="' + pi + '" data-r="' + ri + '">×</button>') + '</td></tr>';
        }).join('') + '</table></div>' + (ro ? '' : '<button class="btn sm ghost" type="button" data-a="mr-add" data-i="' + pi + '">+ Range</button>') + '</div>';
    }).join('') : '';
    L.app(tabs('tests') + '<div class="card"><h2>' + esc(t.id ? t.code + ' · ' + t.name : 'New test') + '</h2><div class="grid g4">' + fld('Code', 'code', t.code, ' maxlength="16"') + fld('Name', 'name', t.name) + fld('Short name', 'short', t.short) + sel('Department', 'dept', t.dept, m.departments) + sel('Test group', 'group', t.group || '', [['', '—']].concat((m.groups || []).indexOf(t.group) < 0 && t.group ? [t.group] : [], m.groups || [])) +
      sel('Specimen', 'specimen', t.specimen, m.specimens.indexOf(t.specimen) < 0 && t.specimen ? [t.specimen].concat(m.specimens) : m.specimens) + sel('Container / tube', 'container', t.container, m.containers.indexOf(t.container) < 0 && t.container ? [t.container].concat(m.containers) : m.containers) + fld('Volume', 'volume', t.volume) + fld('Method', 'method', t.method) +
      fld('TAT (hours)', 'tat', t.tat, ' inputmode="numeric"') + fld('Price (Rs)', 'price', t.price, ' inputmode="decimal"') + sel('Layout', 'layout', t.layout, [['table', 'Table (values)'], ['culture', 'Culture & sensitivity'], ['narrative', 'Narrative (histo / cyto)']]) + fld('Print order', 'order', t.order, ' inputmode="numeric"') +
      fld('Category', 'category', t.category, ' list="l12cats" maxlength="60" autocomplete="off"') + fld('Service type', 'serviceType', t.serviceType, ' list="l12svcs" maxlength="60" autocomplete="off"') +
      sel('Outsource by default to', 'outsource', t.outsource, [['', 'No — done here']].concat(m.clients.filter(function (c) { return c.type === 'outsource'; }).map(function (c) { return [c.id, c.name]; }))) + sel('MIS positivity group', 'reportable', t.reportable, [['', '—'], ['dengue', 'Dengue'], ['malaria', 'Malaria'], ['hiv', 'HIV'], ['hbsag', 'HBsAg'], ['afb', 'AFB'], ['widal', 'Widal']]) +
      (t.layout === 'narrative' ? sel('Template', 'template', t.template, [['', '—']].concat(Object.keys(m.narrative).map(function (k) { return [k, k.toUpperCase()]; }))) : '') +
      '<label class="row small"><input type="checkbox" data-mt="fasting"' + (t.fasting ? ' checked' : '') + '> Fasting needed</label><label class="row small"><input type="checkbox" data-mt="active"' + (t.active !== false ? ' checked' : '') + '> Active</label></div>' +
      '<label class="f">Notes / patient preparation (printed in the lab, not on the report)<textarea class="inp" data-mt="notes">' + esc(t.notes || '') + '</textarea></label>' +
      '<label class="f">Interpretation (printed under this test\u2019s results on the report)<textarea class="inp" rows="6" maxlength="6000" data-mt="interp" placeholder="e.g. what a high or low value may mean, how to read the result. A blank line starts a new paragraph.">' + esc(t.interp || '') + '</textarea></label>' +
      '<label class="row small"><input type="checkbox" data-mt="interpOff"' + (t.interpOff ? ' checked' : '') + '> Don\u2019t print the interpretation</label>' + (t.interpFromMM ? '<p class="small muted" style="margin:0 0 6px">This text came from MediMaster. Once you change it, a later MediMaster carry-over leaves it as you wrote it.</p>' : '') +
      '<fieldset class="f" style="border:1px solid #dbe3ee;border-radius:8px;padding:6px 10px"><legend class="small"><b>Approvers of this test</b> (Test Approver Setup)</legend><p class="small muted" style="margin:0 0 4px">Ticked: only these sign this test’s report. None ticked: the signatories of its department sign, as before.</p><div class="row small">' +
        ((m.signatories || []).length ? m.signatories.map(function (g) { return '<label class="row"><input type="checkbox" data-c="mtappr" value="' + esc(g.id) + '"' + ((t.approvers || []).indexOf(g.id) >= 0 ? ' checked' : '') + '> ' + esc(g.name) + (g.qualification ? ' <span class="muted">' + esc(g.qualification) + '</span>' : '') + '</label>'; }).join(' ') : '<span class="muted">No signatories yet (Setup → Signatures).</span>') + '</div></fieldset></div>' +
      '<datalist id="l12units">' + (m.units || []).map(function (u) { return '<option value="' + esc(u) + '">'; }).join('') + '</datalist><datalist id="l12cats">' + (m.categories || []).map(function (u) { return '<option value="' + esc(u) + '">'; }).join('') + '</datalist><datalist id="l12svcs">' + (m.serviceTypes || []).map(function (u) { return '<option value="' + esc(u) + '">'; }).join('') + '</datalist>' +
      '<h2>Parameters</h2>' + params + (ro ? '' : '<div class="row"><button class="btn ghost" type="button" data-a="mp-add">+ Parameter</button></div>') +
      '<div class="card" style="position:sticky;bottom:0"><div id="mtmsg"></div><div class="row">' + (ro ? '' : '<button class="btn" type="button" data-a="mt-save">Save test</button>') + '<button class="btn ghost" type="button" data-go="masters/tests">Back</button></div></div>');
    if (ro) $$('#app [data-mt],#app [data-mp],#app [data-mr],#app [data-c=mtappr]').forEach(function (x) { x.disabled = true; });
  }
  function setPath(obj, path, val) { var ks = path.split('.'); for (var i = 0; i < ks.length - 1; i++) obj = obj[/^\d+$/.test(ks[i]) ? +ks[i] : ks[i]]; obj[ks[ks.length - 1]] = val; }
  function mtInput(t) {
    var v = t.type === 'checkbox' ? t.checked : t.value;
    if (t.hasAttribute('data-mt')) { S.mt[t.getAttribute('data-mt')] = v; if (t.getAttribute('data-mt') === 'layout') drawTestEditor(); }
    else if (t.hasAttribute('data-mp')) { var k = t.getAttribute('data-mp'); setPath(S.mt.params, k, /\.(choices|normal)$/.test(k) ? String(v).split('|').map(function (x) { return x.trim(); }).filter(Boolean) : v); if (/\.type$/.test(k)) drawTestEditor(); }
    else if (t.hasAttribute('data-mr')) { var pr = t.getAttribute('data-mr').split('.'); S.mt.params[+pr[0]].ranges[+pr[1]][pr[2]] = v; }
  }
  document.addEventListener('input', function (e) { var t = e.target; if (S.mt && t.closest && (t.hasAttribute('data-mt') || t.hasAttribute('data-mp') || t.hasAttribute('data-mr')) && t.tagName !== 'SELECT' && t.type !== 'checkbox') mtInput(t); });
  document.addEventListener('change', function (e) { var t = e.target; if (S.mt && t.hasAttribute && (t.hasAttribute('data-mt') || t.hasAttribute('data-mp') || t.hasAttribute('data-mr')) && (t.tagName === 'SELECT' || t.type === 'checkbox')) mtInput(t); });
  IN['ch:mtappr'] = function () { S.mt.approvers = $$('[data-c=mtappr]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; }).slice(0, 4); };
  A['mp-add'] = function () { S.mt.params = S.mt.params || []; S.mt.params.push(blankParam()); drawTestEditor(); };
  A['mp-del'] = function (el) { if (confirm('Remove this parameter?')) { S.mt.params.splice(+el.getAttribute('data-i'), 1); drawTestEditor(); } };
  A['mp-up'] = function (el) { var i = +el.getAttribute('data-i'); if (i > 0) { var p = S.mt.params.splice(i, 1)[0]; S.mt.params.splice(i - 1, 0, p); drawTestEditor(); } };
  A['mr-add'] = function (el) { var p = S.mt.params[+el.getAttribute('data-i')]; p.ranges = p.ranges || []; p.ranges.push({ sex: '', ageFrom: '', ageTo: '', ageUnit: 'Y', low: '', high: '', text: '', preg: false }); drawTestEditor(); };
  A['mr-del'] = function (el) { S.mt.params[+el.getAttribute('data-i')].ranges.splice(+el.getAttribute('data-r'), 1); drawTestEditor(); };
  A['mt-save'] = function (el) {
    var t = S.mt; el.disabled = true;
    api(t.id ? 'PUT' : 'POST', '/api/l/tests' + (t.id ? '/' + encodeURIComponent(t.id) : ''), t).then(function (j) {
      el.disabled = false; S.mt = j.test; drawTestEditor(); flash($('#mtmsg'), 'Saved. The billing price list is updated too.', 'ok');
      api('GET', '/api/l/meta').then(function (m) { S.meta = m; });
    }).catch(function (e) { el.disabled = false; fail($('#mtmsg'))(e); });
  };

  // ------------------------------------------------------- profiles / packages
  function mPanels() {
    L.app(tabs('panels') + '<div class="card">' + (admin() ? '<button class="btn" type="button" data-go="masters/panel/new">+ New profile / package</button>' : '') + '<div class="tw"><table class="t"><tr><th>Code</th><th>Name</th><th>Kind</th><th>Tests</th><th>Price / net</th></tr>' + S.meta.panels.map(function (p) {
      return '<tr data-go="masters/panel/' + esc(p.id) + '" style="cursor:pointer"><td class="mono">' + esc(p.code) + '</td><td>' + esc(p.name) + '</td><td>' + esc(p.kind) + '</td><td class="small">' + esc(p.tests.map(function (id) { var t = S.meta.tests.filter(function (x) { return x.id === id; })[0]; return t ? t.code : '?'; }).join(', ')) + '</td><td>' + (p.price != null ? money(p.price) : '<span class="duetxt">—</span>') + ((p.lines || []).length ? ' <span class="small muted">net of ' + money(p.gross) + '</span>' : '') + '</td></tr>';
    }).join('') + '</table></div></div>');
  }
  function panelEditor(id) {
    var p = id === 'new' ? { code: '', name: '', title: '', kind: 'profile', tests: [], price: '', lines: [], discount: 0 } : JSON.parse(JSON.stringify(S.meta.panels.filter(function (x) { return x.id === id; })[0] || {}));
    p.lines = p.lines || []; p.useLines = p.lines.length > 0; p.discount = p.discount || 0;
    S.mpn = p; drawPanel();
  }
  // MediMaster's Test Package: title, each test with its rate and discount, a package discount, and the net (the price)
  function tPrice(id) { var t = S.meta.tests.filter(function (x) { return x.id === id; })[0]; return t && t.price != null ? t.price : 0; }
  function lineOf(p, id) { var l = p.lines.filter(function (x) { return x.testId === id; })[0]; if (!l) { l = { testId: id, rate: tPrice(id), disc: 0 }; p.lines.push(l); } return l; }
  function num(v) { var n = Number(v); return isFinite(n) && n > 0 ? n : 0; }
  function pkNet(p) { var g = 0, d = 0; p.tests.forEach(function (id) { var l = lineOf(p, id); g += num(l.rate); d += Math.min(num(l.rate), num(l.disc)); }); return { gross: g, lineDisc: d, net: Math.max(0, g - d - num(p.discount)) }; }
  function linesHtml(p) {
    if (!p.useLines) return '';
    var ro = !admin(), n = pkNet(p);
    return '<div class="tw"><table class="rg"><tr><th>Test</th><th>Single price</th><th>Rate in package</th><th>Discount (Rs)</th><th>Net</th></tr>' + p.tests.map(function (id) {
      var t = S.meta.tests.filter(function (x) { return x.id === id; })[0] || { code: '?', name: '' }, l = lineOf(p, id);
      return '<tr><td>' + esc(t.code) + ' · ' + esc(t.name) + '</td><td class="small">' + money(tPrice(id)) + '</td><td><input data-c="mpl" data-t="' + esc(id) + '" data-k="rate" inputmode="decimal" value="' + esc(l.rate) + '" style="max-width:110px"' + (ro ? ' disabled' : '') + '></td><td><input data-c="mpl" data-t="' + esc(id) + '" data-k="disc" inputmode="decimal" value="' + esc(l.disc || 0) + '" style="max-width:110px"' + (ro ? ' disabled' : '') + '></td><td data-net="' + esc(id) + '">' + money(Math.max(0, num(l.rate) - Math.min(num(l.rate), num(l.disc)))) + '</td></tr>';
    }).join('') + '<tr><td colspan="2"></td><td class="small">Gross <b id="mpG">' + money(n.gross) + '</b></td><td class="small">Tests’ discounts <b id="mpD">' + money(n.lineDisc) + '</b></td><td></td></tr></table></div>' +
      '<div class="grid g4"><label class="f">Package discount (Rs)<input class="inp" data-c="mpn" data-k="discount" inputmode="decimal" value="' + esc(p.discount) + '"' + (ro ? ' disabled' : '') + '></label><div class="f"><span class="small">Net (the package price)</span><b id="mpN" style="font-size:1.2rem">' + money(n.net) + '</b></div></div>';
  }
  function drawPanel() {
    var p = S.mpn, q = String(S.filt.mpq || '').toLowerCase();
    L.app(tabs('panels') + '<div class="card"><div class="grid g4"><label class="f">Code<input class="inp" data-c="mpn" data-k="code" value="' + esc(p.code) + '"></label><label class="f">Name<input class="inp" data-c="mpn" data-k="name" value="' + esc(p.name) + '"></label><label class="f">Title (printed / shown to patients)<input class="inp" data-c="mpn" data-k="title" maxlength="120" value="' + esc(p.title || '') + '"></label><label class="f">Kind<select class="inp" data-c="mpn" data-k="kind">' + opt('profile', 'Profile', p.kind) + opt('package', 'Package', p.kind) + '</select></label>' +
      (p.useLines ? '' : '<label class="f">Price (Rs)<input class="inp" data-c="mpn" data-k="price" value="' + esc(p.price == null ? '' : p.price) + '"></label>') + '</div>' +
      '<label class="row small"><input type="checkbox" data-c="mpuse"' + (p.useLines ? ' checked' : '') + (admin() ? '' : ' disabled') + '> Rate and discount per test (the price becomes the net)</label>' + linesHtml(p) +
      '<p class="small">In it (' + p.tests.length + '): ' + esc(p.tests.map(function (id) { var t = S.meta.tests.filter(function (x) { return x.id === id; })[0]; return t ? t.code : '?'; }).join(', ')) + ' · sum of single prices ' + money(p.tests.reduce(function (s, id) { var t = S.meta.tests.filter(function (x) { return x.id === id; })[0]; return s + (t && t.price || 0); }, 0)) + '</p>' +
      '<input class="inp" data-c="mpq" placeholder="Filter tests" value="' + esc(S.filt.mpq || '') + '" style="max-width:260px"><div style="columns:260px;margin-top:8px">' + S.meta.tests.filter(function (t) { return !q || (t.code + ' ' + t.name).toLowerCase().indexOf(q) >= 0 || p.tests.indexOf(t.id) >= 0; }).map(function (t) { return '<label class="row small"><input type="checkbox" data-c="mpt" value="' + esc(t.id) + '"' + (p.tests.indexOf(t.id) >= 0 ? ' checked' : '') + '> ' + esc(t.code) + ' · ' + esc(t.name) + '</label>'; }).join('') + '</div>' +
      '<div id="mpmsg"></div><div class="row">' + (admin() ? '<button class="btn" type="button" data-a="mpn-save">Save</button>' : '') + '<button class="btn ghost" type="button" data-go="masters/panels">Back</button></div></div>');
  }
  IN.mpn = function (el) { S.mpn[el.getAttribute('data-k')] = el.value; if (el.getAttribute('data-k') === 'discount') pkRefresh(); };
  function pkRefresh() {
    var p = S.mpn, n = pkNet(p);
    p.tests.forEach(function (id) { var l = lineOf(p, id), c = $('[data-net="' + id + '"]'); if (c) c.textContent = money(Math.max(0, num(l.rate) - Math.min(num(l.rate), num(l.disc)))); });
    var g = $('#mpG'), d = $('#mpD'), nn = $('#mpN'); if (g) g.textContent = money(n.gross); if (d) d.textContent = money(n.lineDisc); if (nn) nn.textContent = money(n.net);
  }
  IN.mpl = function (el) { var l = lineOf(S.mpn, el.getAttribute('data-t')); l[el.getAttribute('data-k')] = el.value; pkRefresh(); };
  IN['ch:mpuse'] = function (el) { S.mpn.useLines = el.checked; drawPanel(); };
  IN['ch:mpn'] = IN.mpn;
  IN.mpq = function (el) { S.filt.mpq = el.value; var pos = el.selectionStart; drawPanel(); var e2 = $('[data-c=mpq]'); e2.focus(); e2.setSelectionRange(pos, pos); };
  IN['ch:mpt'] = function (el) { var a = S.mpn.tests, i = a.indexOf(el.value); if (el.checked && i < 0) a.push(el.value); if (!el.checked && i >= 0) a.splice(i, 1); drawPanel(); };
  A['mpn-save'] = function () {
    var p = S.mpn, b = Object.assign({}, p);
    b.lines = p.useLines ? p.tests.map(function (id) { var l = lineOf(p, id); return { testId: id, rate: l.rate, disc: l.disc }; }) : [];
    if (!p.useLines) b.discount = 0;
    delete b.useLines;
    api(p.id ? 'PUT' : 'POST', '/api/l/panels' + (p.id ? '/' + p.id : ''), b).then(function (j) { return api('GET', '/api/l/meta').then(function (m) { S.meta = m; var np = JSON.parse(JSON.stringify(j.panel)); np.lines = np.lines || []; np.useLines = np.lines.length > 0; S.mpn = np; drawPanel(); flash($('#mpmsg'), 'Saved' + (np.useLines ? ': the package price is the net, ' + money(np.price) : ''), 'ok'); }); }).catch(fail($('#mpmsg')));
  };

  // ------------------------------------------------------------- lists
  function getMasters(cb) { api('GET', '/api/l/masters').then(function (m) { S.mm = m; cb(m); }).catch(fail($('#app'))); }
  function putMaster(key, value, msgEl) { return api('PUT', '/api/l/masters/' + key, { value: value }).then(function (j) { flash(msgEl, 'Saved', 'ok'); api('GET', '/api/l/meta').then(function (m) { S.meta = m; }); return j; }).catch(fail(msgEl)); }
  function mLists() {
    getMasters(function (m) {
      var ta = function (k, label) { return '<div class="card"><h2>' + label + '</h2><textarea class="inp" rows="6" data-list="' + k + '">' + esc((m[k] || []).join('\n')) + '</textarea><div class="msg" data-lmsg="' + k + '"></div>' + (admin() ? '<button class="btn sm" type="button" data-a="list-save" data-k="' + k + '">Save</button>' : '') + '</div>'; };
      L.app(tabs('lists') + '<div class="card" id="l12units"><h2>Units</h2><p class="muted">Loading…</p></div><p class="small muted">One per line.</p><div class="grid g2">' + ta('departments', 'Departments') + ta('groups', 'Test groups (as in MediMaster: Haematology, Biochemistry …)') + ta('specimens', 'Specimens') + ta('containers', 'Containers / tubes') + ta('canned', 'Canned comments') + '</div>' +
        '<div class="card"><h2>Antibiotic panels</h2>' + m.antibiotics.map(function (a, i) { return '<div class="grid g2" style="margin-bottom:8px"><input class="inp" data-abn="' + i + '" value="' + esc(a.name) + '"><textarea class="inp" rows="3" data-abl="' + i + '">' + esc(a.list.join('\n')) + '</textarea></div>'; }).join('') + '<div class="grid g2"><input class="inp" data-abn="new" placeholder="New panel name"><textarea class="inp" rows="3" data-abl="new" placeholder="One antibiotic per line"></textarea></div><div class="msg" data-lmsg="antibiotics"></div>' + (admin() ? '<button class="btn sm" type="button" data-a="abx-save">Save panels</button>' : '') + '</div>' +
        '<div class="card"><h2>Narrative templates</h2>' + Object.keys(m.narrative).concat(['']).map(function (k) { var t = m.narrative[k] || {}; return '<div class="item"><input class="inp" data-nk="' + esc(k) + '" value="' + esc(k) + '" placeholder="new template key (e.g. fnac2)" style="max-width:200px"><div class="grid g3"><textarea class="inp" rows="3" data-ng="' + esc(k) + '" placeholder="Gross">' + esc(t.gross || '') + '</textarea><textarea class="inp" rows="3" data-nm="' + esc(k) + '" placeholder="Microscopy">' + esc(t.micro || '') + '</textarea><textarea class="inp" rows="3" data-ni="' + esc(k) + '" placeholder="Impression">' + esc(t.impression || '') + '</textarea></div></div>'; }).join('') + '<div class="msg" data-lmsg="narrative"></div>' + (admin() ? '<button class="btn sm" type="button" data-a="narr-save">Save templates</button>' : '') + '</div>');
      loadUnits();
    });
  }
  // Master → Unit: add, rename (every parameter with the old unit follows) and remove; offered in the unit boxes
  function drawUnits() {
    var u = S.units, box = $('#l12units'); if (!box || !u) return;
    var ro = !admin(), inUse = Object.keys(u.used).filter(function (k) { return u.list.indexOf(k) < 0; }).sort();
    box.innerHTML = '<h2>Units <span class="small muted">' + u.list.length + '</span></h2><p class="small muted">Offered in the unit box of every parameter (Test Setup). Renaming a unit renames it in every parameter that has it.</p>' +
      u.list.map(function (x, i) { return '<div class="l12-unit"><input class="inp" data-c="l12u" data-i="' + i + '" value="' + esc(u.edit[i] != null ? u.edit[i] : x) + '" maxlength="24" aria-label="Unit"' + (ro ? ' disabled' : '') + '><span class="small muted">' + (u.used[x] ? u.used[x] + ' parameter' + (u.used[x] === 1 ? '' : 's') : 'not used') + '</span>' + (ro ? '' : '<button class="btn sm ghost red" type="button" data-a="l12u-del" data-i="' + i + '"' + (u.used[x] ? ' title="Parameters keep their unit text; it is only no longer offered"' : '') + '>Remove</button>') + '</div>'; }).join('') +
      (ro ? '' : '<div class="l12-unit"><input class="inp" id="l12unew" maxlength="24" placeholder="New unit, e.g. mg/dL" aria-label="New unit"><button class="btn sm ghost" type="button" data-a="l12u-add">Add</button>' + (inUse.length ? '<button class="btn sm ghost" type="button" data-a="l12u-inuse">Add the ' + inUse.length + ' unit' + (inUse.length === 1 ? '' : 's') + ' in use</button>' : '') + '</div><div class="msg" id="l12umsg"></div><button class="btn sm" type="button" data-a="l12u-save">Save units</button>');
  }
  function loadUnits() { api('GET', '/api/l/masters/units/used').then(function (j) { S.units = { list: (j.units || []).slice(), orig: (j.units || []).slice(), edit: {}, used: j.used || {} }; drawUnits(); }).catch(fail($('#l12units'))); }
  IN.l12u = function (el) { S.units.edit[+el.getAttribute('data-i')] = el.value; };
  A['l12u-add'] = function () { var v = ($('#l12unew') || {}).value; v = String(v || '').trim(); if (!v) return; if (S.units.list.indexOf(v) < 0) { S.units.list.push(v); S.units.orig.push(''); } drawUnits(); };
  A['l12u-inuse'] = function () { Object.keys(S.units.used).forEach(function (k) { if (S.units.list.indexOf(k) < 0) { S.units.list.push(k); S.units.orig.push(''); } }); drawUnits(); };
  A['l12u-del'] = function (el) { var i = +el.getAttribute('data-i'), u = S.units; if (u.used[u.list[i]] && !confirm('“' + u.list[i] + '” is used by ' + u.used[u.list[i]] + ' parameter(s). Remove it from the list? (They keep the unit.)')) return; u.list.splice(i, 1); u.orig.splice(i, 1); var e = {}; Object.keys(u.edit).forEach(function (k) { k = +k; if (k < i) e[k] = u.edit[k]; else if (k > i) e[k - 1] = u.edit[k]; }); u.edit = e; drawUnits(); };
  A['l12u-save'] = function () {
    var u = S.units, msg = $('#l12umsg'), renames = [], final = u.list.map(function (x, i) { var v = String(u.edit[i] != null ? u.edit[i] : x).trim(); if (u.orig[i] && v && v !== u.orig[i]) renames.push({ from: u.orig[i], to: v }); return v; }).filter(Boolean);
    var chain = Promise.resolve(), changed = 0;
    renames.forEach(function (r) { chain = chain.then(function () { return api('POST', '/api/l/masters/units/rename', r).then(function (j) { changed += j.changed; }); }); });
    chain.then(function () { return api('PUT', '/api/l/masters/units', { value: final }); }).then(function () {
      api('GET', '/api/l/meta').then(function (m) { S.meta = m; });
      loadUnits(); setTimeout(function () { flash($('#l12umsg'), 'Saved' + (renames.length ? ' — renamed in ' + changed + ' parameter' + (changed === 1 ? '' : 's') : ''), 'ok'); }, 250);
    }).catch(fail(msg));
  };
  A['list-save'] = function (el) { var k = el.getAttribute('data-k'); putMaster(k, $('[data-list=' + k + ']').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean), $('[data-lmsg=' + k + ']')); };
  A['abx-save'] = function () {
    var out = S.mm.antibiotics.map(function (a, i) { return { id: a.id, name: $('[data-abn="' + i + '"]').value, list: $('[data-abl="' + i + '"]').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean) }; });
    var nn = $('[data-abn=new]').value.trim(); if (nn) out.push({ name: nn, list: $('[data-abl=new]').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean) });
    putMaster('antibiotics', out.filter(function (a) { return a.name && a.list.length; }), $('[data-lmsg=antibiotics]')).then(function () { mLists(); });
  };
  A['narr-save'] = function () {
    var out = {}; $$('[data-nk]').forEach(function (el) { var k0 = el.getAttribute('data-nk'), k = el.value.trim().toLowerCase(); if (!k) return; out[k] = { gross: $('[data-ng="' + k0 + '"]').value, micro: $('[data-nm="' + k0 + '"]').value, impression: $('[data-ni="' + k0 + '"]').value }; });
    putMaster('narrative', out, $('[data-lmsg=narrative]')).then(function () { mLists(); });
  };

  // ------------------------------------------------------- referring doctors
  function mDoctors() {
    getMasters(function (m) {
      var rows = m.outsideDoctors.concat([{ id: '', name: '', phone: '', email: '', place: '', commissionPct: 0, active: true }]);
      L.app(tabs('doctors') + '<div class="card"><h2>Outside doctors</h2><div class="tw"><table class="rg"><tr><th>Name</th><th>Mobile</th><th>Email</th><th>Clinic / place</th><th>Commission %</th><th>Active</th></tr>' + rows.map(function (d, i) {
        return '<tr data-od="' + i + '" data-id="' + esc(d.id) + '"><td><input data-k="name" value="' + esc(d.name) + '" placeholder="' + (d.id ? '' : 'New doctor') + '"></td><td><input data-k="phone" value="' + esc(d.phone) + '"></td><td><input data-k="email" value="' + esc(d.email || '') + '"></td><td><input data-k="place" value="' + esc(d.place || '') + '"></td><td><input data-k="commissionPct" value="' + esc(d.commissionPct || 0) + '" style="max-width:70px"></td><td><input type="checkbox" data-k="active"' + (d.active !== false ? ' checked' : '') + '></td></tr>';
      }).join('') + '</table></div><div class="msg" id="odmsg"></div>' + (admin() ? '<button class="btn" type="button" data-a="od-save">Save</button>' : '') + '</div>' +
        '<div class="card"><h2>Our doctors — commission %</h2><p class="small muted">Only if the hospital pays its own doctors a share of lab referrals. Leave 0 otherwise.</p><div class="grid g3">' + S.meta.doctors.map(function (d) { return '<label class="f">' + esc(d.name) + '<input class="inp" data-ihc="' + esc(d.id) + '" value="' + esc((m.inhouseCommission || {})[d.id] || 0) + '"></label>'; }).join('') + '</div><div class="msg" id="ihmsg"></div>' + (admin() ? '<button class="btn" type="button" data-a="ih-save">Save</button>' : '') + '</div>');
    });
  }
  A['od-save'] = function () {
    var out = $$('[data-od]').map(function (tr) { var d = { id: tr.getAttribute('data-id') }; $$('[data-k]', tr).forEach(function (x) { d[x.getAttribute('data-k')] = x.type === 'checkbox' ? x.checked : x.value; }); var old = (S.mm.outsideDoctors || []).filter(function (o) { return o.id === d.id; })[0]; if (old) d.overrides = old.overrides; return d; }).filter(function (d) { return d.name.trim(); });
    putMaster('outsideDoctors', out, $('#odmsg')).then(function () { mDoctors(); });
  };
  A['ih-save'] = function () { var v = {}; $$('[data-ihc]').forEach(function (x) { if (Number(x.value) > 0) v[x.getAttribute('data-ihc')] = Number(x.value); }); putMaster('inhouseCommission', v, $('#ihmsg')); };

  // -------------------------------------------------------------- lab personnel signatures
  // Signature / Approver Setup, as MediMaster's Master → Signature List: one person per card (name, designation,
  // reg. no., role on the report, signature picture) with the two defaults "Show on reports by default" and "Print
  // signature image by default"; Edit opens the person's form (signature upload or draw pad, duty hours, linked
  // NIKO staff account, departments). Import from MediMaster adds the people who signed the copied MediMaster reports.
  var SG2 = { list: null, edit: null, staff: null, msg: null, byTest: {} };
  var ROLE_OPTS = [['approved', 'Approved by'], ['verified', 'Verified by'], ['performed', 'Performed by']];
  function roleFor(d) { d = String(d || '').toLowerCase(); return /assistant|helper|phlebotom|aide/.test(d) ? 'performed' : /technician|tech\.?\s*officer/.test(d) ? 'verified' : 'approved'; }
  function roleLabel(r) { var x = ROLE_OPTS.filter(function (o) { return o[0] === r; })[0]; return x ? x[1] : ''; }
  function sigImg(s, h) { return s.signature && s.id ? '<img class="sg-img" alt="Signature of ' + esc(s.name) + '" style="max-height:' + (h || 34) + 'px;max-width:160px" src="/api/l/signatories/' + encodeURIComponent(s.id) + '/signature?v=' + encodeURIComponent(s.signature.at || '1') + '">' : '<span class="small muted">No signature picture</span>'; }
  function mSigs() {
    getMasters(function (m) {
      SG2.list = (m.signatories || []).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      api('GET', '/api/l/tests').then(function (l) { S.mtests = l; SG2.byTest = {}; l.forEach(function (t) { (t.approvers || []).forEach(function (id) { (SG2.byTest[id] = SG2.byTest[id] || []).push(t.code); }); }); if (location.hash === '#masters/signatories' && !SG2.edit) drawSigs(); }).catch(function () {});
      if (admin() && !SG2.staff) api('GET', '/api/l/signatories/staff').then(function (r) { SG2.staff = r.list; }).catch(function () { SG2.staff = []; });
      SG2.edit = null; drawSigs();
    });
  }
  function sgToggle(s, k, label) { return '<label class="row"><input type="checkbox" data-c="sgtog" data-k="' + k + '" data-id="' + esc(s.id) + '"' + (s[k] !== false ? ' checked' : '') + (admin() ? '' : ' disabled') + '> ' + label + '</label>'; }
  function drawSigs() {
    var m = SG2.msg; SG2.msg = null;
    var list = SG2.list, on = list.filter(function (s) { return s.active !== false && s.onReport !== false; }).length;
    L.app(tabs('signatories') + '<div class="card"><h2 style="margin-top:0">Lab personnel signatures</h2>' +
      '<p class="small muted">Who is printed at the bottom of each report. <b>Show on reports by default</b>: the person is put on every report of their departments (no department = every report) when it is approved — only while on duty, if duty hours are set. <b>Print signature image by default</b>: their signature picture prints above the line. A person linked to a NIKO staff account is also put on any report they entered or approved. On the order page and in Quick Report, “Signatures on this report” changes this for one report. A test with its own approvers (Test Setup → Approvers of this test) is signed by those instead of its department’s people.</p>' +
      '<div class="row">' + (admin() ? '<button class="btn" type="button" data-a="sg-add">Add person</button><button class="btn ghost" type="button" data-a="sg-import">Import from MediMaster</button>' : '') + '<span class="small muted">' + list.length + ' people · ' + on + ' shown on reports by default</span></div><div id="sgmsg">' + (m ? '<div class="alert ' + (m.kind || 'ok') + '">' + esc(m.text) + '</div>' : '') + '</div></div>' +
      (list.length ? list.map(function (s) {
        var off = s.active === false;
        return '<div class="item sg-card' + (off ? ' muted' : '') + '" data-id="' + esc(s.id) + '"><div class="row" style="justify-content:space-between;align-items:flex-start;gap:10px"><div style="min-width:0;flex:1 1 220px">' +
          '<div><span class="small muted">' + esc(s.order || '') + '.</span> <b>' + esc(s.name) + '</b> ' + chip(s.role === 'approved' ? 'verified' : s.role === 'verified' ? 'resulted' : 'running', roleLabel(s.role || roleFor(s.designation))) + (off ? ' ' + chip('cancelled', 'not active') : '') + '</div>' +
          '<div class="small">' + esc([s.qualification, s.designation, s.regNo ? 'Reg. no. ' + s.regNo : ''].filter(Boolean).join(' · ') || '—') + '</div>' +
          '<div class="small muted">' + esc([(s.depts || []).length ? 'Departments: ' + s.depts.join(', ') : 'All departments', s.dutyFrom && s.dutyTo ? 'Duty ' + s.dutyFrom + '–' + s.dutyTo : '', s.acctId ? 'Linked to a staff account' : '', s.email, s.note].filter(Boolean).join(' · ')) + '</div>' +
          (SG2.byTest[s.id] ? '<div class="small">Approver of the tests: <b>' + esc(SG2.byTest[s.id].join(', ')) + '</b></div>' : '') +
          '</div><div>' + sigImg(s) + '</div></div>' +
          '<div class="row small" style="margin-top:6px;gap:12px">' + sgToggle(s, 'onReport', 'Show on reports by default') + sgToggle(s, 'signDefault', 'Print signature image by default') + sgToggle(s, 'active', 'Active') +
          '<button class="btn sm ghost" type="button" data-a="sg-edit" data-id="' + esc(s.id) + '">' + (admin() ? 'Edit' : 'Open') + '</button></div></div>';
      }).join('') : '<div class="card muted">No one yet. Add the lab personnel, or import them from the copied MediMaster reports.</div>'));
  }
  function sgPut(list, after) {
    return api('PUT', '/api/l/masters/signatories', { value: list }).then(function (j) {
      SG2.list = j.value.map(function (s) { return Object.assign({}, s, { signature: s.signature ? { has: true, at: s.signature.at || '' } : null }); }).sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      api('GET', '/api/l/meta').then(function (mm) { S.meta = mm; }).catch(function () {});
      if (after) after(j);
    });
  }
  IN['ch:sgtog'] = function (el) {
    var id = el.getAttribute('data-id'), k = el.getAttribute('data-k');
    var list = SG2.list.map(function (s) { return s.id === id ? Object.assign({}, s, (function () { var o = {}; o[k] = el.checked; return o; })()) : s; });
    sgPut(list, function () { SG2.msg = { text: 'Saved.' }; drawSigs(); }).catch(fail($('#sgmsg')));
  };
  A['sg-add'] = function () { SG2.roleTouched = false; var max = SG2.list.reduce(function (n, s) { return Math.max(n, Number(s.order) || 0); }, 0); SG2.edit = { id: '', name: '', qualification: '', designation: '', regNo: '', email: '', note: '', order: max + 1, role: '', active: true, onReport: true, signDefault: true, acctId: '', dutyFrom: '', dutyTo: '', depts: [] }; drawSigEdit(); };
  A['sg-edit'] = function (el) { SG2.roleTouched = false; var s = SG2.list.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]; if (!s) return; SG2.edit = JSON.parse(JSON.stringify(s)); drawSigEdit(); };
  IN['ch:sgrole'] = function () { SG2.roleTouched = true; };
  A['sg-cancel'] = function () { SG2.edit = null; drawSigs(); };
  A['sg-import'] = function (el) {
    el.disabled = true;
    api('POST', '/api/l/signatories/import-mm', {}).then(function (r) {
      SG2.msg = { text: r.added.length ? 'Added ' + r.added.length + ' from MediMaster: ' + r.added.join(', ') + '.' + (r.skipped.length ? ' Already in the list: ' + r.skipped.join(', ') + '.' : '') : 'Everyone on the MediMaster reports is already in the list.' };
      mSigs();
    }).catch(function (e) { el.disabled = false; flash($('#sgmsg'), e.message); });
  };
  function drawSigEdit() {
    var s = SG2.edit, ro = admin() ? '' : ' disabled', f = function (k, label, type, extra) { return '<label class="f">' + label + '<input class="inp" data-sk="' + k + '"' + (type ? ' type="' + type + '"' : '') + ' value="' + esc(s[k] == null ? '' : s[k]) + '"' + (extra || '') + ro + '></label>'; };
    var cb = function (k, label) { return '<label class="row"><input type="checkbox" data-sk="' + k + '"' + (s[k] !== false ? ' checked' : '') + ro + '> ' + label + '</label>'; };
    var staff = SG2.staff || [], role = s.role || roleFor(s.designation);
    L.app(tabs('signatories') + '<div class="card"><h2 style="margin-top:0">' + (s.id ? esc(s.name) : 'Add a person') + '</h2>' +
      '<div class="grid g3">' + f('name', 'Name') + f('designation', 'Designation (e.g. Medical Lab Technologist)') + f('regNo', 'Registration no. (NHPC / NMC)') + f('qualification', 'Qualification') + f('email', 'Email', 'email') + f('order', 'Print order', 'number', ' min="0" step="1"') +
      '<label class="f">Role on the report<select class="inp" data-sk="role" data-c="sgrole"' + ro + '>' + ROLE_OPTS.map(function (o) { return opt(o[0], o[1], role); }).join('') + '</select></label>' +
      '<label class="f">NIKO staff account (optional)<select class="inp" data-sk="acctId"' + ro + '>' + opt('', '— not linked —', s.acctId || '') + staff.map(function (a) { return opt(a.id, a.name + (a.email && a.email !== a.name ? ' · ' + a.email : ''), s.acctId || ''); }).join('') + (s.acctId && !staff.some(function (a) { return a.id === s.acctId; }) ? opt(s.acctId, '(linked account)', s.acctId) : '') + '</select></label>' +
      f('note', 'Note') + f('dutyFrom', 'On duty from (optional)', 'time') + f('dutyTo', 'On duty to', 'time') + '</div>' +
      '<p class="small muted">Role: Technologist / Pathologist → Approved by, Technician → Verified by, Assistant → Performed by, as suggested from the designation; change it if needed. With duty hours, “show by default” puts the person only on reports approved in those hours (a night shift such as 20:00–08:00 works).</p>' +
      '<div class="row small" style="gap:14px">' + cb('onReport', '<b>Show on reports by default</b>') + cb('signDefault', '<b>Print signature image by default</b>') + cb('active', 'Active') + '</div>' +
      '<div class="small" style="margin-top:6px">Departments (none ticked = every report):</div><div class="row small">' + (S.meta.departments || []).map(function (d) { return '<label class="row"><input type="checkbox" data-sgdept="' + esc(d) + '"' + ((s.depts || []).indexOf(d) >= 0 ? ' checked' : '') + ro + '> ' + esc(d) + '</label>'; }).join(' ') + '</div>' +
      '<div id="sgmsg"></div>' +
      (admin() ? '<div class="row" style="margin-top:8px"><button class="btn" type="button" data-a="sg-save">Save</button><button class="btn ghost" type="button" data-a="sg-cancel">Back to the list</button>' + (s.id ? '<button class="btn ghost" type="button" data-a="sg-del" style="margin-left:auto">Remove ' + esc(s.name) + '…</button>' : '') + '</div>' : '<button class="btn ghost" type="button" data-a="sg-cancel">Back to the list</button>') + '</div>' +
      '<div class="card"><h2 style="margin-top:0">Signature picture</h2>' + (s.id ? '<div class="row" style="align-items:center;gap:12px"><div class="sg-prev">' + sigImg(s, 60) + '</div>' +
        (admin() ? '<label class="btn sm ghost" style="cursor:pointer">Upload PNG / JPG (up to 200 KB)<input type="file" accept="image/png,image/jpeg" data-c="sgfile" hidden></label>' : '') + '</div>' +
        (admin() ? '<p class="small muted">Or sign here with the mouse or a finger:</p><canvas class="sg-pad" data-sgpad width="600" height="180" style="width:100%;max-width:420px;height:auto;aspect-ratio:10/3;border:1px dashed #9aa9bd;border-radius:8px;background:#fff;touch-action:none;display:block"></canvas>' +
          '<div class="row" style="margin-top:6px"><button class="btn sm ghost" type="button" data-a="sg-padclear">Clear</button><button class="btn sm" type="button" data-a="sg-padsave">Save drawn signature</button></div>' : '') +
        '<div id="sgpmsg"></div>' : '<p class="small muted">Save the person first, then upload or draw the signature.</p>') + '</div>');
  }
  function readSigForm() {
    var s = Object.assign({}, SG2.edit);
    $$('[data-sk]').forEach(function (x) { var k = x.getAttribute('data-sk'); s[k] = x.type === 'checkbox' ? x.checked : x.value; });
    s.order = Number(s.order) || 0;
    if (!SG2.roleTouched && !SG2.edit.role) s.role = roleFor(s.designation); // not chosen: suggested from the designation
    s.depts = $$('[data-sgdept]').filter(function (x) { return x.checked; }).map(function (x) { return x.getAttribute('data-sgdept'); });
    return s;
  }
  A['sg-save'] = function () {
    var s = readSigForm();
    if (String(s.name || '').trim().length < 2) return flash($('#sgmsg'), 'Write the person’s name.');
    var list = s.id ? SG2.list.map(function (x) { return x.id === s.id ? s : x; }) : SG2.list.concat([s]);
    var before = SG2.list.map(function (x) { return x.id; });
    sgPut(list, function (j) {
      var mine = s.id ? s.id : (j.value.filter(function (x) { return before.indexOf(x.id) < 0; }).pop() || {}).id;
      var saved = SG2.list.filter(function (x) { return x.id === mine; })[0];
      if (saved && !s.id) { SG2.edit = JSON.parse(JSON.stringify(saved)); drawSigEdit(); flash($('#sgmsg'), 'Saved. Now upload or draw the signature.', 'ok'); }
      else { SG2.edit = null; SG2.msg = { text: 'Saved ' + s.name + '.' }; drawSigs(); }
    }).catch(fail($('#sgmsg')));
  };
  A['sg-del'] = function () {
    var s = SG2.edit; if (!s || !confirm('Remove ' + s.name + ' from the signature list? Reports already printed are not changed; new reports no longer show this person.')) return;
    sgPut(SG2.list.filter(function (x) { return x.id !== s.id; }), function () { SG2.edit = null; SG2.msg = { text: 'Removed ' + s.name + '.' }; drawSigs(); }).catch(fail($('#sgmsg')));
  };
  function sgUpload(blob, name) {
    var s = SG2.edit, fd = new FormData(); fd.append('file', blob, name);
    return api('POST', '/api/l/signatories/' + encodeURIComponent(s.id) + '/signature', fd).then(function () {
      return api('GET', '/api/l/masters').then(function (m) {
        S.mm = m; SG2.list = m.signatories.slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
        var cur = SG2.list.filter(function (x) { return x.id === s.id; })[0]; if (cur) { SG2.edit = Object.assign(readSigForm(), { signature: cur.signature }); }
        drawSigEdit(); flash($('#sgpmsg'), 'Signature saved.', 'ok');
      });
    }).catch(fail($('#sgpmsg')));
  }
  IN['ch:sgfile'] = function (el) {
    var f = el.files[0]; if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type)) return flash($('#sgpmsg'), 'Choose a PNG or JPG picture.');
    if (f.size > 200 * 1024) return flash($('#sgpmsg'), 'The picture is over 200 KB. Crop it to the signature and save it smaller.');
    sgUpload(f, f.name);
  };
  // the draw pad: pointer strokes on a 600 × 180 canvas, saved as a PNG through the same upload
  var PAD = { down: false, drawn: false, last: null };
  function padPt(c, e) { var r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height }; }
  document.addEventListener('pointerdown', function (e) {
    var c = e.target; if (!c || !c.hasAttribute || !c.hasAttribute('data-sgpad')) return;
    e.preventDefault(); PAD.down = true; PAD.last = padPt(c, e); if (c.setPointerCapture) try { c.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  });
  document.addEventListener('pointermove', function (e) {
    var c = e.target; if (!PAD.down || !c || !c.hasAttribute || !c.hasAttribute('data-sgpad')) return;
    var g = c.getContext('2d'), p = padPt(c, e);
    g.strokeStyle = '#0b2a6f'; g.lineWidth = 3.2; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(PAD.last.x, PAD.last.y); g.lineTo(p.x, p.y); g.stroke(); PAD.last = p; PAD.drawn = true;
  });
  document.addEventListener('pointerup', function () { PAD.down = false; });
  document.addEventListener('pointercancel', function () { PAD.down = false; });
  A['sg-padclear'] = function () { var c = $('[data-sgpad]'); if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height); PAD.drawn = false; };
  A['sg-padsave'] = function () {
    var c = $('[data-sgpad]'); if (!c) return;
    if (!PAD.drawn) return flash($('#sgpmsg'), 'Sign in the box first.');
    c.toBlob(function (b) { if (b) { PAD.drawn = false; sgUpload(b, 'signature.png'); } }, 'image/png');
  };

  // ------------------------------------------------------------- settings
  function mSettings() {
    var s = S.meta.settings, cb = function (k, l) { return '<label class="row"><input type="checkbox" data-st="' + k + '"' + (s[k] ? ' checked' : '') + '> ' + l + '</label>'; };
    L.app(tabs('settings') + '<div class="card grid">' + cb('letterhead', 'Print the hospital letterhead (off = plain paper for pre-printed stationery)') + cb('showQr', 'QR code to the verification page') + cb('showMethod', 'Method column') + cb('allowSelfVerify', 'Allow the same person to complete and verify (only with both roles)') + cb('sendToDoctor', 'Tell our referring doctor when a report is ready') +
      '<div class="grid g4"><label class="f">Top margin (mm, plain paper)<input class="inp" data-st="marginTop" value="' + esc(s.marginTop) + '"></label><label class="f">Bottom margin (mm)<input class="inp" data-st="marginBottom" value="' + esc(s.marginBottom) + '"></label><label class="f">Report links valid (days)<input class="inp" data-st="linkDays" value="' + esc(s.linkDays) + '"></label><label class="f">QC before verifying<select class="inp" data-st="qcGate">' + opt('off', 'Off', s.qcGate) + opt('warn', 'Warn', s.qcGate) + opt('block', 'Block', s.qcGate) + '</select></label></div>' +
      '<label class="f">Footer note<input class="inp" data-st="footerNote" value="' + esc(s.footerNote) + '"></label><div id="stmsg"></div>' + (admin() ? '<div><button class="btn" type="button" data-a="st-save">Save</button></div>' : '') + '</div>');
  }
  A['st-save'] = function () { var v = {}; $$('[data-st]').forEach(function (x) { v[x.getAttribute('data-st')] = x.type === 'checkbox' ? x.checked : x.value; }); putMaster('settings', v, $('#stmsg')); };

  // --------------------------------------------------------- import / export
  function mCsv() {
    L.app(tabs('csv') + '<div class="card"><h2>Export</h2><p>One row per reference range, with every test and parameter. Open it in Excel, edit, and import it back.</p><a class="btn blue" href="/api/l/tests.csv">Download lab-tests.csv</a></div>' +
      (admin() ? '<div class="card"><h2>Import</h2><p class="small">Tests are matched by code, parameters by code; the ranges of each parameter in the file replace the old ones. Prices update the billing price list.</p><input type="file" accept=".csv,text/csv" data-c="csvfile" class="inp"><div id="csvmsg"></div></div>' : ''));
  }
  IN['ch:csvfile'] = function (el) {
    var f = el.files[0]; if (!f) return; var r = new FileReader();
    r.onload = function () { api('POST', '/api/l/tests/import', { csv: String(r.result) }).then(function (j) { flash($('#csvmsg'), 'Added ' + j.added + ', updated ' + j.updated + (j.errors.length ? '. Problems: ' + j.errors.join(' · ') : ''), j.errors.length ? 'warn' : 'ok'); api('GET', '/api/l/meta').then(function (m) { S.meta = m; }); }).catch(fail($('#csvmsg'))); };
    r.readAsText(f);
  };
  function mPrices() {
    L.app(tabs('prices') + '<div class="card"><div class="grid g4"><label class="f">Department<select class="inp" id="bpd">' + opt('', 'All') + S.meta.departments.map(function (d) { return opt(d, d); }).join('') + '</select></label><label class="f">Change %<input class="inp" id="bpp" placeholder="e.g. 10 or -5"></label><label class="f">or Rs<input class="inp" id="bpa"></label><label class="f">Round to<select class="inp" id="bpr">' + opt(1, 'Rs 1') + opt(5, 'Rs 5') + opt(10, 'Rs 10', 10) + '</select></label></div><div class="row" style="margin-top:8px"><button class="btn ghost" type="button" data-a="bp-go">Preview</button>' + (admin() ? '<button class="btn" type="button" data-a="bp-go" data-apply="1">Apply</button>' : '') + '</div><div id="bpmsg"></div></div>');
  }
  A['bp-go'] = function (el) {
    var b = { dept: $('#bpd').value, pct: $('#bpp').value, amount: $('#bpa').value, round: $('#bpr').value, apply: !!el.getAttribute('data-apply') };
    if (b.apply && !confirm('Change these prices now? The billing price list changes too.')) return;
    api('POST', '/api/l/prices/bulk', b).then(function (j) {
      if (j.preview) $('#bpmsg').innerHTML = '<div class="tw"><table class="t"><tr><th>Code</th><th>Test</th><th>Now</th><th>New</th></tr>' + j.preview.map(function (x) { return '<tr><td>' + esc(x.code) + '</td><td>' + esc(x.name) + '</td><td>' + money(x.was) + '</td><td><b>' + money(x.to) + '</b></td></tr>'; }).join('') + '</table></div>';
      else { flash($('#bpmsg'), j.changed + ' prices changed', 'ok'); api('GET', '/api/l/meta').then(function (m) { S.meta = m; }); }
    }).catch(fail($('#bpmsg')));
  };

  // --------------------------------------------------------------- analyzers
  V.analyzers = function (parts) {
    L.loading();
    api('GET', '/api/l/analyzers').then(function (list) {
      S.anz = list; var cur = list.filter(function (x) { return x.id === parts[0]; })[0];
      L.app('<h1>Analyzers</h1><div class="split"><div><div class="card"><h2>Import results</h2><p class="small muted">Paste or open the file the analyzer (or its software) exported — ASTM E1394, HL7 ORU^R01 or CSV. Values go in as <b>resulted</b>; a person verifies them.</p>' +
        '<div class="grid g2"><label class="f">Analyzer<select class="inp" id="imA">' + list.map(function (x) { return opt(x.id, x.name, cur ? cur.id : ''); }).join('') + '</select></label><label class="f">Format<select class="inp" id="imK">' + opt('auto', 'Detect') + opt('astm', 'ASTM') + opt('hl7', 'HL7') + opt('csv', 'CSV') + '</select></label></div>' +
        '<textarea class="inp mono" id="imT" rows="7" placeholder="Paste here"></textarea><input type="file" data-c="imfile" class="inp"><div class="row" style="margin-top:6px"><button class="btn ghost" type="button" data-a="im-go">Preview</button><button class="btn" type="button" data-a="im-go" data-apply="1">Apply</button></div><div id="immsg"></div></div></div>' +
        '<div>' + list.map(function (x) { return '<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">' + esc(x.name) + '</h2>' + chip(x.active ? 'ok' : 'cancelled', x.active ? 'on' : 'off') + '</div><p class="small">' + esc(x.model || '') + ' · ' + esc(x.protocol.toUpperCase()) + ' · ' + x.codeMap.length + ' codes mapped · last seen ' + esc(x.lastSeen ? L.when(x.lastSeen) : 'never') + ' · ' + x.received + ' messages</p><div class="row"><button class="btn sm ghost" type="button" data-go="analyzers/' + esc(x.id) + '">Code map</button>' + (admin() ? '<button class="btn sm ghost" type="button" data-a="an-token" data-id="' + esc(x.id) + '">New machine token</button>' : '') + '</div></div>'; }).join('') +
        (admin() ? '<div class="card"><h2>Add an analyzer</h2><div class="grid g3"><input class="inp" id="anN" placeholder="Name (e.g. Sysmex XN-350)"><input class="inp" id="anM" placeholder="Model / serial"><select class="inp" id="anP">' + opt('astm', 'ASTM') + opt('hl7', 'HL7') + opt('csv', 'CSV') + '</select></div><div id="anmsg"></div><button class="btn" type="button" data-a="an-add">Add</button></div>' : '') + '</div></div>' +
        (cur ? codeMap(cur) : ''));
    }).catch(fail($('#app')));
  };
  function codeMap(x) {
    var rows = x.codeMap.concat([{ code: '', test: '', param: '' }, { code: '', test: '', param: '' }]);
    return '<div class="card"><h2>Code map · ' + esc(x.name) + '</h2><p class="small">Each code the analyzer sends → our test and parameter. Every code must be mapped and tried with the real machine (and a known sample) before patients’ results are imported.</p><div class="tw"><table class="rg"><tr><th>Analyzer code</th><th>Our test</th><th>Parameter</th></tr>' + rows.map(function (m, i) {
      var t = S.meta.tests.filter(function (y) { return y.code === m.test; })[0];
      return '<tr data-cm="' + i + '"><td><input data-k="code" value="' + esc(m.code) + '"></td><td><select data-k="test" data-c="cmtest">' + opt('', '—') + S.meta.tests.filter(function (y) { return y.layout === 'table'; }).map(function (y) { return opt(y.code, y.code + ' · ' + y.name, m.test); }).join('') + '</select></td><td><select data-k="param">' + opt('', '—') + (t ? t.params.filter(function (p) { return p.type !== 'formula'; }).map(function (p) { return opt(p.code, p.code + ' · ' + p.name, m.param); }).join('') : '') + '</select></td></tr>';
    }).join('') + '</table></div><div id="cmmsg"></div>' + (admin() ? '<div class="row"><button class="btn" type="button" data-a="cm-save" data-id="' + esc(x.id) + '">Save map</button><button class="btn ghost" type="button" data-a="cm-more" data-id="' + esc(x.id) + '">More rows</button></div>' : '') + '</div>';
  }
  function readMap() { return $$('[data-cm]').map(function (tr) { var m = {}; $$('[data-k]', tr).forEach(function (el) { m[el.getAttribute('data-k')] = el.value; }); return m; }).filter(function (m) { return m.code && m.test && m.param; }); }
  IN['ch:cmtest'] = function (el) { var tr = el.closest('tr'), t = S.meta.tests.filter(function (y) { return y.code === el.value; })[0]; $('[data-k=param]', tr).innerHTML = opt('', '—') + (t ? t.params.filter(function (p) { return p.type !== 'formula'; }).map(function (p) { return opt(p.code, p.code + ' · ' + p.name); }).join('') : ''); };
  A['cm-more'] = function (el) { var x = S.anz.filter(function (y) { return y.id === el.getAttribute('data-id'); })[0]; x.codeMap = readMap(); for (var i = 0; i < 5; i++) x.codeMap.push({ code: '', test: '', param: '' }); var box = el.closest('.card'); box.outerHTML = codeMap(x); };
  A['cm-save'] = function (el) { api('PUT', '/api/l/analyzers/' + el.getAttribute('data-id'), { codeMap: readMap() }).then(function () { flash($('#cmmsg'), 'Saved', 'ok'); }).catch(fail($('#cmmsg'))); };
  A['an-add'] = function () { api('POST', '/api/l/analyzers', { name: $('#anN').value, model: $('#anM').value, protocol: $('#anP').value }).then(function (j) { alert('Machine token for ' + j.analyzer.name + ' (shown once — put it in the bridge settings):\n\n' + j.token); L.go('analyzers/' + j.analyzer.id); }).catch(fail($('#anmsg'))); };
  A['an-token'] = function (el) { if (!confirm('Make a new token? The old one stops working at once.')) return; api('POST', '/api/l/analyzers/' + el.getAttribute('data-id') + '/token', {}).then(function (j) { alert('New machine token (shown once):\n\n' + j.token); }).catch(fail()); };
  IN['ch:imfile'] = function (el) { var r = new FileReader(); r.onload = function () { $('#imT').value = String(r.result); }; if (el.files[0]) r.readAsText(el.files[0]); };
  A['im-go'] = function (el) {
    var apply = !!el.getAttribute('data-apply');
    api('POST', '/api/l/analyzer/import', { analyzerId: $('#imA').value, kind: $('#imK').value, text: $('#imT').value, apply: apply }).then(function (j) {
      var st = { ok: 'ready', 'no-sample': 'sample not found', 'no-map': 'code not mapped', 'not-ordered': 'test not ordered', locked: 'already verified' };
      $('#immsg').innerHTML = (apply ? '<div class="alert ok">' + j.applied + ' values saved as resulted — verify them in the worklist.</div>' : '<div class="alert">' + esc(j.kind.toUpperCase()) + ': ' + j.ok + ' of ' + j.rows.length + ' values ready.</div>') + (j.errors.length ? '<div class="alert warn">' + esc(j.errors.join(' · ')) + '</div>' : '') +
        '<div class="tw"><table class="t small"><tr><th>Sample</th><th>Patient</th><th>Code</th><th>→</th><th>Value</th><th></th></tr>' + j.rows.map(function (r) { return '<tr class="' + (r.status === 'ok' ? '' : 'dim') + '"><td class="mono">' + esc(r.sampleId) + '</td><td>' + esc(r.patient || '') + '</td><td>' + esc(r.code) + '</td><td>' + esc(r.test ? r.test + '/' + r.param : '') + '</td><td><b>' + esc(r.value) + '</b> ' + esc(r.unit || '') + '</td><td>' + esc(st[r.status] || r.status) + '</td></tr>'; }).join('') + '</table></div>';
    }).catch(fail($('#immsg')));
  };
}());
