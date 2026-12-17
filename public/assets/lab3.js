/* NIKO Hospital — lab portal, part 3: client centres (rate lists, accounts, statements, invoices, receipts), pickups
   and riders, batch inward, outsourcing, commission, QC (Levey-Jennings, Westgard), stock and equipment, NC and
   temperature logs, MIS reports; and the two limited desks: the client centre's desk and the rider's phone view. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, esc = L.esc, opt = L.opt, api = L.api, money = L.money, flash = L.flash, fail = L.fail, has = L.has, chip = L.chip, when = L.when, bs = L.bs;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  var lab = function () { return S.me && S.me.lab; };
  var admin = function () { return has('lab-admin'); };
  L.NAV.push({ k: 'clients', label: 'Clients', show: function () { return lab() && (has('reception') || admin()); } }, { k: 'pickups', label: 'Pickups', show: lab },
    { k: 'outsource', label: 'Outsource', show: lab }, { k: 'qc', label: 'QC & logs', show: lab }, { k: 'stock', label: 'Stock', show: lab },
    { k: 'mis', label: 'Reports', show: function () { return lab() && (admin() || has('verifier') || has('reception')); } },
    { k: 'cdesk', label: 'My centre', show: function () { return !!(S.me && S.me.client); } }, { k: 'rider', label: 'My pickups', show: function () { return !!(S.me && S.me.rider); } });
  function stageChip(s) { return chip({ requested: 'requested', assigned: 'assigned', reached: 'reached', collected: 'collected', received: 'received', reported: 'verified', cancelled: 'cancelled' }[s] || s, s); }
  function dateBox(id, v) { return '<input type="date" class="inp" id="' + id + '" value="' + esc(v || '') + '" style="max-width:190px">'; }
  function ago(days) { return new Date(Date.parse(S.me.today) - days * 864e5).toISOString().slice(0, 10); }
  function table(head, rows) { return '<div class="tw"><table class="t"><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr>' + rows.join('') + '</table></div>'; }
  function tr(cells) { return '<tr>' + cells.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }

  // ---------------------------------------------------------------- clients
  V.clients = function (parts) {
    L.loading();
    api('GET', '/api/l/clients').then(function (list) {
      S.clients = list; var c = list.filter(function (x) { return x.id === parts[0]; })[0];
      if (parts[0] === 'new' || c) return clientEdit(c || { name: '', type: 'centre', ratePct: 0, creditLimit: 0, creditDays: 30, rates: {}, partnerRates: {}, accounts: [], active: true, reportHeader: false });
      var mos = []; list.forEach(function (x) { if (x.marketingOfficer && mos.indexOf(x.marketingOfficer) < 0) mos.push(x.marketingOfficer); }); mos.sort();
      var mo = S.filt.clmo || '', shown = list.filter(function (x) { return !mo || x.marketingOfficer === mo; });
      L.app('<h1>Clients, centres and partner labs</h1><div class="card"><div class="row">' + (admin() ? '<button class="btn" type="button" data-go="clients/new">+ New client</button>' : '') +
        (mos.length ? '<select class="inp" data-c="clmo" style="max-width:240px" aria-label="Marketing officer">' + opt('', 'Every marketing officer', mo) + mos.map(function (m) { return opt(m, m, mo); }).join('') + '</select>' : '') + '</div>' +
        (admin() ? '<details class="l12-imp" style="margin:8px 0"><summary><b>Import clients from Excel / CSV</b></summary><p class="small">In Excel: File → Save as → <b>CSV</b>. The first row names the columns: <span class="mono">Code, Name, Type, Contact, Phone, Email, Address, PAN, % off, Commission %, Credit limit, Credit days, Marketing officer</span> (only Name is needed). A row with a code we have updates that client; rate lists are not changed. <a href="/api/l/clients/import-template.csv">Download the current list as a template</a>.</p>' +
          '<input type="file" class="inp" accept=".csv,text/csv,.txt" data-c="climp" aria-label="CSV file of clients"><div id="climsg"></div><div id="climp"></div></details>' : '') +
        table(['Code', 'Name', 'Type', 'Rate', 'Commission', 'Marketing officer', 'Credit limit', 'Dues', 'Unbilled', 'Accounts'], shown.map(function (x) { return '<tr data-go="clients/' + esc(x.id) + '" style="cursor:pointer" class="' + (x.active ? '' : 'dim') + '"><td class="mono">' + esc(x.code) + '</td><td><b>' + esc(x.name) + '</b><br><span class="small muted">' + esc(x.contact || '') + ' ' + esc(x.phone || '') + '</span></td><td>' + esc(x.type) + '</td><td>' + (x.ratePct ? x.ratePct + '% off' : '') + (Object.keys(x.rates).length ? ' · ' + Object.keys(x.rates).length + ' own rates' : '') + '</td><td>' + (x.commissionPct ? x.commissionPct + '%' : '') + '</td><td class="small">' + esc(x.marketingOfficer || '') + '</td><td>' + (x.creditLimit ? money(x.creditLimit) : '—') + '</td><td class="' + (x.creditLimit && x.due > x.creditLimit ? 'over' : '') + '">' + money(x.due) + '</td><td>' + money(x.unbilled) + '</td><td>' + x.accounts.length + '</td></tr>'; })) + '</div>');
    }).catch(fail($('#app')));
  };
  function clientEdit(c) {
    S.cl = c; var ro = !admin();
    var f = function (l, k, extra) { return '<label class="f">' + l + '<input class="inp" data-cl="' + k + '" value="' + esc(c[k] == null ? '' : c[k]) + '"' + (extra || '') + '></label>'; };
    var rates = Object.keys(c.rates || {}).map(function (k) { return k + '=' + c.rates[k]; }).join('\n'), prates = Object.keys(c.partnerRates || {}).map(function (k) { return k + '=' + c.partnerRates[k]; }).join('\n');
    L.app('<h1>' + esc(c.id ? c.name : 'New client') + '</h1><div class="split"><div><div class="card"><div class="grid g3">' + f('Name', 'name') + f('Code', 'code') + '<label class="f">Type<select class="inp" data-cl="type">' + ['centre', 'clinic', 'corporate', 'hospital', 'outsource'].map(function (t) { return opt(t, t === 'outsource' ? 'Partner lab (we send tests to it)' : t, c.type); }).join('') + '</select></label>' +
      f('Contact person', 'contact') + f('Phone', 'phone') + f('Email', 'email') + f('Address', 'address') + f('PAN', 'pan') + f('% off our price', 'ratePct') + f('Commission % (agent’s share of its bills)', 'commissionPct', ' inputmode="decimal"') + f('Marketing officer', 'marketingOfficer', ' maxlength="80"') + f('Credit limit (Rs, 0 = none)', 'creditLimit') + f('Credit days', 'creditDays') +
      '<label class="row small"><input type="checkbox" data-cl="reportHeader"' + (c.reportHeader ? ' checked' : '') + '> Reports under the client’s own header</label><label class="row small"><input type="checkbox" data-cl="active"' + (c.active !== false ? ' checked' : '') + '> Active</label></div>' +
      '<div class="grid g2"><label class="f">Own rate list (CODE=price per line)<textarea class="inp mono" rows="5" data-cl="rates">' + esc(rates) + '</textarea></label><label class="f">Partner lab cost (CODE=price, partner labs only)<textarea class="inp mono" rows="5" data-cl="partnerRates">' + esc(prates) + '</textarea></label></div><div id="clmsg"></div>' +
      (ro ? '' : '<button class="btn" type="button" data-a="cl-save">Save</button>') + ' <button class="btn ghost" type="button" data-go="clients">Back</button></div>' +
      (c.id && !ro && S.clients.length > 1 ? '<div class="card"><h2>Copy rates from another client</h2><div class="grid g2"><label class="f">From<select class="inp" id="crFrom">' + opt('', 'Choose a client…') + S.clients.filter(function (x) { return x.id !== c.id; }).map(function (x) { return opt(x.id, x.name + ' (' + Object.keys(x.rates || {}).length + ' rates' + (x.ratePct ? ', ' + x.ratePct + '% off' : '') + ')'); }).join('') + '</select></label>' +
        '<label class="f">Raise / lower the rates by %<input class="inp" id="crAdj" inputmode="decimal" value="0" maxlength="5"></label><label class="f">How<select class="inp" id="crMode">' + opt('replace', 'Replace this client’s rate list') + opt('fill', 'Only add the tests this client has no rate for') + '</select></label>' +
        '<label class="row small"><input type="checkbox" id="crPct" checked> Copy its “% off” too</label>' + (c.type === 'outsource' ? '<label class="row small"><input type="checkbox" id="crPartner"> Copy the partner lab costs too</label>' : '') + '</div><div id="crmsg"></div><button class="btn ghost" type="button" data-a="cl-copyrates">Copy rates</button></div>' : '') +
      (c.id && admin() ? '<div class="card"><h2>Desk accounts</h2><p class="small muted">The centre’s staff sign up on the website as “Lab client / collection centre”; the Director approves them; link them here.</p>' + c.accounts.map(function (a) { return '<div class="res"><span>' + esc(a.name) + ' · ' + esc(a.email || '') + '</span><button class="btn sm red" type="button" data-a="cl-unlink" data-id="' + esc(a.id) + '">Unlink</button></div>'; }).join('') + '<div class="row"><select class="inp" id="clAcc" style="max-width:320px"></select><button class="btn sm" type="button" data-a="cl-link">Link</button></div></div>' : '') + '</div>' +
      '<div>' + (c.id && c.type !== 'outsource' ? '<div class="card" id="stmt"><p class="muted">Loading the statement…</p></div><a class="btn ghost sm" href="/api/l/clients/' + esc(c.id) + '/statement?format=pdf" target="_blank" rel="noopener">Statement (PDF)</a>' : '') + '</div></div>');
    if (c.id && admin()) api('GET', '/api/l/client-accounts').then(function (list) { var s = $('#clAcc'); if (s) s.innerHTML = opt('', 'Choose an account…') + list.filter(function (a) { return a.status === 'active'; }).map(function (a) { return opt(a.id, a.name + ' · ' + a.email + (a.client ? ' (now: ' + a.client + ')' : '')); }).join(''); }).catch(function () {});
    if (c.id && c.type !== 'outsource') loadStatement(c.id, '#stmt', '/api/l/clients/' + c.id + '/statement');
  }
  function drawStatement(s, box, staff) {
    var ag = s.aging;
    $(box).innerHTML = '<h2>Statement</h2><div class="kpis"><div class="kpi"><b>' + money(s.due) + '</b><span>invoiced, due</span></div><div class="kpi"><b>' + money(s.unbilledTotal) + '</b><span>not invoiced yet</span></div>' + (s.creditLimit ? '<div class="kpi"><b class="' + (s.overLimit ? 'over' : '') + '">' + money(s.creditLimit) + '</b><span>credit limit' + (s.overLimit ? ' — over' : '') + '</span></div>' : '') + '</div>' +
      (s.commission && s.commission.pct ? '<p class="small">Commission ' + s.commission.pct + '% of ' + money(s.commission.billed) + ' (' + s.commission.orders + ' bills, ' + esc(bs(s.commission.from)) + ' to ' + esc(bs(s.commission.to)) + '): <b>' + money(s.commission.amount) + '</b></p>' : '') +
      '<p class="small">Ageing of dues: 0–30 days ' + money(ag['0-30']) + ' · 31–60 ' + money(ag['31-60']) + ' · 61–90 ' + money(ag['61-90']) + ' · over 90 <b>' + money(ag['90+']) + '</b></p>' +
      (staff && admin() ? '<div class="row"><span class="small">Invoice the unbilled orders up to</span>' + dateBox('invTo', S.me.today) + '<button class="btn sm" type="button" data-a="cl-invoice">Make invoice</button></div><div class="row" style="margin-top:6px"><input class="inp" id="rcAmt" placeholder="Payment Rs" style="max-width:140px"><select class="inp" id="rcMode" style="max-width:130px">' + ['cash', 'bank', 'fonepay', 'esewa', 'card'].map(function (m) { return opt(m, m); }).join('') + '</select><input class="inp" id="rcRef" placeholder="Ref." style="max-width:140px"><button class="btn sm green" type="button" data-a="cl-receipt">Record payment</button></div><div id="stmsg2"></div>' : '') +
      '<h3 style="margin-top:10px">Invoices</h3>' + table(['No.', 'Date', 'Orders', 'Total', 'Paid', 'Due'], s.invoices.map(function (r) { return tr([esc(r.no), esc(bs(r.date)), r.orders, money(r.total), money(r.paid), '<b>' + money(r.due) + '</b>']); })) +
      (s.unbilled.length ? '<h3>Not invoiced yet</h3>' + table(['Date', 'Lab no.', 'Patient', 'Tests', 'Rs'], s.unbilled.map(function (u) { return tr([esc(bs(u.date)), esc(u.labNo), esc(u.patient), esc(u.tests), money(u.amount)]); })) : '') +
      '<h3>Ledger</h3>' + table(['Date', 'Entry', 'Debit', 'Credit', 'Balance'], s.ledger.map(function (l) { return tr([esc(bs(l.date)), esc(l.text), l.debit ? money(l.debit) : '', l.credit ? money(l.credit) : '', money(l.balance)]); }));
  }
  function loadStatement(id, box, url) { api('GET', url).then(function (s) { S.stmt = s; drawStatement(s, box, !!id); }).catch(fail($(box))); }
  A['cl-save'] = function () {
    var c = S.cl, b = {}; $$('[data-cl]').forEach(function (el) { var k = el.getAttribute('data-cl'); b[k] = el.type === 'checkbox' ? el.checked : el.value; });
    ['rates', 'partnerRates'].forEach(function (k) { var o = {}; String(b[k] || '').split('\n').forEach(function (l) { var m = /^\s*([A-Za-z0-9_-]+)\s*[=:,]\s*([\d.]+)\s*$/.exec(l); if (m) o[m[1].toUpperCase()] = Number(m[2]); }); b[k] = o; });
    api(c.id ? 'PUT' : 'POST', '/api/l/clients' + (c.id ? '/' + c.id : ''), b).then(function (j) { api('GET', '/api/l/meta').then(function (m) { S.meta = m; }); L.go('clients/' + j.client.id); }).catch(fail($('#clmsg')));
  };
  A['cl-copyrates'] = function () {
    var from = $('#crFrom').value; if (!from) return flash($('#crmsg'), 'Choose the client to copy from');
    var src = S.clients.filter(function (x) { return x.id === from; })[0];
    if (!confirm('Copy the rates of ' + src.name + ' to ' + S.cl.name + '?' + ($('#crMode').value === 'replace' ? ' Its own rate list is replaced.' : ''))) return;
    api('POST', '/api/l/clients/' + S.cl.id + '/copy-rates', { from: from, adjustPct: $('#crAdj').value, mode: $('#crMode').value, ratePct: $('#crPct').checked, partner: !!($('#crPartner') && $('#crPartner').checked) })
      .then(function (j) { V.clients([S.cl.id]); setTimeout(function () { flash($('#clmsg'), 'Copied ' + j.copied + ' rate' + (j.copied === 1 ? '' : 's') + ' from ' + src.name + '.', 'ok'); }, 400); }).catch(fail($('#crmsg')));
  };
  IN['ch:clmo'] = function (el) { S.filt.clmo = el.value; V.clients([]); };
  // CSV import: read in the browser, preview on the server, then apply
  IN['ch:climp'] = function (el) {
    var f = el.files && el.files[0]; if (!f) return;
    if (f.size > 2e6) return flash($('#climsg'), 'The file is too big (2 MB at most)');
    var rd = new FileReader();
    rd.onload = function () { S.climp = String(rd.result || ''); api('POST', '/api/l/clients/import', { csv: S.climp }).then(drawImport).catch(fail($('#climsg'))); };
    rd.onerror = function () { flash($('#climsg'), 'The file could not be read'); };
    rd.readAsText(f);
  };
  function drawImport(j) {
    flash($('#climsg'), '');
    $('#climp').innerHTML = '<p><b>' + j.added + '</b> new · <b>' + j.updated + '</b> to update · <b class="' + (j.errors ? 'over' : '') + '">' + j.errors + '</b> with a problem (left out)</p>' +
      table(['Row', 'Code', 'Name', 'Type', 'Phone', '% off', 'Commission', 'Marketing officer', ''], j.rows.map(function (r) { return tr([r.line, esc(r.code || ''), esc(r.name || ''), esc(r.type || ''), esc(r.phone || ''), r.ratePct != null ? r.ratePct + '%' : '', r.commissionPct != null ? r.commissionPct + '%' : '', esc(r.marketingOfficer || ''), r.action === 'error' ? '<span class="duetxt">' + esc(r.error) + '</span>' : chip(r.action === 'new' ? 'ordered' : 'running', r.action)]); })) +
      (j.added + j.updated ? '<div class="row"><button class="btn" type="button" data-a="cl-import">Import ' + (j.added + j.updated) + ' client' + (j.added + j.updated === 1 ? '' : 's') + '</button></div>' : '');
  }
  A['cl-import'] = function (el) {
    el.disabled = true;
    api('POST', '/api/l/clients/import', { csv: S.climp, apply: true }).then(function (j) { S.climp = ''; V.clients([]); setTimeout(function () { var d = $('.l12-imp'); if (d) { d.open = true; flash($('#climsg'), 'Imported: ' + j.added + ' new, ' + j.updated + ' updated' + (j.errors ? ', ' + j.errors + ' left out' : '') + '.', 'ok'); } }, 400); }).catch(function (e) { el.disabled = false; fail($('#climsg'))(e); });
  };
  A['cl-link'] = function () { var v = $('#clAcc').value; if (!v) return; api('POST', '/api/l/clients/' + S.cl.id + '/accounts', { accountId: v }).then(function () { V.clients([S.cl.id]); }).catch(fail($('#clmsg'))); };
  A['cl-unlink'] = function (el) { api('POST', '/api/l/clients/' + S.cl.id + '/accounts', { accountId: el.getAttribute('data-id'), link: false }).then(function () { V.clients([S.cl.id]); }).catch(fail($('#clmsg'))); };
  A['cl-invoice'] = function () { if (!confirm('Make the invoice now? It goes into billing.')) return; api('POST', '/api/l/clients/' + S.cl.id + '/invoice', { to: $('#invTo').value }).then(function () { loadStatement(S.cl.id, '#stmt', '/api/l/clients/' + S.cl.id + '/statement'); }).catch(fail($('#stmsg2'))); };
  A['cl-receipt'] = function () { api('POST', '/api/l/clients/' + S.cl.id + '/receipt', { amount: $('#rcAmt').value, mode: $('#rcMode').value, ref: $('#rcRef').value }).then(function (j) { S.stmt = j.statement; drawStatement(j.statement, '#stmt', true); flash($('#stmsg2'), 'Recorded: ' + j.applied.map(function (x) { return x.no + ' ' + money(x.amount); }).join(', '), 'ok'); }).catch(fail($('#stmsg2'))); };

  // ---------------------------------------------------------------- pickups
  // Collection Requests with MediMaster's pickup dashboard: today's pickups by status, open from earlier days, not
  // assigned, urgent, each rider's load; the screen refreshes itself every 30 s while it is open (not while a form
  // on it is being filled in or a rider is being chosen).
  var pkTimer = null;
  function pkBusy() {
    var a = document.activeElement;
    if (a && a.closest && a.closest('#app') && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return true;
    return $$('#app form[data-form=pknew] input, #app form[data-form=batch] input').some(function (x) { return x.type !== 'checkbox' && x.value; });
  }
  function pkTick() {
    clearTimeout(pkTimer);
    pkTimer = setTimeout(function () {
      if (S.view !== 'pickups' || !$('#pkDash')) return;
      if (document.hidden || pkBusy()) return pkTick();
      V.pickups(true);
    }, 30000);
  }
  function pkDash(j) {
    var t = j.today || {}, k = function (n, l, cls) { return '<div class="kpi"><b class="' + (cls || '') + '">' + esc(n) + '</b><span>' + esc(l) + '</span></div>'; };
    return '<div class="card" id="pkDash"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Today · ' + esc(bs(t.date)) + '</h2><span class="small muted">Updated ' + esc(L.clock(j.at)) + ' · refreshes every 30 s <button class="btn sm ghost" type="button" data-a="pk-refresh">Refresh now</button></span></div>' +
      '<div class="kpis">' + k(t.total || 0, 'pickups today') + ['requested', 'assigned', 'reached', 'collected', 'received', 'reported', 'cancelled'].map(function (x) { return k(t[x] || 0, x); }).join('') + '</div>' +
      '<div class="kpis">' + k(t.unassigned || 0, 'open, no rider yet', t.unassigned ? 'over' : '') + k(t.urgent || 0, 'urgent, not in the lab', t.urgent ? 'over' : '') + k(t.olderOpen || 0, 'still open from earlier days', t.olderOpen ? 'over' : '') + '</div>' +
      ((j.riderLoad || []).length ? '<p class="small">Riders: ' + j.riderLoad.map(function (r) { return '<b>' + esc(r.name) + '</b> ' + r.open + ' open' + (r.done ? ', ' + r.done + ' done today' : ''); }).join(' · ') + '</p>' : '') + '</div>';
  }
  A['pk-refresh'] = function () { V.pickups(true); };
  V.pickups = function (quiet) {
    if (quiet !== true) L.loading();
    Promise.all([api('GET', '/api/l/pickups'), api('GET', '/api/l/batches?kind=inward')]).then(function (r) {
      if (quiet === true && (S.view !== 'pickups' || pkBusy())) return pkTick();
      var j = r[0]; S.pk = j; var st = j.stats, y = window.scrollY;
      L.app('<h1>Pickups and collection</h1>' + pkDash(j) + '<div class="kpis">' + ['requested', 'assigned', 'reached', 'collected', 'received', 'reported'].map(function (k) { return '<div class="kpi"><b>' + st[k] + '</b><span>' + k + ' (recent)</span></div>'; }).join('') + '</div>' +
        '<div class="split"><div>' + (j.pickups.length ? j.pickups.map(function (p) {
          return '<div class="rcard"><div class="row" style="justify-content:space-between"><b>' + esc(p.code) + ' · ' + esc(p.patient.name) + '</b>' + stageChip(p.status) + '</div><div class="small">' + esc(p.client || 'Lab home collection') + ' · ' + esc(p.tests.join(', ')) + (p.when ? ' · ' + esc(p.when) : '') + '</div><div class="small muted">' + esc(p.address || '') + (p.mapsUrl ? ' · <a href="' + esc(p.mapsUrl) + '" target="_blank" rel="noopener">map</a>' : '') + (p.patient.phone ? ' · <a href="tel:' + esc(p.patient.phone) + '">' + esc(p.patient.phone) + '</a>' : '') + '</div>' +
            (p.riderName ? '<div class="small">Rider: ' + esc(p.riderName) + (p.loc ? ' · <a href="https://www.google.com/maps?q=' + p.loc.lat + ',' + p.loc.lng + '" target="_blank" rel="noopener">live location ' + esc(L.clock(p.loc.at)) + '</a>' : '') + (p.tubes ? ' · ' + p.tubes + ' tubes' : '') + (p.payment ? ' · took ' + money(p.payment.amount) + ' ' + esc(p.payment.mode) : '') + '</div>' : '') +
            '<div class="row" style="margin-top:6px">' + (['requested', 'assigned'].indexOf(p.status) >= 0 ? '<select class="inp" style="max-width:200px;min-height:34px" data-c="pkrider" data-id="' + esc(p.id) + '">' + opt('', p.riderName ? 'Change rider…' : 'Assign rider…') + j.riders.map(function (rd) { return opt(rd.id, rd.name); }).join('') + '</select>' : '') + (p.labNo ? '<a class="btn sm ghost" href="#ord/' + esc(p.orderId) + '">' + esc(p.labNo) + '</a>' : ['collected', 'reached', 'assigned', 'requested'].indexOf(p.status) >= 0 && p.clientId ? '<button class="btn sm ghost" type="button" data-go="inbound">Accept in Inbound</button>' : '') + (['requested', 'assigned', 'reached'].indexOf(p.status) >= 0 ? '<button class="btn sm red" type="button" data-a="pk-cancel" data-id="' + esc(p.id) + '">Cancel</button>' : '') + '</div></div>';
        }).join('') : '<p class="muted">No pickups.</p>') + '</div><div>' +
        '<form class="card" data-form="pknew"><h2>New pickup</h2><div class="grid g2"><select class="inp" name="clientId">' + opt('', 'Lab home collection') + S.meta.clients.filter(function (c) { return c.type !== 'outsource'; }).map(function (c) { return opt(c.id, c.name); }).join('') + '</select><input class="inp" name="name" placeholder="Patient name" required><input class="inp" name="age" placeholder="Age"><select class="inp" name="sex">' + opt('', 'Sex') + opt('Male', 'Male') + opt('Female', 'Female') + '</select><input class="inp" name="phone" placeholder="Mobile"><input class="inp" name="address" placeholder="Address / landmark"><input class="inp" name="tests" placeholder="Tests (comma separated)" required><input class="inp" name="when" placeholder="When (e.g. 7–8 am)"></div><div class="msg"></div><button class="btn" type="submit">Add</button></form>' +
        '<form class="card" data-form="batch"><h2>Batch inward</h2><div class="grid g2"><select class="inp" name="clientId">' + opt('', 'From…') + S.meta.clients.map(function (c) { return opt(c.id, c.name); }).join('') + '</select><input class="inp" name="count" placeholder="Samples" inputmode="numeric" required><input class="inp" name="temperature" placeholder="Box °C"><input class="inp" name="courier" placeholder="Courier / rider"><select class="inp" name="condition">' + ['Good', 'Leaked', 'Broken', 'Unlabelled', 'Warm'].map(function (x) { return opt(x, x); }).join('') + '</select><label class="row small"><input type="checkbox" name="coldChain"> Cold chain (2–8 °C)</label></div><input class="inp" name="note" placeholder="Note"><div class="msg"></div><button class="btn" type="submit">Record</button></form>' +
        '<div class="card"><h2>Recent batches</h2>' + table(['Time', 'From', 'Count', 'Condition'], r[1].slice(0, 15).map(function (b) { return tr([esc(when(b.at)), esc(b.client), b.count, (b.problem ? '<span class="duetxt">' : '') + esc(b.condition) + (b.temperature != null ? ' · ' + b.temperature + ' °C' : '') + (b.problem ? '</span>' : '')]); })) + '</div></div></div>');
      if (quiet === true) window.scrollTo(0, y);
      pkTick();
    }).catch(function (e) { if (quiet === true) return pkTick(); fail($('#app'))(e); });
  };
  IN['ch:pkrider'] = function (el) { if (!el.value) return; api('POST', '/api/l/pickups/' + el.getAttribute('data-id') + '/assign', { riderId: el.value }).then(function () { V.pickups(); }).catch(fail()); };
  A['pk-cancel'] = function (el) { var r = prompt('Reason for cancelling the pickup:'); if (!r) return; api('POST', '/api/l/pickups/' + el.getAttribute('data-id') + '/cancel', { reason: r }).then(function () { V.pickups(); }).catch(fail()); };
  F.pknew = function (f) { api('POST', '/api/l/pickups', { clientId: f.clientId.value, patient: { name: f.name.value, age: f.age.value, sex: f.sex.value, phone: f.phone.value, address: f.address.value }, address: f.address.value, tests: f.tests.value, when: f.when.value }).then(function () { V.pickups(); }).catch(fail($('.msg', f))); };
  F.batch = function (f) { api('POST', '/api/l/batches', { clientId: f.clientId.value, count: f.count.value, temperature: f.temperature.value, courier: f.courier.value, condition: f.condition.value, coldChain: f.coldChain.checked, note: f.note.value }).then(function () { V.pickups(); }).catch(fail($('.msg', f))); };

  // -------------------------------------------------------------- outsource
  V.outsource = function () {
    L.loading();
    api('GET', '/api/l/outsource').then(function (j) {
      S.os = j;
      var by = {}; j.items.forEach(function (x) { (by[x.partnerId] = by[x.partnerId] || []).push(x); });
      L.app('<h1>Outsourced tests</h1>' + (j.overdue ? '<div class="alert err">' + j.overdue + ' test' + (j.overdue === 1 ? ' is' : 's are') + ' overdue: the partner’s report was expected earlier. Call the partner lab.</div>' : '') + (j.partners.length ? '' : '<div class="alert warn">No partner lab yet: add one in Clients with type “Partner lab”. A test is marked for a partner on the order (or by default in the test master).</div>') +
        Object.keys(by).map(function (pid) {
          var list = by[pid];
          return '<div class="card"><h2>' + esc(list[0].partner) + '</h2>' + table(['', 'Lab no.', 'Sample', 'Patient', 'Test', 'Status', 'Charged', 'Cost', ''], list.map(function (x) { return tr([x.status === 'to-send' ? '<input type="checkbox" data-c="ossel" value="' + esc(x.orderId + '|' + x.itemId) + '" data-p="' + esc(pid) + '" checked>' : '', '<a href="#ord/' + esc(x.orderId) + '">' + esc(x.labNo) + '</a>', esc(x.sampleId) + ' ' + chip(x.sampleStatus || ''), esc(x.patient), esc(x.code), chip(x.status === 'to-send' ? 'ordered' : 'running', x.status) + (x.manifest ? ' ' + esc(x.manifest) : '') + (x.overdue ? ' ' + chip('rejected', 'overdue') : '') + (x.courier || x.trackingNo ? '<div class="small muted">' + esc([x.courier, x.trackingNo ? '#' + x.trackingNo : ''].filter(Boolean).join(' ')) + '</div>' : '') + (x.expected ? '<div class="small' + (x.overdue ? ' l12-over' : ' muted') + '">expected ' + esc(bs(x.expected)) + '</div>' : ''), money(x.price), x.cost != null ? money(x.cost) : '—', x.status === 'sent' ? '<button class="btn sm" type="button" data-a="os-recv" data-o="' + esc(x.orderId) + '" data-i="' + esc(x.itemId) + '">Report received</button>' : '']); })) +
            (list.some(function (x) { return x.status === 'to-send'; }) ? '<div class="row" style="margin-top:6px;align-items:flex-end"><label class="f">Courier<input class="inp" id="osc-' + esc(pid) + '" maxlength="80" placeholder="e.g. rider, bus, courier co." style="max-width:200px"></label><label class="f">Tracking / docket no.<input class="inp" id="ost-' + esc(pid) + '" maxlength="60" style="max-width:180px"></label><label class="f">Report expected on<input type="date" class="inp" id="ose-' + esc(pid) + '" min="' + esc(j.today) + '" style="max-width:180px"></label><button class="btn" type="button" data-a="os-send" data-p="' + esc(pid) + '">Send selected + print manifest</button></div>' : '') + '</div>';
        }).join('') + (j.items.length ? '' : '<p class="muted">Nothing to send or waiting.</p>') +
        '<div class="card"><h2>Manifests</h2>' + table(['No.', 'Partner', 'Time', 'Courier / tracking', 'Expected', 'Tests', ''], j.manifests.map(function (m) { return tr([esc(m.no), esc(m.partner), esc(when(m.at)), esc([m.courier, m.trackingNo ? '#' + m.trackingNo : ''].filter(Boolean).join(' ') || '—'), m.expected ? '<span class="' + (m.overdue ? 'l12-over' : '') + '">' + esc(bs(m.expected)) + (m.overdue ? ' · overdue' : '') + '</span>' : '—', m.items.length + (m.open ? ' <span class="small muted">(' + m.open + ' waiting)</span>' : ''), '<button class="btn sm ghost" type="button" data-a="os-print" data-id="' + esc(m.id) + '">Print</button>']); })) + '</div>');
    }).catch(fail($('#app')));
  };
  function printManifest(m) {
    L.printHtml('<div class="a4est pp"><h2>' + esc(S.me.hospital.name) + ' — samples sent to ' + esc(m.partner) + '</h2><p>Manifest ' + esc(m.no) + ' · ' + esc(when(m.at)) + ' · courier ' + esc(m.courier || '—') + (m.trackingNo ? ' · tracking no. ' + esc(m.trackingNo) : '') + (m.expected ? ' · report expected ' + esc(bs(m.expected)) : '') + ' · by ' + esc(m.by) + '</p><table><tr><th>#</th><th>Sample ID</th><th>Patient</th><th>Age/Sex</th><th>Test</th></tr>' + m.items.map(function (x, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(x.sampleId) + '</td><td>' + esc(x.patient) + '</td><td>' + esc(x.age) + '/' + esc(String(x.sex || '').charAt(0)) + '</td><td>' + esc(x.code + ' ' + x.name) + '</td></tr>'; }).join('') + '</table><p style="margin-top:20mm">Handed over by ________________ &nbsp; Received by ________________</p></div>');
  }
  A['os-send'] = function (el) {
    var pid = el.getAttribute('data-p'), items = $$('[data-c=ossel]').filter(function (x) { return x.checked && x.getAttribute('data-p') === pid; }).map(function (x) { var p = x.value.split('|'); return { orderId: p[0], itemId: p[1] }; });
    api('POST', '/api/l/outsource/dispatch', { partnerId: pid, items: items, courier: ($('#osc-' + pid) || {}).value, trackingNo: ($('#ost-' + pid) || {}).value, expected: ($('#ose-' + pid) || {}).value }).then(function (j) { printManifest(j.manifest); V.outsource(); }).catch(fail());
  };
  A['os-print'] = function (el) { var m = S.os.manifests.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0]; if (m) printManifest(m); };
  A['os-recv'] = function (el) { var cost = prompt('Partner’s charge for this test (Rs) — leave as is if it is in the rate list', ''); api('POST', '/api/l/outsource/receive', { orderId: el.getAttribute('data-o'), itemId: el.getAttribute('data-i'), cost: cost }).then(function () { L.go('ord/' + el.getAttribute('data-o')); }).catch(fail()); };

  // -------------------------------------------------------------- QC & logs
  V.qc = function (parts) {
    L.loading();
    Promise.all([api('GET', '/api/l/qc'), api('GET', '/api/l/logs')]).then(function (r) {
      var q = r[0], lg = r[1]; S.qcd = q; S.lgs = lg;
      var mat = q.materials.filter(function (m) { return m.id === parts[0]; })[0] || q.materials[0];
      L.app('<h1>Quality control and logs</h1><p class="small">QC before verifying: <b>' + esc(q.gate) + '</b> (Masters → Report settings).</p><div class="split"><div>' +
        '<div class="card"><h2>Today’s QC</h2>' + (q.materials.length ? table(['Control', 'Test', 'Target', 'Last', 'Today'], q.materials.map(function (m) { var l = m.last; return '<tr data-go="qc/' + esc(m.id) + '" style="cursor:pointer"><td><b>' + esc(m.name) + '</b> ' + esc(m.level) + '<br><span class="small muted">lot ' + esc(m.lot) + (m.expiry ? ' · exp ' + esc(bs(m.expiry)) : '') + '</span></td><td>' + esc(m.test + '/' + m.param) + '</td><td>' + m.mean + ' ± ' + m.sd + '</td><td>' + (l ? esc(l.value) + ' (z ' + l.z + ') ' + (l.reject.length ? '<span class="flag HH">' + esc(l.reject.join(' ')) + '</span>' : l.warn.length ? '<span class="flag H">' + esc(l.warn.join(' ')) + '</span>' : '✓') : '—') + '</td><td>' + (m.today ? '✓' : '<span class="duetxt">not run</span>') + '</td></tr>'; })) : '<p class="muted">No control materials yet.</p>') +
        '<form data-form="qcrun" class="row" style="margin-top:8px"><select class="inp" name="materialId" style="max-width:260px">' + q.materials.map(function (m) { return opt(m.id, m.name + ' ' + m.level + ' (' + m.test + ')', mat && mat.id); }).join('') + '</select><input class="inp" name="value" placeholder="Value" inputmode="decimal" style="max-width:120px"><input class="inp" name="note" placeholder="Note / corrective action" style="max-width:240px"><button class="btn" type="submit">Record run</button></form><div id="qcmsg"></div></div>' +
        (mat ? '<div class="card"><h2>Levey-Jennings · ' + esc(mat.name + ' ' + mat.level) + '</h2><div id="lj"><p class="muted">Loading…</p></div></div>' : '') +
        (admin() ? '<form class="card" data-form="qcmat"><h2>Add a control material</h2><div class="grid g3"><input class="inp" name="name" placeholder="Name (e.g. Biorad Lyphochek)"><input class="inp" name="level" placeholder="Level (1 / 2 / normal)"><input class="inp" name="lot" placeholder="Lot"><select class="inp" name="test">' + S.meta.tests.filter(function (t) { return t.layout === 'table'; }).map(function (t) { return opt(t.code, t.code); }).join('') + '</select><input class="inp" name="param" placeholder="Parameter code (e.g. GLUF)"><input class="inp" name="mean" placeholder="Mean"><input class="inp" name="sd" placeholder="SD"><input type="date" class="inp" name="expiry"></div><div class="msg"></div><button class="btn" type="submit">Add</button></form>' : '') +
        '<div class="card"><h2>EQA / proficiency testing</h2>' + table(['Date', 'Scheme', 'Test', 'Ours', 'Target', 'SDI', 'Result'], q.eqa.map(function (e) { return tr([esc(bs(e.date)), esc(e.scheme + ' ' + e.cycle), esc(e.test), esc(e.our), esc(e.target), e.sdi == null ? '' : e.sdi, esc(e.result)]); })) +
        (has('verifier') || admin() ? '<form data-form="eqa" class="grid g4" style="margin-top:8px"><input class="inp" name="scheme" placeholder="Scheme (e.g. NPHL EQAS)"><input class="inp" name="cycle" placeholder="Cycle"><input class="inp" name="test" placeholder="Test"><input class="inp" name="our" placeholder="Our result"><input class="inp" name="target" placeholder="Target"><input class="inp" name="sdi" placeholder="SDI"><select class="inp" name="result">' + ['Pending', 'Acceptable', 'Not acceptable'].map(function (x) { return opt(x, x); }).join('') + '</select><button class="btn sm" type="submit">Add</button></form>' : '') + '</div></div><div>' +
        '<div class="card"><h2>Temperature log</h2><form data-form="temp" class="row"><select class="inp" name="place" style="max-width:130px">' + Object.keys(lg.places).map(function (p) { return opt(p, p + ' (' + lg.places[p][0] + '–' + lg.places[p][1] + ')'); }).join('') + '</select><input class="inp" name="unit" placeholder="Which (e.g. Fridge 1)" style="max-width:150px"><input class="inp" name="value" placeholder="°C" inputmode="decimal" style="max-width:80px"><button class="btn sm" type="submit">Record</button></form><div id="tmsg"></div>' +
        table(['Time', 'Where', '°C', 'By'], lg.temps.slice(0, 20).map(function (t) { return '<tr class="' + (t.out ? 'due' : '') + '"><td>' + esc(when(t.at)) + '</td><td>' + esc(t.place + ' ' + (t.unit || '')) + '</td><td>' + (t.out ? '<b class="duetxt">' + t.value + ' out of range</b>' : t.value) + '</td><td>' + esc(t.by) + '</td></tr>'; })) + '</div>' +
        '<div class="card"><h2>Non-conformance / incidents</h2><form data-form="nc" class="grid"><div class="row"><select class="inp" name="kind" style="max-width:180px">' + lg.kinds.map(function (k) { return opt(k, k); }).join('') + '</select><input class="inp" name="labNo" placeholder="Lab no. (if any)" style="max-width:170px"></div><textarea class="inp" name="text" placeholder="What happened"></textarea><input class="inp" name="action" placeholder="Immediate action"><button class="btn sm" type="submit">Log it</button></form><div id="ncmsg"></div>' +
        lg.nc.slice(0, 30).map(function (n) { return '<div class="res"><div><b>' + esc(n.kind) + '</b> ' + chip(n.status === 'open' ? 'urgent' : 'ok', n.status) + ' <span class="small muted">' + esc(when(n.at)) + ' · ' + esc(n.by) + (n.labNo ? ' · ' + esc(n.labNo) : '') + '</span><br>' + esc(n.text) + (n.action ? '<br><span class="small">Action: ' + esc(n.action) + '</span>' : '') + '</div>' + (n.status === 'open' ? '<button class="btn sm ghost" type="button" data-a="nc-close" data-id="' + esc(n.id) + '">Close</button>' : '') + '</div>'; }).join('') + '</div></div></div>');
      if (mat) api('GET', '/api/l/qc/materials/' + mat.id + '/lj').then(function (d) { $('#lj').innerHTML = ljSvg(d.material, d.runs); }).catch(fail($('#lj')));
    }).catch(fail($('#app')));
  };
  function ljSvg(m, runs) {
    if (!runs.length) return '<p class="muted">No runs yet.</p>';
    var W = 640, H = 240, l = 46, rpad = 10, t = 10, b = 26, n = runs.length;
    var Y = function (z) { return t + (H - t - b) * (4 - Math.max(-4, Math.min(4, z))) / 8; }, X = function (k) { return l + (n === 1 ? (W - l - rpad) / 2 : k * (W - l - rpad) / (n - 1)); };
    var lines = [-3, -2, -1, 0, 1, 2, 3].map(function (z) { return '<line x1="' + l + '" x2="' + (W - rpad) + '" y1="' + Y(z) + '" y2="' + Y(z) + '" stroke="' + (z === 0 ? '#1a5bb0' : Math.abs(z) === 3 ? '#b42318' : Math.abs(z) === 2 ? '#e0a000' : '#ccd') + '" stroke-dasharray="' + (z ? '4 3' : '') + '"/><text x="' + (l - 4) + '" y="' + (Y(z) + 4) + '" font-size="10" text-anchor="end" fill="#555">' + (z ? (z > 0 ? '+' : '') + z + 's' : 'mean') + '</text>'; }).join('');
    var pts = runs.map(function (r, k) { return X(k).toFixed(1) + ',' + Y(r.z).toFixed(1); }).join(' ');
    var dots = runs.map(function (r, k) { return '<circle cx="' + X(k).toFixed(1) + '" cy="' + Y(r.z).toFixed(1) + '" r="4" fill="' + (r.reject.length ? '#b42318' : r.warn.length ? '#e0a000' : '#1a5bb0') + '"><title>' + esc(when(r.at) + ' ' + r.value + ' (z ' + r.z + ') ' + r.reject.concat(r.warn).join(' ')) + '</title></circle>'; }).join('');
    return '<svg class="lj" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Levey-Jennings chart, ' + n + ' runs">' + lines + '<polyline fill="none" stroke="#1a5bb0" stroke-width="1.5" points="' + pts + '"/>' + dots + '<text x="' + l + '" y="' + (H - 6) + '" font-size="10" fill="#555">' + esc(bs(runs[0].date)) + '</text><text x="' + (W - rpad) + '" y="' + (H - 6) + '" font-size="10" fill="#555" text-anchor="end">' + esc(bs(runs[n - 1].date)) + '</text></svg><p class="small">Mean ' + m.mean + ' · SD ' + m.sd + ' ' + esc(m.unit || '') + ' · red = rejected (1-3s, 2-2s, R-4s, 4-1s, 10-x), amber = 1-2s warning.</p>';
  }
  F.qcrun = function (f) { api('POST', '/api/l/qc/runs', { materialId: f.materialId.value, value: f.value.value, note: f.note.value }).then(function (j) { var r = j.run; flash($('#qcmsg'), 'z = ' + r.z + (r.reject.length ? ' — REJECT: ' + r.reject.join(', ') + '. Do not verify patient results; fix and repeat.' : r.warn.length ? ' — warning ' + r.warn.join(', ') : ' — in control'), r.reject.length ? 'err' : r.warn.length ? 'warn' : 'ok'); setTimeout(function () { V.qc([f.materialId.value]); }, 1200); }).catch(fail($('#qcmsg'))); };
  F.qcmat = function (f) { api('POST', '/api/l/qc/materials', { name: f.name.value, level: f.level.value, lot: f.lot.value, test: f.test.value, param: f.param.value, mean: f.mean.value, sd: f.sd.value, expiry: f.expiry.value }).then(function () { V.qc([]); }).catch(fail($('.msg', f))); };
  F.eqa = function (f) { var b = {}; ['scheme', 'cycle', 'test', 'our', 'target', 'sdi', 'result'].forEach(function (k) { b[k] = f[k].value; }); api('POST', '/api/l/qc/eqa', b).then(function () { V.qc([]); }).catch(fail()); };
  F.temp = function (f) { api('POST', '/api/l/temps', { place: f.place.value, unit: f.unit.value, value: f.value.value }).then(function (j) { if (j.temp.out) alert('Out of range — check the contents and log the action in the NC log.'); V.qc([]); }).catch(fail($('#tmsg'))); };
  F.nc = function (f) { api('POST', '/api/l/nc', { kind: f.kind.value, labNo: f.labNo.value, text: f.text.value, action: f.action.value }).then(function () { V.qc([]); }).catch(fail($('#ncmsg'))); };
  A['nc-close'] = function (el) { var a = prompt('Corrective action taken:'); if (a == null) return; api('POST', '/api/l/nc', { id: el.getAttribute('data-id'), action: a, status: 'closed' }).then(function () { V.qc([]); }).catch(fail()); };

  // ------------------------------------------------------------------ stock
  V.stock = function () {
    L.loading();
    api('GET', '/api/l/stock').then(function (j) {
      S.stk = j;
      L.app('<h1>Reagents, consumables and equipment</h1>' + (j.alerts.length ? '<div class="card">' + j.alerts.map(function (a) { return '<div class="alert ' + a.kind + '">' + esc(a.text) + '</div>'; }).join('') + '</div>' : '') +
        '<div class="split"><div><div class="card"><h2>Stock</h2>' + table(['Item', 'Left', 'Lots (expiry)', ''], j.items.map(function (i) { return '<tr class="' + (i.minQty && i.left <= i.minQty ? 'due' : '') + '"><td><b>' + esc(i.name) + '</b><br><span class="small muted">' + esc(i.kind) + (Object.keys(i.perTest || {}).length ? ' · per test: ' + esc(Object.keys(i.perTest).map(function (k) { return k + '×' + i.perTest[k]; }).join(', ')) : '') + '</span></td><td>' + i.left + ' ' + esc(i.unit) + (i.minQty ? '<br><span class="small muted">min ' + i.minQty + '</span>' : '') + '</td><td class="small">' + i.lots.map(function (l) { return esc(l.lot) + ': ' + l.left + (l.expiry ? ' (' + esc(bs(l.expiry)) + ')' : ''); }).join('<br>') + '</td><td><button class="btn sm ghost" type="button" data-a="st-move" data-id="' + esc(i.id) + '" data-k="in">In</button><button class="btn sm ghost" type="button" data-a="st-move" data-id="' + esc(i.id) + '" data-k="out">Out</button></td></tr>'; })) +
        (admin() ? '<form data-form="stitem" class="grid g4" style="margin-top:8px"><input class="inp" name="name" placeholder="New item"><select class="inp" name="kind">' + opt('reagent', 'Reagent') + opt('consumable', 'Consumable') + '</select><input class="inp" name="unit" placeholder="Unit (kit, test, pcs)"><input class="inp" name="minQty" placeholder="Minimum"><input class="inp" name="perTest" placeholder="Per test (CODE=qty, …)" style="grid-column:span 3"><button class="btn sm" type="submit">Add item</button></form>' : '') + '<div id="stkmsg"></div></div>' +
        '<div class="card"><h2>Consumption (last 30 days)</h2>' + table(['Item', 'Expected from tests', 'Taken out', 'Tests'], j.consumption.map(function (c) { return tr([esc(c.item), c.expected + ' ' + esc(c.unit), c.takenOut, esc(c.tests)]); })) + '</div></div><div>' +
        '<div class="card"><h2>Equipment</h2>' + table(['Equipment', 'Maintenance due', 'Calibration due', ''], j.equipment.map(function (e) { return tr(['<b>' + esc(e.name) + '</b><br><span class="small muted">' + esc(e.model || '') + ' ' + esc(e.serial || '') + ' · ' + esc(e.location || '') + '</span>', '<span class="' + (e.maintDue && e.maintDue < S.me.today ? 'over' : '') + '">' + esc(e.maintDue ? bs(e.maintDue) : '—') + '</span>', '<span class="' + (e.calDue && e.calDue < S.me.today ? 'over' : '') + '">' + esc(e.calDue ? bs(e.calDue) : '—') + '</span>', '<button class="btn sm ghost" type="button" data-a="eq-log" data-id="' + esc(e.id) + '" data-k="maint">Maintained</button><button class="btn sm ghost" type="button" data-a="eq-log" data-id="' + esc(e.id) + '" data-k="cal">Calibrated</button>']); })) +
        (admin() ? '<form data-form="equip" class="grid g3" style="margin-top:8px"><input class="inp" name="name" placeholder="Name"><input class="inp" name="model" placeholder="Model"><input class="inp" name="serial" placeholder="Serial"><input class="inp" name="location" placeholder="Location"><input class="inp" name="maintEvery" placeholder="Maintenance every (days)"><input class="inp" name="calEvery" placeholder="Calibration every (days)"><input type="date" class="inp" name="installedOn"><button class="btn sm" type="submit">Add equipment</button></form>' : '') + '</div>' +
        '<div class="card"><h2>Recent movements</h2>' + table(['Time', 'Item', 'In/out', 'Qty', 'By'], j.moves.slice(0, 25).map(function (m) { var it = j.items.filter(function (i) { return i.id === m.itemId; })[0]; return tr([esc(when(m.at)), esc(it ? it.name : ''), esc(m.kind), m.qty, esc(m.by)]); })) + '</div></div></div>');
    }).catch(fail($('#app')));
  };
  A['st-move'] = function (el) {
    var k = el.getAttribute('data-k'), qty = prompt(k === 'in' ? 'Quantity received:' : 'Quantity taken out:'); if (!qty) return;
    var b = { itemId: el.getAttribute('data-id'), kind: k, qty: qty };
    if (k === 'in') { b.lot = prompt('Lot number:') || ''; b.expiry = prompt('Expiry date (YYYY-MM-DD, AD):') || ''; }
    api('POST', '/api/l/stock/move', b).then(function () { V.stock(); }).catch(fail($('#stkmsg')));
  };
  F.stitem = function (f) { var pt = {}; f.perTest.value.split(',').forEach(function (x) { var m = /([A-Za-z0-9_-]+)\s*[=:]\s*([\d.]+)/.exec(x); if (m) pt[m[1].toUpperCase()] = Number(m[2]); }); api('POST', '/api/l/stock/items', { name: f.name.value, kind: f.kind.value, unit: f.unit.value, minQty: f.minQty.value, perTest: pt }).then(function () { V.stock(); }).catch(fail($('#stkmsg'))); };
  F.equip = function (f) { var b = {}; ['name', 'model', 'serial', 'location', 'maintEvery', 'calEvery', 'installedOn'].forEach(function (k) { b[k] = f[k].value; }); api('POST', '/api/l/equipment', b).then(function () { V.stock(); }).catch(fail()); };
  A['eq-log'] = function (el) { var note = prompt('Note (what was done):', ''); if (note == null) return; api('POST', '/api/l/equipment/' + el.getAttribute('data-id') + '/log', { kind: el.getAttribute('data-k'), note: note }).then(function () { V.stock(); }).catch(fail()); };

  // -------------------------------------------------------------------- MIS
  var REPORTS = [['tests', 'Tests & revenue by test / department'], ['tat', 'TAT compliance'], ['rejection', 'Sample rejection by reason'], ['critical', 'Critical values log'], ['amended', 'Amended reports'], ['workload', 'Workload by staff'], ['clients', 'Clients / centres'], ['doctors', 'Doctor referrals'], ['outsource', 'Outsourced tests & margin'], ['positivity', 'Positivity by month'], ['register', 'Daily collection register'], ['audit', 'Audit log'], ['commission', 'Doctor commission']];
  V.mis = function (parts) {
    var k = parts[0] || 'tests', f = S.filt;
    f.mfrom = f.mfrom || ago(30); f.mto = f.mto || S.me.today;
    L.app('<h1>Reports</h1><div class="card"><div class="row"><select class="inp" style="max-width:300px" data-c="misk">' + REPORTS.map(function (r) { return opt(r[0], r[1], k); }).join('') + '</select><span class="small">From</span>' + dateBox('mfrom', f.mfrom) + '<span class="small">to</span>' + dateBox('mto', f.mto) + '<button class="btn blue sm" type="button" data-a="mis-go">Show</button><button class="btn ghost sm" type="button" data-a="mis-csv">CSV</button></div></div><div id="misOut"><p class="muted">Loading…</p></div>');
    S.misk = k; loadMis();
  };
  function loadMis() {
    var k = S.misk, f = S.filt, url = (k === 'commission' ? '/api/l/commission' : '/api/l/mis/' + k) + '?from=' + f.mfrom + '&to=' + f.mto;
    api('GET', url).then(function (j) {
      var box = $('#misOut'); if (!box) return;
      if (k === 'commission') {
        S.comm = j;
        box.innerHTML = '<div class="card">' + table(['Doctor', 'Kind', 'Orders', 'Billed', 'Commission', 'Paid', 'Due', ''], j.doctors.map(function (d) { return tr([esc(d.name), esc(d.kind), d.orders, money(d.billed), money(d.commission), money(d.paid), '<b>' + money(d.due) + '</b>', d.due > 0 && admin() ? '<button class="btn sm" type="button" data-a="comm-pay" data-k="' + esc(d.key) + '">Mark paid</button>' : '']); })) + '</div>';
        return;
      }
      box.innerHTML = '<div class="card">' + table(j.head, j.rows.slice(0, 1000).map(function (r) { return tr(r.map(function (c) { return esc(c); })); })) + (j.rows.length > 1000 ? '<p class="small muted">First 1000 rows — download the CSV for all.</p>' : '') + (j.foot ? '<h3>By department</h3>' + table(j.footHead, j.foot.map(function (r) { return tr(r.map(function (c) { return esc(c); })); })) : '') + '</div>';
    }).catch(fail($('#misOut')));
  }
  IN['ch:misk'] = function (el) { L.go('mis/' + el.value); };
  A['mis-go'] = function () { S.filt.mfrom = $('#mfrom').value; S.filt.mto = $('#mto').value; loadMis(); };
  A['mis-csv'] = function () { S.filt.mfrom = $('#mfrom').value; S.filt.mto = $('#mto').value; location.href = (S.misk === 'commission' ? '/api/l/commission' : '/api/l/mis/' + S.misk) + '?format=csv&from=' + S.filt.mfrom + '&to=' + S.filt.mto; };
  A['comm-pay'] = function (el) { var d = S.comm.doctors.filter(function (x) { return x.key === el.getAttribute('data-k'); })[0]; var amt = prompt('Amount paid to ' + d.name + ' (Rs):', String(d.due)); if (!amt) return; api('POST', '/api/l/commission/pay', { key: d.key, name: d.name, from: S.comm.from, to: S.comm.to, amount: amt }).then(loadMis).catch(fail()); };

  // ------------------------------------------------------------ client desk
  V.cdesk = function (parts) {
    var tab = parts[0] || 'pickups';
    L.loading();
    api('GET', '/api/l/client/me').then(function (me) {
      S.cme = me;
      var head = '<h1>' + esc(me.client.name) + '</h1><div class="kpis"><div class="kpi"><b>' + me.open + '</b><span>pickups open</span></div><div class="kpi"><b>' + money(me.due) + '</b><span>invoiced, due</span></div><div class="kpi"><b>' + money(me.unbilled) + '</b><span>not invoiced yet</span></div>' + (me.creditLimit ? '<div class="kpi"><b>' + money(me.creditLimit) + '</b><span>credit limit</span></div>' : '') + '</div>' +
        '<div class="tabs2">' + [['pickups', 'Pickups'], ['new', 'Request a pickup'], ['reports', 'Patients & reports'], ['statement', 'Statement']].map(function (t) { return '<button type="button" data-go="cdesk/' + t[0] + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + t[1] + '</button>'; }).join('') + '</div><div id="cbox"><p class="muted">Loading…</p></div>';
      L.app(head);
      ({ pickups: cPickups, 'new': cNew, reports: cReports, statement: cStatement }[tab] || cPickups)();
    }).catch(fail($('#app')));
  };
  function cPickups() {
    api('GET', '/api/l/client/pickups').then(function (list) {
      $('#cbox').innerHTML = list.length ? list.map(function (p) {
        var steps = ['requested', 'assigned', 'collected', 'received', 'reported'], at = steps.indexOf(p.status);
        return '<div class="rcard"><div class="row" style="justify-content:space-between"><b>' + esc(p.code) + ' · ' + esc(p.patient.name) + '</b>' + stageChip(p.status) + '</div><div class="small">' + esc(p.tests.join(', ')) + ' · ' + esc(when(p.at)) + '</div>' +
          (p.status !== 'cancelled' ? '<div class="small">' + steps.map(function (s, i) { return (i <= at || (s === 'assigned' && p.status === 'reached') ? '● ' : '○ ') + s; }).join(' → ') + '</div>' : '<div class="small duetxt">Cancelled: ' + esc(p.cancel && p.cancel.reason) + '</div>') +
          (p.riderName ? '<div class="small">Rider: ' + esc(p.riderName) + (p.riderPhone ? ' · <a href="tel:' + esc(p.riderPhone) + '">' + esc(p.riderPhone) + '</a>' : '') + (p.loc ? ' · <a href="https://www.google.com/maps?q=' + p.loc.lat + ',' + p.loc.lng + '" target="_blank" rel="noopener">where is the rider</a>' : '') + '</div>' : '') +
          (p.labNo ? '<div class="small">Lab no. ' + esc(p.labNo) + '</div>' : '') + (['requested', 'assigned', 'reached'].indexOf(p.status) >= 0 ? '<button class="btn sm red" type="button" data-a="cp-cancel" data-id="' + esc(p.id) + '">Cancel</button>' : '') + '</div>';
      }).join('') : '<p class="muted">No pickups yet. Use “Request a pickup”.</p>';
    }).catch(fail($('#cbox')));
  }
  function cNew() {
    api('GET', '/api/l/client/tests').then(function (tests) {
      S.ctests = tests;
      $('#cbox').innerHTML = '<form class="card" data-form="cpnew"><div class="grid g3"><label class="f req">Patient name<input class="inp" name="name" required></label><label class="f">Age<input class="inp" name="age" inputmode="numeric"></label><label class="f">Sex<select class="inp" name="sex">' + opt('', '—') + opt('Male', 'Male') + opt('Female', 'Female') + '</select></label><label class="f">Mobile<input class="inp" name="phone" inputmode="tel"></label><label class="f">Referred by<input class="inp" name="refDoctor"></label><label class="f">When<input class="inp" name="when" placeholder="e.g. today 3 pm"></label></div>' +
        '<label class="f">Tests (tick or type)<input class="inp" name="tests" placeholder="e.g. CBC, LFT" id="cpTests"></label><div style="columns:240px;max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:6px">' + tests.map(function (t) { return '<label class="row small"><input type="checkbox" data-c="cpt" value="' + esc(t.code) + '"> ' + esc(t.code) + ' · ' + esc(t.name) + ' <span class="muted">' + (t.price != null ? money(t.price) : '') + '</span></label>'; }).join('') + '</div><label class="f">Note<input class="inp" name="note"></label><label class="row small"><input type="checkbox" name="urgent"> Urgent</label><div class="msg"></div><button class="btn" type="submit">Request pickup</button></form>';
    }).catch(fail($('#cbox')));
  }
  IN['ch:cpt'] = function () { $('#cpTests').value = $$('[data-c=cpt]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; }).join(', '); };
  F.cpnew = function (f) { api('POST', '/api/l/client/pickups', { patient: { name: f.name.value, age: f.age.value, sex: f.sex.value, phone: f.phone.value }, tests: f.tests.value, refDoctor: f.refDoctor.value, when: f.when.value, note: f.note.value, priority: f.urgent.checked ? 'urgent' : 'routine' }).then(function () { L.go('cdesk/pickups'); }).catch(fail($('.msg', f))); };
  A['cp-cancel'] = function (el) { var r = prompt('Why cancel?'); if (!r) return; api('POST', '/api/l/client/pickups/' + el.getAttribute('data-id') + '/cancel', { reason: r }).then(cPickups).catch(fail()); };
  function cReports() {
    api('GET', '/api/l/client/orders').then(function (list) {
      $('#cbox').innerHTML = '<div class="card">' + (list.length ? table(['Date', 'Lab no.', 'Patient', 'Tests', 'Status', 'Report'], list.map(function (o) { return tr([esc(bs(o.date)), esc(o.labNo), esc(o.patient.name) + ' <span class="small muted">' + esc(L.age(o.patient)) + '/' + esc(L.sx(o.patient)) + '</span>', esc(o.tests.map(function (t) { return t.code; }).join(', ')), chip(o.status), o.report ? '<a class="btn sm blue" href="/api/l/client/orders/' + esc(o.id) + '/pdf" target="_blank" rel="noopener">PDF</a>' : '']); })) : '<p class="muted">No orders yet.</p>') + '</div>';
    }).catch(fail($('#cbox')));
  }
  function cStatement() { $('#cbox').innerHTML = '<div class="card" id="cst"></div><a class="btn ghost sm" href="/api/l/client/statement?format=pdf" target="_blank" rel="noopener">Statement (PDF)</a> <a class="btn ghost sm" href="/api/l/client/statement?format=csv">Download ledger (CSV)</a>'; loadStatement('', '#cst', '/api/l/client/statement'); }

  // -------------------------------------------------------------- rider desk
  V.rider = function () {
    L.loading();
    api('GET', '/api/l/rider/jobs').then(function (j) {
      S.jobs = j.jobs;
      L.app('<h1>My pickups</h1>' + (j.jobs.length ? j.jobs.map(function (p) {
        var maps = p.mapsUrl || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(p.address || '');
        return '<div class="rcard"><div class="row" style="justify-content:space-between"><b>' + esc(p.code) + '</b>' + stageChip(p.status) + (p.priority === 'urgent' ? chip('stat', 'URGENT') : '') + '</div><div style="font-size:1.1rem"><b>' + esc(p.patient.name) + '</b> ' + esc(p.patient.age || '') + ' ' + esc(p.patient.sex || '') + '</div><div class="addr">' + esc(p.address || '—') + '</div><div class="small">' + esc(p.client || 'Home collection') + ' · ' + esc(p.tests.join(', ')) + (p.when ? ' · ' + esc(p.when) : '') + (p.note ? '<br>' + esc(p.note) : '') + '</div>' +
          '<div class="bigbtns" style="margin-top:8px">' + (p.patient.phone ? '<a class="btn blue" href="tel:' + esc(p.patient.phone) + '">Call</a>' : '<span></span>') + '<a class="btn ghost" href="' + esc(maps) + '" target="_blank" rel="noopener">Map</a>' +
          (p.status === 'assigned' ? '<button class="btn" type="button" data-a="rd-reached" data-id="' + esc(p.id) + '">Reached</button>' : '') + (['assigned', 'reached'].indexOf(p.status) >= 0 ? '<button class="btn green" type="button" data-a="rd-collect" data-id="' + esc(p.id) + '">Collected</button>' : '') + '</div>' +
          (['assigned', 'reached'].indexOf(p.status) >= 0 ? '<label class="row small" style="margin-top:8px"><input type="checkbox" data-c="rdshare" data-id="' + esc(p.id) + '"' + (p.share ? ' checked' : '') + '> Share my location with the lab and the client until I collect</label>' : '') + '</div>';
      }).join('') : '<p class="muted">No pickups for you now.</p>') + '<div id="rdmsg"></div>');
    }).catch(fail($('#app')));
  };
  A['rd-reached'] = function (el) { api('POST', '/api/l/rider/jobs/' + el.getAttribute('data-id') + '/reached', {}).then(V.rider).catch(fail($('#rdmsg'))); };
  A['rd-collect'] = function (el) {
    var tubes = prompt('How many tubes / containers?', '1'); if (!tubes) return;
    var amt = prompt('Money taken from the patient (Rs) — 0 if none', '0'); if (amt == null) return;
    var mode = Number(amt) > 0 ? (prompt('Paid by: cash, fonepay or esewa', 'cash') || 'cash') : '';
    api('POST', '/api/l/rider/jobs/' + el.getAttribute('data-id') + '/collected', { tubes: tubes, amount: amt, mode: mode }).then(function () { stopWatch(); V.rider(); }).catch(fail($('#rdmsg')));
  };
  var watch = null, watchJob = '';
  function stopWatch() { if (watch != null && navigator.geolocation) navigator.geolocation.clearWatch(watch); watch = null; }
  IN['ch:rdshare'] = function (el) {
    var id = el.getAttribute('data-id');
    if (!el.checked) { stopWatch(); api('POST', '/api/l/rider/jobs/' + id + '/location', { share: false }).catch(fail($('#rdmsg'))); return; }
    if (!navigator.geolocation) { el.checked = false; return flash($('#rdmsg'), 'This phone cannot share its location'); }
    stopWatch(); watchJob = id; var last = 0;
    watch = navigator.geolocation.watchPosition(function (pos) { if (Date.now() - last < 30000) return; last = Date.now(); api('POST', '/api/l/rider/jobs/' + watchJob + '/location', { lat: pos.coords.latitude, lng: pos.coords.longitude }).catch(function () { stopWatch(); }); }, function () { el.checked = false; stopWatch(); flash($('#rdmsg'), 'Location permission was not given'); }, { enableHighAccuracy: true, maximumAge: 30000 });
  };
}());
