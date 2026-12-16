/* NIKO Hospital — the user manual page #/help (feature "help"), drawn from assets/help-data.js. #/help shows the
   role list and the general part; #/help/<role> one role; #/help/all everything (for printing the whole manual).
   Sections of switched-off services are left out. Linked from the dashboard ("Help" tab), the counter desk, the lab
   portal and the OPD page. No inline scripts: the Print button is handled here. */
(function () {
  'use strict';
  var N = window.NIKO_SITE, H = window.NikoHelpData;
  if (!N || !N.PAGES || !H) return;
  var esc = N.esc, NF = window.NikoFeatures;
  function on(f) { return !f || !NF || NF.on(f); }
  function sec(s, n) {
    return '<section class="helpSec"><h3><span>' + esc(s.h[1]) + '</span> · ' + esc(s.h[0]) + '</h3><ol>' + s.steps.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ol></section>';
  }
  function role(r) {
    var parts = r.sections.filter(function (s) { return on(s.f); });
    if (!parts.length) return '';
    return '<article class="helpRole" id="help-' + esc(r.id) + '"><h2><span lang="ne">' + esc(r.t[1]) + '</span> · ' + esc(r.t[0]) + '</h2>' + (r.open ? '<p class="small muted">' + esc('Where: ' + r.open) + '</p>' : '') + parts.map(sec).join('') + '</article>';
  }
  function general() { return '<article class="helpRole" id="help-general"><h2><span lang="ne">सबैका लागि</span> · For everyone</h2>' + H.general.filter(function (s) { return on(s.f); }).map(sec).join('') + '</article>'; }
  N.PAGES.help = function (id) {
    var one = H.roles.filter(function (r) { return r.id === id; })[0], all = id === 'all';
    var picker = '<nav class="helpNav" aria-label="Roles">' + H.roles.map(function (r) { return '<a class="btn sm' + (one === r ? '' : ' ghost') + '" href="#/help/' + esc(r.id) + '">' + esc(r.t[0]) + '</a>'; }).join('') + '<a class="btn sm' + (all ? '' : ' ghost') + '" href="#/help/all">All roles</a></nav>';
    var body = all ? general() + H.roles.map(role).join('') : one ? role(one) + general() : general();
    return N.head('User manual · प्रयोगकर्ता पुस्तिका', 'How to use the hospital system', 'Help') +
      '<section class="section"><div class="container helpDoc"><p>' + esc(H.intro) + '</p><div class="helpTools">' + picker + '<button type="button" class="btn sm" data-help="print">Print</button></div>' + body + '</div></section>';
  };
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-help=print]'); if (b) window.print(); });
  // a "Help" tab on the dashboard that opens the part for the person's role
  var X = N.portal;
  if (X && X.TABS) {
    var before = N.portalTabs;
    N.portalTabs = function (a, tabs) {
      tabs = (before ? before(a, tabs) : tabs) || tabs;
      if (a && a.type === 'staff' && on('help')) tabs.splice(tabs.length - 1, 0, ['help', 'file', N.lang === 'ne' ? 'सहायता' : 'Help']);
      return tabs;
    };
    X.TABS.help = function () {
      var a = X.P.me || {}, r = a.seesAll ? 'director' : a.staffRole === 'counter' ? 'counter' : a.staffRole || 'counter';
      if (!H.roles.some(function (x) { return x.id === r; })) r = 'counter';
      location.hash = '#/help/' + r;
    };
  }
  // drawn before this script loaded (slow connection)? draw again
  var r0 = N.parseHash && N.parseHash();
  if (r0 && r0.page === 'help' && N.renderPage && document.getElementById('main')) N.renderPage(false);
}());
