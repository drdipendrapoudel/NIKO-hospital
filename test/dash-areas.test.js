// The grouped dashboard's registry (public/assets/dash-areas.js) must place every dashboard tab, for every kind of
// account, in exactly one area — and every feature switch of lib/features.js in exactly one area's Settings — so a new
// tab or switch cannot silently fall outside the dashboard. Run: npm test (node --test, no extra packages).
// The dashboard scripts (portal.js, portal2–9.js, help.js) run here in a small stand-in for the browser; tabsFor() is
// the same function the dashboard draws its tabs from.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

process.env.DATA_DIR = process.env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'niko-test-'));
const R = require('../public/assets/dash-areas.js');
const PUB = path.join(__dirname, '..', 'public');

// a permissive stand-in: any property is a callable that returns the stand-in again
function loose() {
  const f = function () { return p; };
  const p = new Proxy(f, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === 'length' ? 0 : p), apply: () => p, construct: () => p, set: () => true });
  return p;
}
function browser(features) {
  const L = loose();
  const doc = new Proxy({}, { get: (t, k) => (k === 'querySelector' || k === 'getElementById' ? () => null : k === 'querySelectorAll' ? () => [] : k === 'readyState' ? 'complete' : L) });
  const win = { console, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, Promise, JSON, Math, Date, Object, Array, String, Number, RegExp, Error, encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN };
  win.window = win; win.document = doc; win.location = { hash: '#/dashboard', href: '', origin: 'http://x', pathname: '/' };
  win.navigator = { language: 'en', userAgent: 'node' }; win.localStorage = { getItem: () => null, setItem() {} }; win.sessionStorage = win.localStorage;
  win.fetch = () => new Promise(() => {}); win.addEventListener = () => {}; win.MutationObserver = function () { return { observe() {} }; };
  win.history = { replaceState() {} }; win.matchMedia = () => ({ matches: false, addEventListener() {} });
  win.NikoFeatures = { on: (id) => !features || features[id] !== false, tabOn: (k) => !features || !Object.keys(features).some((id) => features[id] === false && (gates[k] === id || gates[`${k}:staff`] === id || gates[`${k}:patient`] === id)), onChange() {}, set() {} };
  ['NikoBS', 'NikoReceipt', 'NikoClinical', 'NikoCode39', 'NikoImaging', 'NikoLis', 'NikoTypeahead', 'NIKO_I18N'].forEach((k) => { win[k] = L; });
  win.NikoDashAreas = R;
  win.NIKO_SITE = { PAGES: {}, HOME: {}, afterRender: [], lang: 'en', C: L, st: {}, S: {}, IC: {}, $: () => null, $$: () => [], esc: (s) => String(s), icon: () => '', L: (v) => (v && v.en) || v || '', T: (k) => k,
    head: () => '', secHead: () => '', today: () => '2026-12-17', parseHash: () => ({ page: 'x', id: '', q: {} }), doctors: () => [], docById: () => null, fmtDate: (d) => d, renderPage() {}, renderAll() {}, shell: () => '', img: () => '', tel: () => '', waNum: () => '' };
  return win;
}
const gates = {};
const featuresLib = require('../lib/features.js');
featuresLib.REGISTRY.forEach((f) => (f.tabs || []).forEach((x) => { gates[x] = f.id; }));
function loadDashboard(features) {
  const win = browser(features);
  const ctx = vm.createContext(win);
  const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
  const order = [...html.matchAll(/src="assets\/([^"]+\.js)"/g)].map((m) => m[1]).filter((f) => /^(dash|portal\d*|help-data|help)\.js$/.test(f) || f === 'dash.js');
  order.forEach((f) => vm.runInContext(fs.readFileSync(path.join(PUB, 'assets', f), 'utf8'), ctx, { filename: f }));
  assert.ok(win.NIKO_SITE.portal && win.NIKO_SITE.portal.tabsFor, 'portal.js exposes tabsFor');
  return win.NIKO_SITE.portal.tabsFor;
}
function acct(type, role, extra) {
  return Object.assign({ id: 'U1', email: 'x@t.np', type, staffRole: role || '', status: 'active', roles: [], opdAccess: [], labRoles: [], profile: { name: 'X' }, doctorId: role === 'doctor' ? 'D01' : '', seesAll: false, canVerify: false, reports: { custom: false } }, extra || {});
}
const ROLES = {
  director: acct('staff', 'management', { roles: ['director'], seesAll: true, canVerify: true }),
  owner: acct('staff', 'management', { roles: ['owner'], seesAll: true, canVerify: true }),
  management: acct('staff', 'management'),
  doctor: acct('staff', 'doctor'),
  nursing: acct('staff', 'nursing'),
  lab: acct('staff', 'lab', { labRoles: ['lab-admin'] }),
  pharmacy: acct('staff', 'pharmacy'),
  counter: acct('staff', 'counter'),
  radiology: acct('staff', 'radiology'),
  labclient: acct('staff', 'labclient'),
  rider: acct('staff', 'rider'),
  patient: acct('patient', ''),
  scheduler: acct('staff', 'counter', { roles: ['scheduler', 'verifier'], canVerify: true }),
  pending: acct('staff', 'nursing', { status: 'pending' }),
};

test('no tab id is named twice in the registry', () => {
  const ids = R.listed(), dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  assert.deepStrictEqual(dup, []);
});

test('every tab of every role is in exactly one area', () => {
  const tabsFor = loadDashboard(null);
  const listed = R.listed(), seen = new Set();
  for (const [name, a] of Object.entries(ROLES)) {
    const ids = tabsFor(a).map((x) => x[0]);
    assert.ok(ids.length > 1, `${name} has tabs`);
    for (const id of ids) {
      const n = listed.filter((x) => x === id).length;
      assert.strictEqual(n, 1, `tab "${id}" (${name}) must be in dash-areas.js exactly once (found ${n})`);
      seen.add(id);
    }
  }
  // the Director sees nearly every tab; the registry has no stale ids either
  const stale = listed.filter((id) => !seen.has(id));
  assert.deepStrictEqual(stale, [], `ids in dash-areas.js that no role has: ${stale.join(', ')}`);
});

test('a switched-off feature takes its tab away (and areas still cover the rest)', () => {
  const tabsFor = loadDashboard({ ward: false, er: false, ot: false });
  const ids = tabsFor(ROLES.director).map((x) => x[0]);
  ['ward', 'er', 'ot'].forEach((id) => assert.ok(!ids.includes(id), `${id} hidden`));
  ids.forEach((id) => assert.ok(R.TAB[id], `${id} placed`));
});

test('every feature switch belongs to exactly one area', () => {
  const fa = R.featureAreas(featuresLib.REGISTRY.map((f) => ({ id: f.id, group: f.group, locked: !!f.locked })));
  const missing = featuresLib.REGISTRY.filter((f) => !f.locked && !fa[f.id]).map((f) => f.id);
  assert.deepStrictEqual(missing, [], `switches with no area: ${missing.join(', ')}`);
  const named = {};
  R.AREAS.forEach((a) => (a.features || []).forEach((id) => { named[id] = (named[id] || 0) + 1; assert.ok(featuresLib.BY_ID[id], `unknown feature ${id} in ${a.id}`); }));
  Object.keys(named).forEach((id) => assert.strictEqual(named[id], 1, `${id} named by more than one area`));
});

test('settings groups and links are well formed', () => {
  R.AREAS.forEach((a) => a.settings.forEach((g) => {
    assert.ok(g.id && g.title && g.title.en && g.title.ne, `${a.id}/${g.id} title`);
    assert.strictEqual([g.tab, g.host, g.links, g.own].filter(Boolean).length, 1, `${a.id}/${g.id}: one of tab, host, links, own`);
    if (!g.tab) assert.ok(g.who, `${a.id}/${g.id} says who sees it`);
    (g.links || []).forEach((l) => assert.ok(/^(#\/dashboard\/|lab\.html#|admin\.html#|counter\.html#)/.test(l[0]), `${a.id}/${g.id} link ${l[0]}`));
  }));
});
