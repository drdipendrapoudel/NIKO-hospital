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
    rows.sort((x, y) => String(y.at).localeCompare(String(x.at)));
    const a = req.acct;
    res.json({
      from, to, tab, counts, total: rows.length, rows: rows.slice(0, 500),
      can: { enter: L.canDo(a, 'enter'), cancel: L.canDo(a, 'cancel') && L.can(a, 'reception'), send: ['reception', 'verifier', 'technician'].some((r) => L.can(a, r)) },
      filters: {
        clients: S.clients.filter((c) => c.type !== 'outsource').map((c) => ({ id: c.id, name: c.name })),
        refs: [...new Set(S.orders.slice(-3000).map(refOf))].sort((x, y) => x.localeCompare(y)),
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
    // the trend: days for up to a month, months (BS) for the fiscal year
    let trend;
    if (period === 'fy') {
      const by = {};
      orders.forEach((o) => { const b = BS.toBS(o.date), key = `${b.y}-${pad2(b.m)}`; by[key] = (by[key] || 0) + live(o).length; });
      trend = []; const s = BS.toBS(from), e = BS.toBS(to);
      let y = s.y, m = s.m;
      while (y < e.y || (y === e.y && m <= e.m)) {
        trend.push({ key: `${y}-${pad2(m)}`, label: BS.monthName ? BS.monthName(m, 'en').slice(0, 3) : String(m), tests: by[`${y}-${pad2(m)}`] || 0 });
        if (m === 12) { y += 1; m = 1; } else m += 1;
      }
    } else if (sum) {
      // one day alone makes no trend: today and yesterday show the 7 days up to that day
      const tsum = from === to ? L.analysisSummary({ from: L.addDays(to, -6), to }) : sum;
      trend = tsum.days.map((d) => ({ key: d.date, label: String(BS.toBS(d.date).d), bs: bsDay(d.date), tests: d.tests, orders: d.orders }));
    } else trend = [];
    // recent samples (collected or received, newest first) and tests still pending (oldest first)
    const samples = [], pending = [];
    S.orders.slice(-400).forEach((o) => {
      if (o.cancelled) return;
      o.samples.forEach((s) => { if (s.collectedAt || s.receivedAt) samples.push({ orderId: o.id, id: s.id, labNo: o.labNo, patient: o.patient.name, specimen: s.container || s.specimen || '', status: s.status, at: s.receivedAt || s.collectedAt }); });
      live(o).forEach((i) => { if (!DONE.includes(i.status)) pending.push({ orderId: o.id, labNo: o.labNo, patient: o.patient.name, code: i.short || i.code, name: i.name, status: i.status, hold: !!i.hold, priority: o.priority, at: o.at, date: o.date }); });
    });
    samples.sort((x, y) => String(y.at).localeCompare(String(x.at)));
    const rank = { stat: 0, urgent: 1 };
    pending.sort((x, y) => (rank[x.priority] ?? 2) - (rank[y.priority] ?? 2) || String(x.at).localeCompare(String(y.at)));
    res.json({
      period, from, to, bsFrom: bsDay(from), bsTo: bsDay(to), today: t, counts: k, trend, trendKind: period === 'fy' ? 'months' : from === to ? 'week' : 'days',
      groups: sum ? sum.groups.slice(0, 12) : [], depts: sum ? sum.depts : [], topTests: sum ? sum.tests.slice(0, 10).map((x) => ({ code: x.code, name: x.name, count: x.count })) : [],
      recentSamples: samples.slice(0, 10), pending: pending.slice(0, 15), pendingTotal: pending.length,
    });
  });
}

module.exports = { mount };
