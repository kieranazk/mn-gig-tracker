// Moving North Gig Tracker: keeps a copy of your shows in this Google Sheet,
// and takes in the Monday ticket sales.
// Paste it in Extensions > Apps Script, then Deploy > New deployment > Web app
// (Execute as: Me. Who has access: Anyone). Treat the web app address like a password.
const PATHS = /^(gigs|todos)\/[A-Za-z0-9_-]{1,40}$/;

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    if (e.postData.contents.length > 900000) throw new Error('too large');
    const body = JSON.parse(e.postData.contents);
    if (body.app !== 'mn') throw new Error('not Moving North');
    const sheet = tab('Data'), saved = {};
    if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues().forEach(r => { if (r[0]) saved[r[0]] = { t: Number(r[1]), data: JSON.parse(r[2]) }; });
    // The newest change of each item wins
    Object.keys(body.docs || {}).forEach(p => {
      const d = body.docs[p];
      if (PATHS.test(p) && d && typeof d.t === 'number' && (d.data === null || (d.data && typeof d.data === 'object' && !Array.isArray(d.data))) && d.t > (saved[p] ? saved[p].t : 0)) saved[p] = { t: d.t, data: d.data };
    });
    // The Monday ticket sales: { sales: { g03: { see: 4, bigcartel: 21 }, ... }, at: '2027-01-04T06:40:00Z' }
    const changes = [];
    if (body.sales && typeof body.sales === 'object') {
      const at = String(body.at || new Date().toISOString());
      Object.keys(body.sales).forEach(id => {
        const p = 'gigs/' + id, doc = saved[p];
        if (!PATHS.test(p) || !doc || !doc.data) { changes.push({ id, error: 'show not found in the sheet' }); return; }
        const s = body.sales[id] || {}, by = {};
        ['see', 'dice', 'bigcartel'].forEach(k => { if (typeof s[k] === 'number' && s[k] >= 0) by[k] = Math.floor(s[k]); });
        const auto = Object.keys(by).reduce((n, k) => n + by[k], 0), g = doc.data, before = g.sold == null ? null : Number(g.sold);
        g.soldBy = by; g.soldAuto = auto; g.soldOther = Number(g.soldOther) || 0;
        g.soldPrev = before == null ? auto + g.soldOther : before;
        g.sold = auto + g.soldOther; g.soldAt = at;
        saved[p] = { t: Math.max(Date.now(), doc.t + 1), data: g };
        changes.push({ id, name: showName(g), before, after: g.sold, by });
      });
    }
    const rows = Object.keys(saved).sort().map(p => [p, saved[p].t, JSON.stringify(saved[p].data)]);
    write(sheet, ['Item', 'Changed', 'Saved data'], rows);
    shows(saved);
    return reply({ ok: true, docs: saved, changes });
  } catch (err) {
    return reply({ ok: false, error: String(err.message || err) });
  } finally { lock.releaseLock(); }
}

function doGet() { return ContentService.createTextOutput('Moving North sync is on.'); }

function showName(g) { return ((g.bands || []).map(b => b.name).join(', ') || g.venue || 'Show'); }

// A page that people can read, one row a show
function shows(saved) {
  const rows = Object.keys(saved).filter(p => p.indexOf('gigs/') === 0 && saved[p].data).map(p => saved[p].data)
    .sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')))
    .map(g => [g.num || '', g.date || '', showName(g), g.venue || '', g.sold == null ? '' : g.sold, g.capacity || '', g.soldAt || '']);
  write(tab('Shows'), ['#', 'Date', 'Lineup', 'Venue', 'Sold', 'Capacity', 'Sales updated'], rows);
}

function tab(name) { const s = SpreadsheetApp.getActiveSpreadsheet(); return s.getSheetByName(name) || s.insertSheet(name); }
function write(sheet, head, rows) {
  const all = [head].concat(rows), range = sheet.getRange(1, 1, all.length, head.length);
  sheet.clearContents();
  range.setNumberFormat('@'); // plain text, so nothing typed can run as a formula
  range.setValues(all.map(r => r.map(String)));
  sheet.setFrozenRows(1);
}
function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
