/* NIKO Hospital — lab portal, part 8: what MediMaster's Print Design, Perform Report ticks, Reference templates,
   Combined Report and "PDF as the report" did, each behind its own feature switch:
     labPad        print designs (with letterhead / pre-printed pad) chosen next to every print button. Printing uses
                   the lab's print design (default: the pre-printed pad, no hospital header); viewing and sending always
                   have the letterhead. A computer remembers a pad design picked here (localStorage); picking the
                   letterhead for an odd print lasts until the page is reloaded. "Print designs" screen for the lab
                   admin with a page diagram, the calibration page, a sample report and "Use MediMaster's margins".
     labRowCtl     "On report" tick per row, "Start on a new page" and "Leave comments off the report" per test, on the
                   order page and in Quick Report.
     labCombined   "Combined report…" on the order page: pick the patient's approved orders, one PDF.
     labPdfReport  upload a PDF to a test as its report (order page).
     labFindings   "Insert a template…" menu per test (order page and Quick Report), ".code" + Tab, and the
                   "Finding templates" screen for the lab admin.
   Works through the hooks lab.js (NikoLab.H) and lab7.js (NikoLab.quickOrder) call. No inline scripts or handlers. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, H = L.H, esc = L.esc, opt = L.opt, api = L.api, flash = L.flash, has = L.has;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function on(id) { return !NF || NF.on(id); }
  var lab = function () { return !!(S.me && S.me.lab); };
  var admin = function () { return lab() && has('lab-admin'); };
  var DONE = ['verified', 'sent'];
  var P = { designs: null, loading: null, findings: null, floading: null, pick: '' };
  var KEY = 'niko.lab.printDesign';

  // ================================================================ print designs (labPad)
  function loadDesigns(force) {
    if (P.designs && !force) return Promise.resolve(P.designs);
    if (!P.loading || force) {
      P.loading = api('GET', '/api/l/pad/designs').then(function (d) { P.designs = d; fillSelects(); return d; }, function () { P.loading = null; return null; });
    }
    return P.loading;
  }
  function stored() { try { return localStorage.getItem(KEY) || ''; } catch (_) { return ''; } }
  function byId(id) { var d = P.designs; return d ? d.list.filter(function (x) { return x.id === id; })[0] : null; }
  // the design a print uses: one picked on this page, else this computer's pad design, else the lab's print design
  function current() {
    var d = P.designs; if (!d) return '';
    if (P.pick && byId(P.pick)) return P.pick;
    var v = byId(stored());
    return v && !v.letterhead ? v.id : d.printDesign || d['default'];
  }
  function designOptions() {
    var d = P.designs; if (!d) return '<option value="">Loading…</option>';
    var cur = current(), pd = d.printDesign || d['default'];
    return d.list.map(function (x) { return opt(x.id, x.name + (x.id === pd ? ' (lab’s print design)' : ''), cur); }).join('');
  }
  function fillSelects() { $$('select[data-c=pdesign]').forEach(function (el) { el.innerHTML = designOptions(); }); }
  // bare: only the select (Quick Report puts its own label next to it); every select stays in step with the others
  H.designSelect = function (bare) {
    if (!on('labPad') || !lab()) return '';
    loadDesigns();
    if (bare) return '<select class="inp pd-sel" data-c="pdesign" data-feature="labPad" aria-label="Print design" title="How Print puts the report on paper. Viewing and sending always have the letterhead.">' + designOptions() + '</select>';
    return '<label class="pd-pick small" data-feature="labPad" title="How Print puts the report on paper (the pre-printed pad: no hospital header). Viewing and sending always have the letterhead.">Print design <select class="inp" data-c="pdesign">' + designOptions() + '</select></label>';
  };
  IN['ch:pdesign'] = function (t) {
    var x = byId(t.value);
    P.pick = t.value;
    // a pad design is remembered on this computer; the letterhead is for an odd print and is not
    try { if (x && !x.letterhead) localStorage.setItem(KEY, t.value); } catch (_) { /* private window: the choice lasts until the page is closed */ }
    $$('select[data-c=pdesign]').forEach(function (el) { el.value = t.value; });
  };
  // A PRINT url: ?print=1 (the server uses the lab's print design) and the design picked here
  H.withDesign = function (u) {
    u = u + (u.indexOf('?') >= 0 ? '&' : '?') + 'print=1';
    if (!on('labPad')) return u;
    var c = current();
    return c ? u + '&design=' + encodeURIComponent(c) : u;
  };
  H.printUrl = H.withDesign;
  // links that print a report (print list, old reports): the design is added when they are clicked
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-design-link]'); if (!a) return;
    a.href = H.withDesign(a.getAttribute('data-design-link'));
  }, true);

  // the order page's print buttons
  H.printBtns = function (o) {
    var done = o.items.some(function (i) { return i.locked; });
    // the Print / Approve & print button itself comes from the print path (lab7.js L.printButton) when it is there
    return (done ? (L.printButton ? '' : '<button class="btn sm blue" type="button" data-a="pdf" title="Print on the lab’s pre-printed pad (no hospital header)">Print report</button>') + '<button class="btn sm ghost" type="button" data-a="pdf-view" title="Open the report with the hospital letterhead, as the patient and doctors get it">View report</button>' : '') +
      H.designSelect();
  };
  // the order page's less-used print buttons, for its "More" menu (lab.js)
  H.printMore = function (o) {
    var done = o.items.some(function (i) { return i.locked; });
    return done ? (on('labPad') ? '' : '<button class="btn sm ghost" type="button" data-a="pdf-plain" role="menuitem">Plain paper</button>') +
      (on('labCombined') ? '<button class="btn sm ghost" type="button" data-a="cmb-open" data-feature="labCombined" role="menuitem">Combined report…</button>' : '') : '';
  };
  H.orderBox = function () { return '<div id="cmbBox"></div>'; };

  // ---------------------------------------------------------------- the Print designs screen (lab admin)
  var X = { list: null, def: '', sel: '', dirty: false, show: 'cal', msg: null, caps: { top: 100, bottom: 100, left: 50, right: 50, gap: 30 }, mm: [], mmInfo: null };
  L.NAV.push({ k: 'designs', label: 'Print designs', show: function () { return admin() && on('labPad'); } });
  V.designs = function () {
    L.loading();
    loadDesigns(true).then(function (d) {
      if (!d) return L.app('<div class="card alert err">The print designs could not be loaded. <button class="btn sm ghost" type="button" data-a="reload">Try again</button></div>');
      X.list = d.list.map(function (x) { return Object.assign({}, x); }); X.def = d.printDesign || d['default']; X.caps = Object.assign({ gap: 30 }, d.caps); X.mm = d.mmDesigns || []; X.dirty = false;
      if (!X.list.some(function (x) { return x.id === X.sel; })) X.sel = (X.list.filter(function (x) { return !x.letterhead; })[0] || X.list[0]).id;
      drawDesigns();
    });
  };
  function sel() { return X.list.filter(function (x) { return x.id === X.sel; })[0]; }
  function summary(x) { return (x.letterhead ? 'Hospital letterhead printed at the top' : 'Blank space: top ' + x.top + ' mm, bottom ' + x.bottom + ' mm, left ' + x.left + ' mm, right ' + x.right + ' mm') + (x.testGap || x.deptGap ? ' · ' + (x.testGap || 0) + ' mm between tests' + (x.deptGap ? ', +' + x.deptGap + ' mm between departments' : '') : '') + (x.deptPage === false ? ' · departments run on' : ' · each department on a new page'); }
  // the live line under "Space between tests": what the numbers do on paper
  function gapHint(d) {
    var t = Number(d.testGap) || 0, g = Number(d.deptGap) || 0;
    return 'e.g. the blank space between CBC and CRP: ' + (t ? t + ' mm (about ' + (t / 10).toFixed(1) + ' cm) of extra space' : 'none extra, as reports have always printed') +
      (g ? '; where a new department starts (Haematology → Biochemistry) ' + (t + g) + ' mm in all' : '') + '.';
  }
  var FONT = [['0', 'As in Lab settings'], ['0.9', 'Smaller'], ['0.95', 'A little smaller'], ['1.05', 'A little larger'], ['1.1', 'Larger']];
  function drawDesigns() {
    var d = sel(), m = X.msg; X.msg = null;
    var list = '<div class="card"><h2>Designs</h2><p class="small">Printing is on the lab’s letter pad, which already has the hospital letterhead printed on it: <b>Print</b> leaves the header off and keeps the pad’s blank space. Viewing on screen and sending (WhatsApp, email, SMS links, the patient’s and doctors’ copies) always has the hospital letterhead.</p>' +
      '<p class="small muted">Tick the design used when printing. Staff can still pick another next to a Print button for an odd case; a pad design they pick is remembered on that computer.</p>' +
      '<div class="pd-list" role="radiogroup" aria-label="Designs">' + X.list.map(function (x) {
        var view = x.id === 'letterhead';
        return '<div class="pd-item' + (x.id === X.sel ? ' sel' : '') + '"><button type="button" class="pd-name" data-a="pd-pick" data-id="' + esc(x.id) + '" aria-pressed="' + (x.id === X.sel) + '"><b>' + esc(x.name) + '</b><span class="small muted">' + esc(summary(x)) + (x.fontScale ? ' · font ' + esc((FONT.filter(function (f) { return Number(f[0]) === x.fontScale; })[0] || ['', x.fontScale])[1].toLowerCase()) : '') + '</span>' +
          (view ? '<span class="chip pd-use">Used when viewing or sending (always with letterhead)</span>' : '') + (x.id === X.def ? '<span class="chip pd-use pd-print">Used when printing</span>' : '') + '</button>' +
          '<label class="small pd-def"><input type="radio" name="pd-default" data-c="pd-default" value="' + esc(x.id) + '"' + (x.id === X.def ? ' checked' : '') + '> Used when printing</label></div>';
      }).join('') + '</div><div class="row" style="margin-top:8px"><button class="btn ghost sm" type="button" data-a="pd-add">Add a design</button></div>' +
      (X.mm.length ? '<p class="small muted" style="margin-top:8px">MediMaster had: ' + esc(X.mm.join(', ')) + '. Its “Without letterhead” design is rebuilt here as the pre-printed pad design; “Use MediMaster’s margins” reads its top and bottom gaps from its HTML.</p>' : '') + '</div>';
    var cap = function (k) { return X.caps[k]; };
    var num = function (k, label) { return '<label class="f">' + label + ' <span class="small muted">(0–' + cap(k) + ' mm)</span><input class="inp" type="number" min="0" max="' + cap(k) + '" step="0.5" name="' + k + '" data-c="pd-f" value="' + esc(d[k]) + '"' + (d.letterhead ? ' disabled' : '') + '></label>'; };
    var gapNum = function (k, label) { return '<label class="f">' + label + ' (mm) <span class="small muted">(0–' + cap('gap') + ' mm, 0 = as now)</span><input class="inp" type="number" min="0" max="' + cap('gap') + '" step="0.5" name="' + k + '" data-c="pd-f" value="' + esc(d[k] || 0) + '" aria-describedby="pdGapHint"></label>'; };
    var form = '<form class="card grid" data-form="pd-save" autocomplete="off"><h2>' + esc(d.name) + (d.builtIn ? ' <span class="chip">built in</span>' : '') + '</h2>' +
      '<label class="f">Name<input class="inp" name="name" data-c="pd-f" maxlength="60" value="' + esc(d.name) + '" required></label>' +
      '<fieldset class="pd-kind"><legend class="small">What is printed at the top</legend>' +
      '<label class="row small"><input type="radio" name="letterhead" value="1" data-c="pd-f"' + (d.letterhead ? ' checked' : '') + (d.builtIn ? ' disabled' : '') + '> The hospital letterhead (plain A4 paper)</label>' +
      '<label class="row small"><input type="radio" name="letterhead" value="0" data-c="pd-f"' + (!d.letterhead ? ' checked' : '') + (d.builtIn ? ' disabled' : '') + '> Nothing: the paper is the lab’s pre-printed letter pad</label></fieldset>' +
      (d.letterhead ? '<p class="small muted">With the letterhead the page is used as usual. Margins are for the pre-printed pad.</p>' :
        '<p class="small">Blank space to leave for what is already printed on the pad. Print the calibration page on the real pad to measure it.</p>') +
      '<div class="grid g2">' + num('top', 'Top blank space') + num('bottom', 'Bottom blank space') + num('left', 'Left') + num('right', 'Right') + '</div>' +
      '<label class="f">Font size<select class="inp" name="fontScale" data-c="pd-f">' + FONT.map(function (f) { return opt(f[0], f[1], String(d.fontScale || 0)); }).join('') + '</select></label>' +
      '<div class="grid g2">' + gapNum('testGap', 'Space between tests') + gapNum('deptGap', 'Space between departments') + '</div>' +
      '<p class="small muted" id="pdGapHint" aria-live="polite">' + esc(gapHint(d)) + '</p>' +
      '<p class="small muted">MediMaster’s own spacing between tests cannot be read from its print designs (they are DevExpress report files), so it was not copied: set it here if you want more room.</p>' +
      '<label class="row small"><input type="checkbox" name="deptPage" data-c="pd-f"' + (d.deptPage !== false ? ' checked' : '') + '> Start each department on a new page (Haematology, Biochemistry, Serology … each with the patient details, signatures and footer note, as MediMaster printed)</label>' +
      '<div class="msg" id="pdmsg">' + (m ? '<div class="alert ' + (m.kind || 'ok') + '">' + esc(m.text) + '</div>' : '') + '</div>' +
      (!d.letterhead && X.mm.length ? '<div class="row"><button class="btn ghost" type="button" data-a="pd-mm" title="Fill the blank space with the margins of MediMaster’s “Without LetterHead” design; check and save">Use MediMaster’s margins</button></div>' : '') +
      mmBox() +
      '<div class="row"><button class="btn" type="submit">Save designs</button>' +
      '<button class="btn ghost" type="button" data-a="pd-cal">Print calibration page</button>' +
      (!d.builtIn ? '<button class="btn ghost red" type="button" data-a="pd-del">Remove this design</button>' : '') + '</div>' +
      '<p class="small muted" id="pddirty"' + (X.dirty ? '' : ' hidden') + '>Not saved yet. The calibration page and the preview already use what you typed.</p></form>';
    var right = '<div class="card"><h2>The page</h2><div class="pd-diagram" id="pdDiag">' + diagram(d) + '</div></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Preview</h2><div class="seg" role="group" aria-label="What to preview">' +
      '<button type="button" class="btn sm ' + (X.show === 'cal' ? '' : 'ghost') + '" data-a="pd-show" data-k="cal" aria-pressed="' + (X.show === 'cal') + '">Calibration page</button>' +
      '<button type="button" class="btn sm ' + (X.show === 'rep' ? '' : 'ghost') + '" data-a="pd-show" data-k="rep" aria-pressed="' + (X.show === 'rep') + '">Sample report</button></div></div>' +
      '<iframe id="pdPrev" title="Preview of the design" class="pd-frame"></iframe></div>';
    L.app('<h1>Print designs <span class="small muted">print on the pre-printed pad, view and send with the letterhead</span></h1><div class="split"><div>' + list + form + '</div><div>' + right + '</div></div>');
    preview();
  }
  // A small A4 picture of the design: the blank pad areas shaded, the report box outlined
  function diagram(d) {
    var W = 210, Hh = 297, s = 1.25;
    var x0 = d.letterhead ? 15 : d.left, x1 = W - (d.letterhead ? 15 : d.right), y0 = d.letterhead ? 12 : d.top, y1 = Hh - (d.letterhead ? 12 : d.bottom);
    var box = x1 > x0 && y1 > y0;
    return '<svg viewBox="-2 -2 ' + (W + 4) + ' ' + (Hh + 4) + '" width="' + Math.round(W * s) + '" height="' + Math.round(Hh * s) + '" role="img" aria-label="' + esc(d.letterhead ? 'A4 page with the hospital letterhead at the top' : 'A4 pad: blank space top ' + d.top + ' mm, bottom ' + d.bottom + ' mm, left ' + d.left + ' mm, right ' + d.right + ' mm') + '">' +
      '<rect x="0" y="0" width="' + W + '" height="' + Hh + '" fill="#fff" stroke="#9aa8bb" stroke-width=".8"/>' +
      (d.letterhead ? '<rect x="15" y="10" width="180" height="22" fill="#dbe7f7"/><text x="105" y="24" font-size="7" text-anchor="middle" fill="#1f5fae">Hospital letterhead</text>' :
        '<rect x="0" y="0" width="' + W + '" height="' + y0 + '" fill="#e9eef6"/><rect x="0" y="' + y1 + '" width="' + W + '" height="' + (Hh - y1) + '" fill="#e9eef6"/>' +
        (y0 > 10 ? '<text x="105" y="' + (y0 / 2 + 2.5) + '" font-size="7" text-anchor="middle" fill="#44526a">Pad header (' + esc(d.top) + ' mm)</text>' : '') +
        (Hh - y1 > 10 ? '<text x="105" y="' + ((y1 + Hh) / 2 + 2.5) + '" font-size="7" text-anchor="middle" fill="#44526a">Pad footer (' + esc(d.bottom) + ' mm)</text>' : '')) +
      (box ? '<rect x="' + x0 + '" y="' + y0 + '" width="' + (x1 - x0) + '" height="' + (y1 - y0) + '" fill="none" stroke="#b42318" stroke-width=".8" stroke-dasharray="3 2"/>' +
        [0, 1, 2, 3, 4, 5, 6, 7].map(function (k) { var yy = y0 + 14 + k * 9; return yy < y1 - 6 ? '<rect x="' + (x0 + 6) + '" y="' + yy + '" width="' + Math.max(10, (x1 - x0 - 12) * (k % 3 === 0 ? 0.5 : 0.85)) + '" height="3" fill="#c9d5e6"/>' : ''; }).join('') +
        '<text x="' + ((x0 + x1) / 2) + '" y="' + (y0 + 9) + '" font-size="6.5" text-anchor="middle" fill="#b42318">The report prints here</text>' : '<text x="105" y="150" font-size="8" text-anchor="middle" fill="#b42318">No room left: make the margins smaller</text>') + '</svg>';
  }
  function asQuery(d) { return encodeURIComponent(JSON.stringify({ id: d.id, name: d.name, letterhead: d.letterhead, top: d.top, bottom: d.bottom, left: d.left, right: d.right, fontScale: d.fontScale, testGap: d.testGap || 0, deptGap: d.deptGap || 0, deptPage: d.deptPage !== false })); }
  var pvT = null;
  function preview() {
    clearTimeout(pvT);
    pvT = setTimeout(function () {
      var fr = $('#pdPrev'), d = sel(); if (!fr || !d) return;
      fr.src = (X.show === 'cal' ? '/api/l/pad/calibration.pdf?d=' : '/api/l/pad/preview.pdf?d=') + asQuery(d) + '#toolbar=0&view=FitH';
    }, 400);
  }
  IN['pd-f'] = function (t) {
    var d = sel(), k = t.name;
    if (k === 'name') d.name = t.value;
    else if (k === 'letterhead') { d.letterhead = t.value === '1'; X.dirty = true; return drawDesigns(); }
    else if (k === 'fontScale') d.fontScale = Number(t.value) || 0;
    else if (k === 'deptPage') d.deptPage = !!t.checked;
    else if (k === 'testGap' || k === 'deptGap') { d[k] = Math.max(0, Math.min(X.caps.gap || 30, Math.round((Number(t.value) || 0) * 2) / 2)); var gh = $('#pdGapHint'); if (gh) gh.textContent = gapHint(d);
      var raw = Number(t.value), pm = $('#pdmsg');
      if (pm) pm.innerHTML = t.value !== '' && (!isFinite(raw) || raw < 0 || raw > (X.caps.gap || 30)) ? '<div class="alert warn">' + esc((k === 'testGap' ? 'Space between tests' : 'Space between departments') + ' is 0–' + (X.caps.gap || 30) + ' mm: ' + d[k] + ' mm will be saved.') + '</div>' : ''; }
    else { var v = Math.max(0, Math.min(X.caps[k], Number(t.value) || 0)); d[k] = v; }
    X.dirty = true; var dd = $('#pddirty'); if (dd) dd.hidden = false;
    var g = $('#pdDiag'); if (g) g.innerHTML = diagram(d);
    if (k !== 'name') preview();
  };
  IN['ch:pd-f'] = IN['pd-f'];
  IN['ch:pd-default'] = function (t) { X.def = t.value; X.dirty = true; var dd = $('#pddirty'); if (dd) dd.hidden = false; };
  A['pd-pick'] = function (el) { X.sel = el.getAttribute('data-id'); drawDesigns(); };
  A['pd-show'] = function (el) { X.show = el.getAttribute('data-k'); drawDesigns(); };
  A['pd-add'] = function () {
    var n = 1; while (X.list.some(function (x) { return x.name === 'New pad design ' + n; })) n++;
    var d = { id: 'new' + Date.now(), name: 'New pad design ' + n, letterhead: false, top: 45, bottom: 30, left: 15, right: 15, fontScale: 0, testGap: 0, deptGap: 0, deptPage: true };
    X.list.push(d); X.sel = d.id; X.dirty = true; drawDesigns();
    var i = $('[data-form=pd-save] [name=name]'); if (i) { i.focus(); i.select(); }
  };
  A['pd-del'] = function () {
    var d = sel(); if (!d || d.builtIn) return;
    if (!confirm('Remove the design “' + d.name + '”? Reports already printed are not changed.')) return;
    X.list = X.list.filter(function (x) { return x.id !== d.id; });
    if (X.def === d.id) X.def = 'pad';
    X.sel = X.list[0].id; X.dirty = true; save('Removed. Press “Save designs” to keep this.', true);
  };
  // MediMaster's margins: read from its print designs on the server, filled into the selected pad design (not saved)
  function mmBox() {
    var m = X.mmInfo; if (!m) return '';
    return '<details class="pd-mm small"><summary>MediMaster’s print designs (' + m.list.length + ')</summary>' + m.list.map(function (x, k) {
      var sg = x.suggested, sides = ['top', 'bottom', 'left', 'right'].map(function (s) { return s + ' ' + (sg[s] === null ? '—' : sg[s] + ' mm'); }).join(', ');
      return '<div class="pd-mmd"><b>' + esc(x.name) + '</b>' + (k === m.pick ? ' <span class="chip">used</span>' : '') + '<div class="muted">Page ' + esc(x.pageSize || '—') + ' · type ' + esc(x.design_Type || '—') + ' · ' + esc(x.length) + ' characters of HTML</div>' +
        '<div>Margins read: ' + esc(sides) + '</div>' + (x.found.length ? '<ul>' + x.found.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '<div class="muted">Nothing about margins found in its HTML.</div>') +
        (x.design_Extra ? '<div class="muted">Extra: ' + esc(x.design_Extra.slice(0, 300)) + '</div>' : '') +
        '<details><summary>HTML</summary><pre class="pd-html">' + esc(x.design_Data.slice(0, 20000)) + (x.design_Data.length > 20000 ? '\n…' : '') + '</pre></details></div>';
    }).join('') + '</details>';
  }
  A['pd-mm'] = function (el) {
    var d = sel(); if (!d || d.letterhead) return;
    el.disabled = true;
    api('GET', '/api/l/pad/mm-designs').then(function (m) {
      X.mmInfo = m;
      var x = m.list[m.pick];
      if (!x) { X.msg = { kind: 'warn', text: 'MediMaster’s print designs say nothing about margins that could be read. Measure the pad with the calibration page instead.' }; return drawDesigns(); }
      var got = [];
      ['top', 'bottom', 'left', 'right'].forEach(function (s) { var v = x.suggested[s]; if (v !== null && v !== undefined) { d[s] = Math.max(0, Math.min(X.caps[s], v)); got.push(s + ' ' + d[s] + ' mm'); } });
      if (!got.length) { X.msg = { kind: 'warn', text: '“' + x.name + '” has no margins that could be read. Measure the pad with the calibration page instead.' }; return drawDesigns(); }
      X.dirty = true;
      X.msg = { kind: 'warn', text: 'Filled from MediMaster’s “' + x.name + '”: ' + got.join(', ') + '. Check the calibration page on the real pad, then press “Save designs”.' };
      drawDesigns();
    }).catch(function (e) { el.disabled = false; if (!e.login) { X.msg = { kind: 'err', text: e.message }; drawDesigns(); } });
  };
  A['pd-cal'] = function () { var d = sel(); L.openPdf('/api/l/pad/calibration.pdf?d=' + asQuery(d)); };
  function save(note, draft) {
    if (draft) { X.msg = { kind: 'warn', text: note }; return drawDesigns(); }
    var list = X.list.map(function (x) { var y = Object.assign({}, x); if (/^new\d/.test(y.id)) delete y.id; return y; });
    var selName = (sel() || {}).name;
    api('POST', '/api/l/pad/designs', { list: list, printDesign: /^new\d/.test(X.def) ? undefined : X.def }).then(function (d) {
      P.designs = d; X.list = d.list.map(function (x) { return Object.assign({}, x); }); X.dirty = false;
      var again = X.list.filter(function (x) { return x.name === selName; })[0]; if (again) X.sel = again.id;
      // a new design chosen as the default: set it now that it has an id
      var pick = $('input[data-c=pd-default]:checked'), want = pick && pick.value;
      if (want && /^new\d/.test(want) && again) return api('POST', '/api/l/pad/designs', { list: X.list, printDesign: again.id }).then(function (d2) { P.designs = d2; X.def = d2.printDesign; X.msg = { text: 'Saved. Print the calibration page on the pad to check it.' }; drawDesigns(); });
      X.def = d.printDesign; X.msg = { text: 'Saved. Print the calibration page on the pad to check it.' }; drawDesigns();
    }).catch(function (e) { if (!e.login) { X.msg = { kind: 'err', text: e.message }; drawDesigns(); } });
  }
  F['pd-save'] = function () { save(); };

  // ================================================================ row controls (labRowCtl)
  function rcOn() { return on('labRowCtl'); }
  function canCtl(i, o) { return !!(o && o.can && o.can.enter && i.status !== 'cancelled' && (DONE.indexOf(i.status) < 0 || o.can.verify)); }
  function findItem(id) {
    var pool = [L.quickOrder ? L.quickOrder() : null, S.order];
    for (var k = 0; k < pool.length; k++) { var o = pool[k]; if (!o) continue; var i = o.items.filter(function (x) { return x.id === id; })[0]; if (i) return { o: o, i: i }; }
    return null;
  }
  H.rowOff = function (i, pp) { return rcOn() && (i.hide || []).indexOf(pp.code) >= 0; };
  H.rowHead = function (i) { return rcOn() && i.layout === 'table' ? '<th class="rc-col" title="Untick a row to leave it off the printed report">On report</th>' : ''; };
  function showBox(i, pp, o) {
    return '<td class="rc-col"><input type="checkbox" data-c="rc-show" data-item="' + esc(i.id) + '" data-code="' + esc(pp.code) + '"' + (H.rowOff(i, pp) ? '' : ' checked') + (canCtl(i, o) ? '' : ' disabled') +
      ' tabindex="-1" title="Print this row on the report" aria-label="Print ' + esc(pp.name) + ' on the report"></td>';
  }
  H.rowCell = function (i, pp) { return showBox(i, pp, S.order); };
  // Quick Report reads like MediMaster's Perform Report: "S" in the head ticks or unticks every row at once, "Print" per
  // row (this row on the printed report) and, on a test's heading, the whole test
  H.quickRowHead = function () { return rcOn() ? '<th class="rc-col qr-s" title="S: tick or untick every row for the printed report"><label class="qr-sall">S <input type="checkbox" data-c="rc-all"' + (allPrinted() ? ' checked' : '') + ' tabindex="-1" aria-label="Print every row on the report"></label></th><th class="rc-col qr-pr" title="Untick a row to leave it off the printed report">Print</th>' : ''; };
  H.quickRowCell = function (i, pp) { return rcOn() ? '<td class="rc-col"></td>' + showBox(i, pp, L.quickOrder()) : ''; };
  function shownCodes(i) { return (i.params || []).filter(function (pp) { return !pp.hidden; }).map(function (pp) { return pp.code; }); }
  function testPrinted(i) { var off = i.hide || []; return shownCodes(i).some(function (c) { return off.indexOf(c) < 0; }); }
  function allPrinted() { var o = L.quickOrder && L.quickOrder(); return !o || o.items.every(function (i) { return i.status === 'cancelled' || i.layout !== 'table' || !(i.hide || []).some(function (c) { return shownCodes(i).indexOf(c) >= 0; }); }); }
  H.quickTestPrint = function (i) {
    if (!rcOn() || i.status === 'cancelled' || i.layout !== 'table' || !shownCodes(i).length) return '<th class="rc-col"></th><th class="rc-col qr-pr"></th>';
    return '<th class="rc-col"></th><th class="rc-col qr-pr"><input type="checkbox" data-c="rc-test" data-item="' + esc(i.id) + '"' + (testPrinted(i) ? ' checked' : '') + (canCtl(i, L.quickOrder()) ? '' : ' disabled') +
      ' tabindex="-1" title="Print this test on the report" aria-label="Print ' + esc(i.name) + ' on the report"></th>';
  };
  function paintItem(i) {
    $$('input[data-c=rc-show][data-item="' + i.id + '"]').forEach(function (x) { var off = (i.hide || []).indexOf(x.getAttribute('data-code')) >= 0; x.checked = !off; var r = x.closest('tr'); if (r) r.classList.toggle('rc-off', off); });
    $$('input[data-c=rc-test][data-item="' + i.id + '"]').forEach(function (x) { x.checked = testPrinted(i); });
    $$('[data-rcn="' + i.id + '"]').forEach(function (el) { var n = (i.hide || []).length; el.textContent = n ? n + ' row' + (n === 1 ? '' : 's') + ' left off' : ''; });
    $$('input[data-c=rc-all]').forEach(function (x) { x.checked = allPrinted(); });
  }
  // S: every test of the open bill that may still be changed, one call per test
  IN['ch:rc-all'] = function (t) {
    var o = L.quickOrder(); if (!o) return;
    var want = t.checked;
    t.disabled = true;
    var jobs = o.items.filter(function (i) { return i.layout === 'table' && canCtl(i, o) && shownCodes(i).length; }).map(function (i) {
      var other = (i.hide || []).filter(function (c) { return shownCodes(i).indexOf(c) < 0; });
      return api('POST', '/api/l/orders/' + encodeURIComponent(o.id) + '/items/' + encodeURIComponent(i.id) + '/rowctl', { hide: want ? other : shownCodes(i).concat(other) }).then(function (r) { i.hide = r.item.hide; paintItem(i); });
    });
    Promise.all(jobs).then(function () { t.disabled = false; paintItem({ id: '' }); }).catch(function (e) { t.disabled = false; paintItem({ id: '' }); if (!e.login) alert(e.message); });
  };
  function toggles(i, o, cls) {
    if (!rcOn() || i.status === 'cancelled') return '';
    var dis = canCtl(i, o) ? '' : ' disabled', n = (i.hide || []).length, short = /\bqr-short\b/.test(cls || '');
    // Quick Report (qr-short): MediMaster's short marks, PB (page break) and RI (remove interpretation)
    return '<span class="rc-tools ' + (cls || '') + '" data-feature="labRowCtl">' +
      '<label title="PB — page break: print this test from the top of a new page (Alt+B)"><input type="checkbox" data-c="rc-pb" data-item="' + esc(i.id) + '"' + (i.pageBreak ? ' checked' : '') + dis + ' tabindex="-1"> ' + (short ? 'PB' : 'New page') + '</label>' +
      '<label title="RI — remove interpretation: leave this test’s notes, comments and interpretation off the printed report (Alt+I)"><input type="checkbox" data-c="rc-ni" data-item="' + esc(i.id) + '"' + (i.noInterp ? ' checked' : '') + dis + ' tabindex="-1"> ' + (short ? 'RI' : 'No comments on report') + '</label>' +
      '<span class="rc-n" data-rcn="' + esc(i.id) + '">' + (n ? n + ' row' + (n === 1 ? '' : 's') + ' left off' : '') + '</span></span>';
  }
  function rowCtl(t, body, undo) {
    var f = findItem(t.getAttribute('data-item')); if (!f) return;
    t.disabled = true;
    api('POST', '/api/l/orders/' + encodeURIComponent(f.o.id) + '/items/' + encodeURIComponent(f.i.id) + '/rowctl', body).then(function (r) {
      t.disabled = false;
      f.i.hide = r.item.hide; f.i.pageBreak = r.item.pageBreak; f.i.noInterp = r.item.noInterp;
      if (r.status) f.i.status = r.status; // unticking the only empty rows completes the test (lis-pad.js)
      if (body.code) { var tr = t.closest('tr'); if (tr) tr.classList.toggle('rc-off', !body.show); }
      if (body.hide) $$('input[data-c=rc-show][data-item="' + f.i.id + '"]').forEach(function (x) { var off = (f.i.hide || []).indexOf(x.getAttribute('data-code')) >= 0; x.checked = !off; var r = x.closest('tr'); if (r) r.classList.toggle('rc-off', off); });
      $$('input[data-c=rc-test][data-item="' + f.i.id + '"]').forEach(function (x) { x.checked = testPrinted(f.i); });
      paintItem(f.i);
    }).catch(function (e) { t.disabled = false; undo(); if (!e.login) alert(e.message); });
  }
  IN['ch:rc-show'] = function (t) { rowCtl(t, { code: t.getAttribute('data-code'), show: t.checked }, function () { t.checked = !t.checked; }); };
  IN['ch:rc-test'] = function (t) {
    var f = findItem(t.getAttribute('data-item')); if (!f) return;
    rowCtl(t, { hide: t.checked ? (f.i.hide || []).filter(function (c) { return shownCodes(f.i).indexOf(c) < 0; }) : shownCodes(f.i).concat((f.i.hide || []).filter(function (c) { return shownCodes(f.i).indexOf(c) < 0; })) }, function () { t.checked = !t.checked; });
  };
  IN['ch:rc-pb'] = function (t) { rowCtl(t, { pageBreak: t.checked }, function () { t.checked = !t.checked; }); };
  IN['ch:rc-ni'] = function (t) { rowCtl(t, { noInterp: t.checked }, function () { t.checked = !t.checked; }); };

  // ================================================================ finding templates (labFindings)
  function loadFindings(force) {
    if (!on('labFindings')) return Promise.resolve([]);
    if (P.findings && !force) return Promise.resolve(P.findings);
    if (!P.floading || force) P.floading = api('GET', '/api/l/findings').then(function (r) { P.findings = r.list; fillMenus(); return r.list; }, function () { P.floading = null; return []; });
    return P.floading;
  }
  function tplsFor(i, quick) {
    return (P.findings || []).filter(function (x) { return x.testId === i.testId && !(quick && x.target === 'note'); });
  }
  function menuOptions(i, quick) {
    var l = tplsFor(i, quick);
    return opt('', 'Insert a template…') + l.map(function (x) { return opt(x.id, x.name + (x.code ? '  (.' + x.code + ')' : '')); }).join('');
  }
  function menu(i, quick) {
    if (!on('labFindings')) return '';
    loadFindings();
    var n = P.findings ? tplsFor(i, quick).length : -1;
    return '<select class="inp tpl-menu" data-c="tpl" data-item="' + esc(i.id) + '" data-quick="' + (quick ? 1 : 0) + '" data-feature="labFindings" aria-label="Insert a finding template into ' + esc(i.name) + '" tabindex="-1"' + (n === 0 ? ' hidden' : '') + '>' + (n < 0 ? opt('', 'Templates…') : menuOptions(i, quick)) + '</select>';
  }
  function fillMenus() {
    $$('select[data-c=tpl]').forEach(function (el) {
      var f = findItem(el.getAttribute('data-item')); if (!f) return;
      var q = el.getAttribute('data-quick') === '1';
      el.innerHTML = menuOptions(f.i, q); el.hidden = !tplsFor(f.i, q).length;
    });
  }
  // the box a template goes into, on the order page or in Quick Report
  function targetEl(itemId, target, quick) {
    if (quick) {
      if (target.indexOf('P:') === 0) return $('[data-c=qv][data-item="' + itemId + '"][data-code="' + target.slice(2) + '"]');
      if (/^(gross|micro|impression)$/.test(target)) return $('[data-c=qn][data-item="' + itemId + '"][data-k="' + target + '"]');
      return null;
    }
    var box = document.getElementById('it-' + itemId); if (!box) return null;
    if (target === 'note') return $('[data-c=rremark]', box);
    if (/^(gross|micro|impression)$/.test(target)) return $('[data-c=nv][data-k="' + target + '"]', box);
    if (target.indexOf('P:') === 0) return $('[data-c=rv][data-code="' + target.slice(2) + '"]', box);
    return null;
  }
  function changed(el) {
    var ev; try { ev = new Event('input', { bubbles: true }); } catch (_) { ev = document.createEvent('Event'); ev.initEvent('input', true, true); }
    el.dispatchEvent(ev);
    if (el.getAttribute('data-c') === 'qv' || el.getAttribute('data-c') === 'qn') { if (L.quickDirty) L.quickDirty(); }
  }
  IN['ch:tpl'] = function (t) {
    var id = t.value; t.value = ''; if (!id) return;
    var x = (P.findings || []).filter(function (y) { return y.id === id; })[0]; if (!x) return;
    var el = targetEl(t.getAttribute('data-item'), x.target, t.getAttribute('data-quick') === '1');
    if (!el || el.disabled || el.readOnly) return alert('The box for this template (' + where(x) + ') is not open for typing here.');
    if (el.tagName === 'SELECT') { if (!$$('option', el).some(function (o) { return o.value === x.text; })) return alert('“' + x.text + '” is not one of the answers of this result.'); el.value = x.text; }
    else if (el.tagName === 'TEXTAREA' && el.value.trim() && el.getAttribute('data-c') !== 'qv') el.value = el.value.replace(/\s+$/, '') + (x.target === 'note' ? ' ' : '\n') + x.text;
    else el.value = x.text;
    changed(el); el.focus();
  };
  // ".code" then Tab: the template with that short code (of this test) replaces it, in any box of the test
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || !on('labFindings') || !P.findings) return;
    var el = e.target, c = el.getAttribute && el.getAttribute('data-c');
    if (!/^(rremark|nv|rv|qv|qn)$/.test(c || '') || el.tagName === 'SELECT' || el.readOnly) return;
    var pos = el.selectionStart, before = el.value.slice(0, pos), m = /(^|\s)\.([a-z0-9]{1,12})$/i.exec(before); if (!m) return;
    var itemId = el.getAttribute('data-item') || (el.closest('table.rg[data-item]') || { getAttribute: function () { return ''; } }).getAttribute('data-item') || ((el.closest('.item') || { id: '' }).id || '').slice(3);
    var f = findItem(itemId); if (!f) return;
    var x = (P.findings || []).filter(function (y) { return y.testId === f.i.testId && y.code === m[2].toLowerCase(); })[0]; if (!x) return;
    e.preventDefault(); e.stopPropagation();
    var start = pos - m[2].length - 1;
    el.value = el.value.slice(0, start) + x.text + el.value.slice(pos);
    try { el.selectionStart = el.selectionEnd = start + x.text.length; } catch (_) { /* number inputs */ }
    changed(el);
  }, true);
  function where(x) { return x.target === 'note' ? 'note on the test' : x.target.indexOf('P:') === 0 ? 'result ' + x.target.slice(2) : x.target === 'gross' ? 'specimen / gross' : x.target === 'micro' ? 'microscopy' : 'impression'; }

  // ================================================================ PDF as the report (labPdfReport)
  var MODES = [['append', 'After our report page'], ['only', 'Alone (no page of ours)']];
  function pdfBox(i, o) {
    if (!on('labPdfReport') || i.status === 'cancelled') return '';
    var rp = i.reportPdf, can = o.can.enter && !i.locked;
    if (!rp && !can) return '';
    var url = '/api/l/orders/' + encodeURIComponent(o.id) + '/items/' + encodeURIComponent(i.id) + '/report-pdf';
    // compact: with no PDF yet, the upload box is folded under one small link
    return (rp ? '' : '<details class="pdfrep-d" data-feature="labPdfReport"><summary>Upload a PDF as the report…</summary>') + '<div class="pdfrep small" data-feature="labPdfReport">' +
      (rp ? '<div><b>Report PDF:</b> <a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(rp.name) + '</a> · ' + esc(rp.pages) + ' page' + (rp.pages === 1 ? '' : 's') + ' · ' + (rp.mode === 'only' ? 'printed alone' : 'printed after our report page') + ' · ' + esc(rp.by) +
        (can ? ' <button class="btn sm ghost" type="button" data-a="rp-del" data-id="' + esc(i.id) + '">Take it off</button>' : '') + '</div>' : '') +
      (can ? '<div class="row"><label class="small" for="rpm-' + esc(i.id) + '">Print the PDF</label><select class="inp" id="rpm-' + esc(i.id) + '" data-c="rp-mode" data-id="' + esc(i.id) + '" style="max-width:220px">' + MODES.map(function (m) { return opt(m[0], m[1], rp ? rp.mode : 'append'); }).join('') + '</select>' +
        '<label class="btn ghost sm" style="cursor:pointer">' + (rp ? 'Replace the PDF' : 'Choose the PDF…') + '<input type="file" accept="application/pdf,.pdf" data-c="rp-file" data-id="' + esc(i.id) + '" hidden></label></div>' +
        (rp ? '' : '<p class="muted" style="margin:4px 0 0">For an outside lab’s report or a scan (PDF, up to 10 MB). The test then counts as complete, ready to approve.</p>') : '') +
      '<div class="msg" data-rpmsg="' + esc(i.id) + '"></div></div>' + (rp ? '' : '</details>');
  }
  IN['ch:rp-file'] = function (t) {
    var id = t.getAttribute('data-id'), file = t.files && t.files[0]; if (!file) return;
    var m = $('[data-rpmsg="' + id + '"]');
    if (file.size > 10 * 1024 * 1024) { t.value = ''; return flash(m, 'This PDF is bigger than 10 MB. Scan it in black and white or at a lower resolution.'); }
    var fd = new FormData(), mode = $('[data-c=rp-mode][data-id="' + id + '"]');
    fd.append('mode', mode ? mode.value : 'append'); fd.append('file', file);
    flash(m, 'Uploading…', 'ok');
    api('POST', '/api/l/orders/' + encodeURIComponent(S.order.id) + '/items/' + encodeURIComponent(id) + '/report-pdf', fd).then(function (r) { L.reloadOrder(r.order); }).catch(function (e) { t.value = ''; if (!e.login) flash(m, e.message); });
  };
  A['rp-del'] = function (el) {
    var id = el.getAttribute('data-id');
    if (!confirm('Take the PDF off this test? It stays in the test’s files.')) return;
    api('DELETE', '/api/l/orders/' + encodeURIComponent(S.order.id) + '/items/' + encodeURIComponent(id) + '/report-pdf').then(function (r) { L.reloadOrder(r.order); }).catch(L.fail());
  };

  // ---------------------------------------------------------------- the extras under each test on the order page
  H.itemTools = function (i, edit) {
    var o = S.order, t = toggles(i, o), m = edit ? menu(i, false) : '';
    return (t || m ? '<div class="row small item-tools">' + t + m + '</div>' : '') + pdfBox(i, o);
  };
  H.quickTestTools = function (i, write) {
    var t = toggles(i, L.quickOrder(), 'on-dark qr-short'), m = write ? menu(i, true) : '', pdf = on('labPdfReport') && i.reportPdf ? '<span class="qr-pdf" title="' + esc(i.reportPdf.name) + '">PDF report attached</span>' : '';
    return t || m || pdf ? '<span class="qr-tools">' + pdf + t + m + '</span>' : '';
  };

  // ================================================================ combined report (labCombined)
  A['cmb-open'] = function () {
    var box = $('#cmbBox'); if (!box) return;
    box.innerHTML = '<div class="card"><p class="muted small">Loading the patient’s reports…</p></div>';
    api('GET', '/api/l/combined/' + encodeURIComponent(S.order.id)).then(function (r) {
      var others = r.orders.length > 1;
      box.innerHTML = '<div class="card cmb" data-feature="labCombined"><h2>Combined report — ' + esc(r.patient.name) + ' <span class="small muted">' + esc(r.patient.hn) + '</span></h2>' +
        (others ? '<p class="small">Tick the orders to put in one report. Only approved tests are printed.</p><div class="cmb-list">' + r.orders.map(function (x) {
          return '<label class="row small"><input type="checkbox" data-c="cmb-sel" value="' + esc(x.id) + '"' + (x.current ? ' checked' : '') + '> <span class="mono"><b>' + esc(x.labNo) + '</b></span> ' + esc(L.bs(x.date)) + ' · ' + esc(x.tests.join(', ')) + (x.pending.length ? ' <span class="muted">(not ready: ' + esc(x.pending.join(', ')) + ')</span>' : '') + (x.current ? ' <span class="chip">this order</span>' : '') + '</label>';
        }).join('') + '</div><div class="msg" id="cmbmsg"></div><div class="row">' + H.designSelect() + '<button class="btn blue" type="button" data-a="cmb-make">Make the combined report</button><button class="btn ghost" type="button" data-a="cmb-close">Close</button></div>' :
          '<p class="small">This patient has no other order with approved tests yet. <button class="btn ghost sm" type="button" data-a="cmb-close">Close</button></p>') + '</div>';
    }).catch(L.fail(box));
  };
  A['cmb-close'] = function () { var b = $('#cmbBox'); if (b) b.innerHTML = ''; };
  A['cmb-make'] = function () {
    var ids = $$('[data-c=cmb-sel]:checked').map(function (x) { return x.value; });
    if (ids.length < 2) return flash('#cmbmsg', 'Tick at least two orders.');
    flash('#cmbmsg', '');
    L.openPdf(H.withDesign('/api/l/combined.pdf?ids=' + ids.map(encodeURIComponent).join(',')));
  };

  // ================================================================ the Finding templates screen (lab admin)
  var T = { testId: '', test: null, edit: null, msg: null };
  L.NAV.push({ k: 'findings', label: 'Finding templates', show: function () { return admin() && on('labFindings'); } });
  function targetsOf(t) {
    var out = [];
    if (t.layout === 'narrative') out.push(['impression', 'Impression / diagnosis'], ['micro', 'Microscopy'], ['gross', 'Specimen / gross']);
    out.push(['note', 'Note on the test (comment)']);
    (t.params || []).filter(function (p) { return p.type === 'text'; }).forEach(function (p) { out.push(['P:' + p.code, 'Result: ' + p.name]); });
    return out;
  }
  V.findings = function () {
    L.loading();
    var tests = (S.meta && S.meta.tests || []).slice().sort(function (a, b) { return String(a.dept).localeCompare(String(b.dept)) || String(a.name).localeCompare(String(b.name)); });
    if (!T.testId && tests.length) T.testId = (tests.filter(function (t) { return t.code === 'URE'; })[0] || tests[0]).id;
    Promise.all([loadFindings(true), T.testId ? api('GET', '/api/l/tests/' + encodeURIComponent(T.testId)) : Promise.resolve(null)]).then(function (r) {
      T.test = r[1]; drawFindings(tests);
    }).catch(L.fail($('#app')));
  };
  function drawFindings(tests) {
    var t = T.test, m = T.msg; T.msg = null;
    var depts = [], byDept = {};
    tests.forEach(function (x) { if (!byDept[x.dept]) { byDept[x.dept] = []; depts.push(x.dept); } byDept[x.dept].push(x); });
    var counts = {}; (P.findings || []).forEach(function (x) { counts[x.testId] = (counts[x.testId] || 0) + 1; });
    var pick = '<label class="f">Test<select class="inp" data-c="ft-test">' + depts.map(function (d) { return '<optgroup label="' + esc(d) + '">' + byDept[d].map(function (x) { return opt(x.id, x.name + ' (' + x.code + ')' + (counts[x.id] ? ' — ' + counts[x.id] : ''), T.testId); }).join('') + '</optgroup>'; }).join('') + '</select></label>';
    var list = t ? (P.findings || []).filter(function (x) { return x.testId === t.id; }) : [];
    var e = T.edit || { target: targetsOf(t || {})[0][0], name: '', code: '', text: '' };
    var rows = list.length ? '<div class="tw"><table class="t"><tr><th>Name</th><th>Short code</th><th>Goes into</th><th>Text</th><th></th></tr>' + list.map(function (x) {
      var w = (targetsOf(t).filter(function (y) { return y[0] === x.target; })[0] || [x.target, x.target])[1];
      return '<tr><td><b>' + esc(x.name) + '</b></td><td class="mono">' + (x.code ? '.' + esc(x.code) : '—') + '</td><td class="small">' + esc(w) + '</td><td class="small ft-text">' + esc(x.text) + '</td><td class="row"><button class="btn sm ghost" type="button" data-a="ft-edit" data-id="' + esc(x.id) + '">Edit</button><button class="btn sm ghost red" type="button" data-a="ft-del" data-id="' + esc(x.id) + '">Remove</button></td></tr>';
    }).join('') + '</table></div>' : '<p class="muted small">No templates for this test yet. Add the first one with the form.</p>';
    var form = t ? '<form class="card grid" data-form="ft-save" autocomplete="off"><h2>' + (T.edit && T.edit.id ? 'Edit the template' : 'Add a template') + '</h2>' +
      '<label class="f">Name (shown in the menu)<input class="inp" name="name" maxlength="80" required value="' + esc(e.name) + '" placeholder="e.g. Normal study"></label>' +
      '<div class="grid g2"><label class="f">Short code <span class="small muted">(optional)</span><input class="inp mono" name="code" maxlength="12" value="' + esc(e.code) + '" placeholder="e.g. nad" aria-describedby="ftcode"></label>' +
      '<label class="f">Goes into<select class="inp" name="target">' + targetsOf(t).map(function (y) { return opt(y[0], y[1], e.target); }).join('') + '</select></label></div>' +
      '<p class="small muted" id="ftcode">Type a dot and the code in a box of this test, then press Tab: “.nad” + Tab puts the text in.</p>' +
      '<label class="f">Text<textarea class="inp" name="text" rows="5" maxlength="4000" required>' + esc(e.text) + '</textarea></label>' +
      '<div class="msg">' + (m ? '<div class="alert ' + (m.kind || 'ok') + '">' + esc(m.text) + '</div>' : '') + '</div>' +
      '<div class="row"><button class="btn" type="submit">' + (T.edit && T.edit.id ? 'Save changes' : 'Add template') + '</button>' + (T.edit ? '<button class="btn ghost" type="button" data-a="ft-new">Cancel</button>' : '') + '</div></form>' : '';
    L.app('<h1>Finding templates <span class="small muted">ready texts per test, like MediMaster’s Reference</span></h1><div class="split"><div><div class="card">' + pick + '</div><div class="card"><h2>' + esc(t ? t.name : 'Choose a test') + '</h2>' + rows + '</div></div><div>' + form + '</div></div>');
  }
  IN['ch:ft-test'] = function (el) { T.testId = el.value; T.edit = null; V.findings(); };
  A['ft-edit'] = function (el) { T.edit = Object.assign({}, (P.findings || []).filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]); V.findings(); };
  A['ft-new'] = function () { T.edit = null; V.findings(); };
  A['ft-del'] = function (el) {
    var x = (P.findings || []).filter(function (y) { return y.id === el.getAttribute('data-id'); })[0]; if (!x) return;
    if (!confirm('Remove the template “' + x.name + '”?')) return;
    api('DELETE', '/api/l/findings/' + encodeURIComponent(x.id)).then(function () { T.msg = { text: 'Removed.' }; T.edit = null; V.findings(); }).catch(L.fail());
  };
  F['ft-save'] = function (f) {
    var b = { testId: T.testId, name: f.name.value, code: f.code.value.trim(), target: f.target.value, text: f.text.value };
    if (T.edit && T.edit.id) b.id = T.edit.id;
    api('POST', '/api/l/findings', b).then(function () { T.msg = { text: b.id ? 'Saved.' : 'Added. It is in the “Insert a template…” menu of this test now.' }; T.edit = null; V.findings(); })
      .catch(function (e) { if (!e.login) flash($('.msg', f), e.message); });
  };
}());
