// Lab portal — MediMaster's Investigation list and Lab Dashboard, read from the lab orders (nothing new is stored):
//   GET /api/l/inv?tab=all|pending|partial|completed|dispatched&approval=&client=&ref=&from=&to=&q=   (lab staff)
//        one row per order (bill) as MediMaster's main list: Sn, lab / bill no., patient id, date (BS and AD), patient,
//        age / sex, referred by, tests, status, approval status; with the counts of every tab and the filter choices.
//        tab: pending = nothing approved yet, partial = some tests approved, completed = all approved and not yet
//        printed or sent, dispatched = all approved and printed, downloaded or sent.
//        approval: entry (results not typed), waiting (waiting for approval), held, sentback, approved.
//   GET /api/l/x/dash?period=today|yesterday|week|month|fy   (feature labTools, as /api/l/x is)
//        MediMaster's Lab Dashboard: registered / pending / completed / dispatched counts, tests by day (or by month
//        for the fiscal year), tests by test group and by department, recent samples and the pending tests.
//        The test counts come from the analysis summary (lis-analysis.js) so both screens always agree.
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
      });
    });
    // bills still made in MediMaster: a bill without a date shows only under All dates or a search
    const mm = mmList(), ours = mm.length ? nikoBills() : null, codeOf = codeFinder();
    const mmClient = q.client && q.client.startsWith('mm:') ? lc(q.client.slice(3)) : null;
    mm.forEach((r) => {
      if (r.billNo && ours.has(lc(r.billNo))) return;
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
      can: { enter: L.canDo(a, 'enter'), cancel: L.canDo(a, 'cancel') && L.can(a, 'reception'), send: ['reception', 'verifier', 'technician'].some((r) => L.can(a, r)) },
      filters: {
        clients: S.clients.filter((c) => c.type !== 'outsource').map((c) => ({ id: c.id, name: c.name }))
          .concat([...new Set(mm.slice(-3000).map((r) => r.client).filter(Boolean))].sort((x, y) => x.localeCompare(y)).map((n) => ({ id: `mm:${n}`, name: `${n} (MediMaster)` }))),
        refs: [...new Set(S.orders.slice(-3000).map(refOf).concat(mm.slice(-3000).map((r) => r.referredBy || 'Self')))].sort((x, y) => x.localeCompare(y)),
      },
    });
  });

  // ---------------------------------------------------------------- the Lab Dashboard
  const fyStart = (ad) => { const b = BS.toBS(ad); const y = b.m >= 4 ? b.y : b.y - 1; return BS.toAD(y, 4, 1); };
  function periodOf(p, t) {
    if (p === 'yesterday') { const y = L.addDays(t, -1); return { from: y, to: y }; }
    if (p === 'week') return { from: L.addDays(t, -6), to: t };
    if (p === 'month') { const b = BS.toBS(t); return { from: BS.toAD(b.y, b.m, 1), to: t }; }
    if (p === 'fy') return { from: fyStart(t), to: t };
    return { from: t, to: t };
  }
  // top tests: ours (analysis summary) and MediMaster's bills' tests, joined by our code when the name is one of ours
  function topTests(sum, mmNow) {
    const by = new Map();
    (sum ? sum.tests : []).forEach((x) => by.set(x.code, { code: x.code, name: x.name, count: x.count }));
    mmNow.forEach(({ x }) => x.tests.forEach((i) => { const c = by.get(i.code) || { code: i.code, name: i.code === i.name ? i.name : (S.tests.find((t) => (t.short || t.code) === i.code) || {}).name || i.name, count: 0 }; c.count += 1; by.set(i.code, c); }));
    return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 10);
  }
  const tools = L.guard((a) => L.labStaff(a), 'Only lab staff can do this.');
  app.get('/api/l/x/dash', tools, (req, res) => {
    const t = L.today(), period = ['today', 'yesterday', 'week', 'month', 'fy'].includes(req.query.period) ? req.query.period : 'today';
    const { from, to } = periodOf(period, t);
    const sum = L.analysisSummary ? L.analysisSummary({ from, to }) : null;
    const orders = S.orders.filter((o) => o.date >= from && o.date <= to && !o.cancelled && live(o).length);
    const k = { registered: orders.length, pending: 0, partial: 0, completed: 0, dispatched: 0, tests: 0, testsDone: 0, abnormal: 0 };
    orders.forEach((o) => {
      const tb = tabOf(o); k[tb] = (k[tb] || 0) + 1;
      live(o).forEach((i) => { k.tests += 1; if (DONE.includes(i.status)) k.testsDone += 1; if (i.anyFlag) k.abnormal += 1; });
    });
    // bills made in MediMaster (copied by the sync), counted the same way: a bill, its tests (test groups), approved when
    // the bill is completed / dispatched, abnormal when a result is flagged
    const mm = mmList(), ours = mm.length ? nikoBills() : null, codeOf = codeFinder();
    const mmDay = (r) => (/^\d{4}-\d{2}-\d{2}/.test(r.date || '') ? r.date.slice(0, 10) : '');
    const mmLive = mm.filter((r) => r.status !== 'cancelled' && !(r.billNo && ours.has(lc(r.billNo))));
    const mmIn = (a, b) => mmLive.filter((r) => { const d = mmDay(r); return d && d >= a && d <= b; });
    const mmNow = mmIn(from, to).map((r) => ({ r, day: mmDay(r), x: mmRow(r, codeOf) }));
    mmNow.forEach(({ r, x }) => {
      k.registered += 1; k[x.tab] = (k[x.tab] || 0) + 1;
      k.tests += x.total; k.testsDone += x.done;
      // a flagged result whose test group is not known still makes the bill count once
      const fl = x.tests.filter((i) => i.flag).length;
      k.abnormal += fl || ((r.tests || []).some((i) => i.flag && !i.header) ? 1 : 0);
    });
    k.fromMediMaster = mmNow.length;
    // the trend: days for up to a month, months (BS) for the fiscal year
    let trend;
    if (period === 'fy') {
      const by = {};
      orders.forEach((o) => { const b = BS.toBS(o.date), key = `${b.y}-${pad2(b.m)}`; by[key] = (by[key] || 0) + live(o).length; });
      mmNow.forEach(({ day, x }) => { const b = BS.toBS(day), key = `${b.y}-${pad2(b.m)}`; by[key] = (by[key] || 0) + x.total; });
      trend = []; const s = BS.toBS(from), e = BS.toBS(to);
      let y = s.y, m = s.m;
      while (y < e.y || (y === e.y && m <= e.m)) {
        trend.push({ key: `${y}-${pad2(m)}`, label: BS.monthName ? BS.monthName(m, 'en').slice(0, 3) : String(m), tests: by[`${y}-${pad2(m)}`] || 0 });
        if (m === 12) { y += 1; m = 1; } else m += 1;
      }
    } else if (sum) {
      // one day alone makes no trend: today and yesterday show the 7 days up to that day
      const tsum = from === to ? L.analysisSummary({ from: L.addDays(to, -6), to }) : sum;
      const mt = {}, mo = {};
      mmIn(tsum.from, tsum.to).forEach((r) => { const d = mmDay(r); mt[d] = (mt[d] || 0) + mmRow(r, codeOf).total; mo[d] = (mo[d] || 0) + 1; });
      trend = tsum.days.map((d) => ({ key: d.date, label: String(BS.toBS(d.date).d), bs: bsDay(d.date), tests: d.tests + (mt[d.date] || 0), orders: d.orders + (mo[d.date] || 0) }));
    } else trend = [];
    // recent samples (collected or received, newest first) and tests still pending (oldest first)
    const samples = [], pending = [];
    S.orders.slice(-400).forEach((o) => {
      if (o.cancelled) return;
      o.samples.forEach((s) => { if (s.collectedAt || s.receivedAt) samples.push({ orderId: o.id, id: s.id, labNo: o.labNo, patient: o.patient.name, specimen: s.container || s.specimen || '', status: s.status, at: s.receivedAt || s.collectedAt }); });
      live(o).forEach((i) => { if (!DONE.includes(i.status)) pending.push({ orderId: o.id, labNo: o.labNo, patient: o.patient.name, code: i.short || i.code, name: i.name, status: i.status, hold: !!i.hold, priority: o.priority, at: o.at, date: o.date }); });
    });
    // MediMaster bills still pending (the last 14 days), one line per bill, opening the copied report
    const since = L.addDays(t, -13);
    mmIn(since, t).filter((r) => r.status === 'pending').forEach((r) => {
      const x = mmRow(r, codeOf), codes = x.tests.map((i) => i.code);
      pending.push({ source: 'mm', go: `mm/${r.id}`, orderId: r.id, labNo: r.labNo || r.billNo, patient: r.name, code: codes.slice(0, 3).join(', ') + (codes.length > 3 ? ' …' : '') || 'MediMaster bill', name: r.groups || '', status: x.approval === 'waiting' ? 'resulted' : 'ordered', hold: false, priority: 'routine', at: x.at, date: x.date });
    });
    samples.sort((x, y) => String(y.at).localeCompare(String(x.at)));
    const rank = { stat: 0, urgent: 1 };
    pending.sort((x, y) => (rank[x.priority] ?? 2) - (rank[y.priority] ?? 2) || String(x.at).localeCompare(String(y.at)));
    res.json({
      period, from, to, bsFrom: bsDay(from), bsTo: bsDay(to), today: t, counts: k, trend, trendKind: period === 'fy' ? 'months' : from === to ? 'week' : 'days',
      groups: sum ? sum.groups.slice(0, 12) : [], depts: sum ? sum.depts : [], topTests: topTests(sum, mmNow),
      recentSamples: samples.slice(0, 10), pending: pending.slice(0, 15), pendingTotal: pending.length, mmSync: L.mmSync && L.mmSync() ? L.mmSync().at || '' : null,
    });
  });
}

module.exports = { mount };
