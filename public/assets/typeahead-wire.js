/* NIKO Hospital — which search boxes of the website and the dashboard (index.html) get type-ahead suggestions
   (typeahead.js, feature "typeahead"). Each box keeps its own behaviour: picking a suggestion fills the box and then
   does what the box already does (its search runs, or its own result button is pressed for the picked patient).
   Staff boxes ask the server (/api/suggest, which follows each screen's own access rule); website boxes suggest from
   what is already on the page (doctors, departments, conditions, the lab test list). */
(function () {
  'use strict';
  var TA = window.NikoTypeahead; if (!TA) return;
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function cssId(s) { return String(s).replace(/["\\]/g, '\\$&'); }
  var patients = TA.remote('patient');
  // fill the box with the hospital no., let the box search, then press its result button for that patient
  function pressAfter(btnSel) {
    return function (it, inp) { TA.fire(inp); TA.clickWhenReady(btnSel.replace('ID', cssId(it.id)), 4000); };
  }

  // ------------------------------------------------------------------ staff dashboard
  TA.auto('[data-p3c=q]', { source: patients });                                                       // USG / Echo reports list
  TA.auto('[data-p3c=psearch]', { source: patients, onPick: pressAfter('#p3res [data-p3=pick][data-id="ID"]') }); // new USG / Echo report
  TA.auto('[data-p4c=bq]', { source: TA.remote('bill') });                                              // Billing → bills
  TA.auto('[data-p4c=hpq]', { source: patients, onPick: function (it, inp) {                            // Pharmacy → dispense
    TA.fire(inp);
    TA.clickWhenReady(function () { return $$('#p4pres [data-p4=hpick]').filter(function (b) { return b.textContent.indexOf(it.hn + ' ·') === 0; })[0]; }, 4000);
  } });
  TA.auto('[data-p5c=admq]', { source: patients, onPick: pressAfter('#p5admres [data-p5=admpick][data-id="ID"]') }); // Ward → admit
  TA.auto('[data-p5c=erq]', { source: patients, onPick: pressAfter('#p5erres [data-p5=erpick][data-id="ID"]') });    // Emergency
  TA.auto('[data-p5c=recq]', { source: patients, onPick: pressAfter('#p5recres [data-p5=recpick][data-id="ID"]') }); // Patient record
  TA.auto('[data-p8c=ct-q]', { source: patients });                                                     // Certificates
  // Lab (old dashboard): give a report to a website patient account — the same list the box already searches
  TA.auto('[data-ppq]', {
    source: function (q) {
      return fetch('api/p/people?type=patient&q=' + encodeURIComponent(q), { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (list) { return list.map(function (p) { return { id: p.id, label: p.name || p.email || '', sub: [p.age, p.phone].filter(Boolean).join(' · '), value: p.name || '', tag: 'Account' }; }); });
    },
    onPick: function (it, inp) {
      TA.fire(inp);
      var key = inp.getAttribute('data-ppq');
      TA.clickWhenReady(function () {
        var s = document.querySelector('[data-pps="' + cssId(key) + '"]');
        if (!s || !$$('option', s).some(function (o) { return o.value === it.id; })) return null;
        s.value = it.id; return { click: function () { s.dispatchEvent(new Event('change', { bubbles: true })); } };
      }, 4000);
    },
  });

  // ------------------------------------------------------------------ website (data already on the page)
  function site() { return window.NIKO_SITE; }
  function L(x) { var N = site(); return N && N.L ? N.L(x) : (x && x.en) || x || ''; }
  // Find a doctor: name or speciality
  TA.auto('[data-form=docfilter] input[name=q]', { noTag: true, source: TA.local(function () {
    var N = site(); if (!N) return [];
    return N.doctors().map(function (d) { var dp = N.deptOf(d.dept); return { label: L(d.name), sub: [L(d.title), dp ? L(dp.name) : ''].filter(Boolean).join(' · '), value: L(d.name), keys: (d.name && d.name.en) + ' ' + (d.name && d.name.ne || '') }; });
  }) });
  // home page search box: departments, doctors and conditions; picking searches for it
  TA.auto('#hs', { source: TA.local(function () {
    var N = site(); if (!N) return [];
    var C = N.C || {}, out = [];
    (C.departments || []).forEach(function (d) { out.push({ label: L(d.name), value: L(d.name), tag: N.T ? N.T('department') : 'Department', keys: (d.name && d.name.en) + ' ' + (d.name && d.name.ne || '') }); });
    N.doctors().forEach(function (d) { out.push({ label: L(d.name), sub: L(d.title), value: L(d.name), tag: 'Doctor', keys: (d.name && d.name.en) + ' ' + (d.name && d.name.ne || '') }); });
    N.vis(C.conditions || []).forEach(function (c) { out.push({ label: L(c.name), value: L(c.name), tag: 'Condition', keys: (c.name && c.name.en) + ' ' + (c.name && c.name.ne || '') + ' ' + (c.keywords || []).join(' ') }); });
    return out;
  }), onPick: function (it, inp) { TA.submit(inp); } });
  // Conditions page filter
  TA.auto('#cf', { noTag: true, source: TA.local(function () {
    return $$('.cond-list li').map(function (li) { var a = li.querySelector('a'); var t = a ? a.textContent : ''; return { label: t, value: t, keys: li.getAttribute('data-text') || '' }; });
  }) });
  // Lab tests page (website and the patient's own lab tab): the tests on the page
  TA.auto('#labQ', { noTag: true, source: TA.local(function () {
    return $$('[data-test]').map(function (l) { var b = l.querySelector('b'); var t = b ? b.textContent : ''; var cat = l.closest('.lab-cat'); var h = cat && cat.querySelector('h3'); return { label: t, sub: h ? h.textContent : '', value: t, keys: l.getAttribute('data-test') || '' }; });
  }) });
}());
