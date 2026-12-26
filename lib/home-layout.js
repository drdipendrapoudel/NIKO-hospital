// Home page "booking first" (chosen by the hospital on 26 Dec 2026): the booking panel opens the page and only the
// sections below stay on. The others are switched off, not deleted, so Admin → Home page sections can show them again.
const HOME_LAYOUT = 3;
const SHOWN = ['booking', 'visiting', 'departments', 'facilities', 'location'];

// Runs once per site (meta.homeLayout). A section the hospital had already hidden stays hidden.
function bookingFirst(content) {
  const m = content.meta || (content.meta = {});
  if (Number(m.homeLayout) >= HOME_LAYOUT) return false;
  const secs = content.home.sections;
  secs.forEach((s) => { if (!SHOWN.includes(s.id)) s.visible = false; });
  const place = (s) => { const i = SHOWN.indexOf(s.id); return i < 0 ? SHOWN.length : i; };
  content.home.sections = secs.map((s, i) => [s, i]).sort((a, b) => place(a[0]) - place(b[0]) || a[1] - b[1]).map((x) => x[0]);
  m.homeLayout = HOME_LAYOUT;
  return true;
}

module.exports = { bookingFirst, SHOWN };
