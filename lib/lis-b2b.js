// Lab portal — business with other places: client centres / clinics / corporates (rate lists, credit, their own desk),
// sample pickups and riders, batch inward manifests, client invoices made through billing (statements, ageing,
// receipts, ledger), outsourcing to partner labs (dispatch manifests, cost and margin) and referring-doctor commission.
// Client accounts (staff type "labclient", linked to one client by the lab admin) reach only /api/l/client/* and see
// only their own patients, orders, reports and money. Riders (staff type "rider", or lab staff with the rider role)
// reach only /api/l/rider/*.
const acc = require('./accounts');

const TYPES = ['centre', 'clinic', 'corporate', 'hospital', 'outsource'];
const STAGES = ['requested', 'assigned', 'reached', 'collected', 'received', 'reported', 'cancelled'];

function mount(app, L) {
  const { ctx, S, M, save, audit, whoOf, G, guard, now, rid, clean, isObj, ymd, nepalDay, P, R, csv } = L;
  const label = (a) => acc.displayName(a);
  const day = () => L.today();
  const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
  const live = (o) => o.items.filter((i) => i.status !== 'cancelled');
  const isDone = (i) => ['verified', 'sent'].includes(i.status);
  const clientById = (id) => S.clients.find((c) => c.id === id);
  const num = (v) => { const s = String(v ?? '').trim(); return s === '' || !Number.isFinite(Number(s)) ? null : Number(s); };

  // ------------------------------------------------------------------ clients
  function readClient(b, cur) {
    const c = Object.assign({}, cur || { id: rid('CL'), createdAt: now(), accountIds: [], active: true });
    c.name = clean(b.name ?? c.name, 100); c.type = TYPES.includes(b.type ?? c.type) ? (b.type ?? c.type) : 'centre';
    c.code = clean(b.code ?? c.code, 12).toUpperCase().replace(/[^A-Z0-9-]/g, '') || c.name.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase();
    ['contact', 'phone', 'email', 'address', 'pan'].forEach((k) => { c[k] = clean(b[k] ?? c[k], k === 'address' ? 160 : 80); });
    c.ratePct = Math.min(90, Math.max(0, Number(b.ratePct ?? c.ratePct) || 0));
    c.creditLimit = Math.max(0, Number(b.creditLimit ?? c.creditLimit) || 0); c.creditDays = Math.max(0, Number(b.creditDays ?? c.creditDays) || 30);
    c.reportHeader = !!(b.reportHeader ?? c.reportHeader); c.active = (b.active ?? c.active) !== false;
    // MediMaster's agent: the commission the agent earns on its bills (% of the net) and the marketing officer
    c.commissionPct = Math.min(100, Math.max(0, Number(b.commissionPct ?? c.commissionPct) || 0));
    c.marketingOfficer = clean(b.marketingOfficer ?? c.marketingOfficer, 80);
    const prices = (x) => (isObj(x) ? Object.fromEntries(Object.entries(x).filter(([k, v]) => (L.testByCode(k) || S.panels.some((p) => p.code === k.toUpperCase())) && num(v) != null && num(v) >= 0).map(([k, v]) => [k.toUpperCase(), num(v)])) : {});
    if (b.rates !== undefined) c.rates = prices(b.rates); else c.rates = c.rates || {};
    if (b.partnerRates !== undefined) c.partnerRates = prices(b.partnerRates); else c.partnerRates = c.partnerRates || {};
    if (c.name.length < 2) return { error: 'Name the client' };
    if (S.clients.some((x) => x.code === c.code && x.id !== c.id)) return { error: `Code ${c.code} is already used` };
    return { c };
  }
  function clientView(c, full) {
    const v = { id: c.id, code: c.code, name: c.name, type: c.type, contact: c.contact, phone: c.phone, email: c.email, address: c.address, pan: c.pan, ratePct: c.ratePct, creditLimit: c.creditLimit, creditDays: c.creditDays, reportHeader: !!c.reportHeader, active: c.active !== false, commissionPct: c.commissionPct || 0, marketingOfficer: c.marketingOfficer || '' };
    if (full) Object.assign(v, { rates: c.rates || {}, partnerRates: c.partnerRates || {}, accounts: (c.accountIds || []).map((id) => { const a = acc.byId(id); return a ? { id, name: acc.displayName(a), email: a.email } : { id, name: '(removed)' }; }), due: L.clientDue(c.id), unbilled: L.clientUnbilled(c.id) });
    return v;
  }
  const clientDesk = G.any(['reception', 'lab-admin']);
  app.get('/api/l/clients', G.lab, (req, res) => res.json(S.clients.map((c) => clientView(c, true))));
  app.post('/api/l/clients', G.admin, (req, res) => { const r = readClient(req.body || {}); if (r.error) return res.status(400).json(r); S.clients.push(r.c); save('clients'); audit(whoOf(req.acct), 'client-add', r.c.code, r.c.name); res.json({ ok: true, client: clientView(r.c, true) }); });
  app.put('/api/l/clients/:id', G.admin, (req, res) => { const cur = clientById(req.params.id); if (!cur) return res.status(404).json({ error: 'Not found' }); const r = readClient(req.body || {}, cur); if (r.error) return res.status(400).json(r); Object.assign(cur, r.c, { updatedAt: now() }); save('clients'); audit(whoOf(req.acct), 'client-edit', cur.code, `${cur.ratePct}% limit ${cur.creditLimit}`); res.json({ ok: true, client: clientView(cur, true) }); });
  // Copy rates from another client (MediMaster's "copy rate"): its own rate list (optionally raised / lowered by a %,
  // rounded to the rupee), its % off and, for partner labs, its partner costs. Replace or only fill what is missing.
  app.post('/api/l/clients/:id/copy-rates', G.admin, (req, res) => {
    const c = clientById(req.params.id), b = req.body || {}, from = clientById(String(b.from || ''));
    if (!c) return res.status(404).json({ error: 'Not found' });
    if (!from || from.id === c.id) return res.status(400).json({ error: 'Choose the client to copy the rates from' });
    const adj = Number(b.adjustPct) || 0;
    if (adj < -90 || adj > 500) return res.status(400).json({ error: 'The change must be between −90% and +500%' });
    const conv = (v) => Math.max(0, Math.round(Number(v) * (1 + adj / 100)));
    const src = Object.entries(from.rates || {}), keep = b.mode === 'fill';
    const next = keep ? Object.assign({}, c.rates || {}) : {};
    let n = 0;
    src.forEach(([k, v]) => { if (keep && next[k] != null) return; next[k] = conv(v); n += 1; });
    c.rates = next;
    if (b.ratePct !== false) c.ratePct = from.ratePct || 0;
    if (b.partner && c.type === 'outsource') c.partnerRates = Object.assign(keep ? Object.assign({}, c.partnerRates || {}) : {}, Object.fromEntries(Object.entries(from.partnerRates || {}).map(([k, v]) => [k, conv(v)])));
    c.updatedAt = now(); save('clients');
    audit(whoOf(req.acct), 'client-copy-rates', c.code, `from ${from.code}: ${n} rates${adj ? ` ${adj > 0 ? '+' : ''}${adj}%` : ''}${keep ? ' (fill missing)' : ' (replace)'}; ${c.ratePct}% off`);
    res.json({ ok: true, copied: n, client: clientView(c, true) });
  });
  // Excel / CSV import of clients (MediMaster's Agent / Client master): the browser sends the file's text; first a
  // preview (new / update by code / errors), then apply. Columns by name, any order; rates are not imported here.
  const IMPORT_COLS = { code: ['code', 'client code', 'agent code'], name: ['name', 'client name', 'agent name', 'client', 'agent'], type: ['type'], contact: ['contact', 'contact person'], phone: ['phone', 'mobile', 'contact no', 'contact no.'], email: ['email', 'e-mail'], address: ['address'], pan: ['pan', 'pan no', 'pan no.', 'vat'], ratePct: ['% off', 'discount %', 'discount', 'rate %'], commissionPct: ['commission %', 'commission'], creditLimit: ['credit limit'], creditDays: ['credit days'], marketingOfficer: ['marketing officer', 'marketing', 'mo'] };
  app.get('/api/l/clients/import-template.csv', G.admin, (req, res) => res.type('text/csv').attachment('clients-template.csv').send(csv(['Code', 'Name', 'Type', 'Contact', 'Phone', 'Email', 'Address', 'PAN', '% off', 'Commission %', 'Credit limit', 'Credit days', 'Marketing officer'], S.clients.map((c) => [c.code, c.name, c.type, c.contact, c.phone, c.email, c.address, c.pan, c.ratePct, c.commissionPct || 0, c.creditLimit, c.creditDays, c.marketingOfficer || '']))));
  app.post('/api/l/clients/import', G.admin, (req, res) => {
    const b = req.body || {}, rows = require('./lis-parse').parseCsvRows(String(b.csv || '').replace(/^\ufeff/, '').slice(0, 2e6));
    if (rows.length < 2) return res.status(400).json({ error: 'The file has no rows under the header' });
    const head = rows[0].map((h) => String(h).trim().toLowerCase());
    const col = {}; Object.keys(IMPORT_COLS).forEach((k) => { const i = head.findIndex((h) => IMPORT_COLS[k].includes(h)); if (i >= 0) col[k] = i; });
    if (col.name === undefined) return res.status(400).json({ error: 'The first row must name the columns, with at least “Name” (also Code, Type, Phone, Email, Address, PAN, % off, Commission %, Credit limit, Credit days, Marketing officer)' });
    const out = [], seen = new Set(), made = [];
    rows.slice(1, 2001).forEach((r, k) => {
      const get = (f) => (col[f] === undefined ? undefined : String(r[col[f]] ?? '').trim().replace(/^'/, ''));
      if (!(get('name') || get('code'))) return;
      const x = {}; Object.keys(col).forEach((f) => { const v = get(f); if (v !== undefined && v !== '') x[f] = v; });
      if (x.type) { const t = x.type.toLowerCase(); x.type = TYPES.find((y) => t.startsWith(y.slice(0, 4))) || (/agent|collection/.test(t) ? 'centre' : /partner|out/.test(t) ? 'outsource' : 'centre'); }
      const code = String(x.code || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
      const cur = (code && S.clients.find((c) => c.code === code)) || (!code && x.name && S.clients.find((c) => c.name.toLowerCase() === x.name.toLowerCase())) || null;
      const r2 = readClient(Object.assign({}, x, { code: code || (cur ? cur.code : undefined) }), cur || undefined);
      const line = k + 2;
      if (r2.error && !(cur && /already used/.test(r2.error))) { out.push({ line, name: x.name || code, action: 'error', error: r2.error }); return; }
      const key = r2.c.code;
      if (seen.has(key)) { out.push({ line, name: r2.c.name, code: key, action: 'error', error: `Code ${key} is twice in the file` }); return; }
      if (!cur && S.clients.some((c) => c.code === key)) { out.push({ line, name: r2.c.name, code: key, action: 'error', error: `Code ${key} is already used by another client` }); return; }
      seen.add(key);
      out.push({ line, name: r2.c.name, code: key, type: r2.c.type, phone: r2.c.phone, ratePct: r2.c.ratePct, commissionPct: r2.c.commissionPct, marketingOfficer: r2.c.marketingOfficer, action: cur ? 'update' : 'new' });
      made.push({ cur, c: r2.c });
    });
    const sum = { added: out.filter((x) => x.action === 'new').length, updated: out.filter((x) => x.action === 'update').length, errors: out.filter((x) => x.action === 'error').length };
    if (!b.apply) return res.json(Object.assign({ preview: true, rows: out.slice(0, 500), columns: Object.keys(col) }, sum));
    made.forEach(({ cur, c }) => { if (cur) Object.assign(cur, c, { id: cur.id, rates: cur.rates, partnerRates: cur.partnerRates, accountIds: cur.accountIds, updatedAt: now() }); else S.clients.push(c); });
    save('clients');
    audit(whoOf(req.acct), 'clients-import', '', `+${sum.added} ~${sum.updated} !${sum.errors}`);
    res.json(Object.assign({ ok: true }, sum));
  });
  // Accounts that may be linked: active "labclient" staff accounts. One account belongs to one client.
  app.get('/api/l/client-accounts', G.admin, (req, res) => res.json(acc.all().filter((a) => a.type === 'staff' && a.staffRole === 'labclient').map((a) => ({ id: a.id, name: acc.displayName(a), email: a.email, status: a.status, client: (S.clients.find((c) => (c.accountIds || []).includes(a.id)) || {}).name || '' }))));
  app.post('/api/l/clients/:id/accounts', G.admin, (req, res) => {
    const c = clientById(req.params.id); if (!c) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {}, a = acc.byId(String(b.accountId || ''));
    if (!a || a.type !== 'staff' || a.staffRole !== 'labclient') return res.status(400).json({ error: 'Choose a “Lab client / collection centre” account (the person signs up on the website and the Director approves it)' });
    S.clients.forEach((x) => { x.accountIds = (x.accountIds || []).filter((id) => id !== a.id); });
    if (b.link !== false) c.accountIds.push(a.id);
    save('clients'); audit(whoOf(req.acct), b.link === false ? 'client-unlink' : 'client-link', c.code, a.email);
    res.json({ ok: true, client: clientView(c, true) });
  });
  L.clientNotify = (c, title, body, link) => { if (ctx.notify && (c.accountIds || []).length) ctx.notify({ users: c.accountIds }, { title, body, link: link || '/lab.html#cdesk', email: true, cat: 'lab' }); };

  // ------------------------------------------------------------------ pickups
  const pickupById = (id) => S.pickups.find((p) => p.id === id);
  function pickupStatus(p) {
    if (p.status === 'cancelled') return 'cancelled';
    const o = p.orderId && L.orderById(p.orderId);
    if (o && live(o).length && live(o).every(isDone)) return 'reported';
    return p.status;
  }
  function stage(p, st, a, note) {
    p.status = st; p.history = p.history || [];
    p.history.push({ at: now(), by: a ? label(a) : 'system', stage: st, note: clean(note, 200) });
    if (st === 'collected' || st === 'cancelled' || st === 'received') p.share = false;
    const c = p.clientId && clientById(p.clientId);
    if (c && ['assigned', 'collected', 'received', 'cancelled'].includes(st)) L.clientNotify(c, `Pickup ${p.code}: ${st}`, `${p.patient.name}${note ? ` — ${note}` : ''}`, '/lab.html#cdesk');
  }
  L.pickupStage = (p, st, a, note) => { stage(p, st, a, note); save('pickups'); };
  function readPatient(b) {
    const p = isObj(b) ? b : {};
    return { name: clean(p.name, 80), age: clean(p.age, 6), ageUnit: ['Y', 'M', 'D'].includes(p.ageUnit) ? p.ageUnit : 'Y', sex: ['Male', 'Female', 'Other'].includes(p.sex) ? p.sex : '', phone: clean(p.phone, 20), address: clean(p.address, 160) };
  }
  function newPickup(b, a, clientId) {
    const pt = readPatient(b.patient);
    if (pt.name.length < 2) return { status: 400, error: 'Give the patient’s name' };
    const tests = (Array.isArray(b.tests) ? b.tests : String(b.tests || '').split(',')).map((x) => clean(x, 80)).filter(Boolean).slice(0, 40);
    if (!tests.length) return { status: 400, error: 'Write the tests' };
    const n = (S.seq.pickup = (S.seq.pickup || 0) + 1); save('seq');
    const p = { id: rid('PK'), code: `PK-${String(n).padStart(5, '0')}`, clientId: clientId || '', patient: pt, tests, refDoctor: clean(b.refDoctor, 80), address: clean(b.address, 200) || pt.address, mapsUrl: /^https:\/\/(maps\.app\.goo\.gl|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)\//.test(String(b.mapsUrl || '')) ? clean(b.mapsUrl, 300) : '',
      when: clean(b.when, 40), note: clean(b.note, 400), priority: b.priority === 'urgent' ? 'urgent' : 'routine', at: now(), date: day(), by: label(a), status: 'requested', history: [] };
    stage(p, 'requested', a, clientId ? 'by the client' : '');
    S.pickups.push(p); save('pickups');
    audit(whoOf(a), 'pickup', p.code, `${clientId || 'lab'} ${pt.name} ${tests.join(',')}`);
    if (ctx.notify) ctx.notify({ staff: ['lab'] }, { title: `Pickup requested: ${p.code}${clientId ? ` (${(clientById(clientId) || {}).name})` : ''}`, body: `${pt.name} — ${tests.join(', ')}`, link: '/lab.html#pickups', email: false });
    return { pickup: p };
  }
  function pickupView(p, forClient) {
    const o = p.orderId && L.orderById(p.orderId);
    const v = { id: p.id, code: p.code, clientId: p.clientId, client: p.clientId ? (clientById(p.clientId) || {}).name || '' : '', patient: p.patient, tests: p.tests, refDoctor: p.refDoctor, address: p.address, mapsUrl: p.mapsUrl, when: p.when, note: p.note, priority: p.priority, at: p.at, status: pickupStatus(p), riderName: p.riderName || '', riderPhone: p.riderPhone || '',
      collectedAt: p.collectedAt || '', tubes: p.tubes || '', labNo: p.labNo || '', orderId: forClient ? undefined : p.orderId || '', history: p.history, cancel: p.cancel || null, loc: p.share && p.loc ? p.loc : null };
    if (!forClient) Object.assign(v, { riderId: p.riderId || '', payment: p.payment || null });
    if (o) v.reportReady = live(o).some(isDone);
    return v;
  }
  function riders() { return acc.all().filter((a) => a.status === 'active' && a.type === 'staff' && (a.staffRole === 'rider' || (a.staffRole === 'lab' && (a.labRoles || []).includes('rider')))).map((a) => ({ id: a.id, name: acc.displayName(a), phone: (a.profile && a.profile.phone) || '' })); }
  app.get('/api/l/pickups', G.lab, (req, res) => {
    const all = !!req.query.all;
    const list = S.pickups.filter((p) => all || !['cancelled'].includes(p.status) && (p.date >= L.addDays(day(), -2) || !['received'].includes(p.status))).slice(-500).reverse().map((p) => pickupView(p));
    const by = (st) => list.filter((p) => p.status === st).length;
    // the pickup dashboard: today's pickups by status, still open from earlier days, and per rider
    const t = day(), todays = S.pickups.filter((p) => p.date === t);
    const tb = (st) => todays.filter((p) => pickupStatus(p) === st).length;
    const open = S.pickups.filter((p) => ['requested', 'assigned', 'reached', 'collected'].includes(pickupStatus(p)));
    const perRider = {}; S.pickups.filter((p) => p.riderId && (p.date === t || ['assigned', 'reached', 'collected'].includes(pickupStatus(p)))).forEach((p) => { const r = perRider[p.riderId] = perRider[p.riderId] || { name: p.riderName || '', open: 0, done: 0 }; if (['assigned', 'reached', 'collected'].includes(pickupStatus(p))) r.open += 1; else if (p.date === t && ['received', 'reported'].includes(pickupStatus(p))) r.done += 1; });
    res.json({ pickups: list, riders: riders(), at: now(), stats: { requested: by('requested'), assigned: by('assigned'), reached: by('reached'), collected: by('collected'), received: by('received'), reported: by('reported') },
      today: { date: t, total: todays.length, requested: tb('requested'), assigned: tb('assigned'), reached: tb('reached'), collected: tb('collected'), received: tb('received'), reported: tb('reported'), cancelled: tb('cancelled'), urgent: todays.filter((p) => p.priority === 'urgent' && !['received', 'reported', 'cancelled'].includes(pickupStatus(p))).length, olderOpen: open.filter((p) => p.date < t).length, unassigned: open.filter((p) => !p.riderId).length },
      riderLoad: Object.values(perRider).sort((a, b) => b.open - a.open) });
  });
  app.post('/api/l/pickups', clientDesk, (req, res) => {
    const b = req.body || {};
    if (b.clientId && !clientById(b.clientId)) return res.status(400).json({ error: 'Unknown client' });
    const r = newPickup(b, req.acct, b.clientId || ''); if (r.error) return res.status(r.status).json(r);
    res.json({ ok: true, pickup: pickupView(r.pickup) });
  });
  app.post('/api/l/pickups/:id/assign', clientDesk, (req, res) => {
    const p = pickupById(req.params.id); if (!p) return res.status(404).json({ error: 'Not found' });
    if (!['requested', 'assigned'].includes(p.status)) return res.status(409).json({ error: `The pickup is ${p.status}` });
    const r = riders().find((x) => x.id === (req.body || {}).riderId); if (!r) return res.status(400).json({ error: 'Choose the rider' });
    p.riderId = r.id; p.riderName = r.name; p.riderPhone = r.phone;
    stage(p, 'assigned', req.acct, r.name); save('pickups');
    if (ctx.notify) ctx.notify({ users: [r.id] }, { title: `New pickup ${p.code}`, body: `${p.patient.name} — ${p.address || ''}`, link: '/lab.html#rider', email: false });
    audit(whoOf(req.acct), 'pickup-assign', p.code, r.name);
    res.json({ ok: true, pickup: pickupView(p) });
  });
  app.post('/api/l/pickups/:id/cancel', clientDesk, (req, res) => cancelPickup(pickupById(req.params.id), req, res));
  function cancelPickup(p, req, res) {
    if (!p) return res.status(404).json({ error: 'Not found' });
    if (!['requested', 'assigned', 'reached'].includes(p.status)) return res.status(409).json({ error: 'The sample is already collected; ask the lab to cancel the tests instead' });
    const reason = clean((req.body || {}).reason, 200); if (reason.length < 3) return res.status(400).json({ error: 'Give the reason' });
    p.cancel = { at: now(), by: label(req.acct), reason }; stage(p, 'cancelled', req.acct, reason); save('pickups');
    audit(whoOf(req.acct), 'pickup-cancel', p.code, reason);
    res.json({ ok: true, pickup: pickupView(p, !!L.clientOf(req.acct)) });
  }

  // ------------------------------------------------------------------- riders
  const isRider = (a) => L.labRoles(a).includes('rider');
  const G_rider = guard(isRider, 'This is the riders’ desk.');
  const myJob = (req, res) => { const p = pickupById(req.params.id); if (!p || p.riderId !== req.acct.id) { res.status(404).json({ error: 'Not your pickup' }); return null; } return p; };
  app.get('/api/l/rider/jobs', G_rider, (req, res) => res.json({ jobs: S.pickups.filter((p) => p.riderId === req.acct.id && (['assigned', 'reached', 'collected'].includes(p.status) || (p.collectedAt && nepalDay(p.collectedAt) === day()))).map((p) => Object.assign(pickupView(p), { share: !!p.share })), today: day() }));
  app.post('/api/l/rider/jobs/:id/reached', G_rider, (req, res) => { const p = myJob(req, res); if (!p) return; if (p.status !== 'assigned') return res.status(409).json({ error: `The pickup is ${p.status}` }); stage(p, 'reached', req.acct); save('pickups'); res.json({ ok: true, pickup: pickupView(p) }); });
  app.post('/api/l/rider/jobs/:id/collected', G_rider, (req, res) => {
    const p = myJob(req, res); if (!p) return;
    if (!['assigned', 'reached'].includes(p.status)) return res.status(409).json({ error: `The pickup is ${p.status}` });
    const b = req.body || {}, tubes = Math.round(Number(b.tubes));
    if (!(tubes > 0 && tubes < 50)) return res.status(400).json({ error: 'How many tubes / containers?' });
    p.tubes = tubes; p.collectedAt = now(); p.riderNote = clean(b.note, 200);
    const amt = Number(b.amount); if (amt > 0) p.payment = { amount: R(P(amt)), mode: ['cash', 'fonepay', 'esewa'].includes(b.mode) ? b.mode : 'cash', at: now() };
    stage(p, 'collected', req.acct, `${tubes} tube(s)${p.payment ? `, Rs ${p.payment.amount} ${p.payment.mode}` : ''}`); save('pickups');
    audit(whoOf(req.acct), 'pickup-collected', p.code, `${tubes} tubes ${p.payment ? p.payment.amount : 0}`);
    res.json({ ok: true, pickup: pickupView(p) });
  });
  // Location only while the rider has switched sharing on for this pickup; it stops at collection.
  app.post('/api/l/rider/jobs/:id/location', G_rider, (req, res) => {
    const p = myJob(req, res); if (!p) return;
    const b = req.body || {};
    if (b.share === false) { p.share = false; p.loc = null; save('pickups'); return res.json({ ok: true, share: false }); }
    const lat = Number(b.lat), lng = Number(b.lng);
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return res.status(400).json({ error: 'Bad location' });
    if (!['assigned', 'reached'].includes(p.status)) return res.status(409).json({ error: 'Sharing ends once the sample is collected' });
    p.share = true; p.loc = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, at: now() }; save('pickups');
    res.json({ ok: true, share: true });
  });

  // -------------------------------------------------------------- batch inward
  app.get('/api/l/batches', G.lab, (req, res) => res.json(S.batches.filter((b) => !req.query.kind || b.kind === req.query.kind).slice(-300).reverse()));
  app.post('/api/l/batches', clientDesk, (req, res) => {
    const b = req.body || {}, c = b.clientId ? clientById(b.clientId) : null;
    const count = Math.round(Number(b.count));
    if (!(count > 0)) return res.status(400).json({ error: 'How many samples came?' });
    const x = { id: rid('BT'), kind: 'inward', at: now(), date: day(), clientId: c ? c.id : '', client: c ? c.name : clean(b.from, 80), count, temperature: num(b.temperature), coldChain: !!b.coldChain, courier: clean(b.courier, 80), condition: ['Good', 'Leaked', 'Broken', 'Unlabelled', 'Warm'].includes(b.condition) ? b.condition : 'Good', note: clean(b.note, 300), pickupIds: (Array.isArray(b.pickupIds) ? b.pickupIds : []).filter((id) => pickupById(id)), by: label(req.acct) };
    x.problem = x.condition !== 'Good' || (x.coldChain && x.temperature != null && (x.temperature < 2 || x.temperature > 8));
    S.batches.push(x); save('batches');
    x.pickupIds.forEach((id) => { const p = pickupById(id); if (p && p.status === 'collected') stage(p, 'collected', req.acct, `in batch ${x.id}`); });
    audit(whoOf(req.acct), 'batch-inward', x.client, `${count} ${x.condition} ${x.temperature ?? ''}`);
    if (x.problem && ctx.notify) ctx.notify({ staff: ['lab'] }, { title: `Batch problem: ${x.client} (${x.condition}${x.temperature != null ? `, ${x.temperature} °C` : ''})`, body: x.note || 'Check the samples and log it in the NC log.', link: '/lab.html#pickups', email: false });
    res.json({ ok: true, batch: x });
  });

  // -------------------------------------------------------- client money
  // A client invoice = one billing bill (kind "client") with a line per credit order in the period.
  function statement(c, from, to) {
    const t = day(), invs = S.invoices.filter((x) => x.clientId === c.id && x.status !== 'cancelled');
    const rows = invs.map((x) => { const b = ctx.billing.byId(x.billId) || {}; return { id: x.id, no: x.no, billId: x.billId, date: x.date, from: x.from, to: x.to, orders: x.orderIds.length, total: b.total ?? x.total, paid: b.paid ?? 0, due: b.due ?? x.total, payments: (b.payments || []).map((p) => ({ at: p.at, amount: p.amount, mode: p.mode, ref: p.ref })) }; });
    const aging = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    rows.forEach((r) => { if (!(r.due > 0)) return; const d = Math.floor((Date.parse(t) - Date.parse(r.date)) / 864e5); const k = d <= 30 ? '0-30' : d <= 60 ? '31-60' : d <= 90 ? '61-90' : '90+'; aging[k] = R(P(aging[k]) + P(r.due)); });
    const unbilled = S.orders.filter((o) => !o.cancelled && o.money && o.money.mode === 'credit' && o.money.creditClientId === c.id && !o.money.invoiceId).map((o) => ({ id: o.id, labNo: o.labNo, date: o.date, patient: o.patient.name, tests: live(o).map((i) => i.code).join(' '), amount: o.money.net }));
    const ledger = []; let bal = 0;
    rows.forEach((r) => { ledger.push({ date: r.date, at: `${r.date}T00`, text: `Invoice ${r.no} (${r.orders} orders)`, debit: r.total, credit: 0 }); r.payments.forEach((p) => ledger.push({ date: nepalDay(p.at), at: p.at, text: `Payment ${p.mode}${p.ref ? ` ${p.ref}` : ''} — ${r.no}`, debit: 0, credit: p.amount })); });
    ledger.sort((a, b) => String(a.at).localeCompare(String(b.at))).forEach((l) => { bal = R(P(bal) + P(l.debit) - P(l.credit)); l.balance = bal; });
    const inPeriod = (d) => inRange(d, from, to);
    // the agent's commission on its bills in the period (or the last 30 days): commissionPct of each bill's net
    const cf = from || L.addDays(t, -30), ct = to || t, cOrders = S.orders.filter((o) => !o.cancelled && o.clientId === c.id && o.money && o.money.mode !== 'later' && inRange(o.date, cf, ct));
    const cBilled = cOrders.reduce((s, o) => s + P(o.money.net || 0), 0);
    const commission = { pct: c.commissionPct || 0, from: cf, to: ct, orders: cOrders.length, billed: R(cBilled), amount: R(Math.round(cBilled * (c.commissionPct || 0) / 100)) };
    return { client: clientView(c), commission, from, to, invoices: rows.filter((r) => !from || inPeriod(r.date) || r.due > 0), unbilled, unbilledTotal: R(unbilled.reduce((s, x) => s + P(x.amount), 0)), aging, due: R(rows.reduce((s, r) => s + P(r.due), 0)), ledger: ledger.filter((l) => !from || inPeriod(l.date)), balance: bal, creditLimit: c.creditLimit, overLimit: c.creditLimit > 0 && L.clientDue(c.id) > c.creditLimit };
  }
  L.statement = statement;
  app.get('/api/l/clients/:id/statement', clientDesk, (req, res) => {
    const c = clientById(req.params.id); if (!c) return res.status(404).json({ error: 'Not found' });
    const s = statement(c, ymd(req.query.from) ? req.query.from : '', ymd(req.query.to) ? req.query.to : '');
    if (req.query.format === 'pdf') return L.statementPdf(res, s, `statement-${c.code}.pdf`);
    res.json(s);
  });
  app.post('/api/l/clients/:id/invoice', G.admin, (req, res) => {
    const c = clientById(req.params.id); if (!c) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {}, to = ymd(b.to) ? b.to : day(), from = ymd(b.from) ? b.from : '0000-00-00';
    const orders = S.orders.filter((o) => !o.cancelled && o.money && o.money.mode === 'credit' && o.money.creditClientId === c.id && !o.money.invoiceId && o.date >= from && o.date <= to);
    if (!orders.length) return res.status(400).json({ error: 'No unbilled credit orders in this period' });
    const items = orders.map((o) => ({ name: `${o.labNo} ${o.patient.name} — ${live(o).map((i) => i.code).join(', ')}`.slice(0, 160), category: 'Lab', qty: 1, rate: o.money.net }));
    const chunks = []; for (let i = 0; i < items.length; i += 100) chunks.push([items.slice(i, i + 100), orders.slice(i, i + 100)]);
    const made = [];
    for (const [its, os] of chunks) {
      const r = ctx.billing.createBill({ items: its, note: `Lab invoice ${c.name} ${from === '0000-00-00' ? '' : from} to ${to}` }, req.acct, { kind: 'client', client: { id: c.id, name: c.name, phone: c.phone }, labDesk: true, trustedRate: true, lisRef: `client:${c.code}` });
      if (r.error) return res.status(r.status || 400).json(r);
      const inv = { id: rid('IN'), no: r.bill.no, billId: r.bill.id, clientId: c.id, date: day(), from: from === '0000-00-00' ? os[0].date : from, to, orderIds: os.map((o) => o.id), total: r.bill.total, at: now(), by: label(req.acct), status: 'open' };
      os.forEach((o) => { o.money.invoiceId = inv.id; o.money.invoiceNo = inv.no; });
      S.invoices.push(inv); made.push(inv);
    }
    save('invoices'); save('orders');
    audit(whoOf(req.acct), 'client-invoice', c.code, made.map((x) => `${x.no} ${x.total}`).join(' '));
    L.clientNotify(c, `New lab invoice ${made.map((x) => x.no).join(', ')}`, `Rs ${made.reduce((s, x) => s + x.total, 0)} for ${orders.length} orders. See your statement in the lab desk.`, '/lab.html#cdesk/statement');
    res.json({ ok: true, invoices: made });
  });
  // A payment from the client: to the given invoice, or to the oldest dues first.
  app.post('/api/l/clients/:id/receipt', G.admin, (req, res) => {
    const c = clientById(req.params.id); if (!c) return res.status(404).json({ error: 'Not found' });
    const b = req.body || {}; let left = P(b.amount);
    if (!(left > 0)) return res.status(400).json({ error: 'Give the amount' });
    const mode = ['cash', 'fonepay', 'esewa', 'card', 'bank'].includes(b.mode) ? b.mode : 'cash';
    const invs = S.invoices.filter((x) => x.clientId === c.id && x.status !== 'cancelled' && (!b.invoiceId || x.id === b.invoiceId)).map((x) => ({ x, bill: ctx.billing.byId(x.billId) })).filter((y) => y.bill && y.bill.due > 0).sort((a, z) => a.x.date.localeCompare(z.x.date));
    const totalDue = invs.reduce((s, y) => s + P(y.bill.due), 0);
    if (left > totalDue) return res.status(400).json({ error: `Only Rs ${R(totalDue)} is due` });
    const done = [];
    for (const y of invs) { if (left <= 0) break; const amt = Math.min(left, P(y.bill.due)); const r = ctx.billing.pay(y.bill, [{ mode, amount: R(amt), ref: clean(b.ref, 60) }], req.acct); if (r.error) return res.status(r.status || 400).json(r); left -= amt; done.push({ no: y.x.no, amount: R(amt) }); }
    audit(whoOf(req.acct), 'client-receipt', c.code, done.map((d) => `${d.no} ${d.amount}`).join(' '));
    res.json({ ok: true, applied: done, statement: statement(c, '', '') });
  });

  // ------------------------------------------------------------- client desk
  function G_client(req, res, next) {
    res.set('Cache-Control', 'private, no-store');
    acc.need(req, res, () => { const c = L.clientOf(req.acct); if (!c) return res.status(403).json({ error: 'This is the client centres’ desk.' }); req.client = c; next(); });
  }
  const own = (req) => S.orders.filter((o) => o.clientId === req.client.id);
  app.get('/api/l/client/me', G_client, (req, res) => {
    const c = req.client;
    res.json({ client: clientView(c), due: L.clientDue(c.id), unbilled: L.clientUnbilled(c.id), creditLimit: c.creditLimit, open: S.pickups.filter((p) => p.clientId === c.id && !['received', 'cancelled'].includes(p.status)).length, today: day(), hospital: L.hospitalInfo() });
  });
  app.get('/api/l/client/tests', G_client, (req, res) => {
    const c = req.client, rate = (code, base) => (c.rates && c.rates[code] != null ? c.rates[code] : base != null && c.ratePct ? R(Math.round(P(base) * (100 - c.ratePct) / 100)) : base);
    res.json(S.panels.filter((p) => p.active !== false).map((p) => ({ code: p.code, name: p.name, price: rate(p.code, L.priceOf(p)) })).concat(S.tests.filter((t) => t.active !== false).map((t) => ({ code: t.code, name: t.name, specimen: t.specimen, container: t.container, price: rate(t.code, L.priceOf(t)) }))));
  });
  app.get('/api/l/client/pickups', G_client, (req, res) => res.json(S.pickups.filter((p) => p.clientId === req.client.id).slice(-300).reverse().map((p) => pickupView(p, true))));
  app.post('/api/l/client/pickups', G_client, (req, res) => { const r = newPickup(req.body || {}, req.acct, req.client.id); if (r.error) return res.status(r.status).json(r); res.json({ ok: true, pickup: pickupView(r.pickup, true) }); });
  app.post('/api/l/client/pickups/:id/cancel', G_client, (req, res) => { const p = pickupById(req.params.id); cancelPickup(p && p.clientId === req.client.id ? p : null, req, res); });
  app.get('/api/l/client/orders', G_client, (req, res) => {
    const q = String(req.query.q || '').toLowerCase();
    res.json(own(req).filter((o) => !q || `${o.labNo} ${o.patient.name}`.toLowerCase().includes(q)).slice(-300).reverse().map((o) => ({ id: o.id, labNo: o.labNo, date: o.date, patient: { name: o.patient.name, age: o.patient.age, ageUnit: o.patient.ageUnit, sex: o.patient.sex }, status: L.orderStatus(o), tests: live(o).map((i) => ({ code: i.code, status: i.status })), report: live(o).some(isDone), amount: o.money ? o.money.net : null })));
  });
  app.get('/api/l/client/orders/:id/pdf', G_client, (req, res) => {
    const o = L.orderById(req.params.id);
    if (!o || o.clientId !== req.client.id || !live(o).some(isDone)) return res.status(404).json({ error: 'Not found' });
    o.report.downloads = o.report.downloads || []; o.report.downloads.push({ at: now(), via: 'client', who: whoOf(req.acct) }); save('orders');
    audit(whoOf(req.acct), 'client-report', o.labNo, req.client.code);
    L.sendReports(res, [o], Object.assign(L.reportOpts(req, 'view'), { patientCopy: true, clientHeader: req.query.header !== '0', download: !!req.query.download }), `${o.labNo}.pdf`);
  });
  app.get('/api/l/client/statement', G_client, (req, res) => {
    const s = statement(req.client, ymd(req.query.from) ? req.query.from : '', ymd(req.query.to) ? req.query.to : '');
    if (req.query.format === 'pdf') return L.statementPdf(res, s, `statement-${req.client.code}.pdf`);
    if (req.query.format === 'csv') return res.type('text/csv').attachment(`statement-${req.client.code}.csv`).send(csv(['Date', 'Entry', 'Debit (Rs)', 'Credit (Rs)', 'Balance (Rs)'], s.ledger.map((l) => [l.date, l.text, l.debit || '', l.credit || '', l.balance])));
    res.json(s);
  });

  // ---------------------------------------------------------------- outsourcing
  const partners = () => S.clients.filter((c) => c.type === 'outsource' && c.active !== false);
  app.post('/api/l/orders/:id/items/:itemId/outsource', G.any(['technician', 'verifier', 'lab-admin']), (req, res) => {
    const o = L.orderById(req.params.id), i = o && o.items.find((x) => x.id === req.params.itemId);
    if (!i) return res.status(404).json({ error: 'Not found' });
    if (['resulted', 'verified', 'sent', 'cancelled'].includes(i.status)) return res.status(409).json({ error: `The test is ${i.status}` });
    const pid = String((req.body || {}).partnerId || '');
    if (!pid) { delete i.outsource; if (i.status === 'outsourced') i.status = 'received'; }
    else {
      const pt = partners().find((c) => c.id === pid); if (!pt) return res.status(400).json({ error: 'Choose the partner lab' });
      i.outsource = { partnerId: pt.id, partnerName: pt.name, status: 'to-send', cost: (pt.partnerRates || {})[i.code] ?? null };
      if (['received', 'running'].includes(i.status)) i.status = 'outsourced';
    }
    L.history(o, req.acct, pid ? `${i.code} to be sent to ${i.outsource.partnerName}` : `${i.code} to be done here`); save('orders');
    audit(whoOf(req.acct), 'outsource-set', `${o.labNo} ${i.code}`, pid || 'here');
    res.json({ ok: true });
  });
  app.get('/api/l/outsource', G.lab, (req, res) => {
    const rows = [];
    S.orders.forEach((o) => { if (o.cancelled) return; o.items.forEach((i) => { if (!i.outsource || i.status === 'cancelled' || (i.outsource.status === 'received' && !req.query.all)) return; const s = o.samples.find((x) => x.id === i.sampleId) || {}; rows.push({ orderId: o.id, itemId: i.id, labNo: o.labNo, sampleId: i.sampleId, sampleStatus: s.status, patient: o.patient.name, age: o.patient.age, sex: o.patient.sex, code: i.code, name: i.name, partnerId: i.outsource.partnerId, partner: i.outsource.partnerName, status: i.outsource.status, sentAt: i.outsource.sentAt || '', manifest: i.outsource.manifest || '', price: i.price || 0, cost: i.outsource.cost, courier: i.outsource.courier || '', trackingNo: i.outsource.trackingNo || '', expected: i.outsource.expected || '', overdue: i.outsource.status === 'sent' && !!i.outsource.expected && i.outsource.expected < day() }); }); });
    res.json({ items: rows, overdue: rows.filter((x) => x.overdue).length, today: day(), partners: partners().map((c) => clientView(c, true)), manifests: S.batches.filter((b) => b.kind === 'outsource').slice(-100).reverse().map((m) => Object.assign({}, m, { open: m.items.filter((x) => { const o = L.orderById(x.orderId), i = o && o.items.find((y) => y.id === x.itemId); return i && i.outsource && i.outsource.status === 'sent'; }).length, overdue: !!m.expected && m.expected < day() && m.items.some((x) => { const o = L.orderById(x.orderId), i = o && o.items.find((y) => y.id === x.itemId); return i && i.outsource && i.outsource.status === 'sent'; }) })) });
  });
  app.post('/api/l/outsource/dispatch', G.any(['technician', 'reception', 'lab-admin']), (req, res) => {
    const b = req.body || {}, pt = partners().find((c) => c.id === b.partnerId);
    if (!pt) return res.status(400).json({ error: 'Choose the partner lab' });
    const picked = (Array.isArray(b.items) ? b.items : []).map((x) => { const o = L.orderById(x.orderId), i = o && o.items.find((y) => y.id === x.itemId); return i && i.outsource && i.outsource.partnerId === pt.id && i.outsource.status === 'to-send' ? { o, i } : null; }).filter(Boolean);
    if (!picked.length) return res.status(400).json({ error: 'Choose the tests to send' });
    // courier, its tracking / docket no. and the date the partner's report is expected (overdue after that day)
    if (b.expected && !(ymd(b.expected) && b.expected >= day())) return res.status(400).json({ error: 'The expected date must be today or later' });
    const track = { courier: clean(b.courier, 80), trackingNo: clean(b.trackingNo, 60), expected: ymd(b.expected) ? b.expected : '' };
    const m = { id: rid('MF'), kind: 'outsource', no: `OUT-${String((S.seq.manifest = (S.seq.manifest || 0) + 1)).padStart(4, '0')}`, partnerId: pt.id, partner: pt.name, at: now(), date: day(), courier: track.courier, trackingNo: track.trackingNo, expected: track.expected, note: clean(b.note, 300), by: label(req.acct), items: picked.map(({ o, i }) => ({ labNo: o.labNo, sampleId: i.sampleId, patient: o.patient.name, age: o.patient.age, sex: o.patient.sex, code: i.code, name: i.name, orderId: o.id, itemId: i.id })) };
    picked.forEach(({ o, i }) => { Object.assign(i.outsource, { status: 'sent', sentAt: now(), manifest: m.no }, track); L.history(o, req.acct, `${i.code} sent to ${pt.name} (${m.no})`); });
    S.batches.push(m); save('batches'); save('orders'); save('seq');
    audit(whoOf(req.acct), 'outsource-dispatch', m.no, `${pt.name} ${picked.length}${track.courier ? ` via ${track.courier}` : ''}${track.trackingNo ? ` #${track.trackingNo}` : ''}${track.expected ? ` expected ${track.expected}` : ''}`);
    res.json({ ok: true, manifest: m });
  });
  app.post('/api/l/outsource/receive', G.any(['technician', 'verifier', 'lab-admin']), (req, res) => {
    const b = req.body || {}, o = L.orderById(b.orderId), i = o && o.items.find((y) => y.id === b.itemId);
    if (!i || !i.outsource) return res.status(404).json({ error: 'Not found' });
    if (i.outsource.status !== 'sent') return res.status(409).json({ error: 'Not sent yet' });
    i.outsource.status = 'received'; i.outsource.receivedAt = now();
    if (num(b.cost) != null) i.outsource.cost = num(b.cost);
    if (i.status === 'outsourced') i.status = 'received';
    L.history(o, req.acct, `${i.code}: report received from ${i.outsource.partnerName} — enter / attach the result`); save('orders');
    audit(whoOf(req.acct), 'outsource-receive', `${o.labNo} ${i.code}`, i.outsource.cost ?? '');
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------- commission
  function doctorKey(o) { const d = o.refDoctor || {}; return d.kind === 'inhouse' || d.kind === 'outside' ? `${d.kind}:${d.id}` : ''; }
  L.commissionOf = (o) => {
    if (o.cancelled || !o.money || o.money.mode === 'later') return 0;
    const d = o.refDoctor || {};
    let pct = 0, over = {};
    if (d.kind === 'outside') { const od = M.outsideDoctors.find((x) => x.id === d.id); if (!od) return 0; pct = Number(od.commissionPct) || 0; over = od.overrides || {}; }
    else if (d.kind === 'inhouse') pct = Number((M.inhouseCommission || {})[d.id]) || 0;
    else return 0;
    return R(live(o).reduce((s, i) => s + Math.round(P(i.price || 0) * (over[i.testId] != null ? over[i.testId] : pct) / 100), 0));
  };
  app.get('/api/l/commission', G.admin, (req, res) => {
    const from = ymd(req.query.from) ? req.query.from : L.addDays(day(), -30), to = ymd(req.query.to) ? req.query.to : day();
    const by = {};
    S.orders.forEach((o) => { const k = doctorKey(o); if (!k || o.cancelled || !inRange(o.date, from, to)) return; const c = L.commissionOf(o); by[k] = by[k] || { key: k, name: o.refDoctor.name, kind: o.refDoctor.kind, orders: 0, billed: 0, commission: 0, lines: [] }; by[k].orders += 1; by[k].billed += P(o.money ? o.money.net : 0); by[k].commission += P(c); by[k].lines.push({ date: o.date, labNo: o.labNo, patient: o.patient.name, tests: live(o).map((i) => i.code).join(' '), billed: o.money ? o.money.net : 0, commission: c }); });
    const pays = S.logs.payouts.filter((p) => p.from === from && p.to === to);
    const rows = Object.values(by).map((x) => { const paid = pays.filter((p) => p.key === x.key).reduce((s, p) => s + P(p.amount), 0); return Object.assign(x, { billed: R(x.billed), commission: R(x.commission), paid: R(paid), due: R(x.commission - paid) }); }).sort((a, b) => b.commission - a.commission);
    if (req.query.format === 'csv') return res.type('text/csv').attachment(`commission-${from}-${to}.csv`).send(csv(['Doctor', 'Kind', 'Date', 'Lab no.', 'Patient', 'Tests', 'Billed (Rs)', 'Commission (Rs)'], rows.flatMap((x) => x.lines.map((l) => [x.name, x.kind, l.date, l.labNo, l.patient, l.tests, l.billed, l.commission]))));
    res.json({ from, to, doctors: rows, payouts: S.logs.payouts.slice(-100).reverse() });
  });
  app.post('/api/l/commission/pay', G.admin, (req, res) => {
    const b = req.body || {}, amount = Number(b.amount);
    if (!/^(inhouse|outside):[\w-]+$/.test(String(b.key || '')) || !(amount > 0) || !ymd(b.from) || !ymd(b.to)) return res.status(400).json({ error: 'Choose the doctor, the period and the amount' });
    const x = { id: rid('PO'), key: b.key, name: clean(b.name, 80), from: b.from, to: b.to, amount: R(P(amount)), mode: clean(b.mode, 20) || 'cash', note: clean(b.note, 200), at: now(), by: label(req.acct) };
    S.logs.payouts.push(x); save('logs');
    audit(whoOf(req.acct), 'commission-paid', x.name, `${x.amount} for ${x.from}..${x.to}`);
    res.json({ ok: true, payout: x });
  });
}

module.exports = { mount, TYPES, STAGES };
