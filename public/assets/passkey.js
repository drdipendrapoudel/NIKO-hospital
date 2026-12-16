/* NIKO Hospital — passkeys (fingerprint / face sign-in) for staff (feature "passkeys"). Loaded by index.html,
   counter.html and lab.html. Adds a "Use fingerprint" button under every staff sign-in form (index: the account
   sign-in, counter and lab: their own), and on the dashboard Settings a "Fingerprint / face sign-in" card to add,
   rename and remove passkeys. The password always keeps working. No inline scripts; nothing is stored here. */
(function () {
  'use strict';
  var NF = window.NikoFeatures;
  function on() { return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext) && (!NF || NF.on('passkeys')); }
  function b2u(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function u2b(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var bin = atob(s), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a.buffer; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function call(method, url, body) {
    return fetch(url, { method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'niko-app' }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not do that'); return j; }); }, function () { throw new Error('No connection — check the internet.'); });
  }
  function nice(er) { return er && er.name === 'NotAllowedError' ? 'Cancelled, or the fingerprint / face check did not finish.' : er && er.name === 'InvalidStateError' ? 'This device already has a passkey for your account.' : (er && er.message) || 'Could not use the passkey'; }

  function signIn() {
    return call('POST', '/api/acct/passkey/login/options').then(function (j) {
      var o = j.publicKey; o.challenge = u2b(o.challenge); o.allowCredentials = [];
      return navigator.credentials.get({ publicKey: o });
    }).then(function (c) {
      var r = c.response;
      return call('POST', '/api/acct/passkey/login', { id: c.id, clientDataJSON: b2u(r.clientDataJSON), authenticatorData: b2u(r.authenticatorData), signature: b2u(r.signature), userHandle: r.userHandle ? b2u(r.userHandle) : '' });
    });
  }
  function add(name) {
    return call('POST', '/api/acct/passkey/register/options').then(function (j) {
      var o = j.publicKey; o.challenge = u2b(o.challenge); o.user.id = u2b(o.user.id);
      o.excludeCredentials = (o.excludeCredentials || []).map(function (x) { return { type: 'public-key', id: u2b(x.id) }; });
      return navigator.credentials.create({ publicKey: o });
    }).then(function (c) {
      return call('POST', '/api/acct/passkey/register', { id: c.id, name: name, clientDataJSON: b2u(c.response.clientDataJSON), attestationObject: b2u(c.response.attestationObject) });
    });
  }

  // ---- "Use fingerprint" under the sign-in forms
  function decorate() {
    if (!on()) return;
    Array.prototype.forEach.call(document.querySelectorAll('form[data-pform=login], form[data-form=login]'), function (f) {
      if (f.querySelector('[data-pk=signin]')) return;
      var d = document.createElement('div'); d.className = 'pkrow';
      d.innerHTML = '<button type="button" class="btn ghost" data-pk="signin" style="width:100%;margin-top:8px">Use fingerprint / face · औँठाछाप</button><div class="small muted pkmsg" role="status" style="margin-top:4px"></div>';
      f.appendChild(d);
    });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pk]'); if (!b) return;
    var k = b.getAttribute('data-pk');
    if (k === 'signin') {
      var m = b.parentNode.querySelector('.pkmsg'); m.textContent = ''; b.disabled = true;
      signIn().then(function () {
        if (/\/(counter|lab)(\.html)?$/.test(location.pathname)) location.reload();
        else { location.hash = '#/dashboard'; location.reload(); }
      }).catch(function (er) { b.disabled = false; m.textContent = nice(er); });
    } else if (k === 'add') {
      var nm = document.querySelector('#pkCard input[name=pkname]'), mm = document.querySelector('#pkCard .pkmsg'); b.disabled = true; mm.textContent = '';
      add(nm ? nm.value : '').then(function (j) { b.disabled = false; drawList(j.passkeys); mm.textContent = 'Saved. Next time press “Use fingerprint / face” on the sign-in page.'; }).catch(function (er) { b.disabled = false; mm.textContent = nice(er); });
    } else if (k === 'rename') {
      var n2 = prompt('New name for this passkey (e.g. “My phone”)'); if (!n2) return;
      call('POST', '/api/acct/passkey/' + encodeURIComponent(b.getAttribute('data-id')) + '/rename', { name: n2 }).then(function (j) { drawList(j.passkeys); }).catch(function (er) { alert(er.message); });
    } else if (k === 'remove') {
      if (!confirm('Remove this passkey? That device will not sign you in any more.')) return;
      call('POST', '/api/acct/passkey/' + encodeURIComponent(b.getAttribute('data-id')) + '/remove', {}).then(function (j) { drawList(j.passkeys); }).catch(function (er) { alert(er.message); });
    }
  });

  // ---- Settings card (dashboard)
  function when(iso) { if (!iso) return '—'; var d = new Date(Date.parse(iso) + 345 * 60e3).toISOString(); return (window.NikoBS ? window.NikoBS.date(d.slice(0, 10), 'en') : d.slice(0, 10)) + ' ' + d.slice(11, 16); }
  function drawList(list) {
    var box = document.querySelector('#pkCard .pklist'); if (!box) return;
    box.innerHTML = list.length ? '<div class="table-wrap"><table><tbody>' + list.map(function (p) { return '<tr><td><b>' + esc(p.name) + '</b><div class="small muted">Added ' + esc(when(p.createdAt)) + ' · last used ' + esc(when(p.lastUsedAt)) + '</div></td><td style="white-space:nowrap"><button type="button" class="btn xs ghost" data-pk="rename" data-id="' + esc(p.id) + '">Rename</button> <button type="button" class="btn xs ghost" data-pk="remove" data-id="' + esc(p.id) + '">Remove</button></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">No passkeys yet.</p>';
  }
  function settingsCard() {
    var a = window.NIKO_ACCT, pw = document.querySelector('[data-pform=changepw]');
    if (!pw || document.getElementById('pkCard') || !a || !(a.seesAll || (a.type === 'staff' && a.status === 'active' && ['labclient', 'rider'].indexOf(a.staffRole) < 0))) return;
    if (!NF || NF.on('passkeys')) {
      var c = document.createElement('div'); c.className = 'card'; c.id = 'pkCard'; c.style.marginTop = '16px';
      c.innerHTML = '<h3 style="margin:0">Fingerprint / face sign-in · औँठाछाप</h3><p class="small muted">Sign in with the fingerprint, face or PIN of this phone or laptop (a “passkey”). Your password keeps working. Add one on each device you use.</p>' +
        (on() ? '<div class="p6row"><label class="f" style="flex:1;min-width:180px">Name<input name="pkname" maxlength="60" placeholder="My phone"></label><button type="button" class="btn sm" data-pk="add">Add this device</button></div>' : '<p class="small">This browser cannot make passkeys (it needs a secure https page and a recent browser).</p>') +
        '<div class="small pkmsg" role="status"></div><div class="pklist"><p class="small muted">Loading…</p></div>';
      pw.parentNode.insertBefore(c, pw.nextSibling);
      call('GET', '/api/acct/passkey').then(function (j) { drawList(j.passkeys); }).catch(function (er) { var l = c.querySelector('.pklist'); if (l) l.textContent = er.message; });
    }
  }
  var t = null;
  new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { decorate(); settingsCard(); }, 60); }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', function () { decorate(); settingsCard(); });
  window.NikoPasskey = { signIn: signIn, add: add, on: on };
}());
