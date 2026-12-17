// Director's backup and activity log. No extra packages: a small tar writer (POSIX ustar: 512-byte headers with
// checksums, names over 100 bytes split into the prefix field, the rest skipped and listed in the manifest) piped
// through Node's own gzip.
// The archive holds every data file of DATA_DIR (JSON stores, history, audit logs) except the sign-in sessions
// (usessions.json), temporary files and the snapshots themselves; the doctors' OPD folders; and a LIST (name, size,
// date) of the private files (receipts, report PDFs) — not the files, and not the website photos (uploads).
// It contains personal data and password hashes (needed to restore): the Director must keep it safe.
// store.js writes each file to a temporary name and renames it, so a file read whole is always one consistent version.
// Daily snapshot after 02:00 Nepal time: <DATA_DIR>/backups/niko-YYYY-MM-DD.tar.gz, the last 7 kept. Files are read
// one at a time with async I/O and the timer is unref'd, so the server keeps answering while it runs.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const rateLimit = require('express-rate-limit');
const store = require('./store');
const acc = require('./accounts');

const DATA_DIR = path.resolve(store.DATA_DIR);
const SNAP_DIR = path.join(DATA_DIR, 'backups');
const AUDIT = path.join(DATA_DIR, 'admin-audit.log');
const KEEP = 7;
const SKIP_FILE = /^(usessions\.json|\.env.*)$|\.tmp$/;
const now = () => new Date().toISOString();
const npNow = () => new Date(Date.now() + 345 * 60e3);
function audit(who, action, id) { fs.appendFile(AUDIT, `${now()}\t${String(who || '-').replace(/\s+/g, ' ')}\t${action}\t${id || ''}\n`, () => {}); }

// ------------------------------------------------------------------ tar
function octal(n, len) { return `${n.toString(8).padStart(len - 1, '0')}\0`; }
// ustar name/prefix: a name up to 100 bytes fits as it is; a longer one is split at a "/" into prefix (≤155) + name (≤100).
function splitName(name) {
  if (Buffer.byteLength(name) <= 100) return { name, prefix: '' };
  for (let i = name.length - 1; i > 0; i--) {
    if (name[i] !== '/') continue;
    const prefix = name.slice(0, i), rest = name.slice(i + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100 && rest) return { name: rest, prefix };
  }
  return null;
}
function header(name, size, mtime, type) {
  const sp = splitName(name);
  if (!sp) return null;
  const h = Buffer.alloc(512, 0);
  h.write(sp.name, 0, 100, 'utf8');
  h.write(type === '5' ? '0000755\0' : '0000644\0', 100, 8, 'ascii');
  h.write(octal(0, 8), 108, 8, 'ascii'); h.write(octal(0, 8), 116, 8, 'ascii');
  h.write(octal(size, 12), 124, 12, 'ascii');
  h.write(octal(Math.floor(mtime / 1000), 12), 136, 12, 'ascii');
  h.write('        ', 148, 8, 'ascii'); // checksum field counts as spaces while summing
  h.write(type || '0', 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii'); h.write('00', 263, 2, 'ascii');
  h.write('niko', 265, 32, 'ascii'); h.write('niko', 297, 32, 'ascii');
  h.write(sp.prefix, 345, 155, 'utf8');
  let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return h;
}

// Every file to put in, as { abs, name } (name inside the archive), plus the manifest notes.
function walk(dir, base, skipDirs, out) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  list.sort((a, b) => a.name.localeCompare(b.name)).forEach((d) => {
    const abs = path.join(dir, d.name);
    if (d.isDirectory()) { if (!skipDirs.some((s) => path.resolve(abs) === s)) walk(abs, `${base}${d.name}/`, skipDirs, out); }
    else if (d.isFile() && !SKIP_FILE.test(d.name)) out.push({ abs, name: `${base}${d.name}` });
  });
  return out;
}
function plan(ctx) {
  const dirs = { opd: ctx.opdDir && path.resolve(ctx.opdDir), priv: ctx.privateDir && path.resolve(ctx.privateDir), up: ctx.uploadDir && path.resolve(ctx.uploadDir) };
  const skip = [SNAP_DIR, dirs.opd, dirs.priv, dirs.up].filter(Boolean);
  const files = walk(DATA_DIR, 'db/', skip, []);
  if (dirs.opd && fs.existsSync(dirs.opd)) walk(dirs.opd, 'opd/', [], files);
  const priv = dirs.priv ? walk(dirs.priv, '', [], []).map((f) => { try { const st = fs.statSync(f.abs); return `${f.name}\t${st.size}\t${st.mtime.toISOString()}`; } catch (_) { return null; } }).filter(Boolean) : [];
  return { files, priv };
}
// Write the archive to a writable stream (gzip on the way). Resolves with what went in.
async function writeArchive(ctx, out, label) {
  const top = `niko-backup-${label}/`;
  const { files, priv } = plan(ctx);
  const gz = zlib.createGzip({ level: 6 });
  gz.pipe(out);
  const put = (buf) => new Promise((resolve) => { if (gz.write(buf)) resolve(); else gz.once('drain', resolve); });
  const done = new Promise((resolve, reject) => { out.on('finish', resolve); out.on('close', resolve); out.on('error', reject); gz.on('error', reject); });
  const skipped = [], put0 = [];
  async function entry(name, data, mtime) {
    const h = header(top + name, data.length, mtime || Date.now(), '0');
    if (!h) { skipped.push(name); return; }
    await put(h); if (data.length) await put(data);
    const pad = (512 - (data.length % 512)) % 512; if (pad) await put(Buffer.alloc(pad));
    put0.push({ name, size: data.length });
  }
  for (const f of files) {
    let data, st;
    try { st = await fs.promises.stat(f.abs); data = await fs.promises.readFile(f.abs); } catch (_) { continue; } // gone since the listing
    await entry(f.name, data, st.mtimeMs);
  }
  await entry('private-files.txt', Buffer.from(`# Private files (payment receipts, uploaded reports) — listed only, not included.\n# name\tbytes\tmodified\n${priv.join('\n')}\n`));
  const manifest = [`NIKO Hospital backup ${now()}`, '', 'Contains personal and medical data and password hashes. Keep it safe; never share it.',
    'db/   every data file of the website (JSON stores, history, audit logs); sign-in sessions are left out',
    'opd/  the doctors\' OPD cards', 'private-files.txt  list of private files (not included); website photos (uploads) not included', '',
    `${put0.length} files, ${put0.reduce((s, x) => s + x.size, 0)} bytes.`].concat(skipped.length ? ['', 'Skipped (name too long for tar):', ...skipped] : []).join('\n');
  await entry('MANIFEST.txt', Buffer.from(`${manifest}\n`));
  await put(Buffer.alloc(1024)); // two empty blocks end the archive
  gz.end();
  await done;
  return { files: put0.length, skipped };
}

function snapName(day) { return `niko-${day}.tar.gz`; }
function listSnaps() {
  try { return fs.readdirSync(SNAP_DIR).filter((f) => /^niko-\d{4}-\d{2}-\d{2}\.tar\.gz$/.test(f)).sort().reverse().map((f) => { const st = fs.statSync(path.join(SNAP_DIR, f)); return { name: f, size: st.size, at: st.mtime.toISOString() }; }); } catch (_) { return []; }
}
let running = null;
function snapshot(ctx, force) {
  if (running) return running;
  const day = npNow().toISOString().slice(0, 10), file = path.join(SNAP_DIR, snapName(day));
  if (!force && fs.existsSync(file)) return Promise.resolve(null);
  fs.mkdirSync(SNAP_DIR, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  running = writeArchive(ctx, fs.createWriteStream(tmp), day)
    .then((r) => fs.promises.rename(tmp, file).then(() => r))
    .then((r) => { listSnaps().slice(KEEP).forEach((s) => { try { fs.unlinkSync(path.join(SNAP_DIR, s.name)); } catch (_) { /* ignore */ } }); audit('system', 'snapshot', `${snapName(day)} ${r.files} files`); return r; })
    .catch((e) => { console.error('[backup] snapshot failed', e.message); try { fs.unlinkSync(tmp); } catch (_) { /* ignore */ } return null; })
    .finally(() => { running = null; });
  return running;
}

// --------------------------------------------------------- activity log
const LOGS = { counter: 'counter-audit.log', billing: 'billing-audit.log', pharmacy: 'pharmacy-audit.log', ipd: 'ipd-audit.log', er: 'er-audit.log', admin: 'admin-audit.log', lab: 'lis-audit.log', features: 'features-audit.log', share: 'share-audit.log', hr: 'hr-audit.log', ot: 'ot-audit.log', certificates: 'cert-audit.log', queue: 'queue-audit.log', passkeys: 'passkey-audit.log', reports: 'imaging-audit.log' };
const TAIL = 256 * 1024;
async function tail(file, max) {
  let fh;
  try {
    fh = await fs.promises.open(file, 'r');
    const size = (await fh.stat()).size, len = Math.min(size, max), buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    if (size > len) lines.shift(); // started in the middle of a line
    return lines.filter(Boolean);
  } catch (_) { return []; } finally { if (fh) await fh.close(); }
}

function mount(app, ctx) {
  const boss = (req, res, next) => { res.set('Cache-Control', 'private, no-store'); acc.need(req, res, () => (acc.seesAll(req.acct) ? next() : res.status(403).json({ error: 'Only the Director or owner can do this.' }))); };
  const limiter = rateLimit({ windowMs: 60 * 60e3, limit: 6, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many backups in an hour. Try again later.' } });
  app.get('/api/admin2/backup', limiter, boss, (req, res) => {
    const label = npNow().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    audit(req.acct.email, 'backup-download', label);
    res.set('Content-Type', 'application/gzip');
    res.set('Content-Disposition', `attachment; filename="niko-backup-${label}.tar.gz"`);
    writeArchive(ctx, res, label).catch((e) => { console.error('[backup]', e.message); res.destroy(e); });
  });
  app.get('/api/admin2/backups', boss, (req, res) => res.json({ list: listSnaps(), keep: KEEP, running: !!running }));
  app.post('/api/admin2/backups/run', limiter, boss, (req, res) => {
    audit(req.acct.email, 'snapshot-now', '');
    snapshot(ctx, true).then((r) => (r ? res.json({ ok: true, files: r.files, list: listSnaps() }) : res.status(500).json({ error: 'The snapshot could not be written (see the server log)' })));
  });
  app.get('/api/admin2/backups/:name', limiter, boss, (req, res) => {
    const name = String(req.params.name);
    if (!/^niko-\d{4}-\d{2}-\d{2}\.tar\.gz$/.test(name) || !fs.existsSync(path.join(SNAP_DIR, name))) return res.status(404).json({ error: 'Not found' });
    audit(req.acct.email, 'snapshot-download', name);
    res.download(path.join(SNAP_DIR, name), name);
  });
  // Merged, newest first: the desk, billing, pharmacy, ward, Emergency and admin logs and every doctor's OPD log.
  app.get('/api/admin2/audit', boss, async (req, res) => {
    const src = String(req.query.source || ''), q = String(req.query.q || '').toLowerCase().trim(), limit = Math.min(Math.max(Number(req.query.limit) || 300, 1), 1000);
    const files = Object.keys(LOGS).map((k) => ({ source: k, file: path.join(DATA_DIR, LOGS[k]) }));
    const opdDir = ctx.opdDir && path.resolve(ctx.opdDir);
    let doctors = [];
    try { doctors = fs.readdirSync(opdDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (_) { /* no OPD yet */ }
    doctors.forEach((id) => files.push({ source: `opd:${id}`, file: path.join(opdDir, id, 'audit.log') }));
    const names = {}; (ctx.doctors() || []).forEach((d) => { names[d.id] = d.name && d.name.en; });
    const pick = files.filter((f) => !src || f.source === src || (src === 'opd' && f.source.startsWith('opd:')));
    const rows = [];
    for (const f of pick) {
      (await tail(f.file, TAIL)).forEach((l) => {
        const [at, who, action, id] = l.split('\t');
        if (!at || Number.isNaN(Date.parse(at))) return;
        const r = { at, who: who || '', action: action || '', id: id || '', source: f.source, sourceName: f.source.startsWith('opd:') ? `OPD ${names[f.source.slice(4)] || f.source.slice(4)}` : f.source };
        if (q && !`${r.who} ${r.action} ${r.id}`.toLowerCase().includes(q)) return;
        rows.push(r);
      });
    }
    rows.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
    res.json({ rows: rows.slice(0, limit), total: rows.length, sources: Object.keys(LOGS).concat(doctors.map((d) => `opd:${d}`)).map((s) => ({ id: s, name: s.startsWith('opd:') ? `OPD ${names[s.slice(4)] || s.slice(4)}` : s })) });
  });

  // daily snapshot after 02:00 Nepal time; checked every 15 minutes
  const tick = () => { if (npNow().getUTCHours() >= 2) snapshot(ctx, false); };
  setTimeout(tick, 60e3).unref();
  setInterval(tick, 15 * 60e3).unref();
  return { writeArchive: (out, label) => writeArchive(ctx, out, label), snapshot: (force) => snapshot(ctx, force), listSnaps };
}

module.exports = { mount, header, splitName, writeArchive };
