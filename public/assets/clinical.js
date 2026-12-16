/* NIKO Hospital — ward and emergency clinical helpers shared by the server (lib/ipd.js, lib/er.js) and the dashboard:
   vital-sign checks against fixed adult thresholds, the NEWS2 early warning score (Royal College of Physicians 2017),
   medicine dose times from the frequency and the medication record (due / overdue), nursing shifts and bed-day
   counting. All times are Nepal time (UTC+5:45); values are ISO strings or milliseconds. No inline scripts. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NikoClinical = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var NPT = 345 * 60e3, DAY = 864e5, MIN = 60e3;
  function ms(x) { return typeof x === 'number' ? x : Date.parse(x); }
  function num(v) { if (v === '' || v == null) return null; var n = Number(String(v).replace(/[^\d.\-]/g, '')); return isFinite(n) && String(v).trim() !== '' ? n : null; }

  // ------------------------------------------------------------ vitals
  // Temperature typed in °F (98.4) or °C (36.9): a value above 45 is taken as °F unless the unit says otherwise.
  function tempC(v, unit) {
    var n = num(v); if (n === null) return null;
    var f = unit === 'F' || (unit !== 'C' && n > 45);
    return Math.round((f ? (n - 32) * 5 / 9 : n) * 10) / 10;
  }
  function bp(s) { var m = /^\s*(\d{2,3})\s*\/\s*(\d{2,3})\s*$/.exec(String(s || '')); return m ? { sbp: +m[1], dbp: +m[2] } : { sbp: null, dbp: null }; }

  // NEWS2 points for each parameter. Scale 1 for SpO2 unless scale 2 (hypercapnic respiratory failure, target 88–92 %)
  // was chosen by a clinician. Supplemental oxygen scores 2.
  function rrPts(n) { return n === null ? null : n <= 8 ? 3 : n <= 11 ? 1 : n <= 20 ? 0 : n <= 24 ? 2 : 3; }
  function spo2Pts1(n) { return n === null ? null : n <= 91 ? 3 : n <= 93 ? 2 : n <= 95 ? 1 : 0; }
  function spo2Pts2(n, o2) {
    if (n === null) return null;
    if (n <= 83) return 3; if (n <= 85) return 2; if (n <= 87) return 1; if (n <= 92) return 0;
    if (!o2) return 0; // 93 % or more on air
    return n <= 94 ? 1 : n <= 96 ? 2 : 3;
  }
  function sbpPts(n) { return n === null ? null : n <= 90 ? 3 : n <= 100 ? 2 : n <= 110 ? 1 : n <= 219 ? 0 : 3; }
  function pulsePts(n) { return n === null ? null : n <= 40 ? 3 : n <= 50 ? 1 : n <= 90 ? 0 : n <= 110 ? 1 : n <= 130 ? 2 : 3; }
  function tempPts(c) { return c === null ? null : c <= 35.0 ? 3 : c <= 36.0 ? 1 : c <= 38.0 ? 0 : c <= 39.0 ? 1 : 2; }
  // Consciousness: Alert = 0; new Confusion, Voice, Pain, Unresponsive = 3. Without ACVPU a GCS of 15 counts as alert
  // and a lower GCS as not alert (so it is never under-scored).
  function avpu(v) {
    var a = String(v.acvpu || '').toUpperCase().charAt(0);
    if ('ACVPU'.indexOf(a) >= 0 && a) return a;
    var g = num(v.gcs); if (g === null) return '';
    return g >= 15 ? 'A' : 'C';
  }
  function news2(v) {
    v = v || {};
    var b = v.sbp != null && v.sbp !== '' ? { sbp: num(v.sbp) } : bp(v.bp);
    var o2 = v.o2 === true || v.o2 === 'yes' || v.o2 === '1' || v.o2 === 1;
    var scale = Number(v.scale) === 2 ? 2 : 1, spo2 = num(v.spo2), c = avpu(v);
    var parts = {
      rr: rrPts(num(v.rr)),
      spo2: scale === 2 ? spo2Pts2(spo2, o2) : spo2Pts1(spo2),
      air: v.o2 === undefined || v.o2 === '' || v.o2 === null ? null : o2 ? 2 : 0,
      sbp: sbpPts(b.sbp),
      pulse: pulsePts(num(v.pulse)),
      consciousness: c ? (c === 'A' ? 0 : 3) : null,
      temp: tempPts(tempC(v.temp, v.tempUnit)),
    };
    var score = 0, missing = [], three = false;
    Object.keys(parts).forEach(function (k) { if (parts[k] === null) missing.push(k); else { score += parts[k]; if (parts[k] === 3) three = true; } });
    var band = score >= 7 ? 'high' : score >= 5 ? 'medium' : three ? 'low-medium' : 'low';
    var label = { high: 'High – emergency response', medium: 'Medium – urgent response', 'low-medium': 'Low–medium – urgent ward review (a single score of 3)', low: score === 0 ? 'Low (0) – routine monitoring' : 'Low – ward assessment' }[band];
    return { score: score, parts: parts, complete: !missing.length, missing: missing, band: band, label: label, scale: scale, consciousness: c };
  }
  var BAND_COLOUR = { low: '#17603a', 'low-medium': '#b7791f', medium: '#c05621', high: '#b42318' };

  // Fixed adult thresholds: a reading outside them is shown in red (for guidance; the doctor decides).
  var LIMITS = {
    temp: function (v) { var c = tempC(v.temp, v.tempUnit); return c !== null && (c < 36 || c > 38); },
    pulse: function (v) { var n = num(v.pulse); return n !== null && (n < 50 || n > 100); },
    bp: function (v) { var b = bp(v.bp); return b.sbp !== null && (b.sbp < 90 || b.sbp > 160 || b.dbp < 50 || b.dbp > 100); },
    rr: function (v) { var n = num(v.rr); return n !== null && (n < 12 || n > 20); },
    spo2: function (v) { var n = num(v.spo2); return n !== null && n < (Number(v.scale) === 2 ? 88 : 94); },
    gcs: function (v) { var n = num(v.gcs); return n !== null && n < 15; },
    pain: function (v) { var n = num(v.pain); return n !== null && n >= 7; },
    sugar: function (v) { var n = num(v.sugar); return n !== null && (n < 70 || n > 200); }, // mg/dL
  };
  function flags(v) { var out = {}; Object.keys(LIMITS).forEach(function (k) { if (LIMITS[k](v || {})) out[k] = true; }); return out; }

  // ------------------------------------------------------------ Nepal time
  function npDay(t) { return new Date(ms(t) + NPT).toISOString().slice(0, 10); }
  function npClock(t) { return new Date(ms(t) + NPT).toISOString().slice(11, 16); }
  function npAt(day, hhmm) { var p = day.split('-'), h = hhmm.split(':'); return Date.UTC(+p[0], +p[1] - 1, +p[2], +h[0], +h[1]) - NPT; }
  function addDays(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10); }

  // Nursing shifts: morning 07–13, evening 13–19, night 19–07 (next day).
  function shiftOf(t) {
    var x = ms(t), day = npDay(x), hh = npClock(x);
    if (hh >= '07:00' && hh < '13:00') return { name: 'Morning', from: npAt(day, '07:00'), to: npAt(day, '13:00') };
    if (hh >= '13:00' && hh < '19:00') return { name: 'Evening', from: npAt(day, '13:00'), to: npAt(day, '19:00') };
    var start = hh >= '19:00' ? day : addDays(day, -1);
    return { name: 'Night', from: npAt(start, '19:00'), to: npAt(addDays(start, 1), '07:00') };
  }

  // ------------------------------------------------------------ medicines
  // Standard dose times (Nepal time). STAT: once, at the start. SOS: when needed (never due). Anything else: manual.
  var FREQ = {
    OD: ['08:00'], BD: ['08:00', '20:00'], TDS: ['08:00', '14:00', '20:00'], QID: ['06:00', '12:00', '18:00', '22:00'], HS: ['21:00'],
    q6h: ['00:00', '06:00', '12:00', '18:00'], q8h: ['06:00', '14:00', '22:00'], q12h: ['08:00', '20:00'], STAT: 'once', SOS: 'prn',
  };
  var FREQ_LABEL = { OD: 'once a day (08)', BD: 'twice a day (08, 20)', TDS: 'three times (08, 14, 20)', QID: 'four times (06, 12, 18, 22)', HS: 'at bedtime (21)', q6h: 'every 6 h (00, 06, 12, 18)', q8h: 'every 8 h (06, 14, 22)', q12h: 'every 12 h (08, 20)', STAT: 'once, now', SOS: 'when needed' };
  var EARLY = 30 * MIN, LATE = 60 * MIN; // a dose is due from 30 min before its time; overdue 60 min after
  function freqKey(f) { var s = String(f || '').trim(); var k = Object.keys(FREQ).filter(function (x) { return x.toLowerCase() === s.toLowerCase(); })[0]; return k || ''; }
  // Scheduled dose times (ms) of an order inside [from, to).
  function doseSlots(order, from, to) {
    var k = freqKey(order.freq), start = ms(order.start || order.at), stop = order.stop ? ms(order.stop) : Infinity, out = [];
    from = ms(from); to = ms(to);
    if (!k || FREQ[k] === 'prn') return out;
    if (FREQ[k] === 'once') { if (start >= from && start < to && start < stop) out.push(start); return out; }
    for (var d = addDays(npDay(from), -1); d <= npDay(to); d = addDays(d, 1)) {
      FREQ[k].forEach(function (hh) { var x = npAt(d, hh); if (x >= from && x < to && x >= start && x < stop) out.push(x); });
    }
    return out.sort(function (a, b) { return a - b; });
  }
  // Each scheduled dose with what was recorded for it: given / held / refused, else due / overdue / upcoming.
  function doses(order, entries, from, to, now) {
    now = ms(now);
    var mine = (entries || []).filter(function (e) { return e.orderId === order.id && !e.struck && e.slot; });
    return doseSlots(order, from, to).map(function (x) {
      var e = mine.filter(function (m) { return ms(m.slot) === x; }).pop();
      var st = e ? e.status : now > x + LATE ? 'overdue' : now >= x - EARLY ? 'due' : 'upcoming';
      return { slot: new Date(x).toISOString(), status: st, entry: e || null };
    });
  }

  // ------------------------------------------------------------ bed days
  // One day for each midnight (Nepal time) the patient spends in a bed, charged to the bed occupied at that midnight;
  // at least one day for the stay (a same-day discharge is charged to the first bed).
  function midnights(a, b) { return Math.max(0, Math.floor((ms(b) + NPT) / DAY) - Math.floor((ms(a) + NPT) / DAY)); }
  function bedDays(segments, end) {
    var out = (segments || []).map(function (s) { return { seg: s, days: midnights(s.from, s.to || end) }; });
    var total = out.reduce(function (n, x) { return n + x.days; }, 0);
    if (!total && out.length) { out[0].days = 1; total = 1; }
    return { lines: out, total: total };
  }

  return {
    news2: news2, flags: flags, tempC: tempC, bp: bp, BAND_COLOUR: BAND_COLOUR, FREQ: FREQ, FREQ_LABEL: FREQ_LABEL, freqKey: freqKey,
    doseSlots: doseSlots, doses: doses, shiftOf: shiftOf, bedDays: bedDays, midnights: midnights, npDay: npDay, npClock: npClock, npAt: npAt, addDays: addDays,
    EARLY: EARLY, LATE: LATE,
  };
}));
