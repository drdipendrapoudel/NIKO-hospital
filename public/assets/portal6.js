/* NIKO Hospital — Phase 7 dashboard tabs (1): "Features on / off" (Director / owner) and "Doctor share". Builds on
   portal.js through window.NIKO_SITE.portal. No inline scripts or handlers: every action is a data-p6 attribute handled
   at the bottom. Deep links: #/dashboard/features, #/dashboard/share?v=statement&doc=ID&from=…&to=…, ?v=rules, ?v=payouts. */
(function () {
  'use strict';
  var N = window.NIKO_SITE, X = N && N.portal, RC = window.NikoReceipt;
  if (!X) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  var P = X.P, api = X.api, TABS = X.TABS, D = X.D, t = X.t, opt = X.opt, toast = X.toast, fail = X.fail, when = X.when;
  var FT = { q: '', data: null };
  var SH = { v: 'statement', doc: '', from: '', to: '', basis: '', data: null, rules: null, edit: null };

  function q() { var h = location.hash.split('?')[1] || '', o = {}; h.split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); o[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); return o; }
  function head(title, right) { return '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + title + '</h2>' + (right ? '<span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + right + '</span>' : '') + '</div>'; }
  function nav(cur, list, base) { return '<div class="p4nav" role="tablist">' + list.map(function (x) { return '<a class="btn sm' + (x[0] === cur ? '' : ' ghost') + '" href="' + esc(base + x[0]) + '"' + (x[0] === cur ? ' aria-current="page"' : '') + '>' + esc(x[1]) + '</a>'; }).join('') + '</div>'; }
  function rs(n) { return RC ? RC.rs(n) : 'Rs ' + Number(n || 0).toLocaleString('en-IN'); }
  function active(a, r) { return a.type === 'staff' && a.status === 'active' && a.staffRole === r; }
  function shareMgr(a) { return a.seesAll || active(a, 'management'); }
  function bsOf(ad) { return ad ? window.NikoBS.date(ad, 'en') : ''; }

  // ------------------------------------------------------------ tabs
  var before = N.portalTabs;
  N.portalTabs = function (a, tabs) {
    tabs = (before ? before(a, tabs) : tabs) || tabs;
    var at = tabs.length - 1, add = [];
    if (shareMgr(a) || (active(a, 'doctor') && a.doctorId)) add.push(['share', 'gauge', shareMgr(a) ? t('Doctor share', 'डाक्टर सेयर') : t('My share statement', 'मेरो सेयर विवरण')]);
    if (a.seesAll) add.push(['features', 'shield', t('Features on / off', 'सुविधा खोल्ने / बन्द')]);
    tabs.splice.apply(tabs, [at, 0].concat(add));
    return tabs;
  };

  // ======================================================== FEATURES
  TABS.features = function () {
    api('GET', 'api/features/admin').then(function (j) { FT.data = j; drawFeatures(); }).catch(fail);
  };
  function drawFeatures() {
    var j = FT.data, qq = FT.q.toLowerCase().trim(), byId = {};
    j.list.forEach(function (f) { byId[f.id] = f; });
    var groups = {};
    j.list.forEach(function (f) {
      if (qq && (f.name + ' ' + f.desc + ' ' + f.groupName + ' ' + f.id).toLowerCase().indexOf(qq) < 0) return;
      (groups[f.group] || (groups[f.group] = [])).push(f);
    });
    var offN = j.list.filter(function (f) { return !f.own && !f.locked; }).length;
    var html = head(esc(t('Features on / off', 'सुविधा खोल्ने / बन्द')), '<button type="button" class="btn sm ghost" data-p6="ft-reset"' + (offN ? '' : ' disabled') + '>' + esc(t('Reset to defaults (all on)', 'सबै खोल्नुहोस्')) + '</button>') +
      '<p class="small muted">' + esc(t('Switching a feature off hides it and the server refuses it. Nothing is deleted: switch it on again and everything is back. A sub-feature works only while its main feature is on.', 'बन्द गर्दा केही मेटिँदैन; फेरि खोल्दा सबै फर्किन्छ ।')) + '</p>' +
      '<input type="search" data-p6c="ft-q" value="' + esc(FT.q) + '" placeholder="' + esc(t('Search features', 'खोज्नुहोस्')) + '" aria-label="Search features" style="width:100%;max-width:420px;margin-bottom:12px">' +
      (offN ? '<p class="alert warn" style="margin-bottom:12px">' + offN + ' ' + esc(t('feature(s) switched off', 'सुविधा बन्द छन्')) + '</p>' : '');
    Object.keys(j.groups).forEach(function (g) {
      var list = groups[g]; if (!list || !list.length) return;
      html += '<div class="card p6group"><h3>' + esc(j.groups[g]) + '</h3>' + list.map(function (f) {
        var parent = f.parent && byId[f.parent], blocked = parent && !parent.on;
        return '<div class="p6feat' + (f.on ? '' : ' off') + '"><div class="p6ft"><b>' + esc(f.name) + '</b>' + (f.parent ? ' <span class="small muted">· ' + esc(t('part of', 'भाग')) + ' ' + esc(parent ? parent.name : f.parent) + '</span>' : '') +
          '<div class="small muted">' + esc(f.desc) + '</div>' +
          (f.locked ? '<div class="small">' + esc(t('Always on — cannot be switched off.', 'सधैं खुला ।')) + '</div>' : '<div class="small p6why">' + esc(f.own ? t('If switched off: ', 'बन्द गरे: ') : t('Off: ', 'बन्द: ')) + esc(f.whenOff) + (blocked ? ' <b>' + esc(t('Off because its main feature is off.', 'मुख्य सुविधा बन्द भएकाले बन्द ।')) + '</b>' : '') + '</div>') + '</div>' +
          '<label class="p6switch"><input type="checkbox" data-p6c="ft-toggle" data-id="' + esc(f.id) + '"' + (f.own ? ' checked' : '') + (f.locked ? ' disabled' : '') + ' aria-label="' + esc(f.name) + '"><span></span><em>' + esc(f.locked ? t('On', 'खुला') : f.own ? t('On', 'खुला') : t('Off', 'बन्द')) + '</em></label></div>';
      }).join('') + '</div>';
    });
    html += '<div class="card"><h3>' + esc(t('Who changed what, when', 'कसले के कहिले बदल्यो')) + '</h3>' + (j.history.length ? '<div class="table-wrap"><table><tbody>' + j.history.slice(0, 60).map(function (h) {
      var f = byId[h.id]; return '<tr><td class="small">' + esc(when(h.at)) + '</td><td class="small">' + esc(h.by) + '</td><td>' + esc(f ? f.name : h.id) + '</td><td>' + (h.on ? '<span class="status done">on</span>' : '<span class="status cancelled">off</span>') + (h.reset ? ' <span class="small muted">reset</span>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="small muted">' + esc(t('No changes yet.', 'अहिलेसम्म परिवर्तन छैन ।')) + '</p>') + '</div>';
    D(html);
    if (FT.focus) { FT.focus = false; var s = $('[data-p6c=ft-q]'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }
  }
  function featuresChanged(j) {
    FT.data.list = j.list; FT.data.history = j.history;
    var m = {}; j.list.forEach(function (f) { m[f.id] = f.on; });
    if (P.me) P.me.features = m;
    if (window.NikoFeatures) window.NikoFeatures.set(m);
    if (X.fetchMe) X.fetchMe();
    drawFeatures();
  }

  // ========================================================= DOCTOR SHARE (filled in below)
  TABS.share = function () { if (TABS.share2) TABS.share2(); else D('<p class="muted">…</p>'); };

  // ============================================================ events
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-p6]'); if (!el) return;
    var a = el.getAttribute('data-p6');
    if (a === 'ft-reset') {
      if (!confirm(t('Switch every feature on again?', 'सबै सुविधा खोल्ने?'))) return;
      api('POST', 'api/features/admin-reset', {}).then(function (j) { toast(t('All features are on', 'सबै खुला')); featuresChanged(j); }).catch(function (er) { toast(er.message); });
    } else if (X.p6click) X.p6click(a, el, e);
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p6c'); if (!c) return;
    if (c === 'ft-toggle') {
      var id = e.target.getAttribute('data-id'), want = e.target.checked, f = FT.data.list.filter(function (x) { return x.id === id; })[0];
      if (!want && f && !confirm(t('Switch off “', 'बन्द गर्ने “') + f.name + '”?\n' + f.whenOff)) { e.target.checked = true; return; }
      e.target.disabled = true;
      api('POST', 'api/features/admin/' + encodeURIComponent(id), { on: want }).then(function (j) { toast((f ? f.name : id) + ': ' + (want ? t('on', 'खुला') : t('off', 'बन्द'))); featuresChanged(j); }).catch(function (er) { e.target.disabled = false; e.target.checked = !want; toast(er.message); });
    } else if (X.p6change) X.p6change(c, e.target, e);
  });
  var ftT = null;
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p6c'); if (!c) return;
    if (c === 'ft-q') { FT.q = e.target.value; clearTimeout(ftT); ftT = setTimeout(function () { FT.focus = true; drawFeatures(); }, 250); }
    else if (X.p6input) X.p6input(c, e.target, e);
  });
  X.p6 = { q: q, head: head, nav: nav, rs: rs, active: active, shareMgr: shareMgr, bsOf: bsOf, SH: SH };
}());
