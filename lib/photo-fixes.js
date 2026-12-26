// Doctor photos that were uploaded as a phone screenshot (status bar, gallery strip and buttons in the picture):
// the website uses the cropped portrait kept in public/img/doctors instead. The upload moves to the private folder,
// so it is no longer public but can be put back. Applies only while the doctor still has that exact upload.
const fs = require('fs');
const path = require('path');

const FIXES = [
  { upload: 'uploads/1796182687238-da8c81fa.jpg', photo: 'img/doctors/trayush-adhikari.jpg' }, // Dr. Trayush Adhikari, 26 Dec 2026
];

function fixPhotos(content, uploadDir, privateDir, fixes = FIXES) {
  let changed = false;
  fixes.forEach((f) => {
    const hits = (content.doctors || []).filter((d) => d.photo === f.upload);
    if (!hits.length) return;
    hits.forEach((d) => { d.photo = f.photo; });
    changed = true;
    const name = path.basename(f.upload), from = path.join(uploadDir, name), dir = path.join(privateDir, 'replaced-photos');
    try {
      if (!fs.existsSync(from)) return;
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(from, path.join(dir, name));
      fs.unlinkSync(from);
    } catch (e) { console.error(`Replaced photo ${name} could not be moved:`, e.message); }
  });
  return changed;
}

module.exports = { fixPhotos };
