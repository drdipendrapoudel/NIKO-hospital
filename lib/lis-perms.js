// Lab portal — permission matrix (feature "labPerms"), like MediMaster's "User group permissions", but per lab role:
// the lab admin ticks, for each lab role (reception, phlebotomy, technician, verifier, lab admin), which actions it may
// do: view, enter results, approve, amend, print / send, cancel, settings, masters.
//   GET  /api/l/perms         the matrix (defaults, the lab's changes, what each role may do now) — lab admin
//   POST /api/l/perms         { matrix: { role: { action: true|false } } } — only the differences from the defaults are kept
//   POST /api/l/perms/reset   back to the defaults
// Stored in masters (M.perms = { role: { action: bool } }, only what differs from the default).
// The default matrix is exactly what the lab's role rules already allow, so with no changes nothing works differently.
// Enforcement: one gate in front of every /api/l route (lis.js permsHook) finds which action the request is; when the
// lab's matrix takes the action away from all of the person's roles, the request is refused (403); when it gives an
// action the roles would not have had, the request is let through the route's role check (req.labGrant). The
// Director / owner are never limited, and this screen itself always stays with the lab admin, so nobody is locked out.
const acc = require('./accounts');

const ACTIONS = [
  { k: 'view', label: 'See orders, results and lists' },
  { k: 'enter', label: 'Enter results' },
  { k: 'approve', label: 'Approve, hold and send back' },
  { k: 'amend', label: 'Amend an approved result' },
  { k: 'print', label: 'Print and send reports' },
  { k: 'cancel', label: 'Cancel orders and tests' },
  { k: 'settings', label: 'Change lab settings' },
  { k: 'masters', label: 'Change tests, prices and lists' },
];
const ROLES = [
  { k: 'reception', label: 'Reception' }, { k: 'phlebotomy', label: 'Sample collection' }, { k: 'technician', label: 'Technician' },
  { k: 'verifier', label: 'Verifier / pathologist' }, { k: 'lab-admin', label: 'Lab admin' },
];
// what the routes' own role rules allow today
const DEFAULTS = {
  reception: ['view', 'print', 'cancel'],
  phlebotomy: ['view', 'print'],
  technician: ['view', 'enter', 'print'],
  verifier: ['view', 'enter', 'approve', 'amend', 'print'],
  'lab-admin': ['view', 'print', 'settings', 'masters'],
};
// which action a request is (checked in this order; the first match wins; a request may also need a second action)
const ROUTES = [
  ['print', 'GET', /^\/api\/l\/orders\/[^/]+\/(pdf|labels)$/], ['print', 'GET', /^\/api\/l\/(print|combined)(\/|\.pdf|$)/], ['print', 'GET', /^\/api\/l\/register\.pdf$/], ['print', 'GET', /^\/api\/l\/print-options$/], ['print', 'POST', /^\/api\/l\/print-options$/],
  ['print', 'POST', /^\/api\/l\/orders\/[^/]+\/(send|link)$/], ['print', 'POST', /^\/api\/l\/send\/bulk$/],
  ['amend', 'POST', /^\/api\/l\/orders\/[^/]+\/items\/[^/]+\/amend$/],
  ['approve', 'POST', /^\/api\/l\/orders\/[^/]+\/(verify|approve-print)$/], ['approve', 'POST', /^\/api\/l\/orders\/[^/]+\/items\/[^/]+\/(hold|release|sendback)$/], ['approve', 'POST', /^\/api\/l\/orders\/[^/]+\/approvers$/],
  ['enter', 'POST', /^\/api\/l\/orders\/[^/]+\/items\/[^/]+\/(results|critical|files|rowctl|report-pdf)$/], ['enter', 'DELETE', /^\/api\/l\/orders\/[^/]+\/items\/[^/]+\/report-pdf$/], ['enter', 'POST', /^\/api\/l\/orders\/[^/]+\/item-order$/],
  ['enter', 'POST', /^\/api\/l\/quick\/[^/]+\/save$/], ['enter', 'POST', /^\/api\/l\/quick\/new$/], ['enter', 'POST', /^\/api\/l\/mm\/reports\/[^/]+\/niko$/], ['enter', 'POST', /^\/api\/l\/analyzer\/import$/],
  ['cancel', 'POST', /^\/api\/l\/orders\/[^/]+\/cancel$/],
  ['settings', 'POST', /^\/api\/l\/settings2(\/|$)/], ['settings', 'PUT', /^\/api\/l\/masters\/settings$/], ['settings', 'POST', /^\/api\/l\/pad\/designs$/],
  ['masters', '!GET', /^\/api\/l\/(tests|panels|prices|masters|signatories|findings|analyzers)(\/|$)/],
  ['view', 'GET', /^\/api\/l\/(orders|worklist|samples|find|patients|unsent|approvals|analysis|register|quick\/(find|new)|x\/(todo|testwise|special|print|patients))(\/|\.|$|\?)/],
];

function mount(app, L) {
  const { ctx, M, G, save, audit, whoOf, isObj } = L;
  const feature = () => (ctx.feature ? ctx.feature('labPerms') : true);
  if (!isObj(M.perms)) M.perms = {};
  const isDef = (role, k) => (DEFAULTS[role] || []).includes(k);
  const cell = (role, k) => (isObj(M.perms[role]) && typeof M.perms[role][k] === 'boolean' ? M.perms[role][k] : isDef(role, k));
  const changed = () => feature() && Object.keys(M.perms).some((r) => isObj(M.perms[r]) && Object.keys(M.perms[r]).length);
  const rolesOf = (a) => L.labRoles(a).filter((r) => DEFAULTS[r]);
  function defaultAllows(a, k) { return acc.seesAll(a) || rolesOf(a).some((r) => isDef(r, k)); }
  function allows(a, k) {
    if (acc.seesAll(a)) return true;
    if (!L.labStaff(a)) return false;
    return changed() ? rolesOf(a).some((r) => cell(r, k)) : defaultAllows(a, k);
  }
  L.permAllows = allows;
  L.permGranted = (a, k) => changed() && L.labStaff(a) && !defaultAllows(a, k) && allows(a, k);
  L.permMap = (a) => Object.fromEntries(ACTIONS.map((x) => [x.k, allows(a, x.k)]));
  function actionsOf(req) {
    const p = req.originalUrl.split('?')[0], m = req.method, out = [];
    for (const [k, meth, re] of ROUTES) {
      if ((meth === '!GET' ? m === 'GET' : meth !== m) || !re.test(p)) continue;
      out.push(k); break;
    }
    // Quick Report: "save and approve" also needs approve
    if (m === 'POST' && /^\/api\/l\/quick\/[^/]+\/save$/.test(p) && req.body && req.body.verify) out.push('approve');
    return out;
  }
  const word = Object.fromEntries(ACTIONS.map((x) => [x.k, x.label.charAt(0).toLowerCase() + x.label.slice(1)]));
  L.permsHook.gate = (req, res, next) => {
    if (!changed()) return next();
    const a = acc.current(req);
    if (!a || acc.seesAll(a) || !L.labStaff(a)) return next();
    const acts = actionsOf(req);
    let grant = null;
    for (const k of acts) {
      const eff = allows(a, k), def = defaultAllows(a, k);
      if (!eff) {
        res.set('Cache-Control', 'private, no-store');
        if (def) audit(whoOf(a), 'perm-refused', k, `${req.method} ${req.originalUrl.split('?')[0]}`);
        if (def) return res.status(403).json({ error: `Your lab role may not ${word[k]} (set by the lab admin in Permissions).`, perm: k });
        return next(); // not given by the matrix nor by the roles: the route's own rule answers
      }
      if (!def) grant = k;
    }
    if (grant) req.labGrant = grant;
    return next();
  };

  function view() {
    const matrix = {}, defaults = {};
    ROLES.forEach((r) => { matrix[r.k] = {}; defaults[r.k] = {}; ACTIONS.forEach((x) => { matrix[r.k][x.k] = cell(r.k, x.k); defaults[r.k][x.k] = isDef(r.k, x.k); }); });
    return { roles: ROLES, actions: ACTIONS, matrix, defaults, changed: Object.keys(M.perms).reduce((n, r) => n + (isObj(M.perms[r]) ? Object.keys(M.perms[r]).length : 0), 0), on: feature(), history: (M.permsHistory || []).slice(0, 30) };
  }
  app.get('/api/l/perms', G.admin, (req, res) => res.json(view()));
  function record(a, what) {
    M.permsHistory = Array.isArray(M.permsHistory) ? M.permsHistory : [];
    M.permsHistory.unshift({ at: L.now(), by: acc.displayName(a), what });
    if (M.permsHistory.length > 200) M.permsHistory.length = 200;
  }
  app.post('/api/l/perms', G.admin, (req, res) => {
    const b = req.body || {}, mx = isObj(b.matrix) ? b.matrix : null;
    if (!mx) return res.status(400).json({ error: 'Nothing to save' });
    const next = {}, diff = [];
    ROLES.forEach((r) => {
      ACTIONS.forEach((x) => {
        const want = isObj(mx[r.k]) && typeof mx[r.k][x.k] === 'boolean' ? mx[r.k][x.k] : cell(r.k, x.k);
        if (want !== isDef(r.k, x.k)) { next[r.k] = next[r.k] || {}; next[r.k][x.k] = want; }
        if (want !== cell(r.k, x.k)) diff.push(`${r.label}: ${x.label} ${want ? 'allowed' : 'not allowed'}`);
      });
    });
    if (!diff.length) return res.json(Object.assign({ ok: true, unchanged: true }, view()));
    M.perms = next; record(req.acct, diff.join('; ')); save('masters');
    audit(whoOf(req.acct), 'perms-change', '', diff.join('; '));
    res.json(Object.assign({ ok: true }, view()));
  });
  app.post('/api/l/perms/reset', G.admin, (req, res) => {
    M.perms = {}; record(req.acct, 'Back to the defaults'); save('masters');
    audit(whoOf(req.acct), 'perms-reset', '', '');
    res.json(Object.assign({ ok: true }, view()));
  });
}

module.exports = { mount, ACTIONS, ROLES, DEFAULTS };
