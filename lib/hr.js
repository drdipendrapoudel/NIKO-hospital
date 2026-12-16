// Staff & HR (Phase 7): staff directory with HR details, leave, the duty roster and attendance. New stores only:
//   hrStaff       { [accountId]: { designation, department, joined (AD), phone, showPhone, emergencyName, emergencyPhone,
//                   shiftGroup (a shift id: the usual shift), weeklyOff ('Sat'), updatedAt, by } }
//   hrSettings    { allowances: { type: days | null }, shifts: [{ id, name, start, end }], grace (minutes), ips: [] }
//   hrLeave       [{ id, accountId, type, from, to, half, days, byFy, reason, status, at, decidedBy, decidedAt, note }]
//   hrRoster      { [weekStart (AD Sunday)]: { [department]: { draft: { accountId: [7 × shift id | ''] }, pub, publishedAt, publishedBy, savedAt } } }
//   hrAttendance  [{ id, accountId, date (Nepal day, AD), in, out (ISO), inGeo, outGeo, inIp, outIp, inSite, outSite, fixes: [] }]
//   hrHolidays    [{ date (AD), name }]
// Who: the Director, owner and management run it (edit HR details, approve leave, make and publish the roster, correct
// attendance, register the hospital's public IP addresses). Every active staff member sees the phone directory, asks
// for leave, sees "My duty" and checks in / out on their own dashboard. Lab client centres and riders are refused.
// Leave years are Nepali fiscal years (1 Shrawan – end of Asar): a leave that runs over 1 Shrawan counts in both years.
// A day of leave is any calendar day in the range except listed holidays; a half day is 0.5.
// Approved leave of a doctor never changes the public schedule — the Director gets a hint to add the days off.
// Attendance: the server time is the record (not the phone's); "on site" means the request came from a registered
// hospital IP. Biometric (fingerprint machine) devices are not connected.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const acc = require('./accounts');
const BS = require('../public/assets/bs.js');

const AUDIT = path.join(store.DATA_DIR, 'hr-audit.log');
const LEAVE_TYPES = { casual: 'Casual leave', sick: 'Sick leave', annual: 'Annual (home) leave', maternity: 'Maternity / paternity leave', unpaid: 'Unpaid leave', other: 'Other leave' };
const DEFAULT_ALLOW = { casual: 12, sick: 12, annual: 18, maternity: 98, unpaid: null, other: null };
const DEFAULT_SHIFTS = [
  { id: 'M', name: 'Morning', start: '07:00', end: '13:00' },
  { id: 'D', name: 'Day', start: '10:00', end: '17:00' },
  { id: 'E', name: 'Evening', start: '13:00', end: '19:00' },
  { id: 'N', name: 'Night', start: '19:00', end: '07:00' },
];
const DEPARTMENTS = ['OPD', 'Emergency', 'Ward', 'OT', 'Lab', 'Pharmacy', 'Radiology', 'Front desk', 'Accounts', 'Administration', 'Housekeeping', 'Security'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const now = () => new Date().toISOString();
const rid = (p) => `${p}${crypto.randomBytes(5).toString('hex')}`;
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const ymd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const hm = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const mins = (s) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
const NPT = 345 * 60e3;
const nepalDay = (iso) => new Date(Date.parse(iso) + NPT).toISOString().slice(0, 10);
const nepalHM = (iso) => new Date(Date.parse(iso) + NPT).toISOString().slice(11, 16);
const localIso = (date, t) => new Date(Date.parse(`${date}T${t}:00+05:45`)).toISOString();
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const weekStart = (d) => addDays(d, -dow(d));
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${String(id || '').replace(/\s+/g, ' ')}\n`, () => {}); }
function fyOf(ad) { const b = BS.toBS(ad); if (!b) return ''; const s = b.m >= 4 ? b.y : b.y - 1; return `${s}/${String(s + 1).slice(-2)}`; }
function fyRange(label) { const s = +String(label).slice(0, 4); return { from: BS.toAD(s, 4, 1), to: addDays(BS.toAD(s + 1, 4, 1), -1) }; }
function bsMonth(q, today) {
  const m = /^(\d{4})-(\d{1,2})$/.exec(String(q || ''));
  let y, mo;
  if (m && +m[2] >= 1 && +m[2] <= 12) { y = +m[1]; mo = +m[2]; } else { const b = BS.toBS(today); y = b.y; mo = b.m; }
  const n = BS.daysInMonth(y, mo);
  return { y, m: mo, key: `${y}-${String(mo).padStart(2, '0')}`, from: BS.toAD(y, mo, 1), to: BS.toAD(y, mo, n), days: n };
}
const manager = (a) => acc.seesAll(a) || acc.activeStaff(a, 'management');
const staffish = (a) => acc.seesAll(a) || acc.activeStaff(a);

// days of leave in [from, to] by fiscal year, holidays left out; a half day counts 0.5
function leaveDays(from, to, half, holidaySet) {
  const byFy = {};
  let total = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (holidaySet.has(d)) continue;
    const n = half ? 0.5 : 1, fy = fyOf(d);
    byFy[fy] = (byFy[fy] || 0) + n; total += n;
  }
  return { total, byFy };
}
// the days a doctor is on the public schedule (OPD days or visit dates, not marked off) among the dates given
function doctorWorks(d, dates) {
  if (!d) return [];
  const days = d.days || [], visits = d.visitDates || [], off = d.off || [];
  return dates.filter((x) => !off.includes(x) && (days.includes(DAYS[dow(x)]) || visits.includes(x)));
}

function mount(app, ctx) {
  const staffHr = store.read('hrStaff', {});
  const settings = store.read('hrSettings', {});
  const leave = store.read('hrLeave', []);
  const roster = store.read('hrRoster', {});
  const att = store.read('hrAttendance', []);
  const holidays = store.read('hrHolidays', []);
  if (!settings.allowances) settings.allowances = { ...DEFAULT_ALLOW };
  if (!Array.isArray(settings.shifts) || !settings.shifts.length) settings.shifts = DEFAULT_SHIFTS.map((s) => ({ ...s }));
  if (!(settings.grace >= 0)) settings.grace = 10;
  if (!Array.isArray(settings.ips)) settings.ips = [];
  const save = {
    staff: () => store.write('hrStaff', staffHr), settings: () => store.write('hrSettings', settings), leave: () => store.write('hrLeave', leave),
    roster: () => store.write('hrRoster', roster), att: () => store.write('hrAttendance', att), holidays: () => store.write('hrHolidays', holidays),
  };
  const today = () => ctx.today();
  const holidaySet = () => new Set(holidays.map((h) => h.date));
  const shiftById = (id) => settings.shifts.find((s) => s.id === id) || null;
  const name = (id) => { const a = acc.byId(id); return a ? acc.displayName(a) : id; };
  const people = () => acc.all().filter((a) => a.status !== 'disabled' && a.status !== 'rejected' && (acc.activeStaff(a) || acc.seesAll(a)));
  const hrOf = (id) => staffHr[id] || {};
  const who = (req) => `${acc.displayName(req.acct)} <${req.acct.email}>`;
  function need(test, msg) { return (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (test(req.acct) ? next() : res.status(403).json({ error: msg }))); }; }
  const anyStaff = need(staffish, 'Only hospital staff can use Staff & HR.');
  const mgr = need(manager, 'Only the Director, owner or management can do this.');
  const notifyMgrs = (msg) => ctx.notify && ctx.notify({ roles: ['director', 'owner'], staff: ['management'] }, msg);
  const notifyUser = (id, msg) => ctx.notify && ctx.notify({ users: [id] }, msg);

  // ------------------------------------------------------------------ directory & HR details
  function dirRow(a, full) {
    const h = hrOf(a.id), p = a.profile || {}, phone = h.phone || p.phone || '';
    const r = { id: a.id, name: acc.displayName(a), role: acc.ROLE_NAMES[a.staffRole] || (acc.seesAll(a) ? 'Director' : ''), designation: h.designation || '', department: h.department || '', phone: h.showPhone || full ? phone : '', phoneHidden: !!phone && !h.showPhone };
    if (full) Object.assign(r, { email: a.email, staffRole: a.staffRole || '', doctorId: a.doctorId || '', joined: h.joined || '', showPhone: !!h.showPhone, emergencyName: h.emergencyName || '', emergencyPhone: h.emergencyPhone || '', shiftGroup: h.shiftGroup || '', weeklyOff: h.weeklyOff || '', updatedAt: h.updatedAt || '', by: h.by || '' });
    return r;
  }
  const byName = (x, y) => x.name.localeCompare(y.name);
  app.get('/api/hr/directory', anyStaff, (req, res) => {
    const list = people().map((a) => dirRow(a, false)).sort(byName);
    const mine = staffHr[req.acct.id] || {};
    res.json({ list, me: { showPhone: !!mine.showPhone, phone: mine.phone || (req.acct.profile || {}).phone || '' }, manager: manager(req.acct) });
  });
  app.post('/api/hr/directory/me', anyStaff, (req, res) => {
    const b = req.body || {}, h = staffHr[req.acct.id] || (staffHr[req.acct.id] = {});
    if (b.showPhone !== undefined) h.showPhone = !!b.showPhone;
    if (b.phone !== undefined) { const ph = clean(b.phone, 30); if (ph && !/^[+0-9 ()-]{6,30}$/.test(ph)) return res.status(400).json({ error: 'Check the phone number' }); h.phone = ph; }
    h.updatedAt = now(); save.staff(); audit(who(req), 'directory-me', req.acct.id);
    res.json({ ok: true, showPhone: !!h.showPhone, phone: h.phone || '' });
  });
  app.get('/api/hr/staff', mgr, (req, res) => {
    res.json({ list: people().map((a) => dirRow(a, true)).sort(byName), departments: departments(), shifts: settings.shifts, days: DAYS });
  });
  app.post('/api/hr/staff/:id', mgr, (req, res) => {
    const a = acc.byId(req.params.id);
    if (!a || !people().includes(a)) return res.status(404).json({ error: 'No such staff member' });
    const b = req.body || {}, h = staffHr[a.id] || (staffHr[a.id] = {});
    const ph = (k) => { const v = clean(b[k], 30); if (v && !/^[+0-9 ()-]{6,30}$/.test(v)) throw new Error('Check the phone number'); return v; };
    try {
      if (b.designation !== undefined) h.designation = clean(b.designation, 80);
      if (b.department !== undefined) h.department = clean(b.department, 60);
      if (b.joined !== undefined) { if (b.joined && !ymd(b.joined)) return res.status(400).json({ error: 'Check the joined date' }); h.joined = b.joined || ''; }
      if (b.phone !== undefined) h.phone = ph('phone');
      if (b.emergencyPhone !== undefined) h.emergencyPhone = ph('emergencyPhone');
    } catch (e) { return res.status(400).json({ error: e.message }); }
    if (b.emergencyName !== undefined) h.emergencyName = clean(b.emergencyName, 80);
    if (b.shiftGroup !== undefined) h.shiftGroup = shiftById(b.shiftGroup) ? b.shiftGroup : '';
    if (b.weeklyOff !== undefined) h.weeklyOff = DAYS.includes(b.weeklyOff) ? b.weeklyOff : '';
    h.updatedAt = now(); h.by = acc.displayName(req.acct);
    save.staff(); audit(who(req), 'staff-edit', a.id);
    res.json({ ok: true, staff: dirRow(a, true) });
  });
  function departments() { const s = new Set(DEPARTMENTS); Object.values(staffHr).forEach((h) => h.department && s.add(h.department)); return [...s]; }

  // ------------------------------------------------------------------ holidays
  app.get('/api/hr/holidays', anyStaff, (req, res) => res.json({ list: holidays.slice().sort((x, y) => x.date.localeCompare(y.date)) }));
  app.post('/api/hr/holidays', mgr, (req, res) => {
    const b = req.body || {};
    if (!ymd(b.date)) return res.status(400).json({ error: 'Choose the date' });
    const nm = clean(b.name, 80);
    if (!nm) return res.status(400).json({ error: 'Write the holiday name' });
    const old = holidays.find((h) => h.date === b.date);
    if (old) old.name = nm; else holidays.push({ date: b.date, name: nm });
    save.holidays(); audit(who(req), 'holiday-add', `${b.date} ${nm}`);
    res.json({ ok: true });
  });
  app.post('/api/hr/holidays/:date/delete', mgr, (req, res) => {
    const i = holidays.findIndex((h) => h.date === req.params.date);
    if (i < 0) return res.status(404).json({ error: 'No such holiday' });
    holidays.splice(i, 1); save.holidays(); audit(who(req), 'holiday-delete', req.params.date);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ leave
  function balances(accountId, fy) {
    const out = {};
    Object.keys(LEAVE_TYPES).forEach((t) => {
      const allow = settings.allowances[t];
      out[t] = { type: t, name: LEAVE_TYPES[t], allowance: allow ?? null, used: 0, pending: 0, left: null };
    });
    leave.forEach((l) => {
      if (l.accountId !== accountId || !out[l.type]) return;
      const n = (l.byFy || {})[fy] || 0;
      if (l.status === 'approved') out[l.type].used += n;
      else if (l.status === 'pending') out[l.type].pending += n;
    });
    Object.values(out).forEach((b) => { if (b.allowance != null) b.left = b.allowance - b.used - b.pending; });
    return out;
  }
  function overBalance(accountId, type, byFy, skipId) {
    const allow = settings.allowances[type];
    if (allow == null) return null;
    for (const fy of Object.keys(byFy)) {
      let taken = 0;
      leave.forEach((l) => { if (l.id !== skipId && l.accountId === accountId && l.type === type && (l.status === 'approved' || l.status === 'pending')) taken += (l.byFy || {})[fy] || 0; });
      if (taken + byFy[fy] > allow) return `Not enough ${LEAVE_TYPES[type].toLowerCase()} left in fiscal year ${fy}: ${Math.max(0, allow - taken)} of ${allow} day(s) left, this asks for ${byFy[fy]}.`;
    }
    return null;
  }
  function docConflict(l) {
    const a = acc.byId(l.accountId);
    if (!a || !a.doctorId) return null;
    const d = ctx.doctors().find((x) => x.id === a.doctorId);
    const dates = [];
    for (let x = l.from; x <= l.to; x = addDays(x, 1)) if (x >= today()) dates.push(x);
    const clash = doctorWorks(d, dates);
    return clash.length ? { doctorId: d.id, doctorName: d.name.en, dates: clash } : null;
  }
  const leaveView = (l, full) => {
    const v = { id: l.id, accountId: l.accountId, name: name(l.accountId), department: hrOf(l.accountId).department || '', type: l.type, typeName: LEAVE_TYPES[l.type], from: l.from, to: l.to, half: l.half || '', days: l.days, byFy: l.byFy, status: l.status, at: l.at, decidedBy: l.decidedBy || '', decidedAt: l.decidedAt || '', note: l.note || '' };
    if (full) { v.reason = l.reason || ''; const c = l.status !== 'rejected' && l.status !== 'cancelled' ? docConflict(l) : null; if (c) v.scheduleClash = c; }
    return v;
  };
  app.get('/api/hr/leave', anyStaff, (req, res) => {
    const a = req.acct, m = manager(a), fy = /^\d{4}\/\d{2}$/.test(String(req.query.fy || '')) ? req.query.fy : fyOf(today());
    const mine = leave.filter((l) => l.accountId === a.id).sort((x, y) => y.from.localeCompare(x.from)).map((l) => leaveView(l, true));
    const out = { fy, fys: [fyOf(addDays(fyRange(fy).from, -1)), fy, fyOf(addDays(fyRange(fy).to, 1))], types: LEAVE_TYPES, allowances: settings.allowances, mine, balance: balances(a.id, fy), manager: m, today: today() };
    if (m) {
      out.pending = leave.filter((l) => l.status === 'pending').sort((x, y) => x.from.localeCompare(y.from)).map((l) => Object.assign(leaveView(l, true), { balance: balances(l.accountId, fyOf(l.from))[l.type] }));
      out.recent = leave.filter((l) => l.status !== 'pending').sort((x, y) => (y.decidedAt || y.at).localeCompare(x.decidedAt || x.at)).slice(0, 60).map((l) => leaveView(l, true));
      if (req.query.balances) out.all = people().map((p) => ({ id: p.id, name: acc.displayName(p), balance: balances(p.id, fy) })).sort(byName);
    }
    res.json(out);
  });
  app.post('/api/hr/leave', anyStaff, (req, res) => {
    const b = req.body || {}, a = req.acct;
    const forId = manager(a) && b.accountId ? String(b.accountId) : a.id;
    const target = acc.byId(forId);
    if (!target || !people().includes(target)) return res.status(400).json({ error: 'Choose the staff member' });
    if (!LEAVE_TYPES[b.type]) return res.status(400).json({ error: 'Choose the type of leave' });
    if (!ymd(b.from) || !ymd(b.to || b.from)) return res.status(400).json({ error: 'Choose the dates' });
    const from = b.from, to = b.to || b.from;
    if (to < from) return res.status(400).json({ error: 'The last day is before the first day' });
    if (Date.parse(to) - Date.parse(from) > 200 * 864e5) return res.status(400).json({ error: 'One request can cover at most 200 days' });
    if (from < addDays(today(), -60)) return res.status(400).json({ error: 'Leave more than 60 days ago cannot be asked for here; ask management.' });
    const half = b.half === 'first' || b.half === 'second' ? b.half : '';
    if (half && from !== to) return res.status(400).json({ error: 'A half day is for one date only' });
    const reason = clean(b.reason, 500);
    if (!reason) return res.status(400).json({ error: 'Write the reason' });
    if (leave.some((l) => l.accountId === forId && (l.status === 'pending' || l.status === 'approved') && l.from <= to && l.to >= from)) return res.status(409).json({ error: 'There is already leave asked for on these dates' });
    const d = leaveDays(from, to, half, holidaySet());
    if (!d.total) return res.status(400).json({ error: 'These dates are all holidays' });
    const over = overBalance(forId, b.type, d.byFy);
    if (over) return res.status(400).json({ error: over });
    const l = { id: rid('LV'), accountId: forId, type: b.type, from, to, half, days: d.total, byFy: d.byFy, reason, status: 'pending', at: now(), askedBy: a.id };
    leave.push(l); save.leave(); audit(who(req), 'leave-ask', `${l.id} ${forId} ${b.type} ${from}..${to}`);
    const c = docConflict(l);
    notifyMgrs({ title: `Leave request: ${name(forId)}`, body: `${name(forId)} asks for ${LEAVE_TYPES[b.type].toLowerCase()}: ${BS.date(from, 'en')}${to !== from ? ` – ${BS.date(to, 'en')}` : ''}${half ? ` (half day, ${half} half)` : ''}, ${d.total} day(s).${c ? `\nThe public doctor schedule shows ${c.doctorName} working on ${c.dates.map((x) => BS.date(x, 'en')).join(', ')}.` : ''}\nApprove or reject it in Dashboard → Staff & HR → Leave.`, link: '#/dashboard/hr?v=leave', email: false });
    res.json({ ok: true, leave: leaveView(l, true) });
  });
  app.post('/api/hr/leave/:id/decide', mgr, (req, res) => {
    const l = leave.find((x) => x.id === req.params.id), b = req.body || {};
    if (!l) return res.status(404).json({ error: 'No such request' });
    if (l.status !== 'pending') return res.status(409).json({ error: `This request is already ${l.status}` });
    const ok = b.decision === 'approve';
    if (!ok && b.decision !== 'reject') return res.status(400).json({ error: 'Approve or reject' });
    const note = clean(b.note, 300);
    if (!ok && !note) return res.status(400).json({ error: 'Write why it is rejected' });
    if (ok) { const over = overBalance(l.accountId, l.type, l.byFy, l.id); if (over) return res.status(409).json({ error: over }); }
    l.status = ok ? 'approved' : 'rejected'; l.decidedBy = acc.displayName(req.acct); l.decidedAt = now(); l.note = note;
    save.leave(); audit(who(req), ok ? 'leave-approve' : 'leave-reject', l.id);
    const c = ok ? docConflict(l) : null;
    notifyUser(l.accountId, { title: `Leave ${ok ? 'approved' : 'not approved'}: ${BS.date(l.from, 'en')}${l.to !== l.from ? ` – ${BS.date(l.to, 'en')}` : ''}`, body: `Your ${LEAVE_TYPES[l.type].toLowerCase()} (${l.days} day(s)) was ${ok ? 'approved' : 'not approved'} by ${l.decidedBy}.${note ? `\nNote: ${note}` : ''}`, link: '#/dashboard/hr?v=leave' });
    if (c) notifyMgrs({ title: `Doctor schedule: ${c.doctorName} is on leave`, body: `${c.doctorName} has approved leave but the public schedule still shows them working on ${c.dates.map((x) => BS.date(x, 'en')).join(', ')}. The schedule is not changed automatically — add these as days off in Dashboard → Doctors if patients should not book.`, link: '#/dashboard/doctors', email: false });
    res.json({ ok: true, leave: leaveView(l, true) });
  });
  app.post('/api/hr/leave/:id/cancel', anyStaff, (req, res) => {
    const l = leave.find((x) => x.id === req.params.id), a = req.acct;
    if (!l || (l.accountId !== a.id && !manager(a))) return res.status(404).json({ error: 'No such request' });
    if (l.status === 'rejected' || l.status === 'cancelled') return res.status(409).json({ error: `This request is already ${l.status}` });
    if (l.status === 'approved' && !manager(a) && l.from <= today()) return res.status(409).json({ error: 'Leave that has started can be cancelled only by management' });
    const was = l.status;
    l.status = 'cancelled'; l.cancelledAt = now(); l.cancelledBy = acc.displayName(a);
    save.leave(); audit(who(req), 'leave-cancel', l.id);
    if (was === 'approved' && l.accountId !== a.id) notifyUser(l.accountId, { title: 'Leave cancelled', body: `Your leave ${BS.date(l.from, 'en')} – ${BS.date(l.to, 'en')} was cancelled by ${l.cancelledBy}.`, link: '#/dashboard/hr?v=leave' });
    if (l.accountId === a.id && was === 'approved') notifyMgrs({ title: `Leave cancelled: ${name(l.accountId)}`, body: `${name(l.accountId)} cancelled approved leave ${BS.date(l.from, 'en')} – ${BS.date(l.to, 'en')}.`, link: '#/dashboard/hr?v=leave', email: false });
    res.json({ ok: true });
  });
  // who is off, day by day, for a BS month (managers also see the type; others just "on leave")
  app.get('/api/hr/leave/calendar', anyStaff, (req, res) => {
    const mo = bsMonth(req.query.month, today()), m = manager(req.acct), days = [];
    const hs = holidaySet(), hn = Object.fromEntries(holidays.map((h) => [h.date, h.name]));
    for (let i = 0; i < mo.days; i++) {
      const d = addDays(mo.from, i);
      const off = leave.filter((l) => (l.status === 'approved' || (m && l.status === 'pending')) && l.from <= d && l.to >= d && !hs.has(d))
        .map((l) => ({ name: name(l.accountId), department: hrOf(l.accountId).department || '', half: l.half || '', pending: l.status === 'pending', type: m || l.accountId === req.acct.id ? l.type : '' }));
      days.push({ date: d, bs: i + 1, dow: dow(d), holiday: hn[d] || '', off });
    }
    res.json({ month: mo.key, y: mo.y, m: mo.m, days, types: LEAVE_TYPES });
  });
  app.post('/api/hr/leave-settings', mgr, (req, res) => {
    const b = req.body || {};
    Object.keys(LEAVE_TYPES).forEach((t) => {
      if (b[t] === undefined) return;
      if (b[t] === null || b[t] === '') settings.allowances[t] = null;
      else { const n = Number(b[t]); if (n >= 0 && n <= 366) settings.allowances[t] = Math.round(n * 2) / 2; }
    });
    save.settings(); audit(who(req), 'leave-allowances', JSON.stringify(settings.allowances));
    res.json({ ok: true, allowances: settings.allowances });
  });

  // ------------------------------------------------------------------ shifts & roster
  app.get('/api/hr/shifts', anyStaff, (req, res) => res.json({ shifts: settings.shifts, grace: settings.grace }));
  app.post('/api/hr/shifts', mgr, (req, res) => {
    const b = req.body || {};
    if (Array.isArray(b.shifts)) {
      for (const s of b.shifts) {
        const cur = shiftById(s && s.id);
        if (!cur) continue;
        if (!hm(s.start) || !hm(s.end)) return res.status(400).json({ error: `Check the times of ${cur.name} (HH:MM)` });
        cur.start = s.start; cur.end = s.end;
        if (clean(s.name, 30)) cur.name = clean(s.name, 30);
      }
    }
    if (b.grace !== undefined) { const g = Number(b.grace); if (!(g >= 0 && g <= 120)) return res.status(400).json({ error: 'Grace minutes are 0–120' }); settings.grace = Math.round(g); }
    save.settings(); audit(who(req), 'shifts', JSON.stringify(settings.shifts));
    res.json({ ok: true, shifts: settings.shifts, grace: settings.grace });
  });
  const wkOf = (q) => (ymd(q) ? weekStart(q) : weekStart(today()));
  function cellsClean(cells, allowed) {
    const out = {};
    Object.keys(cells || {}).forEach((id) => {
      if (!allowed.has(id)) return;
      const row = Array.isArray(cells[id]) ? cells[id].slice(0, 7) : [];
      while (row.length < 7) row.push('');
      out[id] = row.map((x) => (shiftById(x) ? x : ''));
    });
    return out;
  }
  // a department's people: HR department set, plus anyone already on that week's roster
  function deptPeople(dept, wk) {
    const ids = new Set(people().filter((a) => hrOf(a.id).department === dept).map((a) => a.id));
    const r = (roster[wk] || {})[dept];
    if (r) Object.keys(r.draft || {}).concat(Object.keys(r.pub || {})).forEach((id) => acc.byId(id) && ids.add(id));
    return [...ids].map((id) => ({ id, name: name(id), designation: hrOf(id).designation || '', shiftGroup: hrOf(id).shiftGroup || '' })).sort(byName);
  }
  app.get('/api/hr/roster', mgr, (req, res) => {
    const wk = wkOf(req.query.week), deps = departments(), dept = deps.includes(req.query.dept) ? req.query.dept : deps[0];
    const r = (roster[wk] || {})[dept] || {};
    const status = Object.fromEntries(deps.map((d) => { const x = (roster[wk] || {})[d]; return [d, x ? (x.pub ? (JSON.stringify(x.pub) === JSON.stringify(x.draft) ? 'published' : 'changed') : 'draft') : '']; }));
    const leaveDays7 = {};
    const days = [...Array(7)].map((_, i) => addDays(wk, i));
    deptPeople(dept, wk).forEach((p) => { leaveDays7[p.id] = days.map((d) => { const l = leave.find((x) => x.accountId === p.id && x.status === 'approved' && x.from <= d && x.to >= d); return l ? (l.half ? 'half' : 'leave') : ''; }); });
    res.json({ week: wk, days, dept, departments: deps, status, people: deptPeople(dept, wk), draft: r.draft || {}, pub: r.pub || null, publishedAt: r.publishedAt || '', publishedBy: r.publishedBy || '', savedAt: r.savedAt || '', shifts: settings.shifts, leave: leaveDays7, holidays: days.map((d) => (holidays.find((h) => h.date === d) || {}).name || '') });
  });
  app.post('/api/hr/roster', mgr, (req, res) => {
    const b = req.body || {}, wk = wkOf(b.week), dept = clean(b.dept, 60);
    if (!departments().includes(dept)) return res.status(400).json({ error: 'Choose the department' });
    const w = roster[wk] || (roster[wk] = {}), r = w[dept] || (w[dept] = {});
    if (b.copyLast) {
      const last = (roster[addDays(wk, -7)] || {})[dept];
      if (!last || !Object.keys(last.pub || last.draft || {}).length) return res.status(404).json({ error: 'Last week has no roster for this department' });
      r.draft = JSON.parse(JSON.stringify(last.pub || last.draft));
    } else {
      const allowed = new Set(people().map((a) => a.id));
      r.draft = cellsClean(b.cells, allowed);
    }
    r.savedAt = now(); r.savedBy = acc.displayName(req.acct);
    save.roster(); audit(who(req), b.copyLast ? 'roster-copy' : 'roster-save', `${wk} ${dept}`);
    res.json({ ok: true, draft: r.draft });
  });
  app.post('/api/hr/roster/publish', mgr, (req, res) => {
    const b = req.body || {}, wk = wkOf(b.week), dept = clean(b.dept, 60);
    const r = (roster[wk] || {})[dept];
    if (!r || !r.draft) return res.status(404).json({ error: 'Save the roster first' });
    const before = r.pub || {}, changed = [];
    Object.keys(r.draft).forEach((id) => { if (JSON.stringify(before[id] || []) !== JSON.stringify(r.draft[id])) changed.push(id); });
    Object.keys(before).forEach((id) => { if (!r.draft[id] && !changed.includes(id)) changed.push(id); });
    r.pub = JSON.parse(JSON.stringify(r.draft)); r.publishedAt = now(); r.publishedBy = acc.displayName(req.acct);
    save.roster(); audit(who(req), 'roster-publish', `${wk} ${dept} ${changed.length}`);
    if (changed.length && ctx.notify) ctx.notify({ users: changed }, { title: `Duty roster ${r.pub && before && Object.keys(before).length ? 'changed' : 'published'}: week of ${BS.date(wk, 'en')}`, body: `The ${dept} duty roster for the week starting ${BS.date(wk, 'en')} is published. See Dashboard → Staff & HR → My duty.`, link: '#/dashboard/hr?v=duty', email: false });
    res.json({ ok: true, notified: changed.length });
  });
  // my published duties for a week (and the next)
  function dutyFor(id, wk) {
    const out = [...Array(7)].map((_, i) => ({ date: addDays(wk, i), shift: null, dept: '' }));
    const w = roster[wk] || {};
    Object.keys(w).forEach((dept) => { const row = (w[dept].pub || {})[id]; if (row) row.forEach((s, i) => { if (s && shiftById(s)) { out[i].shift = shiftById(s); out[i].dept = dept; } }); });
    return { week: wk, published: Object.values(w).some((r) => r.pub && r.pub[id]), days: out };
  }
  app.get('/api/hr/roster/mine', anyStaff, (req, res) => {
    const wk = wkOf(req.query.week);
    res.json({ weeks: [dutyFor(req.acct.id, wk), dutyFor(req.acct.id, addDays(wk, 7))], shifts: settings.shifts });
  });

  // ------------------------------------------------------------------ attendance
  const ipOf = (req) => String(req.ip || '').replace(/^::ffff:/, '');
  function geo(g) {
    if (!g || typeof g !== 'object') return null;
    const lat = Number(g.lat), lng = Number(g.lng), ac = Number(g.acc);
    if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) return null;
    return { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, acc: ac >= 0 ? Math.round(ac) : null };
  }
  // the duty expected of a person on a day: the published roster if one covers them that week, else their usual shift
  function dutyOn(id, d) {
    const wk = weekStart(d), w = roster[wk] || {}, i = dow(d);
    let covered = false, shift = null;
    Object.keys(w).forEach((dept) => { const row = (w[dept].pub || {})[id]; if (row) { covered = true; if (row[i] && shiftById(row[i])) shift = shiftById(row[i]); } });
    if (covered) return shift;
    const h = hrOf(id);
    if (h.shiftGroup && shiftById(h.shiftGroup) && DAYS[i] !== (h.weeklyOff || 'Sat')) return shiftById(h.shiftGroup);
    return null;
  }
  function openRecord(id) {
    const t = today(), y = addDays(t, -1);
    return att.find((r) => r.accountId === id && r.date === t && !r.out) || att.find((r) => r.accountId === id && r.date === y && !r.out && Date.now() - Date.parse(r.in) < 20 * 3600e3) || null;
  }
  const attView = (r) => r && ({ id: r.id, date: r.date, in: r.in || '', out: r.out || '', inTime: r.in ? nepalHM(r.in) : '', outTime: r.out ? nepalHM(r.out) : '', inSite: !!r.inSite, outSite: !!r.outSite, inGeo: r.inGeo || null, outGeo: r.outGeo || null, fixes: r.fixes || [] });
  app.get('/api/hr/attendance/me', anyStaff, (req, res) => {
    const id = req.acct.id, t = today(), open = openRecord(id), rec = att.filter((r) => r.accountId === id && r.date === t);
    const shift = dutyOn(id, t);
    res.json({ today: t, open: attView(open), records: rec.map(attView), shift, onSite: settings.ips.includes(ipOf(req)), ipsSet: settings.ips.length > 0, serverTime: now() });
  });
  app.post('/api/hr/attendance/check', anyStaff, (req, res) => {
    const b = req.body || {}, id = req.acct.id, ip = ipOf(req), site = settings.ips.includes(ip), g = geo(b.geo);
    let r = openRecord(id);
    if (b.action === 'in') {
      if (r) return res.status(409).json({ error: `You checked in at ${nepalHM(r.in)} and have not checked out yet` });
      r = { id: rid('AT'), accountId: id, date: today(), in: now(), out: '', inIp: ip, inSite: site, inGeo: g, fixes: [] };
      att.push(r);
    } else if (b.action === 'out') {
      if (!r) return res.status(409).json({ error: 'You have not checked in' });
      r.out = now(); r.outIp = ip; r.outSite = site; r.outGeo = g;
    } else return res.status(400).json({ error: 'Check in or out' });
    save.att(); audit(who(req), `check-${b.action}`, `${r.id} ${site ? 'site' : 'off-site'}`);
    res.json({ ok: true, record: attView(r), onSite: site });
  });
  app.post('/api/hr/attendance/correct', mgr, (req, res) => {
    const b = req.body || {}, a = acc.byId(b.accountId);
    if (!a || !people().includes(a)) return res.status(400).json({ error: 'Choose the staff member' });
    if (!ymd(b.date) || b.date > today()) return res.status(400).json({ error: 'Choose the date (not in the future)' });
    const reason = clean(b.reason, 300);
    if (!reason) return res.status(400).json({ error: 'Write the reason for the correction' });
    if (b.in && !hm(b.in)) return res.status(400).json({ error: 'Check the check-in time (HH:MM)' });
    if (b.out && !hm(b.out)) return res.status(400).json({ error: 'Check the check-out time (HH:MM)' });
    let r = att.find((x) => x.accountId === a.id && x.date === b.date);
    if (!b.in && !b.out && !b.remove) return res.status(400).json({ error: 'Give the check-in time, the check-out time, or remove the day' });
    const fix = { at: now(), by: acc.displayName(req.acct), reason, before: r ? { in: r.in, out: r.out } : null };
    if (b.remove) {
      if (!r) return res.status(404).json({ error: 'There is no attendance on that day' });
      r.removed = true; r.in = ''; r.out = '';
    } else {
      if (!r) { r = { id: rid('AT'), accountId: a.id, date: b.date, in: '', out: '', fixes: [], manual: true }; att.push(r); }
      delete r.removed;
      if (b.in) r.in = localIso(b.date, b.in);
      if (b.out) { let o = localIso(b.date, b.out); if (r.in && o <= r.in) o = localIso(addDays(b.date, 1), b.out); r.out = o; }
      if (!r.in) return res.status(400).json({ error: 'Give the check-in time' });
    }
    fix.after = { in: r.in, out: r.out };
    (r.fixes || (r.fixes = [])).push(fix);
    save.att(); audit(who(req), 'attendance-correct', `${r.id} ${a.id} ${b.date} ${reason}`);
    res.json({ ok: true, record: attView(r) });
  });
  // the month sheet of one person
  function sheet(id, mo) {
    const t = today(), hn = Object.fromEntries(holidays.map((h) => [h.date, h.name])), rows = [];
    const tot = { present: 0, late: 0, absent: 0, leave: 0, holiday: 0, off: 0, lateMinutes: 0 };
    for (let i = 0; i < mo.days; i++) {
      const d = addDays(mo.from, i), r = att.find((x) => x.accountId === id && x.date === d && !x.removed && x.in);
      const l = leave.find((x) => x.accountId === id && x.status === 'approved' && x.from <= d && x.to >= d);
      const shift = dutyOn(id, d);
      const row = { date: d, bs: i + 1, dow: DAYS[dow(d)], shift: shift ? shift.id : '', in: r ? nepalHM(r.in) : '', out: r && r.out ? nepalHM(r.out) : '', site: r ? !!r.inSite : null, fixed: !!(r && r.fixes && r.fixes.length), status: '', late: 0, holiday: hn[d] || '', leave: l ? l.type + (l.half ? ' (half)' : '') : '' };
      if (d > t) row.status = '';
      else if (r) {
        row.status = 'present'; tot.present += 1;
        if (shift && !hn[d]) { const late = mins(nepalHM(r.in)) - mins(shift.start) - settings.grace; if (late > 0 && late < 12 * 60) { row.late = late + settings.grace; row.status = 'late'; tot.late += 1; tot.lateMinutes += row.late; } }
        if (l && l.half) tot.leave += 0.5;
      } else if (hn[d]) { row.status = 'holiday'; tot.holiday += 1; }
      else if (l) { row.status = 'leave'; tot.leave += l.half ? 0.5 : 1; if (l.half && shift && d < t) { tot.absent += 0.5; row.status = 'half-absent'; } }
      else if (shift && d < t) { row.status = 'absent'; tot.absent += 1; }
      else if (shift) row.status = 'due';
      else { row.status = 'off'; tot.off += 1; }
      rows.push(row);
    }
    return { accountId: id, name: name(id), department: hrOf(id).department || '', month: mo.key, rows, totals: tot };
  }
  app.get('/api/hr/attendance/sheet', anyStaff, (req, res) => {
    const a = req.acct, mo = bsMonth(req.query.month, today()), m = manager(a);
    const id = m && req.query.account ? String(req.query.account) : a.id;
    if (!m && req.query.account && req.query.account !== a.id) return res.status(403).json({ error: 'You can see only your own attendance.' });
    if (m && req.query.all) return res.json({ month: mo.key, y: mo.y, m: mo.m, list: people().map((p) => { const s = sheet(p.id, mo); return { accountId: p.id, name: s.name, department: s.department, totals: s.totals }; }).sort(byName) });
    if (!acc.byId(id)) return res.status(404).json({ error: 'No such staff member' });
    const recs = att.filter((r) => r.accountId === id && r.date >= mo.from && r.date <= mo.to).map(attView);
    res.json(Object.assign(sheet(id, mo), { y: mo.y, m: mo.m, records: recs, grace: settings.grace, shifts: settings.shifts }));
  });
  app.get('/api/hr/attendance/sheet.csv', anyStaff, (req, res) => {
    const a = req.acct, mo = bsMonth(req.query.month, today()), m = manager(a);
    let lines;
    if (m && req.query.all) {
      lines = [['Name', 'Department', 'Present', 'Late', 'Late minutes', 'Absent', 'Leave', 'Holiday', 'Off'].map(csvCell).join(',')];
      people().map((p) => sheet(p.id, mo)).sort(byName).forEach((s) => lines.push([s.name, s.department, s.totals.present, s.totals.late, s.totals.lateMinutes, s.totals.absent, s.totals.leave, s.totals.holiday, s.totals.off].map(csvCell).join(',')));
    } else {
      const id = m && req.query.account ? String(req.query.account) : a.id;
      if (!m && req.query.account && req.query.account !== a.id) return res.status(403).json({ error: 'You can see only your own attendance.' });
      const s = sheet(id, mo);
      lines = [['Date (BS)', 'Date (AD)', 'Day', 'Shift', 'In', 'Out', 'On site', 'Status', 'Late (min)', 'Holiday', 'Leave', 'Corrected'].map(csvCell).join(',')];
      s.rows.forEach((r) => lines.push([`${mo.key}-${String(r.bs).padStart(2, '0')}`, r.date, r.dow, r.shift, r.in, r.out, r.site == null ? '' : r.site ? 'yes' : 'no', r.status, r.late || '', r.holiday, r.leave, r.fixed ? 'yes' : ''].map(csvCell).join(',')));
    }
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="attendance-${mo.key}${req.query.all ? '-all' : ''}.csv"`);
    res.send(`﻿${lines.join('\r\n')}\r\n`);
  });
  app.get('/api/hr/attendance/settings', mgr, (req, res) => res.json({ ips: settings.ips, yourIp: ipOf(req), grace: settings.grace }));
  app.post('/api/hr/attendance/settings', mgr, (req, res) => {
    if (!acc.seesAll(req.acct)) return res.status(403).json({ error: 'Only the Director registers the hospital IP addresses' });
    const b = req.body || {};
    if (Array.isArray(b.ips)) {
      const ips = [...new Set(b.ips.map((x) => clean(x, 45)).filter(Boolean))];
      if (ips.length > 10 || ips.some((x) => !/^[0-9a-fA-F:.]{3,45}$/.test(x))) return res.status(400).json({ error: 'Check the IP addresses (up to 10)' });
      settings.ips = ips;
    }
    save.settings(); audit(who(req), 'attendance-ips', settings.ips.join(' '));
    res.json({ ok: true, ips: settings.ips });
  });

  return { dutyOn, sheet: (id, month) => sheet(id, bsMonth(month, today())), fyOf, leaveDays, LEAVE_TYPES };
}

module.exports = { mount, fyOf, fyRange, leaveDays, doctorWorks, weekStart, LEAVE_TYPES };
