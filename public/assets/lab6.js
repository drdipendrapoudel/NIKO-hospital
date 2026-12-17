/* NIKO Hospital — lab portal, part 6: MediMaster's test setup carried over into our tests (feature "labMasterImport").
   "Test setup from MediMaster" (lab admin) lists every test copied (read only) from MediMaster: new to us, matching one
   of our tests, already carried over, switched off in MediMaster, or needing a fix. The admin ticks rows and carries
   them over; a row opens with MediMaster's parameters next to ours. Our prices never change: new tests come without a
   price. Every parameter carried over is marked for the pathologist's review. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  var L = window.NikoLab; if (!L) return;
  var S = L.S, V = L.V, A = L.A, F = L.F, IN = L.IN, esc = L.esc, opt = L.opt, api = L.api, flash = L.flash, fail = L.fail, has = L.has, chip = L.chip, money = L.money;
  var NF = window.NikoFeatures;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  var on = function () { return !NF || (NF.on('labArchive') && NF.on('labMasterImport')); };
  var X = { q: '', status: '', group: '', page: 0, sel: {}, msg: null };
  L.NAV.push({ k: 'mmsetup', label: 'Test setup from MediMaster', show: function () { return S.me && S.me.lab && has('lab-admin') && on(); } });

  var ST = { 'new': ['requested', 'New to us'], match: ['partial', 'Matches one of ours'], same: ['verified', 'Already carried over'], inactive: ['cancelled', 'Switched off in MediMaster'], problem: ['rejected', 'Needs a fix'] };
  var ORDER = ['new', 'match', 'same', 'inactive', 'problem'];
  function stChip(s) { var x = ST[s] || ['', s]; return chip(x[0], x[1]); }
  function rangeText(p) {
    var r = (p.ranges || []).map(function (x) { return (x.sex ? x.sex + ' ' : '') + (x.low !== '' && x.low != null ? x.low : '') + (x.high !== '' && x.high != null ? ' - ' + x.high : '') + (x.text ? ' ' + x.text : ''); }).join(', ');
    return r || p.normalText || '';
  }
  function kind(p) { return { num: 'number', text: 'text', choice: 'choice', formula: 'worked out' }[p.type] || p.type || ''; }
  function msgBox() {
    var m = X.msg; X.msg = null; if (!m) return '';
    return '<div class="alert ' + (m.problems && m.problems.length ? 'warn' : 'ok') + '">' + esc(m.text) +
      (m.problems && m.problems.length ? '<ul class="small">' + m.problems.slice(0, 20).map(function (p) { return '<li>#' + esc(p.mmId) + ' ' + esc(p.name) + ': ' + esc(p.error) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }

  V.mmsetup = function (parts) {
    if (parts && parts[0]) return V.mmsetupOne(parts[0]);
    L.loading();
    var qs = '?q=' + encodeURIComponent(X.q) + '&status=' + encodeURIComponent(X.status) + '&group=' + encodeURIComponent(X.group) + '&page=' + X.page;
    api('GET', '/api/l/mm/masters/preview' + qs).then(function (d) {
      var st = d.staged || {}, c = d.counts || {}, pages = Math.ceil(d.total / d.size);
      var head = '<h1>Test setup from MediMaster <span class="small muted">carry the old tests over into ours</span></h1>' + msgBox() +
        '<div class="card"><p class="small">MediMaster’s tests are first copied here, <b>read only</b>. Nothing in our test list changes until you press one of the buttons below. ' +
        '<b>Our own prices always stay.</b> A new test comes in without a price: set it in Masters → Tests. Every parameter carried over is marked <b>review</b>, so the pathologist checks the ranges.</p>' +
        (st.tests ? '<p class="small">Copied from MediMaster ' + esc(L.when(st.at)) + (st.by ? ' by ' + esc(st.by) : '') + ': <b>' + st.tests + ' tests</b>' +
          (st.ref ? ', ' + st.ref.units + ' units, ' + st.ref.groups + ' test groups, ' + st.ref.departments + ' department' + (st.ref.departments === 1 ? '' : 's') + ', ' + st.ref.printDesigns + ' print designs, ' + st.ref.doctors + ' doctors' : '') +
          '. Finding templates: ' + (st.findings || 'none in MediMaster') + '.</p>'
          : '<p class="alert warn">Nothing copied from MediMaster yet. The copy runs in the lab computer’s browser, in the tab where MediMaster is signed in, with the sync key from Old reports.</p>') +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' + ORDER.map(function (s) {
          return '<button type="button" class="btn sm ' + (X.status === s ? '' : 'ghost') + '" data-a="mms-st" data-k="' + s + '">' + esc(ST[s][1]) + ': <b>' + (c[s] || 0) + '</b></button>';
        }).join('') + (X.status ? '<button type="button" class="btn sm ghost" data-a="mms-st" data-k="">Show all</button>' : '') + '</div></div>';
      var filt = '<div class="card"><form class="row" data-form="mms-find" style="gap:8px;flex-wrap:wrap"><input class="inp" name="q" value="' + esc(X.q) + '" placeholder="Test name or code" style="flex:1;min-width:200px">' +
        '<select class="inp" name="status" style="width:auto">' + opt('', 'Any status', X.status) + ORDER.map(function (s) { return opt(s, ST[s][1], X.status); }).join('') + '</select>' +
        '<select class="inp" name="group" style="width:auto">' + opt('', 'Every group', X.group) + (d.groups || []).map(function (g) { return opt(g, g, X.group); }).join('') + '</select>' +
        '<button class="btn blue" type="submit">Search</button></form></div>';
      var rows = d.list.map(function (r) {
        return '<tr><td>' + (r.status === 'same' || r.status === 'problem' ? '' : '<input type="checkbox" data-c="mmsel" value="' + esc(r.mmId) + '"' + (X.sel[r.mmId] ? ' checked' : '') + ' aria-label="Choose ' + esc(r.name) + '">') + '</td>' +
          '<td><a href="#mmsetup/' + esc(r.mmId) + '" data-go="mmsetup/' + esc(r.mmId) + '"><b>' + esc(r.name) + '</b></a><br><span class="small muted">' + esc(r.code) + (r.alt && r.alt !== r.name ? ' · ' + esc(r.alt) : '') + ' · #' + esc(r.mmId) + '</span></td>' +
          '<td class="small">' + esc(r.group || '—') + '<br><span class="muted">' + esc(r.dept) + '</span></td>' +
          '<td class="small">' + esc(r.specimen || '') + '</td>' +
          '<td class="small">' + (r.rate !== '' ? esc(money(r.rate)) : '—') + '</td>' +
          '<td class="small">' + r.params + (r.headings ? ' <span class="muted">(+' + r.headings + ' headings)</span>' : '') + '</td>' +
          '<td>' + stChip(r.status) + (r.flags.length ? '<br><span class="small flag H">' + esc(r.flags.join(', ')) + '</span>' : '') + '</td>' +
          '<td class="small">' + (r.niko ? '<b>' + esc(r.niko.code) + '</b> ' + esc(r.niko.name) : '—') +
            (r.error ? '<br><span class="flag H">' + esc(r.error) + '</span>' : '') +
            (r.diffCount ? '<br><span class="muted">' + esc(r.diff.join('; ')) + (r.diffCount > r.diff.length ? ' … (' + r.diffCount + ' changes)' : '') + '</span>' : '') + '</td></tr>';
      }).join('');
      L.app(head + filt + '<div class="card"><div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">' +
        '<button class="btn" type="button" data-a="mms-apply">Carry over the chosen tests</button>' +
        '<button class="btn ghost" type="button" data-a="mms-all" data-k="new"' + (c['new'] ? '' : ' disabled') + '>Carry over all new (' + (c['new'] || 0) + ')</button>' +
        '<button class="btn ghost" type="button" data-a="mms-all" data-k="match"' + (c.match ? '' : ' disabled') + '>Update all matches (' + (c.match || 0) + ')</button>' +
        '<button class="btn ghost" type="button" data-a="mms-interp" title="Tests already carried over: fill an empty interpretation from MediMaster’s remarks and comments. The lab’s own interpretations stay.">Fill interpretations from MediMaster</button><span id="mmsMsg"></span></div>' +
        '<div class="tw"><table class="t"><tr><th><input type="checkbox" data-c="mmselall" aria-label="Choose every row on this page"></th><th>MediMaster test</th><th>Group / our department</th><th>Specimen</th><th>MediMaster rate <span class="muted">(reference only)</span></th><th>Parameters</th><th>Status</th><th>Our test · what changes</th></tr>' +
        (rows || '<tr><td colspan="8" class="muted">' + (st.tests ? 'No test matches.' : 'Nothing copied yet.') + '</td></tr>') + '</table></div>' +
        (pages > 1 ? '<div class="row" style="margin-top:8px">' + (X.page > 0 ? '<button class="btn sm ghost" type="button" data-a="mms-page" data-p="' + (X.page - 1) + '">← Back</button>' : '') + '<span class="small muted">Page ' + (X.page + 1) + ' of ' + pages + ' · ' + d.total + ' tests</span>' + (X.page + 1 < pages ? '<button class="btn sm ghost" type="button" data-a="mms-page" data-p="' + (X.page + 1) + '">Next →</button>' : '') + '</div>' : '') + '</div>');
    }).catch(fail($('#app')));
  };
  F['mms-find'] = function (f) { X.q = f.q.value.trim(); X.status = f.status.value; X.group = f.group.value; X.page = 0; V.mmsetup([]); };
  A['mms-st'] = function (el) { X.status = el.getAttribute('data-k') || ''; X.page = 0; V.mmsetup([]); };
  A['mms-page'] = function (el) { X.page = +el.getAttribute('data-p') || 0; V.mmsetup([]); };
  IN['ch:mmsel'] = function (el) { if (el.checked) X.sel[el.value] = true; else delete X.sel[el.value]; };
  IN['ch:mmselall'] = function (el) { $$('[data-c=mmsel]').forEach(function (x) { x.checked = el.checked; if (el.checked) X.sel[x.value] = true; else delete X.sel[x.value]; }); };
  function apply(body, back) {
    return api('POST', '/api/l/mm/masters/apply', body).then(function (r) {
      X.sel = {};
      X.msg = { text: 'Done: ' + r.added + ' new test' + (r.added === 1 ? '' : 's') + ' added (no price yet), ' + r.updated + ' of ours updated' + (r.same ? ', ' + r.same + ' already carried over' : '') + (r.problems.length ? ', ' + r.problems.length + ' need a fix:' : '.'), problems: r.problems };
      L.go(back || 'mmsetup');
    });
  }
  A['mms-apply'] = function () {
    var ids = Object.keys(X.sel);
    if (!ids.length) return flash('#mmsMsg', 'Tick the tests to carry over first.');
    if (!confirm('Carry over ' + ids.length + ' test' + (ids.length === 1 ? '' : 's') + ' from MediMaster? Our prices stay as they are.')) return;
    apply({ ids: ids }).catch(fail($('#mmsMsg')));
  };
  A['mms-all'] = function (el) {
    var k = el.getAttribute('data-k');
    if (!confirm(k === 'new' ? 'Add every new MediMaster test to our list (without a price)?' : 'Update every matching test of ours from MediMaster (names, units, ranges, groups)? Our prices and codes stay.')) return;
    apply({ all: k }).catch(fail($('#mmsMsg')));
  };
  A['mms-interp'] = function () {
    if (!confirm('Fill the interpretation (printed under the results) of tests already carried over from MediMaster’s remarks and comments? Only empty ones, or ones still holding MediMaster’s own text, are written. The lab’s own interpretations stay.')) return;
    api('POST', '/api/l/mm/masters/interp-backfill', {}).then(function (r) {
      X.msg = { text: 'Interpretations: ' + r.filled + ' filled, ' + r.updated + ' updated from MediMaster, ' + r.kept + ' kept as the lab wrote them, ' + r.none + ' with no text in MediMaster (' + r.linked + ' tests carried over).' };
      V.mmsetup([]);
    }).catch(fail($('#mmsMsg')));
  };
  A['mms-one'] = function (el) {
    var id = el.getAttribute('data-id');
    if (!confirm('Carry over this test from MediMaster? Our price stays as it is.')) return;
    apply({ ids: [id] }, 'mmsetup/' + id).catch(fail($('#mmsOneMsg')));
  };

  function paramTable(list, ours) {
    if (!list || !list.length) return '<p class="muted small">No parameters.</p>';
    return '<div class="tw"><table class="t"><tr>' + (ours ? '<th>Code</th>' : '') + '<th>Parameter</th><th>Unit</th><th>Normal range</th><th>Kind</th></tr>' + list.map(function (p) {
      return '<tr' + (p.hidden ? ' class="muted"' : '') + '>' + (ours ? '<td class="mono small">' + esc(p.code) + '</td>' : '') + '<td>' + (p.group ? '<span class="small muted">' + esc(p.group) + ' · </span>' : '') + esc(p.name) + (p.hidden ? ' <span class="small">(off)</span>' : '') + (p.reviewNeeded ? ' ' + chip('partial', 'review') : '') + '</td><td>' + esc(p.unit || '') + '</td><td class="small">' + esc(rangeText(p) || '—') + '</td><td class="small">' + esc(kind(p)) + (p.formula ? ': ' + esc(p.formula) : '') + '</td></tr>';
    }).join('') + '</table></div>';
  }
  V.mmsetupOne = function (id) {
    L.loading();
    api('GET', '/api/l/mm/masters/test/' + encodeURIComponent(id)).then(function (d) {
      var r = d.row, mm = d.mm, n = d.niko;
      var canApply = r.status !== 'same' && r.status !== 'problem';
      L.app('<div class="row" style="justify-content:space-between"><h1 style="margin:0">' + esc(mm.name) + ' <span class="small muted">MediMaster #' + esc(r.mmId) + '</span></h1><span class="row">' +
        (canApply ? '<button class="btn" type="button" data-a="mms-one" data-id="' + esc(r.mmId) + '">' + (n ? 'Update our test' : 'Add to our tests') + '</button>' : '') +
        '<button class="btn ghost" type="button" data-go="mmsetup">← Test setup from MediMaster</button></span></div>' + msgBox() + '<div id="mmsOneMsg"></div>' +
        '<div class="card"><p>' + stChip(r.status) + (r.flags.length ? ' <span class="small flag H">' + esc(r.flags.join(', ')) + '</span>' : '') + (r.error ? '<br><b class="flag H">' + esc(r.error) + '</b>' : '') + '</p><div class="grid2 small">' +
        [['MediMaster code', mm.code], ['Print name', mm.alt], ['Group', r.group], ['Our department', r.dept], ['Specimen', mm.specimen], ['Method', mm.method], ['Report in (hours)', mm.reportingTime], ['MediMaster rate (reference only)', mm.rate !== '' ? money(mm.rate) : ''], ['Our price', n ? (n.price != null ? money(n.price) + ' (stays)' : 'not set') : 'none yet: set it after adding'], ['In MediMaster', mm.active ? 'in use' : 'switched off']]
          .filter(function (x) { return x[1]; }).map(function (x) { return '<div><span class="muted">' + esc(x[0]) + ':</span> ' + esc(x[1]) + '</div>'; }).join('') + '</div></div>' +
        (d.diff && d.diff.length ? '<div class="card"><h2>What changes in our test</h2><ul class="small">' + d.diff.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p class="small muted">Our test keeps its code, price, decimals, critical limits and worked-out formulas. Parameters only we have stay.</p></div>' : '') +
        '<div class="grid g2"><div class="card"><h2>In MediMaster</h2>' + paramTable(mm.params, false) + '</div>' +
        '<div class="card"><h2>' + (n ? 'Ours now: ' + esc(n.code) + ' · ' + esc(n.name) : 'Not in our tests yet') + '</h2>' + (n ? paramTable(n.params, true) : '<p class="small muted">It is added as a new test, without a price.</p>') + '</div></div>' +
        (mm.notes ? '<div class="card"><h2>Notes kept from MediMaster</h2><p class="small" style="white-space:pre-wrap">' + esc(mm.notes) + '</p></div>' : '') +
        (mm.interp ? '<div class="card"><h2>Interpretation printed on the report</h2>' +
          (d.interpKept ? '<p class="small alert warn">Our test has its own interpretation, written by the lab. It stays; MediMaster’s text below is not carried over.</p>' : '<p class="small muted">From MediMaster’s remarks and comments of this test. It is printed under the test’s results; change it or switch it off in Masters → Tests.</p>') +
          '<p class="small" style="white-space:pre-wrap">' + esc(mm.interp) + '</p></div>' : ''));
    }).catch(fail($('#app')));
  };
}());
