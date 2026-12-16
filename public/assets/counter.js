/* NIKO Hospital — counter (reception) desk: today's queue, register / find patients, visits with tokens,
   file stickers (Code 39 barcode of the hospital number), A4 file front sheet and the 80 mm visit slip.
   No inline scripts (the site's CSP is script-src 'self'): every action is a data-a attribute handled below. */
(function () {
  'use strict';
  // ------------------------------------------------------------ Code 39
  // 9 elements per character (bar, space, bar, …), 1 = wide. Start/stop is "*". No check digit.
  var C39 = {
    '0': '000110100', '1': '100100001', '2': '001100001', '3': '101100000', '4': '000110001', '5': '100110000', '6': '001110000', '7': '000100101',
    '8': '100100100', '9': '001100100', 'A': '100001001', 'B': '001001001', 'C': '101001000', 'D': '000011001', 'E': '100011000', 'F': '001011000',
    'G': '000001101', 'H': '100001100', 'I': '001001100', 'J': '000011100', 'K': '100000011', 'L': '001000011', 'M': '101000010', 'N': '000010011',
    'O': '100010010', 'P': '001010010', 'Q': '000000111', 'R': '100000110', 'S': '001000110', 'T': '000010110', 'U': '110000001', 'V': '011000001',
    'W': '111000000', 'X': '010010001', 'Y': '110010000', 'Z': '011010000', '-': '010000101', '.': '110000100', ' ': '011000100', '$': '010101000',
    '/': '010100010', '+': '010001010', '%': '000101010', '*': '010010100'
  };
  var WIDE = 2.5, QUIET = 10;
  // Bars as [x, width] in narrow-module units, plus the total width (with quiet zones).
  function code39Bars(text) {
    var s = '*' + String(text).toUpperCase().replace(/[^0-9A-Z\-. $\/+%]/g, '') + '*', x = QUIET, bars = [];
    for (var i = 0; i < s.length; i++) {
      var p = C39[s.charAt(i)];
      for (var j = 0; j < 9; j++) { var w = p.charAt(j) === '1' ? WIDE : 1; if (j % 2 === 0) bars.push([x, w]); x += w; }
      if (i < s.length - 1) x += 1; // narrow gap between characters
    }
    return { bars: bars, width: x + QUIET };
  }
  function code39Svg(text) {
    var c = code39Bars(text);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + c.width + ' 40" preserveAspectRatio="none" role="img" aria-label="' + esc(text) + '" shape-rendering="crispEdges"><rect width="' + c.width + '" height="40" fill="#fff"/>' +
      c.bars.map(function (b) { return '<rect x="' + b[0] + '" y="0" width="' + b[1] + '" height="40" fill="#000"/>'; }).join('') + '</svg>';
  }
  if (typeof document === 'undefined') { if (typeof module === 'object') module.exports = { code39Bars: code39Bars, C39: C39 }; return; }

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
  function start() {
    api('GET', '/api/acct/me').then(function (j) {
      S.me = j.account;
      if (!S.me) return showLogin('');
      return api('GET', '/api/c/meta').then(function (m) {
        S.meta = m; S.date = m.today;
        $('#nav').hidden = false; $('#navSummary').hidden = !m.me.summary;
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
    if (['today', 'register', 'patient', 'summary'].indexOf(name) < 0) name = 'today';
    if (name === 'summary' && !(S.meta && S.meta.me.summary)) name = 'today';
    S.view = name; S.hash = v;
    if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
    $$('#nav [data-go]').forEach(function (b) { if (b.getAttribute('data-go') === name || (name === 'patient' && b.getAttribute('data-go') === 'register')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (name === 'today') loadToday();
    else if (name === 'register') drawRegister();
    else if (name === 'patient') loadPatient(parts[1]);
    else if (name === 'summary') loadSummary();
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
        return '<div class="card"><h2>' + esc(g.title) + ' <span class="muted small">' + esc(g.sub) + ' · ' + g.list.filter(function (v) { return v.status === 'waiting'; }).length + ' waiting</span></h2><div class="q">' + g.list.map(qrow).join('') + '</div></div>';
      }).join('') : '<div class="card muted">No visits yet for this day.</div>');
  }
  function qrow(v) {
    var p = v.patient || {};
    return '<div class="qrow ' + esc(v.status) + '"><div class="tok">' + esc(v.token) + '</div><div><b>' + esc(p.name) + '</b> <span class="hn small">' + esc(v.hn) + '</span> <span class="muted small">' + esc(age(p)) + (p.sex ? ' / ' + esc(p.sex) : '') + '</span> <span class="chip ' + esc(v.status) + '">' + esc(v.status) + '</span>' +
      '<div class="small muted">' + esc(clock(v.at)) + ' · ' + esc(TYPE[v.type] || v.type) + (v.doctorId && v.service && v.service !== 'OPD' ? ' · ' + esc(v.service) : '') + ' · ' + esc(v.fee != null ? money(v.fee) : 'no fee') + ' ' + esc(PAY[v.payMode] || '') + (v.bookingCode ? ' · booked online ' + esc(v.bookingCode) : '') + (v.reason ? ' · ' + esc(v.reason) : '') + '</div></div>' +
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
      '<div class="row" style="margin-top:12px"><button class="btn" type="submit" style="min-height:50px;font-size:1.05rem">' + (pick ? 'Save visit and print slip' : 'Save and print sticker') + '</button><span class="small muted">' + (pick ? 'The visit slip with the token number prints.' : 'Registers the patient (new hospital number), saves the visit and prints the file sticker.') + '</span></div><div class="msg" id="regMsg"></div></div></form>' +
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
        if (r.isNew) printSticker(j.patient, j.visit); else printSlip(j.patient, j.visit);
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
    $('#app').innerHTML = '<div class="card"><div class="alert ok">Saved. ' + esc(p.name) + ' — <span class="hn">' + esc(p.hn) + '</span> · token <b>' + esc(v.token) + '</b> for ' + esc(where(v)) + '</div>' +
      '<div class="row" style="margin:10px 0"><button class="btn blue" type="button" data-a="print-sticker" data-pid="' + esc(p.id) + '">Print sticker</button><button class="btn blue" type="button" data-a="print-slip" data-id="' + esc(v.id) + '">Print visit slip</button><button class="btn ghost" type="button" data-a="print-front" data-pid="' + esc(p.id) + '">Print file front sheet</button></div>' +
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
    $('#app').innerHTML = '<div class="row" style="justify-content:space-between"><h1><span class="hn">' + esc(p.hn) + '</span> ' + esc(p.name) + '</h1><div class="row"><button class="btn" type="button" data-a="pick" data-id="' + esc(p.id) + '">New visit</button><button class="btn ghost" type="button" data-a="edit">' + (S.edit ? 'Close edit' : 'Edit details') + '</button></div></div>' +
      (S.edit ? editForm(p) : '<div class="card"><table class="t"><tbody>' + [['Age / sex', age(p) + ' / ' + p.sex + (p.dobBs ? ' (DOB ' + p.dobBs + ' BS)' : '')], ['Phone', p.phone || '—'], ['Address', p.address || '—'], ['Guardian', p.guardian || '—'], ['Registered', bs(p.createdAt) + ' (' + adShort(p.createdAt) + ')'], ['Note', p.note || '—']].map(function (x) { return '<tr><th style="width:140px">' + esc(x[0]) + '</th><td>' + esc(x[1]) + '</td></tr>'; }).join('') + '</tbody></table></div>') +
      '<div class="card"><h2>Print</h2><div class="row"><button class="btn blue" type="button" data-a="print-sticker" data-pid="' + esc(p.id) + '">File sticker</button><button class="btn blue" type="button" data-a="print-front" data-pid="' + esc(p.id) + '">A4 front sheet</button>' + (j.visits[0] ? '<button class="btn blue" type="button" data-a="print-slip" data-id="' + esc(j.visits[0].id) + '">Last visit slip</button>' : '') + '</div>' + stickerOpts() + '</div>' +
      '<div class="card"><h2>Visits (' + j.visits.length + ')</h2>' + (j.visits.length ? '<div class="tw"><table class="t"><thead><tr><th>Date</th><th>Token</th><th>Doctor / service</th><th>Type</th><th>Fee</th><th>Status</th><th></th></tr></thead><tbody>' + j.visits.map(function (v) {
        return '<tr><td>' + esc(bsShort(v.date)) + ' <span class="muted small">' + esc(clock(v.at)) + '</span></td><td><b>' + esc(v.token) + '</b></td><td>' + esc(where(v)) + (v.reason ? '<div class="small muted">' + esc(v.reason) + '</div>' : '') + '</td><td>' + esc(TYPE[v.type] || v.type) + '</td><td>' + esc(v.fee != null ? money(v.fee) : '—') + ' <span class="small muted">' + esc(PAY[v.payMode] || '') + '</span></td><td><span class="chip ' + esc(v.status) + '">' + esc(v.status) + '</span></td><td><button class="btn sm ghost" type="button" data-a="print-slip" data-id="' + esc(v.id) + '">Slip</button></td></tr>';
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
      '<div class="kpis">' + [[s.visits, 'Visits'], [s.registered, 'New registrations'], [s.waiting, 'Still waiting'], [s.cancelled, 'Cancelled'], [money(s.total), 'Collected (all modes)']].map(function (x) { return '<div class="kpi"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>' +
      '<div class="grid g2"><div class="card"><h2>Money by payment mode</h2><table class="t"><tbody>' + Object.keys(s.money).map(function (k) { return '<tr><th>' + esc(PAY[k] || k) + '</th><td>' + s.money[k].count + ' visits</td><td><b>' + esc(money(s.money[k].amount)) + '</b></td></tr>'; }).join('') + '</tbody></table></div>' +
      '<div class="card"><h2>By type and service</h2><table class="t"><tbody>' + Object.keys(s.byType).map(function (k) { return '<tr><th>' + esc(TYPE[k] || k) + '</th><td>' + s.byType[k] + '</td></tr>'; }).join('') + Object.keys(s.byService).map(function (k) { return '<tr><th>' + esc(k) + '</th><td>' + s.byService[k] + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="card"><h2>By doctor</h2>' + (s.byDoctor.length ? '<table class="t"><thead><tr><th>Doctor</th><th>Visits</th><th>New</th><th>Follow-up</th><th>Waiting</th></tr></thead><tbody>' + s.byDoctor.map(function (d) { return '<tr><td>' + esc(d.name) + '</td><td><b>' + d.count + '</b></td><td>' + d['new'] + '</td><td>' + d.followup + '</td><td>' + d.waiting + '</td></tr>'; }).join('') + '</tbody></table>' : '<p class="muted">No OPD visits.</p>') + '</div>';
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
      '<tr><td>Fee</td><td>' + esc(v.fee != null ? money(v.fee) : '—') + '</td></tr><tr><td>Paid by</td><td>' + esc(PAY[v.payMode] || v.payMode) + '</td></tr></tbody></table><hr>' + code39Svg(p.hn) + '<div style="font-size:7.5pt;margin-top:2mm">Please keep this slip and wait for your token to be called.</div></div>';
    printJob(html, 'size:80mm 130mm;margin:0');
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
    if (g) { e.preventDefault(); if (g.getAttribute('data-go') === 'register') { S.pick = null; S.prefill = null; } go(g.getAttribute('data-go')); return; }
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
    else if (a === 'print-sticker' || a === 'print-front') {
      findPatient(el.getAttribute('data-pid')).then(function (j) { if (a === 'print-sticker') printSticker(j.patient, j.visits[0]); else printFront(j.patient, j.visits); }).catch(function (er) { if (!er.login) alert(er.message); });
    }
  });
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-c');
    if (c === 'q') search(e.target.value);
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-c');
    if (c === 'date' && e.target.value) { S.date = e.target.value; if (S.view === 'summary') loadSummary(); else { S.today = null; loadToday(); } }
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
    } else if (k === 'register') saveRegister(f, false);
    else if (k === 'edit') {
      var p = S.patient.patient;
      api('PATCH', '/api/c/patients/' + encodeURIComponent(p.id), { name: f.name.value, age: f.age.value, ageUnit: f.ageUnit.value, dobBs: f.dobBs.value.trim(), sex: f.sex.value, phone: f.phone.value, address: f.address.value, guardian: f.guardian.value, note: f.note.value })
        .then(function () { loadPatient(p.id); }).catch(function (er) { if (!er.login) flash($('.msg', f), er.message); });
    }
  });
  start();
}());
