#!/usr/bin/env node
// NIKO Hospital lab portal — analyzer bridge. Runs on a computer in the lab (Node 18+, no packages needed) and passes
// results from an analyzer to the lab portal on the website, because the website (in the cloud) cannot be cabled to a
// machine. It listens on TCP for:
//   ASTM E1381 / E1394 (low level: ENQ → ACK, frames STX n text ETB|ETX checksum CR LF → ACK / NAK, EOT), or
//   HL7 v2 over MLLP (VT message FS CR → an HL7 ACK back).
// Each complete message is POSTed to  <LIS_URL>/api/l/analyzer/<ANALYZER_ID>/results  with the analyzer's token
// (Lab portal → Analyzers → New machine token). If the website cannot be reached the message is kept in a spool file
// and sent again later, so nothing is lost when the internet drops. The portal saves values as "resulted"; a person
// verifies them.
//
// Serial (RS-232) analyzers: use a serial-to-TCP converter, or on Linux:
//   socat /dev/ttyUSB0,raw,echo=0,b9600 TCP:127.0.0.1:5000
// (Windows: a serial-to-TCP utility such as com0com + hub4com.) Set the baud rate, parity and stop bits from the analyzer manual.
//
// Settings (environment variables or --name=value):
//   LIS_URL        https://your-website (required)       ANALYZER_ID     from the Analyzers screen (required)
//   ANALYZER_TOKEN the machine token (required)          MODE            astm (default) or hl7
//   PORT           TCP port to listen on (default 5000)  HOST            address to listen on (default 0.0.0.0)
//   SPOOL          spool file (default ./analyzer-spool.jsonl)   RETRY_SECONDS   how often to retry the spool (default 60)
// Every analyzer's test codes must be mapped in the portal and tried with the real machine before patients' results
// are imported.
'use strict';
const net = require('net');
const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k.toUpperCase().replace(/-/g, '_'), v.join('=')]; }));
const cfg = (k, d) => args[k] ?? process.env[k] ?? d;
const C = {
  url: String(cfg('LIS_URL', '')).replace(/\/$/, ''), id: cfg('ANALYZER_ID', ''), token: cfg('ANALYZER_TOKEN', ''), mode: String(cfg('MODE', 'astm')).toLowerCase(),
  port: Number(cfg('PORT', 5000)), host: cfg('HOST', '0.0.0.0'), spool: path.resolve(cfg('SPOOL', 'analyzer-spool.jsonl')), retry: Number(cfg('RETRY_SECONDS', 60)) * 1000,
};
const ENQ = 0x05, ACK = 0x06, NAK = 0x15, EOT = 0x04, STX = 0x02, ETX = 0x03, ETB = 0x17, CR = 0x0d, LF = 0x0a, VT = 0x0b, FS = 0x1c;
const log = (...a) => console.log(new Date().toISOString(), ...a);

function checksum(buf) { let s = 0; for (const b of buf) s = (s + b) & 0xff; return s.toString(16).toUpperCase().padStart(2, '0'); }

// ------------------------------------------------------------------ forwarding
async function post(text) {
  const r = await fetch(`${C.url}/api/l/analyzer/${encodeURIComponent(C.id)}/results`, {
    method: 'POST', headers: { Authorization: `Bearer ${C.token}`, 'Content-Type': 'text/plain; charset=utf-8' }, body: text, signal: AbortSignal.timeout(20000),
  });
  if (r.status === 401) throw Object.assign(new Error('token refused (401) — check ANALYZER_ID / ANALYZER_TOKEN'), { fatal: true });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
function spool(text) { fs.appendFileSync(C.spool, `${JSON.stringify({ at: new Date().toISOString(), text })}\n`); }
async function forward(text) {
  for (let i = 0; i < 3; i++) {
    try { const j = await post(text); log(`sent: ${j.applied} value(s) saved${j.skipped && j.skipped.length ? `, ${j.skipped.length} skipped (${[...new Set(j.skipped.map((s) => s.status))].join(', ')})` : ''}`); return j; }
    catch (e) { log(`send failed (${e.message})${e.fatal ? '' : `, try ${i + 1}/3`}`); if (e.fatal) break; await new Promise((r) => setTimeout(r, 1000 * 2 ** i)); }
  }
  spool(text); log(`kept in the spool: ${C.spool}`);
  return null;
}
let flushing = false;
async function flushSpool() {
  if (flushing || !fs.existsSync(C.spool)) return;
  flushing = true;
  try {
    const lines = fs.readFileSync(C.spool, 'utf8').split('\n').filter(Boolean);
    if (!lines.length) return;
    const left = [];
    for (let k = 0; k < lines.length; k++) {
      let m; try { m = JSON.parse(lines[k]); } catch (_) { continue; }
      try { await post(m.text); log('spooled message sent'); } catch (e) { left.push(lines[k]); if (e.fatal) { log(e.message); left.push(...lines.slice(k + 1)); break; } }
    }
    fs.writeFileSync(C.spool, left.length ? `${left.join('\n')}\n` : '');
  } finally { flushing = false; }
}

// ------------------------------------------------------------------- ASTM
function astmSession(sock) {
  let buf = Buffer.alloc(0), records = '', frame = '';
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (!buf.length) return;
      const b = buf[0];
      if (b === ENQ) { buf = buf.slice(1); records = ''; frame = ''; sock.write(Buffer.from([ACK])); continue; }
      if (b === EOT) {
        buf = buf.slice(1);
        if (records.trim()) { const text = records; records = ''; forward(text); }
        continue;
      }
      if (b === STX) {
        const lf = buf.indexOf(LF); if (lf < 0) return; // wait for the whole frame
        const f = buf.slice(1, lf + 1); buf = buf.slice(lf + 1);
        const endAt = f.findIndex((x) => x === ETX || x === ETB);
        if (endAt < 0 || f.length < endAt + 3) { sock.write(Buffer.from([NAK])); continue; }
        const body = f.slice(0, endAt + 1), cs = f.slice(endAt + 1, endAt + 3).toString('latin1').toUpperCase();
        if (checksum(body) !== cs) { log(`checksum wrong (got ${cs}, want ${checksum(body)}) — NAK`); sock.write(Buffer.from([NAK])); continue; }
        const text = body.slice(1, endAt).toString('latin1'); // without the frame number and ETX/ETB
        frame += text;
        if (f[endAt] === ETX) { records += frame.endsWith('\r') ? frame : `${frame}\r`; frame = ''; }
        sock.write(Buffer.from([ACK]));
        continue;
      }
      buf = buf.slice(1); // noise between frames
    }
  });
}

// -------------------------------------------------------------------- HL7
function hl7Ack(msg, code) {
  const seg = msg.split(/\r\n|\r|\n/).find((s) => s.startsWith('MSH')) || 'MSH|^~\\&';
  const f = seg.split('|'), ts = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  return `MSH|^~\\&|NIKO-LIS|NIKO|${f[2] || ''}|${f[3] || ''}|${ts}||ACK^R01|${Date.now()}|P|${f[11] || '2.5'}\rMSA|${code}|${f[9] || ''}\r`;
}
function hl7Session(sock) {
  let buf = Buffer.alloc(0);
  sock.on('data', async (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      const s = buf.indexOf(VT), e = buf.indexOf(FS);
      if (s < 0 || e < 0 || e < s) { if (s < 0) buf = Buffer.alloc(0); return; }
      const msg = buf.slice(s + 1, e).toString('utf8'); buf = buf.slice(e + 2);
      const j = await forward(msg);
      const ack = j && j.ack ? j.ack : hl7Ack(msg, 'AA'); // spooled = accepted here; the portal gets it later
      sock.write(Buffer.concat([Buffer.from([VT]), Buffer.from(ack, 'utf8'), Buffer.from([FS, CR])]));
    }
  });
}

function start() {
  if (!C.url || !C.id || !C.token) { console.error('Set LIS_URL, ANALYZER_ID and ANALYZER_TOKEN (see the top of this file).'); process.exit(2); }
  const server = net.createServer((sock) => {
    log(`analyzer connected from ${sock.remoteAddress}`);
    sock.on('error', (e) => log('socket error', e.message));
    sock.on('close', () => log('analyzer disconnected'));
    (C.mode === 'hl7' ? hl7Session : astmSession)(sock);
  });
  server.listen(C.port, C.host, () => log(`listening for ${C.mode.toUpperCase()} on ${C.host}:${C.port} → ${C.url}`));
  setInterval(flushSpool, C.retry).unref();
  flushSpool();
  return server;
}

if (require.main === module) start();
module.exports = { checksum, start, flushSpool, C };
