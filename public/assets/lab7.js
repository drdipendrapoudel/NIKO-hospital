/* NIKO Hospital — lab portal, part 7: Quick Report (feature "labQuick"), laid out like MediMaster's "Perform Report"
   (the owner's minimum): breadcrumb, "Search today's bill" type-ahead, Test Report List / New Report; the patient card
   (CONTACT, REFERRAL, BILL, TEST GROUP, PRINT DESIGN); the dense grid (Sn | Particular | Finding | Flag | Ref-Range | Unit
   | S | Print) with Reset order / Expand columns and the F / CM / RI / PB marks; GENERAL (upload PDF, print design,
   switches Close window / Reorder / Auto calc / Auto approve, remembered per person) and NOTIFICATION (send after
   approval) tabs; ACTIONS (status, Close, Save, Save & Print). Save goes through the same result-entry and verify code
   on the server as the order page (lis-quick.js); typing results here marks the sample collected and received. */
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
  L.quickClean = function () { Q.dirty = false; };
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
    if (S.view === 'quick' && Q.order && Q.order.id === id) return save(true, true);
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

  // ------------------------------------------------------------- the screen (MediMaster's "Perform Report", the owner's minimum)
  //   top bar     Pathology Lab / Quick Report · "Search today's bill" (type-ahead) · Test Report List · New Report
  //   header      patient line; CONTACT / REFERRAL / BILL; TEST GROUP (multi) and PRINT DESIGN
  //   grid        Reset order · Expand columns; Sn | Particular (filter) | Finding | Flag | Ref-Range | Unit | S | Print
  //   bottom      GENERAL (upload PDF, print design, switches Close window / Reorder / Auto calc / Auto approve) and
  //               NOTIFICATION (send after approval); ACTIONS: status, Close, Save, Save & Print
  // S in the head ticks every row for the print; Print per row = the row on the printed report (row controls, lab8.js).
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
      (m.lines && m.lines.length ? '<ul class="qr-lines">' + m.lines.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') + (m.html || '') + '</div>';
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }

  // ------------------------------------------------------------- the switches (per person, on this computer)
  // Close window: after a save that needs nothing more, back to the Test Report List. Reorder: drag a test's heading or
  // Ctrl+↑ ↓. Auto calc: formulas worked out while typing. Auto approve: Save approves too (only for someone who may
  // approve; the server still applies the self-approval rule, the critical-value rule and the QC gate).
  // Notification: where the report goes once it is approved.
  var CH = [['whatsapp', 'WhatsApp'], ['sms', 'SMS'], ['email', 'Email'], ['account', 'Website account']];
  function optKey() { var m = S.me && S.me.me; return 'niko.lab.qrOpts.' + ((m && (m.id || m.email)) || 'x'); }
  function opts() {
    if (Q.opts && Q.optsFor === optKey()) return Q.opts;
    var d = { close: false, reorder: true, calc: true, approve: null, send: {} };
    try { var v = JSON.parse(localStorage.getItem(optKey()) || 'null'); if (v && typeof v === 'object') Object.keys(d).forEach(function (k) { if (v[k] !== undefined) d[k] = v[k]; }); } catch (_) { /* private window: defaults */ }
    if (!d.send || typeof d.send !== 'object') d.send = {};
    Q.opts = d; Q.optsFor = optKey();
    return d;
  }
  function keepOpts() { try { localStorage.setItem(optKey(), JSON.stringify(opts())); } catch (_) { /* private window: lasts until the page is closed */ } }
  function mayApprove() { return !!(Q.order && Q.order.can && Q.order.can.verify); }
  // Auto approve: on by default for someone who may approve
  function autoApprove() { var o = opts(); return mayApprove() && (o.approve == null ? true : !!o.approve); }
  function sendTo() { var s = opts().send; return CH.map(function (c) { return c[0]; }).filter(function (k) { return s[k]; }); }

  // ------------------------------------------------------------- open a bill
  function openOrder(id) {
    if (!Q.order || Q.order.id !== id) L.loading();
    api('GET', '/api/l/orders/' + encodeURIComponent(id)).then(function (o) {
      if (!Q.order || Q.order.id !== o.id) Q.cm = {};
      Q.order = o; Q.dirty = false; Q.done = null;
      var mk = Q.made; Q.made = null;
      var nt = Q.note; Q.note = null; if (nt && nt.labNo === o.labNo) Q.msg = nt.msg;
      if (mk && mk.labNo === o.labNo) Q.msg = { kind: 'ok', title: 'Report ' + o.labNo + ' made, with no bill. Type the results below.', lines: [].concat(mk.registered ? ['New walk-in patient ' + mk.hn + ' added to the hospital register (provisional; the desk can complete the details later).'] : [],
        (mk.adhoc || []).map(function (t) { return 'New investigation saved as test ' + t.code + ' (' + t.name + '): pick it from the list next time. Its ranges are marked “under review” for the pathologist.'; }),
        ['Sample ' + o.samples.map(function (s) { return s.id; }).join(', ') + ' marked as collected; saving results marks it received.']) };
      draw(true);
    }).catch(L.fail($('#app')));
  }
  function goBill(id) {
    if (Q.order && Q.order.id === id) return;
    if (Q.dirty && !confirm('Some results are typed but not saved. Leave them and open another bill?')) return;
    Q.dirty = false; L.go('quick/' + id);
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
    if (pp.type === 'formula') return '<input class="qv calc"' + a + ' value="' + esc(v) + '" readonly tabindex="-1" title="F — formula, worked out: ' + esc(pp.formula) + '">';
    if (pp.type === 'text') return '<textarea class="qv" rows="1" maxlength="60"' + a + '>' + esc(v) + '</textarea>';
    if (pp.type === 'choice') {
      var lid = 'ql-' + i.id + '-' + pp.code;
      return '<input class="qv"' + a + ' value="' + esc(v) + '" list="' + esc(lid) + '" autocomplete="off" maxlength="60"><datalist id="' + esc(lid) + '">' + (pp.choices || []).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>';
    }
    return '<input class="qv"' + a + ' value="' + esc(v) + '" inputmode="decimal" autocomplete="off" maxlength="60">';
  }
  // the patient's previous approved value, faint, next to the box (a delta-check warning makes it amber)
  function prevHtml(pp, r) {
    var pv = pp.prev; if (!pv) return '';
    return '<span class="qr-prev' + (r && r.delta ? ' qr-delta' : '') + '" title="' + esc('Previous result: ' + pv.value + (pv.labNo ? ' (' + pv.labNo + ', ' + L.bs(String(pv.at).slice(0, 10)) + ')' : '') + (r && r.delta ? ' — changed a lot since then (delta check)' : '')) + '">prev ' + esc(pv.value) + '</span>';
  }
  function hasFormula(i) { return (i.params || []).some(function (pp) { return pp.type === 'formula' && !pp.hidden; }); }
  function testTools(i, write) {
    var b = '';
    if (write && i.layout === 'table' && hasFormula(i)) b += '<button class="qr-mk" type="button" data-a="q-f" tabindex="-1" title="F — formula: work out the formula rows of this test now (Auto calc does it while you type)">F</button>';
    if (i.status !== 'cancelled' && i.layout !== 'culture') b += '<button class="qr-mk' + (i.remark || Q.cm[i.id] ? ' on' : '') + '" type="button" data-a="q-cm" data-item="' + esc(i.id) + '" tabindex="-1" aria-pressed="' + !!(i.remark || Q.cm[i.id]) + '" title="CM — comment: a note printed under this test (Alt+C)">CM</button>';
    return b + (H.quickTestTools && i.status !== 'cancelled' ? H.quickTestTools(i, write) : '');
  }
  function itemRows(i) {
    if (i.status === 'cancelled') return '';
    var o = Q.order, st = chip(i.status), who = i.verifiedBy ? 'approved by ' + i.verifiedBy : i.completedBy ? 'completed by ' + i.completedBy : '', write = canType(i), op = opts();
    var span = ncol() - (rc() && H.quickTestPrint ? 2 : 0);
    var head = '<tr class="qr-test" data-qi="' + esc(i.id) + '"' + (op.reorder ? ' draggable="true"' : '') + '><th colspan="' + span + '">' + (op.reorder ? '<span class="qr-drag" title="Drag to move this test on the report (or Ctrl+↑ / Ctrl+↓)" aria-hidden="true">⠿</span>' : '') +
      '<span class="qr-tname">' + esc(i.name) + '</span>' + (i.testGroup ? ' <span class="qr-tg">' + esc(i.testGroup) + '</span>' : '') +
      (i.panelName ? ' <span class="qr-tg">· ' + esc(i.panelName) + '</span>' : '') + ' ' + st + (who ? ' <span class="qr-tg">' + esc(who) + '</span>' : '') +
      '<span class="qr-tools2">' + testTools(i, write) + '</span></th>' + (rc() && H.quickTestPrint ? H.quickTestPrint(i) : '') + '</tr>';
    var cm = '';
    if (i.layout !== 'culture' && (i.remark || Q.cm[i.id])) {
      cm = '<tr class="qr-cm" data-qi="' + esc(i.id) + '"><td class="qsn"></td><td class="small qr-cml">Comment</td><td colspan="' + (ncol() - 2) + '">' +
        (write ? '<input class="qcm" data-c="qcm" data-item="' + esc(i.id) + '" value="' + esc(i.remark || '') + '" maxlength="800" autocomplete="off" aria-label="' + esc(i.name + ' comment') + '" placeholder="Comment printed under the test">' : '<span class="small">' + esc(i.remark || '') + '</span>') + '</td></tr>';
    }
    if (i.layout === 'culture') return head + '<tr data-qi="' + esc(i.id) + '"><td colspan="' + ncol() + '" class="small">Culture and sensitivity is entered on the order page. <a href="#ord/' + esc(o.id) + '" tabindex="-1">Open the order</a></td></tr>';
    if (i.layout === 'narrative') {
      var n = i.narrative || {};
      return head + [['gross', 'Specimen / gross'], ['micro', 'Microscopy'], ['impression', 'Impression / diagnosis']].map(function (x) {
        return '<tr data-qi="' + esc(i.id) + '"><td class="qsn"></td><td>' + x[1] + '</td><td colspan="' + (ncol() - 2) + '">' + (write ? '<textarea class="qv qn" rows="' + (x[0] === 'micro' ? 3 : 2) + '" data-c="qn" data-item="' + esc(i.id) + '" data-k="' + x[0] + '" aria-label="' + esc(i.name + ' ' + x[1]) + '">' + esc(n[x[0]] || '') + '</textarea>' : esc(n[x[0]] || '—')) + '</td></tr>';
      }).join('') + cm;
    }
    var grp = '';
    var rows = (i.params || []).filter(function (pp) { return !pp.hidden; }).map(function (pp) {
      var r = (i.results || {})[pp.code] || {}, g = '';
      if (pp.group && pp.group !== grp) { grp = pp.group; g = '<tr class="grp" data-qi="' + esc(i.id) + '" data-grp="' + esc(pp.group) + '"><td colspan="' + ncol() + '">' + esc(pp.group) + '</td></tr>'; }
      var cell = write ? inputFor(i, pp, r.v || '') : '<b class="' + (r.flag ? 'flag ' + esc(r.flag) : '') + '">' + esc(r.v || '') + '</b>';
      return g + '<tr data-qi="' + esc(i.id) + '" data-item="' + esc(i.id) + '" data-code="' + esc(pp.code) + '" data-name="' + esc(pp.name) + '" data-pg="' + esc(pp.group || '') + '" class="' + (LIS.isCritical(r.flag) ? 'cr' : r.flag ? 'ab' : '') + (H.rowOff && H.rowOff(i, pp) ? ' rc-off' : '') + '">' +
        '<td class="qsn">' + (++sn) + '</td><td>' + esc(pp.name) + (pp.type === 'formula' ? ' <span class="qr-fx" title="' + esc('Formula: ' + pp.formula) + '">F</span>' : '') + (pp.reviewNeeded ? ' <span class="chip urgent qr-rev" title="This reference range came from the old system or the starter list. The pathologist has not checked it yet.">range under review</span>' : '') + '</td>' +
        '<td class="qr-fd">' + cell + prevHtml(pp, r) + '</td><td class="fl"><span class="flag ' + esc(r.flag || '') + '">' + esc(r.flag || '') + '</span></td>' +
        '<td class="small rng">' + esc(r.range || pp.range || '') + '</td><td class="small">' + esc(pp.unit || '') + '</td>' + (H.quickRowCell ? H.quickRowCell(i, pp) : '') + '</tr>';
    }).join('');
    return head + rows + cm;
  }
  function critForms() {
    return Q.order.items.filter(function (i) { return (i.critical || []).length && !i.criticalNote && !locked(i); }).map(function (i) {
      return '<form class="alert err" data-form="qcrit" data-id="' + esc(i.id) + '"><b>Critical value in ' + esc(i.name) + ': ' + esc(i.critical.map(function (c) { return c.name + ' ' + c.value; }).join(', ')) + '.</b> Tell the doctor or ward now, then write who you told. It cannot be approved before this.' +
        '<div class="grid g3" style="margin-top:6px"><input class="inp" name="to" placeholder="Told to (name, role)" required aria-label="Told to"><input class="inp" name="note" placeholder="Read back / note" aria-label="Note"><button class="btn sm" type="submit">Record</button></div></form>';
    }).join('');
  }
  // the bar above the screen
  function topBar() {
    var nw = L.quickNewAllowed && L.quickNewAllowed();
    return '<div class="qr-top"><nav class="qr-crumb" aria-label="Where you are"><a href="#inv">Pathology Lab</a><span aria-hidden="true">/</span><b>Quick Report</b></nav>' +
      '<form class="qr-bill" data-form="qbill" role="search" autocomplete="off"><input class="inp" id="qbill" data-c="qbill" placeholder="Search today’s bill — name or bill no" aria-label="Search today’s bill: name or bill no." title="Name, bill no., lab no. or phone. Ctrl+. also opens the bill finder."></form>' +
      '<a class="btn sm qr-teal" href="#inv" data-a="q-list" title="All bills and their reports (Investigation)">Test Report List</a>' +
      '<button class="btn sm blue" type="button" data-a="' + (nw ? 'q-new' : 'q-next') + '" title="' + (nw ? 'A new report without a bill (Alt+R)' : 'Open another bill (Ctrl+.)') + '">New Report</button></div>';
  }
  function cell(label, v) { return '<div class="qr-kv"><span>' + esc(label) + ':</span><b>' + (v ? esc(v) : '—') + '</b></div>'; }
  function col(title, rows) { return '<div class="qr-col"><div class="qr-sec">' + esc(title) + '</div>' + rows.map(function (r) { return cell(r[0], r[1]); }).join('') + '</div>'; }
  function designSel() { return H.designSelect ? H.designSelect(true) || '<span class="small muted">The lab’s print design</span>' : '<span class="small muted">The lab’s print design</span>'; }
  // a table test with every row's Print tick off and nothing typed is left off the report: it is not "waiting"
  function allOff(i) {
    var shown = (i.params || []).filter(function (p) { return !p.hidden; }).map(function (p) { return p.code; }), off = i.hide || [];
    return i.layout === 'table' && !locked(i) && i.status !== 'resulted' && shown.length > 0 && shown.every(function (c) { return off.indexOf(c) >= 0; });
  }
  function statusOf() {
    var its = Q.order.items.filter(function (i) { return i.status !== 'cancelled' && !allOff(i); });
    if (Q.dirty) return ['warn', '✎ Not saved'];
    if (its.length && its.every(locked)) return ['ok', '✓ Approved'];
    if (its.some(locked)) return ['ok', '✓ Partly approved'];
    if (its.some(function (i) { return i.status === 'resulted' || i.status === 'running'; })) return ['info', '✓ Saved'];
    return ['warn', '✎ Not saved'];
  }
  function chipNow() { var s = statusOf(); return '<span class="qr-st ' + s[0] + '" id="qst" role="status">' + esc(s[1]) + '</span>'; }
  function paintStatus() { var el = $('#qst'); if (!el) return; var s = statusOf(); el.className = 'qr-st ' + s[0]; el.textContent = s[1]; }
  function sw(k, label, title, on2, dis) {
    return '<label class="qr-sw' + (dis ? ' dis' : '') + '" title="' + esc(title) + '"><span class="qr-swl">' + esc(label) + '</span><input type="checkbox" role="switch" data-c="qopt" data-k="' + k + '"' + (on2 ? ' checked' : '') + (dis ? ' disabled' : '') + '><span class="qr-swk" aria-hidden="true"></span></label>';
  }
  function pdfPart(o) {
    if (NF && !NF.on('labPdfReport')) return '';
    var its = o.items.filter(function (i) { return i.status !== 'cancelled' && i.layout !== 'culture'; });
    if (!its.length) return '';
    var can = o.can.enter, have = its.filter(function (i) { return i.reportPdf; });
    return '<div class="qr-up"><span class="qr-lab">Upload PDF</span><div class="qr-upr">' +
      (can ? '<input type="file" id="qpdf" class="qr-file" accept="application/pdf,.pdf" aria-label="Choose the PDF">' +
        (its.length > 1 ? '<select class="inp qr-upt" id="qpdft" aria-label="Test the PDF is for">' + its.map(function (i) { return L.opt(i.id, i.short || i.code || i.name, ''); }).join('') + '</select>' : '<input type="hidden" id="qpdft" value="' + esc(its[0].id) + '">') +
        '<select class="inp qr-upt" id="qpdfm" aria-label="How the PDF prints"><option value="only">PDF alone</option><option value="append">After our page</option></select>' +
        '<button class="btn sm qr-go" type="button" data-a="q-pdf-up" title="For an outside lab’s report or a scan (PDF, up to 10 MB): the test then counts as complete, ready to approve">Upload</button><button class="btn sm qr-rm" type="button" data-a="q-pdf-del"' + (have.length ? '' : ' disabled') + '>Remove</button>' : '') + '</div>' +
      '<div class="small" id="qpdfmsg">' + (have.length ? have.map(function (i) { return '<a href="/api/l/orders/' + encodeURIComponent(o.id) + '/items/' + encodeURIComponent(i.id) + '/report-pdf" target="_blank" rel="noopener">' + esc(i.reportPdf.name) + '</a> <span class="muted">(' + esc(i.short || i.code) + ', ' + (i.reportPdf.mode === 'only' ? 'printed alone' : 'after our page') + ')</span>'; }).join(' · ') : '') + '</div></div>';
  }
  function draw(focus) {
    var o = Q.order, p = o.patient, m = Q.msg, op = opts(); Q.msg = null;
    var open = o.items.filter(canType).length, verifier = mayApprove(), pst = L.printState(o, verifier, o.can.approvers);
    var hd = '<div class="card qr-hd"><div class="qr-pline"><span class="qr-pname">' + esc(p.name) + '</span><span class="qr-pill">' + esc(L.age(p)) + ' / ' + esc(p.sex || '—') + '</span>' +
      '<span class="qr-pill">ID: <b class="mono">' + esc(p.hn || '—') + '</b></span>' + chip(o.status) + (o.priority && o.priority !== 'routine' ? ' ' + chip(o.priority, String(o.priority).toUpperCase()) : '') +
      '<span class="qr-plinks">' + L.more(['<a class="btn ghost" href="#ord/' + esc(o.id) + '" role="menuitem">Order page</a>', '<button class="btn ghost" type="button" data-a="q-next" role="menuitem">Another bill <span class="kbd">Ctrl+.</span></button>']) + '</span></div>' +
      '<div class="qr-cols">' + col('Contact', [['Mobile', p.phone], ['Email', p.email], ['Address', p.address]]) + col('Referral', [['Referred by', o.refDoctor && o.refDoctor.name], ['Client', o.client]]) +
      col('Bill', [['Voucher no', o.money && o.money.billNo], ['Lab no', o.labNo], ['Date', o.date ? L.bs(o.date) + ' (' + o.date + ')' : '']]) + '</div>' +
      '<div class="qr-sels"><div class="qr-selw"><span class="qr-lab" id="qgl">Test group</span>' + groupBox(o) + '</div><div class="qr-selw"><span class="qr-lab">Print design</span>' + designSel() + '</div></div>' +
      '<div id="qmsg" aria-live="polite">' + msgHtml(m) + '</div>' + critForms() + '</div>' + (L.sigPicker ? L.sigPicker(o) : '');
    sn = 0;
    var hint = '<span class="kbd">Ctrl</span>+<span class="kbd">↑</span>/<span class="kbd">↓</span> move · <b>F</b>: formula · <b>CM</b>: comment · <b>RI</b>: remove interpretation · <b>PB</b>: page break';
    var grid = '<div class="card qr-gc"><div class="qr-gbar"><span class="small muted qr-cnt" id="qfn" aria-live="polite"></span><span class="qr-gbtns">' +
      (op.reorder ? '<button class="btn sm qr-amber" type="button" data-a="q-reset" title="Put the tests back in the order they were billed">↻ Reset order</button>' : '') +
      '<button class="btn sm ghost" type="button" data-a="q-wide" aria-pressed="' + wide() + '" title="Use the whole width of the screen for the grid">' + (wide() ? '‹ Normal columns' : '› Expand columns') + '</button></span></div>' +
      '<div class="qr-hint small">' + hint + '</div>' +
      '<div class="tw"><table class="rg qr' + (wide() ? ' qr-wide' : '') + (op.reorder ? ' qr-ro' : '') + '"><thead><tr><th class="qsn">Sn.</th><th class="qr-ph"><span>Particular</span><input class="qr-pf" data-c="qfq" value="' + esc(Q.filt.q) + '" placeholder="filter" autocomplete="off" aria-label="Filter the rows by name"></th><th>Finding</th><th class="fl">Flag</th><th>Ref-Range</th><th>Unit</th>' + (H.quickRowHead ? H.quickRowHead() : '') + '</tr></thead><tbody>' +
      o.items.map(itemRows).join('') + '</tbody></table></div>' +
      (!o.can.enter ? '<p class="alert warn">Your lab role cannot enter results. Ask the lab admin for the technician role.</p>' : '') + '</div>';
    var gen = '<div class="qr-sec">Report file &amp; design</div><div class="qr-gen">' + pdfPart(o) + '<div class="qr-gd"><span class="qr-lab">Print design</span>' + designSel() + '</div></div>' +
      '<div class="qr-sec">Options</div><div class="qr-sws">' +
      sw('close', 'Close window', 'After a save that needs nothing more, go back to the Test Report List', op.close) +
      sw('reorder', 'Reorder', 'Move tests on the report: drag a test’s heading, or Ctrl+↑ / Ctrl+↓', op.reorder) +
      sw('calc', 'Auto calc', 'Work out formula rows (LDL, ratios…) while you type', op.calc) +
      sw('approve', 'Auto approve', verifier ? 'Save also approves the complete tests (critical values must be recorded first' + (o.can.selfVerify ? '' : '; someone else must approve what you entered') + ')' : 'Only a verifier (pathologist) can approve. Ask the lab admin.', autoApprove(), !verifier) + '</div>';
    var ntf = '<p class="small" style="margin:0 0 6px">When the report is approved, send it to the patient:</p><div class="qr-chs">' + CH.map(function (c) { return '<label class="row small"><input type="checkbox" data-c="qnt" value="' + c[0] + '"' + (op.send[c[0]] ? ' checked' : '') + '> ' + c[1] + '</label>'; }).join('') + '</div>' +
      '<div class="qr-ntfg"><label class="f">Mobile<input class="inp" data-c="qnphone" value="' + esc(p.phone || '') + '" inputmode="tel" autocomplete="off"></label><label class="f">Email<input class="inp" type="email" data-c="qnemail" value="' + esc(p.email || '') + '" autocomplete="off"></label></div>' +
      '<div class="row" style="margin-top:6px"><button class="btn sm" type="button" data-a="q-send"' + (o.items.some(locked) ? '' : ' disabled title="Nothing is approved yet"') + '>Send now</button><span class="small muted">The ticks are remembered for your next reports.</span></div><div id="qsendmsg"></div>';
    var tab = Q.tab || 'gen';
    var bottom = '<div class="qr-bot"><div class="card qr-opts"><div class="qr-tabs" role="tablist">' +
      '<button type="button" role="tab" data-a="q-tab" data-k="gen" aria-selected="' + (tab === 'gen') + '">General</button><button type="button" role="tab" data-a="q-tab" data-k="ntf" aria-selected="' + (tab === 'ntf') + '">Notification' + (sendTo().length ? ' <span class="qr-dot" title="Sends after approval">' + sendTo().length + '</span>' : '') + '</button></div>' +
      '<div class="qr-tabp" role="tabpanel" data-tab="gen"' + (tab === 'gen' ? '' : ' hidden') + '>' + gen + '</div><div class="qr-tabp" role="tabpanel" data-tab="ntf"' + (tab === 'ntf' ? '' : ' hidden') + '>' + ntf + '</div></div>' +
      '<div class="card qr-acts"><div class="qr-acth"><span class="qr-sec" style="margin:0">Actions</span>' + chipNow() + '</div><div class="qr-actb">' +
      '<button class="btn ghost" type="button" data-a="q-close" title="Back to the Test Report List">✕ Close</button><span class="qr-sp"></span>' +
      (open ? '<button class="btn blue" type="button" data-a="q-save" title="' + (autoApprove() ? 'Save and approve the complete tests (Auto approve is on)' : 'Save without approving') + ' (Ctrl+S)">Save</button>' : '') +
      '<button class="btn qr-sp-btn" type="button" data-a="q-saveprint" title="' + (open ? 'Save' + (autoApprove() ? ', approve' : '') + ' and print (Ctrl+P or Ctrl+Enter)' : 'Print (Ctrl+P)') + '">' + (open ? 'Save &amp; Print' : 'Print') + '</button></div>' +
      '<div class="qr-act2">' + (open ? '<button class="btn sm ghost" type="button" data-a="q-normal" title="Fill the empty boxes that have a normal value (Alt+N)">All normal <span class="kbd">Alt+N</span></button>' : '') +
      (!open && pst.kind !== 'print' ? L.printButton(o.id, pst, 'sm') : '') + '</div>' +
      '<p class="small qr-mode">' + modeLine(open, verifier, pst) + '<span class="qr-keys">' + (open ? '<span class="kbd">Ctrl+S</span> save · <span class="kbd">Ctrl+P</span> or <span class="kbd">Ctrl+Enter</span> save &amp; print · <span class="kbd">Enter</span> / <span class="kbd">↓</span> next box' : '<span class="kbd">Ctrl+P</span> print') + '</span></p></div></div>';
    L.app('<div class="qr2">' + topBar() + hd + grid + bottom + '</div>');
    $('#app').classList.toggle('qr-full', wide());
    prefill();
    calc();
    applyFilter();
    if (focus) { var bx = boxes(), first = bx.filter(function (x) { return !x.value; })[0] || bx[0]; if (first) first.focus(); else { var b = $('[data-a=q-saveprint]'); if (b) b.focus(); } }
  }
  function modeLine(open, verifier, pst) {
    if (!open) return pst.kind === 'print' ? 'Approved. <b>Print</b> opens the print with the design chosen above.' : L.printLine(pst).replace(/<\/?p[^>]*>/g, '');
    if (autoApprove()) return '<b>Auto approve</b> is on: Save approves the complete tests; Save &amp; Print also prints.';
    if (verifier) return 'Auto approve is off: Save keeps the results waiting for approval.';
    var w = (Q.order.can.approvers || []).join(', ') || 'a verifier (pathologist)';
    return 'Saved results wait for approval by <b>' + esc(w) + '</b>. Save &amp; Print then offers the preliminary copy.';
  }

  // ------------------------------------------------------------- filters: TEST GROUP (several) and the Particular box
  // Rows are only hidden, so typed values stay; Enter / ↓ skip hidden boxes. The groups stay chosen for the next bill.
  Q.filt = { grps: [], q: '' };
  Q.cm = {};
  function groupsOf(o) {
    var seen = {}, out = [];
    o.items.forEach(function (i) { if (i.status === 'cancelled') return; var g = i.testGroup || i.dept || ''; if (g && !seen[g]) { seen[g] = 1; out.push(g); } });
    return out;
  }
  function groupBox(o) {
    var gs = groupsOf(o), f = Q.filt;
    f.grps = f.grps.filter(function (g) { return gs.indexOf(g) >= 0; });
    var chips = f.grps.length ? f.grps.map(function (g) { return '<span class="qr-gchip">' + esc(g) + '<button type="button" data-a="q-grp-x" data-g="' + esc(g) + '" aria-label="Remove ' + esc(g) + '">×</button></span>'; }).join('') : '<span class="qr-gchip all">All</span>';
    var rest = gs.filter(function (g) { return f.grps.indexOf(g) < 0; });
    return '<div class="qr-gbox" role="group" aria-labelledby="qgl">' + chips + (rest.length ? '<select class="qr-gadd" data-c="qfgrp" aria-label="Add a test group"><option value="">+ group</option>' + rest.map(function (g) { return L.opt(g, g, ''); }).join('') + '</select>' : '') +
      (f.grps.length ? '<button type="button" class="qr-gclr" data-a="q-grp-x" data-g="" title="Show all groups" aria-label="Show all groups">×</button>' : '') + '</div>';
  }
  function redrawGroups() { var b = $('.qr-gbox'); if (b && Q.order) b.outerHTML = groupBox(Q.order); applyFilter(); }
  IN['ch:qfgrp'] = function (el) { if (el.value) Q.filt.grps.push(el.value); redrawGroups(); };
  A['q-grp-x'] = function (el) { var g = el.getAttribute('data-g'); Q.filt.grps = g ? Q.filt.grps.filter(function (x) { return x !== g; }) : []; redrawGroups(); };
  function applyFilter() {
    var o = Q.order; if (!o) return;
    var gs = Q.filt.grps, q = Q.filt.q.trim().toLowerCase(), shown = 0, total = 0;
    o.items.forEach(function (i) {
      if (i.status === 'cancelled') return;
      var inGrp = !gs.length || gs.indexOf(i.testGroup || i.dept || '') >= 0, nameHit = !q || String(i.name).toLowerCase().indexOf(q) >= 0 || String(i.code).toLowerCase().indexOf(q) >= 0;
      var rows = $$('tr[data-qi="' + i.id + '"]'), any = false;
      rows.forEach(function (tr) {
        if (tr.classList.contains('qr-test') || tr.classList.contains('grp')) return;
        var nm = (tr.getAttribute('data-name') || '').toLowerCase(), hit = inGrp && (nameHit || (nm && nm.indexOf(q) >= 0) || (tr.getAttribute('data-code') || '').toLowerCase() === q);
        if (tr.hasAttribute('data-name')) total++;
        tr.classList.toggle('qr-hide', !hit); if (hit) { any = true; if (tr.hasAttribute('data-name')) shown++; }
      });
      rows.forEach(function (tr) {
        if (tr.classList.contains('qr-test')) tr.classList.toggle('qr-hide', !any && !(inGrp && nameHit));
        else if (tr.classList.contains('grp')) { var pg = tr.getAttribute('data-grp'); tr.classList.toggle('qr-hide', !rows.some(function (x) { return x.getAttribute('data-pg') === pg && !x.classList.contains('qr-hide'); })); }
      });
    });
    var n = $('#qfn'); if (n) n.textContent = gs.length || q ? 'Showing ' + shown + ' of ' + plural(total, 'row') : plural(total, 'row') + ' · ' + plural(o.items.filter(function (i) { return i.status !== 'cancelled'; }).length, 'test');
  }
  IN.qfq = function (el) { Q.filt.q = el.value; applyFilter(); };

  // results typed on the New report screen (lab11.js): put into the boxes of this order once, as typed-not-saved
  function prefill() {
    var v = Q.prefill, n = 0; Q.prefill = null;
    if (v) Object.keys(v).forEach(function (id) { Object.keys(v[id] || {}).forEach(function (code) { var el = $('tr[data-item="' + id + '"][data-code="' + code + '"] [data-c=qv]'); if (el && !el.readOnly && !el.value) { el.value = v[id][code]; n++; } }); });
    if (n) Q.dirty = true;
  }
  // Live flags (always) and formulas (Auto calc, or F). Values of the whole bill count, so a formula may use a
  // parameter of another test of the same order. The server works everything out again on save.
  function calc(force) {
    var o = Q.order; if (!o) return;
    var withF = force || opts().calc;
    var p = o.patient, vars = { AGE: p.ageDays != null ? p.ageDays / 365.25 : null, FEMALE: /^f/i.test(p.sex || '') ? 1 : 0, MALE: /^m/i.test(p.sex || '') ? 1 : 0 };
    o.items.forEach(function (i) { if (!canType(i)) Object.keys(i.results || {}).forEach(function (k) { var n = LIS.num(i.results[k].v); if (n != null && vars[k] == null) vars[k] = n; }); });
    $$('[data-c=qv]').forEach(function (el) { if (el.readOnly) return; var n = LIS.num(el.value); if (n != null) vars[el.getAttribute('data-code')] = n; });
    o.items.forEach(function (i) {
      if (!canType(i) || i.layout !== 'table') return;
      (i.params || []).forEach(function (pp) {
        var row = $('tr[data-item="' + i.id + '"][data-code="' + pp.code + '"]'); if (!row) return;
        var el = $('[data-c=qv]', row); if (!el) return;
        if (pp.type === 'formula') {
          if (withF) { var r = LIS.evalFormula(pp.formula, vars); el.value = r.value != null ? LIS.fmtNum(r.value, pp.dec) : ''; }
          var fv = LIS.num(el.value); if (fv != null) vars[pp.code] = fv;
        }
        var f = el.value.trim() === '' ? '' : LIS.flagOf({ type: pp.type, critLow: pp.critLow, critHigh: pp.critHigh, normal: pp.normal }, el.value.trim(), rangeOf(pp));
        var fl = $('.fl', row); fl.innerHTML = '<span class="flag ' + esc(f) + '">' + esc(f) + '</span>';
        fl.title = f === 'HH' || f === 'LL' ? 'Critical value' : f === 'H' ? 'High' : f === 'L' ? 'Low' : f === 'A' ? 'Not a normal answer' : '';
        row.classList.toggle('cr', LIS.isCritical(f)); row.classList.toggle('ab', !!f && !LIS.isCritical(f));
      });
    });
  }
  function dirty() { if (!Q.dirty) { Q.dirty = true; paintStatus(); } }
  IN.qv = function () { dirty(); calc(); };
  IN.qn = function () { dirty(); };
  IN.qcm = function () { dirty(); };
  A['q-f'] = function () { calc(true); dirty(); };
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
    if (n) { dirty(); calc(); }
    showMsg(n ? { kind: 'ok', title: 'Filled ' + plural(n, 'empty box', 'empty boxes') + ' with the normal value. Check them, then save.' } : { kind: 'warn', title: 'No empty box has a normal value set. Type the results.' });
    var next = boxes().filter(function (x) { return !x.value.trim(); })[0]; if (next) next.focus();
  };
  function showMsg(m) { var b = $('#qmsg'); if (b) { b.innerHTML = msgHtml(m); if (b.scrollIntoView && m) b.scrollIntoView({ block: 'nearest' }); } }

  // what is typed but not saved, kept over a redraw (upload, reorder, a switch)
  function typed() {
    var t = {};
    $$('[data-c=qv],[data-c=qn],[data-c=qcm]').forEach(function (el) { if (!el.readOnly) t[(el.getAttribute('data-c')) + '|' + el.getAttribute('data-item') + '|' + (el.getAttribute('data-code') || el.getAttribute('data-k') || '')] = el.value; });
    return t;
  }
  function redraw(keepFocus) {
    var t = typed(), d = Q.dirty, a = document.activeElement, key = a && a.getAttribute && a.getAttribute('data-c') ? a.getAttribute('data-c') + '|' + a.getAttribute('data-item') + '|' + (a.getAttribute('data-code') || a.getAttribute('data-k') || '') : '';
    draw(false);
    Object.keys(t).forEach(function (k) {
      var p = k.split('|'), sel = '[data-c="' + p[0] + '"][data-item="' + p[1] + '"]' + (p[0] === 'qv' ? '[data-code="' + p[2] + '"]' : p[0] === 'qn' ? '[data-k="' + p[2] + '"]' : '');
      var el = $(sel); if (el && !el.readOnly) el.value = t[k];
    });
    Q.dirty = d; paintStatus(); calc();
    if (keepFocus && key) { var p2 = key.split('|'), f = $('[data-c="' + p2[0] + '"][data-item="' + p2[1] + '"]' + (p2[2] ? (p2[0] === 'qn' ? '[data-k="' + p2[2] + '"]' : '[data-code="' + p2[2] + '"]') : '')); if (f) f.focus(); }
  }
  A['q-cm'] = function (el) {
    var id = el.getAttribute('data-item');
    Q.cm[id] = true; redraw();
    var box = $('[data-c=qcm][data-item="' + id + '"]'); if (box) box.focus();
  };

  // ------------------------------------------------------------- save / approve / print
  function collect() {
    var items = {};
    $$('[data-c=qv]').forEach(function (el) { if (el.readOnly) return; var id = el.getAttribute('data-item'); items[id] = items[id] || { values: {} }; items[id].values[el.getAttribute('data-code')] = el.value.trim(); });
    $$('[data-c=qn]').forEach(function (el) { var id = el.getAttribute('data-item'); items[id] = items[id] || {}; items[id].narrative = items[id].narrative || {}; items[id].narrative[el.getAttribute('data-k')] = el.value; });
    // a comment is sent only when it changed (an unchanged one would make the server save the test again)
    $$('[data-c=qcm]').forEach(function (el) {
      var id = el.getAttribute('data-item'), i = Q.order.items.filter(function (x) { return x.id === id; })[0];
      if (!i || el.value.trim() === (i.remark || '')) return;
      items[id] = items[id] || {}; items[id].remark = el.value.trim();
    });
    return items;
  }
  var busy = false;
  function busyBtns(on2) { $$('.qr-actb .btn, .qr-act2 .btn').forEach(function (b) { b.disabled = on2; }); }
  // print what this bill allows now: approved → the print (Print options panel); entered, not approved → Approve & print
  // (someone who may approve) or the preliminary copy, clearly labelled; nothing → say so
  function printNow(o, w) {
    var st = L.printState(o, mayApprove(), o.can.approvers);
    if (st.kind === 'print') { L.printPdf(o.id, w); return true; }
    if (w) w.close();
    var prelim = '<button class="btn sm ghost" type="button" data-a="pp-prelim" data-id="' + esc(o.id) + '">Preliminary copy (not approved)</button>';
    if (st.kind === 'approve') showMsg({ kind: 'warn', title: 'Saved. Not approved yet, so there is no report to print.', html: '<div class="row" style="margin-top:6px"><button class="btn sm green" type="button" data-a="pp-approve" data-id="' + esc(o.id) + '">Approve &amp; print</button>' + prelim + (st.done ? '<button class="btn sm blue" type="button" data-a="q-print" data-id="' + esc(o.id) + '">Print the ' + plural(st.done, 'approved test') + '</button>' : '') + '<span class="small muted">The preliminary copy says “PRELIMINARY — NOT VERIFIED”: for the lab, not for the patient. Switch on Auto approve to approve on Save.</span></div>' });
    else if (st.kind === 'wait') showMsg({ kind: 'warn', title: 'Saved. Waiting for approval by ' + (st.approvers.length ? st.approvers.join(', ') : 'a verifier (pathologist)') + '.', html: '<div class="row" style="margin-top:6px">' + prelim + (st.done ? '<button class="btn sm blue" type="button" data-a="q-print" data-id="' + esc(o.id) + '">Print the ' + plural(st.done, 'approved test') + '</button>' : '') + '<span class="small muted">The preliminary copy says “PRELIMINARY — NOT VERIFIED”: for the lab, not for the patient.</span></div>' });
    else showMsg({ kind: 'warn', title: 'No results are entered for this bill yet. Type them in the grid, then Save & Print.' });
    return false;
  }
  // Save (print: then Save & Print). verify: approve too (Auto approve, for someone who may approve).
  function save(verify, print) {
    if (busy || !Q.order) return;
    if (verify && !mayApprove()) verify = false;
    var w = print ? preOpen() : null; // the print window (only without the Print options panel)
    busy = true; showMsg({ kind: 'warn', title: verify ? (print ? 'Saving, approving and opening the print…' : 'Saving and approving…') : print ? 'Saving and opening the print…' : 'Saving…' });
    busyBtns(true);
    var id = Q.order.id, chs = sendTo();
    api('POST', '/api/l/quick/' + encodeURIComponent(id) + '/save', { items: collect(), verify: !!verify }).then(function (r) {
      busy = false; Q.dirty = false; Q.order = r.order; Q.cm = {};
      var lines = [];
      if (r.verified.length) lines.push('Approved: ' + r.verified.join(', ') + '.');
      if (r.completed.length && !verify) lines.push('Complete: ' + r.completed.join(', ') + ' (ready to approve)');
      if (!verify && r.unchanged.length && !r.saved.length) lines.push('No changes in: ' + r.unchanged.join(', '));
      if (r.partial.length) lines.push('Saved as partial (some boxes empty): ' + r.partial.join(', '));
      if (r.received.length) lines.push('Sample ' + r.received.join(', ') + ' marked as collected and received.');
      r.errors.forEach(function (e) { lines.push(e); });
      var nothingNew = !r.verified.length && !r.saved.length;
      var vErr = r.verifyErrors.filter(function (e) { return !(nothingNew && /^Nothing to approve yet/.test(e)); });
      vErr.forEach(function (e) { lines.push('Not approved: ' + e); });
      r.warnings.forEach(function (e) { lines.push('QC warning: ' + e); });
      if (r.critical.length) lines.push('Critical value: record who you told (box above) before approving.');
      var clean = !r.errors.length && !vErr.length && !r.critical.length && !r.partial.length;
      if (r.verified.length && chs.length) sendReport(r.order, chs, true);
      var title = r.verified.length ? 'Saved and approved at ' + L.clock(new Date().toISOString()) + '.' : r.saved.length ? 'Saved ' + plural(r.saved.length, 'test') + ' at ' + L.clock(new Date().toISOString()) + '.' : nothingNew && !r.errors.length ? 'Nothing new to save.' : 'Nothing was saved.';
      // Close window: back to the list when nothing on this bill needs more work
      if (opts().close && clean && (!print || L.printState(r.order, mayApprove(), r.order.can.approvers).kind === 'print')) {
        if (print) L.printPdf(r.order.id, w); else if (w) w.close();
        Q.order = null; L.go('inv');
        return;
      }
      Q.msg = { kind: clean ? 'ok' : 'warn', title: title, lines: lines };
      draw(false);
      if (print) {
        var printed = printNow(r.order, w);
        if (printed && lines.length) { var b = $('#qmsg'); if (b && !clean) b.innerHTML = msgHtml({ kind: 'warn', title: 'The approved tests are opening to print. Some tests on this bill still need you:', lines: lines }); }
        else if (!printed && lines.length) { var b2 = $('#qmsg .alert'); if (b2) b2.insertAdjacentHTML('beforeend', '<ul class="qr-lines">' + lines.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'); }
      } else if (w) w.close();
      var crit = $('[data-form=qcrit] [name=to]');
      if (crit) crit.focus(); else { var next = boxes().filter(function (x) { return !x.value.trim(); })[0]; if (next) next.focus(); else { var sb = $('[data-a=q-saveprint]'); if (sb && !print) sb.focus(); } }
    }).catch(function (e) {
      if (w) w.close();
      busy = false; busyBtns(false);
      if (e.login) return;
      showMsg({ kind: 'err', title: 'Not saved: ' + e.message, lines: e.offline ? ['Your typing is still here. Press the button again when the internet is back.'] : [] });
    });
  }
  function saveAndPrint() {
    if (!Q.order) return;
    if (!Q.order.items.some(canType)) return printNow(Q.order, preOpen());
    save(autoApprove(), true);
  }
  A['q-save'] = function () { save(autoApprove(), false); };
  A['q-saveprint'] = saveAndPrint;
  A['q-approve'] = function () { save(true, true); }; // the print path's "Approve & print" on this bill
  A['q-next'] = function () { openBox(); };
  A['q-close'] = function () {
    if (Q.dirty && !confirm('Some results are typed but not saved. Close without saving?')) return;
    Q.dirty = false; Q.order = null; L.go('inv');
  };
  A['q-list'] = function (el, e) { if (e) e.preventDefault(); if (Q.dirty && !confirm('Some results are typed but not saved. Leave them?')) return; Q.dirty = false; L.go('inv'); };
  A['q-wide'] = function () {
    try { localStorage.setItem(WIDE, wide() ? '0' : '1'); } catch (_) { /* private window: not remembered */ }
    var on2 = wide(), t = $('table.rg.qr'), b = $('[data-a=q-wide]');
    if (t) t.classList.toggle('qr-wide', on2); $('#app').classList.toggle('qr-full', on2);
    if (b) { b.textContent = on2 ? '‹ Normal columns' : '› Expand columns'; b.setAttribute('aria-pressed', String(on2)); }
  };
  A['q-print'] = function (el) { L.openPdf(el.getAttribute('data-lh') === '0' ? '/api/l/orders/' + encodeURIComponent(el.getAttribute('data-id')) + '/pdf?print=1&lh=0' : withDesign('/api/l/orders/' + encodeURIComponent(el.getAttribute('data-id')) + '/pdf')); };
  A['q-tab'] = function (el) {
    Q.tab = el.getAttribute('data-k');
    $$('.qr-tabs [data-a=q-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b === el)); });
    $$('.qr-tabp').forEach(function (p) { p.hidden = p.getAttribute('data-tab') !== Q.tab; });
  };
  F.qcrit = function (f) {
    var id = f.getAttribute('data-id');
    api('POST', '/api/l/orders/' + encodeURIComponent(Q.order.id) + '/items/' + encodeURIComponent(id) + '/critical', { to: f.to.value, note: f.note.value }).then(function () {
      return api('GET', '/api/l/orders/' + encodeURIComponent(Q.order.id));
    }).then(function (o) { Q.order = o; Q.msg = { kind: 'ok', title: 'Recorded. You can approve now (Save & Print).' }; redraw(); var b = $('[data-a=q-saveprint]'); if (b) b.focus(); }).catch(L.fail(f));
  };
  // the switches
  IN['ch:qopt'] = function (el) {
    var k = el.getAttribute('data-k'), o = opts();
    o[k] = !!el.checked; keepOpts();
    if (k === 'reorder' || k === 'approve') redraw();
    else if (k === 'calc' && el.checked) calc();
  };
  IN['ch:qnt'] = function (el) { opts().send[el.value] = !!el.checked; keepOpts(); var d = $('.qr-tabs [data-k=ntf]'); if (d) d.innerHTML = 'Notification' + (sendTo().length ? ' <span class="qr-dot" title="Sends after approval">' + sendTo().length + '</span>' : ''); };

  // ------------------------------------------------------------- NOTIFICATION: send the approved report
  function sendReport(o, chs, auto) {
    var box = $('#qsendmsg') || null;
    var phone = ($('[data-c=qnphone]') || {}).value || o.patient.phone || '', email = ($('[data-c=qnemail]') || {}).value || '';
    return api('POST', '/api/l/orders/' + encodeURIComponent(o.id) + '/send', { channels: chs, phone: phone, email: email }).then(function (j) {
      var wa = j.results.filter(function (r) { return r.waUrl; });
      var html = '<div class="alert ' + (j.results.every(function (r) { return r.ok; }) ? 'ok' : 'warn') + '">' + (auto ? '<b>Sent after approval:</b> ' : '') + j.results.map(function (r) { return esc(r.channel) + ': ' + (r.ok ? 'done' : 'not sent') + (r.note ? ' (' + esc(r.note) + ')' : ''); }).join(' · ') +
        (wa.length ? '<div class="row" style="margin-top:4px">' + wa.map(function (r) { return '<a class="btn sm green" href="' + esc(r.waUrl) + '" target="_blank" rel="noopener">Open WhatsApp → ' + esc(r.to) + '</a>'; }).join('') + '</div>' : '') + '</div>';
      var b = $('#qsendmsg'); if (b) b.innerHTML = html;
      if (auto && wa.length) { var m = $('#qmsg'); if (m) m.insertAdjacentHTML('beforeend', html); }
    }).catch(function (e) { if (e.login) return; var b = $('#qsendmsg') || box; if (b) b.innerHTML = '<div class="alert err">Not sent: ' + esc(e.message) + '</div>'; });
  }
  A['q-send'] = function (el) {
    var chs = $$('[data-c=qnt]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
    if (!chs.length) { $('#qsendmsg').innerHTML = '<div class="alert warn">Tick where to send it.</div>'; return; }
    el.disabled = true;
    sendReport(Q.order, chs, false).then(function () { el.disabled = false; });
  };

  // ------------------------------------------------------------- GENERAL: a PDF as the report (labPdfReport, lab8.js)
  A['q-pdf-up'] = function () {
    var f = $('#qpdf'), file = f && f.files && f.files[0], m = $('#qpdfmsg'), item = ($('#qpdft') || {}).value;
    if (!file) { m.innerHTML = '<span class="duetxt">Choose a PDF first.</span>'; return; }
    if (file.size > 10 * 1024 * 1024) { m.innerHTML = '<span class="duetxt">This PDF is bigger than 10 MB. Scan it in black and white or at a lower resolution.</span>'; return; }
    var fd = new FormData(); fd.append('mode', ($('#qpdfm') || {}).value || 'only'); fd.append('file', file);
    m.textContent = 'Uploading…';
    api('POST', '/api/l/orders/' + encodeURIComponent(Q.order.id) + '/items/' + encodeURIComponent(item) + '/report-pdf', fd).then(function (r) {
      Q.order = r.order || Q.order; Q.msg = { kind: 'ok', title: 'PDF uploaded: ' + file.name + '. Save & Print approves and prints it.' }; redraw();
    }).catch(function (e) { if (!e.login) m.innerHTML = '<span class="duetxt">' + esc(e.message) + '</span>'; });
  };
  A['q-pdf-del'] = function () {
    var its = Q.order.items.filter(function (i) { return i.reportPdf; }); if (!its.length) return;
    var sel = ($('#qpdft') || {}).value, i = its.filter(function (x) { return x.id === sel; })[0] || its[0];
    if (!confirm('Take the PDF “' + i.reportPdf.name + '” off ' + i.name + '? It stays in the test’s files.')) return;
    api('DELETE', '/api/l/orders/' + encodeURIComponent(Q.order.id) + '/items/' + encodeURIComponent(i.id) + '/report-pdf').then(function (r) {
      Q.order = r.order || Q.order; Q.msg = { kind: 'ok', title: 'PDF taken off ' + i.name + '.' }; redraw();
    }).catch(L.fail($('#qpdfmsg')));
  };

  // ------------------------------------------------------------- Reorder: drag a test, Ctrl+↑ ↓, Reset order
  function liveIds() { return Q.order.items.map(function (i) { return i.id; }); }
  function setOrder(body, focusKey) {
    return api('POST', '/api/l/orders/' + encodeURIComponent(Q.order.id) + '/item-order', body).then(function (r) {
      var by = {}; Q.order.items.forEach(function (i) { by[i.id] = i; });
      Q.order.items = r.ids.map(function (id) { return by[id]; }).filter(Boolean);
      redraw(focusKey);
    }).catch(function (e) { if (!e.login) showMsg({ kind: 'err', title: 'The order of the tests was not changed: ' + e.message }); });
  }
  function move(itemId, by) {
    var ids = liveIds(), k = ids.indexOf(itemId), j = k;
    if (k < 0) return;
    do { j += by; } while (j >= 0 && j < ids.length && Q.order.items[j].status === 'cancelled');
    if (j < 0 || j >= ids.length) return;
    ids.splice(k, 1); ids.splice(j, 0, itemId);
    setOrder({ ids: ids }, true);
  }
  A['q-reset'] = function () { setOrder({ reset: true }); };
  document.addEventListener('dragstart', function (e) {
    var tr = e.target.closest && e.target.closest('table.qr tr.qr-test[draggable]'); if (!tr || S.view !== 'quick') return;
    Q.drag = tr.getAttribute('data-qi'); tr.classList.add('qr-dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', Q.drag); } catch (_) { /* old browsers */ }
  });
  document.addEventListener('dragover', function (e) { if (Q.drag && e.target.closest && e.target.closest('table.qr tr[data-qi]')) e.preventDefault(); });
  document.addEventListener('dragend', function () { Q.drag = null; $$('.qr-dragging').forEach(function (x) { x.classList.remove('qr-dragging'); }); });
  document.addEventListener('drop', function (e) {
    var tr = Q.drag && e.target.closest && e.target.closest('table.qr tr[data-qi]'); if (!tr) return;
    e.preventDefault();
    var to = tr.getAttribute('data-qi'), from = Q.drag; Q.drag = null;
    if (to === from) return;
    var ids = liveIds().filter(function (x) { return x !== from; }), k = ids.indexOf(to), down = liveIds().indexOf(from) < liveIds().indexOf(to);
    ids.splice(down ? k + 1 : k, 0, from);
    setOrder({ ids: ids });
  });

  // ------------------------------------------------------------- the bill search (type-ahead) in the top bar
  function billSource(q) {
    return api('GET', '/api/l/quick/find?q=' + encodeURIComponent(q)).then(function (r) {
      return r.list.map(function (o) { return { id: o.id, label: o.patient.name + (o.billNo ? ' · ' + o.billNo : ''), sub: o.labNo + ' · ' + o.tests.join(', ') + (o.today ? ' · today' : ' · ' + L.bs(o.date)) + ' · ' + o.status, value: '', tag: 'Bill' }; });
    });
  }
  if (window.NikoTypeahead) window.NikoTypeahead.auto('#qbill', { source: billSource, fill: false, onPick: function (it, inp) { inp.value = ''; goBill(it.id); } });
  F.qbill = function () {
    var v = ($('#qbill') || { value: '' }).value.trim(); if (!v) return openBox();
    api('GET', '/api/l/quick/find?q=' + encodeURIComponent(v)).then(function (r) {
      if (!r.list.length) return showMsg({ kind: 'warn', title: 'No bill matches “' + v + '”. Check the number, or search by the patient’s name or phone.' });
      if (r.list.length === 1) return goBill(r.list[0].id);
      Q.q = v; if (Q.dirty && !confirm('Some results are typed but not saved. Leave them?')) return; Q.dirty = false; L.go('quick');
    }).catch(L.fail($('#qmsg')));
  };
  // leaving the bill by a menu link with typing not saved: ask first
  document.addEventListener('click', function (e) {
    if (S.view !== 'quick' || !Q.order || !Q.dirty) return;
    var a = e.target.closest && e.target.closest('a[href^="#"],[data-go]'); if (!a || a.closest('#app .qr-tabp')) return;
    if (a.getAttribute('data-a')) return; // the screen's own buttons ask themselves
    if (!confirm('Some results are typed but not saved. Leave them?')) { e.preventDefault(); e.stopPropagation(); return; }
    Q.dirty = false;
  }, true);

  // ------------------------------------------------------------- keyboard
  function boxes() { return $$('.qv').filter(function (x) { return !x.readOnly && !x.disabled && !(x.closest && x.closest('.qr-hide')); }); }
  function itemOfEl(t) { var tr = t && t.closest && t.closest('tr[data-qi]'); return tr ? tr.getAttribute('data-qi') : ''; }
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
    if ($('.po')) return; // the Print options panel has its own keys
    var mod = e.ctrlKey || e.metaKey;
    // Ctrl+P / Ctrl+Enter: Save & Print; Ctrl+S: Save (with Auto approve: approve too)
    if (mod && !e.altKey && (e.key === 'Enter' || e.code === 'KeyP' || e.key === 'p' || e.key === 'P')) { e.preventDefault(); saveAndPrint(); return; }
    if (mod && !e.altKey && !e.shiftKey && (e.code === 'KeyS' || e.key === 's' || e.key === 'S')) { e.preventDefault(); if (Q.order.items.some(canType)) save(autoApprove(), false); return; }
    // Ctrl+↑ / Ctrl+↓: move the test of this row (Reorder on)
    if (mod && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && opts().reorder && itemOfEl(t)) { e.preventDefault(); move(itemOfEl(t), e.key === 'ArrowUp' ? -1 : 1); return; }
    if (e.altKey && !mod && (e.code === 'KeyN' || e.key === 'n' || e.key === 'N')) { e.preventDefault(); A['q-normal'](); return; }
    if (e.altKey && !mod && itemOfEl(t)) {
      var id = itemOfEl(t);
      if (e.code === 'KeyC') { e.preventDefault(); A['q-cm']({ getAttribute: function () { return id; } }); return; }
      if (e.code === 'KeyI' || e.code === 'KeyB') { var x = $('input[data-c=' + (e.code === 'KeyI' ? 'rc-ni' : 'rc-pb') + '][data-item="' + id + '"]'); if (x && !x.disabled) { e.preventDefault(); x.click(); } return; }
    }
    // Enter / ↓ next finding, Shift+Enter / ↑ back (big narrative boxes keep Enter and the arrows for the text)
    var down = (e.key === 'Enter' && !e.shiftKey) || (e.key === 'ArrowDown' && c === 'qv' && t.tagName === 'INPUT');
    var up = (e.key === 'Enter' && e.shiftKey) || (e.key === 'ArrowUp' && c === 'qv' && t.tagName === 'INPUT');
    if ((down || up) && !e.altKey && !mod && (c === 'qv' || c === 'qcm' || (c === 'qn' && e.key === 'Enter' && e.shiftKey))) {
      e.preventDefault();
      var all = boxes(), k = all.indexOf(t), next = c === 'qcm' ? null : all[k + (up ? -1 : 1)];
      if (c === 'qcm') { var row = t.closest('tr'), after = all.filter(function (b) { return row.compareDocumentPosition(b) & 4; })[0]; next = up ? null : after; }
      if (next) { next.focus(); if (next.select) next.select(); }
      else if (!up) { var b = $('[data-a=q-save]') || $('[data-a=q-saveprint]'); if (b) b.focus(); }
    }
  });
  window.addEventListener('beforeunload', function (e) { if (S.view === 'quick' && Q.order && Q.dirty) { e.preventDefault(); e.returnValue = ''; } });
}());
