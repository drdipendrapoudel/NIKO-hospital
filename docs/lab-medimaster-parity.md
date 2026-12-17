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
| Collect Sample: qty, print count, remarks | — | partial (no label print count or remarks per tube) |
| Sample Collection display settings | — | not planned (the list is grouped by place; no column settings needed) |
| Investigation list: report status (All, Pending, Partial, Completed, Dispatched) | Investigation (`#inv`, `GET /api/l/inv?tab=`), tabs with counts, plus Cancelled | built now |
| Investigation: approval status filter | Investigation → Approval status (not entered / waiting / on hold / sent back / approved) | built now |
| Investigation: agent / client, referred by | Investigation → Client / agent, Referred by | built now |
| Investigation: today / all dates, search | Investigation → Today / Yesterday / Last 7 days / This month / All dates, From–To, search (searches every date) | built now |
| Bills still made in MediMaster (during the changeover) | Investigation and Lab Dashboard list and count every bill copied by the lab PC sync, pending ones included, on its MediMaster date, with a "MediMaster" chip; View opens the copied report, Print uses the print design; "copied up to …" line | built now (read only; results, approval, sending and cancelling stay in MediMaster; Tests by group / department count our bills only) |
| Investigation columns (Sn, bill / lab no., patient id, date, patient, age / sex, referred by, tests, status) | Investigation table (BS date with AD below; tests coloured by state) | built now |
| Row: view tests, test list, info | Investigation → View (order page `#ord/…`) | have (new list, old page) |
| Row: edit / perform report (pen) | Investigation → ✎ Results opens Quick Report for that bill (`#quick/<id>`; order page if Quick Report is off) | built now |
| More: Print Report, View Report | Investigation → Print (with the chosen print design), More → View report (PDF) / Preview (draft) | built now |
| More: Send Report to Email, Send to WhatsApp | More → Send by email…, Send to WhatsApp (`POST /api/l/orders/:id/send`) | built now (route existed) |
| More: Notify by SMS | More → Send SMS (needs the SMS keys in `.env`) | built now (route existed) |
| More: Notify by WhatsApp (automatic) | WhatsApp is a one-tap link; automatic sending needs Meta keys | partial |
| More: Delete Report | More → Cancel the bill… (reception with cancel permission; approved tests stay) | built now (route existed) |
| More: Print Sample (label) | More → Print sample label | built now |
| More: Report Log, Combined Report | More → Report log, combined report… (order page history and Combined report…) | have |
| Bulk Email, WhatsApp and Print | Investigation → Print selected (design-aware), Send selected (account + WhatsApp) | built now (bulk email not built: one prompt per bill is safer) |
| Quick Report (Ctrl+.), Today's bills | Quick Report (`#quick`, Ctrl+. or Alt+Q); Today in Investigation | have |
| Perform Report: patient header, print design | Quick Report header and Print design menu | have |
| Perform Report grid: Sn, Particular, Finding, Flag, Ref-Range, Unit, S, Print | Quick Report grid now uses these columns: S = row on report, Print = whole test on report (row controls, `labRowCtl`) | built now |
| Perform Report: test group filter, Particular filter | — | partial (a bill's grid is short; Ctrl+F of the browser works) |
| Keys F (formula), CM (comment), RI (remove interpretation), PB (page break) | Formulas are worked out live; "No comments on report"; "New page" per test | have |
| Template menu (saved finding templates) | Insert a template… / `.code` + Tab (`labFindings`) | have |
| Reset Order | — | not planned (NIKO prints rows in the test setup order; rows are not re-ordered per report, so there is nothing to reset) |
| Expand Columns | Quick Report → Expand columns (remembered on the computer) | built now |
| LIS import of analyser results | LIS Mapping (analyzers): bridge and file import | have |
| General tab: upload a PDF as the report | PDF as the report (order page, `labPdfReport`) | have |
| Options: close after save, auto calc | Save, approve & print returns to the open box; formulas always auto | have |
| Options: reorder, auto approve | — | not planned (approval stays a deliberate step by the pathologist) |
| Approval details: verifier / approver with sign and print ticks | Order page → signature ticks (`labApproval`) | have |
| Notification tab: WhatsApp / email for patient and client | Order page → Send (account, email, WhatsApp, SMS, doctor, client) | have |
| TestWise Inv | TestWise Inv (`#tests2`, `/api/l/x/testwise`) | have |
| Special Report (narrative, histopathology) | Special Report (`#special`, `/api/l/x/special?all=1`): waiting and last 60 days approved, pen and print | built now (list); narrative entry have |
| To Do List: All, Pending, Approved, Hold, Cancelled; Release, Reject, Verify, Approve | To Do List = Approvals (`#approvals`): waiting, on hold, sent back, approved, all; hold / send back / release / approve | have |
| To Do List: bill-wise or test-wise view, config | Approvals is test-wise; Investigation is bill-wise | partial |
| Setup: Test Setup (code, name, alt name, type, group, unit, range, dept, specimen, TAT, method, result options, rate…) | Setup → Test Setup (`#masters/tests`); test group added to the editor now | have (group built now) |
| Test Setup: sub-tests with advance range (age / sex), formula | Parameters with age / sex / pregnancy ranges, formulas | have |
| Test Setup: category, service type | — | partial (department and test group cover it) |
| Setup: Test Group | Setup → Test Group & lists (`#masters/lists`, "Test groups" list) + group per test | built now |
| Setup: Test Package (title, discount, tests with rate, net) | Setup → Test Package (`#masters/panels`) | partial (one package price; no per-test discount lines) |
| Setup: Test Approver Setup | Setup → Signature / Approver Setup (signatories by department) | partial (by department, not per test) |
| Setup: Signature (name, designation, NHPC no., image, order) | Setup → Signature / Approver Setup | have |
| Setup: Outsource Test Rate | Outsource → Dispatch / Receive (`#outsource`, partner labs as clients with rates) | have |
| Setup: LIS Mapping | Setup → LIS Mapping (analyzers) | have |
| Setup: Species | — | not planned (veterinary; off at the lab) |
| Test Rate (agent rate list) | Clients → Agent / Client & Test Rate (`#clients`) | partial (no commission % per client, no copy-rates action) |
| Outsource: Dispatch Sample, Receive Report | Outsource → Dispatch / Receive (`/api/l/outsource/dispatch`, `/receive`) | partial (no courier tracking no. or expected date) |
| Analysis: Dashboard, Test Wise, Investigation | Analysis (`#analysis`): test-wise, departments, groups, referrers, days, CSV; Lab Dashboard | partial (no peak hours or TAT distribution chart) |
| Analysis: Special Report keyword search | Analysis → Search results | have |
| Home Collection: Collection Requests (new pickup, assign rider…) | Home Collection → Collection Requests (`#pickups`) | partial (no pickup dashboard or auto refresh) |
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
| Master → Agent / Client (code, PAN, ledger…) | Clients → Agent / Client & Test Rate | partial (no Excel import or marketing officer) |
| Master → Numbering setup | Lab numbers `L-<FY>-000001` | not planned (fixed format; changing it breaks scanning of old labels) |
| Master → Unit | Units are free text per parameter; a units list exists in masters | partial |
| Reports → Test Abnormal Report | Analysis → Abnormal results | have |
| Reports → EOD | Lab desk → Day end (EOD) | have |
| System → user group permissions | Setup → Permissions (`#perms`) | have |
| System → notification / WhatsApp / email setup | Setup → Messages & layout (`#settings2`) | have |
| Utilities → PDF Editor | — | not built (signing / annotating PDFs is a separate tool; PDFs can be attached as the report) |
| Billing, accounts, IRD, store | — | not planned (owner's rule: out of scope for the lab portal) |

## Summary

75 rows checked.

- **have**: 33
- **built now**: 21 (Lab Dashboard, Investigation list with tabs / filters / row actions / bulk print and send,
  Special Report list, MediMaster-style Quick Report grid with S / Print, Expand columns, Print worklist, Test Group
  list and group per test, and the MediMaster-style left menu that ties them together)
- **partial**: 13
- **not planned**: 6 (species, numbering setup, reset order, auto approve, sample display settings, billing / accounts /
  IRD / store)
- **not built**: 2 rows, plus the missing parts of the partial rows. Bigger jobs left for later: the riders' live board
  and leaderboard; a PDF editor; approvers per test (now by department); per-test discount lines in packages;
  commission % and "copy rates" for clients; courier tracking no. and expected date on outsource dispatch; peak-hours
  and TAT charts; bulk email; a label print count and remarks per tube.
