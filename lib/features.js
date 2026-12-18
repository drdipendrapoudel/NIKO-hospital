// Feature switches (Phase 7): the owner can turn every part of the system on or off — from the Director's dashboard
// (Features on / off) and from the old admin panel. One registry below lists each feature with what it gates:
//   api    route families refused while it is off ("METHOD /prefix" or "METHOD ^regex"; no method = any method)
//   pages  public website pages (#/page) that say "not available right now"
//   tabs   dashboard tabs hidden ("tab" or "tab:patient" / "tab:staff" for one kind of account only)
//   css    screen parts hidden while it is off (CSS selectors: counter / lab menu buttons, print buttons …); any element
//          with data-feature="id" hides as well
//   html   staff pages / files that answer "not available" (counter.html, lab.html, opd.html, queue.html …)
//   home   home-page sections hidden
// Store `features`: { off: { id: true }, history: [ { at, by, id, on } ] } — only what differs from the default (on).
// Switching a feature off never deletes or hides data for good: the routes refuse and the screens hide, and switching it
// back on shows everything again. Backups, the activity log and this screen are locked on. A sub-feature is off when its
// parent is off. Enforcement is server-side (one Express guard in front of every route); the browser only hides.
const fs = require('fs');
const path = require('path');
const store = require('./store');
const acc = require('./accounts');

const AUDIT = path.join(store.DATA_DIR, 'features-audit.log');
const G = { site: 'Public website', patient: 'Patients', desk: 'Front desk & money', clinical: 'Wards & clinical', lab: 'Lab portal', staff: 'Staff & HR', tools: 'Hospital tools', system: 'System (always on)' };

// prettier-ignore
const REGISTRY = [
  // ------------------------------------------------------------------ public website
  { id: 'booking', group: 'site', name: 'Online booking', desc: 'Patients book an OPD appointment on the website and manage it (reschedule / cancel).', api: ['/api/bookings', '/api/slots'], pages: ['book', 'my-booking'], off: 'Patients cannot book online; they phone the hospital. Existing bookings stay and the desk still sees them.' },
  { id: 'consult', group: 'site', name: 'Video consultation', desc: 'Paid video consultations with doctors, the video room and call monitoring.', api: ['/api/p/consults', '/api/p/consult', '/api/p/room', '/api/p/monitor'], pages: ['consult', 'room'], tabs: ['consults', 'monitor'], off: 'No new video consultations and no video room; past consultations stay saved.' },
  { id: 'labhome', group: 'site', name: 'Lab home collection', desc: 'Patients book lab tests on the website for home sample collection.', api: ['POST /api/p/lab/orders'], pages: ['lab'], tabs: ['lab:patient'], off: 'The website lab booking page is closed; the lab still sees earlier bookings.' },
  { id: 'packages', group: 'site', name: 'Check-up packages', desc: 'Health check-up package pages and package booking requests.', request: 'package', pages: ['packages'], off: 'Package pages and package requests are hidden.' },
  { id: 'refill', group: 'site', name: 'Medicine refill', desc: 'Patients ask for a medicine refill with their prescription.', request: 'refill', pages: ['refill'], off: 'Refill requests are not accepted.' },
  { id: 'second', group: 'site', name: 'Second opinion', desc: 'Patients send reports to a doctor for a second opinion.', request: 'second', pages: ['second-opinion'], off: 'Second-opinion requests are not accepted.' },
  { id: 'risk', group: 'site', name: 'Health risk check', desc: 'Diabetes risk score and blood-pressure check on the website.', pages: ['risk'], off: 'The risk check page is hidden.' },
  { id: 'grievance', group: 'site', name: 'Grievance (complaints)', desc: 'Complaint form for the information & grievance officer.', request: 'grievance', pages: ['grievance'], off: 'The complaint form is hidden; the officer’s phone still shows on the contact page.' },
  { id: 'incident', group: 'site', name: 'Incident reports', desc: 'Anyone can report a safety incident (can be anonymous).', request: 'incident', pages: ['incident'], off: 'The incident report form is hidden.' },
  { id: 'qa', group: 'site', name: 'Questions & answers', desc: 'Public questions and the published answers page.', api: ['POST /api/questions'], pages: ['qa'], off: 'The Q&A page is hidden and no new questions come in.' },
  { id: 'feedback', group: 'site', name: 'Feedback', desc: 'Feedback form and the reviews page.', api: ['POST /api/feedback'], pages: ['feedback'], home: ['reviews'], off: 'No new feedback; the reviews section is hidden.' },
  { id: 'articles', group: 'site', name: 'Articles', desc: 'Health articles, news and stories pages.', pages: ['articles', 'article'], home: ['articles'], off: 'Article pages and the home-page articles are hidden.' },
  { id: 'gallery', group: 'site', name: 'Gallery', desc: 'Photo gallery page and the home-page gallery.', pages: ['gallery'], home: ['gallery'], off: 'The gallery is hidden.' },
  { id: 'signupPatient', group: 'site', name: 'Patient sign-up', desc: 'New patients create an account on the website.', css: ['select[name=type] option[value=patient]'], off: 'New patient accounts cannot be made; existing patients still sign in.' },
  { id: 'signupStaff', group: 'site', name: 'Staff sign-up', desc: 'New staff create an account and wait for the Director’s approval.', css: ['select[name=type] option[value=staff]'], off: 'New staff accounts cannot be made (the admin panel can still create accounts); the Director and owner always sign in.' },
  { id: 'pwa', group: 'site', name: 'Install as an app (phone / computer)', desc: 'The website can be installed like an app, with an offline page.', html: ['manifest.webmanifest'], off: 'The “Install app” offer is hidden and the offline helper removes itself from phones the next time they open the site.' },
  { id: 'help', group: 'site', name: 'User manual', desc: 'The how-to pages for staff (#/help).', pages: ['help'], tabs: ['help'], css: ['.helpLink', '.helpLink2'], off: 'The user manual is hidden.' },
  // ------------------------------------------------------------------ patients
  { id: 'myrecord', group: 'patient', name: 'My hospital record', desc: 'Patients see their bills, reports, discharge summaries and visits.', api: ['/api/r/my', '/api/b/my'], tabs: ['myrecord', 'bills'], off: 'Patients do not see the “My hospital record” and “Bills” tabs.' },
  // ------------------------------------------------------------------ front desk & money
  { id: 'counter', group: 'desk', name: 'Counter desk', desc: 'Register patients (NH- numbers), tokens, today’s queue, day summary.', api: ['/api/c'], html: ['counter.html'], tabs: ['counter'], off: 'The counter desk page and tab close. Other modules (lab, ward) can still find registered patients.' },
  { id: 'stickers', group: 'desk', parent: 'counter', name: 'File stickers & printing', desc: 'File stickers with barcode, A4 front sheet and visit slips at the counter.', css: ['[data-a=print-sticker]', '[data-a=print-slip]', '[data-a=print-front]', '#stickerOpts'], off: 'The print buttons at the counter are hidden.' },
  { id: 'hospitaltoday', group: 'desk', parent: 'counter', name: 'Hospital today', desc: 'The Director’s day summary of visits and money.', tabs: ['hospital'], off: 'The Hospital today tab is hidden.' },
  { id: 'billing', group: 'desk', name: 'Billing & cashier', desc: 'Bills, payments, dues, refunds, summaries (counter Billing and dashboard Billing).', api: ['^/api/b/bills(?!/[^/]+/pdf$)', '/api/b/dues', '/api/b/summary', '/api/b/payments.csv'], tabs: ['billing'], css: ['#navBilling', '#nav [data-go=billing]'], off: 'Billing screens close. Fees taken at the counter, pharmacy and lab still make bills, so money is never lost; bill PDFs still open.' },
  { id: 'pricelist', group: 'desk', parent: 'billing', name: 'Price list', desc: 'The hospital price list (view, edit, CSV upload).', api: ['/api/b/prices'], off: 'The price list cannot be opened or changed; cashiers type item rates.' },
  { id: 'share', group: 'desk', name: 'Doctor share', desc: 'Each doctor’s share of consultations, procedures and reports; statements and payouts.', api: ['/api/share'], tabs: ['share'], off: 'The Doctor share tab closes; rules, statements and payouts stay saved.' },
  // ------------------------------------------------------------------ clinical
  { id: 'opd', group: 'clinical', name: 'OPD cards', desc: 'The doctors’ OPD card system (opd.html).', api: ['/api/opd'], html: ['opd.html'], tabs: ['opd'], off: 'Doctors cannot open OPD cards; saved cards stay on the server.' },
  { id: 'imaging', group: 'clinical', name: 'USG & Echo reports', desc: 'Ultrasound and echo report writing and PDFs.', api: ['/api/p/imaging', '/api/r/imaging'], tabs: ['imaging'], off: 'USG / Echo reports cannot be written or opened.' },
  { id: 'reportFormats', group: 'clinical', parent: 'imaging', name: 'Report formats (custom report kinds and formats)', desc: 'The Director adds kinds of report (X-ray, ECG …) and own report formats, and hides or customises the built-in ones.', api: ['/api/p/imaging/admin'], tabs: ['reportformats'], off: 'The Report formats section is hidden; the Director’s own kinds and formats are not offered for new reports and every built-in format shows again. Reports already written stay readable and print as before.' },
  { id: 'pharmacy', group: 'clinical', name: 'Pharmacy', desc: 'Medicine stock, dispensing, purchases, returns.', api: ['/api/ph', '/api/i/pharmacy'], tabs: ['pharmacy'], off: 'The pharmacy tab closes; stock stays as it is.' },
  { id: 'ward', group: 'clinical', name: 'Ward & admissions', desc: 'Beds, admissions, notes, charges, discharge.', api: ['/api/i'], tabs: ['ward'], off: 'The ward tab closes; admissions stay saved.' },
  { id: 'nursing', group: 'clinical', parent: 'ward', name: 'Nursing chart & MAR', desc: 'Vitals chart and medicine administration record on an admission.', api: ['POST ^/api/i/admissions/[^/]+/(vitals|mar)$'], css: ['a[href*="&tab=vitals"]', 'a[href*="&tab=mar"]'], off: 'Vitals and MAR cannot be entered; earlier entries stay.' },
  { id: 'er', group: 'clinical', name: 'Emergency', desc: 'Emergency register, triage, notes, MLC.', api: ['/api/e'], tabs: ['er'], off: 'The Emergency tab closes; visits stay saved.' },
  { id: 'ot', group: 'clinical', name: 'OT / procedure schedule', desc: 'Theatre list, WHO surgical safety checklist, post-op notes.', api: ['/api/ot'], tabs: ['ot'], off: 'The OT schedule tab closes; the list stays saved.' },
  { id: 'certs', group: 'clinical', name: 'Certificates & letters', desc: 'Sick-leave, fitness, referral and attendance certificates with QR check.', api: ['/api/cert'], tabs: ['certs'], off: 'No new certificates; QR checks of issued certificates still work.' },
  { id: 'record', group: 'clinical', name: 'Patient record', desc: 'One timeline per hospital patient for staff, account linking.', api: ['/api/r/patients', '/api/r/lab'], tabs: ['record'], off: 'Staff cannot open the patient record.' },
  { id: 'queue', group: 'clinical', name: 'Waiting-hall queue screen', desc: 'TV screen of “now serving” tokens and the “Call next” button.', api: ['/api/q'], html: ['queue.html'], tabs: ['queue'], css: ['[data-a=call-next]', '[data-feature=queue]'], off: 'The TV screen shows “not available” and the Call next buttons hide.' },
  // ------------------------------------------------------------------ lab
  { id: 'lab', group: 'lab', name: 'Lab portal', desc: 'The hospital laboratory system (lab.html): orders, samples, results, reports.', api: ['/api/l'], html: ['lab.html'], tabs: ['labportal'], off: 'The lab portal closes. QR checks and links of issued reports still work.' },
  { id: 'labClients', group: 'lab', parent: 'lab', name: 'Client desk (collection centres)', desc: 'Client centres, their desk, invoices and statements.', api: ['/api/l/client', '/api/l/clients', '/api/l/client-accounts', '/api/l/batches'], css: ['#nav [data-go=clients]', '#nav [data-go=cdesk]'], off: 'Client centres cannot sign in to their desk; lab staff do not see Clients.' },
  { id: 'labRider', group: 'lab', parent: 'lab', name: 'Rider desk & home collection pickups', desc: 'Pickups and the riders’ own desk.', api: ['/api/l/rider', '/api/l/pickups'], css: ['#nav [data-go=pickups]', '#nav [data-go=rider]'], off: 'Riders cannot use their desk; pickups are hidden.' },
  { id: 'labAnalyzers', group: 'lab', parent: 'lab', name: 'Analyzers', desc: 'Machine set-up, code maps and machine result import.', api: ['/api/l/analyzers', '/api/l/analyzer'], css: ['#nav [data-go=analyzers]'], off: 'Machines cannot send results (they wait in the bridge spool and are sent when switched back on).' },
  { id: 'labQc', group: 'lab', parent: 'lab', name: 'QC & quality logs', desc: 'QC runs, Westgard rules, EQA, temperature and incident logs.', api: ['/api/l/qc', '/api/l/temps', '/api/l/nc'], css: ['#nav [data-go=qc]'], off: 'QC screens close; the QC block on verification is not applied.' },
  { id: 'labStock', group: 'lab', parent: 'lab', name: 'Reagents & equipment', desc: 'Lab stock by lot and expiry, equipment maintenance.', api: ['/api/l/stock', '/api/l/equipment'], css: ['#nav [data-go=stock]'], off: 'Lab stock and equipment screens close.' },
  { id: 'labOutsource', group: 'lab', parent: 'lab', name: 'Outsourcing', desc: 'Tests sent to partner labs, manifests, margins.', api: ['/api/l/outsource'], css: ['#nav [data-go=outsource]'], off: 'Outsourcing screens close.' },
  { id: 'labCommission', group: 'lab', parent: 'lab', name: 'Doctor commission (lab)', desc: 'Referring-doctor commission on lab tests, mark paid.', api: ['/api/l/commission'], css: ['[data-c=misk] option[value=commission]'], off: 'Lab commission is hidden. In-house doctors’ lab share then comes from Doctor share (if on).' },
  { id: 'labTools', group: 'lab', parent: 'lab', name: 'Lab dashboard, to-do, print list, EOD', desc: 'Lab Dashboard (bills today / this month / in all, patients, doctors, pending, bills this month, last 10 bills), lab home figures (BS/AD, fiscal year), to-do per user, test-wise entry, special reports, print list, price list print, end-of-day report.', api: ['/api/l/x'], css: ['#nav [data-go=todo]', '#nav [data-go=tests2]', '#nav [data-go=print2]', '#nav [data-go=eod]', '#nav [data-go=dash]', '#nav [data-go=special]', '#nav [data-go=pricelist]', '#nav [data-go=patients2]'], off: 'These screens hide; the older lab home still shows.' },
  { id: 'labArchive', group: 'lab', parent: 'lab', name: 'Old reports from MediMaster', desc: 'Reports carried over (read only) from the MediMaster lab software: search, view, print on our letterhead, sync key, the patient record and the clinic-site feed.', api: ['/api/l/mm'], css: ['#nav [data-go=mm]'], off: 'The copied reports are hidden and the sync stops taking new ones; nothing is deleted.' },
  { id: 'labMasterImport', group: 'lab', parent: 'labArchive', name: 'Carry over MediMaster test setup', desc: 'MediMaster’s tests, parameters, units, ranges and groups are staged (read only) and the lab admin previews them against our tests and carries the chosen ones over. Our own prices are never changed.', api: ['/api/l/mm/masters'], css: ['#nav [data-go=mmsetup]'], off: 'The screen hides and nothing new is staged or carried over; tests already carried over stay as they are.' },
  { id: 'labQuick', group: 'lab', parent: 'lab', name: 'Quick Report (whole-bill result entry)', desc: 'Open a bill by lab no., bill no., name or phone (Ctrl+. or Alt+Q) and type every result of the bill in one grid with live L / H flags; save, approve and print by keyboard. Entering results here marks the sample collected and received.', api: ['/api/l/quick'], css: ['#nav [data-go=quick]'], off: 'The Quick Report screen and its shortcuts close; results are still entered on the order page and Test-wise entry.' },
  { id: 'labQuickNew', group: 'lab', parent: 'labQuick', name: 'Quick Report: new report without a bill', desc: 'In Quick Report, “New report” (Alt+R): type the patient (or link a hospital patient found by phone / name), add tests from the list or type a new investigation with its rows, and the report is made with a lab no. and sample IDs but no bill. A typed investigation is saved as a test (no price, ranges under review) for next time. Then the usual grid opens to type, approve and print.', api: ['/api/l/quick/new'], css: ['#nav [data-go=qnew]', '[data-a=q-new]'], off: 'The New report screen and Alt+R close; Quick Report still opens billed orders. Reports already made stay as they are.' },
  { id: 'labPad', group: 'lab', parent: 'lab', name: 'Print designs & letter-pad printing', desc: 'Named print designs: “With letterhead” and “Without letterhead” for the lab’s pre-printed letter pad, with the blank space at the top, bottom and sides in mm and the font size. A calibration page with millimetre rulers lines the print up with the real pad. Printing uses the lab’s print design (by default the pre-printed pad: no hospital header, the pad’s blank gaps); viewing and sending always have the letterhead. Every print button offers the design for an odd case. “Use MediMaster’s margins” reads the gaps from MediMaster’s own print design.', api: ['/api/l/pad'], css: ['#nav [data-go=designs]'], off: 'Print buttons print the usual report with the letterhead (or the plain-paper setting); the designs stay saved.' },
  { id: 'labRowCtl', group: 'lab', parent: 'lab', name: 'Report row controls (show / page break / no comment)', desc: 'On the order page and in Quick Report: tick a row off so it is left off the printed report, start a test on a new page, or leave a test’s comments off the report.', api: ['POST ^/api/l/orders/[^/]+/items/[^/]+/rowctl$', 'POST ^/api/l/orders/[^/]+/item-order$'], off: 'The ticks are hidden and every report prints every row again; the choices stay saved for when it is switched back on. Comments left off (also from Print options) stay off.' },
  { id: 'labPrintOpts', group: 'lab', parent: 'lab', name: 'Print options before printing (names, remarks)', desc: 'Every Print / View button of the lab portal (order page, Quick Report, Investigation list, print list, reports to send, combined report) first opens a small panel: tick which lab personnel show on the report (name and signature) and switch each test’s remarks and interpretation on or off, with one tick for all; then Print (Enter). The choices are saved on the report, so sent links and the patient’s and doctors’ copies print the same.', api: ['^/api/l/print-options$'], off: 'The buttons print straight away as before. Choices already made stay saved and still print.' },
  { id: 'labCombined', group: 'lab', parent: 'lab', name: 'Combined report', desc: 'One report for several orders of the same patient (choose from the patient’s approved orders on the order page).', api: ['/api/l/combined'], off: 'The Combined report button is hidden; each order still prints its own report.' },
  { id: 'labPdfReport', group: 'lab', parent: 'lab', name: 'PDF as the report', desc: 'Upload a PDF (an outside lab’s report or a scan, up to 10 MB) to a test, and it is delivered as that test’s report: after our report page, or alone.', api: ['POST ^/api/l/orders/[^/]+/items/[^/]+/report-pdf$', 'DELETE ^/api/l/orders/[^/]+/items/[^/]+/report-pdf$'], off: 'No new PDFs can be uploaded. PDFs already uploaded still go out with their reports.' },
  { id: 'labFindings', group: 'lab', parent: 'lab', name: 'Finding templates per test', desc: 'The lab admin saves ready texts per test (for the note, the narrative fields or a text result); staff insert one from a menu on the order page and in Quick Report, or by typing its short code like “.nad” and Tab.', api: ['/api/l/findings'], css: ['#nav [data-go=findings]'], off: 'The template menus and the templates screen are hidden; the saved templates stay.' },
  { id: 'labApproval', group: 'lab', parent: 'lab', name: 'Approvals: hold, send back, release, signature ticks', desc: 'Like MediMaster’s To Do list and Approval details: put a test on hold (with a reason; it cannot be approved or printed until released), send it back to entry (the technician sees why), release it, and a list of tests waiting for approval, held and sent back. On each approved report (order page and Quick Report), “Signatures on this report”: tick who is printed and whose signature picture prints; the defaults come from Masters → Signatures.', api: ['/api/l/approvals', 'POST ^/api/l/orders/[^/]+/items/[^/]+/(hold|release|sendback)$', '^/api/l/orders/[^/]+/approvers$'], css: ['#nav [data-go=approvals]'], off: 'Hold, send back and the Approvals screen are hidden. Tests on hold are no longer blocked; the holds stay saved for when it is switched back on. Per-report signature ticks (also set from Print options) still print.' },
  { id: 'labPerms', group: 'lab', parent: 'lab', name: 'Lab permissions (who may do what)', desc: 'The lab admin decides, for each lab role (reception, phlebotomy, technician, verifier, lab admin), whether it may view, enter results, approve, amend, print, cancel, change settings and change the masters. With no changes, everyone works exactly as before.', api: ['/api/l/perms'], css: ['#nav [data-go=perms]'], off: 'The permission screen is hidden and the lab’s usual role rules apply again; the saved choices stay for when it is switched back on.' },
  { id: 'labAnalysis', group: 'lab', parent: 'lab', name: 'Lab analysis: test-wise, abnormal report, search', desc: 'Test-wise counts and revenue for any dates, by department, test group and referring doctor, with bar charts by day and by test; the abnormal results report (L / H / critical by test); a search across results (e.g. every “positive” Widal). Each table downloads as CSV.', api: ['/api/l/analysis'], css: ['#nav [data-go=analysis]'], off: 'The Analysis screen is hidden; the Reports (MIS) screen still works.' },
  { id: 'labRegister', group: 'lab', parent: 'lab', name: 'Day register (log book)', desc: 'The paper log book of the lab, made from the orders: for one day, every order with lab no., time, patient, age / sex, referring doctor, tests, sample status and a short result summary. Prints as an A4 landscape PDF and downloads as CSV.', api: ['/api/l/register'], css: ['#nav [data-go=register]'], off: 'The Day register screen is hidden.' },
  { id: 'labSettings', group: 'lab', parent: 'lab', name: 'Lab message settings & report layout', desc: 'Email / WhatsApp / notification options and the safe report layout editor.', api: ['/api/l/settings2'], css: ['#nav [data-go=settings2]'], off: 'These settings cannot be changed; the last saved settings still apply.' },
  // ------------------------------------------------------------------ hospital tools
  { id: 'typeahead', group: 'tools', name: 'Search suggestions while typing', desc: 'Every staff search box (counter, lab portal, billing, pharmacy, ward, records …) shows a drop-down of matching patients, lab orders, old MediMaster bills and bills after two letters: any part of the name, phone digits, NH-, lab or bill number. Arrow keys and Enter (or a tap) pick one. Website lists (doctors, tests) suggest from what is already on the page.', api: ['/api/suggest'], off: 'The drop-downs no longer appear; every search box works as before (type and press Enter or search).' },
  // ------------------------------------------------------------------ staff & HR
  { id: 'hr', group: 'staff', name: 'Staff directory & HR', desc: 'Staff directory with HR details and the phone directory.', api: ['/api/hr/staff', '/api/hr/directory', '/api/hr/holidays'], tabs: ['hr'], off: 'The Staff & HR tab closes (leave, duty roster and attendance with it).' },
  { id: 'leave', group: 'staff', parent: 'hr', name: 'Leave', desc: 'Leave requests, approvals, balances and the calendar.', api: ['/api/hr/leave'], css: ['[data-hrnav=leave]'], off: 'Leave cannot be requested or approved; balances stay saved.' },
  { id: 'roster', group: 'staff', parent: 'hr', name: 'Duty roster', desc: 'Shifts, weekly roster per department, “My duty”.', api: ['/api/hr/roster', '/api/hr/shifts'], css: ['[data-hrnav=roster]'], off: 'The roster is hidden; published weeks stay saved.' },
  { id: 'attendance', group: 'staff', parent: 'hr', name: 'Attendance', desc: 'Check-in / check-out, corrections and the monthly sheet.', api: ['/api/hr/attendance'], css: ['[data-hrnav=attendance]', '#p7att'], off: 'Staff cannot check in or out; earlier attendance stays saved.' },
  { id: 'passkeys', group: 'staff', name: 'Fingerprint / face sign-in', desc: 'Staff sign in with a passkey (fingerprint or face on their phone or laptop).', api: ['/api/acct/passkey'], css: ['.pkrow', '#pkCard'], off: 'Passkeys cannot be used or added; everyone signs in with the password (passkeys stay saved).' },
  // ------------------------------------------------------------------ system (cannot be switched off)
  { id: 'backups', group: 'system', locked: true, name: 'Backups', desc: 'Download a backup and nightly snapshots.' },
  { id: 'activity', group: 'system', locked: true, name: 'Activity log', desc: 'Who did what and when.' },
  { id: 'features', group: 'system', locked: true, name: 'Features on / off', desc: 'This screen.' },
];
const BY_ID = {}; REGISTRY.forEach((f) => { BY_ID[f.id] = f; });

// "METHOD /prefix" | "/prefix" | "METHOD ^regex" → { method, re }
function compile(spec) {
  const m = /^(GET|POST|PUT|PATCH|DELETE)\s+(.+)$/.exec(spec);
  const method = m ? m[1] : '', p = m ? m[2] : spec;
  const re = p.startsWith('^') ? new RegExp(p) : new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[/.?])`);
  return { method, re };
}
const RULES = [];
REGISTRY.forEach((f) => (f.api || []).forEach((s) => RULES.push(Object.assign({ id: f.id }, compile(s)))));

const state = store.read('features', null) || { off: {}, history: [] };
if (!state.off || typeof state.off !== 'object') state.off = {};
if (!Array.isArray(state.history)) state.history = [];
const save = () => store.write('features', state);
const now = () => new Date().toISOString();
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }

// effective state: own switch and every parent on
function on(id) {
  const f = BY_ID[id];
  if (!f) return true; // unknown ids are never blocked
  if (f.locked) return true;
  if (state.off[id]) return false;
  return f.parent ? on(f.parent) : true;
}
function map() { const o = {}; REGISTRY.forEach((f) => { o[f.id] = on(f.id); }); return o; }
function children(id) { return REGISTRY.filter((f) => f.parent === id).map((f) => f.id); }
// Which feature (if any) refuses this request
function blocking(method, p) {
  for (const r of RULES) if ((!r.method || r.method === method) && r.re.test(p) && !on(r.id)) return r.id;
  return null;
}
function set(id, value, by) {
  const f = BY_ID[id];
  if (!f) return { status: 404, error: 'Unknown feature' };
  if (f.locked) return { status: 400, error: `${f.name} cannot be switched off` };
  const was = !state.off[id], want = !!value;
  if (was === want) return { ok: true, changed: false };
  if (want) delete state.off[id]; else state.off[id] = true;
  state.history.unshift({ at: now(), by: by || '-', id, on: want });
  if (state.history.length > 500) state.history.length = 500;
  save();
  audit(by, want ? 'feature-on' : 'feature-off', id);
  return { ok: true, changed: true };
}
function reset(by) {
  const ids = Object.keys(state.off);
  ids.forEach((id) => state.history.unshift({ at: now(), by: by || '-', id, on: true, reset: true }));
  state.off = {}; save();
  audit(by, 'features-reset', ids.join(','));
  return { ok: true, turnedOn: ids };
}
function listView() {
  return REGISTRY.map((f) => ({ id: f.id, name: f.name, desc: f.desc, group: f.group, groupName: G[f.group], parent: f.parent || '', locked: !!f.locked, on: on(f.id), own: !state.off[f.id], whenOff: f.off || '', children: children(f.id) }));
}

const PAGE_HTML = (name) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not available — NIKO Hospital</title><style>body{font-family:Arial,sans-serif;color:#0e3a73;text-align:center;padding:60px 16px}a{color:#1a5bb0}</style></head><body><h1>${name} is not available right now</h1><p>यो सेवा अहिले उपलब्ध छैन ।</p><p>Please call the hospital: <a href="tel:057520223">057-520223</a></p><p><a href="/">NIKO Hospital website</a></p></body></html>`;

// One guard in front of every route (installed by server.js before anything else): API families answer 403 (staff) or
// 404 (public website) { error, featureOff }, staff pages a small "not available right now" page.
const HTML = {};
REGISTRY.forEach((f) => (f.html || []).forEach((h) => { HTML[`/${h}`] = f.id; }));
['/counter', '/lab', '/opd', '/queue'].forEach((p) => { const id = HTML[`${p}.html`]; if (id) HTML[p] = id; });
function guard(req, res, next) {
  const p = req.path;
  if (p.startsWith('/api/')) {
    const id = blocking(req.method, p);
    if (!id) return next();
    return res.status(BY_ID[id].group === 'site' ? 404 : 403).json({ error: 'This feature is switched off', featureOff: id });
  }
  const hid = HTML[p];
  if (hid && !on(hid)) {
    if (p.endsWith('.webmanifest')) return res.status(404).json({ error: 'This feature is switched off', featureOff: hid });
    return res.status(403).type('html').send(PAGE_HTML(BY_ID[hid].name));
  }
  return next();
}

function mount(app, ctx) {
  ctx.feature = on;
  ctx.features = { on, map, blocking, BY_ID, REGISTRY };
  // The gates above (static, the same for everyone — no on/off state in it) for the pages' own scripts.
  const gates = { pages: {}, home: {}, tabs: {}, css: {}, parent: {}, request: {} };
  REGISTRY.forEach((f) => {
    (f.pages || []).forEach((x) => { gates.pages[x] = f.id; });
    (f.home || []).forEach((x) => { gates.home[x] = f.id; });
    (f.tabs || []).forEach((x) => { gates.tabs[x] = f.id; });
    if (f.css) gates.css[f.id] = f.css;
    if (f.parent) gates.parent[f.id] = f.parent;
  });
  const gatesJs = `/* generated from lib/features.js */ window.NikoFeatureGates = ${JSON.stringify(gates)};\n`;
  app.get('/assets/feature-gates.js', (req, res) => { res.set('Cache-Control', 'no-cache'); res.type('application/javascript').send(gatesJs); });
  // the on/off map only — nothing else
  app.get('/api/features', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ features: map() }); });
  const boss = (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (acc.seesAll(req.acct) ? next() : res.status(403).json({ error: 'Only the Director or owner can switch features.' }))); };
  const after = () => { if (ctx.onFeaturesChanged) ctx.onFeaturesChanged(); };
  app.get('/api/features/admin', boss, (req, res) => res.json({ list: listView(), history: state.history.slice(0, 200), groups: G }));
  app.post('/api/features/admin/:id', boss, (req, res) => {
    const r = set(req.params.id, !!(req.body || {}).on, req.acct.email);
    if (r.error) return res.status(r.status).json({ error: r.error });
    after(); res.json({ ok: true, list: listView(), history: state.history.slice(0, 200) });
  });
  app.post('/api/features/admin-reset', boss, (req, res) => { reset(req.acct.email); after(); res.json({ ok: true, list: listView(), history: state.history.slice(0, 200) }); });
  // the old admin panel (username login)
  app.get('/api/admin/features', ctx.adminAuth, (req, res) => res.json({ list: listView(), history: state.history.slice(0, 200), groups: G }));
  app.post('/api/admin/features/:id', ctx.adminAuth, (req, res) => {
    const r = set(req.params.id, !!(req.body || {}).on, req.adminAcct ? req.adminAcct.email : `admin:${req.user}`);
    if (r.error) return res.status(r.status).json({ error: r.error });
    after(); res.json({ ok: true, list: listView(), history: state.history.slice(0, 200) });
  });
  app.post('/api/admin/features-reset', ctx.adminAuth, (req, res) => { reset(req.adminAcct ? req.adminAcct.email : `admin:${req.user}`); after(); res.json({ ok: true, list: listView(), history: state.history.slice(0, 200) }); });
  return ctx.features;
}

module.exports = { mount, guard, REGISTRY, BY_ID, on, map, blocking, compile, set, reset };
