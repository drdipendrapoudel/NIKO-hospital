/* NIKO Hospital — copy saved lab reports from MediMaster into the NIKO lab portal (Lab portal → Old reports).
   READ ONLY on MediMaster: it only asks MediMaster for the report list and each report's results, the same calls
   MediMaster's own "edit report" page makes. It never saves, edits or deletes anything there.

   How to run (lab admin, on the lab computer, Chrome):
     1. Sign in to the NIKO lab portal (nikoaspatal.com.np/lab.html) as lab admin, Director or owner.
     2. Open MediMaster (https://medimastererp.com) and sign in.
     3. Press F12 → Console, paste this whole file, press Enter, then type  NikoMMSync()  and press Enter.
        A NIKO "Copy reports" tab opens (allow pop-ups for MediMaster if Chrome asks) and the reports go to it.
        Run it again any time: only new and changed reports are sent.
     Without a NIKO sign-in on that computer, use a sync key instead (Lab portal → Old reports → Make the sync key):
          NikoMMSync({ key: 'mm_…your key…' })
   Options: { site: 'https://nikoaspatal.com.np', key, all: false (true = send every report again), from: 'YYYY-MM-DD' } */
(function () {
  'use strict';
  var MMS = ['https://medimastererp.com', 'https://app.medimastererp.com'];
  function params(o) { return new URLSearchParams(o).toString(); }
  function list(start, len) {
    return fetch('/api/Investigation/InvReport?' + params({ sEcho: '1', iDisplayStart: String(start), iDisplayLength: String(len), iColumns: '1', Params1: '0', Params2: '0', Params4: '', Params5: '0', Params6: '', Params9: '0', Params8: 'B' }), { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('MediMaster list: ' + r.status + ' (are you signed in?)'); return r.json(); });
  }
  function perform(id) {
    return fetch('/api/investigation/GetPerformData?' + params({ Id: String(id), testIds: '0' }), { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error('MediMaster report ' + id + ': ' + r.status); return r.json(); })
      .then(function (j) { return typeof j === 'string' ? JSON.parse(j) : j; });
  }
  function s(v) { return v == null ? '' : String(v).trim(); }
  function approvers(d) {
    var a = d.ReportApproverDetails; if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = []; } }
    return (Array.isArray(a) ? a : []).filter(function (x) { return x && (x.IncludeInReport || x.IncludeSign); }).map(function (x) {
      return { name: s(x.Full_Name || x.FullName || x.Name), designation: s(x.Degination || x.Designation), reg: s(x.RegNo), role: s(x.ActionType) };
    });
  }
  function shape(row, d) {
    d = d || row;
    var det = Array.isArray(d.performDetails) ? d.performDetails : [];
    return {
      mmId: s(row.id), billNo: s(d.B_BillNo || row.B_BillNo), labNo: s(d.LabNo || row.LabNo), patientCode: s(d.B_Patient_Id || row.B_Patient_Id),
      name: s(d.B_Name), address: s(d.B_Address), mobile: s(d.B_MobileNo), email: s(d.B_Email), sex: s(d.B_Sex), age: s(d.B_Age), ageType: s(d.B_AgeType),
      date: s(d.B_Date || row.B_Date), miti: s(d.B_Miti), time: s(d.B_Time), referredBy: s(d.B_ReferdBy), sampleBy: s(d.B_SampleBy), department: s(d.B_Department), client: s(d.AgentName),
      status: s(row.Status != null ? row.Status : d.Status), verifiedAt: s(d.VerifyedDate), approvedAt: s(d.ApprovedDate), reportedAt: s(d.ReportedDate), groups: s(d.TestGroup_Name || row.TestGroup_Name), remarks: s(d.B_Remarks),
      approvers: approvers(d),
      tests: det.map(function (t, i) {
        return { order: t.TestRank != null ? t.TestRank : i, test: s(t.Test_Name), alt: s(t.Test_AltName), detail: s(t.Test_DetlName), finding: s(t.Finding), flag: s(t.Test_Flag), unit: s(t.Unit_Name),
          low: s(t.Test_RangeFrom), high: s(t.Test_RangeTo), dept: s(t.Test_Deprt), group: s(t.Test_Group), type: s(t.Test_Type), comment: s(t.Test_Comment), header: !!t.IsHeader, print: t.Print !== false };
      }),
    };
  }
  window.NikoMMSync = function (o) {
    o = o || {};
    var site = String(o.site || 'https://nikoaspatal.com.np').replace(/\/+$/, ''), key = o.key;
    var log = o.log || function (m) { console.log('[NIKO sync] ' + m); };
    if (MMS.indexOf(location.origin) < 0) return Promise.reject(new Error('Run this in the MediMaster tab (' + MMS[0] + ').'));
    var have = {}, rows = [], done = 0, sent = { added: 0, updated: 0, same: 0 };
    var W = null, seq = 0, pend = {};
    function json(r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('NIKO: ' + r.status)); return j; }); }
    function ask(msg) {
      return new Promise(function (res, rej) {
        var id = ++seq; pend[id] = res; W.postMessage(Object.assign({ id: id }, msg), site);
        setTimeout(function () { if (pend[id]) { delete pend[id]; rej(new Error('The NIKO tab did not answer. Keep it open and signed in.')); } }, 60000);
      }).then(function (j) { if (j && j.error) throw new Error(j.error); return j; });
    }
    function bridge() {
      return new Promise(function (res, rej) {
        window.addEventListener('message', function on(e) {
          if (e.origin !== site || !e.data) return;
          if (e.data.mmBridgeReady) { window.removeEventListener('message', on); res(); }
        });
        window.addEventListener('message', function (e) { if (e.origin === site && e.data && e.data.mmReply != null && pend[e.data.mmReply]) { var f = pend[e.data.mmReply]; delete pend[e.data.mmReply]; f(e.data.out); } });
        W = window.open(site + '/lab-sync.html', 'nikoMMSync');
        if (!W) return rej(new Error('Chrome blocked the NIKO tab. Allow pop-ups for MediMaster (icon in the address bar) and run NikoMMSync() again.'));
        setTimeout(function () { rej(new Error('The NIKO tab is not ready. Sign in to the NIKO lab portal as lab admin and run NikoMMSync() again.')); }, 30000);
      });
    }
    var since = key
      ? function () { return fetch(site + '/api/l/mm/since', { headers: { 'X-Sync-Key': key } }).then(json); }
      : function () { return ask({ mm: 'since' }); };
    var post = key
      ? function (batch) { return fetch(site + '/api/l/mm/import', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Key': key }, body: JSON.stringify({ reports: batch }) }).then(json); }
      : function (batch) { return ask({ mm: 'batch', reports: batch }); };
    return (key ? Promise.resolve() : bridge()).then(since)
      .then(function (j) { (j.have || []).forEach(function (x) { have[x[0]] = x[1]; }); log('NIKO has ' + j.total + ' reports.'); return list(0, 1); })
      .then(function (first) {
        var total = first.iTotalRecords || 0, starts = []; for (var i = 0; i < total; i += 500) starts.push(i);
        log('MediMaster has ' + total + ' lab bills.');
        return starts.reduce(function (p, st) { return p.then(function () { return list(st, 500).then(function (j) { rows = rows.concat(j.aaData || []); }); }); }, Promise.resolve());
      })
      .then(function () {
        var ST = { 1: 'pending', 2: 'completed', 3: 'cancelled', 4: 'dispatched' };
        var todo = rows.filter(function (r) {
          if (o.from && String(r.B_Date || '').slice(0, 10) < o.from) return false;
          return o.all || have[String(r.id)] !== (ST[r.Status] || String(r.Status)) || ST[r.Status] === 'pending';
        });
        log(todo.length + ' to copy (new, changed or still pending).');
        var batch = [], chain = Promise.resolve();
        todo.forEach(function (r, i) {
          chain = chain.then(function () { return perform(r.id); }).then(function (d) { batch.push(shape(r, d)); }, function (e) { log('skipped ' + r.B_BillNo + ': ' + e.message); })
            .then(function () {
              done += 1;
              if (batch.length >= 20 || i === todo.length - 1) {
                var b = batch; batch = [];
                return b.length ? post(b).then(function (res) { sent.added += res.added; sent.updated += res.updated; sent.same += res.same; log(done + ' / ' + todo.length + ' · NIKO now has ' + res.total); }) : null;
              }
            });
        });
        return chain;
      })
      .then(function () {
        var text = sent.added + ' new, ' + sent.updated + ' changed, ' + sent.same + ' unchanged.';
        log('Done: ' + text); if (W) ask({ mm: 'done', text: text }).catch(function () {}); return sent;
      });
  };
}());
