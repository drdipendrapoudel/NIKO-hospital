/* NIKO Hospital — lab portal, part 4 (Phase 7): the lab home figures (today / month / fiscal year, BS or AD, chart,
   last 10 bills, doctors by revenue), "To do" for the signed-in person, test-wise result entry, special reports,
   the print list with colours, the printable price list, the patient list with filters and dues, the end-of-day report
   (own or whole hospital), and the lab admin's message settings and report layout editor with a live PDF preview.
   Features: "labTools" (home figures, to-do, tests2, print2, eod) and "labSettings" (settings2). */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, esc = L.esc, opt = L.opt, api = L.api, money = L.money, flash = L.flash, fail = L.fail, has = L.has, chip = L.chip, when = L.when, bs = L.bs;
  var BSJ = window.NikoBS, NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  var lab = function () { return S.me && S.me.lab; };
  var admin = function () { return has('lab-admin'); };
  var on = function (id) { return !NF || NF.on(id); };
  var X = { cal: 'bs', fy: '', tw: '', print: { status: '', client: '', from: '', to: '' }, pt: { type: '', age: '', sex: '', due: '', q: '' }, eod: { date: '', scope: 'mine' }, lay: null };
  L.NAV.splice(1, 0, { k: 'todo', label: 'To do', show: function () { return lab() && on('labTools'); } });
  L.NAV.push({ k: 'tests2', label: 'Test-wise', show: function () { return lab() && on('labTools') && (has('technician') || has('verifier')); } },
    { k: 'print2', label: 'Print', show: function () { return lab() && on('labTools'); } },
    { k: 'eod', label: 'Day end', show: function () { return lab() && on('labTools'); } },
    { k: 'settings2', label: 'Lab settings', show: function () { return lab() && on('labSettings') && admin(); } });
  function table(head, rows) { return '<div class="tw"><table class="t"><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>' + (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" class="muted">Nothing to show.</td></tr>') + '</table></div>'; }
  function today() { return S.me.today; }
  function dateBox(id, v) { return '<input type="date" class="inp" id="' + id + '" data-c="' + id + '" value="' + esc(v || '') + '" style="max-width:190px">'; }
  function sub(list, cur) { return '<div class="row" style="margin-bottom:10px">' + list.map(function (x) { return '<button type="button" class="btn sm' + (x[0] === cur ? ' blue' : ' ghost') + '" data-go="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>'; }
  function hosp() { var h = (S.priceList && S.priceList.hospital) || {}; return h; }

  // ------------------------------------------------------------------ home (figures above the day's work)
  var oldHome = V.home;
  V.home = function () {
    if (!on('labTools')) return oldHome();
    L.loading();
    Promise.all([api('GET', '/api/l/dashboard'), api('GET', '/api/l/x/home?cal=' + X.cal + (X.fy ? '&fy=' + encodeURIComponent(X.fy) : '')), api('GET', '/api/l/x/todo')]).then(function (r) {
      var d = r[0], h = r[1], td = r[2]; X.fy = h.fy;
      var k = function (n, l, go2, cls) { return '<a class="kpi' + (cls ? ' ' + cls : '') + '" href="#' + (go2 || 'orders') + '" style="text-decoration:none;color:inherit"><b>' + esc(n) + '</b><span>' + esc(l) + '</span></a>'; };
      var max = Math.max.apply(null, h.chart.map(function (c) { return c.amount; }).concat([1]));
      var mLabel = h.cal === 'ad' ? h.monthFrom.slice(0, 7) + ' (AD)' : (function () { var b = BSJ.toBS(h.monthFrom); return BSJ.monthName(b.m, 'en') + ' ' + b.y; }());
      L.app('<div class="row" style="justify-content:space-between"><h1 style="margin:0">Lab · ' + esc(h.cal === 'ad' ? h.today : bs(h.today)) + '</h1><span class="row"><span class="seg"><label class="' + (h.cal === 'bs' ? 'on' : '') + '"><input type="radio" name="cal" data-c="x-cal" value="bs"' + (h.cal === 'bs' ? ' checked' : '') + '>BS</label><label class="' + (h.cal === 'ad' ? 'on' : '') + '"><input type="radio" name="cal" data-c="x-cal" value="ad"' + (h.cal === 'ad' ? ' checked' : '') + '>AD</label></span>' +
        '<label class="small">Fiscal year <select class="inp" data-c="x-fy" style="width:auto">' + h.fys.map(function (f) { return opt(f, f, h.fy); }).join('') + '</select></label></span></div>' +
        '<div class="kpis" style="margin-top:10px">' + k(money(h.day.amount), 'today · ' + h.day.bills + ' bills', 'print2') + k(money(h.month.amount), mLabel + ' · ' + h.month.bills + ' bills', 'print2') + k(money(h.total.amount), 'FY ' + h.fy + ' · ' + h.total.bills + ' bills', 'mis') +
        k(h.patients, 'patients (FY)', 'patients2') + k(h.doctors, 'referring doctors (FY)', 'mis') + k(h.pending, 'investigations pending', 'work', h.pending ? 'over' : '') + '</div>' +
        (td.list.length ? '<div class="card"><h2>To do · ' + esc(td.me) + '</h2><div class="kpis">' + td.list.map(function (x) { return k(x.n, x.label, x.go, x.n && x.k === 'critical' ? 'over' : ''); }).join('') + '</div></div>' : '') +
        '<div class="card"><h2>Billing ' + esc(h.chartKind === 'days' ? '· ' + mLabel : '· FY ' + h.fy) + '</h2><div class="xchart" role="img" aria-label="Lab billing chart">' + h.chart.map(function (c) { return '<div title="' + esc(c.label + ': ' + money(c.amount) + ' · ' + c.bills + ' bills') + '"><i style="height:' + Math.round((c.amount / max) * 100) + '%"></i><span>' + esc(c.label) + '</span></div>'; }).join('') + '</div></div>' +
        '<div class="split"><div class="card"><h2>Last 10 bills</h2>' + table(['Lab no.', 'Patient', 'Tests', 'Amount', 'How'], h.last.map(function (b) { return '<tr data-go="ord/' + esc(b.id) + '" style="cursor:pointer"><td class="mono">' + esc(b.labNo) + '</td><td>' + esc(b.patient) + '<br><span class="small muted">' + esc(when(b.at)) + '</span></td><td>' + b.tests + '</td><td>' + money(b.amount) + '</td><td>' + esc(b.mode) + '</td></tr>'; })) + '</div>' +
        '<div class="card"><h2>Doctors by revenue · FY ' + esc(h.fy) + '</h2>' + table(['Doctor', 'Orders', 'Amount'], h.byDoctor.map(function (x) { return '<tr><td>' + esc(x.name) + ' <span class="small muted">' + esc(x.kind) + '</span></td><td>' + x.orders + '</td><td>' + money(x.amount) + '</td></tr>'; })) + '</div></div>' +
        '<h2 style="margin-top:6px">Today’s work</h2><div class="kpis">' + k(d.orders, 'orders today') + k(d.toCollect, 'to collect', 'samples') + k(d.collected, 'collected, not received', 'samples') + k(d.pending, 'tests pending', 'work') +
        k(d.overdue, 'over TAT', 'work', d.overdue ? 'over' : '') + k(d.unverified, 'waiting to verify', 'verify') + k(d.criticalOpen, 'critical not informed', 'work', d.criticalOpen ? 'over' : '') + k(d.unsent, 'verified, not sent', 'dispatch') + '</div>' +
        (d.alerts && d.alerts.length ? '<div class="card"><h2>Alerts</h2>' + d.alerts.map(function (a) { return '<div class="alert ' + (a.kind || 'warn') + '">' + esc(a.text) + '</div>'; }).join('') + '</div>' : ''));
    }).catch(fail($('#app')));
  };
  IN['ch:x-cal'] = function (t) { X.cal = t.value; V.home(); };
  IN['ch:x-fy'] = function (t) { X.fy = t.value; V.home(); };

  // ------------------------------------------------------------------ to do
  V.todo = function () {
    L.loading();
    Promise.all([api('GET', '/api/l/x/todo'), api('GET', '/api/l/x/special')]).then(function (r) {
      var td = r[0], sp = r[1];
      L.app('<h1>To do · ' + esc(td.me) + '</h1><div class="kpis">' + td.list.map(function (x) { return '<a class="kpi' + (x.n && x.k === 'critical' ? ' over' : '') + '" href="#' + x.go + '" style="text-decoration:none;color:inherit"><b>' + x.n + '</b><span>' + esc(x.label) + ' →</span></a>'; }).join('') + '</div>' +
        '<div class="card"><h2>Special reports (culture / narrative) not verified</h2>' + table(['Lab no.', 'Date', 'Patient', 'Test', 'Status'], sp.rows.map(function (x) { return '<tr data-go="ord/' + esc(x.orderId) + '" style="cursor:pointer"><td class="mono">' + esc(x.labNo) + '</td><td>' + esc(bs(x.date)) + '</td><td>' + esc(x.patient) + '</td><td>' + esc(x.code) + ' <span class="small muted">' + esc(x.layout) + (x.growth ? ' · ' + esc(x.growth) : '') + '</span></td><td>' + chip(x.status) + '</td></tr>'; })) + '</div>');
    }).catch(fail($('#app')));
  };

  // ------------------------------------------------------------------ test-wise entry
  V.tests2 = function () {
    L.loading();
    api('GET', '/api/l/x/testwise?test=' + encodeURIComponent(X.tw)).then(function (j) {
      var t = j.test, head = '<h1>Test-wise entry</h1>' + sub([['tests2', 'Test-wise'], ['todo', 'To do']], 'tests2') + '<div class="card"><label class="f">Test<select class="inp" data-c="x-tw">' + opt('', 'Choose a test…', X.tw) + j.tests.map(function (x) { return opt(x.id, x.code + ' · ' + x.name + ' (' + x.dept + ')', X.tw); }).join('') + '</select></label></div>';
      if (!t) return L.app(head + '<p class="muted">Choose a test to enter its results down the column for every waiting patient.</p>');
      var rows = j.rows.map(function (r) {
        return '<tr data-tw="' + esc(r.orderId) + '|' + esc(r.itemId) + '"><td class="mono">' + esc(r.labNo) + (r.priority !== 'routine' ? ' ' + chip(r.priority) : '') + '</td><td>' + esc(r.patient) + ' <span class="small muted">' + esc(r.ageSex) + '</span></td>' + t.params.map(function (p) {
          var v = r.values[p.code] == null ? '' : r.values[p.code];
          return '<td>' + (p.type === 'choice' && p.choices && p.choices.length ? '<select class="inp" data-p="' + esc(p.code) + '">' + opt('', '—', v) + p.choices.map(function (c) { return opt(c, c, v); }).join('') + '</select>' : '<input class="inp" data-p="' + esc(p.code) + '" data-c="twv" value="' + esc(v) + '" inputmode="' + (p.type === 'num' ? 'decimal' : 'text') + '" maxlength="40" style="min-width:70px">') + (r.flags[p.code] ? ' <b class="over">' + esc(r.flags[p.code]) + '</b>' : '') + '</td>';
        }).join('') + '<td>' + chip(r.status) + '</td><td class="twmsg small"></td></tr>';
      });
      L.app(head + '<div class="card"><h2>' + esc(t.code + ' · ' + t.name) + ' — ' + j.rows.length + ' waiting</h2>' + table(['Lab no.', 'Patient'].concat(t.params.map(function (p) { return p.name + (p.unit ? ' (' + p.unit + ')' : ''); }), ['Status', '']), rows) +
        (j.rows.length ? '<div class="row" style="margin-top:10px"><button class="btn" type="button" data-a="tw-save" data-complete="1">Save all and complete filled rows</button><button class="btn ghost" type="button" data-a="tw-save">Save all (not complete)</button></div><p class="small muted">Enter moves down the column. Rows left empty are not touched. Formulas and flags are worked out by the server as usual; verification is done in Verify.</p>' : '') + '</div>');
      var first = $('[data-c=twv]'); if (first) first.focus();
    }).catch(fail($('#app')));
  };
  IN['ch:x-tw'] = function (t) { X.tw = t.value; V.tests2(); };
  A['tw-save'] = function (el) {
    var complete = !!el.getAttribute('data-complete'), rows = $$('tr[data-tw]'), jobs = [];
    el.disabled = true;
    rows.forEach(function (tr) {
      var vals = {}, any = false;
      $$('[data-p]', tr).forEach(function (i) { if (i.value !== '') { vals[i.getAttribute('data-p')] = i.value; any = true; } });
      if (!any) return;
      var id = tr.getAttribute('data-tw').split('|'), msg = $('.twmsg', tr);
      jobs.push(api('POST', '/api/l/orders/' + encodeURIComponent(id[0]) + '/items/' + encodeURIComponent(id[1]) + '/results', { values: vals, complete: complete }).then(function (r) { msg.innerHTML = '<span class="chip ok">saved</span>' + (r.needsCriticalNote ? ' <b class="over">critical — record who was told</b>' : ''); return true; }, function (er) { msg.innerHTML = '<span class="over">' + esc(er.message) + '</span>'; return false; }));
    });
    Promise.all(jobs).then(function (r) { el.disabled = false; var ok = r.filter(Boolean).length; if (ok === r.length && ok) setTimeout(V.tests2, 900); });
  };
  // Enter moves down the column in test-wise entry
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target.getAttribute || e.target.getAttribute('data-c') !== 'twv') return;
    e.preventDefault();
    var td = e.target.closest('td'), tr = td.parentNode, col = Array.prototype.indexOf.call(tr.children, td), next = tr.nextElementSibling;
    var n = next && next.children[col] && $('input,select', next.children[col]);
    if (n) n.focus(); else { var b = $('[data-a=tw-save][data-complete]'); if (b) b.focus(); }
  });

  // ------------------------------------------------------------------ print list
  var COLORS = { pending: ['Pending', '#fdecec', '#b42318'], partial: ['Partly ready', '#fff4d6', '#8a5a00'], ready: ['Ready to print', '#e7f6ec', '#17603a'], printed: ['Printed / sent', '#eef1f6', '#44526a'] };
  V.print2 = function () {
    var p = X.print; if (!p.from) { p.from = today(); p.to = today(); }
    L.loading();
    api('GET', '/api/l/x/print?from=' + p.from + '&to=' + p.to + '&status=' + p.status + '&client=' + encodeURIComponent(p.client)).then(function (j) {
      X.printRows = j.rows;
      L.app('<h1>Print reports</h1>' + sub([['print2', 'Print list'], ['pricelist', 'Price list'], ['patients2', 'Patients']], 'print2') + '<div class="card row">' + (L.H && L.H.designSelect ? L.H.designSelect() : '') + 'From ' + dateBox('x-pf', p.from) + ' to ' + dateBox('x-pt', p.to) +
        '<select class="inp" data-c="x-ps" style="width:auto">' + opt('', 'Every status', p.status) + Object.keys(COLORS).map(function (k) { return opt(k, COLORS[k][0], p.status); }).join('') + '</select>' +
        '<select class="inp" data-c="x-pc" style="width:auto">' + opt('', 'Every client', p.client) + opt('none', 'Hospital patients', p.client) + j.clients.map(function (c) { return opt(c.id, c.name, p.client); }).join('') + '</select>' +
        '<button class="btn sm ghost" type="button" data-a="x-pwl" title="A sheet of these bills and tests to write results on (MediMaster’s Print WL)"' + (j.rows.length ? '' : ' disabled') + '>Print worklist</button></div>' +
        '<p class="row small">' + Object.keys(COLORS).map(function (k) { return '<span class="chip" style="background:' + COLORS[k][1] + ';color:' + COLORS[k][2] + '">' + esc(COLORS[k][0]) + '</span>'; }).join(' ') + '</p>' +
        table(['Lab no.', 'Date', 'Patient', 'Client', 'Tests', 'Status', ''], j.rows.map(function (r) { var c = COLORS[r.status] || ['', '#fff', '#000']; return '<tr style="background:' + c[1] + '"><td class="mono">' + esc(r.labNo) + '</td><td>' + esc(bs(r.date)) + '</td><td>' + esc(r.patient) + ' <span class="small muted">' + esc(r.hn) + '</span></td><td>' + esc(r.client) + '</td><td class="small">' + esc(r.tests) + '</td><td style="color:' + c[2] + ';font-weight:700">' + esc(c[0]) + '</td><td class="row">' + (r.status !== 'pending' ? '<a class="btn sm ghost" href="/api/l/orders/' + encodeURIComponent(r.id) + '/pdf" data-design-link="/api/l/orders/' + encodeURIComponent(r.id) + '/pdf" target="_blank" rel="noopener">PDF</a>' : '') + '<button type="button" class="btn sm ghost" data-go="ord/' + esc(r.id) + '">Open</button></td></tr>'; })));
    }).catch(fail($('#app')));
  };
  // Print WL: the listed bills as a worklist sheet (lab no., patient, tests, an empty column for the results)
  A['x-pwl'] = function () {
    var p = X.print, rows = (X.printRows || []).filter(function (r) { return r.status !== 'printed'; });
    L.printHtml('<div class="a4est"><h2 style="margin:0 0 2mm">Lab worklist · ' + esc(bs(p.from)) + (p.to !== p.from ? ' – ' + esc(bs(p.to)) : '') + ' BS</h2><p style="margin:0 0 3mm">' + rows.length + ' bills' + (p.status ? ' · ' + esc((COLORS[p.status] || [p.status])[0]) : '') + '</p>' +
      '<table><tr><th>S.N.</th><th>Lab no.</th><th>Patient</th><th>Tests</th><th style="width:45%">Results</th></tr>' + rows.map(function (r, n) { return '<tr><td>' + (n + 1) + '</td><td>' + esc(r.labNo) + '</td><td>' + esc(r.patient) + '<br><small>' + esc(r.hn) + (r.client ? ' · ' + esc(r.client) : '') + '</small></td><td>' + esc(r.tests) + '</td><td></td></tr>'; }).join('') + '</table></div>');
  };
  IN['ch:x-pf'] = function (t) { X.print.from = t.value; V.print2(); };
  IN['ch:x-pt'] = function (t) { X.print.to = t.value; V.print2(); };
  IN['ch:x-ps'] = function (t) { X.print.status = t.value; V.print2(); };
  IN['ch:x-pc'] = function (t) { X.print.client = t.value; V.print2(); };

  // ------------------------------------------------------------------ price list
  V.pricelist = function () {
    L.loading();
    api('GET', '/api/l/x/pricelist').then(function (j) {
      S.priceList = j;
      L.app('<h1>Test price list</h1>' + sub([['print2', 'Print list'], ['pricelist', 'Price list'], ['patients2', 'Patients']], 'pricelist') + '<div class="row" style="margin-bottom:10px"><button class="btn" type="button" data-a="x-price-print">Print the price list</button></div>' + priceHtml(j, false));
    }).catch(fail($('#app')));
  };
  function priceHtml(j, print) {
    var depts = {};
    j.tests.forEach(function (t) { (depts[t.dept] = depts[t.dept] || []).push(t); });
    var h = j.hospital || {};
    return (print ? '<div class="pl"><h1 style="margin:0;color:#1f5fae">' + esc(h.name || 'NIKO Hospital') + '</h1><div class="small">' + esc([h.address, h.phone].filter(Boolean).join(' · ')) + '</div><h2 style="margin:6px 0">Laboratory test price list · ' + esc(bs(j.today)) + '</h2>' : '<div class="card">') +
      (j.panels.length ? '<h3>Profiles and packages</h3>' + table(['Code', 'Name', 'Tests', 'Price'], j.panels.map(function (p) { return '<tr><td class="mono">' + esc(p.code) + '</td><td>' + esc(p.name) + '</td><td>' + p.tests + '</td><td style="text-align:right">' + (p.price == null ? '—' : money(p.price)) + '</td></tr>'; })) : '') +
      Object.keys(depts).sort().map(function (d) { return '<h3>' + esc(d) + '</h3>' + table(['Code', 'Test', 'Specimen', 'Price'], depts[d].map(function (t) { return '<tr><td class="mono">' + esc(t.code) + '</td><td>' + esc(t.name) + '</td><td>' + esc(t.specimen) + '</td><td style="text-align:right">' + (t.price == null ? '—' : money(t.price)) + '</td></tr>'; })); }).join('') +
      (print ? '<p class="small">Prices in Nepali rupees. Subject to change; ask at the lab counter.</p></div>' : '</div>');
  }
  A['x-price-print'] = function () { L.printHtml(priceHtml(S.priceList, true)); };

  // ------------------------------------------------------------------ patients
  V.patients2 = function () {
    var f = X.pt; L.loading();
    api('GET', '/api/l/x/patients?type=' + f.type + '&age=' + encodeURIComponent(f.age) + '&sex=' + f.sex + '&due=' + f.due + '&q=' + encodeURIComponent(f.q)).then(function (j) {
      L.app('<h1>Lab patients</h1>' + sub([['print2', 'Print list'], ['pricelist', 'Price list'], ['patients2', 'Patients']], 'patients2') + '<div class="card row"><input class="inp" data-c="x-ptq" value="' + esc(f.q) + '" placeholder="Name, NH no., phone" style="max-width:220px">' +
        '<select class="inp" data-c="x-ptt" style="width:auto">' + [['', 'Every type'], ['general', 'General'], ['client', 'Client centre'], ['inpatient', 'In-patient'], ['staff', 'Staff']].map(function (x) { return opt(x[0], x[1], f.type); }).join('') + '</select>' +
        '<select class="inp" data-c="x-pta" style="width:auto">' + [['', 'Every age'], ['0-14', '0–14 years'], ['15-59', '15–59 years'], ['60+', '60 and over']].map(function (x) { return opt(x[0], x[1], f.age); }).join('') + '</select>' +
        '<select class="inp" data-c="x-pts" style="width:auto">' + [['', 'Every sex'], ['M', 'Male'], ['F', 'Female'], ['O', 'Other']].map(function (x) { return opt(x[0], x[1], f.sex); }).join('') + '</select>' +
        '<label class="row small"><input type="checkbox" data-c="x-ptd"' + (f.due ? ' checked' : '') + '> With dues only</label></div>' +
        '<p class="small">' + j.total + ' patients · dues ' + money(j.totalDue) + (j.total > j.rows.length ? ' · first ' + j.rows.length + ' shown' : '') + '</p>' +
        table(['NH no.', 'Name', 'Age / sex', 'Type', 'Orders', 'Last', 'Due (billing)'], j.rows.map(function (r) { return '<tr><td class="mono">' + esc(r.hn) + '</td><td>' + esc(r.name) + '<br><span class="small muted">' + esc(r.phone) + '</span></td><td>' + esc((r.age || '') + (r.ageUnit || '') + ' / ' + (r.sex || '').charAt(0)) + '</td><td>' + esc(r.type) + '</td><td>' + r.orders + '</td><td>' + esc(bs(r.last)) + '</td><td class="' + (r.due > 0 ? 'over' : '') + '">' + (r.due ? money(r.due) : '—') + '</td></tr>'; })));
    }).catch(fail($('#app')));
  };
  IN['ch:x-ptt'] = function (t) { X.pt.type = t.value; V.patients2(); };
  IN['ch:x-pta'] = function (t) { X.pt.age = t.value; V.patients2(); };
  IN['ch:x-pts'] = function (t) { X.pt.sex = t.value; V.patients2(); };
  IN['ch:x-ptd'] = function (t) { X.pt.due = t.checked ? '1' : ''; V.patients2(); };
  var qT = null;
  IN['x-ptq'] = function (t) { clearTimeout(qT); qT = setTimeout(function () { X.pt.q = t.value; V.patients2(); }, 400); };

  // ------------------------------------------------------------------ end of day
  V.eod = function () {
    var e = X.eod; if (!e.date) e.date = today();
    L.loading();
    api('GET', '/api/l/x/eod?date=' + e.date + '&scope=' + e.scope).then(function (j) {
      S.eod = j;
      L.app('<h1>Day-end report</h1><div class="card row">' + dateBox('x-ed', e.date) + (admin() ? '<span class="seg"><label class="' + (e.scope === 'mine' ? 'on' : '') + '"><input type="radio" name="sc" data-c="x-es" value="mine"' + (e.scope === 'mine' ? ' checked' : '') + '>Mine</label><label class="' + (e.scope === 'all' ? 'on' : '') + '"><input type="radio" name="sc" data-c="x-es" value="all"' + (e.scope === 'all' ? ' checked' : '') + '>Whole hospital</label></span>' : '') +
        '<button class="btn" type="button" data-a="x-eod-print">Print</button></div>' + eodHtml(j));
    }).catch(fail($('#app')));
  };
  function eodHtml(j) {
    var modes = Object.keys(j.collections.byMode);
    return '<div class="card eod"><h2>' + esc(j.who) + ' · ' + esc(bs(j.date)) + '</h2>' +
      table(['Bills made', 'Billed', 'Discounts', 'Collected', 'Refunds', 'Net cash in', 'Due from these bills'].concat(j.dues.outstanding != null ? ['All dues now'] : []), ['<tr><td>' + j.bills.count + '</td><td>' + money(j.bills.amount) + '</td><td>' + money(j.bills.discount) + '</td><td>' + money(j.collections.total) + '</td><td>' + money(j.refunds.amount) + ' (' + j.refunds.count + ')</td><td><b>' + money(j.net) + '</b></td><td>' + money(j.dues.fromToday) + '</td>' + (j.dues.outstanding != null ? '<td>' + money(j.dues.outstanding) + '</td>' : '') + '</tr>']) +
      '<h3>Collections by mode</h3>' + table(['Mode', 'Amount'], modes.map(function (m) { return '<tr><td>' + esc(m) + '</td><td>' + money(j.collections.byMode[m]) + '</td></tr>'; })) +
      '<h3>Bills by kind</h3>' + table(['Kind', 'Bills', 'Amount'], j.bills.byKind.map(function (k) { return '<tr><td>' + esc(k.kind) + '</td><td>' + k.bills + '</td><td>' + money(k.amount) + '</td></tr>'; })) +
      (j.cancelled.count ? '<p class="small">Cancelled bills refunded: ' + j.cancelled.count + ' · ' + money(j.cancelled.amount) + '</p>' : '') +
      '<h3>Lab</h3>' + table(['Orders', 'Tests', 'Lab billed', 'Samples collected', 'Tests completed', 'Tests verified'], ['<tr><td>' + j.lab.orders + '</td><td>' + j.lab.tests + '</td><td>' + money(j.lab.labBilled) + '</td><td>' + j.lab.collected + '</td><td>' + j.lab.completed + '</td><td>' + j.lab.verified + '</td></tr>']) +
      '<p class="small muted">From the hospital bills (Billing) and the lab orders. Advance deposits used on a bill are not counted again as cash.</p><div class="row" style="justify-content:space-between;margin-top:20px"><span>Prepared by: ____________________</span><span>Checked by: ____________________</span></div></div>';
  }
  IN['ch:x-ed'] = function (t) { X.eod.date = t.value; V.eod(); };
  IN['ch:x-es'] = function (t) { X.eod.scope = t.value; V.eod(); };
  A['x-eod-print'] = function () { L.printHtml('<h1 style="margin:0;color:#1f5fae">NIKO Hospital — day-end report</h1>' + eodHtml(S.eod)); };

  // ------------------------------------------------------------------ settings: messages + report layout
  V.settings2 = function () {
    L.loading();
    api('GET', '/api/l/settings2').then(function (j) {
      X.lay = Object.assign({}, j.layout, j.report);
      var o = j.options, y = X.lay;
      var chk = function (n, label, v) { return '<label class="row small"><input type="checkbox" name="' + n + '"' + (v ? ' checked' : '') + ' data-c="x-lay"> ' + esc(label) + '</label>'; };
      L.app('<h1>Lab settings</h1><div class="split"><div>' +
        '<div class="card"><h2>Messages — what the server has</h2><p class="small muted">Keys and passwords are set in the server’s environment (Railway variables), never here.</p>' + table(['Channel', 'Set up', 'Environment names'], j.env.map(function (e) { return '<tr><td>' + esc(e.name) + '</td><td>' + (e.set ? '<span class="chip ok">yes</span>' : '<span class="chip">no</span>') + (e.value ? ' <span class="small">' + esc(e.value) + '</span>' : '') + '</td><td class="small mono">' + esc(e.keys) + '</td></tr>'; })) + '</div>' +
        '<form class="card grid" data-form="x-msg"><h2>Message options</h2>' + '<label class="row small"><input type="checkbox" name="autoNotify"' + (o.autoNotify ? ' checked' : '') + '> Notify by WhatsApp automatically when the whole bill is approved</label>' + (j.channels && j.channels.whatsapp ? '<p class="small muted" style="margin:0">WhatsApp keys are set: approved reports go out on WhatsApp by themselves' + (o.autoNotify ? '' : ' once this is ticked') + '.</p>' : '<div class="alert warn small" style="margin:0">WhatsApp keys are missing on the server (WHATSAPP_TOKEN, WHATSAPP_PHONE_ID), so nothing is sent automatically. The desk keeps the one-tap WhatsApp link (More → Send to WhatsApp).</div>') + '<label class="row small"><input type="checkbox" name="sendToDoctor"' + (o.sendToDoctor ? ' checked' : '') + '> Tell the referring hospital doctor</label>' +
        '<label class="f">Download links last (days)<input class="inp" name="linkDays" inputmode="numeric" maxlength="2" value="' + esc(o.linkDays) + '"></label><label class="f">Sender name shown in messages<input class="inp" name="senderName" maxlength="120" value="' + esc(o.senderName) + '"></label><label class="f">Reply note (e.g. lab phone)<input class="inp" name="replyNote" maxlength="120" value="' + esc(o.replyNote) + '"></label><label class="f">WhatsApp intro line<input class="inp" name="whatsappIntro" maxlength="300" value="' + esc(o.whatsappIntro) + '"></label>' +
        '<div><button class="btn" type="submit">Save</button></div><div class="msg"></div></form>' +
        '<form class="card grid" data-form="x-test"><h2>Send a test message</h2><div class="row"><select class="inp" name="channel" style="width:auto">' + opt('email', 'Email') + opt('whatsapp', 'WhatsApp') + opt('sms', 'SMS') + '</select><input class="inp" name="to" maxlength="120" placeholder="Email or mobile" required style="max-width:240px"><button class="btn ghost" type="submit">Send test</button></div><div class="msg"></div></form></div>' +
        '<div><form class="card grid" data-form="x-layout"><h2>Report layout</h2>' + chk('letterhead', 'Print the hospital header (off = plain paper for pre-printed stationery)', y.letterhead) + chk('showFooter', 'Footer (page numbers and the footer note)', y.showFooter) + chk('showEnd', '“End of report” line', y.showEnd) + chk('showQr', 'QR code to check the report', y.showQr) +
        '<div class="row"><label class="f">Top margin (mm, plain paper, up to 100)<input class="inp" name="marginTop" data-c="x-lay" inputmode="numeric" maxlength="3" value="' + esc(y.marginTop) + '"></label><label class="f">Bottom margin (mm, up to 100)<input class="inp" name="marginBottom" data-c="x-lay" inputmode="numeric" maxlength="3" value="' + esc(y.marginBottom) + '"></label></div>' +
        '<label class="f">Font size<select class="inp" name="fontScale" data-c="x-lay">' + [['0.9', 'Smaller'], ['1', 'Normal'], ['1.1', 'Larger']].map(function (x) { return opt(x[0], x[1], String(y.fontScale)); }).join('') + '</select></label>' +
        '<div class="row">' + chk('showUnit', 'Unit column', y.showUnit) + chk('showRange', 'Reference range column', y.showRange) + chk('showMethod', 'Method column', y.showMethod) + '</div>' +
        '<label class="f">Signatures<select class="inp" name="sigAlign" data-c="x-lay">' + [['spread', 'Spread across'], ['left', 'Left'], ['center', 'Centre'], ['right', 'Right']].map(function (x) { return opt(x[0], x[1], y.sigAlign); }).join('') + '</select></label>' +
        '<label class="f">Footer note<input class="inp" name="footerNote" data-c="x-lay" maxlength="300" value="' + esc(y.footerNote) + '"></label>' +
        '<div class="row"><button class="btn" type="submit">Save layout</button><button class="btn ghost" type="button" data-a="x-preview">Refresh preview</button></div><div class="msg"></div></form>' +
        '<div class="card"><h2>Preview (made-up patient)</h2><iframe id="xPrev" title="Report preview" style="width:100%;height:620px;border:1px solid #dbe3ee;border-radius:8px;background:#fff"></iframe></div></div></div>');
      preview();
    }).catch(fail($('#app')));
  };
  function layoutOf(f) {
    var o = {};
    $$('[name]', f).forEach(function (el) { o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    return o;
  }
  var pvT = null;
  function preview() { clearTimeout(pvT); pvT = setTimeout(function () { var f = $('[data-form=x-layout]'), fr = $('#xPrev'); if (f && fr) fr.src = '/api/l/settings2/preview.pdf?l=' + encodeURIComponent(JSON.stringify(layoutOf(f))) + '#toolbar=0&view=FitH'; }, 350); }
  IN['ch:x-lay'] = preview; IN['x-lay'] = preview;
  A['x-preview'] = preview;
  F['x-msg'] = function (f) { var m = $('.msg', f), o = layoutOf(f); api('POST', '/api/l/settings2', o).then(function () { flash(m, 'Saved', 'ok'); }).catch(function (e) { flash(m, e.message); }); };
  F['x-test'] = function (f) { var m = $('.msg', f); flash(m, 'Sending…', 'ok'); api('POST', '/api/l/settings2/test', { channel: f.channel.value, to: f.to.value }).then(function (r) { flash(m, r.result, r.ok ? 'ok' : 'warn'); }).catch(function (e) { flash(m, e.message); }); };
  F['x-layout'] = function (f) { var m = $('.msg', f); api('POST', '/api/l/settings2/layout', layoutOf(f)).then(function () { flash(m, 'Saved — every new report uses this layout', 'ok'); preview(); }).catch(function (e) { flash(m, e.message); }); };
}());
