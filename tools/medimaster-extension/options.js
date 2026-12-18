const $ = (id) => document.getElementById(id);
let filled = false;
async function load() {
  const c = await chrome.storage.local.get({ site: 'https://nikoaspatal.com.np', key: '', on: true, name: '', installId: '', status: {}, lastReload: null });
  // the boxes are filled once, so a status change while typing does not wipe what is typed
  if (!filled) { $('name').value = c.name || 'Lab PC'; $('site').value = c.site; $('key').value = c.key; $('on').checked = c.on; filled = true; }
  const st = c.status || {};
  $('st').textContent = st.at ? `${new Date(st.at).toLocaleString()}: ${st.text}` : 'Not run yet.';
  $('st').className = st.ok === false ? 'err' : '';
  const v = chrome.runtime.getManifest().version;
  $('note').innerHTML = '';
  const add = (t) => { const d = document.createElement('div'); d.textContent = t; $('note').appendChild(d); };
  if (st.note) add(st.note);
  if (st.update) add(`A newer version (${st.update}) is ready; this is ${v}. Replace this extension's folder with the new one: it reloads itself within a few minutes. The key and settings stay.`);
  $('ver').textContent = `Version ${v} · this computer's id ${String(c.installId || '').slice(0, 8) || '…'}` + (c.lastReload ? ` · reloaded ${new Date(c.lastReload.at).toLocaleString()} (${c.lastReload.why})` : '');
}
$('save').onclick = async () => {
  await chrome.storage.local.set({ name: $('name').value.trim().slice(0, 60) || 'Lab PC', site: $('site').value.trim(), key: $('key').value.trim(), on: $('on').checked });
  $('st').textContent = 'Saved. Syncing…'; chrome.runtime.sendMessage({ run: true }, load);
};
$('now').onclick = () => { $('st').textContent = 'Syncing…'; chrome.runtime.sendMessage({ run: true }, load); };
$('full').onclick = () => { $('st').textContent = 'Re-sending…'; chrome.runtime.sendMessage({ run: true, full: true }, load); };
chrome.storage.onChanged.addListener(() => load());
load();
