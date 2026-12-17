/* NIKO Hospital — type-ahead suggestions for search boxes (feature "typeahead").
   While someone types two or more letters, a drop-down under the box lists what matches: any part of the name (case
   and accents ignored), phone digits, NH- / lab / bill numbers. ↑ ↓ move, Enter or a tap picks, Esc closes. Picking
   fills the box and runs what the box already does (search, open the patient, open the bill). Nothing picked: the box
   works exactly as before (Enter still searches).

   NikoTypeahead.auto(selector, opts)   attach to every input matching selector, now and after re-rendering
   NikoTypeahead.attach(input, opts)    attach to one input
     opts.source(q) → Promise<[{ label, sub, value, tag }]>   (or use NikoTypeahead.remote(kind) / .local(listFn))
     opts.onPick(item, input)          after the box is filled with item.value (default: NikoTypeahead.fire(input))
     opts.min (2), opts.delay (200)
   Helpers: remote(kind, map), local(listFn), fire(input) (an "input" event, as if typed), submit(input),
   clickWhenReady(selector, ms), fold(text).
   One shared list (#nikoTa) is used for every box, positioned under the open box (fixed, so the page never moves). */
(function () {
  'use strict';
  var LIST_ID = 'nikoTa', list = null, live = null, cur = null, uid = 0, regs = [];
  var TAGS = { patient: 'Patient', mmpatient: 'MediMaster', order: 'Lab order', mm: 'Old report', bill: 'Bill' };

  function featureOn() { var F = window.NikoFeatures; return !(F && typeof F.on === 'function' && !F.on('typeahead')); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fold(s) {
    s = String(s == null ? '' : s);
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
  }
  // bold the typed text where it appears in the label (case ignored)
  function mark(label, q) {
    var s = String(label == null ? '' : label), t = String(q || '').trim();
    var i = t.length >= 2 ? s.toLowerCase().indexOf(t.toLowerCase()) : -1;
    return i < 0 ? esc(s) : esc(s.slice(0, i)) + '<mark>' + esc(s.slice(i, i + t.length)) + '</mark>' + esc(s.slice(i + t.length));
  }

  function ensureList() {
    if (list && document.body.contains(list)) return list;
    list = document.createElement('ul');
    list.id = LIST_ID; list.className = 'ta-list'; list.setAttribute('role', 'listbox'); list.hidden = true;
    list.setAttribute('aria-label', 'Suggestions');
    // keep the focus in the box while a suggestion is pressed
    list.addEventListener('mousedown', function (e) { e.preventDefault(); });
    list.addEventListener('click', function (e) {
      var li = e.target.closest && e.target.closest('[role=option]'); if (!li || !cur) return;
      pick(cur, +li.getAttribute('data-i'));
    });
    list.addEventListener('mousemove', function (e) {
      var li = e.target.closest && e.target.closest('[role=option]'); if (!li || !cur) return;
      var i = +li.getAttribute('data-i'); if (i !== cur.active) { cur.active = i; paint(cur); }
    });
    live = document.createElement('div');
    live.className = 'ta-live'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
    document.body.appendChild(list); document.body.appendChild(live);
    return list;
  }

  function place(st) {
    if (!list || list.hidden || !st) return;
    if (!document.body.contains(st.input)) { close(st); return; }
    var r = st.input.getBoundingClientRect(), vw = document.documentElement.clientWidth || window.innerWidth, vh = window.innerHeight;
    if (!r.width && !r.height) { close(st); return; }
    var w = Math.min(Math.max(r.width, 280), vw - 16), left = Math.max(8, Math.min(r.left, vw - w - 8));
    var below = vh - r.bottom - 8, above = r.top - 8, up = below < 220 && above > below;
    var maxH = Math.max(120, Math.min(380, up ? above : below));
    list.style.left = left + 'px'; list.style.width = w + 'px'; list.style.maxHeight = maxH + 'px';
    if (up) { list.style.top = ''; list.style.bottom = (vh - r.top + 2) + 'px'; } else { list.style.bottom = ''; list.style.top = (r.bottom + 2) + 'px'; }
  }
  function paint(st) {
    var opts = list.querySelectorAll('[role=option]');
    for (var i = 0; i < opts.length; i++) {
      var on = i === st.active;
      opts[i].setAttribute('aria-selected', on ? 'true' : 'false');
      opts[i].classList.toggle('on', on);
      if (on && opts[i].scrollIntoView) opts[i].scrollIntoView({ block: 'nearest' });
    }
    if (st.active >= 0) st.input.setAttribute('aria-activedescendant', LIST_ID + '-' + st.active); else st.input.removeAttribute('aria-activedescendant');
  }
  function open(st, items, q) {
    ensureList();
    if (cur && cur !== st) close(cur);
    st.items = items; st.active = -1; cur = st;
    if (!items.length) { close(st); live.textContent = 'No suggestions'; return; }
    list.innerHTML = items.map(function (x, i) {
      var tag = x.tag || TAGS[x.type] || '';
      return '<li role="option" id="' + LIST_ID + '-' + i + '" data-i="' + i + '" aria-selected="false" class="ta-opt">' +
        '<span class="ta-main"><span class="ta-l">' + mark(x.label, q) + '</span>' + (x.sub ? '<span class="ta-s">' + mark(x.sub, q) + '</span>' : '') + '</span>' +
        (tag && !st.opts.noTag ? '<span class="ta-k">' + esc(tag) + '</span>' : '') + '</li>';
    }).join('');
    list.hidden = false; list.scrollTop = 0;
    st.input.setAttribute('aria-expanded', 'true');
    st.input.setAttribute('aria-controls', LIST_ID);
    place(st); paint(st);
    live.textContent = items.length + (items.length === 1 ? ' suggestion' : ' suggestions') + '. Use up and down arrows, Enter to choose.';
  }
  function close(st) {
    if (st) { st.items = []; st.active = -1; st.seq += 1; clearTimeout(st.t); st.input.setAttribute('aria-expanded', 'false'); st.input.removeAttribute('aria-activedescendant'); }
    if (cur === st || !st) { cur = null; if (list) { list.hidden = true; list.innerHTML = ''; } }
  }
  function isOpen(st) { return cur === st && list && !list.hidden && st.items.length > 0; }

  function run(st) {
    var q = st.input.value.trim(), n = ++st.seq;
    if (q.length < st.opts.min || !featureOn()) { close(st); return; }
    if (st.cache[q]) { open(st, st.cache[q], q); return; }
    Promise.resolve().then(function () { return st.opts.source(q, st.input); }).then(function (items) {
      if (n !== st.seq || document.activeElement !== st.input) return;
      items = (items || []).slice(0, st.opts.max);
      st.cache[q] = items;
      var keys = Object.keys(st.cache); if (keys.length > 40) delete st.cache[keys[0]];
      open(st, items, q);
    }).catch(function () { if (n === st.seq) close(st); });
  }
  function pick(st, i) {
    var it = st.items[i]; if (!it) return;
    close(st);
    if (it.value != null && st.opts.fill !== false) st.input.value = it.value;
    st.picked = st.input.value;
    try { (st.opts.onPick || function (x, inp) { fire(inp); })(it, st.input); } catch (e) { if (window.console) console.error(e); }
  }

  function attach(input, opts) {
    if (!input || input._ta) return input && input._ta;
    opts = opts || {};
    var st = { input: input, opts: { source: opts.source || function () { return Promise.resolve([]); }, onPick: opts.onPick, min: opts.min || 2, delay: opts.delay == null ? 200 : opts.delay, max: opts.max || 10, fill: opts.fill, noTag: !!opts.noTag }, items: [], active: -1, seq: 0, t: null, cache: {}, skip: false };
    input._ta = st;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-haspopup', 'listbox');
    if (!input.getAttribute('autocomplete')) input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', function () {
      if (st.skip) return;
      st.picked = null;
      clearTimeout(st.t);
      if (input.value.trim().length < st.opts.min) { close(st); return; }
      st.t = setTimeout(function () { run(st); }, st.opts.delay);
      if (opts._reg) { opts._reg.lastQ = input.value.trim(); opts._reg.lastAt = Date.now(); }
    });
    input.addEventListener('keydown', function (e) {
      var openNow = isOpen(st), n = st.items.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!openNow) { if (input.value.trim().length >= st.opts.min && featureOn()) { e.preventDefault(); e.stopPropagation(); run(st); } return; }
        e.preventDefault(); e.stopPropagation();
        st.active = e.key === 'ArrowDown' ? (st.active + 1) % n : (st.active <= 0 ? n - 1 : st.active - 1);
        paint(st);
      } else if (e.key === 'Enter' && openNow && st.active >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        pick(st, st.active);
      } else if (e.key === 'Escape' && openNow) {
        e.preventDefault(); e.stopPropagation(); close(st);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        close(st); // Enter with nothing chosen: the box does what it always did
      }
    });
    input.addEventListener('blur', function () { setTimeout(function () { if (document.activeElement !== input && cur === st) close(st); }, 120); });
    return st;
  }

  // An "input" event as if the person typed the value: the page's own search runs; this box's drop-down stays shut.
  function fire(input) {
    var st = input._ta; if (st) st.skip = true;
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } finally { if (st) st.skip = false; }
  }
  function submit(input) {
    var f = input.form; if (!f) return;
    if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }
  // click the element once the page has drawn it (results lists come back from the server a moment later)
  function clickWhenReady(sel, ms) {
    var until = Date.now() + (ms || 3000);
    (function tryIt() {
      var el = typeof sel === 'function' ? sel() : document.querySelector(sel);
      if (el) { el.click(); return; }
      if (Date.now() < until) setTimeout(tryIt, 80);
    }());
  }
  function getJson(url) {
    return fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  // the staff suggestion endpoint: kind = patient | lab | mm | bill | all (comma list); map(items) may filter / reshape
  function remote(kind, map) {
    return function (q) {
      return getJson('/api/suggest?kind=' + encodeURIComponent(kind || 'all') + '&q=' + encodeURIComponent(q)).then(function (j) { var it = j.items || []; return map ? map(it) : it; });
    };
  }
  // a list already in the page: listFn() → [{ label, sub, value, keys }] (keys: extra text to match, e.g. a code)
  function local(listFn, max) {
    return function (q) {
      var f = fold(q), words = f.split(' ').filter(Boolean), d = q.replace(/\D/g, ''), out = [];
      if (!words.length) return Promise.resolve([]);
      (listFn() || []).forEach(function (x) {
        var hay = fold((x.label || '') + ' ' + (x.sub || '') + ' ' + (x.keys || ''));
        if (!words.every(function (w) { return hay.indexOf(w) >= 0; }) && !(d.length >= 3 && String(x.keys || '').replace(/\D/g, '').indexOf(d) >= 0)) return;
        var lab = fold(x.label), sc = lab.indexOf(f) === 0 ? 0 : (' ' + lab).indexOf(' ' + words[0]) >= 0 ? 1 : 2;
        out.push({ sc: sc, x: x });
      });
      out.sort(function (a, b) { return a.sc - b.sc; });
      return Promise.resolve(out.slice(0, max || 10).map(function (o) { return o.x; }));
    };
  }

  // attach on focus to every input matching the selector, also after the page re-draws it
  function auto(selector, opts) {
    var reg = { selector: selector, opts: Object.assign({}, opts || {}), lastQ: '', lastAt: 0 };
    reg.opts._reg = reg;
    regs.push(reg);
    var a = document.activeElement;
    if (a && a.matches && a.matches(selector)) attachFocused(a, reg);
    return reg;
  }
  function attachFocused(el, reg) {
    var fresh = !el._ta, st = attach(el, reg.opts);
    // the page re-drew the box while someone was typing (it keeps what was typed): show the suggestions again
    if (fresh && st && el.value.trim() && el.value.trim() === reg.lastQ && Date.now() - reg.lastAt < 4000) { clearTimeout(st.t); st.t = setTimeout(function () { run(st); }, 60); }
  }
  document.addEventListener('focusin', function (e) {
    var t = e.target; if (!t || !t.matches || t.tagName !== 'INPUT') return;
    for (var i = 0; i < regs.length; i++) if (t.matches(regs[i].selector)) { attachFocused(t, regs[i]); break; }
  });
  window.addEventListener('resize', function () { if (cur) place(cur); });
  window.addEventListener('scroll', function () { if (cur) place(cur); }, true);

  window.NikoTypeahead = { attach: attach, auto: auto, remote: remote, local: local, fire: fire, submit: submit, clickWhenReady: clickWhenReady, fold: fold, close: function () { if (cur) close(cur); } };
}());
