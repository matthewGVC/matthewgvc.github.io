/* ============================================================
   THE ASKS TO FILE WHAT A PERSON ADDED (file_marks, migration *_add_files.sql), worked in the piece builder's own loop
   (piece-build.js), so a make and one of these never cross.

     const m = createMarks({ db, driveRoot, now, log, file? })
     await m.next()     the oldest ask that may be taken now, { id, asked_at }, or null (also while the table isn't there yet)
     await m.runOne()   claims the oldest and works it → { done } | { failed } | { later } | null

   The database picks the ask, checks again that whoever asked may, closes what is stuck, and writes the record and the end of
   the ask in one go (finish_file_mark). Here: where the files are (piece.js jobFolderOf, as a make finds it), the filing
   (file-marks.js), and what to say. Nothing is tried again by itself until something has moved; after that a stop, or the
   database being away, leaves the ask as it is, and it is taken up from its saved plan five minutes later, three times at most.
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { PIECES } = require('./pieces.js');
const { homeOf } = require('../assets/js/drive-rules.js');
const { jobFolderOf, safeLabel, labelAllowed } = require('./piece.js');

const QUIET_MS = 5 * 60 * 1000;
const nyDay = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));   // the page promised the names on New York's day
const MAX_LEFT = 8;   // as a make's (piece.js)

function createMarks(o) {
  const db = o.db, root = path.resolve(o.driveRoot), log = o.log || (() => {});
  const now = o.now || (() => new Date());
  const work = o.file || (x => require('./file-marks.js').fileMarks(x));
  /* the database not answering, or saying the ask is closed, is no reason to call the files' part a failure */
  const ask = async (fn, args) => { try { return await db.rpc(fn, args); } catch (e) { throw Object.assign(new Error(e.message), { later: true, status: e.status }); } };

  async function next() {
    let rows;
    try { rows = (await Promise.all(['waiting', 'working'].map(s => db.select('file_marks', { status: s }, 'id,status,asked_at,beat_at', { order: 'asked_at.asc', limit: 5 })))).flat(); }
    catch (e) { if (e.status === 404) return null; throw e; }
    return rows.filter(r => r.status === 'waiting' || now() - new Date(r.beat_at || r.asked_at) > QUIET_MS).sort((a, b) => (a.asked_at < b.asked_at ? -1 : 1))[0] || null;
  }

  async function run(m) {
    const before = msg => Object.assign(new Error(msg), { before: true });
    const spec = PIECES[m.tool];
    let jobAbs, row, label, home;
    try {
      if (!fs.existsSync(root)) throw new Error('Drive isn\'t running on the office computer.');
      try { row = (await db.select('properties', { id: m.property_id }, 'id,label,core,drive_folder'))[0]; } catch (e) { throw Object.assign(new Error(e.message), { later: true }); }
      if (!row) throw new Error('The listing isn\'t there any more.');
      // jobFolderOf's other sentences are about making a piece
      try { jobAbs = jobFolderOf(row, root, 'listing'); } catch (e) { throw e.status === 404 || e.status === 409 ? e : new Error(e.code ? 'The office computer couldn\'t read that folder.' : 'The listing\'s Drive folder is one the workspace doesn\'t change.'); }
      const core = row.core || {};
      label = safeLabel([core.address, core.unit].filter(Boolean).join(' ')) || safeLabel(row.label);
      if (!label || !labelAllowed(label, row.drive_folder, row)) throw new Error('The workspace doesn\'t write a file with that name.');
      if (m.label && m.label !== label) {
        if (!m.plan) throw new Error('The listing\'s address changed after you pressed, so the files would get another name than the one you saw. Look again, then press again.');
        label = safeLabel(m.label);   // part way through: it's finished with the names it began with
        if (!label || !labelAllowed(label, row.drive_folder, row)) throw new Error('The workspace doesn\'t write a file with that name.');
      }
      home = homeOf(row);   // the same address the page left out, its town too
    } catch (e) { if (e.later) throw e; const say = e.message.replace('on this computer', 'on the office computer'); throw m.plan ? new Error(say) : before(say + ' Nothing was moved.'); }
    const note = async plan => { if (!(await ask('note_file_mark', { p_id: m.id, p_plan: plan }))) throw Object.assign(new Error('the ask was closed meanwhile'), { later: true }); };
    return work({ root, jobAbs, spec, tool: m.tool, home, label, date: nyDay(m.asked_at), folderId: m.folder_id, keep: m.keep, move: m.move, plan: m.plan, save: note, beat: () => note(null) });
  }

  async function runOne() {
    const m = await db.rpc('claim_file_mark', {});
    if (!m || !m.id) return null;
    try {
      const r = await run(m);
      const out = { name: r.main.name, path: r.main.path, url: 'https://drive.google.com/file/d/' + r.main.id + '/view', files: r.files };
      if (r.left.length) { out.left = r.left.slice(0, MAX_LEFT); if (r.left.length > MAX_LEFT) out.leftMore = r.left.length - MAX_LEFT; }
      await ask('finish_file_mark', { p_id: m.id, p_output: out, p_result: { moved: r.moved, left: r.left, unnamed: r.unnamed, gone: r.gone, newcomers: r.newcomers } });
      log('filed an added ' + m.tool + ': ' + r.files.length + ' current, ' + r.moved.length + ' to Archive' + (r.left.length ? ', ' + r.left.length + ' not moved' : ''));   // counts only: a name in the folder can be anybody's
      return { done: m.id };
    } catch (e) {
      if (e.later) { log('an added ' + m.tool + ' is left for the next try: ' + e.message); return { later: m.id }; }
      log('an added ' + m.tool + ' wasn\'t filed: ' + (e.before ? 'nothing moved' : 'stopped part way'));
      const say = e.before || /in Archive\.$/.test(e.message) ? e.message : e.message + ' Some files may have moved: look in the folder and its Archive.';
      try { await db.rpc('fail_file_mark', { p_id: m.id, p_error: say }); } catch (e2) { log('… and that couldn\'t be recorded: ' + e2.message); }
      return { failed: m.id, message: say };
    }
  }
  return { next, runOne };
}

module.exports = { createMarks, QUIET_MS };
