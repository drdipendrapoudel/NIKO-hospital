/* NIKO Hospital — lab portal, part 7: Quick Report (feature "labQuick").
   Like MediMaster's Quick Report (Ctrl+.), but friendlier: open a bill by lab no., bill no., name or phone, type every
   result of the bill in one grid (L / H flags and formulas worked out as you type), then "Save & print" (Ctrl+Enter or
   Ctrl+P: save, approve, print) — or, for staff who cannot approve, Save (Ctrl+Enter) and Print. Saving goes through the same result-entry and verify code on the server as the
   order page; typing results here marks the sample collected and received. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, esc = L.esc, api = L.api, chip = L.chip, has = L.has;
  var LIS = window.NikoLis, NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  var on = function () { return !NF || NF.on('labQuick'); };
  var allowed = function () { return !!(S.me && S.me.lab && (has('technician') || has('verifier')) && on()); };
  // find: the finder's list and chosen row; order: the open order (fullView); dirty: typed but not saved;
  // done: the order just approved (offered for print above the finder); msg: the last message.
  var Q = { list: [], sel: 0, q: '', order: null, dirty: false, done: null, msg: null };
  // lab8.js (row controls, templates, print designs) works on the open order through these
  var H = L.H || {};
  L.quickOrder = function () { return S.view === 'quick' ? Q.order : null; };
  L.quickDirty = function () { Q.dirty = true; };
  L.quickIsDirty = function () { return !!Q.dirty; };
  // New report (no bill, lab11.js): results typed with a new investigation go into the grid of the order it made
  L.quickPrefill = function (values, info) { Q.prefill = values || {}; Q.made = info || null; };
  // a note to show when the order with this lab no. opens (Enter results in NIKO, lab10.js)
  L.quickNote = function (labNo, msg) { Q.note = { labNo: labNo, msg: msg }; };
  var withDesign = function (u) { return H.withDesign ? H.withDesign(u) : u + (u.indexOf('?') >= 0 ? '&' : '?') + 'print=1'; }; // a print: the lab's print design
  // ------------------------------------------------------------- the print path
  // One obvious way from results to paper, on Quick Report, the order page (lab.js) and every Investigation row (lab10.js):
  //   approved                → Print report
  //   entered, not approved   → Approve & print (anyone who may approve: approves the entered results, then the Print
  //                              options / PDF), or for staff who cannot: "Waiting for approval by …" + Preliminary
  //   nothing entered         → Print says so and points to the results
  var PO = function () { return !NF || NF.on('labPrintOpts'); };
  function pdfUrl(id) { return '/api/l/orders/' + encodeURIComponent(id) + '/pdf'; }
  // a PDF opened after a server call: with the Print options panel the click on its Print button opens it; without the
  // panel a window is opened at the click, before the call, so the browser does not block it as a pop-up
  function preOpen() { if (PO()) return null; try { return window.open('', '_blank'); } catch (_) { return null; } }
  function openIn(w, url) {
    if (!w) return L.openPdf(url);
    try { w.opener = null; w.location.href = url; } catch (_) { L.openPdf(url); }
  }
  L.printPdf = function (id, w) { openIn(w, withDesign(pdfUrl(id))); };
  // the state of an order for Print. o: a full order view (items) or an Investigation row (tests, approval, done)
  L.printState = function (o, canApprove, approvers) {
    var its = (o.items || o.tests || []).filter(function (i) { return i.status !== 'cancelled'; });
    var done = its.filter(function (i) { return DONE.indexOf(i.status) >= 0 && !i.hold; }).length;
    var waiting = its.filter(function (i) { return i.status === 'resulted' && !i.hold; }).length;
    var kind = waiting ? (canApprove ? 'approve' : 'wait') : done ? 'print' : 'none';
    return { kind: kind, done: done, waiting: waiting, total: its.length, approvers: approvers || [] };
  };
  function whoCan(st) { return st.approvers.length ? st.approvers.join(', ') : 'a verifier (pathologist)'; }
  // the button for an order (data-st carries the state for the click)
  L.printButton = function (id, st, cls) {
    var b = function (a, label, c, title) { return '<button class="btn ' + (cls || '') + ' ' + c + '" type="button" data-a="' + a + '" data-id="' + esc(id) + '" data-st="' + st.kind + '" data-who="' + esc(whoCan(st)) + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + label + '</button>'; };
    if (st.kind === 'approve') return b('pp-approve', 'Approve &amp; print', 'green', 'Not approved yet: approves the entered results, then prints');
    if (st.kind === 'print' || (st.kind === 'wait' && st.done)) return b('pp-print', 'Print report', 'blue', st.kind === 'wait' ? 'Prints the approved tests; the rest wait for approval' : 'Print with the lab’s print design').replace('data-st="wait"', 'data-st="print"');
    return b('pp-print', 'Print', 'blue', st.kind === 'wait' ? 'Waiting for approval' : 'No results entered yet');
  };
  // the short line under the buttons
  L.printLine = function (st) {
    if (st.kind === 'approve') return '<p class="small pp-line">Not approved yet — <b>Approve &amp; print</b> will approve the entered results and print.' + (st.done ? ' ' + st.done + ' test' + (st.done > 1 ? 's are' : ' is') + ' already approved.' : '') + '</p>';
    if (st.kind === 'wait') return '<p class="small pp-line">Waiting for approval by <b>' + esc(whoCan(st)) + '</b>.' + (st.done ? ' Print report prints the ' + st.done + ' approved test' + (st.done > 1 ? 's' : '') + '.' : ' Until then you can print a preliminary copy.') + '</p>';
    return '';
  };
  // where a message about printing shows: the screen's own message box
  function ppSay(m) {
    var box = $('#qmsg') || $('#omsg') || $('#l10msg');
    if (!box) return;
    box.innerHTML = '<div class="alert ' + (m.kind || 'ok') + ' pp-msg">' + (m.title ? '<b>' + esc(m.title) + '</b>' : '') + (m.lines && m.lines.length ? '<ul class="qr-lines">' + m.lines.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + (m.html || '') + '</div>';
    if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
  }
  L.printSay = ppSay;
  function prelimBtn(id) { return '<button class="btn sm ghost" type="button" data-a="pp-prelim" data-id="' + esc(id) + '">Preliminary (not approved)</button>'; }
  A['pp-prelim'] = function (el) { L.openPdf(pdfUrl(el.getAttribute('data-id')) + '?draft=1'); };
  A['pp-print'] = function (el) {
    var id = el.getAttribute('data-id'), st = el.getAttribute('data-st');
    if (st === 'print') return L.printPdf(id);
    if (st === 'wait') return ppSay({ kind: 'warn', title: 'Not approved yet. Waiting for approval by ' + el.getAttribute('data-who') + '.', html: '<div class="row" style="margin-top:6px">' + prelimBtn(id) + '<span class="small muted">The preliminary copy says “PRELIMINARY — NOT VERIFIED”: for the lab, not for the patient.</span></div>' });
    var quick = L.NAV.some(function (n) { return n.k === 'quick' && n.show(); });
    ppSay({ kind: 'warn', title: 'No results are entered for this bill yet.', html: '<div class="row" style="margin-top:6px">' + (S.view === 'quick' ? '<span class="small">Type the results in the grid, then <b>Save &amp; print</b>.</span>' : '<button class="btn sm" type="button" data-go="' + (quick ? 'quick/' : 'ord/') + esc(id) + '">✎ Enter results</button>') + '</div>' });
  };
  // Approve & print: approve the entered results (same code as Verify), then open the Print options / PDF
  L.approvePrint = function (id) {
    var w = preOpen();
    return api('POST', '/api/l/orders/' + encodeURIComponent(id) + '/approve-print', {}).then(function (r) {
      if (r.printable) L.printPdf(id, w); else if (w) w.close();
      return r;
    }, function (e) { if (w) w.close(); throw e; });
  };
  function approveLines(r) {
    var lines = [];
    if (r.verified.length) lines.push('Approved: ' + r.verified.join(', ') + '.');
    r.errors.forEach(function (e) { lines.push('Not approved: ' + e); });
    r.warnings.forEach(function (e) { lines.push('QC warning: ' + e); });
    if (r.notEntered && r.notEntered.length && r.printable) lines.push('Not on this print (no results yet): ' + r.notEntered.join(', ') + '.');
    return lines;
  }
  A['pp-approve'] = function (el) {
    var id = el.getAttribute('data-id');
    if (S.view === 'quick' && Q.order && Q.order.id === id) return save(true);
    el.disabled = true;
    ppSay({ kind: 'warn', title: 'Approving and opening the print…' });
    L.approvePrint(id).then(function (r) {
      el.disabled = false;
      var m = { kind: r.printable && !r.errors.length ? 'ok' : r.printable ? 'warn' : 'err', title: r.printable ? 'Approved — the report is opening to print.' : 'Not printed.', lines: approveLines(r) };
      if (S.view === 'ord' && S.order && S.order.id === id) { L.reloadOrder(r.order); ppSay(m); }
      else if (S.view === 'inv' && H.invReload) { H.invReload(m); }
      else ppSay(m);
    }).catch(function (e) { el.disabled = false; if (!e.login) ppSay({ kind: 'err', title: 'Not approved: ' + e.message }); });
  };

  // the grid reads like MediMaster's pen page: Sn, Particular, Finding, Flag, Ref-Range, Unit, then S (show the row on the
  // report) and Print (print the test at all) from the row controls (lab8.js, feature labRowCtl)
  var rc = function () { return !!(H.quickRowHead && H.quickRowHead()); };
  var ncol = function () { return rc() ? 8 : 6; };
  var sn = 0;
  var WIDE = 'niko.lab.qrWide';
  function wide() { try { return localStorage.getItem(WIDE) === '1'; } catch (_) { return false; } }
  L.NAV.push({ k: 'quick', label: 'Quick Report', show: allowed });

  var DONE = ['verified', 'sent'];
  function locked(i) { return DONE.indexOf(i.status) >= 0; }
  function canType(i) { return Q.order && Q.order.can.enter && !locked(i) && i.status !== 'cancelled'; }
  function msgHtml(m) {
    if (!m) return '';
    return '<div class="alert ' + (m.kind || 'ok') + '">' + (m.title ? '<b>' + esc(m.title) + '</b>' : '') +
      (m.lines && m.lines.length ? '<ul class="qr-lines">' + m.lines.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }

  // ------------------------------------------------------------- the open box (finder)
  V.quick = function (parts) {
    if (parts && parts[0]) return openOrder(parts[0]);
    $('#app').classList.remove('qr-full');
    Q.order = null; Q.dirty = false;
    var d = Q.done, m = Q.msg; Q.msg = null;
    var nw = L.quickNewAllowed && L.quickNewAllowed();
    L.app('<h1>Quick Report <span class="small muted">type the whole bill in one grid</span></h1>' +
      (nw ? '<div class="qn-tabs" role="tablist"><span class="btn blue" role="tab" aria-selected="true">Find a bill <span class="kbd">Ctrl+.</span></span><button class="btn ghost" type="button" role="tab" aria-selected="false" data-a="q-new" title="A report without a bill: type the patient and the investigations">New report (no bill) <span class="kbd">Alt+R</span></button></div>' : '') +
      (d ? '<div class="alert ok qr-done"><b>Approved: ' + esc(d.patient) + ' · ' + esc(d.labNo) + '</b> (' + esc(d.tests) + ')' +
        '<div class="row" style="margin-top:6px"><button class="btn blue" type="button" data-a="q-print" data-id="' + esc(d.id) + '">Print report</button>' +
        (H.designSelect ? H.designSelect() : '<button class="btn ghost" type="button" data-a="q-print" data-id="' + esc(d.id) + '" data-lh="0">Print on the letter pad (no letterhead)</button>') +
        '<a class="btn ghost" href="#ord/' + esc(d.id) + '">Open the order (send the report)</a></div></div>' : '') + msgHtml(m) +
      '<form class="card" data-form="qfind" autocomplete="off"><label class="f" for="qfind">Lab no., bill no., patient name or phone' +
      '<input class="inp qr-find" id="qfind" data-c="qfind" value="' + esc(Q.q) + '" placeholder="e.g. 12, L-8384-000012, NA/01079/B, Ram, 98…" aria-controls="qlist" aria-describedby="qhelp"></label>' +
      '<p class="small muted" id="qhelp">↑ ↓ choose, Enter opens. Shortcuts anywhere in the lab portal: <span class="kbd">Ctrl</span>+<span class="kbd">.</span> or <span class="kbd">Alt</span>+<span class="kbd">Q</span> opens this box' + (nw ? '; <span class="kbd">Alt</span>+<span class="kbd">R</span> starts a new report without a bill' : '') + '.</p>' +
      '<div id="qlist" class="qr-list" role="listbox" aria-label="Matching orders"><p class="muted small">Loading…</p></div></form>');
    var i = $('#qfind'); if (i) { i.focus(); i.select(); }
    find();
  };
  var fT = null;
  function find() {
    var q = Q.q;
    api('GET', '/api/l/quick/find?q=' + encodeURIComponent(q)).then(function (r) {
      if (q !== Q.q || !$('#qlist')) return;
      Q.list = r.list; Q.listQ = q; Q.sel = 0; drawList();
    }).catch(L.fail($('#qlist')));
  }
  function drawList() {
    var box = $('#qlist'); if (!box) return;
    if (!Q.list.length) { box.innerHTML = '<p class="muted small">' + (Q.q ? 'No order matches “' + esc(Q.q) + '”. Check the number, or search by the patient’s name or phone.' : 'No orders are waiting for results in the last 7 days. Type a lab no., bill no., name or phone.') + '</p>'; return; }
    box.innerHTML = Q.list.map(function (o, k) {
      var p = o.patient;
      return '<button type="button" class="qr-opt' + (k === Q.sel ? ' sel' : '') + '" role="option" aria-selected="' + (k === Q.sel) + '" data-a="q-open" data-id="' + esc(o.id) + '" tabindex="-1">' +
        '<span class="mono"><b>' + esc(o.labNo) + '</b></span>' + (o.billNo ? ' <span class="small muted">bill ' + esc(o.billNo) + '</span>' : '') +
        ' · <b>' + esc(p.name) + '</b> <span class="small muted">' + esc(L.age(p)) + ' / ' + esc(p.sex || '') + (p.phone ? ' · ' + esc(p.phone) : '') + '</span>' +
        '<span class="small"> · ' + esc(o.tests.join(', ')) + '</span> ' + chip(o.status) + (o.priority !== 'routine' ? ' ' + chip(o.priority, o.priority.toUpperCase()) : '') +
        (o.today ? ' <span class="chip ok">today</span>' : ' <span class="small muted">' + esc(L.bs(o.date)) + '</span>') + '</button>';
    }).join('');
  }
  IN.qfind = function (el) { Q.q = el.value.trim(); clearTimeout(fT); fT = setTimeout(find, 200); };
  F.qfind = function () {
    clearTimeout(fT);
    var v = ($('#qfind') || { value: '' }).value.trim(), o = Q.list[Q.sel];
    if (o && Q.listQ === v) return L.go('quick/' + o.id);
    Q.q = v;
    api('GET', '/api/l/quick/find?q=' + encodeURIComponent(v)).then(function (r) { Q.list = r.list; Q.listQ = v; Q.sel = 0; drawList(); if (r.list.length === 1) L.go('quick/' + r.list[0].id); }).catch(L.fail($('#qlist')));
  };
  A['q-open'] = function (el) { L.go('quick/' + el.getAttribute('data-id')); };
  function openBox() {
    if (Q.dirty && !confirm('Some results are typed but not saved. Leave them and open another bill?')) return;
    Q.dirty = false;
    if (S.view === 'quick' && !Q.order) { var i = $('#qfind'); if (i) { i.focus(); i.select(); } return; }
    L.go('quick');
  }

  // ------------------------------------------------------------- the grid
  function openOrder(id) {
    if (!Q.order || Q.order.id !== id) L.loading();
    api('GET', '/api/l/orders/' + encodeURIComponent(id)).then(function (o) {
      Q.order = o; Q.dirty = false; Q.done = null;
      var mk = Q.made; Q.made = null;
      var nt = Q.note; Q.note = null; if (nt && nt.labNo === o.labNo) Q.msg = nt.msg;
      if (mk && mk.labNo === o.labNo) Q.msg = { kind: 'ok', title: 'Report ' + o.labNo + ' made, with no bill. Type the results below.', lines: [].concat(mk.registered ? ['New walk-in patient ' + mk.hn + ' added to the hospital register (provisional; the desk can complete the details later).'] : [],
        (mk.adhoc || []).map(function (t) { return 'New investigation saved as test ' + t.code + ' (' + t.name + '): pick it from the list next time. Its ranges are marked “under review” for the pathologist.'; }),
        ['Sample ' + o.samples.map(function (s) { return s.id; }).join(', ') + ' marked as collected; saving results marks it received.']) };
      draw(true);
    }).catch(L.fail($('#app')));
  }
  function rangeOf(pp) { return pp.low === '' && pp.high === '' ? null : { low: pp.low, high: pp.high }; }
  function fillValue(pp) {
    if (pp.type === 'formula') return '';
    if (pp.default !== '' && pp.default != null) return String(pp.default);
    if (pp.type === 'choice') { var n = (pp.normal || []).filter(function (x) { return (pp.choices || []).indexOf(x) >= 0; })[0] || (pp.normal || [])[0]; if (n) return n; }
    if ((pp.type === 'choice' || pp.type === 'text') && pp.normalText && pp.normalText.length <= 60) return pp.normalText;
    return '';
  }
  function inputFor(i, pp, v) {
    var a = ' data-c="qv" data-item="' + esc(i.id) + '" data-code="' + esc(pp.code) + '" aria-label="' + esc(pp.name + ' result') + '"';
    if (pp.type === 'formula') return '<input class="qv calc"' + a + ' value="' + esc(v) + '" readonly tabindex="-1" title="Worked out: ' + esc(pp.formula) + '">';
    if (pp.type === 'text') return '<textarea class="qv" rows="1" maxlength="60"' + a + '>' + esc(v) + '</textarea>';
    if (pp.type === 'choice') {
      var lid = 'ql-' + i.id + '-' + pp.code;
      return '<input class="qv"' + a + ' value="' + esc(v) + '" list="' + esc(lid) + '" autocomplete="off" maxlength="60"><datalist id="' + esc(lid) + '">' + (pp.choices || []).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>';
    }
    return '<input class="qv"' + a + ' value="' + esc(v) + '" inputmode="decimal" autocomplete="off" maxlength="60">';
  }
  function itemRows(i) {
    var o = Q.order, st = chip(i.status), who = i.verifiedBy ? 'approved by ' + i.verifiedBy : i.completedBy ? 'completed by ' + i.completedBy : '';
    var head = '<tr class="qr-test" data-qi="' + esc(i.id) + '"><th colspan="' + (ncol() - (rc() && H.quickTestPrint ? 1 : 0)) + '"><span class="qr-tname">' + esc(i.name) + '</span>' + (i.testGroup ? ' <span class="small muted">' + esc(i.testGroup) + '</span>' : '') +
      (i.panelName ? ' <span class="small muted">· ' + esc(i.panelName) + '</span>' : '') + ' ' + st + (who ? ' <span class="small muted">' + esc(who) + '</span>' : '') + (H.quickTestTools && i.status !== 'cancelled' ? H.quickTestTools(i, canType(i)) : '') + '</th>' + (rc() && H.quickTestPrint ? H.quickTestPrint(i) : '') + '</tr>';
    if (i.status === 'cancelled') return '';
    var write = canType(i);
    if (i.layout === 'culture') return head + '<tr data-qi="' + esc(i.id) + '"><td colspan="' + ncol() + '" class="small">Culture and sensitivity is entered on the order page. <a href="#ord/' + esc(o.id) + '" tabindex="-1">Open the order</a></td></tr>';
    if (i.layout === 'narrative') {
      var n = i.narrative || {};
      return head + [['gross', 'Specimen / gross'], ['micro', 'Microscopy'], ['impression', 'Impression / diagnosis']].map(function (x) {
        return '<tr data-qi="' + esc(i.id) + '"><td class="qsn"></td><td>' + x[1] + '</td><td colspan="' + (ncol() - 2) + '">' + (write ? '<textarea class="qv qn" rows="' + (x[0] === 'micro' ? 3 : 2) + '" data-c="qn" data-item="' + esc(i.id) + '" data-k="' + x[0] + '" aria-label="' + esc(i.name + ' ' + x[1]) + '">' + esc(n[x[0]] || '') + '</textarea>' : esc(n[x[0]] || '—')) + '</td></tr>';
      }).join('');
    }
    var grp = '';
    var rows = (i.params || []).filter(function (pp) { return !pp.hidden; }).map(function (pp) {
      var r = (i.results || {})[pp.code] || {}, g = '';
      if (pp.group && pp.group !== grp) { grp = pp.group; g = '<tr class="grp" data-qi="' + esc(i.id) + '" data-grp="' + esc(pp.group) + '"><td colspan="' + ncol() + '">' + esc(pp.group) + '</td></tr>'; }
      var cell = write ? inputFor(i, pp, r.v || '') : '<b class="' + (r.flag ? 'flag ' + esc(r.flag) : '') + '">' + esc(r.v || '') + '</b>';
      return g + '<tr data-qi="' + esc(i.id) + '" data-item="' + esc(i.id) + '" data-code="' + esc(pp.code) + '" data-name="' + esc(pp.name) + '" data-pg="' + esc(pp.group || '') + '" class="' + (LIS.isCritical(r.flag) ? 'cr' : r.flag ? 'ab' : '') + (H.rowOff && H.rowOff(i, pp) ? ' rc-off' : '') + '">' +
        '<td class="qsn">' + (++sn) + '</td><td>' + esc(pp.name) + (pp.reviewNeeded ? ' <span class="chip urgent qr-rev" title="This reference range came from the old system or the starter list. The pathologist has not checked it yet.">range under review</span>' : '') + '</td>' +
        '<td>' + cell + '</td><td class="fl"><span class="flag ' + esc(r.flag || '') + '">' + esc(r.flag || '') + '</span></td>' +
        '<td class="small rng">' + esc(r.range || pp.range || '') + '</td><td class="small">' + esc(pp.unit || '') + '</td>' + (H.quickRowCell ? H.quickRowCell(i, pp) : '') + '</tr>';
    }).join('');
    return head + rows;
  }
  function critForms() {
    return Q.order.items.filter(function (i) { return (i.critical || []).length && !i.criticalNote && !locked(i); }).map(function (i) {
      return '<form class="alert err" data-form="qcrit" data-id="' + esc(i.id) + '"><b>Critical value in ' + esc(i.name) + ': ' + esc(i.critical.map(function (c) { return c.name + ' ' + c.value; }).join(', ')) + '.</b> Tell the doctor or ward now, then write who you told. It cannot be approved before this.' +
        '<div class="grid g3" style="margin-top:6px"><input class="inp" name="to" placeholder="Told to (name, role)" required aria-label="Told to"><input class="inp" name="note" placeholder="Read back / note" aria-label="Note"><button class="btn sm" type="submit">Record</button></div></form>';
    }).join('');
  }
  function draw(focus) {
    var o = Q.order, p = o.patient, m = Q.msg; Q.msg = null;
    var open = o.items.filter(function (i) { return canType(i); }).length, verifier = o.can.verify, pst = L.printState(o, verifier, o.can.approvers);
    var head = '<div class="card qr-head"><div class="row" style="justify-content:space-between;align-items:flex-start"><div>' +
      '<h1 style="margin:0">' + esc(p.name) + ' <span class="small muted">' + esc(L.age(p)) + ' / ' + esc(p.sex || '') + '</span></h1>' +
      '<div class="small"><span class="mono"><b>' + esc(o.labNo) + '</b></span>' + (o.money && o.money.billNo ? ' · bill ' + esc(o.money.billNo) : '') + ' · ' + esc(p.hn) + (p.phone ? ' · ' + esc(p.phone) : '') +
      ' · ' + chip(o.status) + (o.refDoctor && o.refDoctor.name ? ' · Ref. ' + esc(o.refDoctor.name) : '') + ' · ' + esc(L.when(o.at)) + '</div></div>' +
      // the print path (above): one main button. Someone who may approve: "Save & print" (save, approve, print: Ctrl+Enter
      // or Ctrl+P); someone who cannot: Save, and Print (approved tests, or the preliminary copy while it waits)
      '<div class="row qr-btns">' + (open ? '<button class="btn ghost" type="button" data-a="q-normal" title="Fill the empty boxes that have a normal value (Alt+N)">All normal <span class="kbd">Alt+N</span></button>' : '') +
      (open && verifier ? '<button class="btn green qr-main" type="button" data-a="q-approve" title="Save what you typed, approve the complete tests and print (Ctrl+Enter or Ctrl+P)">Save &amp; print <span class="kbd">Ctrl+Enter</span></button>' +
        '<button class="btn ghost" type="button" data-a="q-save" title="Save without approving (Ctrl+S)">Save only <span class="kbd">Ctrl+S</span></button>' : '') +
      (open && !verifier ? '<button class="btn qr-main" type="button" data-a="q-save">Save <span class="kbd">Ctrl+Enter</span></button>' : '') +
      (!open || !verifier ? L.printButton(o.id, pst) : '') + (H.designSelect ? H.designSelect() : '') +
      // compact: the order page and "Another bill" (Ctrl+. still works) are under More
      L.more(['<a class="btn ghost" href="#ord/' + esc(o.id) + '" role="menuitem">Order page</a>', '<button class="btn ghost" type="button" data-a="q-next" role="menuitem">Another bill <span class="kbd">Ctrl+.</span></button>']) + '</div></div>' +
      (open && verifier ? '<p class="small pp-line">' + (pst.kind === 'approve' ? 'Not approved yet — ' : '') + '<b>Save &amp; print</b> saves what you typed, approves the complete tests and opens the print.</p>' : L.printLine(pst)) +
      '<div id="qmsg" aria-live="polite">' + msgHtml(m) + '</div>' + critForms() + '</div>' + (L.sigPicker ? L.sigPicker(o) : '');
    var help = open ? '<p class="small muted qr-help"><span class="kbd">Enter</span> or <span class="kbd">Tab</span> next box · <span class="kbd">Shift+Enter</span> back · ' +
      (verifier ? '<span class="kbd">Ctrl+Enter</span> or <span class="kbd">Ctrl+P</span> save &amp; print · <span class="kbd">Ctrl+S</span> save only · ' : '<span class="kbd">Ctrl+Enter</span> save · <span class="kbd">Ctrl+P</span> print · ') + 'A test with every box filled is saved as complete; the rest as partial. Grey boxes are worked out by a formula.' +
      (rc() ? ' <b>S</b>: untick to leave the row off the report; <b>Print</b>: untick to leave the whole test off.' : '') + '</p>' :
      (!o.can.enter ? '<p class="alert warn">Your lab role cannot enter results. Ask the lab admin for the technician role.</p>' : '');
    sn = 0;
    var table = '<div class="card"><div class="row" style="justify-content:flex-end;margin-bottom:4px">' + filterBar(o) + '<button class="btn sm ghost" type="button" data-a="q-wide" aria-pressed="' + wide() + '" title="Use the whole width of the screen for the grid">' + (wide() ? 'Normal columns' : 'Expand columns') + '</button></div>' +
      '<div class="tw"><table class="rg qr' + (wide() ? ' qr-wide' : '') + '"><thead><tr><th class="qsn">Sn</th><th>Particular</th><th>Finding</th><th>Flag</th><th>Ref-Range</th><th>Unit</th>' + (H.quickRowHead ? H.quickRowHead() : '') + '</tr></thead><tbody>' +
      o.items.map(itemRows).join('') + '</tbody></table></div>' + help + '</div>';
    L.app(head + table);
    $('#app').classList.toggle('qr-full', wide());
    prefill();
    calc();
    applyFilter();
    if (focus) { var bx = boxes(), first = bx.filter(function (x) { return !x.value; })[0] || bx[0]; if (first) first.focus(); else { var b = $('[data-a=q-print]') || $('[data-a=q-next]'); if (b) b.focus(); } }
  }
  // MediMaster's Perform Report filters: test group (or department) and "Particular" (the row name). Rows are only hidden,
  // so typed values stay; Enter / Tab skip hidden boxes. The choice stays for the next bill until it is cleared.
  Q.filt = { grp: '', q: '' };
  function groupsOf(o) {
    var seen = {}, out = [];
    o.items.forEach(function (i) { if (i.status === 'cancelled') return; var g = i.testGroup || i.dept || ''; if (g && !seen[g]) { seen[g] = 1; out.push(g); } });
    return out;
  }
  function filterBar(o) {
    var gs = groupsOf(o), f = Q.filt;
    if (f.grp && gs.indexOf(f.grp) < 0) f.grp = '';
    return '<div class="qr-filt" role="search"><label class="f">Test group<select class="inp" data-c="qfgrp">' + L.opt('', 'All groups', f.grp) + gs.map(function (g) { return L.opt(g, g, f.grp); }).join('') + '</select></label>' +
      '<label class="f">Particular<input class="inp" data-c="qfq" value="' + esc(f.q) + '" placeholder="e.g. Hb, sugar" autocomplete="off"></label>' +
      '<span class="small muted" id="qfn" aria-live="polite"></span></div>';
  }
  function applyFilter() {
    var o = Q.order; if (!o) return;
    var g = Q.filt.grp, q = Q.filt.q.trim().toLowerCase(), shown = 0, total = 0;
    o.items.forEach(function (i) {
      if (i.status === 'cancelled') return;
      var inGrp = !g || (i.testGroup || i.dept || '') === g, nameHit = !q || String(i.name).toLowerCase().indexOf(q) >= 0 || String(i.code).toLowerCase().indexOf(q) >= 0;
      var rows = $$('tr[data-qi="' + i.id + '"]'), any = false;
      rows.forEach(function (tr) {
        if (tr.classList.contains('qr-test') || tr.classList.contains('grp')) return;
        var nm = (tr.getAttribute('data-name') || '').toLowerCase(), hit = inGrp && (nameHit || (nm && nm.indexOf(q) >= 0) || (tr.getAttribute('data-code') || '').toLowerCase() === q);
        if (tr.hasAttribute('data-name')) total++;
        tr.classList.toggle('qr-hide', !hit); if (hit) { any = true; if (tr.hasAttribute('data-name')) shown++; }
      });
      rows.forEach(function (tr) {
        if (tr.classList.contains('qr-test')) tr.classList.toggle('qr-hide', !any);
        else if (tr.classList.contains('grp')) { var pg = tr.getAttribute('data-grp'); tr.classList.toggle('qr-hide', !rows.some(function (x) { return x.getAttribute('data-pg') === pg && !x.classList.contains('qr-hide'); })); }
      });
    });
    var n = $('#qfn'); if (n) n.textContent = g || q ? 'Showing ' + shown + ' of ' + total + ' rows' : '';
  }
  IN['ch:qfgrp'] = function (el) { Q.filt.grp = el.value; applyFilter(); };
  IN.qfq = function (el) { Q.filt.q = el.value; applyFilter(); };

  // results typed on the New report screen (lab11.js): put into the boxes of this order once, as typed-not-saved
  function prefill() {
    var v = Q.prefill, n = 0; Q.prefill = null;
    if (v) Object.keys(v).forEach(function (id) { Object.keys(v[id] || {}).forEach(function (code) { var el = $('tr[data-item="' + id + '"][data-code="' + code + '"] [data-c=qv]'); if (el && !el.readOnly && !el.value) { el.value = v[id][code]; n++; } }); });
    if (n) Q.dirty = true;
  }
  // Live flags and formulas while typing (the server works them out again on save). Values of the whole bill count, so
  // a formula may use a parameter of another test of the same order.
  function calc() {
    var o = Q.order; if (!o) return;
    var p = o.patient, vars = { AGE: p.ageDays != null ? p.ageDays / 365.25 : null, FEMALE: /^f/i.test(p.sex || '') ? 1 : 0, MALE: /^m/i.test(p.sex || '') ? 1 : 0 };
    o.items.forEach(function (i) { if (!canType(i)) Object.keys(i.results || {}).forEach(function (k) { var n = LIS.num(i.results[k].v); if (n != null && vars[k] == null) vars[k] = n; }); });
    $$('[data-c=qv]').forEach(function (el) { if (el.readOnly) return; var n = LIS.num(el.value); if (n != null) vars[el.getAttribute('data-code')] = n; });
    o.items.forEach(function (i) {
      if (!canType(i) || i.layout !== 'table') return;
      (i.params || []).forEach(function (pp) {
        var row = $('tr[data-item="' + i.id + '"][data-code="' + pp.code + '"]'); if (!row) return;
        var el = $('[data-c=qv]', row); if (!el) return;
        if (pp.type === 'formula') { var r = LIS.evalFormula(pp.formula, vars); el.value = r.value != null ? LIS.fmtNum(r.value, pp.dec) : ''; if (r.value != null) vars[pp.code] = Number(el.value); }
        var f = el.value.trim() === '' ? '' : LIS.flagOf({ type: pp.type, critLow: pp.critLow, critHigh: pp.critHigh, normal: pp.normal }, el.value.trim(), rangeOf(pp));
        var fl = $('.fl', row); fl.innerHTML = '<span class="flag ' + esc(f) + '">' + esc(f) + '</span>';
        fl.title = f === 'HH' || f === 'LL' ? 'Critical value' : f === 'H' ? 'High' : f === 'L' ? 'Low' : f === 'A' ? 'Not a normal answer' : '';
        row.classList.toggle('cr', LIS.isCritical(f)); row.classList.toggle('ab', !!f && !LIS.isCritical(f));
      });
    });
  }
  IN.qv = function () { Q.dirty = true; calc(); };
  IN.qn = function () { Q.dirty = true; };
  A['q-normal'] = function () {
    var n = 0;
    Q.order.items.forEach(function (i) {
      if (!canType(i) || i.layout !== 'table') return;
      (i.params || []).forEach(function (pp) {
        if (pp.hidden || pp.type === 'formula') return;
        var el = $('tr[data-item="' + i.id + '"][data-code="' + pp.code + '"] [data-c=qv]'); if (!el || el.value.trim() !== '') return;
        var v = fillValue(pp); if (v) { el.value = v; n++; }
      });
    });
    if (n) { Q.dirty = true; calc(); }
    showMsg(n ? { kind: 'ok', title: 'Filled ' + plural(n, 'empty box', 'empty boxes') + ' with the normal value. Check them, then save.' } : { kind: 'warn', title: 'No empty box has a normal value set. Type the results.' });
    var next = $$('.qv:not([readonly])').filter(function (x) { return !x.value.trim(); })[0]; if (next) next.focus();
  };
  function showMsg(m) { var b = $('#qmsg'); if (b) b.innerHTML = msgHtml(m); }

  // ------------------------------------------------------------- save / approve
  function collect() {
    var items = {};
    $$('[data-c=qv]').forEach(function (el) { if (el.readOnly) return; var id = el.getAttribute('data-item'); items[id] = items[id] || { values: {} }; items[id].values[el.getAttribute('data-code')] = el.value.trim(); });
    $$('[data-c=qn]').forEach(function (el) { var id = el.getAttribute('data-item'); items[id] = items[id] || {}; items[id].narrative = items[id].narrative || {}; items[id].narrative[el.getAttribute('data-k')] = el.value; });
    return items;
  }
  var busy = false;
  function save(verify, then) {
    if (busy || !Q.order) return;
    if (verify && !Q.order.can.verify) return showMsg({ kind: 'err', title: 'Only a verifier (pathologist) can approve. Press Ctrl+Enter to save.' });
    var w = verify ? preOpen() : null; // Save & print: the print window (only without the Print options panel)
    busy = true; showMsg({ kind: 'warn', title: verify ? 'Saving, approving and opening the print…' : 'Saving…' });
    $$('.qr-btns .btn').forEach(function (b) { b.disabled = true; });
    var id = Q.order.id;
    api('POST', '/api/l/quick/' + encodeURIComponent(id) + '/save', { items: collect(), verify: !!verify }).then(function (r) {
      busy = false; Q.dirty = false; Q.order = r.order;
      var lines = [];
      if (r.completed.length) lines.push('Complete: ' + r.completed.join(', ') + (verify ? '' : ' (ready to approve)'));
      if (!verify && r.unchanged.length && !r.saved.length) lines.push('No changes in: ' + r.unchanged.join(', '));
      if (r.partial.length) lines.push('Saved as partial (some boxes empty): ' + r.partial.join(', '));
      if (r.received.length) lines.push('Sample ' + r.received.join(', ') + ' marked as collected and received.');
      r.errors.forEach(function (e) { lines.push(e); });
      r.verifyErrors.forEach(function (e) { lines.push('Not approved: ' + e); });
      r.warnings.forEach(function (e) { lines.push('QC warning: ' + e); });
      if (r.critical.length) lines.push('Critical value: record who you told (box below) before approving.');
      // Save & print: print what is approved (also a bill approved before, printed again); the finder comes back for the
      // next bill when nothing on this one needs more work, else this bill stays open with the notes
      if (verify && r.printable) {
        var o = r.order, nothingNew = !r.verified.length && !r.saved.length;
        var vErr = r.verifyErrors.filter(function (e) { return !(nothingNew && /^Nothing to approve yet/.test(e)); });
        L.printPdf(o.id, w);
        if (!r.errors.length && !vErr.length && !r.critical.length && !r.partial.length) {
          Q.done = { id: o.id, labNo: o.labNo, patient: o.patient.name, tests: o.items.filter(locked).map(function (i) { return i.short || i.code; }).join(', ') };
          Q.msg = lines.length && (r.warnings.length || r.received.length) ? { kind: 'ok', title: 'Notes on this bill:', lines: lines } : null;
          Q.q = ''; Q.order = null; L.go('quick');
          return;
        }
        Q.msg = { kind: 'warn', title: 'The approved tests are opening to print. Some tests on this bill still need you:', lines: lines };
        draw(false);
        return;
      }
      if (w) w.close();
      var bad = r.errors.length || r.verifyErrors.length || r.critical.length;
      Q.msg = { kind: bad ? 'warn' : 'ok', title: r.saved.length ? 'Saved ' + plural(r.saved.length, 'test') + ' at ' + L.clock(new Date().toISOString()) + '.' : (bad ? 'Nothing was saved.' : 'Nothing new to save.'), lines: lines };
      draw(false);
      if (then === 'print') { var pb = $('[data-a=pp-print]'); if (pb) A['pp-print'](pb); }
      var crit = $('[data-form=qcrit] [name=to]');
      if (crit) crit.focus(); else { var next = $$('.qv:not([readonly])').filter(function (x) { return !x.value.trim(); })[0]; if (next) next.focus(); else { var b = verify ? null : $('[data-a=q-approve]'); if (b) b.focus(); } }
    }).catch(function (e) {
      if (w) w.close();
      busy = false; $$('.qr-btns .btn').forEach(function (b) { b.disabled = false; });
      if (e.login) return;
      showMsg({ kind: 'err', title: 'Not saved: ' + e.message, lines: e.offline ? ['Your typing is still here. Press the button again when the internet is back.'] : [] });
    });
  }
  A['q-save'] = function () { save(false); };
  A['q-approve'] = function () { save(true); };
  A['q-next'] = function () { openBox(); };
  A['q-wide'] = function () {
    try { localStorage.setItem(WIDE, wide() ? '0' : '1'); } catch (_) { /* private window: not remembered */ }
    var on2 = wide(), t = $('table.rg.qr'), b = $('[data-a=q-wide]');
    if (t) t.classList.toggle('qr-wide', on2); $('#app').classList.toggle('qr-full', on2);
    if (b) { b.textContent = on2 ? 'Normal columns' : 'Expand columns'; b.setAttribute('aria-pressed', String(on2)); }
  };
  A['q-print'] = function (el) { L.openPdf(el.getAttribute('data-lh') === '0' ? '/api/l/orders/' + encodeURIComponent(el.getAttribute('data-id')) + '/pdf?print=1&lh=0' : withDesign('/api/l/orders/' + encodeURIComponent(el.getAttribute('data-id')) + '/pdf')); };
  F.qcrit = function (f) {
    var id = f.getAttribute('data-id');
    api('POST', '/api/l/orders/' + encodeURIComponent(Q.order.id) + '/items/' + encodeURIComponent(id) + '/critical', { to: f.to.value, note: f.note.value }).then(function () {
      return api('GET', '/api/l/orders/' + encodeURIComponent(Q.order.id));
    }).then(function (o) { Q.order = o; Q.msg = { kind: 'ok', title: 'Recorded. You can approve now.' }; draw(false); var b = $('[data-a=q-approve]'); if (b) b.focus(); }).catch(L.fail(f));
  };

  // ------------------------------------------------------------- keyboard
  function boxes() { return $$('.qv').filter(function (x) { return !x.readOnly && !x.disabled && !(x.closest && x.closest('.qr-hide')); }); }
  document.addEventListener('keydown', function (e) {
    if (!S.me || !S.me.lab) return;
    // Ctrl+. (as in MediMaster) or Alt+Q: the open box, from anywhere in the lab portal
    if ((e.ctrlKey && !e.altKey && (e.key === '.' || e.code === 'Period')) || (e.altKey && !e.ctrlKey && (e.code === 'KeyQ' || e.key === 'q' || e.key === 'Q'))) {
      if (!allowed()) return;
      e.preventDefault(); openBox(); return;
    }
    if (S.view !== 'quick') return;
    var t = e.target, c = t.getAttribute && t.getAttribute('data-c');
    if (!Q.order) {
      if (c !== 'qfind') return;
      var n = Q.list.length;
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); Q.sel = (Q.sel + 1) % n; drawList(); }
      else if (e.key === 'ArrowUp' && n) { e.preventDefault(); Q.sel = (Q.sel - 1 + n) % n; drawList(); }
      else if (e.key === 'Escape') { t.value = ''; Q.q = ''; find(); }
      return;
    }
    // Ctrl+Enter / Ctrl+P: Save & print for someone who may approve, else save (Ctrl+P then shows Print); Ctrl+S: save only
    var vf = !!(Q.order.can && Q.order.can.verify), typable = Q.order.items.some(canType);
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!typable) { var pb0 = $('[data-a=pp-print]'); if (pb0) A['pp-print'](pb0); return; } save(vf || !!e.shiftKey); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyP' || e.key === 'p' || e.key === 'P')) {
      e.preventDefault();
      if (vf && typable) return save(true);
      if (typable && Q.dirty) return save(false, 'print');
      var pb = $('[data-a=pp-print]'); if (pb) A['pp-print'](pb); return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyS' || e.key === 's' || e.key === 'S')) { e.preventDefault(); if (typable) save(false); return; }
    if (e.altKey && (e.code === 'KeyN' || e.key === 'n' || e.key === 'N')) { e.preventDefault(); A['q-normal'](); return; }
    if (e.key === 'Enter' && !e.altKey && (c === 'qv' || (c === 'qn' && e.shiftKey))) {
      // big narrative boxes keep Enter for a new line; Tab moves on from them
      e.preventDefault();
      var all = boxes(), k = all.indexOf(t), next = all[k + (e.shiftKey ? -1 : 1)];
      if (next) { next.focus(); if (next.select) next.select(); }
      else if (!e.shiftKey) { var b = $('[data-a=q-save]'); if (b) b.focus(); }
    }
  });
  window.addEventListener('beforeunload', function (e) { if (S.view === 'quick' && Q.order && Q.dirty) { e.preventDefault(); e.returnValue = ''; } });
}());
