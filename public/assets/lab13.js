/* NIKO Hospital — lab portal, part 13: "Print options" (feature labPrintOpts). The owner's rule: while printing, staff
   tick which lab personnel show on the report and switch remarks on or off. Every Print / View button of the lab
   portal that opens one of our reports (order page, Quick Report — also the print after "Save & approve" —,
   Investigation list, print list, reports to send, combined report) first opens this small panel:
     Names on the report   per person "Show name" and "Signature", ticked as the report prints now
     Remarks               per test "Print remarks & interpretation" and one "All remarks" tick (and the order's
                           pathologist's comment)
     Paper                 the print design (labPad) or letterhead / no letterhead, as the buttons had
   Print (Enter, or one click) saves what changed on the order (POST /api/l/print-options, lis-printopt.js) and opens the
   PDF as before. Esc / Cancel closes. MediMaster's copied reports, preliminary copies and labels print straight away.
   Works by wrapping L.openPdf and the lab.js print actions. No inline scripts or handlers (CSP). */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var A = L.A, H = L.H, esc = L.esc, api = L.api;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function on(id) { return !NF || NF.on(id); }
  var open0 = L.openPdf;
  var P = null; // the panel now open: { url, mode, q, d, box, last }

  // which of our report routes a url is: { mode: print|view, q: query for /api/l/print-options } or null
  function parse(url) {
    var u; try { u = new URL(url, location.href); } catch (_) { return null; }
    var p = u.pathname, s = u.searchParams, m = /^\/api\/l\/orders\/([^/]+)\/pdf$/.exec(p);
    var print = s.get('print') === '1' || !!s.get('design');
    if (m) { if (s.get('draft')) return null; return { mode: print ? 'print' : 'view', q: 'ids=' + encodeURIComponent(decodeURIComponent(m[1])) }; }
    if (p === '/api/l/print') return { mode: 'print', q: s.get('ids') ? 'ids=' + encodeURIComponent(s.get('ids')) : 'date=' + encodeURIComponent(s.get('date') || '') + (s.get('unsent') ? '&unsent=1' : '') };
    if (p === '/api/l/combined.pdf') return { mode: s.get('view') === '1' ? 'view' : 'print', q: 'ids=' + encodeURIComponent(s.get('ids') || ''), combined: true };
    return null;
  }
  // the url again, with the paper chosen in the panel
  function rebuild(url, mode) {
    var u = new URL(url, location.href);
    ['print', 'design', 'lh'].forEach(function (k) { u.searchParams['delete'](k); });
    var base = u.pathname + (u.search || '');
    if (mode === 'view') return base;
    if (on('labPad') && H.withDesign) return H.withDesign(base);
    var lh = $('input[name=po-lh]:checked', P.box);
    return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'print=1' + (lh && lh.value === '0' ? '&lh=0' : '');
  }

  L.openPdf = function (url) {
    var w = on('labPrintOpts') && S0() ? parse(url) : null;
    if (!w) return open0(url);
    panel(url, w);
  };
  function S0() { return L.S.me && L.S.me.lab; }

  // the lab.js print buttons call their own openPdf: send them through L.openPdf
  var withDesign = function (u) { return H.withDesign ? H.withDesign(u) : u + (u.indexOf('?') >= 0 ? '&' : '?') + 'print=1'; };
  var oid = function () { return L.S.order && L.S.order.id; };
  A.pdf = function () { L.openPdf(withDesign('/api/l/orders/' + encodeURIComponent(oid()) + '/pdf')); };
  A['pdf-view'] = function () { L.openPdf('/api/l/orders/' + encodeURIComponent(oid()) + '/pdf'); };
  A['pdf-plain'] = function () { L.openPdf('/api/l/orders/' + encodeURIComponent(oid()) + '/pdf?print=1&lh=0'); };
  var bprint0 = A.bprint;
  A.bprint = function (el) {
    var ids = $$('[data-c=dsel]').filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
    if (!ids.length) return bprint0(el);
    L.openPdf(withDesign('/api/l/print?ids=' + ids.join(',')));
  };
  A.bprinttoday = function () { L.openPdf(withDesign('/api/l/print?date=' + L.S.me.today)); };
  // links that print a report (print list): the panel first
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-design-link]'); if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
    var url = a.getAttribute('href'); if (!on('labPrintOpts') || !parse(url)) return;
    e.preventDefault(); e.stopPropagation();
    L.openPdf(url);
  }, true);

  // ---------------------------------------------------------------- the panel
  function close() {
    if (!P) return;
    var last = P.last; P.box.remove(); P = null;
    document.removeEventListener('keydown', keys, true);
    if (last && last.focus && document.contains(last)) last.focus();
  }
  function panel(url, w) {
    close();
    var box = document.createElement('div');
    box.className = 'po-back';
    P = { url: url, mode: w.mode, q: w.q, combined: !!w.combined, d: null, box: box, last: document.activeElement, touched: {}, master: null };
    var view = w.mode === 'view';
    box.innerHTML = '<div class="po" role="dialog" aria-modal="true" aria-labelledby="po-h"><h2 id="po-h">' + (view ? 'View report' : 'Print options') + '</h2>' +
      '<div id="po-body"><p class="small muted">Loading who is on the report…</p></div>' +
      (view ? '<p class="small muted">Opens with the hospital letterhead, as the patient and doctors get it.</p>' : '<div class="po-paper"><b class="small">Paper</b> ' + paper(url) + '</div>') +
      '<div class="msg" id="po-msg" role="alert"></div>' +
      '<div class="row po-btns"><button class="btn blue" type="button" data-po="go">' + (view ? 'Open report' : 'Print') + '</button><button class="btn ghost" type="button" data-po="x">Cancel</button><span class="small muted">Enter prints · Esc closes</span></div></div>';
    document.body.appendChild(box);
    document.addEventListener('keydown', keys, true);
    var b = $('[data-po=go]', box); if (b) b.focus();
    api('GET', '/api/l/print-options?' + w.q).then(function (d) { if (!P || P.box !== box) return; P.d = d; draw(); })
      .catch(function (e) { if (!P || P.box !== box) return; $('#po-body', box).innerHTML = '<p class="small muted">' + esc(e.message || 'The choices could not be loaded.') + ' Print still works with the saved choices.</p>'; });
  }
  function paper(url) {
    if (on('labPad') && H.designSelect) return H.designSelect();
    var lh0 = /[?&]lh=0(&|$)/.test(url);
    return '<label class="small"><input type="radio" name="po-lh" value=""' + (lh0 ? '' : ' checked') + '> As in Lab settings</label> <label class="small"><input type="radio" name="po-lh" value="0"' + (lh0 ? ' checked' : '') + '> Plain paper (no letterhead)</label>';
  }
  // a person's tick over every order: true / false / null (mixed)
  function agg(fn) {
    var v = P.d.orders.map(fn), t = v.filter(Boolean).length;
    return t === v.length ? true : t === 0 ? false : null;
  }
  function box(attr, val, state, label, dis) {
    return '<input type="checkbox" ' + attr + '="' + esc(val) + '"' + (state ? ' checked' : '') + (state === null ? ' data-mixed="1"' : '') + (dis ? ' disabled' : '') + ' aria-label="' + esc(label) + '">';
  }
  function draw() {
    var d = P.d, many = d.orders.length > 1 || d.more;
    var who = many ? d.ids.length + ' reports' + (P.combined ? ' (one combined report)' : '') : esc(d.orders[0].labNo) + ' · ' + esc(d.orders[0].patient);
    var ppl = d.people.length ? '<table class="t po-t"><tr><th>Person</th><th>Show name</th><th>Signature</th></tr>' + d.people.map(function (s) {
      var pr = agg(function (o) { return o.ticks[s.id] && o.ticks[s.id].print; }), sg = agg(function (o) { return o.ticks[s.id] && o.ticks[s.id].sign; });
      return '<tr><td><b>' + esc(s.name) + '</b>' + (s.roleLabel || s.designation ? '<div class="small muted">' + esc([s.roleLabel, s.designation].filter(Boolean).join(' · ')) + '</div>' : '') + '</td>' +
        '<td>' + box('data-po-print', s.id, pr, 'Show ' + s.name + ' on the report') + '</td><td>' + box('data-po-sign', s.id, s.hasSignature ? sg : false, 'Signature of ' + s.name, !s.hasSignature) + (s.hasSignature ? '' : ' <span class="small muted">no picture</span>') + '</td></tr>';
    }).join('') + '</table>' : '<p class="small muted">No lab personnel in the signature list yet (Masters → Signatures).</p>';
    var rows = [];
    d.orders.forEach(function (o) {
      if (many) rows.push('<div class="po-ord small"><b class="mono">' + esc(o.labNo) + '</b> ' + esc(o.patient) + '</div>');
      o.items.forEach(function (i) {
        var has = i.remarks.length > 0;
        rows.push('<label class="po-r' + (has ? '' : ' muted') + '">' + box('data-po-rem', o.id + ':' + i.id, has ? !i.noInterp : false, 'Print remarks and interpretation of ' + i.name, !has) +
          ' <span><b>' + esc(i.name) + '</b> <span class="small muted">' + (has ? esc(i.remarks.join(', ')) : 'no remarks') + '</span></span></label>');
      });
      if (o.comment) rows.push('<label class="po-r">' + box('data-po-com', o.id, !o.noComment, 'Print the pathologist’s comment') + ' <span><b>Pathologist’s comment</b></span></label>');
    });
    var body = '<p class="small"><b>' + who + '</b></p>' +
      '<fieldset class="po-f"><legend>Names on the report</legend>' + ppl + '</fieldset>' +
      '<fieldset class="po-f"><legend>Remarks &amp; interpretation</legend><label class="po-r po-all"><input type="checkbox" data-po-all="1"> <b>All remarks on / off</b></label>' +
      '<div class="po-list">' + rows.join('') + '</div>' + (d.more ? '<p class="small muted">' + d.more + ' more report' + (d.more > 1 ? 's are' : ' is') + ' not listed; “All remarks” and the names apply to them too.</p>' : '') + '</fieldset>' +
      '<p class="small muted">What you change here is saved on the report: sent links and the patient’s and doctors’ copies print the same.</p>';
    $('#po-body', P.box).innerHTML = body;
    $$('input[data-mixed]', P.box).forEach(function (x) { x.indeterminate = true; });
    masterState();
  }
  function remBoxes() { return $$('[data-po-rem]:not([disabled]),[data-po-com]', P.box); }
  function masterState() {
    var m = $('[data-po-all]', P.box); if (!m) return;
    var all = remBoxes(), t = all.filter(function (x) { return x.checked; }).length;
    m.disabled = !all.length;
    m.checked = all.length > 0 && t === all.length; m.indeterminate = t > 0 && t < all.length;
  }
  document.addEventListener('change', function (e) {
    if (!P || !P.box.contains(e.target)) return;
    var t = e.target, id;
    if ((id = t.getAttribute('data-po-print'))) {
      P.touched[id] = true;
      var s = $('[data-po-sign="' + id + '"]', P.box);
      if (!t.checked && s) { s.checked = false; s.indeterminate = false; }
    } else if ((id = t.getAttribute('data-po-sign'))) {
      P.touched[id] = true;
      var p = $('[data-po-print="' + id + '"]', P.box);
      if (t.checked && p) { p.checked = true; p.indeterminate = false; }
    } else if (t.hasAttribute('data-po-all')) {
      P.master = t.checked;
      remBoxes().forEach(function (x) { x.checked = t.checked; x.setAttribute('data-ch', '1'); });
    } else if (t.hasAttribute('data-po-rem') || t.hasAttribute('data-po-com')) {
      t.setAttribute('data-ch', '1'); masterState();
    }
  });
  // what changed, for the server
  function changes() {
    var d = P.d; if (!d) return null;
    var out = { ids: d.ids, ticks: {}, remarks: {}, comment: {} }, n = 0;
    Object.keys(P.touched).forEach(function (id) {
      var p = $('[data-po-print="' + id + '"]', P.box), s = $('[data-po-sign="' + id + '"]', P.box);
      if (!p || p.indeterminate) return;
      out.ticks[id] = { print: p.checked, sign: !!(s && s.checked && !s.indeterminate) }; n += 1;
    });
    $$('[data-po-rem][data-ch]', P.box).forEach(function (x) { out.remarks[x.getAttribute('data-po-rem')] = x.checked; n += 1; });
    $$('[data-po-com][data-ch]', P.box).forEach(function (x) { out.comment[x.getAttribute('data-po-com')] = x.checked; n += 1; });
    if (P.master !== null && d.more) { out.allRemarks = P.master; n += 1; }
    return n ? out : null;
  }
  function go() {
    if (!P) return;
    var url = rebuild(P.url, P.mode), ch = changes(), btn = $('[data-po=go]', P.box);
    if (!ch) { close(); return open0(url); }
    // a tab opened now (in the click) so the browser does not block it; it gets the PDF once the choices are saved
    var w = window.open('about:blank', '_blank');
    try { if (w) w.opener = null; } catch (_) { /* nothing */ }
    btn.disabled = true;
    api('POST', '/api/l/print-options', ch).then(function () {
      close();
      if (w) w.location.href = url; else open0(url);
      // the order page on screen shows the new ticks (Signatures on this report, No comments on report)
      var so = L.S.order;
      if (so && ch.ids.indexOf(so.id) >= 0 && /^#ord\//.test(location.hash)) L.reloadOrder();
    }).catch(function (e) {
      if (w) w.close();
      if (!P) return;
      btn.disabled = false;
      if (!e.login) L.flash($('#po-msg', P.box), 'Not saved: ' + e.message);
    });
  }
  function keys(e) {
    if (!P) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Enter') {
      var t = e.target, tag = (t.tagName || '').toLowerCase();
      if (t.getAttribute && t.getAttribute('data-po') === 'x') return;
      if (tag === 'select' || (tag === 'button' && !t.getAttribute('data-po'))) return;
      e.preventDefault(); go(); return;
    }
    if (e.key === 'Tab') { // keep the focus in the panel
      var f = $$('button:not([disabled]),input:not([disabled]),select:not([disabled])', P.box); if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  }
  document.addEventListener('click', function (e) {
    if (!P) return;
    var b = e.target.closest && e.target.closest('[data-po]');
    if (b && P.box.contains(b)) { e.preventDefault(); if (b.getAttribute('data-po') === 'go') go(); else close(); return; }
    if (e.target === P.box) close();
  });
})();
