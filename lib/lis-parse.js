// Analyzer results (Phase 6): readers for what lab machines send, all to one shape —
//   { messages: [{ sampleId, results: [{ code, value, unit, flag, ref, at, status }] }], errors: [...] }.
// ASTM E1394 records (H P O R C Q L; with or without the E1381 frames STX n … ETX cs CR LF around them),
// HL7 v2 ORU^R01 (MSH PID OBR OBX; with or without the MLLP bytes VT … FS CR), and CSV (long: sample,code,value,unit
// — or wide: sample then one column per test code). Nothing here trusts the input: unknown records are skipped and
// listed, every string is cut to a sensible length. Machine codes are mapped to our parameters elsewhere (per analyzer).
'use strict';

const cut = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n || 80);

// ASTM / E1381 ---------------------------------------------------------------------------------------------------
// Removes the low-level frames: <STX><frame no><text><ETB|ETX><2 hex checksum><CR><LF>. An ETB frame continues in the
// next frame (a record split over frames). Control characters ENQ ACK NAK EOT are dropped.
function unframe(raw) {
  const s = String(raw || '');
  if (!s.includes('\x02')) return s.replace(/[\x04\x05\x06\x15]/g, '');
  let out = '';
  const re = /\x02([0-7])([\s\S]*?)([\x17\x03])([0-9A-Fa-f]{2})?\r?\n?/g;
  let m;
  while ((m = re.exec(s))) out += m[2];
  return out;
}
// E1381 checksum: sum of the bytes from the frame number to ETX/ETB included, modulo 256, as two hex digits.
function astmChecksum(frameNoAndText, end) {
  let sum = 0;
  const b = Buffer.from(frameNoAndText + end, 'latin1');
  for (const x of b) sum = (sum + x) & 0xff;
  return sum.toString(16).toUpperCase().padStart(2, '0');
}
function parseAstm(raw) {
  const text = unframe(raw);
  const out = { messages: [], errors: [], kind: 'astm' };
  const lines = text.split(/\r\n|\r|\n/).map((l) => l.replace(/^[\x02\x03]+/, '')).filter((l) => l.trim());
  let F = '|', RPT = '\\', CMP = '^', ESC = '&';
  let cur = null, patient = '', ts = '';
  const comp = (v, i) => String(v || '').split(CMP)[i] || '';
  const unesc = (v) => String(v || '').replace(new RegExp(`\\${ESC}F\\${ESC}`, 'g'), F).replace(new RegExp(`\\${ESC}S\\${ESC}`, 'g'), CMP).replace(new RegExp(`\\${ESC}R\\${ESC}`, 'g'), RPT).replace(new RegExp(`\\${ESC}E\\${ESC}`, 'g'), ESC);
  const astmTime = (v) => { const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec(String(v || '')); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}` : ''; };
  lines.forEach((line, n) => {
    const type = line.replace(/^\d/, '')[0];
    if (line[0] === 'H' || /^\dH/.test(line)) {
      const l = line.replace(/^\d/, '');
      F = l[1] || '|'; RPT = l[2] || '\\'; CMP = l[3] || '^'; ESC = l[4] || '&';
      const f = l.split(F); ts = astmTime(f[13]); return;
    }
    const f = line.replace(/^\d/, '').split(F);
    switch (type) {
      case 'P': patient = cut(unesc(comp(f[5], 0) || comp(f[5], 1)), 80); cur = null; break;
      case 'O': {
        const sid = cut(comp(f[2], 0) || comp(f[3], 0), 40);
        if (!sid) { out.errors.push(`Line ${n + 1}: order record without a sample ID`); cur = null; break; }
        cur = out.messages.find((m) => m.sampleId === sid);
        if (!cur) { cur = { sampleId: sid, patient, results: [], at: astmTime(f[6]) || ts }; out.messages.push(cur); }
        break;
      }
      case 'R': {
        if (!cur) { out.errors.push(`Line ${n + 1}: result before any order record`); break; }
        const idf = String(f[2] || '').split(CMP);
        const code = cut(idf[3] || idf.find((x) => x) || '', 30);
        const value = cut(unesc(comp(f[3], 0)), 60);
        if (!code) { out.errors.push(`Line ${n + 1}: result without a test code`); break; }
        cur.results.push({ code, value, unit: cut(unesc(f[4]), 20), ref: cut(unesc(f[5]), 40), flag: cut(f[6], 6), status: cut(f[8], 2), at: astmTime(f[12]) || cur.at, operator: cut(f[10], 40) });
        break;
      }
      case 'C': case 'L': case 'Q': case 'M': case 'S': break;
      default: out.errors.push(`Line ${n + 1}: unknown record “${cut(line, 20)}”`);
    }
  });
  out.query = lines.filter((l) => /^\d?Q/.test(l)).map((l) => { const f = l.replace(/^\d/, '').split(F); return cut(comp(f[2], 1) || comp(f[2], 0), 40); }).filter(Boolean);
  if (!lines.length) out.errors.push('Nothing to read');
  return out;
}

// HL7 v2 ---------------------------------------------------------------------------------------------------------
function parseHl7(raw) {
  const s = String(raw || '').replace(/[\x0b\x1c]/g, '\r');
  const out = { messages: [], errors: [], kind: 'hl7', ids: [] };
  const segs = s.split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean);
  let F = '|', CMP = '^', cur = null, patient = '', msgTime = '';
  const hl7Time = (v) => { const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec(String(v || '')); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}` : ''; };
  const comp = (v, i) => String(v || '').split(CMP)[i] || '';
  segs.forEach((seg, n) => {
    const name = seg.slice(0, 3);
    if (name === 'MSH') {
      F = seg[3] || '|'; CMP = seg[4] || '^';
      const f = seg.split(F); // f[0]=MSH, f[1]=encoding chars, so MSH-n = f[n-1]
      msgTime = hl7Time(f[6]); out.ids.push(cut(f[9], 40)); patient = ''; cur = null;
      if (!/^(ORU|OUL)/.test(comp(f[8], 0))) out.errors.push(`Message type ${cut(f[8], 20)} is not a result message (ORU)`);
      return;
    }
    const f = seg.split(F);
    if (name === 'PID') { patient = cut(`${comp(f[5], 1)} ${comp(f[5], 0)}`.trim(), 80); return; }
    if (name === 'OBR' || name === 'SPM') {
      const sid = cut(name === 'OBR' ? (comp(f[3], 0) || comp(f[2], 0)) : comp(f[2], 0), 40);
      if (!sid) { if (name === 'OBR') out.errors.push(`Segment ${n + 1}: OBR without a sample / order number`); return; }
      cur = out.messages.find((m) => m.sampleId === sid);
      if (!cur) { cur = { sampleId: sid, patient, results: [], at: hl7Time(f[7]) || msgTime }; out.messages.push(cur); }
      return;
    }
    if (name === 'OBX') {
      if (!cur) { out.errors.push(`Segment ${n + 1}: OBX before any OBR`); return; }
      const code = cut(comp(f[3], 0), 30);
      if (!code) { out.errors.push(`Segment ${n + 1}: OBX without a code`); return; }
      cur.results.push({ code, value: cut(comp(f[5], 0), 60), unit: cut(comp(f[6], 0), 20), ref: cut(f[7], 40), flag: cut(f[8], 6), status: cut(f[11], 2), at: hl7Time(f[14]) || cur.at });
      return;
    }
    if (!['NTE', 'ORC', 'PV1', 'EVN', 'SFT', 'TQ1', 'NK1', 'PD1', 'PV2', 'TCD', 'SAC', 'INV'].includes(name)) out.errors.push(`Segment ${n + 1}: unknown “${cut(name, 3)}”`);
  });
  if (!segs.some((x) => x.startsWith('MSH'))) out.errors.push('No MSH segment: this is not an HL7 message');
  return out;
}
// A short HL7 ACK for the bridge (and for the machine endpoint's reply).
function hl7Ack(raw, code) {
  const m = /MSH(.)([^\r\n]*)/.exec(String(raw || ''));
  const F = m ? m[1] : '|', f = m ? `MSH${m[1]}${m[2]}`.split(F) : [];
  const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return `MSH${F}^~\\&${F}NIKO-LIS${F}NIKO${F}${f[2] || ''}${F}${f[3] || ''}${F}${ts}${F}${F}ACK${F}${Date.now()}${F}P${F}2.5\rMSA${F}${code || 'AA'}${F}${f[9] || ''}\r`;
}

// CSV --------------------------------------------------------------------------------------------------------------
function parseCsvRows(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim()));
}
function parseCsv(raw) {
  const out = { messages: [], errors: [], kind: 'csv' };
  const rows = parseCsvRows(raw);
  if (rows.length < 2) { out.errors.push('The CSV needs a header row and at least one result'); return out; }
  const head = rows[0].map((h) => String(h).trim().toLowerCase());
  const find = (...names) => head.findIndex((h) => names.includes(h));
  const iS = find('sample', 'sample id', 'sampleid', 'sample no', 'barcode', 'specimen', 'specimen id', 'id');
  if (iS < 0) { out.errors.push('No sample column (sample / sample id / barcode)'); return out; }
  const iC = find('code', 'test', 'test code', 'parameter', 'assay'), iV = find('value', 'result'), iU = find('unit', 'units'), iF = find('flag');
  const get = (sid) => { let m = out.messages.find((x) => x.sampleId === sid); if (!m) { m = { sampleId: sid, results: [] }; out.messages.push(m); } return m; };
  rows.slice(1).forEach((r, n) => {
    const sid = cut(r[iS], 40);
    if (!sid) { out.errors.push(`Row ${n + 2}: no sample ID`); return; }
    if (iC >= 0 && iV >= 0) {
      const code = cut(r[iC], 30);
      if (!code) { out.errors.push(`Row ${n + 2}: no test code`); return; }
      get(sid).results.push({ code, value: cut(r[iV], 60), unit: iU >= 0 ? cut(r[iU], 20) : '', flag: iF >= 0 ? cut(r[iF], 6) : '' });
    } else head.forEach((h, i) => { if (i !== iS && h && String(r[i] ?? '').trim() !== '') get(sid).results.push({ code: cut(rows[0][i], 30), value: cut(r[i], 60), unit: '' }); });
  });
  return out;
}

function detect(raw) {
  const s = String(raw || '').replace(/^[\s\x0b\x02\x05]+/, '');
  if (/^MSH./.test(s) || /\rMSH./.test(raw)) return 'hl7';
  if (/^\d?H[|]/.test(s) || /(^|[\r\n\x02]\d?)H\|\\\^&/.test(String(raw || ''))) return 'astm';
  return 'csv';
}
function parse(raw, kind) {
  const k = kind && kind !== 'auto' ? kind : detect(raw);
  if (String(raw || '').length > 2e6) return { messages: [], errors: ['Too large (2 MB at most)'], kind: k };
  return k === 'hl7' ? parseHl7(raw) : k === 'astm' ? parseAstm(raw) : parseCsv(raw);
}

// ASTM order message to answer a host query: H, P, O (tests joined with the repeat delimiter), L.
function astmOrder(sampleId, codes, patientName) {
  const ts = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return [`H|\\^&|||NIKO-LIS|||||||P|1|${ts}`, `P|1||||${String(patientName || '').replace(/[|\\^&]/g, ' ')}`,
    `O|1|${sampleId}||${codes.map((c) => `^^^${c}`).join('\\')}|R||||||A||||||||||||||O`, 'L|1|N'];
}

module.exports = { parse, parseAstm, parseHl7, parseCsv, parseCsvRows, detect, unframe, astmChecksum, hl7Ack, astmOrder };
