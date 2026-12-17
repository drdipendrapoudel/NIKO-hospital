/* NIKO Hospital — the grouped staff dashboard (Director, owner and every staff role; patients keep their own dashboard).
   #/dashboard is the home: greeting, BS date, a few live figures, "Needs you now", a search box and one tile per area.
   #/dashboard/<tab> (every old link) opens the tab inside its area; #/dashboard/area/<id> opens an area on its first
   screen; #/dashboard/area/<id>/settings[/<group>] its Settings: groups folded one at a time, the open one remembered
   per person. The areas come from dash-areas.js; the screens themselves are the same TABS.* renderers as before (the
   open Settings group's body is #dmain, so they draw there unchanged). Loaded before portal.js; portal.js calls in. */
(function () {
  'use strict';
  var N = window.NIKO_SITE, R = window.NikoDashAreas;
  if (!N || !R) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  function X() { return N.portal; }
  function t(en, ne) { return N.lang === 'ne' && ne ? ne : en; }
  function T(o) { return o ? (N.lang === 'ne' && o.ne ? o.ne : o.en) : ''; }
  function NF() { return window.NikoFeatures; }
  function fon(id) { return !id || !NF() || NF().on(id); }
  var S = { ov: null, ovAt: 0, ovUid: '', cash: null, ft: null, mode: '', area: '', group: '', tabs: [], titles: {}, sig: '', warned: {} };
  var COG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

  // ------------------------------------------------------------------ who sees what
  function active(a, r) { return a.type === 'staff' && a.status === 'active' && a.staffRole === r; }
  function who(a, w, ids) {
    if (!w || w === 'any') return true;
    if (w === 'boss') return !!a.seesAll;
    if (w === 'mgr') return !!a.seesAll || active(a, 'management');
    if (w === 'labadmin') return !!a.seesAll || (active(a, 'lab') && (a.labRoles || []).indexOf('lab-admin') >= 0);
    if (w === 'desk') return ids.indexOf('counter') >= 0;
    return false;
  }
  // the Settings groups this person may open in an area (the server still refuses anything it should)
  function groupsOf(a, area, ids) {
    var out = area.settings.filter(function (g) {
      if (g.tab) return ids.indexOf(g.tab) >= 0;
      if (g.feature && !fon(g.feature)) return false;
      return who(a, g.who, ids);
    });
    if (a.seesAll && ((area.features || []).length || (area.featureGroups || []).length)) out.push({ id: 'switches', switches: true, title: { en: 'Switches for this area', ne: 'यस भागका स्विच' }, desc: { en: 'Turn this area’s features on or off (the full list is under System → Settings)', ne: 'यस भागका सुविधा खोल्ने / बन्द गर्ने' } });
    return out;
  }
  // areas with what this person sees in each: { area, screens: [tab ids], groups: [...] }
  function model(a, tabs) {
    var ids = tabs.map(function (x) { return x[0]; }), by = {}, list = [];
    S.titles = {}; tabs.forEach(function (x) { S.titles[x[0]] = x; });
    R.AREAS.concat([R.OTHER]).forEach(function (ar) { by[ar.id] = { area: ar, screens: [], groups: [] }; });
    ids.forEach(function (id) {
      var m = R.TAB[id];
      if (!m) { by.other.screens.push(id); if (!S.warned[id] && window.console) { S.warned[id] = 1; console.warn('[dashboard] tab "' + id + '" is not in dash-areas.js'); } return; }
      if (!m.group && id !== '') by[m.area].screens.push(id);
    });
    R.AREAS.concat([R.OTHER]).forEach(function (ar) {
      var e = by[ar.id];
      e.screens.sort(function (x, y) { return ar.tabs.indexOf(x) - ar.tabs.indexOf(y); });
      e.groups = groupsOf(a, ar, ids);
      if (e.screens.length || e.groups.some(function (g) { return !g.switches; })) list.push(e); // switches alone do not keep an area (System → Features has them all)
    });
    return { ids: ids, list: list, by: by };
  }

  // ------------------------------------------------------------------ route
  function parse() {
    var h = location.hash.replace(/^#\/?/, '').split('#')[0].split('?')[0], p = h.split('/').filter(Boolean);
    if (p[1] === 'area') return { area: p[2] || '', settings: p[3] === 'settings', group: p[3] === 'settings' ? decodeURIComponent(p[4] || '') : '' };
    return { tab: p[1] || '' };
  }
  function key(a, area) { return 'niko_dset:' + (a.id || '') + ':' + area; }
  function remembered(a, area) { try { var v = localStorage.getItem(key(a, area)); return v === null ? null : v; } catch (e) { return null; } }
  function remember(a, area, g) { try { localStorage.setItem(key(a, area), g || ''); } catch (e) { /* private mode */ } }
  function areaHref(id) { return '#/dashboard/area/' + id; }
  function setHref(id, g) { return '#/dashboard/area/' + id + '/settings' + (g ? '/' + encodeURIComponent(g) : ''); }
  function groupHref(e, g) { return g.tab ? '#/dashboard/' + g.tab : setHref(e.area.id, g.id); }

  // ------------------------------------------------------------------ the page
  function use(a) { return !!a && (a.type === 'staff' || !!a.seesAll); }
  function page(a, tabs) {
    var x = X(), P = x.P, M = model(a, tabs), r = parse(), e = null, mode = 'home', tab = '', group = '';
    S.sig = M.ids.join(','); S.model = M;
    if (r.area) {
      e = M.list.filter(function (z) { return z.area.id === r.area; })[0] || null;
      if (e && r.settings && e.groups.length) { mode = 'settings'; group = r.group; }
      else if (e && e.screens.length) { mode = 'area'; tab = e.screens[0]; }
      else if (e && e.groups.length) mode = 'settings';
      else e = null;
    } else if (r.tab && M.ids.indexOf(r.tab) >= 0) {
      var m = R.TAB[r.tab] || { area: 'other', group: '' };
      e = M.by[m.area];
      if (m.group) { mode = 'settings'; group = m.group; } else { mode = 'area'; tab = r.tab; }
    }
    if (mode === 'settings') {
      var vis = e.groups.map(function (g) { return g.id; });
      if (vis.indexOf(group) < 0) { var rem = remembered(a, e.area.id); group = rem === null ? vis[0] : vis.indexOf(rem) >= 0 ? rem : ''; }
    }
    S.mode = mode; S.area = e ? e.area.id : ''; S.group = group; S.entry = e;
    P.host = null;
    P.tab = mode === 'home' ? '' : mode === 'area' ? tab : (groupTab(e, group) || '#settings');
    var pend = a.type === 'staff' && a.status !== 'active' && !a.seesAll ? '<div class="alert warn" style="margin-bottom:14px">' + esc(a.status === 'rejected' ? t('Your staff account was not approved. Please contact the hospital management.', 'तपाईंको कर्मचारी खाता स्वीकृत भएन ।') : t('Your staff account is waiting for the Director’s approval. You will get an email when it is approved.', 'तपाईंको कर्मचारी खाता सञ्चालकको स्वीकृतिको पर्खाइमा छ ।')) + '</div>' : '';
    var loading = '<p class="muted">' + esc(N.T('loading')) + '</p>';
    var hd, body;
    if (mode === 'home') {
      hd = N.head(greeting() + ', ' + firstName(a), bsToday() + ' · ' + roleLine(a));
      body = '<div class="dbar dbar-home">' + menuBtn() + '</div><div class="dmain" id="dmain">' + pend + loading + '</div>';
    } else {
      hd = N.head(T(e.area.title), T(e.area.desc), '<a href="#/dashboard">' + esc(t('Dashboard', 'ड्यासबोर्ड')) + '</a> › ' + esc(T(e.area.title)));
      body = '<div class="dbar"><a class="dback" href="#/dashboard">‹ ' + esc(t('Dashboard', 'ड्यासबोर्ड')) + '</a><h2 class="dtitle">' + icon(e.area.icon) + esc(T(e.area.title)) + '</h2>' + menuBtn() + '</div>' + tabsRow(e, mode, tab) +
        (mode === 'area' ? '<div class="dmain" id="dmain">' + pend + loading + '</div>' : settingsHtml(e, group, pend));
    }
    hd = hd.replace('class="page-head"', 'class="page-head dhead"');
    return hd + '<section class="section dsec"><div class="container dash dash2">' + navHtml(a, M) + '<div class="dwrap">' + body + '</div></div></section><div class="dscrim" data-dash="close" hidden></div>';
  }
  function groupTab(e, g) { var x = e && e.groups.filter(function (z) { return z.id === g; })[0]; return x && x.tab ? x.tab : g ? '#set:' + g : ''; }
  function greeting() {
    var h = new Date(Date.now() + 345 * 60e3).getUTCHours(); // Nepal time
    return h < 12 ? t('Good morning', 'शुभ प्रभात') : h < 17 ? t('Good afternoon', 'शुभ दिन') : t('Good evening', 'शुभ साँझ');
  }
  function firstName(a) { var nm = ((a.profile && a.profile.name) || a.email || '').split(' '); return /^dr\.?$/i.test(nm[0]) && nm[1] ? nm[0] + ' ' + nm[1] : nm[0]; }
  function bsToday() {
    var BS = window.NikoBS, d = N.today ? N.today() : new Date(Date.now() + 345 * 60e3).toISOString().slice(0, 10);
    if (!BS) return d;
    var dow = new Date(d + 'T00:00:00Z').getUTCDay(), lang = N.lang === 'ne' ? 'ne' : 'en';
    return (BS.weekdayName ? BS.weekdayName(dow, lang) + ', ' : '') + BS.date(d, lang);
  }
  function roleLine(a) {
    var x = X(), role = a.type === 'staff' ? x.roleName(a.staffRole) : '';
    var extra = (a.roles || []).map(function (r) { return { director: t('Director', 'सञ्चालक'), owner: t('Owner', 'सञ्चालक (मालिक)'), verifier: t('Payment checker', 'भुक्तानी जाँचकर्ता') }[r]; }).filter(Boolean).join(', ');
    return [role, extra].filter(Boolean).join(' · ');
  }
  function menuBtn() { return '<button type="button" class="btn sm ghost dmenu" data-dash="open" aria-controls="dnav" aria-expanded="false">' + icon('menu') + '<span class="lbl">' + esc(t('All screens', 'सबै स्क्रिन')) + '</span></button>'; }
  function badgeOf(area) {
    var o = S.ov; if (!o) return 0;
    return (area.badge || []).reduce(function (s, k) { return s + (typeof o[k] === 'number' ? o[k] : 0); }, 0);
  }
  function badge(n, attr) { return '<span class="badge"' + (attr || '') + (n ? '' : ' hidden') + '>' + (n || 0) + '</span>'; }
  function navHtml(a, M) {
    var home = S.mode === 'home';
    return '<nav class="dside dnav" id="dnav" aria-label="' + esc(t('Dashboard', 'ड्यासबोर्ड')) + '"><div class="who"><b>' + esc((a.profile && a.profile.name) || a.email) + '</b><small>' + esc(a.email) + '</small></div>' +
      '<button type="button" class="dclose" data-dash="close" aria-label="' + esc(t('Close', 'बन्द')) + '">' + icon('x') + '</button>' +
      '<a class="dhomel" href="#/dashboard"' + (home ? ' aria-current="page"' : '') + '>' + icon('grid') + esc(t('Dashboard home', 'ड्यासबोर्ड गृह')) + '</a>' +
      M.list.map(function (e) {
        var cur = e.area.id === S.area, n = badgeOf(e.area);
        return '<details class="dgrp" data-area="' + esc(e.area.id) + '"' + (cur ? ' open' : '') + '><summary' + (cur ? ' class="cur"' : '') + '>' + icon(e.area.icon) + '<span class="nm">' + esc(T(e.area.title)) + '</span>' + badge(n, ' data-abadge="' + esc(e.area.id) + '"') + '</summary>' +
          e.screens.map(function (id) {
            var x = S.titles[id] || [id, 'grid', id], on = cur && S.mode === 'area' && X().P.tab === id;
            return '<a href="#/dashboard/' + esc(id) + '"' + (on ? ' aria-current="page"' : '') + '>' + esc(x[2]) + (id === 'notes' && a.unread ? '<span class="badge">' + a.unread + '</span>' : '') + '</a>';
          }).join('') +
          (e.groups.length ? '<a class="dsetl" href="' + setHref(e.area.id) + '"' + (cur && S.mode === 'settings' ? ' aria-current="page"' : '') + '>' + COG + esc(t('Settings', 'सेटिङ')) + '</a>' : '') + '</details>';
      }).join('') + '</nav>';
  }
  function tabsRow(e, mode, tab) {
    var label = T(e.area.title) + ' — ' + t('screens', 'स्क्रिन');
    return '<nav class="dtabs" aria-label="' + esc(label) + '">' + e.screens.map(function (id) {
      var x = S.titles[id] || [id, 'grid', id];
      return '<a href="#/dashboard/' + esc(id) + '"' + (mode === 'area' && id === tab ? ' aria-current="page"' : '') + '>' + icon(x[1]) + esc(x[2]) + '</a>';
    }).join('') + (e.groups.length ? '<a class="dsett" href="' + setHref(e.area.id) + '"' + (mode === 'settings' ? ' aria-current="page"' : '') + '>' + COG + esc(t('Settings', 'सेटिङ')) + '</a>' : '') + '</nav>';
  }
  function settingsHtml(e, open, pend) {
    return '<div class="dset" id="dset">' + pend + '<p class="small muted dsetintro">' + esc(t('Settings of this area, one group at a time. Changes apply to everyone at once; only the people allowed to change a setting see it here.', 'यस भागका सेटिङ । परिवर्तन सबैलाई लागू हुन्छ; अनुमति भएकाले मात्र देख्छन् ।')) + '</p>' +
      e.groups.map(function (g) {
        var isOpen = g.id === open;
        return '<details class="sgroup" data-g="' + esc(g.id) + '"' + (isOpen ? ' open' : '') + '><summary><span class="st"><b>' + esc(T(g.title)) + '</b><small>' + esc(T(g.desc)) + '</small></span><span class="chev" aria-hidden="true">›</span></summary>' +
          '<div class="sbody"' + (isOpen ? ' id="dmain"' : '') + '>' + (isOpen ? '<p class="muted">' + esc(N.T('loading')) + '</p>' : '') + '</div></details>';
      }).join('') + '</div>';
  }

  // ------------------------------------------------------------------ after the page is drawn
  function after() {
    var x = X();
    if (S.mode === 'settings') { if (S.group) openGroup(S.group); }
    else x.loadTab(x.P.tab);
    fetchOverview(false);
    if (S.mode !== 'home') { var cur = $('.dtabs [aria-current=page]'); if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
  function openGroup(id) {
    var x = X(), e = S.entry; if (!e) return;
    var g = e.groups.filter(function (z) { return z.id === id; })[0], d = $('details.sgroup[data-g="' + id + '"]');
    if (!g || !d) return;
    $$('details.sgroup').forEach(function (o) { if (o !== d && o.open) o.open = false; var b = $('.sbody', o); if (o !== d) { b.removeAttribute('id'); b.innerHTML = ''; } });
    var body = $('.sbody', d); body.id = 'dmain';
    if (!body.innerHTML) body.innerHTML = '<p class="muted">' + esc(N.T('loading')) + '</p>';
    if (!d.open) d.open = true;
    S.group = id; remember(x.P.me, e.area.id, id);
    var want = g.tab ? '#/dashboard/' + g.tab : setHref(e.area.id, id);
    if (location.hash.split('?')[0] !== want && !(g.tab && location.hash.split('?')[0] === '#/dashboard/' + g.tab)) history.replaceState(null, '', want);
    x.P.host = null;
    if (g.tab) { x.P.tab = g.tab; x.loadTab(g.tab); return; }
    x.P.tab = '#set:' + g.id;
    if (g.switches) { x.P.host = { id: 'switches', only: null, area: e.area.id }; switchesFor(e.area); return; }
    if (g.host) {
      var fn = x.SETTINGS && x.SETTINGS[g.host];
      if (!fn) { body.innerHTML = '<p class="muted">' + esc(N.T('loading')) + '</p>'; return; }
      x.P.host = { id: g.host }; fn(); return;
    }
    if (g.links) { body.innerHTML = linkRows(g.links); return; }
    if (g.own === 'email') return emailGroup(body);
    if (g.own === 'app') return appGroup(body);
  }
  function closeGroup(d) {
    var x = X(), b = $('.sbody', d);
    if (!S.entry || S.group !== d.getAttribute('data-g')) return; // closed because another group opened
    b.removeAttribute('id'); b.innerHTML = ''; x.P.host = null;
    S.group = ''; remember(x.P.me, S.entry.area.id, ''); history.replaceState(null, '', setHref(S.entry.area.id)); x.P.tab = '#settings';
  }
  function linkRows(list) {
    return '<div class="drows">' + list.filter(function (l) { return fon(l[3]); }).map(function (l) {
      return '<a class="drow" href="' + esc(l[0]) + '"' + (l[3] ? ' data-feature="' + esc(l[3]) + '"' : '') + '><span><b>' + esc(T(l[1])) + '</b><small>' + esc(T(l[2])) + '</small></span><span class="chev" aria-hidden="true">›</span></a>';
    }).join('') + '</div>';
  }
  function switchesFor(area) {
    var x = X();
    (S.ft ? Promise.resolve(S.ft) : x.api('GET', 'api/features/admin')).then(function (j) {
      S.ft = j;
      var fa = R.featureAreas(j.list), ids = j.list.filter(function (f) { return fa[f.id] === area.id; }).map(function (f) { return f.id; });
      if (x.P.host && x.P.host.id === 'switches') x.P.host.only = ids;
      if (x.featuresFor) x.featuresFor(ids);
    }).catch(x.fail);
  }
  function emailGroup(body) {
    var x = X();
    x.api('GET', 'api/p/overview').then(function (o) {
      var m = o.mail; if (!$('#dmain') || $('#dmain') !== body) return;
      body.innerHTML = (m ? '<p>' + esc(t('Emails sent today', 'आज पठाइएका इमेल')) + ': <b>' + m.sentToday + ' / ' + m.limit + '</b> · ' + esc(t('sending by', 'पठाउने')) + ': <b>' + esc(m.via) + '</b>' + (m.waiting ? ' · ' + m.waiting + ' ' + esc(t('people have notices waiting for tomorrow’s summary email', 'जनाको सूचना भोलि जानेछ')) : '') + '</p>' +
        (m.via === 'none' ? '<p class="alert warn">' + esc(t('Email sending is not set up yet (BREVO_API_KEY and MAIL_FROM on the server).', 'इमेल पठाउने सेटअप भएको छैन ।')) + '</p>' : '') : '') +
        linkRows([['admin.html#staffMail', { en: 'Staff email (website editor)', ne: 'कर्मचारी इमेल' }, { en: 'Who gets the website’s booking, feedback and question emails', ne: 'बुकिङ, प्रतिक्रिया र प्रश्नका इमेल कसलाई' }],
          ['#/dashboard/account', { en: 'My email notifications', ne: 'मेरो इमेल सूचना' }, { en: 'What also comes to you by email (in my settings)', ne: 'मलाई इमेलमा के आउने' }],
          ['#/dashboard/send', { en: 'Send a message or notice', ne: 'सन्देश वा सूचना पठाउने' }, { en: 'To one person or a staff group', ne: 'एक जना वा समूहलाई' }]].filter(function (l) { return l[0] !== '#/dashboard/send' || S.model.ids.indexOf('send') >= 0; }));
    }).catch(x.fail);
  }
  function appGroup(body) {
    body.innerHTML = '<div class="installHint card" style="margin:0 0 10px"></div><p class="small muted">' + esc(t('On Android and computers Chrome shows “Install app” here when it can. On iPhone / iPad: in Safari tap Share (□↑), then “Add to Home Screen”. Already installed apps show nothing here.', 'एन्ड्रोइड र कम्प्युटरमा “Install app” देखिन्छ । आइफोनमा Safari → Share → Add to Home Screen ।')) + '</p>';
  }

  // ------------------------------------------------------------------ live counts
  function fetchOverview(force) {
    var x = X(), a = x.P.me; if (!a) return Promise.resolve(null);
    if (S.ovUid !== a.id) { S.ov = null; S.cash = null; S.ovUid = a.id; }
    if (!force && S.ov && Date.now() - S.ovAt < 30e3) { paintBadges(); return Promise.resolve(S.ov); }
    var mgr = a.seesAll || active(a, 'management');
    return Promise.all([x.api('GET', 'api/p/overview'), mgr && fon('counter') ? x.api('GET', 'api/c/summary?date=' + encodeURIComponent(N.today())).catch(function () { return null; }) : Promise.resolve(null)]).then(function (r) {
      S.ov = r[0]; S.ovAt = Date.now(); S.cash = r[1] ? r[1].total : null;
      paintBadges(); return S.ov;
    }).catch(function () { return null; });
  }
  function paintBadges() {
    if (!S.model) return;
    S.model.list.forEach(function (e) {
      var n = badgeOf(e.area);
      $$('[data-abadge="' + e.area.id + '"]').forEach(function (b) { b.textContent = n; if (n) b.removeAttribute('hidden'); else b.setAttribute('hidden', ''); });
    });
  }

  // ------------------------------------------------------------------ home (TABS.overview for staff)
  var HERO = [
    ['deskRegistered', 'Patients registered today', 'आज दर्ता भएका बिरामी', 'hospital|counter'],
    ['$cash', 'Collected today', 'आजको संकलन', 'hospital|billing'],
    ['$beds', 'Beds occupied', 'भरिएका बेड', 'ward'],
    ['deskWaiting', 'Waiting now', 'अहिले पर्खिरहेका', 'counter|hospital'],
    ['erOpen', 'In Emergency now', 'अहिले आकस्मिकमा', 'er'],
    ['consultsToday', 'Video consultations today', 'आजका भिडियो परामर्श', 'consults'],
    ['lisPending', 'Lab tests pending', 'बाँकी ल्याब टेस्ट', 'labportal'],
    ['imagingDrafts', 'Report drafts to finalise', 'अन्तिम गर्न बाँकी रिपोर्ट', 'imaging'],
    ['requestsOpen', 'Open requests', 'खुला अनुरोध', 'requests'],
    ['unread', 'New messages', 'नयाँ सन्देश', 'notes'],
  ];
  // [count key, en, ne, target (tab | url), urgent]
  var NEEDS = [
    ['erRed', 'Red (immediate) patients in Emergency', 'आकस्मिकमा रातो (तुरुन्त) बिरामी', 'er', 1],
    ['lisCritical', 'Critical lab values not yet told to the doctor', 'डाक्टरलाई नभनिएका गम्भीर ल्याब नतिजा', 'lab.html#todo', 1],
    ['ipOverdue', 'Medicine doses overdue', 'ढिला भएका औषधि खुराक', 'ward', 1],
    ['ipNews5', 'Patients with NEWS 5 or more', 'NEWS ५ वा बढी भएका बिरामी', 'ward', 1],
    ['erUntriaged', 'Emergency patients not triaged yet', 'ट्रायज नभएका आकस्मिक बिरामी', 'er', 1],
    ['approvals', 'Approvals waiting', 'स्वीकृति बाँकी', 'approvals'],
    ['paymentsToCheck', 'Payments to check', 'जाँच गर्न बाँकी भुक्तानी', 'payments'],
    ['unread', 'Unread messages & notices', 'नपढिएका सन्देश', 'notes'],
    ['requestsOpen', 'Open requests', 'खुला अनुरोध', 'requests'],
    ['imagingDrafts', 'Report drafts to finalise', 'अन्तिम गर्न बाँकी रिपोर्ट', 'imaging'],
    ['ipDrafts', 'Discharge summaries in draft', 'ड्राफ्टमा डिस्चार्ज सारांश', 'ward'],
    ['labUnmatched', 'Lab reports to match', 'मिलाउन बाँकी ल्याब रिपोर्ट', 'lab'],
    ['lisOverdue', 'Lab tests past their time', 'समय नाघेका ल्याब टेस्ट', 'lab.html#todo'],
    ['lisUnverified', 'Lab results waiting for approval', 'स्वीकृति पर्खिरहेका ल्याब नतिजा', 'lab.html#approvals'],
    ['phExpired', 'Medicine batches expired', 'म्याद नाघेका औषधि ब्याच', 'pharmacy'],
    ['phLow', 'Medicines at re-order level', 'पुनः अर्डर गर्नुपर्ने औषधि', 'pharmacy'],
    ['phExpiring', 'Medicine batches expiring soon', 'म्याद सकिन लागेका ब्याच', 'pharmacy'],
    ['billDues', 'Patients with bills due', 'बिल बाँकी भएका बिरामी', 'billing'],
  ];
  function target(spec) {
    var ids = S.model ? S.model.ids : [];
    var opts = spec.split('|');
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      if (o.indexOf('.html') > 0 || o.charAt(0) === '#') { if (o.indexOf('lab.html') === 0 && ids.indexOf('labportal') < 0) continue; return o; }
      if (ids.indexOf(o) >= 0) return '#/dashboard/' + o;
    }
    return '';
  }
  function rs(n) { return 'Rs ' + Number(n || 0).toLocaleString('en-IN'); }
  function heroItems() {
    var o = S.ov || {}, out = [];
    HERO.forEach(function (h) {
      if (out.length >= 4) return;
      var v;
      if (h[0] === '$cash') { if (S.cash == null) return; v = rs(S.cash); }
      else if (h[0] === '$beds') { if (o.ipBeds === undefined) return; v = (o.ipOccupied || 0) + ' / ' + o.ipBeds; }
      else { if (o[h[0]] === undefined) return; v = o[h[0]]; }
      out.push([v, t(h[1], h[2]), target(h[3])]);
    });
    return out;
  }
  function needItems() {
    var o = S.ov || {}, out = [];
    NEEDS.forEach(function (n) { var v = o[n[0]]; if (typeof v !== 'number' || v <= 0) return; var href = target(n[3]); if (!href) return; out.push([v, t(n[1], n[2]), href, n[4]]); });
    var a = X().P.me;
    if (a.seesAll && o.mail && o.mail.via === 'none') out.push(['!', t('Email sending is not set up yet', 'इमेल पठाउने सेटअप भएको छैन'), setHref('system', 'email'), 0]);
    return out;
  }
  function homeHtml() {
    var o = S.ov, M = S.model, hero = o ? heroItems() : [];
    var needs = o ? needItems() : null;
    return '<div id="dhome">' +
      '<div class="dsearch" role="search"><label for="dq" class="sr-only">' + esc(t('Find a screen or setting', 'स्क्रिन वा सेटिङ खोज्नुहोस्')) + '</label>' + icon('search') +
      '<input id="dq" type="search" autocomplete="off" spellcheck="false" placeholder="' + esc(t('Find a screen or setting…', 'स्क्रिन वा सेटिङ खोज्नुहोस्…')) + '" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="dqList"><kbd aria-hidden="true">/</kbd>' +
      '<ul id="dqList" class="dqlist" role="listbox" aria-label="' + esc(t('Results', 'नतिजा')) + '" hidden></ul></div>' +
      '<div class="kpis dhero" id="dhero"' + (o && !hero.length ? ' hidden' : '') + '>' + (o ? hero.map(function (h) { return '<' + (h[2] ? 'a href="' + esc(h[2]) + '"' : 'div') + ' class="kpi"><b>' + esc(h[0]) + '</b><span>' + esc(h[1]) + '</span></' + (h[2] ? 'a' : 'div') + '>'; }).join('') : '<div class="kpi dsk"><b>&nbsp;</b><span>&nbsp;</span></div><div class="kpi dsk"><b>&nbsp;</b><span>&nbsp;</span></div><div class="kpi dsk"><b>&nbsp;</b><span>&nbsp;</span></div>') + '</div>' +
      '<section class="card dneeds" aria-labelledby="dneedsH"><h2 id="dneedsH">' + esc(t('Needs you now', 'अहिले तपाईंको ध्यान चाहिने')) + '</h2>' +
      (!needs ? '<p class="muted small" style="margin:0">' + esc(N.T('loading')) + '</p>' : needs.length ? '<ul class="dneedl">' + needs.map(function (n) { return '<li><a href="' + esc(n[2]) + '"' + (n[3] ? ' class="hot"' : '') + '><b>' + esc(n[0]) + '</b><span>' + esc(n[1]) + '</span><span class="chev" aria-hidden="true">›</span></a></li>'; }).join('') + '</ul>' :
        '<p class="dclear">' + icon('check') + '<span><b>' + esc(t('All clear', 'सबै ठिक छ')) + '</b> ' + esc(t('Nothing is waiting for you right now.', 'अहिले केही पर्खिरहेको छैन ।')) + '</span></p>') + '</section>' +
      '<h2 class="dsub">' + esc(t('Areas', 'भागहरू')) + '</h2><div class="dtiles">' + M.list.map(function (e) {
        var n = badgeOf(e.area);
        return '<a class="dtile" href="' + areaHref(e.area.id) + '"><span class="ic">' + icon(e.area.icon) + '</span><strong>' + esc(T(e.area.title)) + badge(n, ' data-abadge="' + esc(e.area.id) + '"') + '</strong><span class="dtxt">' + esc(T(e.area.desc)) + '</span></a>';
      }).join('') + '</div></div>';
  }
  function home() {
    var x = X();
    if (x.P.tab) return;
    x.D(homeHtml());
    fetchOverview(true).then(function () {
      if (x.P.tab || !$('#dhome')) return;
      var q = $('#dq'), had = q && document.activeElement === q, val = q ? q.value : '';
      var keep = $('#p7att'), hint = $('#dmain .installHint');
      var tmp = document.createElement('div'); tmp.innerHTML = homeHtml();
      ['#dhero', '.dneeds', '.dtiles'].forEach(function (s) { var a = $(s), b = $(s, tmp); if (a && b) { a.outerHTML = b.outerHTML; } });
      if (keep && !$('#p7att')) $('#dmain').insertBefore(keep, $('#dmain').firstChild);
      if (hint && !$('#dmain .installHint')) { var k = $('#dhero'); if (k) k.parentNode.insertBefore(hint, k.nextSibling); }
      var q2 = $('#dq'); if (q2 && had) { q2.value = val; q2.focus(); }
    });
  }

  // ------------------------------------------------------------------ search over the registry
  function index() {
    var M = S.model, out = [];
    if (!M) return out;
    function add(title, sub, href, kind) { out.push({ title: title, sub: sub, href: href, kind: kind, hay: (title + ' ' + sub).toLowerCase() }); }
    M.list.forEach(function (e) {
      var at = T(e.area.title);
      add(at, t('Area', 'भाग') + ' · ' + T(e.area.desc), areaHref(e.area.id), 'area');
      add(e.area.title.en === at ? e.area.title.ne : e.area.title.en, at, areaHref(e.area.id), 'area');
      e.screens.forEach(function (id) { var x = S.titles[id]; if (x) add(x[2], at, '#/dashboard/' + id, 'screen'); });
      e.groups.forEach(function (g) {
        var gt = T(g.title);
        add(gt, at + ' › ' + t('Settings', 'सेटिङ') + ' · ' + T(g.desc), groupHref(e, g), 'setting');
        if (g.title.ne && g.title.ne !== gt) add(g.title.ne, at + ' › ' + t('Settings', 'सेटिङ'), groupHref(e, g), 'setting');
        (g.links || []).forEach(function (l) { if (fon(l[3])) add(T(l[1]), at + ' › ' + gt, l[0], 'setting'); });
      });
    });
    if (S.ft && X().P.me.seesAll) {
      var fa = R.featureAreas(S.ft.list);
      S.ft.list.forEach(function (f) { var ar = fa[f.id]; if (!ar || !M.by[ar]) return; add(f.name, t('Feature switch', 'सुविधा स्विच') + ' · ' + T(R.BY[ar].title), setHref(ar, 'switches'), 'feature'); });
    }
    return out;
  }
  function search(q) {
    q = String(q || '').toLowerCase().trim(); if (!q) return [];
    var words = q.split(/\s+/), seen = {};
    return index().map(function (it) {
      if (!words.every(function (w) { return it.hay.indexOf(w) >= 0; })) return null;
      var tl = it.title.toLowerCase(), sc = tl.indexOf(q) === 0 ? 0 : tl.indexOf(q) >= 0 ? 1 : words.every(function (w) { return tl.indexOf(w) >= 0; }) ? 2 : 3;
      return { it: it, sc: sc + (it.kind === 'feature' ? 0.5 : 0) };
    }).filter(Boolean).sort(function (x, y) { return x.sc - y.sc; }).map(function (x) { return x.it; }).filter(function (it) { var k = it.href + '|' + it.title; if (seen[k]) return false; seen[k] = 1; return true; }).slice(0, 8);
  }
  var SQ = { list: [], at: 0 };
  function drawResults(input) {
    var ul = $('#dqList'); if (!ul) return;
    SQ.list = search(input.value); SQ.at = 0;
    if (!input.value.trim()) { ul.hidden = true; ul.innerHTML = ''; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); return; }
    ul.innerHTML = SQ.list.length ? SQ.list.map(function (it, i) { return '<li role="option" id="dq' + i + '"' + (i === 0 ? ' aria-selected="true"' : ' aria-selected="false"') + ' data-href="' + esc(it.href) + '"><b>' + esc(it.title) + '</b><small>' + esc(it.sub) + '</small></li>'; }).join('') : '<li class="none" role="option" aria-disabled="true">' + esc(t('Nothing found', 'केही भेटिएन')) + '</li>';
    ul.hidden = false; input.setAttribute('aria-expanded', 'true');
    if (SQ.list.length) input.setAttribute('aria-activedescendant', 'dq0'); else input.removeAttribute('aria-activedescendant');
  }
  function moveResult(input, d) {
    if (!SQ.list.length) return;
    SQ.at = (SQ.at + d + SQ.list.length) % SQ.list.length;
    $$('#dqList [role=option]').forEach(function (li, i) { li.setAttribute('aria-selected', i === SQ.at ? 'true' : 'false'); });
    input.setAttribute('aria-activedescendant', 'dq' + SQ.at);
  }
  function go(href) { if (!href) return; if (href.charAt(0) === '#') location.hash = href; else location.href = href; }
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'dq') drawResults(e.target); });
  document.addEventListener('focusin', function (e) {
    if (!e.target || e.target.id !== 'dq') return;
    var x = X(); if (x && x.P.me && x.P.me.seesAll && !S.ft) x.api('GET', 'api/features/admin').then(function (j) { S.ft = j; if (e.target.value) drawResults(e.target); }).catch(function () {});
  });
  document.addEventListener('mousedown', function (e) { var li = e.target.closest && e.target.closest('#dqList [data-href]'); if (li) { e.preventDefault(); go(li.getAttribute('data-href')); } });

  // ------------------------------------------------------------------ keyboard, drawer, groups
  function drawer(open) {
    var nav = $('#dnav'), scrim = $('.dscrim'), btn = $('.dmenu'); if (!nav) return;
    nav.classList.toggle('open', open); if (scrim) scrim.hidden = !open;
    $$('.dmenu').forEach(function (b) { b.setAttribute('aria-expanded', open ? 'true' : 'false'); });
    document.documentElement.classList.toggle('dlock', open);
    if (open) { nav.setAttribute('role', 'dialog'); nav.setAttribute('aria-modal', 'true'); nav.setAttribute('aria-label', t('All screens', 'सबै स्क्रिन')); setTimeout(function () { var f = $('[aria-current=page]', nav) || $('a', nav); if (f) f.focus(); if (!nav.contains(document.activeElement)) { var cb = $('.dclose', nav); if (cb) cb.focus(); } }, 60); }
    else { nav.removeAttribute('role'); nav.removeAttribute('aria-modal'); nav.setAttribute('aria-label', t('Dashboard', 'ड्यासबोर्ड')); if (btn && S.drawerOpen) btn.focus(); }
    S.drawerOpen = open;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-dash]'); if (!b) return;
    var k = b.getAttribute('data-dash');
    if (k === 'open') drawer(true); else if (k === 'close') drawer(false);
  });
  document.addEventListener('keydown', function (e) {
    var el = e.target, tag = (el && el.tagName) || '';
    if (S.drawerOpen && e.key === 'Escape') { e.preventDefault(); drawer(false); return; }
    if (S.drawerOpen && e.key === 'Tab') { // keep focus inside the open drawer
      var f = $$('#dnav a, #dnav summary, #dnav button').filter(function (x) { return x.offsetParent !== null; });
      if (f.length) { var i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
      return;
    }
    if (el && el.id === 'dq') {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveResult(el, 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveResult(el, -1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (!SQ.list.length) drawResults(el); var it = SQ.list[SQ.at]; if (it) go(it.href); }
      else if (e.key === 'Escape') { el.value = ''; drawResults(el); }
      return;
    }
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(tag) && !(el && el.isContentEditable)) {
      var q = $('#dq'); if (q) { e.preventDefault(); q.focus(); }
      return;
    }
    // arrow keys move between the area's tabs (and between the links of a side-navigation group)
    var row = el && el.closest && (el.closest('.dtabs') || el.closest('.dtiles'));
    if (row && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) >= 0 && tag === 'A') {
      var ls = $$('a', row), j = ls.indexOf(el);
      var n = e.key === 'Home' ? 0 : e.key === 'End' ? ls.length - 1 : (j + (e.key === 'ArrowRight' ? 1 : -1) + ls.length) % ls.length;
      e.preventDefault(); ls[n].focus(); return;
    }
    var grp = el && el.closest && el.closest('.dgrp');
    if (grp && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      var all = $$('#dnav .dhomel, #dnav summary, #dnav details[open] > a').filter(function (x) { return x.offsetParent !== null || S.drawerOpen; });
      var k2 = all.indexOf(el); if (k2 < 0) return;
      e.preventDefault(); var nx = all[(k2 + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]; if (nx) nx.focus();
    }
  });
  document.addEventListener('toggle', function (e) {
    var d = e.target; if (!d.matches || !d.matches('details.sgroup')) return;
    if (d.open) { if ($('.sbody', d).id !== 'dmain' || !$('.sbody', d).innerHTML) openGroup(d.getAttribute('data-g')); }
    else closeGroup(d);
  }, true);
  window.addEventListener('hashchange', function () { if (S.drawerOpen) { S.drawerOpen = false; document.documentElement.classList.remove('dlock'); } });

  // Redraw the side navigation and the area's tab row (feature switched, message read) without touching the screen.
  function refreshNav() {
    var x = X(); if (!x || !x.P.me || !use(x.P.me) || !$('#dnav') || !S.mode) return;
    var M = model(x.P.me, x.tabsFor(x.P.me)); S.sig = M.ids.join(','); S.model = M;
    if (S.area) { var e = M.by[S.area]; if (e) { S.entry.screens = e.screens; S.entry.groups = e.groups; } }
    var tmp = document.createElement('div'); tmp.innerHTML = navHtml(x.P.me, M);
    var nav = $('#dnav'), open = nav.classList.contains('open'); nav.innerHTML = tmp.firstChild.innerHTML; if (open) nav.classList.add('open');
    var row = $('.dtabs'); if (row && S.entry) { tmp.innerHTML = tabsRow(S.entry, S.mode, x.P.tab); row.innerHTML = tmp.firstChild.innerHTML; }
    paintBadges();
  }
  if (window.NikoFeatures && window.NikoFeatures.onChange) window.NikoFeatures.onChange(function () { setTimeout(refreshNav, 0); });
  else document.addEventListener('DOMContentLoaded', function () { if (window.NikoFeatures) window.NikoFeatures.onChange(function () { setTimeout(refreshNav, 0); }); });
  // Slow connections: the dashboard can be drawn before the last dashboard script has run. Once every script has run,
  // draw it again if the set of tabs is not the one it was drawn with.
  function recheck() {
    var x = X(), r = N.parseHash && N.parseHash();
    if (!x || !r || r.page !== 'dashboard' || !x.P.loaded || !x.P.me || !use(x.P.me) || !S.mode || !document.getElementById('main')) return;
    if (x.tabsFor(x.P.me).map(function (z) { return z[0]; }).join(',') !== S.sig) N.renderPage(false);
  }
  document.addEventListener('DOMContentLoaded', function () { setTimeout(recheck, 0); });
  window.addEventListener('load', function () { setTimeout(recheck, 0); });

  N.dash = { use: use, page: page, after: after, home: home, refreshNav: refreshNav, search: search, model: model, state: S, recheck: recheck };
}());
