// The one-time change to the "booking first" home page (lib/home-layout.js). Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const { bookingFirst, SHOWN } = require('../lib/home-layout');

const site = (secs, meta) => ({ meta: meta || {}, home: { sections: secs.map(([id, visible]) => ({ id, visible, title: { en: id, ne: '' } })) } });
const ids = (c, on) => c.home.sections.filter((s) => (s.visible !== false) === on).map((s) => s.id);

test('booking opens the page and the other sections are kept, switched off', () => {
  const c = site([['slideshow', true], ['departments', true], ['visiting', true], ['reviews', true], ['facilities', true], ['location', true], ['booking', true]]);
  assert.equal(bookingFirst(c), true);
  assert.deepEqual(ids(c, true), SHOWN);
  assert.deepEqual(ids(c, false), ['slideshow', 'reviews']);
});

test('a section the hospital had hidden stays hidden', () => {
  const c = site([['booking', true], ['facilities', false], ['location', true]]);
  bookingFirst(c);
  assert.deepEqual(ids(c, false), ['facilities']);
});

test('it runs once, so later choices in the editor are kept', () => {
  const c = site([['slideshow', true], ['booking', true]]);
  bookingFirst(c);
  c.home.sections.reverse().forEach((s) => { s.visible = true; });
  const before = JSON.stringify(c);
  assert.equal(bookingFirst(c), false);
  assert.equal(JSON.stringify(c), before);
});
