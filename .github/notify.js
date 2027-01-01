// Works out the tickets sold since the last earlier day and sends them as a web push.
// No packages: the message is encrypted (RFC 8291) and signed (RFC 8292) with Node's own crypto.
// The message holds show ids and counts only. The phone adds the band names.
const crypto = require('crypto'), { execFileSync } = require('child_process');
const LIVE = 'https://kieranazk.github.io/mn-gig-tracker/sales.json';
const b64 = b => Buffer.from(b).toString('base64url'), un = s => Buffer.from(s, 'base64url');

const ukDay = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(t));
const total = s => Object.values(s).reduce((a, b) => a + (Number(b) || 0), 0);

// versions: every sales.json, newest first. Returns the message, or null when there is nothing to say.
function message(versions) {
  const [now, last] = versions;
  if (!now || !last) return null;
  const same = (a, b) => Object.keys({ ...a.sales, ...b.sales }).every(id => total(a.sales[id] || {}) === total(b.sales[id] || {}));
  if (same(now, last)) return null;                   // also stops a second update in one day repeating itself
  const today = ukDay(now.at), old = versions.find(v => ukDay(v.at) < today);
  if (!old) return null;
  const by = {};
  for (const id in now.sales) if (old.sales[id]) { const n = total(now.sales[id]) - total(old.sales[id]); if (n) by[id] = n; }
  const n = total(by);
  if (n <= 0) return null;
  const from = ukDay(old.at), gap = Math.round((Date.parse(today) - Date.parse(from)) / 864e5);
  const when = gap === 1 ? 'yesterday' : 'since ' + new Date(from).toLocaleDateString('en-GB', gap < 7 ? { weekday: 'long', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return { title: `You sold +${n} ticket${n === 1 ? '' : 's'} ${when}!`, by };
}

function encrypt(text, p256dh, auth, salt = crypto.randomBytes(16)) {
  const phone = un(p256dh), me = crypto.createECDH('prime256v1'), mine = me.generateKeys();
  const hkdf = (key, s, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, s, info, n));
  const ikm = hkdf(me.computeSecret(phone), un(auth), Buffer.concat([Buffer.from('WebPush: info\0'), phone, mine]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, c.update(text), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
}

function sign(endpoint, pub, d) {
  const p = un(pub), key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)), d } });
  const body = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'https://github.com/kieranazk/mn-gig-tracker' }));
  return `vapid t=${body}.${b64(crypto.sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}, k=${pub}`;
}

// The app opens from the notification, so wait until the new figures are live. Send anyway after 4 minutes.
async function waitForLive(at) {
  for (let i = 0; i < 24; i++) {
    try { if ((await (await fetch(LIVE + '?' + Date.now())).json()).at >= at) return; } catch {}
    await new Promise(r => setTimeout(r, 10000));
  }
}

// Every code starts the same way, so spaces and line breaks picked up while pasting don't matter.
const START = b64('{"endpoint":"').slice(0, 16);
const readCodes = text => text.replace(/\s+/g, '').split(new RegExp('(?=' + START + ')')).filter(c => c.startsWith(START));

async function main() {
  const test = process.env.TEST === 'true', git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
  const shas = git('log', '--format=%H', '-n', '60', '--', 'sales.json').trim().split('\n');
  const versions = shas.map(s => JSON.parse(git('show', s + ':sales.json')));
  const m = test ? { title: 'MN notifications are working!', by: {}, body: 'You’ll hear from me when you’ve sold tickets.' } : message(versions);
  if (!m) return console.log('No new sales, nothing to send.');
  const secret = process.env.MN_PUSH || '', codes = readCodes(secret);
  if (!codes.length && secret.trim()) {
    console.log('MN_PUSH doesn’t hold a code from the app (it has ' + secret.trim().length + ' characters). Tap Copy code in the app and paste it again.');
    process.exitCode = 1;
    return;
  }
  if (!codes.length) {
    console.log('No MN_PUSH secret yet. Get the code from the app: Settings, Notifications.');
    if (test) process.exitCode = 1;
    return;
  }
  if (!test) await waitForLive(versions[0].at);
  for (const [i, code] of codes.entries()) {          // one code per phone
    let why = '', s;
    try { s = JSON.parse(un(code).toString()); un(s.d); new URL(s.endpoint); }
    catch { console.log(`Phone ${i + 1}: the code is incomplete (${code.length} characters). Copy it from the app again.`); process.exitCode = 1; continue; }
    try {
      const r = await fetch(s.endpoint, { method: 'POST', body: encrypt(JSON.stringify(m), s.p256dh, s.auth), headers: { Authorization: sign(s.endpoint, s.pub, s.d), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' } });
      if (!r.ok) why = r.status === 404 || r.status === 410 ? 'this phone’s code has expired. Get a new one in the app’s Settings.' : 'the push service answered ' + r.status + '.';
    } catch (e) { why = 'could not send (' + (e.cause?.code || e.code || e.name) + ').'; }   // never print the code itself
    console.log(`Phone ${i + 1}: ${why || 'sent.'}`);
    if (why) process.exitCode = 1;
  }
}
if (require.main === module) main();
module.exports = { message, encrypt, sign, readCodes };
