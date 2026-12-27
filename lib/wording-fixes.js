// Tidier wording on the public site (chosen by the hospital on 27 Dec 2026): no pop-up on the home page (the notice bar
// stays), "24 hours" said once per card (the badge says it), and one number of doctors everywhere. Runs once per site
// (meta.wordingFixes) and changes only the exact words below, so anything the hospital has since rewritten stays.
// The website as it was is in Admin → History ("content", the version saved just before this ran).
const WORDING = 1;
const DOCTORS = { en: '21', ne: '२१' }; // the doctors listed on 27 Dec 2026

const FACILITIES = {
  emergency: {
    en: ['Emergency (24 hours)', 'Emergency'], ne: ['आकस्मिक सेवा (२४ घण्टा)', 'आकस्मिक सेवा'],
    text: ['Our emergency room is open 24 hours a day, 7 days a week, with doctors and nurses ready for accidents, sudden illness and urgent care.', 'Doctors and nurses ready for accidents, sudden illness and urgent care.'],
  },
  pharmacy: {
    en: ['Pharmacy (24 hours)', 'Pharmacy'], ne: ['फार्मेसी (२४ घण्टा)', 'फार्मेसी'],
    text: ['NIKO Pharmacy, at the hospital entrance, stocks prescribed medicines and is open 24 hours.', 'NIKO Pharmacy, at the hospital entrance, stocks prescribed medicines.'],
  },
};

// before(content) is called once, just before the first change, so the old wording can be kept for an undo.
function tidyWording(content, before) {
  const m = content.meta || (content.meta = {});
  if (Number(m.wordingFixes) >= WORDING) return false;
  m.wordingFixes = WORDING; // set first, so going back to the saved version is not tidied again at the next start
  if (before) before(content);
  const swap = (o, key, from, to) => { if (o && typeof o[key] === 'string' && o[key].includes(from)) o[key] = o[key].replace(from, to); };
  const exact = (o, key, [from, to]) => { if (o && o[key] === from) o[key] = to; };

  if (content.home && content.home.importantNoticePopup === true) content.home.importantNoticePopup = false;
  (content.facilities || []).forEach((f) => {
    const w = f && f.open247 && FACILITIES[f.id];
    if (!w) return;
    exact(f.name, 'en', w.en); exact(f.name, 'ne', w.ne); exact(f.description, 'en', w.text);
  });
  (content.stats || []).forEach((s) => exact(s, 'value', ['22+', DOCTORS.en]));
  (content.pillars || []).forEach((p) => exact(p && p.text, 'en', ['22+ specialist doctors and visiting super-specialists every month.', `${DOCTORS.en} specialist doctors, some of them visiting every month.`]));
  (content.slides || []).forEach((s) => {
    exact(s && s.title, 'en', ['22 specialists under one roof', `${DOCTORS.en} specialists under one roof`]);
    exact(s && s.title, 'ne', ['एउटै छानामुनि २२ विशेषज्ञ', `एउटै छानामुनि ${DOCTORS.ne} विशेषज्ञ`]);
  });
  swap(content.about && content.about.body, 'en', 'more than 20 specialist doctors', `${DOCTORS.en} specialist doctors`);
  return true;
}

module.exports = { tidyWording };
