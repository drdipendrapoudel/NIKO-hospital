/* NIKO Hospital — the dashboard's areas (one registry). Every dashboard tab (the ids made by tabsFor() in portal.js and
   N.portalTabs in portal2–9.js / help.js) belongs to exactly one area here, either as a screen (tabs) or as a group of
   the area's Settings (settings[].tab). The grouped dashboard (dash.js) draws the home tiles, the side navigation, the
   area tabs and each area's Settings from this list; test/dash-areas.test.js checks that no tab and no feature switch
   (lib/features.js) is left out. A tab missing here still shows (under "Other"), so nothing is ever lost.
   Settings groups:  tab   — a whole existing tab shown as a group (#/dashboard/<tab> opens it here)
                     host  — a part of an existing tab (X.SETTINGS[host] in portal4–7.js draws it)
                     links — rows that open a screen elsewhere (lab portal, website editor, another area)
                     own   — drawn by dash.js (email status, install app)
   who: any | mgr (Director, owner, management) | boss (Director, owner) | labadmin (boss or lab admin) | desk.
   The server decides who may change what; `who` only keeps a group out of sight of people it would refuse.
   features: switches shown in the area's Settings ("Switches" group, Director / owner); featureGroups: every switch of
   that lib/features.js group not named by another area. Used in the browser (window.NikoDashAreas) and in Node. */
(function (root) {
  'use strict';
  function L(en, ne) { return { en: en, ne: ne }; }
  var AREAS = [
    { id: 'today', icon: 'bell', title: L('Today', 'आज'), desc: L('Messages, approvals, payments to check, requests and the day’s figures', 'सन्देश, स्वीकृति, भुक्तानी जाँच, अनुरोध र आजको तथ्यांक'),
      tabs: ['', 'notes', 'hospital', 'approvals', 'payments', 'requests', 'send'], badge: ['approvals', 'paymentsToCheck', 'unread', 'requestsOpen'],
      features: ['hospitaltoday'], settings: [] },
    { id: 'desk', icon: 'users', title: L('Front desk', 'काउन्टर'), desc: L('Counter desk, patient record and the waiting-hall screens', 'काउन्टर डेस्क, बिरामीको रेकर्ड र प्रतीक्षा स्क्रिन'),
      tabs: ['counter', 'record', 'myrecord'], badge: ['deskWaiting'],
      features: ['counter', 'stickers', 'queue', 'record', 'typeahead'],
      settings: [
        { id: 'queue', tab: 'queue', title: L('Waiting-hall screens', 'प्रतीक्षा स्क्रिन'), desc: L('Screen links (keys) for the TVs, initials, chime and spoken tokens', 'टिभीका लिङ्क, नामको अक्षर, घण्टी र बोल्ने टोकन') },
        { id: 'printing', who: 'desk', title: L('File stickers & printing', 'फाइल स्टिकर र प्रिन्ट'), desc: L('Sticker size and copies are chosen at the counter and kept on each computer', 'स्टिकरको साइज र प्रति काउन्टरमै छानिन्छ'),
          links: [['counter.html#register', L('Open the counter desk: sticker size, copies, front sheet', 'काउन्टर डेस्क: स्टिकर साइज, प्रति, फ्रन्ट सिट'), L('Under the registration form: “Sticker size” and “Copies”. Each computer remembers its own choice.', 'दर्ता फारमको तल “Sticker size” र “Copies” । हरेक कम्प्युटरले आफ्नै छनोट सम्झन्छ ।'), 'stickers']] },
        { id: 'fees', who: 'mgr', title: L('Consultation fees', 'परामर्श शुल्क'), desc: L('New, follow-up and emergency fees come from the price list', 'नयाँ, फलोअप र आकस्मिक शुल्क मूल्य सूचीबाट आउँछ'),
          links: [['#/dashboard/area/money/settings/prices', L('Price list (category Consultation)', 'मूल्य सूची (Consultation)'), L('Money → Settings → Price list. The counter uses these rates.', 'पैसा → सेटिङ → मूल्य सूची । काउन्टरले यही दर प्रयोग गर्छ ।'), 'pricelist']] },
      ] },
    { id: 'doctors', icon: 'stethoscope', title: L('Doctors & OPD', 'डाक्टर र OPD'), desc: L('OPD cards, video consultations, doctors’ schedules and certificates', 'OPD कार्ड, भिडियो परामर्श, डाक्टरको तालिका र प्रमाणपत्र'),
      tabs: ['opd', 'consults', 'doctors', 'monitor', 'certs', 'schedule', 'profile'], badge: ['consultsToday'],
      features: ['opd', 'consult', 'certs'], settings: [] },
    { id: 'ward', icon: 'bed', title: L('Ward, Emergency & OT', 'वार्ड, आकस्मिक र OT'), desc: L('Beds and admissions, nursing chart, Emergency register, theatre list', 'बेड र भर्ना, नर्सिङ चार्ट, आकस्मिक दर्ता, शल्यक्रिया तालिका'),
      tabs: ['ward', 'er', 'ot'], badge: ['ipOverdue', 'ipNews5', 'erRed', 'erUntriaged'],
      features: ['ward', 'nursing', 'er', 'ot'],
      settings: [
        { id: 'beds', host: 'beds', who: 'mgr', title: L('Beds & wards', 'बेड र वार्ड'), desc: L('Add, rename or close beds; ward names; the bed rate from the price list', 'बेड थप्ने, नाम फेर्ने वा बन्द गर्ने; वार्ड; बेडको दर') },
      ] },
    { id: 'reports', icon: 'scan', title: L('Reports & imaging', 'रिपोर्ट र इमेजिङ'), desc: L('USG, Echo and other reports; report formats and who writes them', 'USG, इको र अन्य रिपोर्ट; रिपोर्ट ढाँचा'),
      tabs: ['imaging', 'reports'], badge: ['imagingDrafts'],
      features: ['imaging', 'reportFormats'],
      settings: [
        { id: 'reportformats', tab: 'reportformats', title: L('Report formats & kinds', 'रिपोर्ट ढाँचा र प्रकार'), desc: L('Kinds of report (X-ray, ECG …), your own formats, built-in formats; who may write each kind is set in People & access', 'रिपोर्टका प्रकार, आफ्नै ढाँचा; कसले लेख्ने भन्ने व्यक्ति तथा पहुँचमा') },
      ] },
    { id: 'lab', icon: 'flask', title: L('Lab', 'ल्याब'), desc: L('Website lab bookings and the lab portal', 'वेबसाइटका ल्याब बुकिङ र ल्याब पोर्टल'),
      tabs: ['lab', 'labportal'], badge: ['lisCritical', 'labUnmatched', 'lisOverdue'],
      features: ['labhome'], featureGroups: ['lab'],
      settings: [
        { id: 'labsetup', who: 'labadmin', title: L('Lab portal setup', 'ल्याब पोर्टल सेटअप'), desc: L('Tests and ranges, packages, signatures, print designs, permissions, messages (open in the lab portal)', 'टेस्ट, प्याकेज, हस्ताक्षर, प्रिन्ट डिजाइन, अनुमति, सन्देश'),
          links: [
            ['lab.html#masters/tests', L('Test setup', 'टेस्ट सेटअप'), L('Tests, parameters, units, reference ranges, formulas', 'टेस्ट, प्यारामिटर, एकाइ, दायरा, सूत्र')],
            ['lab.html#masters/lists', L('Test groups & lists', 'टेस्ट समूह र सूची'), L('Departments, sample types, groups', 'विभाग, नमुना, समूह')],
            ['lab.html#masters/panels', L('Test packages', 'टेस्ट प्याकेज'), L('Profiles and packages', 'प्रोफाइल र प्याकेज')],
            ['lab.html#masters/signatories', L('Signatures on reports', 'रिपोर्टमा हस्ताक्षर'), L('Lab staff printed on reports', 'रिपोर्टमा छापिने कर्मचारी')],
            ['lab.html#masters/doctors', L('Referring doctors', 'रेफर गर्ने डाक्टर'), L('The doctors list of the lab', 'ल्याबको डाक्टर सूची')],
            ['lab.html#masters/settings', L('Report settings', 'रिपोर्ट सेटिङ'), L('Numbering, report footer and defaults', 'नम्बर, फुटर र पूर्वनिर्धारित')],
            ['lab.html#designs', L('Print designs', 'प्रिन्ट डिजाइन'), L('Letterhead or the pre-printed pad, margins', 'लेटरहेड वा प्याड, मार्जिन'), 'labPad'],
            ['lab.html#findings', L('Finding templates', 'फाइन्डिङ टेम्प्लेट'), L('Ready texts per test', 'टेस्ट अनुसार तयार पाठ'), 'labFindings'],
            ['lab.html#settings2', L('Messages & report layout', 'सन्देश र रिपोर्ट लेआउट'), L('Email / WhatsApp options and the report layout', 'इमेल / व्हाट्सएप र लेआउट'), 'labSettings'],
            ['lab.html#perms', L('Permissions', 'अनुमति'), L('Who in the lab may do what', 'ल्याबमा कसले के गर्ने'), 'labPerms'],
            ['lab.html#analyzers', L('Analyzers (LIS mapping)', 'एनालाइजर'), L('Machines and code maps', 'मेसिन र कोड'), 'labAnalyzers'],
            ['lab.html#qc', L('QC & logs', 'QC र लग'), L('QC rules, temperature and incident logs', 'QC, तापक्रम र घटना लग'), 'labQc'],
            ['lab.html#stock', L('Reagents & equipment', 'रिएजेन्ट र उपकरण'), L('Lots, expiry, maintenance', 'लट, म्याद, मर्मत'), 'labStock'],
            ['lab.html#mmsetup', L('Test setup from MediMaster', 'MediMaster बाट टेस्ट सेटअप'), L('Preview and carry over MediMaster’s tests', 'MediMaster का टेस्ट हेर्ने र ल्याउने'), 'labMasterImport'],
          ] },
      ] },
    { id: 'pharmacy', icon: 'pill', title: L('Pharmacy', 'फार्मेसी'), desc: L('Medicine stock, dispensing, purchases and returns', 'औषधि स्टक, वितरण, खरिद र फिर्ता'),
      tabs: ['pharmacy'], badge: ['phLow', 'phExpired'], features: ['pharmacy'], settings: [] },
    { id: 'money', icon: 'gauge', title: L('Money', 'पैसा'), desc: L('Bills, dues, day summary, price list and doctor share', 'बिल, बाँकी, दिनको सारांश, मूल्य सूची र डाक्टर सेयर'),
      tabs: ['billing', 'share', 'bills'], badge: [],
      features: ['billing', 'pricelist', 'share'],
      settings: [
        { id: 'prices', host: 'prices', who: 'mgr', title: L('Price list', 'मूल्य सूची'), desc: L('Every service and its rate; upload or download as CSV', 'हरेक सेवा र दर; CSV अपलोड / डाउनलोड'), feature: 'pricelist' },
        { id: 'sharerules', host: 'sharerules', who: 'mgr', title: L('Doctor share rules', 'डाक्टर सेयर नियम'), desc: L('Each doctor’s share by category, from a date', 'मिति देखि हरेक डाक्टरको सेयर'), feature: 'share' },
      ] },
    { id: 'staff', icon: 'users', title: L('Staff', 'कर्मचारी'), desc: L('People & access, staff accounts, leave, duty roster, attendance, directory', 'व्यक्ति तथा पहुँच, खाता, बिदा, रोस्टर, हाजिरी, डाइरेक्टरी'),
      tabs: ['people', 'hr'], badge: [],
      features: ['hr', 'leave', 'roster', 'attendance', 'passkeys', 'signupStaff'],
      settings: [
        { id: 'hrsettings', host: 'hrsettings', who: 'mgr', title: L('Shifts, leave days & holidays', 'सिफ्ट, बिदा र सार्वजनिक बिदा'), desc: L('Shift times and grace minutes, leave days per year, public holidays', 'सिफ्टको समय, बिदाका दिन, सार्वजनिक बिदा'), feature: 'hr' },
        { id: 'network', host: 'network', who: 'boss', title: L('Hospital internet (on-site check-in)', 'अस्पतालको इन्टरनेट'), desc: L('Check-ins from these addresses count as “at the hospital”', 'यी ठेगानाबाट हाजिरी “अस्पतालमा” मानिन्छ'), feature: 'attendance' },
      ] },
    { id: 'website', icon: 'globe', title: L('Website', 'वेबसाइट'), desc: L('Edit the website: pages, doctors, notices, photos; appointments and feedback', 'वेबसाइट सम्पादन: पेज, डाक्टर, सूचना, फोटो; बुकिङ र प्रतिक्रिया'),
      tabs: ['website'], badge: [],
      features: [], featureGroups: ['site', 'patient'],
      settings: [
        { id: 'sections', who: 'boss', title: L('Website settings', 'वेबसाइट सेटिङ'), desc: L('Booking, video consultation fees, payment QR codes, staff email, Google (open in the website editor)', 'बुकिङ, भिडियो शुल्क, QR कोड, कर्मचारी इमेल, गुगल'),
          links: [
            ['admin.html#booking', L('Booking settings', 'बुकिङ सेटिङ'), L('Online appointment rules and messages', 'अनलाइन बुकिङका नियम')],
            ['admin.html#consult', L('Video consultation', 'भिडियो परामर्श'), L('Fees and text', 'शुल्क र पाठ')],
            ['admin.html#payments', L('Payment QR codes', 'भुक्तानी QR'), L('Fonepay and eSewa QR codes', 'फोनपे र इसेवा QR')],
            ['admin.html#staffMail', L('Staff email', 'कर्मचारी इमेल'), L('Who gets the website’s emails', 'वेबसाइटका इमेल कसलाई')],
            ['admin.html#integrations', L('Doctor form & Google', 'डाक्टर फारम र गुगल'), L('Google sheet and reviews', 'गुगल सिट र रिभ्यू')],
            ['admin.html#history', L('Undo / history', 'पहिलेको संस्करण'), L('Restore an earlier version of the website', 'पहिलेको संस्करण फर्काउने')],
          ] },
      ] },
    { id: 'system', icon: 'shield', title: L('System', 'प्रणाली'), desc: L('Features on / off, backups, activity log, email, install app, help, my settings', 'सुविधा, ब्याकअप, गतिविधि लग, इमेल, एप, सहायता, मेरो सेटिङ'),
      tabs: ['activity', 'account', 'help'], badge: [],
      features: ['help', 'pwa'],
      settings: [
        { id: 'features', tab: 'features', title: L('Features on / off (all)', 'सबै सुविधा खोल्ने / बन्द'), desc: L('Every switch of the website and the hospital system, and who changed what', 'वेबसाइट र प्रणालीका सबै स्विच') },
        { id: 'backups', host: 'backups', who: 'boss', title: L('Backups', 'ब्याकअप'), desc: L('Download a backup; nightly snapshots on the server', 'ब्याकअप डाउनलोड; सर्भरमा स्न्यापसट') },
        { id: 'email', own: 'email', who: 'boss', title: L('Email & messages', 'इमेल र सन्देश'), desc: L('Email sending today, who gets the website’s emails, your own notifications', 'आज पठाइएका इमेल, कर्मचारी इमेल, मेरो सूचना') },
        { id: 'app', own: 'app', who: 'any', title: L('Install as an app', 'एपको रूपमा राख्ने'), desc: L('Open the dashboard like an app on this phone or computer', 'यो फोन वा कम्प्युटरमा एपजस्तै खोल्ने'), feature: 'pwa' },
      ] },
  ];
  var OTHER = { id: 'other', icon: 'grid', title: L('Other', 'अन्य'), desc: L('Screens not yet placed in an area', 'अन्य'), tabs: [], badge: [], features: [], settings: [] };

  var BY = {}; AREAS.forEach(function (a) { BY[a.id] = a; });
  // tab id → { area, group } (group set when the tab is shown as a Settings group)
  var TAB = {};
  AREAS.forEach(function (a) {
    a.tabs.forEach(function (id) { TAB[id] = { area: a.id, group: '' }; });
    a.settings.forEach(function (g) { if (g.tab) TAB[g.tab] = { area: a.id, group: g.id }; });
  });
  // every id the registry places (a tab may be named once only: listed() is used by the test)
  function listed() {
    var out = [];
    AREAS.forEach(function (a) { out = out.concat(a.tabs); a.settings.forEach(function (g) { if (g.tab) out.push(g.tab); }); });
    return out;
  }
  // feature switch id → area id, from lib/features.js REGISTRY-like list [{ id, group, locked }]
  function featureAreas(list) {
    var out = {}, named = {};
    AREAS.forEach(function (a) { (a.features || []).forEach(function (id) { named[id] = a.id; }); });
    list.forEach(function (f) {
      if (f.locked) return;
      if (named[f.id]) { out[f.id] = named[f.id]; return; }
      AREAS.some(function (a) { if ((a.featureGroups || []).indexOf(f.group) >= 0) { out[f.id] = a.id; return true; } return false; });
    });
    return out;
  }
  var api = { AREAS: AREAS, OTHER: OTHER, BY: BY, TAB: TAB, listed: listed, featureAreas: featureAreas,
    areaOf: function (tab) { return TAB[tab] ? TAB[tab].area : 'other'; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NikoDashAreas = api;
}(this));
