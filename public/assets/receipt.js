/* NIKO Hospital — bill receipts shared by the counter desk, the dashboard (pharmacy) and the server (PDF):
   rupees written "Rs 1,23,450.50" (Nepali / Indian grouping), amounts in words (lakh, crore) and the 80 mm thermal
   receipt. Works in the browser (window.NikoReceipt) and in Node (require). No inline scripts. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NikoReceipt = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // ------------------------------------------------------------ money
  function group(intStr) { // 1234567 → 12,34,567
    var last3 = intStr.slice(-3), rest = intStr.slice(0, -3);
    return (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3;
  }
  function num(n) {
    n = Math.round((Number(n) || 0) * 100) / 100;
    var neg = n < 0, a = Math.abs(n), i = Math.floor(a), p = Math.round((a - i) * 100);
    return (neg ? '-' : '') + group(String(i)) + (p ? '.' + (p < 10 ? '0' : '') + p : '');
  }
  function rs(n) { return 'Rs ' + num(n); }

  // ------------------------------------------------------------ words
  var ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  var TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  function two(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : ''); }
  function three(n) { var h = Math.floor(n / 100), r = n % 100; return (h ? ONES[h] + ' Hundred' + (r ? ' ' : '') : '') + (r ? two(r) : ''); }
  // Whole numbers in the Nepali / Indian system: thousand, lakh (1,00,000), crore (1,00,00,000).
  function intWords(n) {
    n = Math.floor(Math.abs(n));
    if (n === 0) return 'Zero';
    var out = [], crore = Math.floor(n / 1e7); n %= 1e7;
    var lakh = Math.floor(n / 1e5); n %= 1e5;
    var th = Math.floor(n / 1000); n %= 1000;
    if (crore) out.push(intWords(crore) + ' Crore');
    if (lakh) out.push(two(lakh) + ' Lakh');
    if (th) out.push(two(th) + ' Thousand');
    if (n) out.push(three(n));
    return out.join(' ');
  }
  // 1250.5 → "Rupees One Thousand Two Hundred Fifty and Fifty Paisa Only"
  function words(amount) {
    var p = Math.round(Math.abs(Number(amount) || 0) * 100), r = Math.floor(p / 100), ps = p % 100;
    return 'Rupees ' + intWords(r) + (ps ? ' and ' + two(ps) + ' Paisa' : '') + ' Only';
  }

  // ------------------------------------------------------- 80 mm receipt
  var MODES = { cash: 'Cash', fonepay: 'Fonepay', esewa: 'eSewa', card: 'Card', bank: 'Bank', credit: 'Credit', advance: 'Advance deposit' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clock(iso) { if (!iso) return ''; var d = new Date(Date.parse(iso) + 345 * 60e3); return ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  function adShort(d) { if (!d) return ''; var p = String(d).slice(0, 10).split('-'); return +p[2] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+p[1] - 1] + ' ' + p[0]; }
  var css = '.rcpt{box-sizing:border-box;width:80mm;padding:3mm 4mm 6mm;font-family:Arial,Helvetica,sans-serif;color:#000;font-size:9pt;line-height:1.3}' +
    '.rcpt .c{text-align:center}.rcpt .rh{font-size:11pt;font-weight:800}.rcpt hr{border:0;border-top:.8pt dashed #000;margin:2mm 0}' +
    '.rcpt table{width:100%;border-collapse:collapse}.rcpt td{padding:.4mm 0;vertical-align:top}.rcpt td.r{text-align:right;white-space:nowrap}' +
    '.rcpt .it td{border-bottom:.3pt dotted #999}.rcpt .tot td{font-weight:700}.rcpt .big td{font-size:11pt;font-weight:800}' +
    '.rcpt .mark{display:inline-block;border:1.5pt solid #000;padding:.5mm 3mm;font-weight:800;letter-spacing:1px;margin-top:1mm}' +
    '.rcpt .w{font-size:8pt;font-style:italic}.rcpt .x{font-size:7.5pt}';
  // bill: the server's bill object. h: { name, address, phones: [], pan }. BS: window.NikoBS or require('./bs.js').
  function html(bill, h, BS) {
    var b = bill, items = b.items || [], pays = b.payments || [], refunds = b.refunds || [];
    var date = BS ? BS.date(b.date, 'en') + ' BS' : b.date;
    var refunded = refunds.reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
    var mark = b.status === 'cancelled' ? 'CANCELLED' : b.due > 0 ? 'DUE ' + rs(b.due) : 'PAID';
    return '<div class="pp rcpt"><div class="c"><div class="rh">' + esc(h.name) + '</div>' + (h.address ? '<div class="x">' + esc(h.address) + '</div>' : '') + '<div class="x">' + esc((h.phones || []).join(', ')) + (h.pan ? ' · PAN ' + esc(h.pan) : '') + '</div>' +
      '<div style="font-weight:800;margin-top:1.5mm">' + (b.status === 'cancelled' ? 'CANCELLED BILL' : 'BILL / RECEIPT') + '</div></div><hr>' +
      '<table><tbody><tr><td>Bill no.</td><td class="r"><b>' + esc(b.no) + '</b></td></tr><tr><td>Date</td><td class="r">' + esc(date) + ' ' + esc(clock(b.at)) + '</td></tr><tr><td></td><td class="r x">(' + esc(adShort(b.date)) + ')</td></tr>' +
      '<tr><td>Patient</td><td class="r"><b>' + esc(b.name) + '</b></td></tr>' + (b.hn ? '<tr><td>Hospital no.</td><td class="r">' + esc(b.hn) + '</td></tr>' : '') +
      ((b.age || b.sex) ? '<tr><td>Age / sex</td><td class="r">' + esc([b.age, b.sex].filter(Boolean).join(' / ')) + '</td></tr>' : '') + '</tbody></table><hr>' +
      '<table class="it"><tbody>' + items.map(function (it, i) {
        return '<tr><td>' + (i + 1) + '. ' + esc(it.name) + '<div class="x">' + esc(num(it.qty)) + ' × ' + esc(num(it.rate)) + '</div></td><td class="r">' + esc(num(it.amount)) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<table><tbody><tr><td>Subtotal</td><td class="r">' + esc(num(b.subtotal)) + '</td></tr>' +
      (b.discount ? '<tr><td>Discount' + (b.discountReason ? ' <span class="x">(' + esc(b.discountReason) + ')</span>' : '') + '</td><td class="r">-' + esc(num(b.discount)) + '</td></tr>' : '') +
      '<tr class="big"><td>Total</td><td class="r">' + esc(rs(b.total)) + '</td></tr>' +
      pays.map(function (p) { return '<tr><td>Paid · ' + esc(MODES[p.mode] || p.mode) + (p.ref ? ' <span class="x">' + esc(p.ref) + '</span>' : '') + '</td><td class="r">' + esc(num(p.amount)) + '</td></tr>'; }).join('') +
      (refunded ? '<tr><td>Refunded</td><td class="r">-' + esc(num(refunded)) + '</td></tr>' : '') +
      '<tr class="tot"><td>Due</td><td class="r">' + esc(rs(b.due)) + '</td></tr></tbody></table>' +
      '<div class="w">' + esc(words(b.total)) + '</div><div class="c"><span class="mark">' + esc(mark) + '</span></div><hr>' +
      '<div class="x">Cashier: ' + esc(b.by || '') + '</div><div class="x c" style="margin-top:1.5mm">Thank you. Please keep this receipt.</div></div>';
  }
  // Paper length for the roll printer: measured from the laid-out receipt when the page can give it (el = the .rcpt
  // element), otherwise a generous estimate from the number of lines.
  function heightMm(bill, el) {
    if (el && el.getBoundingClientRect) { var h = el.getBoundingClientRect().height; if (h > 0) return Math.max(60, Math.ceil(h * 25.4 / 96) + 4); }
    return 115 + 10 * (bill.items || []).length + 6 * ((bill.payments || []).length + (bill.refunds || []).length) + (bill.discount ? 6 : 0);
  }

  return { num: num, rs: rs, words: words, intWords: intWords, html: html, css: css, heightMm: heightMm, MODES: MODES };
}));
