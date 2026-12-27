# NIKO Hospital Pvt. Ltd. — Website

This folder holds the hospital's public website, online appointment booking and admin panel.

* **Website:** `/` (English and नेपाली, works well on phones)
* **Admin panel:** `/admin.html`. The footer of every page also has a **Staff login** link.

---

## 1. What is included (Phase 1)

| Your requirement | Where it is |
|---|---|
| Hospital details, services, departments, doctors and timings | Home, About, Departments, Find a doctor, Facilities |
| Online booking in 3 steps (doctor → date & time → details) | `#/book`. Taken time slots are blocked, and a slot can't be double-booked. Patients get a booking code and can change or cancel at `#/my-booking`. |
| Booking alerts by SMS, WhatsApp and email | Sent automatically once you add the keys in `.env` (section 5). Without them, patients still get a one-tap “Send to hospital on WhatsApp” button. |
| Emergency bar | Red bar that stays at the top of every page: 24-hour number (tap to call), ambulance number (shown only once you add one) and GPS **Directions**. Phones also get a bottom bar with Call, Book, Doctors and Directions. |
| Find a Doctor directory | Filter by department, condition, day/availability, language and gender. Each profile shows the photo, degrees, NMC number, clinical focus, OPD hours and a Book button. |
| Smart search | Understands symptoms (“chest pain”, “sugar”, “knee”), Nepali words (घुँडा, सुगर), doctor names and small spelling mistakes. Press `/` on a computer to open it. |
| Condition pages | 56 conditions, each answering: What is it? Symptoms? How to prepare? Treatment? Recovery? Plus “when to come to Emergency” where it matters. |
| Facilities | Ward, HDU, OT, Lab, 24-hour Pharmacy, ECG, 2D Echo, Ultrasound, X-ray, NPL, PFT and Emergency. Add more in Admin. |
| Patient stories, reviews and accreditations | Stories and testimonials are added in Admin. Feedback can be published as a testimonial with one click. Shows the Government of Nepal registration and PAN. |
| Mobile-first and fast | No heavy frameworks: the site loads about 60 KB of code, images load only when needed, and buttons are thumb-sized. |
| Accessibility (WCAG 2.1 AA) | High-contrast colours, A−/A+ text size, high-contrast mode, keyboard navigation, screen-reader labels, plain language, English/नेपाली switch |
| Security | HTTPS redirect and HSTS, strict security headers, hashed passwords, login rate-limit, HttpOnly session cookies, request-forgery protection, spam traps on forms, upload type and size checks |
| Google Form for doctors | `google-form/create-doctor-form.gs`. New answers appear on the website within about a minute (section 4). |
| Admin panel with live preview | Edit **every** text, photo, colour, size, section and list item. The website preview on the right third of the screen updates as you type. Press **Save** to publish. |
| Slideshow | Admin → Slideshow (add event and visiting-specialist photos). Off since the home page opens with booking; turn it on in Admin → Home page sections |
| Feedback, Google reviews, Q&A | `#/feedback`, `#/qa`. Questions are answered in Admin and published. |
| Notices and vacancies | Notice board, scrolling notice bar, and a popup for notices marked “Important”. Notices can have an expiry date and a PDF attachment. |
| Facebook and TikTok | Admin → Social media. The Facebook page feed and TikTok profile are embedded. |
| Staff email | Admin → Staff email: turn it on and paste the webmail address once you buy the domain (section 6). |
| Google Map | Your map embed is used on the home and contact pages, plus a GPS Directions link. |

**Planned for Phase 2:** patient portal (lab reports, prescriptions, bill payment through eSewa/Khalti/Fonepay). The portal page already exists and says “coming soon”.

---

## 1b. Phase 2 (Nov 2026)

| Feature | Where it is |
|---|---|
| New look (blue with orange buttons, inspired by modern hospital sites) | Whole site. Fonts are stored in `public/fonts` (Mulish and Mukta, SIL Open Font License). |
| Accounts for patients and staff | **Sign in** (top right, or the side tab). Email → 6-digit code → password → “Patient” or “Staff” (Lab, Pharmacy, Management, Nursing, Doctor; from Phase 3 also Counter / reception and USG / Echo). Doctors pick their name from the doctor list. Staff accounts wait for the Director’s approval. |
| Director | Create your account in **Admin → Website accounts & Director** (or sign up on the website and press *Make Director* there). The Director’s dashboard has Approvals, People & access (roles: Owner, Payment checker, Director; OPD access to other doctors), Send message / notice, and sees everything. |
| Grouped staff dashboard | Dashboard (all staff; patients keep the simple one). **Home**: greeting with the Nepali date, the day’s main figures, *Needs you now* (or *All clear*), search (press `/`) and one tile per area with waiting counts. **Areas**: Today, Front desk, Doctors & OPD, Ward / Emergency & OT, Reports & imaging, Lab, Pharmacy, Money, Staff, Website, System — each with its screens as tabs and a **Settings** tab of collapsible groups (one open at a time, remembered per person) plus, for the Director / owner, that area’s feature switches. The list of areas is `public/assets/dash-areas.js`. Links: `#/dashboard`, `#/dashboard/<tab>` (old links still work), `#/dashboard/area/<id>`, `#/dashboard/area/<id>/settings/<group>`. **Website** opens the website editor (`admin.html`) for the Director / owner without a second sign-in; admin passwords, admin users and website accounts still need the admin username sign-in. |
| Notifications, private messages, targeted notices | Dashboard → Messages. The Director/owner send to groups (all staff, nurses, lab…) or chosen people. Shown on the dashboard and emailed. |
| Doctor profiles | Doctor → Dashboard → My public profile (photo, degrees, bio…). Changes go live after the Director approves them. |
| Video consultation | `#/consult`: doctor → date/time → pay by Fonepay/eSewa QR → upload receipt → “Done”. The owner (or a Payment checker) confirms the receipt; then the Director, owner and doctor get the call link. The call runs inside the website (WebRTC). The doctor can email the patient a join link. Fee: MD Rs 700, DM Rs 950 (set each doctor’s level in Admin → Doctors). Backup room on meet.jit.si if video cannot connect. |
| Lab | `#/lab`: test list, home sample collection, pay online or on collection. Lab staff dashboard: OPD orders from doctors, home collections, result entry → PDF report on the patient’s account, upload a report PDF, and reports from the lab email bridge. |
| Lab email bridge | Reports emailed to `lab@nikoaspatal.com.np` are matched to the patient by **name + age**; unclear ones wait in “Unmatched reports”. Setup: `tools/cloudflare-email-worker.js`. |
| OPD cards | `/opd.html` — Dr. Dipendra Poudel’s OPD system for every doctor. Each doctor sees only their own patients; the Director and owner can open any doctor’s OPD. Lab orders go straight to the lab staff; results come back into the card. |
| Slideshow timing | Admin → Slideshow: seconds per slide, and show-from / show-until dates. |
| Department photos | Admin → Departments → Photo. The photo fades into the card. |
| Articles | Admin → Articles: success stories, new services, news, health alerts, Director’s articles. Choose which show on the home page and how many (Home page sections → articles count). |
| Health check-ups, medicine refill, second opinion, health risk check, grievance officer, incident reports, gallery, “Why NIKO”, awards | Menu → Lab & check-ups / Services, and the footer. Requests go to the right staff dashboard. |

### New server settings (Railway → Variables)

```
BREVO_API_KEY=...                     # free at brevo.com (300 emails/day). Needed for sign-up codes and alerts.
MAIL_FROM=no-reply@nikoaspatal.com.np # a sender address verified in Brevo
MAIL_FROM_NAME=NIKO Hospital
LAB_INBOUND_SECRET=<long random text> # same value in the Cloudflare email worker
SITE_URL=https://nikoaspatal.com.np   # optional; links in emails (otherwise taken from the first visit)
DIRECTOR_EMAIL=you@example.com        # optional; this email becomes Director when it signs up
OWNER_EMAIL=owner@example.com         # optional; this email becomes Owner when it signs up
TURN_URL / TURN_USER / TURN_PASS      # optional; a TURN server if some video calls cannot connect
```
Railway’s Hobby plan blocks SMTP, so emails go through Brevo’s HTTPS API. Private files (receipts, prescriptions, reports) are kept in `/data/private` and OPD cards in `/data/opd` next to `UPLOAD_DIR`, never served publicly.

---

## 1c. Phase 3 (Dec 2026)

| Feature | Where it is |
|---|---|
| Two new staff types | **Counter / reception staff** and **USG / Echo staff**. They sign up like other staff (email → code → password → “Staff” → choose the type) and wait for the Director’s approval. To give an existing person the role: Dashboard → **People & access** → open the person → *Staff type* → Save. |
| Hospital patient register | Every patient registered at the counter gets a hospital number `NH-000001`, `NH-000002` … (in order, never used again). The desk searches by name, phone or number first, so a returning patient keeps their number; a likely duplicate (same phone, or same name and age) is shown before a new number is given. |
| Counter desk | `/counter.html` (or `/counter`, and Dashboard → **Counter desk**). For Counter, Nursing and Management staff, the Director and owner. **Today**: the queue by doctor and service with token numbers, *Seen* / *Cancel*, and today’s website bookings with **Arrived → register**. **Register / find**: search, new-patient form, visit (new / follow-up / emergency / service, doctor or USG, Echo, Lab, ECG, X-ray), fee, payment (cash, Fonepay, eSewa, free, credit), reason and vitals, then one button **Save and print sticker**. **Patient**: details, edit, all visits, USG / Echo reports, reprints. Tokens run from 1 for each doctor each day (for each service when there is no doctor). |
| Printing | **File sticker** for the front of the file: hospital number large with a barcode (Code 39), name, age/sex, phone, address, registration date (Nepali, with the English date small), doctor. Sizes (the choice is remembered on that computer): **100 × 50 mm** (default), **75 × 50 mm**, **50 × 25 mm** compact, and **A4 sheet of labels 2 × 7 (99.1 × 38.1 mm**, e.g. L7163 / J8163) with the number of copies and the label to start at, so half-used sheets can be used. **A4 file front sheet** with the letterhead, the patient’s particulars, the barcode and a ruled visits table. **Visit slip** 80 mm wide (receipt printer) with the token number. In the print window choose the label or receipt printer and set margins to “None” if asked. |
| Doctor’s OPD | A patient registered at the desk for a doctor shows in that doctor’s OPD bookings list (“Desk token 3”). Starting the card fills name, age, sex, phone, address, reason and vitals; saving it marks the desk visit *seen* and links the two, so next time the desk details (vitals, reason) flow straight into the card when the doctor opens the patient. |
| Fees | Staff type the fee. Optional default fees can be added to the content as `counter: { feeNew, feeFollowup, feeEmergency }`; without them the fee box starts empty. |
| USG & Echo reports | Dashboard → **USG & Echo reports** (USG / Echo staff, doctors, Director, owner; counter staff can only list and print final reports). Pick the patient from the register (or type a walk-in), pick a template — USG abdomen & pelvis (male / female), KUB, early pregnancy, 2nd/3rd trimester, pelvis, thyroid / neck, breast, scrotum, small parts, chest (pleural effusion), and 2D Echo & Doppler — edit the starting text, **Save draft**, **Finalise**. Echo works out FS, E/A and E/e′ from the numbers; the impression is never written by the computer. A final report is locked; **Amend** needs a reason, which is printed on the report. The PDF has the hospital letterhead and the reporting doctor’s name, degrees and NMC number. The patient gets it in Dashboard → **Reports** (and a notice) when the register entry is linked to their account or their name and age match one account. |
| Hospital today (Director, owner) | Dashboard → **Hospital today**: visits and registrations by doctor and service, new vs follow-up, money by payment mode, open lab orders, USG / Echo reports, any day by the Nepali date picker, and **Visit register (CSV)**. Management staff see the same day summary in the counter desk. |
| Records | New data files `hpatients.json`, `hvisits.json`, `hseq.json` and `imaging.json` in the data folder; every desk action is also written to `counter-audit.log`. Nothing already saved is changed. |

## 1d. Phase 4 (Dec 2026) — billing and pharmacy

| Feature | Where it is |
|---|---|
| Price list | Dashboard → **Billing & price list** → *Price list* (Director, owner, Management staff). Made the first time billing is used from the counter fees (`counter: { feeNew, feeFollowup, feeEmergency }`), every lab test shown on the website (with its price) and blank rows for USG abdomen, USG obstetric, Echo, ECG and chest X-ray. Change a row and press *Save* on that row; *Add an item*; untick *Active* to hide a row. A blank price means the cashier types the rate. **Download CSV** → change it in Excel → **Upload** (rows are matched by *Code*; a new code or no code adds a row). Counter staff cannot change a listed price — they give a discount instead. |
| Bills | Every bill gets a number `B-8384-000001` (the Nepali fiscal year 2083/84, from 1 Shrawan; the count starts again each year). A saved bill is never changed: payments are added, and money back is a refund. Rupees are counted in paisa on the server. A discount above 5 % needs a reason; above 20 % needs the Director, owner or management; every discount records who gave it. Payment can be split (cash, Fonepay, eSewa, card, bank); what is not paid stays as **due**. |
| Counter desk → Billing | `/counter.html` → **Billing** (counter staff, management, Director, owner; nursing can only look). Search the patient, type a test or service (↑ ↓, Enter to add), quantity, discount, payment, **Save bill and print receipt** (80 mm receipt printer; **A4 bill (PDF)** link as well). *Bills today* and the patient record list each bill; bills with money due are red with **Take payment**. A desk visit with a fee makes its bill by itself (the bill number is on the visit slip); a free visit makes no bill; *credit* leaves the fee due. |
| Who can cancel or refund | Only the **Director, owner or Management staff**: Dashboard → **Billing & price list** → *Bills* → **Open** → *Refund* (amount, how given back, reason; never more than was paid) or *Cancel this bill* (reason; money taken is given back with it, and for a pharmacy bill the medicines go back into stock). A cancelled bill keeps its number and prints **CANCELLED**. The one exception: pharmacy staff take back medicines with a refund (Pharmacy → *Sales today* → **Return**). |
| Billing reports | Dashboard → **Billing & price list**: *Bills* (search by number, name, NH-…, phone, dates, status), *Dues* (who owes what), *Summary* for any dates (collected by mode, refunds, net, by category, by cashier, discounts, cancelled) with **Bills (CSV)** and **Payments & refunds (CSV)**. The counter's *Day summary* and *Hospital today* now count money from the bills (fees of visits saved before billing started still count the old way, so nothing is counted twice). |
| Patients | Dashboard → **Bills**: the patient's own bills (counter and pharmacy) with a PDF, when the register entry is linked to their account. |
| Pharmacy | Dashboard → **Pharmacy** (Pharmacy staff, Director, owner; Management staff see stock, alerts and reports only). **Dispense**: today's doctor prescriptions from OPD (with the matching medicine suggested — check it and type the quantity), or a registered patient, or a walk-in customer; type the medicine, Enter; the batch with the nearest expiry goes first, an expired batch is never sold, and too little stock is refused with what is there. Saving makes a **Pharmacy bill** (same numbers) and prints the receipt. **Stock & batches** with each item's ledger, stock-count adjustments and write-offs (reason needed). **Purchase entry** (supplier, invoice, one line per batch: batch no., expiry month, quantity, cost, MRP). **Alerts**: at or below the re-order level, expiring in 90 days, expired (write off with a reason). **Reports**: sales for any dates (CSV), stock value at cost and MRP, and a check that every batch equals its ledger. |
| Loading the opening stock | Pharmacy → **Medicines & opening stock** → **Download template** → fill one row per batch in Excel (Name, Generic, Form, Strength, Unit, Rack, Reorder level, MRP, Batch no, Expiry `YYYY-MM`, Qty, Cost rate, Supplier) → save as CSV → **Upload**. A medicine already in the list (same name, strength and form) is not added twice; each row with a quantity adds a batch. Rows with a mistake are listed and skipped — fix them and upload just those rows again. |
| PDFs in Nepali | Lab, USG / Echo and bill PDFs print Nepali (Devanagari) names, addresses and notes with the Mukta font that is already on the website. |
| Sign-in limit | Only wrong passwords count: 10 wrong tries for one email from one network in 15 minutes, and 60 wrong tries from one network for all emails. Staff signing in one after another from the same hospital network are no longer blocked. |
| Records | New data files `prices.json`, `bills.json`, `bseq.json`, `phItems.json`, `phBatches.json`, `phMoves.json`, `phSales.json`, `phPurchases.json`; logs `billing-audit.log` and `pharmacy-audit.log`. Nothing already saved is changed. |

## 1e. Phase 5 (Dec 2026) — ward, Emergency, patient record, backups

| Feature | Where it is |
|---|---|
| Beds | Dashboard → **Ward & admissions** → *Beds* (Director, owner, Management). **Create starter beds** makes General ward G-1…G-10, HDU H-1…H-3 and Cabin C-1…C-4 when there are none. Each bed has a ward, a name and a daily rate — either a *Bed* row of the price list or a rate typed on the bed. A bed with a patient in it cannot be switched off. |
| Bed board | Dashboard → **Ward & admissions** (nursing, doctors, counter, management, Director, owner). One card per bed: free, or the patient (name, age / sex, IP no., day of stay, consultant, allergy) and, for doctors and nurses, the latest **NEWS** early-warning score (green / amber / orange / red — for guidance only). |
| Admitting | **Admit a patient** on the board, **Admit** on the counter desk's patient screen, on the patient record, or from an Emergency visit. The patient must be in the hospital register (`NH-…`); each admission gets an IP number `IP-8384-0001` (Nepali fiscal year; the count starts again each year). One open admission per patient and one patient per bed. Bed moves are kept as a history (**Transfer**). |
| The admission | Tabs: *Overview*, *Notes* (doctors write S-O-A-P progress notes, nurses nursing notes), *Vitals* (temperature °F or °C, pulse, BP, breathing rate, SpO₂, oxygen, consciousness, GCS, pain, blood sugar, intake / output; out-of-range values red; small trend charts; NEWS2 worked out on the server), *Orders* (doctors only: medicine, IV fluid, investigation, diet, nursing; *Stop* or *Change*), *MAR* (this shift's doses — OD 08 · BD 08, 20 · TDS 08, 14, 20 · QID 06, 12, 18, 22 · HS 21 · q6h · q8h · q12h · STAT · SOS; a dose is *due* from 30 min before and *overdue* after 60 min; given / held / refused, held and refused need a reason), *Charges & bill*, *Discharge*. Nothing clinical is ever deleted or overwritten: a wrong entry is **struck through with a reason** and the corrected entry is saved next to it. |
| Charges, deposits and the final bill | *Charges & bill*: bed days are counted by Nepal midnights from each bed's rate (at least 1 day); other charges come from the price list at its price (nursing, procedures, investigations…). Cashiers take **deposits** (each gets an advance receipt). After discharge the cashier makes the **Final bill** (bed days + charges); the deposits are taken off it, so money is never counted twice. Pharmacy bills made during the stay are listed for information only — they are already billed. Only the Director, owner or Management can cancel a charge (reason needed). |
| Discharge summary | *Discharge* tab (doctors write it; nurses can read it): final diagnosis, course, procedures, condition, medicines, advice, follow-up date (BS). **Save draft** → **Finalise and discharge** (type: Discharged, LAMA, Referred, Absconded, Death — each prints its own wording) frees the bed. A final summary can be **amended** with a reason; the PDF shows the amendment. Patients with a linked account get it in *My hospital record*. |
| Printing | On the admission: **Face sheet** (A4, with barcodes and consent lines), **Wristband** (250 × 25 mm, name, IP no., allergy, barcode), **Vitals chart** (A4 landscape). Discharge summary as PDF (Nepali prints with the Mukta font). |
| Emergency | Dashboard → **Emergency**: **New arrival** for a registered patient, or **quick registration** for an unknown / unconscious patient (gets an `NH-…` number marked *provisional*; the counter completes the details, which clears the mark). Each visit gets `ER-8384-0001`. Board sorted Red → not triaged → Yellow → Green → Black. Triage, vitals with NEWS, treatment notes (corrections struck through), **MLC** (medico-legal: police informed, details), outcome (discharged, referred, LAMA, died, brought dead; *Admit* opens the admit form) and Emergency charges billed by the cashier. Counter staff see the board without clinical details. |
| Patient record | Dashboard → **Patient record** (any active staff; links from the counter desk, ward, Emergency and USG lists). One timeline per hospital patient; each role sees its own part (bills only for cashier roles, clinical entries only for doctors and nurses, lab and pharmacy staff see the identity only). Counter and management staff link a patient to their **website account** by the account's email (shown first, then confirmed); only the Director, owner or Management can unlink. Every link and unlink is in the activity log and the patient gets a notice. |
| My hospital record | Patients: Dashboard → **My hospital record** — hospital number with barcode, discharge summaries (PDF), USG / Echo reports, bills, visits, Emergency visits, lab reports and the next follow-up date. |
| Activity log | Dashboard → **Activity log** (Director and owner): who did what and when from the counter, billing, pharmacy, ward, Emergency, backups and every doctor's OPD log, newest first, with a filter and search. |
| Backups | Dashboard → **Activity log** → *Backups* (Director and owner). **Download a backup now** gives one `.tar.gz` with every data file, the doctors' OPD cards and a list of private uploaded files (the files themselves and website photos are not in it). It holds patient data and the **password hashes** of all accounts — keep it on a computer or drive the hospital controls. The server secrets (`.env`) and sign-in sessions are never in it. At most 6 downloads an hour; each is logged. |
| Records | New data files `beds.json`, `admissions.json`, `ipseq.json`, `ipNotes.json`, `ipVitals.json`, `ipOrders.json`, `ipMar.json`, `ipCharges.json`, `erVisits.json`, `erseq.json`; logs `ipd-audit.log`, `er-audit.log`, `admin-audit.log`; folder `backups/`. Bills get two new kinds of entry (`advance` deposits and the final bill's *advance* payment line); nothing already saved is changed. |

## 1f. Phase 6 (Dec 2026) — Lab portal

The hospital's own laboratory system at **`/lab.html`** (or `/lab`; Dashboard → **Lab portal**). Dates are Nepali (BS), Nepal time; money is in rupees.

**Laid out like MediMaster (Dec 2026, `public/assets/lab10.js`, `lib/lis-inv.js`).** The left menu uses MediMaster's groups and names (Pathology Lab: Lab Dashboard, Sample Collection, Investigation, Quick Report, TestWise Inv, Special Report, To Do List, Print Report, Day Register; Lab desk; Outsource; Home Collection; Clients; Analysis; Setup: Test Setup, Test Group, Test Package, Signature / Approver Setup, Print Design, Reference, LIS Mapping …); on a phone it opens from **Menu**. Feature switches still hide entries (and empty groups). **Lab Dashboard** (`GET /api/l/x/dash`, feature `labTools`), as plain as MediMaster's: tiles Today / This month (BS) / Total bills, Patients, Doctors, Pending (each bill tile opens Investigation), bills per day this month with NIKO's own net and received money, the last 10 bills and doctors by bills this month — MediMaster's copied bills counted with ours; the rest is in Analysis. **Investigation** (`GET /api/l/inv?tab=&approval=&client=&ref=&from=&to=&q=`): tabs All / Pending / Partial / Completed / Dispatched, approval / client / referred-by filters, dates, search; per bill View, ✎ Results (opens Quick Report), Print (print design) and More (report PDF, sample label, WhatsApp / email / SMS, cancel); bulk print and send. Quick Report's grid reads Sn, Particular, Finding, Flag, Ref-Range, Unit, S, Print, with **Expand columns**; Print Report has **Print worklist**; tests have a **test group**. What matches MediMaster and what is left: `docs/lab-medimaster-parity.md`.

**The rest of MediMaster's lab features (Dec 2026).** Collect / Receive open MediMaster's Collect Sample dialog: quantity, labels to print (1–10, the label PDF prints that many) and remarks per tube. Quick Report has **Test group** and **Particular** filters above the grid. The **To Do List** switches between test-wise and bill-wise (approve a bill's waiting tests at once) and remembers which lists to show on that computer. Test Setup has **Category**, **Service type** (columns and filters in the list) and **Approvers of this test** (they sign that test's report instead of the department's signatories). **Test Package** can have a rate and discount per test and a package discount; the net becomes its price and an order shares it by the lines. **Units** (Setup → Test Group & lists) are added, renamed everywhere and removed, and offered in the unit boxes. Clients have **Commission %** (shown on the statement), **Marketing officer**, **Copy rates from another client** and **Import from Excel / CSV** (preview, then import). Outsource dispatch takes **courier, tracking no. and expected date**, and late reports are flagged **overdue**. Analysis has **Peak hours** and **TAT** charts (with CSV). Collection Requests has a **today dashboard** and refreshes every 30 s. **Notify by WhatsApp (automatic):** when the whole bill is approved and the lab setting is ticked, the report link is sent through the Meta Cloud API once `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID` are set (Messages & layout says when they are missing; the desk keeps the one-tap link).

**MediMaster bills in the main lab screens (Dec 2026).** While the lab still bills in MediMaster, every bill the lab PC sync copies (`lisMM.json`, feature `labArchive`) also shows in **Investigation** and on the **Lab Dashboard** as a normal bill on its MediMaster date, with a small **MediMaster** chip (`source: 'mm'` rows from `lib/lis-inv.js`). Tabs: MediMaster *pending* → Pending (approval *waiting* once any result is typed, else *not entered*), *completed* → Completed, *dispatched* → Dispatched, *cancelled* → Cancelled; a bill with no date shows only under All dates or a search. Tests are its test groups (our short code when the name is one of our tests). Search (name, bill no., lab no., MediMaster patient id, phone), Client / agent (MediMaster's agents are listed as "… (MediMaster)", id `mm:<name>`) and Referred by work on them too. **View** opens the copied report (`#mm/<id>`), **Print** its PDF on the print design (`/api/l/mm/reports/<id>/pdf?print=1`), More → View report has the letterhead; Print selected prints ours as one PDF and opens one PDF per MediMaster bill; Send selected leaves MediMaster bills out (they are sent from MediMaster). The Lab Dashboard counts them in bills registered / pending / completed / dispatched, tests, tests approved, abnormal, the trend and Top tests, and lists pending MediMaster bills of the last 14 days under Pending tests; Tests by group / department stay ours only. Both screens say up to when MediMaster's bills were copied (`mmSync`), and an empty list says when the last copy was if it is older than the dates asked for. A NIKO order with the same bill no. as a MediMaster bill is shown once (ours). The lab PC extension now copies **pending** bills too (`AGENT.skip` is empty), so today's bills appear before they are approved.

| Feature | Where it is |
|---|---|
| Who uses it | Active **Lab** staff, the Director and owner. The Director gives each lab account its lab roles in Dashboard → **People & access**: *reception*, *phlebotomy*, *technician*, *verifier* (pathologist), *lab-admin*, *rider*. A lab account with no roles chosen has reception + phlebotomy + technician. Two new staff types sign up on the website and are approved by the Director: **Lab client / collection centre** (sees only its own centre's desk) and **Rider** (sees only their own pickups). |
| Masters | Lab portal → **Masters** (lab admin changes, others read): about 60 starter tests with parameters, units, decimals, reference ranges by sex and age band (days / months / years, pregnancy), critical (panic) limits, delta-check limits, formulas (MCV, MCH, MCHC, INR, eGFR CKD-EPI 2021, indirect bilirubin, globulin, A/G, LDL Friedewald, VLDL, TC/HDL, corrected calcium — worked out on the server; only + − × ÷ ^, brackets, min, max, abs, ln, log10), choice lists with their normal answers, profiles and packages with their own price, specimens, containers, departments, referring doctors (outside doctors with commission %), lab personnel signatures (Masters → Signatures: role on the report, show on reports / print signature by default, duty hours, linked staff account, upload or draw the signature, import from the MediMaster reports), antibiotic panels, canned comments, histopathology templates, report settings (letterhead or plain paper with top margin, QR, footer, link days, QC rule). **Import / export** the whole test master as CSV (Excel) and **Bulk prices**. Prices are the **billing price list** rows (category Lab), so a price is changed in one place. **The starter ranges are textbook adult values — the pathologist must check every range, critical limit and formula before patients' reports are printed.** |
| New order | **New order**: find the patient in the hospital register (or register them — same register and number `NH-…` as the counter), type tests (↑ ↓ Enter), priority (routine / urgent / STAT), referring doctor, clinical notes, then **billing**: *cash* (a bill now, split payment, due allowed), *client credit* (on the client's account, billed on its periodic invoice), *admission* (charges on the patient's open admission, on its final bill), or *later*. One lab number per order `L-8384-000001` (per Nepali fiscal year) and one sample ID per tube (`…-A`, `-B`): tests with the same specimen and container share a tube. **Labels** print Code 39 barcodes (50 × 25 mm or 38 × 25 mm thermal labels). |
| Inbound | **Inbound** (reception): doctors' OPD lab orders (identity and the order text only), website home-collection bookings, ward investigation orders and client pickups. Each is matched to tests and accepted as an order. When an OPD order is verified the values go into that doctor's OPD card as before; a website booking moves new → scheduled → collected → processing → done, and the report goes to the booking account. |
| Samples | **Samples**: to collect (phlebotomy list, home and ward collections with addresses), collected, received, rejected. Scan a barcode in the top box to open the order or to mark a tube. **Reject** with a reason (haemolysed, clotted, insufficient…) makes a **redraw** tube that goes back on the phlebotomy list. |
| Results | **Worklist** by department / test with the TAT clock. Results show **L / H** for the patient's age and sex range and **LL / HH** for critical values; the patient's previous value and a **delta check**; culture & sensitivity (organisms, S / I / R per antibiotic) and narrative (gross, microscopy, impression) layouts; file attachments. Two steps: the technician **completes**, a **verifier** **verifies** (not the same person unless the lab admin allows it). A critical value cannot be verified until *who it was told to, and when*, is recorded. A verified result is **locked**; an **amendment** needs a reason, keeps the old value and prints *AMENDED* on the report. |
| Analyzers | **Analyzers** (lab admin): add a machine (ASTM, HL7 or CSV), map its test codes to our parameters, and get its **machine token** (shown once; rotate any time). Results come in by the **analyzer bridge** (see below) or by uploading the machine's export file (preview first). Machine values are saved as results to verify — never verified by themselves. |
| Analyzer bridge | `tools/analyzer-bridge.js` runs on a lab computer (Node 18, no packages): it listens for **ASTM E1381/E1394** (ENQ / ACK, checksums, NAK) or **HL7 over MLLP** and posts each message to the website with the token. If the internet is down, messages are kept in a spool file and sent later. Serial (RS-232) machines need a serial-to-TCP converter (instructions at the top of the file). Every analyzer must be tried with the real machine and its codes checked before patients' results are imported. |
| Reports | A4 PDF with the letterhead (or plain paper), patient details, collected / received / reported times, results by department, flags in bold (critical in red), pathologist's comment, amendments, signatures of the lab personnel on the report (in rows, wrapping), page numbers and a **QR code**. The QR opens `/v/…` which says the report is genuine (lab no., date, initials, status) and **shows no results**. **Dispatch**: print many at once, send to the patient's website account, a **WhatsApp one-tap link** for the desk, email or SMS (SMS needs its keys, section 5) with a **signed download link that expires** (14 days by default), to the referring doctor, or to the client. **Cumulative report** of a patient's values over time (table + chart, PDF). |
| Clients, pickups and riders | **Clients** (lab admin): collection centres, clinics, corporates and partner labs — % off or own rate list, credit limit and days, their report header, desk accounts. **Pickups**: the centre requests a pickup in its desk; the lab assigns a rider; the rider marks reached / collected (tubes, money taken) and may share their location until collection; the centre follows it until *reported*. **Batch inward** records how a box of samples arrived (count, cold chain, temperature, condition). |
| Client money | Client orders are on credit. **Invoice** makes one bill (in billing, kind *client*) for the period's orders; **Receipt** pays the oldest invoices first. **Statement** (PDF / CSV) with ageing 0–30 / 31–60 / 61–90 / 90+ days and the running ledger; the centre sees its own statement. |
| Outsourcing and commission | **Outsource**: tests sent to a partner lab, a dispatch manifest `OUT-0001`, receipt of the partner's report, cost and margin. **Reports → Commission**: referring-doctor commission (outside doctors by %, per-test overrides; in-house doctors if set), mark paid. |
| QC and quality | **QC & logs**: control materials (lot, level, mean, SD), daily runs with **Westgard rules** (1-2s warning; 1-3s, 2-2s, R-4s, 4-1s, 10-x reject) and a Levey-Jennings chart; *Report settings → QC rule*: off, warn, or **block verification** until today's QC passes. EQA log, temperature logs (fridge, freezer, room, incubator; out of range flagged), non-conformance / incident log. **Stock**: reagents and consumables by lot and expiry (oldest expiry used first), use per test, low-stock and expiry alerts; equipment with maintenance and calibration due dates. |
| Reports (MIS) | **Reports**: tests and revenue by test / department, TAT compliance, rejections, critical values, amended reports, workload by staff, clients, referring doctors, outsourcing, positivity (dengue, malaria…), the lab register — for any BS dates, each as **CSV**. The lab's own activity log (lab admin; also in the Director's Activity log). |
| Elsewhere | The **patient record** shows lab-portal orders (results for doctors, nurses and lab staff; counter and management see only that a report exists). **My hospital record** lists the patient's lab reports. The old dashboard **Lab** tab stays (OPD orders, home collections, the email-bridge inbox) with a link to the portal. Security fix: editing a patient at the counter can no longer change the linked website account (link / unlink only from the patient record). |
| Records | New data files `lisTests.json`, `lisPanels.json`, `lisMasters.json`, `lisClients.json`, `lisOrders.json`, `lisSeq.json`, `lisAnalyzers.json`, `lisPickups.json`, `lisBatches.json`, `lisInvoices.json`, `lisQc.json`, `lisStock.json`, `lisLogs.json`, `lisKeys.json` (the key that signs report links — keep it private); log `lis-audit.log`. Lab bills and charges use the existing bills and admission charges. Nothing already saved is changed. |

**Compared with a commercial lab system (for example the one used today):** everything above runs on the website, so there is nothing to install except the small bridge for analyzers. Honest limits: (1) the website is in the cloud and **cannot be cabled to an analyzer** — each machine needs the bridge on a lab computer (and a serial-to-TCP converter for RS-232 machines); (2) **automatic WhatsApp** sending needs the hospital's Meta WhatsApp Business keys (section 5) — until then the desk sends with a one-tap link; (3) **IRD CBMS e-billing sync** and **insurance / SSF claims are not built**.

## 1f-2. Old reports from MediMaster (Dec 2026)

Until the lab works fully in our portal, staff keep typing reports into MediMaster. Those reports are copied here, **read only**, so doctors, the patient record and the clinic site can use them.

| What | Where |
|---|---|
| Old reports | Lab portal → **Old reports**: search by name, phone, bill no. (`NA/01079/B`), MediMaster patient id or test; open a report to see every result with flag, unit and range; **Print / PDF** on our letterhead; other reports of the same patient. |
| Copy (sync) | Lab admin: **Make the sync key** (shown once). On the lab computer, in Chrome with MediMaster signed in: F12 → Console, paste `/tools/medimaster-sync.js`, then `NikoMMSync({ key: '…' })`. It only *reads* MediMaster (the list and each report's results, as MediMaster's own edit page does) and sends new or changed reports. Run it again any time. |
| Patient record | Matching old reports (same phone and first name) show for lab staff, doctors and nurses. |
| Clinic site feed | `GET /api/l/mm/feed?phone=…&name=…` with header `X-Feed-Key` = Railway variable **`LAB_FEED_KEY`** (16+ characters, server to server only). |
| Switch | Feature **Old reports from MediMaster** (`labArchive`). Data file `lisMM.json`. |

**Lab PC live sync (tools/medimaster-extension, v1.1).** A Chrome extension on the lab computer reads MediMaster in the background (GET calls under /api/ only) and posts each finished bill to `/api/l/mm/import` as `{ raw: [{ row, detail }] }` with the sync key; the server shapes it (`shapeRaw` in lib/lis-mm.js). Its settings come from `GET /api/l/mm/agent` (defaults `AGENT` in lib/lis-mm.js; on/off, minutes, re-check days and a note editable in Old reports → Lab PC sync) and it reports back with `POST /api/l/mm/agent/ping`. Bump `AGENT_VERSION` with the manifest version so the lab PC shows "NEW".

**MediMaster data: patients, doctors and the dashboard check (part of Old reports, `lib/lis-mm-people.js`, `public/assets/lab12.js`).** For the full switch-over, MediMaster's doctors (`GET /api/Doctor/GetDoctorList`) and registered patients (`/api/Patient/PatientDetails` rows) are read in the lab's signed-in MediMaster tab and posted raw to `POST /api/l/mm/people` as `{ doctors: [≤ 200] }` and/or `{ patients: [≤ 500], page, total }` (`reset: 'doctors' | 'patients' | true` empties first) with the sync key (`X-Sync-Key`, CORS for medimastererp.com and app.medimastererp.com) or a signed-in lab admin. The server shapes them (no pictures, logins or availability lists; strings capped; MediMaster dates read with `mmDate`) and keeps them by MediMaster id in `lisMMPeople.json`; a second run updates. Lab portal → MediMaster → **MediMaster data** (lab staff view; lab admin types MediMaster's dashboard figures): **Totals** compares NIKO's copy with MediMaster's dashboard — patients = different patients on the copied bills (MediMaster patient id, else name + mobile), doctors copied, bills in all / this BS month / today (bill date, Nepal) / pending — as *Match* or *Differs by ±N* (`GET /api/l/mm/people/summary`, `POST /api/l/mm/people/dashboard`); **Doctors** (`GET /api/l/mm/people/doctors`); **Patients** with search and each patient's copied bills (by patient code or id; `GET /api/l/mm/people/patients`, `…/patients/:id`). MediMaster's active doctors not already ours by name are offered as typed **Referred by** names (New order: "From MediMaster"; New report: "MediMaster doctor"); its patients are suggested in the New order and New report patient boxes (`/api/suggest?kind=patient,mmpatient`, tag *MediMaster*) and picking one fills name, age, sex, phone and address — the NH- record is made only when staff press Register / make the report. Audited as `mm-people`, `mm-people-dash`.

**Test setup from MediMaster (feature `labMasterImport`, part of Old reports).** MediMaster's tests are carried over into our own test list in two steps, and MediMaster stays read only:

1. **Stage.** A script in the lab's signed-in MediMaster tab reads `GetTestReferanceData` and each test's `GetEditDetails` and posts them, raw, to `POST /api/l/mm/masters` as `{ ref, tests: [≤ 40], reset }` with the sync key (header `X-Sync-Key`, CORS for app.medimastererp.com) or a signed-in lab admin. `reset: true` empties the staged tests first. Nothing in our tests changes; the data waits in `lisMMMasters.json` (`{ ref, tests: { [Id]: raw }, findings: [], at, by }`).
2. **Preview and apply.** Lab portal → **Test setup from MediMaster** (lab admin; `GET /api/l/mm/masters/preview?q=&status=&group=&page=`, one row `GET /api/l/mm/masters/test/:id`) marks each test as *new*, *matches one of ours* (same code, name or short name, or carried over before), *already carried over* (same data, by `t.mm.hash`), *switched off in MediMaster* or *needs a fix* (with the reason). `POST /api/l/mm/masters/apply` with `{ ids: [...] }` or `{ all: 'new' | 'match' }` goes through the normal test checks (`readTest` / `readParam`).

Rules: our prices win — MediMaster's rate is only shown (and kept in `t.mm.rate`); a new test gets its own price row **without a price**, an updated test keeps its price, code, decimals, critical / delta limits, worked-out formulas, choice lists and the parameters only we have. Every parameter carried over is marked **review** for the pathologist. MediMaster formulas, paragraphs, remarks and age-band ranges (MediMaster does not say the age unit) are written into the test notes under "— From MediMaster". Missing departments, test groups (`t.group`, list `M.groups`) and units (`M.units`) are added. Running it again with the same data changes nothing. Every apply is in the lab audit log (`mm-masters-*`).

**Quick Report (feature `labQuick`, part of the Lab portal).** Typing the whole bill at once, as in MediMaster's Quick Report, but in our portal (`public/assets/lab7.js`, `lib/lis-quick.js`):

- **Open a bill:** Lab portal → **Quick Report**, or **Ctrl + .** / **Alt + Q** anywhere in the lab portal. Type the lab no. (or just its number, `12`), bill no., sample ID, patient name or phone; ↑ ↓ and Enter pick from the list. Today's orders come first, then those still waiting for results (`GET /api/l/quick/find?q=`).
- **One grid:** every test of the order and every parameter, under test and group headings: result box, flag (L / H, LL / HH critical, A for an answer that is not normal; worked out as you type from the patient's age / sex range, with the same `lis-core.js` code as the server), unit and range. Choice answers are suggested from the list; text answers are a small box; formulas (MCV, MCH …) are grey and fill themselves; **range under review** marks a range the pathologist has not checked. Culture tests stay on the order page.
- **Keys:** Enter or Tab next box, Shift + Enter back, **Alt + N** *All normal* (fills empty boxes that have a default or normal answer), **Ctrl + Enter** save, **Ctrl + Shift + Enter** save, approve (verify) and open the report PDF; then the open box is back for the next bill, with Print buttons for the one just approved.
- **Rules:** saving goes through the normal result entry and verification (`L.enterResult`, `L.verifyOrder` in `lib/lis-results.js`, `POST /api/l/quick/:id/save` with `{ items: { itemId: { values, narrative } }, verify }`), so the checks, the critical-value note, the audit log and the history are the same. A test with every number / choice box filled is saved as complete, otherwise as partial. **Typing results here marks the sample collected and received** (written in the order history); the order page still asks for the sample first. Approved tests are not changed here (use Amend on the order page).
- **New report, no bill (feature `labQuickNew`, under `labQuick`; `public/assets/lab11.js`, `lib/lis-quick-new.js`):** Quick Report → **New report (no bill)**, the menu entry under Pathology Lab, or **Alt + R**. One keyboard screen: patient name, age, sex (required), phone, address, referred by (suggests our doctors, outside doctors and names typed before) and sample time (now). A hospital patient with the same phone or name is offered (**Alt + L** uses it); otherwise a provisional register entry is made, as the ER does. Investigations: search the test list by name, short name or code (Enter adds), or **+ Type a new investigation** (**Alt + T**, or Enter on “Type … as a new investigation”) with rows (what is measured, unit, range, result). A typed investigation is saved as a real test (`adhoc: true`, code `ADH001` …, no price, every range *under review*) so it can be picked next time; “4 - 11” / “< 5” give L / H flags, a word range (“Negative”) is the normal answer. **Ctrl + Enter** makes the order through `L.createOrder(…, { noBill: true })`: lab no. and sample IDs as usual, no bill, prices 0, `money.mode = 'nobill'`, `noBill: true`, source `quick-manual`; samples are marked collected at the typed time. Then the Quick Report grid opens with the cursor on the first result box (typed results already filled in); Ctrl + Shift + Enter saves, approves and prints with the chosen print design. The lab billing summary leaves these orders out and they cannot be billed from the order page. Needs the *enter results* permission (`POST /api/l/quick/new`, `GET /api/l/quick/new/match`, `GET /api/l/quick/new/referrers`); everything is in the lab audit log (`register`, `test-adhoc`, `order`, `quick-new`).
- **Self-verification:** the owner allows one person to enter and approve a report, so *Allow the same person to complete and verify* (`allowSelfVerify`) is now on by default, and was switched on once for existing data (`selfVerifyDefaultApplied`). The lab admin can switch it off in Masters → Settings, and it then stays off.

## 1f-3. Lab printing and report extras (Dec 2026, phases 2 and 4 of the lab upgrade plan)

Five switches in **Features on / off** (group Lab portal). Server: `lib/lis-pad.js` (routes), `lib/pdfmerge.js` (joins PDFs, no extra packages), report drawing in `lib/lis-report.js`. Screens: `public/assets/lab8.js`.

### Particulars and letterhead on lab reports
- Every lab report, ours and the copied MediMaster ones, prints name, age / sex, address, lab no., registration, collection and reported dates (BS), report status, referred by with the doctor's degrees, specimen, and the staff with their NHPC numbers. Details that were never recorded are left out or shown as "—".
- **Report status**: *Final* when every test of the order is approved, *Partial* while some are not, *Final (amended)*, or *Preliminary* for the lab's draft.
- Views and sent copies use the laboratory's own letterhead (`labLetterhead` in `lib/labpdf.js`). Prints on the pre-printed pad still have no letterhead. Bills, certificates and other documents keep the hospital letterhead.

### Print designs and pad printing (`labPad`)
- **Lab portal → Print designs** (lab admin): "With letterhead" (the usual PDF) and "Without letterhead (pre-printed pad)", plus your own designs. A pad design keeps blank space at the top, bottom, left and right (mm) and can change the font size. The report is moved into that box and shrunk evenly only if the box is narrower than usual.
- **Print calibration page**: millimetre rulers along the top and left edges, the printable box with its offsets, and a 100 mm check line. Print it at 100 % on a pad sheet, read off where the pad's header and footer are, adjust, and print it again.
- **Print vs view / send.** The lab prints on letter-pad paper that already has the hospital letterhead printed on it, so every staff **Print** (order page Print report, Quick Report Ctrl+Shift+Enter and its Print button, Investigation list Print and Print selected, Print reports list, Verified reports to send → Print, combined report, old MediMaster reports) uses the lab's **print design**: by default the pre-printed pad (`printDesign`, default `pad`) — no hospital header, the pad's blank top and bottom gaps. Every **view or send** — View report / Preview, the patient's links (`/r/…`, WhatsApp, email, SMS), the patient's website account, the client centre's copy, the patient record and doctors' views, old MediMaster reports opened from the record — always has the hospital letterhead (`viewDesign`, fixed `letterhead`), whatever the print design or the old plain-paper setting says.
- In code: `L.reportOpts(req, intent)` in `lib/lis-report.js` turns a request into report options; a route is a print when it has `?print=1` (the lab's print design) or `?design=<id>` (that design, picked next to a Print button for an odd case), otherwise a view. Bulk print and the combined report are always prints. With `labPad` off a print falls back to Lab settings (letterhead or plain-paper margins, `?lh=`).
- Every print button has a **Print design** choice. A pad design picked there is remembered on that computer (browser storage); picking the letterhead lasts only until the page is reloaded. Otherwise the lab's print design applies.
- **Use MediMaster's margins** (Print designs, on a pad design): reads the margins out of MediMaster's staged print designs (store `lisMMMasters.json` → `ref.printDesign[]`, the "Without LetterHead" one first) — `@page` margin, `html`/`body` margin and padding, a header / footer spacer (a class or id with header/top or footer/bottom and a height, or an empty element with a height before the first or after the last text), `design_Extra` keys such as `marginTop`; mm, cm, in, pt, pc or px (96 dpi) — and fills the pad design's blank space. Check it on the calibration page and save. `GET /api/l/pad/mm-designs` (lab admin, `no-store`) returns each design's name, page size, type, extra, HTML length and raw HTML with `suggested {top,bottom,left,right}` and `found` (what was matched). Parser: `lib/lis-mmmargin.js`.
- Margin limits are the same everywhere: top and bottom up to 100 mm, left and right up to 50 mm (`MARGIN_MAX` in `lib/lis-pad.js`, also used by Lab settings).
- Routes: `GET/POST /api/l/pad/designs` (`printDesign` in the body sets the print design), `GET /api/l/pad/calibration.pdf`, `GET /api/l/pad/preview.pdf`, `GET /api/l/pad/mm-designs`. Report PDF routes accept `?print=1` and `?design=<id>`. Store: `lisDesigns.json`.

### Report row controls (`labRowCtl`)
- On the order page and in Quick Report, untick **On report** to leave a row off the printed report. Per test, you can also tick **New page** (the test starts on a new page) or **No comments on report** (its note, result notes and culture comment are not printed).
- Saved on the order item as `hide`, `pageBreak` and `noInterp` through `POST /api/l/orders/:id/items/:itemId/rowctl` (technician or verifier; only a verifier can change an approved test). The change is recorded in the order history and the audit log. With the switch off, every row prints again.

### Combined report (`labCombined`)
- On the order page, **Combined report…** lists the patient's orders that have approved tests. Tick two or more to get one report: one patient header with every approved test, grouped by department (with the date when the orders were on different days).
- Routes: `GET /api/l/combined/:orderId` and `GET /api/l/combined.pdf?ids=a,b&design=`. Downloads are logged on each order.

### PDF as the report (`labPdfReport`)
- Under a test on the order page, **Upload a PDF as the report** takes an outside lab's report or a scan (PDF, up to 10 MB). The file must start with `%PDF`, must open, and must not be password-protected. Choose **After our report page** or **Alone (no page of ours)**.
- The upload counts as the result, so the test is complete and ready to approve. Once approved, the PDF goes out with the report on every copy: print, link, patient account and combined report. Taking it off, or replacing it, keeps the old file in the test's files.
- Files are kept private like the other lab uploads (`lis-*.pdf` in the private uploads folder). Routes: `POST/DELETE/GET /api/l/orders/:id/items/:itemId/report-pdf`.

### Finding templates (`labFindings`)
- **Lab portal → Finding templates** (lab admin): for each test, save named texts with an optional short code. Each one goes into the test's note, a narrative field (gross, microscopy, impression) or a text result.
- On the order page and in Quick Report, **Insert a template…** puts the text in. You can also type `.code` and press Tab in any box of that test (for example `.nad`).
- Stored in masters (`M.findings`). Routes: `GET /api/l/findings`, `POST /api/l/findings`, `DELETE /api/l/findings/:id`.

## 1f-4. Lab approvals, permissions, analysis and day register (Dec 2026, phases 5 and 7 of the lab upgrade plan)

Four switches in **Features on / off** (group Lab portal). Server: `lib/lis-approve.js`, `lib/lis-perms.js`, `lib/lis-analysis.js`; screens: `public/assets/lab9.js`. Approving is still the usual verify (`L.verifyOrder` in `lib/lis-results.js`); nothing approves another way. One person may still enter and approve (`allowSelfVerify`, on by default).

### Approvals: hold, send back, release, signature ticks (`labApproval`)
- **Lab portal → Approvals**: tests waiting for approval, on hold, sent back and approved, with filters for dates, department, test group and a search box. A verifier can **Approve**, **Hold…**, **Send back…** and **Release** from the list. The same buttons are under each test on the order page.
- **Hold** needs a reason. A held test cannot be approved, and if it was approved already it is left off the PDF, links and patient copy (listed as "pending") until it is released.
- **Send back** (MediMaster's Reject) needs a reason. The test goes back to result entry with its results kept, and the technician sees "Sent back to you: …" on the order page and in Approvals until they complete it again. The reasons stay in the test's approval history.
- **Signatures on this report** (order page and Quick Report, approved orders): for each person in Masters → Signatures, **On report** (the name block prints) and **Signature** (the picture prints). When the order is approved they are ticked from the person's defaults: “Show on reports by default” for the report's departments / test approvers (only while on duty, if duty hours are set), plus a linked person who entered or approved it; “Print signature image by default” for the picture. Changes are saved on that order; **Back to the defaults** undoes them.
- Every step is written to the order history and the lab audit log (`hold`, `release`, `send-back`, `approver-ticks`). With the switch off, holds are ignored and each report prints the people from their defaults; the saved holds and ticks stay.
- Routes: `POST /api/l/orders/:id/items/:itemId/hold | release | sendback`, `GET/POST /api/l/orders/:id/approvers`, `GET /api/l/approvals`.

### Permissions (`labPerms`)
- **Lab portal → Permissions** (lab admin): lab roles (reception, sample collection, technician, verifier, lab admin) against actions (see, enter results, approve / hold / send back, amend, print and send, cancel, settings, masters). The ticks start as the usual role rules, so nothing changes until the lab admin changes a tick. Changed cells are marked with what the usual rule was. **Back to the usual rules** undoes all changes.
- One gate in front of every `/api/l` route checks the matrix. It refuses an action taken away from all of a person's roles and lets through an action the matrix gives. The Director and owner are never limited, and the Permissions screen always stays with the lab admin.
- Stored in masters (`M.perms`, only the differences, plus `M.permsHistory`). Routes: `GET/POST /api/l/perms`, `POST /api/l/perms/reset`.

### Analysis (`labAnalysis`)
- **Lab portal → Analysis**, three tabs:
  - **Test-wise**: orders, tests, patients, test value and billed totals; a bar chart of tests by day and of the top tests; tables by test, department, test group, referring doctor and day.
  - **Abnormal results**: every value flagged L / H / LL / HH / A, with counts by test.
  - **Search results**: find a word or phrase in results, notes, culture and narrative reports, for example "positive" with the test Widal. Results show counts by test and by day.
- Each table has a CSV button. The value of a test is its share of the bill, the same figure as Reports → Tests, so the totals match that report.
- Routes: `GET /api/l/analysis/summary`, `/abnormal`, `/search` (`?from=&to=`, filters, `&format=csv`).

### Day register (`labRegister`)
- **Lab portal → Day register**: the paper log book for one day. It lists every order with lab no., time, patient, NH no., age / sex, referring doctor, tests, sample status and a short result summary (up to four values per test; for longer tests, the values outside the range). The day can be printed as an A4 landscape PDF with "Entered by" and "Checked by" lines, or downloaded as CSV.
- Routes: `GET /api/l/register?date=`, `/api/l/register.pdf?date=`, `/api/l/register.csv?date=`.

## 1g. Phase 7 (Dec 2026) — switches, doctor share, staff & HR, app, queue, OT, certificates, passkeys, manual

| Feature | Where it is |
|---|---|
| Features on / off | Dashboard → **Features on / off** (Director, owner) and Website admin → *Features*. Each service (booking, counter, billing, ward, lab and its parts, HR, queue, OT, certificates, passkeys, the manual, the app…) can be switched off: its tabs, buttons and pages close and the server refuses its addresses. Saved data stays and comes back when it is switched on. Backups, the activity log and the switches themselves cannot be switched off. Every change is in `features-audit.log`. |
| Doctor share | Dashboard → **Doctor share** (Management, Director, owner). Each bill item, ward charge and lab test can carry the doctor it belongs to. Rules per doctor: % or fixed amount by item group; the share is worked out from **paid** money (refunds taken off). Statement per doctor and period, PDF and CSV, mark paid. Doctors see **My share statement**. |
| Staff & HR | Dashboard → **Staff & HR**: staff directory; **leave** (annual, sick, other) with balances per Nepali fiscal year from 1 Shrawan, holidays skipped, half days, approval by Management with notices, a leave calendar (doctors on leave get a clash warning for their OPD days — the schedule is not changed by itself); **duty roster** per department per week (shifts Morning / Day / Evening / Night, draft until published, copy last week, print); **attendance**: staff check in / out on their dashboard (on the hospital Wi-Fi or with location), month sheet with late, absent, leave and holidays, CSV, corrections with a reason. **Fingerprint attendance machines are not connected.** |
| Install as an app | Phones and computers can **install** the website (Android / Chrome menu → *Install app*; iPhone Safari → *Share → Add to Home Screen*). Icons are made from the logo. Only the website's own files (pages, styles, scripts, fonts, pictures) are kept for offline use; **patient data, reports and PDFs are never stored on the device**. Without internet an offline page shows the emergency number. A “New version” note appears after an update. |
| Lab portal tools | Lab portal → **Home** (today, this month, the fiscal year in BS or AD), **To-do** per role, **Test-wise** result entry, **Print list**, **Price list**, **Patients** (with dues), **Day end** (own collection; lab admin sees all), **Settings** (message wording, report layout: font size, columns, signature place, footer — with a PDF preview). |
| Waiting-hall screen | Dashboard → **Waiting-hall screens** (Director): **Make a screen link** (shown once) and open it on the TV: `/queue.html`. Per doctor and service: the token **now serving** and the next ones, English and Nepali, optional chime and spoken number. **No patient names** (the Director may allow initials). **Turn off** stops a link at once. **Call next** on the counter desk *Today* (desk, nursing, management) and on the doctor's OPD page (own queue only). Calling changes only the screen, never a visit. |
| OT schedule | Dashboard → **OT schedule** (doctors, nurses, Director; counter and management see the plan without procedures or notes). Day list: patient from the register (linked to the open admission), procedure, surgeon, anaesthetist, assistant, nurse, start–end, theatre; overlaps of a theatre or a surgeon are refused. **WHO surgical safety checklist** — Sign in, Time out, Sign out, in that order; a case starts only after Sign in and is done only after all three. Post-op notes are added, never changed; cancel needs a reason. **Print day list** (A4 landscape). |
| Certificates | Dashboard → **Certificates**: doctors issue **medical / sick-leave**, **fitness**, **referral letter** and **attendance** certificates in their own name, numbered per fiscal year and type (`MC-2083/84-0001`, `FC-…`, `RL-…`, `AS-…`), as a PDF on the letterhead with the doctor's NMC number and a **QR code**. The QR opens `/v/c/…`: genuine or withdrawn, number, type, date, patient initials, doctor — **never the diagnosis**. A wrong certificate is **voided** with a reason (numbers are not reused). Counter and management see the list without clinical text and do not open the PDF. |
| Fingerprint / face sign-in | Dashboard → **Settings** → *Fingerprint / face sign-in*: staff add a **passkey** for each phone or laptop (fingerprint, face or PIN), rename or remove it. **Use fingerprint / face** under the sign-in form on the website, the counter desk and the lab portal. The password keeps working. Works on `nikoaspatal.com.np` (and `localhost` for testing); patients, client centres and riders use the password. |
| Create staff account | Dashboard → **People & access** → **Create staff account** (Director): name, email, staff type, first password (**Generate**, **Copy sign-in details**). The account is active at once; at the first sign-in the person must choose their own password (until then every other screen and address is refused). **Set new password** on a staff member does the same for a forgotten password and signs them out everywhere. Both are in the Activity log (`admin-audit.log`, never the password). Self sign-up with approval is unchanged. |
| Who writes which report; Report formats | **Who writes**: each kind of report has default writers — **USG**: USG / Echo staff and doctors of Radiology & Imaging; **Echo**: doctors of Cardiology and Internal Medicine (other doctors can still read and print final reports, and finish or delete their own drafts). The Director changes it per person in **People & access** (and in *Create staff account*): *Use the defaults* or tick the kinds (none = cannot write). Dashboard → **Report formats** (Director; feature *Report formats*): add kinds of report (X-ray, ECG, Endoscopy, PFT quick starts or any other; name, code, PDF heading, default writers by staff type and department), and formats — new, **Copy to customise** a built-in one (the echo copy keeps FS, E/A, E/e′), duplicate, reorder, switch off, remove; hide a built-in format; fields with unit, reference and an optional formula (the lab's safe evaluator); **Preview PDF** of a sample report. Every new report keeps a copy of its format, so editing or removing a format never changes a report already written. New data files `reportKinds.json`, `reportFormats.json`, `reportFormatsHidden.json`; log `imaging-audit.log` (and People & access changes in the admin log). |
| Search suggestions (type-ahead) | Every staff search box shows a drop-down of matches from the 2nd letter: any part of the name (accents and capitals ignored), phone digits, NH-, lab, sample and bill numbers. ↑ ↓ and **Enter** (or a tap) pick one, **Esc** closes; picking fills the box and does what the box already does (search, choose the patient, open the order). Counter (find patient, bill patient), lab portal (header scan box, Investigation, Orders, Approvals, Old reports, new-order patient, Quick Report → New report patient, test list), dashboard (Billing bills, Pharmacy patient, Ward admit, Emergency, Patient record, USG / Echo, Certificates). The website suggests doctors, departments, conditions and lab tests from what is already on the page. Server: `GET /api/suggest?q=&kind=patient\|lab\|mm\|bill\|all` (staff only; each part follows its screen's own access rule; phone shown as last 4 digits). Switch: **Search suggestions while typing** (`typeahead`). |
| User manual | **`/#/help`** (Help on the dashboard, counter desk, lab portal and OPD page): role by role, English with Nepali headings, printable, only the parts of services that are switched on. The text is in `public/assets/help-data.js`. |
| Ward and Emergency text | Clinical notes, diagnoses and summaries now keep the signs **<** and **>** (“Hb < 7”). Every screen and PDF shows them as text. |
| Records | New data files `features.json`, `shareRules.json`, `sharePayouts.json`, `hrStaff.json`, `hrSettings.json`, `hrLeave.json`, `hrRoster.json`, `hrAttendance.json`, `hrHolidays.json`, `lisLayout.json`, `lisMsg.json`, `queue.json`, `otList.json`, `certs.json`, `passkeys.json` (public keys only); logs `features-audit.log`, `share-audit.log`, `hr-audit.log`, `queue-audit.log`, `ot-audit.log`, `cert-audit.log`, `passkey-audit.log`. Bill items and ward charges may carry a `doctorId`; nothing already saved is changed. |

**What we deliberately did not build:**

- **Fingerprint / face attendance machines** are not integrated — attendance is the dashboard check-in (and passkeys are for signing in, not attendance).
- No **payroll** or salary slips; HR stops at leave, roster and attendance.
- No automatic change of the doctors' OPD schedule when they take leave (a warning only).
- The queue screen does not change visits (seen / cancelled stays the desk's job) and shows no names.
- No anaesthesia record, implant register or OT stock in the OT schedule.
- No digital signature certificate (PKI) on certificates — the QR check page is the proof.
- Passkeys do not replace passwords, and the app keeps no patient data offline.
- IRD CBMS e-billing sync and insurance / SSF claims (as in Phase 6).

### Backups — please read

Every night after 2 am (Nepal time) the server saves a snapshot `backups/niko-YYYY-MM-DD.tar.gz` in the data folder and keeps the last 7. **These snapshots are on the same Railway volume as the data**: if the volume is lost or deleted, the snapshots go with it. So download a backup (or one of the snapshots) to another place — a hospital computer and a second drive or cloud folder — at least once a week. To restore, unpack the archive and copy the files from `db/` into the data folder (and `opd/` into the OPD folder) while the server is stopped.

---

## 2. Run it on a computer (to try it)

You need **Node.js 18 or newer** (https://nodejs.org).

```bash
cd niko-hospital
cp .env.example .env        # then open .env and set ADMIN_PASSWORD
npm install
npm start
```

Open http://localhost:3000 for the website and http://localhost:3000/admin.html for the admin panel.

---

## 3. Put it online (when you have the domain)

1. Buy the domain (for example `nikohospital.com.np`) and rent a small Linux server (VPS) with 1 GB RAM. Any provider in Nepal or abroad works.
2. Install Node.js 18+ and copy this folder to the server. Create `.env` from `.env.example` with `NODE_ENV=production`.
3. Run it permanently with `npx pm2 start server.js --name niko` and `npx pm2 save`.
4. Put **Caddy** in front of it for free automatic HTTPS. Create a `Caddyfile` containing:
   ```
   nikohospital.com.np, www.nikohospital.com.np {
       reverse_proxy localhost:3000
   }
   ```
5. Point the domain's DNS “A record” to the server's IP address.


### Option B — GitHub + Railway (no server to manage)

1. **GitHub:** create a **private** repository and upload the *contents* of this folder (so `package.json` is at the top level). Do not upload `.env`, `node_modules`, `data/*.json` or `uploads/` — `.gitignore` already excludes them.
2. **Railway:** New Project → *Deploy from GitHub repo* → choose the repository. Railway runs `npm install` and `npm start` automatically and sets `PORT`.
3. **Volume (important):** right-click the project canvas → *Volume* → attach it to the service with mount path **`/data`**. Without a volume, every redeploy erases bookings, edits and uploaded photos.
4. **Variables** (service → Variables):
   ```
   NODE_ENV=production
   DATA_DIR=/data/db
   UPLOAD_DIR=/data/uploads
   ADMIN_USER=admin
   ADMIN_PASSWORD=<a long password>
   ```
   plus any email / WhatsApp / SMS keys from `.env.example`.
5. **Domain:** service → Settings → Networking → *Generate Domain* gives a free `…up.railway.app` address with HTTPS. For your own domain click *Custom Domain*, then add the **CNAME** and **TXT** records Railway shows at your DNS provider. For the bare domain (without www) use Cloudflare DNS, which supports this.
6. Every push to GitHub redeploys automatically; content edited in Admin stays on the volume.

**Backups:** copy the `data/` and `uploads/` folders (on Railway: the `/data` volume) every day. `data/` holds the content, bookings, feedback and logins; `uploads/` holds the photos. Admin → Undo/history also keeps the last 30 saved versions of the website content.

---

## 4. Doctor Google Form → website

1. Go to https://script.google.com → **New project**, paste `google-form/create-doctor-form.gs`, then run **setup**. This creates the form and its response sheet.
2. In the form, add one question yourself: **Photo**, type **File upload**. Google doesn't let scripts create this type of question.
3. In the response sheet, go to **File → Share → Publish to web**, choose the responses sheet and **CSV**, then click **Publish** and copy the link.
4. Paste the link in Admin → **Doctor form & Google** → Save. Click **Check now** to test it.
5. Send the form link to the doctors' group.

Each form answer is matched to the doctor's existing profile by NMC number. Answers that aren't empty replace the website details. To stop the form from changing a doctor's profile, tick “Ignore Google Form answers for this doctor” in Admin. To check each answer before it goes live, untick “Publish form answers immediately” and add a column called **Approved** to the sheet. Only rows with `Yes` in that column will be shown.

---

## 5. Automatic SMS, WhatsApp and email

All of these are optional. Fill in the matching lines in `.env` and restart the server.

* **Email:** any SMTP mailbox, such as Zoho Mail or Google Workspace. New bookings, feedback and questions go to `NOTIFY_EMAIL`, or to the email set in Admin → Booking settings.
* **WhatsApp:** needs the WhatsApp Business **Cloud API** from Meta, a verified business, a number that isn't already used in the normal WhatsApp app, and an approved message template. Until this is set up, patients see a “Send to hospital on WhatsApp” button after booking. It opens WhatsApp with all the details filled in.
* **SMS:** Sparrow SMS account token.

---

## 6. Staff email

Create the mailboxes with your email provider once the domain is bought (for example `dr.name@nikohospital.com.np` on Zoho Mail or Google Workspace). Then go to Admin → Staff email, turn it on, and paste the webmail address (for example `https://mail.zoho.com`). Staff open their mail from the website footer.

A full inbox built into the website is possible later. It needs the mail provider's IMAP settings and is a bigger job.

---

## 7. Photos

Every placeholder picture shows a number, such as **P06** for the operation theatre or **D05** for a doctor. See `docs/PHOTO-GUIDE.md` for the full list. Photograph each item, then upload the photo in Admin at the matching place. Photos are resized automatically.

---

## 8. Files

```
server.js                 backend (API, login, bookings, uploads)
lib/                      data storage, Google Sheet reader, SMS/WhatsApp/email
content/default-content.js  starting content (copied to data/content.json on first run)
public/index.html         website
public/admin.html         admin panel
public/assets/            site & admin code and styles
public/img/               logo, building photo, numbered placeholders
google-form/              script that creates the doctor form
docs/PHOTO-GUIDE.md       numbered photo list for staff
data/                     live content, bookings, feedback (back this up!)
uploads/                  photos and PDFs uploaded in Admin (back this up!)
```

## 9. Please check before launch

* Director's name, photo and message (Admin → Director's message)
* OPD hours for every doctor. The default is 09:00–17:00 (Admin → Booking settings → Default OPD hours).
* Schedules for Dr. Suman Baral and Dr. Sujan Acharya. The poster shows no days for them, so patients are asked to call.
* Nepali text on the condition pages. Names are in Nepali; the explanations are in English for now.
* The registration number (Admin → Registration numbers)
* The Google review link. Get the official “Ask for reviews” link from your Google Business Profile.
