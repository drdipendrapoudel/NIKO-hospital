/* NIKO Hospital — counter (reception) desk: today's queue, register / find patients, visits with tokens,
   file stickers (Code 39 barcode of the hospital number), A4 file front sheet and the 80 mm visit slip.
   No inline scripts (the site's CSP is script-src 'self'): every action is a data-a attribute handled below. */
(function () {
  'use strict';
  // Code 39 barcodes come from code39.js (shared with the dashboard's admission face sheet and wristband).
  if (typeof document === 'undefined') { if (typeof module === 'object') module.exports = require('./code39.js'); return; }
  var code39Svg = window.NikoCode39.code39Svg;

  // ---------------------------------------------------------- helpers
  function fresh() { return { meta: null, me: null, view: 'today', hash: '', date: '', today: null, pick: null, prefill: null, results: [], patient: null, sum: null, last: null, edit: false }; }
  var S = fresh();
  var BS = window.NikoBS;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function opt(v, l, cur) { return '<option value="' + esc(v) + '"' + (String(v) === String(cur == null ? '' : cur) ? ' selected' : '') + '>' + esc(l) + '</option>'; }
  function bs(d) { return d ? BS.date(String(d).slice(0, 10), 'en') : ''; }
  function bsShort(d) { return d ? BS.format(String(d).slice(0, 10), 'en', { day: true, month: 'short', year: true }) : ''; }
  function adShort(d) { if (!d) return ''; var p = String(d).slice(0, 10).split('-'); return +p[2] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+p[1] - 1] + ' ' + p[0]; }
  function clock(iso) { if (!iso) return ''; var d = new Date(Date.parse(iso) + 345 * 60e3); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  function age(p) { return p && p.age !== '' && p.age != null ? p.age + ' ' + (p.ageUnit || 'Y') : ''; }
  function money(n) { return n || n === 0 ? 'Rs ' + Number(n).toLocaleString('en-IN') : '—'; }
  var TYPE = { 'new': 'New', followup: 'Follow-up', emergency: 'Emergency', service: 'Service' };
  var PAY = { cash: 'Cash', fonepay: 'Fonepay', esewa: 'eSewa', free: 'Free', credit: 'Credit' };
  function docName(id) { var d = S.meta && S.meta.doctors.filter(function (x) { return x.id === id; })[0]; return d ? d.name : ''; }
  function docDept(id) { var d = S.meta && S.meta.doctors.filter(function (x) { return x.id === id; })[0]; return d ? d.deptName : ''; }
  function where(v) { return v.doctorId ? (v.doctorName || docName(v.doctorId)) : (v.service || ''); }
  function net(msg) { var n = $('#net'); n.hidden = !msg; n.textContent = msg || ''; }
  function flash(el, msg, kind) { if (el) el.innerHTML = msg ? '<div class="alert ' + (kind || 'err') + '">' + esc(msg) + '</div>' : ''; }

  function api(method, path, body) {
    var h = { 'X-Requested-With': 'niko-app' };
    if (body) h['Content-Type'] = 'application/json';
    return fetch(path, { method: method, headers: h, credentials: 'same-origin', cache: 'no-store', body: body ? JSON.stringify(body) : undefined })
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
  window.addEventListener('online', function () { net(''); });
  window.addEventListener('offline', function () { net('No connection — nothing can be saved until the internet is back.'); });

  // ------------------------------------------------------------ sign in
  function showLogin(msg) {
    $('#nav').hidden = true; $('#who').innerHTML = '';
    $('#app').innerHTML = '<form class="card login" data-form="login"><h1>Counter desk</h1><p class="muted small">Sign in with your NIKO Hospital staff account (Counter / reception, Nursing or Management staff, the Director or owner).</p>' +
      (msg ? '<div class="alert err">' + esc(msg) + '</div>' : '') +
      '<div class="grid"><label class="f">Email<input name="email" type="email" autocomplete="username" required></label><label class="f">Password<input name="password" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn blue" type="submit">Sign in</button><div class="msg"></div><p class="small" style="margin:0"><a href="/#/login">Forgot password / first time? Create or reset it on the website</a></p></div></form>';
  }
  // An account the Director made must choose its own password first (the server refuses everything else until then).
  function showNewPassword(email) {
    $('#nav').hidden = true;
    $('#who').innerHTML = '<button type="button" data-a="logout">Sign out</button>';
    $('#app').innerHTML = '<form class="card login" data-form="newpw"><h1>Choose your own password</h1><p class="muted small">Signed in as <b>' + esc(email) + '</b>. The Director gave you this first password. Before you continue, choose your own — only you should know it.</p>' +
      '<div class="grid"><label class="f">Password the Director gave you<input name="current" type="password" autocomplete="current-password" required></label><label class="f">New password (at least 8 characters)<input name="next" type="password" autocomplete="new-password" minlength="8" required></label><label class="f">Type it again<input name="next2" type="password" autocomplete="new-password" minlength="8" required></label>' +
      '<button class="btn blue" type="submit">Save my password</button><div class="msg"></div></div></form>';
    var i = $('#app [name=current]'); if (i) i.focus();
  }
  function start() {
    api('GET', '/api/acct/me').then(function (j) {
      S.me = j.account;
      if (!S.me) return showLogin('');
      if (j.account.mustChangePassword) return showNewPassword(j.account.email);
      return api('GET', '/api/c/meta').then(function (m) {
        S.meta = m; S.date = m.today;
        $('#nav').hidden = false; $('#navSummary').hidden = !m.me.summary; $('#navBilling').hidden = !m.billing;
        $('#who').innerHTML = '<span>' + esc(m.me.name) + '</span><button type="button" data-a="logout">Sign out</button>';
        go(location.hash.slice(1) || 'today');
      }, function (e) {
        if (e.status !== 403) throw e;
        $('#nav').hidden = true;
        $('#who').innerHTML = '<button type="button" data-a="logout">Sign out</button>';
        $('#app').innerHTML = '<div class="card login"><h1>Not a counter desk account</h1><p>You are signed in as <b>' + esc(S.me.email) + '</b>. The counter desk is for Counter / reception, Nursing and Management staff (approved by the Director), and for the Director and owner.</p>' +
          (S.me.type === 'staff' && S.me.status !== 'active' ? '<p class="alert warn">Your staff account is waiting for the Director’s approval.</p>' : '') + '<p class="row"><a class="btn blue" href="/#/dashboard">Open my dashboard</a><button class="btn ghost" type="button" data-a="logout">Sign out</button></p></div>';
      });
    }).catch(function (e) { if (!e.login) $('#app').innerHTML = '<div class="card alert err">' + esc(e.message) + ' <button class="btn sm ghost" type="button" data-a="reload">Try again</button></div>'; });
  }

  // --------------------------------------------------------------- views
  function go(v) {
    var parts = String(v || 'today').split('/'), name = parts[0];
    if (['today', 'register', 'patient', 'summary', 'billing'].indexOf(name) < 0) name = 'today';
    if (name === 'billing' && !(S.meta && S.meta.billing)) name = 'today';
    if (name === 'summary' && !(S.meta && S.meta.me.summary)) name = 'today';
    S.view = name; S.hash = v;
    if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
    $$('#nav [data-go]').forEach(function (b) { if (b.getAttribute('data-go') === name || (name === 'patient' && b.getAttribute('data-go') === 'register')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (name === 'today') loadToday();
    else if (name === 'register') drawRegister();
    else if (name === 'patient') loadPatient(parts[1]);
    else if (name === 'summary') loadSummary();
    else if (name === 'billing') drawBilling(parts[1]);
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', function () { var h = location.hash.slice(1); if (S.meta && h !== S.hash) go(h); });

  // Today: the queue by doctor / service, and website bookings that have not arrived yet
  function loadToday() {
    var app = $('#app');
    if (!S.today) app.innerHTML = '<p class="muted">Loading…</p>';
    api('GET', '/api/c/today?date=' + encodeURIComponent(S.date || '')).then(function (j) { S.today = j; drawToday(); }).catch(function (e) { if (!e.login && !S.today) app.innerHTML = '<div class="alert err">' + esc(e.message) + '</div>'; });
  }
  function drawToday() {
    var j = S.today, groups = {}, order = [];
    j.visits.forEach(function (v) {
      var k = v.doctorId ? 'd:' + v.doctorId : 's:' + v.service;
      if (!groups[k]) { groups[k] = { title: v.doctorId ? (v.doctorName || v.doctorId) : v.service + ' (service)', sub: v.doctorId ? (v.deptName || '') : '', list: [] }; order.push(k); }
      groups[k].list.push(v);
    });
    order.sort(function (a, b) { return groups[a].title.localeCompare(groups[b].title); });
    var waiting = j.visits.filter(function (v) { return v.status === 'waiting'; }).length;
    var isToday = j.date === j.today;
    $('#app').innerHTML = '<div class="row" style="justify-content:space-between;margin-bottom:10px"><h1 style="margin:0">' + (isToday ? 'Today' : 'Visits') + ' · ' + esc(bs(j.date)) + '</h1>' +
      '<div class="row"><input type="date" class="inp" data-c="date" value="' + esc(j.date) + '" style="max-width:200px" aria-label="Date"><button class="btn ghost sm" type="button" data-a="refresh">Refresh</button><button class="btn" type="button" data-go="register">+ Register / new visit</button></div></div>' +
      '<div class="kpis"><div class="kpi"><b>' + j.visits.filter(function (v) { return v.status !== 'cancelled'; }).length + '</b><span>Visits</span></div><div class="kpi"><b>' + waiting + '</b><span>Waiting</span></div><div class="kpi"><b>' + j.registered + '</b><span>New registrations</span></div><div class="kpi"><b>' + j.bookings.length + '</b><span>Website bookings not arrived</span></div></div>' +
      (j.bookings.length ? '<div class="card"><h2>Website bookings — not arrived yet</h2><div class="q">' + j.bookings.map(function (b) {
        return '<div class="qrow"><div class="tok" style="font-size:1rem">' + esc(b.token ? '#' + b.token : (b.time || '').replace(/^Token /, '#')) + '</div><div><b>' + esc(b.name) + '</b> <span class="muted small">' + esc([b.age ? b.age + ' Y' : '', b.gender].filter(Boolean).join(' / ')) + ' · ' + esc(b.phone) + '</span><div class="small muted">' + esc(b.doctorName) + (b.time && !/^Token/.test(b.time) ? ' · ' + esc(b.time) : '') + ' · ' + esc(b.code) + (b.reason ? ' · ' + esc(b.reason) : '') + '</div></div>' +
          '<div class="qacts">' + (isToday ? '<button class="btn sm" type="button" data-a="arrived" data-code="' + esc(b.code) + '">Arrived → register</button>' : '') + '</div></div>';
      }).join('') + '</div></div>' : '') +
      (order.length ? order.map(function (k) {
        var g = groups[k]; g.list.sort(function (a, b) { return a.token - b.token; });
        return '<div class="card"><h2>' + esc(g.title) + ' <span class="muted small">' + esc(g.sub) + ' · ' + g.list.filter(function (v) { return v.status === 'waiting'; }).length + ' waiting</span>' + (isToday ? ' <button class="btn sm ghost" type="button" data-a="call-next" data-k="' + esc(k) + '" title="Show the next token on the waiting-hall screen">Call next</button>' : '') + '</h2><div class="q">' + g.list.map(qrow).join('') + '</div></div>';
      }).join('') : '<div class="card muted">No visits yet for this day.</div>');
  }
  function qrow(v) {
    var p = v.patient || {};
    return '<div class="qrow ' + esc(v.status) + '"><div class="tok">' + esc(v.token) + '</div><div><b>' + esc(p.name) + '</b> <span class="hn small">' + esc(v.hn) + '</span> <span class="muted small">' + esc(age(p)) + (p.sex ? ' / ' + esc(p.sex) : '') + '</span> <span class="chip ' + esc(v.status) + '">' + esc(v.status) + '</span>' +
      '<div class="small muted">' + esc(clock(v.at)) + ' · ' + esc(TYPE[v.type] || v.type) + (v.doctorId && v.service && v.service !== 'OPD' ? ' · ' + esc(v.service) : '') + ' · ' + esc(v.fee != null ? money(v.fee) : 'no fee') + ' ' + esc(PAY[v.payMode] || '') + (v.billNo ? ' · bill ' + esc(v.billNo) : '') + (v.bookingCode ? ' · booked online ' + esc(v.bookingCode) : '') + (v.reason ? ' · ' + esc(v.reason) : '') + '</div></div>' +
      '<div class="qacts">' + (v.status === 'waiting' ? '<button class="btn sm green" type="button" data-a="vstatus" data-s="seen" data-id="' + esc(v.id) + '">Seen</button><button class="btn sm red" type="button" data-a="vstatus" data-s="cancelled" data-id="' + esc(v.id) + '">Cancel</button>' : v.status !== 'waiting' ? '<button class="btn sm ghost" type="button" data-a="vstatus" data-s="waiting" data-id="' + esc(v.id) + '">Back to waiting</button>' : '') +
      '<button class="btn sm ghost" type="button" data-a="print-slip" data-id="' + esc(v.id) + '">Slip</button><button class="btn sm ghost" type="button" data-go="patient/' + esc(v.patientId) + '">Patient</button></div></div>';
  }

  // Register / find: search first, then the new-patient form, then the visit
  function drawRegister() {
    var pf = S.prefill || {}, pick = S.pick, m = S.meta;
    var q = pf.phone || pf.name || '';
    $('#app').innerHTML = '<h1>Register / find patient</h1>' +
      (pf.bookingCode ? '<div class="alert">Website booking <b>' + esc(pf.bookingCode) + '</b> — ' + esc(pf.name) + ' for ' + esc(docName(pf.doctorId)) + '. Check the search results first: a returning patient keeps their hospital number. <button class="btn sm ghost" type="button" data-a="clear-prefill">Not this booking</button></div>' : '') +
      '<div class="card"><label class="f">Search name, phone or hospital number (NH-…)<input class="search" type="search" data-c="q" autocomplete="off" placeholder="e.g. 98…, Ram Thapa, NH-000123" value="' + esc(pick ? '' : q) + '"></label><div class="results" id="results"></div></div>' +
      '<form data-form="register" autocomplete="off" data-type0="' + esc(pf.type || (pick ? 'followup' : 'new')) + '">' +
      (pick ? '<div class="card pick"><div class="row" style="justify-content:space-between"><div><span class="hn">' + esc(pick.hn) + '</span> <b style="font-size:1.1rem">' + esc(pick.name) + '</b> <span class="muted">' + esc(age(pick)) + ' / ' + esc(pick.sex) + ' · ' + esc(pick.phone || 'no phone') + ' · ' + esc(pick.address || '') + '</span></div><div class="row"><button class="btn sm ghost" type="button" data-go="patient/' + esc(pick.id) + '">Open record</button><button class="btn sm ghost" type="button" data-a="unpick">Change patient</button></div></div></div>' :
        '<div class="card"><h2>New patient</h2><div class="grid g2">' +
        '<label class="f"><span class="req">Full name</span><input name="name" required maxlength="80" value="' + esc(pf.name || '') + '"></label>' +
        '<div class="grid g3"><label class="f"><span class="req">Age</span><input name="age" inputmode="numeric" maxlength="3" value="' + esc(pf.age || '') + '"></label><label class="f">Unit<select name="ageUnit">' + opt('Y', 'Years') + opt('M', 'Months') + opt('D', 'Days') + '</select></label><label class="f">or DOB (BS)<input name="dobBs" placeholder="2045-05-12" maxlength="10"></label></div>' +
        '<div class="f" style="display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:.85rem"><span class="req">Sex</span><div class="seg">' + ['Male', 'Female', 'Other'].map(function (s) { return '<label><input type="radio" name="sex" value="' + s + '"' + (pf.sex === s ? ' checked' : '') + '>' + s + '</label>'; }).join('') + '</div></div>' +
        '<label class="f">Phone<input name="phone" type="tel" inputmode="tel" maxlength="20" value="' + esc(pf.phone || '') + '"></label>' +
        '<label class="f">Address<input name="address" maxlength="200"></label><label class="f">Guardian / relation<input name="guardian" maxlength="80" placeholder="e.g. Father: Ram Thapa"></label></div><div id="dups"></div></div>') +
      '<div class="card"><h2>Visit today</h2><div class="grid g2">' +
      '<label class="f">Visit type<select name="type" data-c="type">' + m.types.map(function (x) { return opt(x, TYPE[x], pf.type || (pick ? 'followup' : 'new')); }).join('') + '</select></label>' +
      '<label class="f"><span class="req">Doctor or service</span><select name="to" required><option value="">— choose —</option><optgroup label="Doctors (OPD)">' + m.doctors.map(function (d) { return opt('d:' + d.id, d.name + (d.deptName ? ' — ' + d.deptName : ''), pf.doctorId ? 'd:' + pf.doctorId : ''); }).join('') + '</optgroup><optgroup label="Services">' + m.services.filter(function (x) { return x !== 'OPD'; }).map(function (x) { return opt('s:' + x, x); }).join('') + '</optgroup></select></label>' +
      '<label class="f">Fee (Rs)<input name="fee" inputmode="decimal" maxlength="8" value="' + esc(defaultFee(pf.type || (pick ? 'followup' : 'new'))) + '"></label>' +
      '<label class="f">Payment<select name="payMode">' + m.payModes.map(function (x) { return opt(x, PAY[x], 'cash'); }).join('') + '</select></label>' +
      '<label class="f" style="grid-column:1/-1">Reason for visit / complaint<input name="reason" maxlength="300" value="' + esc(pf.reason || '') + '"></label></div>' +
      '<details style="margin-top:10px"><summary>Vitals (optional — they go into the doctor’s OPD card)</summary><div class="grid g6" style="margin-top:8px">' +
      [['bp', 'BP (mmHg)', '120/80'], ['pulse', 'Pulse', '/min'], ['temp', 'Temp (°F)', '98.4'], ['spo2', 'SpO₂ (%)', ''], ['weight', 'Weight (kg)', ''], ['height', 'Height (cm)', '']].map(function (x) { return '<label class="f">' + x[1] + '<input name="v_' + x[0] + '" maxlength="12" placeholder="' + x[2] + '"></label>'; }).join('') + '</div></details>' +
      '<div class="row" style="margin-top:12px"><button class="btn" type="submit" style="min-height:50px;font-size:1.05rem">' + (window.NikoFeatures && !window.NikoFeatures.on('stickers') ? (pick ? 'Save visit' : 'Save') : pick ? 'Save visit and print slip' : 'Save and print sticker') + '</button><span class="small muted">' + (pick ? 'The visit slip with the token number prints.' : 'Registers the patient (new hospital number), saves the visit and prints the file sticker.') + '</span></div><div class="msg" id="regMsg"></div></div></form>' +
      '<div id="saved"></div>';
    if (q && !pick) search(q);
    var f = pick ? null : $('[name=name]'); if (f && !f.value) $('[data-c=q]').focus();
  }
  function defaultFee(type) { var f = S.meta.fees || {}; return type === 'followup' ? f.followup : type === 'emergency' ? f.emergency : type === 'new' ? f['new'] : ''; }
  var sT = null, sN = 0;
  function search(q) {
    clearTimeout(sT);
    sT = setTimeout(function () {
      var n = ++sN, box = $('#results'); if (!box) return;
      if (!String(q).trim()) { box.innerHTML = ''; return; }
      api('GET', '/api/c/patients?q=' + encodeURIComponent(q)).then(function (list) {
        if (n !== sN || !$('#results')) return;
        S.results = list;
        $('#results').innerHTML = list.length ? list.map(resRow).join('') : '<p class="small muted" style="margin:4px 0">No registered patient matches. Fill in the new-patient form below.</p>';
      }).catch(function () {});
    }, 220);
  }
  function resRow(p) {
    return '<div class="res"><div><span class="hn">' + esc(p.hn) + '</span> <b>' + esc(p.name) + '</b> <span class="muted small">' + esc(age(p)) + ' / ' + esc(p.sex) + ' · ' + esc(p.phone || 'no phone') + ' · ' + esc(p.address || '') + (p.lastVisit ? ' · last visit ' + esc(bsShort(p.lastVisit)) : '') + '</span></div>' +
      '<div class="row"><button class="btn sm blue" type="button" data-a="pick" data-id="' + esc(p.id) + '">New visit</button><button class="btn sm ghost" type="button" data-go="patient/' + esc(p.id) + '">Open</button></div></div>';
  }
  function readVisit(f) {
    var to = f.to.value, b = { type: f.type.value, fee: f.fee.value.trim(), payMode: f.payMode.value, reason: f.reason.value.trim(), vitals: {} };
    if (to.indexOf('d:') === 0) b.doctorId = to.slice(2); else if (to.indexOf('s:') === 0) b.service = to.slice(2);
    ['bp', 'pulse', 'temp', 'spo2', 'weight', 'height'].forEach(function (k) { var x = f['v_' + k]; if (x && x.value.trim()) b.vitals[k] = x.value.trim(); });
    if (S.prefill && S.prefill.bookingCode && S.prefill.doctorId === b.doctorId) b.bookingCode = S.prefill.bookingCode;
    return b;
  }
  function saveRegister(f, force) {
    var msg = $('#regMsg'), btn = $('button[type=submit]', f);
    var vb = readVisit(f);
    if (!vb.doctorId && !vb.service) return flash(msg, 'Choose the doctor or service.');
    if (vb.fee && !/^\d+(\.\d+)?$/.test(vb.fee)) return flash(msg, 'The fee must be a number.');
    btn.disabled = true; flash(msg, '');
    var step = S.pick ? Promise.resolve({ patient: S.pick, isNew: false }) : api('POST', '/api/c/patients', {
      name: f.name.value, age: f.age.value, ageUnit: f.ageUnit.value, dobBs: f.dobBs.value.trim(), sex: (f.querySelector('[name=sex]:checked') || {}).value || '', phone: f.phone.value, address: f.address.value, guardian: f.guardian.value, force: !!force
    }).then(function (j) { return { patient: j.patient, isNew: true }; });
    step.then(function (r) {
      vb.patientId = r.patient.id;
      return api('POST', '/api/c/visits', vb).then(function (j) {
        S.last = { patient: j.patient, visit: j.visit, isNew: r.isNew };
        S.pick = null; S.prefill = null; S.today = null;
        drawSaved();
        if (!window.NikoFeatures || window.NikoFeatures.on('stickers')) { if (r.isNew) printSticker(j.patient, j.visit); else printSlip(j.patient, j.visit); } // Phase 7: printing can be switched off
      }, function (e) {
        // the patient is registered but the visit failed: keep them picked so the visit can be saved again
        if (r.isNew) { S.pick = r.patient; drawRegister(); flash($('#regMsg'), 'Patient registered as ' + r.patient.hn + ', but the visit was not saved: ' + e.message); }
        throw e;
      });
    }).catch(function (e) {
      if (!$('#regMsg')) return;
      btn.disabled = false;
      if (e.status === 409 && e.data && e.data.duplicates) {
        S.results = e.data.duplicates.concat(S.results || []);
        $('#dups').innerHTML = '<div class="alert warn"><b>This patient may already be registered.</b> Use the existing record, or register as a new patient if it is a different person.<div class="results">' + e.data.duplicates.map(resRow).join('') + '</div><div class="row" style="margin-top:8px"><button class="btn sm ghost" type="button" data-a="force">It is a different person — register new</button></div></div>';
        return;
      }
      if (!e.login && !/visit was not saved/.test($('#regMsg').textContent)) flash($('#regMsg'), e.message);
    });
  }
  function drawSaved() {
    var l = S.last, p = l.patient, v = l.visit;
    $('#app').innerHTML = '<div class="card"><div class="alert ok">Saved. ' + esc(p.name) + ' — <span class="hn">' + esc(p.hn) + '</span> · token <b>' + esc(v.token) + '</b> for ' + esc(where(v)) + (v.billNo ? ' · bill <b>' + esc(v.billNo) + '</b>' : '') + '</div>' +
      '<div class="row" style="margin:10px 0"><button class="btn blue" type="button" data-a="print-sticker" data-pid="' + esc(p.id) + '">Print sticker</button><button class="btn blue" type="button" data-a="print-slip" data-id="' + esc(v.id) + '">Print visit slip</button><button class="btn ghost" type="button" data-a="print-front" data-pid="' + esc(p.id) + '">Print file front sheet</button>' + (v.billId ? '<a class="btn ghost" href="/api/b/bills/' + encodeURIComponent(v.billId) + '/pdf" target="_blank" rel="noopener">Bill ' + esc(v.billNo || '') + ' (PDF)</a>' : '') + (S.meta.billing && S.meta.me.cashier ? '<button class="btn ghost" type="button" data-a="b-same" data-id="' + esc(p.id) + '">Bill tests / services</button>' : '') + '</div>' +
      stickerOpts() + '<div class="row" style="margin-top:14px"><button class="btn" type="button" data-a="new-reg">Next patient</button><button class="btn ghost" type="button" data-go="patient/' + esc(p.id) + '">Open record</button><button class="btn ghost" type="button" data-go="today">Today’s queue</button></div></div>';
  }

  // Patient record
  function loadPatient(id) {
    if (!id) return go('register');
    $('#app').innerHTML = '<p class="muted">Loading…</p>';
    api('GET', '/api/c/patients/' + encodeURIComponent(id)).then(function (j) { S.patient = j; S.edit = false; drawPatient(); }).catch(function (e) { if (!e.login) $('#app').innerHTML = '<div class="alert err">' + esc(e.message) + '</div>'; });
  }
  function drawPatient() {
    var j = S.patient, p = j.patient;
    $('#app').innerHTML = '<div class="row" style="justify-content:space-between"><h1><span class="hn">' + esc(p.hn) + '</span> ' + esc(p.name) + '</h1><div class="row"><button class="btn" type="button" data-a="pick" data-id="' + esc(p.id) + '">New visit</button>' + (S.meta.billing && S.meta.me.cashier ? '<button class="btn blue" type="button" data-a="b-same" data-id="' + esc(p.id) + '">New bill</button>' : '') + '<button class="btn ghost" type="button" data-a="edit">' + (S.edit ? 'Close edit' : 'Edit details') + '</button></div></div>' +
      // Phase 5: the same patient in the dashboard (full record, admission, Emergency); provisional = quick-registered in Emergency
      '<div class="row" style="margin:-4px 0 12px">' + (p.provisional ? '<span class="chip waiting">Provisional – registered in Emergency; please complete the details</span>' : '') + (p.accountId ? '<span class="chip seen">Website account linked</span>' : '') +
      '<a class="btn sm ghost" href="/#/dashboard/record?hp=' + encodeURIComponent(p.id) + '">Patient record</a><a class="btn sm ghost" href="/#/dashboard/ward?admit=' + encodeURIComponent(p.id) + '">Admit</a><a class="btn sm ghost" href="/#/dashboard/er?new=1&amp;hp=' + encodeURIComponent(p.id) + '">Emergency</a></div>' +
      (S.edit ? editForm(p) : '<div class="card"><table class="t"><tbody>' + [['Age / sex', age(p) + ' / ' + p.sex + (p.dobBs ? ' (DOB ' + p.dobBs + ' BS)' : '')], ['Phone', p.phone || '—'], ['Address', p.address || '—'], ['Guardian', p.guardian || '—'], ['Registered', bs(p.createdAt) + ' (' + adShort(p.createdAt) + ')'], ['Note', p.note || '—']].map(function (x) { return '<tr><th style="width:140px">' + esc(x[0]) + '</th><td>' + esc(x[1]) + '</td></tr>'; }).join('') + '</tbody></table></div>') +
      '<div class="card"><h2>Print</h2><div class="row"><button class="btn blue" type="button" data-a="print-sticker" data-pid="' + esc(p.id) + '">File sticker</button><button class="btn blue" type="button" data-a="print-front" data-pid="' + esc(p.id) + '">A4 front sheet</button>' + (j.visits[0] ? '<button class="btn blue" type="button" data-a="print-slip" data-id="' + esc(j.visits[0].id) + '">Last visit slip</button>' : '') + '</div>' + stickerOpts() + '</div>' +
      (j.bills ? '<div class="card"><h2>Bills (' + j.bills.length + ')' + billDueNote(j.bills) + '</h2>' + billTable(j.bills, false) + '</div>' : '') +
      '<div class="card"><h2>Visits (' + j.visits.length + ')</h2>' + (j.visits.length ? '<div class="tw"><table class="t"><thead><tr><th>Date</th><th>Token</th><th>Doctor / service</th><th>Type</th><th>Fee</th><th>Status</th><th></th></tr></thead><tbody>' + j.visits.map(function (v) {
        return '<tr><td>' + esc(bsShort(v.date)) + ' <span class="muted small">' + esc(clock(v.at)) + '</span></td><td><b>' + esc(v.token) + '</b></td><td>' + esc(where(v)) + (v.reason ? '<div class="small muted">' + esc(v.reason) + '</div>' : '') + '</td><td>' + esc(TYPE[v.type] || v.type) + '</td><td>' + esc(v.fee != null ? money(v.fee) : '—') + ' <span class="small muted">' + esc(PAY[v.payMode] || '') + (v.billNo ? ' · ' + esc(v.billNo) : '') + '</span></td><td><span class="chip ' + esc(v.status) + '">' + esc(v.status) + '</span></td><td><button class="btn sm ghost" type="button" data-a="print-slip" data-id="' + esc(v.id) + '">Slip</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted">No visits yet.</p>') + '</div>' +
      '<div class="card"><h2>USG / Echo reports</h2>' + (j.imaging.length ? '<div class="results">' + j.imaging.map(function (r) { return '<div class="res"><div><b>' + esc(r.title) + '</b> <span class="muted small">' + esc(bsShort(r.date)) + (r.amended ? ' · amended' : '') + ' · ' + esc(r.reportedBy || '') + '</span></div><a class="btn sm blue" href="/api/p/imaging/' + encodeURIComponent(r.id) + '/pdf" target="_blank" rel="noopener">PDF / print</a></div>'; }).join('') + '</div>' : '<p class="muted">No final reports.</p>') + '</div>';
  }
  function editForm(p) {
    return '<form class="card" data-form="edit"><div class="grid g2"><label class="f">Full name<input name="name" required maxlength="80" value="' + esc(p.name) + '"></label>' +
      '<div class="grid g3"><label class="f">Age<input name="age" inputmode="numeric" maxlength="3" value="' + esc(p.age) + '"></label><label class="f">Unit<select name="ageUnit">' + opt('Y', 'Years', p.ageUnit) + opt('M', 'Months', p.ageUnit) + opt('D', 'Days', p.ageUnit) + '</select></label><label class="f">DOB (BS)<input name="dobBs" maxlength="10" value="' + esc(p.dobBs) + '"></label></div>' +
      '<label class="f">Sex<select name="sex">' + opt('Male', 'Male', p.sex) + opt('Female', 'Female', p.sex) + opt('Other', 'Other', p.sex) + '</select></label><label class="f">Phone<input name="phone" maxlength="20" value="' + esc(p.phone) + '"></label>' +
      '<label class="f">Address<input name="address" maxlength="200" value="' + esc(p.address) + '"></label><label class="f">Guardian<input name="guardian" maxlength="80" value="' + esc(p.guardian) + '"></label>' +
      '<label class="f" style="grid-column:1/-1">Note<input name="note" maxlength="300" value="' + esc(p.note) + '"></label></div><div class="row" style="margin-top:10px"><button class="btn" type="submit">Save changes</button></div><div class="msg"></div></form>';
  }

  // Day summary (Director, owner, management)
  function loadSummary() {
    $('#app').innerHTML = '<p class="muted">Loading…</p>';
    api('GET', '/api/c/summary?date=' + encodeURIComponent(S.date || '')).then(function (s) { S.sum = s; drawSummary(); }).catch(function (e) { if (!e.login) $('#app').innerHTML = '<div class="alert err">' + esc(e.message) + '</div>'; });
  }
  function drawSummary() {
    var s = S.sum;
    $('#app').innerHTML = '<div class="row" style="justify-content:space-between;margin-bottom:10px"><h1 style="margin:0">Day summary · ' + esc(bs(s.date)) + '</h1><div class="row"><input type="date" class="inp" data-c="date" value="' + esc(s.date) + '" style="max-width:200px" aria-label="Date"><a class="btn ghost sm" href="/api/c/register.csv?date=' + esc(s.date) + '">Download visit register (CSV)</a></div></div>' +
      '<div class="kpis">' + [[s.visits, 'Visits'], [s.registered, 'New registrations'], [s.waiting, 'Still waiting'], [s.cancelled, 'Cancelled'], [money(s.total), s.billing ? 'Collected, less refunds' : 'Collected (all modes)']].map(function (x) { return '<div class="kpi"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>' +
      '<div class="grid g2"><div class="card"><h2>Money by payment mode</h2>' + (s.billing ? '<p class="small muted" style="margin-top:0">From bills (payments less refunds' + (s.billing.refunds ? ', ' + esc(money(s.billing.refunds)) + ' refunded' : '') + '), plus fees of visits saved before billing started.' + (s.billing.duesCreated ? ' Left as due today: ' + esc(money(s.billing.duesCreated)) + '.' : '') + '</p>' : '') + '<table class="t"><tbody>' + Object.keys(s.money).map(function (k) { return '<tr><th>' + esc(PAY[k] || k) + '</th><td>' + s.money[k].count + (s.billing ? ' payments' : ' visits') + '</td><td><b>' + esc(money(s.money[k].amount)) + '</b></td></tr>'; }).join('') + '</tbody></table></div>' +
      '<div class="card"><h2>By type and service</h2><table class="t"><tbody>' + Object.keys(s.byType).map(function (k) { return '<tr><th>' + esc(TYPE[k] || k) + '</th><td>' + s.byType[k] + '</td></tr>'; }).join('') + Object.keys(s.byService).map(function (k) { return '<tr><th>' + esc(k) + '</th><td>' + s.byService[k] + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="card"><h2>By doctor</h2>' + (s.byDoctor.length ? '<table class="t"><thead><tr><th>Doctor</th><th>Visits</th><th>New</th><th>Follow-up</th><th>Waiting</th></tr></thead><tbody>' + s.byDoctor.map(function (d) { return '<tr><td>' + esc(d.name) + '</td><td><b>' + d.count + '</b></td><td>' + d['new'] + '</td><td>' + d.followup + '</td><td>' + d.waiting + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No OPD visits.</p>') + '</div>';
  }

  // --------------------------------------------------------- billing (Phase 4)
  // One bill: patient, items from the price list (type and press Enter), discount, one or more payments.
  // The server does the sums again in paisa and keeps the bill; this screen only helps type it fast.
  var R = window.NikoReceipt;
  function rs(n) { return R ? R.rs(n) : money(n); }
  function freshBill() { return { patient: null, items: [], disc: '', discPct: '', reason: '', pays: [{ mode: 'cash', amount: '', ref: '', auto: true }], sug: 0, saved: null, busy: false }; }
  function P(n) { return Math.round((Number(n) || 0) * 100); }
  function billSums() {
    var B = S.bill, sub = 0;
    B.items.forEach(function (it) { sub += Math.round((Number(it.qty) || 0) * P(it.rate)); });
    var disc = B.discPct !== '' ? Math.round(sub * (Number(B.discPct) || 0) / 100) : P(B.disc);
    var total = Math.max(0, sub - disc), paid = 0;
    B.pays.forEach(function (p) { paid += P(p.amount); });
    return { sub: sub / 100, disc: disc / 100, total: total / 100, paid: paid / 100, due: (total - paid) / 100, pct: sub ? disc * 100 / sub : 0 };
  }
  function loadPrices() {
    if (S.prices) return Promise.resolve(S.prices);
    return api('GET', '/api/b/prices').then(function (j) { S.prices = j; return j; });
  }
  function billMode() { return S.meta.payModes2 || ['cash', 'fonepay', 'esewa', 'card', 'bank']; }
  function chip(b) { return '<span class="chip ' + esc(b.status) + '">' + esc(b.status === 'due' ? 'due' : b.status) + '</span>'; }
  function drawBilling(pid) {
    S.bill = S.bill || freshBill();
    var app = $('#app');
    app.innerHTML = '<p class="muted">Loading…</p>';
    var steps = [S.meta.me.cashier ? loadPrices() : Promise.resolve(null)];
    if (pid && (!S.bill.patient || S.bill.patient.id !== pid)) steps.push(api('GET', '/api/c/patients/' + encodeURIComponent(pid)).then(function (j) { S.bill.patient = j.patient; }));
    Promise.all(steps).then(function () { billPage(); loadBillsToday(); }).catch(function (e) { if (!e.login) app.innerHTML = '<div class="alert err">' + esc(e.message) + '</div>'; });
  }
  function billPage() {
    var B = S.bill, m = S.meta;
    if (!m.me.cashier) {
      $('#app').innerHTML = '<h1>Bills · ' + esc(bs(S.date)) + '</h1><div class="alert">Nursing staff can look at bills. The counter cashier makes them and takes payments.</div><div class="card"><h2>Bills today</h2><div id="billsToday"><p class="muted">Loading…</p></div></div>';
      return;
    }
    if (B.saved) return billSaved();
    var pt = B.patient;
    $('#app').innerHTML = '<div class="row" style="justify-content:space-between;margin-bottom:6px"><h1 style="margin:0">New bill</h1><span class="muted">' + esc(bs(m.today)) + ' BS</span></div>' +
      '<div class="card">' + (pt ? '<div class="row" style="justify-content:space-between"><div><span class="hn">' + esc(pt.hn) + '</span> <b style="font-size:1.1rem">' + esc(pt.name) + '</b> <span class="muted">' + esc(age(pt)) + ' / ' + esc(pt.sex) + ' · ' + esc(pt.phone || 'no phone') + ' · ' + esc(pt.address || '') + '</span></div><div class="row"><button class="btn sm ghost" type="button" data-go="patient/' + esc(pt.id) + '">Open record</button><button class="btn sm ghost" type="button" data-a="b-unpick">Change patient</button></div></div>' :
        '<label class="f">Patient — search name, phone or hospital number<input class="search" type="search" data-c="bq" autocomplete="off" placeholder="e.g. 98…, Ram Thapa, NH-000123"></label><div class="results" id="bres"></div><p class="small muted" style="margin:6px 0 0">A new patient is registered first (Register / find) so the bill carries the hospital number.</p>') + '</div>' +
      '<div class="card"><h2>Items</h2><label class="f">Add a test or service — type the name or code, ↑ ↓ to choose, Enter to add<input class="search" type="search" id="iq" data-c="iq" autocomplete="off" placeholder="e.g. CBC, USG, consultation, LAB-…"></label><div id="sugs"></div>' +
      '<div class="tw" style="margin-top:10px"><table class="t bi"><thead><tr><th>Item</th><th style="width:90px">Qty</th><th style="width:130px">Rate (Rs)</th><th style="width:120px" class="n">Amount</th><th style="width:40px"></th></tr></thead><tbody id="bitems"></tbody></table></div>' +
      '<div class="grid g3" style="margin-top:10px"><label class="f">Discount (Rs)<input data-c="bdisc" inputmode="decimal" maxlength="9" value="' + esc(B.disc) + '"></label><label class="f">or discount %<input data-c="bpct" inputmode="decimal" maxlength="5" value="' + esc(B.discPct) + '"></label><label class="f">Reason for discount<input data-c="breason" maxlength="200" value="' + esc(B.reason) + '" placeholder="needed above 5%"></label></div>' +
      '<div class="tots" id="btots"></div></div>' +
      '<div class="card"><h2>Payment</h2><div id="bpays"></div><div class="row"><button class="btn sm ghost" type="button" data-a="b-split">+ Split payment (another mode)</button><span class="small muted">Leave the amount lower than the total to keep the rest as due (credit).</span></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn" type="button" data-a="b-save" id="bsave" style="min-height:50px;font-size:1.05rem">Save bill and print receipt</button><button class="btn ghost" type="button" data-a="b-clear">Clear</button></div><div class="msg" id="bmsg"></div></div>' +
      '<div class="card"><h2>Bills today</h2><div id="billsToday"><p class="muted">Loading…</p></div></div>';
    drawItems(); drawPays(); drawTots();
    var f = pt ? $('#iq') : $('[data-c=bq]'); if (f) f.focus();
  }
  function rateLocked(it) { return it.priceId && it.listed != null && !S.meta.me.manager; }
  function drawItems() {
    var box = $('#bitems'); if (!box) return;
    var cats = (S.prices && S.prices.categories || []).filter(function (c) { return c !== 'Pharmacy'; });
    box.innerHTML = S.bill.items.length ? S.bill.items.map(function (it, i) {
      return '<tr><td><b>' + esc(it.name) + '</b>' + (it.code ? ' <span class="small muted">' + esc(it.code) + '</span>' : '') +
        (it.priceId ? '<div class="small muted">' + esc(it.category) + '</div>' : '<div><select data-c="bcat" data-i="' + i + '" aria-label="Category">' + cats.map(function (c) { return opt(c, c, it.category); }).join('') + '</select></div>') +
        // Phase 7: whose work this item is (for the doctor share) — optional
        '<div><select data-c="bdoc" data-i="' + i + '" aria-label="Doctor for this item" class="small" style="max-width:220px">' + opt('', 'Doctor (optional)', it.doctorId || '') + (S.meta.doctors || []).map(function (d) { return opt(d.id, d.name, it.doctorId || ''); }).join('') + '</select></div></td>' +
        '<td><input data-c="bqty" data-i="' + i + '" inputmode="decimal" maxlength="6" value="' + esc(it.qty) + '" aria-label="Quantity"></td>' +
        '<td><input data-c="brate" data-i="' + i + '" inputmode="decimal" maxlength="9" value="' + esc(it.rate) + '" aria-label="Rate"' + (rateLocked(it) ? ' readonly title="Fixed price — give a discount instead"' : '') + '></td>' +
        '<td class="n" id="bamt' + i + '">' + esc(rs(Math.round((Number(it.qty) || 0) * P(it.rate)) / 100)) + '</td><td><button class="btn sm ghost" type="button" data-a="b-rm" data-i="' + i + '" aria-label="Remove ' + esc(it.name) + '">✕</button></td></tr>';
    }).join('') : '<tr><td colspan="5" class="muted">No items yet.</td></tr>';
  }
  function drawPays() {
    var box = $('#bpays'); if (!box) return;
    box.innerHTML = S.bill.pays.map(function (p, i) {
      return '<div class="payrow"><select data-c="pmode" data-i="' + i + '" aria-label="Payment mode">' + billMode().map(function (x) { return opt(x, PAY[x] || x, p.mode); }).join('') + '</select>' +
        '<input data-c="pamt" data-i="' + i + '" inputmode="decimal" maxlength="9" value="' + esc(p.amount) + '" placeholder="Amount (Rs)" aria-label="Amount paid">' +
        '<input data-c="pref" data-i="' + i + '" maxlength="60" value="' + esc(p.ref) + '" placeholder="' + (p.mode === 'cash' ? 'Reference (optional)' : 'Transaction / reference no.') + '" aria-label="Reference">' +
        (S.bill.pays.length > 1 ? '<button class="btn sm ghost" type="button" data-a="b-prm" data-i="' + i + '" aria-label="Remove payment">✕</button>' : '<span></span>') + '</div>';
    }).join('');
  }
  function drawTots() {
    var box = $('#btots'); if (!box) return;
    var s = billSums(), B = S.bill;
    // the first payment follows the total until someone types their own amount
    if (B.pays.length === 1 && B.pays[0].auto) { B.pays[0].amount = s.total ? String(s.total) : ''; var a0 = $('[data-c=pamt][data-i="0"]'); if (a0) a0.value = B.pays[0].amount; s = billSums(); }
    box.innerHTML = '<span>Subtotal</span><b>' + esc(rs(s.sub)) + '</b>' + (s.disc ? '<span>Discount' + (s.pct ? ' (' + s.pct.toFixed(1) + '%)' : '') + '</span><b>− ' + esc(rs(s.disc)) + '</b>' : '') +
      '<span class="big">Total</span><b class="big">' + esc(rs(s.total)) + '</b><span>Paid now</span><b>' + esc(rs(s.paid)) + '</b>' +
      '<span>' + (s.due < 0 ? 'Too much paid' : 'Due (credit)') + '</span><b class="' + (s.due ? 'duetxt' : '') + '">' + esc(rs(Math.abs(s.due))) + '</b>' +
      (s.total ? '<span style="grid-column:1/-1;text-align:right" class="small muted">' + esc(R ? R.words(s.total) : '') + '</span>' : '');
    S.bill.items.forEach(function (it, i) { var c = $('#bamt' + i); if (c) c.textContent = rs(Math.round((Number(it.qty) || 0) * P(it.rate)) / 100); });
  }
  function priceMatches(q) {
    q = String(q || '').toLowerCase().trim(); if (!q || !S.prices) return [];
    var words = q.split(/\s+/);
    return S.prices.list.filter(function (x) {
      if (x.category === 'Pharmacy') return false;
      var hay = (x.code + ' ' + x.name + ' ' + x.category).toLowerCase();
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    }).sort(function (a, b) { var ac = a.code.toLowerCase() === q ? 0 : a.name.toLowerCase().indexOf(q) === 0 ? 1 : 2, bc = b.code.toLowerCase() === q ? 0 : b.name.toLowerCase().indexOf(q) === 0 ? 1 : 2; return ac - bc || a.name.localeCompare(b.name); }).slice(0, 8);
  }
  function drawSugs() {
    var box = $('#sugs'), inp = $('#iq'); if (!box || !inp) return;
    var q = inp.value.trim(), list = priceMatches(q);
    S.bill.sugList = list;
    if (S.bill.sug >= list.length + (q.length >= 2 ? 1 : 0)) S.bill.sug = 0;
    if (!q) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="sugs" role="listbox">' + list.map(function (x, i) {
      return '<div class="sug' + (i === S.bill.sug ? ' on' : '') + '" role="option" data-a="b-add" data-i="' + i + '"><span><b>' + esc(x.name) + '</b> <span class="c">' + esc(x.code) + ' · ' + esc(x.category) + '</span></span><b>' + (x.price != null ? esc(rs(x.price)) : '<span class="c">rate at billing</span>') + '</b></div>';
    }).join('') + (q.length >= 2 ? '<div class="sug' + (S.bill.sug === list.length ? ' on' : '') + '" role="option" data-a="b-add" data-i="' + list.length + '"><span>Add “' + esc(q) + '” — not in the price list</span><span class="c">type the rate</span></div>' : '') + '</div>';
  }
  function addSug(i) {
    var B = S.bill, list = B.sugList || [], inp = $('#iq'), q = inp ? inp.value.trim() : '';
    var x = list[i], idx;
    if (x) {
      idx = B.items.map(function (it) { return it.priceId; }).indexOf(x.id);
      if (idx >= 0) B.items[idx].qty = String((Number(B.items[idx].qty) || 0) + 1);
      else { B.items.push({ priceId: x.id, code: x.code, name: x.name, category: x.category, qty: '1', rate: x.price != null ? String(x.price) : '', listed: x.price }); idx = B.items.length - 1; }
    } else if (q.length >= 2) { B.items.push({ name: q, category: 'Other', qty: '1', rate: '' }); idx = B.items.length - 1; }
    else return;
    if (inp) inp.value = '';
    B.sug = 0; drawSugs(); drawItems(); drawTots();
    var it = B.items[idx];
    var nx = it.rate === '' ? $('[data-c=brate][data-i="' + idx + '"]') : inp;
    if (nx) nx.focus();
  }
  function bsearch(q) {
    clearTimeout(sT);
    sT = setTimeout(function () {
      var n = ++sN, box = $('#bres'); if (!box) return;
      if (!String(q).trim()) { box.innerHTML = ''; return; }
      api('GET', '/api/c/patients?q=' + encodeURIComponent(q)).then(function (list) {
        if (n !== sN || !$('#bres')) return;
        S.results = list;
        $('#bres').innerHTML = list.length ? list.map(function (p) {
          return '<div class="res"><div><span class="hn">' + esc(p.hn) + '</span> <b>' + esc(p.name) + '</b> <span class="muted small">' + esc(age(p)) + ' / ' + esc(p.sex) + ' · ' + esc(p.phone || 'no phone') + ' · ' + esc(p.address || '') + '</span></div><button class="btn sm blue" type="button" data-a="b-pick" data-id="' + esc(p.id) + '">Bill this patient</button></div>';
        }).join('') : '<p class="small muted" style="margin:4px 0">No registered patient matches. Register the patient first.</p>';
      }).catch(function () {});
    }, 220);
  }
  function saveBill() {
    var B = S.bill, msg = $('#bmsg'), s = billSums();
    if (B.busy) return;
    if (!B.patient) return flash(msg, 'Choose the patient first.');
    if (!B.items.length) return flash(msg, 'Add at least one item.');
    for (var i = 0; i < B.items.length; i++) {
      var it = B.items[i];
      if (!(Number(it.qty) > 0)) return flash(msg, 'Check the quantity of “' + it.name + '”.');
      if (it.rate === '' || !(Number(it.rate) >= 0)) return flash(msg, 'Type the rate of “' + it.name + '”.');
    }
    if (s.due < 0) return flash(msg, 'The payment is more than the bill total.');
    if (s.disc && s.pct > 5 && B.reason.trim().length < 3) return flash(msg, 'Give the reason for the discount.');
    var body = {
      hpatientId: B.patient.id,
      items: B.items.map(function (it) { return { priceId: it.priceId, name: it.name, category: it.category, qty: it.qty, rate: it.rate, doctorId: it.doctorId || undefined }; }),
      discountReason: B.reason,
      payments: B.pays.filter(function (p) { return P(p.amount) > 0; }).map(function (p) { return { amount: p.amount, mode: p.mode, ref: p.ref }; }),
    };
    if (B.discPct !== '') body.discountPct = B.discPct; else body.discount = B.disc || 0;
    B.busy = true; $('#bsave').disabled = true; flash(msg, '');
    api('POST', '/api/b/bills', body).then(function (j) {
      B.busy = false; B.saved = j.bill; S.patient = null;
      billSaved(); printReceipt(j.bill);
    }).catch(function (e) { B.busy = false; var b = $('#bsave'); if (b) b.disabled = false; if (!e.login) flash($('#bmsg'), e.message); });
  }
  function billSaved() {
    var b = S.bill.saved;
    $('#app').innerHTML = '<div class="card"><div class="alert ok">Bill <b>' + esc(b.no) + '</b> saved — ' + esc(b.name) + (b.hn ? ' <span class="hn">' + esc(b.hn) + '</span>' : '') + ' · total <b>' + esc(rs(b.total)) + '</b>' + (b.due > 0 ? ' · <span class="duetxt">due ' + esc(rs(b.due)) + '</span>' : ' · paid') + '</div>' +
      '<div class="row" style="margin:10px 0"><button class="btn blue" type="button" data-a="b-receipt" data-id="' + esc(b.id) + '">Print receipt (80 mm)</button><a class="btn blue" href="/api/b/bills/' + encodeURIComponent(b.id) + '/pdf" target="_blank" rel="noopener">A4 bill (PDF)</a></div>' +
      '<div class="row"><button class="btn" type="button" data-a="b-new">Next bill</button>' + (b.hpatientId ? '<button class="btn ghost" type="button" data-a="b-same" data-id="' + esc(b.hpatientId) + '">Another bill for this patient</button><button class="btn ghost" type="button" data-go="patient/' + esc(b.hpatientId) + '">Open record</button>' : '') + '</div></div>' +
      '<div class="card"><h2>Bills today</h2><div id="billsToday"><p class="muted">Loading…</p></div></div>';
    loadBillsToday();
  }
  function loadBillsToday() {
    if (!$('#billsToday')) return;
    api('GET', '/api/b/bills?kind=general&date=' + encodeURIComponent(S.meta.today)).then(function (list) {
      S.billsToday = list;
      var box = $('#billsToday'); if (!box) return;
      box.innerHTML = billTable(list, true);
    }).catch(function (e) { var box = $('#billsToday'); if (box && !e.login) box.innerHTML = '<div class="alert err">' + esc(e.message) + '</div>'; });
  }
  // Bills of one patient or one day; rows with money still due are marked, and the cashier takes payment in place.
  function billTable(list, withName) {
    if (!list.length) return '<p class="muted">No bills.</p>';
    return '<div class="tw"><table class="t"><thead><tr><th>Bill no.</th><th>Date</th>' + (withName ? '<th>Patient</th>' : '') + '<th>Items</th><th>Total</th><th>Paid</th><th>Due</th><th>Status</th><th></th></tr></thead><tbody>' + list.map(function (b) {
      var open = b.status !== 'cancelled' && b.due > 0;
      return '<tr' + (open ? ' class="due"' : '') + '><td><b>' + esc(b.no) + '</b>' + (b.kind === 'pharmacy' ? ' <span class="small muted">pharmacy</span>' : '') + '</td><td>' + esc(bsShort(b.date)) + ' <span class="muted small">' + esc(clock(b.at)) + '</span></td>' +
        (withName ? '<td>' + esc(b.name) + (b.hn ? ' <span class="hn small">' + esc(b.hn) + '</span>' : '') + '</td>' : '') +
        '<td class="small">' + esc(b.items.map(function (x) { return x.name; }).join(', ').slice(0, 90)) + '</td><td>' + esc(rs(b.total)) + '</td><td>' + esc(rs(b.paid - (b.refunded || 0))) + '</td><td>' + (open ? '<span class="duetxt">' + esc(rs(b.due)) + '</span>' : '—') + '</td><td>' + chip(b) + '</td>' +
        '<td><div class="row" style="flex-wrap:nowrap">' + (open && S.meta.me.cashier ? '<button class="btn sm" type="button" data-a="b-payopen" data-id="' + esc(b.id) + '">Take payment</button>' : '') +
        '<button class="btn sm ghost" type="button" data-a="b-receipt" data-id="' + esc(b.id) + '">Receipt</button><a class="btn sm ghost" href="/api/b/bills/' + encodeURIComponent(b.id) + '/pdf" target="_blank" rel="noopener">PDF</a></div><div id="pay-' + esc(b.id) + '"></div></td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function billDueNote(list) {
    var due = 0; list.forEach(function (b) { if (b.status !== 'cancelled') due += P(b.due); });
    return due ? ' <span class="duetxt small">· ' + esc(rs(due / 100)) + ' due</span>' : '';
  }
  function findBill(id) {
    var all = [].concat(S.billsToday || [], (S.patient && S.patient.bills) || [], S.bill && S.bill.saved ? [S.bill.saved] : []);
    return all.filter(function (b) { return b.id === id; })[0] || null;
  }
  function payOpen(id) {
    var b = findBill(id), box = $('#pay-' + id); if (!b || !box) return;
    if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = '<form data-form="bpay" data-id="' + esc(id) + '" class="payrow" style="margin-top:6px;min-width:420px"><select name="mode" aria-label="Payment mode">' + billMode().map(function (x) { return opt(x, PAY[x] || x, 'cash'); }).join('') + '</select>' +
      '<input name="amount" inputmode="decimal" maxlength="9" value="' + esc(b.due) + '" aria-label="Amount"><input name="ref" maxlength="60" placeholder="Reference" aria-label="Reference"><button class="btn sm green" type="submit">Save</button><div class="msg" style="grid-column:1/-1"></div></form>';
    $('[name=amount]', box).focus();
  }
  function printReceipt(b) {
    if (!R) return window.open('/api/b/bills/' + encodeURIComponent(b.id) + '/pdf', '_blank');
    var h = S.meta.hospital, html = '<style>' + R.css + '</style>' + R.html(b, { name: h.name, address: h.address, phones: h.phones, pan: h.pan }, BS);
    // lay it out off screen once to know how long the paper must be
    var m = document.createElement('div'); m.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden'; m.innerHTML = html; document.body.appendChild(m);
    var mm = R.heightMm(b, m.querySelector('.rcpt')); document.body.removeChild(m);
    printJob(html, 'size:80mm ' + mm + 'mm;margin:0');
  }

  // ------------------------------------------------------------- printing
  var SIZES = { '100x50': 'File sticker 100 × 50 mm', '75x50': 'Sticker 75 × 50 mm', '50x25': 'Compact 50 × 25 mm', 'a4': 'A4 sheet of labels 2 × 7 (99.1 × 38.1 mm)' };
  function pref(k, d) { try { return localStorage.getItem('niko.counter.' + k) || d; } catch (_) { return d; } }
  function setPref(k, v) { try { localStorage.setItem('niko.counter.' + k, v); } catch (_) { /* private mode */ } }
  function stickerOpts() {
    var size = pref('size', '100x50');
    return '<div class="printopts" style="margin-top:8px"><label class="f">Sticker size<select data-c="size">' + Object.keys(SIZES).map(function (k) { return opt(k, SIZES[k], size); }).join('') + '</select></label>' +
      '<span class="printopts" id="a4opts"' + (size === 'a4' ? '' : ' hidden') + '><label class="f">Copies<input type="number" min="1" max="28" data-c="copies" value="' + esc(pref('copies', '2')) + '" style="max-width:90px"></label><label class="f">Start at label no. (1–14)<input type="number" min="1" max="14" data-c="startAt" value="1" style="max-width:110px"></label></span></div>';
  }
  function printJob(html, pageCss) {
    var area = $('#printArea'), st = $('#printPage');
    if (!st) { st = document.createElement('style'); st.id = 'printPage'; document.head.appendChild(st); }
    st.textContent = '@media print{@page{' + pageCss + '}html,body{margin:0;padding:0}}';
    area.innerHTML = html;
    document.body.classList.add('printing');
    var imgs = $$('img', area).filter(function (i) { return !i.complete; });
    var fire = function () { setTimeout(function () { window.print(); }, 30); };
    if (!imgs.length) fire(); else { var n = imgs.length; imgs.forEach(function (i) { i.onload = i.onerror = function () { if (--n === 0) fire(); }; }); setTimeout(function () { if (n > 0) { n = -1; fire(); } }, 1500); }
  }
  window.addEventListener('afterprint', function () { document.body.classList.remove('printing'); });
  function regDate(p) { return p.createdAt ? String(new Date(Date.parse(p.createdAt) + 345 * 60e3).toISOString()).slice(0, 10) : ''; }
  function stickerHtml(p, v, cls) {
    var h = S.meta.hospital, rd = regDate(p), dr = v && v.doctorId ? (v.doctorName || docName(v.doctorId)) : '', dept = v && v.doctorId ? docDept(v.doctorId) : v ? v.service : '';
    if (cls === 's50x25') return '<div class="stk ' + cls + '"><div class="h"><span>' + esc(h.name) + '</span></div><div class="hnrow"><span class="hnb">' + esc(p.hn) + '</span>' + code39Svg(p.hn) + '</div><div class="nm">' + esc(p.name) + '</div><div class="ln">' + esc(age(p)) + ' / ' + esc(p.sex) + (p.phone ? ' · ' + esc(p.phone) : '') + '</div></div>';
    return '<div class="stk ' + cls + '"><div class="h"><span>' + esc(h.name) + '</span><span>Reg. ' + esc(bsShort(rd)) + ' <small style="font-weight:400">(' + esc(adShort(rd)) + ')</small></span></div>' +
      '<div class="hnrow"><span class="hnb">' + esc(p.hn) + '</span>' + code39Svg(p.hn) + '</div><div class="nm">' + esc(p.name) + '</div>' +
      '<div class="ln"><b>' + esc(age(p)) + ' / ' + esc(p.sex) + '</b>' + (p.phone ? ' · ' + esc(p.phone) : '') + '</div><div class="ln">' + esc(p.address || '') + '</div>' +
      ((dr || dept) ? '<div class="ln">' + esc([dr, dept].filter(Boolean).join(' · ')) + '</div>' : '') + '</div>';
  }
  function lastVisitOf(p) { return S.last && S.last.patient.id === p.id ? S.last.visit : S.patient && S.patient.patient.id === p.id ? S.patient.visits[0] : null; }
  function printSticker(p, v) {
    var size = pref('size', '100x50');
    v = v || lastVisitOf(p);
    if (size !== 'a4') return printJob('<div class="pp">' + stickerHtml(p, v, 's' + size) + '</div>', 'size:' + size.replace('x', 'mm ') + 'mm;margin:0');
    var copies = Math.max(1, Math.min(28, parseInt(($('[data-c=copies]') || {}).value || pref('copies', '2'), 10) || 1));
    var at = Math.max(1, Math.min(14, parseInt(($('[data-c=startAt]') || {}).value || '1', 10) || 1));
    setPref('copies', String(copies));
    var cells = [], i, pages = [];
    for (i = 1; i < at; i++) cells.push('<div></div>');
    for (i = 0; i < copies; i++) cells.push(stickerHtml(p, v, ''));
    for (i = 0; i < cells.length; i += 14) pages.push('<div class="pp a4labels">' + cells.slice(i, i + 14).join('') + '</div>');
    printJob(pages.join(''), 'size:A4;margin:0');
  }
  function printFront(p, visits) {
    var h = S.meta.hospital, first = (visits || [])[0] || null, rd = regDate(p); // the first row holds the current (latest) visit
    var rows = '';
    for (var i = 0; i < 16; i++) {
      var x = i === 0 && first ? first : null;
      rows += '<tr><td>' + (x ? esc(bsShort(x.date)) : '') + '</td><td>' + (x ? esc(x.token) : '') + '</td><td>' + (x ? esc(where(x)) : '') + '</td><td>' + (x ? esc(x.reason || '') : '') + '</td><td></td><td></td></tr>';
    }
    var html = '<div class="pp fs"><div class="lh"><img src="/' + esc(String(h.logo || 'img/logo.png').replace(/^\//, '')) + '" alt=""><div><div class="n">' + esc(h.name) + '</div>' + (h.nameNe ? '<div style="font-size:11pt;font-weight:700">' + esc(h.nameNe) + '</div>' : '') + '<div class="a">' + esc(h.address) + '</div><div class="a">Phone: ' + esc(h.phones.join(', ')) + (h.email ? ' · ' + esc(h.email) : '') + '</div></div>' +
      '<div class="hnbox"><span style="font-size:8pt">HOSPITAL NO.</span><b>' + esc(p.hn) + '</b>' + code39Svg(p.hn) + '</div></div>' +
      '<h2>PATIENT FILE</h2><table class="pt"><tbody>' +
      '<tr><td class="k">Name</td><td class="big" colspan="3">' + esc(p.name) + '</td></tr>' +
      '<tr><td class="k">Age / Sex</td><td>' + esc(age(p)) + ' / ' + esc(p.sex) + (p.dobBs ? ' (DOB ' + esc(p.dobBs) + ' BS)' : '') + '</td><td class="k">Phone</td><td>' + esc(p.phone || '') + '</td></tr>' +
      '<tr><td class="k">Address</td><td colspan="3">' + esc(p.address || '') + '</td></tr>' +
      '<tr><td class="k">Guardian</td><td colspan="3">' + esc(p.guardian || '') + '</td></tr>' +
      '<tr><td class="k">Registered</td><td>' + esc(bs(rd)) + ' BS <span style="font-size:8.5pt">(' + esc(adShort(rd)) + ')</span></td><td class="k">Doctor / dept.</td><td>' + esc(first ? [where(first), first.doctorId ? docDept(first.doctorId) : ''].filter(Boolean).join(' · ') : '') + '</td></tr>' +
      '<tr><td class="k">Allergies</td><td colspan="3" style="height:10mm"></td></tr></tbody></table>' +
      '<table class="vt"><thead><tr><th style="width:24mm">Date (BS)</th><th style="width:12mm">Token</th><th style="width:44mm">Doctor / service</th><th>Complaint</th><th style="width:40mm">Diagnosis / notes</th><th style="width:16mm">Sign</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    printJob(html, 'size:A4;margin:0');
  }
  function printSlip(p, v) {
    var h = S.meta.hospital, dept = v.doctorId ? docDept(v.doctorId) : '';
    var html = '<div class="pp slip"><b style="font-size:11pt">' + esc(h.name) + '</b><div style="font-size:8pt">' + esc(h.phones.join(', ')) + '</div><hr><div class="lbl">Token</div><div class="tk">' + esc(v.token) + '</div>' +
      '<div style="font-size:12pt;font-weight:700">' + esc(where(v)) + '</div>' + (dept ? '<div style="font-size:9pt">' + esc(dept) + '</div>' : '') + '<hr>' +
      '<table><tbody><tr><td>Date</td><td>' + esc(bs(v.date)) + ' BS</td></tr><tr><td>Time</td><td>' + esc(clock(v.at)) + '</td></tr><tr><td>Patient</td><td>' + esc(p.name) + '</td></tr><tr><td>Age / sex</td><td>' + esc(age(p)) + ' / ' + esc(p.sex) + '</td></tr><tr><td>Hospital no.</td><td>' + esc(p.hn) + '</td></tr><tr><td>Visit</td><td>' + esc(TYPE[v.type] || v.type) + '</td></tr>' +
      '<tr><td>Fee</td><td>' + esc(v.fee != null ? money(v.fee) : '—') + '</td></tr><tr><td>Paid by</td><td>' + esc(PAY[v.payMode] || v.payMode) + '</td></tr>' + (v.billNo ? '<tr><td>Bill no.</td><td>' + esc(v.billNo) + '</td></tr>' : '') + '</tbody></table><hr>' + code39Svg(p.hn) + '<div style="font-size:7.5pt;margin-top:2mm">Please keep this slip and wait for your token to be called.</div></div>';
    printJob(html, 'size:80mm ' + (v.billNo ? 138 : 130) + 'mm;margin:0'); // one more line when the slip carries the bill number
  }
  // Find the patient / visit for a print button wherever it is on the page.
  function findVisit(id) {
    var all = [];
    if (S.today) all = all.concat(S.today.visits.map(function (v) { return { v: v, p: v.patient }; }));
    if (S.patient) all = all.concat(S.patient.visits.map(function (v) { return { v: v, p: S.patient.patient }; }));
    if (S.last) all.push({ v: S.last.visit, p: S.last.patient });
    return all.filter(function (x) { return x.v.id === id && x.p; })[0] || null;
  }
  function findPatient(id) {
    if (S.patient && S.patient.patient.id === id) return Promise.resolve(S.patient);
    return api('GET', '/api/c/patients/' + encodeURIComponent(id));
  }

  // --------------------------------------------------------------- events
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]');
    if (g) { e.preventDefault(); if (g.getAttribute('data-go') === 'register') { S.pick = null; S.prefill = null; } if (g.getAttribute('data-go') === 'billing' && S.bill && S.bill.saved) S.bill = freshBill(); go(g.getAttribute('data-go')); return; }
    var el = e.target.closest('[data-a]'); if (!el) return;
    var a = el.getAttribute('data-a'), id = el.getAttribute('data-id');
    if (a === 'logout') { api('POST', '/api/acct/logout', {}).then(function () { S = fresh(); showLogin('You are signed out.'); }).catch(function () {}); }
    else if (a === 'reload') location.reload();
    else if (a === 'refresh') loadToday();
    else if (a === 'vstatus') {
      el.disabled = true;
      api('PATCH', '/api/c/visits/' + encodeURIComponent(id), { status: el.getAttribute('data-s') }).then(function () { if (S.view === 'today') loadToday(); else if (S.patient) loadPatient(S.patient.patient.id); }).catch(function (er) { el.disabled = false; if (!er.login) alert(er.message); });
    } else if (a === 'arrived') {
      var b = S.today.bookings.filter(function (x) { return x.code === el.getAttribute('data-code'); })[0]; if (!b) return;
      S.pick = null;
      S.prefill = { bookingCode: b.code, name: b.name, age: b.age, sex: b.gender, phone: b.phone, reason: b.reason, doctorId: b.doctorId, type: 'new' };
      go('register');
    } else if (a === 'clear-prefill') { S.prefill = null; drawRegister(); }
    else if (a === 'pick') {
      var p = S.results.filter(function (x) { return x.id === id; })[0] || (S.patient && S.patient.patient.id === id ? S.patient.patient : null);
      if (!p) return;
      S.pick = p; if (S.prefill) S.prefill.type = 'followup';
      if (S.view !== 'register') go('register'); else drawRegister();
    } else if (a === 'unpick') { S.pick = null; drawRegister(); }
    else if (a === 'force') { var f = $('[data-form=register]'); if (f) saveRegister(f, true); }
    else if (a === 'new-reg') { S.pick = null; S.prefill = null; go('register'); }
    else if (a === 'edit') { S.edit = !S.edit; drawPatient(); }
    else if (a === 'print-slip') { var x = findVisit(id); if (x) printSlip(x.p, x.v); }
    else if (a === 'b-pick') { var bp = S.results.filter(function (r) { return r.id === id; })[0]; if (bp) { S.bill.patient = bp; billPage(); loadBillsToday(); } }
    else if (a === 'b-unpick') { S.bill.patient = null; billPage(); loadBillsToday(); }
    else if (a === 'b-same') { S.bill = freshBill(); go('billing/' + id); }
    else if (a === 'b-new' || a === 'b-clear') { S.bill = freshBill(); go('billing'); }
    else if (a === 'b-add') addSug(+el.getAttribute('data-i'));
    else if (a === 'b-rm') { S.bill.items.splice(+el.getAttribute('data-i'), 1); drawItems(); drawTots(); }
    else if (a === 'b-split') { S.bill.pays.forEach(function (p) { p.auto = false; }); S.bill.pays.push({ mode: 'fonepay', amount: '', ref: '' }); drawPays(); drawTots(); }
    else if (a === 'b-prm') { S.bill.pays.splice(+el.getAttribute('data-i'), 1); drawPays(); drawTots(); }
    else if (a === 'b-save') saveBill();
    else if (a === 'b-payopen') payOpen(id);
    else if (a === 'b-receipt') {
      var rb = findBill(id);
      (rb ? Promise.resolve({ bill: rb }) : api('GET', '/api/b/bills/' + encodeURIComponent(id))).then(function (j) { printReceipt(j.bill); }).catch(function (er) { if (!er.login) alert(er.message); });
    }
    else if (a === 'print-sticker' || a === 'print-front') {
      findPatient(el.getAttribute('data-pid')).then(function (j) { if (a === 'print-sticker') printSticker(j.patient, j.visits[0]); else printFront(j.patient, j.visits); }).catch(function (er) { if (!er.login) alert(er.message); });
    }
  });
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-c');
    if (c === 'q') search(e.target.value);
    else if (c === 'bq') bsearch(e.target.value);
    else if (c === 'iq') { S.bill.sug = 0; drawSugs(); }
    else if (c && S.bill && e.target.hasAttribute('data-i') && /^(bqty|brate|pamt|pref)$/.test(c)) {
      var i = +e.target.getAttribute('data-i'), val = e.target.value;
      if (c === 'bqty') S.bill.items[i].qty = val; else if (c === 'brate') S.bill.items[i].rate = val;
      else if (c === 'pamt') { S.bill.pays[i].amount = val; S.bill.pays[i].auto = false; } else S.bill.pays[i].ref = val;
      drawTots();
    } else if (c === 'bdisc' || c === 'bpct' || c === 'breason') {
      if (c === 'bdisc') { S.bill.disc = e.target.value; if (e.target.value) { S.bill.discPct = ''; var pc = $('[data-c=bpct]'); if (pc) pc.value = ''; } }
      else if (c === 'bpct') { S.bill.discPct = e.target.value; if (e.target.value) { S.bill.disc = ''; var dc = $('[data-c=bdisc]'); if (dc) dc.value = ''; } }
      else S.bill.reason = e.target.value;
      drawTots();
    }
  });
  // the item box: arrow keys move through the suggestions, Enter adds; Enter in qty / rate goes back to the item box
  document.addEventListener('keydown', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-c');
    if (c === 'iq') {
      var n = (S.bill.sugList || []).length + (e.target.value.trim().length >= 2 ? 1 : 0);
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); S.bill.sug = (S.bill.sug + 1) % n; drawSugs(); }
      else if (e.key === 'ArrowUp' && n) { e.preventDefault(); S.bill.sug = (S.bill.sug - 1 + n) % n; drawSugs(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (n) addSug(S.bill.sug); }
      else if (e.key === 'Escape') { e.target.value = ''; drawSugs(); }
    } else if ((c === 'bqty' || c === 'brate') && e.key === 'Enter') { e.preventDefault(); var q = $('#iq'); if (q) q.focus(); }
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-c');
    if (c === 'date' && e.target.value) { S.date = e.target.value; if (S.view === 'summary') loadSummary(); else { S.today = null; loadToday(); } }
    else if (c === 'bcat') S.bill.items[+e.target.getAttribute('data-i')].category = e.target.value;
    else if (c === 'bdoc') S.bill.items[+e.target.getAttribute('data-i')].doctorId = e.target.value;
    else if (c === 'pmode') { S.bill.pays[+e.target.getAttribute('data-i')].mode = e.target.value; drawPays(); }
    else if (c === 'size') { setPref('size', e.target.value); var o = $('#a4opts'); if (o) o.hidden = e.target.value !== 'a4'; }
    else if (c === 'type') {
      // the fee follows the visit type unless someone typed their own amount
      var f = e.target.form, was = f.getAttribute('data-was') || f.getAttribute('data-type0');
      if (f.fee && (!f.fee.value || f.fee.value === String(defaultFee(was)))) f.fee.value = defaultFee(e.target.value);
      f.setAttribute('data-was', e.target.value);
    }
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
    } else if (k === 'register') saveRegister(f, false);
    else if (k === 'bpay') {
      var bid = f.getAttribute('data-id'), bm = $('.msg', f), sb = $('button[type=submit]', f);
      sb.disabled = true; flash(bm, '');
      api('POST', '/api/b/bills/' + encodeURIComponent(bid) + '/pay', { amount: f.amount.value.trim(), mode: f.mode.value, ref: f.ref.value })
        .then(function (j) {
          printReceipt(j.bill);
          if (S.view === 'patient' && S.patient) loadPatient(S.patient.patient.id); else loadBillsToday();
        }).catch(function (er) { sb.disabled = false; if (!er.login) flash(bm, er.message); });
    }
    else if (k === 'edit') {
      var p = S.patient.patient;
      api('PATCH', '/api/c/patients/' + encodeURIComponent(p.id), { name: f.name.value, age: f.age.value, ageUnit: f.ageUnit.value, dobBs: f.dobBs.value.trim(), sex: f.sex.value, phone: f.phone.value, address: f.address.value, guardian: f.guardian.value, note: f.note.value })
        .then(function () { loadPatient(p.id); }).catch(function (er) { if (!er.login) flash($('.msg', f), er.message); });
    }
  });
  // Type-ahead (typeahead.js, feature "typeahead"): the patient boxes suggest registered patients while typing; picking
  // one does what its "New visit" / "Bill this patient" button does.
  var TA = window.NikoTypeahead;
  if (TA) {
    var pickThen = function (fn) { return function (it) { findPatient(it.id).then(function (j) { fn(j.patient); }).catch(function (er) { if (!er.login) alert(er.message); }); }; };
    TA.auto('[data-c=q]', { source: TA.remote('patient'), onPick: pickThen(function (p) { S.pick = p; if (S.prefill) S.prefill.type = 'followup'; if (S.view !== 'register') go('register'); else drawRegister(); }) });
    TA.auto('[data-c=bq]', { source: TA.remote('patient'), onPick: pickThen(function (p) { S.bill.patient = p; billPage(); loadBillsToday(); }) });
  }
  start();
}());
