// Lab portal — MediMaster's Investigation list and Lab Dashboard, read from the lab orders (nothing new is stored):
//   GET /api/l/inv?tab=all|pending|partial|completed|dispatched&approval=&client=&ref=&from=&to=&q=   (lab staff)
//        one row per order (bill) as MediMaster's main list: Sn, lab / bill no., patient id, date (BS and AD), patient,
//        age / sex, referred by, tests, status, approval status; with the counts of every tab and the filter choices.
//        tab: pending = nothing approved yet, partial = some tests approved, completed = all approved and not yet
//        printed or sent, dispatched = all approved and printed, downloaded or sent.
//        approval: entry (results not typed), waiting (waiting for approval), held, sentback, approved.
//   GET /api/l/x/dash   (feature labTools, as /api/l/x is)
//        MediMaster's Lab Dashboard, as plain: bills today / this BS month / in all, patients, referring doctors, pending
//        bills; bills per day this month with NIKO's own net and received money; the last 10 bills; doctors by bills.
//   Bills still made in MediMaster (copied by the lab PC sync into lisMM.json, lis-mm.js, feature labArchive) are listed
//   and counted with ours: source 'mm', tab from MediMaster's status (pending / completed / dispatched / cancelled),
//   their date is MediMaster's bill date; mmSync says when the last copy arrived. A NIKO order with the same bill no. wins.
const BS = require('../public/assets/bs.js');

function mount(app, L) {
  const { S, G, ymd } = L;
  const DONE = ['verified', 'sent'];
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const refOf = (o) => (o.refDoctor && o.refDoctor.name) || 'Self';
  const clientName = (id) => (id ? (S.clients.find((c) => c.id === id) || {}).name || '' : '');
  const pad2 = (n) => String(n).padStart(2, '0');
  const bsDay = (d) => { const b = d && BS.toBS(d); return b ? `${b.y}-${pad2(b.m)}-${pad2(b.d)}` : d || ''; };
  const ageSex = (p) => `${p.age ?? ''}${p.age !== '' && p.age != null ? (p.ageUnit && p.ageUnit !== 'Y' ? ` ${p.ageUnit}` : 'Y') : ''}/${String(p.sex || '').slice(0, 1).toUpperCase()}`;

  // ------------------------------------------------ bills copied from MediMaster (lis-mm.js)
  const mmList = () => (L.mmReports ? L.mmReports() : []);
  const MM_TAB = { pending: 'pending', completed: 'completed', dispatched: 'dispatched', cancelled: 'cancelled' };
  const lc = (x) => String(x || '').trim().toLowerCase();
  // MediMaster's B_Date is Nepal time (often midnight, with the time apart in B_Time): one ISO instant like our o.at
  function mmAt(r) {
    const d = String(r.date || '');
    if (!/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
    let hh = d.slice(11, 13) || '00', mi = d.slice(14, 16) || '00';
    const tm = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/.exec(r.time || '');
    if ((hh === '00' && mi === '00') && tm) {
      let h = Number(tm[1]);
      if (tm[3]) { h %= 12; if (/p/i.test(tm[3])) h += 12; }
      if (h < 24) { hh = pad2(h); mi = tm[2]; }
    }
    const t = Date.parse(`${d.slice(0, 10)}T${hh}:${mi}:00+05:45`);
    return Number.isFinite(t) ? new Date(t).toISOString() : '';
  }
  const mmDone = (r) => r.status === 'completed' || r.status === 'dispatched';
  // the tests of a MediMaster bill as short chips: its test groups (as MediMaster's list), else its header rows, else the tests with a result
  function mmTests(r, codeOf) {
    const rows = (r.tests || []).filter((t) => t.print !== false || t.finding);
    let names = String(r.groups || '').split(/\s*,\s*/).filter(Boolean);
    if (!names.length) names = rows.filter((t) => t.header && t.test).map((t) => t.test);
    if (!names.length) names = rows.filter((t) => !t.header && t.finding && t.test).map((t) => t.test);
    names = [...new Set(names)];
    const typed = rows.some((t) => !t.header && t.finding), done = mmDone(r);
    const flagOf = {}; let head = '';
    rows.forEach((t) => {
      if (t.header) { head = lc(t.test); return; }
      if (!t.flag) return;
      [lc(t.group), lc(t.test), head].forEach((k) => { if (k && !flagOf[k]) flagOf[k] = t.flag; });
    });
    return names.map((n) => ({ code: codeOf(n), name: n, status: done ? 'verified' : typed ? 'resulted' : 'ordered', flag: flagOf[lc(n)] || '', critical: false, hold: false }));
  }
  // our short code for a MediMaster test name when the name is one of ours
  function codeFinder() {
    const m = new Map();
    S.tests.forEach((t) => { if (t.name) m.set(lc(t.name), t.short || t.code); if (t.code) m.set(lc(t.code), t.short || t.code); });
    return (n) => m.get(lc(n)) || n;
  }
  const mmAgeSex = (r) => `${r.age || ''}${r.age ? (r.ageType && !/^y/i.test(r.ageType) ? ` ${r.ageType.charAt(0).toUpperCase()}` : 'Y') : ''}/${String(r.sex || '').slice(0, 1).toUpperCase()}`;
  function mmRow(r, codeOf) {
    const date = /^\d{4}-\d{2}-\d{2}/.test(r.date || '') ? r.date.slice(0, 10) : '';
    const tests = mmTests(r, codeOf), tab = MM_TAB[r.status] || 'pending';
    const approval = mmDone(r) ? 'approved' : tests.some((t) => t.status === 'resulted') ? 'waiting' : 'entry';
    return {
      id: r.id, source: 'mm', mmId: r.mmId, labNo: r.labNo || '', billNo: r.billNo || '', mode: '', date, bs: (date && bsDay(date)) || r.miti || '', miti: r.miti || '', at: mmAt(r),
      hn: r.patientCode || '', patient: r.name || '', phone: r.mobile || '', ageSex: mmAgeSex(r), ref: r.referredBy || 'Self', client: r.client || '', priority: 'routine',
      tests, done: mmDone(r) ? tests.length : 0, total: tests.length, tab, approval, status: r.status || '', sent: 0, printed: 0, narrative: false,
    };
  }
  // NIKO orders that are the same bill as a MediMaster one (same bill no.): ours is shown
  const nikoBills = () => new Set(S.orders.map((o) => lc(o.money && o.money.billNo)).filter(Boolean));
  // …or one made from it with "Enter results in NIKO" (lis-printpath.js, o.mmBill), even when MediMaster gave no bill no.
  const nikoLinked = () => (L.mmLinkedIds ? L.mmLinkedIds() : new Set());
  const isOurs = (r, ours, linked) => (r.billNo && ours.has(lc(r.billNo))) || linked.has(r.id);

  // which MediMaster tab an order is in
  function tabOf(o) {
    const its = live(o);
    if (o.cancelled || !its.length) return 'cancelled';
    const done = its.filter((i) => DONE.includes(i.status)).length;
    if (!done) return 'pending';
    if (done < its.length) return 'partial';
    const out = its.every((i) => i.status === 'sent') || ((o.report && o.report.downloads) || []).length > 0 || ((o.report && o.report.dispatch) || []).some((d) => d.ok);
    return out ? 'dispatched' : 'completed';
  }
  // the approval state of the whole order, the most urgent first
  function approvalOf(o) {
    const its = live(o);
    if (its.some((i) => i.hold)) return 'held';
    if (its.some((i) => i.sentBack && !DONE.includes(i.status))) return 'sentback';
    if (its.some((i) => i.status === 'resulted')) return 'waiting';
    if (its.length && its.every((i) => DONE.includes(i.status))) return 'approved';
    return 'entry';
  }

  app.get('/api/l/inv', G.lab, (req, res) => {
    const q = req.query, t = L.today();
    let from = ymd(q.from) ? q.from : t, to = ymd(q.to) ? q.to : from;
    if (q.all === '1') { from = '0000-01-01'; to = '9999-12-31'; }
    if (from > to) { const x = from; from = to; to = x; }
    const tab = ['all', 'pending', 'partial', 'completed', 'dispatched', 'cancelled'].includes(q.tab) ? q.tab : 'all';
    const words = String(q.q || '').toLowerCase().trim().split(/\s+/).filter(Boolean).slice(0, 5);
    const counts = { all: 0, pending: 0, partial: 0, completed: 0, dispatched: 0, cancelled: 0 };
    const rows = [];
    S.orders.forEach((o) => {
      // a search looks through every date, as MediMaster's search box does
      if (!words.length && (o.date < from || o.date > to)) return;
      if (q.client && (q.client === 'none' ? o.clientId : o.clientId !== q.client)) return;
      if (q.ref && refOf(o) !== q.ref) return;
      if (words.length) {
        const hay = `${o.labNo} ${(o.money && o.money.billNo) || ''} ${o.patient.name} ${o.patient.hn || ''} ${o.patient.phone || ''} ${o.samples.map((x) => x.id).join(' ')}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return;
      }
      const k = tabOf(o), ap = approvalOf(o);
      if (q.approval && (k === 'cancelled' || ap !== q.approval)) return;
      counts[k] += 1; if (k !== 'cancelled') counts.all += 1;
      if (tab === 'all' ? k === 'cancelled' : tab !== k) return;
      const its = live(o);
      rows.push({
        id: o.id, labNo: o.labNo, billNo: (o.money && o.money.billNo) || '', mode: (o.money && o.money.mode) || '', date: o.date, bs: bsDay(o.date), at: o.at,
        hn: o.patient.hn || '', patient: o.patient.name, phone: o.patient.phone || '', ageSex: ageSex(o.patient), ref: refOf(o), client: clientName(o.clientId), priority: o.priority,
        tests: its.map((i) => ({ code: i.short || i.code, status: i.status, flag: i.anyFlag || '', critical: !!(i.critical && i.critical.length), hold: !!i.hold })),
        done: its.filter((i) => DONE.includes(i.status)).length, total: its.length, tab: k, approval: ap, status: L.orderStatus(o),
        sent: ((o.report && o.report.dispatch) || []).filter((d) => d.ok).length, printed: ((o.report && o.report.downloads) || []).length,
        narrative: its.some((i) => ['narrative', 'culture'].includes((L.testById(i.testId) || {}).layout || i.layout)),
        fromMm: o.mmBill ? o.mmBill.billNo || o.mmBill.labNo || 'yes' : '',
      });
    });
    // bills still made in MediMaster: a bill without a date shows only under All dates or a search
    const mm = mmList(), ours = mm.length ? nikoBills() : null, linked = mm.length ? nikoLinked() : null, codeOf = codeFinder();
    const mmClient = q.client && q.client.startsWith('mm:') ? lc(q.client.slice(3)) : null;
    mm.forEach((r) => {
      if (isOurs(r, ours, linked)) return;
      const day = /^\d{4}-\d{2}-\d{2}/.test(r.date || '') ? r.date.slice(0, 10) : '';
      if (!words.length && q.all !== '1' && (!day || day < from || day > to)) return;
      if (q.client && (q.client === 'none' ? r.client : mmClient === null || lc(r.client) !== mmClient)) return;
      if (q.ref && (r.referredBy || 'Self') !== q.ref) return;
      if (words.length) {
        const hay = `${r.labNo} ${r.billNo} ${r.name} ${r.patientCode} ${r.mobile} ${r.mmId}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return;
      }
      const x = mmRow(r, codeOf);
      if (q.approval && (x.tab === 'cancelled' || x.approval !== q.approval)) return;
      counts[x.tab] += 1; if (x.tab !== 'cancelled') counts.all += 1;
      if (tab === 'all' ? x.tab === 'cancelled' : tab !== x.tab) return;
      rows.push(x);
    });
    rows.sort((x, y) => String(y.at).localeCompare(String(x.at)));
    const a = req.acct, sync = L.mmSync ? L.mmSync() : null;
    res.json({
      from, to, tab, counts, total: rows.length, rows: rows.slice(0, 500), mmSync: sync ? sync.at || '' : null, mmCount: mm.length,
      can: { enter: L.canDo(a, 'enter'), approve: L.canDo(a, 'approve'), approvers: L.canDo(a, 'approve') || !L.approverNames ? [] : L.approverNames(), cancel: L.canDo(a, 'cancel') && L.can(a, 'reception'), send: ['reception', 'verifier', 'technician'].some((r) => L.can(a, r)) },
      filters: {
        clients: S.clients.filter((c) => c.type !== 'outsource').map((c) => ({ id: c.id, name: c.name }))
          .concat([...new Set(mm.slice(-3000).map((r) => r.client).filter(Boolean))].sort((x, y) => x.localeCompare(y)).map((n) => ({ id: `mm:${n}`, name: `${n} (MediMaster)` }))),
        refs: [...new Set(S.orders.slice(-3000).map(refOf).concat(mm.slice(-3000).map((r) => r.referredBy || 'Self')))].sort((x, y) => x.localeCompare(y)),
      },
    });
  });

  // ---------------------------------------------------------------- the Lab Dashboard
  // As plain as MediMaster's: six counts, bills per day this BS month (with NIKO's own money), the last 10 bills and the
  // referring doctors with the most bills this month. A bill = an order in the Investigation list (not cancelled) or a
  // MediMaster bill copied by the sync (not cancelled, not the same bill no. as one of ours), so the tiles agree with it.
  const tools = L.guard((a) => L.labStaff(a), 'Only lab staff can do this.');
  const fold = (x) => String(x || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const digits = (x) => String(x || '').replace(/\D+/g, '');
  app.get('/api/l/x/dash', tools, (req, res) => {
    const t = L.today(), b = BS.toBS(t), mFrom = BS.toAD(b.y, b.m, 1);
    const bills = [];
    S.orders.forEach((o) => {
      if (tabOf(o) === 'cancelled') return;
      const p = o.patient || {};
      bills.push({ src: 'niko', id: o.id, date: o.date, at: o.at || '', name: p.name || '', billNo: (o.money && o.money.billNo) || o.labNo || '', ref: refOf(o),
        pending: tabOf(o) === 'pending', who: `n:${p.hn || p.hpatientId || `${fold(p.name)}|${digits(p.phone)}`}`, o });
    });
    const mm = mmList(), ours = mm.length ? nikoBills() : null, linked = mm.length ? nikoLinked() : null;
    mm.forEach((r) => {
      if (r.status === 'cancelled' || isOurs(r, ours, linked)) return;
      const date = /^\d{4}-\d{2}-\d{2}/.test(r.date || '') ? r.date.slice(0, 10) : '';
      bills.push({ src: 'mm', id: r.id, date, at: mmAt(r), name: r.name || '', billNo: r.billNo || r.labNo || '', ref: r.referredBy || 'Self',
        pending: (MM_TAB[r.status] || 'pending') === 'pending', who: `m:${r.patientCode ? lc(r.patientCode) : `${fold(r.name)}|${digits(r.mobile)}`}` });
    });
    const month = bills.filter((x) => x.date && x.date >= mFrom && x.date <= t);
    // bills per day of this BS month (the days still to come are there, empty, so the chart keeps its width)
    const perDay = [], mTo = BS.toAD(b.y, b.m, BS.daysInMonth(b.y, b.m));
    for (let d = mFrom; d <= mTo; d = L.addDays(d, 1)) perDay.push({ date: d, bs: bsDay(d), day: BS.toBS(d).d, bills: 0, future: d > t });
    const at = {}; perDay.forEach((x, k) => { at[x.date] = k; });
    month.forEach((x) => { perDay[at[x.date]].bills += 1; });
    // money: NIKO's own lab bills only (MediMaster's copied bills carry no amounts)
    let net = 0, received = 0, n = 0;
    month.forEach((x) => {
      const m = x.src === 'niko' && x.o.money;
      if (!m || m.mode === 'later' || m.mode === 'nobill' || x.o.noBill) return;
      n += 1; net += L.P(m.net || 0);
      const bl = m.billId && L.ctx.billing && L.ctx.billing.byId ? L.ctx.billing.byId(m.billId) : null;
      if (bl && bl.status !== 'cancelled') received += L.P(bl.paid || 0) - L.P(bl.refunded || 0);
    });
    const docs = {};
    month.forEach((x) => { docs[x.ref] = (docs[x.ref] || 0) + 1; });
    const last10 = bills.slice().sort((x, y) => String(y.at || y.date).localeCompare(String(x.at || x.date))).slice(0, 10)
      .map((x) => ({ src: x.src, id: x.id, name: x.name, billNo: x.billNo, date: x.date, at: x.at }));
    const sync = L.mmSync ? L.mmSync() : null;
    res.json({
      today: t, monthFrom: mFrom, bsMonth: `${b.y}-${pad2(b.m)}`, monthName: BS.monthName ? BS.monthName(b.m, 'en') : '',
      counts: {
        today: bills.filter((x) => x.date === t).length, month: month.length, total: bills.length,
        patients: new Set(bills.map((x) => x.who)).size, doctors: new Set(bills.map((x) => x.ref)).size, pending: bills.filter((x) => x.pending).length,
      },
      perDay, money: { bills: n, net: n ? L.R(net) : null, received: n ? L.R(received) : null },
      last10, doctors: Object.keys(docs).map((k) => ({ name: k, bills: docs[k] })).sort((x, y) => y.bills - x.bills || x.name.localeCompare(y.name)).slice(0, 10),
      mmSync: sync ? sync.at || '' : null,
      // the lab PC extension: no up-to-date computer checked in lately, or MediMaster signed out there (lis-mm.js)
      mmWarn: L.mmAgentWarn ? L.mmAgentWarn() : '',
    });
  });
}

module.exports = { mount };
