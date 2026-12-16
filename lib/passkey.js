// Passkeys (WebAuthn) for staff sign-in — fingerprint / face on the phone or laptop (Phase 7, feature "passkeys").
// Node core crypto only: a small CBOR reader, COSE keys ES256 (-7) and RS256 (-257), attestation "none" (the
// attestation statement is not trusted or kept). Store `passkeys` (new): [{ id (credential id, base64url), accountId,
// name, jwk, alg, signCount, createdAt, lastUsedAt, uv }]. The password keeps working; passkeys are an extra way in.
// Checks on every ceremony: the challenge (ours, unused, not expired — kept in memory for 5 minutes, used once),
// type, origin (this host), rpIdHash (sha256 of the RP ID), user present + user verified flags, the signature, and the
// signature counter (a counter that goes back means a cloned key: refused).
// RP ID comes from the host: nikoaspatal.com.np (and its www.) in production, localhost when testing.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const store = require('./store');
const acc = require('./accounts');

const AUDIT = path.join(store.DATA_DIR, 'passkey-audit.log');
const RP_IDS = ['nikoaspatal.com.np', 'localhost'];
const TTL = 5 * 60e3;
const now = () => new Date().toISOString();
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const clean = (s, max = 60) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }

// ---------------------------------------------------------------- CBOR (the subset WebAuthn uses)
function cbor(buf, pos = 0) {
  function len(ai) {
    if (ai < 24) return ai;
    if (ai === 24) { const v = buf.readUInt8(pos); pos += 1; return v; }
    if (ai === 25) { const v = buf.readUInt16BE(pos); pos += 2; return v; }
    if (ai === 26) { const v = buf.readUInt32BE(pos); pos += 4; return v; }
    if (ai === 27) { const v = Number(buf.readBigUInt64BE(pos)); pos += 8; return v; }
    throw new Error('CBOR: indefinite lengths are not used by WebAuthn');
  }
  function item(depth) {
    if (depth > 16) throw new Error('CBOR: too deep');
    if (pos >= buf.length) throw new Error('CBOR: short');
    const b = buf.readUInt8(pos++), mt = b >> 5, ai = b & 31;
    if (mt === 7) { if (ai === 20) return false; if (ai === 21) return true; if (ai === 22 || ai === 23) return null; throw new Error('CBOR: unsupported simple/float'); }
    const n = len(ai);
    if (mt === 0) return n;
    if (mt === 1) return -1 - n;
    if (mt === 2 || mt === 3) { if (pos + n > buf.length) throw new Error('CBOR: short'); const s = buf.subarray(pos, pos + n); pos += n; return mt === 2 ? Buffer.from(s) : s.toString('utf8'); }
    if (mt === 4) { if (n > 1000) throw new Error('CBOR: too long'); const a = []; for (let i = 0; i < n; i++) a.push(item(depth + 1)); return a; }
    if (mt === 5) { if (n > 1000) throw new Error('CBOR: too long'); const m = new Map(); for (let i = 0; i < n; i++) { const k = item(depth + 1); m.set(k, item(depth + 1)); } return m; }
    throw new Error('CBOR: tags are not used');
  }
  const value = item(0);
  return { value, end: pos };
}

// COSE public key → JWK (ES256 on P-256, RS256)
function coseToJwk(m) {
  const kty = m.get(1), alg = m.get(3);
  if (kty === 2 && alg === -7 && m.get(-1) === 1) {
    const x = m.get(-2), y = m.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) throw new Error('Bad EC key');
    return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: b64u(x), y: b64u(y) } };
  }
  if (kty === 3 && alg === -257) {
    const n = m.get(-1), e = m.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e) || n.length < 256) throw new Error('Bad RSA key');
    return { alg: -257, jwk: { kty: 'RSA', n: b64u(n), e: b64u(e) } };
  }
  throw new Error('This passkey type is not supported (ES256 or RS256 only)');
}

function parseAuthData(ad) {
  if (!Buffer.isBuffer(ad) || ad.length < 37) throw new Error('Bad authenticator data');
  const o = { rpIdHash: ad.subarray(0, 32), flags: ad[32], signCount: ad.readUInt32BE(33) };
  o.up = !!(o.flags & 0x01); o.uv = !!(o.flags & 0x04); o.at = !!(o.flags & 0x40);
  if (o.at) {
    if (ad.length < 55) throw new Error('Bad authenticator data');
    const l = ad.readUInt16BE(53);
    if (l < 16 || l > 1023 || ad.length < 55 + l) throw new Error('Bad credential id');
    o.credId = Buffer.from(ad.subarray(55, 55 + l));
    const k = cbor(ad, 55 + l);
    if (!(k.value instanceof Map)) throw new Error('Bad credential key');
    o.cose = k.value;
  }
  return o;
}

function verifySig(cred, data, sig) {
  const key = crypto.createPublicKey({ key: cred.jwk, format: 'jwk' });
  if (cred.alg === -7) return crypto.verify('sha256', data, { key, dsaEncoding: 'der' }, sig);
  if (cred.alg === -257) return crypto.verify('sha256', data, { key, padding: crypto.constants.RSA_PKCS1_PADDING }, sig);
  return false;
}

function mount(app, ctx) {
  const creds = store.read('passkeys', []);
  const save = () => store.write('passkeys', creds);
  const challenges = new Map(); // b64u challenge → { kind, accountId, rpId, origin, exp }
  const limiter = rateLimit({ windowMs: 15 * 60e3, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many tries. Please wait a few minutes.' } });
  // who may keep passkeys: active hospital staff (not the client-centre / rider desk accounts), the Director and owner
  const allowed = (a) => acc.seesAll(a) || acc.activeStaff(a);
  const staff = (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (allowed(req.acct) ? next() : res.status(403).json({ error: 'Passkeys are for hospital staff accounts.' }))); };

  function rp(req) {
    const host = String(req.hostname || '').toLowerCase();
    const id = RP_IDS.find((r) => host === r || host.endsWith(`.${r}`));
    if (!id) return null;
    return { id, origin: `${req.protocol}://${req.get('host')}` };
  }
  function newChallenge(kind, r, accountId) {
    const t = Date.now();
    for (const [k, c] of challenges) if (c.exp < t) challenges.delete(k);
    if (challenges.size > 5000) challenges.delete(challenges.keys().next().value);
    const ch = b64u(crypto.randomBytes(32));
    challenges.set(ch, { kind, accountId: accountId || '', rpId: r.id, origin: r.origin, exp: t + TTL });
    return ch;
  }
  // clientDataJSON checks shared by both ceremonies; the challenge is used up here, whatever happens next
  function checkClient(req, kind, cdjB64) {
    const r = rp(req);
    if (!r) return { error: 'Passkeys work only on the hospital website address.' };
    let cd; const raw = unb64u(cdjB64);
    try { cd = JSON.parse(raw.toString('utf8')); } catch (_) { return { error: 'Bad passkey reply' }; }
    if (cd.type !== (kind === 'reg' ? 'webauthn.create' : 'webauthn.get')) return { error: 'Bad passkey reply (type)' };
    const c = challenges.get(String(cd.challenge || ''));
    if (!c) return { error: 'This sign-in request has expired or was already used. Please try again.' };
    challenges.delete(String(cd.challenge));
    if (c.exp < Date.now() || c.kind !== kind) return { error: 'This sign-in request has expired. Please try again.' };
    if (cd.origin !== r.origin || cd.origin !== c.origin) return { error: 'Passkey reply from a different website' };
    if (cd.crossOrigin === true) return { error: 'Passkey reply from a different website' };
    return { rp: r, ch: c, hash: sha256(raw) };
  }
  const listView = (a) => creds.filter((c) => c.accountId === a.id).map((c) => ({ id: c.id, name: c.name, createdAt: c.createdAt, lastUsedAt: c.lastUsedAt || '' }));

  // ---- add a passkey (signed in)
  app.post('/api/acct/passkey/register/options', staff, (req, res) => {
    const r = rp(req); if (!r) return res.status(400).json({ error: 'Passkeys work only on the hospital website address.' });
    const a = req.acct;
    if (creds.filter((c) => c.accountId === a.id).length >= 10) return res.status(409).json({ error: 'Remove an old passkey first (10 at most).' });
    res.json({ publicKey: {
      challenge: newChallenge('reg', r, a.id), rp: { id: r.id, name: 'NIKO Hospital' },
      user: { id: b64u(Buffer.from(a.id)), name: a.email, displayName: acc.displayName(a) },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], timeout: TTL, attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      excludeCredentials: creds.filter((c) => c.accountId === a.id).map((c) => ({ type: 'public-key', id: c.id })),
    } });
  });
  app.post('/api/acct/passkey/register', staff, (req, res) => {
    const b = req.body || {}, a = req.acct;
    const k = checkClient(req, 'reg', b.clientDataJSON);
    if (k.error) return res.status(400).json({ error: k.error });
    if (k.ch.accountId !== a.id) return res.status(400).json({ error: 'This request was for another account' });
    let att, ad;
    try { att = cbor(unb64u(b.attestationObject)).value; if (!(att instanceof Map)) throw new Error('Bad attestation'); ad = parseAuthData(att.get('authData')); } catch (e) { return res.status(400).json({ error: `Bad passkey reply (${e.message})` }); }
    if (!sha256(Buffer.from(k.rp.id)).equals(ad.rpIdHash)) return res.status(400).json({ error: 'Passkey made for a different website' });
    if (!ad.up || !ad.uv) return res.status(400).json({ error: 'The fingerprint / face / PIN check did not happen. Please try again.' });
    if (!ad.at || !ad.credId) return res.status(400).json({ error: 'Bad passkey reply (no key)' });
    let key; try { key = coseToJwk(ad.cose); crypto.createPublicKey({ key: key.jwk, format: 'jwk' }); } catch (e) { return res.status(400).json({ error: e.message }); }
    const id = b64u(ad.credId);
    if (b.id && b.id !== id) return res.status(400).json({ error: 'Bad passkey reply (id)' });
    if (creds.some((c) => c.id === id)) return res.status(409).json({ error: 'This passkey is already saved' });
    const c = { id, accountId: a.id, name: clean(b.name) || `Passkey ${creds.filter((x) => x.accountId === a.id).length + 1}`, jwk: key.jwk, alg: key.alg, signCount: ad.signCount, createdAt: now(), fmt: String(att.get('fmt') || '').slice(0, 20) };
    creds.push(c); save(); audit(a.email, 'passkey-add', `${c.id.slice(0, 16)} ${c.name}`);
    res.json({ ok: true, passkeys: listView(a) });
  });
  // ---- list / rename / remove (signed in, own only)
  app.get('/api/acct/passkey', staff, (req, res) => res.json({ passkeys: listView(req.acct) }));
  app.post('/api/acct/passkey/:id/rename', staff, (req, res) => {
    const c = creds.find((x) => x.id === req.params.id && x.accountId === req.acct.id);
    if (!c) return res.status(404).json({ error: 'Not found' });
    const name = clean((req.body || {}).name); if (!name) return res.status(400).json({ error: 'Type a name' });
    c.name = name; save(); res.json({ ok: true, passkeys: listView(req.acct) });
  });
  app.post('/api/acct/passkey/:id/remove', staff, (req, res) => {
    const i = creds.findIndex((x) => x.id === req.params.id && x.accountId === req.acct.id);
    if (i < 0) return res.status(404).json({ error: 'Not found' });
    const [c] = creds.splice(i, 1); save(); audit(req.acct.email, 'passkey-remove', `${c.id.slice(0, 16)} ${c.name}`);
    res.json({ ok: true, passkeys: listView(req.acct) });
  });
  // ---- sign in (no session yet)
  app.post('/api/acct/passkey/login/options', limiter, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const r = rp(req); if (!r) return res.status(400).json({ error: 'Passkeys work only on the hospital website address.' });
    res.json({ publicKey: { challenge: newChallenge('get', r), rpId: r.id, timeout: TTL, userVerification: 'required', allowCredentials: [] } });
  });
  app.post('/api/acct/passkey/login', limiter, (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.get('X-Requested-With') !== 'niko-app') return res.status(403).json({ error: 'Bad request origin' });
    const b = req.body || {};
    const k = checkClient(req, 'get', b.clientDataJSON);
    if (k.error) return res.status(400).json({ error: k.error });
    const c = creds.find((x) => x.id === String(b.id || ''));
    if (!c) return res.status(401).json({ error: 'This passkey is not known here (it may have been removed). Sign in with your password.' });
    let ad; const adRaw = unb64u(b.authenticatorData);
    try { ad = parseAuthData(adRaw); } catch (e) { return res.status(400).json({ error: 'Bad passkey reply' }); }
    if (!sha256(Buffer.from(k.rp.id)).equals(ad.rpIdHash)) return res.status(401).json({ error: 'Passkey made for a different website' });
    if (!ad.up || !ad.uv) return res.status(401).json({ error: 'The fingerprint / face / PIN check did not happen. Please try again.' });
    if (b.userHandle && unb64u(b.userHandle).toString() !== c.accountId) return res.status(401).json({ error: 'Passkey does not match its account' });
    let good = false; try { good = verifySig(c, Buffer.concat([adRaw, k.hash]), unb64u(b.signature)); } catch (_) { good = false; }
    if (!good) { audit('-', 'passkey-bad-signature', c.id.slice(0, 16)); return res.status(401).json({ error: 'Passkey check failed' }); }
    if ((ad.signCount || c.signCount) && ad.signCount <= c.signCount) { audit('-', 'passkey-counter', `${c.id.slice(0, 16)} ${ad.signCount}<=${c.signCount}`); return res.status(401).json({ error: 'This passkey looks copied (its counter went back). Sign in with your password and tell the Director.' }); }
    const a = acc.byId(c.accountId);
    if (!a || a.status === 'disabled') return res.status(403).json({ error: 'This account is turned off. Please contact the hospital.' });
    if (!allowed(a)) return res.status(403).json({ error: 'Passkeys are for hospital staff accounts. Sign in with your password.' });
    c.signCount = ad.signCount; c.lastUsedAt = now(); save();
    acc.startSession(res, a, ctx.prod);
    audit(a.email, 'passkey-login', c.id.slice(0, 16));
    res.json({ ok: true, account: acc.publicView(a) });
  });
  return { count: (id) => creds.filter((c) => c.accountId === id).length };
}

module.exports = { mount, cbor, parseAuthData, coseToJwk };
