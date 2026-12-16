/* NIKO Hospital — Phase 7 dashboard tabs (3): "Waiting-hall screens" (Director: TV links, settings, call next),
   "OT schedule" (day list, WHO surgical safety checklist, status, post-op notes, print) and "Certificates" (doctors
   issue sick-leave, fitness, referral and attendance certificates; PDF with QR check). Builds on portal.js through
   window.NIKO_SITE.portal. No inline scripts or handlers: actions are data-p8 attributes handled at the bottom.
   This is the last dashboard script: it draws the dashboard again if its tab was asked for before it loaded. */
(function () {
  'use strict';
  var N = window.NIKO_SITE, X = N && N.portal, BSJ = window.NikoBS;
  if (!X) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  var P = X.P, api = X.api, TABS = X.TABS, D = X.D, t = X.t, opt = X.opt, toast = X.toast, fail = X.fail, when = X.when;
  var Q = { newUrl: '' }, OT = { date: '', open: '', meta: null, data: null, pick: null }, CT = { q: '', type: 'sick', pick: null, meta: null };

  function q() { var h = location.hash.split('?')[1] || '', o = {}; h.split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); o[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); return o; }
  function act(a, r) { return a.type === 'staff' && a.status === 'active' && a.staffRole === r; }
  function ward(a) { return a.seesAll || act(a, 'doctor') || act(a, 'nursing'); }
  function desk(a) { return act(a, 'counter') || act(a, 'management'); }
  function bs(ad) { return ad ? BSJ.date(ad, N.lang === 'ne' ? 'ne' : 'en') : ''; }
  function head(title, right) { return '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + title + '</h2>' + (right ? '<span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + right + '</span>' : '') + '</div>'; }
  function fd(form) { var o = {}; $$('[name]', form).forEach(function (el) { if (el.type === 'checkbox') o[el.name] = el.checked; else if (el.type !== 'radio' || el.checked) o[el.name] = el.value; }); return o; }
  function chip(s) { return '<span class="status ' + esc({ planned: 'pending', in: 'active', done: 'done', cancelled: 'cancelled' }[s] || s) + '">' + esc(s === 'in' ? 'in theatre' : s) + '</span>'; }

  var before = N.portalTabs;
  N.portalTabs = function (a, tabs) {
    tabs = (before ? before(a, tabs) : tabs) || tabs;
    var add = [];
    if (ward(a) || desk(a)) add.push(['ot', 'cal', t('OT schedule', 'शल्यक्रिया तालिका')], ['certs', 'file', t('Certificates', 'प्रमाणपत्र')]);
    if (a.seesAll) add.push(['queue', 'users', t('Waiting-hall screens', 'प्रतीक्षा स्क्रिन')]);
    tabs.splice.apply(tabs, [tabs.length - 1, 0].concat(add));
    return tabs;
  };

  // ============================================================ QUEUE (Director)
  TABS.queue = function () {
    Promise.all([api('GET', 'api/q/displays'), api('GET', 'api/q/today')]).then(function (r) {
      var j = r[0], b = r[1], s = j.settings;
      D(head(esc(t('Waiting-hall screens', 'प्रतीक्षा कक्ष स्क्रिन'))) +
        '<p class="small muted">' + esc(t('A TV in the waiting hall shows the token now being served for each doctor / service — no patient names. Open the link on the TV once; it needs no staff sign-in and can be turned off here at any time.', 'टिभीमा प्रत्येक डाक्टरको अहिलेको टोकन देखिन्छ — बिरामीको नाम देखिँदैन ।')) + '</p>' +
        (Q.newUrl ? '<div class="alert info" style="word-break:break-all"><b>' + esc(t('New screen link — copy it now, it is shown only once:', 'नयाँ लिङ्क — अहिले नै कपी गर्नुहोस्:')) + '</b><br><code>' + esc(location.origin + Q.newUrl) + '</code></div>' : '') +
        '<form class="card form-grid" data-p8form="q-new"><div class="p6row"><label class="f" style="flex:1;min-width:200px">' + esc(t('Screen name', 'स्क्रिनको नाम')) + '<input name="name" maxlength="60" placeholder="Waiting hall, ground floor"></label><button class="btn sm" type="submit">' + esc(t('Make a screen link', 'स्क्रिन लिङ्क बनाउनुहोस्')) + '</button></div><div class="msg" role="status"></div></form>' +
        '<div class="card"><h3 style="margin-top:0">' + esc(t('Screens', 'स्क्रिनहरू')) + '</h3>' + (j.displays.length ? '<div class="table-wrap"><table><tbody>' + j.displays.slice().reverse().map(function (d) { return '<tr><td><b>' + esc(d.name) + '</b><div class="small muted">' + esc(when(d.createdAt)) + ' · ' + esc(d.by) + '</div></td><td class="small">' + (d.revokedAt ? '<span class="status cancelled">' + esc(t('off', 'बन्द')) + '</span>' : d.lastSeenAt ? esc(t('last seen', 'पछिल्लो')) + ' ' + esc(when(d.lastSeenAt)) : esc(t('not opened yet', 'खोलिएको छैन'))) + '</td><td>' + (d.revokedAt ? '' : '<button type="button" class="btn xs ghost" data-p8="q-revoke" data-id="' + esc(d.id) + '">' + esc(t('Turn off', 'बन्द गर्नुहोस्')) + '</button>') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="empty">—</p>') + '</div>' +
        '<form class="card form-grid" data-p8form="q-set"><h3 style="margin:0">' + esc(t('Screen options', 'विकल्प')) + '</h3>' + [['initials', t('Show the patient’s initials next to the token (e.g. “R. T.”)', 'टोकनसँग नामको पहिलो अक्षर देखाउनुहोस्')], ['chime', t('Chime when a token is called', 'टोकन बोलाउँदा घण्टी')], ['speech', t('Read the token aloud (English and Nepali)', 'टोकन बोलेर सुनाउनुहोस्')]].map(function (x) { return '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="' + x[0] + '"' + (s[x[0]] ? ' checked' : '') + '> ' + esc(x[1]) + '</label>'; }).join('') + '<div><button class="btn sm" type="submit">' + esc(t('Save', 'सेभ')) + '</button></div><div class="msg" role="status"></div></form>' +
        '<div class="card"><h3 style="margin-top:0">' + esc(t('Today’s queues', 'आजका लाइन')) + '</h3>' + (b.queues.length ? '<div class="table-wrap"><table><tbody>' + b.queues.map(function (x) { return '<tr><td><b>' + esc(x.name) + '</b></td><td>' + esc(t('Now', 'अहिले')) + ': <b>' + (x.now ? esc(x.now.token) : '—') + '</b></td><td class="small">' + esc(t('Next', 'अर्को')) + ': ' + esc(x.next.map(function (n) { return n.token; }).join(', ') || '—') + '</td><td><button type="button" class="btn xs" data-a="call-next" data-k="' + esc(x.key) + '">' + esc(t('Call next', 'अर्को बोलाउनुहोस्')) + '</button></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No desk visits today yet.', 'आज अहिलेसम्म भिजिट छैन ।')) + '</p>') + '</div>');
      Q.newUrl = '';
    }).catch(fail);
  };

  // ============================================================ OT
  TABS.ot = function () {
    var o = q(); if (o.date) OT.date = o.date; if (o.id !== undefined) OT.open = o.id;
    var getMeta = OT.meta ? Promise.resolve(OT.meta) : api('GET', 'api/ot/meta');
    getMeta.then(function (m) { OT.meta = m; if (!OT.date) OT.date = m.today; return api('GET', 'api/ot?date=' + OT.date); }).then(function (j) { OT.data = j; drawOT(); }).catch(fail);
  };
  function drawOT() {
    var j = OT.data, m = OT.meta, cl = m.clinical;
    var rows = j.list.map(function (c) {
      return '<div class="item"><div class="top"><h3>' + esc(c.start + '–' + c.end) + ' · ' + esc(c.theatre) + ' · ' + esc(c.patient.name) + ' <span class="small muted">' + esc(c.patient.hn) + (c.ipNo ? ' · IP ' + esc(c.ipNo) : '') + '</span></h3>' + chip(c.status) + '</div>' +
        '<div class="small">' + (cl ? '<b>' + esc(c.procedure) + '</b>' + (c.side ? ' (' + esc(c.side) + ')' : '') + ' · ' : '') + esc(t('Surgeon', 'सर्जन')) + ': ' + esc(c.surgeon) + (cl && c.anaesthetist ? ' · ' + esc(t('Anaesthetist', 'एनेस्थेसिया')) + ': ' + esc(c.anaesthetist) : '') + (cl && (c.assistant || c.nurse) ? ' · ' + esc([c.assistant, c.nurse].filter(Boolean).join(', ')) : '') + '</div>' +
        (cl ? '<div class="acts"><button type="button" class="btn xs ghost" data-p8="ot-open" data-id="' + esc(c.id) + '">' + esc(OT.open === c.id ? t('Close', 'बन्द') : t('Open checklist & notes', 'चेकलिस्ट र नोट')) + '</button></div>' + (OT.open === c.id ? otDetail(c) : '') : '') + '</div>';
    }).join('');
    D(head(esc(t('OT schedule', 'शल्यक्रिया तालिका')), '<input type="date" data-p8c="ot-date" value="' + esc(OT.date) + '" aria-label="Date"><button type="button" class="btn sm ghost" data-p8="ot-print">' + icon('file') + esc(t('Print day list', 'दिनको सूची प्रिन्ट')) + '</button>') +
      (cl ? '' : '<p class="alert info small">' + esc(t('You see the plan only; procedures, checklists and notes are for the ward team.', 'तपाईं तालिका मात्र देख्नुहुन्छ ।')) + '</p>') +
      (j.list.length ? '<div class="list">' + rows + '</div>' : '<p class="empty">' + esc(t('No cases on this day.', 'यस दिन कुनै केस छैन ।')) + '</p>') +
      (cl ? otForm() : ''));
  }
  function otForm() {
    var m = OT.meta;
    return '<form class="card form-grid" data-p8form="ot-new" style="margin-top:16px"><h3 style="margin:0">' + esc(t('Plan a case', 'केस थप्नुहोस्')) + '</h3>' +
      '<label class="f">' + esc(t('Patient (name, phone or NH no.)', 'बिरामी')) + '<input data-p8c="ot-pq" autocomplete="off" placeholder="' + esc(t('Type 2+ letters', '२+ अक्षर')) + '" value="' + esc(OT.pick ? OT.pick.name + ' · ' + OT.pick.hn : '') + '"></label><div id="p8pres"></div>' +
      '<div class="p6row"><label class="f">' + esc(t('Date', 'मिति')) + '<input type="date" name="date" value="' + esc(OT.date) + '" required></label><label class="f">' + esc(t('Start', 'सुरु')) + '<input type="time" name="start" required></label><label class="f">' + esc(t('End', 'अन्त्य')) + '<input type="time" name="end" required></label><label class="f">' + esc(t('Theatre', 'कक्ष')) + '<input name="theatre" maxlength="40" value="OT 1"></label></div>' +
      '<div class="p6row"><label class="f" style="flex:2;min-width:220px">' + esc(t('Procedure', 'शल्यक्रिया')) + '<input name="procedure" maxlength="200" required></label><label class="f">' + esc(t('Side / site', 'भाग')) + '<input name="side" maxlength="80"></label><label class="f">' + esc(t('Anaesthesia', 'एनेस्थेसिया')) + '<select name="anaesthesia">' + ['', 'General', 'Spinal', 'Regional block', 'Local', 'Sedation'].map(function (x) { return opt(x, x || '—', ''); }).join('') + '</select></label></div>' +
      '<div class="p6row"><label class="f">' + esc(t('Surgeon', 'सर्जन')) + '<select name="surgeonId" required>' + opt('', '—', '') + m.doctors.map(function (d) { return opt(d.id, d.name, P.me.doctorId); }).join('') + '</select></label><label class="f">' + esc(t('Anaesthetist', 'एनेस्थेटिस्ट')) + '<input name="anaesthetist" maxlength="80"></label><label class="f">' + esc(t('Assistant', 'सहायक')) + '<input name="assistant" maxlength="80"></label><label class="f">' + esc(t('Scrub / OT nurse', 'नर्स')) + '<input name="nurse" maxlength="80"></label></div>' +
      '<div><button class="btn" type="submit">' + esc(t('Add to the list', 'सूचीमा थप्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form>';
  }
  function otDetail(c) {
    var m = OT.meta, ck = c.checklist || {}, locked = c.status === 'done' || c.status === 'cancelled';
    var parts = Object.keys(m.checklist).map(function (k) {
      var part = m.checklist[k], got = (ck[k] && ck[k].items) || {};
      return '<form class="card form-grid" data-p8form="ot-check" data-id="' + esc(c.id) + '" data-part="' + k + '"><b>' + esc(part.name) + '</b><div class="p8check">' + part.items.map(function (it) { return '<label><input type="checkbox" name="' + esc(it[0]) + '"' + (got[it[0]] ? ' checked' : '') + (locked ? ' disabled' : '') + '> ' + esc(it[1]) + '</label>'; }).join('') + '</div>' +
        (ck[k] ? '<div class="small muted">' + esc(ck[k].by) + ' · ' + esc(when(ck[k].at)) + '</div>' : '') + (locked ? '' : '<div><button class="btn xs" type="submit">' + esc(t('Save', 'सेभ')) + ' ' + esc(part.name.split(' (')[0]) + '</button></div>') + '<div class="msg" role="status"></div></form>';
    }).join('');
    var btns = { planned: [['in', t('Start (in theatre)', 'सुरु')], ['cancelled', t('Cancel', 'रद्द')]], in: [['done', t('Mark done', 'सम्पन्न')], ['cancelled', t('Cancel', 'रद्द')]] }[c.status] || [];
    return '<div style="margin-top:8px">' + parts + '<div class="p6row">' + btns.map(function (b) { return '<button type="button" class="btn sm' + (b[0] === 'cancelled' ? ' ghost' : '') + '" data-p8="ot-status" data-s="' + b[0] + '" data-id="' + esc(c.id) + '">' + esc(b[1]) + '</button>'; }).join('') + '</div>' +
      (c.cancel ? '<p class="small">' + esc(t('Cancelled', 'रद्द')) + ': ' + esc(c.cancel.reason) + ' · ' + esc(c.cancel.by) + '</p>' : '') +
      (c.status === 'in' || c.status === 'done' ? '<h4>' + esc(t('Post-op notes', 'शल्यक्रियापछिको नोट')) + '</h4>' + (c.postOp || []).map(function (n) { return '<div class="card"><div class="small muted">' + esc(when(n.at)) + ' · ' + esc(n.by) + '</div><pre style="white-space:pre-wrap;margin:4px 0 0">' + esc(n.note) + '</pre></div>'; }).join('') +
        '<form class="form-grid" data-p8form="ot-note" data-id="' + esc(c.id) + '"><textarea name="note" rows="3" maxlength="4000" required aria-label="Post-op note"></textarea><div><button class="btn xs" type="submit">' + esc(t('Add note', 'नोट थप्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form>' : '') + '</div>';
  }
  function printOT() {
    var j = OT.data, h = (N.C && N.C.hospital) || {}, nm = (h.name && (h.name.en || h.name)) || 'NIKO Hospital Pvt. Ltd.', cl = OT.meta.clinical;
    var html = '<h1>' + esc(nm) + '</h1><div class="sub"><b>' + esc(t('Operation theatre list', 'शल्यक्रिया सूची')) + '</b> · ' + esc(bs(j.date)) + ' (' + esc(j.date) + ')</div><table><thead><tr><th>Time</th><th>Theatre</th><th>Patient</th>' + (cl ? '<th>Procedure</th>' : '') + '<th>Surgeon</th>' + (cl ? '<th>Anaesthesia</th><th>Team</th>' : '') + '<th>Status</th></tr></thead><tbody>' +
      (j.list.length ? j.list.map(function (c) { return '<tr><td>' + esc(c.start + '–' + c.end) + '</td><td>' + esc(c.theatre) + '</td><td><b>' + esc(c.patient.name) + '</b><br>' + esc([c.patient.hn, c.patient.age, c.patient.sex, c.ipNo ? 'IP ' + c.ipNo : ''].filter(Boolean).join(' · ')) + '</td>' + (cl ? '<td>' + esc(c.procedure) + (c.side ? ' (' + esc(c.side) + ')' : '') + '</td>' : '') + '<td>' + esc(c.surgeon) + '</td>' + (cl ? '<td>' + esc(c.anaesthesia || '') + (c.anaesthetist ? '<br>' + esc(c.anaesthetist) : '') + '</td><td>' + esc([c.assistant, c.nurse].filter(Boolean).join(', ')) + '</td>' : '') + '<td>' + esc(c.status === 'in' ? 'in theatre' : c.status) + '</td></tr>'; }).join('') : '<tr><td colspan="8">No cases.</td></tr>') +
      '</tbody></table><div class="foot"><span>Printed ' + esc(when(new Date().toISOString())) + '</span><span>OT in-charge: ____________________</span></div>';
    var fr = document.getElementById('p8print');
    if (!fr) { fr = document.createElement('iframe'); fr.id = 'p8print'; fr.title = 'print'; fr.setAttribute('aria-hidden', 'true'); fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:1100px;height:700px;border:0;visibility:hidden'; document.body.appendChild(fr); }
    var d = fr.contentDocument;
    d.open(); d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>OT list</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial,Helvetica,"Noto Sans Devanagari",sans-serif;font-size:10pt;color:#000}h1{font-size:15pt;margin:0;color:#1f5fae}.sub{margin:1mm 0 4mm}table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:1.6mm 2mm;text-align:left;vertical-align:top}th{background:#eef3fa}.foot{margin-top:8mm;display:flex;justify-content:space-between;font-size:9pt}</style></head><body>' + html + '</body></html>'); d.close();
    setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (_) { /* nothing */ } }, 80);
  }

  // ============================================================ CERTIFICATES
  TABS.certs = function () {
    var getMeta = CT.meta ? Promise.resolve(CT.meta) : api('GET', 'api/cert/meta');
    getMeta.then(function (m) { CT.meta = m; return api('GET', 'api/cert?q=' + encodeURIComponent(CT.q)); }).then(function (j) { CT.list = j.list; drawCerts(); }).catch(fail);
  };
  function drawCerts() {
    var m = CT.meta;
    D(head(esc(t('Certificates & letters', 'प्रमाणपत्र तथा पत्र'))) + (m.canIssue ? certForm() : '<p class="small muted">' + esc(t('Doctors issue certificates in their own name. Here you can find and print them.', 'डाक्टरले आफ्नै नाममा प्रमाणपत्र दिनुहुन्छ ।')) + '</p>') +
      '<input type="search" data-p8c="ct-q" value="' + esc(CT.q) + '" placeholder="' + esc(t('Search number, name, NH no.', 'खोज्नुहोस्')) + '" aria-label="Search" style="width:100%;max-width:380px;margin:14px 0 10px">' +
      (CT.list.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Number', 'नम्बर')) + '</th><th>' + esc(t('Patient', 'बिरामी')) + '</th><th>' + esc(t('Doctor', 'डाक्टर')) + '</th><th></th></tr></thead><tbody>' + CT.list.map(function (c) {
        return '<tr' + (c.void ? ' style="opacity:.6"' : '') + '><td><b>' + esc(c.no) + '</b><div class="small muted">' + esc(m.types[c.type]) + ' · ' + esc(bs(c.date)) + '</div>' + (c.void ? '<div class="small" style="color:#b42318">VOID: ' + esc(c.void.reason) + '</div>' : '') + '</td><td>' + esc(c.patient.name) + '<div class="small muted">' + esc(c.patient.hn) + '</div>' + (m.clinical && c.fields.diagnosis ? '<div class="small">' + esc(c.fields.diagnosis) + '</div>' : '') + '</td><td>' + esc(c.doctor.name) + '</td><td>' + (m.clinical ? '<a class="btn xs ghost" href="api/cert/' + encodeURIComponent(c.id) + '/pdf" target="_blank" rel="noopener">' + icon('file') + 'PDF</a>' : '') + (!c.void && (P.me.seesAll || c.byId === P.me.id) ? ' <button type="button" class="btn xs ghost" data-p8="ct-void" data-id="' + esc(c.id) + '">' + esc(t('Void', 'रद्द')) + '</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No certificates yet.', 'अहिलेसम्म प्रमाणपत्र छैन ।')) + '</p>'));
  }
  function certForm() {
    var m = CT.meta, ty = CT.type, td = m.today, F = function (n, l, extra) { return '<label class="f">' + esc(l) + (extra || '<input name="' + n + '" maxlength="300">') + '</label>'; };
    var fields = {
      sick: '<div class="p6row">' + F('from', t('Rest from', 'देखि'), '<input type="date" name="from" value="' + td + '" required>') + F('to', t('Rest to', 'सम्म'), '<input type="date" name="to" value="' + td + '" required>') + '</div>' + F('diagnosis', t('Diagnosis / condition', 'रोग')) + F('remarks', t('Remarks', 'कैफियत')),
      fitness: F('fitFor', t('Fit for (duty, travel, sports…)', 'केका लागि योग्य')) + F('findings', t('Findings', 'जाँचको नतिजा')) + F('from', t('Fit from (optional)', 'देखि'), '<input type="date" name="from">'),
      referral: F('referTo', t('Referred to (hospital / doctor)', 'कहाँ रेफर')) + F('reason', t('Reason for referral', 'कारण')) + F('diagnosis', t('Diagnosis', 'रोग')) + F('findings', t('Findings', 'नतिजा'), '<textarea name="findings" rows="3" maxlength="2000"></textarea>') + F('treatment', t('Treatment given', 'उपचार'), '<textarea name="treatment" rows="3" maxlength="2000"></textarea>'),
      attendance: '<div class="p6row">' + F('date', t('Date of visit', 'मिति'), '<input type="date" name="date" value="' + td + '" required>') + F('timeIn', t('From', 'देखि'), '<input type="time" name="timeIn">') + F('timeOut', t('To', 'सम्म'), '<input type="time" name="timeOut">') + '</div>' + F('purpose', t('Purpose', 'उद्देश्य'), '<input name="purpose" maxlength="120" value="Consultation">') + F('companion', t('Accompanied by (optional)', 'साथमा'), '<input name="companion" maxlength="80">'),
    };
    return '<form class="card form-grid" data-p8form="ct-new"><h3 style="margin:0">' + esc(t('Issue a certificate', 'प्रमाणपत्र दिनुहोस्')) + '</h3>' +
      '<label class="f">' + esc(t('Type', 'प्रकार')) + '<select data-p8c="ct-type">' + Object.keys(m.types).map(function (k) { return opt(k, m.types[k], ty); }).join('') + '</select></label>' +
      '<label class="f">' + esc(t('Patient (name, phone or NH no.)', 'बिरामी')) + '<input data-p8c="ct-pq" autocomplete="off" value="' + esc(CT.pick ? CT.pick.name + ' · ' + CT.pick.hn : '') + '"></label><div id="p8cres"></div>' + fields[ty] +
      '<p class="small muted" style="margin:0">' + esc(t('Issued and signed in your name. The number and QR code are added; the QR check shows no medical details.', 'तपाईंको नाममा जारी हुन्छ ।')) + '</p><div><button class="btn" type="submit">' + esc(t('Issue and open the PDF', 'जारी गरी PDF खोल्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form>';
  }

  // ------------------------------------------------------------ patient pick (register)
  var pT = null;
  function findPatient(input, box, set) {
    clearTimeout(pT);
    var v = input.value.trim(); if (v.length < 2) { box.innerHTML = ''; return; }
    pT = setTimeout(function () {
      api('GET', 'api/r/patients?q=' + encodeURIComponent(v)).then(function (list) {
        box.innerHTML = list.length ? '<div class="list">' + list.slice(0, 8).map(function (p, i) { return '<button type="button" class="btn xs ghost" style="margin:2px" data-p8="pick" data-i="' + i + '">' + esc(p.name + ' · ' + p.hn + (p.age ? ' · ' + p.age + (p.ageUnit || 'Y') : '')) + '</button>'; }).join('') + '</div>' : '<p class="small muted">' + esc(t('Not found in the register.', 'दर्तामा भेटिएन ।')) + '</p>';
        box._list = list; box._set = set;
      }).catch(function (e) { box.innerHTML = '<span class="err">' + esc(e.message) + '</span>'; });
    }, 250);
  }

  // ------------------------------------------------------------ events
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-p8]'); if (!el) return;
    var a = el.getAttribute('data-p8'), id = el.getAttribute('data-id');
    if (a === 'q-revoke') { if (!confirm(t('Turn this screen off? The TV will stop showing the queue.', 'यो स्क्रिन बन्द गर्ने?'))) return; api('POST', 'api/q/displays/' + encodeURIComponent(id) + '/revoke', {}).then(TABS.queue).catch(function (er) { toast(er.message); }); }
    else if (a === 'ot-open') { OT.open = OT.open === id ? '' : id; drawOT(); }
    else if (a === 'ot-print') printOT();
    else if (a === 'ot-status') {
      var s = el.getAttribute('data-s'), body = { status: s };
      if (s === 'cancelled') { var r = prompt(t('Why is it cancelled?', 'किन रद्द?')); if (!r) return; body.reason = r; }
      el.disabled = true;
      api('POST', 'api/ot/' + encodeURIComponent(id) + '/status', body).then(function () { TABS.ot(); }).catch(function (er) { el.disabled = false; toast(er.message); });
    } else if (a === 'pick') { var box = el.closest('#p8pres, #p8cres'); var p = box._list[+el.getAttribute('data-i')]; box._set(p); }
    else if (a === 'ct-void') { var why = prompt(t('Why is this certificate void?', 'किन रद्द?')); if (!why) return; api('POST', 'api/cert/' + encodeURIComponent(id) + '/void', { reason: why }).then(TABS.certs).catch(function (er) { toast(er.message); }); }
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p8c'); if (!c) return;
    if (c === 'ot-date') { if (e.target.value) { OT.date = e.target.value; OT.open = ''; TABS.ot(); } }
    else if (c === 'ct-type') { CT.type = e.target.value; drawCerts(); }
  });
  var cqT = null;
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p8c'); if (!c) return;
    if (c === 'ot-pq') findPatient(e.target, $('#p8pres'), function (p) { OT.pick = p; e.target.value = p.name + ' · ' + p.hn; $('#p8pres').innerHTML = ''; });
    else if (c === 'ct-pq') findPatient(e.target, $('#p8cres'), function (p) { CT.pick = p; e.target.value = p.name + ' · ' + p.hn; $('#p8cres').innerHTML = ''; });
    else if (c === 'ct-q') { clearTimeout(cqT); cqT = setTimeout(function () { CT.q = e.target.value; TABS.certs(); }, 350); }
  });
  document.addEventListener('submit', function (e) {
    var form = e.target, k = form.getAttribute('data-p8form'); if (!k) return;
    e.preventDefault();
    var b = fd(form), btn = $('button[type=submit]', form), msg = $('.msg', form);
    var bad = function (er) { if (btn) btn.disabled = false; if (msg) msg.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; else toast(er.message); };
    if (btn) btn.disabled = true;
    if (k === 'q-new') api('POST', 'api/q/displays', b).then(function (j) { Q.newUrl = j.url; TABS.queue(); }).catch(bad);
    else if (k === 'q-set') api('POST', 'api/q/settings', { initials: form.initials.checked, chime: form.chime.checked, speech: form.speech.checked }).then(function () { toast(t('Saved', 'सेभ भयो')); TABS.queue(); }).catch(bad);
    else if (k === 'ot-new') {
      if (!OT.pick) return bad(new Error(t('Choose the patient from the register', 'दर्ताबाट बिरामी छान्नुहोस्')));
      b.hpatientId = OT.pick.id;
      api('POST', 'api/ot', b).then(function (j) { OT.pick = null; OT.date = j.case.date; OT.open = j.case.id; toast(t('Added', 'थपियो')); TABS.ot(); }).catch(bad);
    } else if (k === 'ot-check') {
      var items = {}; $$('input[type=checkbox]', form).forEach(function (x) { if (x.checked) items[x.name] = true; });
      api('POST', 'api/ot/' + encodeURIComponent(form.getAttribute('data-id')) + '/checklist', { part: form.getAttribute('data-part'), items: items }).then(function (j) { toast(j.complete ? t('Complete', 'पूरा') : t('Saved (not complete)', 'सेभ (अपूरो)')); TABS.ot(); }).catch(bad);
    } else if (k === 'ot-note') api('POST', 'api/ot/' + encodeURIComponent(form.getAttribute('data-id')) + '/postop', b).then(function () { TABS.ot(); }).catch(bad);
    else if (k === 'ct-new') {
      if (!CT.pick) return bad(new Error(t('Choose the patient from the register', 'दर्ताबाट बिरामी छान्नुहोस्')));
      b.hpatientId = CT.pick.id; b.type = CT.type;
      api('POST', 'api/cert', b).then(function (j) { CT.pick = null; toast(j.cert.no); window.open('api/cert/' + encodeURIComponent(j.cert.id) + '/pdf', '_blank', 'noopener'); TABS.certs(); }).catch(bad);
    } else if (btn) btn.disabled = false;
  });

  // This is the last dashboard script: on a slow connection the dashboard can be drawn before it loaded; draw again.
  var r0 = N.parseHash && N.parseHash();
  if (r0 && r0.page === 'dashboard' && P.loaded && P.me && r0.id && r0.id !== P.tab && N.renderPage && document.getElementById('main')) N.renderPage(false);
}());
