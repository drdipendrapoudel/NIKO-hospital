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
  function nav(cur, list, base) { if (P.host) return ''; return '<div class="p4nav" role="tablist">' + list.map(function (x) { return '<a class="btn sm' + (x[0] === cur ? '' : ' ghost') + '" href="' + esc(base + x[0]) + '"' + (x[0] === cur ? ' aria-current="page"' : '') + '>' + esc(x[1]) + '</a>'; }).join('') + '</div>'; }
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
  // An area's Settings → "Switches for this area" (dash.js): the same switches, only that area's (P.host.only)
  X.featuresFor = function () { TABS.features(); };
  TABS.features = function () {
    FT.only = P.host && P.host.id === 'switches' ? P.host.only || [] : null;
    api('GET', 'api/features/admin').then(function (j) { FT.data = j; drawFeatures(); }).catch(fail);
  };
  function drawFeatures() {
    var j = FT.data, qq = FT.only ? '' : FT.q.toLowerCase().trim(), byId = {}, only = FT.only;
    j.list.forEach(function (f) { byId[f.id] = f; });
    var groups = {};
    j.list.forEach(function (f) {
      if (only && only.indexOf(f.id) < 0) return;
      if (qq && (f.name + ' ' + f.desc + ' ' + f.groupName + ' ' + f.id).toLowerCase().indexOf(qq) < 0) return;
      (groups[f.group] || (groups[f.group] = [])).push(f);
    });
    var offN = j.list.filter(function (f) { return !f.own && !f.locked; }).length;
    if (only) offN = j.list.filter(function (f) { return only.indexOf(f.id) >= 0 && !f.own && !f.locked; }).length;
    var html = only ? '<p class="small muted">' + esc(t('Switching a feature off hides it and the server refuses it. Nothing is deleted: switch it on again and everything is back.', 'बन्द गर्दा केही मेटिँदैन; फेरि खोल्दा सबै फर्किन्छ ।')) + ' <a href="#/dashboard/features">' + esc(t('All features and who changed what', 'सबै सुविधा र परिवर्तन')) + ' →</a></p>' + (offN ? '<p class="alert warn" style="margin-bottom:12px">' + offN + ' ' + esc(t('feature(s) switched off', 'सुविधा बन्द छन्')) + '</p>' : '') : head(esc(t('Features on / off', 'सुविधा खोल्ने / बन्द')), '<button type="button" class="btn sm ghost" data-p6="ft-reset"' + (offN ? '' : ' disabled') + '>' + esc(t('Reset to defaults (all on)', 'सबै खोल्नुहोस्')) + '</button>') +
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
    if (!only) html += '<div class="card"><h3>' + esc(t('Who changed what, when', 'कसले के कहिले बदल्यो')) + '</h3>' + (j.history.length ? '<div class="table-wrap"><table><tbody>' + j.history.slice(0, 60).map(function (h) {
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

  // ========================================================= DOCTOR SHARE
  // BS month list (this month and the 23 before it), value "YYYY-M"
  function months() {
    var b = window.NikoBS.toBS(N.today ? N.today() : new Date().toISOString().slice(0, 10)), out = [], y = b.y, m = b.m;
    for (var i = 0; i < 24; i++) { out.push([y + '-' + m, window.NikoBS.monthName(m, 'en') + ' ' + y]); m -= 1; if (!m) { m = 12; y -= 1; } }
    return out;
  }
  function perQ() { return SH.from && SH.to ? 'from=' + SH.from + '&to=' + SH.to : 'month=' + encodeURIComponent(SH.month || months()[0][0]); }
  X.SETTINGS.sharerules = function () { TABS.share(); }; // Money → Settings → Doctor share rules (dash.js)
  TABS.share = function () {
    var o = q(); SH.v = P.host && P.host.id === 'sharerules' ? 'rules' : o.v || 'statement';
    if (o.doc) SH.doc = o.doc;
    (SH.meta ? Promise.resolve(SH.meta) : api('GET', 'api/share/meta')).then(function (m) {
      SH.meta = m; if (!SH.doc) SH.doc = m.me || (m.doctors[0] && m.doctors[0].id) || '';
      var tabs = m.manager ? [['statement', t('Statement', 'विवरण')], ['summary', t('All doctors', 'सबै डाक्टर')], ['rules', t('Rules', 'नियम')], ['payouts', t('Payouts', 'भुक्तानी')]] : [['statement', t('My statement', 'मेरो विवरण')], ['payouts', t('Payouts', 'भुक्तानी')]];
      var sub = nav(SH.v, tabs, '#/dashboard/share?v=');
      var title = esc(m.manager ? t('Doctor share', 'डाक्टर सेयर') : t('My share statement', 'मेरो सेयर विवरण'));
      if (SH.v === 'rules' && m.manager) return rulesView(title, sub);
      if (SH.v === 'summary' && m.manager) return api('GET', 'api/share/summary?' + perQ()).then(function (j) {
        D(head(title) + sub + periodPicker(false) + '<div class="table-wrap"><table class="p6tbl"><thead><tr><th>' + esc(t('Doctor', 'डाक्टर')) + '</th><th class="n">' + esc(t('Lines', 'लाइन')) + '</th><th class="n">' + esc(t('Base', 'आधार')) + '</th><th class="n">' + esc(t('Share', 'सेयर')) + '</th><th class="n">' + esc(t('Paid', 'भुक्तानी')) + '</th><th></th></tr></thead><tbody>' +
          (j.doctors.length ? j.doctors.map(function (d) { return '<tr><td>' + esc(d.name) + '</td><td class="n">' + d.lines + '</td><td class="n">' + esc(rs(d.base)) + '</td><td class="n"><b>' + esc(rs(d.share)) + '</b></td><td class="n">' + (d.paid ? esc(rs(d.paid)) : '—') + '</td><td><a class="btn xs ghost" href="#/dashboard/share?v=statement&doc=' + encodeURIComponent(d.doctorId) + '">' + esc(t('Open', 'खोल्नुहोस्')) + '</a></td></tr>'; }).join('') : '<tr><td colspan="6" class="muted">' + esc(t('No doctor items in this period.', 'यस अवधिमा केही छैन ।')) + '</td></tr>') + '</tbody></table></div>');
      });
      if (SH.v === 'payouts') return api('GET', 'api/share/payouts').then(function (list) {
        D(head(title) + sub + (list.length ? '<div class="table-wrap"><table class="p6tbl"><thead><tr><th>' + esc(t('Doctor', 'डाक्टर')) + '</th><th>' + esc(t('Period (BS)', 'अवधि')) + '</th><th class="n">' + esc(t('Amount', 'रकम')) + '</th><th>' + esc(t('Paid on', 'भुक्तानी मिति')) + '</th><th>' + esc(t('Mode', 'माध्यम')) + '</th><th>' + esc(t('Note', 'टिप्पणी')) + '</th><th>' + esc(t('By', 'द्वारा')) + '</th></tr></thead><tbody>' +
          list.map(function (p) { return '<tr><td>' + esc(p.doctorName) + '</td><td class="small">' + esc(bsOf(p.from)) + ' – ' + esc(bsOf(p.to)) + '</td><td class="n">' + esc(rs(p.amount)) + '</td><td class="small">' + esc(bsOf(p.date)) + '</td><td>' + esc(p.mode) + '</td><td class="small">' + esc(p.note || '') + '</td><td class="small">' + esc(p.by) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted">' + esc(t('No payouts yet.', 'भुक्तानी छैन ।')) + '</p>'));
      });
      return api('GET', 'api/share/statement?doctor=' + encodeURIComponent(SH.doc) + '&' + perQ()).then(function (st) { SH.data = st; drawStatement(title, sub); });
    }).catch(fail);
  };
  function periodPicker(withDoc) {
    var m = SH.meta;
    return '<div class="p6row">' + (withDoc && m.manager ? '<label class="f">' + esc(t('Doctor', 'डाक्टर')) + '<select data-p6c="sh-doc">' + m.doctors.map(function (d) { return opt(d.id, d.name, SH.doc); }).join('') + '</select></label>' : '') +
      '<label class="f">' + esc(t('Nepali month', 'नेपाली महिना')) + '<select data-p6c="sh-month">' + opt('', t('— dates below —', '— तलका मिति —'), SH.from ? '' : SH.month || months()[0][0]) + months().map(function (x) { return opt(x[0], x[1], SH.from ? '' : SH.month || months()[0][0]); }).join('') + '</select></label>' +
      '<label class="f">' + esc(t('or from', 'वा देखि')) + '<input type="date" data-p6c="sh-from" value="' + esc(SH.from) + '"></label><label class="f">' + esc(t('to', 'सम्म')) + '<input type="date" data-p6c="sh-to" value="' + esc(SH.to) + '"></label></div>';
  }
  function drawStatement(title, sub) {
    var s = SH.data, m = SH.meta, qs = 'doctor=' + encodeURIComponent(SH.doc) + '&' + perQ();
    var paid = s.paid.length ? s.paid : null, canPay = m.manager && !s.locked && s.to < m.today;
    D(head(title, '<a class="btn sm ghost" href="api/share/statement.csv?' + qs + '" download>CSV</a><a class="btn sm ghost" href="api/share/statement.pdf?' + qs + '" target="_blank" rel="noopener">PDF</a>') + sub + periodPicker(true) +
      '<div class="kpis"><div class="kpi"><b>' + esc(rs(s.share)) + '</b><span>' + esc(t('Share in this period', 'यस अवधिको सेयर')) + '</span></div><div class="kpi"><b>' + esc(rs(s.base)) + '</b><span>' + esc(t('Base (billed, after discount and refunds)', 'आधार रकम')) + '</span></div><div class="kpi"><b>' + s.lines.length + '</b><span>' + esc(t('Lines', 'लाइन')) + '</span></div></div>' +
      (paid ? '<p class="alert info">' + esc(t('Paid', 'भुक्तानी भयो')) + ': ' + paid.map(function (p) { return esc(rs(p.amount)) + ' · ' + esc(bsOf(p.date)) + ' · ' + esc(p.mode) + (p.note ? ' · ' + esc(p.note) : ''); }).join('; ') + '. ' + esc(t('This period is locked; later refunds show as adjustments in the next period.', 'यो अवधि बन्द छ ।')) + '</p>' : s.locked ? '<p class="alert warn">' + esc(t('Part of this period is already paid (a different date range).', 'यस अवधिको केही भाग भुक्तानी भइसकेको छ ।')) + '</p>' : '') +
      (s.labSkipped ? '<p class="small muted">' + s.labSkipped + ' ' + esc(t('lab line(s) are paid through the lab portal’s doctor commission, so they show share 0 here (never paid twice).', 'ल्याब कमिसनबाट भुक्तानी हुने लाइन यहाँ ० देखाइन्छ ।')) + '</p>' : '') +
      '<div class="table-wrap"><table class="p6tbl"><thead><tr><th>' + esc(t('Date (BS)', 'मिति')) + '</th><th>' + esc(t('Bill', 'बिल')) + '</th><th>' + esc(t('Patient · item', 'बिरामी · सेवा')) + '</th><th>' + esc(t('Category', 'प्रकार')) + '</th><th>' + esc(t('Entry', 'प्रविष्टि')) + '</th><th class="n">' + esc(t('Base', 'आधार')) + '</th><th>' + esc(t('Rate', 'दर')) + '</th><th class="n">' + esc(t('Share', 'सेयर')) + '</th></tr></thead><tbody>' +
      (s.lines.length ? s.lines.map(function (l) { return '<tr' + (l.adjustment ? ' class="adj"' : '') + '><td class="small">' + esc(bsOf(l.date)) + '</td><td class="small">' + esc(l.billNo) + '</td><td>' + esc(l.patient) + ' · ' + esc(l.item) + '<div class="small muted">' + esc(l.why) + '</div></td><td class="small">' + esc(l.cat) + '</td><td class="small">' + esc(l.what) + (l.movedFrom ? ' · ' + esc(t('after payment', 'भुक्तानीपछि')) : '') + '</td><td class="n">' + esc(rs(l.base)) + '</td><td class="small">' + esc(l.rate) + (l.basis === 'collected' ? ' · ' + esc(t('on collected', 'उठेकोमा')) : '') + '</td><td class="n">' + esc(rs(l.share)) + '</td></tr>'; }).join('') +
        '<tr class="tot"><td colspan="5">' + esc(t('Total', 'जम्मा')) + '</td><td class="n">' + esc(rs(s.base)) + '</td><td></td><td class="n">' + esc(rs(s.share)) + '</td></tr>' : '<tr><td colspan="8" class="muted">' + esc(t('No items for this doctor in this period.', 'यस अवधिमा केही छैन ।')) + '</td></tr>') + '</tbody></table></div>' +
      (canPay ? '<form class="card form-grid" data-p6form="pay" style="margin-top:14px"><b>' + esc(t('Mark this period paid', 'भुक्तानी भएको चिनो लगाउनुहोस्')) + ' — ' + esc(rs(s.share)) + '</b><div class="p6row"><label class="f">' + esc(t('Paid on', 'भुक्तानी मिति')) + '<input type="date" name="date" value="' + esc(m.today) + '" required></label><label class="f">' + esc(t('How', 'माध्यम')) + '<select name="mode">' + m.modes.map(function (x) { return opt(x, x); }).join('') + '</select></label><label class="f" style="flex:1;min-width:200px">' + esc(t('Note', 'टिप्पणी')) + '<input name="note" maxlength="200"></label><button class="btn" type="submit">' + esc(t('Mark paid', 'भुक्तानी भयो')) + '</button></div><div class="msg" role="status"></div></form>' : ''));
  }
  function ruleInputs(prefix, r) {
    r = r || {};
    return '<select name="' + prefix + '_type" aria-label="Type">' + opt('', '—', r.type || '') + opt('pct', '%', r.type) + opt('fixed', 'Rs per item', r.type) + '</select><input name="' + prefix + '_value" inputmode="decimal" maxlength="9" value="' + esc(r.value != null ? r.value : '') + '" aria-label="Value" style="max-width:90px"><select name="' + prefix + '_basis" aria-label="Basis">' + opt('billed', t('on billed', 'बिलमा'), r.basis) + opt('collected', t('on collected', 'उठेकोमा'), r.basis) + '</select>';
  }
  function rulesView(title, sub) {
    api('GET', 'api/share/rules').then(function (j) {
      SH.rules = j; var ed = SH.edit || (SH.edit = { doctorId: '', items: [] });
      var base = j.sets.filter(function (x) { return x.doctorId === ed.doctorId; })[0];
      D(head(title) + sub + '<p class="small muted">' + esc(t('Rules start on a date and are never changed afterwards: a change is a new set from a new date, so earlier statements keep their rules. A doctor’s own rules replace the default ones for the same category or item.', 'नियम मितिदेखि लागू हुन्छ; पुरानो अवधि बदलिँदैन ।')) + '</p>' +
        '<form class="card form-grid" data-p6form="rules"><b>' + esc(t('New rule set', 'नयाँ नियम')) + '</b><div class="p6row"><label class="f">' + esc(t('For', 'कसका लागि')) + '<select name="doctorId" data-p6c="sr-doc">' + opt('', t('Default (all doctors)', 'सबै डाक्टर (पूर्वनिर्धारित)'), ed.doctorId) + SH.meta.doctors.map(function (d) { return opt(d.id, d.name, ed.doctorId); }).join('') + '</select></label><label class="f">' + esc(t('Starts on', 'लागू मिति')) + '<input type="date" name="from" value="' + esc(SH.meta.today) + '" required></label></div>' +
        '<div class="table-wrap"><table class="p6tbl"><thead><tr><th>' + esc(t('Category', 'प्रकार')) + '</th><th>' + esc(t('Share', 'सेयर')) + '</th></tr></thead><tbody>' + j.cats.map(function (c, i) { return '<tr><td>' + esc(c) + '</td><td><span class="p6row" style="margin:0">' + ruleInputs('c' + i, base && base.cats[c]) + '</span></td></tr>'; }).join('') + '</tbody></table></div>' +
        '<b>' + esc(t('Item overrides (optional)', 'सेवा अनुसार (ऐच्छिक)')) + '</b><div id="p6items">' + ed.items.map(function (it, i) { var pr = j.prices.filter(function (p) { return p.id === it.id; })[0]; return '<div class="p6row"><span style="min-width:200px">' + esc(pr ? pr.name : it.id) + '</span>' + ruleInputs('i' + i, it.rule) + '<button type="button" class="btn xs ghost" data-p6="sr-irm" data-i="' + i + '">✕</button></div>'; }).join('') + '</div>' +
        '<div class="p6row"><select data-p6c="sr-iadd" aria-label="Add an item">' + opt('', t('+ add a price-list item…', '+ सेवा थप्नुहोस्…')) + j.prices.map(function (p) { return opt(p.id, p.name + ' (' + p.category + ')'); }).join('') + '</select></div>' +
        '<label class="f">' + esc(t('Note', 'टिप्पणी')) + '<input name="note" maxlength="200"></label><button class="btn" type="submit">' + esc(t('Save rule set', 'नियम सेभ गर्नुहोस्')) + '</button><div class="msg" role="status"></div></form>' +
        '<div class="card"><h3>' + esc(t('Rule sets', 'नियमहरू')) + '</h3>' + (j.sets.length ? j.sets.map(function (x) {
          return '<div class="p4batch" style="display:block;padding:8px 0;border-top:1px solid var(--line)"><b>' + esc(x.doctorName) + '</b> · ' + esc(t('from', 'देखि')) + ' ' + esc(bsOf(x.from)) + ' <span class="small muted">' + esc(x.by) + ' · ' + esc(when(x.at)) + '</span><div class="small">' +
            Object.keys(x.cats).map(function (c) { var r = x.cats[c]; return esc(c) + ': ' + esc(r.type === 'pct' ? r.value + '%' : 'Rs ' + r.value) + (r.basis === 'collected' ? ' (collected)' : ''); }).join(' · ') + (Object.keys(x.items).length ? ' · ' + Object.keys(x.items).length + ' ' + esc(t('item override(s)', 'सेवा')) : '') + (x.note ? ' · ' + esc(x.note) : '') + '</div></div>';
        }).join('') : '<p class="small muted">' + esc(t('No rules yet: every share is 0 until a rule set is saved.', 'नियम छैन ।')) + '</p>') + '</div>');
    }).catch(fail);
  }
  X.p6click = function (a, el) {
    if (a === 'sr-irm') { SH.edit.items.splice(+el.getAttribute('data-i'), 1); TABS.share(); }
  };
  X.p6change = function (c, el) {
    if (c === 'sh-doc') { SH.doc = el.value; TABS.share(); }
    else if (c === 'sh-month') { SH.month = el.value; if (el.value) { SH.from = ''; SH.to = ''; } TABS.share(); }
    else if (c === 'sh-from' || c === 'sh-to') { SH[c === 'sh-from' ? 'from' : 'to'] = el.value; if (SH.from && SH.to) TABS.share(); }
    else if (c === 'sr-doc') { SH.edit = { doctorId: el.value, items: [] }; TABS.share(); }
    else if (c === 'sr-iadd' && el.value) { SH.edit.items.push({ id: el.value, rule: { type: 'pct', value: '', basis: 'billed' } }); TABS.share(); }
  };
  document.addEventListener('submit', function (e) {
    var form = e.target, k = form.getAttribute('data-p6form'); if (!k) return;
    e.preventDefault();
    var b = {}; $$('[name]', form).forEach(function (el) { b[el.name] = el.value; });
    var btn = $('button[type=submit]', form), msg = $('.msg', form);
    var bad = function (er) { if (btn) btn.disabled = false; if (msg) msg.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; };
    if (btn) btn.disabled = true;
    if (k === 'pay') {
      if (!confirm(t('Mark this period paid? After this the statement is locked.', 'भुक्तानी भएको चिनो लगाउने?'))) { btn.disabled = false; return; }
      var body = { doctorId: SH.doc, date: b.date, mode: b.mode, note: b.note };
      if (SH.from && SH.to) { body.from = SH.from; body.to = SH.to; } else body.month = SH.month || months()[0][0];
      api('POST', 'api/share/payouts', body).then(function () { toast(t('Marked paid', 'भुक्तानी भयो')); TABS.share(); }).catch(bad);
    } else if (k === 'rules') {
      var rule = function (p) { return b[p + '_type'] ? { type: b[p + '_type'], value: b[p + '_value'], basis: b[p + '_basis'] } : null; };
      var cats = {}, items = {};
      SH.rules.cats.forEach(function (c, i) { var r = rule('c' + i); if (r) cats[c] = r; });
      SH.edit.items.forEach(function (it, i) { var r = rule('i' + i); if (r) items[it.id] = r; });
      api('POST', 'api/share/rules', { doctorId: b.doctorId, from: b.from, note: b.note, cats: cats, items: items }).then(function () { SH.edit = null; toast(t('Rules saved', 'नियम सेभ भयो')); TABS.share(); }).catch(bad);
    }
  });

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
