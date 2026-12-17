/* NIKO Hospital — "Report formats" (Director): the kinds of report (USG, Echo and the Director's own: X-ray, ECG …;
   PDF heading, short code, who writes each by default) and the report formats (templates) of each kind — add, edit,
   duplicate, reorder, switch off, remove; hide a built-in format or copy it to customise; Preview PDF of a sample
   report while editing. Reports keep a snapshot of their format, so editing or removing one never changes a report
   already written. Builds on portal.js through window.NIKO_SITE.portal. No inline scripts: actions are data-p9
   attributes handled at the bottom. Loaded before portal8.js (the last dashboard script). */
(function () {
  'use strict';
  var N = window.NIKO_SITE, X = N && N.portal;
  if (!X) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  var P = X.P, api = X.api, TABS = X.TABS, D = X.D, t = X.t, opt = X.opt, toast = X.toast, fail = X.fail;
  var RF = { st: null, ed: null, kindEd: '', addOpen: false };
  var GROUPS = { measures: 'Measurement fields', doppler: 'Doppler fields', selects: 'Choice fields', sections: 'Sections (headed text)' };

  function director(a) { return (a.roles || []).indexOf('director') >= 0; }
  var before = N.portalTabs;
  N.portalTabs = function (a, tabs) {
    tabs = (before ? before(a, tabs) : tabs) || tabs;
    if (director(a)) tabs.splice(tabs.length - 1, 0, ['reportformats', 'file', t('Report formats', 'रिपोर्ट ढाँचा')]);
    return tabs;
  };
  function head(title, right) { return '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + title + '</h2>' + (right || '') + '</div>'; }
  function tag(s, cls) { return '<span class="tag' + (cls ? ' ' + cls : '') + '">' + esc(s) + '</span>'; }
  function deptName(id) { var d = (RF.st.depts || []).filter(function (x) { return x.id === id; })[0]; return d ? d.name : id; }
  function roleName(id) { var r = (RF.st.staffRoles || []).filter(function (x) { return x.id === id; })[0]; return r ? r.name : id; }
  function writersText(w) {
    w = w || {}; var p = (w.staffRoles || []).map(roleName).concat((w.depts || []).map(function (d) { return t('doctors of', 'डाक्टर:') + ' ' + deptName(d); }));
    return p.length ? p.join(', ') : t('nobody by default (only the Director / owner, and people given it in People & access)', 'पूर्वनिर्धारित कोही छैन');
  }
  function load() { return api('GET', 'api/p/imaging/admin/state').then(function (s) { RF.st = s; return s; }); }

  // ============================================================ list
  TABS.reportformats = function () {
    if (RF.ed) return drawEditor();
    load().then(drawList).catch(fail);
  };
  function writersForm(w) {
    w = w || { staffRoles: [], depts: [] };
    return '<div class="f"><span style="font-weight:600;font-size:.88rem">' + esc(t('Who writes it by default — staff types', 'पूर्वनिर्धारित लेख्ने — कर्मचारी')) + '</span><div class="picker" style="margin-top:6px">' + RF.st.staffRoles.map(function (r) { return '<label><input type="checkbox" name="staffRoles" value="' + esc(r.id) + '"' + (w.staffRoles.indexOf(r.id) >= 0 ? ' checked' : '') + '>' + esc(r.id === 'doctor' ? t('All doctors', 'सबै डाक्टर') : r.name) + '</label>'; }).join('') + '</div></div>' +
      '<div class="f"><span style="font-weight:600;font-size:.88rem">' + esc(t('— and doctors of these departments', '— र यी विभागका डाक्टर')) + '</span><div class="picker" style="margin-top:6px">' + RF.st.depts.map(function (d) { return '<label><input type="checkbox" name="depts" value="' + esc(d.id) + '"' + (w.depts.indexOf(d.id) >= 0 ? ' checked' : '') + '>' + esc(d.name) + '</label>'; }).join('') + '</div>' +
      '<span class="hint">' + esc(t('One person can be given more or less in People & access (that replaces these defaults for them).', 'व्यक्ति अनुसार People & access मा बदल्न सकिन्छ ।')) + '</span></div>';
  }
  function kindForm(k) {
    var isNew = !k;
    return '<form class="card form-grid" data-p9form="' + (isNew ? 'kind-new' : 'kind') + '"' + (k ? ' data-id="' + esc(k.id) + '"' : '') + ' style="margin:10px 0">' +
      '<div class="two"><label class="f">' + esc(t('Name (e.g. X-ray, CT, ECG)', 'नाम')) + '<input name="name" required minlength="2" maxlength="40" value="' + esc(k ? k.name : '') + '"></label>' +
      '<label class="f">' + esc(t('Short code (lists, PDF file name)', 'छोटो कोड')) + '<input name="code" maxlength="8" value="' + esc(k ? k.code : '') + '" style="text-transform:uppercase"></label></div>' +
      '<label class="f">' + esc(t('PDF heading (top of the report)', 'PDF शीर्षक')) + '<input name="heading" maxlength="60" value="' + esc(k ? k.heading : '') + '" placeholder="X-RAY REPORT"></label>' +
      (k ? '<label><input type="checkbox" name="active"' + (k.active ? ' checked' : '') + '> ' + esc(t('On: offered for new reports', 'खुला: नयाँ रिपोर्टमा')) + '</label>' : '') +
      writersForm(k && k.writers) +
      '<div class="acts"><button class="btn sm" type="submit">' + esc(isNew ? t('Add the kind', 'थप्नुहोस्') : t('Save', 'सेभ')) + '</button>' + (k && !k.builtin && !k.reports ? '<button type="button" class="btn sm ghost" data-p9="kind-del" data-id="' + esc(k.id) + '">' + esc(t('Remove', 'हटाउनुहोस्')) + '</button>' : '') + '<button type="button" class="btn sm ghost" data-p9="kind-close">' + esc(t('Cancel', 'रद्द')) + '</button></div><div class="msg" role="status"></div></form>';
  }
  function drawList() {
    var s = RF.st, live = s.kinds.filter(function (k) { return !k.removed; });
    var starters = s.starters.filter(function (x) { return !x.taken; });
    D(head(esc(t('Report formats', 'रिपोर्ट ढाँचा'))) +
      '<p class="small muted">' + esc(t('Kinds of report (USG, Echo and your own) and the formats staff write them on. A report keeps the format it was written on: editing or removing a format never changes reports already written.', 'रिपोर्टका प्रकार र ढाँचा । पुराना रिपोर्ट बदलिँदैनन् ।')) + '</p>' +
      // kinds
      '<div class="card"><h3 style="margin-top:0">' + esc(t('Kinds of report', 'रिपोर्टका प्रकार')) + '</h3><div class="list">' + live.map(function (k) {
        return '<div class="item"><div class="top"><h3>' + esc(k.name) + ' ' + tag(k.code) + (k.builtin ? ' ' + tag(t('built-in', 'मूल')) : '') + (k.active ? '' : ' <span class="status cancelled">' + esc(t('off', 'बन्द')) + '</span>') + '</h3><span class="small muted">' + k.reports + ' ' + esc(t('reports', 'रिपोर्ट')) + '</span></div>' +
          '<div class="small muted">' + esc(t('PDF heading', 'PDF शीर्षक')) + ': ' + esc(k.heading) + '</div><div class="small">' + esc(t('Writes it by default', 'पूर्वनिर्धारित लेख्ने')) + ': ' + esc(writersText(k.writers)) + '</div>' +
          (RF.kindEd === k.id ? kindForm(k) : '<div class="acts"><button type="button" class="btn xs" data-p9="kind-edit" data-id="' + esc(k.id) + '">' + esc(t('Edit', 'सम्पादन')) + '</button></div>') + '</div>';
      }).join('') + '</div>' +
      '<h3>' + esc(t('Add a kind of report', 'नयाँ प्रकार थप्नुहोस्')) + '</h3>' +
      (starters.length ? '<p class="small muted" style="margin:0 0 6px">' + esc(t('Quick start — makes the kind and one simple format with neutral starting text; edit both after:', 'छिटो सुरु:')) + '</p><div class="acts">' + starters.map(function (x) { return '<button type="button" class="btn sm ghost" data-p9="starter" data-id="' + esc(x.id) + '">+ ' + esc(x.name) + '</button>'; }).join('') + '</div>' : '') +
      (RF.kindEd === 'new' ? kindForm(null) : '<p style="margin:8px 0 0"><button type="button" class="btn sm" data-p9="kind-new">+ ' + esc(t('Another kind…', 'अर्को प्रकार…')) + '</button></p>') + '</div>' +
      // formats by kind
      live.map(function (k) {
        var bi = s.builtins.filter(function (b) { return b.kind === k.id; }), own = s.formats.filter(function (f) { return f.kind === k.id && !f.removed; }), gone = s.formats.filter(function (f) { return f.kind === k.id && f.removed; });
        return '<div class="card" style="margin-top:14px"><div class="top" style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h3 style="margin:0">' + esc(k.name) + ' — ' + esc(t('formats', 'ढाँचा')) + '</h3><button type="button" class="btn xs" data-p9="fmt-new" data-kind="' + esc(k.id) + '">+ ' + esc(t('New format', 'नयाँ ढाँचा')) + '</button></div>' +
          (bi.length ? '<div class="table-wrap"><table><tbody>' + bi.map(function (b) {
            return '<tr><td>' + esc(b.title) + ' ' + tag(t('built-in', 'मूल')) + (b.hidden ? ' <span class="status cancelled">' + esc(t('hidden', 'लुकाइएको')) + '</span>' : '') + '<div class="small muted">' + b.reports + ' ' + esc(t('reports', 'रिपोर्ट')) + '</div></td><td style="white-space:nowrap"><button type="button" class="btn xs ghost" data-p9="bi-hide" data-id="' + esc(b.id) + '" data-h="' + (b.hidden ? '' : '1') + '">' + esc(b.hidden ? t('Show', 'देखाउनुहोस्') : t('Hide', 'लुकाउनुहोस्')) + '</button> <button type="button" class="btn xs ghost" data-p9="copy" data-id="' + esc(b.id) + '">' + esc(t('Copy to customise', 'प्रतिलिपि बनाएर बदल्नुहोस्')) + '</button></td></tr>';
          }).join('') + '</tbody></table></div>' : '') +
          (own.length ? '<div class="table-wrap"><table><tbody>' + own.map(function (f, i) {
            return '<tr><td><b>' + esc(f.title) + '</b>' + (f.active ? '' : ' <span class="status cancelled">' + esc(t('off', 'बन्द')) + '</span>') + '<div class="small muted">v' + f.version + ' · ' + f.reports + ' ' + esc(t('reports', 'रिपोर्ट')) + (f.basedOn ? ' · ' + esc(t('from', 'आधार')) + ' ' + esc(f.basedOn) : '') + '</div></td><td style="white-space:nowrap">' +
              '<button type="button" class="btn xs" data-p9="fmt-edit" data-id="' + esc(f.id) + '">' + esc(t('Edit', 'सम्पादन')) + '</button> <button type="button" class="btn xs ghost" data-p9="copy" data-id="' + esc(f.id) + '">' + esc(t('Duplicate', 'दोहोर्‍याउनुहोस्')) + '</button> ' +
              '<button type="button" class="btn xs ghost" data-p9="move" data-d="-1" data-id="' + esc(f.id) + '"' + (i ? '' : ' disabled') + ' aria-label="' + esc(t('Move up', 'माथि')) + '">↑</button><button type="button" class="btn xs ghost" data-p9="move" data-d="1" data-id="' + esc(f.id) + '"' + (i < own.length - 1 ? '' : ' disabled') + ' aria-label="' + esc(t('Move down', 'तल')) + '">↓</button> ' +
              '<button type="button" class="btn xs ghost" data-p9="fmt-on" data-id="' + esc(f.id) + '" data-on="' + (f.active ? '' : '1') + '">' + esc(f.active ? t('Switch off', 'बन्द') : t('Switch on', 'खोल्नुहोस्')) + '</button> <button type="button" class="btn xs ghost" data-p9="fmt-del" data-id="' + esc(f.id) + '">' + esc(t('Remove', 'हटाउनुहोस्')) + '</button></td></tr>';
          }).join('') + '</tbody></table></div>' : (bi.length ? '' : '<p class="empty">' + esc(t('No formats yet.', 'ढाँचा छैन ।')) + '</p>')) +
          (gone.length ? '<details><summary class="small muted" style="cursor:pointer">' + esc(t('Removed formats (kept for the reports written on them)', 'हटाइएका ढाँचा')) + ' (' + gone.length + ')</summary><p class="small muted">' + gone.map(function (f) { return esc(f.title) + ' · ' + f.reports; }).join('<br>') + '</p></details>' : '') + '</div>';
      }).join(''));
  }

  // ============================================================ format editor
  function blankFormat() { return { title: '', measures: [], selects: [], sections: [{ l: 'Findings', t: '' }], impression: '', advice: '' }; }
  function openEditor(kind, f, id, basedOn) { RF.ed = { kind: kind, id: id || '', basedOn: basedOn || '', format: JSON.parse(JSON.stringify(f)) }; drawEditor(); window.scrollTo(0, 0); }
  function inp(path, v, attrs) { return '<input data-p9i="' + esc(path) + '" value="' + esc(v == null ? '' : v) + '"' + (attrs || '') + '>'; }
  function rowBtns(g, i) { return '<span style="display:flex;gap:4px"><button type="button" class="btn xs ghost" data-p9="row-up" data-g="' + g + '" data-i="' + i + '"' + (i ? '' : ' disabled') + ' aria-label="' + esc(t('Move up', 'माथि')) + '">↑</button><button type="button" class="btn xs ghost" data-p9="row-del" data-g="' + g + '" data-i="' + i + '" aria-label="' + esc(t('Remove', 'हटाउनुहोस्')) + '">✕</button></span>'; }
  function lab(txt, html, grow) { return '<label class="f" style="flex:' + (grow || 1) + ';min-width:' + (grow > 1 ? 160 : 90) + 'px;margin:0">' + esc(txt) + html + '</label>'; }
  function group(g, list) {
    var L = RF.st.limits[g] || 60, rows = (list || []).map(function (m, i) {
      var p = g + '.' + i + '.';
      if (g === 'sections') return '<div class="p9row">' + lab(t('Heading', 'शीर्षक'), inp(p + 'l', m.l, ' maxlength="80"'), 1) + lab(t('Starting text (edited for each patient)', 'सुरुको पाठ'), '<textarea data-p9i="' + esc(p + 't') + '" rows="2" maxlength="1000">' + esc(m.t || '') + '</textarea>', 3) + rowBtns(g, i) + '</div>';
      if (g === 'selects') return '<div class="p9row">' + lab(t('Label', 'लेबल'), inp(p + 'l', m.l, ' maxlength="80"'), 1) + lab(t('Choices, one per line (an empty first line = nothing chosen)', 'विकल्प, प्रति पङ्क्ति एक'), '<textarea data-p9i="' + esc(p + 'o') + '" rows="3">\n' + esc((m.o || []).join('\n')) + '</textarea>', 2) + lab(t('Starts as', 'सुरुमा'), inp(p + 'd', m.d, ' maxlength="60"'), 1) + rowBtns(g, i) + '</div>';
      return '<div class="p9row">' + lab(t('Label', 'लेबल'), inp(p + 'l', m.l, ' maxlength="80"'), 2) + lab(t('Unit', 'एकाइ'), inp(p + 'u', m.u, ' maxlength="20"')) + lab(t('Reference', 'सन्दर्भ'), inp(p + 'ref', m.ref, ' maxlength="40"')) +
        lab(t('Type', 'प्रकार'), '<select data-p9i="' + esc(p + 'type') + '">' + opt('num', t('Number', 'अङ्क'), m.type || 'num') + opt('text', t('Short text', 'छोटो पाठ'), m.type || 'num') + '</select>') +
        lab(t('Formula (optional)', 'सूत्र'), inp(p + 'fx', m.fx, ' maxlength="200" placeholder="fev1Pre / fvcPre * 100"' + (m.type === 'text' ? ' disabled' : '')), 2) + '<span class="small muted" style="align-self:center">' + esc(m.k || t('new', 'नयाँ')) + '</span>' + rowBtns(g, i) + '</div>';
    }).join('');
    return '<h3 style="margin:10px 0 4px">' + esc(t(GROUPS[g], GROUPS[g])) + ' <span class="small muted">(' + (list || []).length + ' / ' + L + ')</span></h3>' + rows +
      '<button type="button" class="btn xs ghost" data-p9="row-add" data-g="' + g + '"' + ((list || []).length >= L ? ' disabled' : '') + '>+ ' + esc(t('Add', 'थप्नुहोस्')) + '</button>';
  }
  function drawEditor() {
    var e = RF.ed, f = e.format, k = (RF.st.kinds.filter(function (x) { return x.id === e.kind; })[0] || { name: e.kind });
    D('<p><button class="btn xs ghost" data-p9="ed-close">← ' + esc(t('Report formats', 'रिपोर्ट ढाँचा')) + '</button></p>' + head(esc(e.id ? t('Edit format', 'ढाँचा सम्पादन') : t('New format', 'नयाँ ढाँचा')) + ' · ' + esc(k.name)) +
      '<form class="card form-grid" data-p9form="fmt">' +
      '<label class="f">' + esc(t('Title (printed on the report)', 'शीर्षक')) + inp('title', f.title, ' required minlength="2" maxlength="100"') + '</label>' +
      '<p class="small muted" style="margin:0">' + esc(t('Number fields can carry a formula over other number fields of this format — use the small code shown at the end of each row (e.g. fev1Pre / fvcPre * 100). Allowed: + − × ÷ ^ ( ) min max abs ln log10.', 'सूत्र: अन्य अङ्क फिल्डको कोड प्रयोग गर्नुहोस् ।')) + (f.calc === 'echo' ? ' ' + esc(t('This copy of the echo format works out FS, E/A and E/e′ by itself (keep those fields).', 'FS, E/A, E/e′ आफैं हिसाब हुन्छ ।')) : '') + '</p>' +
      group('measures', f.measures) + (f.doppler ? group('doppler', f.doppler) : '') +
      (f.valves && f.valves.length ? '<p class="small"><b>' + esc(t('Valves', 'भल्भ')) + ':</b> ' + f.valves.map(function (v) { return esc(v.l); }).join(', ') + ' <span class="muted">' + esc(t('(morphology, stenosis and regurgitation as in the built-in echo format)', '')) + '</span></p>' : '') +
      group('selects', f.selects) + group('sections', f.sections) +
      '<label class="f">' + esc(t('Impression — starting text (often left empty)', 'इम्प्रेसन — सुरुको पाठ')) + '<textarea data-p9i="impression" rows="2" maxlength="1000">' + esc(f.impression || '') + '</textarea></label>' +
      '<label class="f">' + esc(t('Advice — starting text', 'सल्लाह — सुरुको पाठ')) + '<textarea data-p9i="advice" rows="2" maxlength="1000">' + esc(f.advice || '') + '</textarea></label>' +
      '<div class="acts"><button class="btn" type="submit">' + esc(t('Save format', 'ढाँचा सेभ')) + '</button><button type="button" class="btn ghost" data-p9="preview">' + icon('file') + esc(t('Preview PDF', 'PDF हेर्नुहोस्')) + '</button><button type="button" class="btn ghost" data-p9="ed-close">' + esc(t('Cancel', 'रद्द')) + '</button></div>' +
      '<p class="small muted" style="margin:0">' + esc(t('Saving makes a new version for new reports only. Reports already written keep their own copy of the format.', 'सेभ गर्दा नयाँ रिपोर्टमा मात्र लागू हुन्छ ।')) + '</p><div class="msg" role="status"></div></form>');
  }
  // the format as typed (the state is kept on every keystroke; this tidies it for the server)
  function body() {
    var f = RF.ed.format, out = { title: f.title, impression: f.impression, advice: f.advice };
    ['measures', 'doppler'].forEach(function (g) { if (f[g]) out[g] = f[g].map(function (m) { return { k: m.k, l: m.l, u: m.u, ref: m.ref, type: m.type || 'num', fx: m.type === 'text' ? '' : m.fx }; }); });
    out.selects = (f.selects || []).map(function (x) { return { k: x.k, l: x.l, o: Array.isArray(x.o) ? x.o : String(x.o || '').split('\n'), d: x.d }; });
    out.sections = (f.sections || []).map(function (x) { return { k: x.k, l: x.l, t: x.t }; });
    if (f.valves) out.valves = f.valves;
    return out;
  }
  function setPath(path, v) {
    var p = path.split('.'), o = RF.ed.format;
    if (p.length === 1) { o[p[0]] = v; return; }
    var item = o[p[0]][+p[1]]; if (!item) return;
    item[p[2]] = p[2] === 'o' ? v.split('\n') : v;
  }
  function stateDone(s) { if (s) RF.st = s; }

  // ============================================================ events
  document.addEventListener('input', function (e) { var p = e.target.getAttribute && e.target.getAttribute('data-p9i'); if (p && RF.ed) setPath(p, e.target.value); });
  document.addEventListener('change', function (e) {
    var p = e.target.getAttribute && e.target.getAttribute('data-p9i'); if (!p || !RF.ed) return;
    setPath(p, e.target.value);
    if (/\.type$/.test(p)) drawEditor();
  });
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-p9]'); if (!el || !RF.st) return;
    var a = el.getAttribute('data-p9'), id = el.getAttribute('data-id'), s = RF.st;
    var after = function (j) { stateDone(j.state); TABS.reportformats(); };
    var err = function (x) { toast(x.message); };
    if (a === 'kind-edit') { RF.kindEd = id; drawList(); }
    else if (a === 'kind-new') { RF.kindEd = 'new'; drawList(); }
    else if (a === 'kind-close') { RF.kindEd = ''; drawList(); }
    else if (a === 'kind-del') { if (confirm(t('Remove this kind? It has no reports. Its id is not used again.', 'यो प्रकार हटाउने?'))) api('DELETE', 'api/p/imaging/admin/kinds/' + encodeURIComponent(id)).then(function (j) { RF.kindEd = ''; after(j); }).catch(err); }
    else if (a === 'starter') api('POST', 'api/p/imaging/admin/kinds', { starter: id }).then(function (j) { toast(t('Added', 'थपियो') + ': ' + j.kind.name); stateDone(j.state); RF.kindEd = j.kind.id; drawList(); }).catch(err);
    else if (a === 'bi-hide') api('POST', 'api/p/imaging/admin/builtin/' + encodeURIComponent(id), { hidden: !!el.getAttribute('data-h') }).then(after).catch(err);
    else if (a === 'copy') api('POST', 'api/p/imaging/admin/formats/copy', { from: id }).then(function (j) { stateDone(j.state); openEditor(j.format.kind, j.format, j.format.id); toast(t('Copy made — edit and save it', 'प्रतिलिपि बन्यो')); }).catch(err);
    else if (a === 'move') api('PATCH', 'api/p/imaging/admin/formats/' + encodeURIComponent(id), { move: +el.getAttribute('data-d') }).then(after).catch(err);
    else if (a === 'fmt-on') api('PATCH', 'api/p/imaging/admin/formats/' + encodeURIComponent(id), { active: !!el.getAttribute('data-on') }).then(after).catch(err);
    else if (a === 'fmt-del') { if (confirm(t('Remove this format? New reports cannot use it; reports already written on it stay as they are.', 'यो ढाँचा हटाउने?'))) api('DELETE', 'api/p/imaging/admin/formats/' + encodeURIComponent(id)).then(after).catch(err); }
    else if (a === 'fmt-new') openEditor(el.getAttribute('data-kind'), blankFormat(), '');
    else if (a === 'fmt-edit') { var f = s.formats.filter(function (x) { return x.id === id; })[0]; if (f) openEditor(f.kind, f, f.id); }
    else if (a === 'ed-close') { RF.ed = null; TABS.reportformats(); }
    else if (a === 'row-add' && RF.ed) { var g = el.getAttribute('data-g'), L = RF.ed.format[g] = RF.ed.format[g] || []; L.push(g === 'sections' ? { l: '', t: '' } : g === 'selects' ? { l: '', o: [], d: '' } : { l: '', u: '', ref: '', type: 'num' }); drawEditor(); var ins = $$('[data-p9i^="' + g + '.' + (L.length - 1) + '.l"]'); if (ins[0]) ins[0].focus(); }
    else if (a === 'row-del' && RF.ed) { RF.ed.format[el.getAttribute('data-g')].splice(+el.getAttribute('data-i'), 1); drawEditor(); }
    else if (a === 'row-up' && RF.ed) { var G = RF.ed.format[el.getAttribute('data-g')], i = +el.getAttribute('data-i'); if (i > 0) { var x = G[i]; G[i] = G[i - 1]; G[i - 1] = x; } drawEditor(); }
    else if (a === 'preview' && RF.ed) {
      var w = window.open('', '_blank');
      api('POST', 'api/p/imaging/admin/preview', { kind: RF.ed.kind, id: RF.ed.id, basedOn: RF.ed.basedOn, format: body() }).then(function (j) {
        if (w) w.location.href = j.url; else location.href = j.url;
      }).catch(function (x) { if (w) w.close(); var m = $('[data-p9form=fmt] .msg'); if (m) m.innerHTML = '<span class="err">' + esc(x.message) + '</span>'; else toast(x.message); });
    }
  });
  document.addEventListener('submit', function (e) {
    var form = e.target, k = form.getAttribute('data-p9form'); if (!k) return;
    e.preventDefault();
    var msg = $('.msg', form), bad = function (er) { if (msg) msg.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; };
    if (k === 'fmt') {
      var ed = RF.ed, req = ed.id ? api('PUT', 'api/p/imaging/admin/formats/' + encodeURIComponent(ed.id), { format: body() }) : api('POST', 'api/p/imaging/admin/formats', { kind: ed.kind, format: body() });
      req.then(function (j) { stateDone(j.state); RF.ed = null; toast(t('Format saved', 'ढाँचा सेभ भयो')); TABS.reportformats(); }).catch(bad);
      return;
    }
    var b = { name: form.name.value, code: form.code.value, heading: form.heading.value, writers: { staffRoles: $$('[name=staffRoles]', form).filter(function (c) { return c.checked; }).map(function (c) { return c.value; }), depts: $$('[name=depts]', form).filter(function (c) { return c.checked; }).map(function (c) { return c.value; }) } };
    if (form.active) b.active = form.active.checked;
    (k === 'kind-new' ? api('POST', 'api/p/imaging/admin/kinds', b) : api('PATCH', 'api/p/imaging/admin/kinds/' + encodeURIComponent(form.getAttribute('data-id')), b))
      .then(function (j) { stateDone(j.state); RF.kindEd = ''; toast(t('Saved', 'सेभ भयो')); drawList(); }).catch(bad);
  });
}());
