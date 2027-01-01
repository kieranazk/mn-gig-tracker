// Saves shows and to-dos on this phone, and syncs them to the owner's private Google Sheet if one is connected.
// The page talks to it through window.claude.use('db'), a small stand-in for the database it used inside Claude.
{
const KEY = 'mn-docs', URLKEY = 'mn-sync-url';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
let docs = read(KEY, {});              // path -> { t: ms of the last change, data (null once deleted) }
const listeners = [], statusListeners = [];
let timer = 0, running = false, again = false, status = { text: '', at: read('mn-sync-at', 0) };

const persist = () => { localStorage.setItem(KEY, JSON.stringify(docs)); saveNames(); };
// The headliner of each show, kept where the sales notification can read it.
const saveNames = async () => {
  try {
    const names = {};
    for (const [p, d] of Object.entries(docs)) if (p.startsWith('gigs/') && d.data) names[p.slice(5)] = ((d.data.bands || [])[0]?.name || d.data.venue || 'Show').trim();
    await (await caches.open('gig-names')).put('names', new Response(JSON.stringify(names)));
  } catch (e) {}
};
saveNames();
const live = name => Object.entries(docs).filter(([p, d]) => p.startsWith(name + '/') && d.data);
const snap = name => ({ metadata: { fromCache: false, hasPendingWrites: false }, docs: live(name).map(([p, d]) => ({ id: p.split('/')[1], exists: true, data: () => d.data, metadata: {} })) });
const tell = () => listeners.forEach(([n, f]) => f(snap(n)));
const say = text => { status.text = text; statusListeners.forEach(f => f(status)); };

const put = (path, data, announce) => {
  const before = docs[path];
  docs[path] = { t: Math.max(Date.now(), (before?.t || 0) + 1), data: data == null ? null : JSON.parse(JSON.stringify(data)) };
  try { persist(); } catch (e) { if (before) docs[path] = before; else delete docs[path]; throw e; }
  if (announce) tell();
  clearTimeout(timer); timer = setTimeout(sync, 1500);
};
const valid = (p, d) => /^(gigs|todos)\/[A-Za-z0-9_-]{1,40}$/.test(p) && d && typeof d.t === 'number' && (d.data === null || (d.data && typeof d.data === 'object' && !Array.isArray(d.data)));
// The newest change of each item wins.
const merge = other => { let n = 0; for (const [p, d] of Object.entries(other || {})) if (valid(p, d) && d.t > (docs[p]?.t || 0)) { docs[p] = { t: d.t, data: d.data }; n++; } if (n) { persist(); tell(); } return n; };

async function sync() {
  const url = read(URLKEY, '');
  if (!url) return say('Saved on this phone only.');
  if (running) { again = true; return; }
  if (!navigator.onLine) return say('Offline. Saved on this phone, and it will sync later.');
  running = true; say('Syncing…');
  try {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 30000);
    // text/plain keeps this a simple request, which Apps Script can answer
    const r = await fetch(url, { method: 'POST', body: JSON.stringify({ app: 'mn', docs }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: stop.signal });
    clearTimeout(t);
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || 'refused');
    merge(j.docs); status.at = Date.now(); localStorage.setItem('mn-sync-at', status.at);
    say('Synced to your Google Sheet.');
  } catch (e) { say('Couldn’t reach your Google Sheet. Everything is saved on this phone.'); }
  running = false;
  if (again) { again = false; sync(); }
}
addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

// The daily ticket sales: sales.json, saved next to the app, lists tickets sold per show and seller.
// The newest file is applied once. Tickets sold by other sellers (soldOther) are kept as they are.
// Day-to-day sales: the newest sales.json against the last one from an earlier day, read from the
// repository's history, so the figure doesn't depend on when the app was last opened.
const HISTORY = 'https://api.github.com/repos/kieranazk/mn-gig-tracker/';
let daily = read('mn-daily', null), dailyBusy = false;
const day = t => new Date(t).toDateString();
async function pullDaily(j) {
  if (dailyBusy || (daily && daily.at === j.at)) return;
  dailyBusy = true;
  try {
    const list = await (await fetch(HISTORY + 'commits?path=sales.json&per_page=30')).json();
    const c = list.find(c => day(c.commit.committer.date) !== day(j.at) && c.commit.committer.date < j.at);
    if (c) {
      const r = await fetch(HISTORY + 'contents/sales.json?ref=' + c.sha, { headers: { Accept: 'application/vnd.github.raw+json' } });
      if (!r.ok) throw new Error('history');
      const old = await r.json(), sum = s => Object.values(s).reduce((a, b) => a + (Number(b) || 0), 0), by = {};
      for (const id in j.sales) if (old.sales[id]) by[id] = sum(j.sales[id]) - sum(old.sales[id]);
      daily = { at: j.at, from: old.at, by };
      localStorage.setItem('mn-daily', JSON.stringify(daily)); tell();
    }
  } catch (e) {}
  dailyBusy = false;
}
// Week-by-week sales for each show, from the same history: up to six seven-day blocks ending on the day of
// the newest sales.json. A week is left out where the history can't show it.
let weekly = read('mn-weekly', null), weeklyBusy = false;
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
async function pullWeekly(j) {
  if (weeklyBusy || (weekly && weekly.at === j.at)) return;
  weeklyBusy = true;
  try {
    const res = await fetch(HISTORY + 'commits?path=sales.json&per_page=100');
    if (!res.ok) throw new Error('history');
    const list = (await res.json()).map(c => ({ sha: c.sha, day: ymd(new Date(c.commit.committer.date)) }));
    if (!list.length) throw new Error('history');
    const end = new Date(j.at), seen = {}, weeks = [];
    const at = async k => {                       // the last figures saved on or before k weeks ago
      const day = ymd(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 7 * k));
      const c = k ? list.find(c => c.day <= day) : null;
      if (!k) return { day, sha: 'now', sales: j.sales };
      if (!c) return null;
      if (!seen[c.sha]) {
        const r = await fetch(HISTORY + 'contents/sales.json?ref=' + c.sha, { headers: { Accept: 'application/vnd.github.raw+json' } });
        if (!r.ok) throw new Error('history');
        seen[c.sha] = (await r.json()).sales || {};
      }
      return { day, sha: c.sha, sales: seen[c.sha] };
    };
    const sum = s => Object.values(s).reduce((a, b) => a + (Number(b) || 0), 0);
    let newer = await at(0);
    for (let k = 1; k <= 6; k++) {
      const older = await at(k);
      if (!older) break;
      const by = {};
      if (older.sha !== newer.sha) for (const id in newer.sales) if (older.sales[id]) by[id] = sum(newer.sales[id]) - sum(older.sales[id]);
      weeks.unshift({ end: newer.day, by });
      newer = older;
    }
    weekly = { at: j.at, first: list[list.length - 1].day, weeks };
    localStorage.setItem('mn-weekly', JSON.stringify(weekly)); tell();
  } catch (e) {}
  weeklyBusy = false;
}
async function pullSales() {
  try {
    const r = await fetch('sales.json?' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json(), at = String(j.at || '');
    if (!at || !j.sales || typeof j.sales !== 'object') return;
    pullDaily(j);
    pullWeekly(j);
    if (at <= read('mn-sales-at', '')) return;
    let n = 0;
    for (const [id, s] of Object.entries(j.sales)) {
      const p = 'gigs/' + id, d = docs[p];
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !d || !d.data || !s || typeof s !== 'object') continue;
      const by = {};
      for (const k of ['see', 'dice', 'bigcartel']) if (Number.isFinite(s[k]) && s[k] >= 0) by[k] = Math.floor(s[k]);
      const auto = Object.values(by).reduce((a, b) => a + b, 0), g = JSON.parse(JSON.stringify(d.data)), before = g.sold == null ? null : Number(g.sold);
      g.soldBy = by; g.soldAuto = auto; g.soldOther = Number(g.soldOther) || 0;
      g.soldPrev = before == null ? auto + g.soldOther : before;
      g.sold = auto + g.soldOther; g.soldAt = at;
      put(p, g); n++;
    }
    if (n) { localStorage.setItem('mn-sales-at', JSON.stringify(at)); tell(); }
  } catch (e) {}
}

window.claude = { use: async name => name !== 'db' ? null : {
  collection: name => ({
    doc: id => ({ set: async data => put(name + '/' + id, data), delete: async () => put(name + '/' + id, null, true) }),
    onSnapshot: f => { listeners.push([name, f]); queueMicrotask(() => f(snap(name))); },
  }),
} };
window.mn = {
  url: () => read(URLKEY, ''), setUrl: u => u ? localStorage.setItem(URLKEY, JSON.stringify(u)) : localStorage.removeItem(URLKEY),
  sync, pullSales, daily: () => daily, weekly: () => weekly, status: () => status, onStatus: f => { statusListeners.push(f); f(status); },
  backup: () => JSON.stringify({ app: 'mn', saved: new Date().toISOString(), docs }, null, 1),
  restore: text => { const j = JSON.parse(text); if (j.app !== 'mn') throw new Error('not a backup'); const n = merge(j.docs); sync(); return n; },
};
}
