// Website accounts for patients and staff: email code → set password → profile.
// Staff accounts wait for the Director's approval. Roles: director, owner, verifier (checks payment receipts).
// Staff types: doctor, nursing, lab, pharmacy, management, counter (reception desk), radiology (USG / Echo).
// Phase 6: labclient (a collection centre / partner lab / corporate client of the lab portal) and rider (sample
// collection rider) — limited accounts that only reach their own desk in the lab portal; they do not count as hospital
// staff anywhere else (activeStaff(a) with no role is false for them).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const store = require('./store');
const mailer = require('./mailer');

const STAFF_ROLES = ['doctor', 'nursing', 'lab', 'pharmacy', 'management', 'counter', 'radiology', 'labclient', 'rider'];
const LIMITED_ROLES = ['labclient', 'rider'];
const LAB_ROLES = ['reception', 'phlebotomy', 'technician', 'verifier', 'lab-admin', 'rider'];
const ROLE_NAMES = { doctor: 'Doctor', nursing: 'Nursing staff', lab: 'Lab staff', pharmacy: 'Pharmacy staff', management: 'Management staff', counter: 'Counter / reception staff', radiology: 'USG / Echo staff', labclient: 'Lab client / collection centre', rider: 'Sample collection rider' };
const SESSION_DAYS = 30;
// Director-made staff accounts (and Director password resets) carry mustChangePassword: the Director knows that first
// password, so until the person sets their own every signed-in API answers 403 except these. Self sign-up never sets it.
const MUST_CHANGE_OK = ['/api/acct/me', '/api/acct/change-password', '/api/acct/logout'];
const ADMIN_AUDIT = path.join(store.DATA_DIR, 'admin-audit.log'); // shown in the Director's Activity log (source "admin")

const accounts = store.read('accounts', []);
const sessions = store.read('usessions', {}); // sha256(token) → { uid, expires }
const codes = new Map();   // email → { hash, expires, tries }
const setups = new Map();  // token → { email, expires }
const sentCodes = new Map(); // email → [timestamps] (max 5 an hour)

const now = () => new Date().toISOString();
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const normEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 160);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const clean = (s, max = 200) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, max);

function directorEmails() { return String(process.env.DIRECTOR_EMAIL || '').split(',').map(normEmail).filter(Boolean); }
function ownerEmails() { return String(process.env.OWNER_EMAIL || '').split(',').map(normEmail).filter(Boolean); }

function byId(id) { return accounts.find((a) => a.id === id); }
function byEmail(email) { email = normEmail(email); return accounts.find((a) => a.email === email); }
function save() { store.write('accounts', accounts); }
function saveSessions() { store.write('usessions', sessions); }

function has(a, role) { return !!(a && Array.isArray(a.roles) && a.roles.includes(role)); }
function isDirector(a) { return has(a, 'director'); }
function isOwner(a) { return has(a, 'owner'); }
function seesAll(a) { return isDirector(a) || isOwner(a); }
function activeStaff(a, role) { return !!(a && a.type === 'staff' && a.status === 'active' && (role ? a.staffRole === role : !LIMITED_ROLES.includes(a.staffRole))); }
function isDoctor(a) { return activeStaff(a, 'doctor') && !!a.doctorId; }
function canVerifyPayments(a) { return seesAll(a) || has(a, 'verifier'); }
// Email categories a person can switch off in Settings. Messages from the Director, consultation alerts and payment alerts always go out.
const EMAIL_CATS = { notice: 'Notices for staff groups', lab: 'Lab bookings and reports', requests: 'Requests and replies', schedule: 'Schedule and booking changes', account: 'Account and approvals' };
function wantsEmail(a, cat) { return !(a && a.prefs && a.prefs.emailOff && EMAIL_CATS[cat] && a.prefs.emailOff[cat]); }
function audit(who, action, id) { fs.appendFile(ADMIN_AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${String(id || '').replace(/[\t\n]/g, ' ')}\n`, () => {}); }
// The doctor profile is already used by another account that is not rejected or turned off.
function doctorTaken(doctorId, exceptId) { return accounts.find((x) => x.id !== exceptId && x.doctorId === doctorId && x.status !== 'rejected' && x.status !== 'disabled') || null; }
function displayName(a) { return (a && (a.profile && a.profile.name)) || (a && a.email) || ''; }

function publicView(a, extra) {
  if (!a) return null;
  return Object.assign({
    id: a.id, email: a.email, type: a.type || '', staffRole: a.staffRole || '', doctorId: a.doctorId || '', status: a.status,
    profile: a.profile || {}, roles: a.roles || [], opdAccess: a.opdAccess || [], labRoles: a.labRoles || [], createdAt: a.createdAt, lastLoginAt: a.lastLoginAt || '',
    // which kinds of report (USG, Echo, the Director's own kinds) this person may write: null = the defaults of their
    // staff type / department (lib/imaging.js), otherwise the Director's own choice ([] = none)
    reportAccess: Array.isArray(a.reportAccess) ? a.reportAccess : null,
    needsProfile: !a.type, prefs: a.prefs || {}, setupDone: !!a.setupDone, agreed: !!(a.agreement && a.agreement.at), deleteRequested: a.deleteRequested || '',
    // doctors fill in their website details before they can use the dashboard (the Director and owner are never locked out)
    mustChangePassword: !!a.mustChangePassword,
    needsSetup: a.type === 'staff' && a.staffRole === 'doctor' && !!a.doctorId && !a.setupDone && !seesAll(a),
  }, extra || {});
}

// ----------------------------------------------------------------- sessions
function cookie(req, name) {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
function startSession(res, a, prod) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions[sha(token)] = { uid: a.id, expires: Date.now() + SESSION_DAYS * 864e5 };
  a.lastLoginAt = now(); save();
  // tidy expired sessions
  for (const [k, s] of Object.entries(sessions)) if (s.expires < Date.now()) delete sessions[k];
  saveSessions();
  res.setHeader('Set-Cookie', `niko_u=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${prod ? '; Secure' : ''}`);
}
function current(req) {
  const s = sessions[sha(cookie(req, 'niko_u'))];
  if (!s || s.expires < Date.now()) return null;
  const a = byId(s.uid);
  if (!a || a.status === 'disabled') return null;
  return a;
}
// True (and the 403 is sent) while the account must first choose its own password. Every place that signs a person in
// from the cookie (need, the OPD scope, the request form) asks this.
function mustChangeRefused(req, res, a) {
  if (!a || !a.mustChangePassword || MUST_CHANGE_OK.includes(String(req.originalUrl || req.url || '').split('?')[0])) return false;
  res.status(403).json({ error: 'Please choose your own password first', mustChangePassword: true });
  return true;
}
// Every signed-in API call. State-changing calls must carry the header our own pages add.
function need(req, res, next) {
  const a = current(req);
  if (!a) return res.status(401).json({ error: 'Please sign in', login: true });
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'niko-app') return res.status(403).json({ error: 'Bad request origin' });
  if (mustChangeRefused(req, res, a)) return;
  req.acct = a;
  next();
}
function needDirector(req, res, next) { need(req, res, () => (isDirector(req.acct) ? next() : res.status(403).json({ error: 'Only the Director can do this' }))); }
function signOutEverywhere(uid) { for (const [k, s] of Object.entries(sessions)) if (s.uid === uid) delete sessions[k]; saveSessions(); }

// ---------------------------------------------------------------- routes
function mount(app, ctx) {
  const prod = ctx.prod;
  const codeLimiter = rateLimit({ windowMs: 60 * 60e3, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please try again in an hour.' } });
  // Sign-in tries: a hospital desk shares one internet address, so only WRONG tries count (a successful sign-in is not
  // counted), 10 per email per address in 15 minutes, plus a looser ceiling of 60 wrong tries per address so guessing
  // across many emails is still bounded. IPv6 addresses count per /64 network (one home or office).
  const ipKey = (req) => {
    const ip = String(req.ip || req.socket?.remoteAddress || '');
    if (!ip.includes(':') || /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) return ip.replace(/^::ffff:/i, '');
    const [head, tail] = ip.split('::'), h = head ? head.split(':') : [], t = tail !== undefined && tail ? tail.split(':') : [];
    const full = tail === undefined ? h : h.concat(Array(Math.max(0, 8 - h.length - t.length)).fill('0'), t);
    return `${full.slice(0, 4).map((x) => (x || '0').toLowerCase()).join(':')}::/64`;
  };
  const failedOnly = { windowMs: 15 * 60e3, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true };
  const loginIpLimiter = rateLimit(Object.assign({}, failedOnly, { limit: 60, keyGenerator: ipKey, message: { error: 'Too many wrong sign-in tries from this network. Try again in 15 minutes.' } }));
  const loginEmailLimiter = rateLimit(Object.assign({}, failedOnly, { limit: 10, keyGenerator: (req) => `${ipKey(req)}|${normEmail(req.body?.email) || '-'}`, message: { error: 'Too many wrong tries for this email. Try again in 15 minutes.' } }));
  const loginLimiter = [loginIpLimiter, loginEmailLimiter];

  app.post('/api/acct/code', codeLimiter, async (req, res) => {
    const email = normEmail(req.body?.email);
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address' });
    const recent = (sentCodes.get(email) || []).filter((t) => t > Date.now() - 3600e3);
    if (recent.length >= 5) return res.status(429).json({ error: 'Too many codes sent to this email. Try again in an hour.' });
    if (!mailer.configured() && prod) return res.status(503).json({ error: 'Sign-up by email is not switched on yet. Please call the hospital on 057-520223.' });
    const code = String(crypto.randomInt(100000, 1000000));
    codes.set(email, { hash: sha(code + email), expires: Date.now() + 10 * 60e3, tries: 0 });
    recent.push(Date.now()); sentCodes.set(email, recent);
    const exists = !!(byEmail(email) && byEmail(email).hash);
    const r = await mailer.send(email, `${code} is your NIKO Hospital code`,
      `Your NIKO Hospital ${exists ? 'password reset' : 'sign-up'} code is:\n\n${code}\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.`);
    if (!r.ok && mailer.configured()) return res.status(502).json({ error: 'We could not send the email just now. Please try again in a few minutes or call 057-520223.' });
    res.json({ ok: true, exists, devCode: !mailer.configured() && !prod ? code : undefined });
  });

  app.post('/api/acct/verify', loginLimiter, (req, res) => {
    const email = normEmail(req.body?.email), code = String(req.body?.code || '').replace(/\D/g, '');
    const c = codes.get(email);
    if (!c || c.expires < Date.now()) return res.status(400).json({ error: 'The code has expired. Ask for a new one.' });
    c.tries += 1;
    if (c.tries > 5) { codes.delete(email); return res.status(400).json({ error: 'Too many wrong tries. Ask for a new code.' }); }
    if (c.hash !== sha(code + email)) return res.status(400).json({ error: 'That code is not right. Check the email and try again.' });
    codes.delete(email);
    const token = crypto.randomBytes(24).toString('hex');
    setups.set(token, { email, expires: Date.now() + 30 * 60e3 });
    res.json({ ok: true, setupToken: token });
  });

  app.post('/api/acct/password', (req, res) => {
    const s = setups.get(String(req.body?.setupToken || ''));
    if (!s || s.expires < Date.now()) return res.status(400).json({ error: 'This step has expired. Please start again.' });
    const pw = String(req.body?.password || '');
    if (pw.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    setups.delete(String(req.body.setupToken));
    let a = byEmail(s.email);
    if (!a) {
      a = { id: `U${crypto.randomBytes(5).toString('hex')}`, email: s.email, createdAt: now(), status: 'new', type: '', profile: {}, roles: [], opdAccess: [] };
      accounts.push(a);
    }
    a.hash = bcrypt.hashSync(pw, 11);
    if (directorEmails().includes(a.email) && !isDirector(a)) a.roles.push('director');
    if (ownerEmails().includes(a.email) && !isOwner(a)) a.roles.push('owner');
    signOutEverywhere(a.id);
    save();
    startSession(res, a, prod);
    res.json({ ok: true, account: publicView(a) });
  });

  app.post('/api/acct/login', loginLimiter, (req, res) => {
    const a = byEmail(req.body?.email);
    if (!a || !a.hash || !bcrypt.compareSync(String(req.body?.password || ''), a.hash)) return res.status(401).json({ error: 'Wrong email or password' });
    if (a.status === 'disabled') return res.status(403).json({ error: 'This account is turned off. Please contact the hospital.' });
    startSession(res, a, prod);
    res.json({ ok: true, account: publicView(a) });
  });

  app.post('/api/acct/logout', (req, res) => {
    delete sessions[sha(cookie(req, 'niko_u'))]; saveSessions();
    res.setHeader('Set-Cookie', 'niko_u=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ ok: true });
  });

  app.get('/api/acct/me', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const a = current(req);
    if (!a) return res.json({ account: null });
    res.json({ account: publicView(a, { unread: ctx.unreadCount ? ctx.unreadCount(a) : 0, canVerify: canVerifyPayments(a), seesAll: seesAll(a), features: ctx.features ? ctx.features.map() : undefined, reports: ctx.imagingMe ? ctx.imagingMe(a) : undefined }) });
  });

  // Who the person is: patient or staff (and which staff). Doctors pick their own name from the doctor list.
  app.post('/api/acct/profile', need, (req, res) => {
    const a = req.acct, b = req.body || {};
    const p = { name: clean(b.name, 80), age: clean(b.age, 3).replace(/\D/g, ''), gender: clean(b.gender, 10), phone: clean(b.phone, 20), address: clean(b.address, 200) };
    if (p.name.length < 2) return res.status(400).json({ error: 'Enter your full name' });
    const wasType = a.type, wasRole = a.staffRole, wasDoc = a.doctorId;
    if (!a.type || b.type) {
      if (!['patient', 'staff'].includes(b.type)) return res.status(400).json({ error: 'Choose Patient or Staff' });
      // Phase 7 feature switches: new patient / staff accounts can be closed (the Director and owner are never locked out)
      if (ctx.feature && !seesAll(a) && b.type !== a.type && !ctx.feature(b.type === 'patient' ? 'signupPatient' : 'signupStaff')) return res.status(403).json({ error: b.type === 'patient' ? 'New patient accounts are not open right now. Please call the hospital.' : 'New staff accounts are not open right now. Please ask the Director.', featureOff: b.type === 'patient' ? 'signupPatient' : 'signupStaff' });
      if (b.type === 'patient' && !p.age) return res.status(400).json({ error: 'Enter your age' });
      if (b.type === 'staff') {
        if (!STAFF_ROLES.includes(b.staffRole)) return res.status(400).json({ error: 'Choose your staff type' });
        if (b.staffRole === 'doctor') {
          const docs = ctx.doctors();
          if (!docs.find((d) => d.id === b.doctorId)) return res.status(400).json({ error: 'Choose your name from the list' });
          if (doctorTaken(b.doctorId, a.id)) return res.status(409).json({ error: 'Another account already uses this doctor profile. Please contact the Director.' });
        }
      }
      a.type = b.type;
      a.staffRole = b.type === 'staff' ? b.staffRole : '';
      a.doctorId = b.type === 'staff' && b.staffRole === 'doctor' ? b.doctorId : '';
    }
    a.profile = Object.assign({}, a.profile, p);
    const changedRole = wasType !== a.type || wasRole !== a.staffRole || wasDoc !== a.doctorId;
    if (a.type === 'patient') a.status = 'active';
    else if (seesAll(a)) a.status = 'active';
    else if (changedRole || a.status === 'new' || a.status === 'rejected') a.status = 'pending';
    save();
    if (a.status === 'pending' && changedRole && ctx.notify) {
      const doc = a.doctorId ? ctx.doctors().find((d) => d.id === a.doctorId) : null;
      ctx.notify({ roles: ['director'] }, {
        title: `New staff account to approve: ${p.name}`,
        body: `${p.name} (${a.email}) signed up as ${ROLE_NAMES[a.staffRole]}${doc ? ` – ${doc.name.en}` : ''}. Approve or reject it in Dashboard → Approvals.`,
        link: '#/dashboard/approvals', kind: 'system',
      });
    }
    res.json({ ok: true, account: publicView(a) });
  });

  app.post('/api/acct/change-password', need, (req, res) => {
    const a = req.acct;
    if (!bcrypt.compareSync(String(req.body?.current || ''), a.hash)) return res.status(400).json({ error: 'Current password is wrong' });
    if (String(req.body?.next || '').length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
    if (String(req.body.next) === String(req.body.current)) return res.status(400).json({ error: 'Choose a new password that is different from the current one' });
    a.hash = bcrypt.hashSync(String(req.body.next), 11);
    if (a.mustChangePassword) {
      // the first password came from the Director: end every other session that used it, keep this one
      delete a.mustChangePassword;
      const mine = sha(cookie(req, 'niko_u'));
      for (const [k, s] of Object.entries(sessions)) if (s.uid === a.id && k !== mine) delete sessions[k];
      saveSessions();
    }
    save();
    res.json({ ok: true, account: publicView(a) });
  });

  // ------------------------------------------------ Settings (everyone)
  app.post('/api/acct/settings', need, (req, res) => {
    const a = req.acct, b = req.body || {};
    a.profile = a.profile || {}; a.prefs = a.prefs || {};
    if (b.name !== undefined) { const n = clean(b.name, 80); if (n.length < 2) return res.status(400).json({ error: 'Enter your full name' }); a.profile.name = n; }
    if (b.phone !== undefined) a.profile.phone = clean(b.phone, 20);
    if (b.lang !== undefined) a.prefs.lang = b.lang === 'ne' ? 'ne' : 'en';
    if (b.emailOff && typeof b.emailOff === 'object') { a.prefs.emailOff = {}; Object.keys(EMAIL_CATS).forEach((k) => { if (b.emailOff[k]) a.prefs.emailOff[k] = true; }); }
    save();
    res.json({ ok: true, account: publicView(a) });
  });
  // Change the sign-in email: a code goes to the new address first.
  const emailChange = new Map(); // account id → { email, hash, expires, tries }
  app.post('/api/acct/email/start', codeLimiter, need, async (req, res) => {
    const a = req.acct, email = normEmail(req.body?.email);
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address' });
    if (email === a.email) return res.status(400).json({ error: 'That is already your email' });
    if (byEmail(email)) return res.status(409).json({ error: 'Another account already uses that email' });
    if (!bcrypt.compareSync(String(req.body?.password || ''), a.hash)) return res.status(400).json({ error: 'Your password is wrong' });
    if (!mailer.configured() && prod) return res.status(503).json({ error: 'Email sending is not switched on yet.' });
    const code = String(crypto.randomInt(100000, 1000000));
    emailChange.set(a.id, { email, hash: sha(code + email), expires: Date.now() + 10 * 60e3, tries: 0 });
    await mailer.send(email, `${code} is your NIKO Hospital code`, `To use this email address for your NIKO Hospital account, enter this code:\n\n${code}\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.`);
    res.json({ ok: true, devCode: !mailer.configured() && !prod ? code : undefined });
  });
  app.post('/api/acct/email/confirm', loginLimiter, need, (req, res) => {
    const a = req.acct, c = emailChange.get(a.id), code = String(req.body?.code || '').replace(/\D/g, '');
    if (!c || c.expires < Date.now()) return res.status(400).json({ error: 'The code has expired. Ask for a new one.' });
    c.tries += 1;
    if (c.tries > 5) { emailChange.delete(a.id); return res.status(400).json({ error: 'Too many wrong tries. Ask for a new code.' }); }
    if (c.hash !== sha(code + c.email)) return res.status(400).json({ error: 'That code is not right.' });
    if (byEmail(c.email)) return res.status(409).json({ error: 'Another account already uses that email' });
    const old = a.email; a.email = c.email; emailChange.delete(a.id); save();
    mailer.send(old, 'Your NIKO Hospital email was changed', `The sign-in email of your NIKO Hospital account was changed to ${a.email}. If this was not you, call the hospital on 057-520223 at once.`);
    res.json({ ok: true, account: publicView(a) });
  });
  // Deleting an account is a request to the Director.
  app.post('/api/acct/delete-request', need, (req, res) => {
    const a = req.acct;
    if (req.body?.cancel) { a.deleteRequested = ''; save(); return res.json({ ok: true, account: publicView(a) }); }
    a.deleteRequested = now(); a.deleteReason = clean(req.body?.reason, 400); save();
    if (ctx.notify) ctx.notify({ roles: ['director'] }, { title: `Account deletion request: ${displayName(a)}`, body: `${displayName(a)} (${a.email}) asked for their account to be deleted.${a.deleteReason ? `\nReason: ${a.deleteReason}` : ''}\nOpen Dashboard → People & access to turn the account off.`, link: '#/dashboard/people' });
    res.json({ ok: true, account: publicView(a) });
  });

  // ------------------------------------------------ Director: accounts and access
  app.get('/api/acct/admin/accounts', needDirector, (req, res) => res.json(accounts.map((a) => publicView(a, ctx.imagingWho && a.type === 'staff' ? { reportWrite: ctx.imagingWho(a) } : undefined))));
  // the kinds of report a person may be given (People & access); unknown ids are dropped
  const reportKinds = (list) => { const ok = ctx.reportKindIds ? ctx.reportKindIds() : []; return [...new Set((Array.isArray(list) ? list : []).map(String).filter((k) => ok.includes(k)))]; };
  app.patch('/api/acct/admin/accounts/:id', needDirector, (req, res) => {
    const a = byId(req.params.id); if (!a) return res.status(404).json({ error: 'Not found' });
    const r = applyAdminChange(a, req.body || {}, req.acct);
    if (r.error) return res.status(400).json(r);
    res.json({ ok: true, account: publicView(a) });
  });

  // Director makes a staff account that is active at once (no sign-up, no approval). The Director chooses the first
  // password; the person must replace it at first sign-in (mustChangePassword). Director / owner roles are never given here.
  const STATE_NAMES = { new: 'sign-up not finished', pending: 'waiting for approval', active: 'active', rejected: 'rejected', disabled: 'turned off' };
  const directorLimiter = () => rateLimit({ windowMs: 60 * 60e3, limit: 40, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => `acct:${req.acct.id}`, message: { error: 'Too many account changes in an hour. Please wait a little.' } });
  const createLimiter = directorLimiter(), resetLimiter = directorLimiter();
  function badPassword(pw, a) {
    if (pw.length < 8) return 'Password must be at least 8 characters';
    if (pw.length > 72) return 'Password must be at most 72 characters';
    const low = pw.trim().toLowerCase();
    if (low === String(a.email || '').toLowerCase() || low === String((a.profile && a.profile.name) || '').trim().toLowerCase()) return 'The password must not be the same as the email or the name';
    return '';
  }
  function signInPage(a) { return `${ctx.siteUrl() || ''}${['lab', 'labclient', 'rider'].includes(a.staffRole) ? '/lab.html' : a.staffRole === 'counter' ? '/counter.html' : '/#/login'}`; }
  app.post('/api/acct/admin/accounts', needDirector, createLimiter, (req, res) => {
    const b = req.body || {}, email = normEmail(b.email), name = clean(b.name, 80), staffRole = String(b.staffRole || ''), pw = String(b.password ?? '');
    if (name.length < 2) return res.status(400).json({ error: 'Enter the full name' });
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address' });
    const old = byEmail(email);
    if (old) return res.status(409).json({ error: `An account with this email already exists (${STATE_NAMES[old.status] || old.status}). Find it in the list and change it there.`, existingStatus: old.status });
    if (!STAFF_ROLES.includes(staffRole)) return res.status(400).json({ error: 'Choose the staff type' });
    let doctorId = '';
    if (staffRole === 'doctor') {
      doctorId = clean(b.doctorId, 40);
      if (!doctorId || !ctx.doctors().find((d) => d.id === doctorId)) return res.status(400).json({ error: 'Choose the doctor from the list' });
      if (doctorTaken(doctorId, '')) return res.status(409).json({ error: 'Another account already uses this doctor profile.' });
    }
    const a = { id: `U${crypto.randomBytes(5).toString('hex')}`, email, hash: '', createdAt: now(), createdBy: req.acct.id, status: 'active', type: 'staff', staffRole, doctorId, profile: { name, phone: clean(b.phone, 20) }, roles: [], opdAccess: [] };
    const bad = badPassword(pw, a); if (bad) return res.status(400).json({ error: bad });
    a.roles = [...new Set((Array.isArray(b.roles) ? b.roles : []).filter((r) => ['verifier', 'scheduler'].includes(r)))];
    if (staffRole === 'lab' && Array.isArray(b.labRoles)) a.labRoles = [...new Set(b.labRoles.filter((r) => LAB_ROLES.includes(r)))];
    if (Array.isArray(b.reportAccess) && !LIMITED_ROLES.includes(staffRole)) a.reportAccess = reportKinds(b.reportAccess);
    a.mustChangePassword = true;
    a.hash = bcrypt.hashSync(pw, 11);
    accounts.push(a); save();
    audit(req.acct.email, 'staff-account-create', `${a.email} ${a.id} ${staffRole}${doctorId ? ` doctor:${doctorId}` : ''}${a.roles.length ? ` roles:${a.roles.join(',')}` : ''}${a.reportAccess ? ` reports:${a.reportAccess.join(',') || 'none'}` : ''}`);
    if (mailer.configured()) {
      mailer.send(a.email, 'Your NIKO Hospital staff account', `${name}, the Director has made a NIKO Hospital staff account for you (${ROLE_NAMES[staffRole]}).\n\nSign in with this email address: ${a.email}\nThe Director will give you the first password. When you sign in for the first time you will choose your own password.`,
        { link: ctx.siteUrl() ? { text: 'Sign in', url: signInPage(a) } : null }).catch(() => {});
    }
    res.json({ ok: true, account: publicView(a) });
  });
  // Director sets a new password for a staff member (forgotten password): signs them out everywhere, and they must
  // choose their own again. Not for other Directors / owners; the Director's own password is changed in Settings.
  app.post('/api/acct/admin/accounts/:id/password', needDirector, resetLimiter, (req, res) => {
    const a = byId(req.params.id); if (!a) return res.status(404).json({ error: 'Not found' });
    if (a.id === req.acct.id) return res.status(400).json({ error: 'Change your own password in Dashboard → Settings.', ownAccount: true });
    if (seesAll(a)) return res.status(403).json({ error: 'The password of a Director or owner cannot be set here. They change it in their own Settings or with “Forgot password”.' });
    if (a.type !== 'staff') return res.status(400).json({ error: 'Only staff accounts. Patients reset their password with “Forgot password” on the sign-in page.' });
    const pw = String(req.body?.password ?? ''), bad = badPassword(pw, a);
    if (bad) return res.status(400).json({ error: bad });
    a.hash = bcrypt.hashSync(pw, 11); a.mustChangePassword = true; save();
    signOutEverywhere(a.id);
    audit(req.acct.email, 'staff-password-reset', `${a.email} ${a.id} ${a.staffRole || ''}`);
    if (mailer.configured()) mailer.send(a.email, 'Your NIKO Hospital password was reset', `The Director set a new password for your NIKO Hospital account (${a.email}). The Director will give it to you; at your next sign-in you will choose your own password.\n\nIf you did not ask for this, call the hospital on 057-520223.`).catch(() => {});
    res.json({ ok: true, account: publicView(a) });
  });

  function applyAdminChange(a, b, by) {
    const before = a.status;
    if (b.status && ['active', 'pending', 'rejected', 'disabled'].includes(b.status)) {
      if (by && a.id === by.id && b.status !== 'active') return { error: 'You cannot turn off your own account' };
      a.status = b.status;
      if (b.status === 'disabled') signOutEverywhere(a.id);
    }
    if (Array.isArray(b.roles)) {
      const roles = b.roles.filter((r) => ['director', 'owner', 'verifier', 'scheduler'].includes(r));
      if (by && a.id === by.id && !roles.includes('director')) return { error: 'You cannot remove your own Director role' };
      a.roles = roles;
    }
    if (Array.isArray(b.opdAccess)) a.opdAccess = b.opdAccess.map((x) => clean(x, 40)).filter(Boolean);
    if (Array.isArray(b.labRoles)) a.labRoles = [...new Set(b.labRoles.filter((r) => LAB_ROLES.includes(r)))];
    if (b.staffRole !== undefined && (b.staffRole === '' || STAFF_ROLES.includes(b.staffRole))) { a.staffRole = b.staffRole; if (b.staffRole) a.type = 'staff'; }
    if (b.doctorId !== undefined) a.doctorId = clean(b.doctorId, 40);
    // reports this person may write: null = back to the defaults, an array = the Director's choice
    if (b.reportAccess !== undefined && (b.reportAccess === null || Array.isArray(b.reportAccess))) {
      const was = Array.isArray(a.reportAccess) ? a.reportAccess.join(',') || 'none' : 'defaults';
      if (b.reportAccess === null) delete a.reportAccess; else a.reportAccess = reportKinds(b.reportAccess);
      const now2 = Array.isArray(a.reportAccess) ? a.reportAccess.join(',') || 'none' : 'defaults';
      if (was !== now2) audit(by ? by.email : 'admin panel', 'report-access', `${a.email} ${a.id} ${was} → ${now2}`);
    }
    save();
    if (before !== a.status && (a.status === 'active' || a.status === 'rejected') && a.type === 'staff') {
      mailer.send(a.email, a.status === 'active' ? 'Your NIKO Hospital staff account is approved' : 'Your NIKO Hospital staff account',
        a.status === 'active' ? 'Your staff account has been approved. You can now use your dashboard.' : 'Your staff account request was not approved. Please contact the hospital management.',
        { link: ctx.siteUrl() ? { text: 'Open my dashboard', url: `${ctx.siteUrl()}/#/dashboard` } : null });
    }
    return { ok: true };
  }

  // The admin panel (username login) can also manage accounts, so the first Director can be set up there.
  // (username admin login only: ctx.adminAuthUser — a Director signed in on the website uses People & access instead)
  app.get('/api/admin/accounts', ctx.adminAuthUser || ctx.adminAuth, (req, res) => res.json(accounts.map((a) => publicView(a))));
  // Create an account directly (e.g. the Director's own, before email sending is set up).
  app.post('/api/admin/accounts', ctx.adminAuthUser || ctx.adminAuth, (req, res) => {
    const b = req.body || {}, email = normEmail(b.email);
    if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email' });
    if (byEmail(email)) return res.status(409).json({ error: 'An account with this email already exists' });
    if (String(b.password || '').length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    const roles = (Array.isArray(b.roles) ? b.roles : []).filter((r) => ['director', 'owner', 'verifier', 'scheduler'].includes(r));
    const a = { id: `U${crypto.randomBytes(5).toString('hex')}`, email, hash: bcrypt.hashSync(String(b.password), 11), createdAt: now(), status: roles.length ? 'active' : 'new', type: '', profile: { name: clean(b.name, 80) }, roles, opdAccess: [] };
    accounts.push(a); save();
    res.json({ ok: true, account: publicView(a) });
  });
  app.patch('/api/admin/accounts/:id', ctx.adminAuthUser || ctx.adminAuth, (req, res) => {
    const a = byId(req.params.id); if (!a) return res.status(404).json({ error: 'Not found' });
    const r = applyAdminChange(a, req.body || {}, null);
    if (r.error) return res.status(400).json(r);
    res.json({ ok: true, account: publicView(a) });
  });
}

module.exports = {
  mount, need, needDirector, current, mustChangeRefused, startSession, byId, byEmail, all: () => accounts, save, publicView, displayName,
  isDirector, isOwner, seesAll, activeStaff, isDoctor, canVerifyPayments, has, STAFF_ROLES, ROLE_NAMES, EMAIL_CATS, wantsEmail, LIMITED_ROLES, LAB_ROLES,
};
