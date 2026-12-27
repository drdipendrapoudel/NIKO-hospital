// The particulars printed on lab reports (ours and the copied MediMaster ones), with and without the letterhead.
// Runs the real server on a throwaway data folder. Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const { regLabel } = require('../lib/labpdf');

const PORT = 3900 + Math.floor(Math.random() * 90), BASE = `http://127.0.0.1:${PORT}`, TOKEN = 'test-session';
const H = { Cookie: `niko_u=${TOKEN}`, 'X-Requested-With': 'niko-app', 'Content-Type': 'application/json' };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'niko-lab-')), data = path.join(root, 'data');
let srv;
async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  assert.ok(r.ok, `${method} ${url}: ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j;
}
async function pdf(url, name) {
  const r = await fetch(BASE + url, { headers: H });
  assert.equal(r.status, 200, `${url}: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (process.env.PDF_OUT) fs.writeFileSync(path.join(process.env.PDF_OUT, `${name}.pdf`), buf);
  return (await pdfParse(buf)).text.replace(/\s+/g, ' ');
}
const people = [['Mr. First Tester', 'Medical Lab Technologist', 'A-0001 MLT', 'B.Sc MLT'], ['Miss. Second Tester', 'Medical Lab Technician', 'B-0002 MLT', ''], ['Mr. Third Tester', 'Medical Lab Assistant', 'C-0003 MLT', ''], ['Miss. Fourth Tester', 'Medical Lab Assistant', 'C-0004 MLT', ''], ['Mr. Fifth Tester', 'Medical Lab Assistant', 'NHPC No. C-0005 MLT', '']];

test.before(async () => {
  fs.mkdirSync(data, { recursive: true });
  const put = (n, v) => fs.writeFileSync(path.join(data, `${n}.json`), JSON.stringify(v));
  put('accounts', [{ id: 'U1', email: 'lab@example.test', type: 'staff', staffRole: 'lab', status: 'active', profile: { name: 'Lab Tester' }, roles: ['director'], labRoles: ['lab-admin', 'verifier', 'technician', 'reception'], createdAt: new Date().toISOString() }]);
  put('usessions', { [crypto.createHash('sha256').update(TOKEN).digest('hex')]: { uid: 'U1', expires: Date.now() + 864e5 } });
  srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { PORT, DATA_DIR: data, UPLOAD_DIR: path.join(root, 'uploads'), PRIVATE_DIR: path.join(root, 'private'), OPD_DIR: path.join(root, 'opd'), NODE_ENV: 'test' }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { await fetch(`${BASE}/api/features`); return; } catch (_) { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('the server did not start');
});
test.after(() => { if (srv) srv.kill(); fs.rmSync(root, { recursive: true, force: true }); });

test('a registration number is printed with its council', () => {
  assert.equal(regLabel('A-3 MLT'), 'NHPC No. A-3 MLT');
  assert.equal(regLabel('NHPC No. A-3 MLT'), 'NHPC No. A-3 MLT');
  assert.equal(regLabel('NMC 123'), 'NMC 123');
  assert.equal(regLabel('99'), 'Reg. no. 99');
  assert.equal(regLabel(''), '');
});

test('our own report prints every particular of the lab’s paper report', async () => {
  const meta = await api('GET', '/api/l/meta');
  await api('PUT', '/api/l/masters/signatories', { value: people.map((p, i) => ({ name: p[0], designation: p[1], regNo: p[2], qualification: p[3], order: i + 1 })) });
  await api('POST', '/api/l/mm/people', { doctors: [{ id: 7, docName: 'Dr. Example Referrer', qualification: 'MBBS MD (Internal Medicine)', active: true }] });
  const t = meta.tests.find((x) => x.layout === 'culture' && /urine/i.test(x.name)) || meta.tests.find((x) => x.layout === 'culture');
  const table = meta.tests.find((x) => x.layout === 'table' && x.dept !== t.dept && x.params.filter((p) => p.type === 'num').length > 3);
  const q = await api('POST', '/api/l/quick/new', { patient: { name: 'Sample Patient', age: 61, sex: 'Male', address: 'Sample Town' }, refDoctor: 'Dr. Example Referrer', items: [{ kind: 'test', id: t.id }, { kind: 'test', id: table.id }] });
  let o = await api('GET', `/api/l/orders/${q.id}`); o = o.order || o;
  const item = o.items.find((i) => i.testId === t.id), other = o.items.find((i) => i.testId === table.id);
  await api('POST', `/api/l/orders/${q.id}/items/${item.id}/results`, { culture: { specimen: 'Mid stream urine', growth: 'No growth', incubation: '48 hrs. of incubation at 37 °C', organisms: [] }, complete: true });
  await api('POST', `/api/l/orders/${q.id}/verify`, { items: [item.id] });
  assert.match(await pdf(`/api/l/orders/${q.id}/pdf`, 'own-partial'), /Report status: ?Partial/);
  // a value in the middle of each range, so that nothing is critical
  const values = {}; other.params.filter((p) => p.type === 'num' && Number(p.high) > Number(p.low)).forEach((p) => { values[p.code] = String((Number(p.low) + Number(p.high)) / 2); });
  await api('POST', `/api/l/orders/${q.id}/items/${other.id}/results`, { values, complete: true });
  await api('POST', `/api/l/orders/${q.id}/verify`, { items: [other.id] });
  for (const [name, url] of [['own-letterhead', `/api/l/orders/${q.id}/pdf`], ['own-pad', `/api/l/orders/${q.id}/pdf?print=1`]]) {
    const s = await pdf(url, name);
    [/Name: ?Sample Patient/, /Address: ?Sample Town/, /Referred by: ?Dr\. Example Referrer, MBBS MD \(Internal Medicine\)/, /Specimen: ?Mid stream urine/, /Lab no\.:/, /Registration date: ?20\d\d-/, /Collection date: ?20\d\d-/, /Reported date: ?20\d\d-/, /Report status: ?Final/, /MICROBIOLOGY/, /No growth after 48 hrs\. of incubation at 37 °C/, /B\.Sc MLT/].forEach((re) => assert.match(s, re, `${name} ${re}`));
    ['A-0001', 'B-0002', 'C-0003', 'C-0004', 'C-0005'].forEach((n) => assert.ok(s.includes(`NHPC No. ${n} MLT`), `${name} ${n}`));
    assert.equal(/NIKO ASPATAL PVT/.test(s), name === 'own-letterhead', 'the hospital letterhead is for views, never on the pre-printed pad');
  }
});

test('a copied MediMaster report prints its dates, status and referrer', async () => {
  const row = { id: 501, Status: 2 };
  const detail = { B_BillNo: 'NA/1/B', LabNo: '7001', B_Name: 'Copied Patient', B_Address: 'Sample Town', B_Age: '40', B_AgeType: 'Y', B_Sex: 'Female', B_Date: '12/18/2026 14:40:00', CollectedDate: '12/18/2026 14:44:00', ReportedDate: '12/18/2026 14:45:00', B_ReferdBy: 'Dr. Example Referrer',
    ReportApproverDetails: people.map((p) => ({ Full_Name: p[0], Degination: p[1], RegNo: p[2], IncludeInReport: true, IncludeSign: false })),
    performDetails: [{ Test_Name: 'CRP', Finding: '9.8', Unit_Name: 'mg/l', Test_RangeFrom: '<6', Test_Group: 'BIOCHEMISTRY', Test_Id: 1, Test_Flag: 'H' }] };
  await api('POST', '/api/l/mm/import', { raw: [{ row, detail }] });
  for (const [name, url] of [['mm-letterhead', '/api/l/mm/reports/MM501/pdf'], ['mm-pad', '/api/l/mm/reports/MM501/pdf?print=1']]) {
    const s = await pdf(url, name);
    [/Name: ?Copied Patient/, /Address: ?Sample Town/, /Referred by: ?Dr\. Example Referrer, MBBS MD/, /Lab no\.: ?7001/, /Report no\.: ?NA\/1\/B/, /Registration date: ?2083-09-03 14:40/, /Collection date: ?2083-09-03 14:44/, /Reported date: ?2083-09-03 14:45/, /Report status: ?Final/, /NHPC No\. A-0001 MLT/].forEach((re) => assert.match(s, re, `${name} ${re}`));
    assert.equal(/NIKO ASPATAL PVT/.test(s), name === 'mm-letterhead');
  }
});
