// Type-ahead suggestions for the staff search boxes (feature "typeahead"): while staff type two or more letters in a
// search box, the box shows a drop-down of matching patients, lab orders, MediMaster bills and hospital bills.
//   GET /api/suggest?q=&kind=patient|mmpatient|lab|mm|bill|all   signed-in staff; at most 10 items (kinds may be joined: patient,mmpatient)
// Matching: any part of the name (accents and case ignored, every typed word must appear), phone digits (3 or more),
// and numbers (hospital no. NH-…, lab no., bill no., sample ID): exact, then starts-with, then contains.
// Each part follows the same rule as the screen it comes from, so nobody sees more than they could already search:
//   patients      any active staff (as /api/r/patients)          lab orders   lab staff (as /api/l/orders)
//   MediMaster    lab staff who read results (as /api/l/mm)     bills        billing viewers (as /api/b/bills)
//   MediMaster patients (kind mmpatient or all, not plain patient: the hospital's own patient boxes open NH- records only)
//                 lab staff (as /api/l/mm/people/patients)
// The phone number is shown with only its last 4 digits. Work is capped (newest rows first) so big stores stay fast.
const acc = require('./accounts');
const lis = require('./lis');

const MAX = 10;
const SCAN = 20000;        // rows looked at per source, newest first
const PER_SOURCE = 40;     // matches kept per source before ranking

const digits = (s) => String(s || '').replace(/\D/g, '');
const FOLD = new Map();
function fold(s) {
  s = String(s || '');
  let f = FOLD.get(s);
  if (f !== undefined) return f;
  f = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
  if (FOLD.size > 50000) FOLD.clear();
  FOLD.set(s, f);
  return f;
}
const compact = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
const lastNumber = (s) => { const m = /(\d+)\D*$/.exec(String(s || '')); return m ? String(Number(m[1])) : ''; };
const last4 = (p) => { const d = digits(p); return d.length >= 4 ? `…${d.slice(-4)}` : ''; };

// The typed text, read once: words for the name, digits for phones, the compact text for numbers.
function query(raw) {
  raw = String(raw || '').trim().slice(0, 60);
  const f = fold(raw);
  return { raw, f, words: f ? f.split(' ') : [], d: digits(raw), c: compact(raw), num: /^\d{1,8}$/.test(raw) ? String(Number(raw)) : '' };
}
// Score of one row: 0 exact number, 1 starts with, 2 contains (name word start), 3 contains anywhere; -1 no match.
function score(Q, name, phones, codes) {
  let best = -1;
  const take = (s) => { if (s >= 0 && (best < 0 || s < best)) best = s; };
  (codes || []).forEach((code) => {
    const c = compact(code); if (!c) return;
    if (c === Q.c) take(0);
    else if (Q.c.length >= 2 && c.startsWith(Q.c)) take(1);
    else if (Q.c.length >= 3 && c.includes(Q.c)) take(2);
    if (Q.num) { const n = lastNumber(code); if (n === Q.num) take(0); else if (n && n.startsWith(Q.num)) take(2); }
  });
  if (Q.d.length >= 3 && Q.d.length === Q.raw.replace(/[\s+\-()]/g, '').length) {
    (phones || []).forEach((p) => { const d = digits(p); if (!d) return; if (d.startsWith(Q.d) || d.slice(-10).startsWith(Q.d)) take(1); else if (d.includes(Q.d)) take(2); });
  }
  if (Q.words.length && Q.f.length >= 2) {
    const n = fold(name);
    if (n && Q.words.every((w) => n.includes(w))) {
      if (n.startsWith(Q.f)) take(1);
      else if (Q.words.every((w) => n.startsWith(w) || n.includes(` ${w}`))) take(2);
      else take(3);
    }
  }
  return best;
}
// Newest first, at most SCAN rows, stop once PER_SOURCE matches are found.
function scan(list, test) {
  const out = [];
  for (let i = list.length - 1, seen = 0; i >= 0 && seen < SCAN && out.length < PER_SOURCE; i -= 1, seen += 1) {
    const x = list[i]; if (!x) continue;
    const s = test(x);
    if (s >= 0) out.push({ s, x, k: seen });
  }
  return out;
}

function mount(app, ctx) {
  const staffAny = (a) => acc.seesAll(a) || acc.activeStaff(a);
  const on = (id) => (ctx.feature ? ctx.feature(id) : true);
  const ageSex = (age, unit, sex) => [age !== '' && age != null ? `${age} ${unit || 'Y'}` : '', sex || ''].filter(Boolean).join(' / ');

  app.get('/api/suggest', (req, res) => {
    res.set('Cache-Control', 'no-store');
    acc.need(req, res, () => {
      const a = req.acct;
      if (!staffAny(a) && !lis.labStaff(a)) return res.status(403).json({ error: 'Staff only' });
      const Q = query(req.query.q);
      if (Q.raw.length < 2) return res.json({ q: Q.raw, items: [] });
      const kinds = String(req.query.kind || 'all').split(',');
      const want = (k) => kinds.includes(k) || kinds.includes('all');
      const found = [];

      if (want('patient') && staffAny(a) && ctx.counter && ctx.counter.all) {
        scan(ctx.counter.all(), (p) => score(Q, p.name, [p.phone], [p.hn])).forEach((m) => {
          const p = m.x;
          found.push({ s: m.s, k: m.k, src: 0, item: { type: 'patient', id: p.id, hn: p.hn, value: p.hn, label: p.name, sub: [p.hn, ageSex(p.age, p.ageUnit, p.sex), last4(p.phone), p.address || ''].filter(Boolean).join(' · ') } });
        });
      }
      const L = ctx.lis;
      if (want('lab') && L && L.S && on('lab') && lis.labStaff(a)) {
        scan(L.S.orders, (o) => (o.cancelled || !o.patient ? -1 : score(Q, o.patient.name, [o.patient.phone], [o.labNo, o.patient.hn, (o.money && o.money.billNo) || ''].concat((o.samples || []).map((s) => s.id))))).forEach((m) => {
          const o = m.x, p = o.patient;
          found.push({ s: m.s, k: m.k, src: 1, item: { type: 'order', id: o.id, hn: p.hn || '', labNo: o.labNo, billNo: (o.money && o.money.billNo) || '', value: o.labNo, label: p.name, sub: [o.labNo, p.hn || '', ageSex(p.age, p.ageUnit, p.sex), o.date || ''].filter(Boolean).join(' · ') } });
        });
      }
      if ((want('lab') || want('mm')) && L && L.mmReports && on('lab') && lis.labStaff(a) && lis.clinicalReader(a)) {
        scan(L.mmReports(), (r) => score(Q, r.name, [r.mobile], [r.billNo, r.labNo, r.patientCode])).forEach((m) => {
          const r = m.x;
          found.push({ s: m.s, k: m.k, src: 2, item: { type: 'mm', id: r.id, billNo: r.billNo, labNo: r.labNo, value: r.billNo || r.labNo, label: r.name, sub: ['bill ' + (r.billNo || '—'), ageSex(r.age, r.ageType ? r.ageType.charAt(0) : '', r.sex ? r.sex.charAt(0) : ''), String(r.date || '').slice(0, 10), 'MediMaster'].filter(Boolean).join(' · ') } });
        });
      }
      // MediMaster's registered patients (lis-mm-people.js), for the lab's patient boxes: picking one fills the form;
      // no hospital record is made until staff register the patient themselves
      if (want('mmpatient') && L && L.mmPatients && on('lab') && lis.labStaff(a)) {
        scan(L.mmPatients(), (p) => score(Q, p.name, [p.mobile, p.phone], [p.code])).forEach((m) => {
          const p = m.x;
          found.push({ s: m.s, k: m.k, src: 4, item: { type: 'mmpatient', id: p.id, code: p.code, value: p.name, label: p.name, sub: [p.code, ageSex(p.age, p.ageType ? p.ageType.charAt(0).toUpperCase() : '', p.sex ? p.sex.charAt(0).toUpperCase() : ''), last4(p.mobile || p.phone), p.address || ''].filter(Boolean).join(' · ') } });
        });
      }
      const B = ctx.billing;
      if (want('bill') && B && B.all && B.viewer && B.viewer(a) && on('billing')) {
        scan(B.all(), (b) => (B.canSee && !B.canSee(a, b) ? -1 : score(Q, b.name, [b.phone], [b.no, b.hn]))).forEach((m) => {
          const b = m.x;
          found.push({ s: m.s, k: m.k, src: 3, item: { type: 'bill', id: b.id, hn: b.hn || '', billNo: b.no, value: b.no, label: b.name || '(no name)', sub: [b.no, b.hn || '', b.date || '', b.total != null ? `Rs ${b.total}` : '', b.status || ''].filter(Boolean).join(' · ') } });
        });
      }
      found.sort((x, y) => x.s - y.s || x.src - y.src || x.k - y.k);
      res.json({ q: Q.raw, items: found.slice(0, MAX).map((f) => f.item) });
    });
  });
}

module.exports = { mount, fold, score, query };
