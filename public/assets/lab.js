/* NIKO Hospital — lab portal (lab.html): order intake, inbound orders, samples (phlebotomy), worklists, result entry
   with flags / critical values / delta / live formulas, verification, reports and dispatch, analyzers and the masters.
   Client centres, riders, QC, stock and MIS are in lab2.js, which adds its screens through window.NikoLab.
   No inline scripts (the site's CSP is script-src 'self'): every action is a data-a attribute handled below.
   Keyboard: "/" scan box, Alt+N new order, Enter moves to the next result box, Ctrl+Enter saves and completes. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var BS = window.NikoBS, LIS = window.NikoLis, C39 = window.NikoCode39;

  // ---------------------------------------------------------- helpers
  var S = { me: null, meta: null, view: '', hash: '', no: null, order: null, list: null, filt: {}, sub: {} };
  var V = {}, A = {}, F = {}, IN = {}, NAV = [];
  // H: hooks that later parts fill in (lab8.js: print designs, row controls, templates, PDF as the report)
  var H = {};
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function opt(v, l, cur) { return '<option value="' + esc(v) + '"' + (String(v) === String(cur == null ? '' : cur) ? ' selected' : '') + '>' + esc(l) + '</option>'; }
  function bs(d) { return d ? BS.format(String(d).slice(0, 10), 'en', { day: true, month: 'short', year: true }) : ''; }
  function npDay(iso) { return new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(0, 10); }
  function clock(iso) { if (!iso) return ''; var d = new Date(Date.parse(iso) + 345 * 60e3); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  function when(iso) { return iso ? bs(npDay(iso)) + ' ' + clock(iso) : ''; }
  function money(n) { return n || n === 0 ? 'Rs ' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—'; }
  function age(p) { return p && p.age !== '' && p.age != null ? p.age + ' ' + (p.ageUnit || 'Y') : ''; }
  function sx(p) { return p && p.sex ? String(p.sex).charAt(0).toUpperCase() : ''; }
  function chip(s, label) { return '<span class="chip ' + esc(s) + '">' + esc(label || s) + '</span>'; }
  function net(msg) { var n = $('#net'); n.hidden = !msg; n.textContent = msg || ''; }
  function flash(el, msg, kind) { if (typeof el === 'string') el = $(el); if (el) el.innerHTML = msg ? '<div class="alert ' + (kind || 'err') + '">' + esc(msg) + '</div>' : ''; }
  function has(r) { return !!(S.me && S.me.roles.indexOf(r) >= 0); }
  function mins(m) { if (m == null) return ''; m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function tubeColor(c) { c = String(c || '').toLowerCase(); return /lavender|edta/.test(c) ? '#9b6fd0' : /yellow|sst/.test(c) ? '#f2c230' : /red|plain/.test(c) ? '#d0342c' : /blue|citrate/.test(c) ? '#6fb7e8' : /grey|gray|fluoride/.test(c) ? '#9aa1a9' : /black|esr/.test(c) ? '#222' : /green|heparin/.test(c) ? '#3a9b4f' : '#fff'; }
  function tube(c) { return '<span class="tube" style="background:' + tubeColor(c) + '"></span>'; }

  function api(method, path, body) {
    var h = { 'X-Requested-With': 'niko-app' }, form = typeof FormData !== 'undefined' && body instanceof FormData;
    if (body && !form) h['Content-Type'] = 'application/json';
    return fetch(path, { method: method, headers: h, credentials: 'same-origin', cache: 'no-store', body: body ? (form ? body : JSON.stringify(body)) : undefined })
      .then(function (r) {
        net('');
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401) { S.me = null; showLogin('Your session has ended. Please sign in again.'); var e1 = new Error('Please sign in'); e1.login = true; throw e1; }
          if (!r.ok) { var e = new Error(j.error || ('Error ' + r.status)); e.status = r.status; e.data = j; throw e; }
          return j;
        });
      }, function () {
        var msg = method === 'GET' ? 'No connection — showing what was loaded before. Check the internet.' : 'Not saved — no connection. Check the internet and press the button again.';
        net(msg); var e = new Error(msg); e.offline = true; throw e;
      });
  }
  function fail(el) { return function (e) { if (e.login) return; if (el) flash(el, e.message); else alert(e.message); }; }
  window.addEventListener('online', function () { net(''); });
  window.addEventListener('offline', function () { net('No connection — nothing can be saved until the internet is back.'); });
  function printHtml(html) {
    var pa = $('#printArea'); pa.innerHTML = html; document.body.classList.add('printing');
    setTimeout(function () { window.print(); }, 60);
  }
  window.addEventListener('afterprint', function () { document.body.classList.remove('printing'); $('#printArea').innerHTML = ''; });
  function openPdf(url) { window.open(url, '_blank', 'noopener'); }

  // ------------------------------------------------------------ sign in
  function showLogin(msg) {
    $('#nav').hidden = true; $('#scanForm').hidden = true; $('#who').innerHTML = '';
    $('#app').innerHTML = '<form class="card login" data-form="login"><h1>Lab portal</h1><p class="muted small">Sign in with your NIKO Hospital account: lab staff, the Director / owner, a client centre or a sample collection rider.</p>' +
      (msg ? '<div class="alert err">' + esc(msg) + '</div>' : '') +
      '<div class="grid"><label class="f">Email<input name="email" type="email" autocomplete="username" required></label><label class="f">Password<input name="password" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn blue" type="submit">Sign in</button><div class="msg"></div><p class="small" style="margin:0"><a href="/#/login">Forgot password / first time? Create or reset it on the website</a></p></div></form>';
  }
  // An account the Director made must choose its own password first (the server refuses everything else until then).
  function showNewPassword(email) {
    $('#nav').hidden = true; $('#scanForm').hidden = true;
    $('#who').innerHTML = '<button type="button" data-a="logout">Sign out</button>';
    $('#app').innerHTML = '<form class="card login" data-form="newpw"><h1>Choose your own password</h1><p class="muted small">Signed in as <b>' + esc(email) + '</b>. The Director gave you this first password. Before you continue, choose your own — only you should know it.</p>' +
      '<div class="grid"><label class="f">Password the Director gave you<input name="current" type="password" autocomplete="current-password" required></label><label class="f">New password (at least 8 characters)<input name="next" type="password" autocomplete="new-password" minlength="8" required></label><label class="f">Type it again<input name="next2" type="password" autocomplete="new-password" minlength="8" required></label>' +
      '<button class="btn blue" type="submit">Save my password</button><div class="msg"></div></div></form>';
    var i = $('#app [name=current]'); if (i) i.focus();
  }
  function start() {
    api('GET', '/api/acct/me').then(function (j) {
      if (!j.account) return showLogin('');
      if (j.account.mustChangePassword) return showNewPassword(j.account.email);
      return api('GET', '/api/l/me').then(function (me) {
        S.me = me;
        $('#who').innerHTML = '<span>' + esc(me.me.name) + (me.client ? ' · ' + esc(me.client.name) : '') + '</span><button type="button" data-a="logout">Sign out</button>';
        var next = me.lab ? api('GET', '/api/l/meta').then(function (m) { S.meta = m; }) : Promise.resolve();
        return next.then(function () {
          drawNav(); $('#scanForm').hidden = !me.lab;
          go(location.hash.slice(1) || (me.lab ? (H.landing ? H.landing() : 'home') : me.client ? 'cdesk' : 'rider'), 'replace');
        });
      }, function (e) {
        if (e.status !== 403) throw e;
        $('#nav').hidden = true;
        $('#who').innerHTML = '<button type="button" data-a="logout">Sign out</button>';
        $('#app').innerHTML = '<div class="card login"><h1>Not a lab portal account</h1><p>You are signed in as <b>' + esc(j.account.email) + '</b>. ' + esc(e.message) + '</p>' +
          (e.data && e.data.pending ? '<p class="alert warn">Your staff account is waiting for the Director’s approval.</p>' : '') + '<p class="row"><a class="btn blue" href="/#/dashboard">Open my dashboard</a><button class="btn ghost" type="button" data-a="logout">Sign out</button></p></div>';
      });
    }).catch(function (e) { if (!e.login) $('#app').innerHTML = '<div class="card alert err">' + esc(e.message) + ' <button class="btn sm ghost" type="button" data-a="reload">Try again</button></div>'; });
  }
  function drawNav() {
    // lab10.js lays the menu out in MediMaster's groups (H.menu); without it, one row of buttons
    if (H.menu) { H.menu($('#nav'), NAV); markNav(); return; }
    var n = $('#nav'), list = NAV.filter(function (x) { return x.show(); });
    n.innerHTML = list.map(function (x) { return '<button type="button" data-go="' + x.k + '">' + esc(x.label) + '</button>'; }).join('');
    n.hidden = !list.length;
  }
  var lab = function () { return S.me && S.me.lab; };
  NAV.push({ k: 'home', label: 'Home', show: lab }, { k: 'order', label: 'New order', show: function () { return lab() && has('reception'); } },
    { k: 'inbound', label: 'Inbound', show: function () { return lab() && has('reception'); } }, { k: 'orders', label: 'Orders', show: lab },
    { k: 'samples', label: 'Samples', show: function () { return lab() && (has('phlebotomy') || has('technician')); } },
    { k: 'work', label: 'Worklist', show: function () { return lab() && (has('technician') || has('verifier')); } },
    { k: 'verify', label: 'Verify', show: function () { return lab() && has('verifier'); } }, { k: 'dispatch', label: 'Dispatch', show: lab });

  // how: 'replace' keeps the browser history as it is (the first screen, a screen the address already shows, a redirect);
  // otherwise each new screen is a new history entry, so the phone / browser Back button returns to the previous lab
  // screen and leaves the portal only from its first screen.
  function go(v, how) {
    var parts = String(v || 'home').split('/'), name = parts[0];
    if (!V[name] || (NAV.some(function (x) { return x.k === name; }) && !NAV.filter(function (x) { return x.k === name; })[0].show())) name = lab() ? 'home' : S.me && S.me.client ? 'cdesk' : 'rider';
    if (!V[name]) name = 'home';
    if (name !== 'ord') S.order = null;
    S.view = name; S.hash = parts.length > 1 && name === parts[0] ? v : name;
    if (location.hash.slice(1) !== S.hash) { if (how === 'replace' || !location.hash || name !== parts[0]) history.replaceState(null, '', '#' + S.hash); else history.pushState(null, '', '#' + S.hash); }
    markNav();
    $('#app').classList.remove('qr-full');
    V[name](parts.slice(1));
    window.scrollTo(0, 0);
  }
  // the menu entry of the open screen: the exact one (e.g. masters/signatories), else the screen's own (masters), and
  // an order page belongs to the Investigation list (or Orders)
  function markNav() {
    var name = S.view, btns = $$('#nav [data-go]'), keys = btns.map(function (b) { return b.getAttribute('data-go'); });
    var want = keys.indexOf(S.hash) >= 0 ? S.hash : keys.indexOf(name) >= 0 ? name : name === 'ord' ? (keys.indexOf('inv') >= 0 ? 'inv' : 'orders') : '';
    if (!want) keys.forEach(function (k) { if (!want && k.split('/')[0] === name) want = k; });
    btns.forEach(function (b) { if (b.getAttribute('data-go') === want) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  }
  // Back / Forward (or a typed address): show that screen. Leaving Quick Report with typing not saved asks first; when
  // the person stays, the bill's address goes back on top of the history.
  window.addEventListener('hashchange', function () {
    var h = location.hash.slice(1); if (!S.me || h === S.hash) return;
    var NL = window.NikoLab || {};
    if (S.view === 'quick' && NL.quickIsDirty && NL.quickIsDirty()) {
      if (!confirm('Some results are typed but not saved. Leave them?')) { history.pushState(null, '', '#' + S.hash); return; }
      if (NL.quickClean) NL.quickClean();
    }
    go(h, 'replace');
  });
  function app(html) { $('#app').innerHTML = html; }
  function loading() { app('<p class="muted">Loading…</p>'); }

  // ---------------------------------------------------------------- home
  V.home = function () {
    loading();
    api('GET', '/api/l/dashboard').then(function (d) {
      var k = function (n, l, go2, cls) { return '<a class="kpi' + (cls ? ' ' + cls : '') + '" href="#' + (go2 || 'orders') + '" style="text-decoration:none;color:inherit"><b>' + esc(n) + '</b><span>' + esc(l) + '</span></a>'; };
      app('<h1>Lab today · ' + esc(bs(S.me.today)) + '</h1><div class="kpis">' + k(d.orders, 'orders today') + k(d.toCollect, 'to collect', 'samples') + k(d.collected, 'collected, not received', 'samples') + k(d.pending, 'tests pending', 'work') +
        k(d.overdue, 'over TAT', 'work', d.overdue ? 'over' : '') + k(d.unverified, 'waiting to verify', 'verify') + k(d.criticalOpen, 'critical not informed', 'work', d.criticalOpen ? 'over' : '') + k(d.unsent, 'verified, not sent', 'dispatch') + k(d.rejected, 'rejected today', 'samples') + (d.revenue != null ? k(money(d.revenue), 'billed today (lab)', 'mis') : '') + '</div>' +
        (d.byDept && d.byDept.length ? '<div class="card"><h2>Pending by department</h2><div class="tw"><table class="t"><tr><th>Department</th><th>Pending</th><th>Over TAT</th></tr>' + d.byDept.map(function (x) { return '<tr><td>' + esc(x.dept) + '</td><td>' + x.pending + '</td><td class="' + (x.overdue ? 'over' : '') + '">' + x.overdue + '</td></tr>'; }).join('') + '</table></div></div>' : '') +
        (d.alerts && d.alerts.length ? '<div class="card"><h2>Alerts</h2>' + d.alerts.map(function (a) { return '<div class="alert ' + (a.kind || 'warn') + '">' + esc(a.text) + '</div>'; }).join('') + '</div>' : '') +
        '<p class="small muted">Keys: <span class="kbd">/</span> scan or find · <span class="kbd">Alt</span>+<span class="kbd">N</span> new order · in results <span class="kbd">Enter</span> next box · <span class="kbd">Ctrl</span>+<span class="kbd">Enter</span> save &amp; complete.</p>');
    }).catch(fail($('#app')));
  };

  // ----------------------------------------------------------- new order
  function freshOrder() { return { patient: null, items: [], refKind: '', refId: '', refName: '', clientId: '', priority: 'routine', collection: 'walkin', fasting: '', clinical: '', pregnant: false, mode: 'cash', pay: '', payMode: 'cash', discount: '', discountReason: '', est: null, source: null, sourceText: '', results: [], sug: 0 }; }
  function allCatalog() {
    var m = S.meta, out = [];
    m.panels.forEach(function (p) { out.push({ kind: 'panel', id: p.id, code: p.code, name: p.name, price: p.price, sub: p.kind === 'package' ? 'Package' : 'Profile · ' + p.tests.length + ' tests' }); });
    m.tests.forEach(function (t) { out.push({ kind: 'test', id: t.id, code: t.code, name: t.name, price: t.price, sub: t.dept + (t.fasting ? ' · fasting' : '') }); });
    return out;
  }
  function findCat(q) {
    q = String(q || '').trim().toLowerCase(); if (!q) return [];
    var all = allCatalog(), exact = [], starts = [], has2 = [];
    all.forEach(function (x) { var c = x.code.toLowerCase(), n = x.name.toLowerCase(); if (c === q) exact.push(x); else if (c.indexOf(q) === 0 || n.indexOf(q) === 0) starts.push(x); else if (n.indexOf(q) >= 0) has2.push(x); });
    return exact.concat(starts, has2).slice(0, 10);
  }
  V.ord = function (parts) { V.orderView(parts[0]); };
  V.order = function () {
    if (!S.no) S.no = freshOrder();
    drawNew();
  };
  function drawNew() {
    var n = S.no, m = S.meta;
    var pBlock = n.patient ? '<div class="res pick"><div><b>' + esc(n.patient.name) + '</b> <span class="hn">' + esc(n.patient.hn) + '</span><br><span class="small muted">' + esc(age(n.patient)) + ' / ' + esc(n.patient.sex || '') + (n.patient.phone ? ' · ' + esc(n.patient.phone) : '') + (n.patient.admission ? ' · admitted ' + esc(n.patient.admission.ipNo) + ' bed ' + esc(n.patient.admission.bedName) : '') + '</span></div><button class="btn sm ghost" type="button" data-a="no-unpick">Change</button></div>'
      : (n.prefill && n.prefill.mm ? '<div class="alert">Filled from MediMaster patient <b>' + esc(n.prefill.mm) + '</b>. Check the details and press <b>Register</b> to make the hospital record.</div>' : '') + '<label class="f">Find the patient (name, phone, NH-number)<input class="inp search" data-c="pq" id="pq" autocomplete="off" placeholder="Type 2+ letters…"></label><div class="results" id="pres"></div>' +
        '<details id="regBox"><summary>Register a new patient</summary><form data-form="preg" class="grid g3" style="margin-top:8px"><label class="f req">Full name<input name="name" required maxlength="80" value="' + esc(n.prefill && n.prefill.name || '') + '"></label><label class="f req">Age<input name="age" required inputmode="numeric" maxlength="3" value="' + esc(n.prefill && n.prefill.age || '') + '"></label>' +
        '<label class="f">Age in<select name="ageUnit">' + opt('Y', 'Years', n.prefill && n.prefill.ageUnit) + opt('M', 'Months', n.prefill && n.prefill.ageUnit) + opt('D', 'Days', n.prefill && n.prefill.ageUnit) + '</select></label><label class="f req">Sex<select name="sex" required>' + opt('', '—') + opt('Male', 'Male', n.prefill && /^m/i.test(n.prefill.sex || '') ? 'Male' : '') + opt('Female', 'Female', n.prefill && /^f/i.test(n.prefill.sex || '') ? 'Female' : '') + opt('Other', 'Other') + '</select></label>' +
        '<label class="f">Mobile<input name="phone" inputmode="tel" maxlength="15" value="' + esc(n.prefill && n.prefill.phone || '') + '"></label><label class="f">Address<input name="address" maxlength="120" value="' + esc(n.prefill && n.prefill.address || '') + '"></label><div><button class="btn blue" type="submit">Register</button></div><div class="msg"></div></form></details>';
    var chips = n.items.map(function (x, i) { return '<span class="chip">' + esc(x.code) + ' · ' + esc(x.name) + (x.price != null ? ' · ' + money(x.price) : ' · no price') + ' <button type="button" data-a="no-del" data-i="' + i + '" aria-label="Remove">×</button></span>'; }).join('');
    var docs = '<select class="inp" data-c="ref">' + opt('', 'Self / none') + '<optgroup label="Our doctors">' + m.doctors.map(function (d) { return opt('inhouse:' + d.id, d.name, n.refKind + ':' + n.refId); }).join('') + '</optgroup><optgroup label="Outside doctors">' + m.outsideDoctors.map(function (d) { return opt('outside:' + d.id, d.name, n.refKind + ':' + n.refId); }).join('') + '</optgroup>' +
      ((m.mmDoctors || []).length ? '<optgroup label="From MediMaster (typed name)">' + m.mmDoctors.map(function (d, i) { return opt('mm:' + i, d, ''); }).join('') + '</optgroup>' : '') + opt('other:', 'Other (type the name)…', n.refKind === 'other' ? 'other:' : '') + '</select>';
    var clients = m.clients.filter(function (c) { return c.type !== 'outsource'; });
    var est = n.est;
    app('<h1>New lab order</h1>' + (n.source ? '<div class="alert">Accepting: <b>' + esc(n.sourceText) + '</b>. Results go back to it after verification. <button class="btn sm ghost" type="button" data-a="no-reset">Start over</button></div>' : '') +
      '<div class="split"><div><div class="card"><h2>1 · Patient</h2>' + pBlock + '</div>' +
      '<div class="card"><h2>2 · Tests</h2><label class="f">Add test / profile / package (code or name, ↑ ↓ Enter)<input class="inp search" id="tq" data-c="tq" autocomplete="off" placeholder="e.g. CBC, LFT, sugar…"></label><div class="sugs" id="tsug" hidden></div><div class="picked">' + (chips || '<span class="muted small">No tests yet.</span>') + '</div>' +
      (est && est.fasting ? '<div class="alert warn">Fasting test included — check that the patient is fasting.</div>' : '') + '</div>' +
      '<div class="card"><h2>3 · Details</h2><div class="grid g2"><label class="f">Referred by' + docs + '</label>' + (n.refKind === 'other' ? '<label class="f">Doctor’s name<input class="inp" data-c="refname" maxlength="80" value="' + esc(n.refName) + '"></label>' : '') +
      '<label class="f">Client / centre<select class="inp" data-c="client">' + opt('', 'None (hospital patient)') + clients.map(function (c) { return opt(c.id, c.name + (c.pct ? ' (' + c.pct + '% off)' : ''), n.clientId); }).join('') + '</select></label>' +
      '<label class="f">Priority<select class="inp" data-c="prio">' + opt('routine', 'Routine', n.priority) + opt('urgent', 'Urgent', n.priority) + opt('stat', 'STAT', n.priority) + '</select></label>' +
      '<label class="f">Collection<select class="inp" data-c="coll">' + opt('walkin', 'Walk-in (lab)', n.collection) + opt('ward', 'Ward', n.collection) + opt('home', 'Home', n.collection) + opt('centre', 'Centre', n.collection) + '</select></label>' +
      '<label class="f">Fasting<select class="inp" data-c="fast">' + opt('', '—', n.fasting) + opt('yes', 'Fasting', n.fasting) + opt('no', 'Not fasting', n.fasting) + '</select></label>' +
      '<label class="f" style="grid-column:1/-1">Clinical notes<input class="inp" data-c="clin" maxlength="500" value="' + esc(n.clinical) + '"></label>' +
      (n.patient && /^f/i.test(n.patient.sex || '') ? '<label class="row small"><input type="checkbox" data-c="preg"' + (n.pregnant ? ' checked' : '') + '> Pregnant (pregnancy ranges)</label>' : '') + '</div></div></div>' +
      '<div><div class="card"><h2>4 · Bill</h2><div id="estBox">' + drawEst() + '</div>' +
      '<div class="seg" style="margin:8px 0">' + [['cash', 'Pay now'], ['credit', 'Client credit'], ['admission', 'Admission charges'], ['later', 'Bill later']].map(function (x) { return '<label class="' + (n.mode === x[0] ? 'on' : '') + '"><input type="radio" name="mode" data-c="mode" value="' + x[0] + '"' + (n.mode === x[0] ? ' checked' : '') + '>' + x[1] + '</label>'; }).join('') + '</div>' +
      (n.mode === 'cash' ? '<div class="grid g2"><label class="f">Paid now<input class="inp" data-c="pay" inputmode="decimal" value="' + esc(n.pay) + '" placeholder="' + esc(est ? est.total : '') + '"></label><label class="f">How<select class="inp" data-c="paymode">' + ['cash', 'fonepay', 'esewa', 'card', 'bank'].map(function (x) { return opt(x, x === 'esewa' ? 'eSewa' : x.charAt(0).toUpperCase() + x.slice(1), n.payMode); }).join('') + '</select></label>' +
        '<label class="f">Discount (Rs)<input class="inp" data-c="disc" inputmode="decimal" value="' + esc(n.discount) + '"></label><label class="f">Discount reason<input class="inp" data-c="discr" maxlength="80" value="' + esc(n.discountReason) + '"></label></div>' : '') +
      (n.mode === 'credit' && !n.clientId ? '<div class="alert warn">Choose the client centre for credit.</div>' : '') + (n.mode === 'admission' && !(n.patient && n.patient.admission) ? '<div class="alert warn">This patient has no open admission.</div>' : '') +
      '<div class="msg" id="noMsg"></div><div class="row" style="margin-top:10px"><button class="btn" type="button" data-a="no-save"' + (n.patient && n.items.length ? '' : ' disabled') + '>Create order <span class="kbd">Ctrl+Enter</span></button><button class="btn ghost" type="button" data-a="no-est"' + (n.items.length ? '' : ' disabled') + '>Print estimate</button><button class="btn ghost" type="button" data-a="no-reset">Clear</button></div></div></div></div>');
    var q = n.patient ? $('#tq') : $('#pq'); if (q) q.focus();
  }
  function drawEst() {
    var e = S.no.est; if (!e || !S.no.items.length) return '<p class="muted small">Add tests to see the price.</p>';
    return '<table class="t"><tr><th>Item</th><th style="text-align:right">Rs</th></tr>' + e.lines.map(function (l) { return '<tr><td>' + esc(l.name) + (l.rate !== l.base && l.base != null ? ' <span class="small muted">(list ' + money(l.base) + ')</span>' : '') + '</td><td style="text-align:right">' + (l.rate == null ? '<span class="duetxt">no price</span>' : money(l.rate)) + '</td></tr>'; }).join('') +
      '<tr><th>Total</th><th style="text-align:right">' + money(e.total) + '</th></tr></table>' + (e.missing.length ? '<div class="alert warn">No price set for: ' + esc(e.missing.join(', ')) + '. The lab admin sets it in Masters → Tests.</div>' : '');
  }
  var estT = null;
  function refreshEst() {
    clearTimeout(estT);
    estT = setTimeout(function () {
      if (!S.no.items.length) { S.no.est = null; var b0 = $('#estBox'); if (b0) b0.innerHTML = drawEst(); return; }
      api('POST', '/api/l/estimate', { items: S.no.items.map(function (x) { return x.kind === 'panel' ? { panelId: x.id } : { testId: x.id }; }), clientId: S.no.clientId }).then(function (e) { S.no.est = e; var b = $('#estBox'); if (b) b.innerHTML = drawEst(); }).catch(function () {});
    }, 150);
  }
  function drawSugs() {
    var box = $('#tsug'), q = $('#tq'); if (!box || !q) return;
    var list = findCat(q.value); S.no.results = list;
    box.hidden = !list.length;
    box.innerHTML = list.map(function (x, i) { return '<div class="sug' + (i === S.no.sug ? ' on' : '') + '" data-a="no-add" data-i="' + i + '"><span><b>' + esc(x.code) + '</b> ' + esc(x.name) + '<br><span class="c">' + esc(x.sub) + '</span></span><span>' + (x.price != null ? money(x.price) : '—') + '</span></div>'; }).join('');
  }
  function addItem(x) {
    if (!x || S.no.items.some(function (y) { return y.kind === x.kind && y.id === x.id; })) return;
    S.no.items.push(x); S.no.sug = 0; drawNew(); refreshEst();
  }
  var pqT = null;
  IN.pq = function (el) {
    clearTimeout(pqT); var q = el.value.trim();
    if (q.length < 2) { $('#pres').innerHTML = ''; return; }
    pqT = setTimeout(function () {
      api('GET', '/api/l/patients?q=' + encodeURIComponent(q)).then(function (list) {
        S.no.results = list;
        $('#pres').innerHTML = list.length ? list.map(function (p, i) { return '<div class="res"><div><b>' + esc(p.name) + '</b> <span class="hn">' + esc(p.hn) + '</span><br><span class="small muted">' + esc(age(p)) + ' / ' + esc(p.sex || '') + (p.phone ? ' · ' + esc(p.phone) : '') + (p.address ? ' · ' + esc(p.address) : '') + (p.admission ? ' · <b>admitted</b> ' + esc(p.admission.ipNo) : '') + '</span></div><button class="btn sm blue" type="button" data-a="no-pick" data-i="' + i + '">Choose</button></div>'; }).join('') : '<p class="muted small">No patient found. Register below.</p>';
        if (!list.length) { var d = $('#regBox'); if (d) d.open = true; }
      }).catch(function () {});
    }, 200);
  };
  IN.tq = function () { S.no.sug = 0; drawSugs(); };
  function noPatient(p) { S.no.patient = p; if (p.admission && S.no.collection === 'walkin') S.no.collection = 'ward'; drawNew(); }
  A['no-pick'] = function (el) { noPatient(S.no.results[+el.getAttribute('data-i')]); };
  A['no-unpick'] = function () { S.no.patient = null; drawNew(); };
  A['no-add'] = function (el) { addItem(S.no.results[+el.getAttribute('data-i')]); };
  A['no-del'] = function (el) { S.no.items.splice(+el.getAttribute('data-i'), 1); drawNew(); refreshEst(); };
  A['no-reset'] = function () { S.no = freshOrder(); drawNew(); };
  F.preg = function (f) {
    var b = { name: f.name.value, age: f.age.value, ageUnit: f.ageUnit.value, sex: f.sex.value, phone: f.phone.value, address: f.address.value };
    api('POST', '/api/l/patients', b).then(function (j) { noPatient(j.patient); }).catch(function (e) {
      if (e.data && e.data.duplicates) { flash($('.msg', f), 'Possible same patient already registered: ' + e.data.duplicates.map(function (d) { return d.name + ' ' + d.hn; }).join(', ') + '. Search above and choose them.'); return; }
      fail($('.msg', f))(e);
    });
  };
  A['no-save'] = function (el) {
    var n = S.no, m = $('#noMsg'); flash(m, '');
    var b = { hpatientId: n.patient.id, items: n.items.map(function (x) { return x.kind === 'panel' ? { panelId: x.id } : { testId: x.id }; }), clientId: n.clientId, priority: n.priority, collection: n.collection, fasting: n.fasting, clinical: n.clinical, pregnant: n.pregnant,
      refDoctor: n.refKind === 'other' ? { name: n.refName } : n.refKind ? { kind: n.refKind, id: n.refId } : '', billing: { mode: n.mode, clientId: n.clientId, discount: n.discount, discountReason: n.discountReason, force: !!el.getAttribute('data-force') } };
    if (n.mode === 'cash') { var paid = n.pay === '' ? (n.est ? n.est.total - (Number(n.discount) || 0) : 0) : Number(n.pay); if (paid > 0) b.billing.payments = [{ mode: n.payMode, amount: paid }]; }
    var url = '/api/l/orders';
    if (n.source) { url = '/api/l/inbound/accept'; b.source = n.source; }
    el.disabled = true;
    api('POST', url, b).then(function (j) { S.no = null; S.justMade = j.order.id; go('ord/' + j.order.id); }).catch(function (e) {
      el.disabled = false;
      if (e.data && e.data.creditWarning) { m.innerHTML = '<div class="alert warn">' + esc(e.message) + ' <button class="btn sm" type="button" data-a="no-save" data-force="1">Create anyway</button></div>'; return; }
      fail(m)(e);
    });
  };
  A['no-est'] = function () {
    var n = S.no, e = n.est; if (!e) return;
    var h = S.me.hospital;
    printHtml('<div class="lslip pp"><h2>' + esc(h.name) + '</h2><div style="text-align:center">' + esc(h.address) + '<br><b>LAB ESTIMATE</b> · ' + esc(bs(S.me.today)) + '</div><hr>' + (n.patient ? '<div>' + esc(n.patient.name) + ' · ' + esc(n.patient.hn) + '</div><hr>' : '') +
      '<table>' + e.lines.map(function (l) { return '<tr><td>' + esc(l.name) + '</td><td>' + (l.rate == null ? '—' : money(l.rate)) + '</td></tr>'; }).join('') + '<tr><td><b>Total</b></td><td><b>' + money(e.total) + '</b></td></tr></table><hr><div class="small">This is an estimate, not a bill.' + (e.fasting ? ' Some tests need fasting (8–12 hours).' : '') + '</div></div>');
  };

  // ------------------------------------------------------------- inbound
  V.inbound = function () {
    loading();
    api('GET', '/api/l/inbound').then(function (j) {
      S.inbound = j;
      var sec = function (title, rows, empty) { return '<div class="card"><h2>' + title + ' <span class="chip">' + rows.length + '</span></h2>' + (rows.length ? rows.join('') : '<p class="muted small empty">' + empty + '</p>') + '</div>'; };
      app('<h1>Inbound orders</h1><div class="cgrid">' +
        sec('OPD doctors’ orders', j.opd.map(function (x, i) { return '<div class="res"><div><b>' + esc(x.name) + '</b> ' + esc(x.age) + ' ' + esc(x.sex) + ' · ' + esc(x.doctorName) + '<br><span class="small">' + esc(x.orderText) + '</span><br><span class="small muted">' + esc(when(x.orderedAt)) + (x.hpatient ? ' · ' + esc(x.hpatient.hn) : ' · not linked to a hospital number') + '</span></div><button class="btn sm" type="button" data-a="ib-open" data-k="opd" data-i="' + i + '">Accept</button></div>'; }), 'No pending OPD lab orders.') +
        sec('Website home collection', j.online.map(function (x, i) { return '<div class="res"><div><b>' + esc(x.name) + '</b> ' + esc(x.age || '') + ' ' + esc(x.sex || '') + ' · ' + esc(x.phone) + ' · ' + chip(x.status) + '<br><span class="small">' + esc(x.tests.map(function (t) { return t.name; }).join(', ')) + '</span><br><span class="small muted">' + esc(bs(x.date)) + ' ' + esc(x.slot || '') + ' · ' + esc(x.address || '') + ' · ' + esc(x.code) + '</span></div><button class="btn sm" type="button" data-a="ib-open" data-k="online" data-i="' + i + '">Accept</button></div>'; }), 'No open home-collection bookings.') +
        sec('Ward investigation orders (today)', j.ward.map(function (x, i) { return '<div class="res"><div><b>' + esc(x.name) + '</b> ' + esc(x.ipNo) + ' · bed ' + esc(x.bedName) + '<br><span class="small">' + esc(x.text) + '</span><br><span class="small muted">' + esc(when(x.at)) + ' · ' + esc(x.by) + '</span></div><button class="btn sm" type="button" data-a="ib-open" data-k="ward" data-i="' + i + '">Accept</button></div>'; }), 'No open ward investigation orders.') +
        sec('Client centre pickups', j.pickups.map(function (x, i) { return '<div class="res"><div><b>' + esc(x.patient && x.patient.name) + '</b> · ' + esc(x.client) + ' · ' + esc(x.code) + '<br><span class="small">' + esc((x.tests || []).join(', ')) + '</span></div><button class="btn sm" type="button" data-a="ib-open" data-k="pickup" data-i="' + i + '">Accept</button></div>'; }), 'No pickups waiting.') + '</div>');
    }).catch(fail($('#app')));
  };
  A['ib-open'] = function (el) {
    var k = el.getAttribute('data-k'), x = S.inbound[k === 'pickup' ? 'pickups' : k][+el.getAttribute('data-i')];
    var n = freshOrder(); S.no = n;
    var setTests = function (m) { m.panels.forEach(function (id) { var p = S.meta.panels.filter(function (y) { return y.id === id; })[0]; if (p) n.items.push({ kind: 'panel', id: p.id, code: p.code, name: p.name, price: p.price }); }); m.tests.forEach(function (id) { var t = S.meta.tests.filter(function (y) { return y.id === id; })[0]; if (t) n.items.push({ kind: 'test', id: t.id, code: t.code, name: t.name, price: t.price }); }); if (m.unmatched && m.unmatched.length) n.clinical = 'Not matched: ' + m.unmatched.join(', '); };
    var done = function () { drawNew(); refreshEst(); if (!n.patient) { var q = $('#pq'); if (q && n.prefill) { q.value = n.prefill.name; IN.pq(q); } } };
    if (k === 'opd') {
      n.source = { kind: 'opd', doc: x.doctorId, pid: x.id }; n.sourceText = 'OPD order of ' + x.doctorName + ' for ' + x.name; n.refKind = 'inhouse'; n.refId = x.doctorId; n.prefill = { name: x.name, age: parseInt(x.age, 10) || '', sex: x.sex };
      if (x.hpatient) n.patient = x.hpatient;
      api('POST', '/api/l/inbound/match', { kind: 'opd', doc: x.doctorId, pid: x.id }).then(function (m) { setTests(m); done(); }).catch(fail());
    } else if (k === 'online') {
      n.source = { kind: 'online', ref: x.id }; n.sourceText = 'Website booking ' + x.code + ' (' + x.name + ')'; n.collection = 'home'; n.prefill = { name: x.name, age: parseInt(x.age, 10) || '', sex: x.sex, phone: x.phone, address: x.address };
      api('POST', '/api/l/inbound/match', { kind: 'online', id: x.id }).then(function (m) { setTests(m); done(); }).catch(fail());
    } else if (k === 'ward') {
      n.source = { kind: 'ward', ref: x.id }; n.sourceText = 'Ward order for ' + x.name + ' (' + x.ipNo + ')'; n.collection = 'ward'; n.mode = 'admission';
      Promise.all([api('GET', '/api/l/patients/' + encodeURIComponent(x.hpatientId)), api('POST', '/api/l/inbound/match', { text: x.text })]).then(function (r) { n.patient = Object.assign({ id: r[0].patient.hpatientId }, r[0].patient, { admission: r[0].admission }); setTests(r[1]); done(); }).catch(fail());
    } else {
      n.source = { kind: 'pickup', ref: x.id }; n.sourceText = 'Pickup ' + x.code + ' from ' + x.client; n.clientId = x.clientId; n.collection = 'centre'; n.mode = 'credit'; n.prefill = x.patient || {};
      api('POST', '/api/l/inbound/match', { text: (x.tests || []).join(', ') }).then(function (m) { setTests(m); done(); }).catch(fail());
    }
    S.view = 'order'; history.replaceState(null, '', '#order'); S.hash = 'order';
  };

  // --------------------------------------------------------------- orders
  V.orders = function () {
    var f = S.filt;
    app('<h1>Orders</h1><div class="card"><div class="row"><input class="inp" style="max-width:280px" data-c="oq" placeholder="Name, phone, NH-, lab no." value="' + esc(f.q || '') + '"><input type="date" class="inp" style="max-width:190px" data-c="odate" value="' + esc(f.date || '') + '" aria-label="Date">' +
      '<select class="inp" style="max-width:170px" data-c="ostatus">' + opt('', 'Any status', f.status) + ['ordered', 'collected', 'in-lab', 'resulted', 'partial', 'verified', 'sent', 'cancelled'].map(function (s) { return opt(s, s, f.status); }).join('') + '</select>' +
      '<select class="inp" style="max-width:180px" data-c="odept">' + opt('', 'All departments', f.dept) + S.meta.departments.map(function (d) { return opt(d, d, f.dept); }).join('') + '</select></div></div><div id="olist"><p class="muted">Loading…</p></div>');
    loadOrders();
  };
  var oT = null;
  function loadOrders() {
    var f = S.filt, qs = ['q=' + encodeURIComponent(f.q || ''), 'date=' + encodeURIComponent(f.date || ''), 'status=' + encodeURIComponent(f.status || ''), 'dept=' + encodeURIComponent(f.dept || '')].join('&');
    api('GET', '/api/l/orders?' + qs).then(function (list) {
      var b = $('#olist'); if (!b) return;
      b.innerHTML = list.length ? '<div class="card tw"><table class="t"><tr><th>Lab no.</th><th>Patient</th><th>Tests</th><th>Status</th><th class="hide-s">Bill</th><th class="hide-s">Time</th></tr>' + list.map(function (o) {
        return '<tr data-go="ord/' + esc(o.id) + '" style="cursor:pointer"><td class="mono">' + esc(o.labNo) + (o.priority !== 'routine' ? ' ' + chip(o.priority, o.priority.toUpperCase()) : '') + '</td><td><b>' + esc(o.patient.name) + '</b><br><span class="small muted">' + esc(age(o.patient)) + '/' + esc(sx(o.patient)) + ' · ' + esc(o.patient.hn) + '</span></td><td class="small">' + o.tests.map(function (t) { return '<span class="' + (t.critical ? 'flag HH' : t.flag ? 'flag H' : '') + '">' + esc(t.short || t.code) + '</span>'; }).join(', ') + '</td><td>' + chip(o.status) + (o.sent ? ' ' + chip('sent', 'sent ' + o.sent) : '') + '</td><td class="hide-s small">' + esc(o.money ? (o.money.billNo || o.money.mode) : '') + '</td><td class="hide-s small">' + esc(when(o.at)) + '</td></tr>';
      }).join('') + '</table></div>' : '<p class="muted">No orders.</p>';
    }).catch(fail($('#olist')));
  }
  IN.oq = function (el) { S.filt.q = el.value; clearTimeout(oT); oT = setTimeout(loadOrders, 250); };

  // ----------------------------------------------------------- one order
  V.orderView = function (id) {
    if (!S.order || S.order.id !== id) loading();
    api('GET', '/api/l/orders/' + encodeURIComponent(id)).then(function (o) { S.order = o; S.edit = S.edit || {}; drawOrder(); }).catch(fail($('#app')));
  };
  function reloadOrder(o) { if (o) { S.order = o; drawOrder(); } else V.orderView(S.order.id); }
  function drawOrder() {
    var NL = window.NikoLab || {}; // the print path's helpers (lab7.js)
    var o = S.order, p = o.patient, can = o.can, made = S.justMade === o.id, anyLocked = o.items.some(function (i) { return i.locked; }); S.justMade = null;
    var pst = NL.printState ? NL.printState(o, can.verify, can.approvers) : null;
    var head = '<div class="card"><div class="row" style="justify-content:space-between"><div><h1 style="margin:0">' + esc(p.name) + ' <span class="small muted">' + esc(age(p)) + ' / ' + esc(p.sex || '') + '</span></h1><div class="small"><span class="hn">' + esc(p.hn) + '</span> · <span class="mono"><b>' + esc(o.labNo) + '</b></span> · ' + chip(o.status) + ' ' + (o.priority !== 'routine' ? chip(o.priority, o.priority.toUpperCase()) : '') +
      ' · ' + esc(when(o.at)) + ' · by ' + esc(o.by) + (o.refDoctor && o.refDoctor.name ? ' · Ref. ' + esc(o.refDoctor.name) : '') + (o.client ? ' · Client ' + esc(o.client) : '') + (o.location ? ' · ' + esc(o.location) : '') + '</div>' +
      '<div class="small">' + (o.money ? (o.mmBill ? 'MediMaster bill ' + esc(o.mmBill.billNo || o.mmBill.labNo) + ' (billed and paid in MediMaster; results typed here)' : o.money.billNo ? 'Bill ' + esc(o.money.billNo) + ' · ' + money(o.money.net) : o.money.mode === 'credit' ? 'Client credit · ' + money(o.money.net) + (o.money.invoiceNo ? ' · invoice ' + esc(o.money.invoiceNo) : '') : o.money.mode === 'admission' ? 'On admission ' + esc(o.money.ipNo) + ' · ' + money(o.money.net) : o.money.noBill ? 'No bill (made in Quick Report without billing)' : '<b class="duetxt">Not billed</b> · ' + money(o.money.total)) : '') + (o.clinical ? ' · Notes: ' + esc(o.clinical) : '') + (o.source && o.source.kind !== 'desk' ? ' · from ' + esc(o.source.kind === 'quick-manual' ? 'Quick Report (new report)' : o.source.kind) : '') + '</div></div>' +
      // compact: the print buttons and "Bill now" stay in view; labels, slip, preview, cumulative and cancel are under More
      // the print path (lab7.js): one Print button always in view — Print report, Approve & print, or Print that says why not yet
      '<div class="row o-acts">' + (NL.printButton ? NL.printButton(o.id, pst, 'sm') : anyLocked ? '' : '<button class="btn sm ghost" type="button" data-a="pdf-draft">Preview</button>') + (H.printBtns ? H.printBtns(o) : anyLocked ? '<button class="btn sm blue" type="button" data-a="pdf">Report PDF</button>' : '') +
      (can.reception && o.money && o.money.mode === 'later' && o.status !== 'cancelled' ? '<button class="btn sm" type="button" data-a="bill-later">Bill now</button>' : '') +
      more(['<button class="btn sm ghost" type="button" data-a="labels" data-s="50x25" role="menuitem">Labels 50×25</button><button class="btn sm ghost" type="button" data-a="labels" data-s="38x25" role="menuitem">Labels 38×25</button><button class="btn sm ghost" type="button" data-a="slip" role="menuitem">Request slip</button>',
        '<button class="btn sm ghost" type="button" data-a="pdf-draft" role="menuitem">Preview (draft)</button>', H.printMore ? H.printMore(o) : anyLocked ? '<button class="btn sm ghost" type="button" data-a="pdf-plain" role="menuitem">Plain paper</button>' : '',
        '<a class="btn sm ghost" href="#cum/' + esc(p.hpatientId) + '" role="menuitem">Cumulative report</a>', can.reception && o.status !== 'cancelled' ? '<hr><button class="btn sm red" type="button" data-a="ocancel" role="menuitem">Cancel the order…</button>' : '']) + '</div></div>' +
      (NL.printLine ? NL.printLine(pst) : '') + (H.orderBox ? H.orderBox(o) : '') + (made ? '<div class="alert ok">Order ' + esc(o.labNo) + ' created. Print the tube labels and the slip. <button class="btn sm" type="button" data-a="labels" data-s="50x25">Print labels</button></div>' : '') + '<div id="omsg"></div></div>';
    var samples = '<div class="card"><h2>Samples</h2><div class="tw"><table class="t"><tr><th>Sample ID</th><th>Tube</th><th>Tests</th><th>Status</th><th></th></tr>' + o.samples.map(function (s) {
      var its = o.items.filter(function (i) { return s.items.indexOf(i.id) >= 0 && i.status !== 'cancelled'; });
      return '<tr><td class="mono"><b>' + esc(s.id) + '</b>' + (s.redrawOf ? '<br><span class="small muted">redraw of ' + esc(s.redrawOf) + '</span>' : '') + '</td><td>' + tube(s.container) + esc(s.container || s.specimen) + sampleInfo(s) + '</td><td class="small">' + esc(its.map(function (i) { return i.short || i.code; }).join(', ')) + '</td><td>' + chip(s.status) + (s.collectedAt ? '<br><span class="small muted">' + esc(when(s.collectedAt)) + '</span>' : '') + (s.rejected ? '<br><span class="small duetxt">' + esc(s.rejected.reason) + '</span>' : '') + '</td><td class="row">' + sampleBtns(s) + '</td></tr>';
    }).join('') + '</table></div></div>';
    var items = o.items.map(drawItem).join('');
    var resulted = o.items.filter(function (i) { return i.status === 'resulted' && !(H.skipVerify && H.skipVerify(i)); }); // a test on hold waits (lab9.js)
    var verify = can.verify && resulted.length ? '<div class="card" id="vbox"><h2>Verify</h2>' + resulted.map(function (i) { return '<label class="row"><input type="checkbox" data-c="vsel" value="' + esc(i.id) + '" checked> ' + esc(i.name) + (i.completedBy ? ' <span class="small muted">completed by ' + esc(i.completedBy) + '</span>' : '') + ((i.critical || []).length && !i.criticalNote ? ' <span class="flag HH">critical — note needed</span>' : '') + '</label>'; }).join('') +
      '<label class="f">Pathologist’s comment (optional)<textarea class="inp" data-c="vcomment" maxlength="600">' + esc(o.verifierComment || '') + '</textarea></label><div class="msg" id="vmsg"></div><button class="btn green" type="button" data-a="verify">Verify selected</button></div>' : '';
    var anyDone = o.items.some(function (i) { return i.locked; });
    var send = anyDone ? '<div class="card"><h2>Send the report</h2>' + (o.report.needsResend ? '<div class="alert warn">The report was amended after it was sent — send it again.</div>' : '') +
      '<div class="row">' + [['account', 'Website account'], ['whatsapp', 'WhatsApp'], ['sms', 'SMS'], ['email', 'Email'], ['doctor', 'Referring doctor'], ['client', 'Client centre']].map(function (c) { return '<label class="row small"><input type="checkbox" data-c="sch" value="' + c[0] + '"' + (/account|whatsapp/.test(c[0]) ? ' checked' : '') + '> ' + c[1] + '</label>'; }).join(' ') + '</div>' +
      '<div class="grid g2" style="margin-top:6px"><label class="f">Mobile<input class="inp" data-c="sphone" value="' + esc(p.phone || '') + '"></label><label class="f">Email<input class="inp" data-c="semail" type="email"></label></div><div class="msg" id="smsg"></div><div class="row"><button class="btn blue" type="button" data-a="send">Send</button><button class="btn ghost" type="button" data-a="copylink">Copy secure link</button></div>' +
      (o.report.dispatch.length ? '<details style="margin-top:8px"><summary>Sent ' + o.report.dispatch.length + ' time(s) · downloads ' + o.report.downloads + '</summary><table class="t small">' + o.report.dispatch.map(function (d) { return '<tr><td>' + esc(when(d.at)) + '</td><td>' + esc(d.channel) + '</td><td>' + esc(d.to) + '</td><td>' + (d.ok ? '✓' : '✗') + ' ' + esc(d.note || '') + '</td><td>' + esc(d.by) + '</td></tr>'; }).join('') + '</table></details>' : '') + (o.report.verifyUrl ? '<p class="small muted">Verification page: <a href="' + esc(o.report.verifyUrl) + '" target="_blank" rel="noopener">' + esc(o.report.verifyUrl) + '</a></p>' : '') + '</div>' : '';
    var hist = '<div class="card"><details><summary>History (' + o.history.length + ')</summary><table class="t small">' + o.history.slice().reverse().map(function (h) { return '<tr><td>' + esc(when(h.at)) + '</td><td>' + esc(h.by) + '</td><td>' + esc(h.action) + '</td></tr>'; }).join('') + '</table></details></div>';
    app(head + '<div class="split"><div>' + items + '</div><div>' + verify + send + samples + hist + '</div></div>');
    o.items.forEach(function (i) { if (!i.locked || (S.edit[i.id] && S.edit[i.id].amend)) liveCalc(i.id); });
    if (S.focusItem) { var el = $('[data-item="' + S.focusItem + '"] input'); if (el) el.focus(); S.focusItem = null; }
  }
  function sampleBtns(s) {
    var b = '';
    if (s.status === 'ordered' && has('phlebotomy')) b += '<button class="btn sm" type="button" data-a="s-collect" data-id="' + esc(s.id) + '">Collect</button>';
    if ((s.status === 'collected' || s.status === 'ordered') && (has('technician') || has('phlebotomy') || has('reception'))) b += '<button class="btn sm blue" type="button" data-a="s-receive" data-id="' + esc(s.id) + '">Receive</button>';
    if ((s.status === 'collected' || s.status === 'received') && (has('technician') || has('phlebotomy') || has('verifier'))) b += '<select class="inp" style="max-width:150px" data-c="rej" data-id="' + esc(s.id) + '">' + opt('', 'Reject…') + S.meta.rejectReasons.map(function (r) { return opt(r, r); }).join('') + '</select>';
    return b;
  }
  // result grid for one test
  function drawItem(i) {
    var ed = S.edit[i.id] || {}, editing = !i.locked || ed.amend, canEnter = S.order.can.enter && i.status !== 'cancelled' && ['ordered'].indexOf(i.status) < 0;
    var head = '<h3>' + esc(i.name) + ' ' + chip(i.status) + (i.panelName ? ' <span class="small muted">' + esc(i.panelName) + '</span>' : '') + (i.outsource ? ' ' + chip('outsourced', 'outsource: ' + (i.outsource.partnerName || i.outsource.status)) : '') + '</h3>' +
      (i.completedBy ? '<div class="small muted">Completed by ' + esc(i.completedBy) + (i.verifiedBy ? ' · verified by ' + esc(i.verifiedBy) + ' ' + esc(when(i.verifiedAt)) : '') + (i.qcWarning ? ' · <span class="duetxt">QC: ' + esc(i.qcWarning) + '</span>' : '') + '</div>' : '');
    var body = '';
    if (i.layout === 'table') {
      var grp = '', extra = H.rowHead ? H.rowHead(i) : '', ncol = extra ? 7 : 6;
      body = '<div class="tw"><table class="rg" data-item="' + esc(i.id) + '"><tr><th>Parameter</th><th>Result</th><th></th><th class="hide-s">Unit</th><th>Range</th><th class="hide-s">Previous</th>' + extra + '</tr>' + i.params.filter(function (pp) { return !pp.hidden; }).map(function (pp) {
        var r = i.results[pp.code] || {}, v = ed.values && ed.values[pp.code] !== undefined ? ed.values[pp.code] : r.v || '';
        var g = pp.group && pp.group !== grp ? (grp = pp.group, '<tr class="grp"><td colspan="' + ncol + '">' + esc(pp.group) + '</td></tr>') : '';
        var input = !editing || !canEnter ? '<b class="' + (r.flag ? 'flag ' + esc(r.flag) : '') + '">' + esc(r.v || '') + '</b>' :
          pp.type === 'choice' ? '<select data-c="rv" data-code="' + esc(pp.code) + '">' + opt('', '') + pp.choices.map(function (c) { return opt(c, c, v); }).join('') + '</select>' :
          '<input data-c="rv" data-code="' + esc(pp.code) + '" value="' + esc(v) + '"' + (pp.type === 'formula' ? ' readonly tabindex="-1" title="Worked out: ' + esc(pp.formula) + '"' : pp.type === 'num' ? ' inputmode="decimal"' : '') + ' autocomplete="off">';
        var prev = pp.prev ? esc(pp.prev.value) + ' <span class="small muted">' + esc(bs(npDay(pp.prev.at))) + '</span>' + (r.delta && r.delta.fail ? ' <span class="flag H" title="Delta check">Δ ' + esc(Math.round(r.delta.change)) + '%</span>' : '') + (pp.trend ? spark(pp.trend) : '') : '';
        return g + '<tr data-code="' + esc(pp.code) + '" class="' + (LIS.isCritical(r.flag) ? 'cr' : r.flag ? 'ab' : '') + (H.rowOff && H.rowOff(i, pp) ? ' rc-off' : '') + '"><td>' + esc(pp.name) + (pp.reviewNeeded ? ' <span class="chip urgent" title="Starter range — the pathologist must review it">review</span>' : '') + '</td><td>' + input + '</td><td class="fl"><span class="flag ' + esc(r.flag || '') + '">' + esc(r.flag || '') + '</span></td><td class="hide-s small">' + esc(pp.unit) + '</td><td class="small rng">' + esc(r.range || pp.range) + '</td><td class="hide-s small">' + prev + '</td>' + (extra ? H.rowCell(i, pp) : '') + '</tr>';
      }).join('') + '</table></div>';
    } else if (i.layout === 'culture') body = drawCulture(i, editing && canEnter);
    else body = drawNarr(i, editing && canEnter);
    if (editing && canEnter) {
      body += '<label class="f" style="margin-top:6px">Note on this test<span class="row"><textarea class="inp note" data-c="rremark" maxlength="800" style="flex:1">' + esc(ed.remark !== undefined ? ed.remark : i.remark || '') + '</textarea><select class="inp" style="max-width:160px" data-c="canned">' + opt('', 'Add a comment…') + S.meta.canned.map(function (c) { return opt(c, c.slice(0, 60)); }).join('') + '</select></span></label>' +
        (ed.amend ? '<label class="f">Reason for the amendment<input class="inp" data-c="areason" maxlength="300"></label>' : '') +
        '<div class="msg" data-msg="' + esc(i.id) + '"></div><div class="row">' + (ed.amend ? '<button class="btn red" type="button" data-a="ramend" data-id="' + esc(i.id) + '">Save amendment</button><button class="btn ghost sm" type="button" data-a="rcancelamend" data-id="' + esc(i.id) + '">Cancel</button>' :
          (S.order.can.verify && (window.NikoLab || {}).approvePrint ? '<button class="btn green" type="button" data-a="rprint" data-id="' + esc(i.id) + '" title="Save this test as complete, approve the entered results of the order and print">Save &amp; print</button><button class="btn ghost" type="button" data-a="rcomplete" data-id="' + esc(i.id) + '">Save &amp; complete</button>' :
            '<button class="btn green" type="button" data-a="rcomplete" data-id="' + esc(i.id) + '">Save &amp; complete</button>') + '<button class="btn ghost" type="button" data-a="rsave" data-id="' + esc(i.id) + '">Save</button>') +
        '<label class="btn link sm" style="cursor:pointer" title="Attach a file (PDF or picture) to this test">Attach file<input type="file" accept="application/pdf,image/*" data-c="rfile" data-id="' + esc(i.id) + '" hidden></label></div>';
    } else if (!canEnter && !i.locked && i.status !== 'cancelled') body += '<p class="small muted">' + (i.status === 'ordered' ? 'Waiting for the sample.' : 'Results are entered by technicians.') + '</p>';
    if (i.remark && !(editing && canEnter)) body += '<p class="small">Note: ' + esc(i.remark) + '</p>';
    if ((i.critical || []).length) body += i.criticalNote ? '<div class="alert">Critical value informed to <b>' + esc(i.criticalNote.to) + '</b> at ' + esc(when(i.criticalNote.at)) + ' (' + esc(i.criticalNote.by) + ')</div>' :
      '<form class="alert err" data-form="crit" data-id="' + esc(i.id) + '"><b>Critical value: ' + esc(i.critical.map(function (c) { return c.name + ' ' + c.value; }).join(', ')) + '.</b> Tell the doctor / ward now and record it:<div class="grid g3" style="margin-top:6px"><input class="inp" name="to" placeholder="Told to (name, role)" required><input class="inp" name="note" placeholder="Read back / note"><button class="btn sm" type="submit">Record</button></div></form>';
    if (H.itemTools) body += H.itemTools(i, editing && canEnter);
    if (i.files && i.files.length) body += '<p class="small">Files: ' + i.files.map(function (f) { return '<a href="/api/l/orders/' + esc(S.order.id) + '/items/' + esc(i.id) + '/files/' + esc(f.file) + '" target="_blank" rel="noopener">' + esc(f.name) + '</a>'; }).join(', ') + '</p>';
    if (i.locked && S.order.can.verify && !ed.amend) body += '<button class="btn sm ghost" type="button" data-a="ramendstart" data-id="' + esc(i.id) + '">Amend…</button>';
    if ((i.amendments || []).length) body += '<details class="small"><summary>Amended ' + i.amendments.length + '×</summary>' + i.amendments.map(function (m) { return '<div>' + esc(when(m.at)) + ' · ' + esc(m.by) + ': ' + esc(m.reason) + ' — before: ' + esc(Object.keys(m.old.results || {}).map(function (k) { return k + ' ' + m.old.results[k].v; }).join(', ')) + '</div>'; }).join('') + '</details>';
    return '<div class="item' + (i.locked ? ' locked' : '') + '" id="it-' + esc(i.id) + '">' + head + body + '</div>';
  }
  function spark(tr) {
    var vs = tr.map(function (x) { return x.v; }), lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs); if (hi === lo) { hi += 1; lo -= 1; }
    var pts = vs.map(function (v, k) { return (k * 66 / (vs.length - 1) + 2).toFixed(1) + ',' + (18 - (v - lo) / (hi - lo) * 16).toFixed(1); }).join(' ');
    return '<svg class="spark" viewBox="0 0 70 20" aria-label="Last ' + vs.length + ' values: ' + esc(vs.join(', ')) + '"><polyline fill="none" stroke="#1a5bb0" stroke-width="1.5" points="' + pts + '"/></svg>';
  }
  function drawCulture(i, edit) {
    var c = (S.edit[i.id] && S.edit[i.id].culture) || i.culture || { growth: '', organisms: [] };
    if (!edit) return '<p><b>' + esc(c.growth || '—') + '</b>' + (c.organisms || []).map(function (g) { return '<br>' + esc(g.name) + (g.count ? ' (' + esc(g.count) + ')' : '') + ': ' + g.abx.map(function (a) { return esc(a.name) + ' ' + a.sir; }).join(', '); }).join('') + (c.comment ? '<br><span class="small">' + esc(c.comment) + '</span>' : '') + '</p>';
    // the incubation offered in the box is saved (and printed) as it stands, also when nobody types in the box
    if (!c.incubation && !c.growth) c.incubation = '48 hrs. of incubation at 37 °C';
    S.edit[i.id] = S.edit[i.id] || {}; S.edit[i.id].culture = c;
    var org = c.organisms || [];
    return '<div class="grid g3" data-cul="' + esc(i.id) + '"><label class="f">Specimen<input class="inp" data-c="cu" data-k="specimen" value="' + esc(c.specimen || i.specimen || '') + '"></label><label class="f">Incubation<input class="inp" data-c="cu" data-k="incubation" value="' + esc(c.incubation || '') + '"></label><label class="f">Result<select class="inp" data-c="cu" data-k="growth">' + ['', 'No growth', 'Growth', 'Mixed growth', 'Contaminants'].map(function (g) { return opt(g, g || '—', c.growth); }).join('') + '</select></label></div>' +
      (c.growth === 'Growth' ? org.concat(org.length < 3 ? [{ name: '', count: '', abx: [] }] : []).map(function (g, gi) {
        return '<div class="item" style="margin-top:8px"><div class="grid g3"><label class="f">Organism ' + (gi + 1) + '<input class="inp" data-c="cuo" data-g="' + gi + '" data-k="name" value="' + esc(g.name) + '" list="orgs"></label><label class="f">Colony count<input class="inp" data-c="cuo" data-g="' + gi + '" data-k="count" value="' + esc(g.count) + '" placeholder="e.g. >10^5 CFU/mL"></label><label class="f">Antibiotic panel<select class="inp" data-c="cupanel" data-g="' + gi + '">' + opt('', 'Load a panel…') + S.meta.antibiotics.map(function (a) { return opt(a.id, a.name); }).join('') + '</select></label></div>' +
          (g.abx.length ? '<table class="rg"><tr><th>Antibiotic</th><th>S / I / R</th><th>Zone mm / MIC</th></tr>' + g.abx.map(function (a, ai) { return '<tr><td>' + esc(a.name) + '</td><td><select data-c="cuabx" data-g="' + gi + '" data-ai="' + ai + '" data-k="sir">' + opt('', '—', a.sir) + opt('S', 'S', a.sir) + opt('I', 'I', a.sir) + opt('R', 'R', a.sir) + '</select></td><td><input data-c="cuabx" data-g="' + gi + '" data-ai="' + ai + '" data-k="zone" value="' + esc(a.zone || '') + '"></td></tr>'; }).join('') + '</table>' : '') + '</div>';
      }).join('') + '<datalist id="orgs">' + ['Escherichia coli', 'Klebsiella pneumoniae', 'Staphylococcus aureus', 'Pseudomonas aeruginosa', 'Enterococcus faecalis', 'Proteus mirabilis', 'Acinetobacter baumannii', 'Citrobacter spp.', 'Salmonella Typhi', 'Candida spp.', 'Coagulase-negative staphylococci', 'Streptococcus pyogenes'].map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist>' : '') +
      '<label class="f">Comment<input class="inp" data-c="cu" data-k="comment" value="' + esc(c.comment || '') + '"></label>';
  }
  function drawNarr(i, edit) {
    var n = (S.edit[i.id] && S.edit[i.id].narrative) || i.narrative || {};
    if (!edit) return '<p class="small">' + (n.gross ? '<b>Gross:</b> ' + esc(n.gross) + '<br>' : '') + (n.micro ? '<b>Microscopy:</b> ' + esc(n.micro) + '<br>' : '') + '<b>Impression:</b> ' + esc(n.impression || '—') + '</p>';
    S.edit[i.id] = S.edit[i.id] || {}; S.edit[i.id].narrative = n;
    var keys = Object.keys(S.meta.narrative || {});
    return '<div class="row"><select class="inp" style="max-width:240px" data-c="ntpl" data-id="' + esc(i.id) + '">' + opt('', 'Load a template…') + keys.map(function (k) { return opt(k, k.toUpperCase(), n.template); }).join('') + '</select></div>' +
      [['gross', 'Specimen / gross'], ['micro', 'Microscopy'], ['impression', 'Impression / diagnosis']].map(function (x) { return '<label class="f">' + x[1] + '<textarea class="inp" data-c="nv" data-k="' + x[0] + '" rows="' + (x[0] === 'micro' ? 5 : 3) + '">' + esc(n[x[0]] || '') + '</textarea></label>'; }).join('');
  }
  // live flags and formulas while typing (the server works them out again on save)
  function liveCalc(itemId) {
    var i = S.order.items.filter(function (x) { return x.id === itemId; })[0], tbl = $('table.rg[data-item="' + itemId + '"]'); if (!i || !tbl || i.layout !== 'table') return;
    var p = S.order.patient, vars = { AGE: p.ageDays != null ? p.ageDays / 365.25 : null, FEMALE: /^f/i.test(p.sex || '') ? 1 : 0, MALE: /^m/i.test(p.sex || '') ? 1 : 0 };
    S.order.items.forEach(function (x) { if (x.id !== itemId) Object.keys(x.results || {}).forEach(function (k) { var nn = LIS.num(x.results[k].v); if (nn != null) vars[k] = nn; }); });
    $$('[data-c=rv]', tbl).forEach(function (el) { var nn = LIS.num(el.value); if (nn != null) vars[el.getAttribute('data-code')] = nn; });
    i.params.forEach(function (pp) {
      var row = $('tr[data-code="' + pp.code + '"]', tbl); if (!row) return;
      var el = $('[data-c=rv]', row);
      if (pp.type === 'formula' && el) { var r = LIS.evalFormula(pp.formula, vars); el.value = r.value != null ? LIS.fmtNum(r.value, pp.dec) : ''; if (r.value != null) vars[pp.code] = Number(el.value); }
      if (!el) return;
      var f = el.value === '' ? '' : LIS.flagOf({ type: pp.type, critLow: pp.critLow, critHigh: pp.critHigh, normal: pp.normal }, el.value, pp.low === '' && pp.high === '' ? null : { low: pp.low, high: pp.high });
      $('.fl', row).innerHTML = '<span class="flag ' + esc(f) + '">' + esc(f) + '</span>';
      row.className = LIS.isCritical(f) ? 'cr' : f ? 'ab' : '';
    });
  }
  function collectEdits(id) {
    var i = S.order.items.filter(function (x) { return x.id === id; })[0], b = { values: {} };
    var tbl = $('table.rg[data-item="' + id + '"]');
    if (tbl) $$('[data-c=rv]', tbl).forEach(function (el) { var pp = i.params.filter(function (x) { return x.code === el.getAttribute('data-code'); })[0]; if (pp && pp.type !== 'formula') b.values[pp.code] = el.value.trim(); });
    var box = $('#it-' + id), rm = box && $('[data-c=rremark]', box); if (rm) b.remark = rm.value;
    var ed = S.edit[id] || {};
    if (i.layout === 'culture') b.culture = ed.culture;
    if (i.layout === 'narrative') b.narrative = ed.narrative;
    return b;
  }
  function saveItem(id, complete, print) {
    var NL = window.NikoLab || {};
    var b = collectEdits(id); b.complete = complete;
    var m = $('[data-msg="' + id + '"]'), oid = S.order.id;
    // Save & print: the print window is opened at the click when there is no Print options panel (pop-up blockers)
    var w = print && window.NikoFeatures && !window.NikoFeatures.on('labPrintOpts') ? window.open('', '_blank') : null;
    api('POST', '/api/l/orders/' + oid + '/items/' + id + '/results', b).then(function (j) {
      delete S.edit[id];
      if (j.needsCriticalNote) S.focusCrit = id;
      if (!print || j.needsCriticalNote) { if (w) w.close(); if (print) flash(m, 'Saved. Record who was told about the critical value, then Approve & print.'); return V.orderView(oid); }
      return api('POST', '/api/l/orders/' + oid + '/approve-print', {}).then(function (r) {
        if (r.printable) NL.printPdf(oid, w); else if (w) w.close();
        reloadOrder(r.order);
        if (NL.printSay) NL.printSay({ kind: r.printable && !r.errors.length ? 'ok' : 'warn', title: r.printable ? 'Saved and approved — the report is opening to print.' : 'Saved, not printed.', lines: (r.verified.length ? ['Approved: ' + r.verified.join(', ') + '.'] : []).concat(r.errors.map(function (e) { return 'Not approved: ' + e; }), r.warnings.map(function (e) { return 'QC warning: ' + e; })) });
      });
    }).catch(function (e) { if (w) w.close(); fail(m)(e); });
  }
  A.rprint = function (el) { saveItem(el.getAttribute('data-id'), true, true); };
  A.rsave = function (el) { saveItem(el.getAttribute('data-id'), false); };
  A.rcomplete = function (el) { saveItem(el.getAttribute('data-id'), true); };
  A.ramendstart = function (el) { S.edit[el.getAttribute('data-id')] = { amend: true }; drawOrder(); };
  A.rcancelamend = function (el) { delete S.edit[el.getAttribute('data-id')]; drawOrder(); };
  A.ramend = function (el) {
    var id = el.getAttribute('data-id'), b = collectEdits(id), box = $('#it-' + id); b.reason = $('[data-c=areason]', box).value;
    api('POST', '/api/l/orders/' + S.order.id + '/items/' + id + '/amend', b).then(function (j) { delete S.edit[id]; reloadOrder(j.order); }).catch(fail($('[data-msg="' + id + '"]')));
  };
  F.crit = function (f) {
    api('POST', '/api/l/orders/' + S.order.id + '/items/' + f.getAttribute('data-id') + '/critical', { to: f.to.value, note: f.note.value }).then(function () { V.orderView(S.order.id); }).catch(fail());
  };
  A.verify = function (el) {
    var ids = $$('[data-c=vsel]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
    el.disabled = true;
    api('POST', '/api/l/orders/' + S.order.id + '/verify', { itemIds: ids, comment: ($('[data-c=vcomment]') || {}).value }).then(function (j) {
      S.order = j.order; drawOrder();
      var msg = 'Verified: ' + j.verified.join(', ') + (j.errors.length ? '. Not verified: ' + j.errors.join('; ') : '') + (j.warnings.length ? '. QC warning: ' + j.warnings.join('; ') : '');
      flash($('#omsg'), msg, j.errors.length || j.warnings.length ? 'warn' : 'ok');
    }).catch(function (e) { el.disabled = false; fail($('#vmsg'))(e); });
  };
  A.send = function (el) {
    var ch = $$('[data-c=sch]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
    if (!ch.length) return flash($('#smsg'), 'Choose where to send it');
    el.disabled = true;
    api('POST', '/api/l/orders/' + S.order.id + '/send', { channels: ch, phone: $('[data-c=sphone]').value, email: $('[data-c=semail]').value }).then(function (j) {
      el.disabled = false;
      var wa = j.results.filter(function (r) { return r.waUrl; });
      $('#smsg').innerHTML = '<div class="alert ' + (j.results.every(function (r) { return r.ok; }) ? 'ok' : 'warn') + '">' + j.results.map(function (r) { return esc(r.channel) + ': ' + (r.ok ? 'done' : 'not sent') + (r.note ? ' (' + esc(r.note) + ')' : ''); }).join(' · ') + '</div>' +
        wa.map(function (r) { return '<a class="btn green" href="' + esc(r.waUrl) + '" target="_blank" rel="noopener">Open WhatsApp → ' + esc(r.to) + '</a> '; }).join('');
      api('GET', '/api/l/orders/' + S.order.id).then(function (o) { S.order = o; });
    }).catch(function (e) { el.disabled = false; fail($('#smsg'))(e); });
  };
  A.copylink = function () {
    api('POST', '/api/l/orders/' + S.order.id + '/link', {}).then(function (j) {
      var done = function () { flash($('#smsg'), 'Link copied (valid till ' + bs(npDay(j.expires)) + '): ' + j.url, 'ok'); };
      if (navigator.clipboard) navigator.clipboard.writeText(j.url).then(done, done); else done();
    }).catch(fail($('#smsg')));
  };
  A.labels = function (el) { openPdf('/api/l/orders/' + S.order.id + '/labels?size=' + el.getAttribute('data-s')); };
  // Print (the lab's print design: the pre-printed pad, no hospital header) or view (always the letterhead)
  var withDesign = function (u) { return H.withDesign ? H.withDesign(u) : u + (u.indexOf('?') >= 0 ? '&' : '?') + 'print=1'; };
  A['pdf-draft'] = function () { openPdf('/api/l/orders/' + S.order.id + '/pdf?draft=1'); };
  A.pdf = function () { openPdf(withDesign('/api/l/orders/' + S.order.id + '/pdf')); };
  A['pdf-view'] = function () { openPdf('/api/l/orders/' + S.order.id + '/pdf'); };
  A['pdf-plain'] = function () { openPdf('/api/l/orders/' + S.order.id + '/pdf?print=1&lh=0'); };
  A.slip = function () {
    var o = S.order, h = S.me.hospital, live = o.items.filter(function (i) { return i.status !== 'cancelled'; });
    var tat = Math.max.apply(null, live.map(function (i) { return i.tat || 24; }));
    printHtml('<div class="lslip pp"><h2>' + esc(h.name) + '</h2><div style="text-align:center">' + esc(h.address) + (h.phone ? ' · ' + esc(h.phone) : '') + '<br><b>LAB REQUEST</b></div>' + C39.code39Svg(o.labNo) + '<div style="text-align:center"><b>' + esc(o.labNo) + '</b></div><hr>' +
      '<table><tr><td>Patient</td><td><b>' + esc(o.patient.name) + '</b></td></tr><tr><td>Age / Sex</td><td>' + esc(age(o.patient)) + ' / ' + esc(o.patient.sex || '') + '</td></tr><tr><td>NH no.</td><td>' + esc(o.patient.hn) + '</td></tr><tr><td>Date</td><td>' + esc(when(o.at)) + '</td></tr>' + (o.refDoctor && o.refDoctor.name ? '<tr><td>Ref.</td><td>' + esc(o.refDoctor.name) + '</td></tr>' : '') + '</table><hr>' +
      '<table>' + live.map(function (i) { return '<tr><td>' + esc(i.name) + '</td><td>' + (i.price ? money(i.price) : '') + '</td></tr>'; }).join('') + (o.money ? '<tr><td><b>' + (o.money.billNo ? 'Bill ' + esc(o.money.billNo) : esc(o.money.mode)) + '</b></td><td><b>' + money(o.money.net) + '</b></td></tr>' : '') + '</table><hr>' +
      '<div>Samples: ' + esc(o.samples.filter(function (s) { return s.status !== 'cancelled'; }).map(function (s) { return s.id.split('-').pop() + ' ' + (s.container || s.specimen); }).join(' · ')) + '</div><div>Report expected: about ' + esc(tat) + ' hours after collection.</div><div class="small">Results also on your account at our website and by WhatsApp.</div></div>');
  };
  // MediMaster's Collect Sample dialog: quantity, how many labels to print, remarks per tube; then collect / receive
  // (the scan box on Sample Collection stays one step: scan = collected / received, no dialog).
  function sampleInfo(s) {
    var bits = [];
    if (s.qty) bits.push('qty ' + s.qty);
    if (s.labels > 1) bits.push(s.labels + ' labels');
    return bits.length || s.remarks ? '<br><span class="small muted">' + esc(bits.join(' · ')) + (s.remarks ? (bits.length ? ' · ' : '') + '<i>' + esc(s.remarks) + '</i>' : '') + '</span>' : '';
  }
  function sampleOf(id) {
    if (S.order && S.view === 'ord') { var x = S.order.samples.filter(function (s) { return s.id === id; })[0]; if (x) return Object.assign({ orderId: S.order.id }, x); }
    return (S.slist || []).filter(function (s) { return s.id === id; })[0] || { id: id };
  }
  var DLG = { act: '', s: null, back: null };
  function closeDlg() { var d = $('#lDlg'); if (d) d.remove(); if (DLG.back && DLG.back.focus) DLG.back.focus(); DLG.s = null; }
  function sampleDlg(id, act, from) {
    var s = sampleOf(id), verb = { collect: 'Collect sample', receive: 'Receive sample', details: 'Sample details' }[act];
    closeDlg(); DLG = { act: act, s: s, back: from || null };
    var d = document.createElement('div'); d.id = 'lDlg'; d.className = 'lmodal';
    d.innerHTML = '<form class="card lmodal-box" data-form="s-dlg" role="dialog" aria-modal="true" aria-labelledby="lDlgT" autocomplete="off"><h2 id="lDlgT">' + esc(verb) + ' <span class="mono">' + esc(s.id) + '</span></h2>' +
      (s.container || s.specimen ? '<p class="small muted" style="margin:0 0 8px">' + tube(s.container) + esc(s.container || s.specimen) + (s.tests ? ' · ' + esc(s.tests.join(', ')) : '') + '</p>' : '') +
      '<div class="grid g2"><label class="f">Quantity<input class="inp" name="qty" maxlength="30" value="' + esc(s.qty || '') + '" placeholder="e.g. 3 mL, 2 tubes"></label>' +
      '<label class="f">Labels to print<input class="inp" name="labels" inputmode="numeric" maxlength="2" value="' + esc(s.labels || 1) + '"></label></div>' +
      '<label class="f">Remarks<input class="inp" name="remarks" maxlength="200" value="' + esc(s.remarks || '') + '" placeholder="e.g. haemolysed slightly, collected from left arm"></label>' +
      '<label class="row small"><input type="checkbox" name="print"' + (act === 'collect' ? ' checked' : '') + '> Print the labels now</label>' +
      '<div class="msg"></div><div class="row"><button class="btn ' + (act === 'receive' ? 'blue' : '') + '" type="submit">' + esc(act === 'details' ? 'Save' : act === 'collect' ? 'Collect' : 'Receive') + '</button><button class="btn ghost" type="button" data-a="s-dlg-close">Cancel</button></div></form>';
    document.body.appendChild(d);
    var q = $('#lDlg [name=qty]'); if (q) q.focus();
  }
  A['s-dlg-close'] = closeDlg;
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('#lDlg')) { e.preventDefault(); closeDlg(); } });
  document.addEventListener('click', function (e) { if (e.target && e.target.id === 'lDlg') closeDlg(); });
  F['s-dlg'] = function (f) {
    var s = DLG.s, act = DLG.act; if (!s) return;
    var b = { qty: f.qty.value.trim(), labels: f.labels.value.trim() || '1', remarks: f.remarks.value.trim() }, pr = f.print.checked;
    if (!/^([1-9]|10)$/.test(b.labels)) return flash($('.msg', f), 'Labels to print: 1 to 10');
    api('POST', '/api/l/samples/' + encodeURIComponent(s.id) + '/' + act, b).then(function (j) {
      var oid = s.orderId || (j.order && j.order.id);
      closeDlg();
      if (pr && oid) openPdf('/api/l/orders/' + oid + '/labels?samples=' + encodeURIComponent(s.id));
      if (S.view === 'ord') V.orderView(S.order.id); else if (S.view === 'samples') V.samples([S.sub.samples || 'ordered']);
    }).catch(fail($('.msg', f)));
  };
  A['s-collect'] = function (el) { sampleDlg(el.getAttribute('data-id'), 'collect', el); };
  A['s-receive'] = function (el) { sampleDlg(el.getAttribute('data-id'), 'receive', el); };
  A['s-details'] = function (el) { sampleDlg(el.getAttribute('data-id'), 'details', el); };
  function sampleAct(id, act, b, after) {
    return api('POST', '/api/l/samples/' + encodeURIComponent(id) + '/' + act, b).then(function (j) {
      if (after) return after(j);
      if (S.view === 'ord') V.orderView(S.order.id); else if (S.view === 'samples') V.samples([S.sub.samples || 'ordered']);
      if (j.redraw) alert('Rejected. Redraw sample ' + j.redraw + ' is on the phlebotomy list — print its label.');
    }).catch(fail());
  }
  A.ocancel = function () {
    var reason = prompt('Reason for cancelling the whole order (verified tests cannot be cancelled):'); if (!reason) return;
    api('POST', '/api/l/orders/' + S.order.id + '/cancel', { reason: reason }).then(function (j) { reloadOrder(j.order); if (j.billNote) flash($('#omsg'), j.billNote, 'warn'); }).catch(fail($('#omsg')));
  };
  A['bill-later'] = function () {
    var o = S.order, mode = prompt('Bill as: cash, credit (client) or admission', o.clientId ? 'credit' : 'cash'); if (!mode) return;
    var b = { mode: mode.trim().toLowerCase() };
    if (b.mode === 'cash') { var paid = prompt('Amount paid now (Rs) — leave empty to keep it as due', String(o.money.total)); if (paid) b.payments = [{ mode: 'cash', amount: Number(paid) }]; }
    api('POST', '/api/l/orders/' + o.id + '/bill', b).then(function (j) { reloadOrder(j.order); }).catch(fail($('#omsg')));
  };

  // -------------------------------------------------------------- samples
  V.samples = function (parts) {
    var st = (parts && parts[0]) || S.sub.samples || 'ordered'; S.sub.samples = st;
    loading();
    api('GET', '/api/l/samples?status=' + st).then(function (list) {
      S.slist = list;
      var groups = {}; list.forEach(function (s) { var k = s.location || s.collection; (groups[k] = groups[k] || []).push(s); });
      app('<h1>Samples</h1><div class="tabs2">' + [['ordered', 'To collect'], ['collected', 'Collected — to receive'], ['received', 'In the lab'], ['rejected', 'Rejected']].map(function (x) { return '<button type="button" data-go="samples/' + x[0] + '"' + (x[0] === st ? ' aria-current="page"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>' +
        '<div class="card"><form class="row" data-form="sscan"><input class="inp search" name="code" style="max-width:420px" placeholder="Scan the tube barcode → ' + (st === 'ordered' ? 'collected' : 'received') + '" autocomplete="off" id="sscan"><button class="btn blue" type="submit">' + (st === 'ordered' ? 'Collect' : 'Receive') + '</button></form><div id="ssmsg"></div></div>' +
        (list.length ? Object.keys(groups).map(function (g) {
          return '<div class="card"><h2>' + esc(g) + ' <span class="chip">' + groups[g].length + '</span></h2>' + groups[g].map(function (s) {
            return '<div class="res"><div>' + (s.priority !== 'routine' ? chip(s.priority, s.priority.toUpperCase()) + ' ' : '') + '<span class="mono"><b>' + esc(s.id) + '</b></span> ' + tube(s.container) + esc(s.container || s.specimen) + (s.redrawOf ? ' ' + chip('urgent', 'redraw') : '') + sampleInfo(s) + '<br><b>' + esc(s.patient.name) + '</b> ' + esc(age(s.patient)) + '/' + esc(sx(s.patient)) + ' · ' + esc(s.patient.hn) + (s.patient.phone ? ' · <a href="tel:' + esc(s.patient.phone) + '">' + esc(s.patient.phone) + '</a>' : '') + '<br><span class="small">' + esc(s.tests.join(', ')) + (s.fasting === 'yes' ? ' · fasting' : '') + ' · ordered ' + esc(when(s.at)) + '</span></div><div class="qacts">' +
              (s.status === 'ordered' && has('phlebotomy') ? '<button class="btn sm" type="button" data-a="s-collect" data-id="' + esc(s.id) + '">Collect</button>' : '') + (s.status !== 'received' && s.status !== 'rejected' ? '<button class="btn sm blue" type="button" data-a="s-receive" data-id="' + esc(s.id) + '">Receive</button>' : '') +
              (s.status === 'received' ? '<button class="btn sm ghost" type="button" data-a="s-details" data-id="' + esc(s.id) + '">Details</button>' : '') +
              '<button class="btn sm ghost" type="button" data-a="s-label" data-id="' + esc(s.orderId) + '" data-s="' + esc(s.id) + '">Label</button><button class="btn sm ghost" type="button" data-go="ord/' + esc(s.orderId) + '">Order</button></div></div>';
          }).join('') + '</div>';
        }).join('') : '<p class="muted">Nothing here.</p>'));
      var sc = $('#sscan'); if (sc) sc.focus();
    }).catch(fail($('#app')));
  };
  F.sscan = function (f) {
    var code = f.code.value.trim().toUpperCase(); f.code.value = ''; if (!code) return;
    var act = S.sub.samples === 'ordered' ? 'collect' : 'receive';
    sampleAct(code, act, {}, function () { flash($('#ssmsg'), code + ' ' + (act === 'collect' ? 'collected' : 'received') + ' ✓', 'ok'); setTimeout(function () { V.samples([S.sub.samples]); }, 700); });
  };
  A['s-label'] = function (el) { openPdf('/api/l/orders/' + el.getAttribute('data-id') + '/labels?samples=' + encodeURIComponent(el.getAttribute('data-s'))); };

  // ------------------------------------------------------------ worklists
  function worklist(title, status, extra) {
    var f = S.filt;
    app('<h1>' + title + '</h1><div class="card row"><select class="inp" style="max-width:200px" data-c="wdept">' + opt('', 'All departments', f.wdept) + S.meta.departments.map(function (d) { return opt(d, d, f.wdept); }).join('') + '</select>' + (extra || '') + '<button class="btn ghost sm" type="button" data-a="wrefresh">Refresh</button></div><div id="wl"><p class="muted">Loading…</p></div>');
    S.wstatus = status; loadWork();
  }
  function loadWork() {
    api('GET', '/api/l/worklist?status=' + S.wstatus + '&dept=' + encodeURIComponent(S.filt.wdept || '')).then(function (list) {
      var b = $('#wl'); if (!b) return;
      b.innerHTML = list.length ? '<div class="card tw"><table class="t"><tr><th>Lab no.</th><th>Patient</th><th>Test</th><th>Status</th><th>TAT</th><th class="hide-s">Dept</th></tr>' + list.map(function (w) {
        return '<tr data-a="wopen" data-id="' + esc(w.orderId) + '" data-item="' + esc(w.itemId) + '" style="cursor:pointer"><td class="mono">' + esc(w.labNo) + (w.priority !== 'routine' ? ' ' + chip(w.priority, w.priority.toUpperCase()) : '') + '</td><td>' + esc(w.patient.name) + ' <span class="small muted">' + esc(age(w.patient)) + '/' + esc(sx(w.patient)) + '</span></td><td><b>' + esc(w.code) + '</b> ' + (w.critical ? '<span class="flag HH">' + (w.criticalNote ? 'critical ✓' : 'critical!') + '</span>' : w.flag ? '<span class="flag H">!</span>' : '') + '</td><td>' + chip(w.status) + '</td><td class="' + (w.tat && w.tat.over ? 'over' : '') + '">' + (w.tat && w.tat.mins != null ? mins(w.tat.mins) + (w.tat.limit ? ' / ' + mins(w.tat.limit) : '') : '—') + '</td><td class="hide-s small">' + esc(w.dept) + '</td></tr>';
      }).join('') + '</table></div>' : '<p class="muted">Nothing waiting.</p>';
    }).catch(fail($('#wl')));
  }
  V.work = function () { worklist('Worklist', 'collected,received,running,outsourced'); };
  V.verify = function () { worklist('Waiting for verification', 'resulted'); };
  A.wrefresh = loadWork;
  A.wopen = function (el) { S.focusItem = el.getAttribute('data-item'); go('ord/' + el.getAttribute('data-id')); };

  // ------------------------------------------------------------- dispatch
  V.dispatch = function () {
    loading();
    api('GET', '/api/l/unsent' + (S.filt.dall ? '?all=1' : '')).then(function (list) {
      S.unsent = list;
      app('<h1>Verified reports to send</h1><div class="card"><label class="row small"><input type="checkbox" data-c="dall"' + (S.filt.dall ? ' checked' : '') + '> All days (not only today)</label><div class="row" style="margin-top:6px"><button class="btn blue" type="button" data-a="bprint">Print selected</button><button class="btn" type="button" data-a="bsend">Send selected (account + WhatsApp)</button><button class="btn ghost" type="button" data-a="bprinttoday">Print all of today</button></div><div id="dmsg"></div></div>' +
        (list.length ? '<div class="card tw"><table class="t"><tr><th><input type="checkbox" data-c="dsall" aria-label="Select all"></th><th>Lab no.</th><th>Patient</th><th>Tests</th><th>Mobile</th><th>Account</th></tr>' + list.map(function (o) { return '<tr><td><input type="checkbox" data-c="dsel" value="' + esc(o.id) + '"></td><td class="mono"><a href="#ord/' + esc(o.id) + '">' + esc(o.labNo) + '</a>' + (o.needsResend ? ' ' + chip('urgent', 'amended') : '') + '</td><td>' + esc(o.patient.name) + '</td><td class="small">' + esc(o.tests.map(function (t) { return t.short || t.code; }).join(', ')) + '</td><td>' + esc(o.phone || '—') + '</td><td>' + (o.account ? '✓' : '—') + '</td></tr>'; }).join('') + '</table></div>' : '<p class="muted">Every verified report is sent.</p>'));
    }).catch(fail($('#app')));
  };
  function dsel() { return $$('[data-c=dsel]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; }); }
  A.bprint = function () { var ids = dsel(); if (!ids.length) return flash($('#dmsg'), 'Select reports first'); openPdf(withDesign('/api/l/print?ids=' + ids.join(','))); };
  A.bprinttoday = function () { openPdf(withDesign('/api/l/print?date=' + S.me.today)); };
  A.bsend = function (el) {
    var ids = dsel(); if (!ids.length) return flash($('#dmsg'), 'Select reports first');
    el.disabled = true;
    api('POST', '/api/l/send/bulk', { ids: ids, channels: ['account', 'whatsapp'] }).then(function (j) {
      el.disabled = false;
      $('#dmsg').innerHTML = '<div class="alert ok">Done for ' + j.sent.length + '. Tap each WhatsApp button to send:</div>' + j.sent.map(function (s) { var w = s.results.filter(function (r) { return r.waUrl; })[0]; return '<div class="res"><span>' + esc(s.labNo) + ' · ' + esc(s.name) + '</span>' + (w ? '<a class="btn sm green" href="' + esc(w.waUrl) + '" target="_blank" rel="noopener">WhatsApp</a>' : '<span class="small muted">no mobile</span>') + '</div>'; }).join('');
    }).catch(function (e) { el.disabled = false; fail($('#dmsg'))(e); });
  };

  // ------------------------------------------------------------ cumulative
  V.cum = function (parts) {
    if (!parts || !parts[0]) { app('<h1>Cumulative report</h1><div class="card"><p class="muted">Open a patient’s order and choose “Cumulative” to see their results over time.</p><button class="btn ghost" type="button" data-go="orders">Orders</button></div>'); return; }
    loading();
    api('GET', '/api/l/patients/' + encodeURIComponent(parts[0]) + '/cumulative').then(function (j) {
      var num = j.params.filter(function (x) { return x.points.some(function (q) { return q.n != null; }); });
      app('<h1>Cumulative report · ' + esc(j.patient.name) + ' <span class="hn">' + esc(j.patient.hn) + '</span></h1><div class="card"><p class="small muted">Verified results only. Tick parameters for the PDF (none = all).</p><div class="row"><button class="btn blue" type="button" data-a="cumpdf" data-id="' + esc(j.patient.hpatientId) + '">PDF</button></div></div>' +
        (num.length ? num.map(function (x) {
          var pts = x.points.slice(-10);
          return '<div class="card"><label class="row"><input type="checkbox" data-c="cumsel" value="' + esc(x.code) + '"> <b>' + esc(x.name) + '</b> <span class="small muted">' + esc(x.unit) + '</span></label>' + (pts.length > 1 ? spark(pts.map(function (q) { return { v: q.n }; }).filter(function (q) { return q.v != null; })).replace('class="spark"', 'class="spark" style="width:220px;height:50px"') : '') +
            '<div class="tw"><table class="t small"><tr>' + pts.map(function (q) { return '<th>' + esc(bs(npDay(q.at))) + '</th>'; }).join('') + '</tr><tr>' + pts.map(function (q) { return '<td class="' + (q.flag ? 'flag ' + esc(q.flag) : '') + '">' + esc(q.v) + ' ' + esc(q.flag) + '</td>'; }).join('') + '</tr></table></div></div>';
        }).join('') : '<p class="muted">No verified numeric results yet.</p>'));
    }).catch(fail($('#app')));
  };
  A.cumpdf = function (el) { var c = $$('[data-c=cumsel]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; }); openPdf('/api/l/patients/' + encodeURIComponent(el.getAttribute('data-id')) + '/cumulative?format=pdf&codes=' + encodeURIComponent(c.join(','))); };

  // ------------------------------------------------------------- "More ▾" menu
  // more(items, label, cls): the screen's less-used buttons in a small drop-down (a <details>, so it opens without JS;
  // the buttons keep their data-a / data-go, so the delegated handlers below work the same). '' when there is nothing.
  function more(items, label, cls) {
    items = Array.isArray(items) ? items.filter(Boolean).join('') : items || '';
    if (!items) return '';
    return '<details class="more' + (cls ? ' ' + cls : '') + '"><summary class="btn sm ghost" aria-haspopup="menu">' + esc(label || 'More') + '</summary><div class="more-menu" role="menu">' + items + '</div></details>';
  }
  function closeMores(except) { $$('details.more[open]').forEach(function (d) { if (d !== except) d.open = false; }); }
  // open: place the menu with position:fixed so a table's scroll box cannot clip it; one open at a time
  document.addEventListener('toggle', function (e) {
    var d = e.target; if (!d || !d.classList || !d.classList.contains('more') || !d.open) return;
    closeMores(d);
    var m = $('.more-menu', d), r = d.querySelector('summary').getBoundingClientRect(); if (!m) return;
    m.classList.add('fixed'); m.style.left = '0px'; m.style.top = '0px';
    var w = m.offsetWidth, h = m.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var left = Math.max(4, Math.min(r.right - w, vw - w - 4)), top = r.bottom + 3;
    if (top + h > vh - 4 && r.top - h - 3 > 4) top = r.top - h - 3;
    m.style.left = left + 'px'; m.style.top = top + 'px';
    var f = $('button,a,label', m); if (f && e.isTrusted !== false && document.activeElement && d.contains(document.activeElement)) f.focus({ preventScroll: true });
  }, true);
  // a click outside closes it; a click on an item runs the item, then closes the menu
  document.addEventListener('click', function (e) {
    var d = e.target.closest && e.target.closest('details.more');
    if (!d) return closeMores();
    if (e.target.closest('.more-menu') && e.target.closest('button,a,label,[data-a],[data-go]') && !e.target.closest('input,select')) setTimeout(function () { d.open = false; }, 0);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var d = $('details.more[open]'); if (d) { d.open = false; var s = $('summary', d); if (s) s.focus(); } } });
  window.addEventListener('scroll', function () { closeMores(); }, true);
  window.addEventListener('resize', function () { closeMores(); });

  // ------------------------------------------------------------- events
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]');
    if (g && !e.target.closest('[data-a]')) { e.preventDefault(); go(g.getAttribute('data-go')); return; }
    var el = e.target.closest('[data-a]'); if (!el || el.tagName === 'SELECT') return;
    var a = el.getAttribute('data-a');
    if (a === 'logout') { api('POST', '/api/acct/logout', {}).then(function () { S.me = null; showLogin('You are signed out.'); }).catch(function () {}); }
    else if (a === 'reload') location.reload();
    else if (A[a]) A[a](el, e);
  });
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-c'); if (!c) return;
    var n = S.no;
    if (IN[c]) return IN[c](e.target, e);
    if (c === 'rv') { var it = e.target.closest('table.rg'); if (it) liveCalc(it.getAttribute('data-item')); }
    else if (n && c === 'refname') n.refName = e.target.value;
    else if (n && c === 'clin') n.clinical = e.target.value;
    else if (n && c === 'pay') n.pay = e.target.value;
    else if (n && c === 'disc') n.discount = e.target.value;
    else if (n && c === 'discr') n.discountReason = e.target.value;
    else if (c === 'cu' || c === 'cuo' || c === 'cuabx' || c === 'nv') editCulture(e.target, false);
  });
  function editCulture(el, redraw) {
    var c = el.getAttribute('data-c'), box = el.closest('.item'), id = box.id.slice(3), ed = S.edit[id] = S.edit[id] || {};
    if (c === 'nv') { ed.narrative = ed.narrative || {}; ed.narrative[el.getAttribute('data-k')] = el.value; return; }
    var cu = ed.culture = ed.culture || { organisms: [] }; cu.organisms = cu.organisms || [];
    if (c === 'cu') cu[el.getAttribute('data-k')] = el.value;
    else {
      var gi = +el.getAttribute('data-g'); while (cu.organisms.length <= gi) cu.organisms.push({ name: '', count: '', abx: [] });
      if (c === 'cuo') cu.organisms[gi][el.getAttribute('data-k')] = el.value; else cu.organisms[gi].abx[+el.getAttribute('data-ai')][el.getAttribute('data-k')] = el.value;
    }
    if (redraw) drawOrder();
  }
  document.addEventListener('change', function (e) {
    var t = e.target, c = t.getAttribute && t.getAttribute('data-c'); if (!c) return;
    var n = S.no;
    if (n && c === 'ref') { var v = t.value.split(':'); if (v[0] === 'mm') { n.refKind = 'other'; n.refId = ''; n.refName = (S.meta.mmDoctors || [])[+v[1]] || ''; } else { n.refKind = v[0]; n.refId = v[1] || ''; } drawNew(); }
    else if (n && c === 'client') { n.clientId = t.value; if (t.value && n.mode === 'cash') n.mode = 'credit'; drawNew(); refreshEst(); }
    else if (n && c === 'prio') n.priority = t.value;
    else if (n && c === 'coll') n.collection = t.value;
    else if (n && c === 'fast') n.fasting = t.value;
    else if (n && c === 'preg') n.pregnant = t.checked;
    else if (n && c === 'mode') { n.mode = t.value; drawNew(); }
    else if (n && c === 'paymode') n.payMode = t.value;
    else if (c === 'odate' || c === 'ostatus' || c === 'odept') { S.filt[c.slice(1)] = t.value; loadOrders(); }
    else if (c === 'wdept') { S.filt.wdept = t.value; loadWork(); }
    else if (c === 'dall') { S.filt.dall = t.checked; V.dispatch(); }
    else if (c === 'dsall') $$('[data-c=dsel]').forEach(function (x) { x.checked = t.checked; });
    else if (c === 'rej' && t.value) { var reason = t.value, note = reason === 'Other' ? prompt('Describe the problem') || '' : ''; if (confirm('Reject sample ' + t.getAttribute('data-id') + ' (' + reason + ')? A redraw will be requested.')) sampleAct(t.getAttribute('data-id'), 'reject', { reason: reason, note: note }); else t.value = ''; }
    else if (c === 'canned' && t.value) { var rm = $('[data-c=rremark]', t.closest('.item')); rm.value = (rm.value ? rm.value + ' ' : '') + t.value; t.value = ''; }
    else if (c === 'cu' || c === 'cuo' || c === 'cuabx') editCulture(t, c === 'cu' && t.getAttribute('data-k') === 'growth');
    else if (c === 'cupanel' && t.value) {
      var box = t.closest('[id^=it-]'), id = box.id.slice(3), gi = +t.getAttribute('data-g'), panel = S.meta.antibiotics.filter(function (a) { return a.id === t.value; })[0], ed = S.edit[id] = S.edit[id] || {};
      var cu = ed.culture = ed.culture || { organisms: [] }; while (cu.organisms.length <= gi) cu.organisms.push({ name: '', count: '', abx: [] });
      var have = cu.organisms[gi].abx.map(function (a) { return a.name; }); panel.list.forEach(function (nm) { if (have.indexOf(nm) < 0) cu.organisms[gi].abx.push({ name: nm, sir: '', zone: '' }); });
      drawOrder();
    } else if (c === 'ntpl' && t.value) { var tp = S.meta.narrative[t.value], id2 = t.getAttribute('data-id'); S.edit[id2] = S.edit[id2] || {}; S.edit[id2].narrative = { template: t.value, gross: tp.gross, micro: tp.micro, impression: tp.impression }; drawOrder(); }
    else if (c === 'rfile' && t.files[0]) { var fd = new FormData(); fd.append('file', t.files[0]); api('POST', '/api/l/orders/' + S.order.id + '/items/' + t.getAttribute('data-id') + '/files', fd).then(function () { V.orderView(S.order.id); }).catch(fail()); }
    else if (IN['ch:' + c]) IN['ch:' + c](t, e);
  });
  document.addEventListener('keydown', function (e) {
    var t = e.target, c = t.getAttribute && t.getAttribute('data-c'), typing = /INPUT|TEXTAREA|SELECT/.test(t.tagName);
    if (e.key === '/' && !typing && S.me && S.me.lab) { e.preventDefault(); $('#scan').focus(); return; }
    // (in Quick Report, Alt+N is “All normal”: lab7.js)
    if (e.altKey && (e.key === 'n' || e.key === 'N') && S.me && S.me.lab && has('reception') && S.view !== 'quick') { e.preventDefault(); go('order'); return; }
    if (c === 'tq' && S.no) {
      var n = S.no.results.length;
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); S.no.sug = (S.no.sug + 1) % n; drawSugs(); }
      else if (e.key === 'ArrowUp' && n) { e.preventDefault(); S.no.sug = (S.no.sug - 1 + n) % n; drawSugs(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (n) addItem(S.no.results[S.no.sug]); }
      else if (e.key === 'Escape') { t.value = ''; drawSugs(); }
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      if (S.view === 'order' && S.no) { var b = $('[data-a=no-save]'); if (b && !b.disabled) { e.preventDefault(); A['no-save'](b); } return; }
      var it = t.closest && t.closest('.item'); if (it) { e.preventDefault(); var bt = $('[data-a=rcomplete]', it) || $('[data-a=ramend]', it); if (bt) bt.click(); }
      else if (S.view === 'order' && S.no) { var b2 = $('[data-a=no-save]'); if (b2 && !b2.disabled) { e.preventDefault(); A['no-save'](b2); } }
      return;
    }
    if (e.key === 'Enter' && c === 'rv') { e.preventDefault(); var all = $$('[data-c=rv]:not([readonly])'), k = all.indexOf(t); if (k >= 0 && all[k + 1]) all[k + 1].focus(); else { var it2 = t.closest('.item'); var sv = it2 && $('[data-a=rsave]', it2); if (sv) sv.focus(); } }
  });
  document.addEventListener('submit', function (e) {
    var f = e.target, k = f.getAttribute('data-form'); if (!k) return;
    e.preventDefault();
    if (k === 'login') {
      var m = $('.msg', f); flash(m, '');
      fetch('/api/acct/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'niko-app' }, credentials: 'same-origin', body: JSON.stringify({ email: f.email.value, password: f.password.value }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not sign in'); return j; }); }, function () { throw new Error('No connection — check the internet.'); })
        .then(function () { start(); }).catch(function (er) { flash(m, er.message); });
    } else if (k === 'newpw') {
      var pm = $('.msg', f); flash(pm, '');
      if (f.next.value !== f.next2.value) return flash(pm, 'The two new passwords are different');
      if (f.next.value === f.current.value) return flash(pm, 'Choose a password that is different from the one the Director gave you');
      api('POST', '/api/acct/change-password', { current: f.current.value, next: f.next.value }).then(function () { start(); }).catch(function (er) { if (!er.login) flash(pm, er.message); });
    } else if (k === 'scan') {
      var code = f.code.value.trim(); if (!code) return;
      api('GET', '/api/l/find?code=' + encodeURIComponent(code)).then(function (j) { f.code.value = ''; f.code.blur(); go('ord/' + j.id); }).catch(function (er) { if (!er.login) { f.code.select(); net(er.message); setTimeout(function () { net(''); }, 2500); } });
    } else if (F[k]) F[k](f, e);
  });
  // Type-ahead suggestions (typeahead.js, feature "typeahead"): a drop-down while typing in the lab's search boxes.
  var TA = window.NikoTypeahead;
  if (TA) {
    var ordersOnly = function (list) { return list.filter(function (x) { return x.type === 'order'; }); };
    // header box: lab orders and MediMaster bills; an order goes through the box's own find, an old bill opens directly
    TA.auto('#scan', { source: TA.remote('lab'), onPick: function (it, inp) { if (it.type === 'mm') { inp.value = ''; inp.blur(); go('mm/' + it.id); } else TA.submit(inp); } });
    // the list screens: fill the box, and the box's own search runs (Investigation, Orders, Approvals)
    TA.auto('[data-c=l10-q]', { source: TA.remote('lab') });
    TA.auto('[data-c=oq]', { source: TA.remote('lab', ordersOnly) });
    TA.auto('[data-c=l9-aq]', { source: TA.remote('lab', ordersOnly) });
    TA.auto('[data-form=mm-find] [name=q]', { source: TA.remote('mm'), onPick: function (it, inp) { TA.submit(inp); } });
    // New order: picking a registered patient chooses them, as the Choose button does
    // a MediMaster patient (lis-mm-people.js) fills the Register form below; staff press Register to make the NH- record
    TA.auto('#pq', { source: TA.remote('patient,mmpatient'), onPick: function (it) {
      if (it.type === 'mmpatient') {
        api('GET', '/api/l/mm/people/patients/' + encodeURIComponent(it.id)).then(function (p) {
          if (!S.no || S.no.patient) return;
          S.no.prefill = { name: p.name, age: parseInt(p.age, 10) || '', ageUnit: p.ageUnit, sex: p.sexName, phone: p.mobile || p.phone, address: p.address, mm: (p.code || '#' + p.id) + ' · ' + p.name };
          drawNew(); var d = $('#regBox'); if (d) { d.open = true; var b = $('#regBox [type=submit]'); if (b) b.focus(); }
        }).catch(fail());
        return;
      }
      api('GET', '/api/l/patients?q=' + encodeURIComponent(it.hn)).then(function (list) {
        var p = list.filter(function (x) { return x.id === it.id; })[0]; if (p && S.no) { S.no.results = list; noPatient(p); }
      }).catch(function () {});
    } });
    // test master: the tests already on the screen
    TA.auto('[data-c=mtq]', { source: TA.local(function () { return (S.mtests || []).map(function (t) { return { label: t.name, sub: [t.code, t.dept].filter(Boolean).join(' · '), value: t.code, keys: t.code, tag: 'Test' }; }); }) });
  }
  window.NikoLab = { S: S, V: V, A: A, F: F, IN: IN, NAV: NAV, api: api, esc: esc, opt: opt, bs: bs, when: when, npDay: npDay, clock: clock, money: money, age: age, sx: sx, chip: chip, flash: flash, fail: fail, has: has, app: app, loading: loading, printHtml: printHtml, openPdf: openPdf, go: function (v, how) { go(v, how); }, drawNav: drawNav, markNav: markNav, mins: mins, tube: tube, spark: spark, more: more, H: H, drawOrder: function () { drawOrder(); }, reloadOrder: reloadOrder };
  document.addEventListener('DOMContentLoaded', start);
}());
