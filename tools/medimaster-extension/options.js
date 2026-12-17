const $ = (id) => document.getElementById(id);
async function load() {
  const c = await chrome.storage.local.get({ site: 'https://nikoaspatal.com.np', key: '', on: true, status: {} });
  $('site').value = c.site; $('key').value = c.key; $('on').checked = c.on;
  const st = c.status || {};
  $('st').textContent = st.at ? `${new Date(st.at).toLocaleString()}: ${st.text}` : 'Not run yet.';
  $('st').className = st.ok === false ? 'err' : '';
  const v = chrome.runtime.getManifest().version;
  $('note').innerHTML = '';
  const add = (t) => { const d = document.createElement('div'); d.textContent = t; $('note').appendChild(d); };
  if (st.note) add(st.note);
  if (st.update) add(`A newer version (${st.update}) is ready; this is ${v}. Ask for the new zip, replace the files in this folder, then press the reload icon on chrome://extensions. The key stays.`);
}
$('save').onclick = async () => { await chrome.storage.local.set({ site: $('site').value.trim(), key: $('key').value.trim(), on: $('on').checked }); $('st').textContent = 'Saved. Syncing…'; chrome.runtime.sendMessage({ run: true }, load); };
$('now').onclick = () => { $('st').textContent = 'Syncing…'; chrome.runtime.sendMessage({ run: true }, load); };
$('full').onclick = () => { $('st').textContent = 'Re-sending…'; chrome.runtime.sendMessage({ run: true, full: true }, load); };
chrome.storage.onChanged.addListener(load);
load();
