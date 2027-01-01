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
  catch { $('backMsg').textContent = 'That isn’t an MN backup.'; }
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

// Notifications: this phone makes its own key and address, and hands them over as one code for the
// repository's MN_PUSH secret. The code is shown once and not saved here.
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushSay = t => { $('pushMsg').textContent = t; };
let code = '';
const pushState = async () => {
  const on = canPush && Notification.permission === 'granted' && !!await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  $('pushOn').textContent = on ? 'Get a new code' : 'Turn on notifications'; $('pushOn').className = on ? 'btn ghost' : 'btn';
  $('pushOff').hidden = !on; $('pushSteps').style.display = code ? 'grid' : 'none';
  return on;
};
if (canPush) pushState().then(on => on && pushSay('On for this phone. A new code replaces the old one.'));
$('pushOn').onclick = async () => {
  if (!canPush) return pushSay('This browser can’t show notifications. On an iPhone, add MN to your home screen and open it from there.');
  try {
    // Ask first: phones only allow the question straight after a tap
    if (await Notification.requestPermission() !== 'granted') return pushSay('Notifications are blocked. Allow them for MN in your phone’s settings, then try again.');
    pushSay('Setting up…');
    const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription();
    if (old) await old.unsubscribe();
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = await crypto.subtle.exportKey('raw', k.publicKey), { d } = await crypto.subtle.exportKey('jwk', k.privateKey);
    const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pub });
    code = b64(new TextEncoder().encode(JSON.stringify({ endpoint: s.endpoint, p256dh: b64(s.getKey('p256dh')), auth: b64(s.getKey('auth')), pub: b64(pub), d })));
    pushSay('Nearly there. Follow the three steps to finish.');
  } catch (e) { code = ''; pushSay('That didn’t work. Check your signal and try again.'); }
  pushState();
};
$('pushCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(code); pushSay('Code copied.'); }
  catch { pushSay('Couldn’t copy the code. Try again.'); }
};
$('pushOff').onclick = async () => {
  try { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) await s.unsubscribe(); code = ''; pushSay('Turned off. You can delete MN_PUSH on GitHub too.'); }
  catch { pushSay('That didn’t work. Try again.'); }
  pushState();
};
}
