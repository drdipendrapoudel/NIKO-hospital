/* NIKO Hospital — lab portal, part 9: MediMaster's To Do / Approval details, user group permissions, Pathology
   Analysis (test-wise, abnormal report, keyword search) and the paper log book, each behind its own feature switch:
     labApproval  "Approvals" screen (waiting, on hold, sent back, approved; filters by department, test group and
                  dates), and on the order page per test: Hold… / Send back… / Release, the reason shown to the
                  technician, and "Signatures on this report" (on report / signature ticks per person,
                  also in Quick Report through L.sigPicker).
     labPerms     "Permissions" screen for the lab admin: lab roles × actions, ticks that differ from the usual rule
                  are marked, back to the defaults in one press.
     labAnalysis  "Analysis": test-wise counts and value with bar charts (SVG) by day and by test, departments, test
                  groups and referring doctors; the abnormal results report; a search across results. CSV for each table.
     labRegister  "Day register": every order of a day like the paper log book; PDF (A4 landscape) and CSV.
   Results are approved through the usual verify route; nothing here enters or approves another way.
   No inline scripts or handlers (CSP): every action is a data-a / data-c attribute. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, H = L.H, esc = L.esc, opt = L.opt, api = L.api, flash = L.flash, has = L.has, chip = L.chip, money = L.money;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function on(id) { return !NF || NF.on(id); }
  var lab = function () { return !!(S.me && S.me.lab); };
  var admin = function () { return lab() && has('lab-admin'); };
  function today() { return S.me.today; }
  function ago(days) { return new Date(Date.parse(today()) - days * 864e5).toISOString().slice(0, 10); }
  function bsd(d) { return d ? L.bs(d) : ''; }
  function table(head, rows, cls) { return '<div class="tw"><table class="t' + (cls ? ' ' + cls : '') + '"><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>' + (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" class="muted">Nothing to show.</td></tr>') + '</table></div>'; }
  function dateIn(c, v, label) { return '<label class="f l9-date">' + esc(label) + '<input type="date" class="inp" data-c="' + c + '" value="' + esc(v || '') + '"></label>'; }
  function qs(o) { return Object.keys(o).filter(function (k) { return o[k] !== '' && o[k] != null; }).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&'); }
  function tabs(list, cur, attr) { return '<div class="tabs2" role="tablist">' + list.map(function (t) { return '<button type="button" role="tab" ' + attr + '="' + esc(t[0]) + '"' + (t[0] === cur ? ' aria-current="page" aria-selected="true"' : ' aria-selected="false"') + '>' + esc(t[1]) + (t[2] != null ? ' <span class="l9-n">' + esc(t[2]) + '</span>' : '') + '</button>'; }).join('') + '</div>'; }
  function when(iso) { return iso ? L.when(iso) : ''; }

  // ================================================================ approvals (labApproval)
  var AP = { view: 'waiting', dept: '', group: '', from: '', to: '', q: '', act: null, data: null };
  L.NAV.push({ k: 'approvals', label: 'Approvals', show: function () { return lab() && on('labApproval'); } });
  var KINDS = [['waiting', 'Waiting for approval'], ['held', 'On hold'], ['sentback', 'Sent back'], ['approved', 'Approved'], ['all', 'All']];
  // MediMaster's To Do List options, remembered on this computer: bill-wise or test-wise, and which lists to show
  var TODO = 'niko.lab.todo';
  function todoCfg() {
    var c = null; try { c = JSON.parse(localStorage.getItem(TODO) || 'null'); } catch (_) { c = null; }
    c = c && typeof c === 'object' ? c : {};
    var show = Array.isArray(c.show) ? c.show.filter(function (k) { return KINDS.some(function (x) { return x[0] === k; }); }) : [];
    return { mode: c.mode === 'bill' ? 'bill' : 'test', show: show.length ? show : KINDS.map(function (k) { return k[0]; }) };
  }
  function saveCfg(c) { try { localStorage.setItem(TODO, JSON.stringify(c)); } catch (_) { /* private mode: not remembered */ } }
  V.approvals = function (parts) {
    if (parts && parts[0] && KINDS.some(function (k) { return k[0] === parts[0]; })) AP.view = parts[0];
    var cf = todoCfg(); if (cf.show.indexOf(AP.view) < 0) AP.view = cf.show[0];
    AP.from = AP.from || ago(30); AP.to = AP.to || today();
    if (!AP.data) L.loading();
    loadApprovals();
  };
  function loadApprovals() {
    api('GET', '/api/l/approvals?' + qs({ view: AP.view, dept: AP.dept, group: AP.group, from: AP.from, to: AP.to, q: AP.q })).then(function (d) { AP.data = d; drawApprovals(); }).catch(L.fail($('#app')));
  }
  function stateOf(r) {
    if (r.kind === 'held') return chip('urgent', 'on hold') + '<div class="small l9-why">' + esc(r.hold.reason) + ' <span class="muted">— ' + esc(r.hold.by) + ', ' + esc(when(r.hold.at)) + '</span></div>';
    if (r.kind === 'sentback') return chip('rejected', 'sent back') + '<div class="small l9-why">' + esc(r.sentBack.reason) + ' <span class="muted">— ' + esc(r.sentBack.by) + ', ' + esc(when(r.sentBack.at)) + '</span></div>';
    if (r.kind === 'approved') return chip('verified', 'approved') + '<div class="small muted">' + esc(r.verifiedBy) + ' ' + esc(when(r.verifiedAt)) + '</div>';
    return chip('resulted', 'waiting') + (r.critical && !r.criticalNote ? ' <span class="flag HH">critical, not informed</span>' : '');
  }
  function rowBtns(r, d) {
    var k = r.orderId + '|' + r.itemId, b = '<button class="btn sm ghost" type="button" data-go="ord/' + esc(r.orderId) + '">Open</button>';
    if (!d.can.approve) return b;
    if (r.kind === 'waiting') b += '<button class="btn sm green" type="button" data-a="l9-approve" data-k="' + esc(k) + '">Approve</button><button class="btn sm ghost" type="button" data-a="l9-ask" data-do="hold" data-k="' + esc(k) + '">Hold…</button><button class="btn sm ghost red" type="button" data-a="l9-ask" data-do="sendback" data-k="' + esc(k) + '">Send back…</button>';
    else if (r.kind === 'held') b += '<button class="btn sm" type="button" data-a="l9-release" data-k="' + esc(k) + '">Release</button>';
    else if (r.kind === 'approved') b += '<button class="btn sm ghost" type="button" data-a="l9-ask" data-do="hold" data-k="' + esc(k) + '" title="Stop this test from printing until it is released">Hold…</button>';
    return b;
  }
  function askRow(r, cols) {
    var a = AP.act; if (!a || a.k !== r.orderId + '|' + r.itemId) return '';
    var hold = a['do'] === 'hold';
    return '<tr class="l9-ask"><td colspan="' + cols + '"><form class="row" data-form="l9-ask" autocomplete="off"><label class="f" style="flex:1;min-width:240px">' + (hold ? 'Why is ' + esc(r.name) + ' held? (the lab sees this until it is released)' : 'Why does ' + esc(r.name) + ' go back to entry? (the technician sees this)') +
      '<input class="inp" name="reason" maxlength="300" required minlength="3" placeholder="' + (hold ? 'e.g. repeat the sample, ask the doctor' : 'e.g. check the dilution and repeat') + '"></label>' +
      '<button class="btn ' + (hold ? '' : 'red') + '" type="submit">' + (hold ? 'Put on hold' : 'Send back to entry') + '</button><button class="btn ghost" type="button" data-a="l9-cancel">Cancel</button></form><div class="msg" id="l9askmsg"></div></td></tr>';
  }
  function drawApprovals() {
    var d = AP.data, c = d.counts;
    var filters = '<div class="card"><div class="row l9-filters">' + dateIn('l9-af', AP.from, 'From') + dateIn('l9-at', AP.to, 'To') +
      '<label class="f">Department<select class="inp" data-c="l9-adept">' + opt('', 'All departments', AP.dept) + d.depts.map(function (x) { return opt(x, x, AP.dept); }).join('') + '</select></label>' +
      '<label class="f">Test group<select class="inp" data-c="l9-agrp">' + opt('', 'All groups', AP.group) + d.groups.map(function (x) { return opt(x, x, AP.group); }).join('') + '</select></label>' +
      '<label class="f">Find<input class="inp" data-c="l9-aq" value="' + esc(AP.q) + '" placeholder="Name, lab no., test"></label></div></div>';
    var cnt = { waiting: c.waiting, held: c.held, sentback: c.sentback, approved: c.approved, all: c.waiting + c.held + c.sentback + c.approved };
    var head = ['Lab no.', 'Patient', 'Test', 'Results', 'Entered by', 'State', ''];
    var rows = d.rows.map(function (r) {
      return '<tr class="' + (r.kind === 'held' ? 'l9-held' : r.kind === 'sentback' ? 'l9-back' : '') + '"><td class="mono"><b>' + esc(r.labNo) + '</b>' + (r.priority && r.priority !== 'routine' ? ' ' + chip(r.priority, r.priority.toUpperCase()) : '') + '<div class="small muted">' + esc(bsd(r.date)) + '</div></td>' +
        '<td><b>' + esc(r.patient) + '</b><div class="small muted">' + esc(r.ageSex) + ' · ' + esc(r.hn) + '</div></td><td>' + esc(r.name) + '<div class="small muted">' + esc(r.dept) + (r.group ? ' · ' + esc(r.group) : '') + '</div></td>' +
        '<td class="small">' + esc(r.summary) + (r.flag ? ' <span class="flag ' + (r.flag === 'C' ? 'HH' : 'H') + '">' + (r.flag === 'C' ? 'critical' : 'abnormal') + '</span>' : '') + '</td><td class="small">' + esc(r.completedBy || (r.sentBack ? r.sentBack.completedBy : '')) + '</td><td>' + stateOf(r) + '</td><td class="row l9-btns">' + rowBtns(r, d) + '</td></tr>' + askRow(r, head.length);
    });
    var cf = todoCfg(), bill = cf.mode === 'bill';
    var bar = '<div class="row" style="justify-content:space-between;margin:6px 0"><span class="l12-seg" role="group" aria-label="View">' + [['test', 'Test-wise'], ['bill', 'Bill-wise']].map(function (x) { return '<button type="button" data-a="l12-mode" data-m="' + x[0] + '" aria-pressed="' + (cf.mode === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</span>' +
      '<details class="small"><summary>Config</summary><div class="card" style="margin-top:4px"><b>Lists to show</b> <span class="muted">(this computer)</span><div class="l12-cfg">' + KINDS.map(function (k) { return '<label class="row"><input type="checkbox" data-c="l12-show" value="' + k[0] + '"' + (cf.show.indexOf(k[0]) >= 0 ? ' checked' : '') + '> ' + esc(k[1]) + '</label>'; }).join('') + '</div></div></details></div>';
    L.app('<h1>To Do List <span class="small muted">tests waiting for approval, on hold and sent back</span></h1>' + filters +
      tabs(KINDS.filter(function (k) { return cf.show.indexOf(k[0]) >= 0; }).map(function (k) { return [k[0], k[1], cnt[k[0]]]; }), AP.view, 'data-l9-view') + bar +
      '<div id="l9amsg"></div><div class="card">' + (bill ? billTable(d) : table(head, rows, 'l9-ap')) + (d.more ? '<p class="small muted">The first 1000 are shown. Narrow the dates or filters.</p>' : '') +
      (d.can.approve ? '<p class="small muted">Approve is the usual verification (the same checks for critical values and QC). A held test cannot be approved or printed until it is released; a sent-back test goes back to result entry and the technician sees the reason.</p>' : '<p class="small muted">Only a verifier (pathologist) can approve, hold or send back. Tests sent back to you show the reason here and on the order page.</p>') + '</div>');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-l9-view]'); if (!b) return;
    AP.view = b.getAttribute('data-l9-view'); AP.act = null; loadApprovals();
  });
  // bill-wise: one row per bill with its tests and their states; "Approve" approves every waiting test of the bill
  function billTable(d) {
    var by = {}, order = [];
    d.rows.forEach(function (r) { if (!by[r.orderId]) { by[r.orderId] = []; order.push(r.orderId); } by[r.orderId].push(r); });
    var mark = { waiting: ['resulted', 'waiting'], held: ['urgent', 'on hold'], sentback: ['rejected', 'sent back'], approved: ['verified', 'approved'] };
    return table(['Lab no.', 'Patient', 'Tests', 'Entered by', ''], order.map(function (id) {
      var rs = by[id], r = rs[0], wait = rs.filter(function (x) { return x.kind === 'waiting'; });
      var who = rs.map(function (x) { return x.completedBy; }).filter(function (x, k, a) { return x && a.indexOf(x) === k; }).join(', ');
      return '<tr><td class="mono"><b>' + esc(r.labNo) + '</b>' + (r.priority && r.priority !== 'routine' ? ' ' + chip(r.priority, r.priority.toUpperCase()) : '') + '<div class="small muted">' + esc(bsd(r.date)) + '</div></td>' +
        '<td><b>' + esc(r.patient) + '</b><div class="small muted">' + esc(r.ageSex) + ' · ' + esc(r.hn) + '</div></td>' +
        '<td><div class="l12-tests">' + rs.map(function (x) { var m = mark[x.kind] || ['', x.kind]; return '<span title="' + esc(x.name + ': ' + m[1] + (x.summary ? ' — ' + x.summary : '')) + '">' + chip(m[0], x.code || x.name) + '</span>'; }).join('') + '</div></td>' +
        '<td class="small">' + esc(who) + '</td><td class="row l9-btns"><button class="btn sm ghost" type="button" data-go="ord/' + esc(id) + '">Open</button>' + (on('labQuick') ? '<button class="btn sm ghost" type="button" data-go="quick/' + esc(id) + '">✎ Results</button>' : '') +
        (d.can.approve && wait.length ? '<button class="btn sm green" type="button" data-a="l12-approve-bill" data-id="' + esc(id) + '">Approve ' + wait.length + '</button>' : '') + '</td></tr>';
    }), 'l9-ap');
  }
  A['l12-mode'] = function (el) { var c = todoCfg(); c.mode = el.getAttribute('data-m') === 'bill' ? 'bill' : 'test'; saveCfg(c); drawApprovals(); };
  IN['ch:l12-show'] = function () {
    var c = todoCfg(); c.show = $$('[data-c=l12-show]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
    if (!c.show.length) c.show = ['waiting'];
    saveCfg(c); c = todoCfg();
    if (c.show.indexOf(AP.view) < 0) { AP.view = c.show[0]; loadApprovals(); } else drawApprovals();
    var d = $('#app details'); if (d) d.open = true;
  };
  A['l12-approve-bill'] = function (el) {
    var id = el.getAttribute('data-id'), ids = (AP.data.rows || []).filter(function (r) { return r.orderId === id && r.kind === 'waiting'; }).map(function (r) { return r.itemId; });
    if (!ids.length) return;
    el.disabled = true;
    api('POST', '/api/l/orders/' + encodeURIComponent(id) + '/verify', { itemIds: ids }).then(function (j) {
      loadApprovals();
      setTimeout(function () { flash('#l9amsg', 'Approved: ' + j.verified.join(', ') + (j.errors && j.errors.length ? '. Not approved: ' + j.errors.join('; ') : '') + (j.warnings.length ? '. QC warning: ' + j.warnings.join('; ') : ''), j.warnings.length || (j.errors && j.errors.length) ? 'warn' : 'ok'); }, 300);
    }).catch(function (e) { el.disabled = false; if (!e.login) flash('#l9amsg', e.message); });
  };
  function rowOf(k) { return (AP.data.rows || []).filter(function (r) { return r.orderId + '|' + r.itemId === k; })[0]; }
  var aT = null;
  IN['l9-aq'] = function (el) { AP.q = el.value; clearTimeout(aT); aT = setTimeout(loadApprovals, 300); };
  IN['ch:l9-af'] = function (el) { AP.from = el.value; loadApprovals(); };
  IN['ch:l9-at'] = function (el) { AP.to = el.value; loadApprovals(); };
  IN['ch:l9-adept'] = function (el) { AP.dept = el.value; loadApprovals(); };
  IN['ch:l9-agrp'] = function (el) { AP.group = el.value; loadApprovals(); };
  A['l9-ask'] = function (el) { AP.act = { k: el.getAttribute('data-k'), 'do': el.getAttribute('data-do') }; drawApprovals(); var i = $('.l9-ask input'); if (i) i.focus(); };
  A['l9-cancel'] = function () { AP.act = null; drawApprovals(); };
  F['l9-ask'] = function (f) {
    var r = rowOf(AP.act.k); if (!r) return;
    var path = '/api/l/orders/' + encodeURIComponent(r.orderId) + '/items/' + encodeURIComponent(r.itemId) + '/' + AP.act['do'];
    api('POST', path, { reason: f.reason.value }).then(function () {
      var msg = (AP.act['do'] === 'hold' ? r.name + ' (' + r.labNo + ') is on hold.' : r.name + ' (' + r.labNo + ') went back to result entry.');
      AP.act = null; loadApprovals(); setTimeout(function () { flash('#l9amsg', msg, 'ok'); }, 300);
    }).catch(function (e) { if (!e.login) flash('#l9askmsg', e.message); });
  };
  A['l9-release'] = function (el) {
    var r = rowOf(el.getAttribute('data-k')); if (!r) return;
    var note = prompt('Release ' + r.name + ' (' + r.labNo + ') from hold. Note (optional):', '');
    if (note === null) return;
    api('POST', '/api/l/orders/' + encodeURIComponent(r.orderId) + '/items/' + encodeURIComponent(r.itemId) + '/release', { note: note }).then(function () { loadApprovals(); setTimeout(function () { flash('#l9amsg', r.name + ' released. It can be approved and printed now.', 'ok'); }, 300); }).catch(L.fail($('#l9amsg')));
  };
  A['l9-approve'] = function (el) {
    var r = rowOf(el.getAttribute('data-k')); if (!r) return;
    el.disabled = true;
    api('POST', '/api/l/orders/' + encodeURIComponent(r.orderId) + '/verify', { itemIds: [r.itemId] }).then(function (j) {
      loadApprovals();
      setTimeout(function () { flash('#l9amsg', 'Approved: ' + j.verified.join(', ') + ' (' + r.labNo + ')' + (j.warnings.length ? '. QC warning: ' + j.warnings.join('; ') : ''), j.warnings.length ? 'warn' : 'ok'); }, 300);
    }).catch(function (e) { el.disabled = false; if (!e.login) flash('#l9amsg', e.message); });
  };

  // ---------------------------------------------------------------- on the order page
  H.skipVerify = function (i) { return on('labApproval') && !!i.hold; };
  var itemTools0 = H.itemTools;
  var OA = { ask: null };
  H.itemTools = function (i, edit) {
    var out = itemTools0 ? itemTools0(i, edit) : '';
    if (!on('labApproval') || i.status === 'cancelled') return out;
    var o = S.order, canA = o.can && o.can.verify, b = '';
    if (i.hold) b += '<div class="alert warn l9-hold"><b>On hold:</b> ' + esc(i.hold.reason) + ' <span class="small">— ' + esc(i.hold.by) + ', ' + esc(when(i.hold.at)) + '. It is not approved or printed until it is released.</span>' + (canA ? ' <button class="btn sm" type="button" data-a="l9-orel" data-id="' + esc(i.id) + '">Release</button>' : '') + '</div>';
    if (i.sentBack) b += '<div class="alert err l9-back"><b>Sent back to you:</b> ' + esc(i.sentBack.reason) + ' <span class="small">— ' + esc(i.sentBack.by) + ', ' + esc(when(i.sentBack.at)) + '. Check, correct and press “Save &amp; complete” again.</span></div>';
    if (OA.ask && OA.ask.id === i.id) {
      var hold = OA.ask['do'] === 'hold';
      b += '<form class="row l9-oask" data-form="l9-oask" data-id="' + esc(i.id) + '" autocomplete="off"><input class="inp" name="reason" required minlength="3" maxlength="300" style="flex:1;min-width:220px" aria-label="Reason" placeholder="' + (hold ? 'Why is it held?' : 'Why does it go back to entry?') + '"><button class="btn sm ' + (hold ? '' : 'red') + '" type="submit">' + (hold ? 'Put on hold' : 'Send back') + '</button><button class="btn sm ghost" type="button" data-a="l9-ocancel">Cancel</button><span class="msg" data-l9msg="' + esc(i.id) + '"></span></form>';
    } else if (canA) {
      var btns = '';
      if (!i.hold) btns += '<button class="btn sm ghost" type="button" data-a="l9-oask" data-do="hold" data-id="' + esc(i.id) + '">Hold…</button>';
      if (i.status === 'resulted') btns += '<button class="btn sm ghost red" type="button" data-a="l9-oask" data-do="sendback" data-id="' + esc(i.id) + '">Send back…</button>';
      if (btns) b += '<span class="l9-otools" data-feature="labApproval">' + btns + '</span>';
    }
    if ((i.sendBacks || []).length || (i.holds || []).length) b += '<details class="small"><summary>Approval history</summary>' + (i.sendBacks || []).map(function (x) { return '<div>Sent back ' + esc(when(x.at)) + ' by ' + esc(x.by) + ': ' + esc(x.reason) + (x.answeredAt ? ' — completed again by ' + esc(x.answeredBy) + ' ' + esc(when(x.answeredAt)) : '') + '</div>'; }).join('') + (i.holds || []).map(function (x) { return '<div>Held ' + esc(when(x.at)) + ' by ' + esc(x.by) + ': ' + esc(x.reason) + ' — released ' + esc(when(x.releasedAt)) + ' by ' + esc(x.releasedBy) + (x.note ? ' (' + esc(x.note) + ')' : '') + '</div>'; }).join('') + '</details>';
    return out + b;
  };
  A['l9-oask'] = function (el) { OA.ask = { id: el.getAttribute('data-id'), 'do': el.getAttribute('data-do') }; L.drawOrder(); var i = $('.l9-oask input'); if (i) i.focus(); };
  A['l9-ocancel'] = function () { OA.ask = null; L.drawOrder(); };
  F['l9-oask'] = function (f) {
    var id = f.getAttribute('data-id'), d = OA.ask['do'];
    api('POST', '/api/l/orders/' + encodeURIComponent(S.order.id) + '/items/' + encodeURIComponent(id) + '/' + d, { reason: f.reason.value }).then(function (r) { OA.ask = null; L.reloadOrder(r.order); }).catch(function (e) { if (!e.login) flash($('[data-l9msg="' + id + '"]'), e.message); });
  };
  A['l9-orel'] = function (el) {
    var note = prompt('Release this test from hold. Note (optional):', ''); if (note === null) return;
    api('POST', '/api/l/orders/' + encodeURIComponent(S.order.id) + '/items/' + encodeURIComponent(el.getAttribute('data-id')) + '/release', { note: note }).then(function (r) { L.reloadOrder(r.order); }).catch(L.fail());
  };
  // signatures on this report (sign / print ticks per person) — on the order page and in Quick Report
  var orderBox0 = H.orderBox;
  H.orderBox = function (o) {
    var out = orderBox0 ? orderBox0(o) : '';
    return out + L.sigPicker(o);
  };
  var SG = { open: false, order: null };
  L.sigPicker = function (o) {
    if (!on('labApproval') || !o || !o.items.some(function (i) { return ['verified', 'sent'].indexOf(i.status) >= 0; })) return '';
    SG.order = o;
    setTimeout(function () { loadSigs(o.id); }, 0);
    return '<div id="l9sig" data-feature="labApproval"></div>';
  };
  function loadSigs(oid) {
    var box = $('#l9sig'); if (!box) return;
    api('GET', '/api/l/orders/' + encodeURIComponent(oid) + '/approvers').then(function (d) {
      box = $('#l9sig'); if (!box || !SG.order || SG.order.id !== oid) return;
      var canA = SG.order.can && SG.order.can.verify, list = d.list;
      var shown = list.filter(function (x) { return x.print; }), changed = list.filter(function (x) { return x.chosen; }).length;
      if (!list.length) { box.innerHTML = '<div class="card small muted">No lab personnel in the signature list yet (Masters → Signatures).</div>'; return; }
      var dis = canA ? '' : ' disabled';
      box.innerHTML = '<div class="card l9-sig"><details' + (SG.open ? ' open' : '') + ' data-l9-sigdet><summary><b>Signatures on this report</b> <span class="small muted">' + shown.length + ' of ' + list.length + ' printed' + (shown.length ? ': ' + esc(shown.map(function (x) { return x.name; }).join(', ')) : '') + (changed ? ' · changed for this report' : ' · the defaults') + (d.verifiedBy.length ? ' · approved by ' + esc(d.verifiedBy.join(', ')) : '') + '</span></summary>' +
        '<p class="small muted">“On report” puts the name block on the PDF; “Signature” prints the signature picture above it. Ticked at approval from each person’s defaults (Masters → Signatures). Untick someone who did not see this report, or tick someone to add them.</p>' +
        table(['Person', 'On report', 'Signature'], list.map(function (x) {
          return '<tr><td><b>' + esc(x.name) + '</b>' + (x.roleLabel ? ' <span class="small muted">' + esc(x.roleLabel) + '</span>' : '') + '<div class="small muted">' + esc([x.designation, x.regNo ? 'Reg. ' + x.regNo : ''].filter(Boolean).join(', ')) + (x.hasSignature ? '' : ' · no signature picture') + (x.chosen ? ' · set for this report' : x.why ? ' · ' + esc(x.why) : '') + '</div></td>' +
            '<td><input type="checkbox" data-l9sig="print" value="' + esc(x.id) + '"' + (x.print ? ' checked' : '') + dis + ' aria-label="Put ' + esc(x.name) + ' on this report"></td><td><input type="checkbox" data-l9sig="sign" value="' + esc(x.id) + '"' + (x.sign && x.hasSignature ? ' checked' : '') + (x.hasSignature ? dis : ' disabled') + ' aria-label="Signature picture of ' + esc(x.name) + '"></td></tr>';
        })) + (canA ? '<div class="row" style="margin-top:6px"><button class="btn sm" type="button" data-a="l9-sigsave">Save for this report</button>' + (changed ? '<button class="btn sm ghost" type="button" data-a="l9-sigreset">Back to the defaults</button>' : '') + '<span class="msg" id="l9sigmsg"></span></div>' : '') + '</details></div>';
    }).catch(function () { var b2 = $('#l9sig'); if (b2) b2.innerHTML = ''; });
  }
  document.addEventListener('toggle', function (e) { if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-l9-sigdet')) SG.open = e.target.open; }, true);
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t || !t.getAttribute || !t.getAttribute('data-l9sig')) return;
    if (t.getAttribute('data-l9sig') === 'print' && !t.checked) { var s = $('[data-l9sig=sign][value="' + t.value + '"]'); if (s) s.checked = false; }
    if (t.getAttribute('data-l9sig') === 'sign' && t.checked) { var p = $('[data-l9sig=print][value="' + t.value + '"]'); if (p) p.checked = true; }
  });
  A['l9-sigsave'] = function () {
    var ticks = {};
    $$('[data-l9sig=print]').forEach(function (p) { var s = $('[data-l9sig=sign][value="' + p.value + '"]'); ticks[p.value] = { print: p.checked, sign: !!(s && s.checked) }; });
    api('POST', '/api/l/orders/' + encodeURIComponent(SG.order.id) + '/approvers', { ticks: ticks }).then(function (r) {
      loadSigs(SG.order.id);
      setTimeout(function () { flash('#l9sigmsg', r.unchanged ? 'Nothing changed.' : 'Saved. The report PDF uses these now.', 'ok'); }, 300);
    }).catch(L.fail($('#l9sigmsg')));
  };
  A['l9-sigreset'] = function () {
    api('POST', '/api/l/orders/' + encodeURIComponent(SG.order.id) + '/approvers', { reset: true }).then(function () { loadSigs(SG.order.id); }).catch(L.fail($('#l9sigmsg')));
  };

  // ================================================================ permissions (labPerms)
  var PM = { d: null, edit: null, msg: null };
  L.NAV.push({ k: 'perms', label: 'Permissions', show: function () { return admin() && on('labPerms'); } });
  V.perms = function () {
    L.loading();
    api('GET', '/api/l/perms').then(function (d) { PM.d = d; PM.edit = JSON.parse(JSON.stringify(d.matrix)); drawPerms(); }).catch(L.fail($('#app')));
  };
  function drawPerms() {
    var d = PM.d, m = PM.msg; PM.msg = null;
    var diff = 0;
    var rows = d.roles.map(function (r) {
      return '<tr><th scope="row">' + esc(r.label) + '</th>' + d.actions.map(function (a) {
        var v = PM.edit[r.k][a.k], def = d.defaults[r.k][a.k], ch = v !== def; if (ch) diff += 1;
        return '<td class="' + (ch ? 'pm-chg' : '') + '"><label class="pm-cell" title="' + esc(r.label + ': ' + a.label + (ch ? ' — usual rule: ' + (def ? 'allowed' : 'not allowed') : ' (usual rule)')) + '"><input type="checkbox" data-l9pm="' + esc(r.k) + '|' + esc(a.k) + '"' + (v ? ' checked' : '') + '><span class="sr">' + esc(a.label) + '</span></label>' + (ch ? '<span class="small pm-was">usually ' + (def ? 'yes' : 'no') + '</span>' : '') + '</td>';
      }).join('') + '</tr>';
    }).join('');
    L.app('<h1>Lab permissions <span class="small muted">what each lab role may do</span></h1>' +
      '<div class="card"><p class="small">Tick what each role may do. A person with several roles may do what any of their roles may. The Director and owner may always do everything, and the lab admin always keeps this screen, so nobody is locked out. <b>With no changes the lab works exactly as before.</b></p>' +
      (d.on ? '' : '<div class="alert warn">The Permissions feature is switched off, so the usual rules apply.</div>') +
      '<div class="tw"><table class="t pm-grid"><tr><th>Role</th>' + d.actions.map(function (a) { return '<th>' + esc(a.label) + '</th>'; }).join('') + '</tr>' + rows + '</table></div>' +
      '<p class="small muted">Marked cells differ from the usual rule. Roles are given to each person by the Director in People &amp; access.</p>' +
      '<div class="msg" id="pmmsg">' + (m ? '<div class="alert ' + (m.kind || 'ok') + '">' + esc(m.text) + '</div>' : '') + '</div>' +
      '<div class="row"><button class="btn" type="button" data-a="l9-pmsave">Save permissions</button><button class="btn ghost" type="button" data-a="l9-pmreset"' + (d.changed || diff ? '' : ' disabled') + '>Back to the usual rules</button><span class="small muted">' + (diff ? diff + ' change(s) from the usual rules' : 'Usual rules') + '</span></div></div>' +
      (d.history.length ? '<div class="card"><h2>Changes</h2>' + table(['When', 'Who', 'What'], d.history.map(function (h) { return '<tr><td class="small">' + esc(when(h.at)) + '</td><td class="small">' + esc(h.by) + '</td><td class="small">' + esc(h.what) + '</td></tr>'; })) + '</div>' : ''));
  }
  document.addEventListener('change', function (e) {
    var t = e.target, k = t && t.getAttribute && t.getAttribute('data-l9pm'); if (!k || !PM.edit) return;
    var p = k.split('|'); PM.edit[p[0]][p[1]] = t.checked; drawPerms();
  });
  A['l9-pmsave'] = function (el) {
    el.disabled = true;
    api('POST', '/api/l/perms', { matrix: PM.edit }).then(function (d) { PM.d = d; PM.edit = JSON.parse(JSON.stringify(d.matrix)); PM.msg = { text: d.unchanged ? 'Nothing changed.' : 'Saved. It applies at once to everyone in the lab.' }; drawPerms(); })
      .catch(function (e) { el.disabled = false; L.fail($('#pmmsg'))(e); });
  };
  A['l9-pmreset'] = function () {
    if (!confirm('Go back to the usual rules for every role?')) return;
    api('POST', '/api/l/perms/reset', {}).then(function (d) { PM.d = d; PM.edit = JSON.parse(JSON.stringify(d.matrix)); PM.msg = { text: 'Back to the usual rules.' }; drawPerms(); }).catch(L.fail($('#pmmsg')));
  };

  // ================================================================ analysis (labAnalysis)
  var AN = { tab: 'tests', from: '', to: '', dept: '', group: '', ref: '', flag: 'any', test: '', approved: false, q: '', d: null };
  L.NAV.push({ k: 'analysis', label: 'Analysis', show: function () { return lab() && on('labAnalysis'); } });
  V.analysis = function (parts) {
    if (parts && parts[0] && ['tests', 'abnormal', 'search'].indexOf(parts[0]) >= 0) AN.tab = parts[0];
    AN.from = AN.from || ago(30); AN.to = AN.to || today();
    drawAnalysis(); loadAnalysis();
  };
  function testOptions(cur) {
    var tests = (S.meta && S.meta.tests || []).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    return opt('', 'All tests', cur) + tests.map(function (t) { return opt(t.code, t.name + ' (' + t.code + ')', cur); }).join('');
  }
  function drawAnalysis() {
    var f = '<div class="card"><div class="row l9-filters">' + dateIn('l9-nf', AN.from, 'From') + dateIn('l9-nt', AN.to, 'To') + '<span class="row l9-quick">' + [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['m', 'This month (BS)']].map(function (x) { return '<button class="btn sm ghost" type="button" data-a="l9-nrange" data-r="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('') + '</span>';
    if (AN.tab === 'tests') f += '<label class="f">Department<select class="inp" data-c="l9-ndept">' + opt('', 'All departments', AN.dept) + ((AN.d && AN.d.filters) ? AN.d.filters.depts : (S.meta.departments || [])).map(function (x) { return opt(x, x, AN.dept); }).join('') + '</select></label>' +
      '<label class="f">Test group<select class="inp" data-c="l9-ngrp">' + opt('', 'All groups', AN.group) + ((AN.d && AN.d.filters) ? AN.d.filters.groups : []).map(function (x) { return opt(x, x, AN.group); }).join('') + '</select></label>' +
      '<label class="f">Referred by<select class="inp" data-c="l9-nref">' + opt('', 'Everyone', AN.ref) + ((AN.d && AN.d.filters) ? AN.d.filters.referrers : []).map(function (x) { return opt(x, x, AN.ref); }).join('') + '</select></label>';
    if (AN.tab === 'abnormal') f += '<label class="f">Flag<select class="inp" data-c="l9-nflag">' + [['any', 'Any flag'], ['low', 'Low (L, LL)'], ['high', 'High (H, HH)'], ['critical', 'Critical (LL, HH)'], ['abnormal', 'Abnormal answer (A)']].map(function (x) { return opt(x[0], x[1], AN.flag); }).join('') + '</select></label>' +
      '<label class="f">Test<select class="inp" data-c="l9-ntest">' + testOptions(AN.test) + '</select></label><label class="f">Department<select class="inp" data-c="l9-ndept">' + opt('', 'All departments', AN.dept) + (S.meta.departments || []).map(function (x) { return opt(x, x, AN.dept); }).join('') + '</select></label>';
    if (AN.tab === 'search') f += '<form class="row l9-sform" data-form="l9-nsearch"><label class="f" style="flex:1">Word or phrase<input class="inp" name="q" value="' + esc(AN.q) + '" placeholder="e.g. positive, 1:320, P. vivax, fatty liver" required minlength="2"></label><label class="f">Test<select class="inp" name="test">' + testOptions(AN.test) + '</select></label><button class="btn blue" type="submit">Search</button></form>';
    if (AN.tab !== 'tests') f += '<label class="row small"><input type="checkbox" data-c="l9-nappr"' + (AN.approved ? ' checked' : '') + '> Approved results only</label>';
    f += '</div></div>';
    L.app('<h1>Analysis <span class="small muted">' + esc(bsd(AN.from)) + ' to ' + esc(bsd(AN.to)) + ' BS</span></h1>' + tabs([['tests', 'Test-wise'], ['abnormal', 'Abnormal results'], ['search', 'Search results']], AN.tab, 'data-l9-atab') + f + '<div id="l9an"><p class="muted">Loading…</p></div>');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-l9-atab]'); if (!b) return;
    AN.tab = b.getAttribute('data-l9-atab'); AN.d = null; history.replaceState(null, '', '#analysis/' + AN.tab); V.analysis([AN.tab]);
  });
  function anUrl(kind, extra) {
    var p = { from: AN.from, to: AN.to };
    if (kind === 'summary') { p.dept = AN.dept; p.group = AN.group; p.ref = AN.ref; }
    if (kind === 'abnormal') { p.flag = AN.flag; p.test = AN.test; p.dept = AN.dept; }
    if (kind === 'search') { p.q = AN.q; p.test = AN.test; }
    if (kind !== 'summary' && AN.approved) p.approved = '1';
    return '/api/l/analysis/' + kind + '?' + qs(Object.assign(p, extra || {}));
  }
  function csvBtn(kind, table) { return '<a class="btn sm ghost" href="' + esc(anUrl(kind, { format: 'csv', table: table || '' })) + '" download>CSV</a>'; }
  function loadAnalysis() {
    var kind = AN.tab === 'tests' ? 'summary' : AN.tab;
    if (kind === 'search' && AN.q.length < 2) { $('#l9an').innerHTML = '<div class="card muted">Type a word or phrase, for example “positive” with the test Widal, and press Search.</div>'; return; }
    api('GET', anUrl(kind)).then(function (d) {
      var first = !AN.d && kind === 'summary'; AN.d = d;
      if (first) { drawAnalysis(); }
      var box = $('#l9an'); if (!box) return;
      box.innerHTML = kind === 'summary' ? drawSummary(d) : kind === 'abnormal' ? drawAbnormal(d) : drawSearch(d);
    }).catch(L.fail($('#l9an')));
  }
  // ---- charts (SVG, no library)
  function niceMax(v) { if (v <= 0) return 1; var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
  function vbars(data, label) {
    var W = 640, Hh = 200, pl = 34, pb = 34, pt = 10, n = data.length || 1, max = niceMax(Math.max.apply(null, data.map(function (x) { return x.v; }).concat([0])));
    var bw = Math.min(48, (W - pl - 6) / n), g = '';
    [0, 0.5, 1].forEach(function (f) { if (f === 0.5 && max % 2) return; var y = pt + (Hh - pt - pb) * (1 - f); g += '<line x1="' + pl + '" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="gl"/><text x="' + (pl - 4) + '" y="' + (y + 3) + '" class="ax" text-anchor="end">' + esc(Math.round(max * f)) + '</text>'; });
    var every = Math.ceil(n / 16);
    data.forEach(function (x, k) {
      var h = (Hh - pt - pb) * (x.v / max), xx = pl + k * bw + bw * 0.15, y = Hh - pb - h;
      g += '<rect x="' + xx.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw * 0.7).toFixed(1) + '" height="' + Math.max(h, x.v ? 1 : 0).toFixed(1) + '" class="bar"><title>' + esc(x.title || (x.label + ': ' + x.v)) + '</title></rect>';
      if (k % every === 0) g += '<text x="' + (xx + bw * 0.35).toFixed(1) + '" y="' + (Hh - pb + 14) + '" class="ax" text-anchor="middle">' + esc(x.label) + '</text>';
    });
    return '<svg class="l9-chart" viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="' + esc(label) + '">' + g + '</svg>';
  }
  function hbars(data, label) {
    var W = 460, row = 24, pl = 150, n = data.length, Hh = Math.max(40, n * row + 8), max = niceMax(Math.max.apply(null, data.map(function (x) { return x.v; }).concat([0]))), g = '';
    data.forEach(function (x, k) {
      var y = 4 + k * row, w = (W - pl - 40) * (x.v / max);
      g += '<text x="' + (pl - 6) + '" y="' + (y + 14) + '" class="ax lbl" text-anchor="end">' + esc(x.label.length > 22 ? x.label.slice(0, 21) + '…' : x.label) + '</text><rect x="' + pl + '" y="' + (y + 3) + '" width="' + Math.max(w, 1).toFixed(1) + '" height="' + (row - 7) + '" class="bar"><title>' + esc(x.title || (x.label + ': ' + x.v)) + '</title></rect><text x="' + (pl + w + 5).toFixed(1) + '" y="' + (y + 14) + '" class="ax">' + esc(x.v) + '</text>';
    });
    return '<svg class="l9-chart" viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="' + esc(label) + '">' + g + '</svg>';
  }
  L.charts = { vbars: vbars, hbars: hbars }; // the Lab Dashboard (lab10.js) draws with these too
  function dayLabel(d) { var b = window.NikoBS && window.NikoBS.toBS ? window.NikoBS.toBS(d) : null; return b ? String(b.d) : d.slice(8); }
  function drawSummary(d) {
    var t = d.totals, k = function (n, l) { return '<div class="kpi"><b>' + esc(n) + '</b><span>' + esc(l) + '</span></div>'; };
    var byDay = d.days.map(function (x) { return { label: dayLabel(x.date), v: x.tests, title: bsd(x.date) + ': ' + x.tests + ' tests, ' + x.orders + ' orders, ' + money(x.value) }; });
    var byTest = d.tests.slice(0, 15).map(function (x) { return { label: x.name, v: x.count, title: x.name + ': ' + x.count + ' tests, ' + money(x.value) }; });
    var sec = function (title, tbl, body) { return '<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">' + esc(title) + '</h2>' + csvBtn('summary', tbl) + '</div>' + body + '</div>'; };
    return '<div class="kpis">' + k(t.orders, 'orders') + k(t.tests, 'tests') + k(t.patients, 'patients') + k(money(t.value), 'value of the tests') + k(money(t.billed), 'billed (after discount)') + k(t.approved, 'approved') + k(t.abnormal, 'with an abnormal result') + '</div>' +
      '<div class="split"><div class="card"><h2>Tests by day</h2>' + vbars(byDay, 'Tests by day') + '<p class="small muted">Day of the BS month. Point at a bar for the numbers.</p></div><div class="card"><h2>Top tests</h2>' + (byTest.length ? hbars(byTest, 'Tests by count') : '<p class="muted">No tests.</p>') + '</div></div>' +
      peakTat(d) +
      sec('Test-wise', 'tests', table(['Code', 'Test', 'Department', 'Test group', 'Tests', 'Approved', 'Abnormal', 'Share', 'Value', 'Average rate'], d.tests.map(function (x) { return '<tr><td class="mono">' + esc(x.code) + '</td><td>' + esc(x.name) + '</td><td class="small">' + esc(x.dept) + '</td><td class="small">' + esc(x.group || '—') + '</td><td><b>' + x.count + '</b></td><td>' + x.approved + '</td><td>' + x.abnormal + '</td><td>' + x.share + '%</td><td>' + money(x.value) + '</td><td>' + money(x.avg) + '</td></tr>'; }).concat(d.tests.length ? ['<tr class="l9-tot"><td></td><td><b>Total</b></td><td></td><td></td><td><b>' + t.tests + '</b></td><td>' + t.approved + '</td><td>' + t.abnormal + '</td><td>100%</td><td><b>' + money(t.value) + '</b></td><td></td></tr>'] : []))) +
      '<div class="split"><div>' + sec('Departments', 'depts', table(['Department', 'Tests', 'Share', 'Value'], d.depts.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + x.count + '</td><td>' + x.share + '%</td><td>' + money(x.value) + '</td></tr>'; }))) +
      sec('Test groups', 'groups', table(['Test group', 'Tests', 'Share', 'Value'], d.groups.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + x.count + '</td><td>' + x.share + '%</td><td>' + money(x.value) + '</td></tr>'; }))) + '</div><div>' +
      sec('Referred by', 'referrers', table(['Doctor', 'Orders', 'Tests', 'Value'], d.referrers.map(function (x) { return '<tr><td>' + esc(x.name) + (x.kind ? ' <span class="small muted">' + esc(x.kind === 'inhouse' ? 'in-house' : x.kind) + '</span>' : '') + '</td><td>' + x.orders + '</td><td>' + x.tests + '</td><td>' + money(x.value) + '</td></tr>'; }))) +
      sec('By day', 'days', table(['Date (BS)', 'Orders', 'Tests', 'Value'], d.days.filter(function (x) { return x.orders; }).map(function (x) { return '<tr><td>' + esc(bsd(x.date)) + '</td><td>' + x.orders + '</td><td>' + x.tests + '</td><td>' + money(x.value) + '</td></tr>'; }))) + '</div></div>' +
      '<p class="small muted">The value of a test is its share of the bill, as in Reports → Tests. “Billed” is what whole orders’ bills came to after discounts.</p>';
  }
  // peak hours (bills by hour of the day) and the TAT distribution (bill made → approved), as MediMaster's analysis
  function hm(m) { if (m == null) return '—'; m = Math.round(m); return m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : Math.floor(m / 1440) + ' d ' + Math.floor((m % 1440) / 60) + ' h'; }
  function peakTat(d) {
    if (!d.hours || !d.tat) return '';
    var h = d.hours, busy = h.slice().sort(function (a, b) { return b.orders - a.orders; })[0], t = d.tat;
    var lo = 24, hi = -1; h.forEach(function (x) { if (x.orders) { lo = Math.min(lo, x.hour); hi = Math.max(hi, x.hour); } });
    if (hi < 0) { lo = 7; hi = 19; } lo = Math.max(0, Math.min(lo, 7)); hi = Math.min(23, Math.max(hi, 19));
    var hrs = h.slice(lo, hi + 1).map(function (x) { return { label: (x.hour < 10 ? '0' : '') + x.hour, v: x.orders, title: (x.hour < 10 ? '0' : '') + x.hour + ':00–' + (x.hour < 10 ? '0' : '') + x.hour + ':59: ' + x.orders + ' bills, ' + x.tests + ' tests' }; });
    var tb = t.buckets.map(function (x) { return { label: x.label, v: x.tests, title: x.label + ': ' + x.tests + ' tests (' + x.share + '%)' }; });
    var head = function (title, tbl) { return '<div class="row" style="justify-content:space-between"><h2 style="margin:0">' + esc(title) + '</h2>' + csvBtn('summary', tbl) + '</div>'; };
    return '<div class="split"><div class="card">' + head('Peak hours', 'hours') + vbars(hrs, 'Bills by hour of the day') +
      '<p class="small muted">Bills by the hour they were made (Nepal time)' + (busy && busy.orders ? '. Busiest: <b>' + (busy.hour < 10 ? '0' : '') + busy.hour + ':00–' + (busy.hour < 10 ? '0' : '') + busy.hour + ':59</b> with ' + busy.orders + ' bills' : '') + '.</p></div>' +
      '<div class="card">' + head('Turnaround time (TAT)', 'tat') + (t.approved ? hbars(tb, 'Tests by time from bill to approval') : '<p class="muted">No approved tests in these dates.</p>') +
      '<p class="small muted">Bill made → test approved, ' + t.approved + ' approved tests. Median <b>' + esc(hm(t.median)) + '</b>, 9 in 10 within <b>' + esc(hm(t.p90)) + '</b>; <b>' + t.inTargetPct + '%</b> within the test’s own TAT (Test Setup).</p></div></div>';
  }
  function flagCell(f) { return '<span class="flag ' + esc(f) + '">' + esc(f) + '</span>'; }
  function drawAbnormal(d) {
    var byT = d.byTest.slice(0, 15).map(function (x) { return { label: x.name, v: x.abnormal, title: x.name + ': ' + x.abnormal + ' of ' + x.tested + ' abnormal' }; });
    return '<div class="split"><div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">By test</h2>' + csvBtn('abnormal', 'byTest') + '</div>' +
      table(['Test', 'Tested', 'Abnormal', '%', 'Low', 'High', 'Critical'], d.byTest.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td>' + x.tested + '</td><td><b>' + x.abnormal + '</b></td><td>' + x.pct + '%</td><td>' + x.low + '</td><td>' + x.high + '</td><td class="' + (x.critical ? 'over' : '') + '">' + x.critical + '</td></tr>'; })) + '</div>' +
      '<div class="card"><h2>Abnormal tests</h2>' + (byT.length ? hbars(byT, 'Abnormal results by test') : '<p class="muted">None.</p>') + '</div></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Results flagged (' + d.total + ')</h2>' + csvBtn('abnormal') + '</div>' +
      table(['Date (BS)', 'Lab no.', 'Patient', 'Test', 'Parameter', 'Result', 'Flag', 'Range', 'State'], d.rows.map(function (x) { return '<tr data-go="ord/' + esc(x.orderId) + '" class="l9-link"><td>' + esc(bsd(x.date)) + '</td><td class="mono">' + esc(x.labNo) + '</td><td>' + esc(x.patient) + ' <span class="small muted">' + esc(x.ageSex) + '</span></td><td>' + esc(x.test) + '</td><td>' + esc(x.param) + '</td><td><b>' + esc(x.value) + '</b> <span class="small muted">' + esc(x.unit) + '</span></td><td>' + flagCell(x.flag) + '</td><td class="small">' + esc(x.range) + '</td><td>' + chip(x.status) + '</td></tr>'; })) +
      (d.total > d.rows.length ? '<p class="small muted">The first ' + d.rows.length + ' are shown; the CSV has all.</p>' : '') + '<p class="small muted">L / H: below / above the range. LL / HH: critical. A: an answer outside the normal answers (e.g. a positive or a high titre).</p></div>';
  }
  function mark(text, q) {
    var s = String(text || ''), i = s.toLowerCase().indexOf(String(q || '').toLowerCase());
    if (!q || i < 0) return esc(s);
    return esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + q.length)) + '</mark>' + esc(s.slice(i + q.length));
  }
  function drawSearch(d) {
    return '<div class="split"><div class="card"><h2>By test</h2>' + table(['Test', 'Reports'], d.byTest.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td><b>' + x.n + '</b></td></tr>'; })) + '</div><div class="card"><h2>By day</h2>' +
      (d.byDay.length ? vbars(d.byDay.map(function (x) { return { label: dayLabel(x.date), v: x.n, title: bsd(x.date) + ': ' + x.n }; }), 'Reports found by day') : '<p class="muted">Nothing found.</p>') + '</div></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">“' + esc(d.q) + '” — ' + d.total + ' found</h2>' + csvBtn('search') + '</div>' +
      table(['Date (BS)', 'Lab no.', 'Patient', 'Test', 'Found in', 'Text', 'State'], d.rows.map(function (x) { return '<tr data-go="ord/' + esc(x.orderId) + '" class="l9-link"><td>' + esc(bsd(x.date)) + '</td><td class="mono">' + esc(x.labNo) + '</td><td>' + esc(x.patient) + ' <span class="small muted">' + esc(x.ageSex) + '</span></td><td>' + esc(x.test) + '</td><td class="small">' + esc(x.where) + '</td><td>' + mark(x.text, d.q) + (x.flag ? ' ' + flagCell(x.flag) : '') + '</td><td>' + chip(x.status) + '</td></tr>'; })) + '</div>';
  }
  function reAn() { AN.d = AN.tab === 'tests' ? AN.d : null; drawAnalysis(); loadAnalysis(); }
  IN['ch:l9-nf'] = function (el) { AN.from = el.value; reAn(); };
  IN['ch:l9-nt'] = function (el) { AN.to = el.value; reAn(); };
  IN['ch:l9-ndept'] = function (el) { AN.dept = el.value; reAn(); };
  IN['ch:l9-ngrp'] = function (el) { AN.group = el.value; reAn(); };
  IN['ch:l9-nref'] = function (el) { AN.ref = el.value; reAn(); };
  IN['ch:l9-nflag'] = function (el) { AN.flag = el.value; reAn(); };
  IN['ch:l9-ntest'] = function (el) { AN.test = el.value; reAn(); };
  IN['ch:l9-nappr'] = function (el) { AN.approved = el.checked; reAn(); };
  A['l9-nrange'] = function (el) {
    var r = el.getAttribute('data-r');
    if (r === 'm') { var BSx = window.NikoBS, b = BSx.toBS(today()); AN.from = BSx.toAD(b.y, b.m, 1); AN.to = today(); } else { AN.from = ago(Number(r) - 1); AN.to = today(); }
    reAn();
  };
  F['l9-nsearch'] = function (f) { AN.q = f.q.value.trim(); AN.test = f.test.value; reAn(); };

  // ================================================================ day register (labRegister)
  var RG = { date: '' };
  L.NAV.push({ k: 'register', label: 'Day register', show: function () { return lab() && on('labRegister'); } });
  V.register = function () {
    RG.date = RG.date || today();
    L.loading();
    api('GET', '/api/l/register?date=' + encodeURIComponent(RG.date)).then(function (d) {
      var tests = d.rows.reduce(function (s, r) { return s + (r.tests ? r.tests.split(', ').length : 0); }, 0);
      L.app('<h1>Day register <span class="small muted">the lab’s log book</span></h1><div class="card"><div class="row l9-filters">' + dateIn('l9-rd', RG.date, 'Day') +
        '<button class="btn sm ghost" type="button" data-a="l9-rday" data-n="-1">◀ Day before</button><button class="btn sm ghost" type="button" data-a="l9-rday" data-n="1"' + (RG.date >= today() ? ' disabled' : '') + '>Next day ▶</button>' +
        '<span class="row" style="margin-left:auto"><a class="btn blue" href="/api/l/register.pdf?date=' + esc(d.date) + '" target="_blank" rel="noopener">Print (PDF, A4 landscape)</a><a class="btn ghost" href="/api/l/register.csv?date=' + esc(d.date) + '" download>CSV</a></span></div></div>' +
        '<div class="card"><h2>' + esc(bsd(d.date)) + ' BS · ' + d.rows.length + ' orders · ' + tests + ' tests</h2>' +
        table(['S.N.', 'Lab no.', 'Time', 'Patient', 'Age/Sex', 'Referred by', 'Tests', 'Samples', 'Results', 'State'], d.rows.map(function (r) {
          return '<tr data-go="ord/' + esc(r.orderId) + '" class="l9-link"><td>' + r.sn + '</td><td class="mono"><b>' + esc(r.labNo) + '</b></td><td>' + esc(r.time) + '</td><td><b>' + esc(r.patient) + '</b><div class="small muted">' + esc(r.hn) + '</div></td><td>' + esc(r.ageSex) + '</td><td class="small">' + esc(r.ref) + '</td><td class="small">' + esc(r.tests) + '</td><td class="small">' + esc(r.samples) + '</td><td class="small' + (r.critical ? ' over' : '') + '">' + esc(r.results) + '</td><td>' + chip(r.status) + '</td></tr>';
        }), 'l9-reg') + '<p class="small muted">Results: up to four values per test; for longer tests only the values outside the range (or “within range”). Open a row for the full order.</p></div>');
    }).catch(L.fail($('#app')));
  };
  IN['ch:l9-rd'] = function (el) { if (el.value) { RG.date = el.value; V.register(); } };
  A['l9-rday'] = function (el) { RG.date = new Date(Date.parse(RG.date) + Number(el.getAttribute('data-n')) * 864e5).toISOString().slice(0, 10); V.register(); };

}());
