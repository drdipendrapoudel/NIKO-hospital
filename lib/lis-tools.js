// Lab portal — Phase 7 additions (features "labTools" and "labSettings"), all read from what the lab and billing
// already hold; the only new stores are `lisLayout` (report layout options) and `lisMsg` (message options):
//   /api/l/x/home        lab home: today / month / fiscal-year bills and amounts, patients, doctors, pending tests,
//                        a billing chart (days of the month or months of the year, BS or AD), last 10 bills, doctors by revenue
//   /api/l/x/todo        "To do" for the signed-in person: collection, entry, verification, dispatch, with links
//   /api/l/x/testwise    one test across patients (enter results down the column with the usual results route)
//   /api/l/x/special     special reports (culture / narrative) not verified yet
//   /api/l/x/print       print list of reports with status / client / date filters
//   /api/l/x/pricelist   the price list to print
//   /api/l/x/patients    patients with type (general / client / in-patient / staff), age band, sex and bill dues
//   /api/l/x/eod         end-of-day report from billing (bills, collections by mode, refunds, dues) + lab counts
//   /api/l/settings2     message settings (what is set in the server environment, non-secret options, a test message)
//                        and the report layout (header / footer, margins, font size, columns, signature place) + preview
// Secrets (API keys, SMTP passwords) stay in the environment: they are never shown or saved here.
const store = require('./store');
const acc = require('./accounts');
const notifyLib = require('./notify');
const BS = require('../public/assets/bs.js');
const { MARGIN_MAX } = require('./lis-pad');

const LAYOUT = { fontScale: 1, showUnit: true, showRange: true, sigAlign: 'spread', showEnd: true, showFooter: true };
const SIG = ['spread', 'left', 'center', 'right'];

function mount(app, L) {
  const { ctx, S, M, G, audit, whoOf, clean, ymd, nepalDay, P, R } = L;
  const layout = store.read('lisLayout', {});
  const msg = store.read('lisMsg', {});
  L.layout = () => Object.assign({}, LAYOUT, layout);
  const day = () => L.today();
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const isDone = (i) => ['verified', 'sent'].includes(i.status);
  const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const fyOf = (ad) => { const b = BS.toBS(ad); const s = b.m >= 4 ? b.y : b.y - 1; return `${s}/${String(s + 1).slice(-2)}`; };
  const fyRange = (label) => { const s = +String(label).slice(0, 4); return { from: BS.toAD(s, 4, 1), to: addDays(BS.toAD(s + 1, 4, 1), -1) }; };
  const money = (o) => (o.money && !o.cancelled ? P(o.money.net) : 0);
  const billed = (o) => !o.cancelled && o.money && o.money.mode !== 'later' && !o.noBill; // reports made without a bill (Quick Report) are not bills
  const tools = L.guard((a) => L.labStaff(a), 'Only lab staff can do this.');
  const admin = G.admin;

  // ------------------------------------------------------------------ home
  app.get('/api/l/x/home', tools, (req, res) => {
    const t = day(), cal = req.query.cal === 'ad' ? 'ad' : 'bs';
    const fy = /^\d{4}\/\d{2}$/.test(String(req.query.fy || '')) ? req.query.fy : fyOf(t), fr = fyRange(fy);
    const fys = [...new Set(S.orders.map((o) => fyOf(o.date)).concat([fyOf(t)]))].sort().reverse();
    let mFrom, mTo;
    if (cal === 'ad') { mFrom = `${t.slice(0, 8)}01`; mTo = addDays(`${new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7), 1)).toISOString().slice(0, 10)}`, -1); }
    else { const b = BS.toBS(t); mFrom = BS.toAD(b.y, b.m, 1); mTo = BS.toAD(b.y, b.m, BS.daysInMonth(b.y, b.m)); }
    const sum = (list) => ({ bills: list.length, amount: R(list.reduce((s, o) => s + money(o), 0)) });
    const inFy = S.orders.filter((o) => billed(o) && o.date >= fr.from && o.date <= fr.to);
    const pend = [];
    S.orders.forEach((o) => { if (!o.cancelled) live(o).forEach((i) => { if (!isDone(i)) pend.push(i); }); });
    // chart: the days of this month when the year is the current one, else the 12 months of the year
    const chart = [];
    if (fy === fyOf(t)) {
      for (let d = mFrom; d <= mTo && d <= t; d = addDays(d, 1)) { const list = S.orders.filter((o) => billed(o) && o.date === d); chart.push({ label: cal === 'ad' ? d.slice(8) : String(BS.toBS(d).d), amount: R(list.reduce((s, o) => s + money(o), 0)), bills: list.length }); }
    }
    const months = [];
    const sy = +fy.slice(0, 4);
    for (let k = 0; k < 12; k++) { const m = ((3 + k) % 12) + 1, y = m >= 4 ? sy : sy + 1, f = BS.toAD(y, m, 1), to = BS.toAD(y, m, BS.daysInMonth(y, m)); const list = inFy.filter((o) => o.date >= f && o.date <= to); months.push({ label: BS.monthName ? BS.monthName(m, 'en').slice(0, 3) : String(m), amount: R(list.reduce((s, o) => s + money(o), 0)), bills: list.length }); }
    const docs = {};
    inFy.forEach((o) => { const n = o.refDoctor && o.refDoctor.name; if (!n) return; docs[n] = docs[n] || { name: n, kind: o.refDoctor.kind || '', orders: 0, amount: 0 }; docs[n].orders += 1; docs[n].amount += money(o); });
    res.json({
      today: t, cal, fy, fys, monthFrom: mFrom, monthTo: mTo,
      day: sum(S.orders.filter((o) => billed(o) && o.date === t)), month: sum(S.orders.filter((o) => billed(o) && o.date >= mFrom && o.date <= mTo)), total: sum(inFy),
      patients: new Set(inFy.map((o) => o.patient.hn || o.patient.name)).size, doctors: Object.keys(docs).length, pending: pend.length,
      chart: chart.length ? chart : months, chartKind: chart.length ? 'days' : 'months', months,
      last: S.orders.filter(billed).slice(-10).reverse().map((o) => ({ id: o.id, labNo: o.labNo, date: o.date, at: o.at || '', patient: o.patient.name, hn: o.patient.hn || '', tests: live(o).length, amount: o.money.net, mode: o.money.mode, billNo: o.money.billNo || '' })),
      byDoctor: Object.values(docs).sort((a, b) => b.amount - a.amount).slice(0, 10).map((x) => Object.assign(x, { amount: R(x.amount) })),
    });
  });

  // ------------------------------------------------------------------ to do
  app.get('/api/l/x/todo', tools, (req, res) => {
    const a = req.acct, roles = L.labRoles(a), self = !!M.settings.allowSelfVerify;
    const open = S.orders.filter((o) => !o.cancelled && o.date >= addDays(day(), -30));
    let collect = 0, enter = 0, verify = 0, dispatch = 0, critical = 0;
    open.forEach((o) => {
      collect += o.samples.filter((s) => s.status === 'ordered').length;
      live(o).forEach((i) => {
        if (['collected', 'received', 'running'].includes(i.status)) enter += 1;
        if (i.status === 'resulted' && (self || i.completedById !== a.id)) verify += 1;
        if ((i.critical || []).length && !i.criticalNote && !isDone(i)) critical += 1;
      });
      if (live(o).some((i) => i.status === 'verified')) dispatch += 1;
    });
    const list = [];
    if (roles.includes('phlebotomy')) list.push({ k: 'collect', label: 'Samples to collect', n: collect, go: 'samples' });
    if (roles.includes('technician') || roles.includes('verifier')) list.push({ k: 'enter', label: 'Results to enter', n: enter, go: 'work' }, { k: 'critical', label: 'Critical values not informed', n: critical, go: 'work' });
    if (roles.includes('verifier')) list.push({ k: 'verify', label: self ? 'Results to verify' : 'Results to verify (not your own)', n: verify, go: 'verify' });
    if (roles.includes('reception') || roles.includes('verifier')) list.push({ k: 'dispatch', label: 'Reports to send / print', n: dispatch, go: 'dispatch' });
    res.json({ me: acc.displayName(a), roles, list });
  });

  // ------------------------------------------------------------------ test-wise
  app.get('/api/l/x/testwise', tools, (req, res) => {
    const t = L.testById(String(req.query.test || ''));
    const tests = S.tests.filter((x) => x.active !== false && x.layout === 'table').map((x) => ({ id: x.id, code: x.code, name: x.name, dept: x.dept }));
    if (!t) return res.json({ tests, rows: [] });
    const rows = [];
    S.orders.forEach((o) => {
      if (o.cancelled) return;
      o.items.forEach((i) => {
        if (i.testId !== t.id || !['collected', 'received', 'running', 'resulted'].includes(i.status)) return;
        const s = o.samples.find((x) => x.id === i.sampleId);
        if (!s || ['ordered', 'rejected'].includes(s.status)) return;
        rows.push({ orderId: o.id, itemId: i.id, labNo: o.labNo, patient: o.patient.name, ageSex: `${o.patient.age || ''}${o.patient.ageUnit || 'Y'}/${(o.patient.sex || '').slice(0, 1)}`, status: i.status, priority: o.priority || 'routine', values: Object.fromEntries(Object.entries(i.results || {}).map(([k, v]) => [k, v.v])), flags: Object.fromEntries(Object.entries(i.results || {}).map(([k, v]) => [k, v.flag || ''])) });
      });
    });
    res.json({ tests, test: { id: t.id, code: t.code, name: t.name, params: (t.params || []).filter((p) => !p.hidden && p.type !== 'formula').map((p) => ({ code: p.code, name: p.name, unit: p.unit, type: p.type, choices: p.choices })) }, rows });
  });

  // ------------------------------------------------------------------ special reports
  app.get('/api/l/x/special', tools, (req, res) => {
    const rows = [];
    // ?all=1 (Special Report list): the approved ones of the last 60 days too
    const all = req.query.all === '1', since = addDays(day(), -60);
    S.orders.forEach((o) => { if (o.cancelled || (all && o.date < since)) return; live(o).forEach((i) => { if ((i.layout === 'culture' || i.layout === 'narrative') && (all || !isDone(i))) rows.push({ orderId: o.id, labNo: o.labNo, date: o.date, patient: o.patient.name, code: i.code, name: i.name, layout: i.layout, status: i.status, growth: i.culture ? i.culture.growth || '' : '' }); }); });
    res.json({ rows: rows.reverse() });
  });

  // ------------------------------------------------------------------ print list
  // status: pending (nothing verified), partial (some verified), ready (all verified, not sent), printed (sent / downloaded)
  function printStatus(o) {
    const its = live(o), done = its.filter(isDone).length;
    if (!its.length) return 'cancelled';
    if (!done) return 'pending';
    if (done < its.length) return 'partial';
    return its.every((i) => i.status === 'sent') || ((o.report && o.report.downloads) || []).length ? 'printed' : 'ready';
  }
  app.get('/api/l/x/print', tools, (req, res) => {
    const from = ymd(req.query.from) ? req.query.from : day(), to = ymd(req.query.to) ? req.query.to : day(), st = String(req.query.status || ''), cl = String(req.query.client || '');
    const rows = S.orders.filter((o) => !o.cancelled && o.date >= from && o.date <= to && (!cl || (cl === 'none' ? !o.clientId : o.clientId === cl))).map((o) => ({ id: o.id, labNo: o.labNo, date: o.date, patient: o.patient.name, hn: o.patient.hn || '', client: o.clientId ? (S.clients.find((c) => c.id === o.clientId) || {}).name || '' : '', tests: live(o).map((i) => i.short || i.code).join(', '), status: printStatus(o) })).filter((r) => !st || r.status === st).reverse();
    res.json({ from, to, rows, clients: S.clients.filter((c) => c.type !== 'outsource').map((c) => ({ id: c.id, name: c.name })) });
  });

  // ------------------------------------------------------------------ price list
  app.get('/api/l/x/pricelist', tools, (req, res) => {
    const tests = S.tests.filter((t) => t.active !== false).map((t) => ({ code: t.code, name: t.name, dept: t.dept, price: L.priceOf(t), specimen: t.specimen || '', tat: t.tat || '' }));
    const panels = S.panels.filter((p) => p.active !== false).map((p) => ({ code: p.code, name: p.name, kind: p.kind, price: L.priceOf(p), tests: (p.tests || []).length }));
    res.json({ tests, panels, hospital: L.hospitalInfo ? L.hospitalInfo() : {}, today: day() });
  });

  // ------------------------------------------------------------------ patients
  function patientType(o) {
    if (o.clientId) return 'client';
    if ((o.money && o.money.mode === 'admission') || o.admissionId) return 'inpatient';
    const p = o.patient.hpatientId && ctx.counter && ctx.counter.patient ? ctx.counter.patient(o.patient.hpatientId) : null;
    const a = p && p.accountId ? acc.byId(p.accountId) : null;
    if ((a && a.type === 'staff') || /staff/i.test((o.money && o.money.discountReason) || '')) return 'staff';
    return 'general';
  }
  const ageYears = (p) => { const n = Number(p.age); if (!(n >= 0)) return null; return p.ageUnit === 'M' ? n / 12 : p.ageUnit === 'D' ? n / 365 : n; };
  const band = (y) => (y == null ? '' : y < 15 ? '0-14' : y < 60 ? '15-59' : '60+');
  app.get('/api/l/x/patients', tools, (req, res) => {
    const q = req.query, by = {};
    const dues = {};
    if (ctx.billing && ctx.billing.all) ctx.billing.all().forEach((b) => { if (b.status !== 'cancelled' && b.due > 0 && b.hpatientId) dues[b.hpatientId] = R(P(dues[b.hpatientId] || 0) + P(b.due)); });
    S.orders.forEach((o) => {
      if (o.cancelled) return;
      const k = o.patient.hpatientId || o.patient.hn || `${o.patient.name}|${o.patient.phone || ''}`;
      const x = by[k] || (by[k] = { key: k, hn: o.patient.hn || '', name: o.patient.name, age: o.patient.age, ageUnit: o.patient.ageUnit || 'Y', sex: o.patient.sex || '', phone: o.patient.phone || '', type: patientType(o), orders: 0, last: '', due: o.patient.hpatientId ? dues[o.patient.hpatientId] || 0 : 0 });
      x.orders += 1; if (o.date >= x.last) { x.last = o.date; x.type = patientType(o); }
    });
    let rows = Object.values(by);
    if (['general', 'client', 'inpatient', 'staff'].includes(q.type)) rows = rows.filter((r) => r.type === q.type);
    if (['0-14', '15-59', '60+'].includes(q.age)) rows = rows.filter((r) => band(ageYears(r)) === q.age);
    if (q.sex) rows = rows.filter((r) => String(r.sex).charAt(0).toLowerCase() === String(q.sex).charAt(0).toLowerCase());
    if (q.due === '1') rows = rows.filter((r) => r.due > 0);
    if (q.q) { const s = String(q.q).toLowerCase(); rows = rows.filter((r) => `${r.name} ${r.hn} ${r.phone}`.toLowerCase().includes(s)); }
    rows.sort((a, b) => b.last.localeCompare(a.last));
    res.json({ rows: rows.slice(0, 500), total: rows.length, totalDue: R(rows.reduce((s, r) => s + P(r.due), 0)) });
  });

  // ------------------------------------------------------------------ end of day
  app.get('/api/l/x/eod', tools, (req, res) => {
    const a = req.acct, d = ymd(req.query.date) ? req.query.date : day();
    const whole = req.query.scope === 'all';
    if (whole && !L.can(a, 'lab-admin')) return res.status(403).json({ error: 'The whole-hospital report is for the lab admin and the Director.' });
    const me = acc.displayName(a), mine = (x) => whole || x === me;
    const bills = ctx.billing && ctx.billing.all ? ctx.billing.all() : [];
    const made = bills.filter((b) => b.date === d && (whole || b.byId === a.id));
    const modes = {}, refunds = { count: 0, amount: 0 }, cancelled = { count: 0, amount: 0 };
    let collected = 0;
    bills.forEach((b) => {
      (b.payments || []).forEach((p) => { if (nepalDay(p.at) === d && mine(p.by) && p.mode !== 'advance') { modes[p.mode] = R(P(modes[p.mode] || 0) + P(p.amount)); collected += P(p.amount); } });
      (b.refunds || []).forEach((r) => { if (nepalDay(r.at) === d && mine(r.by)) { refunds.count += 1; refunds.amount += P(r.amount); if (/^Bill cancelled:/.test(r.reason || '')) { cancelled.count += 1; cancelled.amount += P(r.amount); } } });
    });
    const kinds = {};
    made.forEach((b) => { const k = b.kind || 'general'; kinds[k] = kinds[k] || { kind: k, bills: 0, amount: 0 }; kinds[k].bills += 1; kinds[k].amount += P(b.total); });
    const dueToday = made.filter((b) => b.status !== 'cancelled').reduce((s, b) => s + P(b.due), 0);
    const outstanding = whole ? bills.filter((b) => b.status !== 'cancelled' && b.due > 0).reduce((s, b) => s + P(b.due), 0) : null;
    const lab = { orders: 0, tests: 0, collected: 0, completed: 0, verified: 0, labBilled: 0 };
    S.orders.forEach((o) => {
      if (o.cancelled) return;
      if (o.date === d && (whole || o.byId === a.id)) { lab.orders += 1; lab.tests += live(o).length; lab.labBilled += money(o); }
      o.samples.forEach((s) => { if (s.collectedAt && nepalDay(s.collectedAt) === d && mine(s.collectedBy)) lab.collected += 1; });
      live(o).forEach((i) => { if (i.completedAt && nepalDay(i.completedAt) === d && mine(i.completedBy)) lab.completed += 1; if (i.verifiedAt && nepalDay(i.verifiedAt) === d && mine(i.verifiedBy)) lab.verified += 1; });
    });
    lab.labBilled = R(lab.labBilled);
    audit(whoOf(a), 'eod', d, whole ? 'all' : 'mine');
    res.json({ date: d, scope: whole ? 'all' : 'mine', who: whole ? 'Whole hospital' : me, bills: { count: made.length, amount: R(made.reduce((s, b) => s + P(b.total), 0)), discount: R(made.reduce((s, b) => s + P(b.discount || 0), 0)), byKind: Object.values(kinds).map((k) => Object.assign(k, { amount: R(k.amount) })) },
      collections: { total: R(collected), byMode: modes }, refunds: { count: refunds.count, amount: R(refunds.amount) }, cancelled: { count: cancelled.count, amount: R(cancelled.amount) }, net: R(collected - refunds.amount),
      dues: { fromToday: R(dueToday), outstanding: outstanding == null ? null : R(outstanding) }, lab });
  });

  // ------------------------------------------------------------------ message settings
  const MSG_FIELDS = ['senderName', 'replyNote', 'whatsappIntro'];
  app.get('/api/l/settings2', admin, (req, res) => {
    const env = process.env, ch = notifyLib.configured();
    res.json({
      env: [
        { name: 'Email (Brevo API)', set: !!env.BREVO_API_KEY, keys: 'BREVO_API_KEY, MAIL_FROM' },
        { name: 'Email (SMTP)', set: !!env.SMTP_HOST, keys: 'SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM' },
        { name: 'WhatsApp (Meta Cloud API)', set: ch.whatsapp, keys: 'WHATSAPP_TOKEN, WHATSAPP_PHONE_ID' },
        { name: 'SMS (Sparrow SMS)', set: ch.sms, keys: 'SPARROW_TOKEN, SPARROW_FROM' },
        { name: 'Website address in links', set: !!env.SITE_URL, keys: 'SITE_URL', value: env.SITE_URL || '' },
      ],
      channels: ch,
      options: { autoNotify: !!M.settings.autoNotify, sendToDoctor: !!M.settings.sendToDoctor, linkDays: M.settings.linkDays, senderName: msg.senderName || '', replyNote: msg.replyNote || '', whatsappIntro: msg.whatsappIntro || '' },
      layout: L.layout(), report: { letterhead: M.settings.letterhead !== false, marginTop: M.settings.marginTop, marginBottom: M.settings.marginBottom, footerNote: M.settings.footerNote, showQr: M.settings.showQr !== false, showMethod: !!M.settings.showMethod },
    });
  });
  app.post('/api/l/settings2', admin, (req, res) => {
    const b = req.body || {}, s = M.settings;
    if (b.autoNotify !== undefined) s.autoNotify = !!b.autoNotify;
    if (b.sendToDoctor !== undefined) s.sendToDoctor = !!b.sendToDoctor;
    if (b.linkDays !== undefined) s.linkDays = Math.min(90, Math.max(1, Number(b.linkDays) || 14));
    MSG_FIELDS.forEach((f) => { if (b[f] !== undefined) msg[f] = clean(b[f], f === 'whatsappIntro' ? 300 : 120); });
    L.save('masters'); store.write('lisMsg', msg);
    audit(whoOf(req.acct), 'settings2', 'messages', JSON.stringify({ autoNotify: s.autoNotify, sendToDoctor: s.sendToDoctor, linkDays: s.linkDays, msg }));
    res.json({ ok: true });
  });
  // a test message through one channel to an address / number the admin types (nothing about patients in it)
  app.post('/api/l/settings2/test', admin, (req, res) => {
    const b = req.body || {}, ch = String(b.channel || ''), to = clean(b.to, 120);
    if (!to) return res.status(400).json({ error: 'Type where to send the test' });
    const text = `Test message from the NIKO Hospital lab portal (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC). No reply needed.`;
    let p;
    if (ch === 'email') { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ error: 'Check the email address' }); p = notifyLib.email(to, 'NIKO lab: test message', text); }
    else if (ch === 'whatsapp' || ch === 'sms') { if (!/^[+0-9 -]{7,20}$/.test(to)) return res.status(400).json({ error: 'Check the mobile number' }); p = notifyLib[ch](to, text); }
    else return res.status(400).json({ error: 'Choose email, WhatsApp or SMS' });
    Promise.resolve(p).then((r) => {
      audit(whoOf(req.acct), 'settings2-test', ch, r && r.ok ? 'sent' : r && r.skipped ? 'not set up' : 'failed');
      res.json({ ok: !!(r && r.ok), skipped: !!(r && r.skipped), result: r && r.ok ? 'Sent' : r && r.skipped ? 'This channel is not set up in the server environment' : 'Sending failed — check the keys in the environment' });
    }).catch((e) => res.status(502).json({ error: `Sending failed: ${e.message}` }));
  });

  // ------------------------------------------------------------------ report layout
  function readLayout(b, base) {
    const x = Object.assign({}, base);
    if (b.fontScale !== undefined) { const f = Number(b.fontScale); if (f >= 0.85 && f <= 1.15) x.fontScale = Math.round(f * 100) / 100; }
    ['showUnit', 'showRange', 'showEnd', 'showFooter'].forEach((f) => { if (b[f] !== undefined) x[f] = !!b[f] && b[f] !== 'false'; });
    if (SIG.includes(b.sigAlign)) x.sigAlign = b.sigAlign;
    return x;
  }
  function readReport(b) {
    const out = {};
    ['letterhead', 'showQr', 'showMethod'].forEach((f) => { if (b[f] !== undefined) out[f] = !!b[f] && b[f] !== 'false'; });
    ['marginTop', 'marginBottom'].forEach((f) => { if (b[f] !== undefined) out[f] = Math.min(f === 'marginTop' ? MARGIN_MAX.top : MARGIN_MAX.bottom, Math.max(0, Number(b[f]) || 0)); });
    if (b.footerNote !== undefined) out.footerNote = clean(b.footerNote, 300);
    return out;
  }
  app.post('/api/l/settings2/layout', admin, (req, res) => {
    const b = req.body || {};
    Object.assign(layout, readLayout(b, L.layout()));
    Object.assign(M.settings, readReport(b));
    store.write('lisLayout', layout); L.save('masters');
    audit(whoOf(req.acct), 'settings2', 'layout', JSON.stringify(layout));
    res.json({ ok: true, layout: L.layout() });
  });
  // preview: made-up patient and results drawn with the layout in the query (not saved)
  app.get('/api/l/settings2/preview.pdf', admin, (req, res) => {
    let b = {};
    try { b = JSON.parse(String(req.query.l || '{}')); } catch (_) { b = {}; }
    const t = S.tests.find((x) => x.layout === 'table' && (x.params || []).length >= 3) || S.tests.find((x) => x.layout === 'table');
    if (!t || !L.previewPdf) return res.status(404).json({ error: 'Add a test first' });
    const results = {};
    (t.params || []).filter((p) => !p.hidden).forEach((p, k) => { const r = p.ranges && p.ranges[0]; const lo = r && Number(r.low), hi = r && Number(r.high); results[p.code] = { v: p.type === 'num' || p.type === 'formula' ? String(lo >= 0 && hi > lo ? Math.round(((lo + hi) / 2) * 10) / 10 : 5 + k) : (p.choices && p.choices[0]) || 'Nil', flag: k === 1 ? 'H' : '', range: lo >= 0 && hi > lo ? `${lo} - ${hi}` : '' }; });
    const at = new Date().toISOString();
    const o = { id: 'PREVIEW', labNo: 'SAMPLE-0001', date: day(), patient: { name: 'Sample Patient (preview)', age: 35, ageUnit: 'Y', sex: 'Female', hn: 'NH-PREVIEW' }, refDoctor: { name: 'Dr. Example' }, clinical: '',
      samples: [{ id: 'S1', collectedAt: at, receivedAt: at, status: 'received' }], report: { vtoken: 'PREVIEW' },
      items: [{ id: 'I1', testId: t.id, code: t.code, name: t.name, dept: t.dept, layout: 'table', status: 'verified', results, verifiedAt: at, verifiedBy: 'Lab verifier', sampleId: 'S1' }] };
    L.previewPdf(res, o, { layout: readLayout(b, L.layout()), settings: readReport(b), req });
  });
}

module.exports = { mount, LAYOUT };
