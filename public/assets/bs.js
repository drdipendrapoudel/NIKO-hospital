/* Bikram Sambat (Nepali) calendar for the website and the server.
 * Dates are stored as AD "YYYY-MM-DD" everywhere; this file only converts them for display and works out
 * BS months (e.g. "1st Saturday of the Nepali month" for visiting specialists).
 * Month lengths 2000–2090 BS checked against two independent converters (nepali-date-converter, bikram-sambat).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NikoBS = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  // month length minus 28, 12 digits per year, 2000 BS → 2099 BS
  var T = '243432221213334333212122334432212122343432221123243432221213334333212122334432212122343432221123333433122113334333212122' +
    '334432212122343432221123333433122122334333212122334432212122343432221123333433122122334333212122343432212122343432221213' +
    '333433212122334333212122343432221122343432221213333433212122334333212122343432221123243432221213334333212122334342212122' +
    '343432221123243432221213334333212122334432212122343432221123243433122113334333212122334432212122343432221123333433122122' +
    '334333212122334432212122343432221123333433122122334333212122343432212122343432221123333433212122334333212122343432221122' +
    '343432221213333433212122334333212122343432221122343432221213334333212122334342212122343432221123243432221213334333212122' +
    '334432212122343432221123243433121213334333212122334432212122343432221123333433122113334333212122334432212122343432221123' +
    '333433122122334333212122343432212122343432221123333433212122334333212122343432221122343432221213333433212122334333212122' +
    '343432221122343432221213334333212122334333212122334332221222343423221222243432221222334333221222234423221222243432221222' +
    '243432221222334432212122343432221123333433122113334333212122334432212122343432221123333433122122334333212122343432212122';
  var Y0 = 2000, Y1 = 2099;
  var ANCHOR = Date.UTC(1943, 3, 14); // 1 Baisakh 2000 BS
  var MONTHS = {
    en: ['Baisakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'],
    ne: ['बैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज', 'कात्तिक', 'मंसिर', 'पुस', 'माघ', 'फागुन', 'चैत']
  };
  var WEEK = {
    en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    enShort: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    ne: ['आइतबार', 'सोमबार', 'मंगलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार'],
    neShort: ['आइत', 'सोम', 'मंगल', 'बुध', 'बिही', 'शुक्र', 'शनि']
  };
  var NE_DIGITS = '०१२३४५६७८९';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function daysInMonth(y, m) { if (y < Y0 || y > Y1) return 30; return 28 + +T.charAt((y - Y0) * 12 + (m - 1)); }
  function num(n, lang) { var s = String(n); return lang === 'ne' ? s.replace(/\d/g, function (c) { return NE_DIGITS.charAt(+c); }) : s; }

  // "2026-12-05" | Date → { y, m, d, dow } in BS (null if outside the table)
  function toBS(v) {
    var y, mo, da;
    if (v instanceof Date) { if (isNaN(v.getTime())) return null; y = v.getFullYear(); mo = v.getMonth() + 1; da = v.getDate(); }
    else { var p = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || '')); if (!p) return null; y = +p[1]; mo = +p[2]; da = +p[3]; }
    var utc = Date.UTC(y, mo - 1, da), left = Math.round((utc - ANCHOR) / 864e5);
    if (left < 0) return null;
    var dow = new Date(utc).getUTCDay();
    for (var by = Y0; by <= Y1; by++) {
      for (var bm = 1; bm <= 12; bm++) {
        var n = daysInMonth(by, bm);
        if (left < n) return { y: by, m: bm, d: left + 1, dow: dow };
        left -= n;
      }
    }
    return null;
  }
  // BS → AD "YYYY-MM-DD"
  function toAD(by, bm, bd) {
    var days = 0;
    for (var y = Y0; y < by; y++) for (var m = 1; m <= 12; m++) days += daysInMonth(y, m);
    for (var m2 = 1; m2 < bm; m2++) days += daysInMonth(by, m2);
    var dt = new Date(ANCHOR + (days + bd - 1) * 864e5);
    return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
  }

  function monthName(m, lang, short) { var n = MONTHS[lang === 'ne' ? 'ne' : 'en'][m - 1]; return short && lang !== 'ne' ? n.slice(0, 3) : n; }
  function weekdayName(dow, lang, short) { return WEEK[(lang === 'ne' ? 'ne' : 'en') + (short ? 'Short' : '')][dow]; }

  // o: { weekday: 'short'|'long', day: bool, month: 'short'|'long', year: bool }
  // default → "Sat, 19 Mangsir 2083" / "शनि, १९ मंसिर २०८३"
  function format(v, lang, o) {
    var b = toBS(v);
    if (!b) return v instanceof Date ? '' : String(v || '');
    o = o || { weekday: 'short', day: true, month: 'long', year: true };
    var parts = [];
    if (o.day) parts.push(num(b.d, lang));
    if (o.month) parts.push(monthName(b.m, lang, o.month === 'short'));
    if (o.year) parts.push(num(b.y, lang));
    var s = parts.join(' ');
    if (o.weekday) s = weekdayName(b.dow, lang, o.weekday === 'short') + (s ? ', ' + s : '');
    return s;
  }
  // plain "19 Mangsir 2083"
  function date(v, lang) { return format(v, lang, { day: true, month: 'long', year: true }); }
  // a moment (ISO time) → "19 Mangsir 2083, 11:46" in Nepal time
  function when(iso, lang) {
    var t = iso instanceof Date ? iso.getTime() : Date.parse(iso);
    if (isNaN(t)) return '';
    var np = new Date(t + 345 * 60e3), ymd = np.toISOString().slice(0, 10);
    return date(ymd, lang) + ', ' + num(np.toISOString().slice(11, 16), lang);
  }
  // Nth occurrence of this weekday in its BS month (1 = first)
  function nthInMonth(v) { var b = toBS(v); return b ? Math.ceil(b.d / 7) : 0; }
  function today() { return new Date(Date.now() + 345 * 60e3).toISOString().slice(0, 10); }

  return { toBS: toBS, toAD: toAD, daysInMonth: daysInMonth, format: format, date: date, when: when, nthInMonth: nthInMonth,
    monthName: monthName, weekdayName: weekdayName, num: num, today: today, MONTHS: MONTHS };
}));

/* Browser only: every date the page shows comes out in BS, and every date box opens a BS calendar. */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !window.NikoBS) return;
  var B = window.NikoBS;
  function pageLang(locales) {
    var l = Array.isArray(locales) ? locales[0] : locales;
    if (l) return /^ne/i.test(l) ? 'ne' : 'en';
    return /^ne/i.test(document.documentElement.lang || '') ? 'ne' : 'en';
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function localYmd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  // Date#toLocaleDateString / toLocaleString → BS (keeps the options: weekday, day, month, year, hour)
  var origDate = Date.prototype.toLocaleDateString, origStr = Date.prototype.toLocaleString;
  function bsLocale(d, locales, o, withTime) {
    if (isNaN(d.getTime()) || !B.toBS(d)) return null;
    var lang = pageLang(locales);
    var any = o && (o.weekday || o.day || o.month || o.year);
    var f = any ? { weekday: o.weekday ? (o.weekday === 'long' ? 'long' : 'short') : '', day: !!o.day, month: o.month ? (o.month === 'short' || o.month === 'narrow' || o.month === 'numeric' || o.month === '2-digit' ? 'short' : 'long') : '', year: !!o.year }
      : { day: true, month: 'long', year: true };
    var s = B.format(localYmd(d), lang, f);
    var time = withTime && (!o || o.hour || o.minute || !any);
    if (time) s += (s ? ', ' : '') + B.num(pad(d.getHours()) + ':' + pad(d.getMinutes()), lang);
    return s;
  }
  Date.prototype.toLocaleDateString = function (locales, o) { var s = bsLocale(this, locales, o, false); return s === null ? origDate.apply(this, arguments) : s; };
  Date.prototype.toLocaleString = function (locales, o) { var s = bsLocale(this, locales, o, true); return s === null ? origStr.apply(this, arguments) : s; };

  // <input type="date"> → a button that opens a BS month calendar (the input keeps the AD value for the server)
  var pop = null, active = null, py = 2083, pm = 1;
  var valDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  function css() {
    if (document.getElementById('bs-cal-css')) return;
    var st = document.createElement('style'); st.id = 'bs-cal-css';
    st.textContent = '.bs-date-btn{display:flex;align-items:center;justify-content:space-between;gap:10px;font:inherit;color:inherit;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;width:100%;min-height:42px;cursor:pointer;text-align:left}' +
      '.bs-date-btn:focus-visible{outline:2px solid #0f4c81;outline-offset:2px}.bs-hide{position:absolute!important;width:1px!important;height:1px!important;opacity:0!important;pointer-events:none!important;margin:0!important;padding:0!important;border:0!important}' +
      '.bs-pop{position:fixed;z-index:9999;background:#fff;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 24px 60px rgba(15,23,42,.26);padding:12px;width:292px;color:#0f172a;display:none;font-family:inherit}.bs-pop.open{display:block}' +
      '.bs-pop-h{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}.bs-pop-h select{padding:4px 6px;font:600 13px inherit;border:1px solid #cbd5e1;border-radius:6px;background:#fff;width:auto}' +
      '.bs-pop-n{width:30px;height:30px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;cursor:pointer;font-size:15px;padding:0}' +
      '.bs-pop-g{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;text-align:center}.bs-pop-g small{font-size:11px;font-weight:700;color:#64748b;padding:3px 0}' +
      '.bs-pop-g button{aspect-ratio:1;border:0;border-radius:6px;background:none;font:500 13px inherit;color:#0f172a;cursor:pointer;padding:0}.bs-pop-g button:hover{background:#e2e8f0}' +
      '.bs-pop-g button[disabled]{color:#cbd5e1;cursor:default;background:none}.bs-pop-g button.today{box-shadow:inset 0 0 0 1.5px #0f4c81;font-weight:700}.bs-pop-g button.sel{background:#0f4c81;color:#fff;font-weight:700}' +
      '.bs-pop-f{display:flex;justify-content:space-between;margin-top:8px;padding-top:8px;border-top:1px solid #e2e8f0}.bs-pop-f button{font-size:12px;padding:5px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;cursor:pointer;font-weight:600}';
    (document.head || document.documentElement).appendChild(st);
  }
  function ensurePop() {
    if (pop) return pop;
    css();
    pop = document.createElement('div'); pop.className = 'bs-pop'; pop.setAttribute('role', 'dialog');
    document.body.appendChild(pop);
    pop.addEventListener('click', function (e) {
      e.stopPropagation();
      var n = e.target.closest('[data-bs-dir]');
      if (n) { pm += +n.getAttribute('data-bs-dir'); if (pm < 1) { pm = 12; py--; } if (pm > 12) { pm = 1; py++; } draw(); return; }
      var d = e.target.closest('[data-bs-ymd]');
      if (d && active && !d.disabled) { var inp = active; close(); set(inp, d.getAttribute('data-bs-ymd')); return; }
      if (e.target.closest('[data-bs-clear]') && active) { var i2 = active; close(); set(i2, ''); return; }
      if (e.target.closest('[data-bs-close]')) close();
    });
    pop.addEventListener('change', function (e) {
      if (e.target.matches('[data-bs-m]')) pm = +e.target.value;
      if (e.target.matches('[data-bs-y]')) py = +e.target.value;
      draw();
    });
    document.addEventListener('click', function (e) { if (pop.classList.contains('open') && !pop.contains(e.target) && (!active || !active._bsBtn.contains(e.target))) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop.classList.contains('open')) { var a = active; close(); if (a) a._bsBtn.focus(); } });
    return pop;
  }
  function draw() {
    var lang = pageLang(), today = B.today(), cur = active ? valDesc.get.call(active) : '', min = active ? active.min : '', max = active ? active.max : '';
    var first = B.toAD(py, pm, 1), dow = new Date(first + 'T00:00:00Z').getUTCDay(), n = B.daysInMonth(py, pm), ys = '';
    for (var y = 2075; y <= 2095; y++) ys += '<option value="' + y + '"' + (y === py ? ' selected' : '') + '>' + B.num(y, lang) + '</option>';
    var h = '<div class="bs-pop-h"><button type="button" class="bs-pop-n" data-bs-dir="-1" aria-label="Previous month">‹</button><div style="display:flex;gap:4px"><select data-bs-m aria-label="Month">' +
      B.MONTHS[lang].map(function (m, i) { return '<option value="' + (i + 1) + '"' + (i + 1 === pm ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select><select data-bs-y aria-label="Year">' + ys + '</select></div>' +
      '<button type="button" class="bs-pop-n" data-bs-dir="1" aria-label="Next month">›</button></div><div class="bs-pop-g">' +
      [0, 1, 2, 3, 4, 5, 6].map(function (i) { return '<small>' + B.weekdayName(i, lang, true).slice(0, lang === 'ne' ? 4 : 2) + '</small>'; }).join('');
    for (var i = 0; i < dow; i++) h += '<span></span>';
    for (var d = 1; d <= n; d++) {
      var k = B.toAD(py, pm, d), off = (min && k < min) || (max && k > max);
      h += '<button type="button" data-bs-ymd="' + k + '" class="' + (k === today ? 'today ' : '') + (k === cur ? 'sel' : '') + '"' + (off ? ' disabled' : '') + ' aria-label="' + B.date(k, lang) + '">' + B.num(d, lang) + '</button>';
    }
    h += '</div><div class="bs-pop-f">' + (active && !active.required ? '<button type="button" data-bs-clear>' + (lang === 'ne' ? 'हटाउनुहोस्' : 'Clear') + '</button>' : '<span></span>') + '<button type="button" data-bs-close>' + (lang === 'ne' ? 'बन्द' : 'Close') + '</button></div>';
    pop.innerHTML = h;
  }
  function open(inp) {
    ensurePop(); active = inp;
    var b = B.toBS(valDesc.get.call(inp) || inp.min || B.today()) || B.toBS(B.today()); py = b.y; pm = b.m; draw();
    pop.classList.add('open');
    var r = inp._bsBtn.getBoundingClientRect(), top = r.bottom + 6, left = r.left;
    if (top + 340 > window.innerHeight) top = Math.max(8, r.top - 340);
    if (left + 300 > window.innerWidth) left = Math.max(8, window.innerWidth - 300);
    pop.style.top = top + 'px'; pop.style.left = left + 'px';
  }
  function close() { if (pop) pop.classList.remove('open'); active = null; }
  function label(inp) {
    if (!inp._bsBtn) return;
    var v = valDesc.get.call(inp), lang = pageLang();
    inp._bsBtn.innerHTML = '<span>' + (v ? B.format(v, lang, { weekday: 'short', day: true, month: 'long', year: true }) : String(inp.getAttribute('data-empty') || (lang === 'ne' ? 'मिति छान्नुहोस्' : 'Choose a date')).replace(/[<&]/g, '')) + '</span><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="opacity:.6;flex:none"><path d="M8 2v3"/><path d="M16 2v3"/><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/></svg>';
  }
  function set(inp, v) { valDesc.set.call(inp, v); label(inp); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }
  function upgrade(inp) {
    if (inp._bsBtn) return;
    css();
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'bs-date-btn';
    if (inp.id) btn.setAttribute('aria-describedby', inp.id);
    inp._bsBtn = btn; inp.classList.add('bs-hide'); inp.setAttribute('tabindex', '-1'); inp.setAttribute('data-bs', '1');
    inp.parentNode.insertBefore(btn, inp.nextSibling);
    Object.defineProperty(inp, 'value', { configurable: true, get: function () { return valDesc.get.call(this); }, set: function (v) { valDesc.set.call(this, v); label(this); } });
    inp.addEventListener('invalid', function () { btn.style.borderColor = '#c0392b'; });
    label(inp);
    btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); if (active === inp) close(); else open(inp); });
  }
  function scan() { var l = document.querySelectorAll('input[type="date"]:not([data-bs])'); for (var i = 0; i < l.length; i++) upgrade(l[i]); }
  function start() { scan(); new MutationObserver(function () { if (document.querySelector('input[type="date"]:not([data-bs])')) scan(); }).observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}());
