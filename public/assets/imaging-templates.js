/* USG and 2D Echo report templates, shared by the server (PDF) and the dashboard (editor).
 * Each template: id, kind ('usg' | 'echo'; the Director can add more kinds and formats of this same shape),
 * title, measures (numeric / short fields with unit and adult reference),
 * selects (fixed choices), sections (headed text with short default wording the reporting doctor edits), impression.
 * The default text is a starting point to edit, not a conclusion. calc() only fills derived numbers (FS, E/A, E/e′);
 * it never writes the impression.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NikoImaging = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  var GRADES = ['None', 'Trivial', 'Mild', 'Moderate', 'Severe'];
  function m(k, l, u, ref, type) { return { k: k, l: l, u: u || '', ref: ref || '', type: type || 'num' }; }
  function s(k, l, t) { return { k: k, l: l, t: t || '' }; }

  var ABD_TOP = [
    s('liver', 'Liver', 'Normal in size and echotexture. No focal lesion. IHBR not dilated.'),
    s('gb', 'Gall bladder', 'Well distended. Wall not thickened. No calculus or sludge.'),
    s('cbd', 'CBD', 'Not dilated.'),
    s('pancreas', 'Pancreas', 'Normal in size and echotexture where visualised.'),
    s('spleen', 'Spleen', 'Normal in size and echotexture.'),
    s('rk', 'Right kidney', 'Normal in size and echotexture. Corticomedullary differentiation maintained. No calculus or hydronephrosis.'),
    s('lk', 'Left kidney', 'Normal in size and echotexture. Corticomedullary differentiation maintained. No calculus or hydronephrosis.'),
    s('ub', 'Urinary bladder', 'Adequately distended. Wall not thickened. No calculus or mass.')
  ];
  var ABD_END = [s('others', 'Others', 'No free fluid in the abdomen or pelvis. No enlarged lymph nodes seen.')];
  var ABD_MEAS = [m('liverSpan', 'Liver span', 'cm', '≤ 15.5'), m('spleenLen', 'Spleen length', 'cm', '≤ 12'), m('rkLen', 'Right kidney length', 'cm', '9–12'), m('lkLen', 'Left kidney length', 'cm', '9–12')];

  var T = [
    { id: 'usg-abd-m', kind: 'usg', title: 'USG Abdomen & Pelvis (Male)',
      measures: ABD_MEAS.concat([m('prostateVol', 'Prostate volume', 'cc', '≤ 25')]), selects: [],
      sections: ABD_TOP.concat([s('prostate', 'Prostate', 'Normal in size and echotexture.')], ABD_END),
      impression: 'No significant abnormality detected on this scan.' },
    { id: 'usg-abd-f', kind: 'usg', title: 'USG Abdomen & Pelvis (Female)',
      measures: ABD_MEAS.concat([m('uterus', 'Uterus (L × AP × W)', 'cm', '', 'text'), m('et', 'Endometrial thickness', 'mm', '')]), selects: [],
      sections: ABD_TOP.concat([s('uterus', 'Uterus', 'Anteverted, normal in size and echotexture. No focal lesion.'), s('endo', 'Endometrium', 'Central and regular.'), s('ovaries', 'Ovaries / adnexa', 'Both ovaries normal in size and echotexture. No adnexal mass.')], ABD_END),
      impression: 'No significant abnormality detected on this scan.' },
    { id: 'usg-kub', kind: 'usg', title: 'USG KUB',
      measures: [m('rkLen', 'Right kidney length', 'cm', '9–12'), m('lkLen', 'Left kidney length', 'cm', '9–12'), m('prostateVol', 'Prostate volume', 'cc', '≤ 25'), m('preVoid', 'Pre-void bladder volume', 'ml', ''), m('pvr', 'Post-void residual (PVR)', 'ml', '< 50')], selects: [],
      sections: [
        s('rk', 'Right kidney', 'Normal in size and echotexture. Corticomedullary differentiation maintained. No calculus or hydronephrosis.'),
        s('lk', 'Left kidney', 'Normal in size and echotexture. Corticomedullary differentiation maintained. No calculus or hydronephrosis.'),
        s('ureters', 'Ureters', 'Not dilated.'),
        s('ub', 'Urinary bladder', 'Adequately distended. Wall not thickened. No calculus or mass.'),
        s('prostate', 'Prostate (if male)', 'Normal in size and echotexture.')],
      impression: 'No significant abnormality detected in the urinary tract.' },
    { id: 'usg-obs-early', kind: 'usg', title: 'USG Obstetric – Early pregnancy',
      measures: [m('msd', 'Mean sac diameter (MSD)', 'mm', ''), m('crl', 'Crown–rump length (CRL)', 'mm', ''), m('fhr', 'Fetal heart rate', 'bpm', '110–180'), m('ga', 'Gestational age', '', '', 'text'), m('edd', 'EDD', '', '', 'text')], selects: [],
      sections: [
        s('uterus', 'Uterus', 'Bulky, with a single intrauterine gestational sac.'),
        s('gs', 'Gestational sac', 'Regular in outline, normally placed.'),
        s('ys', 'Yolk sac', 'Seen, normal.'),
        s('fp', 'Fetal pole / cardiac activity', 'Single fetal pole with cardiac activity seen.'),
        s('adnexa', 'Adnexa', 'Both ovaries normal. No adnexal mass.'),
        s('pod', 'Cul-de-sac', 'No free fluid.')],
      impression: 'Single live intrauterine pregnancy of ___ weeks ___ days by CRL.' },
    { id: 'usg-obs-late', kind: 'usg', title: 'USG Obstetric – 2nd / 3rd trimester',
      measures: [m('bpd', 'BPD', 'mm', ''), m('hc', 'HC', 'mm', ''), m('ac', 'AC', 'mm', ''), m('fl', 'FL', 'mm', ''), m('efw', 'Estimated fetal weight (EFW)', 'g', ''), m('fhr', 'Fetal heart rate', 'bpm', '110–160'), m('afi', 'Amniotic fluid index (AFI)', 'cm', '5–25'), m('ga', 'Gestational age', '', '', 'text'), m('edd', 'EDD', '', '', 'text')],
      selects: [{ k: 'presentation', l: 'Presentation', o: ['Cephalic', 'Breech', 'Transverse', 'Oblique', 'Variable'], d: 'Cephalic' }],
      sections: [
        s('fetus', 'Fetus', 'Single live intrauterine fetus.'),
        s('cardiac', 'Cardiac activity', 'Present and regular.'),
        s('placenta', 'Placenta', 'Posterior, upper segment, grade ___. Not low lying.'),
        s('liquor', 'Liquor', 'Adequate.'),
        s('anatomy', 'Fetal anatomy (limited survey)', 'No gross anomaly seen on this limited survey.'),
        s('cervix', 'Cervix', 'Closed, length ___ cm.')],
      impression: 'Single live intrauterine fetus of ___ weeks ___ days, cephalic presentation. Liquor adequate.' },
    { id: 'usg-pelvis-f', kind: 'usg', title: 'USG Pelvis (Female)',
      measures: [m('uterus', 'Uterus (L × AP × W)', 'cm', '', 'text'), m('et', 'Endometrial thickness', 'mm', ''), m('ro', 'Right ovary', 'cm', '', 'text'), m('lo', 'Left ovary', 'cm', '', 'text')], selects: [],
      sections: [
        s('uterus', 'Uterus', 'Anteverted, normal in size and echotexture. No focal lesion.'),
        s('endo', 'Endometrium', 'Central and regular.'),
        s('ro', 'Right ovary', 'Normal in size and echotexture.'),
        s('lo', 'Left ovary', 'Normal in size and echotexture.'),
        s('adnexa', 'Adnexa', 'No adnexal mass.'),
        s('pod', 'Pouch of Douglas', 'No free fluid.'),
        s('ub', 'Urinary bladder', 'Adequately distended, normal.')],
      impression: 'Normal pelvic scan.' },
    { id: 'usg-thyroid', kind: 'usg', title: 'USG Thyroid / Neck',
      measures: [m('rl', 'Right lobe', 'cm', '', 'text'), m('ll', 'Left lobe', 'cm', '', 'text'), m('isth', 'Isthmus thickness', 'mm', '≤ 5')], selects: [],
      sections: [
        s('rl', 'Right lobe', 'Normal in size and echotexture. No nodule.'),
        s('ll', 'Left lobe', 'Normal in size and echotexture. No nodule.'),
        s('isthmus', 'Isthmus', 'Normal.'),
        s('vasc', 'Vascularity', 'Normal.'),
        s('nodes', 'Neck lymph nodes', 'No significantly enlarged lymph node.')],
      impression: 'Normal thyroid gland.' },
    { id: 'usg-breast', kind: 'usg', title: 'USG Breast',
      measures: [], selects: [{ k: 'birads', l: 'BI-RADS category', o: ['', '1', '2', '3', '4A', '4B', '4C', '5', '6'], d: '' }],
      sections: [
        s('right', 'Right breast', 'Normal fibroglandular tissue. No focal lesion.'),
        s('left', 'Left breast', 'Normal fibroglandular tissue. No focal lesion.'),
        s('ducts', 'Ducts / nipple', 'Not dilated.'),
        s('axillae', 'Axillae', 'No significantly enlarged lymph node.')],
      impression: 'No focal breast lesion seen.' },
    { id: 'usg-scrotum', kind: 'usg', title: 'USG Scrotum',
      measures: [m('rtVol', 'Right testis volume', 'ml', ''), m('ltVol', 'Left testis volume', 'ml', '')], selects: [],
      sections: [
        s('rt', 'Right testis', 'Normal in size and echotexture. Normal vascularity.'),
        s('lt', 'Left testis', 'Normal in size and echotexture. Normal vascularity.'),
        s('epi', 'Epididymides', 'Normal on both sides.'),
        s('others', 'Others', 'No hydrocele. No varicocele.')],
      impression: 'Normal scrotal scan.' },
    { id: 'usg-soft', kind: 'usg', title: 'USG Small parts / Soft tissue',
      measures: [m('size', 'Lesion size', 'cm', '', 'text')], selects: [],
      sections: [
        s('region', 'Region examined', ''),
        s('findings', 'Findings', 'No focal collection or mass lesion seen in the region examined.'),
        s('vasc', 'Vascularity', 'No abnormal vascularity.')],
      impression: 'No significant abnormality in the region examined.' },
    { id: 'usg-chest', kind: 'usg', title: 'USG Chest (pleural effusion)',
      measures: [m('rVol', 'Right effusion (approx.)', 'ml', ''), m('lVol', 'Left effusion (approx.)', 'ml', '')], selects: [],
      sections: [
        s('right', 'Right pleural space', 'No pleural effusion.'),
        s('left', 'Left pleural space', 'No pleural effusion.'),
        s('others', 'Others', 'Diaphragmatic movement normal on both sides.')],
      impression: 'No pleural effusion.' },
    { id: 'echo', kind: 'echo', title: '2D Echocardiography & Doppler',
      measures: [
        m('aoRoot', 'Aortic root', 'mm', '20–37'), m('la', 'Left atrium', 'mm', '27–40'), m('ivsd', 'IVSd', 'mm', '6–11'), m('lvidd', 'LVIDd', 'mm', '39–59'),
        m('lvpwd', 'LVPWd', 'mm', '6–11'), m('lvids', 'LVIDs', 'mm', '22–40'), m('ef', 'LV ejection fraction', '%', '52–72'), m('fs', 'Fractional shortening', '%', '25–43'),
        m('tapse', 'TAPSE', 'mm', '≥ 17'), m('rvsp', 'RVSP / PASP', 'mmHg', '< 35')],
      doppler: [m('mvE', 'Mitral E', 'cm/s', '60–100'), m('mvA', 'Mitral A', 'cm/s', '40–80'), m('ea', 'E/A', '', '0.8–2.0'), m('dt', 'Deceleration time', 'ms', '160–240'), m('ePrime', 'e′ (septal)', 'cm/s', '≥ 7'), m('eePrime', 'E/e′', '', '< 15')],
      valves: [{ k: 'mv', l: 'Mitral valve' }, { k: 'av', l: 'Aortic valve' }, { k: 'tv', l: 'Tricuspid valve' }, { k: 'pv', l: 'Pulmonary valve' }],
      selects: [{ k: 'diastolic', l: 'Diastolic function', o: ['Normal', 'Grade I (impaired relaxation)', 'Grade II (pseudonormal)', 'Grade III (restrictive)', 'Indeterminate'], d: 'Normal' }],
      sections: [
        s('chambers', 'Chambers', 'All cardiac chambers are normal in size.'),
        s('lvfn', 'LV systolic function', 'Normal LV systolic function.'),
        s('rwma', 'Regional wall motion', 'No regional wall motion abnormality.'),
        s('rv', 'RV function', 'Normal RV size and function.'),
        s('septa', 'IAS / IVS', 'Intact.'),
        s('pericardium', 'Pericardium', 'No pericardial effusion.'),
        s('clot', 'Clot / vegetation', 'No intracardiac clot or vegetation.'),
        s('ivc', 'IVC', 'Normal size with normal respiratory variation.')],
      impression: 'Normal cardiac chambers and valves. LVEF ___ %. No RWMA. Normal diastolic function.' }
  ];
  var BY = {}; T.forEach(function (x) { BY[x.id] = x; });

  function n(v) { var x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) ? x : null; }
  function r(x, d) { var p = Math.pow(10, d); return String(Math.round(x * p) / p); }
  // Derived numbers only (never the impression). Returns the keys it filled.
  function calc(f) {
    var out = {};
    var dd = n(f.lvidd), ds = n(f.lvids), e = n(f.mvE), a = n(f.mvA), ep = n(f.ePrime);
    if (dd && ds !== null && dd > 0) out.fs = r((dd - ds) / dd * 100, 0);
    if (e !== null && a) out.ea = r(e / a, 2);
    if (e !== null && ep) out.eePrime = r(e / ep, 1);
    return out;
  }
  // Starting values for a new report from a template (a built-in one by id, or any template object of the same shape:
  // the Director's own formats from the "Report formats" section use it too).
  function blankOf(t) {
    if (!t) return null;
    var f = {};
    (t.sections || []).forEach(function (x) { f['s_' + x.k] = x.t || ''; });
    (t.selects || []).forEach(function (x) { f[x.k] = x.d || ''; });
    (t.valves || []).forEach(function (v) { f[v.k + '_morph'] = 'Normal'; f[v.k + '_sten'] = 'None'; f[v.k + '_regur'] = 'None'; });
    return { fields: f, impression: t.impression || '', advice: t.advice || '' };
  }
  function blank(id) { var b = blankOf(BY[id]); if (b) delete b.advice; return b; }
  // The derived numbers a template fills by itself: the echo ones (built-in echo and its copies, calc 'echo'), and a
  // numeric field with a formula (fx) over other numeric fields of the same format, worked out by the lab's safe
  // formula evaluator (lis-core.js; no eval). Only keys the template has are returned; a formula with an input
  // missing gives ''.
  function derived(t, f, LIS) {
    var out = {}, list = (t.measures || []).concat(t.doppler || []), has = {};
    list.forEach(function (m) { has[m.k] = 1; });
    if (t.calc === 'echo' || (t.calc === undefined && t.kind === 'echo')) { var c = calc(f); Object.keys(c).forEach(function (k) { if (has[k]) out[k] = c[k]; }); }
    if (LIS && LIS.evalFormula) {
      var vars = {};
      list.forEach(function (m) { if (!m.fx) { var v = n(f[m.k]); if (v !== null) vars[String(m.k).toUpperCase()] = v; } });
      list.forEach(function (m) { if (m.fx) { var x = LIS.evalFormula(m.fx, vars); out[m.k] = x && x.value !== undefined ? r(x.value, 2) : ''; } });
    }
    return out;
  }
  return { templates: T, byId: function (id) { return BY[id] || null; }, calc: calc, blank: blank, blankOf: blankOf, derived: derived, GRADES: GRADES };
}));
