/* NIKO Hospital — Phase 7 dashboard tabs (2): "Staff & HR" — phone directory, leave (balances, requests, approvals,
   calendar), duty roster (weekly grid per department, copy last week, publish, print, "My duty"), attendance (check-in /
   out on the Overview, monthly sheet, corrections, CSV) and HR details. Builds on portal.js through window.NIKO_SITE.portal.
   No inline scripts or handlers: actions are data-p7 attributes handled at the bottom.
   Deep links: #/dashboard/hr?v=dir | leave | cal | duty | roster | att | staff | settings */
(function () {
  'use strict';
  var N = window.NIKO_SITE, X = N && N.portal, BSJ = window.NikoBS;
  if (!X) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  var P = X.P, api = X.api, TABS = X.TABS, D = X.D, t = X.t, opt = X.opt, toast = X.toast, fail = X.fail, when = X.when;
  var NF = window.NikoFeatures;
  var H = { v: 'dir', q: '', fy: '', month: '', week: '', dept: '', acct: '', roster: null, staffEdit: '' };
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var STATUS = { present: ['P', 'P'], late: ['P', 'Late'], absent: ['A', 'A'], 'half-absent': ['A', '½A'], leave: ['L', 'L'], holiday: ['H', 'H'], off: ['V', '–'], due: ['', '·'], '': ['', ''] };

  function q() { var h = location.hash.split('?')[1] || '', o = {}; h.split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); o[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); return o; }
  function on(id) { return !NF || NF.on(id); }
  function mgr(a) { return a.seesAll || (a.type === 'staff' && a.status === 'active' && a.staffRole === 'management'); }
  function staffish(a) { return a.seesAll || (a.type === 'staff' && a.status === 'active' && ['labclient', 'rider'].indexOf(a.staffRole) < 0); }
  function bs(ad) { return ad ? BSJ.date(ad, N.lang === 'ne' ? 'ne' : 'en') : ''; }
  function head(title, right) { return '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + title + '</h2>' + (right ? '<span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + right + '</span>' : '') + '</div>'; }
  function fd(form) { var o = {}; $$('[name]', form).forEach(function (el) { if (el.type === 'checkbox') o[el.name] = el.checked; else if (el.type !== 'radio' || el.checked) o[el.name] = el.value; }); return o; }
  function bsMonths(back, ahead) {
    var b = BSJ.toBS(N.today()), out = [], y = b.y, m = b.m;
    for (var i = 0; i < ahead; i++) { m++; if (m > 12) { m = 1; y++; } }
    for (var k = 0; k < back + ahead + 1; k++) { out.push([y + '-' + ('0' + m).slice(-2), BSJ.monthName ? BSJ.monthName(m, 'en') + ' ' + y : y + '-' + m]); m--; if (m < 1) { m = 12; y--; } }
    return out;
  }
  function curMonth() { var b = BSJ.toBS(N.today()); return b.y + '-' + ('0' + b.m).slice(-2); }
  function addDays(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function weekStart(d) { return addDays(d, -new Date(d + 'T00:00:00Z').getUTCDay()); }

  // ------------------------------------------------------------ tab
  var before = N.portalTabs;
  N.portalTabs = function (a, tabs) {
    tabs = (before ? before(a, tabs) : tabs) || tabs;
    if (staffish(a)) tabs.splice(tabs.length - 1, 0, ['hr', 'users', t('Staff & HR', 'कर्मचारी')]);
    return tabs;
  };
  function views(a) {
    var m = mgr(a), v = [['dir', t('Phone directory', 'फोन डाइरेक्टरी'), 'hr']];
    v.push(['leave', t('Leave', 'बिदा'), 'leave'], ['cal', t('Who is off', 'को बिदामा'), 'leave'], ['duty', t('My duty', 'मेरो ड्युटी'), 'roster']);
    if (m) v.push(['roster', t('Duty roster', 'ड्युटी रोस्टर'), 'roster']);
    v.push(['att', t('Attendance', 'हाजिरी'), 'attendance']);
    if (m) v.push(['staff', t('HR details', 'कर्मचारी विवरण'), 'hr'], ['settings', t('HR settings', 'सेटिङ'), 'hr']);
    return v.filter(function (x) { return on(x[2]); });
  }
  function nav(cur) {
    return '<div class="p4nav" role="tablist">' + views(P.me).map(function (x) {
      return '<a class="btn sm' + (x[0] === cur ? '' : ' ghost') + '" href="#/dashboard/hr?v=' + x[0] + '" data-hrnav="' + x[2] + '"' + (x[0] === cur ? ' aria-current="page"' : '') + '>' + esc(x[1]) + '</a>';
    }).join('') + '</div>';
  }
  TABS.hr = function () {
    var o = q(), list = views(P.me).map(function (x) { return x[0]; });
    H.v = list.indexOf(o.v) >= 0 ? o.v : list[0] || 'dir';
    if (o.month) H.month = o.month; if (o.acct !== undefined) H.acct = o.acct; if (o.week) H.week = o.week; if (o.dept) H.dept = o.dept;
    (V[H.v] || V.dir)();
  };
  function draw(title, right, body) { D(head(esc(title), right) + (P.host ? '' : nav(H.v)) + body); }
  // Staff → Settings (dash.js): "Shifts, leave days & holidays" is the HR settings screen; "Hospital internet" the
  // on-site check form that is also on the Director's attendance sheet
  X.SETTINGS.hrsettings = function () { H.v = 'settings'; V.settings(); };
  X.SETTINGS.network = function () { V.netset(); };
  function ipsForm(s) {
    return '<form class="card form-grid" data-p7form="ips" style="margin-top:12px"><b>' + esc(t('Hospital internet (on-site check)', 'अस्पतालको इन्टरनेट')) + '</b><p class="small muted" style="margin:0">' + esc(t('Check-ins from these public IP addresses are marked “on site”. Your IP now', 'यी IP बाट गरिएको हाजिरी “अस्पतालभित्र” मानिन्छ । तपाईंको अहिलेको IP')) + ': <b>' + esc(s.yourIp) + '</b></p><label class="f">' + esc(t('IP addresses (one per line)', 'IP (एक लाइनमा एक)')) + '<textarea name="ips" rows="3">' + esc(s.ips.join('\n')) + '</textarea></label><div class="p6row"><button class="btn sm" type="submit">' + esc(t('Save', 'सेभ')) + '</button><button class="btn sm ghost" type="button" data-p7="ip-add" data-ip="' + esc(s.yourIp) + '">' + esc(t('Add my current IP', 'मेरो IP थप्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form>' ;
  }
  var V = {};

  // ------------------------------------------------------------ directory
  V.dir = function () {
    api('GET', 'api/hr/directory').then(function (j) {
      H.dirData = j; drawDir();
    }).catch(fail);
  };
  function drawDir() {
    var j = H.dirData, qq = H.q.toLowerCase();
    var list = j.list.filter(function (p) { return !qq || (p.name + ' ' + p.designation + ' ' + p.department + ' ' + p.role).toLowerCase().indexOf(qq) >= 0; });
    draw(t('Phone directory', 'फोन डाइरेक्टरी'), '', '<input type="search" data-p7c="dir-q" value="' + esc(H.q) + '" placeholder="' + esc(t('Search name, department', 'नाम, विभाग खोज्नुहोस्')) + '" aria-label="Search" style="width:100%;max-width:380px;margin-bottom:10px">' +
      '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Name', 'नाम')) + '</th><th>' + esc(t('Designation', 'पद')) + '</th><th>' + esc(t('Department', 'विभाग')) + '</th><th>' + esc(t('Phone', 'फोन')) + '</th></tr></thead><tbody>' +
      (list.length ? list.map(function (p) { return '<tr><td><b>' + esc(p.name) + '</b><div class="small muted">' + esc(p.role) + '</div></td><td>' + esc(p.designation) + '</td><td>' + esc(p.department) + '</td><td>' + (p.phone ? '<a href="tel:' + esc(p.phone.replace(/[^+0-9]/g, '')) + '">' + esc(p.phone) + '</a>' : '<span class="small muted">' + esc(p.phoneHidden ? t('not shared', 'नदेखाइएको') : '—') + '</span>') + '</td></tr>'; }).join('') : '<tr><td colspan="4" class="empty">' + esc(t('No one found.', 'कोही भेटिएन ।')) + '</td></tr>') + '</tbody></table></div>' +
      '<form class="card form-grid" data-p7form="dir-me" style="margin-top:14px"><b>' + esc(t('My phone in the directory', 'डाइरेक्टरीमा मेरो फोन')) + '</b><div class="p6row"><label class="f">' + esc(t('Phone', 'फोन')) + '<input name="phone" maxlength="30" inputmode="tel" value="' + esc(j.me.phone) + '"></label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="showPhone"' + (j.me.showPhone ? ' checked' : '') + '> ' + esc(t('Show my phone to other staff', 'मेरो फोन अरू कर्मचारीलाई देखाउनुहोस्')) + '</label><button class="btn sm" type="submit">' + esc(t('Save', 'सेभ')) + '</button></div><div class="msg" role="status"></div></form>');
  }

  // ------------------------------------------------------------ leave
  V.leave = function () {
    api('GET', 'api/hr/leave?' + (H.fy ? 'fy=' + encodeURIComponent(H.fy) + '&' : '') + (H.allBal ? 'balances=1' : '')).then(function (j) { H.leave = j; H.fy = j.fy; drawLeave(); }).catch(fail);
  };
  function chip(s) { return '<span class="status ' + esc({ approved: 'done', pending: 'pending', rejected: 'cancelled', cancelled: 'cancelled' }[s] || s) + '">' + esc(s) + '</span>'; }
  function range(l) { return esc(bs(l.from)) + (l.to !== l.from ? ' – ' + esc(bs(l.to)) : '') + (l.half ? ' <span class="small">(' + esc(l.half === 'first' ? t('first half', 'पहिलो आधा') : t('second half', 'दोस्रो आधा')) + ')</span>' : ''); }
  function clash(l) { return l.scheduleClash ? '<div class="alert warn small" style="margin:6px 0 0">' + esc(t('The public doctor schedule still shows', 'सार्वजनिक तालिकामा')) + ' ' + esc(l.scheduleClash.doctorName) + ' ' + esc(t('working on', 'काम गर्ने देखाउँछ:')) + ' ' + l.scheduleClash.dates.map(function (d) { return esc(bs(d)); }).join(', ') + '. ' + esc(t('It is not changed automatically — add days off in Doctors if patients should not book.', 'तालिका आफैं बदलिँदैन — डाक्टरमा बिदा थप्नुहोस् ।')) + ' <a href="#/dashboard/doctors">' + esc(t('Doctors', 'डाक्टर')) + ' →</a></div>' : ''; }
  function drawLeave() {
    var j = H.leave, a = P.me, types = Object.keys(j.types);
    var bal = '<div class="kpis">' + types.filter(function (k) { return j.balance[k].allowance != null || j.balance[k].used || j.balance[k].pending; }).map(function (k) {
      var b = j.balance[k]; return '<div class="kpi"><b>' + (b.left == null ? b.used : b.left) + (b.allowance != null ? ' <small>/ ' + b.allowance + '</small>' : '') + '</b><span>' + esc(b.name) + (b.allowance == null ? ' · ' + esc(t('days taken', 'लिएका दिन')) : ' · ' + esc(t('left', 'बाँकी'))) + (b.pending ? ' · ' + b.pending + ' ' + esc(t('pending', 'बाँकी निर्णय')) : '') + '</span></div>';
    }).join('') + '</div>';
    var form = '<form class="card form-grid" data-p7form="leave-ask"><b>' + esc(t('Ask for leave', 'बिदा माग्नुहोस्')) + '</b><div class="p6row">' +
      (j.manager && H.staffList ? '<label class="f">' + esc(t('For', 'कसका लागि')) + '<select name="accountId">' + opt('', t('Myself', 'आफैं'), '') + H.staffList.map(function (p) { return opt(p.id, p.name, ''); }).join('') + '</select></label>' : '') +
      '<label class="f">' + esc(t('Type', 'प्रकार')) + '<select name="type" required>' + types.map(function (k) { return opt(k, j.types[k], ''); }).join('') + '</select></label>' +
      '<label class="f">' + esc(t('From', 'देखि')) + '<input type="date" name="from" required value="' + esc(j.today) + '"></label><label class="f">' + esc(t('To', 'सम्म')) + '<input type="date" name="to" required value="' + esc(j.today) + '"></label>' +
      '<label class="f">' + esc(t('Half day?', 'आधा दिन?')) + '<select name="half">' + opt('', t('Full day(s)', 'पूरा दिन'), '') + opt('first', t('First half (one date)', 'पहिलो आधा'), '') + opt('second', t('Second half (one date)', 'दोस्रो आधा'), '') + '</select></label></div>' +
      '<label class="f">' + esc(t('Reason', 'कारण')) + '<input name="reason" maxlength="500" required></label><div><button class="btn" type="submit">' + esc(t('Send request', 'अनुरोध पठाउनुहोस्')) + '</button></div><div class="msg" role="status"></div></form>';
    var mine = '<h3 style="margin-top:18px">' + esc(t('My requests', 'मेरा अनुरोध')) + '</h3>' + (j.mine.length ? '<div class="table-wrap"><table><tbody>' + j.mine.map(function (l) {
      var canCancel = l.status === 'pending' || (l.status === 'approved' && l.from > j.today);
      return '<tr><td>' + range(l) + '</td><td>' + esc(l.typeName) + '</td><td>' + l.days + ' ' + esc(t('day(s)', 'दिन')) + '</td><td>' + chip(l.status) + (l.note ? '<div class="small">' + esc(l.note) + '</div>' : '') + '</td><td>' + (canCancel ? '<button type="button" class="btn xs ghost" data-p7="leave-cancel" data-id="' + esc(l.id) + '">' + esc(t('Cancel', 'रद्द')) + '</button>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No leave asked for yet.', 'अहिलेसम्म बिदा मागिएको छैन ।')) + '</p>');
    var mg = '';
    if (j.manager) {
      mg = '<h3 style="margin-top:22px">' + esc(t('Waiting for a decision', 'निर्णय बाँकी')) + ' (' + j.pending.length + ')</h3>' + (j.pending.length ? '<div class="list">' + j.pending.map(function (l) {
        return '<div class="item"><div class="top"><h3>' + esc(l.name) + ' <span class="small muted">' + esc(l.department) + '</span></h3>' + chip(l.status) + '</div><div>' + esc(l.typeName) + ' · ' + range(l) + ' · <b>' + l.days + '</b> ' + esc(t('day(s)', 'दिन')) +
          (l.balance && l.balance.allowance != null ? ' · <span class="small">' + esc(t('balance after', 'पछि बाँकी')) + ': ' + (l.balance.left) + ' / ' + l.balance.allowance + '</span>' : '') + '</div><div class="small">' + esc(l.reason) + '</div>' + clash(l) +
          '<div class="acts p6row" style="margin-top:6px"><input data-note="' + esc(l.id) + '" maxlength="300" placeholder="' + esc(t('Note (needed to reject)', 'टिप्पणी')) + '" aria-label="Note" style="flex:1;min-width:160px"><button type="button" class="btn xs" data-p7="leave-approve" data-id="' + esc(l.id) + '">' + esc(t('Approve', 'स्वीकृत')) + '</button><button type="button" class="btn xs ghost" data-p7="leave-reject" data-id="' + esc(l.id) + '">' + esc(t('Reject', 'अस्वीकृत')) + '</button></div></div>';
      }).join('') + '</div>' : '<p class="empty">' + esc(t('Nothing waiting.', 'केही बाँकी छैन ।')) + '</p>') +
        '<h3 style="margin-top:22px">' + esc(t('Recent decisions', 'पछिल्ला निर्णय')) + '</h3>' + (j.recent.length ? '<div class="table-wrap"><table><tbody>' + j.recent.slice(0, 25).map(function (l) {
          return '<tr><td>' + esc(l.name) + '</td><td>' + range(l) + '</td><td>' + esc(l.typeName) + '</td><td>' + l.days + '</td><td>' + chip(l.status) + '<div class="small muted">' + esc(l.decidedBy) + '</div>' + clash(l) + '</td><td>' + (l.status === 'approved' ? '<button type="button" class="btn xs ghost" data-p7="leave-cancel" data-id="' + esc(l.id) + '">' + esc(t('Cancel', 'रद्द')) + '</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="empty">—</p>') +
        (j.all ? '<h3 style="margin-top:22px">' + esc(t('Everyone’s balance', 'सबैको बाँकी')) + ' · ' + esc(j.fy) + '</h3><div class="table-wrap"><table><thead><tr><th>' + esc(t('Name', 'नाम')) + '</th>' + types.map(function (k) { return '<th>' + esc(j.types[k].replace(/ leave$/i, '')) + '</th>'; }).join('') + '</tr></thead><tbody>' + j.all.map(function (p) {
          return '<tr><td>' + esc(p.name) + '</td>' + types.map(function (k) { var b = p.balance[k]; return '<td>' + (b.allowance == null ? b.used : b.left + ' / ' + b.allowance) + (b.pending ? ' <span class="small muted">(' + b.pending + ')</span>' : '') + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div>' : '<p><button type="button" class="btn sm ghost" data-p7="leave-allbal">' + esc(t('Show everyone’s balance', 'सबैको बाँकी देखाउनुहोस्')) + '</button></p>');
    }
    draw(t('Leave', 'बिदा'), '<label class="small">' + esc(t('Fiscal year', 'आर्थिक वर्ष')) + ' <select data-p7c="leave-fy">' + j.fys.map(function (f) { return opt(f, f, j.fy); }).join('') + '</select></label>',
      '<p class="small muted">' + esc(t('Leave years are Nepali fiscal years (1 Shrawan to the end of Asar). Holidays inside a leave are not counted.', 'बिदा वर्ष आर्थिक वर्ष (साउन १ देखि असार मसान्त) हो । बिदाभित्रका सार्वजनिक बिदा गनिँदैनन् ।')) + '</p>' + bal + form + mine + mg);
    if (j.manager && !H.staffList) api('GET', 'api/hr/staff').then(function (s) { H.staffList = s.list; if (H.v === 'leave') drawLeave(); }).catch(function () { /* the form works for oneself */ });
  }

  // ------------------------------------------------------------ calendar
  V.cal = function () {
    api('GET', 'api/hr/leave/calendar?month=' + encodeURIComponent(H.month || curMonth())).then(function (j) {
      var first = j.days[0].dow, cells = '';
      for (var i = 0; i < first; i++) cells += '<div aria-hidden="true" style="background:transparent;border:0"></div>';
      cells += j.days.map(function (d) {
        return '<div class="' + (d.dow === 6 || d.holiday ? 'we' : '') + '"><b>' + d.bs + '</b>' + (d.holiday ? '<span class="small" style="color:#b42318">' + esc(d.holiday) + '</span>' : '') + d.off.map(function (o) { return '<span style="display:block' + (o.pending ? ';opacity:.6' : '') + '" title="' + esc((o.type ? j.types[o.type] : t('On leave', 'बिदामा')) + (o.pending ? ' (pending)' : '')) + '">' + esc(o.name) + (o.half ? ' ½' : '') + (o.pending ? ' ?' : '') + '</span>'; }).join('') + '</div>';
      }).join('');
      draw(t('Who is off', 'को बिदामा'), '<select data-p7c="cal-month" aria-label="Month">' + bsMonths(6, 3).map(function (m) { return opt(m[0], m[1], j.month); }).join('') + '</select>',
        '<div class="p7cal" style="margin-bottom:4px">' + DOW.map(function (d) { return '<b class="small" style="text-align:center">' + d + '</b>'; }).join('') + '</div><div class="p7cal">' + cells + '</div><p class="small muted">' + esc(t('½ = half day · ? = not approved yet (management only)', '½ = आधा दिन · ? = स्वीकृत हुन बाँकी')) + '</p>');
    }).catch(fail);
  };

  // ------------------------------------------------------------ my duty
  V.duty = function () {
    api('GET', 'api/hr/roster/mine').then(function (j) {
      var td = N.today();
      draw(t('My duty', 'मेरो ड्युटी'), '', j.weeks.map(function (w, k) {
        return '<div class="card" style="margin-bottom:12px"><h3 style="margin-top:0">' + esc(k ? t('Next week', 'अर्को हप्ता') : t('This week', 'यो हप्ता')) + ' · ' + esc(bs(w.week)) + '</h3>' + (w.published ? '<div class="table-wrap"><table><tbody>' + w.days.map(function (d, i) {
          return '<tr' + (d.date === td ? ' style="background:#eef5ff"' : '') + '><td>' + DOW[i] + '</td><td>' + esc(bs(d.date)) + '</td><td>' + (d.shift ? '<b>' + esc(d.shift.name) + '</b> ' + esc(d.shift.start + '–' + d.shift.end) + ' <span class="small muted">' + esc(d.dept) + '</span>' : '<span class="muted">' + esc(t('Off', 'बिदा')) + '</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No roster published for you yet.', 'तपाईंको रोस्टर अझै प्रकाशित भएको छैन ।')) + '</p>') + '</div>';
      }).join(''));
    }).catch(fail);
  };

  // ------------------------------------------------------------ roster (management)
  V.roster = function () {
    var wk = H.week || weekStart(N.today());
    api('GET', 'api/hr/roster?week=' + wk + (H.dept ? '&dept=' + encodeURIComponent(H.dept) : '')).then(function (j) { H.roster = j; H.week = j.week; H.dept = j.dept; drawRoster(); }).catch(fail);
  };
  function drawRoster() {
    var j = H.roster, st = j.status[j.dept];
    var sh = j.shifts.map(function (s) { return [s.id, s.name + ' ' + s.start + '–' + s.end]; });
    var grid = j.people.length ? '<div class="p7grid"><table><thead><tr><th>' + esc(t('Name', 'नाम')) + '</th>' + j.days.map(function (d, i) { return '<th>' + DOW[i] + '<div class="small muted">' + esc(bs(d)) + '</div>' + (j.holidays[i] ? '<div class="small" style="color:#b42318">' + esc(j.holidays[i]) + '</div>' : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      j.people.map(function (p) {
        var row = j.draft[p.id] || ['', '', '', '', '', '', ''], lv = j.leave[p.id] || [];
        return '<tr><td><b>' + esc(p.name) + '</b><div class="small muted">' + esc(p.designation) + '</div></td>' + row.map(function (c, i) {
          return '<td><select data-rc="' + esc(p.id) + '" data-i="' + i + '" aria-label="' + esc(p.name + ' ' + DOW[i]) + '">' + opt('', '—', c) + sh.map(function (s) { return opt(s[0], s[1], c); }).join('') + '</select>' + (lv[i] ? '<div class="small" style="color:#b45309">' + esc(lv[i] === 'half' ? t('½ leave', '½ बिदा') : t('on leave', 'बिदामा')) + '</div>' : '') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No one in this department yet. Set people’s department in HR details.', 'यो विभागमा कोही छैन । कर्मचारी विवरणमा विभाग राख्नुहोस् ।')) + '</p>';
    draw(t('Duty roster', 'ड्युटी रोस्टर'), '<button type="button" class="btn sm ghost" data-p7="roster-print">' + icon('file') + esc(t('Print', 'प्रिन्ट')) + '</button>',
      '<div class="p6row" style="margin-bottom:10px"><label class="f">' + esc(t('Week starting', 'हप्ता सुरु')) + '<input type="date" data-p7c="roster-week" value="' + esc(j.week) + '"></label>' +
      '<label class="f">' + esc(t('Department', 'विभाग')) + '<select data-p7c="roster-dept">' + j.departments.map(function (d) { return opt(d, d + (j.status[d] ? ' (' + j.status[d] + ')' : ''), j.dept); }).join('') + '</select></label>' +
      '<button type="button" class="btn sm ghost" data-p7="roster-prev">← ' + esc(t('Week', 'हप्ता')) + '</button><button type="button" class="btn sm ghost" data-p7="roster-next">' + esc(t('Week', 'हप्ता')) + ' →</button></div>' +
      '<p class="small">' + (st === 'published' ? '<span class="status done">' + esc(t('published', 'प्रकाशित')) + '</span> ' + esc(when(j.publishedAt)) + ' · ' + esc(j.publishedBy) : st === 'changed' ? '<span class="status pending">' + esc(t('changed since publishing — publish again so staff see it', 'प्रकाशनपछि बदलियो — फेरि प्रकाशित गर्नुहोस्')) + '</span>' : st === 'draft' ? '<span class="status pending">' + esc(t('draft — staff do not see it yet', 'ड्राफ्ट — कर्मचारीले देख्दैनन्')) + '</span>' : esc(t('Not started.', 'सुरु भएको छैन ।'))) + '</p>' + grid +
      '<div class="p6row" style="margin-top:10px"><button type="button" class="btn sm" data-p7="roster-save">' + esc(t('Save draft', 'ड्राफ्ट सेभ')) + '</button><button type="button" class="btn sm ghost" data-p7="roster-copy">' + esc(t('Copy last week', 'गत हप्ता कपी')) + '</button><button type="button" class="btn sm" data-p7="roster-publish">' + esc(t('Publish to staff', 'कर्मचारीलाई प्रकाशित')) + '</button></div>' +
      '<p class="small muted">' + esc(t('Publishing tells each person whose duty changed. Approved leave is shown under the day; the roster does not block it.', 'प्रकाशन गर्दा ड्युटी बदलिएका व्यक्तिलाई सूचना जान्छ ।')) + '</p>');
  }
  function rosterCells() { var c = {}; $$('[data-rc]').forEach(function (s) { var id = s.getAttribute('data-rc'); (c[id] || (c[id] = ['', '', '', '', '', '', '']))[+s.getAttribute('data-i')] = s.value; }); return c; }
  function printDoc(html, title) {
    var fr = document.getElementById('p7print');
    if (!fr) { fr = document.createElement('iframe'); fr.id = 'p7print'; fr.title = 'print'; fr.setAttribute('aria-hidden', 'true'); fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:1100px;height:700px;border:0;visibility:hidden'; document.body.appendChild(fr); }
    var d = fr.contentDocument;
    d.open(); d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial,Helvetica,"Noto Sans Devanagari",sans-serif;color:#000;font-size:10pt}h1{font-size:15pt;margin:0;color:#1f5fae}.sub{font-size:9pt;margin:1mm 0 4mm}table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:1.6mm 2mm;text-align:left;vertical-align:top}th{background:#eef3fa}.lv{color:#b45309;font-size:8pt}.foot{margin-top:6mm;font-size:8.5pt;display:flex;justify-content:space-between}</style></head><body>' + html + '</body></html>'); d.close();
    setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (_) { /* nothing */ } }, 80);
  }
  function rosterPrintHtml(j) {
    var h = (N.C && N.C.hospital) || {}, nm = (h.name && (h.name.en || h.name)) || 'NIKO Hospital Pvt. Ltd.';
    var cells = j.pub || j.draft, byId = {};
    j.shifts.forEach(function (s) { byId[s.id] = s; });
    return '<h1>' + esc(nm) + '</h1><div class="sub"><b>' + esc(t('Duty roster', 'ड्युटी रोस्टर')) + ' — ' + esc(j.dept) + '</b> · ' + esc(bs(j.days[0])) + ' – ' + esc(bs(j.days[6])) + (j.pub ? '' : ' · DRAFT') + '</div><table><thead><tr><th>Name</th>' + j.days.map(function (d, i) { return '<th>' + DOW[i] + '<br>' + esc(bs(d)) + (j.holidays[i] ? '<br><span class="lv">' + esc(j.holidays[i]) + '</span>' : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
      j.people.map(function (p) { var row = cells[p.id] || [], lv = j.leave[p.id] || []; return '<tr><td><b>' + esc(p.name) + '</b><br><span class="lv" style="color:#555">' + esc(p.designation) + '</span></td>' + [0, 1, 2, 3, 4, 5, 6].map(function (i) { var s = byId[row[i]]; return '<td>' + (s ? esc(s.name) + '<br>' + esc(s.start + '–' + s.end) : '—') + (lv[i] ? '<br><span class="lv">' + (lv[i] === 'half' ? '½ leave' : 'leave') + '</span>' : '') + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table><div class="sub" style="margin-top:3mm">' + j.shifts.map(function (s) { return esc(s.name + ' ' + s.start + '–' + s.end); }).join(' · ') + '</div><div class="foot"><span>' + esc(t('Published', 'प्रकाशित')) + ': ' + esc(j.publishedAt ? when(j.publishedAt) + ' · ' + j.publishedBy : '—') + '</span><span>' + esc(t('Approved by', 'स्वीकृत गर्ने')) + ': ____________________</span></div>';
  }

  // ------------------------------------------------------------ attendance
  V.att = function () {
    var m = mgr(P.me), mo = H.month || curMonth();
    if (m && !H.acct) {
      Promise.all([api('GET', 'api/hr/attendance/sheet?all=1&month=' + mo), api('GET', 'api/hr/attendance/settings')]).then(function (r) {
        var j = r[0], s = r[1];
        draw(t('Attendance', 'हाजिरी'), monthSel(j.month) + '<a class="btn sm ghost" href="api/hr/attendance/sheet.csv?all=1&month=' + esc(j.month) + '">CSV</a>',
          '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Name', 'नाम')) + '</th><th>' + esc(t('Department', 'विभाग')) + '</th><th>' + esc(t('Present', 'उपस्थित')) + '</th><th>' + esc(t('Late', 'ढिलो')) + '</th><th>' + esc(t('Absent', 'अनुपस्थित')) + '</th><th>' + esc(t('Leave', 'बिदा')) + '</th><th>' + esc(t('Holiday', 'सार्वजनिक बिदा')) + '</th><th></th></tr></thead><tbody>' +
          j.list.map(function (p) { var x = p.totals; return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.department) + '</td><td>' + x.present + '</td><td>' + x.late + (x.lateMinutes ? ' <span class="small muted">(' + x.lateMinutes + ' min)</span>' : '') + '</td><td>' + (x.absent ? '<b style="color:#b42318">' + x.absent + '</b>' : 0) + '</td><td>' + x.leave + '</td><td>' + x.holiday + '</td><td><a class="btn xs ghost" href="#/dashboard/hr?v=att&acct=' + esc(p.accountId) + '&month=' + esc(j.month) + '">' + esc(t('Sheet', 'पाना')) + '</a></td></tr>'; }).join('') + '</tbody></table></div>' +
          '<p class="small muted">' + esc(t('Late = checked in after the shift start plus the grace minutes. Absent = a duty day (published roster, or the usual shift) with no check-in, no leave and no holiday. Biometric (fingerprint) machines are not connected.', 'ढिलो = सिफ्ट सुरु + छुट मिनेटपछि । अनुपस्थित = ड्युटी भएको दिन हाजिरी, बिदा वा सार्वजनिक बिदा नभएको ।')) + '</p>' +
          (P.me.seesAll ? ipsForm(s) : ''));
      }).catch(fail);
      return;
    }
    var id = m ? H.acct : '';
    api('GET', 'api/hr/attendance/sheet?month=' + mo + (id ? '&account=' + encodeURIComponent(id) : '')).then(function (j) {
      var x = j.totals;
      draw(t('Attendance', 'हाजिरी') + (id ? ' · ' + j.name : ''), monthSel(j.month) + '<a class="btn sm ghost" href="api/hr/attendance/sheet.csv?month=' + esc(j.month) + (id ? '&account=' + esc(id) : '') + '">CSV</a>' + (id ? '<a class="btn sm ghost" href="#/dashboard/hr?v=att&acct=&month=' + esc(j.month) + '">← ' + esc(t('Everyone', 'सबै')) + '</a>' : ''),
        '<div class="kpis"><div class="kpi"><b>' + x.present + '</b><span>' + esc(t('Present', 'उपस्थित')) + '</span></div><div class="kpi' + (x.late ? ' hot' : '') + '"><b>' + x.late + '</b><span>' + esc(t('Late', 'ढिलो')) + (x.lateMinutes ? ' · ' + x.lateMinutes + ' min' : '') + '</span></div><div class="kpi' + (x.absent ? ' hot' : '') + '"><b>' + x.absent + '</b><span>' + esc(t('Absent', 'अनुपस्थित')) + '</span></div><div class="kpi"><b>' + x.leave + '</b><span>' + esc(t('Leave', 'बिदा')) + '</span></div><div class="kpi"><b>' + x.holiday + '</b><span>' + esc(t('Holidays', 'सार्वजनिक बिदा')) + '</span></div></div>' +
        '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Date', 'मिति')) + '</th><th>' + esc(t('Shift', 'सिफ्ट')) + '</th><th>' + esc(t('In', 'आगमन')) + '</th><th>' + esc(t('Out', 'प्रस्थान')) + '</th><th>' + esc(t('Status', 'स्थिति')) + '</th></tr></thead><tbody>' +
        j.rows.map(function (r) {
          var s = STATUS[r.status] || ['', r.status];
          return '<tr><td>' + r.bs + ' <span class="small muted">' + esc(r.dow) + '</span></td><td>' + esc(r.shift) + '</td><td>' + esc(r.in) + (r.site === false ? ' <span class="small muted" title="' + esc(t('not from the hospital internet', 'अस्पताल इन्टरनेटबाट होइन')) + '">' + esc(t('off-site', 'बाहिर')) + '</span>' : '') + (r.fixed ? ' <span class="small" title="' + esc(t('corrected by management', 'व्यवस्थापनले सच्याएको')) + '">✎</span>' : '') + '</td><td>' + esc(r.out) + '</td><td class="p7mark ' + s[0] + '">' + esc(s[1]) + (r.late ? ' ' + r.late + 'm' : '') + (r.holiday ? ' <span class="small muted">' + esc(r.holiday) + '</span>' : '') + (r.leave ? ' <span class="small muted">' + esc(r.leave) + '</span>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (m && id ? '<form class="card form-grid" data-p7form="att-fix" style="margin-top:12px"><b>' + esc(t('Correct a day', 'दिन सच्याउनुहोस्')) + '</b><div class="p6row"><label class="f">' + esc(t('Date', 'मिति')) + '<input type="date" name="date" required value="' + esc(N.today()) + '"></label><label class="f">' + esc(t('In (HH:MM)', 'आगमन')) + '<input name="in" type="time"></label><label class="f">' + esc(t('Out (HH:MM)', 'प्रस्थान')) + '<input name="out" type="time"></label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="remove"> ' + esc(t('Remove the day', 'दिन हटाउनुहोस्')) + '</label></div><label class="f">' + esc(t('Reason (kept with the record)', 'कारण')) + '<input name="reason" maxlength="300" required></label><div><button class="btn sm" type="submit">' + esc(t('Save correction', 'सच्याइ सेभ')) + '</button></div><div class="msg" role="status"></div></form>' : '') +
        (j.records.some(function (r) { return r.fixes.length; }) ? '<h3 style="margin-top:16px">' + esc(t('Corrections', 'सच्याइएका')) + '</h3><div class="table-wrap"><table><tbody>' + j.records.filter(function (r) { return r.fixes.length; }).map(function (r) { return r.fixes.map(function (f) { return '<tr><td>' + esc(bs(r.date)) + '</td><td class="small">' + esc(when(f.at)) + ' · ' + esc(f.by) + '</td><td>' + esc(f.reason) + '</td></tr>'; }).join(''); }).join('') + '</tbody></table></div>' : ''));
    }).catch(fail);
  };
  function monthSel(cur) { return '<select data-p7c="att-month" aria-label="Month">' + bsMonths(12, 0).map(function (m) { return opt(m[0], m[1], cur); }).join('') + '</select>'; }

  // ------------------------------------------------------------ HR details (management)
  V.staff = function () { api('GET', 'api/hr/staff').then(function (j) { H.staff = j; H.staffList = j.list; drawStaff(); }).catch(fail); };
  function drawStaff() {
    var j = H.staff, qq = H.q.toLowerCase();
    var list = j.list.filter(function (p) { return !qq || (p.name + ' ' + p.email + ' ' + p.designation + ' ' + p.department).toLowerCase().indexOf(qq) >= 0; });
    draw(t('HR details', 'कर्मचारी विवरण'), '', '<input type="search" data-p7c="staff-q" value="' + esc(H.q) + '" placeholder="' + esc(t('Search', 'खोज्नुहोस्')) + '" aria-label="Search" style="width:100%;max-width:380px;margin-bottom:10px"><div class="list">' + list.map(function (p) {
      var open = H.staffEdit === p.id;
      return '<div class="item"><div class="top"><h3>' + esc(p.name) + ' <span class="small muted">' + esc(p.role) + '</span></h3><button type="button" class="btn xs ghost" data-p7="staff-edit" data-id="' + esc(p.id) + '">' + esc(open ? t('Close', 'बन्द') : t('Edit', 'सम्पादन')) + '</button></div>' +
        '<div class="small">' + esc([p.designation, p.department, p.joined ? t('joined', 'नियुक्ति') + ' ' + bs(p.joined) : '', p.shiftGroup ? t('usual shift', 'सामान्य सिफ्ट') + ' ' + p.shiftGroup : ''].filter(Boolean).join(' · ') || t('No HR details yet', 'विवरण छैन')) + '</div>' +
        (open ? '<form class="form-grid" data-p7form="staff" data-id="' + esc(p.id) + '" style="margin-top:8px"><div class="p6row"><label class="f">' + esc(t('Designation', 'पद')) + '<input name="designation" maxlength="80" value="' + esc(p.designation) + '"></label><label class="f">' + esc(t('Department', 'विभाग')) + '<input name="department" maxlength="60" list="p7deps" value="' + esc(p.department) + '"></label><label class="f">' + esc(t('Joined', 'नियुक्ति मिति')) + '<input type="date" name="joined" value="' + esc(p.joined) + '"></label></div>' +
          '<div class="p6row"><label class="f">' + esc(t('Phone', 'फोन')) + '<input name="phone" maxlength="30" value="' + esc(p.phone) + '"></label><label class="f">' + esc(t('Emergency contact', 'आपत्कालीन सम्पर्क')) + '<input name="emergencyName" maxlength="80" value="' + esc(p.emergencyName) + '"></label><label class="f">' + esc(t('Their phone', 'उनको फोन')) + '<input name="emergencyPhone" maxlength="30" value="' + esc(p.emergencyPhone) + '"></label></div>' +
          '<div class="p6row"><label class="f">' + esc(t('Usual shift', 'सामान्य सिफ्ट')) + '<select name="shiftGroup">' + opt('', '—', p.shiftGroup) + j.shifts.map(function (s) { return opt(s.id, s.name + ' ' + s.start + '–' + s.end, p.shiftGroup); }).join('') + '</select></label><label class="f">' + esc(t('Weekly day off', 'साप्ताहिक बिदा')) + '<select name="weeklyOff">' + opt('', 'Sat', p.weeklyOff) + j.days.map(function (d) { return opt(d, d, p.weeklyOff); }).join('') + '</select></label><button class="btn sm" type="submit">' + esc(t('Save', 'सेभ')) + '</button></div><div class="msg" role="status"></div></form>' : '') + '</div>';
    }).join('') + '</div><datalist id="p7deps">' + j.departments.map(function (d) { return '<option value="' + esc(d) + '">'; }).join('') + '</datalist>');
  }

  V.netset = function () {
    api('GET', 'api/hr/attendance/settings').then(function (s) { D(ipsForm(s).replace('style="margin-top:12px"', '')); }).catch(fail);
  };
  // ------------------------------------------------------------ settings (management)
  V.settings = function () {
    Promise.all([api('GET', 'api/hr/shifts'), api('GET', 'api/hr/holidays'), api('GET', 'api/hr/leave')]).then(function (r) {
      var s = r[0], hol = r[1].list, lv = r[2];
      draw(t('HR settings', 'सेटिङ'), '',
        (on('roster') || on('attendance') ? '<form class="card form-grid" data-p7form="shifts"><b>' + esc(t('Shifts', 'सिफ्ट')) + '</b>' + s.shifts.map(function (x) { return '<div class="p6row"><input type="hidden" name="id_' + esc(x.id) + '" value="' + esc(x.id) + '"><label class="f">' + esc(t('Name', 'नाम')) + '<input name="name_' + esc(x.id) + '" maxlength="30" value="' + esc(x.name) + '"></label><label class="f">' + esc(t('Starts', 'सुरु')) + '<input type="time" name="start_' + esc(x.id) + '" value="' + esc(x.start) + '" required></label><label class="f">' + esc(t('Ends', 'अन्त्य')) + '<input type="time" name="end_' + esc(x.id) + '" value="' + esc(x.end) + '" required></label></div>'; }).join('') +
          '<label class="f" style="max-width:220px">' + esc(t('Grace minutes before “late”', 'ढिलो मान्नुअघि छुट मिनेट')) + '<input name="grace" inputmode="numeric" maxlength="3" value="' + esc(s.grace) + '"></label><div><button class="btn sm" type="submit">' + esc(t('Save shifts', 'सिफ्ट सेभ')) + '</button></div><div class="msg" role="status"></div></form>' : '') +
        (on('leave') ? '<form class="card form-grid" data-p7form="allow" style="margin-top:12px"><b>' + esc(t('Leave days per fiscal year', 'प्रति आर्थिक वर्ष बिदा दिन')) + '</b><div class="p6row">' + Object.keys(lv.types).map(function (k) { var v = lv.allowances[k]; return '<label class="f">' + esc(lv.types[k]) + '<input name="' + esc(k) + '" inputmode="decimal" maxlength="5" value="' + esc(v == null ? '' : v) + '" placeholder="' + esc(t('no limit', 'सीमा छैन')) + '"></label>'; }).join('') + '</div><p class="small muted" style="margin:0">' + esc(t('Empty = no limit (only counted). Check these against the hospital’s staff rules and the Labour Act.', 'खाली = सीमा छैन । अस्पतालको नियम र श्रम ऐनसँग मिलाउनुहोस् ।')) + '</p><div><button class="btn sm" type="submit">' + esc(t('Save', 'सेभ')) + '</button></div><div class="msg" role="status"></div></form>' : '') +
        '<div class="card" style="margin-top:12px"><h3 style="margin-top:0">' + esc(t('Holidays', 'सार्वजनिक बिदा')) + '</h3>' + (hol.length ? '<div class="table-wrap"><table><tbody>' + hol.map(function (h) { return '<tr><td>' + esc(bs(h.date)) + '</td><td>' + esc(h.name) + '</td><td><button type="button" class="btn xs ghost" data-p7="hol-del" data-date="' + esc(h.date) + '">' + esc(t('Remove', 'हटाउनुहोस्')) + '</button></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No holidays listed yet.', 'अहिलेसम्म कुनै बिदा छैन ।')) + '</p>') +
          '<form class="form-grid" data-p7form="hol"><div class="p6row"><label class="f">' + esc(t('Date', 'मिति')) + '<input type="date" name="date" required></label><label class="f" style="flex:1;min-width:180px">' + esc(t('Name', 'नाम')) + '<input name="name" maxlength="80" required></label><button class="btn sm" type="submit">' + esc(t('Add holiday', 'बिदा थप्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form></div>');
    }).catch(fail);
  };

  // ------------------------------------------------------------ check-in / out on the Overview
  var ov = TABS.overview;
  TABS.overview = function () {
    ov();
    if (!P.me || !staffish(P.me) || !on('hr') || !on('attendance')) return;
    api('GET', 'api/hr/attendance/me').then(function (j) {
      var tries = 0;
      (function put() {
        var main = $('#dmain'); if (!main || P.tab) return;
        if (!$('.kpis', main) && tries++ < 40) { setTimeout(put, 100); return; }
        var old = $('#p7att'); if (old) old.remove();
        var el = document.createElement('div'); el.id = 'p7att'; el.className = 'card'; el.style.marginBottom = '14px';
        el.innerHTML = attCard(j); main.insertBefore(el, main.firstChild);
      }());
    }).catch(function () { /* attendance is optional on the overview */ });
  };
  function attCard(j) {
    var open = j.open, last = j.records[j.records.length - 1];
    return '<div class="p7att"><span>' + icon('clock') + '</span><div style="flex:1;min-width:180px"><b>' + esc(open ? t('Checked in at', 'आगमन') + ' ' + open.inTime : last && last.out ? t('Checked out at', 'प्रस्थान') + ' ' + last.outTime : t('Not checked in today', 'आज हाजिरी भएको छैन')) + '</b>' +
      '<div class="small muted">' + esc(j.shift ? t('Today’s duty', 'आजको ड्युटी') + ': ' + j.shift.name + ' ' + j.shift.start + '–' + j.shift.end : t('No duty listed for today', 'आज ड्युटी छैन')) + (j.ipsSet ? ' · ' + (j.onSite ? t('on the hospital internet', 'अस्पताल इन्टरनेटमा') : t('not on the hospital internet', 'अस्पताल इन्टरनेटमा होइन')) : '') + '</div></div>' +
      '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-p7c="att-geo"' + (localStorage.getItem('p7geo') === '1' ? ' checked' : '') + '> ' + esc(t('Add my location', 'मेरो स्थान थप्नुहोस्')) + '</label>' +
      '<button type="button" class="btn big" data-p7="att-check" data-act="' + (open ? 'out' : 'in') + '">' + esc(open ? t('Check out', 'प्रस्थान') : t('Check in', 'आगमन')) + '</button></div>';
  }
  function checkInOut(act, btn) {
    btn.disabled = true;
    var send = function (g) {
      api('POST', 'api/hr/attendance/check', { action: act, geo: g || null }).then(function (r) {
        toast((act === 'in' ? t('Checked in', 'आगमन दर्ता') : t('Checked out', 'प्रस्थान दर्ता')) + ' ' + (act === 'in' ? r.record.inTime : r.record.outTime));
        return api('GET', 'api/hr/attendance/me');
      }).then(function (j) { var el = $('#p7att'); if (el) el.innerHTML = attCard(j); }).catch(function (er) { btn.disabled = false; toast(er.message); });
    };
    if (localStorage.getItem('p7geo') === '1' && navigator.geolocation) {
      var done = false, tm = setTimeout(function () { if (!done) { done = true; send(null); } }, 8000);
      navigator.geolocation.getCurrentPosition(function (p) { if (done) return; done = true; clearTimeout(tm); send({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); }, function () { if (done) return; done = true; clearTimeout(tm); send(null); }, { timeout: 7000, maximumAge: 60000 });
    } else send(null);
  }

  // ------------------------------------------------------------ events
  function go(v, extra) { location.hash = '#/dashboard/hr?v=' + v + (extra || ''); }
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-p7]'); if (!el) return;
    var a = el.getAttribute('data-p7'), id = el.getAttribute('data-id');
    if (a === 'att-check') checkInOut(el.getAttribute('data-act'), el);
    else if (a === 'leave-approve' || a === 'leave-reject') {
      var note = ($('[data-note="' + id + '"]') || {}).value || '';
      if (a === 'leave-reject' && !note.trim()) { toast(t('Write why it is rejected', 'अस्वीकृतिको कारण लेख्नुहोस्')); return; }
      el.disabled = true;
      api('POST', 'api/hr/leave/' + encodeURIComponent(id) + '/decide', { decision: a === 'leave-approve' ? 'approve' : 'reject', note: note }).then(function () { toast(t('Saved', 'सेभ भयो')); V.leave(); }).catch(function (er) { el.disabled = false; toast(er.message); });
    } else if (a === 'leave-cancel') {
      if (!confirm(t('Cancel this leave?', 'यो बिदा रद्द गर्ने?'))) return;
      api('POST', 'api/hr/leave/' + encodeURIComponent(id) + '/cancel', {}).then(function () { toast(t('Cancelled', 'रद्द भयो')); V.leave(); }).catch(function (er) { toast(er.message); });
    } else if (a === 'leave-allbal') { H.allBal = true; V.leave(); }
    else if (a === 'roster-prev' || a === 'roster-next') { H.week = addDays(H.week, a === 'roster-prev' ? -7 : 7); V.roster(); }
    else if (a === 'roster-save' || a === 'roster-copy' || a === 'roster-publish') {
      if (a === 'roster-copy' && !confirm(t('Replace this week with last week’s roster?', 'यो हप्ता गत हप्ताको रोस्टरले बदल्ने?'))) return;
      el.disabled = true;
      var body = { week: H.week, dept: H.dept };
      var p = a === 'roster-copy' ? api('POST', 'api/hr/roster', Object.assign({ copyLast: true }, body)) : api('POST', 'api/hr/roster', Object.assign({ cells: rosterCells() }, body));
      if (a === 'roster-publish') p = p.then(function () { return api('POST', 'api/hr/roster/publish', body); });
      p.then(function (r) { toast(a === 'roster-publish' ? t('Published', 'प्रकाशित भयो') + (r && r.notified ? ' · ' + r.notified + ' ' + t('told', 'जनालाई सूचना') : '') : t('Saved', 'सेभ भयो')); V.roster(); }).catch(function (er) { el.disabled = false; toast(er.message); });
    } else if (a === 'roster-print') printDoc(rosterPrintHtml(H.roster), 'Roster ' + H.dept);
    else if (a === 'staff-edit') { H.staffEdit = H.staffEdit === id ? '' : id; drawStaff(); }
    else if (a === 'hol-del') {
      if (!confirm(t('Remove this holiday?', 'यो बिदा हटाउने?'))) return;
      api('POST', 'api/hr/holidays/' + encodeURIComponent(el.getAttribute('data-date')) + '/delete', {}).then(function () { V.settings(); }).catch(function (er) { toast(er.message); });
    } else if (a === 'ip-add') { var ta = $('[data-p7form=ips] textarea'); if (ta && ta.value.split(/\s+/).indexOf(el.getAttribute('data-ip')) < 0) ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + el.getAttribute('data-ip'); }
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p7c'); if (!c) return;
    var v = e.target.value;
    if (c === 'leave-fy') { H.fy = v; V.leave(); }
    else if (c === 'cal-month') { H.month = v; V.cal(); }
    else if (c === 'att-month') { H.month = v; V.att(); }
    else if (c === 'roster-week') { if (v) { H.week = weekStart(v); V.roster(); } }
    else if (c === 'roster-dept') { H.dept = v; V.roster(); }
    else if (c === 'att-geo') localStorage.setItem('p7geo', e.target.checked ? '1' : '0');
  });
  var qT = null;
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p7c'); if (c !== 'dir-q' && c !== 'staff-q') return;
    H.q = e.target.value; clearTimeout(qT);
    qT = setTimeout(function () { (c === 'dir-q' ? drawDir : drawStaff)(); var s = $('[data-p7c="' + c + '"]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 250);
  });
  document.addEventListener('submit', function (e) {
    var form = e.target, k = form.getAttribute('data-p7form'); if (!k) return;
    e.preventDefault();
    var b = fd(form), btn = $('button[type=submit]', form), msg = $('.msg', form);
    var bad = function (er) { if (btn) btn.disabled = false; if (msg) msg.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; else toast(er.message); };
    var ok = function (again) { return function () { if (btn) btn.disabled = false; toast(t('Saved', 'सेभ भयो')); if (again) again(); }; };
    if (btn) btn.disabled = true;
    if (k === 'dir-me') api('POST', 'api/hr/directory/me', { phone: b.phone, showPhone: b.showPhone }).then(ok(V.dir)).catch(bad);
    else if (k === 'leave-ask') api('POST', 'api/hr/leave', b).then(ok(V.leave)).catch(bad);
    else if (k === 'staff') api('POST', 'api/hr/staff/' + encodeURIComponent(form.getAttribute('data-id')), b).then(ok(function () { H.staffEdit = ''; V.staff(); })).catch(bad);
    else if (k === 'att-fix') api('POST', 'api/hr/attendance/correct', Object.assign(b, { accountId: H.acct })).then(ok(V.att)).catch(bad);
    else if (k === 'ips') api('POST', 'api/hr/attendance/settings', { ips: b.ips.split(/[\s,]+/).filter(Boolean) }).then(ok(P.host ? V.netset : V.att)).catch(bad);
    else if (k === 'hol') api('POST', 'api/hr/holidays', b).then(ok(V.settings)).catch(bad);
    else if (k === 'allow') api('POST', 'api/hr/leave-settings', b).then(ok(V.settings)).catch(bad);
    else if (k === 'shifts') {
      var shifts = Object.keys(b).filter(function (x) { return x.indexOf('id_') === 0; }).map(function (x) { var id = b[x]; return { id: id, name: b['name_' + id], start: b['start_' + id], end: b['end_' + id] }; });
      api('POST', 'api/hr/shifts', { shifts: shifts, grace: b.grace }).then(ok(V.settings)).catch(bad);
    } else if (btn) btn.disabled = false;
  });
  X.p7 = { H: H, views: views };

  // On a slow connection the dashboard can be drawn before this script has loaded; draw again if the tab was unknown.
  var r0 = N.parseHash && N.parseHash();
  if (r0 && r0.page === 'dashboard' && P.loaded && P.me && r0.id && r0.id !== P.tab && N.renderPage && document.getElementById('main')) N.renderPage(false);
}());
