// QR codes for the lab report's verification link, with no extra package: byte mode, error correction level M,
// versions 1–20 (up to 666 bytes — a verification URL is about 60), Reed–Solomon over GF(256), all eight mask patterns
// scored with the four penalty rules of ISO/IEC 18004, format and version information. Works in Node and the browser.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NikoQR = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Level M: [EC codewords per block, blocks in group 1, data codewords each, blocks in group 2, data codewords each]
  var M = [null, [10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
    [30, 1, 50, 4, 51], [22, 6, 36, 2, 37], [22, 8, 37, 1, 38], [24, 4, 40, 5, 41], [24, 5, 41, 5, 42], [28, 7, 45, 3, 46], [28, 10, 46, 1, 47], [26, 9, 43, 4, 44], [26, 3, 44, 11, 45], [26, 3, 41, 13, 42]];
  var ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62],
    [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90]];
  var REMAINDER = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3, 3, 3, 3];

  // ------------------------------------------------------ GF(256), poly 0x11D
  var EXP = new Array(512), LOG = new Array(256);
  (function () { var x = 1; for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255]; }());
  function mul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function generator(n) { var g = [1]; for (var i = 0; i < n; i++) { var next = new Array(g.length + 1).fill(0); for (var j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); } g = next; } return g; }
  function rsRemainder(data, n) {
    var g = generator(n), rem = new Array(n).fill(0);
    data.forEach(function (b) { var f = b ^ rem[0]; rem.shift(); rem.push(0); for (var i = 0; i < n; i++) rem[i] ^= mul(g[i + 1], f); });
    return rem;
  }

  function utf8(text) {
    if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(String(text)));
    return Array.prototype.slice.call(Buffer.from(String(text), 'utf8'));
  }
  function capacity(v) { var e = M[v]; return e[1] * e[2] + (e[3] || 0) * (e[4] || 0); }

  function encode(text, minVersion) {
    var bytes = utf8(text), v = Math.max(1, minVersion || 1);
    for (; v <= 20; v++) if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= capacity(v) * 8) break;
    if (v > 20) throw new Error('Text too long for a QR code (max 666 bytes)');
    // bit stream: mode 0100, count, bytes, terminator, pad to a byte, pad codewords
    var bits = [];
    function put(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(function (b) { put(b, 8); });
    var cap = capacity(v) * 8;
    put(0, Math.min(4, cap - bits.length));
    while (bits.length % 8) bits.push(0);
    for (var pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
    var data = []; for (var i = 0; i < bits.length; i += 8) { var b = 0; for (var k = 0; k < 8; k++) b = (b << 1) | bits[i + k]; data.push(b); }
    // blocks, EC, interleave
    var e = M[v], blocks = [], off = 0;
    [[e[1], e[2]], [e[3] || 0, e[4] || 0]].forEach(function (g) { for (var n = 0; n < g[0]; n++) { var d = data.slice(off, off + g[1]); off += g[1]; blocks.push({ d: d, ec: rsRemainder(d, e[0]) }); } });
    var out = [], maxD = Math.max.apply(null, blocks.map(function (x) { return x.d.length; }));
    for (var c = 0; c < maxD; c++) blocks.forEach(function (x) { if (c < x.d.length) out.push(x.d[c]); });
    for (var c2 = 0; c2 < e[0]; c2++) blocks.forEach(function (x) { out.push(x.ec[c2]); });
    return { version: v, codewords: out };
  }

  // ----------------------------------------------------------- the matrix
  function build(text, opts) {
    opts = opts || {};
    var enc = encode(text, opts.minVersion), v = enc.version, size = 17 + 4 * v;
    var mod = [], fn = [];
    for (var y = 0; y < size; y++) { mod.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
    function set(x, y2, dark) { mod[y2][x] = !!dark; fn[y2][x] = true; }
    // timing
    for (var i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    // finders + separators
    [[3, 3], [size - 4, 3], [3, size - 4]].forEach(function (p) {
      for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
        var xx = p[0] + dx, yy = p[1] + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        var d = Math.max(Math.abs(dx), Math.abs(dy));
        set(xx, yy, d !== 2 && d !== 4);
      }
    });
    // alignment
    var al = ALIGN[v], n = al.length;
    for (var a = 0; a < n; a++) for (var b = 0; b < n; b++) {
      if ((a === 0 && b === 0) || (a === 0 && b === n - 1) || (a === n - 1 && b === 0)) continue;
      for (var dy2 = -2; dy2 <= 2; dy2++) for (var dx2 = -2; dx2 <= 2; dx2++) set(al[a] + dx2, al[b] + dy2, Math.max(Math.abs(dx2), Math.abs(dy2)) !== 1);
    }
    // reserve format areas (filled later), dark module, version info
    formatBits(mod, fn, size, 0, true);
    if (v >= 7) {
      var rem = v; for (var r1 = 0; r1 < 12; r1++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      var vb = (v << 12) | rem;
      for (var k = 0; k < 18; k++) { var bit = (vb >>> k) & 1, aa = size - 11 + (k % 3), bb = Math.floor(k / 3); set(aa, bb, bit); set(bb, aa, bit); }
    }
    // data, zigzag from the bottom right
    var cw = enc.codewords, bitsAll = [];
    cw.forEach(function (c) { for (var q = 7; q >= 0; q--) bitsAll.push((c >>> q) & 1); });
    for (var rr = 0; rr < REMAINDER[v]; rr++) bitsAll.push(0);
    var idx = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) for (var j = 0; j < 2; j++) {
        var x2 = right - j, upward = ((right + 1) & 2) === 0, y3 = upward ? size - 1 - vert : vert;
        if (!fn[y3][x2] && idx < bitsAll.length) { mod[y3][x2] = bitsAll[idx] === 1; idx++; }
      }
    }
    // try all eight masks, keep the lowest penalty
    var best = null, bestPen = Infinity, chosen = 0;
    for (var m = 0; m < 8; m++) {
      if (opts.mask != null && opts.mask !== m) continue;
      var t = mod.map(function (row) { return row.slice(); });
      applyMask(t, fn, m, size); formatBits(t, fn, size, m, false);
      var pen = penalty(t, size);
      if (pen < bestPen) { bestPen = pen; best = t; chosen = m; }
    }
    return { version: v, size: size, mask: chosen, penalty: bestPen, modules: best };
  }
  function formatBits(mod, fn, size, mask, reserve) {
    var data = (0 << 3) | mask, rem = data; // level M = 00
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    var bits = ((data << 10) | rem) ^ 0x5412;
    function set(x, y, b) { mod[y][x] = !!b; if (reserve) fn[y][x] = true; }
    function g(i2) { return (bits >>> i2) & 1; }
    for (var a = 0; a <= 5; a++) set(8, a, g(a));
    set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
    for (var b = 9; b < 15; b++) set(14 - b, 8, g(b));
    for (var c = 0; c < 8; c++) set(size - 1 - c, 8, g(c));
    for (var d = 8; d < 15; d++) set(8, size - 15 + d, g(d));
    set(8, size - 8, 1);
  }
  function maskBit(m, y, x) {
    switch (m) {
      case 0: return (y + x) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (y + x) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: return ((y * x) % 2) + ((y * x) % 3) === 0;
      case 6: return (((y * x) % 2) + ((y * x) % 3)) % 2 === 0;
      default: return (((y + x) % 2) + ((y * x) % 3)) % 2 === 0;
    }
  }
  function applyMask(mod, fn, m, size) { for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) if (!fn[y][x] && maskBit(m, y, x)) mod[y][x] = !mod[y][x]; }
  // ISO 18004 penalty: N1 runs of ≥5 (3 + extra), N2 2×2 blocks (3), N3 finder-like 1:1:3:1:1 with 4 light (40), N4 balance (10 per 5 %).
  function penalty(mod, size) {
    var p = 0, x, y;
    function line(get) {
      var s = 0, run = 1, arr = [];
      for (var i = 0; i < size; i++) arr.push(get(i));
      for (var j = 1; j <= size; j++) {
        if (j < size && arr[j] === arr[j - 1]) run++;
        else { if (run >= 5) s += 3 + (run - 5); run = 1; }
      }
      // finder-like: dark light dark dark dark light dark, with four light modules on one side (outside = light)
      var at = function (k) { return k >= 0 && k < size ? arr[k] : false; };
      for (var k = -4; k < size; k++) {
        var core = at(k) && !at(k + 1) && at(k + 2) && at(k + 3) && at(k + 4) && !at(k + 5) && at(k + 6);
        if (!core) continue;
        var before = !at(k - 1) && !at(k - 2) && !at(k - 3) && !at(k - 4), after = !at(k + 7) && !at(k + 8) && !at(k + 9) && !at(k + 10);
        if (before) s += 40;
        if (after) s += 40;
      }
      return s;
    }
    for (y = 0; y < size; y++) p += line(function (i) { return mod[y][i]; });
    for (x = 0; x < size; x++) p += line(function (i) { return mod[i][x]; });
    for (y = 0; y < size - 1; y++) for (x = 0; x < size - 1; x++) { var c = mod[y][x]; if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3; }
    var dark = 0; for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (mod[y][x]) dark++;
    var total = size * size, kk = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    p += Math.max(0, kk) * 10;
    return p;
  }

  function toSvg(text, opts) {
    var q = build(text, opts), quiet = 4, w = q.size + quiet * 2, path = '';
    for (var y = 0; y < q.size; y++) for (var x = 0; x < q.size; x++) if (q.modules[y][x]) path += 'M' + (x + quiet) + ' ' + (y + quiet) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + w + '" shape-rendering="crispEdges"><rect width="' + w + '" height="' + w + '" fill="#fff"/><path d="' + path + '" fill="#000"/></svg>';
  }
  // Draw into a pdfkit document: square of `side` points at (x, y), quiet zone included.
  function drawPdf(doc, text, x, y, side) {
    var q = build(text), quiet = 4, s = side / (q.size + quiet * 2);
    doc.save().rect(x, y, side, side).fill('#ffffff');
    for (var yy = 0; yy < q.size; yy++) for (var xx = 0; xx < q.size; xx++) if (q.modules[yy][xx]) doc.rect(x + (xx + quiet) * s, y + (yy + quiet) * s, s + 0.01, s + 0.01);
    doc.fill('#000000').restore();
    return q;
  }
  return { build: build, encode: encode, toSvg: toSvg, drawPdf: drawPdf, penalty: penalty };
}));
