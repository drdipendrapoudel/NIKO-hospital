// Lab portal — analysis and the day register, read from the lab orders only (nothing new is stored):
// feature "labAnalysis" (MediMaster's Pathology Analysis, Test-wise analysis, Test Abnormal Report and the
// special-report keyword search):
//   GET /api/l/analysis/summary?from=&to=&dept=&group=&ref=   tests by count and value, departments, test groups,
//        referring doctors, days; &format=csv&table=tests|depts|groups|referrers|days for one table as CSV
//   GET /api/l/analysis/abnormal?from=&to=&test=&dept=&flag=any|low|high|critical|abnormal&approved=1   every result
//        flagged L / H / LL / HH / A, with counts by test; &format=csv
//   GET /api/l/analysis/search?q=&from=&to=&test=&approved=1   a word or phrase in results, notes, culture and
//        narrative reports (e.g. "positive" in Widal); counts by test and by day; &format=csv
// feature "labRegister" (the paper log book):
//   GET /api/l/register?date=      every order of the day: lab no., time, patient, age / sex, referring doctor, tests,
//        sample status and a short result summary; /api/l/register.csv?date= and /api/l/register.pdf?date= (A4 landscape)
// The value of a test is its share of the bill (item.price, as in Reports → Tests); "billed" is what the orders' bills
// came to after discounts. Dates are Nepal days (AD); the screens show them in BS.
const labpdf = require('./labpdf');
const BS = require('../public/assets/bs.js');

function mount(app, L) {
  const { ctx, S, M, G, audit, whoOf, ymd, P, R, csv, core } = L;
  const DONE = ['verified', 'sent'];
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const pad2 = (n) => String(n).padStart(2, '0');
  const bsDay = (d) => { const b = d && BS.toBS(d); return b ? `${b.y}-${pad2(b.m)}-${pad2(b.d)}` : d || ''; };
  const clock = (iso) => (iso ? new Date(Date.parse(iso) + 345 * 60e3).toISOString().slice(11, 16) : '');
  const ageSex = (p) => `${p.age ?? ''}${p.age !== '' && p.age != null ? (p.ageUnit && p.ageUnit !== 'Y' ? ` ${p.ageUnit}` : 'Y') : ''}/${String(p.sex || '').slice(0, 1).toUpperCase()}`;
  const TAT_BUCKETS = [['under 1 h', 60], ['1–2 h', 120], ['2–4 h', 240], ['4–8 h', 480], ['8–24 h', 1440], ['1–2 days', 2880], ['over 2 days', Infinity]];
  const hourOf = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t + 345 * 60e3).getUTCHours() : null; };
  const groupOf = (i) => (L.testById(i.testId) || {}).group || '';
  const refOf = (o) => (o.refDoctor && o.refDoctor.name) || 'Self';
  function range(q) {
    const t = L.today(); let from = ymd(q.from) ? q.from : L.addDays(t, -30), to = ymd(q.to) ? q.to : t;
    if (from > to) { const x = from; from = to; to = x; }
    return { from, to };
  }
  const tools = L.guard((a) => L.labStaff(a), 'Only lab staff can do this.');
  const sendCsv = (res, name, head, rows) => res.type('text/csv').attachment(name).send(csv(head, rows));

  // ---------------------------------------------------------------- test-wise analysis
  function summary(q) {
    const { from, to } = range(q);
    const tests = {}, depts = {}, groups = {}, refs = {}, days = {};
    const tot = { orders: 0, tests: 0, value: 0, billed: 0, patients: new Set(), approved: 0, abnormal: 0 };
    // peak hours: bills by the hour of the day they were made (Nepal time); TAT: bill made → test approved
    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, orders: 0, tests: 0 }));
    const tatB = TAT_BUCKETS.map((b) => ({ label: b[0], upto: b[1], tests: 0 })), tatMins = [];
    let inTarget = 0;
    for (let d = from; d <= to; d = L.addDays(d, 1)) days[d] = { date: d, orders: 0, tests: 0, value: 0 };
    S.orders.forEach((o) => {
      if (o.cancelled || o.date < from || o.date > to) return;
      if (q.ref && refOf(o) !== q.ref) return;
      const its = live(o).filter((i) => (!q.dept || i.dept === q.dept) && (!q.group || groupOf(i) === q.group));
      if (!its.length) return;
      const whole = its.length === live(o).length;
      tot.orders += 1; tot.patients.add(o.patient.hpatientId || o.patient.hn || o.patient.name);
      if (whole && o.money) tot.billed += P(o.money.net);
      const r = refOf(o);
      refs[r] = refs[r] || { name: r, kind: (o.refDoctor && o.refDoctor.kind) || '', orders: 0, tests: 0, value: 0 };
      refs[r].orders += 1;
      const day = days[o.date]; day.orders += 1;
      const hr = hourOf(o.at); if (hr != null) { hours[hr].orders += 1; hours[hr].tests += its.length; }
      its.forEach((i) => {
        const v = P(i.price || 0), g = groupOf(i) || '(no group)', done = DONE.includes(i.status), ab = !!i.anyFlag;
        const t = tests[i.code] = tests[i.code] || { code: i.code, name: i.name, dept: i.dept, group: groupOf(i), count: 0, approved: 0, abnormal: 0, value: 0 };
        t.count += 1; t.value += v; if (done) t.approved += 1; if (ab) t.abnormal += 1;
        depts[i.dept] = depts[i.dept] || { name: i.dept, count: 0, value: 0 }; depts[i.dept].count += 1; depts[i.dept].value += v;
        groups[g] = groups[g] || { name: g, count: 0, value: 0 }; groups[g].count += 1; groups[g].value += v;
        refs[r].tests += 1; refs[r].value += v;
        day.tests += 1; day.value += v;
        tot.tests += 1; tot.value += v; if (done) tot.approved += 1; if (ab) tot.abnormal += 1;
        if (done && i.verifiedAt && o.at) {
          const m = (Date.parse(i.verifiedAt) - Date.parse(o.at)) / 60000;
          if (m >= 0) { tatMins.push(m); (tatB.find((b) => m < b.upto) || tatB[tatB.length - 1]).tests += 1; if (m <= (Number(i.tat) || 24) * 60) inTarget += 1; }
        }
      });
    });
    const money = (x) => Object.assign(x, { value: R(x.value) });
    const share = (n) => (tot.tests ? Math.round((n / tot.tests) * 1000) / 10 : 0);
    return {
      from, to,
      totals: { orders: tot.orders, tests: tot.tests, value: R(tot.value), billed: R(tot.billed), patients: tot.patients.size, approved: tot.approved, abnormal: tot.abnormal },
      tests: Object.values(tests).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)).map((x) => Object.assign(money(x), { share: share(x.count), avg: x.count ? R(Math.round(P(x.value) / x.count)) : 0 })),
      depts: Object.values(depts).sort((a, b) => b.count - a.count).map((x) => Object.assign(money(x), { share: share(x.count) })),
      groups: Object.values(groups).sort((a, b) => b.count - a.count).map((x) => Object.assign(money(x), { share: share(x.count) })),
      referrers: Object.values(refs).sort((a, b) => b.tests - a.tests).map(money),
      days: Object.values(days).map(money),
      hours,
      tat: { buckets: tatB.map((b) => ({ label: b.label, tests: b.tests, share: tatMins.length ? Math.round((b.tests / tatMins.length) * 1000) / 10 : 0 })), approved: tatMins.length, median: median(tatMins), p90: pct(tatMins, 0.9), inTarget, inTargetPct: tatMins.length ? Math.round((inTarget / tatMins.length) * 1000) / 10 : 0 },
      filters: { depts: M.departments, groups: [...new Set((M.groups || []).concat(S.tests.map((x) => x.group).filter(Boolean)))].sort(), referrers: [...new Set(S.orders.map(refOf))].sort() },
    };
  }
  function median(a) { return pct(a, 0.5); }
  function pct(a, q) { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); return Math.round(b[Math.min(b.length - 1, Math.floor(q * (b.length - 1) + 0.5))]); }
  L.analysisSummary = summary; // the Lab Dashboard (lis-inv.js) counts tests the same way
  const TABLES = {
    tests: [['Code', 'Test', 'Department', 'Test group', 'Tests', 'Approved', 'Abnormal', 'Share %', 'Value (Rs)', 'Average rate (Rs)'], (x) => [x.code, x.name, x.dept, x.group, x.count, x.approved, x.abnormal, x.share, x.value, x.avg]],
    depts: [['Department', 'Tests', 'Share %', 'Value (Rs)'], (x) => [x.name, x.count, x.share, x.value]],
    groups: [['Test group', 'Tests', 'Share %', 'Value (Rs)'], (x) => [x.name, x.count, x.share, x.value]],
    referrers: [['Referred by', 'Kind', 'Orders', 'Tests', 'Value (Rs)'], (x) => [x.name, x.kind, x.orders, x.tests, x.value]],
    days: [['Date (AD)', 'Date (BS)', 'Orders', 'Tests', 'Value (Rs)'], (x) => [x.date, bsDay(x.date), x.orders, x.tests, x.value]],
    hours: [['Hour (Nepal time)', 'Bills', 'Tests'], (x) => [`${pad2(x.hour)}:00–${pad2(x.hour)}:59`, x.orders, x.tests]],
    tat: [['Bill made → approved', 'Tests', 'Share %'], (x) => [x.label, x.tests, x.share]],
  };
  app.get('/api/l/analysis/summary', tools, (req, res) => {
    const r = summary(req.query);
    if (req.query.format === 'csv') {
      const tb = TABLES[req.query.table] ? req.query.table : 'tests', [head, row] = TABLES[tb];
      audit(whoOf(req.acct), 'analysis-csv', tb, `${r.from}..${r.to}`);
      return sendCsv(res, `lab-analysis-${tb}-${r.from}-${r.to}.csv`, head, (tb === 'tat' ? r.tat.buckets : r[tb]).map(row));
    }
    res.json(r);
  });

  // ---------------------------------------------------------------- abnormal results
  const FLAGS = { any: () => true, low: (f) => f === 'L' || f === 'LL', high: (f) => f === 'H' || f === 'HH', critical: (f) => core.isCritical(f), abnormal: (f) => f === 'A' };
  function abnormal(q) {
    const { from, to } = range(q), want = FLAGS[q.flag] || FLAGS.any, rows = [], by = {};
    S.orders.forEach((o) => {
      if (o.cancelled || o.date < from || o.date > to) return;
      live(o).forEach((i) => {
        if (q.test && i.testId !== q.test && i.code !== q.test) return;
        if (q.dept && i.dept !== q.dept) return;
        if (q.approved === '1' && !DONE.includes(i.status)) return;
        const t = L.testById(i.testId) || { params: [] };
        const res = i.results || {}, codes = Object.keys(res);
        if (!codes.length) return;
        const k = by[i.code] = by[i.code] || { code: i.code, name: i.name, tested: 0, abnormal: 0, low: 0, high: 0, critical: 0 };
        k.tested += 1;
        let any = false;
        codes.forEach((c) => {
          const r = res[c], f = r.flag || ''; if (!f) return;
          const p = (t.params || []).find((x) => x.code === c) || { name: c, unit: '' };
          if (FLAGS.low(f)) k.low += 1; if (FLAGS.high(f)) k.high += 1; if (FLAGS.critical(f)) k.critical += 1;
          if (!want(f)) return;
          any = true;
          rows.push({ date: o.date, labNo: o.labNo, orderId: o.id, patient: o.patient.name, hn: o.patient.hn || '', ageSex: ageSex(o.patient), ref: refOf(o), code: i.code, test: i.name, param: p.name, value: r.v, unit: p.unit || '', flag: f, range: r.range || '', status: i.status });
        });
        if (any) k.abnormal += 1;
      });
    });
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.labNo.localeCompare(b.labNo));
    return { from, to, rows, byTest: Object.values(by).filter((x) => x.low + x.high + x.critical > 0 || x.abnormal).sort((a, b) => b.abnormal - a.abnormal).map((x) => Object.assign(x, { pct: x.tested ? Math.round((x.abnormal / x.tested) * 1000) / 10 : 0 })) };
  }
  app.get('/api/l/analysis/abnormal', tools, (req, res) => {
    const r = abnormal(req.query);
    if (req.query.format === 'csv') {
      audit(whoOf(req.acct), 'abnormal-csv', req.query.flag || 'any', `${r.from}..${r.to}`);
      if (req.query.table === 'byTest') return sendCsv(res, `lab-abnormal-by-test-${r.from}-${r.to}.csv`, ['Code', 'Test', 'Tested', 'With an abnormal result', '%', 'Low values', 'High values', 'Critical values'], r.byTest.map((x) => [x.code, x.name, x.tested, x.abnormal, x.pct, x.low, x.high, x.critical]));
      return sendCsv(res, `lab-abnormal-${r.from}-${r.to}.csv`, ['Date (AD)', 'Date (BS)', 'Lab no.', 'Patient', 'NH no.', 'Age/Sex', 'Referred by', 'Test', 'Parameter', 'Result', 'Unit', 'Flag', 'Reference range', 'Status'], r.rows.map((x) => [x.date, bsDay(x.date), x.labNo, x.patient, x.hn, x.ageSex, x.ref, x.test, x.param, x.value, x.unit, x.flag, x.range, x.status]));
    }
    res.json(Object.assign(r, { rows: r.rows.slice(0, 2000), total: r.rows.length }));
  });

  // ---------------------------------------------------------------- search across results
  function search(q) {
    const { from, to } = range(q), word = String(q.q || '').trim().toLowerCase().slice(0, 80);
    const rows = [], byTest = {}, byDay = {};
    if (word.length < 2) return { from, to, q: word, rows, byTest: [], byDay: [] };
    const hit = (s) => String(s || '').toLowerCase().includes(word);
    S.orders.forEach((o) => {
      if (o.cancelled || o.date < from || o.date > to) return;
      live(o).forEach((i) => {
        if (q.test && i.testId !== q.test && i.code !== q.test) return;
        if (q.approved === '1' && !DONE.includes(i.status)) return;
        const t = L.testById(i.testId) || { params: [] }, found = [];
        Object.keys(i.results || {}).forEach((c) => {
          const r = i.results[c], p = (t.params || []).find((x) => x.code === c) || { name: c };
          if (hit(r.v)) found.push([p.name, r.v, r.flag || '']);
          if (hit(r.note)) found.push([`${p.name} (note)`, r.note, '']);
        });
        if (hit(i.remark)) found.push(['Note', i.remark, '']);
        const n = i.narrative || {};
        [['gross', 'Specimen / gross'], ['micro', 'Microscopy'], ['impression', 'Impression']].forEach(([k, l]) => { if (hit(n[k])) found.push([l, n[k], '']); });
        const c = i.culture || {};
        if (hit(c.growth)) found.push(['Culture result', c.growth, '']);
        (c.organisms || []).forEach((g) => { if (hit(g.name)) found.push(['Organism', g.name, '']); });
        if (hit(c.comment)) found.push(['Culture comment', c.comment, '']);
        if (!found.length) return;
        byTest[i.code] = byTest[i.code] || { code: i.code, name: i.name, n: 0 }; byTest[i.code].n += 1;
        byDay[o.date] = (byDay[o.date] || 0) + 1;
        found.forEach((f) => rows.push({ date: o.date, labNo: o.labNo, orderId: o.id, patient: o.patient.name, hn: o.patient.hn || '', ageSex: ageSex(o.patient), code: i.code, test: i.name, where: f[0], text: String(f[1]).slice(0, 300), flag: f[2], status: i.status }));
      });
    });
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.labNo.localeCompare(b.labNo));
    return { from, to, q: word, rows, byTest: Object.values(byTest).sort((a, b) => b.n - a.n), byDay: Object.keys(byDay).sort().map((d) => ({ date: d, n: byDay[d] })) };
  }
  app.get('/api/l/analysis/search', tools, (req, res) => {
    const r = search(req.query);
    if (req.query.format === 'csv') {
      audit(whoOf(req.acct), 'result-search-csv', r.q, `${r.from}..${r.to}`);
      return sendCsv(res, `lab-search-${r.from}-${r.to}.csv`, ['Date (AD)', 'Date (BS)', 'Lab no.', 'Patient', 'NH no.', 'Age/Sex', 'Test', 'Found in', 'Text', 'Flag', 'Status'], r.rows.map((x) => [x.date, bsDay(x.date), x.labNo, x.patient, x.hn, x.ageSex, x.test, x.where, x.text, x.flag, x.status]));
    }
    res.json(Object.assign(r, { rows: r.rows.slice(0, 2000), total: r.rows.length }));
  });

  // ================================================================ day register (labRegister)
  const SAMPLE_WORD = { ordered: 'not collected', collected: 'collected', received: 'received', rejected: 'rejected', cancelled: 'cancelled' };
  function resultSummary(o, i) {
    if (i.status === 'cancelled') return 'cancelled';
    if (!DONE.includes(i.status) && i.status !== 'resulted' && !Object.keys(i.results || {}).length && !(i.narrative && i.narrative.impression) && !(i.culture && i.culture.growth)) return 'pending';
    if (i.layout === 'culture') { const c = i.culture || {}; return c.growth === 'Growth' ? `Growth: ${(c.organisms || []).map((g) => g.name).join(', ')}` : c.growth || 'pending'; }
    if (i.layout === 'narrative') return String((i.narrative || {}).impression || 'pending').replace(/\s+/g, ' ').slice(0, 80);
    const t = L.testById(i.testId) || { params: [] }, res = i.results || {};
    const shown = (t.params || []).filter((p) => !p.hidden && res[p.code]);
    const fmt = (p) => `${shown.length === 1 ? '' : `${p.code} `}${res[p.code].v}${res[p.code].flag ? ` ${res[p.code].flag}` : ''}`;
    if (shown.length <= 4) return shown.map(fmt).join(', ');
    const ab = shown.filter((p) => res[p.code].flag);
    return ab.length ? ab.map(fmt).join(', ') : 'within range';
  }
  function register(date) {
    const list = S.orders.filter((o) => o.date === date).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return list.map((o, k) => {
      const its = o.items.filter((i) => i.status !== 'cancelled' || o.cancelled);
      return {
        sn: k + 1, orderId: o.id, labNo: o.labNo, time: clock(o.at), patient: o.patient.name, hn: o.patient.hn || '', ageSex: ageSex(o.patient), ref: refOf(o),
        tests: its.map((i) => i.short || i.code).join(', '),
        samples: o.samples.map((s) => `${String(s.id).split('-').pop()} ${SAMPLE_WORD[s.status] || s.status}`).join('; '),
        results: o.cancelled ? 'Order cancelled' : its.map((i) => `${i.short || i.code}: ${resultSummary(o, i)}${i.hold && L.heldNote && L.heldNote(i) ? ' (on hold)' : ''}`).join(' | '),
        status: L.orderStatus(o), bill: (o.money && (o.money.billNo || o.money.mode)) || '',
        abnormal: its.some((i) => i.anyFlag), critical: its.some((i) => i.anyFlag === 'C'),
      };
    });
  }
  const dayOf = (q) => (ymd(q.date) ? q.date : L.today());
  const REG_HEAD = ['S.N.', 'Lab no.', 'Time', 'Patient', 'NH no.', 'Age/Sex', 'Referred by', 'Tests', 'Samples', 'Results', 'Status'];
  app.get('/api/l/register', tools, (req, res) => { const d = dayOf(req.query); res.json({ date: d, bs: bsDay(d), rows: register(d) }); });
  app.get('/api/l/register.csv', tools, (req, res) => {
    const d = dayOf(req.query), rows = register(d);
    audit(whoOf(req.acct), 'register-csv', d, `${rows.length} orders`);
    sendCsv(res, `lab-register-${d}.csv`, REG_HEAD, rows.map((r) => [r.sn, r.labNo, r.time, r.patient, r.hn, r.ageSex, r.ref, r.tests, r.samples, r.results, r.status]));
  });
  app.get('/api/l/register.pdf', tools, (req, res) => {
    if (!labpdf.PDFDocument) return res.status(500).type('text/plain').send('PDF library is not installed on the server.');
    const d = dayOf(req.query), rows = register(d);
    audit(whoOf(req.acct), 'register-pdf', d, `${rows.length} orders`);
    labpdf.ready.then(() => {
      const doc = new labpdf.PDFDocument({ size: 'A4', layout: 'landscape', margin: 28, bufferPages: true, info: { Title: `Lab register ${bsDay(d)}`, Author: 'NIKO Hospital laboratory' } });
      res.type('application/pdf'); res.set('Cache-Control', 'private, no-store');
      res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="lab-register-${d}.pdf"`);
      doc.pipe(res);
      const W = 842, H = 595, X0 = 28, X1 = W - 28, BOTTOM = H - 36;
      // column widths (points) — they add up to the page width inside the margins
      const widths = [24, 82, 32, 108, 62, 40, 80, 92, 82, 152, 52];
      const scale = (X1 - X0) / widths.reduce((a, b) => a + b, 0);
      const cols = [X0]; widths.forEach((w) => cols.push(cols[cols.length - 1] + w * scale));
      const h = (ctx.content() || {}).hospital || {};
      let y = 0;
      function head(first) {
        y = 28;
        doc.fillColor('#1f5fae').font('Helvetica-Bold').fontSize(first ? 14 : 11);
        labpdf.text(doc, `${(h.name && h.name.en) || 'NIKO Hospital'} — Laboratory day register`, X0, y, { width: 520, bold: true });
        doc.fillColor('#333').font('Helvetica').fontSize(10);
        doc.text(`Date: ${bsDay(d)} BS (${d})   ·   Orders: ${rows.length}   ·   Tests: ${rows.reduce((s, r) => s + (r.tests ? r.tests.split(', ').length : 0), 0)}`, X0 + 430, y + 2, { width: X1 - X0 - 430, align: 'right' });
        y += first ? 22 : 18;
        doc.rect(X0, y, X1 - X0, 16).fill('#eaf1fb');
        doc.fillColor('#1f5fae').font('Helvetica-Bold').fontSize(8);
        REG_HEAD.forEach((t, k) => doc.text(t, cols[k] + 2, y + 4, { width: cols[k + 1] - cols[k] - 4, lineBreak: false }));
        y += 18;
      }
      head(true);
      if (!rows.length) { doc.fillColor('#555').font('Helvetica').fontSize(10).text('No orders on this day.', X0, y + 6); }
      rows.forEach((r, k) => {
        const cells = [r.sn, r.labNo, r.time, r.patient, r.hn, r.ageSex, r.ref, r.tests, r.samples, r.results, r.status].map(String);
        doc.fontSize(7.6);
        const hh = Math.max(...cells.map((c, j) => labpdf.heightOf(doc, c, { width: cols[j + 1] - cols[j] - 4, bold: j === 3 }))) + 5;
        if (y + hh > BOTTOM) { doc.addPage(); head(false); }
        if (k % 2) doc.rect(X0, y - 1, X1 - X0, hh).fill('#f6f8fb');
        cells.forEach((c, j) => { doc.fillColor(j === 9 && r.critical ? '#b42318' : '#111').fontSize(7.6); labpdf.text(doc, c, cols[j] + 2, y + 1, { width: cols[j + 1] - cols[j] - 4, bold: j === 3 || (j === 9 && r.abnormal) }); });
        y += hh;
        doc.moveTo(X0, y - 1).lineTo(X1, y - 1).strokeColor('#dde3ec').lineWidth(0.4).stroke();
      });
      if (y + 40 > BOTTOM) { doc.addPage(); head(false); }
      doc.fillColor('#333').font('Helvetica').fontSize(9);
      doc.text('Entered by: ______________________', X0, y + 22); doc.text('Checked by (pathologist): ______________________', X0 + 300, y + 22);
      const pr = doc.bufferedPageRange();
      for (let p = pr.start; p < pr.start + pr.count; p++) {
        doc.switchToPage(p);
        const old = doc.page.margins.bottom; doc.page.margins.bottom = 0;
        doc.fillColor('#777').font('Helvetica').fontSize(7.5).text(`Lab register ${bsDay(d)} · Page ${p - pr.start + 1} of ${pr.count}`, X0, H - 22, { width: X1 - X0, align: 'right', lineBreak: false });
        doc.page.margins.bottom = old;
      }
      doc.end();
    }).catch((e) => { console.error('register pdf', e && e.stack ? e.stack : e); if (!res.headersSent) res.status(500).json({ error: 'Could not make the PDF' }); else res.end(); });
  });
}

module.exports = { mount };
