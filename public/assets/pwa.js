/* NIKO Hospital — install as an app (Phase 7, feature "pwa"). Registers /sw.js (only static files are kept offline;
   never the API, reports or documents), adds the manifest link, shows "Install app" in the footer and on the dashboard
   Overview (Android / desktop Chrome: the install button; iPhone / iPad: how to add it to the Home Screen), and a
   "New version – reload" note when a new version has taken over. With the feature off it removes the worker. */
(function () {
  'use strict';
  if (window.__nikoPwa) return; window.__nikoPwa = true;
  var sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
  var hadController = !!(sw && sw.controller), deferred = null, enabled = false;
  var ne = function () { return (window.NIKO_SITE && window.NIKO_SITE.lang === 'ne') || document.documentElement.lang === 'ne'; };
  var standalone = function () { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; };
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function head(on) {
    var m = document.querySelector('link[rel=manifest]'), a = document.querySelector('link[rel=apple-touch-icon]');
    if (on) {
      if (!m) { m = document.createElement('link'); m.rel = 'manifest'; m.href = '/manifest.webmanifest'; document.head.appendChild(m); }
      if (!a) { a = document.createElement('link'); a.rel = 'apple-touch-icon'; a.href = '/img/apple-touch-icon.png'; document.head.appendChild(a); }
    } else { if (m) m.remove(); if (a) a.remove(); }
  }
  function start(on) {
    enabled = on; head(on);
    if (!sw) return;
    if (on) sw.register('/sw.js', { scope: '/' }).catch(function () { /* the site works without it */ });
    else {
      sw.getRegistrations().then(function (rs) { rs.forEach(function (r) { r.unregister(); }); }).catch(function () {});
      if (window.caches) caches.keys().then(function (ks) { ks.forEach(function (k) { if (k.indexOf('niko-') === 0) caches.delete(k); }); }).catch(function () {});
    }
    paint();
  }
  // a new version took over this page
  if (sw) sw.addEventListener('controllerchange', function () {
    if (hadController && enabled) note();
    hadController = true;
  });
  function note() {
    if (document.getElementById('pwaNew')) return;
    var d = document.createElement('div'); d.id = 'pwaNew'; d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:50%;bottom:76px;transform:translateX(-50%);z-index:9999;background:#0e3a73;color:#fff;padding:10px 14px;border-radius:12px;display:flex;gap:10px;align-items:center;box-shadow:0 6px 24px rgba(0,0,0,.25);font-size:.95rem;max-width:calc(100% - 24px)';
    d.innerHTML = '<span>' + (ne() ? 'नयाँ संस्करण आयो' : 'New version available') + '</span><button type="button" data-pwa="reload" style="background:#fff;color:#0e3a73;border:0;border-radius:8px;padding:6px 12px;font-weight:700;cursor:pointer">' + (ne() ? 'फेरि लोड' : 'Reload') + '</button><button type="button" data-pwa="close" aria-label="Close" style="background:none;border:0;color:#fff;font-size:1.2rem;cursor:pointer">×</button>';
    document.body.appendChild(d);
  }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; paint(); });
  window.addEventListener('appinstalled', function () { deferred = null; paint(); });

  function hintHTML() {
    if (deferred) return '<button type="button" class="btn sm" data-pwa="install">' + (ne() ? 'एप इन्स्टल गर्नुहोस्' : 'Install app') + '</button><span class="small muted">' + (ne() ? 'फोन वा कम्प्युटरमा एपजस्तै खोल्नुहोस् ।' : 'Open the hospital website like an app on this phone or computer.') + '</span>';
    if (ios) return '<span class="small">' + (ne() ? 'एप बनाउन: Safari मा सेयर (□↑) थिच्नुहोस्, अनि “Add to Home Screen” ।' : 'Install as an app: in Safari tap Share (□↑), then “Add to Home Screen”.') + '</span>';
    return '';
  }
  // the hint in the footer and on the dashboard Overview; drawn again when those parts are drawn again
  function paint() {
    var html = enabled && !standalone() ? hintHTML() : '';
    Array.prototype.forEach.call(document.querySelectorAll('.installHint'), function (el) { if (!html) el.remove(); else if (el.getAttribute('data-k') !== html.length + '') { el.innerHTML = html; el.setAttribute('data-k', html.length + ''); } });
    if (!html) return;
    var foot = document.querySelector('footer .base');
    if (foot && !foot.parentNode.querySelector('.installHint')) { var f = document.createElement('div'); f.className = 'installHint'; f.style.margin = '10px 0'; f.setAttribute('data-k', html.length + ''); f.innerHTML = html; foot.parentNode.insertBefore(f, foot); }
    var main = document.getElementById('dmain'), kp = main && main.querySelector('.kpis');
    if (kp && /^#\/dashboard\/?$/.test(location.hash) && !main.querySelector('.installHint')) { var d = document.createElement('div'); d.className = 'installHint card'; d.style.margin = '0 0 14px'; d.setAttribute('data-k', html.length + ''); d.innerHTML = html; kp.parentNode.insertBefore(d, kp.nextSibling); }
  }
  var t = null;
  new MutationObserver(function () { if (!enabled) return; clearTimeout(t); t = setTimeout(paint, 120); }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pwa]'); if (!b) return;
    var k = b.getAttribute('data-pwa');
    if (k === 'install' && deferred) { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; paint(); }); }
    else if (k === 'reload') location.reload();
    else if (k === 'close') { var n = document.getElementById('pwaNew'); if (n) n.remove(); }
  });
  function go() {
    fetch('/api/features', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (j) { start(!j.features || j.features.pwa !== false); }).catch(function () { /* offline: leave things as they are */ });
  }
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
}());
