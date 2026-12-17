/* NIKO Hospital — Phase 3 dashboard tabs: USG & Echo reports (editor from imaging-templates.js; since Dec 2026 also
   the Director's own kinds of report and formats, each report drawn from the snapshot of its format), the counter desk
   link, and the Director's "Hospital today". Builds on portal.js / portal2.js through window.NIKO_SITE.portal. */
(function () {
  'use strict';
  var N = window.NIKO_SITE, X = N && N.portal, TPL = window.NikoImaging, LIS = window.NikoLis;
  if (!X) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  var P = X.P, api = X.api, TABS = X.TABS, D = X.D, t = X.t, opt = X.opt, toast = X.toast, fail = X.fail, fmt = X.fmt, when = X.when;
  var Q = { f: { q: '', kind: '', date: '' }, ed: null, pick: null, amend: false, meta: null, canEdit: false };

  function deskStaff(a) { return a.seesAll || (a.type === 'staff' && a.status === 'active' && ['counter', 'nursing', 'management'].indexOf(a.staffRole) >= 0); }
  // who writes which kind of report is the server's (People & access, Report formats): /api/acct/me says it
  function imagingStaff(a) { return a.seesAll || !!(a.reports && a.reports.write && a.reports.write.length); }
  function reportsReader(a) { return a.seesAll || (a.type === 'staff' && a.status === 'active' && !!(a.reports && (a.reports.read || a.reports.drafts))); }
  function tabName(a) { return a.reports && a.reports.custom ? t('Reports (USG, Echo…)', 'रिपोर्ट (USG, इको…)') : t('USG & Echo reports', 'USG र इको रिपोर्ट'); }
  function tplOf(r) { return (r && r.tplSnap) || TPL.byId(r && r.template); }
  function echoLike(tpl) { return !!((tpl.valves && tpl.valves.length) || (tpl.doppler && tpl.doppler.length)); }
  function kindName(id) { var k = Q.meta && Q.meta.kinds.filter(function (x) { return x.id === id; })[0]; return k ? k.name : id === 'usg' ? 'USG' : id === 'echo' ? 'Echo' : id; }
  function chip(s) { return '<span class="status ' + esc(s === 'final' ? 'done' : s === 'draft' ? 'pending' : s) + '">' + esc(s) + '</span>'; }

  // ------------------------------------------------------------ tabs
  var before = N.portalTabs;
  N.portalTabs = function (a, tabs) {
    tabs = (before ? before(a, tabs) : tabs) || tabs;
    var at = tabs.length - 1, add = [];
    if (deskStaff(a)) add.push(['counter', 'users', t('Counter desk', 'काउन्टर डेस्क')]);
    if (imagingStaff(a) || deskStaff(a) || reportsReader(a)) add.push(['imaging', 'scan', tabName(a)]);
    if (a.seesAll) add.push(['hospital', 'gauge', t('Hospital today', 'आज अस्पतालमा')]);
    tabs.splice.apply(tabs, [at, 0].concat(add));
    return tabs;
  };

  TABS.counter = function () {
    D('<h2 style="font-size:1.3rem">' + esc(t('Counter desk', 'काउन्टर डेस्क')) + '</h2><p class="muted">' + esc(t('Register patients (hospital number), give tokens for doctors and services, mark website bookings as arrived, and print file stickers, the A4 file front sheet and visit slips.', 'बिरामी दर्ता, टोकन, अनलाइन बुकिङ आगमन र स्टिकर प्रिन्ट ।')) + '</p>' +
      '<p><a class="btn" href="counter.html">' + icon('users') + esc(t('Open the counter desk', 'काउन्टर डेस्क खोल्नुहोस्')) + '</a></p><div id="deskKpi"></div>');
    api('GET', 'api/p/overview').then(function (o) {
      var el = $('#deskKpi'); if (!el || o.deskWaiting === undefined) return;
      el.innerHTML = '<div class="kpis"><div class="kpi"><b>' + o.deskRegistered + '</b><span>' + esc(t('Registered today', 'आज दर्ता')) + '</span></div><div class="kpi hot"><b>' + o.deskWaiting + '</b><span>' + esc(t('Waiting now', 'पर्खिरहेका')) + '</span></div></div>';
    }).catch(function () {});
  };

  // ---------------------------------------------------- USG & Echo reports
  TABS.imaging = function () {
    var a = P.me;
    if (Q.ed) return drawEditor();
    var f = Q.f, qs = '?q=' + encodeURIComponent(f.q) + '&kind=' + encodeURIComponent(f.kind) + '&date=' + encodeURIComponent(f.date);
    Promise.all([api('GET', 'api/p/imaging' + qs), api('GET', 'api/p/imaging/meta')]).then(function (res) {
      var list = res[0], meta = Q.meta = res[1], staff = meta.canWrite, name = meta.custom ? t('Reports (USG, Echo…)', 'रिपोर्ट (USG, इको…)') : t('USG & Echo reports', 'USG र इको रिपोर्ट');
      var kopts = meta.kinds.slice(); list.forEach(function (r) { if (!kopts.some(function (k) { return k.id === r.kind; })) kopts.push({ id: r.kind, name: r.kindName }); });
      D('<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + esc(name) + '</h2>' + (staff ? '<button class="btn sm" data-p3="new">' + icon('scan') + esc(t('New report', 'नयाँ रिपोर्ट')) + '</button>' : '') + '</div>' +
        (staff || imagingStaff(a) ? '' : '<p class="small muted">' + esc(t('Final reports only. You can print them for the patient.', 'अन्तिम रिपोर्ट मात्र ।')) + '</p>') +
        '<div class="filters" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)"><input type="search" data-p3c="q" placeholder="' + esc(t('Search name / hospital no.', 'नाम / अस्पताल नं.')) + '" value="' + esc(f.q) + '"><select data-p3c="kind" aria-label="' + esc(t('Kind of report', 'रिपोर्टको प्रकार')) + '">' + opt('', meta.custom ? t('All kinds', 'सबै') : t('USG and Echo', 'सबै'), f.kind) + kopts.map(function (k) { return opt(k.id, k.name, f.kind); }).join('') + '</select><input type="date" data-p3c="date" value="' + esc(f.date) + '"></div>' +
        (f.date ? '<p class="small"><button class="btn xs ghost" data-p3="nodate">' + esc(t('Show all dates', 'सबै मिति')) + '</button></p>' : '') +
        (list.length ? '<div class="list">' + list.map(function (r) {
          return '<div class="item"><div class="top"><h3>' + esc(r.name) + (r.hn ? ' <span class="small muted">' + esc(r.hn) + '</span>' : '') + ' <span class="small muted">' + esc(r.age || '') + (r.sex ? ' / ' + esc(r.sex) : '') + '</span></h3><span><span class="tag">' + esc(r.kindName || r.kind) + '</span> ' + chip(r.status) + '</span></div>' +
            '<div class="small muted">' + esc(r.title) + ' · ' + esc(fmt(r.date)) + ' · ' + esc(r.reportedBy || '') + (r.amended ? ' · ' + esc(t('amended', 'संशोधित')) : '') + (r.referredBy ? ' · ' + esc(t('ref.', 'रेफर')) + ' ' + esc(r.referredBy) : '') + '</div>' +
            '<div class="acts">' + (r.canEdit ? '<button class="btn xs" data-p3="open" data-id="' + esc(r.id) + '">' + esc(r.status === 'draft' ? t('Continue', 'जारी राख्नुहोस्') : t('Open', 'खोल्नुहोस्')) + '</button>' : '') + '<a class="btn xs ghost" href="api/p/imaging/' + esc(r.id) + '/pdf" target="_blank" rel="noopener">' + icon('file') + 'PDF / ' + esc(t('print', 'प्रिन्ट')) + '</a>' + (r.hpatientId ? '<a class="btn xs ghost" href="#/dashboard/record?hp=' + esc(r.hpatientId) + '">' + esc(t('Patient record', 'बिरामीको रेकर्ड')) + '</a>' : '') + '</div></div>';
        }).join('') + '</div>' : '<p class="empty">' + esc(t('No reports.', 'रिपोर्ट छैन ।')) + '</p>'));
      var qi = $('[data-p3c=q]'); if (Q.focusQ && qi) { Q.focusQ = false; qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }).catch(fail);
  };

  function newForm() {
    var docs = N.doctors(), me = P.me, p = Q.pick, meta = Q.meta || { kinds: [], formats: [] };
    // only the kinds this person writes (the server says which), each with its formats
    var groups = meta.kinds.filter(function (k) { return k.canStart; }).map(function (k) { return { k: k, list: meta.formats.filter(function (x) { return x.kind === k.id; }) }; }).filter(function (g) { return g.list.length; });
    D('<p><button class="btn xs ghost" data-p3="back">← ' + esc(t('All reports', 'सबै रिपोर्ट')) + '</button></p><h2 style="font-size:1.3rem">' + esc(meta.custom ? t('New report', 'नयाँ रिपोर्ट') : t('New USG / Echo report', 'नयाँ USG / इको रिपोर्ट')) + '</h2>' +
      '<form class="card form-grid" data-p3form="create"><h3 style="margin:0">1. ' + esc(t('Patient', 'बिरामी')) + '</h3>' +
      (p ? '<p class="alert info" style="margin:0"><b>' + esc(p.hn) + '</b> ' + esc(p.name) + ' · ' + esc(p.age + ' ' + (p.ageUnit || 'Y')) + ' / ' + esc(p.sex) + ' <button type="button" class="btn xs ghost" data-p3="unpick">' + esc(t('Change', 'बदल्नुहोस्')) + '</button></p>' :
        '<label class="f">' + esc(t('Search the hospital register (name, phone, NH-…)', 'अस्पताल दर्तामा खोज्नुहोस्')) + '<input type="search" data-p3c="psearch" autocomplete="off"></label><div id="p3res" class="picker"></div>' +
        '<p class="small muted" style="margin:0">' + esc(t('Not registered? Walk-in: type the details.', 'दर्ता छैन? विवरण लेख्नुहोस् ।')) + '</p>' +
        '<div class="two"><label class="f">' + esc(t('Name', 'नाम')) + '<input name="name" maxlength="80"></label><label class="f">' + esc(t('Age', 'उमेर')) + '<input name="age" maxlength="12" placeholder="e.g. 45 or 6 M"></label></div>' +
        '<div class="two"><label class="f">' + esc(t('Sex', 'लिङ्ग')) + '<select name="sex">' + opt('', '—') + opt('Male', 'Male') + opt('Female', 'Female') + opt('Other', 'Other') + '</select></label><label class="f">' + esc(t('Phone', 'फोन')) + '<input name="phone" maxlength="20"></label></div>') +
      '<h3 style="margin:8px 0 0">2. ' + esc(t('Template', 'टेम्प्लेट')) + '</h3><label class="f">' + esc(t('Report type', 'रिपोर्टको प्रकार')) + '<select name="template" required>' + opt('', '— ' + t('choose', 'छान्नुहोस्') + ' —') + groups.map(function (g) { return '<optgroup label="' + esc(g.k.name) + '">' + g.list.map(function (x) { return opt(x.id, x.title); }).join('') + '</optgroup>'; }).join('') + '</select></label>' +
      '<div class="two"><label class="f">' + esc(t('Referred by', 'रेफर गर्ने')) + '<input name="referredBy" maxlength="120"></label><label class="f">' + esc(t('Reporting doctor (signature)', 'रिपोर्ट गर्ने डाक्टर')) + '<select name="reportedByDoctorId">' + opt('', '—') + docs.map(function (d) { return opt(d.id, N.L(d.name), me.doctorId); }).join('') + '</select></label></div>' +
      '<button class="btn" type="submit">' + esc(t('Start the report', 'रिपोर्ट सुरु गर्नुहोस्')) + '</button><div class="msg" role="status"></div></form>');
  }
  var psT = null;
  function psearch(q) {
    clearTimeout(psT);
    psT = setTimeout(function () {
      api('GET', 'api/p/imaging/patients?q=' + encodeURIComponent(q)).then(function (list) {
        var el = $('#p3res'); if (!el) return; Q.plist = list;
        el.innerHTML = list.length ? list.map(function (p) { return '<button type="button" class="btn xs ghost" data-p3="pick" data-id="' + esc(p.id) + '">' + esc(p.hn) + ' · ' + esc(p.name) + ' · ' + esc(p.age + ' ' + (p.ageUnit || 'Y')) + ' / ' + esc(p.sex) + '</button>'; }).join('') : '<span class="small muted">' + esc(t('No match.', 'भेटिएन ।')) + '</span>';
      }).catch(function () {});
    }, 250);
  }

  function field(m, f, ro) {
    return '<label class="f">' + esc(m.l) + (m.u ? ' <span class="muted small">(' + esc(m.u) + ')</span>' : '') + '<input data-k="' + esc(m.k) + '" value="' + esc(f[m.k] || '') + '"' + (m.type === 'num' ? ' inputmode="decimal"' : '') + (ro || m.fx ? ' readonly' : '') + ' maxlength="40">' + (m.ref ? '<span class="hint">' + esc(t('Ref.', 'सन्दर्भ')) + ' ' + esc(m.ref) + '</span>' : '') + (m.fx ? '<span class="hint">= ' + esc(m.fx) + '</span>' : '') + '</label>';
  }
  function grid(list, f, ro) { return list && list.length ? '<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px">' + list.map(function (m) { return field(m, f, ro); }).join('') + '</div>' : ''; }
  function drawEditor() {
    var r = Q.ed, tpl = tplOf(r), f = r.fields || {}, fin = r.status === 'final', ro = (fin && !Q.amend) || !Q.canEdit;
    if (!tpl) return D('<div class="alert">Unknown template</div>');
    var docs = N.doctors();
    D('<p><button class="btn xs ghost" data-p3="back">← ' + esc(t('All reports', 'सबै रिपोर्ट')) + '</button></p>' +
      '<div class="top" style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0;font-size:1.25rem">' + esc(tpl.title) + '</h2><span><span class="tag">' + esc(Q.edKind || kindName(r.kind)) + '</span> ' + chip(r.status) + '</span></div>' +
      '<p class="small muted">' + esc(r.name) + (r.hn ? ' · ' + esc(r.hn) : '') + ' · ' + esc(r.age || '') + (r.sex ? ' / ' + esc(r.sex) : '') + ' · ' + esc(fmt(r.date)) + (r.finalAt ? ' · ' + esc(t('final', 'अन्तिम')) + ' ' + esc(when(r.finalAt)) : '') + '</p>' +
      ((r.amendments || []).length ? '<div class="alert warn small">' + r.amendments.map(function (x) { return esc(t('Amended', 'संशोधित')) + ' ' + esc(when(x.at)) + ' — ' + esc(x.by) + ': ' + esc(x.reason); }).join('<br>') + '</div>' : '') +
      '<form class="card form-grid" data-p3form="report"' + (ro ? ' data-ro="1"' : '') + '>' +
      '<div class="two"><label class="f">' + esc(t('Referred by', 'रेफर गर्ने')) + '<input name="referredBy" value="' + esc(r.referredBy || '') + '" maxlength="120"' + (ro ? ' readonly' : '') + '></label><label class="f">' + esc(t('Reporting doctor (signature)', 'रिपोर्ट गर्ने डाक्टर')) + '<select name="reportedByDoctorId"' + (ro ? ' disabled' : '') + '>' + opt('', '—') + docs.map(function (d) { return opt(d.id, N.L(d.name), r.reportedByDoctorId); }).join('') + '</select></label></div>' +
      (echoLike(tpl) ? '<h3 style="margin:6px 0 0">' + esc(t('M-mode / 2D measurements', 'M-mode / 2D मापन')) + '</h3>' + grid(tpl.measures, f, ro) +
        '<h3 style="margin:6px 0 0">Doppler</h3>' + grid(tpl.doppler, f, ro) + '<p class="small muted" style="margin:0">' + esc(t('FS, E/A and E/e′ are worked out from LVIDd/LVIDs, E, A and e′ when those are filled. The impression is never written automatically.', 'FS, E/A र E/e′ आफैं हिसाब हुन्छ । इम्प्रेसन आफैं लेखिँदैन ।')) + '</p>' +
        '<h3 style="margin:6px 0 0">' + esc(t('Valves', 'भल्भ')) + '</h3><div class="table-wrap"><table><thead><tr><th>' + esc(t('Valve', 'भल्भ')) + '</th><th>' + esc(t('Morphology', 'संरचना')) + '</th><th>' + esc(t('Stenosis', 'साँघुरो')) + '</th><th>' + esc(t('Regurgitation', 'चुहावट')) + '</th></tr></thead><tbody>' +
        (tpl.valves || []).map(function (v) { return '<tr><th>' + esc(v.l) + '</th><td><input data-k="' + v.k + '_morph" value="' + esc(f[v.k + '_morph'] || '') + '"' + (ro ? ' readonly' : '') + '></td>' + ['sten', 'regur'].map(function (k) { return '<td><select data-k="' + v.k + '_' + k + '"' + (ro ? ' disabled' : '') + '>' + TPL.GRADES.map(function (g) { return opt(g, g, f[v.k + '_' + k] || 'None'); }).join('') + '</select></td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>'
        : ((tpl.measures || []).length ? '<h3 style="margin:6px 0 0">' + esc(t('Measurements', 'मापन')) + '</h3>' + grid(tpl.measures, f, ro) : '')) +
      (tpl.selects || []).map(function (x) { return '<label class="f">' + esc(x.l) + '<select data-k="' + esc(x.k) + '"' + (ro ? ' disabled' : '') + '>' + x.o.map(function (o) { return opt(o, o || '—', f[x.k] || ''); }).join('') + '</select></label>'; }).join('') +
      '<h3 style="margin:6px 0 0">' + esc(t('Findings', 'निष्कर्ष')) + '</h3>' +
      (tpl.sections || []).map(function (x) { return '<label class="f">' + esc(x.l) + '<textarea data-k="s_' + esc(x.k) + '" rows="2"' + (ro ? ' readonly' : '') + '>' + esc(f['s_' + x.k] || '') + '</textarea></label>'; }).join('') +
      '<label class="f">' + esc(t('Other findings', 'अन्य')) + '<textarea name="findings" rows="2"' + (ro ? ' readonly' : '') + '>' + esc(r.findings || '') + '</textarea></label>' +
      '<label class="f"><b>' + esc(t('Impression', 'इम्प्रेसन')) + '</b><textarea name="impression" rows="3"' + (ro ? ' readonly' : '') + '>' + esc(r.impression || '') + '</textarea></label>' +
      '<label class="f">' + esc(t('Advice', 'सल्लाह')) + '<textarea name="advice" rows="2"' + (ro ? ' readonly' : '') + '>' + esc(r.advice || '') + '</textarea></label>' +
      (fin && Q.amend ? '<label class="f"><b>' + esc(t('Reason for the amendment (printed on the report)', 'संशोधनको कारण')) + '</b><input name="reason" maxlength="300" required></label>' : '') +
      '<div class="acts">' + (!Q.canEdit ? '' : fin ? (Q.amend ? '<button class="btn" type="submit" data-do="amend">' + esc(t('Save amendment', 'संशोधन सेभ')) + '</button><button class="btn ghost" type="button" data-p3="amend-off">' + esc(t('Cancel', 'रद्द')) + '</button>' : '<button class="btn ghost" type="button" data-p3="amend-on">' + esc(t('Amend', 'संशोधन')) + '</button>') :
        '<button class="btn ghost" type="submit" data-do="save">' + esc(t('Save draft', 'ड्राफ्ट सेभ')) + '</button><button class="btn green" type="submit" data-do="final">' + esc(t('Finalise', 'अन्तिम गर्नुहोस्')) + '</button><button class="btn ghost" type="button" data-p3="del">' + esc(t('Delete draft', 'ड्राफ्ट मेटाउनुहोस्')) + '</button>') +
      '<a class="btn ghost" href="api/p/imaging/' + esc(r.id) + '/pdf" target="_blank" rel="noopener">' + icon('file') + 'PDF</a><a class="btn ghost" href="api/p/imaging/' + esc(r.id) + '/pdf" target="_blank" rel="noopener" title="' + esc(t('Opens the PDF; print it from there', 'PDF खोलेर प्रिन्ट गर्नुहोस्')) + '">' + esc(t('Print', 'प्रिन्ट')) + '</a></div><div class="msg" role="status"></div></form>');
  }
  function readReport(form) {
    var f = {};
    $$('[data-k]', form).forEach(function (el) { f[el.getAttribute('data-k')] = el.value; });
    return { fields: f, findings: form.findings.value, impression: form.impression.value, advice: form.advice.value, referredBy: form.referredBy.value, reportedByDoctorId: form.reportedByDoctorId.value };
  }
  function open(id) { api('GET', 'api/p/imaging/' + encodeURIComponent(id)).then(function (j) { Q.ed = j.report; Q.canEdit = !!j.canEdit; Q.edKind = j.kindName || ''; Q.amend = false; drawEditor(); window.scrollTo(0, 0); }).catch(function (e) { toast(e.message); }); }

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-p3]'); if (!el) return;
    var a = el.getAttribute('data-p3'), id = el.getAttribute('data-id');
    if (a === 'new') { Q.pick = null; newForm(); }
    else if (a === 'back') { Q.ed = null; Q.amend = false; TABS.imaging(); }
    else if (a === 'del' && Q.ed) {
      if (!confirm(t('Delete this draft? It is not a final report; it will no longer show anywhere.', 'यो ड्राफ्ट मेटाउने?'))) return;
      api('DELETE', 'api/p/imaging/' + encodeURIComponent(Q.ed.id)).then(function () { Q.ed = null; toast(t('Draft deleted', 'ड्राफ्ट मेटियो')); TABS.imaging(); }).catch(function (er) { toast(er.message); });
    }
    else if (a === 'nodate') { Q.f.date = ''; TABS.imaging(); }
    else if (a === 'open') open(id);
    else if (a === 'pick') { Q.pick = (Q.plist || []).filter(function (p) { return p.id === id; })[0] || null; newForm(); }
    else if (a === 'unpick') { Q.pick = null; newForm(); }
    else if (a === 'amend-on') { Q.amend = true; drawEditor(); }
    else if (a === 'amend-off') { Q.amend = false; drawEditor(); }
    else if (a === 'h-reload') TABS.hospital();
  });
  var fT = null;
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p3c');
    if (c === 'psearch') psearch(e.target.value);
    else if (c === 'q') { Q.f.q = e.target.value; clearTimeout(fT); fT = setTimeout(function () { Q.focusQ = true; TABS.imaging(); }, 400); }
    // echo (and its copies): fill derived numbers as the inputs are typed; formula fields of the Director's formats too
    var form = e.target.closest && e.target.closest('[data-p3form=report]');
    if (form && Q.ed && e.target.getAttribute('data-k')) {
      var f = {}; $$('[data-k]', form).forEach(function (x) { f[x.getAttribute('data-k')] = x.value; });
      var out = TPL.derived(tplOf(Q.ed), f, LIS); Object.keys(out).forEach(function (k) { var x = $('[data-k="' + k + '"]', form); if (x && x !== e.target) x.value = out[k]; });
    }
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p3c');
    if (c === 'kind') { Q.f.kind = e.target.value; TABS.imaging(); }
    else if (c === 'date') { Q.f.date = e.target.value; TABS.imaging(); }
    else if (c === 'hdate') { Q.hdate = e.target.value; TABS.hospital(); }
  });
  var lastSubmitter = null;
  document.addEventListener('click', function (e) { var b = e.target.closest('button[type=submit][data-do]'); lastSubmitter = b ? b.getAttribute('data-do') : lastSubmitter; }, true);
  document.addEventListener('submit', function (e) {
    var form = e.target, k = form.getAttribute('data-p3form'); if (!k) return;
    e.preventDefault();
    var msg = $('.msg', form), bad = function (er) { msg.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; };
    if (k === 'create') {
      var b = { template: form.template.value, referredBy: form.referredBy.value, reportedByDoctorId: form.reportedByDoctorId.value };
      if (Q.pick) b.hpatientId = Q.pick.id; else { b.name = form.name.value; b.age = form.age.value; b.sex = form.sex.value; b.phone = form.phone.value; }
      api('POST', 'api/p/imaging', b).then(function (j) { Q.ed = j.report; Q.canEdit = true; Q.edKind = j.report.kindName || ''; Q.amend = false; drawEditor(); window.scrollTo(0, 0); }).catch(bad);
      return;
    }
    var r = Q.ed, body = readReport(form), act = (e.submitter && e.submitter.getAttribute('data-do')) || lastSubmitter || 'save';
    if (act === 'final') {
      var tpl = tplOf(r);
      var same = tpl && body.impression.trim() === String(tpl.impression || '').trim();
      if (!confirm((same ? t('The impression is still the template’s starting text. ', 'इम्प्रेसन टेम्प्लेटकै छ । ') : '') + t('Finalise this report? After this it can only be changed as an amendment with a reason, and the patient can see it.', 'अन्तिम गर्ने? त्यसपछि कारणसहित संशोधन मात्र गर्न सकिन्छ ।'))) return;
    }
    var path = 'api/p/imaging/' + encodeURIComponent(r.id) + (act === 'final' ? '/final' : act === 'amend' ? '/amend' : '');
    if (act === 'amend') body.reason = form.reason.value;
    api(act === 'save' ? 'PUT' : 'POST', path, body).then(function (j) {
      Q.ed = j.report; Q.amend = false; drawEditor();
      toast(act === 'final' ? t('Report finalised', 'रिपोर्ट अन्तिम भयो') + (j.linkedToAccount ? ' · ' + t('sent to the patient’s account', 'बिरामीको खातामा पठाइयो') : '') : act === 'amend' ? t('Amendment saved', 'संशोधन सेभ भयो') : t('Draft saved', 'ड्राफ्ट सेभ भयो'));
    }).catch(bad);
  });

  // ----------------------------------------------------- Hospital today
  var PAY = { cash: 'Cash', fonepay: 'Fonepay', esewa: 'eSewa', card: 'Card', bank: 'Bank', free: 'Free', credit: 'Credit' };
  var TYPE = { 'new': t('New', 'नयाँ'), followup: t('Follow-up', 'फलोअप'), emergency: t('Emergency', 'आकस्मिक'), service: t('Service', 'सेवा') };
  function rs(n) { return 'Rs ' + Number(n || 0).toLocaleString('en-IN'); }
  TABS.hospital = function () {
    var date = Q.hdate || N.today();
    api('GET', 'api/c/summary?date=' + encodeURIComponent(date)).then(function (s) {
      var k = [[s.visits, t('Visits', 'भेट')], [s.registered, t('New registrations', 'नयाँ दर्ता')], [s.waiting, t('Waiting', 'पर्खिरहेका')], [rs(s.total), s.billing ? t('Collected, less refunds', 'संकलन (फिर्ता घटाएर)') : t('Collected', 'संकलन')], [s.labOpen == null ? '—' : s.labOpen, t('Open lab orders', 'खुला ल्याब अर्डर')], [s.imaging ? s.imaging.total : 0, s.imaging && s.imaging.custom ? t('Reports (USG, Echo…)', 'रिपोर्ट (USG, इको…)') : t('USG / Echo reports', 'USG / इको रिपोर्ट')]];
      D('<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + esc(t('Hospital today', 'आज अस्पतालमा')) + ' · ' + esc(fmt(s.date)) + '</h2><span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input type="date" data-p3c="hdate" value="' + esc(s.date) + '" style="max-width:220px"><a class="btn sm ghost" href="api/c/register.csv?date=' + esc(s.date) + '">' + icon('file') + esc(t('Visit register (CSV)', 'भेट दर्ता (CSV)')) + '</a><a class="btn sm" href="counter.html">' + esc(t('Counter desk', 'काउन्टर डेस्क')) + '</a></span></div>' +
        '<div class="kpis">' + k.map(function (x) { return '<div class="kpi"><b>' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>' +
        '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">' +
        '<div class="card"><h3>' + esc(t('Money by payment mode', 'भुक्तानी माध्यम अनुसार')) + '</h3>' + (s.billing ? '<p class="small muted">' + esc(t('From bills (counter and pharmacy), less refunds; visits saved before billing started count their fee.', 'बिलबाट (फिर्ता घटाएर) ।')) + (s.billing.duesCreated ? ' ' + esc(t('Left as due', 'बाँकी राखिएको')) + ': ' + esc(rs(s.billing.duesCreated)) : '') + (P.me.seesAll || P.me.staffRole === 'management' ? ' <a href="#/dashboard/billing">' + esc(t('Billing summary', 'बिलिङ सारांश')) + '</a>' : '') + '</p>' : '') + '<div class="table-wrap"><table><tbody>' + (Object.keys(s.money).map(function (m) { return '<tr><th>' + esc(PAY[m] || m) + '</th><td>' + s.money[m].count + '</td><td><b>' + esc(rs(s.money[m].amount)) + '</b></td></tr>'; }).join('') || '<tr><td>—</td></tr>') + '</tbody></table></div></div>' +
        '<div class="card"><h3>' + esc(t('New vs follow-up', 'नयाँ / फलोअप')) + '</h3><div class="table-wrap"><table><tbody>' + (Object.keys(s.byType).map(function (m) { return '<tr><th>' + esc(TYPE[m] || m) + '</th><td><b>' + s.byType[m] + '</b></td></tr>'; }).join('') || '<tr><td>—</td></tr>') + '</tbody></table></div>' +
        '<h3 style="margin-top:12px">' + esc(t('By service', 'सेवा अनुसार')) + '</h3><div class="table-wrap"><table><tbody>' + (Object.keys(s.byService).map(function (m) { return '<tr><th>' + esc(m) + '</th><td><b>' + s.byService[m] + '</b></td></tr>'; }).join('') || '<tr><td>—</td></tr>') + '</tbody></table></div></div></div>' +
        '<div class="card" style="margin-top:14px"><h3>' + esc(t('By doctor', 'डाक्टर अनुसार')) + '</h3>' + (s.byDoctor.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Doctor', 'डाक्टर')) + '</th><th>' + esc(t('Visits', 'भेट')) + '</th><th>' + esc(t('New', 'नयाँ')) + '</th><th>' + esc(t('Follow-up', 'फलोअप')) + '</th><th>' + esc(t('Waiting', 'पर्खिरहेका')) + '</th></tr></thead><tbody>' + s.byDoctor.map(function (d) { return '<tr><td>' + esc(d.name) + '</td><td><b>' + d.count + '</b></td><td>' + d['new'] + '</td><td>' + d.followup + '</td><td>' + d.waiting + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No OPD visits on this day.', 'यो दिन ओपीडी भेट छैन ।')) + '</p>') + '</div>' +
        (s.imaging ? '<p class="small muted">' + esc(s.imaging.custom ? t('Reports dated this day', 'यो दिनका रिपोर्ट') : t('USG / Echo reports dated this day', 'यो दिनका USG / इको रिपोर्ट')) + ': ' + (s.imaging.kinds ? (s.imaging.kinds.length ? s.imaging.kinds.map(function (k) { return esc(k.name) + ' ' + k.count; }).join(', ') : '0') : 'USG ' + s.imaging.usg + ', Echo ' + s.imaging.echo) + ' (' + s.imaging.final + ' ' + esc(t('final', 'अन्तिम')) + ')</p>' : ''));
    }).catch(fail);
  };
}());
