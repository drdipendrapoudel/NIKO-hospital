/* NIKO Hospital — lab portal, part 12: MediMaster data (feature "labArchive"; lib/lis-mm-people.js).
   MediMaster's patients and doctors, copied here read only so the lab can switch over fully, and NIKO's totals next to
   MediMaster's own dashboard (the lab admin types its figures: patients, doctors, bills in all / this month / today,
   pending) with match / differs. Tabs: Totals, Doctors, Patients; a patient opens with the bills copied for them.
   No inline scripts or handlers (CSP script-src 'self'); every action is a data-a / data-form / data-go attribute. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, esc = L.esc, api = L.api, fail = L.fail, chip = L.chip;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  var on = function () { return !NF || NF.on('labArchive'); };
  var P = { q: '', page: 0, dq: '', dall: false, msg: null };
  L.NAV.push({ k: 'mmdata', label: 'MediMaster data', show: function () { return S.me && S.me.lab && on(); } });

  function nf(n) { return n == null ? '—' : Number(n).toLocaleString('en-IN'); }
  function day(d) { return d ? String(d).slice(0, 10) : ''; }
  function ageSex(p) { return [p.age ? p.age + (p.ageType ? ' ' + p.ageType.charAt(0).toUpperCase() : '') : '', p.sex ? p.sex.charAt(0).toUpperCase() : ''].filter(Boolean).join('/'); }
  function stChip(s) { return chip(s === 'completed' || s === 'dispatched' ? 'verified' : s === 'cancelled' ? 'cancelled' : 'pending', s || '—'); }
  function tabs(cur) {
    return '<div class="tabs2" role="tablist">' + [['', 'Totals'], ['doctors', 'Doctors'], ['patients', 'Patients']].map(function (x) {
      return '<button type="button" role="tab" data-go="mmdata' + (x[0] ? '/' + x[0] : '') + '"' + (x[0] === cur ? ' aria-current="page" aria-selected="true"' : ' aria-selected="false"') + '>' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function head(cur) { return '<h1>MediMaster data <span class="small muted">copied read only</span></h1>' + tabs(cur); }
  function msgBox() { var m = P.msg; P.msg = null; return m ? '<div class="alert ' + (m.kind || 'ok') + '">' + esc(m.text) + '</div>' : ''; }

  V.mmdata = function (parts) {
    var k = parts && parts[0];
    if (k === 'doctors') return doctors();
    if (k === 'patients') return parts[1] ? patient(parts[1]) : patients();
    return totals();
  };

  // ------------------------------------------------------------- totals
  function totals() {
    L.loading();
    api('GET', '/api/l/mm/people/summary').then(function (d) {
      var dash = d.dash || {}, last = d.copied && d.copied.last;
      var rows = d.compare.map(function (r) {
        var res = r.state === 'none' ? '<span class="muted small">type MediMaster’s figure</span>' : r.state === 'match' ? chip('ok', 'Match') : chip('bad', 'Differs by ' + (r.diff > 0 ? '+' : '') + nf(r.diff));
        return '<tr><td><b>' + esc(r.label) + '</b><br><span class="small muted">' + esc(r.how) + '</span></td><td class="num"><b>' + nf(r.niko) + '</b></td><td class="num">' + nf(r.mm) + '</td><td>' + res + '</td></tr>';
      }).join('');
      var form = d.canAdmin ? '<div class="card"><h2>MediMaster’s dashboard figures</h2><p class="small">Type the figures as MediMaster’s dashboard shows them now; the table above says which agree.</p>' +
        '<form class="grid g3" data-form="mmd-dash">' + [['patients', 'Patients'], ['doctors', 'Doctors'], ['total', 'Bills in all'], ['month', 'Bills this month'], ['today', 'Bills today'], ['pending', 'Pending']].map(function (x) {
          return '<label class="f">' + x[1] + '<input class="inp" name="' + x[0] + '" inputmode="numeric" maxlength="9" autocomplete="off" value="' + esc(dash[x[0]] == null ? '' : dash[x[0]]) + '"></label>';
        }).join('') + '<div><button class="btn blue" type="submit">Compare</button></div><div class="msg"></div></form>' +
        (dash.at ? '<p class="small muted">Last typed ' + esc(L.when(dash.at)) + (dash.by ? ' by ' + esc(dash.by) : '') + '.</p>' : '') + '</div>' : '';
      L.app(head('') + msgBox() +
        '<div class="card"><h2>NIKO next to MediMaster</h2><div class="tw"><table class="t mmd-cmp"><tr><th>What</th><th class="num">NIKO (copied)</th><th class="num">MediMaster</th><th>Result</th></tr>' + rows + '</table></div>' +
        '<p class="small muted">Today ' + esc(d.today) + ' (' + esc(d.bsToday) + ' BS). Bills: ' + nf(d.bills.total) + ' copied, ' + nf(d.bills.cancelled) + ' cancelled' + (d.bills.noDate ? ', ' + nf(d.bills.noDate) + ' without a date' : '') +
        '; without the cancelled ones: this month ' + nf(d.bills.monthLive) + ', today ' + nf(d.bills.todayLive) + '. Patients registered in MediMaster: ' + nf(d.patients.registered) + '.' +
        (d.reportsSync && d.reportsSync.at ? ' Bills last copied ' + esc(L.when(d.reportsSync.at)) + '.' : '') + '</p></div>' + form +
        '<div class="card"><h2>What is copied</h2><div class="kpis"><a class="kpi" href="#mmdata/doctors" data-go="mmdata/doctors" style="text-decoration:none;color:inherit"><b>' + nf(d.doctors.all) + '</b><span>doctors (' + nf(d.doctors.active) + ' active)</span></a>' +
        '<a class="kpi" href="#mmdata/patients" data-go="mmdata/patients" style="text-decoration:none;color:inherit"><b>' + nf(d.patients.registered) + '</b><span>registered patients</span></a>' +
        '<a class="kpi" href="#mm" data-go="mm" style="text-decoration:none;color:inherit"><b>' + nf(d.bills.total) + '</b><span>bills (Old reports)</span></a></div>' +
        '<p class="small muted">' + (last ? 'Last copy ' + esc(L.when(last.at)) + ' by ' + esc(last.by) + ': doctors ' + last.doctors.added + ' new, ' + last.doctors.updated + ' again; patients ' + last.patients.added + ' new, ' + last.patients.updated + ' again' + (last.page != null ? ' (page ' + esc(last.page) + ')' : '') + '.' : 'Patients and doctors are not copied yet: the copy runs in the tab where MediMaster is signed in, with the sync key from Old reports.') +
        ' MediMaster’s doctors are offered as “Referred by” names and its patients in the patient boxes of New order and New report; nothing in MediMaster changes.</p></div>');
    }).catch(fail($('#app')));
  }
  F['mmd-dash'] = function (f) {
    var b = {}; ['patients', 'doctors', 'total', 'month', 'today', 'pending'].forEach(function (k) { b[k] = f[k].value.replace(/[,\s]/g, ''); });
    api('POST', '/api/l/mm/people/dashboard', b).then(function () { P.msg = { text: 'Saved. The table shows which figures agree.' }; totals(); }).catch(fail($('.msg', f)));
  };

  // ------------------------------------------------------------- doctors
  function doctors() {
    L.loading();
    api('GET', '/api/l/mm/people/doctors?q=' + encodeURIComponent(P.dq) + (P.dall ? '&all=1' : '')).then(function (d) {
      L.app(head('doctors') +
        '<div class="card"><form class="row" data-form="mmd-dfind" style="gap:8px;flex-wrap:wrap"><input class="inp" name="q" value="' + esc(P.dq) + '" placeholder="Name, qualification, department, reg. no. or mobile" style="flex:1;min-width:200px" aria-label="Search doctors">' +
        '<label class="small row"><input type="checkbox" name="all"' + (P.dall ? ' checked' : '') + '> Show inactive too</label><button class="btn blue" type="submit">Search</button></form>' +
        '<p class="small muted" style="margin:8px 0 0">' + nf(d.total) + ' doctor' + (d.total === 1 ? '' : 's') + '. “Bills” counts the copied bills with this name as Referred by.</p></div>' +
        '<div class="card"><div class="tw"><table class="t"><tr><th>Name</th><th>Qualification</th><th>Department</th><th>Mobile</th><th>Reg. no.</th><th>Active</th><th class="num">Bills</th></tr>' +
        (d.list.length ? d.list.map(function (x) {
          return '<tr><td><b>' + esc(x.name) + '</b>' + (x.email ? '<br><span class="small muted">' + esc(x.email) + '</span>' : '') + '</td><td class="small">' + esc(x.qualification) + '</td><td class="small">' + esc(x.department) + '</td><td class="small">' + esc(x.mobile) + '</td><td class="small mono">' + esc(x.regNo) + '</td><td>' + (x.active ? chip('ok', 'Active') : chip('cancelled', 'Inactive')) + '</td><td class="num">' + nf(x.bills) + '</td></tr>';
        }).join('') : '<tr><td colspan="7" class="muted">' + (P.dq ? 'No doctor matches.' : 'No doctors copied yet.') + '</td></tr>') + '</table></div></div>');
    }).catch(fail($('#app')));
  }
  F['mmd-dfind'] = function (f) { P.dq = f.q.value.trim(); P.dall = f.all.checked; doctors(); };

  // ------------------------------------------------------------- patients
  function patients() {
    L.loading();
    api('GET', '/api/l/mm/people/patients?q=' + encodeURIComponent(P.q) + '&page=' + P.page).then(function (d) {
      var pages = Math.ceil(d.total / d.size);
      L.app(head('patients') +
        '<div class="card"><form class="row" data-form="mmd-pfind" style="gap:8px;flex-wrap:wrap"><input class="inp" name="q" value="' + esc(P.q) + '" placeholder="Name, patient code, mobile or address" style="flex:1;min-width:200px" aria-label="Search patients"><button class="btn blue" type="submit">Search</button></form>' +
        '<p class="small muted" style="margin:8px 0 0">' + nf(d.total) + ' registered patient' + (d.total === 1 ? '' : 's') + (P.q ? ' match' : '') + '. Open one to see the bills copied for them.</p></div>' +
        '<div class="card"><div class="tw"><table class="t"><tr><th>Code</th><th>Name</th><th>Age/Sex</th><th>Mobile</th><th>Address</th><th>Registered (BS)</th><th class="num">Bills</th></tr>' +
        (d.list.length ? d.list.map(function (x) {
          return '<tr data-go="mmdata/patients/' + esc(x.id) + '" style="cursor:pointer"><td class="mono small">' + esc(x.code || '#' + x.id) + '</td><td><b>' + esc(x.name) + '</b></td><td class="small">' + esc(ageSex(x)) + '</td><td class="small">' + esc(x.mobile || x.phone) + '</td><td class="small">' + esc(x.address) + '</td><td class="small">' + esc(x.regDateBS || day(x.regDate)) + '</td><td class="num">' + nf(x.bills) + '</td></tr>';
        }).join('') : '<tr><td colspan="7" class="muted">' + (P.q ? 'No patient matches.' : 'No patients copied yet.') + '</td></tr>') + '</table></div>' +
        (pages > 1 ? '<div class="row" style="margin-top:8px">' + (P.page > 0 ? '<button class="btn sm ghost" type="button" data-a="mmd-page" data-p="' + (P.page - 1) + '">← Newer</button>' : '') + '<span class="small muted">Page ' + (P.page + 1) + ' of ' + pages + '</span>' + (P.page + 1 < pages ? '<button class="btn sm ghost" type="button" data-a="mmd-page" data-p="' + (P.page + 1) + '">Older →</button>' : '') + '</div>' : '') + '</div>');
    }).catch(fail($('#app')));
  }
  F['mmd-pfind'] = function (f) { P.q = f.q.value.trim(); P.page = 0; patients(); };
  A['mmd-page'] = function (el) { P.page = +el.getAttribute('data-p') || 0; patients(); };

  function patient(id) {
    L.loading();
    api('GET', '/api/l/mm/people/patients/' + encodeURIComponent(id)).then(function (p) {
      var info = [['Patient code', p.code], ['MediMaster id', p.id], ['Age / Sex', ageSex(p)], ['Mobile', p.mobile], ['Phone', p.phone], ['Email', p.email], ['Address', p.address], ['Municipality', p.municipality], ['District', p.district],
        ['Father', p.father], ['Husband', p.husband], ['Type', p.type], ['Scheme', p.scheme], ['Collection centre', p.collectionCenter], ['Registered', [p.regDateBS && p.regDateBS + ' BS', day(p.regDate), p.regTime].filter(Boolean).join(' · ')],
        ['PAN', p.pan], ['Employer', p.employer], ['Balance', p.balance ? String(p.balance) : ''], ['Active', p.active ? '' : 'No']].filter(function (x) { return x[1]; });
      L.app('<div class="row" style="justify-content:space-between;flex-wrap:wrap"><h1 style="margin:0">' + esc(p.name) + ' <span class="small muted">MediMaster patient</span></h1><button class="btn ghost" type="button" data-go="mmdata/patients">← Patients</button></div>' +
        '<div class="card"><div class="grid2 small">' + info.map(function (x) { return '<div><span class="muted">' + esc(x[0]) + ':</span> ' + esc(x[1]) + '</div>'; }).join('') + '</div></div>' +
        '<div class="card"><h2>Bills copied for this patient <span class="chip">' + p.bills.length + '</span></h2><div class="tw"><table class="t"><tr><th>Date</th><th>Bill no.</th><th>Tests</th><th>Referred by</th><th>Status</th></tr>' +
        (p.bills.length ? p.bills.map(function (b) {
          return '<tr data-go="mm/' + esc(b.id) + '" style="cursor:pointer"><td class="small">' + esc(day(b.date)) + (b.miti ? '<br><span class="muted">' + esc(b.miti) + ' BS</span>' : '') + '</td><td class="mono">' + esc(b.billNo) + '</td><td class="small">' + esc(b.groups || '') + ' (' + b.tests + (b.flagged ? ', <b class="flag H">' + b.flagged + ' flagged</b>' : '') + ')</td><td class="small">' + esc(b.referredBy) + '</td><td>' + stChip(b.status) + '</td></tr>';
        }).join('') : '<tr><td colspan="5" class="muted">No copied bill carries this patient’s code.</td></tr>') + '</table></div></div>');
    }).catch(fail($('#app')));
  }
}());
