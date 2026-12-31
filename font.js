// The band name font. Its file is picked from the phone in Settings and kept on the phone only.
{
const KEY = 'mn-font', $ = i => document.getElementById(i);
let face = null;
const say = t => { $('fontMsg').textContent = t; };
async function use(buffer) {
  // &, + and / are left to the standard font, as some display fonts don't include them
  const f = new FontFace('BandName', buffer, { unicodeRange: 'U+20-25, U+27-2A, U+2C-2E, U+30-10FFFF' });
  await f.load();
  if (face) document.fonts.delete(face);
  face = f; document.fonts.add(f); dispatchEvent(new Event('mn-font'));
}
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer;
const saved = localStorage.getItem(KEY);
if (saved) use(bytes(saved)).catch(() => {});
$('fontFile').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  e.target.value = '';
  if (file.size > 1e6) return say('That file is too big. Pick a .ttf or .otf font under 1 MB.');
  const buffer = await file.arrayBuffer();
  try { await use(buffer.slice(0)); } catch { return say('That isn’t a font file. Pick a .ttf or .otf.'); }
  try { localStorage.setItem(KEY, btoa(String.fromCharCode(...new Uint8Array(buffer)))); say('Font added.'); }
  catch { say('Font in use for now, but this phone had no room to keep it.'); }
};
$('fontClear').onclick = () => { localStorage.removeItem(KEY); if (face) document.fonts.delete(face); face = null; dispatchEvent(new Event('mn-font')); say('Font removed.'); };
}
