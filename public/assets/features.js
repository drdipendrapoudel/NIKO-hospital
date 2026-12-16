/* NIKO Hospital — feature switches in the browser (Phase 7). The server refuses every switched-off feature; this file
   only tidies the screens: it hides links, menu items, dashboard tabs, home sections and buttons of features that are
   off. The on/off map comes with the website content (C.features), the account (/api/acct/me) or /api/features; which
   page / tab / button belongs to which feature comes from /assets/feature-gates.js (made from lib/features.js).
   Works on the website (index.html) and on the staff pages (counter.html, lab.html, queue.html). */
(function () {
  'use strict';
  var G = window.NikoFeatureGates || { pages: {}, home: {}, tabs: {}, css: {}, parent: {} };
  var F = { map: null, subs: [] };
  function current() {
    var N = window.NIKO_SITE, acct = window.NIKO_ACCT;
    return (acct && acct.features) || (N && N.C && N.C.features) || F.map || {};
  }
  function on(id) { if (!id) return true; var m = current(); return m[id] !== false; }
  function pageOff(page) { var id = G.pages[page]; return id && !on(id) ? id : ''; }
  function homeOff(sec) { var id = G.home[sec]; return !!(id && !on(id)); }
  function tabOn(key, acct) {
    var id = G.tabs[key]; if (id && !on(id)) return false;
    var kind = acct && acct.type === 'patient' ? 'patient' : 'staff', id2 = G.tabs[key + ':' + kind];
    return !(id2 && !on(id2));
  }
  // hide switched-off parts by CSS (buttons, menu entries, [data-feature=…])
  var lastCss = null;
  function style() {
    var rules = [];
    Object.keys(current()).forEach(function (id) {
      if (on(id)) return;
      rules.push('[data-feature="' + id + '"]');
      (G.css[id] || []).forEach(function (s) { rules.push(s); });
    });
    var css = rules.length ? rules.join(',\n') + '{display:none!important}' : '';
    if (css === lastCss) return;
    lastCss = css;
    var el = document.getElementById('nikoFeatureCss');
    if (!el) { el = document.createElement('style'); el.id = 'nikoFeatureCss'; (document.head || document.documentElement).appendChild(el); }
    el.textContent = css;
  }
  // remove links to switched-off pages and dashboard tabs
  function prune(root) {
    style();
    var acct = window.NIKO_ACCT, list = (root || document).querySelectorAll ? (root || document).querySelectorAll('a[href^="#/"], a[href^="/#/"]') : [];
    Array.prototype.forEach.call(list, function (a) {
      var h = a.getAttribute('href').replace(/^\/?#\//, ''), parts = h.split('?')[0].split('/'), off = false;
      if (parts[0] === 'dashboard' && parts[1]) off = !tabOn(parts[1], acct);
      else off = !!pageOff(parts[0]);
      if (!off) return;
      var li = a.parentNode && a.parentNode.tagName === 'LI' && a.parentNode.children.length === 1 ? a.parentNode : null;
      (li || a).remove();
    });
  }
  var pending = false;
  function soon() { if (pending) return; pending = true; (window.requestAnimationFrame || setTimeout)(function () { pending = false; prune(document); }); }
  function set(m) { if (m && typeof m === 'object') { F.map = m; soon(); F.subs.forEach(function (f) { try { f(); } catch (e) { /* ignore */ } }); } }
  function load() {
    return fetch('/api/features', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { set(j.features); return j.features; }).catch(function () { return null; });
  }
  function offHTML(id) {
    var N = window.NIKO_SITE, ne = N && N.lang === 'ne';
    return '<section class="section"><div class="container" style="max-width:640px"><div class="card" style="text-align:center;padding:30px"><span class="eyebrow">' + (ne ? 'सेवा बन्द' : 'Not available') + '</span><h1 tabindex="-1">' +
      (ne ? 'यो सेवा अहिले उपलब्ध छैन' : 'This service is not available right now') + '</h1><p class="muted">' + (ne ? 'कृपया अस्पतालमा फोन गर्नुहोस्: ' : 'Please call the hospital: ') + '<a href="tel:057520223">057-520223</a></p><p><a class="btn" href="#/">' + (ne ? 'गृहपृष्ठ' : 'Home page') + '</a></p></div></div></section>';
  }
  window.NikoFeatures = { on: on, pageOff: pageOff, homeOff: homeOff, tabOn: tabOn, prune: prune, set: set, load: load, offHTML: offHTML, onChange: function (f) { F.subs.push(f); }, gates: G };
  if (typeof MutationObserver !== 'undefined') {
    var start = function () { new MutationObserver(soon).observe(document.body, { childList: true, subtree: true }); soon(); };
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }
  // staff pages have no website content: ask the server (the website gets the map with its content)
  if (!document.querySelector('script[src*="site.js"]')) load();
}());
