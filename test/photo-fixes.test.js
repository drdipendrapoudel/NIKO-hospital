// A screenshot used as a doctor photo is swapped for the cropped portrait (lib/photo-fixes.js). Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fixPhotos } = require('../lib/photo-fixes');

const FIX = [{ upload: 'uploads/shot.jpg', photo: 'img/doctors/x.jpg' }];
const dirs = () => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-')); const up = path.join(root, 'uploads'); fs.mkdirSync(up); fs.writeFileSync(path.join(up, 'shot.jpg'), 'original'); return { up, priv: path.join(root, 'private') }; };

test('the portrait replaces the screenshot, which is kept in the private folder', () => {
  const { up, priv } = dirs(), c = { doctors: [{ id: 'A', photo: 'uploads/shot.jpg' }, { id: 'B', photo: 'uploads/b.jpg' }] };
  assert.equal(fixPhotos(c, up, priv, FIX), true);
  assert.deepEqual(c.doctors.map((d) => d.photo), ['img/doctors/x.jpg', 'uploads/b.jpg']);
  assert.equal(fs.existsSync(path.join(up, 'shot.jpg')), false);
  assert.equal(fs.readFileSync(path.join(priv, 'replaced-photos', 'shot.jpg'), 'utf8'), 'original');
  assert.equal(fixPhotos(c, up, priv, FIX), false);
});

test('a newer photo is left alone', () => {
  const { up, priv } = dirs(), c = { doctors: [{ id: 'A', photo: 'uploads/new.jpg' }] };
  assert.equal(fixPhotos(c, up, priv, FIX), false);
  assert.equal(c.doctors[0].photo, 'uploads/new.jpg');
  assert.equal(fs.existsSync(path.join(up, 'shot.jpg')), true);
});
