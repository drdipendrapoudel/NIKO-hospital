/* NIKO Hospital — the user manual's text (#/help). One data file: each role has its sections; a section with `f`
   shows only while that feature is switched on. English text with Nepali headings. help.js draws it (screen and print).
   Keep sentences short: the reader is at a busy desk. */
window.NikoHelpData = {
  intro: 'How to use the NIKO Hospital system, role by role. Pick your role below. Each part says where to go and what to press. Print any part with the Print button.',
  general: [
    { h: ['Signing in', 'साइन इन'], steps: [
      'Open nikoaspatal.com.np and press Sign in (top right). Use your own email and password — never share them.',
      'First time: press “Create an account or reset password”, type your email, enter the 6-digit code from the email, then choose a password.',
      'Staff: choose “Staff” and your staff type. The Director approves your account before you can use the staff screens.',
      'Forgot the password? Use the same “Create an account or reset password” link.' ] },
    { h: ['The staff dashboard', 'कर्मचारी ड्यासबोर्ड'], steps: [
      'Dashboard opens on your home: a greeting with today’s Nepali date, the day’s main numbers, “Needs you now” (things waiting for you; “All clear” when nothing is) and one tile for each area of your work. A red number on a tile or in the side list is how many things wait there.',
      'Search at the top of the home: type a screen or setting (“beds”, “price”, “बेड”) and press Enter to open the first result. Press / to jump to the search box.',
      'Open a tile to see that area’s screens as tabs (for example Ward, Emergency & OT). “‹ Dashboard” takes you back home. On a phone, the menu button (top right of the area) opens the list of areas.',
      'Settings tab: the area’s settings in groups. Only one group is open at a time and the dashboard remembers the last one you opened. You see only the groups you may change; the Director and owner also see the area’s on / off switches here.',
      'Old links such as Dashboard → Ward & admissions still work: they open the same screen inside its area.' ] },
    { h: ['Fingerprint / face sign-in', 'औँठाछाप वा अनुहारबाट साइन इन'], f: 'passkeys', steps: [
      'Dashboard → My account → “Fingerprint / face sign-in” → type a name (e.g. “Counter PC”) → Add this device. Your phone or laptop asks for your fingerprint, face or PIN.',
      'Next time press “Use fingerprint / face” under the sign-in form (website, counter desk or lab portal).',
      'Your password keeps working. Remove a passkey from My account if a phone is lost or changes hands.',
      'Fingerprint machines at the gate (attendance devices) are not connected to this system.' ] },
    { h: ['Install as an app', 'एपको रूपमा राख्ने'], f: 'pwa', steps: [
      'Android / Chrome: open the website, then the browser menu → “Install app” (or “Add to home screen”).',
      'iPhone: Safari → Share → “Add to Home Screen”.',
      'Without internet the app shows an offline page with the emergency number; patient data is never stored on the phone.' ] },
    { h: ['Dates, money and printing', 'मिति, रकम र प्रिन्ट'], steps: [
      'Dates are in Bikram Sambat (BS). Date boxes open a BS calendar; the English (AD) date shows beside it where needed.',
      'Money is in rupees: “Rs 1,200”. Bills and receipts are numbered and never edited — a mistake is cancelled (with a reason) and billed again.',
      'Print buttons open the printer box. Choose A4 for reports and certificates, the receipt printer for receipts.' ] },
  ],
  roles: [
    { id: 'counter', t: ['Counter / reception', 'काउन्टर / रिसेप्सन'], open: 'Counter desk: nikoaspatal.com.np/counter.html', sections: [
      { h: ['Register a patient', 'बिरामी दर्ता'], f: 'counter', steps: [
        'Counter desk → Register / find. Type the name, phone or NH number first — the patient may already be registered.',
        'Not found: fill name, age, sex, phone and address → Register. The NH number is given automatically.',
        'If the system warns “may already be registered”, check the list before you register again.' ] },
      { h: ['Make a visit (token)', 'भिजिट र टोकन'], f: 'counter', steps: [
        'Open the patient → choose the doctor or service (USG, Lab, ECG …) → type → fee and payment → Save. The token number prints on the slip.',
        'Website bookings: type the booking code so the booking is marked “arrived” and its token is kept.',
        'Today shows every visit by doctor / service. Mark seen or cancel from there.' ] },
      { h: ['Call the next patient', 'अर्को बिरामी बोलाउने'], f: 'queue', steps: [
        'Counter desk → Today → press “Call next” beside the doctor or service. The waiting-hall TV shows the number (and reads it aloud if sound is on).',
        'Calling only changes the TV. It does not mark the visit seen.' ] },
      { h: ['Bills and payments', 'बिल र भुक्तानी'], f: 'billing', steps: [
        'Counter desk → Billing: add items from the price list, the doctor for each item if it has a share, discount (with reason) → Save → take the payment → print the receipt.',
        'A bill can be paid in parts. Refunds and cancellations need management.' ] },
      { h: ['OT list and certificates', 'शल्यक्रिया सूची र प्रमाणपत्र'], f: 'ot', steps: [
        'Dashboard → OT schedule shows the day’s theatre plan (time, theatre, patient, surgeon) for room and bill planning. Procedures and checklists are for the ward team.',
        'Dashboard → Certificates lists certificates by number and patient. Only doctors issue them; the doctor or a nurse prints them.' ] },
    ] },
    { id: 'nursing', t: ['Nursing / ward / emergency', 'नर्सिङ / वार्ड / इमर्जेन्सी'], open: 'Dashboard → Ward & admissions, Emergency, OT schedule', sections: [
      { h: ['Admissions and the ward', 'भर्ना र वार्ड'], f: 'ward', steps: [
        'Dashboard → Ward & admissions → Admit: choose the patient from the register, the bed and the doctor.',
        'Open the admission for vitals, notes, medicines given, charges (with the doctor if it has a share) and discharge.' ] },
      { h: ['Emergency', 'इमर्जेन्सी'], f: 'er', steps: [
        'Dashboard → Emergency → New: an unknown patient can be registered as “Unknown male ~40”; the desk completes the details later.',
        'Triage colour, vitals, notes and the outcome (home, admitted, referred) are recorded on the same page.' ] },
      { h: ['OT schedule and WHO checklist', 'शल्यक्रिया तालिका र WHO चेकलिस्ट'], f: 'ot', steps: [
        'Dashboard → OT schedule → pick the day. “Plan a case”: patient from the register, start and end, theatre, procedure, surgeon, team → Add to the list. Overlapping theatre or surgeon times are refused.',
        'Open checklist & notes: tick Sign in (before anaesthesia) → Save. Then “Start (in theatre)”.',
        'Tick Time out (before incision) and Sign out (before leaving theatre) in that order → “Mark done”. The case cannot be done until all three parts are complete.',
        'Post-op notes are added after the start; they are never changed. Cancel needs a reason.',
        '“Print day list” prints the theatre list (A4 landscape).' ] },
      { h: ['Waiting-hall queue', 'प्रतीक्षा लाइन'], f: 'queue', steps: [
        'Nursing staff may also use “Call next” on the counter desk Today screen.' ] },
    ] },
    { id: 'doctor', t: ['Doctors', 'डाक्टर'], open: 'Dashboard, OPD page (opd.html)', sections: [
      { h: ['Your OPD page', 'तपाईंको OPD पृष्ठ'], f: 'opd', steps: [
        'Dashboard → Overview → “Open my OPD” opens your prescription page (opd.html). Pull a patient by ID or phone, write, Save, print.',
        'The floating “Call next” button (bottom right) calls your next token on the waiting-hall TV; “Call again” repeats the number.' ] },
      { h: ['Certificates and letters', 'प्रमाणपत्र र पत्र'], f: 'certs', steps: [
        'Dashboard → Certificates → choose the type: sick leave, fitness, referral letter or attendance slip.',
        'Find the patient (name, phone or NH no.), fill the fields → “Issue and open the PDF”. It is signed in your name with your NMC number and numbered per fiscal year (e.g. MC-2083/84-0001).',
        'The QR code on the paper opens a check page that shows only the number, date, initials and doctor — never the diagnosis.',
        'A wrong certificate is voided (with a reason), never edited. The number is not reused.' ] },
      { h: ['OT schedule', 'शल्यक्रिया तालिका'], f: 'ot', steps: [
        'You can plan your cases and fill the checklist exactly as the nurses do (see Nursing).' ] },
      { h: ['USG, Echo and other reports', 'USG, इको र अन्य रिपोर्ट'], f: 'imaging', steps: [
        'Dashboard → USG & Echo reports (the tab is called “Reports (USG, Echo…)” once the Director has added other kinds, such as X-ray or ECG).',
        '“New report” lists only the kinds you write: USG — USG / Echo staff and radiology doctors; Echo — cardiology and medicine doctors; other kinds as the Director sets them. Ask the Director (People & access) if a kind you need is missing.',
        'Find the patient in the register (or type a walk-in), choose the format → Start the report. Fill the fields, Save draft, then Finalise. A final report can only be changed with “Amend” and a reason (printed on the report). A draft you no longer need: “Delete draft”.',
        'Every doctor and nurse can open and print final reports; drafts are seen only by the people who write that kind. If your access was changed, you can still finish or delete your own drafts.' ] },
      { h: ['Leave', 'बिदा'], f: 'leave', steps: [
        'Dashboard → Staff & HR → Leave → ask. If you have OPD days in the leave, the system warns; tell the desk — the schedule is not changed by itself.' ] },
    ] },
    { id: 'radiology', t: ['USG / Echo / scan staff', 'USG / इको / स्क्यान कर्मचारी'], open: 'Dashboard → USG & Echo reports', sections: [
      { h: ['USG, Echo and other reports', 'USG, इको र अन्य रिपोर्ट'], f: 'imaging', steps: [
        'Dashboard → USG & Echo reports (the tab is called “Reports (USG, Echo…)” once the Director has added other kinds, such as X-ray or ECG).',
        '“New report” lists only the kinds you write: USG — USG / Echo staff and radiology doctors; Echo — cardiology and medicine doctors; other kinds as the Director sets them. Ask the Director (People & access) if a kind you need is missing.',
        'Find the patient in the register (or type a walk-in), choose the format → Start the report. Fill the fields, Save draft, then Finalise. A final report can only be changed with “Amend” and a reason (printed on the report). A draft you no longer need: “Delete draft”.',
        'Every doctor and nurse can open and print final reports; drafts are seen only by the people who write that kind. If your access was changed, you can still finish or delete your own drafts.' ] },
      { h: ['Formulas and copied formats', 'सूत्र र प्रतिलिपि ढाँचा'], f: 'reportFormats', steps: [
        'Some fields of the Director’s own formats work themselves out (a formula, e.g. FEV1/FVC): they are grey and fill in as you type.',
        'The echo format and its copies work out FS, E/A and E/e′. The impression is never written for you.' ] },
    ] },
    { id: 'lab', t: ['Laboratory staff', 'ल्याब कर्मचारी'], open: 'Lab portal: nikoaspatal.com.np/lab.html', sections: [
      { h: ['Orders and samples', 'अर्डर र नमुना'], f: 'lab', steps: [
        'Lab portal → New order: find or register the patient, pick tests or panels, payment (cash, credit, admission, later) → Save. Sample labels print with barcodes.',
        'Collect → receive → run: scan the barcode in the top box (or press /) to open an order quickly.' ] },
      { h: ['Results and reports', 'नतिजा र रिपोर्ट'], f: 'lab', steps: [
        'Enter results; out-of-range values are flagged. Complete, then a verifier verifies. Only verified reports are sent or printed for the patient.',
        'The report PDF has a QR code for checking. Amendments keep the old value in the history.' ] },
      { h: ['Home, to-do and day end', 'गृहपृष्ठ, काम र दिनको अन्त्य'], f: 'labTools', steps: [
        'Home shows today’s and the fiscal year’s figures (BS or AD). To-do lists what waits for your role.',
        'Test-wise entry lets you type one test for many patients. Print list shows reports ready to print.',
        'Day end (EOD): your own collection; lab admins see everyone’s.' ] },
      { h: ['Settings and report layout', 'सेटिङ र रिपोर्टको ढाँचा'], f: 'labSettings', steps: [
        'Lab admins: Settings → report layout (font size, columns, signature) with a preview before saving.' ] },
    ] },
    { id: 'pharmacy', t: ['Pharmacy', 'फार्मेसी'], open: 'Dashboard → Pharmacy', sections: [
      { h: ['Dispensing and stock', 'औषधि वितरण र स्टक'], f: 'pharmacy', steps: [
        'Dashboard → Pharmacy → Sell: choose the patient (or walk-in), add medicines by name or batch → bill → payment.',
        'Stock in: supplier, batch, expiry, cost and MRP. Returns are recorded with a reason. Near-expiry and low-stock lists are on the same tab.' ] },
    ] },
    { id: 'management', t: ['Management / accounts', 'व्यवस्थापन / लेखा'], open: 'Dashboard → Billing & price list, Doctor share, Staff & HR', sections: [
      { h: ['Bills, refunds and day close', 'बिल, फिर्ता र दिनको हिसाब'], f: 'billing', steps: [
        'Dashboard → Billing & price list: find bills, cancel (with reason), refund (with reason), day summary by cashier and payment mode.' ] },
      { h: ['Doctor share', 'डाक्टरको हिस्सा'], f: 'share', steps: [
        'Dashboard → Doctor share: set each doctor’s percentage or fixed amount by item group, then see the share from paid bills for a period. Print or download the statement.' ] },
      { h: ['Staff & HR', 'कर्मचारी तथा मानव संसाधन'], f: 'hr', steps: [
        'Directory: everyone’s contact. Leave: approve or refuse requests; balances run per fiscal year from 1 Shrawan.',
        'Duty roster: per department per week; it stays a draft until you publish it (staff are told).',
        'Attendance: staff check in on their dashboard; the month sheet shows late, absent, leave and holidays. Corrections need a reason and are kept in the history.' ] },
    ] },
    { id: 'director', t: ['Director / owner', 'सञ्चालक / मालिक'], open: 'Dashboard (every area), Website editor (Dashboard → Website)', sections: [
      { h: ['Approve staff', 'कर्मचारी स्वीकृति'], steps: [
        'Dashboard → People & access: new staff accounts wait as “pending”. Check the person and approve, or turn off an account that should not be used.' ] },
      { h: ['Create a staff account', 'कर्मचारी खाता बनाउने'], steps: [
        'Dashboard → People & access → “Create staff account”: type the name, email, staff type (a doctor is picked from the doctors not yet linked to an account; lab staff get their lab roles) and a first password — or press “Generate”.',
        'Press “Copy sign-in details” and give the address, email and password to the person privately. The account is active at once: they can sign in straight away (counter staff at /counter.html, lab staff at /lab.html, others on the website).',
        'At the first sign-in they must choose their own password before anything else; until then the list shows “must choose own password”.',
        'Forgotten password: open the person in the list → “Set new password”. They are signed out everywhere and choose their own again at the next sign-in. Your own password is changed in My account. Both actions are in the Activity log (never the password).' ] },
      { h: ['Who writes which report', 'कसले कुन रिपोर्ट लेख्ने'], f: 'imaging', steps: [
        'Each kind of report has default writers: USG — USG / Echo staff and doctors of Radiology; Echo — doctors of Cardiology and Internal Medicine. Change the defaults in Report formats → Edit the kind (staff types and departments).',
        'For one person: People & access → open the person → “Reports this person may write”: untick “Use the defaults” and tick the kinds (none ticked = cannot write any). Tick “Use the defaults” again to go back. Each change is in the Activity log.',
        'The Create staff account form has the same boxes. You (Director / owner) can always write every kind.',
        'Every doctor and nurse can still read and print final reports; only writers of a kind see its drafts.' ] },
      { h: ['Report formats', 'रिपोर्ट ढाँचा'], f: 'reportFormats', steps: [
        'Dashboard → Reports & imaging → Settings → Report formats & kinds. Add a kind of report (X-ray, ECG, CT, Endoscopy …): the quick-start buttons make the kind and one simple format with neutral starting text. Set its name, short code, PDF heading and who writes it by default.',
        'Formats: “New format”, or “Copy to customise” a built-in one (the echo copy still works out FS, E/A, E/e′). Add measurement fields (unit, reference, optional formula), choice fields, sections with starting text, impression and advice. “Preview PDF” shows a sample report without saving anything.',
        'Hide a built-in format you do not use; switch off or remove your own (removed formats are kept for the reports written on them). Editing or removing a format never changes a report already written.',
        'A kind with reports can be switched off but not removed. Switching off the feature “Report formats” hides this section and your own kinds and formats; reports already written stay readable.' ] },
      { h: ['Switch services on and off', 'सेवा खोल्ने / बन्द गर्ने'], f: 'features', steps: [
        'Each area’s Settings tab → “Switches for this area” holds that area’s switches; System → Settings → “Features on / off (all)” has the full list and its history. A switched-off service closes its screens and the server refuses it; saved data stays and comes back when switched on.' ] },
      { h: ['Website editor', 'वेबसाइट सम्पादन'], steps: [
        'Dashboard → Website → “Open the website editor”. You are signed in already; no second password. Sections are grouped (Hospital & look, About & doctors, Services & booking, News, stories & photos, Inbox, Settings). Changes are saved under your name and can be undone from History.',
        'Website passwords, admin user names and website accounts stay with the separate admin sign-in (username and password).',
        '“‹ Dashboard” at the top of the editor brings you back.' ] },
      { h: ['Waiting-hall TV', 'प्रतीक्षा कक्षको टिभी'], f: 'queue', steps: [
        'Dashboard → Front desk → Settings → Waiting-hall screens → name the screen → “Make a screen link”. Copy the link at once (it is shown only once) and open it on the TV browser.',
        'Choose whether the TV shows initials, plays a chime and reads the number aloud. On the TV, tap “switch on sound” once.',
        'Lost or moved TV: press “Turn off” — that link stops working at once. Make a new one.' ] },
      { h: ['Backups and activity', 'ब्याकअप र गतिविधि'], steps: [
        'Dashboard → System → Settings → Backups: download a full backup (keep it safe: it holds patient data); nightly snapshots are kept on the server. The Activity log shows who did what.' ] },
    ] },
    { id: 'labclient', t: ['Collection centres (lab clients)', 'संकलन केन्द्र'], open: 'Lab portal: nikoaspatal.com.np/lab.html', sections: [
      { h: ['Your desk', 'तपाईंको डेस्क'], f: 'labClients', steps: [
        'Sign in on the lab portal with the account the hospital gave you. You see only your centre’s patients, orders, reports and statements.',
        'New order → patient details → tests → Save. Hand the samples to the rider with the printed list.' ] },
    ] },
    { id: 'rider', t: ['Riders', 'राइडर'], open: 'Lab portal: nikoaspatal.com.np/lab.html', sections: [
      { h: ['Pick-ups', 'नमुना सङ्कलन'], f: 'labRider', steps: [
        'Sign in on the lab portal. Your list shows the pick-ups given to you. Mark picked up and delivered as you go.' ] },
    ] },
    { id: 'patient', t: ['Patients', 'बिरामी'], open: 'nikoaspatal.com.np → Sign in', sections: [
      { h: ['Book and see your record', 'बुकिङ र आफ्नो रेकर्ड'], steps: [
        'Book appointment: choose the doctor and date; you get a booking code and token. Show the code at the counter.',
        'Dashboard → My hospital record: your bills, lab reports, discharge summaries and visits (once the desk links your account).' ] },
    ] },
  ],
};
