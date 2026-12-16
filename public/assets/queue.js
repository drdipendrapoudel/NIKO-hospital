/* NIKO Hospital — waiting-hall queue screen (queue.html). Opened with /queue.html#k=<screen key> made by the Director;
   the key goes in a header, never in the address sent to the server. Read-only: refreshes every 5 seconds, shows each
   doctor / service with the token now being served and the next ones (no names; initials only if the Director allows),
   plays a chime and reads the number aloud (English and Nepali) when it changes, once sound is switched on with a tap. */
(function () {
  'use strict';
  var key = (/[#&]k=([A-Za-z0-9_-]{20,80})/.exec(location.hash) || [])[1] || '';
  try { if (key) sessionStorage.setItem('qk', key); else key = sessionStorage.getItem('qk') || ''; } catch (_) { /* private mode */ }
  if (location.hash) history.replaceState(null, '', location.pathname); // the key does not stay on screen
  var last = {}, first = true, dead = false, sound = false, data = null, NE = '०१२३४५६७८९';
  function $(s) { return document.querySelector(s); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ne(n) { return String(n).replace(/\d/g, function (d) { return NE[d]; }); }
  function msg(t) { var m = $('#msg'); m.hidden = !t; m.textContent = t || ''; }
  function clock() {
    var d = new Date(Date.now() + 345 * 60e3), hh = ('0' + d.getUTCHours()).slice(-2), mm = ('0' + d.getUTCMinutes()).slice(-2), ymd = d.toISOString().slice(0, 10);
    $('#clock').innerHTML = esc(hh + ':' + mm) + '<small>' + esc(window.NikoBS ? window.NikoBS.date(ymd, 'en') : ymd) + '</small>';
  }
  function chime() {
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var ctx = chime.ctx || (chime.ctx = new C()), t = ctx.currentTime;
      [880, 660].forEach(function (f, i) { var o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.0001, t + i * 0.45); g.gain.exponentialRampToValueAtTime(0.3, t + i * 0.45 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.45 + 0.4); o.start(t + i * 0.45); o.stop(t + i * 0.45 + 0.42); });
    } catch (_) { /* no sound */ }
  }
  function say(q) {
    if (!window.speechSynthesis) return;
    var u1 = new SpeechSynthesisUtterance('Token number ' + q.now.token + ', ' + q.name); u1.lang = 'en-IN'; u1.rate = 0.9;
    var u2 = new SpeechSynthesisUtterance('टोकन नम्बर ' + q.now.token); u2.lang = 'hi-IN'; u2.rate = 0.9;
    window.speechSynthesis.speak(u1); window.speechSynthesis.speak(u2);
  }
  function draw() {
    var j = data, changed = [];
    $('#hname').innerHTML = esc(j.hospital.en) + '<small>' + esc(j.hospital.ne) + ' · Now serving · अहिलेको पालो</small>';
    j.queues.forEach(function (q) { var t = q.now ? q.now.token + '@' + q.now.at : ''; if (!first && t && last[q.key] !== t) changed.push(q); last[q.key] = t; });
    $('#board').innerHTML = j.queues.length ? j.queues.map(function (q) {
      return '<section class="q"><h2>' + esc(q.name) + (q.nameNe ? ' · ' + esc(q.nameNe) : '') + (q.dept || q.room ? ' <small>' + esc([q.dept, q.room].filter(Boolean).join(' · ')) + '</small>' : '') + '</h2>' +
        '<div><span class="lbl">Now · अहिले</span><div class="now' + (changed.indexOf(q) >= 0 ? ' flash' : '') + '">' + (q.now ? esc(q.now.token) + ' <span style="font-size:4vh;color:#4b5f80">' + esc(ne(q.now.token)) + '</span>' : '—') + '</div>' + (q.now && q.now.initials ? '<span class="ini">' + esc(q.now.initials) + '</span>' : '') + '</div>' +
        '<div style="text-align:right"><span class="lbl">Next · अर्को</span><div class="next">' + (q.next.length ? q.next.map(function (n) { return '<b>' + esc(n.token) + (n.initials ? '<span class="ini">' + esc(n.initials) + '</span>' : '') + '</b>'; }).join('') : '<span class="lbl">—</span>') + '</div>' + (q.waiting > q.next.length ? '<span class="lbl">' + q.waiting + ' waiting · पर्खिरहेका</span>' : '') + '</div></section>';
    }).join('') : '<p class="empty">No tokens yet today · आज अहिलेसम्म टोकन छैन</p>';
    first = false;
    if (sound && changed.length) { if (j.settings.chime) chime(); if (j.settings.speech) setTimeout(function () { changed.forEach(say); }, 900); }
  }
  function load() {
    if (dead) return; // a refused key is not tried again (reload the page with a new link)
    if (!key) { msg('This screen needs its link from the Director (Dashboard → Waiting-hall screens). · सञ्चालकबाट स्क्रिन लिङ्क लिनुहोस् ।'); return; }
    fetch('/api/q/board', { headers: { 'X-Display-Key': key }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Not available'); e.status = r.status; throw e; } return j; });
    }).then(function (j) { msg(''); data = j; draw(); $('#sound').hidden = sound || !(j.settings.chime || j.settings.speech); })
      .catch(function (e) { if (e.status === 401 || e.status === 403 || e.status === 404) { dead = true; msg(e.message); try { sessionStorage.removeItem('qk'); } catch (_) { /* nothing */ } } });
  }
  $('#sound').addEventListener('click', function () { sound = true; this.hidden = true; chime(); });
  clock(); setInterval(clock, 15000);
  load(); setInterval(load, 5000);
}());
