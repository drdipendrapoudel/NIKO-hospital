/* NIKO Hospital — lab portal, part 10: the lab portal laid out like MediMaster, so lab staff find everything where they
   are used to it, in plainer words.
     menu          the left menu in MediMaster's groups and names (Pathology Lab, Outsource, Home Collection, Analysis,
                   Setup …). Every entry opens the NIKO screen that does that job; ids and routes are unchanged, so the
                   feature switches (lib/features.js, "#nav [data-go=…]") still hide entries, and a group whose every
                   entry is hidden is hidden too. Screens not named here are kept under "More".
     Lab Dashboard Today / Yesterday / Week / Month / FY: registered, pending, partial, completed, dispatched; tests by
                   day (or month), by test group and by department; recent samples; tests still pending (/api/l/x/dash).
     Investigation MediMaster's main list (/api/l/inv): tabs All / Pending / Partial / Completed / Dispatched, approval,
                   client / agent, referred by, today or dates, search; per row view, pen (Quick Report), print (with the
                   print design) and More (report PDF, sample label, WhatsApp / email / SMS, cancel); bulk print and send.
     Special Report narrative and culture reports (histopathology, cytology, culture), waiting and recently approved.
   Bills still made in MediMaster (copied by the lab PC sync, lib/lis-mm.js) are listed and counted with ours, with a small
   "MediMaster" chip: View opens the copied report (#mm/<id>, lab5.js), Print its PDF on the print design; they are read
   only here (results are typed in MediMaster). The list says up to when MediMaster's bills were copied.
   No inline scripts or handlers (CSP script-src 'self'); every action is a data-a attribute. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, H = L.H, esc = L.esc, opt = L.opt, api = L.api, has = L.has, chip = L.chip;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function on(id) { return !NF || NF.on(id); }
  var lab = function () { return !!(S.me && S.me.lab); };
  function today() { return S.me.today; }
  function addDays(d, n) { return new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10); }
  function navShown(k) { var x = L.NAV.filter(function (n) { return n.k === k; })[0]; return !!(x && x.show()); }
  var withDesign = function (u) { return H.withDesign ? H.withDesign(u) : u + (u.indexOf('?') >= 0 ? '&' : '?') + 'print=1'; }; // a print: the lab's print design

  // the new screens (their entries decide, as every NAV entry does, whether the screen may be opened)
  L.NAV.push({ k: 'dash', label: 'Lab Dashboard', show: function () { return lab() && on('labTools'); } },
    { k: 'inv', label: 'Investigation', show: lab },
    { k: 'special', label: 'Special Report', show: function () { return lab() && on('labTools'); } });
  H.landing = function () { return on('labTools') ? 'dash' : 'home'; };

  // ================================================================ the menu
  // [go, label, the NAV entry that decides if it shows (default: the screen of go), a hint]
  var MENU = [
    ['Pathology Lab', [
      ['dash', 'Lab Dashboard', '', 'Today’s figures and charts'],
      ['home', function () { return on('labTools') ? 'Billing summary' : 'Lab Dashboard'; }, '', ''],
      ['samples', 'Sample Collection', '', 'Collect and receive tubes'],
      ['inv', 'Investigation', '', 'All bills and their reports'],
      ['quick', 'Quick Report', '', 'Type a whole bill (Ctrl+.)'],
      ['qnew', 'New report (no bill)', '', 'Type patient and tests, no billing (Alt+R)'],
      ['tests2', 'TestWise Inv', '', 'One test for many patients'],
      ['special', 'Special Report', '', 'Narrative and culture reports'],
      ['approvals', 'To Do List', '', 'Approve, hold, send back'],
      ['print2', 'Print Report', '', 'Print list and worklist'],
      ['register', 'Day Register', '', 'The log book of the day']]],
    ['Lab desk', [
      ['order', 'New order', '', 'Bill new tests'],
      ['inbound', 'Inbound orders', '', 'OPD, ward, website, centres'],
      ['work', 'Worklist', '', ''],
      ['verify', 'Verify', '', ''],
      ['dispatch', 'Send reports', '', 'Approved, not yet sent'],
      ['orders', 'Orders (short list)', '', ''],
      ['todo', 'My to-do', '', ''],
      ['eod', 'Day end (EOD)', '', '']]],
    ['Outsource', [['outsource', 'Dispatch / Receive', '', 'Tests sent to partner labs']]],
    ['Home Collection', [['pickups', 'Collection Requests', '', 'Pickups and riders'], ['rider', 'My Pickups', '', 'The rider’s own desk']]],
    ['Clients', [['clients', 'Agent / Client & Test Rate', '', 'Centres, rates, statements'], ['cdesk', 'My centre', '', '']]],
    ['Analysis', [
      ['analysis', 'Analysis', '', 'Test-wise, abnormal, search'],
      ['mis', 'Reports (MIS)', '', ''],
      ['patients2', 'Patient', 'print2', ''],
      ['pricelist', 'Test Price List', 'print2', '']]],
    ['Setup', [
      ['masters/tests', 'Test Setup', 'masters', 'Tests, ranges, formulas'],
      ['masters/lists', 'Test Group & lists', 'masters', ''],
      ['masters/panels', 'Test Package', 'masters', 'Profiles and packages'],
      ['masters/signatories', 'Signature / Approver Setup', 'masters', ''],
      ['designs', 'Print Design', '', 'Letterhead or the lab’s pad'],
      ['findings', 'Reference (finding templates)', '', ''],
      ['analyzers', 'LIS Mapping (analyzers)', '', ''],
      ['masters/doctors', 'Referring doctors', 'masters', ''],
      ['masters/settings', 'Report settings', 'masters', ''],
      ['settings2', 'Messages & layout', '', ''],
      ['perms', 'Permissions', '', 'Who may do what'],
      ['mmsetup', 'Test setup from MediMaster', '', '']]],
    ['Quality & stock', [['qc', 'QC & logs', '', ''], ['stock', 'Reagents & equipment', '', '']]],
    ['MediMaster', [['mm', 'Old reports', '', 'Reports carried over']]],
  ];
  function lbl(x) { return typeof x === 'function' ? x() : x; }
  H.menu = function (n, NAV) {
    var used = {}, groups = [];
    MENU.forEach(function (g) {
      var items = g[1].filter(function (it) { var base = it[2] || it[0].split('/')[0]; used[base] = used[it[0]] = true; return navShown(base); });
      if (items.length) groups.push([g[0], items]);
    });
    // screens of other parts not named above (client desk, rider desk, anything new) stay reachable
    var rest = NAV.filter(function (x) { return !used[x.k] && x.show(); }).map(function (x) { return [x.k, x.label, '', '']; });
    if (rest.length) groups.push([lab() ? 'More' : 'My desk', rest]);
    n.innerHTML = groups.map(function (g, gi) {
      return '<div class="navg" data-navg="' + gi + '"><div class="navh">' + esc(g[0]) + '</div>' + g[1].map(function (it) {
        return '<button type="button" data-go="' + esc(it[0]) + '"' + (it[3] ? ' title="' + esc(it[3]) + '"' : '') + '>' + esc(lbl(it[1])) + '</button>';
      }).join('') + '</div>';
    }).join('');
    n.hidden = !groups.length;
    var mb = $('#menuBtn'); if (mb) mb.hidden = !groups.length;
    document.body.classList.toggle('l10-side', !!groups.length);
    tidy();
  };
  // a group whose every entry is hidden by a feature switch (CSS from lib/features.js) is hidden too
  function tidy() {
    setTimeout(function () {
      $$('#nav .navg').forEach(function (g) {
        var any = $$('button[data-go]', g).some(function (b) { return getComputedStyle(b).display !== 'none'; });
        g.hidden = !any;
      });
    }, 60);
  }
  if (NF && NF.onChange) NF.onChange(function () { if (S.me) { L.drawNav(); } });
  function closeMenu() { document.body.classList.remove('navopen'); var mb = $('#menuBtn'); if (mb) mb.setAttribute('aria-expanded', 'false'); }
  A['l10-menu'] = function (el) { var open = !document.body.classList.contains('navopen'); document.body.classList.toggle('navopen', open); el.setAttribute('aria-expanded', open ? 'true' : 'false'); };
  document.addEventListener('click', function (e) {
    if (!document.body.classList.contains('navopen')) return;
    if (e.target.closest && (e.target.closest('#nav [data-go]') || (!e.target.closest('#nav') && !e.target.closest('#menuBtn')))) closeMenu();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('navopen')) closeMenu(); });

  // ================================================================ Lab Dashboard
  var DS = { period: 'today', d: null };
  var PERIODS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Week'], ['month', 'Month'], ['fy', 'FY']];
  function bsd(d) { return d ? L.bs(d) : ''; }
  function table(head, rows, cls) { return '<div class="tw"><table class="t' + (cls ? ' ' + cls : '') + '"><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>' + (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" class="muted">Nothing to show.</td></tr>') + '</table></div>'; }
  function tabsHtml(list, cur, attr) { return '<div class="tabs2" role="tablist">' + list.map(function (t) { return '<button type="button" role="tab" ' + attr + '="' + esc(t[0]) + '"' + (t[0] === cur ? ' aria-current="page" aria-selected="true"' : ' aria-selected="false"') + '>' + esc(t[1]) + (t[2] != null ? ' <span class="l9-n">' + esc(t[2]) + '</span>' : '') + '</button>'; }).join('') + '</div>'; }
  function simpleBars(data, label) { // when the Analysis part (lab9.js) is not loaded
    var max = Math.max.apply(null, data.map(function (x) { return x.v; }).concat([1]));
    return '<div class="xchart" role="img" aria-label="' + esc(label) + '">' + data.map(function (x) { return '<div title="' + esc(x.title || x.label + ': ' + x.v) + '"><i style="height:' + Math.round((x.v / max) * 100) + '%"></i><span>' + esc(x.label) + '</span></div>'; }).join('') + '</div>';
  }
  function vbars(d, l) { return L.charts ? L.charts.vbars(d, l) : simpleBars(d, l); }
  function hbars(d, l) { return L.charts ? L.charts.hbars(d, l) : simpleBars(d, l); }
  // bills made in MediMaster: the chip on their rows, and up to when they were copied
  function mmChip() { return '<span class="chip l10-mm" title="Made in MediMaster, copied here by the lab PC sync (read only)">MediMaster</span>'; }
  function mmLine(at, n) {
    if (at === null || at === undefined) return '';
    return '<p class="small muted l10-mmline">' + (at ? 'MediMaster bills copied up to ' + esc(L.when(at)) : 'No bills copied from MediMaster yet') + (n ? ' · ' + esc(n) + ' of these bills are from MediMaster' : '') + '.</p>';
  }
  V.dash = function (parts) {
    if (parts && parts[0] && PERIODS.some(function (p) { return p[0] === parts[0]; })) DS.period = parts[0];
    if (!DS.d) L.loading();
    api('GET', '/api/l/x/dash?period=' + DS.period).then(function (d) { DS.d = d; drawDash(); }).catch(L.fail($('#app')));
  };
  function drawDash() {
    var d = DS.d, c = d.counts;
    var range = d.from === d.to ? bsd(d.from) : bsd(d.from) + ' – ' + bsd(d.to);
    var k = function (n, l, tab, cls) { return '<a class="kpi' + (cls ? ' ' + cls : '') + '" href="#inv" data-l10-kpi="' + esc(tab) + '" style="text-decoration:none;color:inherit"><b>' + esc(n) + '</b><span>' + esc(l) + '</span></a>'; };
    var trend = d.trend.map(function (x) { return { label: x.label, v: x.tests, title: (x.bs || x.label) + ': ' + x.tests + ' tests' }; });
    var groups = d.groups.filter(function (g) { return g.name !== '(no group)'; });
    var grpBars = (groups.length ? groups : d.depts).slice(0, 10).map(function (g) { return { label: g.name, v: g.count, title: g.name + ': ' + g.count + ' tests (' + g.share + '%)' }; });
    L.app('<div class="row" style="justify-content:space-between"><h1 style="margin:0">Lab Dashboard <span class="small muted">' + esc(range) + ' BS</span></h1>' +
      '<div class="row l10-dbtn">' + (navShown('quick') ? '<button class="btn sm" type="button" data-go="quick">Quick Report <span class="kbd">Ctrl+.</span></button>' : '') + (navShown('order') ? '<button class="btn sm ghost" type="button" data-go="order">New order</button>' : '') + '</div></div>' +
      tabsHtml(PERIODS, d.period, 'data-l10-period') + mmLine(d.mmSync, c.fromMediMaster) +
      '<div class="kpis">' + k(c.registered, 'bills registered', 'all') + k(c.pending, 'pending', 'pending', c.pending ? 'over' : '') + k(c.partial || 0, 'partly done', 'partial') + k(c.completed || 0, 'completed, not printed', 'completed') + k(c.dispatched || 0, 'printed / sent', 'dispatched') +
      '<div class="kpi"><b>' + esc(c.testsDone + ' / ' + c.tests) + '</b><span>tests approved</span></div><div class="kpi"><b>' + esc(c.abnormal) + '</b><span>tests with an abnormal result</span></div></div>' +
      '<div class="split"><div class="card"><h2>Test trend <span class="small muted">' + (d.trendKind === 'months' ? 'by BS month' : d.trendKind === 'week' ? 'last 7 days, by day' : 'by day') + '</span></h2>' + (trend.length ? vbars(trend, 'Tests by ' + (d.trendKind === 'months' ? 'month' : 'day')) : '<p class="muted">No tests.</p>') + '</div>' +
      '<div class="card"><h2>' + (groups.length ? 'Tests by test group' : 'Tests by department') + '</h2>' + (grpBars.length ? hbars(grpBars, 'Tests by group') : '<p class="muted">No tests.</p>') +
      (!groups.length && grpBars.length ? '<p class="small muted">Tests have no test group yet. The lab admin sets them in Setup → Test Setup.</p>' : '') + '</div></div>' +
      '<div class="split"><div class="card"><h2>Recent samples</h2>' + table(['Sample', 'Patient', 'Tube', 'Status', 'Time'], d.recentSamples.map(function (s) { return '<tr data-go="ord/' + esc(s.orderId) + '" class="l9-link"><td class="mono">' + esc(s.id) + '</td><td>' + esc(s.patient) + '</td><td class="small">' + L.tube(s.specimen) + esc(s.specimen) + '</td><td>' + chip(s.status) + '</td><td class="small">' + esc(L.when(s.at)) + '</td></tr>'; })) + '</div>' +
      '<div class="card"><h2>Pending tests <span class="l9-n">' + esc(d.pendingTotal) + '</span></h2>' + table(['Lab no.', 'Patient', 'Test', 'Status'], d.pending.map(function (p) { return '<tr data-go="' + esc(p.go || (navShown('quick') ? 'quick/' : 'ord/') + p.orderId) + '" class="l9-link"><td class="mono">' + esc(p.labNo) + (p.source === 'mm' ? ' ' + mmChip() : '') + (p.priority !== 'routine' ? ' ' + chip(p.priority, p.priority.toUpperCase()) : '') + '</td><td>' + esc(p.patient) + '</td><td>' + esc(p.code) + (p.hold ? ' ' + chip('urgent', 'on hold') : '') + '</td><td>' + chip(p.status) + '</td></tr>'; })) +
      (d.pendingTotal > d.pending.length ? '<p class="small"><a href="#inv" data-l10-kpi="pending">See all pending bills →</a></p>' : '') + '</div></div>' +
      (d.topTests.length ? '<div class="card"><h2>Top tests</h2>' + hbars(d.topTests.map(function (t) { return { label: t.name, v: t.count }; }), 'Top tests') + '</div>' : ''));
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-l10-period]');
    if (b) { DS.period = b.getAttribute('data-l10-period'); history.replaceState(null, '', '#dash/' + DS.period); V.dash([DS.period]); return; }
    var k = e.target.closest && e.target.closest('[data-l10-kpi]');
    if (k && DS.d) { e.preventDefault(); IV.tab = k.getAttribute('data-l10-kpi'); IV.from = DS.d.from; IV.to = DS.d.to; IV.range = DS.period; IV.approval = ''; IV.q = ''; L.go('inv'); }
  });

  // ================================================================ Investigation (MediMaster's main list)
  var IV = { tab: 'all', approval: '', client: '', ref: '', from: '', to: '', range: 'today', q: '', d: null, more: '', msg: null };
  var TABS = [['all', 'All'], ['pending', 'Pending'], ['partial', 'Partial'], ['completed', 'Completed'], ['dispatched', 'Dispatched / Printed'], ['cancelled', 'Cancelled']];
  var APPROVAL = [['', 'Any approval status'], ['entry', 'Results not entered'], ['waiting', 'Waiting for approval'], ['held', 'On hold'], ['sentback', 'Sent back'], ['approved', 'Approved']];
  var TABLABEL = { pending: 'Pending', partial: 'Partial', completed: 'Completed', dispatched: 'Dispatched', cancelled: 'Cancelled' };
  var TABCLS = { pending: 'ordered', partial: 'partial', completed: 'verified', dispatched: 'sent', cancelled: 'cancelled' };
  var APLABEL = { entry: '', waiting: 'waiting for approval', held: 'on hold', sentback: 'sent back', approved: '' };
  function setRange(r) {
    var t = today(); IV.range = r;
    if (r === 'today') { IV.from = t; IV.to = t; } else if (r === 'yesterday') { IV.from = addDays(t, -1); IV.to = IV.from; } else if (r === 'week') { IV.from = addDays(t, -6); IV.to = t; }
    else if (r === 'month') { var B = window.NikoBS, b = B.toBS(t); IV.from = B.toAD(b.y, b.m, 1); IV.to = t; }
  }
  function ivQs() {
    var o = { tab: IV.tab, approval: IV.approval, client: IV.client, ref: IV.ref, q: IV.q };
    if (IV.range === 'all') o.all = '1'; else { o.from = IV.from; o.to = IV.to; }
    return Object.keys(o).filter(function (k) { return o[k]; }).map(function (k) { return k + '=' + encodeURIComponent(o[k]); }).join('&');
  }
  V.inv = function (parts) {
    if (parts && parts[0] && TABS.some(function (t) { return t[0] === parts[0]; })) IV.tab = parts[0];
    if (!IV.from) setRange('today');
    drawInvFrame(); loadInv();
  };
  function rangeBtn(r, l) { return '<button class="btn sm ' + (IV.range === r ? 'blue' : 'ghost') + '" type="button" data-a="l10-range" data-r="' + r + '">' + esc(l) + '</button>'; }
  function drawInvFrame() {
    var d = IV.d, f = d ? d.filters : { clients: [], refs: [] }, c = d ? d.counts : {};
    L.app('<div class="row" style="justify-content:space-between"><h1 style="margin:0">Investigation</h1><div class="row l10-dbtn">' +
      (navShown('quick') ? '<button class="btn sm" type="button" data-go="quick">Quick Report <span class="kbd">Ctrl+.</span></button>' : '') + (navShown('order') ? '<button class="btn sm ghost" type="button" data-go="order">New order</button>' : '') + '</div></div>' +
      tabsHtml(TABS.map(function (t) { return [t[0], t[1], d ? c[t[0]] : null]; }), IV.tab, 'data-l10-tab') +
      '<div class="card l10-filt"><div class="row l9-filters">' +
      '<label class="f l10-q">Search (lab no., bill no., name, phone, patient id)<input class="inp" data-c="l10-q" value="' + esc(IV.q) + '" placeholder="Searches every date" autocomplete="off"></label>' +
      '<span class="row l9-quick">' + rangeBtn('today', 'Today') + rangeBtn('yesterday', 'Yesterday') + rangeBtn('week', 'Last 7 days') + rangeBtn('month', 'This month') + rangeBtn('all', 'All dates') + '</span></div>' +
      '<details class="l10-fdet"' + (IV.fopen != null ? IV.fopen : window.innerWidth > 700 ? ' open' : '') + '><summary class="l10-fsum">More filters, dates and bulk print</summary><div class="row l9-filters" style="margin-top:8px">' +
      '<label class="f">Approval status<select class="inp" data-c="l10-ap">' + APPROVAL.map(function (a) { return opt(a[0], a[1], IV.approval); }).join('') + '</select></label>' +
      '<label class="f">Client / agent<select class="inp" data-c="l10-cl">' + opt('', 'Every client', IV.client) + opt('none', 'Hospital patients (no client)', IV.client) + f.clients.map(function (x) { return opt(x.id, x.name, IV.client); }).join('') + '</select></label>' +
      '<label class="f">Referred by<select class="inp" data-c="l10-ref">' + opt('', 'Everyone', IV.ref) + f.refs.map(function (x) { return opt(x, x, IV.ref); }).join('') + '</select></label>' +
      '<label class="f l9-date">From<input type="date" class="inp" data-c="l10-from" value="' + esc(IV.range === 'all' ? '' : IV.from) + '"></label><label class="f l9-date">To<input type="date" class="inp" data-c="l10-to" value="' + esc(IV.range === 'all' ? '' : IV.to) + '"></label></div>' +
      '<div class="row l10-bulk" style="margin-top:8px;justify-content:flex-end">' + (H.designSelect ? H.designSelect() : '') + '<button class="btn sm blue" type="button" data-a="l10-bprint">Print selected</button><button class="btn sm ghost" type="button" data-a="l10-bsend">Send selected (WhatsApp)</button></div></details></div>' +
      '<div id="l10msg" aria-live="polite"></div><div id="l10list"><p class="muted">Loading…</p></div>');
  }
  var ivSeq = 0;
  function loadInv() {
    var my = ++ivSeq;
    api('GET', '/api/l/inv?' + ivQs()).then(function (d) {
      if (my !== ivSeq || S.view !== 'inv') return;
      var first = !IV.d; IV.d = d;
      if (first) { var q = $('[data-c=l10-q]'), had = q && document.activeElement === q; drawInvFrame(); if (had) { q = $('[data-c=l10-q]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
      else $$('[data-l10-tab]').forEach(function (b) { var n = $('.l9-n', b); if (n) n.textContent = d.counts[b.getAttribute('data-l10-tab')]; });
      drawRows(); drawMsg();
    }).catch(L.fail($('#l10list')));
  }
  function testsCell(r) {
    return r.tests.map(function (t) {
      var cls = t.critical ? 'flag HH' : t.flag ? 'flag H' : '';
      var st = t.hold ? 'held' : t.status === 'verified' || t.status === 'sent' ? 'done' : t.status === 'resulted' ? 'wait' : 'open';
      return '<span class="l10-t ' + st + '" title="' + esc(t.code + ': ' + (t.hold ? 'on hold' : t.status)) + '"><span class="' + cls + '">' + esc(t.code) + '</span></span>';
    }).join(' ');
  }
  function drawRows() {
    var d = IV.d, box = $('#l10list'); if (!box || !d) return;
    var quick = navShown('quick'), can = d.can;
    var syncLine = mmLine(d.mmSync, 0);
    if (!d.rows.length) {
      // honest: when the last copy from MediMaster is older than the end of these dates, newer MediMaster bills are not here yet
      var stale = d.mmSync !== null && d.mmSync !== undefined && (!d.mmSync || L.npDay(d.mmSync) < (IV.range === 'all' ? today() : IV.to));
      box.innerHTML = '<div class="card"><p class="muted">' + (IV.q ? 'No bill matches “' + esc(IV.q) + '”.' : 'No bills here for these dates.') + '</p>' +
        (stale ? '<p class="small">' + (d.mmSync ? 'Last copy from MediMaster: ' + esc(L.when(d.mmSync)) + '. Bills made in MediMaster after that show up after the next sync.' : 'Nothing has been copied from MediMaster yet. The lab admin sets up the sync in Old reports.') + '</p>' : '') +
        (IV.range !== 'all' && !IV.q ? '<button class="btn sm ghost" type="button" data-a="l10-range" data-r="all">Look in all dates</button>' : '') + '</div>' + syncLine; return;
    }
    box.innerHTML = '<div class="card tw"><table class="t l10-inv"><thead><tr><th><input type="checkbox" data-c="l10-all" aria-label="Select all"></th><th>Sn</th><th>Lab / bill no.</th><th class="hide-s">Patient id</th><th>Date (BS)</th><th>Patient</th><th>Age/Sex</th><th class="hide-s">Referred by</th><th>Tests</th><th>Status</th><th class="l10-act">Actions</th></tr></thead><tbody>' +
      d.rows.map(function (r, n) {
        if (r.source === 'mm') return mmRowHtml(r, n) + (IV.more === r.id ? mmMoreRow(r) : '');
        var done = r.done > 0, ap = APLABEL[r.approval];
        var row = '<tr data-l10row="' + esc(r.id) + '" class="' + (r.tab === 'cancelled' ? 'dim' : '') + '"><td><input type="checkbox" data-c="l10-sel" value="' + esc(r.id) + '"' + (done ? '' : ' disabled title="Nothing approved yet"') + ' aria-label="Select ' + esc(r.labNo) + '"></td><td>' + (n + 1) + '</td>' +
          '<td class="mono"><b>' + esc(r.labNo) + '</b>' + (r.priority !== 'routine' ? ' ' + chip(r.priority, r.priority.toUpperCase()) : '') + '<div class="small muted">' + esc(r.billNo ? 'bill ' + r.billNo : r.mode === 'later' ? 'not billed' : r.mode === 'nobill' ? 'no bill' : r.mode) + '</div></td>' +
          '<td class="hide-s mono small">' + esc(r.hn) + '</td><td class="small">' + esc(L.bs(r.date)) + '<div class="muted">' + esc(r.date) + ' · ' + esc(L.clock(r.at)) + '</div></td>' +
          '<td><b>' + esc(r.patient) + '</b>' + (r.client ? '<div class="small muted">' + esc(r.client) + '</div>' : '') + '</td><td>' + esc(r.ageSex) + '</td><td class="hide-s small">' + esc(r.ref) + '</td>' +
          '<td class="small l10-tests">' + testsCell(r) + '</td><td>' + chip(TABCLS[r.tab] || r.tab, TABLABEL[r.tab] || r.tab) + (r.tab === 'partial' || r.tab === 'pending' ? ' <span class="small muted">' + r.done + '/' + r.total + '</span>' : '') + (ap ? '<div>' + chip(r.approval === 'waiting' ? 'resulted' : 'urgent', ap) + '</div>' : '') + '</td>' +
          '<td class="l10-act"><span class="row l10-acts">' +
          '<button class="btn sm ghost l10-ic" type="button" data-go="ord/' + esc(r.id) + '" title="View the bill and its tests" aria-label="View ' + esc(r.labNo) + '">View</button>' +
          (r.tab !== 'cancelled' ? '<button class="btn sm l10-ic" type="button" data-go="' + (quick ? 'quick/' : 'ord/') + esc(r.id) + '" title="' + (quick ? 'Enter results (Quick Report)' : 'Enter results') + '" aria-label="Enter results for ' + esc(r.labNo) + '">✎ Results</button>' : '') +
          (done ? '<button class="btn sm blue l10-ic" type="button" data-a="l10-print" data-id="' + esc(r.id) + '" title="Print the report with the chosen print design">Print</button>' : '') +
          '<button class="btn sm ghost l10-ic" type="button" data-a="l10-more" data-id="' + esc(r.id) + '" aria-expanded="' + (IV.more === r.id) + '">More ▾</button></span></td></tr>';
        return row + (IV.more === r.id ? moreRow(r, can) : '');
      }).join('') + '</tbody></table>' + (d.total > d.rows.length ? '<p class="small muted">The newest ' + d.rows.length + ' of ' + d.total + ' are shown. Narrow the dates or search.</p>' : '') +
      '<p class="small muted">Tests: <span class="l10-t done"><span>green</span></span> approved · <span class="l10-t wait"><span>blue</span></span> waiting for approval · <span class="l10-t open"><span>grey</span></span> not entered · <span class="l10-t held"><span>amber</span></span> on hold. Red letters: an abnormal result.</p></div>' + syncLine;
  }
  // a bill made in MediMaster: read only here (results are typed in MediMaster)
  function mmRowHtml(r, n) {
    var done = r.done > 0, ap = APLABEL[r.approval];
    return '<tr data-l10row="' + esc(r.id) + '" class="l10-mmrow' + (r.tab === 'cancelled' ? ' dim' : '') + '"><td><input type="checkbox" data-c="l10-sel" value="' + esc(r.id) + '"' + (done ? '' : ' disabled title="Not approved in MediMaster yet"') + ' aria-label="Select ' + esc(r.labNo || r.billNo) + '"></td><td>' + (n + 1) + '</td>' +
      '<td class="mono"><b>' + esc(r.labNo || '—') + '</b> ' + mmChip() + '<div class="small muted">' + esc(r.billNo ? 'bill ' + r.billNo : '') + '</div></td>' +
      '<td class="hide-s mono small">' + esc(r.hn) + '</td><td class="small">' + esc(r.date ? L.bs(r.date) : r.bs || '—') + '<div class="muted">' + esc(r.date || 'no date') + (r.at ? ' · ' + esc(L.clock(r.at)) : '') + '</div></td>' +
      '<td><b>' + esc(r.patient) + '</b>' + (r.client ? '<div class="small muted">' + esc(r.client) + '</div>' : '') + '</td><td>' + esc(r.ageSex) + '</td><td class="hide-s small">' + esc(r.ref) + '</td>' +
      '<td class="small l10-tests">' + testsCell(r) + '</td><td>' + chip(TABCLS[r.tab] || r.tab, TABLABEL[r.tab] || r.tab) + (ap ? '<div>' + chip(r.approval === 'waiting' ? 'resulted' : 'urgent', ap) + '</div>' : '') + '</td>' +
      '<td class="l10-act"><span class="row l10-acts">' +
      '<button class="btn sm ghost l10-ic" type="button" data-go="mm/' + esc(r.id) + '" title="Open the report copied from MediMaster" aria-label="View ' + esc(r.labNo || r.billNo) + '">View</button>' +
      (done ? '<button class="btn sm blue l10-ic" type="button" data-a="l10-mmprint" data-id="' + esc(r.id) + '" title="Print the report with the chosen print design">Print</button>' : '') +
      '<button class="btn sm ghost l10-ic" type="button" data-a="l10-more" data-id="' + esc(r.id) + '" aria-expanded="' + (IV.more === r.id) + '">More ▾</button></span></td></tr>';
  }
  function mmMoreRow(r) {
    return '<tr class="l10-morerow"><td colspan="11"><div class="row l10-menu" role="group" aria-label="More for ' + esc(r.labNo || r.billNo) + '">' +
      '<button class="btn sm ghost" type="button" data-a="l10-mmview" data-id="' + esc(r.id) + '">View report (PDF, letterhead)</button>' +
      '<button class="btn sm ghost" type="button" data-go="mm/' + esc(r.id) + '">Open the copied report</button>' +
      '<span class="small muted">Made in MediMaster: results, approval, sending and cancelling are done there; this copy updates at the next sync.</span>' +
      '</div></td></tr>';
  }
  function moreRow(r, can) {
    var done = r.done > 0, b = function (a, l, extra) { return '<button class="btn sm ghost" type="button" data-a="' + a + '" data-id="' + esc(r.id) + '"' + (extra || '') + '>' + esc(l) + '</button>'; };
    return '<tr class="l10-morerow"><td colspan="11"><div class="row l10-menu" role="group" aria-label="More for ' + esc(r.labNo) + '">' +
      (done ? b('l10-view', 'View report (PDF)') : b('l10-draft', 'Preview report (draft)')) +
      b('l10-label', 'Print sample label') +
      (done && can.send ? b('l10-wa', 'Send to WhatsApp') + b('l10-mail', 'Send by email…') + b('l10-sms', 'Send SMS') : '') +
      '<button class="btn sm ghost" type="button" data-go="ord/' + esc(r.id) + '">Report log, combined report…</button>' +
      (can.cancel && r.tab !== 'cancelled' && r.tab !== 'completed' && r.tab !== 'dispatched' ? b('l10-cancel', 'Cancel the bill…', ' style="color:var(--bad)"') : '') +
      '</div></td></tr>';
  }
  function drawMsg() { var m = IV.msg, box = $('#l10msg'); if (!box) return; box.innerHTML = m ? '<div class="alert ' + (m.kind || 'ok') + '">' + esc(m.text) + (m.links || []).map(function (l) { return ' <a class="btn sm green" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.text) + '</a>'; }).join('') + '</div>' : ''; }
  function say(m) { IV.msg = m; drawMsg(); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-l10-tab]'); if (!b) return;
    IV.tab = b.getAttribute('data-l10-tab'); IV.more = ''; history.replaceState(null, '', '#inv/' + IV.tab);
    $$('[data-l10-tab]').forEach(function (x) { var cur = x === b; if (cur) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); x.setAttribute('aria-selected', cur ? 'true' : 'false'); });
    loadInv();
  });
  document.addEventListener('toggle', function (e) { if (e.target && e.target.classList && e.target.classList.contains('l10-fdet')) IV.fopen = e.target.open ? ' open' : ''; }, true);
  var qT = null;
  IN['l10-q'] = function (el) { IV.q = el.value.trim(); clearTimeout(qT); qT = setTimeout(loadInv, 250); };
  IN['ch:l10-ap'] = function (el) { IV.approval = el.value; loadInv(); };
  IN['ch:l10-cl'] = function (el) { IV.client = el.value; loadInv(); };
  IN['ch:l10-ref'] = function (el) { IV.ref = el.value; loadInv(); };
  IN['ch:l10-from'] = function (el) { if (!el.value) return; IV.from = el.value; if (IV.range === 'all' || IV.to < IV.from) IV.to = IV.from; IV.range = 'dates'; drawInvFrame(); loadInv(); };
  IN['ch:l10-to'] = function (el) { if (!el.value) return; IV.to = el.value; if (IV.range === 'all' || IV.from > IV.to) IV.from = IV.to; IV.range = 'dates'; drawInvFrame(); loadInv(); };
  IN['ch:l10-all'] = function (el) { $$('[data-c=l10-sel]').forEach(function (x) { if (!x.disabled) x.checked = el.checked; }); };
  A['l10-range'] = function (el) { setRange(el.getAttribute('data-r')); drawInvFrame(); loadInv(); };
  A['l10-more'] = function (el) { var id = el.getAttribute('data-id'); IV.more = IV.more === id ? '' : id; drawRows(); var x = $('.l10-morerow button'); if (x && IV.more) x.focus(); };
  function pdfUrl(id) { return '/api/l/orders/' + encodeURIComponent(id) + '/pdf'; }
  A['l10-print'] = function (el) { L.openPdf(withDesign(pdfUrl(el.getAttribute('data-id')))); };
  // viewing has the hospital letterhead; only Print uses the print design (the pre-printed pad)
  A['l10-view'] = function (el) { L.openPdf(pdfUrl(el.getAttribute('data-id'))); };
  A['l10-draft'] = function (el) { L.openPdf(pdfUrl(el.getAttribute('data-id')) + '?draft=1'); };
  function mmPdfUrl(id) { return '/api/l/mm/reports/' + encodeURIComponent(id) + '/pdf'; }
  A['l10-mmprint'] = function (el) { L.openPdf(withDesign(mmPdfUrl(el.getAttribute('data-id')))); };
  A['l10-mmview'] = function (el) { L.openPdf(mmPdfUrl(el.getAttribute('data-id'))); };
  A['l10-label'] = function (el) { L.openPdf('/api/l/orders/' + encodeURIComponent(el.getAttribute('data-id')) + '/labels?size=50x25'); };
  function rowOf(id) { return (IV.d.rows || []).filter(function (r) { return r.id === id; })[0] || {}; }
  function send(id, body, what) {
    var r = rowOf(id);
    say({ kind: 'warn', text: 'Sending ' + what + ' for ' + r.labNo + '…' });
    api('POST', '/api/l/orders/' + encodeURIComponent(id) + '/send', body).then(function (j) {
      var links = j.results.filter(function (x) { return x.waUrl; }).map(function (x) { return { url: x.waUrl, text: 'Open WhatsApp → ' + x.to }; });
      var ok = j.results.every(function (x) { return x.ok; });
      say({ kind: ok ? 'ok' : 'warn', text: r.labNo + ' · ' + r.patient + ': ' + j.results.map(function (x) { return x.channel + ' ' + (x.ok ? 'done' : 'not sent') + (x.note ? ' (' + x.note + ')' : ''); }).join(' · ') + (links.length ? '. Tap to send:' : ''), links: links });
      loadInv();
    }).catch(function (e) { if (!e.login) say({ kind: 'err', text: 'Not sent: ' + e.message }); });
  }
  A['l10-wa'] = function (el) { send(el.getAttribute('data-id'), { channels: ['whatsapp'] }, 'the WhatsApp link'); };
  A['l10-sms'] = function (el) { send(el.getAttribute('data-id'), { channels: ['sms'] }, 'the SMS'); };
  A['l10-mail'] = function (el) {
    var email = prompt('Send the report link to this email address:'); if (!email) return;
    send(el.getAttribute('data-id'), { channels: ['email'], email: email.trim() }, 'the email');
  };
  A['l10-cancel'] = function (el) {
    var id = el.getAttribute('data-id'), r = rowOf(id);
    var reason = prompt('Cancel bill ' + r.labNo + ' of ' + r.patient + '? Approved tests stay. Write the reason:'); if (!reason) return;
    api('POST', '/api/l/orders/' + encodeURIComponent(id) + '/cancel', { reason: reason }).then(function (j) { IV.more = ''; say({ kind: j.billNote ? 'warn' : 'ok', text: r.labNo + ' cancelled.' + (j.billNote ? ' ' + j.billNote : '') }); loadInv(); })
      .catch(function (e) { if (!e.login) say({ kind: 'err', text: 'Not cancelled: ' + e.message }); });
  };
  function picked() { return $$('[data-c=l10-sel]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; }); }
  function isMm(id) { return rowOf(id).source === 'mm'; }
  // ours print together (one PDF); MediMaster bills open one PDF each (allow pop-ups if the browser asks)
  A['l10-bprint'] = function () {
    var ids = picked(); if (!ids.length) return say({ kind: 'warn', text: 'Tick the bills to print first (only bills with an approved test can be ticked).' });
    var mm = ids.filter(isMm), ours = ids.filter(function (id) { return !isMm(id); });
    if (ours.length) L.openPdf(withDesign('/api/l/print?ids=' + ours.join(',')));
    mm.forEach(function (id) { L.openPdf(withDesign(mmPdfUrl(id))); });
    if (mm.length) say({ kind: 'ok', text: (ours.length ? 'Our bills open as one PDF; ' : '') + mm.length + ' MediMaster bill' + (mm.length > 1 ? 's open one PDF each' : ' opens as its own PDF') + '. If only one tab opened, allow pop-ups for this site.' });
  };
  A['l10-bsend'] = function (el) {
    var all = picked(), ids = all.filter(function (id) { return !isMm(id); }), skipped = all.length - ids.length;
    if (!ids.length) return say({ kind: 'warn', text: skipped ? 'MediMaster bills are sent from MediMaster; tick one of our bills to send here.' : 'Tick the bills to send first.' });
    el.disabled = true;
    api('POST', '/api/l/send/bulk', { ids: ids, channels: ['account', 'whatsapp'] }).then(function (j) {
      el.disabled = false;
      say({ kind: 'ok', text: 'Put on the patients’ accounts: ' + j.sent.length + '.' + (skipped ? ' ' + skipped + ' MediMaster bill' + (skipped > 1 ? 's were' : ' was') + ' left out (send those from MediMaster).' : '') + ' Tap each WhatsApp button to send:', links: j.sent.map(function (s) { var w = s.results.filter(function (x) { return x.waUrl; })[0]; return w ? { url: w.waUrl, text: s.labNo + ' · ' + s.name } : null; }).filter(Boolean) });
      loadInv();
    }).catch(function (e) { el.disabled = false; if (!e.login) say({ kind: 'err', text: e.message }); });
  };

  // ================================================================ Special Report
  V.special = function () {
    L.loading();
    api('GET', '/api/l/x/special?all=1').then(function (j) {
      var quick = navShown('quick'), waiting = j.rows.filter(function (x) { return ['verified', 'sent'].indexOf(x.status) < 0; });
      var row = function (x) {
        var pen = x.layout === 'narrative' && quick ? 'quick/' : 'ord/';
        return '<tr><td class="mono">' + esc(x.labNo) + '</td><td>' + esc(L.bs(x.date)) + '</td><td>' + esc(x.patient) + '</td><td>' + esc(x.name || x.code) + ' <span class="small muted">' + esc(x.layout === 'culture' ? 'culture' : 'narrative') + (x.growth ? ' · ' + esc(x.growth) : '') + '</span></td><td>' + chip(x.status) + '</td>' +
          '<td class="row"><button class="btn sm" type="button" data-go="' + pen + esc(x.orderId) + '">✎ Report</button>' + (['verified', 'sent'].indexOf(x.status) >= 0 ? '<button class="btn sm blue" type="button" data-a="l10-print" data-id="' + esc(x.orderId) + '">Print</button>' : '') + '</td></tr>';
      };
      L.app('<h1>Special Report <span class="small muted">histopathology, cytology, culture and other written reports</span></h1>' +
        '<div class="card"><h2>Waiting <span class="l9-n">' + waiting.length + '</span></h2>' + table(['Lab no.', 'Date (BS)', 'Patient', 'Test', 'Status', ''], waiting.map(row)) + '</div>' +
        '<div class="card"><h2>Approved in the last 60 days</h2>' + table(['Lab no.', 'Date (BS)', 'Patient', 'Test', 'Status', ''], j.rows.filter(function (x) { return waiting.indexOf(x) < 0; }).map(row)) + '</div>' +
        '<p class="small muted">Narrative reports open in Quick Report; culture and sensitivity opens on the order page. Saved texts per test are in Setup → Reference (finding templates).</p>');
    }).catch(L.fail($('#app')));
  };
}());
