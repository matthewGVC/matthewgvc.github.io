/* ============================================================
   ARCHIVE CHECK: what would go to Archive if every piece on record were remade now. Reads only: nothing
   is moved, made or saved (helper/pdf/archive.js plan(), the same rule the desktop app uses).

     node scripts/archive-check.js            on Matt's PC, where Drive and the app's account are

   One line per piece, then what would move and what couldn't, with why. Two pieces that share a folder each list its
   hand-made files, and whether Archive itself can be used isn't tried.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { PIECES } = require('../helper/pieces.js');
const { plan } = require('../helper/pdf/archive.js');
const { jobFolderOf, labelAllowed } = require('../helper/piece.js');

const ROOT = 'G:\\Shared drives';

/* the folder a piece would be written into, found the way piece-folder.js finds it but never made */
function folderOf(jobAbs, spec) {
  const has = (parent) => { try { return fs.readdirSync(parent, { withFileTypes: true }).filter(d => d.isDirectory() && spec.folder.test(d.name.trim())).map(d => path.join(parent, d.name)).sort()[0]; } catch (e) { return null; } };
  const old = fs.readdirSync(jobAbs).filter(n => /^marketing$/i.test(n))[0];
  return has(jobAbs) || (old && has(path.join(jobAbs, old))) || null;
}

async function run(db, root, say) {
  const docs = (await db.select('documents', {}, 'tool,property_id,pitch_id,output,outputs')).filter(d => d.output && PIECES[d.tool]);
  let move = 0, stay = 0;
  for (const d of docs) {
    const spec = PIECES[d.tool], table = d.pitch_id ? 'pitches' : 'properties';
    const row = (await db.select(table, { id: d.pitch_id || d.property_id }, 'id,drive_folder,label,core'))[0];
    if (!row) { say(d.tool + ': its job isn\'t there any more'); continue; }
    try {
      const jobAbs = jobFolderOf(row, root, d.pitch_id ? 'pitch' : 'listing'), dir = folderOf(jobAbs, spec);
      if (!dir) { say(row.label + ', ' + spec.words + ': no folder, nothing would move'); continue; }
      const p = plan({ jobAbs, dir, keep: path.join(dir, 'the new one'), before: Date.now(), spec, tool: d.tool,
        home: { address: (row.core || {}).address, unit: (row.core || {}).unit, label: row.label }, outputs: d.outputs, allowed: n => labelAllowed(n, row.drive_folder) });
      move += p.move.length; stay += p.left.length;
      say(row.label + ', ' + spec.words);
      p.move.forEach(n => say('   to Archive: ' + n));
      p.left.forEach(l => say('   stays (' + l.why + '): ' + l.name));
      if (!p.move.length && !p.left.length) say('   nothing');
    } catch (e) { say(row.label + ', ' + spec.words + ': ' + e.message); }
  }
  say(docs.length + ' pieces on record: ' + move + ' files would move, ' + stay + ' couldn\'t be. Nothing was moved.');
}

if (require.main === module) {
  const cfg = require('../helper/config.js').loadConfig();
  run(require('../helper/supabase.js').createClient(cfg), ROOT, m => console.log(m)).catch(e => { console.error(e.message); process.exit(1); });
}
module.exports = { run };
