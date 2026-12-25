/* NIKO Hospital — Phase 4 dashboard tabs: "Billing & price list" (Director, owner, management), "Pharmacy" (pharmacy
   staff; management read only) and the patient's "Bills". Builds on portal.js through window.NIKO_SITE.portal and
   uses receipt.js (window.NikoReceipt) for money and the 80 mm receipt. No inline scripts or handlers. */
(function () {
  'use strict';
  var N = window.NIKO_SITE, X = N && N.portal, RC = window.NikoReceipt;
  if (!X || !RC) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  var P = X.P, api = X.api, TABS = X.TABS, D = X.D, t = X.t, opt = X.opt, toast = X.toast, fail = X.fail, fmt = X.fmt, when = X.when;
  var rs = RC.rs, MODES = ['cash', 'fonepay', 'esewa', 'card', 'bank'], MODE = RC.MODES;
  var B = { view: 'bills', f: { q: '', from: '', to: '', status: '', kind: '' }, open: null, sfrom: '', sto: '' };
  var H = { view: 'dispense', cart: [], pt: null, walk: false, rx: null, sq: '', sale: null, pays: [{ mode: 'cash', amount: '', auto: true }], disc: '', reason: '', ret: null, ledger: null, plines: [] };

  function active(a, role) { return a.type === 'staff' && a.status === 'active' && a.staffRole === role; }
  function manager(a) { return a.seesAll || active(a, 'management'); }
  function pharmWrite(a) { return a.seesAll || active(a, 'pharmacy'); }
  function pharmRead(a) { return pharmWrite(a) || active(a, 'management'); }
  function chip(s) { return '<span class="status ' + esc(s === 'due' || s === 'partial' ? 'pending' : s) + '">' + esc(s) + '</span>'; }
  function head(title, right) { return '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + esc(title) + '</h2>' + (right ? '<span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + right + '</span>' : '') + '</div>'; }
  function subnav(cur, list, attr) { return '<div class="p4nav" role="tablist">' + list.map(function (x) { return '<button type="button" class="btn sm' + (x[0] === cur ? '' : ' ghost') + '" ' + attr + '="' + esc(x[0]) + '"' + (x[0] === cur ? ' aria-current="page"' : '') + '>' + esc(x[1]) + '</button>'; }).join('') + '</div>'; }
  function pdf(b) { return '<a class="btn xs ghost" href="api/b/bills/' + encodeURIComponent(b.id) + '/pdf" target="_blank" rel="noopener">' + icon('file') + 'PDF</a>'; }
  function today() { return N.today(); }
  function mins(a) { return a.reduce(function (s, x) { return s + Math.round((Number(x) || 0) * 100); }, 0) / 100; }
  function readFile(input) {
    return new Promise(function (ok, no) {
      var f = input.files && input.files[0]; if (!f) return no(new Error(t('Choose the CSV file', 'CSV फाइल छान्नुहोस्')));
      if (f.size > 4e6) return no(new Error(t('The file is too big (4 MB at most)', 'फाइल धेरै ठूलो भयो')));
      var r = new FileReader(); r.onload = function () { ok(String(r.result || '')); }; r.onerror = function () { no(new Error('Could not read the file')); }; r.readAsText(f);
    });
  }
  // 80 mm receipt through a hidden frame, so the dashboard page itself does not change.
  function printReceipt(bill) {
    var h = (N.C && N.C.hospital) || {};
    var hosp = { name: (h.name && (h.name.en || h.name)) || 'NIKO Hospital Pvt. Ltd.', address: (h.address && (h.address.en || h.address)) || '', phones: [h.phone24].concat(h.phones || []).filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }) };
    var fr = document.getElementById('p4print');
    if (!fr) { fr = document.createElement('iframe'); fr.id = 'p4print'; fr.title = 'print'; fr.setAttribute('aria-hidden', 'true'); fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:340px;height:200px;border:0;visibility:hidden'; document.body.appendChild(fr); }
    var d = fr.contentDocument;
    d.open(); d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(bill.no) + '</title><style id="pg"></style><style>html,body{margin:0;padding:0}' + RC.css + '</style></head><body>' + RC.html(bill, hosp, window.NikoBS) + '</body></html>'); d.close();
    d.getElementById('pg').textContent = '@page{size:80mm ' + RC.heightMm(bill, d.querySelector('.rcpt')) + 'mm;margin:0}'; // paper length from the laid-out receipt
    setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (_) { window.open('api/b/bills/' + encodeURIComponent(bill.id) + '/pdf', '_blank'); } }, 60);
  }
  X.printReceipt = printReceipt;

  // ------------------------------------------------------------ tabs
  var before = N.portalTabs;
  N.portalTabs = function (a, tabs) {
    tabs = (before ? before(a, tabs) : tabs) || tabs;
    var at = tabs.length - 1, add = [];
    if (a.type === 'patient') add.push(['bills', 'file', t('Bills', 'बिल')]);
    if (manager(a)) add.push(['billing', 'gauge', t('Billing & price list', 'बिलिङ र मूल्य सूची')]);
    if (pharmRead(a)) add.push(['pharmacy', 'pill', t('Pharmacy', 'फार्मेसी')]);
    tabs.splice.apply(tabs, [at, 0].concat(add));
    return tabs;
  };

  // ------------------------------------------------------ patient: bills
  TABS.bills = function () {
    api('GET', 'api/b/my').then(function (list) {
      D(head(t('My bills', 'मेरा बिल')) + '<p class="small muted">' + esc(t('Bills from the hospital counter and pharmacy for your registered hospital number. Open the PDF to print or save.', 'अस्पताल काउन्टर र फार्मेसीका बिलहरू । PDF खोलेर प्रिन्ट वा सेभ गर्नुहोस् ।')) + '</p>' +
        (list.length ? '<div class="list">' + list.map(function (b) {
          return '<div class="item"><div class="top"><h3>' + esc(b.no) + ' · ' + esc(rs(b.total)) + '</h3>' + chip(b.status) + '</div><div class="small muted">' + esc(fmt(b.date)) + ' · ' + esc(b.name) + (b.hn ? ' (' + esc(b.hn) + ')' : '') + ' · ' + esc(b.items.map(function (x) { return x.name; }).join(', ').slice(0, 140)) + '</div>' +
            (b.due > 0 && b.status !== 'cancelled' ? '<div class="small" style="color:#9b1c1c;font-weight:700">' + esc(t('Due', 'बाँकी')) + ': ' + esc(rs(b.due)) + '</div>' : '') + '<div class="acts">' + pdf(b) + '</div></div>';
        }).join('') + '</div>' : '<p class="empty">' + esc(t('No bills yet. Bills appear here when your hospital number is linked to this account at the counter.', 'अहिलेसम्म बिल छैन ।')) + '</p>'));
    }).catch(fail);
  };

  // ------------------------------------------------- billing & price list
  // Money → Settings → Price list (dash.js) draws the price list part of this tab, without its sub-tabs
  X.SETTINGS.prices = function () { TABS.billing(); };
  TABS.billing = function () {
    var v = P.host && P.host.id === 'prices' ? 'prices' : B.view;
    var nav = subnav(v, [['bills', t('Bills', 'बिल')], ['dues', t('Dues', 'बाँकी')], ['summary', t('Summary', 'सारांश')], ['prices', t('Price list', 'मूल्य सूची')]], 'data-p4b');
    if (v === 'prices') return billPrices(P.host ? '' : nav);
    if (v === 'dues') return api('GET', 'api/b/dues').then(function (list) {
      D(head(t('Billing & price list', 'बिलिङ र मूल्य सूची')) + nav + '<div class="card"><h3>' + esc(t('Money still due', 'बाँकी रकम')) + ' · ' + esc(rs(mins(list.map(function (g) { return g.due; })))) + '</h3>' +
        (list.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Patient', 'बिरामी')) + '</th><th>' + esc(t('Phone', 'फोन')) + '</th><th>' + esc(t('Bills', 'बिल')) + '</th><th>' + esc(t('Due', 'बाँकी')) + '</th></tr></thead><tbody>' + list.map(function (g) {
          return '<tr><td><b>' + esc(g.name) + '</b> <span class="small muted">' + esc(g.hn || t('walk-in', 'वाक-इन')) + '</span></td><td>' + esc(g.phone || '') + '</td><td class="small">' + g.bills.map(function (b) { return '<button type="button" class="btn xs ghost" data-p4="bopen" data-id="' + esc(b.id) + '">' + esc(b.no) + ' · ' + esc(rs(b.due)) + '</button>'; }).join(' ') + '</td><td><b style="color:#9b1c1c">' + esc(rs(g.due)) + '</b></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('Nothing due.', 'केही बाँकी छैन ।')) + '</p>') + '</div><div id="p4bill"></div>');
    }).catch(fail);
    if (v === 'summary') return billSummary(nav);
    var f = B.f, qs = '?q=' + encodeURIComponent(f.q) + '&from=' + encodeURIComponent(f.from) + '&to=' + encodeURIComponent(f.to) + '&status=' + encodeURIComponent(f.status) + '&kind=' + encodeURIComponent(f.kind);
    api('GET', 'api/b/bills' + qs).then(function (list) {
      D(head(t('Billing & price list', 'बिलिङ र मूल्य सूची'), '<a class="btn sm" href="counter.html#billing">' + esc(t('New bill at the counter', 'काउन्टरमा नयाँ बिल')) + '</a>') + nav +
        '<div class="filters p4f"><input type="search" data-p4c="bq" placeholder="' + esc(t('Bill no., name, NH-…, phone', 'बिल नं., नाम, फोन')) + '" value="' + esc(f.q) + '"><input type="date" data-p4c="bfrom" value="' + esc(f.from) + '" data-empty="' + esc(t('From date', 'देखि')) + '" aria-label="From"><input type="date" data-p4c="bto" value="' + esc(f.to) + '" data-empty="' + esc(t('To date', 'सम्म')) + '" aria-label="To">' +
        '<select data-p4c="bstatus">' + opt('', t('Any status', 'सबै')) + opt('open', t('With money due', 'बाँकी भएका'), f.status) + opt('paid', 'Paid', f.status) + opt('partial', 'Partial', f.status) + opt('due', 'Due', f.status) + opt('cancelled', 'Cancelled', f.status) + '</select>' +
        '<select data-p4c="bkind">' + opt('', t('Counter and pharmacy', 'सबै')) + opt('general', t('Counter', 'काउन्टर'), f.kind) + opt('pharmacy', t('Pharmacy', 'फार्मेसी'), f.kind) + '</select></div>' +
        '<div id="p4bill"></div>' +
        (list.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Bill no.', 'बिल नं.')) + '</th><th>' + esc(t('Date', 'मिति')) + '</th><th>' + esc(t('Patient', 'बिरामी')) + '</th><th>' + esc(t('Total', 'जम्मा')) + '</th><th>' + esc(t('Due', 'बाँकी')) + '</th><th></th><th></th></tr></thead><tbody>' + list.slice(0, 300).map(function (b) {
          return '<tr class="rowlink" data-p4="bopen" data-id="' + esc(b.id) + '"><td><b>' + esc(b.no) + '</b>' + (b.kind === 'pharmacy' ? ' <span class="small muted">' + esc(t('pharmacy', 'फार्मेसी')) + '</span>' : '') + '</td><td>' + esc(fmt(b.date)) + '</td><td>' + esc(b.name) + ' <span class="small muted">' + esc(b.hn) + '</span></td><td>' + esc(rs(b.total)) + (b.discount ? ' <span class="small muted">(−' + esc(RC.num(b.discount)) + ')</span>' : '') + '</td><td>' + (b.due > 0 && b.status !== 'cancelled' ? '<b style="color:#9b1c1c">' + esc(rs(b.due)) + '</b>' : '—') + '</td><td>' + chip(b.status) + '</td><td><button type="button" class="btn xs ghost" data-p4="bopen" data-id="' + esc(b.id) + '">' + esc(t('Open', 'खोल्नुहोस्')) + '</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No bills match.', 'बिल भेटिएन ।')) + '</p>'));
      var qi = $('[data-p4c=bq]'); if (B.focusQ && qi) { B.focusQ = false; qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }).catch(fail);
  };
  function billOpen(id) {
    api('GET', 'api/b/bills/' + encodeURIComponent(id)).then(function (j) {
      var b = j.bill, c = j.can, el = $('#p4bill'); if (!el) return;
      B.open = b;
      el.innerHTML = '<div class="card" style="margin-bottom:14px"><div class="top" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><h3 style="margin:0">' + esc(b.no) + ' · ' + esc(b.name) + ' <span class="small muted">' + esc(b.hn) + '</span></h3><span>' + chip(b.status) + ' <button type="button" class="btn xs ghost" data-p4="bclose">✕</button></span></div>' +
        '<p class="small muted">' + esc(fmt(b.date)) + ' · ' + esc(t('by', 'द्वारा')) + ' ' + esc(b.by) + (b.discount ? ' · ' + esc(t('discount', 'छुट')) + ' ' + esc(rs(b.discount)) + ' (' + esc(b.discountReason || '—') + ', ' + esc(b.discountBy) + ')' : '') + (b.cancel ? ' · <b>' + esc(t('cancelled', 'रद्द')) + '</b>: ' + esc(b.cancel.reason) + ' (' + esc(b.cancel.by) + ')' : '') + '</p>' +
        '<div class="table-wrap"><table><tbody>' + b.items.map(function (x) { return '<tr><td>' + esc(x.name) + ' <span class="small muted">' + esc(x.category) + '</span></td><td>' + esc(RC.num(x.qty)) + ' × ' + esc(RC.num(x.rate)) + '</td><td style="text-align:right">' + esc(RC.num(x.amount)) + '</td></tr>'; }).join('') +
        '<tr><th colspan="2">' + esc(t('Total', 'जम्मा')) + '</th><th style="text-align:right">' + esc(rs(b.total)) + '</th></tr>' +
        b.payments.map(function (p) { return '<tr><td>' + esc(t('Paid', 'भुक्तानी')) + ' · ' + esc(MODE[p.mode] || p.mode) + (p.ref ? ' · ' + esc(p.ref) : '') + '</td><td class="small muted">' + esc(when(p.at)) + ' · ' + esc(p.by) + '</td><td style="text-align:right">' + esc(RC.num(p.amount)) + '</td></tr>'; }).join('') +
        b.refunds.map(function (p) { return '<tr><td>' + esc(t('Refund', 'फिर्ता')) + ' · ' + esc(MODE[p.mode] || p.mode) + ' · ' + esc(p.reason) + '</td><td class="small muted">' + esc(when(p.at)) + ' · ' + esc(p.by) + '</td><td style="text-align:right">−' + esc(RC.num(p.amount)) + '</td></tr>'; }).join('') +
        '<tr><th colspan="2">' + esc(t('Due', 'बाँकी')) + '</th><th style="text-align:right">' + esc(rs(b.due)) + '</th></tr></tbody></table></div>' +
        '<div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">' + pdf(b) + '<button type="button" class="btn xs ghost" data-p4="breceipt">' + esc(t('Print receipt (80 mm)', 'रसिद प्रिन्ट')) + '</button></div>' +
        (c.refund ? '<form class="form-grid" data-p4form="refund" style="border-top:1px solid var(--line);padding-top:10px"><b>' + esc(t('Refund', 'फिर्ता')) + '</b><div class="two"><label class="f">' + esc(t('Amount (Rs)', 'रकम')) + '<input name="amount" inputmode="decimal" maxlength="10"></label><label class="f">' + esc(t('Given back by', 'माध्यम')) + '<select name="mode">' + MODES.map(function (m) { return opt(m, MODE[m]); }).join('') + '</select></label></div><label class="f">' + esc(t('Reason', 'कारण')) + '<input name="reason" maxlength="200" required></label><button class="btn sm" type="submit">' + esc(t('Give refund', 'फिर्ता दिनुहोस्')) + '</button><div class="msg" role="status"></div></form>' : '') +
        (c.cancel ? '<form class="form-grid" data-p4form="cancel" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px"><b>' + esc(t('Cancel this bill', 'बिल रद्द')) + '</b><p class="small muted" style="margin:0">' + esc(t('A cancelled bill keeps its number and prints CANCELLED. Money taken on it is given back with the cancellation' + (b.kind === 'pharmacy' ? ', and the medicines go back into stock.' : '.'), 'रद्द बिलको नम्बर रहन्छ । लिएको रकम फिर्ता हुन्छ ।')) + '</p><div class="two"><label class="f">' + esc(t('Reason', 'कारण')) + '<input name="reason" maxlength="200" required></label>' + (b.paid - (b.refunded || 0) > 0 ? '<label class="f">' + esc(t('Money given back by', 'फिर्ता माध्यम')) + ' (' + esc(rs(b.paid - (b.refunded || 0))) + ')<select name="mode">' + MODES.map(function (m) { return opt(m, MODE[m], (b.payments[0] || {}).mode); }).join('') + '</select></label>' : '') + '</div><button class="btn sm" type="submit" style="background:#9b1c1c">' + esc(t('Cancel bill', 'बिल रद्द गर्नुहोस्')) + '</button><div class="msg" role="status"></div></form>' : '') + '</div>';
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }).catch(function (e) { toast(e.message); });
  }
  function billPrices(nav) {
    api('GET', 'api/b/prices?all=1').then(function (j) {
      var cats = j.categories, q = (B.pq || '').toLowerCase();
      var list = j.list.filter(function (x) { return !q || (x.code + ' ' + x.name + ' ' + x.category).toLowerCase().indexOf(q) >= 0; });
      D(head(t('Billing & price list', 'बिलिङ र मूल्य सूची'), '<a class="btn sm ghost" href="api/b/prices.csv">' + icon('file') + esc(t('Download CSV', 'CSV डाउनलोड')) + '</a>') + nav +
        '<form class="card form-grid" data-p4form="price-add"><b>' + esc(t('Add an item', 'नयाँ आइटम')) + '</b><div class="p4row"><input name="name" maxlength="160" placeholder="' + esc(t('Name, e.g. Dressing (small)', 'नाम')) + '" required><select name="category">' + cats.filter(function (c) { return c !== 'Pharmacy'; }).map(function (c) { return opt(c, c, 'Procedure'); }).join('') + '</select><input name="price" inputmode="decimal" maxlength="10" placeholder="' + esc(t('Price (blank = at billing)', 'मूल्य')) + '"><input name="code" maxlength="30" placeholder="' + esc(t('Code (auto)', 'कोड')) + '"><button class="btn sm" type="submit">' + esc(t('Add', 'थप्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form>' +
        '<form class="card form-grid" data-p4form="price-import"><b>' + esc(t('Upload the price list (CSV)', 'मूल्य सूची अपलोड (CSV)')) + '</b><p class="small muted" style="margin:0">' + esc(t('Columns: Code, Name, Category, Price, Active. Rows with a known code change that item; new codes (or no code) add items. Download the CSV first, change it in Excel, then upload.', 'कोड मिल्ने पङ्क्ति अपडेट हुन्छ, नयाँ कोड थपिन्छ ।')) + '</p><div class="p4row"><input type="file" name="file" accept=".csv,text/csv"><button class="btn sm" type="submit">' + esc(t('Upload', 'अपलोड')) + '</button></div><div class="msg" role="status"></div></form>' +
        '<div class="filters p4f" style="grid-template-columns:1fr"><input type="search" data-p4c="pq" placeholder="' + esc(t('Search the price list', 'मूल्य सूचीमा खोज्नुहोस्')) + '" value="' + esc(B.pq || '') + '"></div>' +
        '<p class="small muted">' + list.length + ' ' + esc(t('items. Change a row and press Save on that row. A blank price means the rate is typed at billing.', 'आइटम । पङ्क्ति बदलेर सेभ थिच्नुहोस् ।')) + '</p>' +
        '<div class="table-wrap"><table class="p4t"><thead><tr><th>' + esc(t('Code', 'कोड')) + '</th><th>' + esc(t('Name', 'नाम')) + '</th><th>' + esc(t('Category', 'वर्ग')) + '</th><th>' + esc(t('Price (Rs)', 'मूल्य')) + '</th><th>' + esc(t('Active', 'सक्रिय')) + '</th><th></th></tr></thead><tbody>' + list.map(function (x) {
          return '<tr data-pid="' + esc(x.id) + '"' + (x.active ? '' : ' style="opacity:.6"') + '><td class="small"><b>' + esc(x.code) + '</b></td><td><input name="name" maxlength="160" value="' + esc(x.name) + '" aria-label="Name"></td><td><select name="category" aria-label="Category">' + cats.map(function (c) { return opt(c, c, x.category); }).join('') + '</select></td><td><input name="price" inputmode="decimal" maxlength="10" value="' + esc(x.price == null ? '' : x.price) + '" aria-label="Price" style="max-width:110px"></td><td><input type="checkbox" name="active"' + (x.active ? ' checked' : '') + ' aria-label="Active"></td><td><button type="button" class="btn xs ghost" data-p4="psave">' + esc(t('Save', 'सेभ')) + '</button></td></tr>';
        }).join('') + '</tbody></table></div>');
      var qi = $('[data-p4c=pq]'); if (B.focusQ && qi) { B.focusQ = false; qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }).catch(fail);
  }
  function billSummary(nav) {
    var from = B.sfrom || today(), to = B.sto || from;
    api('GET', 'api/b/summary?from=' + from + '&to=' + to).then(function (s) {
      var tbl = function (o, unit) { var ks = Object.keys(o); return ks.length ? '<div class="table-wrap"><table><tbody>' + ks.map(function (k) { return '<tr><th>' + esc(MODE[k] || k) + '</th><td>' + o[k].count + ' ' + esc(unit) + '</td><td><b>' + esc(rs(o[k].amount)) + '</b></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">—</p>'; };
      var range = 'from=' + from + '&to=' + to;
      D(head(t('Billing & price list', 'बिलिङ र मूल्य सूची')) + nav +
        '<div class="filters p4f"><label class="f">' + esc(t('From', 'देखि')) + '<input type="date" data-p4c="sfrom" value="' + esc(from) + '"></label><label class="f">' + esc(t('To', 'सम्म')) + '<input type="date" data-p4c="sto" value="' + esc(to) + '"></label><span style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><a class="btn sm ghost" href="api/b/bills.csv?' + range + '">' + icon('file') + esc(t('Bills (CSV)', 'बिल (CSV)')) + '</a><a class="btn sm ghost" href="api/b/payments.csv?' + range + '">' + icon('file') + esc(t('Payments & refunds (CSV)', 'भुक्तानी (CSV)')) + '</a></span></div>' +
        '<p class="small muted">' + esc(fmt(from)) + (to !== from ? ' – ' + esc(fmt(to)) : '') + '</p>' +
        '<div class="kpis">' + [[rs(s.collected), t('Collected', 'संकलन')], [rs(s.refunds), t('Refunds', 'फिर्ता')], [rs(s.net), t('Net', 'खुद')], [s.bills, t('Bills', 'बिल')], [rs(s.billed), t('Billed', 'बिल रकम')], [s.discounts.count + ' · ' + rs(s.discounts.amount), t('Discounts', 'छुट')], [s.cancelled, t('Cancelled bills', 'रद्द बिल')], [rs(s.duesOpen), t('Still due on these bills', 'बाँकी')]].map(function (x) { return '<div class="kpi"><b style="font-size:1.25rem">' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>' +
        '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px"><div class="card"><h3>' + esc(t('Collected by mode', 'माध्यम अनुसार संकलन')) + '</h3>' + tbl(s.byMode, t('payments', 'भुक्तानी')) + (Object.keys(s.refundsByMode).length ? '<h3 style="margin-top:10px">' + esc(t('Refunds by mode', 'माध्यम अनुसार फिर्ता')) + '</h3>' + tbl(s.refundsByMode, t('refunds', 'फिर्ता')) : '') + '</div>' +
        '<div class="card"><h3>' + esc(t('Billed by category', 'वर्ग अनुसार')) + '</h3>' + tbl(s.byCategory, t('lines', 'पङ्क्ति')) + '</div>' +
        '<div class="card"><h3>' + esc(t('By cashier', 'क्यासियर अनुसार')) + '</h3>' + (Object.keys(s.byCashier).length ? '<div class="table-wrap"><table><thead><tr><th></th><th>' + esc(t('Bills', 'बिल')) + '</th><th>' + esc(t('Collected', 'संकलन')) + '</th><th>' + esc(t('Refunds', 'फिर्ता')) + '</th></tr></thead><tbody>' + Object.keys(s.byCashier).map(function (k) { var c = s.byCashier[k]; return '<tr><th>' + esc(k) + '</th><td>' + c.bills + '</td><td>' + esc(rs(c.collected)) + '</td><td>' + esc(rs(c.refunds)) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">—</p>') + '</div></div>');
    }).catch(fail);
  }

  // ------------------------------------------------------------ pharmacy
  TABS.pharmacy = function () {
    var a = P.me, w = pharmWrite(a), v = H.view;
    var views = (w ? [['dispense', t('Dispense', 'वितरण')]] : []).concat([['stock', t('Stock & batches', 'स्टक र ब्याच')]], w ? [['purchase', t('Purchase entry', 'खरिद प्रविष्टि')]] : [], [['alerts', t('Alerts', 'सूचना')], ['reports', t('Reports', 'रिपोर्ट')], ['items', t('Medicines & opening stock', 'औषधि सूची')]]);
    if (!views.some(function (x) { return x[0] === v; })) v = H.view = views[0][0];
    var top = head(t('Pharmacy', 'फार्मेसी')) + (w ? '' : '<p class="small muted">' + esc(t('Management: stock, alerts and reports (read only).', 'व्यवस्थापन: हेर्न मात्र ।')) + '</p>') + subnav(v, views, 'data-p4h');
    ({ dispense: phDispense, stock: phStock, purchase: phPurchase, alerts: phAlerts, reports: phReports, items: phItems })[v](top, w);
  };

  // Dispense: customer, medicines (stock picks the batch, first expiry first), discount, payment → Pharmacy bill.
  function phDispense(top) {
    if (H.sale) return phSaleDone(top);
    var date = H.rxDate || today();
    Promise.all([api('GET', 'api/ph/rx?date=' + date), api('GET', 'api/ph/sales?date=' + today())]).then(function (r) {
      var rx = r[0], sales = r[1]; H.rxList = rx; H.sales = sales;
      D(top + '<div class="p4cols"><div>' +
        '<div class="card"><h3>' + esc(t('Customer', 'ग्राहक')) + '</h3>' +
        (H.pt ? '<p class="alert info" style="margin:0"><b>' + esc(H.pt.hn) + '</b> ' + esc(H.pt.name) + ' · ' + esc(H.pt.ageText || '') + ' / ' + esc(H.pt.sex || '') + (H.rx ? ' · ' + esc(t('prescription of', 'प्रिस्क्रिप्सन')) + ' ' + esc(H.rx.doctorName) : '') + ' <button type="button" class="btn xs ghost" data-p4="hunpick">' + esc(t('Change', 'बदल्नुहोस्')) + '</button></p>' :
          '<div class="picker" style="margin-bottom:8px"><label><input type="radio" name="p4who" data-p4c="hwho" value="reg"' + (H.walk ? '' : ' checked') + '> ' + esc(t('Registered patient', 'दर्ता बिरामी')) + '</label><label><input type="radio" name="p4who" data-p4c="hwho" value="walk"' + (H.walk ? ' checked' : '') + '> ' + esc(t('Walk-in customer', 'वाक-इन ग्राहक')) + '</label></div>' +
          (H.walk ? '<div class="p4row" id="p4walk"><input name="wname" maxlength="80" placeholder="' + esc(t('Name', 'नाम')) + '" value="' + esc((H.w || {}).name || '') + '" data-p4c="w-name"><input name="wage" maxlength="12" placeholder="' + esc(t('Age', 'उमेर')) + '" value="' + esc((H.w || {}).age || '') + '" data-p4c="w-age" style="max-width:90px"><select data-p4c="w-sex">' + opt('', t('Sex', 'लिङ्ग')) + ['Male', 'Female', 'Other'].map(function (s) { return opt(s, s, (H.w || {}).sex); }).join('') + '</select><input maxlength="20" placeholder="' + esc(t('Phone', 'फोन')) + '" value="' + esc((H.w || {}).phone || '') + '" data-p4c="w-phone"></div>' :
            '<input type="search" data-p4c="hpq" autocomplete="off" placeholder="' + esc(t('Search name, phone or NH-…', 'नाम, फोन वा NH-…')) + '"><div id="p4pres" class="picker" style="margin-top:6px"></div>')) + '</div>' +
        '<div class="card"><h3>' + esc(t('Medicines', 'औषधि')) + '</h3><input type="search" id="p4mq" data-p4c="hmq" autocomplete="off" placeholder="' + esc(t('Type the medicine (brand or generic), Enter to add', 'औषधिको नाम, Enter थिच्नुहोस्')) + '"><div id="p4sugs"></div>' +
        '<div class="table-wrap" style="margin-top:8px"><table class="p4t"><thead><tr><th>' + esc(t('Medicine', 'औषधि')) + '</th><th style="width:90px">' + esc(t('Qty', 'संख्या')) + '</th><th>' + esc(t('MRP', 'MRP')) + '</th><th>' + esc(t('Amount', 'रकम')) + '</th><th></th></tr></thead><tbody id="p4cart"></tbody></table></div>' +
        '<div class="p4row" style="margin-top:8px"><label class="f">' + esc(t('Discount (Rs)', 'छुट')) + '<input data-p4c="hdisc" inputmode="decimal" maxlength="9" value="' + esc(H.disc) + '" style="max-width:120px"></label><label class="f" style="flex:1">' + esc(t('Reason for discount', 'छुटको कारण')) + '<input data-p4c="hreason" maxlength="200" value="' + esc(H.reason) + '"></label></div>' +
        '<div id="p4pays"></div><div class="p4tot" id="p4tot"></div>' +
        '<div class="p4row" style="margin-top:10px"><button type="button" class="btn" data-p4="hsave" id="p4save">' + esc(t('Save bill and print receipt', 'बिल सेभ र रसिद प्रिन्ट')) + '</button><button type="button" class="btn ghost sm" data-p4="hclear">' + esc(t('Clear', 'खाली')) + '</button></div><div class="msg" id="p4msg" role="status"></div></div></div>' +
        '<div><div class="card"><h3>' + esc(t('Doctor prescriptions', 'डाक्टरको प्रिस्क्रिप्सन')) + '</h3><input type="date" data-p4c="rxdate" value="' + esc(date) + '" aria-label="Date"><p class="small muted">' + esc(t('From OPD records of patients registered at the counter. Matching medicines are suggested; check each one and type the quantity.', 'ओपीडीबाट । औषधि मिलाएर संख्या लेख्नुहोस् ।')) + '</p>' +
        (rx.length ? rx.map(function (p, i) {
          return '<div class="item" style="padding:10px"><div class="top"><h3 style="font-size:.95rem">' + esc(p.name) + ' <span class="small muted">' + esc(p.hn) + ' · ' + esc(p.age) + ' / ' + esc(p.sex) + '</span></h3>' + (p.dispensed ? '<span class="status done">' + esc(t('dispensed', 'दिइयो')) + '</span>' : '') + '</div><div class="small muted">' + esc(p.doctorName) + '</div><ol class="small" style="margin:6px 0 6px 18px;padding:0">' + p.lines.map(function (l) { return '<li>' + esc([l.brand, l.strength].filter(Boolean).join(' ')) + (l.generic ? ' <span class="muted">(' + esc(l.generic) + ')</span>' : '') + ' — ' + esc([l.dose, l.duration, l.instr].filter(Boolean).join(', ')) + (l.match ? ' <b style="color:#17603a">→ ' + esc(l.match.label) + ' (' + l.match.stock + ')</b>' : ' <b style="color:#9b1c1c">' + esc(t('not in stock list', 'सूचीमा छैन')) + '</b>') + '</li>'; }).join('') + '</ol><button type="button" class="btn xs" data-p4="hrx" data-i="' + i + '">' + esc(t('Dispense this', 'यो वितरण गर्नुहोस्')) + '</button></div>';
        }).join('') : '<p class="small muted">' + esc(t('No prescriptions for this day.', 'यो दिन प्रिस्क्रिप्सन छैन ।')) + '</p>') + '</div>' +
        '<div class="card"><h3>' + esc(t('Sales today', 'आजको बिक्री')) + '</h3>' + (sales.length ? sales.map(function (s) {
          var b = s.bill || {};
          return '<div class="item" style="padding:10px"><div class="top"><h3 style="font-size:.95rem">' + esc(s.billNo) + ' · ' + esc(s.name) + '</h3>' + chip(b.status || '') + '</div><div class="small muted">' + esc(rs(b.total)) + (b.refunded ? ' · ' + esc(t('refunded', 'फिर्ता')) + ' ' + esc(rs(b.refunded)) : '') + ' · ' + esc(s.lines.map(function (l) { return l.name + ' ×' + l.qty; }).join(', ')) + '</div>' +
            '<div class="acts">' + (b.id ? pdf(b) + '<button type="button" class="btn xs ghost" data-p4="hreceipt" data-id="' + esc(s.id) + '">' + esc(t('Receipt', 'रसिद')) + '</button>' : '') + (b.status !== 'cancelled' ? '<button type="button" class="btn xs ghost" data-p4="hret" data-id="' + esc(s.id) + '">' + esc(t('Return', 'फिर्ता')) + '</button>' : '') + (b.due > 0 && b.status !== 'cancelled' ? '<button type="button" class="btn xs" data-p4="hpay" data-id="' + esc(s.id) + '">' + esc(t('Take payment', 'भुक्तानी लिनुहोस्')) + ' ' + esc(rs(b.due)) + '</button>' : '') + '</div><div id="p4ret-' + esc(s.id) + '"></div></div>';
        }).join('') : '<p class="small muted">' + esc(t('No sales yet today.', 'आज बिक्री छैन ।')) + '</p>') + '</div></div></div>');
      drawCart(); drawPays();
    }).catch(fail);
  }
  // What the server will bill: the quantity taken from the batches in first-expiry order, each at its own MRP (paisa).
  function lineP(l) {
    var left = parseInt(l.qty, 10) || 0, sum = 0;
    (l.tiers || []).forEach(function (b) { var q = Math.min(left, b[0]); sum += q * Math.round(b[1] * 100); left -= q; });
    return sum + left * Math.round((l.mrp || 0) * 100);
  }
  function cartSums() {
    var sub = 0; H.cart.forEach(function (l) { sub += lineP(l); });
    var disc = Math.round((Number(H.disc) || 0) * 100), tot = Math.max(0, sub - disc), paid = 0;
    H.pays.forEach(function (p) { paid += Math.round((Number(p.amount) || 0) * 100); });
    return { sub: sub / 100, disc: disc / 100, total: tot / 100, paid: paid / 100, due: (tot - paid) / 100 };
  }
  function drawCart() {
    var el = $('#p4cart'); if (!el) return;
    el.innerHTML = H.cart.length ? H.cart.map(function (l, i) {
      var short = (parseInt(l.qty, 10) || 0) > l.stock;
      return '<tr><td><b>' + esc(l.label) + '</b><div class="small muted">' + esc(t('in stock', 'स्टकमा')) + ' ' + l.stock + (l.next ? ' · ' + esc(t('next expiry', 'म्याद')) + ' ' + esc(l.next) : '') + (l.rxLine ? ' · ' + esc(t('Rx', 'Rx')) + ': ' + esc(l.rxLine) : '') + '</div>' + '<div class="small" id="p4short' + i + '" style="color:#9b1c1c;font-weight:700"' + (short ? '' : ' hidden') + '>' + esc(t('Not enough in stock', 'स्टक पुगेन')) + '</div>' + '</td>' +
        '<td><input data-p4c="hqty" data-i="' + i + '" inputmode="numeric" maxlength="6" value="' + esc(l.qty) + '" aria-label="Quantity" style="max-width:80px"></td><td>' + esc(l.mrp != null ? RC.num(l.mrp) : '—') + ((l.tiers || []).some(function (b) { return b[1] !== l.mrp; }) ? '<div class="small muted">' + esc(t('batches differ', 'ब्याच अनुसार फरक')) + '</div>' : '') + '</td><td id="p4amt' + i + '">' + esc(RC.num(lineP(l) / 100)) + '</td><td><button type="button" class="btn xs ghost" data-p4="hrm" data-i="' + i + '" aria-label="Remove">✕</button></td></tr>';
    }).join('') : '<tr><td colspan="5" class="small muted">' + esc(t('No medicines yet.', 'औषधि छैन ।')) + '</td></tr>';
    drawTot();
  }
  function drawPays() {
    var el = $('#p4pays'); if (!el) return;
    el.innerHTML = H.pays.map(function (p, i) {
      return '<div class="p4row"><select data-p4c="hpmode" data-i="' + i + '" aria-label="Payment mode">' + MODES.map(function (m) { return opt(m, MODE[m], p.mode); }).join('') + '</select><input data-p4c="hpamt" data-i="' + i + '" inputmode="decimal" maxlength="9" value="' + esc(p.amount) + '" placeholder="' + esc(t('Amount paid', 'भुक्तानी रकम')) + '" aria-label="Amount" style="max-width:140px"><input data-p4c="hpref" data-i="' + i + '" maxlength="60" value="' + esc(p.ref || '') + '" placeholder="' + esc(t('Reference', 'सन्दर्भ')) + '" aria-label="Reference">' + (i ? '<button type="button" class="btn xs ghost" data-p4="hprm" data-i="' + i + '">✕</button>' : '<button type="button" class="btn xs ghost" data-p4="hsplit">+ ' + esc(t('Split', 'अर्को माध्यम')) + '</button>') + '</div>';
    }).join('');
  }
  function drawTot() {
    var s = cartSums();
    if (H.pays.length === 1 && H.pays[0].auto) { H.pays[0].amount = s.total ? String(s.total) : ''; var a0 = $('[data-p4c=hpamt][data-i="0"]'); if (a0) a0.value = H.pays[0].amount; s = cartSums(); }
    H.cart.forEach(function (l, i) { var c = $('#p4amt' + i); if (c) c.textContent = RC.num(lineP(l) / 100); });
    var el = $('#p4tot'); if (!el) return;
    el.innerHTML = '<span>' + esc(t('Subtotal (MRP)', 'जम्मा')) + '</span><b>' + esc(rs(s.sub)) + '</b>' + (s.disc ? '<span>' + esc(t('Discount', 'छुट')) + '</span><b>− ' + esc(rs(s.disc)) + '</b>' : '') + '<span class="big">' + esc(t('Total', 'कुल')) + '</span><b class="big">' + esc(rs(s.total)) + '</b><span>' + esc(t('Paid now', 'अहिले भुक्तानी')) + '</span><b>' + esc(rs(s.paid)) + '</b><span>' + esc(s.due < 0 ? t('Too much paid', 'बढी भुक्तानी') : t('Due', 'बाँकी')) + '</span><b' + (s.due ? ' style="color:#9b1c1c"' : '') + '>' + esc(rs(Math.abs(s.due))) + '</b>';
  }
  var mT = null, mN = 0;
  function medSearch(q) {
    clearTimeout(mT);
    mT = setTimeout(function () {
      var n = ++mN, el = $('#p4sugs'); if (!el) return;
      if (String(q).trim().length < 2) { el.innerHTML = ''; H.sugs = []; return; }
      api('GET', 'api/ph/items?q=' + encodeURIComponent(q)).then(function (j) { if (n !== mN) return; H.sugs = j.list.slice(0, 8); H.sug = 0; drawSugs(); }).catch(function () {});
    }, 180);
  }
  function drawSugs() {
    var el = $('#p4sugs'); if (!el) return;
    el.innerHTML = (H.sugs || []).length ? '<div class="p4sugs" role="listbox">' + H.sugs.map(function (x, i) {
      var s = x.stock;
      return '<div class="p4sug' + (i === H.sug ? ' on' : '') + '" role="option" data-p4="hadd" data-i="' + i + '"><span><b>' + esc(x.label) + '</b> <span class="small muted">' + esc(x.generic || '') + (x.rack ? ' · ' + esc(t('rack', 'र्‍याक')) + ' ' + esc(x.rack) : '') + '</span></span><span class="small">' + (s.qty ? s.qty + ' · ' + esc(rs(s.mrp)) + ' · ' + esc(t('exp', 'म्याद')) + ' ' + esc(s.nextExpiry) : '<b style="color:#9b1c1c">' + esc(t('out of stock', 'स्टक छैन')) + (s.expiredQty ? ' (' + s.expiredQty + ' ' + esc(t('expired', 'म्याद नाघेको')) + ')' : '') + '</b>') + '</span></div>';
    }).join('') + '</div>' : (String(($('#p4mq') || {}).value || '').trim().length >= 2 ? '<p class="small muted">' + esc(t('No medicine matches. Add it under “Medicines & opening stock”.', 'भेटिएन ।')) + '</p>' : '');
  }
  function addMed(x, qty, rxLine) {
    var i = H.cart.map(function (l) { return l.itemId; }).indexOf(x.id);
    if (i >= 0) { if (qty) H.cart[i].qty = String((parseInt(H.cart[i].qty, 10) || 0) + qty); }
    else H.cart.push({ itemId: x.id, label: x.label, qty: qty ? String(qty) : '', mrp: x.stock.mrp != null ? x.stock.mrp : x.mrpDefault, tiers: x.stock.tiers || [], stock: x.stock.qty, next: x.stock.nextExpiry, rxLine: rxLine || '' });
    drawCart();
  }
  var pT = null;
  function patSearch(q) {
    clearTimeout(pT);
    pT = setTimeout(function () {
      api('GET', 'api/ph/patients?q=' + encodeURIComponent(q)).then(function (list) {
        var el = $('#p4pres'); if (!el) return; H.plist = list;
        el.innerHTML = list.length ? list.map(function (p, i) { return '<button type="button" class="btn xs ghost" data-p4="hpick" data-i="' + i + '">' + esc(p.hn) + ' · ' + esc(p.name) + ' · ' + esc(p.age + ' ' + (p.ageUnit || 'Y')) + ' / ' + esc(p.sex) + '</button>'; }).join('') : (String(q).trim().length >= 2 ? '<span class="small muted">' + esc(t('No match. Use walk-in.', 'भेटिएन ।')) + '</span>' : '');
      }).catch(function () {});
    }, 220);
  }
  function saveSale() {
    var msg = $('#p4msg'), s = cartSums(), bad = function (m) { msg.innerHTML = '<span class="err">' + esc(m) + '</span>'; };
    if (H.busy) return;
    if (!H.pt && !(H.walk && H.w && String(H.w.name || '').trim().length >= 2)) return bad(t('Choose the patient, or type the walk-in customer’s name.', 'बिरामी छान्नुहोस् वा नाम लेख्नुहोस् ।'));
    if (!H.cart.length) return bad(t('Add at least one medicine.', 'कम्तीमा एउटा औषधि थप्नुहोस् ।'));
    for (var i = 0; i < H.cart.length; i++) if (!(parseInt(H.cart[i].qty, 10) > 0) || String(parseInt(H.cart[i].qty, 10)) !== String(H.cart[i].qty).trim()) return bad(t('Type a whole-number quantity for ', 'संख्या लेख्नुहोस्: ') + H.cart[i].label);
    if (s.due < 0) return bad(t('The payment is more than the total.', 'भुक्तानी कुलभन्दा बढी भयो ।'));
    var body = { lines: H.cart.map(function (l) { return { itemId: l.itemId, qty: parseInt(l.qty, 10) }; }), discount: H.disc || 0, discountReason: H.reason, payments: H.pays.filter(function (p) { return Number(p.amount) > 0; }).map(function (p) { return { amount: p.amount, mode: p.mode, ref: p.ref }; }) };
    if (H.pt) body.hpatientId = H.pt.id; else body.walkIn = H.w;
    if (H.rx) body.rx = { doctorId: H.rx.doctorId, opdId: H.rx.opdId };
    H.busy = true; $('#p4save').disabled = true; msg.innerHTML = '';
    api('POST', 'api/ph/sales', body).then(function (j) {
      H.busy = false; H.sale = j; resetCart(); TABS.pharmacy(); printReceipt(j.bill);
    }).catch(function (e) { H.busy = false; var b = $('#p4save'); if (b) b.disabled = false; bad(e.message); });
  }
  function resetCart() { H.cart = []; H.pt = null; H.walk = false; H.w = null; H.rx = null; H.disc = ''; H.reason = ''; H.pays = [{ mode: 'cash', amount: '', auto: true }]; }
  function phSaleDone(top) {
    var j = H.sale, b = j.bill;
    D(top + '<div class="card"><p class="alert info" style="margin-top:0">' + esc(t('Saved', 'सेभ भयो')) + ': <b>' + esc(b.no) + '</b> · ' + esc(b.name) + ' · ' + esc(rs(b.total)) + (b.due > 0 ? ' · <b style="color:#9b1c1c">' + esc(t('due', 'बाँकी')) + ' ' + esc(rs(b.due)) + '</b>' : '') + '</p>' +
      '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Medicine', 'औषधि')) + '</th><th>' + esc(t('Batch', 'ब्याच')) + '</th><th>' + esc(t('Expiry', 'म्याद')) + '</th><th>' + esc(t('Qty', 'संख्या')) + '</th></tr></thead><tbody>' + j.sale.lines.map(function (l) { return l.alloc.map(function (p) { return '<tr><td>' + esc(l.name) + '</td><td>' + esc(p.batchNo) + '</td><td>' + esc(p.expiry) + '</td><td>' + p.qty + '</td></tr>'; }).join(''); }).join('') + '</tbody></table></div>' +
      '<div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="btn sm" data-p4="hreceipt-last">' + esc(t('Print receipt again', 'रसिद फेरि प्रिन्ट')) + '</button>' + pdf(b) + '<button type="button" class="btn sm ghost" data-p4="hnext">' + esc(t('Next customer', 'अर्को ग्राहक')) + '</button></div></div>');
  }
  function retForm(s) {
    var el = $('#p4ret-' + s.id); if (!el) return;
    if (el.innerHTML) { el.innerHTML = ''; return; }
    el.innerHTML = '<form class="form-grid" data-p4form="return" data-id="' + esc(s.id) + '" style="margin-top:8px;border-top:1px solid var(--line);padding-top:8px">' + s.lines.map(function (l) { return l.alloc.map(function (p) { var can = p.qty - p.returned; return '<label class="p4row small" style="align-items:center">' + esc(l.name) + ' · ' + esc(p.batchNo) + ' (' + esc(t('can return', 'फिर्ता मिल्ने')) + ' ' + can + ')<input name="q-' + esc(p.batchId) + '" inputmode="numeric" maxlength="6" style="max-width:80px"' + (can ? '' : ' disabled') + '></label>'; }).join(''); }).join('') +
      '<div class="p4row"><input name="reason" maxlength="200" placeholder="' + esc(t('Reason', 'कारण')) + '" required style="flex:1"><select name="mode">' + MODES.map(function (m) { return opt(m, MODE[m]); }).join('') + '</select><button class="btn xs" type="submit">' + esc(t('Take back and refund', 'फिर्ता लिनुहोस्')) + '</button></div><div class="msg" role="status"></div></form>';
  }
  function payForm(s) {
    var el = $('#p4ret-' + s.id); if (!el) return;
    if (el.innerHTML) { el.innerHTML = ''; return; }
    el.innerHTML = '<form class="p4row" data-p4form="hpay" data-bill="' + esc(s.billId) + '" style="margin-top:8px"><select name="mode">' + MODES.map(function (m) { return opt(m, MODE[m]); }).join('') + '</select><input name="amount" inputmode="decimal" maxlength="9" value="' + esc(s.bill.due) + '" style="max-width:120px"><input name="ref" maxlength="60" placeholder="' + esc(t('Reference', 'सन्दर्भ')) + '"><button class="btn xs" type="submit">' + esc(t('Save', 'सेभ')) + '</button><div class="msg" role="status" style="flex-basis:100%"></div></form>';
  }

  function phStock(top, w) {
    api('GET', 'api/ph/stock?q=' + encodeURIComponent(H.stq || '')).then(function (list) {
      H.stock = list;
      D(top + '<div class="filters p4f" style="grid-template-columns:1fr"><input type="search" data-p4c="stq" placeholder="' + esc(t('Search medicine', 'औषधि खोज्नुहोस्')) + '" value="' + esc(H.stq || '') + '"></div><div id="p4ledger"></div>' +
        (list.length ? '<div class="table-wrap"><table class="p4t"><thead><tr><th>' + esc(t('Medicine', 'औषधि')) + '</th><th>' + esc(t('In stock', 'स्टक')) + '</th><th>' + esc(t('Batches (expiry · qty · MRP · cost)', 'ब्याच')) + '</th><th></th></tr></thead><tbody>' + list.map(function (it) {
          var low = it.reorderLevel > 0 && it.stock.qty <= it.reorderLevel;
          return '<tr><td><b>' + esc(it.label) + '</b><div class="small muted">' + esc(it.generic || '') + (it.rack ? ' · ' + esc(t('rack', 'र्‍याक')) + ' ' + esc(it.rack) : '') + (it.active === false ? ' · inactive' : '') + '</div></td><td><b' + (low ? ' style="color:#9b1c1c"' : '') + '>' + it.stock.qty + '</b> <span class="small muted">' + esc(it.unit || '') + (it.reorderLevel ? ' · ' + esc(t('re-order at', 'पुनः अर्डर')) + ' ' + it.reorderLevel : '') + '</span>' + (it.stock.expiredQty ? '<div class="small" style="color:#9b1c1c">' + it.stock.expiredQty + ' ' + esc(t('expired', 'म्याद नाघेको')) + '</div>' : '') + '</td>' +
            '<td class="small">' + (it.batchList.length ? it.batchList.map(function (b) { return '<div class="p4batch' + (b.expired ? ' x' : '') + '"><span><b>' + esc(b.batchNo) + '</b> · ' + esc(b.expiry) + ' · ' + b.qty + ' · ' + esc(RC.num(b.mrp)) + ' · ' + esc(RC.num(b.costRate)) + (b.expired ? ' · <b>' + esc(t('EXPIRED', 'म्याद नाघेको')) + '</b>' : '') + '</span>' + (w ? '<span><button type="button" class="btn xs ghost" data-p4="badj" data-id="' + esc(b.id) + '">' + esc(t('Adjust', 'मिलाउनुहोस्')) + '</button><button type="button" class="btn xs ghost" data-p4="bwo" data-id="' + esc(b.id) + '">' + esc(t('Write off', 'हटाउनुहोस्')) + '</button></span>' : '') + '</div><div id="p4b-' + esc(b.id) + '"></div>'; }).join('') : '—') + '</td>' +
            '<td><button type="button" class="btn xs ghost" data-p4="hledger" data-id="' + esc(it.id) + '">' + esc(t('Ledger', 'खाता')) + '</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="empty">' + esc(t('No medicines yet. Add them under “Medicines & opening stock”.', 'औषधि छैन ।')) + '</p>'));
      var qi = $('[data-p4c=stq]'); if (H.focusQ && qi) { H.focusQ = false; qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }).catch(fail);
  }
  function batchForm(id, wo) {
    var el = $('#p4b-' + id); if (!el) return;
    if (el.innerHTML) { el.innerHTML = ''; return; }
    el.innerHTML = '<form class="p4row" data-p4form="' + (wo ? 'writeoff' : 'adjust') + '" data-id="' + esc(id) + '" style="margin:4px 0 8px">' + (wo ? '' : '<input name="delta" inputmode="numeric" maxlength="7" placeholder="' + esc(t('change, e.g. -2 or 5', 'परिवर्तन, जस्तै -2')) + '" style="max-width:150px">') + '<input name="reason" maxlength="200" required placeholder="' + esc(wo ? t('Reason (e.g. expired, damaged)', 'कारण (म्याद नाघेको, बिग्रेको)') : t('Reason (e.g. stock count)', 'कारण')) + '" style="flex:1"><button class="btn xs" type="submit">' + esc(wo ? t('Write off all', 'सबै हटाउनुहोस्') : t('Save', 'सेभ')) + '</button><div class="msg" role="status" style="flex-basis:100%"></div></form>';
  }
  function ledger(id) {
    api('GET', 'api/ph/items/' + encodeURIComponent(id) + '/ledger').then(function (j) {
      var el = $('#p4ledger'); if (!el) return;
      el.innerHTML = '<div class="card" style="margin-bottom:14px"><div style="display:flex;justify-content:space-between"><h3 style="margin:0">' + esc(t('Ledger', 'खाता')) + ' · ' + esc(j.item.label) + ' · ' + esc(t('balance', 'बाँकी')) + ' ' + (j.lines[0] ? j.lines[0].balance : 0) + '</h3><button type="button" class="btn xs ghost" data-p4="lclose">✕</button></div><div class="table-wrap" style="max-height:360px;overflow:auto"><table><thead><tr><th>' + esc(t('When', 'कहिले')) + '</th><th>' + esc(t('Type', 'प्रकार')) + '</th><th>' + esc(t('Batch', 'ब्याच')) + '</th><th>' + esc(t('Qty', 'संख्या')) + '</th><th>' + esc(t('Balance', 'बाँकी')) + '</th><th>' + esc(t('Ref. / reason', 'सन्दर्भ')) + '</th><th>' + esc(t('By', 'द्वारा')) + '</th></tr></thead><tbody>' +
        j.lines.map(function (m) { return '<tr><td class="small">' + esc(when(m.at)) + '</td><td>' + esc(m.type) + '</td><td>' + esc(m.batchNo || '') + ' <span class="small muted">' + esc(m.expiry || '') + '</span></td><td><b>' + (m.qty > 0 ? '+' : '') + m.qty + '</b></td><td>' + m.balance + '</td><td class="small">' + esc(m.ref) + (m.reason ? ' · ' + esc(m.reason) : '') + '</td><td class="small">' + esc(m.by) + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }).catch(function (e) { toast(e.message); });
  }

  function phPurchase(top) {
    Promise.all([api('GET', 'api/ph/items'), api('GET', 'api/ph/purchases')]).then(function (r) {
      var items = r[0].list, list = r[1];
      H.pitems = items;
      if (!H.plines.length) H.plines = [{}];
      D(top + '<form class="card form-grid" data-p4form="purchase"><div class="p4row"><label class="f" style="flex:2">' + esc(t('Supplier', 'आपूर्तिकर्ता')) + '<input name="supplier" maxlength="120" required></label><label class="f">' + esc(t('Invoice no.', 'बिजक नं.')) + '<input name="invoiceNo" maxlength="60"></label><label class="f">' + esc(t('Date', 'मिति')) + '<input type="date" name="date" value="' + esc(today()) + '"></label></div>' +
        '<div class="table-wrap"><table class="p4t"><thead><tr><th>' + esc(t('Medicine', 'औषधि')) + '</th><th>' + esc(t('Batch no.', 'ब्याच नं.')) + '</th><th>' + esc(t('Expiry', 'म्याद')) + '</th><th>' + esc(t('Qty', 'संख्या')) + '</th><th>' + esc(t('Cost rate', 'खरिद दर')) + '</th><th>MRP</th><th></th></tr></thead><tbody>' + H.plines.map(function (l, i) {
          return '<tr><td><select name="itemId-' + i + '" required aria-label="Medicine">' + opt('', '— ' + t('choose', 'छान्नुहोस्') + ' —') + items.map(function (x) { return opt(x.id, x.label, l.itemId); }).join('') + '</select></td><td><input name="batchNo-' + i + '" maxlength="40" value="' + esc(l.batchNo || '') + '" aria-label="Batch no."></td><td><input type="month" name="expiry-' + i + '" value="' + esc(l.expiry || '') + '" aria-label="Expiry" placeholder="YYYY-MM"></td><td><input name="qty-' + i + '" inputmode="numeric" maxlength="7" value="' + esc(l.qty || '') + '" aria-label="Qty" style="max-width:80px"></td><td><input name="costRate-' + i + '" inputmode="decimal" maxlength="9" value="' + esc(l.costRate || '') + '" aria-label="Cost rate" style="max-width:90px"></td><td><input name="mrp-' + i + '" inputmode="decimal" maxlength="9" value="' + esc(l.mrp || '') + '" aria-label="MRP" style="max-width:90px"></td><td>' + (H.plines.length > 1 ? '<button type="button" class="btn xs ghost" data-p4="plrm" data-i="' + i + '">✕</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div><div class="p4row"><button type="button" class="btn sm ghost" data-p4="pladd">+ ' + esc(t('Line', 'पङ्क्ति')) + '</button><button class="btn" type="submit">' + esc(t('Save purchase (adds stock)', 'खरिद सेभ (स्टक थपिन्छ)')) + '</button></div><p class="small muted" style="margin:0">' + esc(t('A medicine not in the list? Add it first under “Medicines & opening stock”.', 'सूचीमा नभएको औषधि पहिले थप्नुहोस् ।')) + '</p><div class="msg" role="status"></div></form>' +
        '<div class="card"><h3>' + esc(t('Recent purchases', 'हालका खरिद')) + '</h3>' + (list.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Date', 'मिति')) + '</th><th>' + esc(t('Supplier', 'आपूर्तिकर्ता')) + '</th><th>' + esc(t('Invoice', 'बिजक')) + '</th><th>' + esc(t('Lines', 'पङ्क्ति')) + '</th><th>' + esc(t('Cost', 'लागत')) + '</th><th>' + esc(t('By', 'द्वारा')) + '</th></tr></thead><tbody>' + list.slice(0, 50).map(function (p) { return '<tr><td>' + esc(fmt(p.date)) + '</td><td>' + esc(p.supplier) + '</td><td>' + esc(p.invoiceNo) + '</td><td class="small">' + esc(p.lines.map(function (l) { return l.label + ' ×' + l.qty; }).join(', ')) + '</td><td>' + esc(rs(p.cost)) + '</td><td class="small">' + esc(p.by) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">—</p>') + '</div>');
    }).catch(fail);
  }
  function readPlines(f) {
    H.plines = H.plines.map(function (l, i) { var g = function (k) { var e = f.elements[k + '-' + i]; return e ? e.value.trim() : ''; }; return { itemId: g('itemId'), batchNo: g('batchNo'), expiry: g('expiry'), qty: g('qty'), costRate: g('costRate'), mrp: g('mrp') }; });
  }

  function phAlerts(top, w) {
    api('GET', 'api/ph/alerts').then(function (x) {
      var blist = function (list, wo) { return list.length ? '<div class="table-wrap"><table><tbody>' + list.map(function (b) { return '<tr><td><b>' + esc(b.label) + '</b></td><td>' + esc(b.batchNo) + '</td><td>' + esc(b.expiry) + '</td><td>' + b.qty + '</td><td>' + (wo && w ? '<button type="button" class="btn xs ghost" data-p4="bwo" data-id="' + esc(b.id) + '">' + esc(t('Write off', 'हटाउनुहोस्')) + '</button><div id="p4b-' + esc(b.id) + '"></div>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">' + esc(t('None.', 'छैन ।')) + '</p>'; };
      D(top + '<div class="kpis"><div class="kpi' + (x.low.length ? ' hot' : '') + '"><b>' + x.low.length + '</b><span>' + esc(t('At or below re-order level', 'पुनः अर्डर तहमा')) + '</span></div><div class="kpi' + (x.expiring.length ? ' hot' : '') + '"><b>' + x.expiring.length + '</b><span>' + esc(t('Batches expiring in 90 days', '९० दिनमा म्याद सकिने')) + '</span></div><div class="kpi' + (x.expired.length ? ' hot' : '') + '"><b>' + x.expired.length + '</b><span>' + esc(t('Expired batches still in stock', 'म्याद नाघेका ब्याच')) + '</span></div></div>' +
        '<div class="card"><h3>' + esc(t('Low stock', 'कम स्टक')) + '</h3>' + (x.low.length ? '<div class="table-wrap"><table><tbody>' + x.low.map(function (i) { return '<tr><td><b>' + esc(i.label) + '</b></td><td>' + i.stock.qty + ' ' + esc(i.unit || '') + '</td><td class="small muted">' + esc(t('re-order at', 'पुनः अर्डर')) + ' ' + i.reorderLevel + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">' + esc(t('None.', 'छैन ।')) + '</p>') + '</div>' +
        '<div class="card"><h3>' + esc(t('Expired — cannot be sold; write off with a reason', 'म्याद नाघेको — कारणसहित हटाउनुहोस्')) + '</h3>' + blist(x.expired, true) + '</div>' +
        '<div class="card"><h3>' + esc(t('Expiring within 90 days', '९० दिनभित्र म्याद सकिने')) + '</h3>' + blist(x.expiring, false) + '</div>');
    }).catch(fail);
  }
  function phReports(top) {
    var from = H.rfrom || today(), to = H.rto || from;
    Promise.all([api('GET', 'api/ph/reports/valuation'), api('GET', 'api/ph/reports/sales?from=' + from + '&to=' + to), api('GET', 'api/ph/check')]).then(function (r) {
      var v = r[0], s = r[1], c = r[2];
      D(top + '<div class="card"><h3>' + esc(t('Sales', 'बिक्री')) + '</h3><div class="filters p4f"><label class="f">' + esc(t('From', 'देखि')) + '<input type="date" data-p4c="rfrom" value="' + esc(from) + '"></label><label class="f">' + esc(t('To', 'सम्म')) + '<input type="date" data-p4c="rto" value="' + esc(to) + '"></label><span style="display:flex;align-items:end"><a class="btn sm ghost" href="api/ph/reports/sales?csv=1&from=' + from + '&to=' + to + '">' + icon('file') + 'CSV</a></span></div>' +
        '<div class="kpis">' + [[s.sales, t('Sales', 'बिक्री')], [rs(s.billed), t('Billed', 'बिल रकम')], [rs(s.returned), t('Returns refunded', 'फिर्ता')], [rs(s.net), t('Net', 'खुद')], [s.cancelled, t('Cancelled', 'रद्द')]].map(function (x) { return '<div class="kpi"><b style="font-size:1.25rem">' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>' +
        (s.rows.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Medicine', 'औषधि')) + '</th><th>' + esc(t('Sold', 'बिक्री')) + '</th><th>' + esc(t('Returned', 'फिर्ता')) + '</th><th>' + esc(t('Amount (MRP)', 'रकम')) + '</th></tr></thead><tbody>' + s.rows.map(function (x) { return '<tr><td>' + esc(x.label) + '</td><td>' + x.qty + '</td><td>' + x.returned + '</td><td>' + esc(rs(x.amount)) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') + '</div>' +
        '<div class="card"><h3>' + esc(t('Stock value now', 'हालको स्टक मूल्य')) + '</h3><div class="kpis">' + [[rs(v.cost), t('At cost', 'लागतमा')], [rs(v.mrp), t('At MRP', 'MRP मा')], [rs(v.expiredCost), t('Expired (cost)', 'म्याद नाघेको')]].map(function (x) { return '<div class="kpi"><b style="font-size:1.25rem">' + esc(x[0]) + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div>' +
        (v.rows.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Medicine', 'औषधि')) + '</th><th>' + esc(t('Qty', 'संख्या')) + '</th><th>' + esc(t('Cost', 'लागत')) + '</th><th>MRP</th><th>' + esc(t('Expired', 'म्याद नाघेको')) + '</th></tr></thead><tbody>' + v.rows.map(function (x) { return '<tr><td>' + esc(x.label) + '</td><td>' + x.qty + '</td><td>' + esc(rs(x.cost)) + '</td><td>' + esc(rs(x.mrp)) + '</td><td>' + (x.expiredQty ? x.expiredQty + ' · ' + esc(rs(x.expiredCost)) : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') + '</div>' +
        '<p class="small ' + (c.mismatches.length ? '' : 'muted') + '"' + (c.mismatches.length ? ' style="color:#9b1c1c;font-weight:700"' : '') + '>' + esc(t('Stock ledger check', 'स्टक खाता जाँच')) + ': ' + (c.mismatches.length ? c.mismatches.length + ' ' + esc(t('batches do not match their ledger — tell the administrator.', 'ब्याच मिलेनन् ।')) : esc(t('every batch matches its ledger', 'सबै मिल्छ')) + ' (' + c.batches + ' ' + esc(t('batches', 'ब्याच')) + ', ' + c.moves + ' ' + esc(t('entries', 'प्रविष्टि')) + ')') + '</p>');
    }).catch(fail);
  }
  function phItems(top, w) {
    api('GET', 'api/ph/items?all=1').then(function (j) {
      var forms = j.forms, list = j.list;
      D(top + (w ? '<form class="card form-grid" data-p4form="item-add"><b>' + esc(t('Add a medicine', 'औषधि थप्नुहोस्')) + '</b><div class="p4row"><input name="name" maxlength="100" required placeholder="' + esc(t('Brand / name', 'नाम')) + '" style="flex:2"><input name="generic" maxlength="120" placeholder="' + esc(t('Generic', 'जेनेरिक')) + '" style="flex:2"><select name="form">' + forms.map(function (f) { return opt(f, f, 'Tab'); }).join('') + '</select><input name="strength" maxlength="40" placeholder="' + esc(t('Strength', 'मात्रा')) + '" style="max-width:110px"></div><div class="p4row"><input name="unit" maxlength="20" placeholder="' + esc(t('Unit (tab, bottle…)', 'एकाइ')) + '" style="max-width:150px"><input name="rack" maxlength="20" placeholder="' + esc(t('Rack', 'र्‍याक')) + '" style="max-width:100px"><input name="reorderLevel" inputmode="numeric" maxlength="6" placeholder="' + esc(t('Re-order level', 'पुनः अर्डर तह')) + '" style="max-width:150px"><input name="mrpDefault" inputmode="decimal" maxlength="9" placeholder="MRP" style="max-width:100px"><button class="btn sm" type="submit">' + esc(t('Add', 'थप्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form>' +
        '<form class="card form-grid" data-p4form="ph-import"><b>' + esc(t('Opening stock — upload CSV', 'सुरुको स्टक — CSV अपलोड')) + '</b><p class="small muted" style="margin:0">' + esc(t('Download the template, fill one row per batch in Excel (Name, Generic, Form, Strength, Unit, Rack, Reorder level, MRP, Batch no, Expiry YYYY-MM, Qty, Cost rate, Supplier), save as CSV and upload. A medicine already in the list is matched by name + strength + form; each row with a quantity adds a batch.', 'टेम्प्लेट डाउनलोड गरी भरेर अपलोड गर्नुहोस् ।')) + '</p><div class="p4row"><a class="btn sm ghost" href="api/ph/import-template.csv">' + icon('file') + esc(t('Download template', 'टेम्प्लेट डाउनलोड')) + '</a><input type="file" name="file" accept=".csv,text/csv"><button class="btn sm" type="submit">' + esc(t('Upload', 'अपलोड')) + '</button></div><div class="msg" role="status"></div></form>' : '') +
        '<div class="table-wrap"><table class="p4t"><thead><tr><th>' + esc(t('Medicine', 'औषधि')) + '</th><th>' + esc(t('Generic', 'जेनेरिक')) + '</th><th>' + esc(t('Rack', 'र्‍याक')) + '</th><th>' + esc(t('Re-order', 'पुनः अर्डर')) + '</th><th>MRP</th><th>' + esc(t('Stock', 'स्टक')) + '</th>' + (w ? '<th>' + esc(t('Active', 'सक्रिय')) + '</th><th></th>' : '') + '</tr></thead><tbody>' + list.map(function (x) {
          return w ? '<tr data-iid="' + esc(x.id) + '"><td><b>' + esc(x.label) + '</b></td><td><input name="generic" maxlength="120" value="' + esc(x.generic || '') + '" aria-label="Generic"></td><td><input name="rack" maxlength="20" value="' + esc(x.rack || '') + '" style="max-width:80px" aria-label="Rack"></td><td><input name="reorderLevel" inputmode="numeric" maxlength="6" value="' + esc(x.reorderLevel || 0) + '" style="max-width:80px" aria-label="Re-order level"></td><td><input name="mrpDefault" inputmode="decimal" maxlength="9" value="' + esc(x.mrpDefault == null ? '' : x.mrpDefault) + '" style="max-width:90px" aria-label="MRP"></td><td>' + x.stock.qty + '</td><td><input type="checkbox" name="active"' + (x.active !== false ? ' checked' : '') + ' aria-label="Active"></td><td><button type="button" class="btn xs ghost" data-p4="isave">' + esc(t('Save', 'सेभ')) + '</button></td></tr>'
            : '<tr><td><b>' + esc(x.label) + '</b></td><td>' + esc(x.generic || '') + '</td><td>' + esc(x.rack || '') + '</td><td>' + (x.reorderLevel || 0) + '</td><td>' + esc(x.mrpDefault == null ? '' : RC.num(x.mrpDefault)) + '</td><td>' + x.stock.qty + '</td></tr>';
        }).join('') + '</tbody></table></div>');
    }).catch(fail);
  }

  // ------------------------------------------------------------ events
  var qT = null;
  document.addEventListener('click', function (e) {
    var nb = e.target.closest('[data-p4b]'); if (nb) { B.view = nb.getAttribute('data-p4b'); TABS.billing(); return; }
    var nh = e.target.closest('[data-p4h]'); if (nh) { H.view = nh.getAttribute('data-p4h'); H.sale = null; TABS.pharmacy(); return; }
    var el = e.target.closest('[data-p4]'); if (!el) return;
    var a = el.getAttribute('data-p4'), id = el.getAttribute('data-id'), i = +el.getAttribute('data-i');
    if (a === 'bopen') { if (!String(window.getSelection())) billOpen(id); } // selecting text in a row does not open it
    else if (a === 'bclose') { var bx = $('#p4bill'); if (bx) bx.innerHTML = ''; }
    else if (a === 'breceipt') { if (B.open) printReceipt(B.open); }
    else if (a === 'psave') {
      var tr = el.closest('tr'), g = function (n) { return $('[name=' + n + ']', tr); };
      el.disabled = true;
      api('PATCH', 'api/b/prices/' + encodeURIComponent(tr.getAttribute('data-pid')), { name: g('name').value, category: g('category').value, price: g('price').value, active: g('active').checked })
        .then(function () { el.disabled = false; toast(t('Saved', 'सेभ भयो')); tr.style.opacity = g('active').checked ? '' : '.6'; }).catch(function (er) { el.disabled = false; toast(er.message); });
    }
    else if (a === 'isave') {
      var tr2 = el.closest('tr'), g2 = function (n) { return $('[name=' + n + ']', tr2); };
      el.disabled = true;
      api('PATCH', 'api/ph/items/' + encodeURIComponent(tr2.getAttribute('data-iid')), { generic: g2('generic').value, rack: g2('rack').value, reorderLevel: g2('reorderLevel').value, mrpDefault: g2('mrpDefault').value, active: g2('active').checked })
        .then(function () { el.disabled = false; toast(t('Saved', 'सेभ भयो')); }).catch(function (er) { el.disabled = false; toast(er.message); });
    }
    else if (a === 'hunpick') { H.pt = null; H.rx = null; TABS.pharmacy(); }
    else if (a === 'hpick') { var pk = H.plist[i]; H.pt = { id: pk.id, hn: pk.hn, name: pk.name, sex: pk.sex, ageText: pk.age !== '' && pk.age != null ? pk.age + ' ' + (pk.ageUnit || 'Y') : '' }; TABS.pharmacy(); }
    else if (a === 'hadd') { var x = (H.sugs || [])[i]; if (x) { addMed(x, 0); var mq = $('#p4mq'); if (mq) mq.value = ''; H.sugs = []; drawSugs(); var qi = $('[data-p4c=hqty][data-i="' + H.cart.map(function (l) { return l.itemId; }).indexOf(x.id) + '"]'); if (qi) qi.focus(); } }
    else if (a === 'hrm') { H.cart.splice(i, 1); drawCart(); }
    else if (a === 'hsplit') { H.pays[0].auto = false; H.pays.push({ mode: 'fonepay', amount: '' }); drawPays(); drawTot(); }
    else if (a === 'hprm') { H.pays.splice(i, 1); drawPays(); drawTot(); }
    else if (a === 'hsave') saveSale();
    else if (a === 'hclear') { resetCart(); TABS.pharmacy(); }
    else if (a === 'hnext') { H.sale = null; TABS.pharmacy(); }
    else if (a === 'hreceipt-last') { if (H.sale) printReceipt(H.sale.bill); }
    else if (a === 'hreceipt') { var s0 = (H.sales || []).filter(function (s) { return s.id === id; })[0]; if (s0 && s0.bill) printReceipt(s0.bill); }
    else if (a === 'hret') { var s1 = (H.sales || []).filter(function (s) { return s.id === id; })[0]; if (s1) retForm(s1); }
    else if (a === 'hpay') { var s2 = (H.sales || []).filter(function (s) { return s.id === id; })[0]; if (s2) payForm(s2); }
    else if (a === 'hrx') {
      var p = H.rxList[i]; if (!p) return;
      resetCart(); H.pt = { id: p.hpatientId, hn: p.hn, name: p.name, ageText: p.age, sex: p.sex }; H.rx = p;
      // matched medicines go in with no quantity: the pharmacist types it from the dose and duration
      api('GET', 'api/ph/items').then(function (j) {
        p.lines.forEach(function (l) { if (!l.match) return; var it = j.list.filter(function (x) { return x.id === l.match.itemId; })[0]; if (it) addMed(it, 0, [l.dose, l.duration].filter(Boolean).join(', ')); });
        TABS.pharmacy();
      }).catch(function (er) { toast(er.message); });
    }
    else if (a === 'badj' || a === 'bwo') batchForm(id, a === 'bwo');
    else if (a === 'hledger') ledger(id);
    else if (a === 'lclose') { var lx = $('#p4ledger'); if (lx) lx.innerHTML = ''; }
    else if (a === 'pladd' || a === 'plrm') { var pf = $('[data-p4form=purchase]'); if (pf) readPlines(pf); if (a === 'pladd') H.plines.push({}); else H.plines.splice(i, 1); TABS.pharmacy(); }
  });
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p4c'); if (!c) return;
    var v = e.target.value, i = +e.target.getAttribute('data-i');
    if (c === 'bq' || c === 'pq' || c === 'stq') {
      clearTimeout(qT);
      qT = setTimeout(function () { if (c === 'bq') { B.f.q = v; B.focusQ = true; TABS.billing(); } else if (c === 'pq') { B.pq = v; B.focusQ = true; TABS.billing(); } else { H.stq = v; H.focusQ = true; TABS.pharmacy(); } }, 300);
    }
    else if (c === 'hpq') patSearch(v);
    else if (c === 'hmq') medSearch(v);
    else if (c === 'hqty') { H.cart[i].qty = v; drawTot(); var sh = $('#p4short' + i); if (sh) sh.hidden = !((parseInt(v, 10) || 0) > H.cart[i].stock); }
    else if (c === 'hpamt') { H.pays[i].amount = v; H.pays[i].auto = false; drawTot(); }
    else if (c === 'hpref') H.pays[i].ref = v;
    else if (c === 'hdisc') { H.disc = v; drawTot(); }
    else if (c === 'hreason') H.reason = v;
    else if (c.indexOf('w-') === 0) { H.w = H.w || {}; H.w[c.slice(2)] = v; }
  });
  document.addEventListener('keydown', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p4c');
    if (c === 'hmq') {
      var n = (H.sugs || []).length;
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); H.sug = (H.sug + 1) % n; drawSugs(); }
      else if (e.key === 'ArrowUp' && n) { e.preventDefault(); H.sug = (H.sug - 1 + n) % n; drawSugs(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (n) { var x = H.sugs[H.sug || 0]; addMed(x, 0); e.target.value = ''; H.sugs = []; drawSugs(); var qi = $('[data-p4c=hqty][data-i="' + H.cart.map(function (l) { return l.itemId; }).indexOf(x.id) + '"]'); if (qi) qi.focus(); } }
    } else if (c === 'hqty' && e.key === 'Enter') { e.preventDefault(); var m = $('#p4mq'); if (m) m.focus(); }
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p4c'); if (!c) return;
    var v = e.target.value;
    if (c === 'bfrom') { B.f.from = v; TABS.billing(); } else if (c === 'bto') { B.f.to = v; TABS.billing(); }
    else if (c === 'bstatus') { B.f.status = v; TABS.billing(); } else if (c === 'bkind') { B.f.kind = v; TABS.billing(); }
    else if (c === 'sfrom') { B.sfrom = v; if (B.sto && B.sto < v) B.sto = v; TABS.billing(); } else if (c === 'sto') { B.sto = v; TABS.billing(); }
    else if (c === 'rfrom') { H.rfrom = v; if (H.rto && H.rto < v) H.rto = v; TABS.pharmacy(); } else if (c === 'rto') { H.rto = v; TABS.pharmacy(); }
    else if (c === 'rxdate') { H.rxDate = v; TABS.pharmacy(); }
    else if (c === 'hwho') { H.walk = v === 'walk'; TABS.pharmacy(); }
    else if (c === 'hpmode') H.pays[+e.target.getAttribute('data-i')].mode = v;
    else if (c === 'w-sex') { H.w = H.w || {}; H.w.sex = v; }
  });
  document.addEventListener('submit', function (e) {
    var f = e.target, k = f.getAttribute('data-p4form'); if (!k) return;
    e.preventDefault();
    var msg = $('.msg', f), bad = function (er) { if (msg) msg.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; }, ok = function (m) { if (msg) msg.innerHTML = '<span class="ok">' + esc(m) + '</span>'; };
    var btn = $('button[type=submit]', f); if (btn) btn.disabled = true;
    var done = function () { if (btn) btn.disabled = false; };
    var run = function (p) { return p.then(function (r) { done(); return r; }, function (er) { done(); bad(er); throw er; }); };
    if (k === 'refund') run(api('POST', 'api/b/bills/' + encodeURIComponent(B.open.id) + '/refund', { amount: f.amount.value.trim(), mode: f.mode.value, reason: f.reason.value })).then(function (j) { toast(t('Refund saved', 'फिर्ता सेभ भयो')); billOpen(j.bill.id); }).catch(function () {});
    else if (k === 'cancel') {
      if (!confirm(t('Cancel bill ', 'बिल रद्द गर्ने ') + B.open.no + '?')) return done();
      run(api('POST', 'api/b/bills/' + encodeURIComponent(B.open.id) + '/cancel', { reason: f.reason.value, refundMode: f.mode ? f.mode.value : '' })).then(function (j) { toast(t('Bill cancelled', 'बिल रद्द भयो')); TABS.billing(); setTimeout(function () { billOpen(j.bill.id); }, 300); }).catch(function () {});
    }
    else if (k === 'price-add') run(api('POST', 'api/b/prices', { name: f.name.value, category: f.category.value, price: f.price.value, code: f.code.value })).then(function (j) { toast(t('Added', 'थपियो') + ' ' + j.price.code); TABS.billing(); }).catch(function () {});
    else if (k === 'price-import') run(readFile(f.file).then(function (text) { return api('POST', 'api/b/prices/import', { csv: text }); })).then(function (j) { ok(t('Added', 'थपियो') + ' ' + j.added + ', ' + t('changed', 'बदलियो') + ' ' + j.updated + (j.errors.length ? '. ' + j.errors.length + ' ' + t('rows not taken', 'पङ्क्ति लिइएन') + ': ' + j.errors.slice(0, 5).join('; ') : '')); }).catch(function () {});
    else if (k === 'return') {
      var lines = []; $$('input[name^="q-"]', f).forEach(function (inp) { if (inp.value.trim()) lines.push({ batchId: inp.name.slice(2), qty: Number(inp.value.trim()) }); });
      run(api('POST', 'api/ph/sales/' + encodeURIComponent(f.getAttribute('data-id')) + '/return', { lines: lines, reason: f.reason.value, mode: f.mode.value })).then(function (j) { toast(t('Returned. Refund', 'फिर्ता भयो । रकम') + ' ' + rs(j.refund)); TABS.pharmacy(); }).catch(function () {});
    }
    else if (k === 'hpay') run(api('POST', 'api/b/bills/' + encodeURIComponent(f.getAttribute('data-bill')) + '/pay', { amount: f.amount.value.trim(), mode: f.mode.value, ref: f.ref.value })).then(function (j) { printReceipt(j.bill); TABS.pharmacy(); }).catch(function () {});
    else if (k === 'adjust' || k === 'writeoff') {
      if (k === 'writeoff' && !confirm(t('Write off everything left in this batch?', 'यो ब्याचको सबै हटाउने?'))) return done();
      run(api('POST', 'api/ph/batches/' + encodeURIComponent(f.getAttribute('data-id')) + '/' + (k === 'writeoff' ? 'writeoff' : 'adjust'), { delta: f.delta ? f.delta.value.trim() : undefined, reason: f.reason.value })).then(function () { toast(t('Saved', 'सेभ भयो')); TABS.pharmacy(); }).catch(function () {});
    }
    else if (k === 'purchase') {
      readPlines(f);
      run(api('POST', 'api/ph/purchases', { supplier: f.supplier.value, invoiceNo: f.invoiceNo.value, date: f.date.value, lines: H.plines })).then(function (j) { H.plines = []; toast(t('Purchase saved', 'खरिद सेभ भयो') + ' · ' + rs(j.purchase.cost)); TABS.pharmacy(); }).catch(function () {});
    }
    else if (k === 'item-add') run(api('POST', 'api/ph/items', { name: f.name.value, generic: f.generic.value, form: f.form.value, strength: f.strength.value, unit: f.unit.value, rack: f.rack.value, reorderLevel: f.reorderLevel.value, mrpDefault: f.mrpDefault.value })).then(function (j) { toast(t('Added', 'थपियो') + ' ' + j.item.label); TABS.pharmacy(); }).catch(function () {});
    else if (k === 'ph-import') run(readFile(f.file).then(function (text) { return api('POST', 'api/ph/import', { csv: text }); })).then(function (j) { ok(t('Medicines added', 'औषधि थपियो') + ' ' + j.itemsAdded + ', ' + t('updated', 'अपडेट') + ' ' + j.itemsUpdated + ', ' + t('batches added', 'ब्याच थपियो') + ' ' + j.batches + (j.errors.length ? '. ' + j.errors.length + ' ' + t('rows not taken', 'पङ्क्ति लिइएन') + ': ' + j.errors.slice(0, 5).join('; ') : '')); }).catch(function () {});
    else done();
  });
}());
