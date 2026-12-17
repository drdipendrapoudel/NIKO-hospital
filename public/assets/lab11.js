/* NIKO Hospital — lab portal, part 11: Quick Report → New report (no bill) (feature "labQuickNew").
   For a report the lab writes by hand, with no bill: type the patient (or use the hospital patient found by phone or
   name), add investigations from the test list (name, short name or code; Enter adds) or type a new one with its rows,
   then “Make the report” (Ctrl+Enter). The lab no., sample IDs and the codes of new investigations are made by the
   server; the usual Quick Report grid then opens with the cursor on the first result box, where Ctrl+Shift+Enter saves,
   approves and prints with the chosen print design. Open it from Quick Report (“New report”), the menu, or Alt+R.
   No inline scripts or handlers (CSP script-src 'self'); every action is a data-a / data-c attribute. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, esc = L.esc, opt = L.opt, api = L.api, has = L.has;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function on(id) { return !NF || NF.on(id); }
  function mayEnter() { return S.me && S.me.perms ? !!S.me.perms.enter : has('technician') || has('verifier'); }
  var allowed = function () { return !!(S.me && S.me.lab && mayEnter() && on('labQuick') && on('labQuickNew')); };
  L.NAV.push({ k: 'qnew', label: 'New report (no bill)', show: allowed });

  // Nepal clock "YYYY-MM-DDTHH:mm" for the sample time box
  function nowLocal() { return new Date(Date.now() + 345 * 60e3).toISOString().slice(0, 16); }
  function fresh() { return { p: { name: '', age: '', ageUnit: 'Y', sex: '', phone: '', address: '', ref: '', sampleAt: nowLocal(), clinical: '' }, link: null, matches: [], items: [], adhoc: [], q: '', sel: 0, sugs: [], msg: null, busy: false }; }
  var N = fresh(), refs = null;
  var ROWF = ['name', 'unit', 'range', 'result'];

  function msgHtml(m) { return m ? '<div class="alert ' + (m.kind || 'err') + '">' + esc(m.text) + '</div>' : ''; }
  function ageTxt(p) { return p.age !== '' && p.age != null ? p.age + ' ' + (p.ageUnit || 'Y') : ''; }

  // ------------------------------------------------------------- the screen
  V.qnew = function () {
    $('#app').classList.remove('qr-full');
    if (!refs) api('GET', '/api/l/quick/new/referrers').then(function (r) { refs = r.list; var d = $('#qnrefs'); if (d) d.innerHTML = refOpts(); }).catch(function () { refs = []; });
    if (!N.p.sampleAt) N.p.sampleAt = nowLocal();
    draw(N.link ? '#qnq' : '#qn-name');
  };
  function refOpts() { return (refs || []).map(function (r) { return '<option value="' + esc(r.name) + '">' + esc(r.kind === 'inhouse' ? 'Our doctor' : r.kind === 'outside' ? 'Outside doctor' : r.kind === 'mm' ? 'MediMaster doctor' : 'Typed before') + '</option>'; }).join(''); }
  function field(k, label, attrs, req) {
    return '<label class="f"><span' + (req ? ' class="req"' : '') + '>' + label + '</span><input class="inp" id="qn-' + k + '" data-c="qnp" data-k="' + k + '" data-qn="f" value="' + esc(N.p[k]) + '" ' + (attrs || '') + '></label>';
  }
  function patientHtml() {
    if (N.link) {
      var p = N.link;
      return '<div class="res pick qn-linked"><div><b>' + esc(p.name) + '</b> <span class="hn">' + esc(p.hn) + '</span>' + (p.provisional ? ' <span class="chip urgent">provisional</span>' : '') +
        '<br><span class="small muted">' + esc(ageTxt(p)) + ' / ' + esc(p.sex || '') + (p.phone ? ' · ' + esc(p.phone) : '') + (p.address ? ' · ' + esc(p.address) : '') + '</span></div>' +
        '<button class="btn sm ghost" type="button" data-a="qn-unlink">Type a different patient</button></div>' +
        '<div class="grid g2 qn-more">' + refField() + timeField() + '</div>';
    }
    return '<div class="grid qn-pgrid">' + field('name', 'Patient name', 'maxlength="80" autocomplete="off" required', true) +
      '<div class="qn-age"><label for="qn-age"><span class="req">Age</span></label><div class="row qn-agerow"><input class="inp" id="qn-age" data-c="qnp" data-k="age" data-qn="f" value="' + esc(N.p.age) + '" inputmode="numeric" maxlength="3" autocomplete="off" aria-label="Age" required>' +
      '<select class="inp" id="qn-ageUnit" data-c="qnp" data-k="ageUnit" data-qn="f" aria-label="Age in">' + opt('Y', 'Years', N.p.ageUnit) + opt('M', 'Months', N.p.ageUnit) + opt('D', 'Days', N.p.ageUnit) + '</select></div></div>' +
      '<label class="f"><span class="req">Sex</span><select class="inp" id="qn-sex" data-c="qnp" data-k="sex" data-qn="f" required>' + opt('', '— choose (M / F / O)', N.p.sex) + opt('Male', 'Male', N.p.sex) + opt('Female', 'Female', N.p.sex) + opt('Other', 'Other', N.p.sex) + '</select></label>' +
      field('phone', 'Phone <span class="muted small">(optional)</span>', 'inputmode="tel" maxlength="15" autocomplete="off"') +
      field('address', 'Address <span class="muted small">(optional)</span>', 'maxlength="120" autocomplete="off"') + refField() + timeField() + '</div>' +
      '<div id="qnmatch" aria-live="polite">' + matchHtml() + '</div>';
  }
  function refField() { return '<label class="f"><span>Referred by <span class="muted small">(type or pick)</span></span><input class="inp" id="qn-ref" data-c="qnp" data-k="ref" data-qn="f" value="' + esc(N.p.ref) + '" list="qnrefs" maxlength="80" autocomplete="off" placeholder="Self"><datalist id="qnrefs">' + refOpts() + '</datalist></label>'; }
  function timeField() { return '<label class="f">Sample taken<input class="inp" type="datetime-local" id="qn-sampleAt" data-c="qnp" data-k="sampleAt" data-qn="f" value="' + esc(N.p.sampleAt) + '"></label>'; }
  function matchHtml() {
    if (!N.matches.length) return '';
    return '<div class="alert qn-match"><b>Already a hospital patient?</b> <span class="small">Use the one that is the same person (<span class="kbd">Alt+L</span> uses the first), or carry on typing for a new walk-in.</span>' +
      '<div class="qn-mlist">' + N.matches.map(function (m, k) {
        return '<button type="button" class="qr-opt" data-a="qn-link" data-i="' + k + '"><b>' + esc(m.name) + '</b> <span class="mono small">' + esc(m.hn) + '</span> <span class="small muted">' + esc(ageTxt(m)) + ' / ' + esc(m.sex || '') +
          (m.phone ? ' · ' + esc(m.phone) : '') + (m.address ? ' · ' + esc(m.address) : '') + '</span>' + (m.why === 'phone' ? ' <span class="chip ok">same phone</span>' : ' <span class="chip">same name</span>') + ' <span class="small">Use this patient</span></button>';
      }).join('') + '</div></div>';
  }
  function itemsHtml() {
    var chips = N.items.map(function (x, i) { return '<span class="chip">' + esc(x.code) + ' · ' + esc(x.name) + (x.kind === 'panel' ? ' <span class="small">(' + esc(x.sub) + ')</span>' : '') + ' <button type="button" data-a="qn-del" data-i="' + i + '" aria-label="Remove ' + esc(x.name) + '">×</button></span>'; }).join('');
    return '<label class="f" for="qnq"><span>Search the test list: name, short name or code <span class="muted small">(↑ ↓ choose, Enter adds)</span></span></label>' +
      '<input class="inp search" id="qnq" data-c="qnq" value="' + esc(N.q) + '" autocomplete="off" placeholder="e.g. CBC, sugar, widal, LFT…" aria-controls="qnsug">' +
      '<div class="sugs" id="qnsug" role="listbox" aria-label="Matching tests"' + (N.sugs.length ? '' : ' hidden') + '>' + sugHtml() + '</div>' +
      '<div class="picked">' + (chips || (N.adhoc.length ? '' : '<span class="muted small">No investigations yet.</span>')) + '</div>' +
      N.adhoc.map(adhocHtml).join('') +
      '<div class="row"><button class="btn ghost" type="button" data-a="qn-adhoc">+ Type a new investigation <span class="kbd">Alt+T</span></button></div>';
  }
  function adhocHtml(x, k) {
    return '<fieldset class="qn-adhoc" data-k="' + k + '"><legend>New investigation ' + (N.adhoc.length > 1 ? k + 1 : '') + '</legend>' +
      '<div class="grid g2"><label class="f"><span class="req">Investigation name</span><input class="inp" data-c="qna" data-k="' + k + '" data-f="tname" value="' + esc(x.name) + '" maxlength="120" autocomplete="off" placeholder="e.g. Serum Ferritin"></label>' +
      '<label class="f">Sample<input class="inp" data-c="qna" data-k="' + k + '" data-f="specimen" value="' + esc(x.specimen) + '" maxlength="60" autocomplete="off"></label></div>' +
      '<div class="tw"><table class="rg qn-rows"><thead><tr><th>What is measured</th><th>Unit</th><th>Reference range</th><th>Result</th><th class="qn-x"><span class="sr">Remove</span></th></tr></thead><tbody>' +
      x.rows.map(function (r, j) {
        return '<tr>' + ROWF.map(function (f) {
          return '<td><input data-c="qna" data-k="' + k + '" data-r="' + j + '" data-f="' + f + '" value="' + esc(r[f]) + '" maxlength="' + (f === 'name' ? 80 : f === 'unit' ? 24 : f === 'range' ? 80 : 60) + '" autocomplete="off" aria-label="' + esc({ name: 'What is measured', unit: 'Unit', range: 'Reference range', result: 'Result' }[f] + ', row ' + (j + 1)) + '"' +
            ' placeholder="' + esc(j === 0 ? { name: 'e.g. Ferritin', unit: 'e.g. ng/mL', range: '4 - 11 or Negative', result: 'Result' }[f] : { name: 'What is measured', unit: 'Unit', range: 'Reference range', result: 'Result' }[f]) + '"></td>';
        }).join('') + '<td class="qn-x">' + (x.rows.length > 1 ? '<button type="button" class="btn sm ghost" data-a="qn-rowdel" data-k="' + k + '" data-r="' + j + '" aria-label="Remove row ' + (j + 1) + '" tabindex="-1">×</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="row" style="margin-top:6px"><button class="btn sm ghost" type="button" data-a="qn-rowadd" data-k="' + k + '">+ Add row</button><button class="btn sm red" type="button" data-a="qn-adel" data-k="' + k + '">Remove this investigation</button></div>' +
      '<p class="small muted" style="margin:6px 0 0">Enter moves to the next box; Enter after the last result adds a row. A range like “4 - 11” or “&lt; 5” gives L / H flags; any other words (e.g. “Negative”) are printed as typed. It is saved as a new test (code made for you, no price) so you can pick it next time; the pathologist checks the ranges in Test Setup.</p></fieldset>';
  }
  function draw(focusSel) {
    var p = N.p;
    L.app('<h1>Quick Report <span class="small muted">new report, no bill</span></h1>' +
      '<div class="qn-tabs" role="tablist"><a class="btn ghost" href="#quick" role="tab" aria-selected="false">Find a bill <span class="kbd">Ctrl+.</span></a><span class="btn blue" role="tab" aria-selected="true">New report (no bill) <span class="kbd">Alt+R</span></span></div>' +
      '<p class="small muted qn-intro">For a walk-in report without billing: type the patient and the investigations. The lab no. and sample IDs are made for you, and no bill is made. Then type the results, approve and print.</p>' +
      '<div id="qnmsg" aria-live="polite">' + msgHtml(N.msg) + '</div>' +
      '<div class="card"><h2>1 · Patient</h2>' + patientHtml() + '</div>' +
      '<div class="card"><h2>2 · Investigations</h2>' + itemsHtml() + '</div>' +
      '<div class="card qn-go"><div class="row"><button class="btn green" type="button" data-a="qn-make"' + (N.busy ? ' disabled' : '') + '>Make the report and type results <span class="kbd">Ctrl+Enter</span></button>' +
      '<button class="btn ghost" type="button" data-a="qn-clear">Clear</button></div>' +
      '<p class="small muted" style="margin:6px 0 0"><span class="kbd">Enter</span> next box · <span class="kbd">Ctrl+Enter</span> make the report · in the grid <span class="kbd">Ctrl+Shift+Enter</span> saves, approves and prints.</p></div>');
    N.msg = null;
    var f = focusSel && $(focusSel); if (f) { f.focus(); if (f.select && f.type !== 'datetime-local') f.select(); }
    return p;
  }

  // ------------------------------------------------------------- patient
  var mT = null;
  IN.qnp = function (el) {
    var k = el.getAttribute('data-k'); N.p[k] = el.value;
    if (k === 'name' || k === 'phone') { clearTimeout(mT); mT = setTimeout(match, 350); }
  };
  document.addEventListener('change', function (e) { var t = e.target; if (t.getAttribute && t.getAttribute('data-c') === 'qnp') N.p[t.getAttribute('data-k')] = t.value; });
  function match() {
    if (N.link || S.view !== 'qnew') return;
    var name = N.p.name.trim(), phone = N.p.phone.replace(/\D/g, '');
    if (name.length < 3 && phone.length < 7) { N.matches = []; var b0 = $('#qnmatch'); if (b0) b0.innerHTML = ''; return; }
    api('GET', '/api/l/quick/new/match?name=' + encodeURIComponent(name) + '&phone=' + encodeURIComponent(phone)).then(function (r) {
      if (N.link || S.view !== 'qnew') return;
      N.matches = r.list; var b = $('#qnmatch'); if (b) b.innerHTML = matchHtml();
    }).catch(function () { /* the match is a help only */ });
  }
  function link(m) {
    if (!m) return;
    N.link = m; N.matches = [];
    draw('#qnq');
  }
  A['qn-link'] = function (el) { link(N.matches[+el.getAttribute('data-i')]); };
  A['qn-unlink'] = function () { N.link = null; draw('#qn-name'); };
  // type-ahead (typeahead.js): the patient name box suggests hospital patients; picking one uses them, as “Use” does
  if (window.NikoTypeahead) {
    window.NikoTypeahead.auto('#qn-name', { source: window.NikoTypeahead.remote('patient,mmpatient'), fill: false, onPick: function (it) {
      // a MediMaster patient (lis-mm-people.js) only fills the boxes: a walk-in as typed, unless a hospital patient matches
      if (it.type === 'mmpatient') {
        api('GET', '/api/l/mm/people/patients/' + encodeURIComponent(it.id)).then(function (p) {
          if (N.link || S.view !== 'qnew') return;
          N.p.name = p.name || ''; N.p.age = String(parseInt(p.age, 10) || ''); N.p.ageUnit = p.ageUnit || 'Y'; N.p.sex = p.sexName || '';
          N.p.phone = p.mobile || p.phone || ''; N.p.address = p.address || '';
          N.msg = { kind: 'ok', text: 'Filled from MediMaster patient ' + (p.code || '#' + p.id) + '. Check the details.' };
          draw(N.p.sex ? '#qn-ref' : '#qn-sex'); match();
        }).catch(function () {});
        return;
      }
      api('GET', '/api/l/patients/' + encodeURIComponent(it.id)).then(function (r) {
        var p = r.patient; if (!p || S.view !== 'qnew') return;
        link({ id: p.hpatientId, hn: p.hn, name: p.name, age: p.age, ageUnit: p.ageUnit || 'Y', sex: p.sex, phone: p.phone || '', address: p.address || '', provisional: false, why: 'name' });
      }).catch(function () {});
    } });
  }

  // ------------------------------------------------------------- test search
  function catalog() {
    var m = S.meta || { tests: [], panels: [] }, out = [];
    m.panels.forEach(function (p) { out.push({ kind: 'panel', id: p.id, code: p.code, short: '', name: p.name, sub: p.kind === 'package' ? 'Package' : 'Profile · ' + p.tests.length + ' tests' }); });
    m.tests.forEach(function (t) { out.push({ kind: 'test', id: t.id, code: t.code, short: t.short || '', name: t.name, sub: (t.dept || '') + (t.adhoc ? ' · typed earlier' : '') }); });
    return out;
  }
  function search(q) {
    q = String(q || '').trim().toLowerCase(); if (!q) return [];
    var a1 = [], a2 = [], a3 = [];
    catalog().forEach(function (x) {
      var c = x.code.toLowerCase(), s = x.short.toLowerCase(), n = x.name.toLowerCase();
      if (c === q || s === q) a1.push(x); else if (c.indexOf(q) === 0 || s.indexOf(q) === 0 || n.indexOf(q) === 0) a2.push(x); else if (n.indexOf(q) >= 0 || (q.length >= 3 && c.indexOf(q) >= 0)) a3.push(x);
    });
    return a1.concat(a2, a3).slice(0, 12);
  }
  function sugHtml() {
    var list = N.sugs.map(function (x, i) {
      var have = N.items.some(function (y) { return y.kind === x.kind && y.id === x.id; });
      return '<div class="sug' + (i === N.sel ? ' on' : '') + '" role="option" aria-selected="' + (i === N.sel) + '" data-a="qn-add" data-i="' + i + '"><span><b>' + esc(x.code) + '</b> ' + esc(x.name) + '<br><span class="c">' + esc(x.sub) + (have ? ' · already added' : '') + '</span></span></div>';
    });
    if (N.q.trim().length >= 2) list.push('<div class="sug qn-new' + (N.sel === N.sugs.length ? ' on' : '') + '" role="option" aria-selected="' + (N.sel === N.sugs.length) + '" data-a="qn-add" data-i="' + N.sugs.length + '"><span><b>+ Type “' + esc(N.q.trim()) + '” as a new investigation</b><br><span class="c">Not in the list? Type its rows yourself.</span></span></div>');
    return list.join('');
  }
  function drawSugs() { var b = $('#qnsug'); if (!b) return; b.innerHTML = sugHtml(); b.hidden = !b.innerHTML; }
  IN.qnq = function (el) { N.q = el.value; N.sugs = search(N.q); N.sel = 0; drawSugs(); };
  function pickSug(i) {
    if (i >= N.sugs.length) { if (N.q.trim().length >= 2) newAdhoc(N.q.trim()); return; }
    var x = N.sugs[i]; if (!x) return;
    if (!N.items.some(function (y) { return y.kind === x.kind && y.id === x.id; })) N.items.push(x);
    N.q = ''; N.sugs = []; N.sel = 0; draw('#qnq');
  }
  A['qn-add'] = function (el) { pickSug(+el.getAttribute('data-i')); };
  A['qn-del'] = function (el) { N.items.splice(+el.getAttribute('data-i'), 1); draw('#qnq'); };

  // ------------------------------------------------------------- typed investigations
  function newAdhoc(name) {
    N.adhoc.push({ name: name || '', specimen: 'Blood', rows: [{ name: '', unit: '', range: '', result: '' }] });
    N.q = ''; N.sugs = []; N.sel = 0;
    var k = N.adhoc.length - 1;
    draw(name ? adSel(k, 0, 'name') : '[data-c=qna][data-k="' + k + '"][data-f=tname]');
  }
  function adSel(k, r, f) { return '[data-c=qna][data-k="' + k + '"][data-r="' + r + '"][data-f="' + f + '"]'; }
  A['qn-adhoc'] = function () { newAdhoc(''); };
  A['qn-adel'] = function (el) { N.adhoc.splice(+el.getAttribute('data-k'), 1); draw('#qnq'); };
  A['qn-rowadd'] = function (el) { var k = +el.getAttribute('data-k'); N.adhoc[k].rows.push({ name: '', unit: '', range: '', result: '' }); draw(adSel(k, N.adhoc[k].rows.length - 1, 'name')); };
  A['qn-rowdel'] = function (el) { var k = +el.getAttribute('data-k'), r = +el.getAttribute('data-r'); N.adhoc[k].rows.splice(r, 1); draw(adSel(k, Math.max(0, r - 1), 'name')); };
  IN.qna = function (el) {
    var k = +el.getAttribute('data-k'), f = el.getAttribute('data-f'), x = N.adhoc[k]; if (!x) return;
    if (f === 'tname') x.name = el.value; else if (f === 'specimen') x.specimen = el.value;
    else { var r = x.rows[+el.getAttribute('data-r')]; if (r) r[f] = el.value; }
  };

  // ------------------------------------------------------------- make the report
  function body() {
    var p = N.p, b = { refDoctor: p.ref.trim(), sampleAt: p.sampleAt, items: N.items.map(function (x) { return { kind: x.kind, id: x.id }; }),
      adhoc: N.adhoc.map(function (x) { return { name: x.name.trim(), specimen: x.specimen.trim(), rows: x.rows.filter(function (r) { return r.name.trim() || r.result.trim() || r.range.trim(); }) }; }) };
    b.patient = N.link ? { hpatientId: N.link.id } : { name: p.name.trim(), age: p.age.trim(), ageUnit: p.ageUnit, sex: p.sex, phone: p.phone.trim(), address: p.address.trim() };
    return b;
  }
  function check() {
    if (!N.link) {
      if (N.p.name.trim().length < 2) return ['Type the patient’s name.', '#qn-name'];
      if (!/^\d{1,3}$/.test(N.p.age.trim())) return ['Type the age (reference ranges depend on it).', '#qn-age'];
      if (!N.p.sex) return ['Choose the sex (reference ranges depend on it).', '#qn-sex'];
    }
    for (var k = 0; k < N.adhoc.length; k++) {
      var x = N.adhoc[k];
      if (x.name.trim().length < 2) return ['Type the name of the new investigation.', '[data-c=qna][data-k="' + k + '"][data-f=tname]'];
      var rows = x.rows.filter(function (r) { return r.name.trim() || r.result.trim() || r.range.trim(); });
      if (!rows.length) return ['“' + x.name.trim() + '”: type at least one row.', adSel(k, 0, 'name')];
      for (var j = 0; j < x.rows.length; j++) { var r = x.rows[j]; if (!r.name.trim() && (r.result.trim() || r.range.trim() || r.unit.trim())) return ['“' + x.name.trim() + '”: row ' + (j + 1) + ' needs its name (what is measured).', adSel(k, j, 'name')]; }
    }
    if (!N.items.length && !N.adhoc.length) return ['Add at least one investigation: search the test list, or type a new one.', '#qnq'];
    return null;
  }
  function make() {
    if (N.busy) return;
    var bad = check();
    if (bad) { N.msg = { kind: 'err', text: bad[0] }; var m0 = $('#qnmsg'); if (m0) m0.innerHTML = msgHtml(N.msg); N.msg = null; var f0 = $(bad[1]); if (f0) f0.focus(); return; }
    N.busy = true; var b = $('[data-a=qn-make]'); if (b) b.disabled = true;
    var m = $('#qnmsg'); if (m) m.innerHTML = msgHtml({ kind: 'warn', text: 'Making the report…' });
    api('POST', '/api/l/quick/new', body()).then(function (r) {
      N.busy = false;
      // new investigations join the test list at once, so the next report can pick them
      if (S.meta && r.tests) r.tests.forEach(function (t) { if (!S.meta.tests.some(function (x) { return x.id === t.id; })) S.meta.tests.push(t); });
      if (L.quickPrefill) L.quickPrefill(r.prefill || {}, { labNo: r.labNo, registered: r.registered, hn: r.hn, adhoc: r.adhoc || [] });
      N = fresh();
      L.go('quick/' + r.id);
    }).catch(function (e) {
      N.busy = false; var b2 = $('[data-a=qn-make]'); if (b2) b2.disabled = false;
      if (e.login) return;
      var mm = $('#qnmsg'); if (mm) mm.innerHTML = msgHtml({ kind: 'err', text: 'Not made: ' + e.message + (e.offline ? ' Your typing is still here.' : '') });
      var fld = e.data && e.data.field ? $('#qn-' + e.data.field) : null; if (fld) fld.focus(); else window.scrollTo(0, 0);
    });
  }
  A['qn-make'] = make;
  A['qn-clear'] = function () { if ((N.items.length || N.adhoc.length || N.p.name) && !confirm('Clear everything typed on this screen?')) return; N = fresh(); draw('#qn-name'); };

  // ------------------------------------------------------------- keyboard
  function open() { if (!allowed()) return; if (S.view === 'quick' && L.quickOrder && L.quickOrder() && L.quickIsDirty && L.quickIsDirty() && !confirm('Some results are typed but not saved. Leave them and start a new report?')) return; L.go('qnew'); }
  A['q-new'] = open;
  L.quickNewAllowed = allowed;
  document.addEventListener('keydown', function (e) {
    if (!S.me || !S.me.lab) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyR' || e.key === 'r' || e.key === 'R')) { if (!allowed()) return; e.preventDefault(); open(); return; }
    if (S.view !== 'qnew') return;
    var t = e.target, c = t.getAttribute && t.getAttribute('data-c');
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); make(); return; }
    if (e.altKey && !e.ctrlKey && (e.code === 'KeyL' || e.key === 'l' || e.key === 'L')) { if (N.matches.length && !N.link) { e.preventDefault(); link(N.matches[0]); } return; }
    if (e.altKey && !e.ctrlKey && (e.code === 'KeyT' || e.key === 't' || e.key === 'T')) { e.preventDefault(); newAdhoc(''); return; }
    if (c === 'qnq') {
      var n = N.sugs.length + (N.q.trim().length >= 2 ? 1 : 0);
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); N.sel = (N.sel + 1) % n; drawSugs(); }
      else if (e.key === 'ArrowUp' && n) { e.preventDefault(); N.sel = (N.sel - 1 + n) % n; drawSugs(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (n) pickSug(N.sel); else if (!N.q.trim()) { var go = $('[data-a=qn-make]'); if (go) go.focus(); } }
      else if (e.key === 'Escape') { N.q = ''; N.sugs = []; t.value = ''; drawSugs(); }
      return;
    }
    if (e.key !== 'Enter' || e.shiftKey && c !== 'qnp' && c !== 'qna') return;
    if (c === 'qnp') {
      // Enter: the next patient box (Shift+Enter back); after the last one, the test search
      e.preventDefault();
      var all = $$('[data-qn=f]'), k = all.indexOf(t), nx = all[k + (e.shiftKey ? -1 : 1)];
      if (nx) { nx.focus(); if (nx.select && nx.type !== 'datetime-local') nx.select(); } else if (!e.shiftKey) { var q = $('#qnq'); if (q) q.focus(); }
      return;
    }
    if (c === 'qna') {
      e.preventDefault();
      var ak = +t.getAttribute('data-k'), f = t.getAttribute('data-f'), x = N.adhoc[ak]; if (!x) return;
      if (f === 'tname') { var s1 = $('[data-c=qna][data-k="' + ak + '"][data-f=specimen]'); if (s1) { s1.focus(); s1.select(); } return; }
      if (f === 'specimen') { var r0 = $(adSel(ak, 0, 'name')); if (r0) r0.focus(); return; }
      var r = +t.getAttribute('data-r'), row = x.rows[r], fi = ROWF.indexOf(f);
      if (e.shiftKey) { var pv = fi > 0 ? $(adSel(ak, r, ROWF[fi - 1])) : r > 0 ? $(adSel(ak, r - 1, 'result')) : null; if (pv) { pv.focus(); pv.select(); } return; }
      // an empty last row (not the only one): done with this investigation, back to the search
      if (f === 'name' && !row.name.trim() && !row.result.trim() && !row.range.trim() && r === x.rows.length - 1 && r > 0) { x.rows.splice(r, 1); draw('#qnq'); return; }
      if (fi < ROWF.length - 1) { var nf = $(adSel(ak, r, ROWF[fi + 1])); if (nf) { nf.focus(); nf.select(); } return; }
      if (r < x.rows.length - 1) { var nr = $(adSel(ak, r + 1, 'name')); if (nr) { nr.focus(); nr.select(); } return; }
      if (row.name.trim()) { x.rows.push({ name: '', unit: '', range: '', result: '' }); draw(adSel(ak, r + 1, 'name')); }
    }
  });
}());
