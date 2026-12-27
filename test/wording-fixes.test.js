// The one-time tidy-up of the public wording (lib/wording-fixes.js). Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const { tidyWording } = require('../lib/wording-fixes');

const site = () => ({
  meta: {},
  home: { importantNoticePopup: true, noticeTicker: true },
  stats: [{ value: '25' }, { value: '22+' }],
  about: { body: { en: 'Our hospital brings together more than 20 specialist doctors, a laboratory and more.', ne: '' } },
  pillars: [{ text: { en: '22+ specialist doctors and visiting super-specialists every month.', ne: '' } }],
  slides: [{ title: { en: '22 specialists under one roof', ne: 'एउटै छानामुनि २२ विशेषज्ञ' } }],
  facilities: [
    { id: 'emergency', open247: true, name: { en: 'Emergency (24 hours)', ne: 'आकस्मिक सेवा (२४ घण्टा)' }, description: { en: 'Our emergency room is open 24 hours a day, 7 days a week, with doctors and nurses ready for accidents, sudden illness and urgent care.', ne: '' } },
    { id: 'pharmacy', open247: true, name: { en: 'Pharmacy (24 hours)', ne: 'फार्मेसी (२४ घण्टा)' }, description: { en: 'NIKO Pharmacy, at the hospital entrance, stocks prescribed medicines and is open 24 hours.', ne: '' } },
    { id: 'lab', name: { en: 'Laboratory', ne: '' }, description: { en: 'Open 24 hours.', ne: '' } },
  ],
});

test('no pop-up, 24 hours once per card, 21 doctors everywhere', () => {
  const c = site();
  assert.equal(tidyWording(c), true);
  assert.deepEqual(c.home, { importantNoticePopup: false, noticeTicker: true });
  assert.deepEqual(c.facilities.map((f) => f.name.en), ['Emergency', 'Pharmacy', 'Laboratory']);
  assert.deepEqual(c.facilities.map((f) => f.name.ne), ['आकस्मिक सेवा', 'फार्मेसी', '']);
  assert.ok(!/24/.test(c.facilities[0].description.en + c.facilities[1].description.en));
  assert.ok(c.facilities[0].open247 && c.facilities[1].open247);
  assert.equal(c.facilities[2].description.en, 'Open 24 hours.');
  assert.deepEqual(c.stats.map((s) => s.value), ['25', '21']);
  assert.match(c.about.body.en, /together 21 specialist doctors,/);
  assert.equal(c.pillars[0].text.en, '21 specialist doctors, some of them visiting every month.');
  assert.deepEqual(c.slides[0].title, { en: '21 specialists under one roof', ne: 'एउटै छानामुनि २१ विशेषज्ञ' });
});

test('words the hospital has rewritten stay', () => {
  const c = site();
  c.facilities[0].name.en = 'Emergency room'; c.stats[1].value = '30'; c.about.body.en = 'Thirty doctors.';
  tidyWording(c);
  assert.equal(c.facilities[0].name.en, 'Emergency room');
  assert.equal(c.stats[1].value, '30');
  assert.equal(c.about.body.en, 'Thirty doctors.');
});

test('it runs once, and the old wording is handed over first', () => {
  const c = site();
  const kept = [];
  tidyWording(c, (x) => kept.push(JSON.stringify(x)));
  const old = JSON.parse(kept[0]);
  assert.equal(old.stats[1].value, '22+');
  assert.equal(tidyWording(old), false); // put back from the history, it stays as it was
  c.home.importantNoticePopup = true;
  assert.equal(tidyWording(c, () => kept.push('again')), false);
  assert.equal(c.home.importantNoticePopup, true);
  assert.equal(kept.length, 1);
});

test('a site with nothing to change is only marked', () => {
  const c = {};
  assert.equal(tidyWording(c), true);
  assert.deepEqual(c, { meta: { wordingFixes: 1 } });
});
