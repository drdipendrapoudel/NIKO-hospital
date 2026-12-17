# Lab portal vs MediMaster: feature parity (17 Dec 2026)

Checked against MediMaster's feature log (17 Dec 2026, section 1 Pathology Lab, plus the lab-related rows in Master,
Reports and System). The menu names below are the ones in NIKO's lab portal left menu (`public/assets/lab10.js`), which
follows MediMaster's groups, so staff can find each screen where they used to.

Status: **have** = already in NIKO before this change; **built now** = added in this change; **partial** = the job can
be done but something MediMaster has is missing (said in the row); **not planned** = left out on purpose (reason given).

## Pathology Lab

| MediMaster feature | NIKO screen / route | Status |
|---|---|---|
| Lab Dashboard: Today / This month / Total, Patients, Doctors, Pending; bills this month; last 10 bills; doctors | Pathology Lab → Lab Dashboard (`#dash`, `GET /api/l/x/dash`) | built now |
| Lab Dashboard: AD or BS | Dates are BS everywhere; Billing summary (`#home`) has a BS / AD switch | have |
| Lab Dashboard: test trends | Lab Dashboard → Test trend (SVG bars: 7 days for today / yesterday, days for week / month, BS months for FY) | built now |
| Lab Dashboard: test type distribution, tests by category | Lab Dashboard → Tests by test group (by department until tests have groups), Top tests | built now |
| Lab Dashboard: recent samples, pending and completed tests | Lab Dashboard → Recent samples, Pending tests; counts registered / pending / partial / completed / dispatched (each opens Investigation on that tab) | built now |
| Sample Collection: bills waiting for collection | Sample Collection (`#samples`, `/api/l/samples`) | have |
| Collect Sample dialog: sample no., sample type, collected time, label print, "collected" tick | Sample Collection: Collect / Receive per tube, scan to collect, Label | have |
| Collect Sample: qty, print count, remarks | Sample Collection and the order page: Collect / Receive open a dialog with Quantity, Labels to print (1–10) and Remarks per tube, and print that many labels (`POST /api/l/samples/:id/collect\|receive\|details` with `{ qty, labels, remarks }`; `/labels` prints each tube's count); shown on the list and the order page; Details on tubes in the lab | built now (the scan box stays one step, no dialog) |
| Sample Collection display settings | — | not planned (the list is grouped by place; no column settings needed) |
| Investigation list: report status (All, Pending, Partial, Completed, Dispatched) | Investigation (`#inv`, `GET /api/l/inv?tab=`), tabs with counts, plus Cancelled | built now |
| Investigation: approval status filter | Investigation → Approval status (not entered / waiting / on hold / sent back / approved) | built now |
| Investigation: agent / client, referred by | Investigation → Client / agent, Referred by | built now |
| Investigation: today / all dates, search | Investigation → Today / Yesterday / Last 7 days / This month / All dates, From–To, search (searches every date) | built now |
| Bills still made in MediMaster (during the changeover) | Investigation and Lab Dashboard list and count every bill copied by the lab PC sync, pending ones included, on its MediMaster date, with a "MediMaster" chip; View opens the copied report, Print uses the print design; "copied up to …" line | built now (read only; results, approval, sending and cancelling stay in MediMaster; Tests by group / department count our bills only) |
| MediMaster's patients (Patient master) and doctors (Doctor list); its dashboard totals | MediMaster → **MediMaster data** (`#mmdata`, `lib/lis-mm-people.js`, `public/assets/lab12.js`): patients and doctors copied read only from the signed-in MediMaster tab (`POST /api/l/mm/people`); Totals tab compares NIKO's copied patients / doctors / bills in all / this BS month / today / pending with the figures the lab admin types from MediMaster's dashboard (match, or differs by ±N); Doctors list; Patients search with each patient's copied bills. MediMaster doctors are offered as Referred-by names (New order, New report) and its patients in the patient boxes (type-ahead kind `mmpatient`); picking fills the form, no NH- record or account is made by the copy | built now (copy data only; the lab admin types MediMaster's dashboard figures) |
| Investigation columns (Sn, bill / lab no., patient id, date, patient, age / sex, referred by, tests, status) | Investigation table (BS date with AD below; tests coloured by state) | built now |
| Row: view tests, test list, info | Investigation → View (order page `#ord/…`) | have (new list, old page) |
| Row: edit / perform report (pen) | Investigation → ✎ Results opens Quick Report for that bill (`#quick/<id>`; order page if Quick Report is off) | built now |
| More: Print Report, View Report | Investigation → Print (with the chosen print design), More → View report (PDF) / Preview (draft) | built now |
| More: Send Report to Email, Send to WhatsApp | More → Send by email…, Send to WhatsApp (`POST /api/l/orders/:id/send`) | built now (route existed) |
| More: Notify by SMS | More → Send SMS (needs the SMS keys in `.env`) | built now (route existed) |
| More: Notify by WhatsApp (automatic) | When the whole bill is approved and Messages & layout → "Notify by WhatsApp automatically" is ticked, the report link goes on WhatsApp through the Meta Cloud API (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`), once per report version, logged in the dispatch log and audit (`report-auto-whatsapp`). Without the keys the screen says they are missing and the desk keeps the one-tap link | built now (sends only once the keys are set on the server) |
| More: Delete Report | More → Cancel the bill… (reception with cancel permission; approved tests stay) | built now (route existed) |
| More: Print Sample (label) | More → Print sample label | built now |
| More: Report Log, Combined Report | More → Report log, combined report… (order page history and Combined report…) | have |
| Bulk Email, WhatsApp and Print | Investigation → Print selected (design-aware), Send selected (account + WhatsApp) | built now (bulk email not built: one prompt per bill is safer) |
| Quick Report (Ctrl+.), Today's bills | Quick Report (`#quick`, Ctrl+. or Alt+Q); Today in Investigation | have |
| Perform Report: patient header, print design | Quick Report header and Print design menu | have |
| Perform Report grid: Sn, Particular, Finding, Flag, Ref-Range, Unit, S, Print | Quick Report grid now uses these columns: S = row on report, Print = whole test on report (row controls, `labRowCtl`) | built now |
| Perform Report: test group filter, Particular filter | Quick Report → Test group and Particular boxes above the grid: rows are hidden, not dropped, so typed values stay; Enter / Tab skip hidden boxes | built now |
| Keys F (formula), CM (comment), RI (remove interpretation), PB (page break) | Formulas are worked out live; "No comments on report"; "New page" per test | have |
| Template menu (saved finding templates) | Insert a template… / `.code` + Tab (`labFindings`) | have |
| Reset Order | — | not planned (NIKO prints rows in the test setup order; rows are not re-ordered per report, so there is nothing to reset) |
| Expand Columns | Quick Report → Expand columns (remembered on the computer) | built now |
| LIS import of analyser results | LIS Mapping (analyzers): bridge and file import | have |
| General tab: upload a PDF as the report | PDF as the report (order page, `labPdfReport`) | have |
| Options: close after save, auto calc | Save, approve & print returns to the open box; formulas always auto | have |
| Options: reorder, auto approve | — | not planned (approval stays a deliberate step by the pathologist) |
| Approval details: verifier / approver with sign and print ticks (ReportApproverDetails: IncludeInReport, IncludeSign, duty hours) | Order page and Quick Report → “Signatures on this report” (`labApproval`): on report / signature ticks per person, chosen at approval from each person's defaults (show by default, print signature by default, on duty, or the linked person who entered / approved); “Back to the defaults” | built now |
| Notification tab: WhatsApp / email for patient and client | Order page → Send (account, email, WhatsApp, SMS, doctor, client) | have |
| TestWise Inv | TestWise Inv (`#tests2`, `/api/l/x/testwise`) | have |
| Special Report (narrative, histopathology) | Special Report (`#special`, `/api/l/x/special?all=1`): waiting and last 60 days approved, pen and print | built now (list); narrative entry have |
| To Do List: All, Pending, Approved, Hold, Cancelled; Release, Reject, Verify, Approve | To Do List = Approvals (`#approvals`): waiting, on hold, sent back, approved, all; hold / send back / release / approve | have |
| To Do List: bill-wise or test-wise view, config | To Do List (`#approvals`) → Test-wise / Bill-wise switch (a bill row lists its tests with their states and "Approve N" approves the bill's waiting tests through the usual verify) and Config (which lists to show); both remembered on the computer | built now |
| Setup: Test Setup (code, name, alt name, type, group, unit, range, dept, specimen, TAT, method, result options, rate…) | Setup → Test Setup (`#masters/tests`); test group added to the editor now | have (group built now) |
| Test Setup: sub-tests with advance range (age / sex), formula | Parameters with age / sex / pregnancy ranges, formulas | have |
| Test Setup: category, service type | Test Setup → Category and Service type per test (suggested from the tests set up), shown as columns and filters in the test list | built now |
| Setup: Test Group | Setup → Test Group & lists (`#masters/lists`, "Test groups" list) + group per test | built now |
| Setup: Test Package (title, discount, tests with rate, net) | Setup → Test Package: title, "Rate and discount per test" lines, package discount and the net worked out live; saved, the net becomes the package's price (billing price list), and an order shares it among the tests by their line nets | built now |
| Setup: Test Approver Setup | Test Setup → Approvers of this test (up to 4 signatories): when ticked they sign that test's report instead of its department's signatories (report PDF and the order's signature ticks); Signature / Approver Setup lists each signatory's tests | built now |
| Setup: Signature (name, email, designation, NHPC no., note, print order, active, image) | Masters → Signatures (Signature / Approver Setup): one card per person with role on the report (Performed / Verified / Approved by, suggested from the designation), “Show on reports by default”, “Print signature image by default”, duty hours, link to a NIKO staff account, departments, signature upload (PNG/JPG ≤ 200 KB) or draw pad; **Import from MediMaster** adds the approvers of the copied MediMaster reports. The PDF prints every included person (caption, signature, name, designation, reg. no.), up to 5 per row, wrapping (7 = 4 + 3), on print and view alike | built now |
| Setup: Outsource Test Rate | Outsource → Dispatch / Receive (`#outsource`, partner labs as clients with rates) | have |
| Setup: LIS Mapping | Setup → LIS Mapping (analyzers) | have |
| Setup: Species | — | not planned (veterinary; off at the lab) |
| Test Rate (agent rate list) | Clients → Agent / Client & Test Rate: Commission % per client (the statement shows the commission on its bills for the period, default last 30 days) and Copy rates from another client (replace or only fill missing, ± %, its % off, partner costs) (`POST /api/l/clients/:id/copy-rates`) | built now |
| Outsource: Dispatch Sample, Receive Report | Outsource → Dispatch / Receive: courier, tracking / docket no. and report expected date on dispatch (on the manifest too); a test still waiting after its expected date is flagged overdue in the list, the manifests and a banner | built now |
| Analysis: Dashboard, Test Wise, Investigation | Analysis (`#analysis`): test-wise, departments, groups, referrers, days, **peak hours** (bills by hour of the day) and **TAT** (bill made → approved, in buckets, with median, 90th percentile and % within each test's TAT), CSV for each; Lab Dashboard | built now |
| Analysis: Special Report keyword search | Analysis → Search results | have |
| Home Collection: Collection Requests (new pickup, assign rider…) | Home Collection → Collection Requests (`#pickups`): today's pickup dashboard (by status, no rider yet, urgent, open from earlier days, each rider's load) and the screen refreshes itself every 30 s (not while a form on it is being filled in) | built now |
| Home Collection: Riders (live board, leaderboard) | — | not built (needs live rider location; bigger job) |
| Home Collection: My Pickups | Home Collection → My Pickups (`#rider`) | have |
| Print Report: status, client, today / dates, colour coding, print design | Print Report (`#print2`) | have |
| Print Report: copies | Copies are chosen in the browser's print window | have |
| Print Report: Print WL (worklist) | Print Report → Print worklist | built now |
| Test Price List | Analysis → Test Price List (`#pricelist`) | have |
| Patient | Analysis → Patient (`#patients2`) | have |

## Lab-related rows elsewhere in MediMaster

| MediMaster feature | NIKO screen / route | Status |
|---|---|---|
| Master → Print Design | Setup → Print Design (`#designs`, named designs + pad calibration) | have |
| Master → Reference (finding templates) | Setup → Reference (finding templates) (`#findings`) | have |
| Master → Agent / Client (code, PAN, ledger…) | Clients → Agent / Client & Test Rate: Marketing officer per client (column and filter) and Import clients from Excel / CSV (saved from Excel as CSV, read in the browser; preview new / update by code / problems, then import; rate lists are kept) (`POST /api/l/clients/import`, template `GET /api/l/clients/import-template.csv`) | built now (CSV: a .xlsx file is saved as CSV first) |
| Master → Numbering setup | Lab numbers `L-<FY>-000001` | not planned (fixed format; changing it breaks scanning of old labels) |
| Master → Unit | Setup → Test Group & lists → Units: add, rename (every parameter with the old unit follows, `POST /api/l/masters/units/rename`) and remove, with how many parameters use each; offered as suggestions in every parameter's unit box | built now |
| Reports → Test Abnormal Report | Analysis → Abnormal results | have |
| Reports → EOD | Lab desk → Day end (EOD) | have |
| System → user group permissions | Setup → Permissions (`#perms`) | have |
| System → notification / WhatsApp / email setup | Setup → Messages & layout (`#settings2`) | have |
| Utilities → PDF Editor | — | not built (signing / annotating PDFs is a separate tool; PDFs can be attached as the report) |
| Billing, accounts, IRD, store | — | not planned (owner's rule: out of scope for the lab portal) |

## Summary

76 rows checked.

- **have**: 33
- **built now**: 35 (MediMaster data: patients, doctors and the dashboard check; Lab Dashboard, Investigation list with tabs / filters / row actions / bulk print and send,
  Special Report list, MediMaster-style Quick Report grid with S / Print, Expand columns, Print worklist, Test Group
  list and group per test, and the MediMaster-style left menu that ties them together; and, finishing the 13 rows that
  were partial: Collect Sample qty / labels / remarks, automatic WhatsApp on approval (once the keys are set), Quick
  Report filters, To Do bill-wise / config, test category and service type, package lines, approvers per test, client
  commission and copy rates, outsource tracking and overdue, peak hours and TAT charts, the pickup dashboard, client
  import and marketing officer, the Units list)
- **partial**: 0
- **not planned**: 6 (species, numbering setup, reset order, auto approve, sample display settings, billing / accounts /
  IRD / store)
- **not built**: 2 rows. Bigger jobs left for later: the riders' live board and leaderboard; a PDF editor; bulk email
  (one prompt per bill is safer). Automatic WhatsApp needs the Meta keys (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`) in the
  server's environment before anything is sent.
