/* NIKO Hospital — Phase 5 dashboard tabs: "Ward & admissions" (bed board, admit, the admission's record, charges and
   final bill, discharge summary, printed face sheet / wristband / vitals chart), "Emergency" (ER board and visit),
   "Patient record" (one timeline for a hospital patient, account linking), the patient's "My hospital record" and the
   Director's "Activity log" (with backups). Builds on portal.js through window.NIKO_SITE.portal; uses clinical.js
   (NEWS2, dose times), code39.js (barcodes) and receipt.js. No inline scripts or handlers: every action is a data-p5
   attribute handled at the bottom. Deep links: #/dashboard/ward?adm=ID&tab=notes, ?admit=HPID&er=ERID, ?beds=1;
   #/dashboard/er?v=ID, ?new=1&hp=HPID; #/dashboard/record?hp=HPID. */
(function () {
  'use strict';
  var N = window.NIKO_SITE, X = N && N.portal, CL = window.NikoClinical, BC = window.NikoCode39, RC = window.NikoReceipt;
  if (!X || !CL || !BC || !RC) return;
  var $ = N.$, $$ = N.$$, esc = N.esc, icon = N.icon;
  var P = X.P, api = X.api, TABS = X.TABS, D = X.D, t = X.t, opt = X.opt, toast = X.toast, fail = X.fail, fmt = X.fmt, when = X.when;
  var rs = RC.rs, MODES = ['cash', 'fonepay', 'esewa', 'card', 'bank'];
  var W = { data: null, bill: null, sum: null, prices: null, pick: null, correct: null, mar: null, nf: '', amend: false, change: null };
  var E = { items: [], pick: null, ptList: [] };
  var A = { view: 'log', source: '', q: '' };

  // ------------------------------------------------------------ helpers
  function active(a, r) { return a.type === 'staff' && a.status === 'active' && a.staffRole === r; }
  function wardStaff(a) { return a.seesAll || active(a, 'nursing') || active(a, 'doctor'); }
  function deskSide(a) { return a.seesAll || active(a, 'counter') || active(a, 'management'); }
  function bedDesk(a) { return wardStaff(a) || deskSide(a); }
  function doctor(a) { return a.seesAll || active(a, 'doctor'); }
  function nurse(a) { return a.seesAll || active(a, 'nursing'); }
  function anyStaff(a) { return a.seesAll || (a.type === 'staff' && a.status === 'active'); }
  function q() { var h = location.hash.split('?')[1] || '', o = {}; h.split('&').forEach(function (kv) { if (!kv) return; var p = kv.split('='); o[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); return o; }
  function go(h) { if (location.hash === h) TABS[h.split('/')[2].split('?')[0]](); else location.hash = h; }
  function head(title, right) { return '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><h2 style="margin:0;font-size:1.3rem">' + title + '</h2>' + (right ? '<span style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + right + '</span>' : '') + '</div>'; }
  function nav(cur, list, base) { if (P.host) return ''; return '<div class="p4nav p5nav" role="tablist">' + list.map(function (x) { return '<a class="btn sm' + (x[0] === cur ? '' : ' ghost') + '" href="' + esc(base + x[0]) + '"' + (x[0] === cur ? ' aria-current="page"' : '') + '>' + esc(x[1]) + '</a>'; }).join('') + '</div>'; }
  function nowLocal() { return new Date(Date.now() + 345 * 60e3).toISOString().slice(0, 16); } // Nepal time for datetime-local
  function clock(iso) { return iso ? CL.npClock(iso) : ''; }
  // short Nepali (BS) day for charts and print, e.g. "1 Pou 23:38"; whole BS date "2083-09-01" for the wristband
  function bsDay(iso) { var b = iso && window.NikoBS.toBS(CL.npDay(iso)); return b ? b.d + ' ' + window.NikoBS.monthName(b.m, 'en', true) : ''; }
  function bsDate(iso) { var b = iso && window.NikoBS.toBS(CL.npDay(iso)); return b ? b.y + '-' + ('0' + b.m).slice(-2) + '-' + ('0' + b.d).slice(-2) + ' BS' : ''; }
  function band(n) { return n ? '<span class="p5band b-' + esc(n.band) + '" title="' + esc(t('Early warning score – for guidance', 'प्रारम्भिक चेतावनी अंक – मार्गदर्शनका लागि')) + '">NEWS ' + esc(n.score) + (n.complete === false ? '*' : '') + '</span>' : ''; }
  function chip(s) { return '<span class="status ' + esc({ admitted: 'active', discharged: 'done', final: 'done', draft: 'pending', open: 'pending', closed: 'done', given: 'done', held: 'pending', refused: 'cancelled', died: 'cancelled', lama: 'pending', referred: 'collected', absconded: 'cancelled' }[s] || s) + '">' + esc(s) + '</span>'; }
  function hosp() { var h = (N.C && N.C.hospital) || {}; return { name: (h.name && (h.name.en || h.name)) || 'NIKO Hospital Pvt. Ltd.', address: (h.address && (h.address.en || h.address)) || 'Hetauda-2, Makawanpur', phone: h.phone24 || '057-520223' }; }
  function struckNote(e) { return e.struck ? '<div class="small p5strike-why">' + esc(t('Struck through', 'काटियो')) + ' ' + esc(when(e.struck.at)) + ' · ' + esc(e.struck.by) + ': ' + esc(e.struck.reason) + (e.struck.replacedBy ? ' · ' + esc(t('see the corrected entry', 'सच्याइएको हेर्नुहोस्')) : '') + '</div>' : ''; }
  function msgErr(form) { return function (er) { var m = $('.msg', form); if (m) m.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; else toast(er.message); }; }
  function fd(form) { var o = {}; $$('[name]', form).forEach(function (el) { if (el.type === 'checkbox') o[el.name] = el.checked; else if (el.type !== 'radio' || el.checked) o[el.name] = el.value; }); return o; }
  function canFix(e) { return P.me.seesAll || e.byId === P.me.id; }
  // print through a hidden frame so the dashboard does not change (face sheet, wristband, vitals chart)
  function printDoc(html, page, title) {
    var fr = document.getElementById('p5print');
    if (!fr) { fr = document.createElement('iframe'); fr.id = 'p5print'; fr.title = 'print'; fr.setAttribute('aria-hidden', 'true'); fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:600px;border:0;visibility:hidden'; document.body.appendChild(fr); }
    var d = fr.contentDocument;
    d.open(); d.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(title || 'Print') + '</title><style>@page{' + page + '}html,body{margin:0;padding:0;font-family:Arial,Helvetica,"Noto Sans Devanagari",sans-serif;color:#000}' + PRINT_CSS + '</style></head><body>' + html + '</body></html>'); d.close();
    setTimeout(function () { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (_) { /* nothing */ } }, 80);
  }
  var PRINT_CSS = '.fs{padding:12mm 14mm;font-size:10.5pt}.fs h1{margin:0;font-size:16pt;color:#1f5fae}.fs .sub{font-size:9pt;color:#333}.fs h2{font-size:12pt;margin:4mm 0 2mm;color:#1f5fae;border-bottom:1px solid #1f5fae}' +
    '.fs table{width:100%;border-collapse:collapse}.fs td,.fs th{border:1px solid #999;padding:1.6mm 2mm;text-align:left;vertical-align:top;font-size:10pt}.fs th{width:32%;background:#f2f5fa}' +
    '.fs .bars{display:flex;gap:5mm;margin:1mm 0 3mm;flex:none}.fs .bars div{text-align:center;font-weight:700;font-size:11pt}.fs .bars svg{width:46mm;height:11mm;display:block}.fs .lines div{border-bottom:1px solid #999;height:8mm}' +
    '.fs .sig{display:flex;justify-content:space-between;margin-top:14mm}.fs .sig div{border-top:1px solid #000;width:60mm;text-align:center;font-size:9pt;padding-top:1mm}.allergy{color:#b42318;font-weight:700}' +
    '.wb{box-sizing:border-box;width:250mm;height:25mm;padding:2mm 4mm;display:flex;align-items:center;gap:4mm;font-size:9pt;overflow:hidden}.wb .n{font-size:12pt;font-weight:700;white-space:nowrap}.wb svg{width:48mm;height:10mm;flex:none}.wb .al{font-weight:800;font-size:10pt}.wb .col{display:flex;flex-direction:column;gap:.6mm;min-width:0}' +
    '.vc{padding:8mm 10mm;font-size:9pt}.vc h1{font-size:13pt;margin:0 0 2mm;color:#1f5fae}.vc .charts{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}.vc svg{width:100%;height:auto;border:1px solid #ccc}.vc table{width:100%;border-collapse:collapse;margin-top:3mm}.vc td,.vc th{border:1px solid #aaa;padding:1mm;font-size:8pt;text-align:center}.vc .f{color:#b42318;font-weight:700}.vc .x{text-decoration:line-through;color:#888}';

  // ------------------------------------------------------------ tabs
  var before = N.portalTabs;
  N.portalTabs = function (a, tabs) {
    tabs = (before ? before(a, tabs) : tabs) || tabs;
    var at = tabs.length - 1, add = [];
    if (a.type === 'patient') add.push(['myrecord', 'file', t('My hospital record', 'मेरो अस्पताल रेकर्ड')]);
    if (bedDesk(a)) add.push(['ward', 'bed', t('Ward & admissions', 'वार्ड र भर्ना')], ['er', 'emergency', t('Emergency', 'आकस्मिक')]);
    if (anyStaff(a)) add.push(['record', 'user', t('Patient record', 'बिरामीको रेकर्ड')]);
    if (a.seesAll) add.push(['activity', 'shield', t('Activity log', 'गतिविधि लग')]);
    tabs.splice.apply(tabs, [at, 0].concat(add));
    return tabs;
  };

  // ============================================================ WARD
  TABS.ward = function () {
    var o = q();
    if (o.adm) return admission(o.adm, o.tab || 'overview');
    if (o.admit !== undefined) return admitForm(o.admit, o.er || '', o.bed || '');
    if (o.beds) return bedsPage();
    if (o.list) return dischargedList();
    board();
  };
  function board() {
    api('GET', 'api/i/board').then(function (b) {
      var a = P.me;
      D(head(esc(t('Ward & admissions', 'वार्ड र भर्ना')), '<a class="btn sm" href="#/dashboard/ward?admit=">' + icon('bed') + esc(t('Admit a patient', 'भर्ना गर्नुहोस्')) + '</a><a class="btn sm ghost" href="#/dashboard/ward?list=1">' + esc(t('Discharged', 'डिस्चार्ज भएका')) + '</a>' + (b.manager ? '<a class="btn sm ghost" href="#/dashboard/ward?beds=1">' + esc(t('Beds', 'बेड')) + '</a>' : '')) +
        '<div class="kpis"><div class="kpi"><b>' + b.occupied + ' / ' + b.total + '</b><span>' + esc(t('Beds occupied', 'भरिएका बेड')) + '</span></div><div class="kpi"><b>' + (b.total - b.occupied) + '</b><span>' + esc(t('Free beds', 'खाली बेड')) + '</span></div></div>' +
        (b.noBeds ? '<div class="card"><p>' + esc(t('No beds are set up yet.', 'अहिलेसम्म बेड राखिएको छैन ।')) + '</p>' + (b.manager ? '<button class="btn" type="button" data-p5="starter">' + esc(t('Create starter beds (General ward G-1…G-10, HDU H-1…H-3, Cabin C-1…C-4)', 'सुरुका बेड बनाउनुहोस्')) + '</button>' : '<p class="muted">' + esc(t('Ask management to add the beds.', 'व्यवस्थापनलाई बेड थप्न भन्नुहोस् ।')) + '</p>') + '</div>' : '') +
        b.wards.map(function (w) {
          return '<div class="card p5ward"><h3>' + esc(w.name) + ' <span class="small muted">' + w.beds.filter(function (x) { return x.occupant; }).length + ' / ' + w.beds.length + '</span></h3><div class="p5beds">' + w.beds.map(function (x) {
            var o = x.occupant;
            if (!o) return '<div class="p5bed free' + (x.active ? '' : ' off') + '"><b>' + esc(x.name) + '</b><span class="small muted">' + esc(x.active ? t('Free', 'खाली') : t('Not in use', 'प्रयोगमा छैन')) + (x.rate != null ? ' · ' + esc(rs(x.rate)) + '/' + esc(t('day', 'दिन')) : '') + '</span>' + (x.active ? '<a class="btn xs ghost" href="#/dashboard/ward?admit=&bed=' + esc(x.id) + '">' + esc(t('Admit here', 'यहाँ भर्ना')) + '</a>' : '') + '</div>';
            return '<a class="p5bed occ' + (o.news ? ' nb-' + esc(o.news.band) : '') + '" href="#/dashboard/ward?adm=' + esc(o.admissionId) + '"><b>' + esc(x.name) + ' ' + band(o.news) + '</b><span class="p5nm">' + esc(o.name) + '</span><span class="small muted">' + esc(o.age) + ' / ' + esc(o.sex) + ' · ' + esc(o.ipNo) + '</span><span class="small">' + esc(t('Day', 'दिन')) + ' ' + o.days + (o.doctorName ? ' · ' + esc(o.doctorName) : '') + (o.allergies ? ' · <b class="p5al">' + esc(t('Allergy', 'एलर्जी')) + '</b>' : '') + '</span></a>';
          }).join('') + '</div></div>';
        }).join('') + (a && wardStaff(a) ? '<p class="small muted">' + esc(t('NEWS = early warning score from the latest vitals – for guidance. * = not all readings taken.', 'NEWS = पछिल्लो भाइटलबाट प्रारम्भिक चेतावनी अंक – मार्गदर्शनका लागि ।')) + '</p>' : ''));
    }).catch(fail);
  }
  function dischargedList() {
    api('GET', 'api/i/admissions?status=discharged').then(function (list) {
      D(head(esc(t('Discharged patients', 'डिस्चार्ज भएका बिरामी')), '<a class="btn sm ghost" href="#/dashboard/ward">← ' + esc(t('Bed board', 'बेड बोर्ड')) + '</a>') +
        (list.length ? '<div class="list">' + list.map(function (x) { return '<a class="item" href="#/dashboard/ward?adm=' + esc(x.id) + '"><div class="top"><h3>' + esc(x.name) + ' <span class="small muted">' + esc(x.hn) + ' · ' + esc(x.ipNo) + '</span></h3>' + chip(x.status) + '</div><div class="small muted">' + esc(when(x.admittedAt)) + ' → ' + esc(when(x.dischargedAt)) + ' · ' + x.days + ' ' + esc(t('days', 'दिन')) + (x.doctorName ? ' · ' + esc(x.doctorName) : '') + '</div></a>'; }).join('') + '</div>' : '<p class="empty">' + esc(t('None yet.', 'छैन ।')) + '</p>'));
    }).catch(fail);
  }
  // Ward → Settings → Beds & wards and System → Settings → Backups (dash.js) draw these same screens
  X.SETTINGS.beds = function () { bedsPage(); };
  X.SETTINGS.backups = function () { TABS.activity(); };
  function bedsPage() {
    Promise.all([api('GET', 'api/i/beds'), api('GET', 'api/b/prices?all=1').catch(function () { return { list: [] }; })]).then(function (r) {
      var j = r[0], bedPrices = r[1].list.filter(function (x) { return x.category === 'Bed'; });
      var wards = j.wards.concat(j.beds.map(function (b) { return b.ward; })).filter(function (x, i, l) { return l.indexOf(x) === i; });
      D(head(esc(t('Beds', 'बेड')), P.host ? '' : '<a class="btn sm ghost" href="#/dashboard/ward">← ' + esc(t('Bed board', 'बेड बोर्ड')) + '</a>') +
        '<form class="card form-grid" data-p5form="bed-add"><b>' + esc(t('Add a bed', 'बेड थप्नुहोस्')) + '</b><div class="p4row"><input name="ward" list="p5wards" placeholder="' + esc(t('Ward', 'वार्ड')) + '" required><datalist id="p5wards">' + wards.map(function (w) { return '<option value="' + esc(w) + '">'; }).join('') + '</datalist><input name="name" maxlength="20" placeholder="' + esc(t('Bed, e.g. G-11', 'बेड')) + '" required><input name="ratePerDay" inputmode="decimal" placeholder="' + esc(t('Rate per day (Rs)', 'प्रतिदिन दर')) + '"><button class="btn sm" type="submit">' + esc(t('Add', 'थप्नुहोस्')) + '</button></div><div class="msg" role="status"></div></form>' +
        '<div class="card"><p class="small muted">' + esc(t('The rate is taken from the price list row (category Bed) when one is chosen, otherwise from the rate typed here. A patient keeps the rate of the bed from the day they moved in.', 'मूल्य सूचीको Bed पङ्क्ति छानेमा त्यही दर लाग्छ ।')) + '</p><div class="table-wrap"><table class="p4t"><thead><tr><th>' + esc(t('Ward', 'वार्ड')) + '</th><th>' + esc(t('Bed', 'बेड')) + '</th><th>' + esc(t('Rate / day', 'दर')) + '</th><th>' + esc(t('Price list row', 'मूल्य सूची')) + '</th><th>' + esc(t('In use', 'प्रयोगमा')) + '</th><th></th></tr></thead><tbody>' +
        j.beds.map(function (b) { return '<tr data-bid="' + esc(b.id) + '"><td><input name="ward" value="' + esc(b.ward) + '" list="p5wards" aria-label="Ward"></td><td><input name="name" value="' + esc(b.name) + '" maxlength="20" aria-label="Bed" style="max-width:90px"></td><td><input name="ratePerDay" value="' + esc(b.ratePerDay == null ? '' : b.ratePerDay) + '" inputmode="decimal" aria-label="Rate" style="max-width:100px"></td><td><select name="priceId" aria-label="Price list row">' + opt('', '—', b.priceId) + bedPrices.map(function (p) { return opt(p.id, p.name + (p.price != null ? ' (' + rs(p.price) + ')' : ''), b.priceId); }).join('') + '</select></td><td><input type="checkbox" name="active"' + (b.active !== false ? ' checked' : '') + ' aria-label="In use"></td><td><button type="button" class="btn xs" data-p5="bed-save">' + esc(t('Save', 'सेभ')) + '</button></td></tr>'; }).join('') + '</tbody></table></div></div>');
    }).catch(fail);
  }

  // ---------------------------------------------------------- admit
  var pT = null;
  function patientSearch(qs, box, act) {
    clearTimeout(pT);
    pT = setTimeout(function () {
      if (String(qs).trim().length < 2) { var b0 = $(box); if (b0) b0.innerHTML = ''; return; }
      api('GET', 'api/r/patients?q=' + encodeURIComponent(qs)).then(function (list) {
        var el = $(box); if (!el) return; E.ptList = list;
        el.innerHTML = list.length ? list.map(function (p) { return '<button type="button" class="btn xs ghost" data-p5="' + act + '" data-id="' + esc(p.id) + '">' + esc(p.hn) + ' · ' + esc(p.name) + ' · ' + esc(p.age + ' ' + (p.ageUnit || 'Y')) + ' / ' + esc(p.sex) + '</button>'; }).join('') : '<span class="small muted">' + esc(t('No match. Register the patient at the counter first.', 'भेटिएन । पहिले काउन्टरमा दर्ता गर्नुहोस् ।')) + '</span>';
      }).catch(function () {});
    }, 250);
  }
  function admitForm(hp, er, bedId) {
    var steps = [api('GET', 'api/i/board')];
    if (hp) steps.push(api('GET', 'api/r/patients/' + encodeURIComponent(hp)));
    Promise.all(steps).then(function (r) {
      var b = r[0], pt = r[1] ? r[1].patient : null, docs = N.doctors();
      var free = []; b.wards.forEach(function (w) { w.beds.forEach(function (x) { if (!x.occupant && x.active) free.push(x); }); });
      D(head(esc(t('Admit a patient', 'बिरामी भर्ना')), '<a class="btn sm ghost" href="#/dashboard/ward">← ' + esc(t('Bed board', 'बेड बोर्ड')) + '</a>') +
        '<form class="card form-grid" data-p5form="admit"' + (er ? ' data-er="' + esc(er) + '"' : '') + '><h3 style="margin:0">1. ' + esc(t('Patient', 'बिरामी')) + '</h3>' +
        (pt ? '<p class="alert info" style="margin:0" data-hp="' + esc(pt.id) + '"><b>' + esc(pt.hn) + '</b> ' + esc(pt.name) + ' · ' + esc(pt.age + ' ' + (pt.ageUnit || 'Y')) + ' / ' + esc(pt.sex) + (pt.provisional ? ' <span class="status pending">' + esc(t('provisional', 'अस्थायी')) + '</span>' : '') + (er ? ' · ' + esc(t('from Emergency', 'आकस्मिकबाट')) : '') + ' <a class="btn xs ghost" href="#/dashboard/ward?admit=">' + esc(t('Change', 'बदल्नुहोस्')) + '</a></p>' :
          '<label class="f">' + esc(t('Search the hospital register (name, phone, NH-…)', 'अस्पताल दर्तामा खोज्नुहोस्')) + '<input type="search" data-p5c="admq" autocomplete="off"></label><div id="p5admres" class="picker"></div>') +
        '<h3 style="margin:6px 0 0">2. ' + esc(t('Bed and consultant', 'बेड र डाक्टर')) + '</h3>' +
        '<div class="two"><label class="f">' + esc(t('Bed', 'बेड')) + '<select name="bedId" required>' + opt('', '— ' + t('free beds', 'खाली बेड') + ' (' + free.length + ') —') + free.map(function (x) { return opt(x.id, x.ward + ' · ' + x.name + (x.rate != null ? ' · ' + rs(x.rate) : ''), bedId); }).join('') + '</select></label>' +
        '<label class="f">' + esc(t('Consultant', 'परामर्शदाता')) + '<select name="doctorId">' + opt('', '—') + docs.map(function (d) { return opt(d.id, N.L(d.name)); }).join('') + '</select></label></div>' +
        '<div class="two"><label class="f">' + esc(t('Came from', 'कहाँबाट')) + '<select name="source">' + ['OPD', 'Emergency', 'Referral', 'Direct'].map(function (s) { return opt(s, s, er ? 'Emergency' : 'OPD'); }).join('') + '</select></label><label class="f">' + esc(t('Allergies (printed on the wristband)', 'एलर्जी')) + '<input name="allergies" maxlength="300" placeholder="' + esc(t('e.g. Penicillin; or “None known”', 'जस्तै: पेनिसिलिन')) + '"></label></div>' +
        '<label class="f">' + esc(t('Provisional diagnosis', 'प्रारम्भिक निदान')) + '<input name="provisionalDx" maxlength="500"></label><label class="f">' + esc(t('Reason for admission', 'भर्नाको कारण')) + '<textarea name="reason" rows="2" maxlength="1000"></textarea></label>' +
        '<h3 style="margin:6px 0 0">3. ' + esc(t('Guardian / attendant', 'अभिभावक / कुरुवा')) + '</h3><div class="p4row"><input name="g_name" maxlength="80" placeholder="' + esc(t('Name', 'नाम')) + '"><input name="g_relation" maxlength="40" placeholder="' + esc(t('Relation', 'नाता')) + '"><input name="g_phone" maxlength="20" placeholder="' + esc(t('Phone', 'फोन')) + '"></div>' +
        '<button class="btn" type="submit">' + icon('bed') + esc(t('Admit', 'भर्ना गर्नुहोस्')) + '</button><div class="msg" role="status"></div></form>');
    }).catch(fail);
  }

  // -------------------------------------------------------- admission
  function admission(id, sub) {
    var a = P.me, w = wardStaff(a);
    var steps = [api('GET', 'api/i/admissions/' + encodeURIComponent(id))];
    if (sub === 'bill' || sub === 'overview') steps.push(api('GET', 'api/i/admissions/' + encodeURIComponent(id) + '/bill'));
    if (sub === 'discharge' && w) steps.push(api('GET', 'api/i/admissions/' + encodeURIComponent(id) + '/summary'));
    if (sub === 'bill' && !W.prices) steps.push(api('GET', 'api/b/prices').then(function (j) { W.prices = j.list; }).catch(function () { W.prices = []; }));
    if (sub === 'overview' && W.board === undefined) steps.push(api('GET', 'api/i/board').then(function (b) { W.boardData = b; }));
    else if (sub === 'overview') steps.push(api('GET', 'api/i/board').then(function (b) { W.boardData = b; }));
    Promise.all(steps).then(function (r) {
      W.data = r[0]; W.id = id; W.sub = sub;
      W.bill = sub === 'bill' || sub === 'overview' ? r[1] : null;
      W.sum = sub === 'discharge' && w ? r[1] : null;
      drawAdmission();
    }).catch(fail);
  }
  function admHeader(ad, can) {
    var tabs = [['overview', t('Overview', 'सारांश')]];
    if (can.ward) tabs.push(['notes', t('Notes', 'नोट')], ['vitals', t('Vitals', 'भाइटल')], ['orders', t('Orders', 'अर्डर')], ['mar', t('MAR', 'औषधि दिएको')]);
    tabs.push(['bill', t('Charges & bill', 'शुल्क र बिल')]);
    if (can.ward) tabs.push(['discharge', t('Discharge', 'डिस्चार्ज')]);
    return '<p><a class="btn xs ghost" href="#/dashboard/ward">← ' + esc(t('Bed board', 'बेड बोर्ड')) + '</a> <a class="btn xs ghost" href="#/dashboard/record?hp=' + esc(ad.hpatientId) + '">' + esc(t('Patient record', 'बिरामीको रेकर्ड')) + '</a></p>' +
      '<div class="p5adm"><div><h2 style="margin:0;font-size:1.3rem">' + esc(ad.name) + ' <span class="small muted">' + esc(ad.age) + ' / ' + esc(ad.sex) + '</span></h2><div class="small muted">' + esc(ad.hn) + ' · <b>' + esc(ad.ipNo) + '</b> · ' + esc(ad.ward) + ' ' + esc(ad.bedName) + ' · ' + esc(t('Day', 'दिन')) + ' ' + ad.days + (ad.doctorName ? ' · ' + esc(ad.doctorName) : '') + ' · ' + esc(t('admitted', 'भर्ना')) + ' ' + esc(when(ad.admittedAt)) + (ad.dischargedAt ? ' · ' + esc(t('discharged', 'डिस्चार्ज')) + ' ' + esc(when(ad.dischargedAt)) : '') + '</div>' +
      (ad.allergies ? '<div class="p5al" style="margin-top:4px">' + esc(t('Allergy', 'एलर्जी')) + ': ' + esc(ad.allergies) + '</div>' : '') + '</div><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' + chip(ad.status) + ' ' + band(ad.news) +
      '<button type="button" class="btn xs ghost" data-p5="print-face">' + icon('file') + esc(t('Face sheet', 'फेस सिट')) + '</button><button type="button" class="btn xs ghost" data-p5="print-band">' + esc(t('Wristband', 'रिस्टब्यान्ड')) + '</button>' + (can.ward ? '<button type="button" class="btn xs ghost" data-p5="print-vitals">' + esc(t('Vitals chart', 'भाइटल चार्ट')) + '</button>' : '') + '</div></div>' +
      nav(W.sub, tabs, '#/dashboard/ward?adm=' + ad.id + '&tab=');
  }
  function drawAdmission() {
    var j = W.data, ad = j.admission, can = j.can, s = W.sub;
    var body = s === 'notes' ? notesView(j) : s === 'vitals' ? vitalsView(j) : s === 'orders' ? ordersView(j) : s === 'mar' ? marView(j) : s === 'bill' ? billView(j) : s === 'discharge' ? dischargeView(j) : overviewView(j);
    D(admHeader(ad, can) + body);
  }
  function overviewView(j) {
    var ad = j.admission, can = j.can, g = ad.guardian || {}, b = W.bill, free = [];
    (W.boardData ? W.boardData.wards : []).forEach(function (w) { w.beds.forEach(function (x) { if (!x.occupant && x.active) free.push(x); }); });
    var docs = N.doctors();
    var rows = [[t('Hospital no.', 'अस्पताल नं.'), ad.hn], [t('IP no.', 'आईपी नं.'), ad.ipNo], [t('Came from', 'कहाँबाट'), ad.source], [t('Admitted', 'भर्ना'), when(ad.admittedAt) + ' · ' + ad.admittedBy], [t('Consultant', 'परामर्शदाता'), ad.doctorName || '—'], [t('Guardian', 'अभिभावक'), [g.name, g.relation, g.phone].filter(Boolean).join(' · ') || '—']];
    if (can.ward) rows.push([t('Provisional diagnosis', 'प्रारम्भिक निदान'), ad.provisionalDx || '—'], [t('Reason for admission', 'भर्नाको कारण'), ad.reason || '—']);
    if (ad.summaryStatus) rows.push([t('Discharge summary', 'डिस्चार्ज सारांश'), ad.summaryStatus]);
    return '<div class="p4cols"><div><div class="card"><div class="table-wrap"><table><tbody>' + rows.map(function (x) { return '<tr><th style="width:38%">' + esc(x[0]) + '</th><td>' + esc(x[1]) + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
      '<div class="card"><h3>' + esc(t('Bed history', 'बेडको इतिहास')) + '</h3><ol class="small" style="margin:0 0 0 18px;padding:0">' + ad.bedHistory.map(function (h) { return '<li>' + esc(h.ward) + ' <b>' + esc(h.bedName) + '</b> · ' + esc(when(h.from)) + ' → ' + esc(h.to ? when(h.to) : t('now', 'अहिले')) + '</li>'; }).join('') + '</ol>' +
      (ad.status === 'admitted' ? '<form class="p4row" data-p5form="transfer" style="margin-top:10px"><select name="bedId" required aria-label="New bed">' + opt('', '— ' + t('move to a free bed', 'खाली बेडमा सार्नुहोस्') + ' —') + free.map(function (x) { return opt(x.id, x.ward + ' · ' + x.name); }).join('') + '</select><input name="reason" maxlength="200" placeholder="' + esc(t('Reason (optional)', 'कारण')) + '"><button class="btn sm" type="submit">' + esc(t('Transfer', 'सार्नुहोस्')) + '</button></form><div class="msg" id="p5trmsg" role="status"></div>' : '') + '</div></div>' +
      '<div>' + (ad.status === 'admitted' ? '<form class="card form-grid" data-p5form="adm-edit"><b>' + esc(t('Edit admission details', 'विवरण बदल्नुहोस्')) + '</b><label class="f">' + esc(t('Consultant', 'परामर्शदाता')) + '<select name="doctorId">' + opt('', '—') + docs.map(function (d) { return opt(d.id, N.L(d.name), ad.doctorId); }).join('') + '</select></label><label class="f">' + esc(t('Allergies', 'एलर्जी')) + '<input name="allergies" maxlength="300" value="' + esc(ad.allergies) + '"></label>' +
        '<div class="p4row"><input name="g_name" maxlength="80" value="' + esc(g.name || '') + '" placeholder="' + esc(t('Guardian', 'अभिभावक')) + '"><input name="g_relation" maxlength="40" value="' + esc(g.relation || '') + '" placeholder="' + esc(t('Relation', 'नाता')) + '"><input name="g_phone" maxlength="20" value="' + esc(g.phone || '') + '" placeholder="' + esc(t('Phone', 'फोन')) + '"></div>' +
        (can.ward ? '<label class="f">' + esc(t('Provisional diagnosis', 'प्रारम्भिक निदान')) + '<input name="provisionalDx" maxlength="500" value="' + esc(ad.provisionalDx || '') + '"></label>' : '') + '<button class="btn sm" type="submit">' + esc(t('Save', 'सेभ')) + '</button><div class="msg" role="status"></div></form>' : '') +
      (b ? '<div class="card"><h3>' + esc(t('Money so far', 'हालसम्मको रकम')) + '</h3><p style="margin:0"><b>' + esc(rs(b.total)) + '</b> · ' + b.bedDays + ' ' + esc(t('bed days', 'बेड दिन')) + ' · ' + esc(t('deposit left', 'बाँकी धरौटी')) + ' ' + esc(rs(b.advanceBalance)) + '</p><p class="small"><a href="#/dashboard/ward?adm=' + esc(ad.id) + '&tab=bill">' + esc(t('Charges & bill', 'शुल्क र बिल')) + ' →</a></p></div>' : '') + '</div></div>';
  }

  // notes
  function notesView(j) {
    var a = P.me, c = W.correct && W.correct.kind === 'notes' ? W.correct.e : null, list = j.notes.slice().reverse().filter(function (n) { return !W.nf || n.type === W.nf; });
    var type = c ? c.type : (doctor(a) && !active(a, 'nursing') ? 'doctor' : 'nursing'), open = j.admission.status === 'admitted';
    var form = !open ? '' : '<form class="card form-grid" data-p5form="note"' + (c ? ' data-corrects="' + esc(c.id) + '"' : '') + '><b>' + esc(c ? t('Correct this note (the old one stays, struck through)', 'नोट सच्याउनुहोस्') : t('Add a note', 'नोट थप्नुहोस्')) + '</b>' +
      (a.seesAll && !c ? '<label class="f">' + esc(t('Type', 'प्रकार')) + '<select name="type" data-p5c="ntype">' + opt('doctor', t('Doctor’s progress note', 'डाक्टरको नोट'), type) + opt('nursing', t('Nursing note', 'नर्सिङ नोट'), type) + '</select></label>' : '<input type="hidden" name="type" value="' + type + '">') +
      '<div data-ntype="doctor"' + (type === 'doctor' ? '' : ' hidden') + '><div class="p5soap">' + [['s', 'S – Subjective'], ['o', 'O – Objective'], ['a', 'A – Assessment'], ['p', 'P – Plan']].map(function (x) { return '<label class="f">' + esc(x[1]) + '<textarea name="' + x[0] + '" rows="2" maxlength="4000">' + esc(c ? c[x[0]] || '' : '') + '</textarea></label>'; }).join('') + '</div></div>' +
      '<label class="f">' + esc(type === 'doctor' ? t('Other / free text', 'अन्य') : t('Nursing note', 'नर्सिङ नोट')) + '<textarea name="text" rows="3" maxlength="6000">' + esc(c ? c.text || '' : '') + '</textarea></label>' +
      '<div class="two"><label class="f">' + esc(t('Time', 'समय')) + '<input type="datetime-local" name="at" value="' + esc(nowLocal()) + '"></label>' + (c ? '<label class="f"><b>' + esc(t('Reason for the correction', 'सच्याउनुको कारण')) + '</b><input name="reason" maxlength="300" required></label>' : '') + '</div>' +
      '<div class="acts"><button class="btn sm" type="submit">' + esc(c ? t('Save correction', 'सच्याएको सेभ') : t('Save note', 'नोट सेभ')) + '</button>' + (c ? '<button class="btn sm ghost" type="button" data-p5="uncorrect">' + esc(t('Cancel', 'रद्द')) + '</button>' : '') + '</div><div class="msg" role="status"></div></form>';
    return form + '<div class="p4nav">' + [['', t('All', 'सबै')], ['doctor', t('Doctor', 'डाक्टर')], ['nursing', t('Nursing', 'नर्सिङ')]].map(function (x) { return '<button type="button" class="btn xs' + (W.nf === x[0] ? '' : ' ghost') + '" data-p5="nf" data-v="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>' +
      (list.length ? '<div class="list">' + list.map(function (n) {
        var soap = n.type === 'doctor' ? [['S', n.s], ['O', n.o], ['A', n.a], ['P', n.p]].filter(function (x) { return x[1]; }).map(function (x) { return '<div><b>' + x[0] + ':</b> ' + esc(x[1]) + '</div>'; }).join('') : '';
        return '<div class="item p5entry' + (n.struck ? ' struck' : '') + '"><div class="top"><h3 style="font-size:.95rem">' + esc(n.type === 'doctor' ? t('Doctor', 'डाक्टर') : t('Nursing', 'नर्सिङ')) + ' · ' + esc(n.by) + '</h3><span class="small muted">' + esc(when(n.at)) + '</span></div><div class="p5txt">' + soap + (n.text ? '<div>' + esc(n.text) + '</div>' : '') + '</div>' + struckNote(n) +
          (!n.struck && open && canFix(n) ? '<div class="acts"><button type="button" class="btn xs ghost" data-p5="correct" data-kind="notes" data-id="' + esc(n.id) + '">' + esc(t('Correct', 'सच्याउनुहोस्')) + '</button><button type="button" class="btn xs ghost" data-p5="strike" data-kind="notes" data-id="' + esc(n.id) + '">' + esc(t('Entered in error', 'गल्तीले लेखिएको')) + '</button></div>' : '') + '</div>';
      }).join('') + '</div>' : '<p class="empty">' + esc(t('No notes yet.', 'नोट छैन ।')) + '</p>');
  }

  // vitals
  function vitalsForm(kind, c) {
    var v = c || {};
    var f = function (name, label, ph, w) { return '<label class="f">' + esc(label) + '<input name="' + name + '" value="' + esc(v[name] || '') + '" placeholder="' + esc(ph || '') + '" inputmode="decimal" maxlength="12"' + (w ? ' style="max-width:' + w + '"' : '') + '></label>'; };
    return '<form class="card form-grid" data-p5form="' + kind + '"' + (c ? ' data-corrects="' + esc(c.id) + '"' : '') + '><b>' + esc(c ? t('Correct this reading (the old row stays, struck through)', 'भाइटल सच्याउनुहोस्') : t('Record vitals', 'भाइटल लेख्नुहोस्')) + '</b><div class="p5vgrid">' +
      '<label class="f">' + esc(t('Temp', 'तापक्रम')) + '<span class="p4row" style="flex-wrap:nowrap"><input name="temp" value="' + esc(v.temp || '') + '" inputmode="decimal" maxlength="6" placeholder="98.6"><select name="tempUnit" aria-label="Unit">' + opt('F', '°F', v.tempUnit || 'F') + opt('C', '°C', v.tempUnit) + '</select></span></label>' +
      f('pulse', t('Pulse /min', 'नाडी'), '80') + '<label class="f">' + esc(t('BP mmHg', 'रक्तचाप')) + '<input name="bp" value="' + esc(v.bp || '') + '" placeholder="120/80" maxlength="9"></label>' + f('rr', t('Resp. rate /min', 'श्वास दर'), '16') + f('spo2', 'SpO₂ %', '97') +
      '<label class="f">' + esc(t('Oxygen', 'अक्सिजन')) + '<select name="o2">' + opt('no', t('Room air', 'सामान्य हावा'), v.o2 ? 'yes' : 'no') + opt('yes', t('On oxygen', 'अक्सिजनमा'), v.o2 ? 'yes' : 'no') + '</select></label>' +
      '<label class="f">' + esc(t('SpO₂ scale', 'SpO₂ स्केल')) + '<select name="scale">' + opt('1', t('Scale 1 (usual)', 'स्केल १'), v.scale || 1) + opt('2', t('Scale 2 (target 88–92 %, doctor’s order)', 'स्केल २'), v.scale) + '</select></label>' +
      '<label class="f">' + esc(t('Consciousness', 'चेतना')) + '<select name="acvpu">' + opt('', '—', v.acvpu) + [['A', 'Alert'], ['C', 'New confusion'], ['V', 'Voice'], ['P', 'Pain'], ['U', 'Unresponsive']].map(function (x) { return opt(x[0], x[0] + ' – ' + x[1], v.acvpu); }).join('') + '</select></label>' +
      f('gcs', 'GCS (3–15)', '15') + f('pain', t('Pain 0–10', 'दुखाइ ०–१०'), '0') + f('sugar', t('Blood sugar mg/dL', 'सुगर'), '') + f('intake', t('Intake ml', 'इनटेक'), '') + f('output', t('Output ml', 'आउटपुट'), '') +
      '<label class="f">' + esc(t('Time', 'समय')) + '<input type="datetime-local" name="at" value="' + esc(nowLocal()) + '"></label></div>' +
      (c ? '<label class="f"><b>' + esc(t('Reason for the correction', 'सच्याउनुको कारण')) + '</b><input name="reason" maxlength="300" required></label>' : '') +
      '<div class="acts"><button class="btn sm" type="submit">' + esc(c ? t('Save correction', 'सच्याएको सेभ') : t('Save vitals', 'भाइटल सेभ')) + '</button>' + (c ? '<button class="btn sm ghost" type="button" data-p5="uncorrect">' + esc(t('Cancel', 'रद्द')) + '</button>' : '') + '</div><div class="msg" role="status"></div></form>';
  }
  var VCOLS = [['temp', 'T'], ['pulse', 'P'], ['bp', 'BP'], ['rr', 'RR'], ['spo2', 'SpO₂'], ['gcs', 'GCS'], ['pain', 'Pain'], ['sugar', 'Sugar'], ['intake', 'In'], ['output', 'Out']];
  function vcell(v, k) {
    var x = v[k]; if (!x) return '—';
    if (k === 'temp') x += '°' + (v.tempUnit || '');
    if (k === 'spo2' && v.o2) x += ' O₂' + (v.scale === 2 ? ' S2' : '');
    if (k === 'gcs' && v.acvpu) x = v.acvpu + ' / ' + x;
    return x;
  }
  function vitalsTable(list, print, actions) {
    return '<div class="table-wrap"><table class="p5vt"><thead><tr><th>' + esc(t('Time', 'समय')) + '</th>' + VCOLS.map(function (c) { return '<th>' + esc(c[1]) + '</th>'; }).join('') + '<th>NEWS</th><th>' + esc(t('By', 'लेख्ने')) + '</th>' + (actions ? '<th></th>' : '') + '</tr></thead><tbody>' +
      list.slice().reverse().map(function (v) {
        var fl = v.flags || {};
        return '<tr class="' + (v.struck ? (print ? 'x' : 'struck') : '') + '"><td>' + esc(print ? bsDay(v.at) + ' ' + clock(v.at) : when(v.at)) + '</td>' + VCOLS.map(function (c) { var f = fl[c[0]] || (c[0] === 'gcs' && v.acvpu && v.acvpu !== 'A'); return '<td class="' + (f ? (print ? 'f' : 'p5flag') : '') + '">' + esc(vcell(v, c[0])) + '</td>'; }).join('') +
          '<td>' + (v.news ? (print ? esc(v.news.score + (v.news.complete ? '' : '*')) : band(v.news)) : '') + '</td><td class="small">' + esc(v.by) + '</td>' + (actions ? '<td>' + (!v.struck && canFix(v) ? '<button type="button" class="btn xs ghost" data-p5="correct" data-kind="vitals" data-id="' + esc(v.id) + '">' + esc(t('Correct', 'सच्याउनुहोस्')) + '</button><button type="button" class="btn xs ghost" data-p5="strike" data-kind="vitals" data-id="' + esc(v.id) + '">✕</button>' : v.struck ? '<span class="small" title="' + esc(v.struck.reason) + '">' + esc(t('struck', 'काटियो')) + ': ' + esc(v.struck.reason) + '</span>' : '') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  // small inline-SVG trend chart (no library); normal range shaded, out-of-range points red
  var CHARTS = [
    { k: 'temp', l: 'Temp °C', get: function (v) { return CL.tempC(v.temp, v.tempUnit); }, lo: 36, hi: 38, min: 34, max: 41 },
    { k: 'pulse', l: 'Pulse /min', get: function (v) { return num(v.pulse); }, lo: 50, hi: 100, min: 40, max: 150 },
    { k: 'bp', l: 'BP systolic / diastolic', get: function (v) { return CL.bp(v.bp).sbp; }, get2: function (v) { return CL.bp(v.bp).dbp; }, lo: 90, hi: 160, min: 40, max: 200 },
    { k: 'rr', l: 'Resp. rate /min', get: function (v) { return num(v.rr); }, lo: 12, hi: 20, min: 6, max: 40 },
    { k: 'spo2', l: 'SpO₂ %', get: function (v) { return num(v.spo2); }, lo: 94, hi: 100, min: 80, max: 100 },
    { k: 'news', l: 'NEWS (for guidance)', get: function (v) { return v.news ? v.news.score : null; }, lo: 0, hi: 4, min: 0, max: 15 },
  ];
  function num(x) { var n = parseFloat(x); return isFinite(n) ? n : null; }
  function chartSvg(list, c) {
    var pts = list.filter(function (v) { return !v.struck && c.get(v) !== null; });
    var W0 = 320, H0 = 130, L = 30, R0 = 8, T0 = 16, B0 = 18;
    if (!pts.length) return '<svg viewBox="0 0 ' + W0 + ' ' + H0 + '" role="img" aria-label="' + esc(c.l) + '"><text x="8" y="12" font-size="10" font-weight="700">' + esc(c.l) + '</text><text x="' + (W0 / 2) + '" y="70" font-size="10" text-anchor="middle" fill="#888">no readings</text></svg>';
    var vals = []; pts.forEach(function (v) { vals.push(c.get(v)); if (c.get2 && c.get2(v) !== null) vals.push(c.get2(v)); });
    var mn = Math.min(c.min, Math.min.apply(null, vals)), mx = Math.max(c.max, Math.max.apply(null, vals));
    var t0 = Date.parse(pts[0].at), t1 = Date.parse(pts[pts.length - 1].at); if (t1 === t0) t1 = t0 + 3600e3;
    var X0 = function (ti) { return L + (W0 - L - R0) * (Date.parse(ti) - t0) / (t1 - t0); }, Y0 = function (y) { return T0 + (H0 - T0 - B0) * (1 - (y - mn) / (mx - mn)); };
    var line = function (g) { return pts.filter(function (v) { return g(v) !== null; }).map(function (v) { return X0(v.at).toFixed(1) + ',' + Y0(g(v)).toFixed(1); }).join(' '); };
    var out = function (y) { return y < c.lo || y > c.hi; };
    var dots = function (g) { return pts.filter(function (v) { return g(v) !== null; }).map(function (v) { var y = g(v); return '<circle cx="' + X0(v.at).toFixed(1) + '" cy="' + Y0(y).toFixed(1) + '" r="3" fill="' + (out(y) && c.k !== 'news' ? '#b42318' : c.k === 'news' && y >= 5 ? '#b42318' : '#1f5fae') + '"><title>' + esc(clock(v.at) + ' ' + y) + '</title></circle>'; }).join(''); };
    var last = pts[pts.length - 1];
    return '<svg viewBox="0 0 ' + W0 + ' ' + H0 + '" role="img" aria-label="' + esc(c.l) + '"><text x="8" y="11" font-size="10" font-weight="700">' + esc(c.l) + '</text><text x="' + (W0 - 6) + '" y="11" font-size="10" text-anchor="end">' + esc(String(c.get(last)) + (c.get2 && c.get2(last) !== null ? '/' + c.get2(last) : '')) + '</text>' +
      '<rect x="' + L + '" y="' + Y0(Math.min(c.hi, mx)).toFixed(1) + '" width="' + (W0 - L - R0) + '" height="' + (Y0(Math.max(c.lo, mn)) - Y0(Math.min(c.hi, mx))).toFixed(1) + '" fill="#e3f4ea"/>' +
      '<line x1="' + L + '" y1="' + (H0 - B0) + '" x2="' + (W0 - R0) + '" y2="' + (H0 - B0) + '" stroke="#999" stroke-width=".6"/><text x="' + (L - 3) + '" y="' + (Y0(mx) + 3).toFixed(1) + '" font-size="8" text-anchor="end">' + mx + '</text><text x="' + (L - 3) + '" y="' + (Y0(mn) + 3).toFixed(1) + '" font-size="8" text-anchor="end">' + mn + '</text>' +
      '<text x="' + L + '" y="' + (H0 - 5) + '" font-size="8">' + esc(bsDay(pts[0].at) + ' ' + clock(pts[0].at)) + '</text><text x="' + (W0 - R0) + '" y="' + (H0 - 5) + '" font-size="8" text-anchor="end">' + esc(bsDay(last.at) + ' ' + clock(last.at)) + '</text>' +
      '<polyline points="' + line(c.get) + '" fill="none" stroke="#1f5fae" stroke-width="1.5"/>' + (c.get2 ? '<polyline points="' + line(c.get2) + '" fill="none" stroke="#1f5fae" stroke-width="1" stroke-dasharray="3 2"/>' + dots(c.get2) : '') + dots(c.get) + '</svg>';
  }
  function newsBox(v) {
    if (!v || !v.news) return '';
    var n = v.news;
    return '<div class="card p5news b-' + esc(n.band) + '"><div><b style="font-size:1.6rem">' + n.score + '</b> <span>' + esc(n.band === 'high' ? t('High', 'उच्च') : n.band === 'medium' ? t('Medium', 'मध्यम') : n.band === 'low-medium' ? t('Low–medium (a single 3)', 'न्यून–मध्यम') : t('Low', 'न्यून')) + '</span></div><div class="small">' + esc(t('Early warning score (NEWS2) – for guidance. Latest reading', 'प्रारम्भिक चेतावनी अंक (NEWS2) – मार्गदर्शनका लागि । पछिल्लो')) + ' ' + esc(when(v.at)) + (n.complete ? '' : ' · ' + esc(t('incomplete: missing', 'अपूर्ण')) + ' ' + esc((n.missing || []).join(', '))) + '</div><div class="small">' + esc({ high: t('Emergency response: inform the doctor at once; consider HDU.', 'तुरुन्त डाक्टरलाई खबर गर्नुहोस् ।'), medium: t('Urgent response: doctor review now; observations at least hourly.', 'डाक्टरले तुरुन्त हेर्नुपर्छ ।'), 'low-medium': t('Urgent ward review by a doctor.', 'डाक्टरले छिट्टै हेर्नुपर्छ ।'), low: t('Routine monitoring (or ward assessment if the score is 1–4).', 'नियमित निगरानी ।') }[n.band]) + '</div></div>';
  }
  function vitalsView(j) {
    var c = W.correct && W.correct.kind === 'vitals' ? W.correct.e : null, live = j.vitals.filter(function (v) { return !v.struck; });
    return (j.admission.status === 'admitted' ? vitalsForm('vitals', c) : '') + newsBox(live[live.length - 1]) +
      '<div class="p5charts">' + CHARTS.map(function (ch) { return '<div class="p5chart">' + chartSvg(j.vitals, ch) + '</div>'; }).join('') + '</div>' +
      '<div class="card"><h3>' + esc(t('Vitals chart', 'भाइटल चार्ट')) + '</h3><p class="small muted">' + esc(t('Red = outside the usual adult range (for guidance). NEWS* = not all readings taken.', 'रातो = सामान्य दायराभन्दा बाहिर ।')) + '</p>' + vitalsTable(j.vitals, false, j.admission.status === 'admitted') + '</div>';
  }

  // orders
  var FREQS = ['OD', 'BD', 'TDS', 'QID', 'HS', 'q6h', 'q8h', 'q12h', 'STAT', 'SOS'];
  var OTYPES = { medicine: t('Medicine', 'औषधि'), iv: t('IV fluid', 'आईभी फ्लुइड'), investigation: t('Investigation', 'जाँच'), diet: t('Diet', 'खाना'), nursing: t('Nursing instruction', 'नर्सिङ निर्देशन') };
  function orderText(o) { return o.type === 'medicine' || o.type === 'iv' ? [o.drug, o.dose, o.route, o.freq && (CL.FREQ_LABEL[o.freq] ? o.freq + ' (' + CL.FREQ_LABEL[o.freq] + ')' : o.freq), o.rate].filter(Boolean).join(' · ') + (o.text ? ' — ' + o.text : '') : o.text; }
  function ordersView(j) {
    var a = P.me, list = j.orders.filter(function (o) { return o.type !== 'stop'; }), ch = W.change, open = j.admission.status === 'admitted';
    var act = list.filter(function (o) { return o.active; }), old = list.filter(function (o) { return !o.active; }).reverse();
    var ty = ch ? ch.type : 'medicine';
    var form = !(doctor(a) && open) ? '<p class="small muted">' + esc(t('Orders are written by doctors.', 'अर्डर डाक्टरले लेख्छन् ।')) + '</p>' :
      '<form class="card form-grid" data-p5form="order"' + (ch ? ' data-change="' + esc(ch.id) + '"' : '') + '><b>' + esc(ch ? t('Change this order (the old one is stopped)', 'अर्डर बदल्नुहोस्') : t('New order', 'नयाँ अर्डर')) + '</b>' +
      '<label class="f">' + esc(t('Kind', 'प्रकार')) + '<select name="type" data-p5c="otype">' + Object.keys(OTYPES).map(function (k) { return opt(k, OTYPES[k], ty); }).join('') + '</select></label>' +
      '<div data-omed' + (ty === 'medicine' || ty === 'iv' ? '' : ' hidden') + '><div class="p4row"><input name="drug" maxlength="120" placeholder="' + esc(t('Medicine / fluid', 'औषधि / फ्लुइड')) + '" value="' + esc(ch ? ch.drug || '' : '') + '"><input name="dose" maxlength="60" placeholder="' + esc(t('Dose', 'मात्रा')) + '" value="' + esc(ch ? ch.dose || '' : '') + '" style="max-width:120px"><select name="route" aria-label="Route">' + ['PO', 'IV', 'IM', 'SC', 'SL', 'PR', 'Topical', 'Inhaled', 'Nebulised', 'Other'].map(function (r) { return opt(r, r, ch ? ch.route : 'PO'); }).join('') + '</select>' +
      '<input name="freq" list="p5freq" maxlength="40" placeholder="' + esc(t('Frequency (OD, BD…)', 'पटक')) + '" value="' + esc(ch ? ch.freq || '' : '') + '" style="max-width:150px"><datalist id="p5freq">' + FREQS.map(function (f) { return '<option value="' + f + '">' + esc(CL.FREQ_LABEL[f]) + '</option>'; }).join('') + '</datalist><input name="rate" maxlength="60" placeholder="' + esc(t('IV rate, e.g. 100 ml/h', 'दर')) + '" value="' + esc(ch ? ch.rate || '' : '') + '" style="max-width:160px"></div></div>' +
      '<label class="f">' + esc(t('Order / instructions', 'निर्देशन')) + '<textarea name="text" rows="2" maxlength="2000">' + esc(ch ? ch.text || '' : '') + '</textarea></label>' +
      '<div class="two"><label class="f">' + esc(t('Start', 'सुरु')) + '<input type="datetime-local" name="start" value="' + esc(nowLocal()) + '"></label><label class="f">' + esc(t('Stop (optional)', 'रोक्ने (ऐच्छिक)')) + '<input type="datetime-local" name="stop"></label></div>' +
      '<p class="small muted" style="margin:0">' + esc(t('Dose times: OD 08 · BD 08, 20 · TDS 08, 14, 20 · QID 06, 12, 18, 22 · HS 21 · q6h 00, 06, 12, 18 · q8h 06, 14, 22 · q12h 08, 20 · STAT once · SOS when needed. Anything else is recorded by hand.', 'औषधि दिने समय ।')) + '</p>' +
      '<div class="acts"><button class="btn sm" type="submit">' + esc(t('Save order', 'अर्डर सेभ')) + '</button>' + (ch ? '<button class="btn sm ghost" type="button" data-p5="unchange">' + esc(t('Cancel', 'रद्द')) + '</button>' : '') + '</div><div class="msg" role="status"></div></form>';
    var row = function (o, live) {
      return '<tr class="' + (o.struck ? 'struck' : '') + '"><td><b>' + esc(OTYPES[o.type] || o.type) + '</b></td><td>' + esc(orderText(o)) + '</td><td class="small">' + esc(when(o.start || o.at)) + (o.stoppedAt ? '<br>→ ' + esc(when(o.stoppedAt)) : '') + '</td><td class="small">' + esc(o.by) + '</td><td>' +
        (live && open && doctor(a) ? '<button type="button" class="btn xs ghost" data-p5="ostop" data-id="' + esc(o.id) + '">' + esc(t('Stop', 'रोक्नुहोस्')) + '</button><button type="button" class="btn xs ghost" data-p5="ochange" data-id="' + esc(o.id) + '">' + esc(t('Change', 'बदल्नुहोस्')) + '</button>' : o.struck ? '<span class="small">' + esc(o.struck.reason) + '</span>' : '') + '</td></tr>';
    };
    return form + '<div class="card"><h3>' + esc(t('Active orders', 'चालु अर्डर')) + ' (' + act.length + ')</h3>' + (act.length ? '<div class="table-wrap"><table><tbody>' + act.map(function (o) { return row(o, true); }).join('') + '</tbody></table></div>' : '<p class="empty">—</p>') + '</div>' +
      (old.length ? '<div class="card"><h3>' + esc(t('Stopped / changed', 'रोकिएका / बदलिएका')) + '</h3><div class="table-wrap"><table><tbody>' + old.map(function (o) { return row(o, false); }).join('') + '</tbody></table></div></div>' : '');
  }

  // medication administration record
  function marView(j) {
    var open = j.admission.status === 'admitted', meds = j.doses, sh = j.shift, m = W.mar;
    var dose = function (o, d) {
      var st = d.status, live = st === 'due' || st === 'overdue' || st === 'upcoming';
      return '<button type="button" class="p5dose s-' + esc(st) + '" data-p5="dose" data-oid="' + esc(o.orderId) + '" data-slot="' + esc(d.slot) + '"' + (live && open ? '' : ' disabled') + ' title="' + esc(st + (d.entry ? ' · ' + d.entry.by + (d.entry.reason ? ': ' + d.entry.reason : '') : '')) + '">' + esc(clock(d.slot)) + ' <small>' + esc(st) + '</small></button>';
    };
    var form = m ? '<form class="card form-grid" data-p5form="mar"' + (m.corrects ? ' data-corrects="' + esc(m.corrects) + '"' : '') + '><b>' + esc(m.label) + (m.slot ? ' · ' + esc(t('dose of', 'को खुराक')) + ' ' + esc(clock(m.slot)) : '') + '</b>' +
      '<div class="p5seg">' + [['given', t('Given', 'दिइयो')], ['held', t('Held', 'रोकियो')], ['refused', t('Refused', 'अस्वीकार')]].map(function (x, i) { return '<label><input type="radio" name="status" value="' + x[0] + '"' + ((m.status || 'given') === x[0] ? ' checked' : '') + '> ' + esc(x[1]) + '</label>'; }).join('') + '</div>' +
      '<div class="two"><label class="f">' + esc(t('Time given / decided', 'समय')) + '<input type="datetime-local" name="at" value="' + esc(nowLocal()) + '"></label><label class="f">' + esc(t('Dose given (if different)', 'दिइएको मात्रा')) + '<input name="dose" maxlength="60"></label></div>' +
      '<label class="f">' + esc(m.corrects ? t('Reason for the correction (and for held / refused)', 'कारण') : t('Reason (needed for held / refused)', 'कारण (रोकिएको / अस्वीकारमा)')) + '<input name="reason" maxlength="300"' + (m.corrects ? ' required' : '') + '></label>' +
      '<div class="acts"><button class="btn sm" type="submit">' + esc(t('Save', 'सेभ')) + '</button><button class="btn sm ghost" type="button" data-p5="unmar">' + esc(t('Cancel', 'रद्द')) + '</button></div><div class="msg" role="status"></div></form>' : '';
    var byOrder = {}; meds.forEach(function (o) { byOrder[o.orderId] = o; });
    var hist = j.mar.slice().reverse();
    return '<div class="card"><h3>' + esc(t('This shift', 'यो सिफ्ट')) + ': ' + esc(sh.name) + ' · ' + esc(clock(sh.from)) + '–' + esc(clock(sh.to)) + '</h3><p class="small muted">' + esc(t('Tap a dose to record it. Due = from 30 min before its time; overdue = more than 60 min late.', 'खुराक थिचेर लेख्नुहोस् ।')) + '</p>' + form +
      (meds.length ? meds.map(function (o) {
        return '<div class="p5med' + (o.active ? '' : ' off') + '"><div><b>' + esc(o.drug) + '</b> ' + esc([o.dose, o.route, o.freq].filter(Boolean).join(' · ')) + (o.active ? '' : ' <span class="status">' + esc(t('stopped', 'रोकिएको')) + '</span>') + '</div><div class="p5doses">' +
          (o.kind === 'scheduled' || o.kind === 'stat' ? (o.doses.length ? o.doses.map(function (d) { return dose(o, d); }).join('') : '<span class="small muted">' + esc(t('no dose this shift', 'यो सिफ्टमा छैन')) + '</span>') : '<span class="small muted">' + esc(o.kind === 'prn' ? t('when needed', 'आवश्यक परे') : t('times not standard – record by hand', 'हातले लेख्नुहोस्')) + '</span>') +
          (open && o.active && o.kind !== 'scheduled' ? '<button type="button" class="btn xs" data-p5="dose" data-oid="' + esc(o.orderId) + '">' + esc(t('Record a dose', 'खुराक लेख्नुहोस्')) + '</button>' : '') +
          (o.given.length ? '<span class="small muted">' + o.given.length + ' ' + esc(t('recorded', 'लेखिएको')) + '</span>' : '') + '</div></div>';
      }).join('') : '<p class="empty">' + esc(t('No medicine orders.', 'औषधि अर्डर छैन ।')) + '</p>') + '</div>' +
      '<div class="card"><h3>' + esc(t('Record', 'रेकर्ड')) + '</h3>' + (hist.length ? '<div class="table-wrap"><table><tbody>' + hist.map(function (e) {
        var o = byOrder[e.orderId] || {};
        return '<tr class="' + (e.struck ? 'struck' : '') + '"><td class="small">' + esc(when(e.at)) + '</td><td>' + esc(o.drug || '') + (e.slot ? ' <span class="small muted">' + esc(t('dose of', 'को')) + ' ' + esc(clock(e.slot)) + '</span>' : '') + '</td><td>' + chip(e.status) + (e.reason ? ' <span class="small">' + esc(e.reason) + '</span>' : '') + '</td><td class="small">' + esc(e.by) + '</td><td>' +
          (!e.struck && open && canFix(e) ? '<button type="button" class="btn xs ghost" data-p5="marfix" data-id="' + esc(e.id) + '">' + esc(t('Correct', 'सच्याउनुहोस्')) + '</button><button type="button" class="btn xs ghost" data-p5="strike" data-kind="mar" data-id="' + esc(e.id) + '">✕</button>' : e.struck ? '<span class="small">' + esc(e.struck.reason) + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="empty">—</p>') + '</div>';
  }

  // charges and bill
  function picker(id, label) {
    return '<label class="f">' + esc(label) + '<input type="search" data-p5c="psearch" data-for="' + id + '" autocomplete="off" placeholder="' + esc(t('type a test, service or code', 'जाँच वा सेवा लेख्नुहोस्')) + '"></label><div class="p4sugs" id="p5sug-' + id + '" hidden></div>';
  }
  function sugs(id, qs) {
    var el = $('#p5sug-' + id); if (!el) return;
    var s = String(qs || '').toLowerCase().trim();
    var list = s ? (W.prices || []).filter(function (x) { return x.category !== 'Pharmacy' && (x.code + ' ' + x.name + ' ' + x.category).toLowerCase().indexOf(s) >= 0; }).slice(0, 8) : [];
    el.hidden = !list.length;
    el.innerHTML = list.map(function (x) { return '<div class="p4sug" data-p5="ppick" data-for="' + id + '" data-id="' + esc(x.id) + '"><span>' + esc(x.name) + ' <span class="small muted">' + esc(x.code) + ' · ' + esc(x.category) + '</span></span><b>' + esc(x.price != null ? rs(x.price) : t('rate at billing', 'दर')) + '</b></div>'; }).join('');
  }
  function payRows(prefix) {
    return '<div class="p4row"><select name="' + prefix + 'mode" aria-label="Payment mode">' + MODES.map(function (m) { return opt(m, RC.MODES[m]); }).join('') + '</select><input name="' + prefix + 'amount" inputmode="decimal" maxlength="10" placeholder="' + esc(t('Amount paid now (blank = due)', 'अहिले तिरेको')) + '"><input name="' + prefix + 'ref" maxlength="60" placeholder="' + esc(t('Reference', 'सन्दर्भ')) + '"></div>';
  }
  function billView(j) {
    var b = W.bill, ad = j.admission, a = P.me, c = b.can;
    var lite = function (x) { return '<tr><td><b>' + esc(x.no) + '</b> <span class="small muted">' + esc(when(x.at)) + '</span></td><td class="small">' + esc(x.items) + '</td><td>' + esc(rs(x.total)) + '</td><td>' + (x.refunded ? '−' + esc(rs(x.refunded)) : '') + '</td><td>' + (x.due > 0 && x.status !== 'cancelled' ? '<b style="color:#9b1c1c">' + esc(rs(x.due)) + '</b>' : chip(x.status)) + '</td><td><a class="btn xs ghost" href="api/b/bills/' + esc(x.id) + '/pdf" target="_blank" rel="noopener">PDF</a></td></tr>'; };
    var pick = W.pick && W.pick.for === 'charge' ? W.pick.item : null;
    var left = Math.max(0, Math.round((b.total - b.advanceBalance) * 100) / 100);
    return '<div class="p4cols"><div><div class="card"><h3>' + esc(t('Running bill', 'चालु बिल')) + ' · ' + esc(rs(b.total)) + '</h3>' + (b.missingRate ? '<div class="alert warn small">' + esc(t('A bed has no rate per day; management sets it in Ward → Beds.', 'बेडको दर छैन ।')) + '</div>' : '') +
      '<div class="table-wrap"><table><thead><tr><th>' + esc(t('Item', 'विवरण')) + '</th><th>' + esc(t('Qty', 'परिमाण')) + '</th><th>' + esc(t('Rate', 'दर')) + '</th><th style="text-align:right">' + esc(t('Amount', 'रकम')) + '</th><th></th></tr></thead><tbody>' +
      b.bedLines.map(function (x) { return '<tr><td>' + esc(x.name) + ' <span class="small muted">' + esc(when(x.from)) + ' → ' + esc(x.to ? when(x.to) : t('now', 'अहिले')) + '</span></td><td>' + x.qty + ' ' + esc(t('day', 'दिन')) + '</td><td>' + esc(x.rate == null ? '—' : RC.num(x.rate)) + '</td><td style="text-align:right">' + esc(x.amount == null ? '—' : RC.num(x.amount)) + '</td><td></td></tr>'; }).join('') +
      b.charges.map(function (x) { return '<tr class="' + (x.cancelled ? 'struck' : '') + '"><td>' + esc(x.name) + ' <span class="small muted">' + esc(x.category) + ' · ' + esc(when(x.at)) + ' · ' + esc(x.by) + '</span>' + (x.cancelled ? '<div class="small">' + esc(t('Cancelled', 'रद्द')) + ': ' + esc(x.cancelled.reason) + ' (' + esc(x.cancelled.by) + ')</div>' : '') + '</td><td>' + esc(RC.num(x.qty)) + '</td><td>' + esc(RC.num(x.rate)) + '</td><td style="text-align:right">' + esc(RC.num(x.amount)) + '</td><td>' + (!x.cancelled && c.cancelCharge && !b.finalBill ? '<button type="button" class="btn xs ghost" data-p5="chcancel" data-id="' + esc(x.id) + '">' + esc(t('Cancel', 'रद्द')) + '</button>' : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="small muted">' + esc(t('A bed day is counted for each midnight (Nepal time) in a bed; at least one day.', 'हरेक मध्यरातलाई एक बेड दिन गनिन्छ; कम्तीमा एक दिन ।')) + '</p></div>' +
      (c.charge && !b.finalBill && W.prices && W.prices.length ? '<form class="card form-grid" data-p5form="charge"><b>' + esc(t('Add a charge', 'शुल्क थप्नुहोस्')) + '</b>' + (pick ? '<p class="alert info" style="margin:0"><b>' + esc(pick.name) + '</b> · ' + esc(pick.category) + ' · ' + esc(pick.price != null ? rs(pick.price) : t('type the rate', 'दर लेख्नुहोस्')) + ' <button type="button" class="btn xs ghost" data-p5="punpick" data-for="charge">' + esc(t('Change', 'बदल्नुहोस्')) + '</button></p><div class="p4row"><input name="qty" inputmode="decimal" value="1" maxlength="6" aria-label="Quantity" style="max-width:90px"><select name="doctorId" aria-label="' + esc(t('Doctor (optional)', 'डाक्टर')) + '" style="max-width:200px">' + opt('', t('Doctor: the consultant', 'डाक्टर: परामर्शदाता')) + N.doctors().map(function (d) { return opt(d.id, N.L(d.name)); }).join('') + '</select>' + (pick.price == null ? '<input name="rate" inputmode="decimal" maxlength="9" placeholder="' + esc(t('Rate (Rs)', 'दर')) + '">' : '') + '<button class="btn sm" type="submit">' + esc(t('Add', 'थप्नुहोस्')) + '</button></div>' : picker('charge', t('Find in the price list', 'मूल्य सूचीमा खोज्नुहोस्'))) + '<div class="msg" role="status"></div></form>' : '') + '</div><div>' +
      '<div class="card"><h3>' + esc(t('Deposits (advance)', 'धरौटी (अग्रिम)')) + ' · ' + esc(t('unused', 'बाँकी')) + ' ' + esc(rs(b.advanceBalance)) + '</h3>' + (b.advances.length ? '<div class="table-wrap"><table><tbody>' + b.advances.map(lite).join('') + '</tbody></table></div>' : '<p class="small muted">' + esc(t('No deposit yet.', 'धरौटी छैन ।')) + '</p>') +
      (c.advance ? '<form class="form-grid" data-p5form="advance" style="border-top:1px solid var(--line);padding-top:10px"><b>' + esc(t('Take a deposit', 'धरौटी लिनुहोस्')) + '</b><div class="p4row"><input name="amount" inputmode="decimal" maxlength="10" placeholder="' + esc(t('Amount (Rs)', 'रकम')) + '" required><select name="mode" aria-label="Mode">' + MODES.map(function (m) { return opt(m, RC.MODES[m]); }).join('') + '</select><input name="ref" maxlength="60" placeholder="' + esc(t('Reference', 'सन्दर्भ')) + '"><button class="btn sm" type="submit">' + esc(t('Save and print receipt', 'सेभ र रसिद')) + '</button></div><div class="msg" role="status"></div></form>' : '') + '</div>' +
      '<div class="card"><h3>' + esc(t('Final bill', 'अन्तिम बिल')) + '</h3>' + (b.finalBill ? '<div class="table-wrap"><table><tbody>' + lite(b.finalBill) + '</tbody></table></div><button type="button" class="btn xs ghost" data-p5="freceipt" data-id="' + esc(b.finalBill.id) + '">' + esc(t('Print receipt (80 mm)', 'रसिद प्रिन्ट')) + '</button>' :
        ad.status === 'admitted' ? '<p class="small muted">' + esc(t('Made by the cashier after the doctor finalises the discharge summary.', 'डिस्चार्ज सारांश पछि क्यासियरले बनाउँछ ।')) + '</p>' :
        c.final ? '<form class="form-grid" data-p5form="final"><p style="margin:0">' + esc(t('Total', 'जम्मा')) + ' <b>' + esc(rs(b.total)) + '</b> − ' + esc(t('deposit', 'धरौटी')) + ' ' + esc(rs(Math.min(b.advanceBalance, b.total))) + ' = <b>' + esc(rs(left)) + '</b> ' + esc(t('to pay', 'तिर्न बाँकी')) + '</p>' + payRows('') +
          '<div class="p4row"><input name="discount" inputmode="decimal" maxlength="9" placeholder="' + esc(t('Discount (Rs)', 'छुट')) + '"><input name="discountReason" maxlength="200" placeholder="' + esc(t('Reason for discount', 'छुटको कारण')) + '"></div><button class="btn" type="submit">' + esc(t('Make the final bill', 'अन्तिम बिल बनाउनुहोस्')) + '</button><div class="msg" role="status"></div></form>' : '<p class="small muted">' + esc(t('Not made yet.', 'बनेको छैन ।')) + '</p>') +
      (b.cancelledFinals.length ? '<p class="small muted">' + esc(t('Cancelled', 'रद्द')) + ': ' + b.cancelledFinals.map(function (x) { return esc(x.no); }).join(', ') + '</p>' : '') + '</div>' +
      '<div class="card"><h3>' + esc(t('Pharmacy bills during the stay', 'भर्ना अवधिका फार्मेसी बिल')) + '</h3><p class="small muted">' + esc(t('Separate bills from the pharmacy; not part of the final bill.', 'फार्मेसीका छुट्टै बिल ।')) + '</p>' + (b.pharmacy.length ? '<div class="table-wrap"><table><tbody>' + b.pharmacy.map(lite).join('') + '</tbody></table></div>' : '<p class="small muted">—</p>') + '</div></div></div>';
  }

  // discharge summary
  var STYPES = { Discharged: t('Discharged (normal)', 'सामान्य डिस्चार्ज'), LAMA: t('LAMA – left against medical advice', 'LAMA'), Referred: t('Referred to another hospital', 'रेफर'), Absconded: t('Absconded (left without telling)', 'भागेको'), Death: t('Death', 'मृत्यु') };
  function dischargeView(j) {
    var S = W.sum, s = S.summary, a = P.me, fin = s.status === 'final', ro = !S.canEdit || (fin && !W.amend), ty = s.type || 'Discharged';
    var ta = function (k, l, rows, only) { return '<label class="f"' + (only ? ' data-stype="' + only + '"' + (only.split(' ').indexOf(ty) >= 0 ? '' : ' hidden') : '') + '>' + esc(l) + '<textarea name="' + k + '" rows="' + (rows || 2) + '"' + (ro ? ' readonly' : '') + '>' + esc(s[k] || '') + '</textarea></label>'; };
    var bsToday = (function () { var b = window.NikoBS.toBS(N.today()); return b ? b.y + '-' + ('0' + b.m).slice(-2) + '-' + ('0' + b.d).slice(-2) : ''; }());
    return '<div class="top" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px"><h3 style="margin:0">' + esc(t('Discharge summary', 'डिस्चार्ज सारांश')) + '</h3><span>' + chip(S.saved ? s.status : 'not started') + (S.saved ? ' <a class="btn xs ghost" href="api/i/admissions/' + esc(j.admission.id) + '/summary/pdf" target="_blank" rel="noopener">' + icon('file') + 'PDF / ' + esc(t('print', 'प्रिन्ट')) + '</a>' : '') + '</span></div>' +
      ((s.amendments || []).length ? '<div class="alert warn small">' + s.amendments.map(function (x) { return esc(t('Amended', 'संशोधित')) + ' ' + esc(when(x.at)) + ' — ' + esc(x.by) + ': ' + esc(x.reason); }).join('<br>') + '</div>' : '') +
      (!S.canEdit ? '<p class="small muted">' + esc(t('Written and finalised by the doctor. Finalising discharges the patient and frees the bed.', 'डाक्टरले लेख्छन् ।')) + '</p>' : '') +
      '<form class="card form-grid" data-p5form="summary">' +
      '<div class="two"><label class="f">' + esc(t('Type of discharge', 'डिस्चार्जको प्रकार')) + '<select name="type" data-p5c="stype"' + (ro || fin ? ' disabled' : '') + '>' + Object.keys(STYPES).map(function (k) { return opt(k, STYPES[k], ty); }).join('') + '</select></label><label class="f">' + esc(t('Doctor (signature)', 'डाक्टर (हस्ताक्षर)')) + '<select name="doctorId"' + (ro ? ' disabled' : '') + '>' + opt('', '—') + N.doctors().map(function (d) { return opt(d.id, N.L(d.name), s.doctorId); }).join('') + '</select></label></div>' +
      '<label class="f"><b>' + esc(t('Final diagnosis', 'अन्तिम निदान')) + '</b><textarea name="finalDx" rows="2"' + (ro ? ' readonly' : '') + '>' + esc(s.finalDx || '') + '</textarea></label>' +
      '<div data-stype="Death"' + (ty === 'Death' ? '' : ' hidden') + '><div class="two"><label class="f">' + esc(t('Date and time of death', 'मृत्युको मिति र समय')) + '<input name="deathAt" maxlength="30" value="' + esc(s.deathAt || '') + '" placeholder="' + esc(bsToday + ' 14:30') + '"' + (ro ? ' readonly' : '') + '></label><label class="f">' + esc(t('Immediate cause of death', 'मृत्युको तत्कालीन कारण')) + '<input name="deathCause" maxlength="600" value="' + esc(s.deathCause || '') + '"' + (ro ? ' readonly' : '') + '></label></div><label class="f">' + esc(t('Due to (antecedent cause)', 'पूर्ववर्ती कारण')) + '<input name="deathAntecedent" maxlength="600" value="' + esc(s.deathAntecedent || '') + '"' + (ro ? ' readonly' : '') + '></label></div>' +
      '<div data-stype="Referred"' + (ty === 'Referred' ? '' : ' hidden') + '><label class="f">' + esc(t('Referred to (hospital, department)', 'रेफर गरिएको अस्पताल')) + '<input name="referredTo" maxlength="200" value="' + esc(s.referredTo || '') + '"' + (ro ? ' readonly' : '') + '></label>' + ta('referralReason', t('Reason for referral', 'रेफरको कारण')) + ta('transferCondition', t('Condition at transfer', 'सार्दाको अवस्था')) + '</div>' +
      ta('course', t('Course in hospital', 'अस्पतालमा उपचार'), 4) + ta('procedures', t('Procedures', 'प्रक्रिया')) + ta('investigations', t('Investigations (summary)', 'जाँच (सारांश)'), 3) +
      ta('condition', t('Condition at discharge', 'डिस्चार्जको बेला अवस्था'), 2, 'Discharged LAMA Absconded') + ta('medicines', t('Medicines on discharge', 'डिस्चार्जमा औषधि'), 3, 'Discharged LAMA Referred Absconded') + ta('advice', t('Advice', 'सल्लाह'), 2, 'Discharged LAMA Referred Absconded') +
      ta('lamaRisks', t('Risks explained (printed on the LAMA form with signature lines)', 'बताइएका जोखिम'), 2, 'LAMA') +
      '<label class="f" data-stype="Discharged LAMA Referred Absconded"' + (ty === 'Death' ? ' hidden' : '') + '>' + esc(t('Follow-up date (Nepali, YYYY-MM-DD)', 'फलोअप मिति (वि.सं.)')) + '<input name="followUp" maxlength="10" value="' + esc(s.followUp || '') + '" placeholder="' + esc(bsToday) + '"' + (ro ? ' readonly' : '') + '></label>' +
      (fin && W.amend ? '<label class="f"><b>' + esc(t('Reason for the amendment (printed on the summary)', 'संशोधनको कारण')) + '</b><input name="reason" maxlength="300" required></label>' : '') +
      (S.canEdit ? '<div class="acts">' + (fin ? (W.amend ? '<button class="btn" type="submit" data-do="amend">' + esc(t('Save amendment', 'संशोधन सेभ')) + '</button><button class="btn ghost" type="button" data-p5="amend-off">' + esc(t('Cancel', 'रद्द')) + '</button>' : '<button class="btn ghost" type="button" data-p5="amend-on">' + esc(t('Amend', 'संशोधन')) + '</button>') :
        '<button class="btn ghost" type="submit" data-do="save">' + esc(t('Save draft', 'ड्राफ्ट सेभ')) + '</button><button class="btn green" type="submit" data-do="final">' + esc(t('Finalise and discharge', 'अन्तिम गरी डिस्चार्ज')) + '</button>') + '</div>' : '') + '<div class="msg" role="status"></div></form>';
  }

  // ------------------------------------------------------- printing
  function facePrint() {
    var ad = W.data.admission, h = hosp(), g = ad.guardian || {}, w = W.data.can.ward;
    var row = function (l, v) { return '<tr><th>' + esc(l) + '</th><td>' + v + '</td></tr>'; };
    return '<div class="fs"><div style="display:flex;justify-content:space-between;align-items:flex-start"><div><h1>' + esc(h.name) + '</h1><div class="sub">' + esc(h.address) + ' · ' + esc(h.phone) + '</div><div style="font-weight:700;margin-top:2mm;font-size:12pt">ADMISSION FACE SHEET</div></div>' +
      '<div class="bars"><div>' + BC.code39Svg(ad.hn) + esc(ad.hn) + '</div><div>' + BC.code39Svg(ad.ipNo) + esc(ad.ipNo) + '</div></div></div>' +
      '<h2>Patient</h2><table>' + row('Name', '<b>' + esc(ad.name) + '</b>') + row('Age / sex', esc(ad.age + ' / ' + ad.sex)) + row('Hospital no. / IP no.', esc(ad.hn + ' / ' + ad.ipNo)) + row('Guardian / attendant', esc([g.name, g.relation, g.phone].filter(Boolean).join(', ') || '')) + row('Allergies', ad.allergies ? '<span class="allergy">' + esc(ad.allergies) + '</span>' : 'None recorded') + '</table>' +
      '<h2>Admission</h2><table>' + row('Admitted', esc(when(ad.admittedAt)) + ' (' + esc(CL.npDay(ad.admittedAt)) + ')') + row('Came from', esc(ad.source)) + row('Ward / bed', esc(ad.ward + ' ' + ad.bedName)) + row('Consultant', esc(ad.doctorName || '')) + row('Admitted by', esc(ad.admittedBy)) +
      row('Provisional diagnosis', w ? esc(ad.provisionalDx || '') : '') + row('Reason for admission', w ? esc(ad.reason || '') : '') + row('Final diagnosis', '') + row('Discharged / outcome', ad.dischargedAt ? esc(when(ad.dischargedAt) + ' · ' + ad.status) : '') + '</table>' +
      '<h2>Notes</h2><div class="lines"><div></div><div></div><div></div><div></div></div>' +
      '<p style="font-size:9pt;margin-top:5mm">I consent to the admission, examination and treatment advised by the doctors of NIKO Hospital. The treatment and its risks were explained to me.</p>' +
      '<div class="sig"><div>Patient / guardian</div><div>Admitting staff</div><div>Consultant</div></div></div>';
  }
  function bandPrint() {
    var ad = W.data.admission;
    return '<div class="wb"><div class="col"><span class="n">' + esc(ad.name) + '</span><span>' + esc(ad.age) + ' / ' + esc(ad.sex) + ' · ' + esc(ad.hn) + ' · <b>' + esc(ad.ipNo) + '</b></span><span>' + esc(ad.ward + ' ' + ad.bedName) + ' · ' + esc(bsDate(ad.admittedAt)) + '</span></div>' +
      '<div class="col al">' + (ad.allergies ? 'ALLERGY: ' + esc(ad.allergies) : 'No known allergy') + '</div>' + BC.code39Svg(ad.ipNo) + '</div>';
  }
  function vitalsPrint() {
    var j = W.data, ad = j.admission;
    return '<div class="vc"><h1>Vitals chart — ' + esc(ad.name) + ' · ' + esc(ad.age + ' / ' + ad.sex) + ' · ' + esc(ad.hn) + ' · ' + esc(ad.ipNo) + ' · ' + esc(ad.ward + ' ' + ad.bedName) + '</h1><div style="font-size:8pt;margin-bottom:2mm">Printed ' + esc(when(new Date().toISOString())) + '. Red = outside the usual adult range. NEWS = early warning score – for guidance (* = not all readings).</div>' +
      '<div class="charts">' + CHARTS.map(function (c) { return chartSvg(j.vitals, c); }).join('') + '</div>' + vitalsTable(j.vitals, true, false) + '</div>';
  }

  // ============================================================ EMERGENCY
  var TRI = { Red: '#b42318', Yellow: '#d4a017', Green: '#17603a', Black: '#222' };
  TABS.er = function () {
    var o = q();
    if (o.v) return erVisit(o.v);
    if (o['new']) return erNew(o.hp || '');
    erBoard();
  };
  function triBadge(c) { return c ? '<span class="p5tri" style="background:' + TRI[c] + '">' + esc(c) + '</span>' : '<span class="p5tri none">' + esc(t('not triaged', 'ट्रायज बाँकी')) + '</span>'; }
  function erCard(v, w) {
    return '<a class="item p5er" style="border-left-color:' + (TRI[v.triage] || '#9aa5b8') + '" href="#/dashboard/er?v=' + esc(v.id) + '"><div class="top"><h3>' + triBadge(v.triage) + ' ' + esc(v.name) + (v.provisional ? ' <span class="status pending">' + esc(t('provisional', 'अस्थायी')) + '</span>' : '') + ' <span class="small muted">' + esc(v.age) + ' / ' + esc(v.sex) + ' · ' + esc(v.hn) + '</span></h3><span class="small">' + esc(v.erNo) + '</span></div>' +
      '<div class="small muted">' + esc(t('Arrived', 'आएको')) + ' ' + esc(clock(v.arrivedAt)) + ' · ' + v.waitMin + ' ' + esc(t('min', 'मिनेट')) + ' · ' + esc(v.mode) + (v.mlc ? ' · <b style="color:#9b1c1c">MLC</b>' : '') + (v.outcome ? ' · ' + esc(v.outcome.type) + (v.outcome.ipNo ? ' ' + esc(v.outcome.ipNo) : '') : '') + '</div>' + (w && v.complaint ? '<div class="small">' + esc(v.complaint) + ' ' + band(v.news) + '</div>' : '') + '</a>';
  }
  function erBoard() {
    api('GET', 'api/e/board').then(function (b) {
      D(head(esc(t('Emergency', 'आकस्मिक')), '<a class="btn sm" href="#/dashboard/er?new=1">' + icon('emergency') + esc(t('New arrival', 'नयाँ बिरामी')) + '</a><button type="button" class="btn sm ghost" data-p5="er-reload">' + esc(t('Refresh', 'रिफ्रेस')) + '</button>') +
        '<div class="kpis"><div class="kpi"><b>' + b.open.length + '</b><span>' + esc(t('In Emergency now', 'अहिले आकस्मिकमा')) + '</span></div><div class="kpi hot"><b>' + b.open.filter(function (v) { return v.triage === 'Red'; }).length + '</b><span>Red</span></div><div class="kpi"><b>' + b.open.filter(function (v) { return !v.triage; }).length + '</b><span>' + esc(t('Not triaged', 'ट्रायज बाँकी')) + '</span></div></div>' +
        '<p class="small muted">' + Object.keys(b.triage).map(function (k) { return triBadge(k) + ' ' + esc(b.triage[k]); }).join(' · ') + '</p>' +
        (b.open.length ? '<div class="list">' + b.open.map(function (v) { return erCard(v, b.ward); }).join('') + '</div>' : '<p class="empty">' + esc(t('Nobody in Emergency now.', 'अहिले कोही छैन ।')) + '</p>') +
        (b.closed.length ? '<h3 style="margin-top:16px">' + esc(t('Today, closed', 'आज, बन्द भएका')) + '</h3><div class="list">' + b.closed.map(function (v) { return erCard(v, b.ward); }).join('') + '</div>' : ''));
    }).catch(fail);
  }
  function erNew(hp) {
    var a = P.me, w = wardStaff(a);
    (hp ? api('GET', 'api/r/patients/' + encodeURIComponent(hp)) : Promise.resolve(null)).then(function (r) {
      var pt = r ? r.patient : null;
      D(head(esc(t('New arrival in Emergency', 'आकस्मिकमा नयाँ बिरामी')), '<a class="btn sm ghost" href="#/dashboard/er">← ' + esc(t('Emergency board', 'आकस्मिक बोर्ड')) + '</a>') +
        '<form class="card form-grid" data-p5form="er-new">' + (pt ? '<p class="alert info" style="margin:0" data-hp="' + esc(pt.id) + '"><b>' + esc(pt.hn) + '</b> ' + esc(pt.name) + ' · ' + esc(pt.age + ' ' + (pt.ageUnit || 'Y')) + ' / ' + esc(pt.sex) + ' <a class="btn xs ghost" href="#/dashboard/er?new=1">' + esc(t('Change', 'बदल्नुहोस्')) + '</a></p>' :
        '<label class="f">' + esc(t('Registered patient? Search (name, phone, NH-…)', 'दर्ता भएको? खोज्नुहोस्')) + '<input type="search" data-p5c="erq" autocomplete="off"></label><div id="p5erres" class="picker"></div>' +
        '<fieldset class="p5quick"><legend>' + esc(t('Or quick registration (unknown / unconscious patient)', 'वा छिटो दर्ता')) + '</legend><div class="p4row"><input name="qname" maxlength="80" placeholder="' + esc(t('Name, or “Unknown male ~40”', 'नाम वा “Unknown male ~40”')) + '"><select name="qsex" aria-label="Sex">' + opt('', t('Sex', 'लिङ्ग')) + ['Male', 'Female', 'Other'].map(function (s) { return opt(s, s); }).join('') + '</select><input name="qage" inputmode="numeric" maxlength="3" placeholder="' + esc(t('Approx. age', 'अन्दाजी उमेर')) + '" style="max-width:120px"><input name="qphone" maxlength="20" placeholder="' + esc(t('Phone (if known)', 'फोन')) + '"></div><p class="small muted" style="margin:4px 0 0">' + esc(t('Gets a hospital number now, marked provisional; the counter completes the details later.', 'अस्थायी अस्पताल नम्बर पाउँछ; काउन्टरले पछि पूरा गर्छ ।')) + '</p></fieldset>') +
        '<div class="two"><label class="f">' + esc(t('How they came', 'कसरी आए')) + '<select name="mode">' + ['Walk-in', 'Ambulance', 'Brought by family', 'Police', 'Referred', 'Other'].map(function (m) { return opt(m, m); }).join('') + '</select></label>' + (w ? '<label class="f">' + esc(t('Triage', 'ट्रायज')) + '<select name="triage">' + opt('', '— ' + t('later', 'पछि') + ' —') + ['Red', 'Yellow', 'Green', 'Black'].map(function (c) { return opt(c, c); }).join('') + '</select></label>' : '') + '</div>' +
        '<label class="f">' + esc(t('Chief complaint', 'मुख्य समस्या')) + '<input name="complaint" maxlength="500"></label><button class="btn" type="submit">' + esc(t('Register arrival', 'आगमन दर्ता')) + '</button><div class="msg" role="status"></div></form>');
    }).catch(fail);
  }
  function erVisit(id) {
    var a = P.me;
    var steps = [api('GET', 'api/e/visits/' + encodeURIComponent(id))];
    if (!W.prices) steps.push(api('GET', 'api/b/prices').then(function (j) { W.prices = j.list; }).catch(function () { W.prices = []; }));
    Promise.all(steps).then(function (r) {
      var j = r[0], v = j.visit, w = j.ward, open = v.status === 'open';
      E.v = v;
      var notes = (v.notes || []).slice().reverse(), c = W.correct && W.correct.kind === 'er' ? W.correct.e : null;
      var pick = W.pick && W.pick.for === 'er' ? W.pick.item : null;
      D('<p><a class="btn xs ghost" href="#/dashboard/er">← ' + esc(t('Emergency board', 'आकस्मिक बोर्ड')) + '</a> <a class="btn xs ghost" href="#/dashboard/record?hp=' + esc(v.hpatientId) + '">' + esc(t('Patient record', 'बिरामीको रेकर्ड')) + '</a></p>' +
        '<div class="p5adm"><div><h2 style="margin:0;font-size:1.3rem">' + triBadge(v.triage) + ' ' + esc(v.name) + ' <span class="small muted">' + esc(v.age) + ' / ' + esc(v.sex) + '</span>' + (v.provisional ? ' <span class="status pending">' + esc(t('provisional', 'अस्थायी')) + '</span>' : '') + '</h2><div class="small muted">' + esc(v.hn) + ' · <b>' + esc(v.erNo) + '</b> · ' + esc(t('arrived', 'आएको')) + ' ' + esc(when(v.arrivedAt)) + ' · ' + esc(v.mode) + ' · ' + v.waitMin + ' ' + esc(t('min', 'मिनेट')) + (v.mlc ? ' · <b style="color:#9b1c1c">MLC</b>' : '') + '</div>' + (w && v.complaint ? '<div>' + esc(v.complaint) + '</div>' : '') + '</div><div>' + chip(v.status) + ' ' + band(v.news) + '</div></div>' +
        (v.outcome ? '<div class="alert info">' + esc(t('Outcome', 'नतिजा')) + ': <b>' + esc(v.outcome.type) + '</b> · ' + esc(when(v.outcome.at)) + (v.outcome.ipNo ? ' · <a href="#/dashboard/ward?adm=' + esc(v.outcome.admissionId) + '">' + esc(v.outcome.ipNo) + '</a>' : '') + (v.outcomeInfo && v.outcomeInfo.detail ? ' · ' + esc(v.outcomeInfo.detail) : '') + '</div>' : '') +
        (w ? '<div class="p4cols"><div>' +
          (open ? '<div class="card"><h3>' + esc(t('Triage', 'ट्रायज')) + '</h3><div class="p4row">' + ['Red', 'Yellow', 'Green', 'Black'].map(function (k) { return '<button type="button" class="btn sm' + (v.triage === k ? '' : ' ghost') + '" data-p5="triage" data-v="' + k + '" style="' + (v.triage === k ? 'background:' + TRI[k] + ';border-color:' + TRI[k] : 'border-color:' + TRI[k] + ';color:' + TRI[k]) + '">' + k + '</button>'; }).join('') + '</div>' + (v.triageInfo ? '<p class="small muted">' + esc(v.triageInfo.by) + ' · ' + esc(when(v.triageInfo.at)) + '</p>' : '') + '</div>' + vitalsForm('er-vitals', null) : '') +
          newsBox((v.vitals || []).filter(function (x) { return !x.struck; }).pop()) + ((v.vitals || []).length ? '<div class="card"><h3>' + esc(t('Vitals', 'भाइटल')) + '</h3>' + vitalsTable(v.vitals, false, false) + '</div>' : '') + '</div><div>' +
          '<form class="card form-grid" data-p5form="er-note"' + (c ? ' data-corrects="' + esc(c.id) + '"' : '') + '><b>' + esc(c ? t('Correct this note', 'नोट सच्याउनुहोस्') : t('Treatment notes', 'उपचार नोट')) + '</b><textarea name="text" rows="3" maxlength="4000">' + esc(c ? c.text : '') + '</textarea>' + (c ? '<input name="reason" maxlength="300" placeholder="' + esc(t('Reason for the correction', 'सच्याउनुको कारण')) + '" required>' : '') + '<div class="acts"><button class="btn sm" type="submit">' + esc(t('Save note', 'नोट सेभ')) + '</button>' + (c ? '<button class="btn sm ghost" type="button" data-p5="uncorrect">' + esc(t('Cancel', 'रद्द')) + '</button>' : '') + '</div><div class="msg" role="status"></div>' +
          notes.map(function (n) { return '<div class="p5entry' + (n.struck ? ' struck' : '') + '" style="border-top:1px solid var(--line);padding-top:6px"><div class="small muted">' + esc(when(n.at)) + ' · ' + esc(n.by) + ' (' + esc(n.role) + ')</div><div class="p5txt">' + esc(n.text) + '</div>' + struckNote(n) + (!n.struck && canFix(n) ? '<button type="button" class="btn xs ghost" data-p5="ercorrect" data-id="' + esc(n.id) + '">' + esc(t('Correct', 'सच्याउनुहोस्')) + '</button>' : '') + '</div>'; }).join('') + '</form>' +
          '<form class="card form-grid" data-p5form="er-mlc"><b>' + esc(t('Medico-legal case (MLC)', 'मेडिको-लिगल केस')) + '</b><div class="p5seg"><label><input type="radio" name="yes" value="no"' + (v.mlcInfo && v.mlcInfo.yes ? '' : ' checked') + '> ' + esc(t('No', 'होइन')) + '</label><label><input type="radio" name="yes" value="yes"' + (v.mlcInfo && v.mlcInfo.yes ? ' checked' : '') + '> ' + esc(t('Yes – MLC', 'हो – MLC')) + '</label><label><input type="checkbox" name="police"' + (v.mlcInfo && v.mlcInfo.police ? ' checked' : '') + '> ' + esc(t('Police informed', 'प्रहरीलाई खबर')) + '</label></div><textarea name="details" rows="2" maxlength="2000" placeholder="' + esc(t('Details: police station, officer, time informed, nature of injury…', 'विवरण')) + '">' + esc(v.mlcInfo ? v.mlcInfo.details : '') + '</textarea><button class="btn sm" type="submit">' + esc(t('Save MLC', 'MLC सेभ')) + '</button><div class="msg" role="status"></div></form>' +
          (open ? '<form class="card form-grid" data-p5form="er-outcome"><b>' + esc(t('Outcome', 'नतिजा')) + '</b><p style="margin:0"><a class="btn sm" href="#/dashboard/ward?admit=' + esc(v.hpatientId) + '&er=' + esc(v.id) + '">' + icon('bed') + esc(t('Admit (opens the admit form)', 'भर्ना गर्नुहोस्')) + '</a></p><div class="p4row"><select name="type" aria-label="Outcome">' + [['discharged', t('Discharged home', 'घर पठाइयो')], ['referred', t('Referred to…', 'रेफर')], ['lama', 'LAMA'], ['died', t('Died in Emergency', 'आकस्मिकमा मृत्यु')], ['brought-dead', t('Brought dead', 'मृत अवस्थामा ल्याइएको')]].map(function (x) { return opt(x[0], x[1]); }).join('') + '</select><input name="detail" maxlength="500" placeholder="' + esc(t('Details (where referred, advice…)', 'विवरण')) + '"><button class="btn sm" type="submit">' + esc(t('Close the visit', 'भेट बन्द')) + '</button></div><div class="msg" role="status"></div></form>' : '') + '</div></div>' : '') +
        (j.cashier ? '<div class="card"><h3>' + esc(t('Emergency charges', 'आकस्मिक शुल्क')) + '</h3>' + (v.billIds.length ? '<p class="small">' + v.billIds.map(function (b) { return '<a class="btn xs ghost" href="api/b/bills/' + esc(b) + '/pdf" target="_blank" rel="noopener">' + icon('file') + esc(t('Bill', 'बिल')) + ' PDF</a>'; }).join(' ') + '</p>' : '') +
          '<form class="form-grid" data-p5form="er-bill">' + (E.items.length ? '<div class="table-wrap"><table><tbody>' + E.items.map(function (x, i) { return '<tr><td>' + esc(x.name) + '</td><td><input data-p5c="erqty" data-i="' + i + '" value="' + esc(x.qty) + '" inputmode="decimal" maxlength="6" style="max-width:70px" aria-label="Quantity"></td><td>' + (x.price != null ? esc(RC.num(x.price)) : '<input data-p5c="errate" data-i="' + i + '" value="' + esc(x.rate || '') + '" inputmode="decimal" maxlength="9" style="max-width:100px" aria-label="Rate">') + '</td><td><button type="button" class="btn xs ghost" data-p5="erirm" data-i="' + i + '">✕</button></td></tr>'; }).join('') + '</tbody></table></div>' : '') +
          picker('er', t('Add a service from the price list', 'मूल्य सूचीबाट थप्नुहोस्')) + payRows('') + '<button class="btn sm" type="submit">' + esc(t('Save bill and print receipt', 'बिल सेभ र रसिद')) + '</button><div class="msg" role="status"></div></form></div>' : ''));
      void pick;
    }).catch(fail);
  }

  // ======================================================= PATIENT RECORD
  TABS.record = function () {
    var hp = q().hp;
    if (!hp) return D(head(esc(t('Patient record', 'बिरामीको रेकर्ड'))) + '<div class="card"><label class="f">' + esc(t('Find the patient (name, phone, NH-…)', 'बिरामी खोज्नुहोस्')) + '<input type="search" data-p5c="recq" autocomplete="off"></label><div id="p5recres" class="picker"></div></div>');
    api('GET', 'api/r/patients/' + encodeURIComponent(hp)).then(function (j) { drawRecord(j); }).catch(fail);
  };
  function drawRecord(j) {
    var p = j.patient, s = j.sections, c = j.can, items = [];
    (s.visits || []).forEach(function (v) { items.push({ at: v.at || v.date, k: t('Visit', 'भेट'), h: esc(v.doctorName || v.service) + ' · ' + esc(v.type) + ' · ' + esc(t('token', 'टोकन')) + ' ' + esc(v.token) + ' ' + chip(v.status) + (v.fee != null && v.fee !== undefined ? ' · ' + esc(v.fee === null ? '' : rs(v.fee)) : '') + (v.reason ? '<div class="small">' + esc(v.reason) + '</div>' : '') }); });
    (s.bills || []).forEach(function (b) { items.push({ at: b.at, k: t('Bill', 'बिल'), h: '<b>' + esc(b.no) + '</b> ' + (b.kind !== 'general' ? '<span class="small muted">' + esc(b.kind) + '</span> ' : '') + esc(rs(b.total)) + (b.due > 0 && b.status !== 'cancelled' ? ' · <b style="color:#9b1c1c">' + esc(t('due', 'बाँकी')) + ' ' + esc(rs(b.due)) + '</b>' : ' ' + chip(b.status)) + '<div class="small muted">' + esc(b.items) + '</div><a class="btn xs ghost" href="api/b/bills/' + esc(b.id) + '/pdf" target="_blank" rel="noopener">PDF</a>' }); });
    (s.lab || []).forEach(function (r) { items.push({ at: r.createdAt || r.date, k: t('Lab report', 'ल्याब रिपोर्ट'), h: esc(r.title) + (r.pdf ? ' <a class="btn xs ghost" href="api/r/lab/' + esc(r.id) + '/pdf" target="_blank" rel="noopener">PDF</a>' : '') }); });
    (s.lisOrders || []).forEach(function (o) { items.push({ at: o.date + 'T06:15:00.000Z', k: t('Lab order', 'ल्याब अर्डर'), h: '<b>' + esc(o.labNo) + '</b> · ' + esc(o.tests.join(', ')) + ' ' + chip(o.status) + (o.pdf ? ' <a class="btn xs ghost" href="' + esc(o.pdf.replace(/^\//, '')) + '" target="_blank" rel="noopener">PDF</a>' : '') +
      (o.results ? o.results.map(function (r) { return '<div class="small"><b>' + esc(r.code) + '</b> ' + (r.culture ? esc(r.culture) : r.impression ? esc(r.impression) : r.values.map(function (v) { return esc(v.code) + ' ' + (v.flag ? '<b style="color:#9b1c1c">' + esc(v.v) + ' ' + esc(v.flag) + '</b>' : esc(v.v)); }).join(', ')) + '</div>'; }).join('') : '') }); });
    (s.mmReports || []).forEach(function (r) { var res = (r.results || []).filter(function (v) { return String(v.v).length <= 40; }), more = (r.results || []).length - res.length;
      items.push({ at: String(r.date).slice(0, 10) + 'T06:10:00.000Z', k: t('Lab (old system)', 'ल्याब (पुरानो)'), h: '<b>' + esc(r.billNo) + '</b>' + (r.groups ? ' · ' + esc(r.groups) : '') + ' ' + chip(r.status) + ' <a class="btn xs ghost" href="' + esc(String(r.pdf).replace(/^\//, '')) + '" target="_blank" rel="noopener">PDF</a>' +
        (res.length ? '<div class="small">' + res.map(function (v) { return esc(v.code) + ' ' + (v.flag ? '<b style="color:#9b1c1c">' + esc(v.v) + ' ' + esc(v.flag) + '</b>' : esc(v.v)); }).join(', ') + (more > 0 ? ' · ' + more + ' ' + esc(t('more in PDF', 'थप PDF मा')) : '') + '</div>' : '') }); });
    (s.imaging || []).forEach(function (r) { items.push({ at: r.date + 'T06:15:00.000Z', k: r.kindName || (r.kind === 'echo' ? 'Echo' : 'USG'), h: esc(r.title) + ' ' + chip(r.status) + (r.amended ? ' · ' + esc(t('amended', 'संशोधित')) : '') + ' · ' + esc(r.reportedBy || '') + ' <a class="btn xs ghost" href="api/p/imaging/' + esc(r.id) + '/pdf" target="_blank" rel="noopener">PDF</a>' }); });
    (s.er || []).forEach(function (v) { items.push({ at: v.arrivedAt, k: t('Emergency', 'आकस्मिक'), h: triBadge(v.triage) + ' <b>' + esc(v.erNo) + '</b> · ' + esc(v.mode) + (v.complaint ? ' · ' + esc(v.complaint) : '') + (v.outcome ? ' · ' + esc(v.outcome.type) : ' ' + chip(v.status)) + ' <a class="btn xs ghost" href="#/dashboard/er?v=' + esc(v.id) + '">' + esc(t('Open', 'खोल्नुहोस्')) + '</a>' }); });
    (s.admissions || []).forEach(function (x) {
      items.push({ at: x.admittedAt, k: t('Admission', 'भर्ना'), h: '<b>' + esc(x.ipNo) + '</b> · ' + esc(x.ward) + ' ' + esc(x.bedName) + ' · ' + x.days + ' ' + esc(t('days', 'दिन')) + ' ' + chip(x.status) + (x.provisionalDx ? '<div class="small">' + esc(x.provisionalDx) + '</div>' : '') + ' <a class="btn xs ghost" href="#/dashboard/ward?adm=' + esc(x.id) + '">' + esc(t('Open', 'खोल्नुहोस्')) + '</a>' });
      if (x.dischargedAt) items.push({ at: x.dischargedAt, k: t('Discharge', 'डिस्चार्ज'), h: '<b>' + esc(x.ipNo) + '</b> ' + chip(x.status) + ' · ' + esc(t('summary', 'सारांश')) + ' ' + esc(x.summary ? x.summary.status : x.summaryStatus || '—') + (x.summary && x.summary.finalDx ? '<div class="small">' + esc(x.summary.finalDx) + '</div>' : '') + (x.summaryPdf ? ' <a class="btn xs ghost" href="api/i/admissions/' + esc(x.id) + '/summary/pdf" target="_blank" rel="noopener">PDF</a>' : '') });
    });
    items.sort(function (x, y) { return String(y.at).localeCompare(String(x.at)); });
    D('<p><a class="btn xs ghost" href="#/dashboard/record">← ' + esc(t('Find another patient', 'अर्को बिरामी')) + '</a></p>' +
      '<div class="card p5hn"><div><h2 style="margin:0;font-size:1.3rem">' + esc(p.name) + ' <span class="small muted">' + esc(p.age + ' ' + (p.ageUnit || 'Y')) + ' / ' + esc(p.sex) + '</span>' + (p.provisional ? ' <span class="status pending">' + esc(t('provisional – details to complete at the counter', 'अस्थायी')) + '</span>' : '') + '</h2><div class="small muted">' + esc(p.hn) + (p.phone ? ' · ' + esc(p.phone) : '') + (p.address ? ' · ' + esc(p.address) : '') + '</div>' +
      '<div class="acts" style="margin-top:8px">' + (c.admit ? '<a class="btn xs" href="#/dashboard/ward?admit=' + esc(p.id) + '">' + icon('bed') + esc(t('Admit', 'भर्ना')) + '</a>' : '') + (c.link ? '<a class="btn xs ghost" href="#/dashboard/er?new=1&hp=' + esc(p.id) + '">' + esc(t('Emergency arrival', 'आकस्मिक आगमन')) + '</a><a class="btn xs ghost" href="counter.html#patient/' + esc(p.id) + '">' + esc(t('Counter desk', 'काउन्टर डेस्क')) + '</a>' : '') + '</div></div><div class="p5bc">' + BC.code39Svg(p.hn) + '</div></div>' +
      (c.link ? '<div class="card"><h3>' + esc(t('Website account', 'वेबसाइट खाता')) + '</h3>' + (p.accountId ? '<p style="margin:0">' + esc(t('Linked — the patient sees visits, bills, reports and discharge summaries in “My hospital record”.', 'जोडिएको छ ।')) + (c.unlink ? ' <button type="button" class="btn xs ghost" data-p5="unlink" data-id="' + esc(p.id) + '">' + esc(t('Unlink', 'छुटाउनुहोस्')) + '</button>' : '') + '</p>' :
        '<form class="p4row" data-p5form="link" data-id="' + esc(p.id) + '"><input name="email" type="email" maxlength="160" placeholder="' + esc(t('Patient’s account email', 'बिरामीको खाताको इमेल')) + '" required><button class="btn sm" type="submit">' + esc(t('Find account', 'खाता खोज्नुहोस्')) + '</button></form><div id="p5link" class="msg" role="status"></div>') + '</div>' : '') +
      (s.labNote ? '<p class="small muted">' + esc(s.labNote) + '</p>' : '') +
      '<div class="card"><h3>' + esc(t('Timeline', 'समयरेखा')) + ' (' + items.length + ')</h3>' + (items.length ? '<ol class="p5tl">' + items.map(function (x) { return '<li><div class="small muted">' + esc(when(x.at) || fmt(x.at)) + ' · <b>' + esc(x.k) + '</b></div><div>' + x.h + '</div></li>'; }).join('') + '</ol>' : '<p class="empty">' + esc(t('Nothing yet.', 'केही छैन ।')) + '</p>') + '</div>');
  }

  // ================================================== MY HOSPITAL RECORD
  TABS.myrecord = function () {
    api('GET', 'api/r/my').then(function (j) {
      if (!j.cards.length) return D(head(esc(t('My hospital record', 'मेरो अस्पताल रेकर्ड'))) + '<div class="card"><p>' + esc(t('Your hospital number is not linked to this account yet. Show this email address at the hospital counter and ask them to link your hospital record:', 'तपाईंको अस्पताल नम्बर यो खातासँग जोडिएको छैन । काउन्टरमा यो इमेल देखाउनुहोस्:')) + ' <b>' + esc(P.me.email) + '</b></p></div>' + labList(j.lab));
      D(head(esc(t('My hospital record', 'मेरो अस्पताल रेकर्ड'))) +
        (j.followUp ? '<div class="alert info"><b>' + esc(t('Next follow-up', 'अर्को फलोअप')) + ':</b> ' + esc(fmt(j.followUp.date)) + ' (' + esc(j.followUp.ipNo) + ')</div>' : '') +
        j.cards.map(function (c) {
          var p = c.patient, sums = c.admissions.filter(function (x) { return x.summary; });
          return '<div class="card p5hn"><div><span class="eyebrow">' + esc(t('Hospital number', 'अस्पताल नम्बर')) + '</span><h2 style="margin:0;font-size:1.5rem">' + esc(p.hn) + '</h2><div>' + esc(p.name) + ' · ' + esc(p.age + ' ' + (p.ageUnit || 'Y')) + ' / ' + esc(p.sex) + '</div><div class="small muted">' + esc(t('Show this at the counter. Registered', 'काउन्टरमा देखाउनुहोस् । दर्ता')) + ' ' + esc(fmt(p.createdAt)) + '</div></div><div class="p5bc">' + BC.code39Svg(p.hn) + '</div></div>' +
            '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px">' +
            '<div class="card"><h3>' + esc(t('Discharge summaries', 'डिस्चार्ज सारांश')) + '</h3>' + (sums.length ? sums.map(function (x) { return '<div class="item" style="padding:8px"><b>' + esc(x.ipNo) + '</b> · ' + esc(fmt(x.admittedAt)) + ' → ' + esc(fmt(x.dischargedAt)) + (x.doctorName ? ' · ' + esc(x.doctorName) : '') + (x.summary.followUp ? '<div class="small">' + esc(t('Follow-up', 'फलोअप')) + ': ' + esc(fmt(x.summary.followUpAd)) + '</div>' : '') + '<div class="acts"><a class="btn xs" href="api/i/admissions/' + esc(x.id) + '/summary/pdf" target="_blank" rel="noopener">' + icon('file') + 'PDF</a></div></div>'; }).join('') : '<p class="small muted">—</p>') +
            (c.admissions.filter(function (x) { return !x.summary; }).length ? '<p class="small muted">' + c.admissions.filter(function (x) { return !x.summary; }).map(function (x) { return esc(x.ipNo) + ' · ' + esc(x.status === 'admitted' ? t('admitted now', 'अहिले भर्ना') : x.status); }).join('<br>') + '</p>' : '') + '</div>' +
            '<div class="card"><h3>' + esc(c.imaging.some(function (r) { return r.kind && r.kind !== 'usg' && r.kind !== 'echo'; }) ? t('Scan and other reports', 'स्क्यान र अन्य रिपोर्ट') : t('USG / Echo reports', 'USG / इको रिपोर्ट')) + '</h3>' + (c.imaging.length ? c.imaging.map(function (r) { return '<div class="p4batch"><span>' + (r.kindName && r.kind !== 'usg' && r.kind !== 'echo' ? esc(r.kindName) + ': ' : '') + esc(r.title) + ' · ' + esc(fmt(r.date)) + '</span><a class="btn xs ghost" href="api/r/imaging/' + esc(r.id) + '/pdf" target="_blank" rel="noopener">PDF</a></div>'; }).join('') : '<p class="small muted">—</p>') + '</div>' +
            '<div class="card"><h3>' + esc(t('Bills', 'बिल')) + '</h3>' + (c.bills.length ? c.bills.map(function (b) { return '<div class="p4batch"><span>' + esc(b.no) + ' · ' + esc(fmt(b.date)) + ' · ' + esc(rs(b.total)) + (b.due > 0 && b.status !== 'cancelled' ? ' · <b style="color:#9b1c1c">' + esc(t('due', 'बाँकी')) + ' ' + esc(rs(b.due)) + '</b>' : '') + '</span><a class="btn xs ghost" href="api/b/bills/' + esc(b.id) + '/pdf" target="_blank" rel="noopener">PDF</a></div>'; }).join('') : '<p class="small muted">—</p>') + '</div>' +
            '<div class="card"><h3>' + esc(t('Visits', 'भेट')) + '</h3>' + (c.visits.length ? c.visits.slice(0, 30).map(function (v) { return '<div class="p4batch"><span>' + esc(fmt(v.date)) + '</span><span>' + esc(v.doctorName || v.service) + '</span></div>'; }).join('') : '<p class="small muted">—</p>') +
            (c.er.length ? '<h3 style="margin-top:10px">' + esc(t('Emergency', 'आकस्मिक')) + '</h3>' + c.er.map(function (v) { return '<div class="p4batch"><span>' + esc(fmt(v.arrivedAt)) + ' · ' + esc(v.erNo) + '</span><span>' + esc(v.outcome ? v.outcome.type : v.status) + '</span></div>'; }).join('') : '') + '</div></div>';
        }).join('') + labList(j.lab));
    }).catch(fail);
  };
  function labList(list) { return '<div class="card"><h3>' + esc(t('Lab reports', 'ल्याब रिपोर्ट')) + '</h3>' + (list.length ? list.map(function (r) { return '<div class="p4batch"><span>' + esc(r.title) + ' · ' + esc(fmt(r.date)) + '</span><a class="btn xs ghost" href="' + esc(r.pdfUrl || 'api/p/reports/' + r.id + '/pdf') + '" target="_blank" rel="noopener">PDF</a></div>'; }).join('') : '<p class="small muted">—</p>') + '</div>'; }

  // ========================================================= ACTIVITY LOG
  TABS.activity = function () {
    var sub = nav(A.view, [['log', t('Activity log', 'गतिविधि लग')], ['backup', t('Backups', 'ब्याकअप')]], '#/dashboard/activity?v=');
    A.view = q().v === 'backup' || (P.host && P.host.id === 'backups') ? 'backup' : 'log';
    sub = nav(A.view, [['log', t('Activity log', 'गतिविधि लग')], ['backup', t('Backups', 'ब्याकअप')]], '#/dashboard/activity?v=');
    if (A.view === 'backup') return api('GET', 'api/admin2/backups').then(function (j) {
      D(head(esc(t('Backups', 'ब्याकअप'))) + sub + '<div class="alert warn">' + esc(t('A backup holds every patient’s data and the password hashes of all accounts. Store it only on a computer or drive the hospital controls, never share it, and delete old copies safely.', 'ब्याकअपमा सबै बिरामीको विवरण र पासवर्ड ह्यास हुन्छ । सुरक्षित राख्नुहोस्, कसैलाई नदिनुहोस् ।')) + '</div>' +
        '<div class="card"><p>' + esc(t('One file (.tar.gz) with all data files, the doctors’ OPD cards and a list of private files. Website photos are not included.', 'सबै डाटा फाइल, OPD कार्ड र निजी फाइलको सूची ।')) + '</p><p><a class="btn" href="api/admin2/backup" download>' + icon('file') + esc(t('Download a backup now', 'अहिले ब्याकअप डाउनलोड')) + '</a> <button type="button" class="btn ghost" data-p5="snap">' + esc(t('Make today’s snapshot now', 'आजको स्न्यापसट बनाउनुहोस्')) + '</button></p>' +
        '<p class="small muted">' + esc(t('A snapshot is also made every night after 2 am (Nepal time); the last 7 are kept. They are on the same server disk (the Railway volume) as the data, so download a copy to another place regularly — at least once a week.', 'हरेक रात २ बजेपछि स्न्यापसट बन्छ; पछिल्ला ७ राखिन्छ । ती डाटाकै डिस्कमा हुन्छन्, त्यसैले नियमित रूपमा अर्को ठाउँमा डाउनलोड गर्नुहोस् ।')) + '</p></div>' +
        '<div class="card"><h3>' + esc(t('Snapshots on the server', 'सर्भरमा स्न्यापसट')) + '</h3>' + (j.list.length ? '<div class="table-wrap"><table><tbody>' + j.list.map(function (s) { return '<tr><td>' + esc(s.name) + '</td><td>' + esc((s.size / 1024).toFixed(0)) + ' KB</td><td class="small">' + esc(when(s.at)) + '</td><td><a class="btn xs ghost" href="api/admin2/backups/' + encodeURIComponent(s.name) + '" download>' + esc(t('Download', 'डाउनलोड')) + '</a></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">' + esc(t('None yet.', 'छैन ।')) + '</p>') + '</div>');
    }).catch(fail);
    api('GET', 'api/admin2/audit?limit=400&source=' + encodeURIComponent(A.source) + '&q=' + encodeURIComponent(A.q)).then(function (j) {
      D(head(esc(t('Activity log', 'गतिविधि लग'))) + sub + '<p class="small muted">' + esc(t('Who did what and when: the counter desk, billing, pharmacy, ward, Emergency, backups and every doctor’s OPD. The newest first; only the recent part of each log is read.', 'कसले के र कहिले गर्‍यो ।')) + '</p>' +
        '<div class="filters" style="grid-template-columns:minmax(0,1fr) minmax(0,2fr)"><select data-p5c="asrc" aria-label="Source">' + opt('', t('All logs', 'सबै')) + opt('opd', t('All OPD logs', 'सबै OPD'), A.source) + j.sources.map(function (s) { return opt(s.id, s.name, A.source); }).join('') + '</select><input type="search" data-p5c="aq" value="' + esc(A.q) + '" placeholder="' + esc(t('Search who / what / id', 'खोज्नुहोस्')) + '"></div>' +
        '<p class="small muted">' + j.rows.length + ' / ' + j.total + '</p><div class="table-wrap"><table class="p5log"><thead><tr><th>' + esc(t('When', 'कहिले')) + '</th><th>' + esc(t('Where', 'कहाँ')) + '</th><th>' + esc(t('Who', 'को')) + '</th><th>' + esc(t('What', 'के')) + '</th><th>ID</th></tr></thead><tbody>' +
        j.rows.map(function (r) { return '<tr><td class="small">' + esc(when(r.at)) + '</td><td class="small">' + esc(r.sourceName) + '</td><td class="small">' + esc(r.who) + '</td><td><b>' + esc(r.action) + '</b></td><td class="small">' + esc(r.id) + '</td></tr>'; }).join('') + '</tbody></table></div>');
      var qi = $('[data-p5c=aq]'); if (A.focus && qi) { A.focus = false; qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }).catch(fail);
  };

  // ============================================================ events
  function reloadAdm() { admission(W.id, W.sub); }
  function entryOf(kind, id) { var j = W.data; var list = kind === 'notes' ? j.notes : kind === 'vitals' ? j.vitals : kind === 'mar' ? j.mar : []; return list.filter(function (x) { return x.id === id; })[0]; }
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-p5]'); if (!el) return;
    var a = el.getAttribute('data-p5'), id = el.getAttribute('data-id');
    if (a === 'starter') api('POST', 'api/i/beds/starter', {}).then(function () { toast(t('Beds created', 'बेड बनाइयो')); board(); }).catch(function (er) { toast(er.message); });
    else if (a === 'bed-save') {
      var tr = el.closest('tr'), b = {}; $$('[name]', tr).forEach(function (x) { b[x.name] = x.type === 'checkbox' ? x.checked : x.value; });
      api('PATCH', 'api/i/beds/' + encodeURIComponent(tr.getAttribute('data-bid')), b).then(function () { toast(t('Saved', 'सेभ भयो')); }).catch(function (er) { toast(er.message); });
    }
    else if (a === 'admpick') go('#/dashboard/ward?admit=' + encodeURIComponent(id) + (q().er ? '&er=' + encodeURIComponent(q().er) : '') + (q().bed ? '&bed=' + encodeURIComponent(q().bed) : ''));
    else if (a === 'erpick') go('#/dashboard/er?new=1&hp=' + encodeURIComponent(id));
    else if (a === 'recpick') go('#/dashboard/record?hp=' + encodeURIComponent(id));
    else if (a === 'print-face') printDoc(facePrint(), 'size:A4;margin:0', 'Face sheet ' + W.data.admission.ipNo);
    else if (a === 'print-band') printDoc(bandPrint(), 'size:250mm 25mm;margin:0', 'Wristband ' + W.data.admission.ipNo);
    else if (a === 'print-vitals') printDoc(vitalsPrint(), 'size:A4 landscape;margin:0', 'Vitals ' + W.data.admission.ipNo);
    else if (a === 'nf') { W.nf = el.getAttribute('data-v'); drawAdmission(); }
    else if (a === 'correct') { W.correct = { kind: el.getAttribute('data-kind'), e: entryOf(el.getAttribute('data-kind'), id) }; drawAdmission(); window.scrollTo(0, 0); }
    else if (a === 'uncorrect') { W.correct = null; if (E.v && TABS.er && q().v) erVisit(q().v); else drawAdmission(); }
    else if (a === 'strike') {
      var reason = prompt(t('Why was this entered in error? (The entry stays, struck through.)', 'किन गल्ती भयो? (प्रविष्टि काटिएर रहन्छ)')); if (!reason) return;
      api('POST', 'api/i/entries/' + el.getAttribute('data-kind') + '/' + encodeURIComponent(id) + '/strike', { reason: reason }).then(reloadAdm).catch(function (er) { toast(er.message); });
    }
    else if (a === 'ostop') { var why = prompt(t('Reason for stopping (optional)', 'रोक्नुको कारण')); if (why === null) return; api('POST', 'api/i/orders/' + encodeURIComponent(id) + '/stop', { reason: why }).then(reloadAdm).catch(function (er) { toast(er.message); }); }
    else if (a === 'ochange') { W.change = W.data.orders.filter(function (o) { return o.id === id; })[0]; drawAdmission(); window.scrollTo(0, 0); }
    else if (a === 'unchange') { W.change = null; drawAdmission(); }
    else if (a === 'dose') {
      var o = W.data.doses.filter(function (x) { return x.orderId === el.getAttribute('data-oid'); })[0];
      W.mar = { orderId: o.orderId, slot: el.getAttribute('data-slot') || '', label: [o.drug, o.dose, o.route].filter(Boolean).join(' ') }; drawAdmission();
    }
    else if (a === 'marfix') {
      var m = entryOf('mar', id), od = W.data.doses.filter(function (x) { return x.orderId === m.orderId; })[0] || {};
      W.mar = { orderId: m.orderId, slot: m.slot || '', corrects: m.id, status: m.status, label: t('Correct', 'सच्याउनुहोस्') + ': ' + (od.drug || '') }; drawAdmission();
    }
    else if (a === 'unmar') { W.mar = null; drawAdmission(); }
    else if (a === 'ppick') {
      var it = (W.prices || []).filter(function (x) { return x.id === id; })[0], f = el.getAttribute('data-for');
      if (f === 'er') { E.items.push({ priceId: it.id, name: it.name, category: it.category, price: it.price, qty: 1, rate: it.price }); erVisit(q().v); }
      else { W.pick = { 'for': f, item: it }; drawAdmission(); var qx = $('[data-p5form=charge] [name=qty]'); if (qx) qx.focus(); }
    }
    else if (a === 'punpick') { W.pick = null; drawAdmission(); }
    else if (a === 'chcancel') { var r2 = prompt(t('Reason for cancelling this charge', 'शुल्क रद्दको कारण')); if (!r2) return; api('POST', 'api/i/charges/' + encodeURIComponent(id) + '/cancel', { reason: r2 }).then(reloadAdm).catch(function (er) { toast(er.message); }); }
    else if (a === 'freceipt') api('GET', 'api/b/bills/' + encodeURIComponent(id)).then(function (j) { if (X.printReceipt) X.printReceipt(j.bill); }).catch(function (er) { toast(er.message); });
    else if (a === 'amend-on') { W.amend = true; drawAdmission(); }
    else if (a === 'amend-off') { W.amend = false; drawAdmission(); }
    else if (a === 'er-reload') erBoard();
    else if (a === 'triage') api('POST', 'api/e/visits/' + encodeURIComponent(q().v) + '/triage', { cat: el.getAttribute('data-v') }).then(function () { erVisit(q().v); }).catch(function (er) { toast(er.message); });
    else if (a === 'ercorrect') { W.correct = { kind: 'er', e: (E.v.notes || []).filter(function (n) { return n.id === id; })[0] }; erVisit(q().v); }
    else if (a === 'erirm') { E.items.splice(+el.getAttribute('data-i'), 1); erVisit(q().v); }
    else if (a === 'unlink') { if (!confirm(t('Unlink the website account? The patient will no longer see this record.', 'खाता छुटाउने?'))) return; api('POST', 'api/r/patients/' + encodeURIComponent(id) + '/unlink', {}).then(function () { TABS.record(); }).catch(function (er) { toast(er.message); }); }
    else if (a === 'link-confirm') api('POST', 'api/r/patients/' + encodeURIComponent(id) + '/link', { email: el.getAttribute('data-email'), confirm: true }).then(function () { toast(t('Account linked', 'खाता जोडियो')); TABS.record(); }).catch(function (er) { toast(er.message); });
    else if (a === 'snap') { el.disabled = true; api('POST', 'api/admin2/backups/run', {}).then(function () { toast(t('Snapshot made', 'स्न्यापसट बन्यो')); TABS.activity(); }).catch(function (er) { el.disabled = false; toast(er.message); }); }
  });
  var aT = null;
  document.addEventListener('input', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p5c'); if (!c) return;
    if (c === 'admq') patientSearch(e.target.value, '#p5admres', 'admpick');
    else if (c === 'erq') patientSearch(e.target.value, '#p5erres', 'erpick');
    else if (c === 'recq') patientSearch(e.target.value, '#p5recres', 'recpick');
    else if (c === 'psearch') sugs(e.target.getAttribute('data-for'), e.target.value);
    else if (c === 'erqty' || c === 'errate') { var it = E.items[+e.target.getAttribute('data-i')]; if (it) it[c === 'erqty' ? 'qty' : 'rate'] = e.target.value; }
    else if (c === 'aq') { A.q = e.target.value; clearTimeout(aT); aT = setTimeout(function () { A.focus = true; TABS.activity(); }, 400); }
  });
  document.addEventListener('change', function (e) {
    var c = e.target.getAttribute && e.target.getAttribute('data-p5c'); if (!c) return;
    if (c === 'ntype') { var f = e.target.closest('form'); $$('[data-ntype]', f).forEach(function (x) { x.hidden = x.getAttribute('data-ntype') !== e.target.value; }); }
    else if (c === 'otype') { var fo = e.target.closest('form'), med = e.target.value === 'medicine' || e.target.value === 'iv'; $('[data-omed]', fo).hidden = !med; }
    else if (c === 'stype') { var fs = e.target.closest('form'); $$('[data-stype]', fs).forEach(function (x) { x.hidden = x.getAttribute('data-stype').split(' ').indexOf(e.target.value) < 0; }); }
    else if (c === 'asrc') { A.source = e.target.value; TABS.activity(); }
  });
  var lastDo = null;
  document.addEventListener('click', function (e) { var b = e.target.closest('button[type=submit][data-do]'); lastDo = b ? b.getAttribute('data-do') : lastDo; }, true);
  document.addEventListener('submit', function (e) {
    var form = e.target, k = form.getAttribute('data-p5form'); if (!k) return;
    e.preventDefault();
    var b = fd(form), bad = msgErr(form), adm = W.id, btn = $('button[type=submit]', form);
    var done = function (fn) { return function (j) { if (btn) btn.disabled = false; fn(j); }; };
    var fail2 = function (er) { if (btn) btn.disabled = false; bad(er); };
    if (btn) btn.disabled = true;
    var corrects = form.getAttribute('data-corrects');
    if (corrects) b.corrects = corrects;
    if (k === 'bed-add') api('POST', 'api/i/beds', b).then(done(function () { toast(t('Bed added', 'बेड थपियो')); bedsPage(); })).catch(fail2);
    else if (k === 'admit') {
      var hpEl = $('[data-hp]', form);
      if (!hpEl) { if (btn) btn.disabled = false; return bad(new Error(t('Choose the patient first', 'पहिले बिरामी छान्नुहोस्'))); }
      var body = { hpatientId: hpEl.getAttribute('data-hp'), bedId: b.bedId, doctorId: b.doctorId, source: b.source, allergies: b.allergies, provisionalDx: b.provisionalDx, reason: b.reason, guardian: { name: b.g_name, relation: b.g_relation, phone: b.g_phone }, erVisitId: form.getAttribute('data-er') || undefined };
      api('POST', 'api/i/admissions', body).then(done(function (j) { toast(t('Admitted', 'भर्ना भयो') + ' · ' + j.admission.ipNo); location.hash = '#/dashboard/ward?adm=' + j.admission.id; })).catch(fail2);
    }
    else if (k === 'transfer') api('POST', 'api/i/admissions/' + adm + '/transfer', b).then(done(function () { toast(t('Transferred', 'सारियो')); reloadAdm(); })).catch(function (er) { if (btn) btn.disabled = false; var m = $('#p5trmsg'); if (m) m.innerHTML = '<span class="err">' + esc(er.message) + '</span>'; });
    else if (k === 'adm-edit') api('PATCH', 'api/i/admissions/' + adm, { doctorId: b.doctorId, allergies: b.allergies, provisionalDx: b.provisionalDx, guardian: { name: b.g_name, relation: b.g_relation, phone: b.g_phone } }).then(done(function () { toast(t('Saved', 'सेभ भयो')); reloadAdm(); })).catch(fail2);
    else if (k === 'note') api('POST', 'api/i/admissions/' + adm + '/notes', b).then(done(function () { W.correct = null; toast(t('Note saved', 'नोट सेभ भयो')); reloadAdm(); })).catch(fail2);
    else if (k === 'vitals') api('POST', 'api/i/admissions/' + adm + '/vitals', b).then(done(function (j) { W.correct = null; toast('NEWS ' + j.entry.news.score); reloadAdm(); })).catch(fail2);
    else if (k === 'order') {
      var ch = form.getAttribute('data-change');
      api('POST', 'api/i/admissions/' + adm + '/orders', b).then(function () { return ch ? api('POST', 'api/i/orders/' + ch + '/stop', { reason: 'changed' }) : null; }).then(done(function () { W.change = null; toast(t('Order saved', 'अर्डर सेभ भयो')); reloadAdm(); })).catch(fail2);
    }
    else if (k === 'mar') {
      var m = W.mar, mb = { orderId: m.orderId, slot: m.slot || undefined, status: b.status, at: b.at, reason: b.reason, dose: b.dose };
      if (m.corrects) mb.corrects = m.corrects;
      api('POST', 'api/i/admissions/' + adm + '/mar', mb).then(done(function () { W.mar = null; toast(t('Recorded', 'लेखियो')); reloadAdm(); })).catch(fail2);
    }
    else if (k === 'charge') {
      var it = W.pick && W.pick.item;
      api('POST', 'api/i/admissions/' + adm + '/charges', { priceId: it.id, qty: b.qty, rate: b.rate, doctorId: b.doctorId || undefined }).then(done(function () { W.pick = null; toast(t('Charge added', 'शुल्क थपियो')); reloadAdm(); })).catch(fail2);
    }
    else if (k === 'advance') api('POST', 'api/i/admissions/' + adm + '/advance', b).then(done(function (j) { toast(t('Deposit saved', 'धरौटी सेभ भयो') + ' · ' + j.bill.no); if (X.printReceipt) X.printReceipt(j.bill); reloadAdm(); })).catch(fail2);
    else if (k === 'final') {
      var pays = b.amount ? [{ amount: b.amount, mode: b.mode, ref: b.ref }] : [];
      api('POST', 'api/i/admissions/' + adm + '/final-bill', { payments: pays, discount: b.discount, discountReason: b.discountReason }).then(done(function (j) { toast(t('Final bill', 'अन्तिम बिल') + ' ' + j.bill.no); if (X.printReceipt) X.printReceipt(j.bill); reloadAdm(); })).catch(fail2);
    }
    else if (k === 'summary') {
      var act = (e.submitter && e.submitter.getAttribute('data-do')) || lastDo || 'save';
      $$('select[disabled]', form).forEach(function (x) { delete b[x.name]; });
      if (act === 'final' && !confirm(t('Finalise the discharge summary? This discharges the patient and frees the bed. After this it can only be changed as an amendment with a reason.', 'अन्तिम गर्ने? यसले बिरामी डिस्चार्ज गर्छ र बेड खाली हुन्छ ।'))) { if (btn) btn.disabled = false; return; }
      var path = 'api/i/admissions/' + adm + '/summary' + (act === 'final' ? '/final' : act === 'amend' ? '/amend' : '');
      api(act === 'save' ? 'PUT' : 'POST', path, b).then(done(function () { W.amend = false; toast(act === 'final' ? t('Discharged', 'डिस्चार्ज भयो') : act === 'amend' ? t('Amendment saved', 'संशोधन सेभ भयो') : t('Draft saved', 'ड्राफ्ट सेभ भयो')); reloadAdm(); })).catch(fail2);
    }
    else if (k === 'er-new') {
      var hp = $('[data-hp]', form), eb = { mode: b.mode, complaint: b.complaint, triage: b.triage };
      if (hp) eb.hpatientId = hp.getAttribute('data-hp'); else eb.quick = { name: b.qname, sex: b.qsex, age: b.qage, phone: b.qphone };
      api('POST', 'api/e/visits', eb).then(done(function (j) { toast(j.visit.erNo); location.hash = '#/dashboard/er?v=' + j.visit.id; })).catch(fail2);
    }
    else if (k === 'er-vitals') api('POST', 'api/e/visits/' + q().v + '/vitals', b).then(done(function () { erVisit(q().v); })).catch(fail2);
    else if (k === 'er-note') api('POST', 'api/e/visits/' + q().v + '/notes', b).then(done(function () { W.correct = null; erVisit(q().v); })).catch(fail2);
    else if (k === 'er-mlc') api('POST', 'api/e/visits/' + q().v + '/mlc', { yes: b.yes, police: b.police, details: b.details }).then(done(function () { toast(t('Saved', 'सेभ भयो')); erVisit(q().v); })).catch(fail2);
    else if (k === 'er-outcome') { if (!confirm(t('Close this Emergency visit?', 'भेट बन्द गर्ने?'))) { if (btn) btn.disabled = false; return; } api('POST', 'api/e/visits/' + q().v + '/outcome', b).then(done(function () { erVisit(q().v); })).catch(fail2); }
    else if (k === 'er-bill') {
      if (!E.items.length) { if (btn) btn.disabled = false; return bad(new Error(t('Add at least one item', 'कम्तीमा एउटा थप्नुहोस्'))); }
      api('POST', 'api/e/visits/' + q().v + '/bill', { items: E.items.map(function (x) { return { priceId: x.priceId, name: x.name, category: x.category, qty: x.qty, rate: x.price != null ? x.price : x.rate }; }), payments: b.amount ? [{ amount: b.amount, mode: b.mode, ref: b.ref }] : [] })
        .then(done(function (j) { E.items = []; toast(j.bill.no); if (X.printReceipt) X.printReceipt(j.bill); erVisit(q().v); })).catch(fail2);
    }
    else if (k === 'link') {
      var pid = form.getAttribute('data-id');
      api('POST', 'api/r/patients/' + encodeURIComponent(pid) + '/link', { email: b.email }).then(done(function (j) {
        var x = j.account; $('#p5link').innerHTML = '<div class="alert info" style="margin-top:8px">' + esc(t('Account found', 'खाता भेटियो')) + ': <b>' + esc(x.name || '—') + '</b> · ' + esc(x.email) + (x.age ? ' · ' + esc(x.age) + ' ' + esc(t('yrs', 'वर्ष')) : '') + (x.gender ? ' · ' + esc(x.gender) : '') + '. ' + esc(t('Is this the same person?', 'यही व्यक्ति हो?')) + ' <button type="button" class="btn xs" data-p5="link-confirm" data-id="' + esc(pid) + '" data-email="' + esc(x.email) + '">' + esc(t('Yes, link', 'हो, जोड्नुहोस्')) + '</button></div>';
      })).catch(function (er) { if (btn) btn.disabled = false; $('#p5link').innerHTML = '<span class="err">' + esc(er.message) + '</span>'; });
    }
    else if (btn) btn.disabled = false;
  });
  // leaving an admission: drop the half-done helpers
  window.addEventListener('hashchange', function () { if (!/[?&](adm|v)=/.test(location.hash)) { W.correct = null; W.change = null; W.mar = null; W.pick = null; W.amend = false; } });
  // This is the last dashboard script. On a slow connection the dashboard can be drawn before it has loaded (the
  // account and content arrive first); a tab it adds was then unknown and the Overview was shown instead. Draw again.
  var r0 = N.parseHash && N.parseHash();
  if (r0 && r0.page === 'dashboard' && P.loaded && P.me && r0.id && r0.id !== P.tab && N.renderPage && document.getElementById('main')) N.renderPage(false);
}());
