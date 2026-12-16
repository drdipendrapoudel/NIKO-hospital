/* NIKO Hospital — Code 39 barcodes (hospital number NH-…, IP number IP-…) as inline SVG, shared by the counter desk
   (file stickers, front sheet, visit slip) and the dashboard (admission face sheet, wristband, hospital record card).
   Works in the browser (window.NikoCode39) and in Node (require). No inline scripts. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NikoCode39 = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // 9 elements per character (bar, space, bar, …), 1 = wide. Start/stop is "*". No check digit.
  var C39 = {
    '0': '000110100', '1': '100100001', '2': '001100001', '3': '101100000', '4': '000110001', '5': '100110000', '6': '001110000', '7': '000100101',
    '8': '100100100', '9': '001100100', 'A': '100001001', 'B': '001001001', 'C': '101001000', 'D': '000011001', 'E': '100011000', 'F': '001011000',
    'G': '000001101', 'H': '100001100', 'I': '001001100', 'J': '000011100', 'K': '100000011', 'L': '001000011', 'M': '101000010', 'N': '000010011',
    'O': '100010010', 'P': '001010010', 'Q': '000000111', 'R': '100000110', 'S': '001000110', 'T': '000010110', 'U': '110000001', 'V': '011000001',
    'W': '111000000', 'X': '010010001', 'Y': '110010000', 'Z': '011010000', '-': '010000101', '.': '110000100', ' ': '011000100', '$': '010101000',
    '/': '010100010', '+': '010001010', '%': '000101010', '*': '010010100'
  };
  var WIDE = 2.5, QUIET = 10;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // Bars as [x, width] in narrow-module units, plus the total width (with quiet zones).
  function code39Bars(text) {
    var s = '*' + String(text).toUpperCase().replace(/[^0-9A-Z\-. $\/+%]/g, '') + '*', x = QUIET, bars = [];
    for (var i = 0; i < s.length; i++) {
      var p = C39[s.charAt(i)];
      for (var j = 0; j < 9; j++) { var w = p.charAt(j) === '1' ? WIDE : 1; if (j % 2 === 0) bars.push([x, w]); x += w; }
      if (i < s.length - 1) x += 1; // narrow gap between characters
    }
    return { bars: bars, width: x + QUIET };
  }
  function code39Svg(text) {
    var c = code39Bars(text);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + c.width + ' 40" preserveAspectRatio="none" role="img" aria-label="' + esc(text) + '" shape-rendering="crispEdges"><rect width="' + c.width + '" height="40" fill="#fff"/>' +
      c.bars.map(function (b) { return '<rect x="' + b[0] + '" y="0" width="' + b[1] + '" height="40" fill="#000"/>'; }).join('') + '</svg>';
  }
  return { code39Bars: code39Bars, code39Svg: code39Svg, C39: C39 };
}));
