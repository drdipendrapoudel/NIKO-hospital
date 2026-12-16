/* NIKO Hospital — "Call next" for the waiting-hall screen (feature "queue"), on the counter desk (a button on each
   doctor / service of Today, data-a="call-next" data-k="d:<doctor>" or "s:<service>") and on the OPD page (one
   floating button for the signed-in doctor's own queue). It only changes the number on the screen, never a visit. */
(function () {
  'use strict';
  var NF = window.NikoFeatures;
  function on() { return !NF || NF.on('queue'); }
  function post(key, again) {
    return fetch('/api/q/call', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'niko-app' }, body: JSON.stringify({ key: key, again: !!again }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not call'); return j; }); });
  }
  function note(el, text, bad) {
    var n = document.createElement('span'); n.className = 'qcallmsg'; n.setAttribute('role', 'status');
    n.style.cssText = 'margin-left:8px;font-weight:800;color:' + (bad ? '#b42318' : '#17603a');
    n.textContent = text; var old = el.parentNode.querySelector('.qcallmsg'); if (old) old.remove(); el.after(n);
    setTimeout(function () { n.remove(); }, 6000);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-a=call-next]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    b.disabled = true;
    post(b.getAttribute('data-k'), b.hasAttribute('data-again')).then(function (j) { b.disabled = false; note(b, 'Now calling #' + j.token + (j.queue && j.queue.waiting ? ' · ' + j.queue.waiting + ' waiting' : '')); })
      .catch(function (er) { b.disabled = false; note(b, er.message, true); });
  }, true);
  // the OPD page: one button for my own queue
  if (/\/opd(\.html)?$/.test(location.pathname)) {
    // ask only when signed in with a website account and the queue is switched on (no 401 / 403 noise otherwise)
    var get = function (u) { return fetch(u, { credentials: 'same-origin', headers: { 'X-Requested-With': 'niko-app' } }).then(function (r) { return r.ok ? r.json() : null; }); };
    Promise.all([get('/api/acct/me'), get('/api/features')]).then(function (x) {
      var a = x[0] && x[0].account, f = (x[1] && x[1].features) || {};
      if (!a || f.queue === false || !(a.seesAll || (a.type === 'staff' && a.status === 'active' && ['doctor', 'counter', 'nursing', 'management'].indexOf(a.staffRole) >= 0))) return null;
      return get('/api/q/today');
    }).then(function (j) {
      if (!j || !j.mine || !on()) return;
      var box = document.createElement('div');
      box.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:9000;background:#fff;border:1px solid #c9d5e6;border-radius:12px;padding:8px 10px;box-shadow:0 4px 16px rgba(0,0,0,.15);font:14px Arial,sans-serif;display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:calc(100% - 28px)';
      box.innerHTML = '<button type="button" data-a="call-next" style="background:#0e3a73;color:#fff;border:0;border-radius:8px;padding:8px 12px;font-weight:700;cursor:pointer">Call next</button><button type="button" data-a="call-next" data-again style="background:#fff;color:#0e3a73;border:1px solid #0e3a73;border-radius:8px;padding:8px 10px;cursor:pointer">Call again</button>';
      Array.prototype.forEach.call(box.querySelectorAll('button'), function (x) { x.setAttribute('data-k', j.mine); });
      document.body.appendChild(box);
    }).catch(function () { /* no queue button */ });
  }
}());
