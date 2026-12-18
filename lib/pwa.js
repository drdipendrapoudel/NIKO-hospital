// Install as an app (Phase 7, feature "pwa"): the web app manifest, the app icons and the service worker.
// - Icons are made from public/img/logo.png when first asked for (a tiny PNG decoder / encoder and a box-filter resize
//   in plain Node — no image library): 192 and 512 px, and a 512 px "maskable" one with the logo inside the safe zone.
// - /sw.js keeps only the static shell (styles, scripts, logo, icons, the offline page) — never /api/*, uploads,
//   PDFs, report or verification links, or anything with a signed key in the address. Pages always come from the
//   network; when there is no network the offline page is shown. Its version is the /api/version tag plus a hash of
//   the static files, so a deploy or a content change installs a new worker that clears the old cache.
// - Feature off: the manifest answers 404 (lib/features.js) and /sw.js is a worker that removes itself and its cache.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const PUB = path.join(__dirname, '..', 'public');
// ------------------------------------------------------------------ PNG
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8, w = 0, h = 0, depth = 0, type = 0, inter = 0, pal = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), kind = buf.toString('latin1', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; inter = data[12]; }
    else if (kind === 'PLTE') pal = data;
    else if (kind === 'tRNS') trns = data;
    else if (kind === 'IDAT') idat.push(data);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || inter || ![0, 2, 3, 4, 6].includes(type)) throw new Error(`PNG kind not handled (depth ${depth}, type ${type}, interlace ${inter})`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], stride = w * ch, raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[o + x - ch] : 0, b = y ? px[o - stride + x] : 0, c = x >= ch && y ? px[o - stride + x - ch] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[o + x] = v & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    let r, g, b, al = 255;
    if (type === 3) { const k = px[i]; r = pal[k * 3]; g = pal[k * 3 + 1]; b = pal[k * 3 + 2]; if (trns && k < trns.length) al = trns[k]; }
    else if (type === 2) { r = px[i * 3]; g = px[i * 3 + 1]; b = px[i * 3 + 2]; }
    else if (type === 6) { r = px[i * 4]; g = px[i * 4 + 1]; b = px[i * 4 + 2]; al = px[i * 4 + 3]; }
    else if (type === 0) { r = g = b = px[i]; }
    else { r = g = b = px[i * 2]; al = px[i * 2 + 1]; }
    rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = al;
  }
  return { w, h, rgba };
}
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const chunk = (kind, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const kd = Buffer.concat([Buffer.from(kind, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(kd)); return Buffer.concat([len, kd, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// area-average resize (premultiplied alpha), then placed on a square canvas of `size` with `pad` px each side
function resize(img, size, pad, bg) {
  const inner = size - 2 * pad, out = Buffer.alloc(size * size * 4);
  if (bg) for (let i = 0; i < size * size; i++) { out[i * 4] = bg[0]; out[i * 4 + 1] = bg[1]; out[i * 4 + 2] = bg[2]; out[i * 4 + 3] = 255; }
  const sx = img.w / inner, sy = img.h / inner;
  for (let y = 0; y < inner; y++) {
    for (let x = 0; x < inner; x++) {
      const x0 = x * sx, x1 = (x + 1) * sx, y0 = y * sy, y1 = (y + 1) * sy;
      let r = 0, g = 0, b = 0, a = 0, wt = 0;
      if (sx < 1) { // enlarging: bilinear between the four nearest source pixels
        const fx = Math.max(0, (x + 0.5) * sx - 0.5), fy = Math.max(0, (y + 0.5) * sy - 0.5), ix = Math.floor(fx), iy = Math.floor(fy), dx = fx - ix, dy = fy - iy;
        [[ix, iy, (1 - dx) * (1 - dy)], [ix + 1, iy, dx * (1 - dy)], [ix, iy + 1, (1 - dx) * dy], [ix + 1, iy + 1, dx * dy]].forEach(([px, py, f]) => {
          const i = (Math.min(py, img.h - 1) * img.w + Math.min(px, img.w - 1)) * 4, al = img.rgba[i + 3] / 255;
          r += img.rgba[i] * al * f; g += img.rgba[i + 1] * al * f; b += img.rgba[i + 2] * al * f; a += al * f; wt += f;
        });
      } else for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
        const fy = Math.min(yy + 1, y1) - Math.max(yy, y0);
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
          const fx = Math.min(xx + 1, x1) - Math.max(xx, x0), f = fx * fy, i = (Math.min(yy, img.h - 1) * img.w + Math.min(xx, img.w - 1)) * 4, al = img.rgba[i + 3] / 255;
          r += img.rgba[i] * al * f; g += img.rgba[i + 1] * al * f; b += img.rgba[i + 2] * al * f; a += al * f; wt += f;
        }
      }
      const o = ((y + pad) * size + x + pad) * 4, A = a / wt;
      const R = a ? r / a : 0, G = a ? g / a : 0, Bc = a ? b / a : 0;
      if (bg) { out[o] = Math.round(R * A + bg[0] * (1 - A)); out[o + 1] = Math.round(G * A + bg[1] * (1 - A)); out[o + 2] = Math.round(Bc * A + bg[2] * (1 - A)); out[o + 3] = 255; }
      else { out[o] = Math.round(R); out[o + 1] = Math.round(G); out[o + 2] = Math.round(Bc); out[o + 3] = Math.round(A * 255); }
    }
  }
  return encodePng(size, size, out);
}
const ICONS = { 'icon-192.png': [192, 0, null], 'icon-512.png': [512, 0, null], 'icon-maskable-512.png': [512, 72, [255, 255, 255]], 'apple-touch-icon.png': [180, 10, [255, 255, 255]] };
const iconCache = {};
function icon(name) {
  if (!iconCache[name]) { const [s, p, bg] = ICONS[name]; iconCache[name] = resize(decodePng(fs.readFileSync(path.join(PUB, 'img', 'logo.png'))), s, p, bg); }
  return iconCache[name];
}

// ------------------------------------------------------------------ the static shell
const SHELL = ['/offline.html', '/assets/site.css', '/assets/modern.css', '/assets/site.js', '/assets/i18n.js', '/assets/bs.js', '/assets/features.js', '/assets/pwa.js', '/img/logo.png', '/img/icon-192.png', '/img/icon-512.png'];
let buildHash = '';
function build() {
  if (buildHash) return buildHash;
  const h = crypto.createHash('sha1');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).forEach((e) => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { const s = fs.statSync(p); h.update(`${p}:${s.size}:${s.mtimeMs}`); } });
  try { walk(path.join(PUB, 'assets')); ['index.html', 'offline.html', 'counter.html', 'lab.html'].forEach((f) => { const s = fs.statSync(path.join(PUB, f)); h.update(`${f}:${s.size}:${s.mtimeMs}`); }); } catch (_) { /* a missing file only changes the hash */ }
  buildHash = h.digest('hex').slice(0, 8);
  return buildHash;
}
const SW_OFF = `// NIKO Hospital: "install as an app" is switched off — this worker removes itself.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('niko-')).map((k) => caches.delete(k))))
  .then(() => self.registration.unregister()).then(() => self.clients.matchAll()).then((cs) => cs.forEach((c) => c.postMessage({ niko: 'sw-removed' })))));
`;
function swSource(version) {
  return `// NIKO Hospital service worker — version ${version}. Generated by lib/pwa.js.
const CACHE = 'niko-shell-${version}';
const SHELL = ${JSON.stringify(SHELL)};
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('niko-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
// never touched by the worker: the API, uploads, documents, verification / report links, signed or keyed addresses
const PRIVATE = /^\\/(api|uploads|v|r|rep|report|reports|files|admin)(\\/|$)|\\.pdf$|^\\/assets\\/feature-gates\\.js$|^\\/sw\\.js$|\\.webmanifest$/i;
const KEYED = /[?&](sig|token|key|t|k|code|s)=/i;
const STATIC = /^\\/(assets|img|fonts|opd-assets)\\/|^\\/offline\\.html$/;
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || PRIVATE.test(u.pathname) || KEYED.test(u.search)) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/offline.html', { ignoreSearch: true })));
    return;
  }
  if (!STATIC.test(u.pathname)) return;
  const save = (res) => {
    if (res && res.ok && res.type === 'basic' && !/no-store|private/.test(res.headers.get('Cache-Control') || '')) {
      const copy = res.clone();
      e.waitUntil(caches.has(CACHE).then((has) => has && caches.open(CACHE).then((c) => c.put(req, copy))).catch(() => null));
    }
    return res;
  };
  // Scripts, styles and pages: the network first, the saved copy only when there is no network. A saved stylesheet
  // served beside a freshly deployed page and scripts showed the new dashboard unstyled until the next reload.
  if (/\\.(css|js|html)$/i.test(u.pathname)) {
    e.respondWith(fetch(req).then(save).catch(() => caches.match(req, { cacheName: CACHE }).then((hit) => hit || Response.error())));
    return;
  }
  // Pictures and fonts: stale-while-revalidate, the saved copy at once and a fresh one saved for next time
  // (never re-creating a removed cache)
  e.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => {
    const net = fetch(req).then(save);
    if (hit) { e.waitUntil(net.catch(() => null)); return hit; }
    return net;
  }));
});
`;
}

function mount(app, ctx) {
  const on = () => !ctx.feature || ctx.feature('pwa');
  app.get('/manifest.webmanifest', (req, res) => {
    if (!on()) return res.status(404).json({ error: 'This feature is switched off', featureOff: 'pwa' });
    const c = ctx.content ? ctx.content() : {}, h = (c && c.hospital) || {};
    const name = (h.name && (h.name.en || h.name)) || 'NIKO Hospital';
    res.set('Cache-Control', 'no-cache');
    res.type('application/manifest+json').send(JSON.stringify({
      id: '/', name, short_name: 'NIKO Hospital', description: 'NIKO Hospital, Hetauda — appointments, lab reports and staff desks.',
      start_url: '/?source=app', scope: '/', display: 'standalone', orientation: 'any', background_color: '#ffffff', theme_color: '#0e3a73', lang: 'en',
      icons: [
        { src: '/img/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/img/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/img/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
      shortcuts: [
        { name: 'Book an appointment', short_name: 'Book', url: '/#/book', icons: [{ src: '/img/icon-192.png', sizes: '192x192' }] },
        { name: 'My dashboard', short_name: 'Dashboard', url: '/#/dashboard', icons: [{ src: '/img/icon-192.png', sizes: '192x192' }] },
        { name: 'Counter desk', short_name: 'Counter', url: '/counter.html', icons: [{ src: '/img/icon-192.png', sizes: '192x192' }] },
        { name: 'Lab', short_name: 'Lab', url: '/lab.html', icons: [{ src: '/img/icon-192.png', sizes: '192x192' }] },
      ],
    }));
  });
  Object.keys(ICONS).forEach((n) => app.get(`/img/${n}`, (req, res) => {
    try { res.set('Cache-Control', 'public, max-age=604800').type('png').send(icon(n)); } catch (e) { console.error('[pwa] icon', e.message); res.status(404).end(); }
  }));
  app.get('/sw.js', (req, res) => {
    res.set({ 'Cache-Control': 'no-cache, no-store', 'Service-Worker-Allowed': '/' }).type('application/javascript');
    res.send(on() ? swSource(`${ctx.versionTag ? ctx.versionTag() : 'v'}-${build()}`) : SW_OFF);
  });
}

module.exports = { mount, decodePng, encodePng, resize, icon, SHELL };
