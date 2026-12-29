// The app around the tracker: settings, sync address, backup, install and offline use.
{
const $ = i => document.getElementById(i);
$('openSet').onclick = () => { $('s-url').value = window.mn.url(); $('backMsg').textContent = ''; $('set').showModal(); };
$('closeSet').onclick = () => $('set').close();
window.mn.onStatus(s => { const when = s.at ? ' Last sync: ' + new Date(s.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : ''; $('syncState').textContent = s.text + when; });
$('saveUrl').onclick = () => {
  const u = $('s-url').value.trim();
  if (u && !/^https:\/\/script\.google\.com\/(a\/)?macros\/.+\/exec$/.test(u)) return void ($('syncState').textContent = 'That address should start with https://script.google.com and end with /exec.');
  window.mn.setUrl(u); window.mn.sync();
};
$('syncNow').onclick = () => window.mn.sync();
$('save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([window.mn.backup()], { type: 'application/json' })); a.download = 'mn-gigs-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); $('backMsg').textContent = 'Saved to your downloads.'; };
$('load').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const n = window.mn.restore(await f.text()); $('backMsg').textContent = n ? 'Backup restored (' + n + ' items). Newer entries on this phone were kept.' : 'Nothing new in that backup. This phone already has it all.'; }
  catch { $('backMsg').textContent = 'That isn’t a Moving North backup.'; }
  e.target.value = '';
};

let prompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('instBox').hidden = false; });
$('install').onclick = async () => { if (!prompt) return; prompt.prompt(); await prompt.userChoice; prompt = null; $('instBox').hidden = true; };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
navigator.storage?.persist?.();
window.mn.sync();
window.mn.pullSales();
document.addEventListener('visibilitychange', () => { if (!document.hidden) window.mn.pullSales(); });
}
