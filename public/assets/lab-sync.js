/* NIKO Hospital — the receiving end of the MediMaster copy (lab-sync.html).
   MediMaster's tab opens this page and sends reports with postMessage; this page saves them with the signed-in lab
   admin's own session (POST /api/l/mm/import). Only messages from MediMaster (medimastererp.com or app.medimastererp.com) are accepted, and only
   while the person here is signed in as lab admin, Director or owner. No sync key is needed this way. */
(function () {
  'use strict';
  var MMS = ['https://medimastererp.com', 'https://app.medimastererp.com'];
  var st = document.getElementById('st'), log = document.getElementById('log');
  var ok = false, total = 0, got = 0;
  function show(html) { st.innerHTML = html; }
  function line(t) { log.textContent = (t + '\n' + log.textContent).slice(0, 4000); }
  fetch('/api/l/mm/status', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json().then(function (j) { return { r: r, j: j }; }); }).then(function (x) {
    if (x.r.status === 401) return show('<div class="alert err">Please sign in first: open <a href="/lab.html" target="_blank" rel="noopener">the lab portal</a>, sign in, then press the copy button in MediMaster again.</div>');
    if (!x.r.ok || !x.j.canAdmin) return show('<div class="alert err">Only the lab admin, the Director or the owner can copy reports.</div>');
    ok = true; total = x.j.total;
    show('<p><b>Ready.</b> NIKO has ' + total + ' old reports. Waiting for MediMaster…</p>');
    if (window.opener) { MMS.forEach(function (o) { try { window.opener.postMessage({ mmBridgeReady: true }, o); } catch (e) { /* the opener may be another site */ } }); }
  }).catch(function () { show('<div class="alert err">No connection.</div>'); });
  window.addEventListener('message', function (e) {
    if (MMS.indexOf(e.origin) < 0 || !e.data || !e.data.mm) return;
    var d = e.data, reply = function (out) { e.source.postMessage({ mmReply: d.id, out: out }, e.origin); };
    if (!ok) return reply({ error: 'Not signed in as lab admin on the NIKO tab' });
    if (d.mm === 'hello') return reply({ ok: true, total: total });
    if (d.mm === 'since') {
      fetch('/api/l/mm/since', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); }).then(reply, function (er) { reply({ error: String(er) }); });
      return;
    }
    if (d.mm === 'batch' && Array.isArray(d.reports)) {
      fetch('/api/l/mm/import', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'niko-app' }, body: JSON.stringify({ reports: d.reports }) })
        .then(function (r) { return r.json().then(function (j) { return r.ok ? j : { error: j.error || ('Error ' + r.status) }; }); })
        .then(function (j) {
          if (!j.error) { got += d.reports.length; show('<p><b>Copying…</b> ' + got + ' received · NIKO now has ' + j.total + ' old reports.</p>'); line(new Date().toLocaleTimeString() + '  +' + j.added + ' new, ' + j.updated + ' changed'); }
          else line('Error: ' + j.error);
          reply(j);
        }, function (er) { line('Error: ' + er); reply({ error: String(er) }); });
      return;
    }
    if (d.mm === 'done') { show('<div class="alert ok">Done. ' + esc(d.text || '') + ' <a href="/lab.html#mm">Open Old reports</a></div>'); reply({ ok: true }); }
  });
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
}());
