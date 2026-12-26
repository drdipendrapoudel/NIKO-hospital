/* NIKO Hospital — lab portal, part 10: the lab portal laid out like MediMaster, so lab staff find everything where they
   are used to it, in plainer words.
     menu          the left menu in MediMaster's groups and names (Pathology Lab, Outsource, Home Collection, Analysis,
                   Setup …). Every entry opens the NIKO screen that does that job; ids and routes are unchanged, so the
                   feature switches (lib/features.js, "#nav [data-go=…]") still hide entries, and a group whose every
                   entry is hidden is hidden too. Screens not named here are kept under "More".
     Lab Dashboard as plain as MediMaster's: bills today / this month / in all, patients, doctors, pending; bills per day
                   this month with NIKO's net and received; last 10 bills; doctors by bills (/api/l/x/dash).
     Investigation MediMaster's main list (/api/l/inv): tabs All / Pending / Partial / Completed / Dispatched, approval,
                   client / agent, referred by, today or dates, search; per row view, pen (Quick Report), print (with the
                   print design) and More (report PDF, sample label, WhatsApp / email / SMS, cancel); bulk print and send.
     Special Report narrative and culture reports (histopathology, cytology, culture), waiting and recently approved.
   Bills still made in MediMaster (copied by the lab PC sync, lib/lis-mm.js) are listed and counted with ours, with a small
   "MediMaster" chip: View opens the copied report (#mm/<id>, lab5.js), Print its PDF on the print design. A bill still
   pending there offers "Enter results in NIKO" (#mmniko/<id>, lis-printpath.js): our order for the same patient and tests,
   typed and printed in Quick Report. The list says up to when MediMaster's bills were copied.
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
    // grouped by what the lab is doing: the day's overview, taking orders, samples, typing results, approving and
    // sending, partners, figures, setup. Every MediMaster screen keeps its MediMaster name so staff still find it.
    ['Today', [
      ['dash', 'Lab Dashboard', '', 'Today’s figures and charts'],
      ['home', function () { return on('labTools') ? 'Billing summary' : 'Lab Dashboard'; }, '', ''],
      ['todo', 'My to-do', '', 'My tasks, today’s work and alerts'],
      ['register', 'Day Register', '', 'The log book of the day'],
      ['eod', 'Day end (EOD)', '', 'Close the day']]],
    ['Orders & bills', [
      ['order', 'New order', '', 'Bill new tests'],
      ['inv', 'Investigation (all bills)', '', 'All bills and their reports'],
      ['inbound', 'Inbound orders', '', 'OPD, ward, website, centres'],
      ['pickups', 'Home collection', '', 'Pickups and riders'],
      ['rider', 'My Pickups', '', 'The rider’s own desk']]],
    ['Samples', [
      ['samples', 'Sample Collection', '', 'Collect and receive tubes'],
      ['work', 'Worklist', '', 'Tests waiting at each bench']]],
    ['Enter results', [
      ['quick', 'Quick Report', '', 'Type a whole bill (Ctrl+.)'],
      ['qnew', 'New report (no bill)', '', 'Type patient and tests, no billing (Alt+R)'],
      ['tests2', 'TestWise Inv', '', 'One test for many patients'],
      ['special', 'Special Report', '', 'Narrative and culture reports']]],
    ['Approve, print & send', [
      ['approvals', 'To Do List (approve)', '', 'Approve, hold, send back'],
      ['verify', 'Verify', '', ''],
      ['print2', 'Print Report', '', 'Print list and worklist'],
      ['dispatch', 'Send reports', '', 'Approved, not yet sent'],
      ['masters/signatories', 'Lab staff & signatures', 'masters', 'Who signs the reports']]],
    ['Partners', [
      ['outsource', 'Outsource: Dispatch / Receive', '', 'Tests sent to partner labs'],
      ['clients', 'Agent / Client & Test Rate', '', 'Centres, rates, statements'],
      ['cdesk', 'My centre', '', '']]],
    ['Figures & lists', [
      ['analysis', 'Analysis', '', 'Test-wise, abnormal, search'],
      ['mis', 'Reports (MIS)', '', ''],
      ['patients2', 'Patient', 'print2', ''],
      ['pricelist', 'Test Price List', 'print2', '']]],
    ['Setup', [
      ['masters/tests', 'Test Setup', 'masters', 'Tests, ranges, formulas'],
      ['masters/lists', 'Test Group & lists', 'masters', ''],
      ['masters/panels', 'Test Package', 'masters', 'Profiles and packages'],
      ['masters/signatories', 'Lab staff & signatures', 'masters', 'Lab staff on reports'],
      ['designs', 'Print Design', '', 'Letterhead or the lab’s pad'],
      ['findings', 'Reference (finding templates)', '', ''],
      ['masters/doctors', 'Referring doctors', 'masters', ''],
      ['masters/settings', 'Report settings', 'masters', ''],
      ['settings2', 'Messages & layout', '', ''],
      ['perms', 'Permissions', '', 'Who may do what'],
      ['analyzers', 'LIS Mapping (analyzers)', '', ''],
      ['qc', 'QC & logs', '', ''],
      ['stock', 'Reagents & equipment', '', '']]],
    ['MediMaster', [
      ['mm', 'Old reports', '', 'Reports carried over'],
      ['mmdata', 'MediMaster data', '', 'Patients, doctors, totals against its dashboard'],
      ['mmsetup', 'Test setup from MediMaster', '', '']]],
    // the same work as above in a shorter or personal view
    ['Other views', [
      ['orders', 'Orders (short list)', '', 'Same bills as Investigation, short']]],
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
      // MediMaster-style: a group heading opens and closes its items; one group is open at a time
      return '<div class="navg" data-navg="' + gi + '"><button type="button" class="navh" aria-expanded="false" aria-controls="navi' + gi + '" data-navt="' + gi + '"><span>' + esc(g[0]) + '</span><i aria-hidden="true">›</i></button><div class="navi" id="navi' + gi + '" hidden>' + g[1].map(function (it) {
        return '<button type="button" data-go="' + esc(it[0]) + '"' + (it[3] ? ' title="' + esc(it[3]) + '"' : '') + '>' + esc(lbl(it[1])) + '</button>';
      }).join('') + '</div></div>';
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
      syncOpen();
    }, 60);
  }
  // open / close groups: the group of the screen on show opens by itself; a heading click opens that group and folds the others
  var NAVKEY = 'nikoLabNavOpen';
  function openGroup(gi, keep) {
    $$('#nav .navg').forEach(function (g) {
      var t = $('.navh', g), it = $('.navi', g), on = g.getAttribute('data-navg') === String(gi);
      if (!t || !it) return;
      if (!on && keep) return;
      t.setAttribute('aria-expanded', on ? 'true' : 'false'); it.hidden = !on; g.classList.toggle('open', on);
    });
    try { localStorage.setItem(NAVKEY, String(gi)); } catch (e) { /* private mode */ }
  }
  function syncOpen() {
    setTimeout(function () {
      var cur = $('#nav .navi [aria-current=page]'), g = cur && cur.closest('.navg');
      $$('#nav .navg').forEach(function (x) { x.classList.toggle('has-cur', x === g); });
      if (g) { var t = $('.navh', g); if (t && t.getAttribute('aria-expanded') !== 'true') openGroup(g.getAttribute('data-navg')); return; }
      if (!$('#nav .navh[aria-expanded=true]')) { var k = null; try { k = localStorage.getItem(NAVKEY); } catch (e) { /* */ } openGroup(k != null ? k : '0'); }
    }, 80);
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('#nav .navh[data-navt]');
    if (!t) return;
    e.preventDefault();
    var gi = t.getAttribute('data-navt');
    if (t.getAttribute('aria-expanded') === 'true') { t.setAttribute('aria-expanded', 'false'); $('#navi' + gi).hidden = true; t.parentNode.classList.remove('open'); }
    else openGroup(gi);
  });
  window.addEventListener('hashchange', syncOpen);
  // the lab portal marks the screen on show (aria-current) after it draws: follow that mark
  (function watch() {
    var nav = document.getElementById('nav');
    if (!nav || !window.MutationObserver) return;
    new MutationObserver(function (m) { if (m.some(function (x) { return x.attributeName === 'aria-current'; })) syncOpen(); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-current'] });
  }());
  // ================================================================ page header (MediMaster-style)
  // Every screen draws its own <h1>. After it draws, that title goes into one header row: "Group / Screen" above the
  // title on the left, the screen's top buttons on the right. Screens keep drawing what they always drew.
  function crumb() {
    var cur = $('#nav .navi [aria-current=page]'); if (!cur) return null;
    var g = cur.closest('.navg'), gh = g && $('.navh span', g);
    return { group: gh ? gh.textContent : '', screen: cur.textContent };
  }
  function onlyActions(el) { // a row of buttons / links / small selects and nothing else
    if (!el || !el.children.length || el.querySelector('table,textarea,h2,.card,input:not([type=checkbox]):not([type=radio])')) return false;
    // sub-screen tabs (every button goes to a screen, one is marked) stay under the title
    if (Array.prototype.every.call(el.children, function (c) { return c.hasAttribute('data-go'); })) return false;
    return Array.prototype.every.call(el.children, function (c) { return c.matches('.btn,a.btn,button,.seg,select,label,.row,span') && !c.matches('h1,h2,p,div.card'); });
  }
  function pageHead() {
    var app = document.getElementById('app'); if (!app || app.querySelector(':scope > .pghd')) return;
    var first = app.firstElementChild; if (!first) return;
    var h1 = null, acts = [];
    if (first.tagName === 'H1') {
      h1 = first;
      var nx = h1.nextElementSibling; // a bare row of top buttons right under the title moves up beside it
      if (nx && nx.matches('div.row:not(.card)') && onlyActions(nx)) acts.push(nx);
    } else if (first.matches('div.row') && first.firstElementChild && first.firstElementChild.tagName === 'H1') {
      h1 = first.firstElementChild;
      acts = Array.prototype.slice.call(first.children, 1);
    }
    if (!h1) return;
    var c = crumb(), hd = document.createElement('div');
    hd.className = 'pghd';
    hd.innerHTML = '<div class="pgt">' + (c ? '<div class="crumb small">' + esc(c.group) + (c.group ? ' <i aria-hidden="true">/</i> ' : '') + '<span>' + esc(c.screen) + '</span></div>' : '') + '</div><div class="pga"></div>';
    var wrap = first.tagName === 'H1' ? null : first;
    app.insertBefore(hd, first);
    h1.removeAttribute('style');
    hd.firstChild.appendChild(h1);
    acts.forEach(function (a) { hd.lastChild.appendChild(a); });
    if (wrap && !wrap.children.length) wrap.parentNode.removeChild(wrap);
    if (!hd.lastChild.children.length) hd.lastChild.hidden = true;
  }
  L.pageHead = pageHead;
  (function watchApp() {
    var app = document.getElementById('app');
    if (!app || !window.MutationObserver) return;
    new MutationObserver(function () { pageHead(); }).observe(app, { childList: true });
  }());
  if (NF && NF.onChange) NF.onChange(function () { if (S.me) { L.drawNav(); } });
  function closeMenu() { document.body.classList.remove('navopen'); var mb = $('#menuBtn'); if (mb) mb.setAttribute('aria-expanded', 'false'); }
  A['l10-menu'] = function (el) { var open = !document.body.classList.contains('navopen'); document.body.classList.toggle('navopen', open); el.setAttribute('aria-expanded', open ? 'true' : 'false'); };
  document.addEventListener('click', function (e) {
    if (!document.body.classList.contains('navopen')) return;
    if (e.target.closest && (e.target.closest('#nav [data-go]') || (!e.target.closest('#nav') && !e.target.closest('#menuBtn')))) closeMenu();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.body.classList.contains('navopen')) closeMenu(); });

  // ================================================================ Lab Dashboard
  // As plain as MediMaster's: six big counts, bills per day this month, the last 10 bills, doctors by bills (/api/l/x/dash).
  var DS = { d: null };
  function table(head, rows, cls) { return '<div class="tw"><table class="t' + (cls ? ' ' + cls : '') + '"><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>' + (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" class="muted">Nothing to show.</td></tr>') + '</table></div>'; }
  function tabsHtml(list, cur, attr) { return '<div class="tabs2" role="tablist">' + list.map(function (t) { return '<button type="button" role="tab" ' + attr + '="' + esc(t[0]) + '"' + (t[0] === cur ? ' aria-current="page" aria-selected="true"' : ' aria-selected="false"') + '>' + esc(t[1]) + (t[2] != null ? ' <span class="l9-n">' + esc(t[2]) + '</span>' : '') + '</button>'; }).join('') + '</div>'; }
  function simpleBars(data, label) { // when the Analysis part (lab9.js) is not loaded
    var max = Math.max.apply(null, data.map(function (x) { return x.v; }).concat([1]));
    return '<div class="xchart" role="img" aria-label="' + esc(label) + '">' + data.map(function (x) { return '<div title="' + esc(x.title || x.label + ': ' + x.v) + '"><i style="height:' + Math.round((x.v / max) * 100) + '%"></i><span>' + esc(x.label) + '</span></div>'; }).join('') + '</div>';
  }
  function vbars(d, l) { return L.charts ? L.charts.vbars(d, l) : simpleBars(d, l); }
  // bills made in MediMaster: the chip on their rows, and up to when they were copied
  function mmChip() { return '<span class="chip l10-mm" title="Made in MediMaster, copied here by the lab PC sync (read only)">MediMaster</span>'; }
  function mmLine(at, n) {
    if (at === null || at === undefined) return '';
    return '<p class="small muted l10-mmline">' + (at ? 'MediMaster bills copied up to ' + esc(L.when(at)) : 'No bills copied from MediMaster yet') + (n ? ' · ' + esc(n) + ' of these bills are from MediMaster' : '') + '.</p>';
  }
  var ICON = { // simple line icons (inline SVG, no library)
    today: '<path d="M4 6h16v14H4z"/><path d="M4 10h16M9 3v5M15 3v5"/><circle cx="12" cy="15" r="2"/>',
    month: '<path d="M4 6h16v14H4z"/><path d="M4 10h16M9 3v5M15 3v5M8 14h2M14 14h2M8 17h2"/>',
    total: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    patients: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2c2.8.3 5 2.6 5 5.8"/>',
    doctors: '<circle cx="12" cy="7" r="3.5"/><path d="M5 21c0-3.9 3.1-7 7-7s7 3.1 7 7"/><path d="M12 15v3M10.5 16.5h3"/>',
    pending: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  };
  function icon(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true" class="l10-ic2">' + ICON[k] + '</svg>'; }
  function num(n) { return n == null ? '—' : Number(n).toLocaleString('en-IN'); }
  V.dash = function () {
    if (!DS.d) L.loading();
    api('GET', '/api/l/x/dash').then(function (d) { DS.d = d; drawDash(); }).catch(L.fail($('#app')));
  };
  function drawDash() {
    var d = DS.d, c = d.counts, quick = navShown('quick');
    // a tile: big number, small grey label; those with a tab open the Investigation list on those dates
    var tile = function (key, n, l, tab, range) {
      var body = '<span class="l10-tic">' + icon(key) + '</span><span class="l10-tx"><b>' + esc(num(n)) + '</b><span>' + esc(l) + '</span></span>';
      return tab ? '<a class="l10-tile" href="#inv" data-l10-kpi="' + esc(tab) + '" data-r="' + esc(range) + '">' + body + '</a>' : '<div class="l10-tile">' + body + '</div>';
    };
    var bars = d.perDay.map(function (x) { return { label: String(x.day), v: x.bills, title: x.bs + ' BS: ' + (x.future ? 'still to come' : x.bills + ' bill' + (x.bills === 1 ? '' : 's')) }; });
    var m = d.money, money = function (v) { return v == null ? '—' : L.money(v); };
    var open = function (x) { return x.src === 'mm' ? 'mm/' + x.id : (quick ? 'quick/' : 'ord/') + x.id; };
    var list = function (rows) { return rows.length ? '<ol class="l10-list">' + rows.join('') + '</ol>' : '<p class="muted">Nothing yet.</p>'; };
    L.app('<h1 class="l10-dh">Lab Dashboard <span class="small muted">' + esc(L.bs(d.today)) + ' BS</span></h1>' +
      '<div class="l10-dash"><div class="l10-main">' +
      '<div class="card l10-tiles">' +
      tile('today', c.today, 'Today', 'all', 'today') + tile('month', c.month, 'This month', 'all', 'month') + tile('total', c.total, 'Total bills', 'all', 'all') +
      tile('patients', c.patients, 'Patients') + tile('doctors', c.doctors, 'Doctors') + tile('pending', c.pending, 'Pending', 'pending', 'all') + '</div>' +
      '<div class="card"><h2>Bills this month <span class="small muted">' + esc(d.monthName ? d.monthName + ' ' + d.bsMonth.slice(0, 4) : d.bsMonth) + '</span></h2>' +
      '<div class="l10-billrow"><div class="l10-chart">' + vbars(bars, 'Bills per day this month') + '</div>' +
      '<div class="l10-money"><div><b>' + esc(money(m.net)) + '</b><span>Net billing</span></div><div><b>' + esc(money(m.received)) + '</b><span>Received</span></div><p class="small muted">NIKO bills only</p></div></div></div>' +
      '</div><div class="l10-side2">' +
      '<div class="card"><h2>Last 10 bills</h2>' + list(d.last10.map(function (x) {
        return '<li><a href="#' + esc(open(x)) + '" data-go="' + esc(open(x)) + '"><span class="l10-nm">' + esc(x.name || '—') + (x.src === 'mm' ? ' ' + mmChip() : '') + '</span><span class="l10-val mono">' + esc(x.billNo || '—') + '</span></a></li>';
      })) + '</div>' +
      '<div class="card"><h2>Doctors by bills <span class="small muted">this month</span></h2>' + list(d.doctors.map(function (x) {
        return '<li><span class="l10-nm">' + esc(x.name) + '</span><span class="l10-val">' + esc(x.bills) + '</span></li>';
      })) + '</div>' +
      '</div></div>' +
      '<p class="small muted l10-foot">' + (navShown('analysis') ? '<a href="#analysis" data-go="analysis">More figures (Analysis) →</a>' : '') +
      (d.mmSync !== null && d.mmSync !== undefined ? '<span>' + (d.mmSync ? 'MediMaster bills copied up to ' + esc(L.when(d.mmSync)) : 'No bills copied from MediMaster yet') + (d.mmWarn ? ' <span class="chip bad l10-mmwarn" title="' + esc(d.mmWarn) + '" data-go="mm" style="cursor:pointer;white-space:normal">⚠ ' + esc(d.mmWarn) + '</span>' : '') + '</span>' : '') + '</p>');
  }
  // a tile opens the Investigation list; 'all' keeps today's dates in its date boxes
  document.addEventListener('click', function (e) {
    var k = e.target.closest && e.target.closest('[data-l10-kpi]');
    if (k && DS.d) { e.preventDefault(); IV.tab = k.getAttribute('data-l10-kpi'); setRange('today'); setRange(k.getAttribute('data-r') || 'today'); IV.approval = ''; IV.q = ''; IV.client = ''; IV.ref = ''; L.go('inv'); }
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
      '<span class="segbtns l9-quick" role="group" aria-label="Dates">' + rangeBtn('today', 'Today') + rangeBtn('yesterday', 'Yesterday') + rangeBtn('week', 'Last 7 days') + rangeBtn('month', 'This month') + rangeBtn('all', 'All dates') + '</span></div>' +
      '<details class="l10-fdet"' + (IV.fopen != null ? IV.fopen : window.innerWidth > 700 ? ' open' : '') + '><summary class="l10-fsum">More filters, dates and bulk print</summary><div class="row l9-filters" style="margin-top:8px">' +
      '<label class="f">Approval status<select class="inp" data-c="l10-ap">' + APPROVAL.map(function (a) { return opt(a[0], a[1], IV.approval); }).join('') + '</select></label>' +
      '<label class="f">Client / agent<select class="inp" data-c="l10-cl">' + opt('', 'Every client', IV.client) + opt('none', 'Hospital patients (no client)', IV.client) + f.clients.map(function (x) { return opt(x.id, x.name, IV.client); }).join('') + '</select></label>' +
      '<label class="f">Referred by<select class="inp" data-c="l10-ref">' + opt('', 'Everyone', IV.ref) + f.refs.map(function (x) { return opt(x, x, IV.ref); }).join('') + '</select></label>' +
      '<label class="f l9-date">From<input type="date" class="inp" data-c="l10-from" value="' + esc(IV.range === 'all' ? '' : IV.from) + '"></label><label class="f l9-date">To<input type="date" class="inp" data-c="l10-to" value="' + esc(IV.range === 'all' ? '' : IV.to) + '"></label></div>' +
      '<div class="row l10-bulk" style="margin-top:8px;justify-content:flex-end">' + (H.designSelect ? H.designSelect() : '') + '<button class="btn sm blue" type="button" data-a="l10-bprint">Print selected</button><button class="btn sm ghost" type="button" data-a="l10-bsend">Send selected (WhatsApp)</button></div></details></div>' +
      '<div id="l10msg" aria-live="polite"></div><div id="l10list"><p class="muted">Loading…</p></div>');
  }
  var ivSeq = 0;
  // after Approve & print on a row (lab7.js): the list again, then the message
  H.invReload = function (m) { IV.msg = null; loadInv(function () { if (m && L.printSay) L.printSay(m); }); };
  function loadInv(then) {
    var my = ++ivSeq;
    api('GET', '/api/l/inv?' + ivQs()).then(function (d) {
      if (my !== ivSeq || S.view !== 'inv') return;
      var first = !IV.d; IV.d = d;
      if (first) { var q = $('[data-c=l10-q]'), had = q && document.activeElement === q; drawInvFrame(); if (had) { q = $('[data-c=l10-q]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
      else $$('[data-l10-tab]').forEach(function (b) { var n = $('.l9-n', b); if (n) n.textContent = d.counts[b.getAttribute('data-l10-tab')]; });
      drawRows(); drawMsg();
      if (typeof then === 'function') then();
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
        if (r.source === 'mm') return mmRowHtml(r, n);
        var done = r.done > 0, ap = APLABEL[r.approval];
        var row = '<tr data-l10row="' + esc(r.id) + '" class="' + (r.tab === 'cancelled' ? 'dim' : '') + '"><td><input type="checkbox" data-c="l10-sel" value="' + esc(r.id) + '"' + (done ? '' : ' disabled title="Nothing approved yet"') + ' aria-label="Select ' + esc(r.labNo) + '"></td><td>' + (n + 1) + '</td>' +
          '<td class="mono"><a href="#ord/' + esc(r.id) + '" title="View the bill and its tests"><b>' + esc(r.labNo) + '</b></a>' + (r.priority !== 'routine' ? ' ' + chip(r.priority, r.priority.toUpperCase()) : '') + (r.fromMm ? ' <span class="chip l10-mm" title="Billed in MediMaster; its results are typed here (Enter results in NIKO)">MediMaster bill</span>' : '') + '<div class="small muted">' + esc(r.billNo ? 'bill ' + r.billNo : r.mode === 'later' ? 'not billed' : r.mode === 'nobill' ? 'no bill' : r.mode) + '</div></td>' +
          '<td class="hide-s mono small">' + esc(r.hn) + '</td><td class="small">' + esc(L.bs(r.date)) + '<div class="muted">' + esc(r.date) + ' · ' + esc(L.clock(r.at)) + '</div></td>' +
          '<td><b>' + esc(r.patient) + '</b>' + (r.client ? '<div class="small muted">' + esc(r.client) + '</div>' : '') + '</td><td>' + esc(r.ageSex) + '</td><td class="hide-s small">' + esc(r.ref) + '</td>' +
          '<td class="small l10-tests">' + testsCell(r) + '</td><td>' + chip(TABCLS[r.tab] || r.tab, TABLABEL[r.tab] || r.tab) + (r.tab === 'partial' || r.tab === 'pending' ? ' <span class="small muted">' + r.done + '/' + r.total + '</span>' : '') + (ap ? '<div>' + chip(r.approval === 'waiting' ? 'resulted' : 'urgent', ap) + '</div>' : '') + '</td>' +
          '<td class="l10-act"><span class="row l10-acts">' +
          (r.tab !== 'cancelled' ? '<button class="btn sm ghost l10-ic l10-res" type="button" data-go="' + (quick ? 'quick/' : 'ord/') + esc(r.id) + '" title="' + (quick ? 'Enter results (Quick Report)' : 'Enter results') + '" aria-label="Enter results for ' + esc(r.labNo) + '">✎ Results</button>' : '') +
          // the print path (lab7.js): Print report / Approve & print / Print that says why not yet, on every row
          (r.tab === 'cancelled' ? '' : L.printButton ? L.printButton(r.id, L.printState(r, can.approve, can.approvers), 'sm l10-ic') : done ? '<button class="btn sm ghost l10-ic" type="button" data-a="l10-print" data-id="' + esc(r.id) + '" title="Print the report with the chosen print design">Print</button>' : '') +
          // compact: View (the bill) is the lab no. link and the first entry under More, so the row keeps Results · Print · More
          L.more(moreRow(r, can)) + '</span></td></tr>';
        return row;
      }).join('') + '</tbody></table>' + (d.total > d.rows.length ? '<p class="small muted">The newest ' + d.rows.length + ' of ' + d.total + ' are shown. Narrow the dates or search.</p>' : '') +
      '<p class="small muted">Tests: <span class="l10-t done"><span>green</span></span> approved · <span class="l10-t wait"><span>blue</span></span> waiting for approval · <span class="l10-t open"><span>grey</span></span> not entered · <span class="l10-t held"><span>amber</span></span> on hold. Red letters: an abnormal result.</p></div>' + syncLine;
  }
  // a bill made in MediMaster: read only here (results are typed in MediMaster)
  function mmRowHtml(r, n) {
    var done = r.done > 0, ap = APLABEL[r.approval];
    return '<tr data-l10row="' + esc(r.id) + '" class="l10-mmrow' + (r.tab === 'cancelled' ? ' dim' : '') + '"><td><input type="checkbox" data-c="l10-sel" value="' + esc(r.id) + '"' + (done ? '' : ' disabled title="Not approved in MediMaster yet"') + ' aria-label="Select ' + esc(r.labNo || r.billNo) + '"></td><td>' + (n + 1) + '</td>' +
      '<td class="mono"><a href="#mm/' + esc(r.id) + '" title="Open the report copied from MediMaster"><b>' + esc(r.labNo || '—') + '</b></a> ' + mmChip() + '<div class="small muted">' + esc(r.billNo ? 'bill ' + r.billNo : '') + '</div></td>' +
      '<td class="hide-s mono small">' + esc(r.hn) + '</td><td class="small">' + esc(r.date ? L.bs(r.date) : r.bs || '—') + '<div class="muted">' + esc(r.date || 'no date') + (r.at ? ' · ' + esc(L.clock(r.at)) : '') + '</div></td>' +
      '<td><b>' + esc(r.patient) + '</b>' + (r.client ? '<div class="small muted">' + esc(r.client) + '</div>' : '') + '</td><td>' + esc(r.ageSex) + '</td><td class="hide-s small">' + esc(r.ref) + '</td>' +
      '<td class="small l10-tests">' + testsCell(r) + '</td><td>' + chip(TABCLS[r.tab] || r.tab, TABLABEL[r.tab] || r.tab) + (ap ? '<div>' + chip(r.approval === 'waiting' ? 'resulted' : 'urgent', ap) + '</div>' : '') + '</td>' +
      '<td class="l10-act"><span class="row l10-acts">' +
      (done ? '<button class="btn sm ghost l10-ic" type="button" data-a="l10-mmprint" data-id="' + esc(r.id) + '" title="Print the report with the chosen print design">Print</button>' :
        // still pending in MediMaster: its results are typed there — or here, after "Enter results in NIKO" makes our order
        r.tab !== 'cancelled' ? (IV.d.can.enter ? '<button class="btn sm ghost l10-ic l10-res" type="button" data-go="mmniko/' + esc(r.id) + '" title="Make a NIKO order for this patient and tests, then type, approve and print here">✎ Enter results in NIKO</button>' : '') +
          '<button class="btn sm blue l10-ic" type="button" data-a="l10-mmwhy" data-id="' + esc(r.id) + '" title="Not approved in MediMaster yet">Print</button>' : '') +
      (r.done ? '<button class="btn link sm l10-ic" type="button" data-go="mm/' + esc(r.id) + '" title="Open the report copied from MediMaster" aria-label="View ' + esc(r.labNo || r.billNo) + '">View</button>' : '') +
      L.more(mmMoreRow(r)) + '</span></td></tr>';
  }
  // the row's "More" menu (L.more): for a MediMaster bill
  function mmMoreRow(r) {
    return '<button class="btn sm ghost" type="button" data-a="l10-mmview" data-id="' + esc(r.id) + '" role="menuitem">View report (PDF, letterhead)</button>' +
      '<button class="btn sm ghost" type="button" data-go="mm/' + esc(r.id) + '" role="menuitem">Open the copied report</button>' +
      (r.done ? '' : '<button class="btn sm ghost" type="button" data-go="mmniko/' + esc(r.id) + '" role="menuitem">Enter results in NIKO…</button>') +
      '<hr><span class="small muted">' + (r.done ? 'Made in MediMaster: results, approval, sending and cancelling are done there; this copy updates at the next sync.' : 'This bill is MediMaster’s copy — enter results in MediMaster, or click “Enter results in NIKO” to type, approve and print them here.') + '</span>';
  }
  A['l10-mmwhy'] = function (el) {
    var r = rowOf(el.getAttribute('data-id'));
    L.printSay({ kind: 'warn', title: (r.labNo || r.billNo) + ' · ' + r.patient + ': this bill is MediMaster’s copy and is not approved there yet, so there is no report to print.',
      html: '<p class="small" style="margin:4px 0">Enter the results in MediMaster, or click <b>Enter results in NIKO</b>: it makes a NIKO order for the same patient and tests (no new bill), opens Quick Report, and <b>Save &amp; print</b> prints it.</p>' +
        (IV.d.can.enter ? '<button class="btn sm" type="button" data-go="mmniko/' + esc(r.id) + '">✎ Enter results in NIKO</button>' : '') });
  };
  function moreRow(r, can) {
    var done = r.done > 0, b = function (a, l, extra) { return '<button class="btn sm ghost" type="button" data-a="' + a + '" data-id="' + esc(r.id) + '" role="menuitem"' + (extra || '') + '>' + esc(l) + '</button>'; };
    return '<button class="btn sm ghost" type="button" data-go="ord/' + esc(r.id) + '" role="menuitem">View the bill</button>' +
      (done ? b('l10-view', 'View report (PDF)') : b('l10-draft', 'Preliminary (not approved)')) +
      b('l10-label', 'Print sample label') +
      (done && can.send ? b('l10-wa', 'Send to WhatsApp') + b('l10-mail', 'Send by email…') + b('l10-sms', 'Send SMS') : '') +
      '<button class="btn sm ghost" type="button" data-go="ord/' + esc(r.id) + '" role="menuitem">Report log, combined report…</button>' +
      (can.cancel && r.tab !== 'cancelled' && r.tab !== 'completed' && r.tab !== 'dispatched' ? '<hr>' + b('l10-cancel', 'Cancel the bill…', ' style="color:var(--bad)"') : '');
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

  // ================================================================ a MediMaster bill → a NIKO order (lis-printpath.js)
  // MediMaster's pending bills are copied here read only. "Enter results in NIKO" makes our order for the same patient
  // and tests (no new bill: it was paid in MediMaster), so the results are typed, approved and printed in Quick Report;
  // the Investigation list and the Dashboard then show our order in place of MediMaster's copy.
  var MN = { d: null, busy: false };
  V.mmniko = function (parts) {
    var id = parts && parts[0]; if (!id) return L.go('inv', 'replace');
    L.loading();
    api('GET', '/api/l/mm/reports/' + encodeURIComponent(id) + '/niko').then(function (d) {
      if (d.order) { L.go((navShown('quick') ? 'quick/' : 'ord/') + d.order.id, 'replace'); return; }
      MN.d = d; drawMn();
    }).catch(L.fail($('#app')));
  };
  function testSelect(k, cur, choices) {
    return '<select class="inp" data-mnt="' + k + '" aria-label="Our test">' + opt('', '— leave out —', cur) + choices.map(function (c) { return opt(c.kind + ':' + c.id, c.name + ' (' + c.code + ')', cur); }).join('') + '</select>';
  }
  function drawMn(msg) {
    var d = MN.d, p = d.patient, np = d.newPatient, mm = d.mm, unmatched = d.tests.filter(function (t) { return !t.match; });
    var pt = p ? '<p><b>' + esc(p.name) + '</b> <span class="mono">' + esc(p.hn) + '</span> <span class="small muted">' + esc(L.age(p)) + ' / ' + esc(p.sex || '') + (p.phone ? ' · ' + esc(p.phone) : '') + ' — ' + esc(p.why) + '</span></p>' :
      '<p class="small">Not in the hospital register yet: a new patient is registered (provisional, the desk completes it later), as Quick Report’s New report does.</p>' +
      '<div class="row l9-filters"><label class="f">Name<input class="inp" data-mnp="name" value="' + esc(np.name) + '"></label><label class="f" style="max-width:90px">Age<input class="inp" data-mnp="age" value="' + esc(np.age) + '" inputmode="numeric"></label>' +
      '<label class="f" style="max-width:90px">Unit<select class="inp" data-mnp="ageUnit">' + opt('Y', 'Years', np.ageUnit) + opt('M', 'Months', np.ageUnit) + opt('D', 'Days', np.ageUnit) + '</select></label>' +
      '<label class="f" style="max-width:120px">Sex<select class="inp" data-mnp="sex">' + opt('', 'Choose…', np.sex) + opt('Male', 'Male', np.sex) + opt('Female', 'Female', np.sex) + opt('Other', 'Other', np.sex) + '</select></label>' +
      '<label class="f">Phone<input class="inp" data-mnp="phone" value="' + esc(np.phone) + '"></label></div>';
    var rows = d.tests.map(function (t, k) {
      return '<tr><td>' + esc(t.mm) + '</td><td>' + testSelect(k, t.match ? t.match.kind + ':' + t.match.id : '', d.choices) + (t.match ? '' : ' <span class="chip urgent">not matched: choose ours, or leave out</span>') + '</td></tr>';
    }).join('') + '<tr><td class="muted small">Add a test</td><td>' + testSelect('x', '', d.choices) + '</td></tr>';
    L.app('<div class="row" style="justify-content:space-between"><h1 style="margin:0">Enter results in NIKO <span class="small muted">MediMaster bill ' + esc(d.billNo || d.labNo) + '</span></h1><button class="btn ghost sm" type="button" data-go="inv">← Investigation</button></div>' +
      '<div class="alert warn">This bill is MediMaster’s copy' + (d.done ? ' and is already approved there: print it from the Investigation list.' : ' — enter the results in MediMaster, or make a NIKO order here for the same patient and tests: no new bill (it was paid in MediMaster). Quick Report opens to type the results; <b>Save &amp; print</b> approves and prints. The Investigation list and the Dashboard then show this bill once, as ours.') + '</div>' +
      '<div id="mnmsg" aria-live="polite">' + (msg ? '<div class="alert err">' + esc(msg) + '</div>' : '') + '</div>' +
      '<div class="card"><h2>Patient</h2><p class="small muted">From MediMaster: ' + esc(mm.name) + ' · ' + esc((mm.age || '') + ' ' + (mm.ageType || '')) + ' / ' + esc(mm.sex || '?') + (mm.mobile ? ' · ' + esc(mm.mobile) : '') + (mm.patientCode ? ' · patient ' + esc(mm.patientCode) : '') + (d.referredBy ? ' · Ref. ' + esc(d.referredBy) : '') + '</p>' + pt + '</div>' +
      '<div class="card"><h2>Tests</h2>' + (unmatched.length ? '<p class="small">' + unmatched.length + ' of MediMaster’s tests ' + (unmatched.length === 1 ? 'is' : 'are') + ' not matched to ours: ' + esc(unmatched.map(function (t) { return t.mm; }).join(', ')) + '. Choose our test for each, or leave it out.</p>' : '') +
      '<div class="tw"><table class="t"><tr><th>MediMaster test</th><th>Our test</th></tr>' + rows + '</table></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn green" type="button" data-a="mn-go"' + (d.done || d.cancelled ? ' disabled' : '') + '>Make the NIKO order and type results</button><span class="small muted">Then type the results → Save &amp; print.</span></div></div>');
  }
  function mnSay(t) { var b = $('#mnmsg'); if (b) { b.innerHTML = '<div class="alert err">' + esc(t) + '</div>'; b.scrollIntoView({ block: 'nearest' }); } }
  A['mn-go'] = function (el) {
    if (MN.busy) return;
    var d = MN.d, items = [], seen = {};
    $$('[data-mnt]').forEach(function (s) { var v = s.value; if (!v || seen[v]) return; seen[v] = 1; var k = v.indexOf(':'); items.push({ kind: v.slice(0, k), id: v.slice(k + 1) }); });
    if (!items.length) return mnSay('Choose at least one of our tests.');
    var body = { items: items };
    if (d.patient) body.hpatientId = d.patient.hpatientId;
    else { body.patient = {}; $$('[data-mnp]').forEach(function (x) { body.patient[x.getAttribute('data-mnp')] = x.value.trim(); }); }
    MN.busy = true; el.disabled = true;
    api('POST', '/api/l/mm/reports/' + encodeURIComponent(d.id) + '/niko', body).then(function (r) {
      MN.busy = false;
      if (L.quickNote) L.quickNote(r.labNo, { kind: 'ok', title: (r.existed ? 'Opened the NIKO order already made for' : 'Made NIKO order ' + r.labNo + ' for') + ' MediMaster bill ' + (d.billNo || d.labNo) + '. Type the results, then Save & print.',
        lines: r.registered ? ['New patient ' + r.hn + ' added to the hospital register (provisional; the desk can complete the details later).'] : [] });
      L.go((navShown('quick') ? 'quick/' : 'ord/') + r.id);
    }).catch(function (e) { MN.busy = false; el.disabled = false; if (!e.login) mnSay(e.message); });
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
