/* NIKO Hospital — lab portal, part 5: reports carried over from MediMaster (feature "labArchive").
   "Old reports" lists every report copied from the lab's MediMaster software (read only), searchable by name, phone,
   bill no., patient id or test; a report opens with its results and prints on our letterhead. The lab admin sees the
   sync: how many reports, the last copy, and the sync key for the copy script (tools/medimaster-sync.js). */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, esc = L.esc, opt = L.opt, api = L.api, flash = L.flash, fail = L.fail, has = L.has, chip = L.chip;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  var on = function () { return !NF || NF.on('labArchive'); };
  var lab = function () { return S.me && S.me.lab; };
  var M = { q: '', from: '', to: '', status: '', page: 0 };
  L.NAV.push({ k: 'mm', label: 'Old reports', show: function () { return lab() && on(); } });

  function day(d) { return d ? String(d).slice(0, 10) : ''; }
  function ageSex(r) { return [r.age ? r.age + (r.ageType ? ' ' + r.ageType.charAt(0) : '') : '', r.sex ? r.sex.charAt(0) : ''].filter(Boolean).join('/'); }
  function range(t) { return t.low && t.high ? t.low + ' - ' + t.high : t.low || t.high || ''; }
  function stChip(s) { return chip(s === 'completed' || s === 'dispatched' ? 'verified' : s === 'cancelled' ? 'cancelled' : 'pending', s || '—'); }

  V.mm = function (parts) {
    if (parts && parts[0]) return V.mmOne(parts[0]);
    L.loading();
    var qs = '?q=' + encodeURIComponent(M.q) + '&from=' + M.from + '&to=' + M.to + '&status=' + M.status + '&page=' + M.page;
    Promise.all([api('GET', '/api/l/mm/status'), api('GET', '/api/l/mm/reports' + qs)]).then(function (r) {
      var st = r[0], d = r[1];
      var pages = Math.ceil(d.total / d.size);
      L.app('<h1>Old reports <span class="small muted">from MediMaster, read only</span></h1>' +
        '<div class="card"><form class="row" data-form="mm-find" style="gap:8px;flex-wrap:wrap"><input class="inp" name="q" value="' + esc(M.q) + '" placeholder="Name, phone, bill no. (NA/01079/B), patient id or test" style="flex:1;min-width:240px" autofocus>' +
        '<input type="date" class="inp" name="from" value="' + esc(M.from) + '" style="max-width:170px" title="From (AD)"><input type="date" class="inp" name="to" value="' + esc(M.to) + '" style="max-width:170px" title="To (AD)">' +
        '<select class="inp" name="status" style="width:auto">' + opt('', 'Any status', M.status) + opt('completed', 'Completed', M.status) + opt('dispatched', 'Dispatched', M.status) + opt('pending', 'Pending', M.status) + opt('cancelled', 'Cancelled', M.status) + '</select>' +
        '<button class="btn blue" type="submit">Search</button></form>' +
        '<p class="small muted" style="margin:8px 0 0">' + st.total + ' reports copied' + (st.first ? ' · ' + esc(day(st.first)) + ' to ' + esc(day(st.last)) : '') + (st.sync && st.sync.at ? ' · last copy ' + esc(L.when(st.sync.at)) + ' (' + (st.sync.added || 0) + ' new, ' + (st.sync.updated || 0) + ' changed)' : ' · not copied yet') + '</p></div>' +
        '<div class="card"><div class="tw"><table class="t"><tr><th>Date</th><th>Bill no.</th><th>Patient</th><th>Phone</th><th>Tests</th><th>Referred by</th><th>Status</th></tr>' +
        (d.list.length ? d.list.map(function (x) {
          return '<tr data-go="mm/' + esc(x.id) + '" style="cursor:pointer"><td class="small">' + esc(day(x.date)) + (x.miti ? '<br><span class="muted">' + esc(x.miti) + ' BS</span>' : '') + '</td><td class="mono">' + esc(x.billNo) + '</td><td><b>' + esc(x.name) + '</b><br><span class="small muted">' + esc(ageSex(x)) + (x.patientCode ? ' · ' + esc(x.patientCode) : '') + '</span></td><td class="small">' + esc(x.mobile) + '</td><td class="small">' + esc(x.groups || '') + ' (' + x.tests + (x.flagged ? ', <b class="flag H">' + x.flagged + ' flagged</b>' : '') + ')</td><td class="small">' + esc(x.referredBy || x.client || '') + '</td><td>' + stChip(x.status) + '</td></tr>';
        }).join('') : '<tr><td colspan="7" class="muted">' + (st.total ? 'No report matches.' : 'Nothing copied yet. The lab admin starts the copy below.') + '</td></tr>') + '</table></div>' +
        (pages > 1 ? '<div class="row" style="margin-top:8px">' + (M.page > 0 ? '<button class="btn sm ghost" type="button" data-a="mm-page" data-p="' + (M.page - 1) + '">← Newer</button>' : '') + '<span class="small muted">Page ' + (M.page + 1) + ' of ' + pages + ' · ' + d.total + ' reports</span>' + (M.page + 1 < pages ? '<button class="btn sm ghost" type="button" data-a="mm-page" data-p="' + (M.page + 1) + '">Older →</button>' : '') + '</div>' : '') + '</div>' +
        (st.canAdmin ? agentCard(st) + syncCard(st) : ''));
    }).catch(fail($('#app')));
  };
  function agentCard(st) {
    var a = st.agent || {}, c = a.cfg || {}, seen = a.seen;
    var mins = seen ? Math.round((Date.now() - Date.parse(seen.at)) / 60000) : null;
    var state = !seen ? '<b>Not seen yet.</b> Install the extension on the lab computer.'
      : (mins > Math.max(5, 3 * (c.everyMin || 1)) ? '<b class="flag H">Last seen ' + esc(L.when(seen.at)) + '.</b> Is the lab computer on, with Chrome open?' : 'Last seen ' + esc(L.when(seen.at))) +
        ' · version ' + esc(seen.version || '?') + (seen.version && c.version && seen.version !== c.version ? ' (newest is ' + esc(c.version) + ')' : '') + ' · ' + (seen.ok ? '' : '<b class="flag H">Problem:</b> ') + esc(seen.text || '');
    return '<div class="card"><h2>Lab PC sync (Chrome extension)</h2>' +
      '<p class="small">The extension on the lab computer reads MediMaster in the background and sends each finished report here. Its settings come from this card, so you can change them from anywhere.</p>' +
      '<p class="small">' + state + '</p>' + agentsTable(a, c) +
      '<form class="row" data-form="mm-agent" style="gap:10px;flex-wrap:wrap;align-items:flex-end">' +
      '<label class="small"><input type="checkbox" name="on"' + (c.on !== false ? ' checked' : '') + '> Sync on</label>' +
      '<label class="small">Check every (minutes)<br><input class="inp" type="number" name="everyMin" min="1" max="60" value="' + esc(c.everyMin || 1) + '" style="width:90px"></label>' +
      '<label class="small">Re-check edits from the last (days)<br><input class="inp" type="number" name="resendDays" min="0" max="60" value="' + esc(c.resendDays != null ? c.resendDays : 3) + '" style="width:90px"></label>' +
      '<label class="small" style="flex:1;min-width:200px">Message shown in the extension<br><input class="inp" name="note" maxlength="300" value="' + esc(c.note || '') + '"></label>' +
      '<button class="btn">Save</button></form>' +
      '<p class="small" style="margin-top:10px"><button class="btn sm ghost" type="button" data-a="mm-agent-resend">Send every bill again</button> <span class="muted">The extension reads every MediMaster bill once more (' + esc(c.resendRows || 100) + ' a minute) and refreshes the copies here, e.g. who signed them.' + (c.resendAllAt ? ' Last asked ' + esc(L.when(c.resendAllAt)) + '.' : '') + '</span></p></div>';
  }
  A['mm-agent-resend'] = function () {
    if (!confirm('Send every MediMaster bill again? It runs in the background on the lab computer.')) return;
    api('POST', '/api/l/mm/agent', { resendAll: true }).then(function () { flash('Asked. The lab computer starts within a minute.'); V.mm([]); }).catch(fail($('#app')));
  };
  // every computer running the extension (one row per installation; versions before 1.5 show as one "old version" row)
  function ago(iso) {
    if (!iso) return '';
    var m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    var rel = m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago';
    return rel + ' <span class="muted">(' + esc(L.when(iso)) + ')</span>';
  }
  function agentsTable(a, c) {
    var list = a.agents || [];
    var head = '<h3 style="margin:14px 0 6px">Computers running the extension</h3>';
    if (!list.length) return head + '<p class="small muted">None has checked in yet. Version 1.5 and newer show here by computer name.</p>';
    return head + '<div class="tw"><table class="t mm-agents"><tr><th>Computer</th><th>Version</th><th>Last check-in</th><th>MediMaster</th><th>Last copy</th><th>Last error</th><th></th></tr>' +
      list.map(function (x) {
        var lc = x.lastCopy, mm = x.mm;
        var signed = x.state === 'signedout' || (mm && mm.signedIn === false) ? chip('bad', 'Signed out') : mm && mm.signedIn ? chip('ok', 'Signed in') : '<span class="muted">—</span>';
        return '<tr data-agent="' + esc(x.id) + '"><td><b>' + esc(x.name || 'Unnamed') + '</b>' + (x.legacy ? '' : '<br><span class="small muted mono">' + esc(String(x.id).slice(0, 8)) + '</span>') + (x.chrome ? '<br><span class="small muted">Chrome ' + esc(x.chrome) + '</span>' : '') + '</td>' +
          '<td>' + esc(x.version || '?') + (x.updateNeeded ? ' ' + chip('bad', 'update needed') : '') + '</td>' +
          '<td class="small">' + (x.stale ? '<b class="flag H">' + ago(x.lastSeen) + '</b>' : ago(x.lastSeen)) + '<br>' + (x.ok ? '<span class="muted">' + esc(x.text || '') + '</span>' : '<b class="flag H">' + esc(x.text || 'Problem') + '</b>') + '</td>' +
          '<td class="small">' + signed + (mm && mm.origin ? '<br><span class="muted">' + esc(String(mm.origin).replace(/^https?:\/\//, '')) + '</span>' : '') + '</td>' +
          '<td class="small">' + (lc ? ago(lc.at) + '<br>' + (lc.added || 0) + ' new, ' + (lc.updated || 0) + ' changed' + (lc.doctors || lc.patients ? ' · doctors ' + (lc.doctors || 0) + ', patients ' + (lc.patients || 0) : '') : '<span class="muted">—</span>') + (x.lastOk ? '<br><span class="muted">last good check ' + ago(x.lastOk) + '</span>' : '') + '</td>' +
          '<td class="small">' + (x.lastError ? ago(x.lastError.at) + '<br>' + esc(x.lastError.text || '') : '<span class="muted">—</span>') + '</td>' +
          '<td class="small" style="white-space:nowrap">' + (x.legacy ? '' : '<button class="btn sm" type="button" data-a="mm-agent-reload" data-id="' + esc(x.id) + '">Reload extension</button>' + (x.reloadPending ? '<br><span class="muted">reload asked, waiting…</span>' : '')) +
          (x.stale || x.legacy ? ' <button class="btn sm ghost" type="button" data-a="mm-agent-forget" data-id="' + esc(x.id) + '">Forget</button>' : '') + '</td></tr>';
      }).join('') + '</table></div>' +
      '<p class="small muted">A computer is late after ' + esc(a.staleMin || 10) + ' minutes without a check-in. To update one, replace its extension folder with the new one: version 1.5 and newer reload themselves within minutes (or press “Reload extension”). ' +
      'Newest version: ' + esc(c.version || '?') + '.</p>';
  }
  A['mm-agent-reload'] = function (el) {
    api('POST', '/api/l/mm/agent/reload', { id: el.getAttribute('data-id') }).then(function () { flash('Asked. That computer reloads the extension at its next check (within a minute or two).'); V.mm([]); }).catch(fail($('#app')));
  };
  A['mm-agent-forget'] = function (el) {
    if (!confirm('Remove this computer from the list? It shows again if it checks in.')) return;
    api('POST', '/api/l/mm/agent/forget', { id: el.getAttribute('data-id') }).then(function () { V.mm([]); }).catch(fail($('#app')));
  };
  F['mm-agent'] = function (f) {
    api('POST', '/api/l/mm/agent', { on: f.on.checked, everyMin: +f.everyMin.value, resendDays: +f.resendDays.value, note: f.note.value }).then(function () { flash('Saved. The lab computer picks it up within a minute.'); V.mm([]); }).catch(fail($('#app')));
  };
  function syncCard(st) {
    return '<div class="card"><h2>Copy from MediMaster</h2>' +
      '<p class="small">The copy runs in the lab computer’s browser, in a tab where MediMaster is signed in. It only <b>reads</b> MediMaster: nothing there is changed. Each run copies new and changed reports; running it again is safe.</p>' +
      '<ol class="small"><li>Stay signed in here (lab admin, Director or owner).</li><li>On the same computer, open MediMaster in Chrome and sign in.</li><li>Press F12 → Console, paste the <a href="/tools/medimaster-sync.js" target="_blank" rel="noopener">copy script</a>, press Enter, then type <span class="mono">NikoMMSync()</span> and press Enter. A NIKO “Copy reports” tab opens and fills (allow pop-ups if Chrome asks).</li><li>Another computer without a NIKO sign-in can use a sync key instead: <span class="mono">NikoMMSync({ key: \'…\' })</span>.</li></ol>' +
      '<p class="small">Sync key: ' + (st.key ? 'made ' + esc(L.when(st.key.at)) + ' by ' + esc(st.key.by) : '<b>none yet</b>') + '</p>' +
      '<div class="row"><button class="btn" type="button" data-a="mm-key">' + (st.key ? 'Make a new sync key' : 'Make the sync key') + '</button><a class="btn ghost" href="/tools/medimaster-sync.js" target="_blank" rel="noopener">Copy script</a></div><div id="mmKey"></div></div>';
  }
  F['mm-find'] = function (f) { M.q = f.q.value.trim(); M.from = f.from.value; M.to = f.to.value; M.status = f.status.value; M.page = 0; V.mm([]); };
  A['mm-page'] = function (el) { M.page = +el.getAttribute('data-p') || 0; V.mm([]); };
  A['mm-key'] = function () {
    if (!confirm('Make a new sync key? The old key stops working.')) return;
    api('POST', '/api/l/mm/key', {}).then(function (r) {
      $('#mmKey').innerHTML = '<div class="alert ok" style="margin-top:10px">New sync key (copy it now; it is not shown again):<br><span class="mono" style="user-select:all;word-break:break-all">' + esc(r.key) + '</span></div>';
    }).catch(fail($('#mmKey')));
  };

  V.mmOne = function (id) {
    L.loading();
    api('GET', '/api/l/mm/reports/' + encodeURIComponent(id)).then(function (r) {
      var dept = null, rows = r.tests.filter(function (t) { return t.print !== false && (t.finding || t.comment || t.header); }).map(function (t) {
        var h = '';
        if ((t.dept || '') !== dept) { dept = t.dept || ''; if (dept) h += '<tr><th colspan="5" style="background:#eef3fa">' + esc(dept) + '</th></tr>'; }
        if (t.header && !t.finding) return h + '<tr><td colspan="5"><b>' + esc(t.test) + '</b></td></tr>';
        var long = String(t.finding).length > 60;
        return h + '<tr><td>' + esc(t.test) + (t.detail && t.detail !== t.test ? '<br><span class="small muted">' + esc(t.detail) + '</span>' : '') + '</td>' +
          (long ? '<td colspan="4" style="white-space:pre-wrap">' + esc(t.finding) + '</td>' : '<td><b class="' + (t.flag ? 'flag H' : '') + '">' + esc(t.finding) + '</b></td><td>' + esc(t.flag) + '</td><td>' + esc(t.unit) + '</td><td class="small">' + esc(range(t)) + '</td>') + '</tr>' +
          (t.comment && t.comment !== t.finding ? '<tr><td></td><td colspan="4" class="small" style="white-space:pre-wrap">' + esc(String(t.comment).replace(/<[^>]+>/g, ' ')) + '</td></tr>' : '');
      }).join('');
      L.app('<div class="row" style="justify-content:space-between"><h1 style="margin:0">' + esc(r.name) + ' <span class="small muted">' + esc(ageSex(r)) + '</span></h1><span class="row"><a class="btn blue" href="/api/l/mm/reports/' + esc(r.id) + '/pdf" data-design-link="/api/l/mm/reports/' + esc(r.id) + '/pdf" target="_blank" rel="noopener">Print / PDF</a>' + (L.H && L.H.designSelect ? L.H.designSelect() : '') + '<button class="btn ghost" type="button" data-go="inv">← Investigation</button><button class="btn ghost" type="button" data-go="mm">Old reports</button></span></div>' +
        // a bill still pending in MediMaster: say so, and offer to type it here (lab10.js "Enter results in NIKO")
        (r.status === 'pending' || !r.status ? '<div class="alert warn">This bill is MediMaster’s copy and is not approved there yet, so Print shows it without results. Enter the results in MediMaster, or <button class="btn sm" type="button" data-go="mmniko/' + esc(r.id) + '">✎ Enter results in NIKO</button> to type, approve and print them here.</div>' : '') +
        '<div class="card"><div class="grid2 small">' +
        [['Bill no.', r.billNo], ['Lab no.', r.labNo], ['MediMaster patient', r.patientCode], ['Phone', r.mobile], ['Address', r.address], ['Referred by', r.referredBy], ['Client', r.client], ['Date', day(r.date) + (r.miti ? ' (' + r.miti + ' BS)' : '') + (r.time ? ' ' + r.time : '')], ['Status', r.status], ['Signed by', r.approvers.map(function (a) { return a.name + (a.designation ? ' (' + a.designation + ')' : ''); }).join(', ')]]
          .filter(function (x) { return x[1]; }).map(function (x) { return '<div><span class="muted">' + esc(x[0]) + ':</span> ' + esc(x[1]) + '</div>'; }).join('') + '</div>' + (r.remarks ? '<p class="small">' + esc(r.remarks) + '</p>' : '') + '</div>' +
        '<div class="card"><div class="tw"><table class="t"><tr><th>Test</th><th>Result</th><th>Flag</th><th>Unit</th><th>Reference range</th></tr>' + (rows || '<tr><td colspan="5" class="muted">No results were entered for this bill.</td></tr>') + '</table></div></div>' +
        (r.others && r.others.length ? '<div class="card"><h2>Other reports of this patient</h2><div class="tw"><table class="t">' + r.others.map(function (x) { return '<tr data-go="mm/' + esc(x.id) + '" style="cursor:pointer"><td class="small">' + esc(day(x.date)) + '</td><td class="mono">' + esc(x.billNo) + '</td><td class="small">' + esc(x.groups || '') + '</td><td>' + stChip(x.status) + '</td></tr>'; }).join('') + '</table></div></div>' : ''));
    }).catch(fail($('#app')));
  };
}());
