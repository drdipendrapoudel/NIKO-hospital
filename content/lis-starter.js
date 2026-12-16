// Lab portal starter set (Phase 6): tests, parameters, units and reference ranges for the common tests, used once to
// fill the test master the first time the lab portal is opened. These are STARTER RANGES from standard textbook adult
// and paediatric tables — the pathologist must review every one for the lab's own analysers, reagents and methods
// (Lab portal → Masters → Tests). Ranges that depend heavily on the method (hormones, enzymes, cardiac markers,
// vitamins) are marked reviewNeeded and show a "review" tag until the pathologist saves them.
// Ages: [from, to) in D(ays) / M(onths) / Y(ears); "to" is not included, so bands that meet never overlap.
// Each test: [code, name, short, department, specimen, container, TAT hours, contentId|null, extra, params].
// Each parameter: [code, name, unit, decimals, type, ranges | normal answers, extra].
'use strict';

const r = (sex, from, to, unit, low, high, text, preg) => ({ sex: sex || '', ageFrom: from ?? '', ageTo: to ?? '', ageUnit: unit || 'Y', low: low ?? '', high: high ?? '', text: text || '', preg: !!preg });
const adult = (low, high, text) => r('', '', '', 'Y', low, high, text);
const MF = (mLow, mHigh, fLow, fHigh, from) => [r('M', from ?? 12, '', 'Y', mLow, mHigh), r('F', from ?? 12, '', 'Y', fLow, fHigh)];

const POS_NEG = ['Negative', 'Positive'];
const REACTIVE = ['Non-reactive', 'Reactive'];
const NIL_PLUS = ['Nil', 'Trace', '+', '++', '+++', '++++'];
const ABS_PRES = ['Absent', 'Present'];
const TITRE = ['<1:20', '1:20', '1:40', '1:80', '1:160', '1:320', '1:640'];

const N = 'num', T = 'text', C = 'choice', F = 'formula';
const D = { HAEM: 'Haematology', BIO: 'Biochemistry', SERO: 'Serology/Immunology', CLIN: 'Clinical pathology', MICRO: 'Microbiology', HISTO: 'Histo/Cytopathology', HORM: 'Hormones', OTHER: 'Other' };
const TUBE = { EDTA: 'EDTA (lavender)', PLAIN: 'Plain / clot activator (red)', SST: 'Gel SST (yellow)', CIT: 'Sodium citrate (light blue)', FLU: 'Fluoride (grey)', ESR: 'ESR (black)', URINE: 'Urine container', STOOL: 'Stool container', STERILE: 'Sterile container', SWAB: 'Swab', SLIDE: 'Slide', SPUTUM: 'Sputum container', JAR: 'Formalin jar' };

const HB = ['HB', 'Haemoglobin', 'g/dL', 1, N, [r('', 0, 7, 'D', 14.0, 24.0), r('', 7, 30, 'D', 11.0, 20.0), r('', 1, 6, 'M', 9.5, 14.0), r('', 6, 12 * 12, 'M', 11.0, 14.5), ...MF(13.0, 17.0, 12.0, 15.0)], { critLow: 7, critHigh: 20, deltaPct: 20, deltaDays: 7 }];
const TLC = ['TLC', 'Total leucocyte count (WBC)', '/µL', 0, N, [r('', 0, 7, 'D', 9000, 30000), r('', 7, 30, 'D', 5000, 21000), r('', 1, 24, 'M', 6000, 17500), r('', 2, 12, 'Y', 5000, 14500), r('', 12, '', 'Y', 4000, 11000)], { critLow: 2000, critHigh: 30000, deltaPct: 50, deltaDays: 7 }];
const PLT = ['PLT', 'Platelet count', '/µL', 0, N, [adult(150000, 410000)], { critLow: 20000, critHigh: 1000000, deltaPct: 50, deltaDays: 7 }];
const diff = (code, name, aLow, aHigh, cLow, cHigh) => [code, name, '%', 0, N, [r('', 1, 6 * 12, 'M', cLow, cHigh), r('', 6, '', 'Y', aLow, aHigh)], {}];

const TESTS = [
  // ---------------------------------------------------------------- Haematology
  ['CBC', 'Complete blood count (CBC)', 'CBC', D.HAEM, 'Whole blood', TUBE.EDTA, 4, 'cbc-complete-blood-count-full-panel', { method: 'Automated haematology analyser', volume: '2 mL' }, [
    HB,
    ['RBC', 'RBC count', 'million/µL', 2, N, [r('', 1, 12, 'Y', 4.0, 5.2), ...MF(4.5, 5.5, 3.8, 4.8)], {}],
    ['HCT', 'Haematocrit (PCV)', '%', 1, N, [r('', 1, 12, 'Y', 35, 45), ...MF(40, 50, 36, 46)], {}],
    ['MCV', 'MCV', 'fL', 1, F, [adult(83, 101)], { formula: 'HCT / RBC * 10' }],
    ['MCH', 'MCH', 'pg', 1, F, [adult(27, 32)], { formula: 'HB / RBC * 10' }],
    ['MCHC', 'MCHC', 'g/dL', 1, F, [adult(31.5, 34.5)], { formula: 'HB / HCT * 100' }],
    ['RDW', 'RDW-CV', '%', 1, N, [adult(11.6, 14.0)], {}],
    TLC,
    diff('NEUT', 'Neutrophils', 40, 75, 25, 60), diff('LYMPH', 'Lymphocytes', 20, 45, 35, 65), diff('MONO', 'Monocytes', 2, 10, 2, 10), diff('EOS', 'Eosinophils', 1, 6, 1, 6), diff('BASO', 'Basophils', 0, 1, 0, 1),
    PLT,
  ]],
  ['HB', 'Haemoglobin (Hb)', 'Hb', D.HAEM, 'Whole blood', TUBE.EDTA, 2, 'haemoglobin-hb', {}, [HB]],
  ['TLC', 'Total leucocyte count (TLC)', 'TLC', D.HAEM, 'Whole blood', TUBE.EDTA, 2, 'total-leucocyte-count-tlc', {}, [TLC]],
  ['PLT', 'Platelet count', 'PLT', D.HAEM, 'Whole blood', TUBE.EDTA, 2, 'platelet-count', {}, [PLT]],
  ['ESR', 'ESR', 'ESR', D.HAEM, 'Whole blood', TUBE.ESR, 2, 'esr', { method: 'Westergren' }, [['ESR', 'ESR (1st hour)', 'mm/hr', 0, N, [r('M', 12, 50, 'Y', 0, 15), r('M', 50, '', 'Y', 0, 20), r('F', 12, 50, 'Y', 0, 20), r('F', 50, '', 'Y', 0, 30), r('', 0, 12, 'Y', 0, 10)], {}]]],
  ['BG', 'Blood grouping & Rh', 'BG', D.HAEM, 'Whole blood', TUBE.EDTA, 1, 'blood-grouping', { method: 'Slide / tube agglutination' }, [['ABO', 'ABO group', '', 0, C, ['A', 'B', 'AB', 'O'], { choices: ['A', 'B', 'AB', 'O'], normal: [] }], ['RH', 'Rh (D)', '', 0, C, [], { choices: ['Positive', 'Negative'], normal: [] }]]],
  ['BT', 'Bleeding time (BT)', 'BT', D.HAEM, 'Capillary blood', TUBE.SLIDE, 1, 'bleeding-time-bt', { method: 'Duke' }, [['BT', 'Bleeding time', 'min', 1, N, [adult(2, 7)], {}]]],
  ['CT', 'Clotting time (CT)', 'CT', D.HAEM, 'Whole blood', TUBE.PLAIN, 1, 'clotting-time-ct', { method: 'Lee–White' }, [['CT', 'Clotting time', 'min', 1, N, [adult(4, 9)], {}]]],
  ['PTINR', 'Prothrombin time (PT) / INR', 'PT/INR', D.HAEM, 'Citrated plasma', TUBE.CIT, 3, 'pt-inr', { method: 'Coagulometer' }, [
    ['PT', 'Prothrombin time (patient)', 'sec', 1, N, [adult(11.0, 13.5)], { reviewNeeded: true }],
    ['PTC', 'Prothrombin time (control / MNPT)', 'sec', 1, N, [], { default: '12.0', normalText: 'reagent lot value' }],
    ['ISI', 'ISI of the reagent', '', 2, N, [], { default: '1.00', normalText: 'reagent lot value' }],
    ['INR', 'INR', '', 2, F, [adult(0.8, 1.2)], { formula: '(PT / PTC) ^ ISI', critHigh: 5, deltaPct: 30, deltaDays: 14, normalText: 'Therapeutic range on warfarin usually 2.0 - 3.0' }],
  ]],
  ['APTT', 'APTT', 'APTT', D.HAEM, 'Citrated plasma', TUBE.CIT, 3, 'aptt', {}, [['APTT', 'APTT (patient)', 'sec', 1, N, [adult(26, 40)], { reviewNeeded: true }], ['APTTC', 'APTT (control)', 'sec', 1, N, [], {}]]],
  ['MP', 'Malaria parasite (MP)', 'MP', D.HAEM, 'Whole blood', TUBE.EDTA, 2, 'malaria-parasite-mp', { method: 'Peripheral smear (thick and thin)', reportable: 'malaria' }, [
    ['MPS', 'Malaria parasite (smear)', '', 0, C, [], { choices: ['Not seen', 'P. vivax seen', 'P. falciparum seen', 'Mixed infection seen'], normal: ['Not seen'] }],
    ['MPRDT', 'Malaria antigen (RDT)', '', 0, C, [], { choices: ['Negative', 'P. vivax positive', 'P. falciparum positive', 'Mixed positive', 'Not done'], normal: ['Negative', 'Not done'] }],
  ]],
  // --------------------------------------------------------------- Biochemistry
  ['FBS', 'Blood sugar — fasting (FBS)', 'FBS', D.BIO, 'Fluoride plasma', TUBE.FLU, 2, 'blood-sugar-fasting-fbs', { fasting: true, method: 'GOD-POD' }, [['GLUF', 'Glucose (fasting)', 'mg/dL', 0, N, [adult(70, 100)], { critLow: 40, critHigh: 450, normalText: '70 - 100 (100 - 125 prediabetes, ≥ 126 diabetes)' }]]],
  ['PPBS', 'Blood sugar — post-prandial (PP)', 'PP', D.BIO, 'Fluoride plasma', TUBE.FLU, 2, 'blood-sugar-post-prandial-pp', { method: 'GOD-POD' }, [['GLUPP', 'Glucose (2 h after meal)', 'mg/dL', 0, N, [adult(70, 140)], { critLow: 40, critHigh: 450 }]]],
  ['RBS', 'Blood sugar — random (RBS)', 'RBS', D.BIO, 'Fluoride plasma', TUBE.FLU, 1, null, { method: 'GOD-POD' }, [['GLUR', 'Glucose (random)', 'mg/dL', 0, N, [adult(70, 140)], { critLow: 40, critHigh: 450 }]]],
  ['HBA1C', 'HbA1c', 'HbA1c', D.BIO, 'Whole blood', TUBE.EDTA, 24, 'hba1c', { method: 'HPLC / immunoassay' }, [['HBA1C', 'HbA1c', '%', 1, N, [adult(4.0, 5.6)], { normalText: '< 5.7 normal; 5.7 - 6.4 prediabetes; ≥ 6.5 diabetes' }], ['EAG', 'Estimated average glucose', 'mg/dL', 0, F, [], { formula: '28.7 * HBA1C - 46.7' }]]],
  ['UREA', 'Urea', 'Urea', D.BIO, 'Serum', TUBE.SST, 3, 'urea', { method: 'Urease-GLDH' }, [['UREA', 'Urea', 'mg/dL', 0, N, [r('', 0, 12, 'Y', 10, 40), r('', 12, '', 'Y', 15, 45)], { critHigh: 200, deltaPct: 50, deltaDays: 7 }]]],
  ['CREA', 'Creatinine', 'Creat', D.BIO, 'Serum', TUBE.SST, 3, 'creatinine', { method: 'Jaffe kinetic / enzymatic' }, [
    ['CREA', 'Creatinine', 'mg/dL', 2, N, [r('', 0, 30, 'D', 0.3, 1.0), r('', 1, 12, 'M', 0.2, 0.4), r('', 1, 12, 'Y', 0.3, 0.7), ...MF(0.7, 1.3, 0.6, 1.1)], { critHigh: 7.0, deltaPct: 50, deltaDays: 7 }],
    ['EGFR', 'eGFR (CKD-EPI 2021, adults)', 'mL/min/1.73m²', 0, F, [r('', 18, '', 'Y', 90, '')], { formula: '142 * min(CREA / (0.9 - 0.2 * FEMALE), 1) ^ (-0.302 + 0.061 * FEMALE) * max(CREA / (0.9 - 0.2 * FEMALE), 1) ^ (-1.2) * 0.9938 ^ AGE * (1 + 0.012 * FEMALE)', normalText: '≥ 90 normal; 60 - 89 mildly decreased; < 60 decreased' }],
  ]],
  ['NA', 'Sodium (Na)', 'Na', D.BIO, 'Serum', TUBE.SST, 3, 'sodium-na', { method: 'ISE' }, [['NA', 'Sodium', 'mmol/L', 0, N, [adult(135, 145)], { critLow: 120, critHigh: 160, deltaPct: 8, deltaDays: 3 }]]],
  ['K', 'Potassium (K)', 'K', D.BIO, 'Serum', TUBE.SST, 3, 'potassium-k', { method: 'ISE' }, [['K', 'Potassium', 'mmol/L', 1, N, [adult(3.5, 5.1)], { critLow: 2.5, critHigh: 6.5, deltaPct: 20, deltaDays: 3 }]]],
  ['UA', 'Uric acid', 'UA', D.BIO, 'Serum', TUBE.SST, 3, 'uric-acid', { method: 'Uricase' }, [['UA', 'Uric acid', 'mg/dL', 1, N, MF(3.5, 7.2, 2.6, 6.0, 0), {}]]],
  ['BIL', 'Bilirubin (total / direct)', 'Bil', D.BIO, 'Serum', TUBE.SST, 3, 'bilirubin-total-direct', { method: 'Diazo' }, [
    ['TBIL', 'Bilirubin total', 'mg/dL', 2, N, [r('', 0, 1, 'D', '', 5.0), r('', 1, 2, 'D', '', 8.0), r('', 2, 5, 'D', '', 12.0), r('', 5, 30, 'D', '', 10.0), r('', 1, '', 'M', 0.3, 1.2)], { critHigh: 15 }],
    ['DBIL', 'Bilirubin direct', 'mg/dL', 2, N, [adult(0.0, 0.3)], {}],
    ['IBIL', 'Bilirubin indirect', 'mg/dL', 2, F, [adult(0.2, 0.9)], { formula: 'TBIL - DBIL' }],
  ]],
  ['SGOT', 'SGOT (AST)', 'AST', D.BIO, 'Serum', TUBE.SST, 3, 'sgot-ast', { method: 'IFCC without P5P' }, [['AST', 'SGOT (AST)', 'U/L', 0, N, MF(0, 40, 0, 32, 0), { reviewNeeded: true }]]],
  ['SGPT', 'SGPT (ALT)', 'ALT', D.BIO, 'Serum', TUBE.SST, 3, 'sgpt-alt', { method: 'IFCC without P5P' }, [['ALT', 'SGPT (ALT)', 'U/L', 0, N, MF(0, 41, 0, 33, 0), { reviewNeeded: true }]]],
  ['ALP', 'Alkaline phosphatase (ALP)', 'ALP', D.BIO, 'Serum', TUBE.SST, 3, 'alkaline-phosphatase-alp', { method: 'IFCC (AMP buffer)' }, [['ALP', 'Alkaline phosphatase', 'U/L', 0, N, [r('', 0, 15, 'Y', 100, 390), r('M', 15, '', 'Y', 40, 129), r('F', 15, '', 'Y', 35, 104)], { reviewNeeded: true }]]],
  ['TP', 'Serum total protein', 'TP', D.BIO, 'Serum', TUBE.SST, 3, 'serum-total-protein', { method: 'Biuret' }, [
    ['TP', 'Total protein', 'g/dL', 1, N, [adult(6.4, 8.3)], {}],
    ['GLOB', 'Globulin', 'g/dL', 1, F, [adult(2.3, 3.5)], { formula: 'TP - ALB' }],
    ['AGR', 'A/G ratio', '', 2, F, [adult(1.1, 2.2)], { formula: 'ALB / (TP - ALB)' }],
  ]],
  ['ALB', 'Serum albumin', 'Alb', D.BIO, 'Serum', TUBE.SST, 3, 'serum-albumin', { method: 'BCG' }, [['ALB', 'Albumin', 'g/dL', 1, N, [adult(3.5, 5.2)], {}]]],
  ['LIPID', 'Lipid profile', 'Lipid', D.BIO, 'Serum', TUBE.SST, 6, 'lipid-profile-full-panel', { fasting: true, method: 'Enzymatic (CHOD-POD / GPO-PAP), direct HDL' }, [
    ['TC', 'Total cholesterol', 'mg/dL', 0, N, [adult('', 200)], { normalText: '< 200 desirable; 200 - 239 borderline; ≥ 240 high' }],
    ['TG', 'Triglycerides', 'mg/dL', 0, N, [adult('', 150)], { normalText: '< 150 normal; 150 - 199 borderline; ≥ 200 high' }],
    ['HDL', 'HDL cholesterol', 'mg/dL', 0, N, [r('M', '', '', 'Y', 40, ''), r('F', '', '', 'Y', 50, '')], {}],
    ['LDL', 'LDL cholesterol (Friedewald)', 'mg/dL', 0, F, [adult('', 130)], { formula: 'TC - HDL - TG / 5', normalText: '< 100 optimal; 100 - 129 near optimal; 130 - 159 borderline; ≥ 160 high. Not valid when TG ≥ 400.' }],
    ['VLDL', 'VLDL cholesterol', 'mg/dL', 0, F, [adult('', 30)], { formula: 'TG / 5' }],
    ['TCHDL', 'Total cholesterol / HDL ratio', '', 1, F, [adult('', 5)], { formula: 'TC / HDL' }],
  ]],
  ['CHOL', 'Total cholesterol', 'TC', D.BIO, 'Serum', TUBE.SST, 3, 'total-cholesterol', { fasting: true }, [['TC', 'Total cholesterol', 'mg/dL', 0, N, [adult('', 200)], {}]]],
  ['TRIG', 'Triglyceride', 'TG', D.BIO, 'Serum', TUBE.SST, 3, 'triglyceride', { fasting: true }, [['TG', 'Triglycerides', 'mg/dL', 0, N, [adult('', 150)], {}]]],
  ['HDLC', 'HDL cholesterol', 'HDL', D.BIO, 'Serum', TUBE.SST, 3, 'hdl-cholesterol', { fasting: true }, [['HDL', 'HDL cholesterol', 'mg/dL', 0, N, [r('M', '', '', 'Y', 40, ''), r('F', '', '', 'Y', 50, '')], {}]]],
  ['CA', 'Serum calcium', 'Ca', D.BIO, 'Serum', TUBE.SST, 3, null, { method: 'Arsenazo III' }, [
    ['CA', 'Calcium (total)', 'mg/dL', 1, N, [r('', 0, 12, 'Y', 8.8, 10.8), r('', 12, '', 'Y', 8.6, 10.2)], { critLow: 6.0, critHigh: 13.0 }],
    ['CCA', 'Corrected calcium (for albumin)', 'mg/dL', 1, F, [adult(8.6, 10.2)], { formula: 'CA + 0.8 * (4 - ALB)' }],
  ]],
  ['AMY', 'Amylase', 'Amyl', D.BIO, 'Serum', TUBE.SST, 3, 'amylase', { method: 'CNPG3' }, [['AMY', 'Amylase', 'U/L', 0, N, [adult(28, 100)], { reviewNeeded: true }]]],
  ['TROPI', 'Troponin I', 'TnI', D.BIO, 'Serum', TUBE.SST, 1, 'troponin-i', { method: 'Immunoassay' }, [['TNI', 'Troponin I', 'ng/mL', 3, N, [adult('', 0.04)], { reviewNeeded: true, normalText: 'Below the 99th percentile of the assay' }]]],
  ['CRP', 'C-reactive protein (CRP)', 'CRP', D.SERO, 'Serum', TUBE.SST, 3, 'c-reactive-protein-crp', { method: 'Immunoturbidimetry' }, [['CRP', 'CRP', 'mg/L', 1, N, [adult('', 5)], {}]]],
  // ----------------------------------------------------------- Hormones
  ['T3', 'T3', 'T3', D.HORM, 'Serum', TUBE.SST, 24, 't3', { method: 'CLIA / ECLIA' }, [['T3', 'T3 (total)', 'ng/mL', 2, N, [adult(0.8, 2.0)], { reviewNeeded: true }]]],
  ['T4', 'T4', 'T4', D.HORM, 'Serum', TUBE.SST, 24, 't4', { method: 'CLIA / ECLIA' }, [['T4', 'T4 (total)', 'µg/dL', 1, N, [adult(5.1, 14.1)], { reviewNeeded: true }]]],
  ['TSH', 'TSH', 'TSH', D.HORM, 'Serum', TUBE.SST, 24, 'tsh', { method: 'CLIA / ECLIA' }, [['TSH', 'TSH', 'µIU/mL', 2, N, [adult(0.27, 4.2), r('F', 12, '', 'Y', 0.1, 2.5, '', true)], { reviewNeeded: true, normalText: 'Pregnancy (1st trimester) 0.1 - 2.5' }]]],
  ['VITD', 'Vitamin D (25-OH)', 'Vit D', D.HORM, 'Serum', TUBE.SST, 48, 'vitamin-d-25-oh', { method: 'CLIA' }, [['VITD', '25-OH vitamin D', 'ng/mL', 1, N, [adult(30, 100)], { reviewNeeded: true, normalText: '< 20 deficient; 20 - 29 insufficient; 30 - 100 sufficient' }]]],
  ['B12', 'Vitamin B12', 'B12', D.HORM, 'Serum', TUBE.SST, 48, 'vitamin-b12', { method: 'CLIA' }, [['B12', 'Vitamin B12', 'pg/mL', 0, N, [adult(197, 771)], { reviewNeeded: true }]]],
  ['PSA', 'PSA (total)', 'PSA', D.HORM, 'Serum', TUBE.SST, 24, 'psa', { method: 'CLIA' }, [['PSA', 'PSA (total)', 'ng/mL', 2, N, [r('M', '', '', 'Y', '', 4.0)], { reviewNeeded: true }]]],
  // ----------------------------------------------------- Serology / immunology
  ['RA', 'RA factor', 'RA', D.SERO, 'Serum', TUBE.SST, 3, 'ra-factor', { method: 'Latex agglutination' }, [['RA', 'RA factor', '', 0, C, [], { choices: POS_NEG, normal: ['Negative'] }], ['RAT', 'Titre (if positive)', 'IU/mL', 0, N, [adult('', 8)], {}]]],
  ['ASO', 'Anti-streptolysin O (ASO)', 'ASO', D.SERO, 'Serum', TUBE.SST, 3, 'anti-streptolysin-o-aso', { method: 'Latex agglutination' }, [['ASO', 'ASO titre', 'IU/mL', 0, N, [r('', 0, 18, 'Y', '', 250), r('', 18, '', 'Y', '', 200)], {}]]],
  ['WIDAL', 'Widal test', 'Widal', D.SERO, 'Serum', TUBE.SST, 3, null, { method: 'Slide / tube agglutination', reportable: 'widal' }, [
    ['STO', 'S. Typhi O', '', 0, C, [], { choices: TITRE, normal: ['<1:20', '1:20', '1:40', '1:80'] }], ['STH', 'S. Typhi H', '', 0, C, [], { choices: TITRE, normal: ['<1:20', '1:20', '1:40', '1:80'] }],
    ['SPAH', 'S. Paratyphi AH', '', 0, C, [], { choices: TITRE, normal: ['<1:20', '1:20', '1:40', '1:80'] }], ['SPBH', 'S. Paratyphi BH', '', 0, C, [], { choices: TITRE, normal: ['<1:20', '1:20', '1:40', '1:80'] }],
  ]],
  ['HBSAG', 'HBsAg (Hepatitis B)', 'HBsAg', D.SERO, 'Serum', TUBE.SST, 2, 'hbsag-hepatitis-b', { method: 'Rapid immunochromatography', reportable: 'hbsag' }, [['HBSAG', 'HBsAg', '', 0, C, [], { choices: REACTIVE, normal: ['Non-reactive'] }]]],
  ['HIV', 'HIV 1 & 2 antibody', 'HIV', D.SERO, 'Serum', TUBE.SST, 2, 'hiv', { method: 'Rapid test (national algorithm)', reportable: 'hiv' }, [['HIV', 'HIV 1 & 2 antibody', '', 0, C, [], { choices: REACTIVE, normal: ['Non-reactive'] }]]],
  ['HCV', 'HCV antibody (Hepatitis C)', 'HCV', D.SERO, 'Serum', TUBE.SST, 2, 'hcv-hepatitis-c', { method: 'Rapid immunochromatography' }, [['HCV', 'Anti-HCV', '', 0, C, [], { choices: REACTIVE, normal: ['Non-reactive'] }]]],
  ['VDRL', 'VDRL', 'VDRL', D.SERO, 'Serum', TUBE.SST, 2, 'vdrl', { method: 'Flocculation' }, [['VDRL', 'VDRL', '', 0, C, [], { choices: REACTIVE, normal: ['Non-reactive'] }]]],
  ['DENGUE', 'Dengue NS1 / IgM / IgG', 'Dengue', D.SERO, 'Serum', TUBE.SST, 2, 'dengue', { method: 'Rapid immunochromatography', reportable: 'dengue' }, [
    ['NS1', 'Dengue NS1 antigen', '', 0, C, [], { choices: POS_NEG, normal: ['Negative'] }], ['DIGM', 'Dengue IgM', '', 0, C, [], { choices: POS_NEG, normal: ['Negative'] }], ['DIGG', 'Dengue IgG', '', 0, C, [], { choices: POS_NEG, normal: ['Negative'] }],
  ]],
  // -------------------------------------------------------- Clinical pathology
  ['URE', 'Urine routine examination (R/E)', 'U R/E', D.CLIN, 'Urine', TUBE.URINE, 2, 'urine-routine-examination-r-e', { method: 'Strip + microscopy' }, [
    ['UCOL', 'Colour', '', 0, C, [], { group: 'Physical', choices: ['Pale yellow', 'Yellow', 'Dark yellow', 'Amber', 'Red', 'Brown', 'Colourless'], normal: ['Pale yellow', 'Yellow', 'Colourless'] }],
    ['UAPP', 'Appearance', '', 0, C, [], { group: 'Physical', choices: ['Clear', 'Slightly turbid', 'Turbid'], normal: ['Clear'] }],
    ['USG', 'Specific gravity', '', 3, N, [adult(1.005, 1.030)], { group: 'Physical' }],
    ['UPH', 'Reaction (pH)', '', 1, N, [adult(4.6, 8.0)], { group: 'Chemical' }],
    ['UPRO', 'Protein (albumin)', '', 0, C, [], { group: 'Chemical', choices: NIL_PLUS, normal: ['Nil'] }],
    ['USUG', 'Sugar', '', 0, C, [], { group: 'Chemical', choices: NIL_PLUS, normal: ['Nil'] }],
    ['UKET', 'Ketone bodies', '', 0, C, [], { group: 'Chemical', choices: ['Negative', 'Trace', '+', '++', '+++'], normal: ['Negative'] }],
    ['UBIL', 'Bilirubin', '', 0, C, [], { group: 'Chemical', choices: POS_NEG, normal: ['Negative'] }],
    ['UURO', 'Urobilinogen', '', 0, C, [], { group: 'Chemical', choices: ['Normal', 'Increased'], normal: ['Normal'] }],
    ['UBLD', 'Blood', '', 0, C, [], { group: 'Chemical', choices: NIL_PLUS, normal: ['Nil'] }],
    ['UNIT', 'Nitrite', '', 0, C, [], { group: 'Chemical', choices: POS_NEG, normal: ['Negative'] }],
    ['UPUS', 'Pus cells', '/HPF', 0, T, [], { group: 'Microscopic', normalText: '0 - 5' }],
    ['URBC', 'Red blood cells', '/HPF', 0, T, [], { group: 'Microscopic', normalText: '0 - 2' }],
    ['UEPI', 'Epithelial cells', '/HPF', 0, T, [], { group: 'Microscopic', normalText: 'Few' }],
    ['UCAST', 'Casts', '', 0, C, [], { group: 'Microscopic', choices: ['Nil', 'Hyaline', 'Granular', 'RBC casts', 'WBC casts'], normal: ['Nil', 'Hyaline'] }],
    ['UCRY', 'Crystals', '', 0, C, [], { group: 'Microscopic', choices: ['Nil', 'Calcium oxalate', 'Uric acid', 'Amorphous urates', 'Amorphous phosphates', 'Triple phosphate'], normal: ['Nil'] }],
    ['UBAC', 'Bacteria', '', 0, C, [], { group: 'Microscopic', choices: ['Nil', 'Few', 'Moderate', 'Plenty'], normal: ['Nil', 'Few'] }],
    ['UOTH', 'Others', '', 0, T, [], { group: 'Microscopic' }],
  ]],
  ['SRE', 'Stool routine examination (R/E)', 'S R/E', D.CLIN, 'Stool', TUBE.STOOL, 2, 'stool-routine-examination-r-e', { method: 'Saline / iodine mount' }, [
    ['SCOL', 'Colour', '', 0, C, [], { group: 'Physical', choices: ['Brown', 'Yellow', 'Green', 'Black', 'Red', 'Clay'], normal: ['Brown', 'Yellow'] }],
    ['SCON', 'Consistency', '', 0, C, [], { group: 'Physical', choices: ['Formed', 'Semi-formed', 'Loose', 'Watery'], normal: ['Formed', 'Semi-formed'] }],
    ['SMUC', 'Mucus', '', 0, C, [], { group: 'Physical', choices: ABS_PRES, normal: ['Absent'] }],
    ['SBLD', 'Blood (visible)', '', 0, C, [], { group: 'Physical', choices: ABS_PRES, normal: ['Absent'] }],
    ['SPUS', 'Pus cells', '/HPF', 0, T, [], { group: 'Microscopic', normalText: 'Nil' }],
    ['SRBC', 'Red blood cells', '/HPF', 0, T, [], { group: 'Microscopic', normalText: 'Nil' }],
    ['SOVA', 'Ova', '', 0, C, [], { group: 'Microscopic', choices: ['Not seen', 'Ascaris', 'Hookworm', 'Trichuris', 'H. nana', 'Taenia', 'Other'], normal: ['Not seen'] }],
    ['SCYST', 'Cyst', '', 0, C, [], { group: 'Microscopic', choices: ['Not seen', 'E. histolytica', 'G. lamblia', 'Other'], normal: ['Not seen'] }],
    ['STRO', 'Trophozoite', '', 0, C, [], { group: 'Microscopic', choices: ['Not seen', 'E. histolytica', 'G. lamblia', 'Other'], normal: ['Not seen'] }],
    ['SFAT', 'Fat globules', '', 0, C, [], { group: 'Microscopic', choices: ['Absent', 'Present'], normal: ['Absent'] }],
    ['SOTH', 'Others', '', 0, T, [], { group: 'Microscopic' }],
  ]],
  ['UPT', 'Urine pregnancy test (UPT)', 'UPT', D.CLIN, 'Urine', TUBE.URINE, 1, null, { method: 'Rapid hCG card' }, [['UPT', 'Urine pregnancy test', '', 0, C, [], { choices: POS_NEG, normal: [] }]]],
  // ------------------------------------------------------------- Microbiology
  ['AFB', 'Sputum AFB (Ziehl–Neelsen)', 'AFB', D.MICRO, 'Sputum', TUBE.SPUTUM, 24, null, { method: 'ZN stain', reportable: 'afb' }, [
    ['AFB1', 'Sample 1', '', 0, C, [], { choices: ['No AFB seen', 'Scanty', '1+', '2+', '3+'], normal: ['No AFB seen'] }], ['AFB2', 'Sample 2', '', 0, C, [], { choices: ['No AFB seen', 'Scanty', '1+', '2+', '3+'], normal: ['No AFB seen'] }],
  ]],
  ['UCS', 'Urine culture & sensitivity', 'U C/S', D.MICRO, 'Urine (mid-stream)', TUBE.STERILE, 72, 'urine-culture', { layout: 'culture' }, []],
  ['SCS', 'Stool culture & sensitivity', 'S C/S', D.MICRO, 'Stool', TUBE.STERILE, 72, 'stool-culture', { layout: 'culture' }, []],
  ['BCS', 'Blood culture & sensitivity', 'B C/S', D.MICRO, 'Blood (culture bottle)', 'Blood culture bottle', 120, 'blood-culture', { layout: 'culture' }, []],
  ['PCS', 'Swab / pus culture & sensitivity', 'Pus C/S', D.MICRO, 'Swab / pus', TUBE.SWAB, 72, 'swab-pus-culture', { layout: 'culture' }, []],
  // ------------------------------------------------------- Histo / cytopathology
  ['PAP', 'LBC / Pap smear', 'Pap', D.HISTO, 'Cervical smear', TUBE.SLIDE, 120, 'lbc-pap-smear', { layout: 'narrative', template: 'pap' }, []],
  ['FNAC', 'FNAC (fine-needle aspiration cytology)', 'FNAC', D.HISTO, 'Aspirate', TUBE.SLIDE, 72, null, { layout: 'narrative', template: 'fnac' }, []],
  ['HPE', 'Histopathology (biopsy)', 'HPE', D.HISTO, 'Tissue', TUBE.JAR, 168, null, { layout: 'narrative', template: 'hpe' }, []],
  ['PBS', 'Peripheral blood smear (PBS)', 'PBS', D.HAEM, 'Whole blood', TUBE.EDTA, 24, null, { layout: 'narrative', template: 'pbs' }, []],
];

// Profiles (a set of separately-run tests) from the website's "full panel" rows, and two common extra panels.
const PROFILES = [
  ['RFT', 'Renal function test (RFT)', 'rft-full-panel', ['UREA', 'CREA', 'NA', 'K', 'UA', 'URE']],
  ['LFT', 'Liver function test (LFT)', 'lft-full-panel', ['BIL', 'SGOT', 'SGPT', 'ALP', 'TP', 'ALB']],
  ['TFT', 'Thyroid function test (TFT)', 'tft-full-panel', ['T3', 'T4', 'TSH']],
  ['DIAB', 'Diabetic profile', null, ['FBS', 'PPBS', 'HBA1C']],
  ['FEVER', 'Fever panel', null, ['CBC', 'WIDAL', 'MP', 'DENGUE']],
];

const ANTIBIOTICS = [
  ['Urine (Gram negative)', ['Amikacin', 'Amoxicillin-clavulanate', 'Ceftriaxone', 'Cefixime', 'Ciprofloxacin', 'Cotrimoxazole', 'Gentamicin', 'Meropenem', 'Nitrofurantoin', 'Norfloxacin', 'Piperacillin-tazobactam']],
  ['Gram positive', ['Amoxicillin', 'Azithromycin', 'Cefoxitin (MRSA screen)', 'Clindamycin', 'Cotrimoxazole', 'Erythromycin', 'Gentamicin', 'Linezolid', 'Penicillin', 'Tetracycline', 'Vancomycin']],
  ['Enteric (stool / blood)', ['Ampicillin', 'Azithromycin', 'Ceftriaxone', 'Chloramphenicol', 'Ciprofloxacin', 'Cotrimoxazole', 'Meropenem']],
];

const NARRATIVE = {
  pap: { gross: 'Liquid-based preparation received, adequate.', micro: 'Smear shows superficial and intermediate squamous cells. No koilocytes. No atypical cells seen.', impression: 'Negative for intraepithelial lesion or malignancy (NILM) — Bethesda 2014.' },
  fnac: { gross: 'Aspirate from … ; … passes made; … slides prepared.', micro: 'Smears show …', impression: '…' },
  hpe: { gross: 'Received in formalin, labelled “…”, a … tissue measuring … cm.', micro: 'Sections show …', impression: '…' },
  pbs: { gross: '', micro: 'RBC: normocytic normochromic. WBC: normal in number and distribution. Platelets: adequate. No haemoparasites seen.', impression: 'Normal peripheral smear.' },
};

const CANNED = ['Sample haemolysed — repeat advised.', 'Please correlate clinically.', 'Repeat test advised after 2 weeks.', 'Result checked twice.', 'Lipaemic sample.', 'Confirmed by peripheral smear.'];

function expand() {
  const tests = TESTS.map(([code, name, short, dept, specimen, container, tat, contentId, extra, params], i) => Object.assign({
    code, name, short, dept, specimen, container, tat, contentId, layout: 'table', fasting: false, method: '', volume: '', notes: '', order: (i + 1) * 10, reportable: '',
  }, extra, {
    params: params.map(([pc, pn, unit, dec, type, rangesOrAnswers, px]) => {
      const p = Object.assign({ code: pc, name: pn, unit, dec, type: type === F ? 'formula' : type === C ? 'choice' : type === T ? 'text' : 'num', ranges: [], choices: [], normal: [], formula: '', normalText: '', critLow: '', critHigh: '', deltaPct: '', deltaDays: '', default: '', group: '', reviewNeeded: false }, px || {});
      if (type === C) { p.choices = (px && px.choices) || rangesOrAnswers; p.normal = (px && px.normal) || []; } else p.ranges = rangesOrAnswers;
      return p;
    }),
  }));
  return { tests, profiles: PROFILES.map(([code, name, contentId, codes]) => ({ code, name, contentId, tests: codes })), antibiotics: ANTIBIOTICS.map(([name, list]) => ({ name, list })), narrative: NARRATIVE, canned: CANNED, departments: Object.values(D), containers: Object.values(TUBE).concat(['Blood culture bottle']) };
}

module.exports = { expand, DEPARTMENTS: Object.values(D), CONTAINERS: Object.values(TUBE) };
