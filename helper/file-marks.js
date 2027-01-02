/* ============================================================
   FILING WHAT A PERSON ADDED (docs/superpowers/plans/…-front-end-3-add-a-file.md, on Matt's machine). They put the files in the piece's
   own Drive folder and ticked which ones are the current version; this names those the standard way and moves the rest of what
   the page listed into that folder's Archive\.

     await fileMarks({ root, jobAbs, spec, tool, home, label, date, folderId, keep, move, plan, save, beat? })
       keep, move  [{ id, name }]  Drive ids, and the names the person was shown: the ticked files, and the others the person was shown
       plan, save  what an earlier run had settled (null the first time), and how to store it. It is stored before anything moves
       → { files: [{ id, name }], main: { id, name, path }, moved: [name], left: [{ name, why }], unnamed: [name], gone, newcomers }

   The rules:
     - a file is known by its Drive id, never by its name or date
     - before the first move the folder must be exactly what the person saw: every file there that may be listed
       (assets/js/file-marks.js held) is in one of the two lists, and everything in the lists is there. If not, nothing moves
     - a file renamed since the person looked is one they weren't shown, so nothing moves then either
     - every name is tested again right before its own move: one that has become paperwork or private stays
     - nothing is overwritten: the move is Windows' own, which refuses a name that is taken (Node's would replace it)
     - the folder and its Archive must really be inside the job's folder, on a market drive, with no paperwork word below the job
     - the piece's folder is never made here, and nothing is ever deleted
     - once something has moved the job is finished from the plan, whatever arrives meanwhile
   An error with .before = true means nothing moved. Tests: scripts/test-file-filing.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const M = require('../assets/js/file-marks.js');
const { isJunk, isPaperworkFolder, hasPaperworkWord } = require('../assets/js/drive-rules.js');
const { findPieceDir } = require('./pdf/piece-folder.js');
const { insideJobPiece } = require('./pdf/guard.js');
const { realTrouble } = require('./drive-guard.js');
const { driveLink } = require('./drive-link.js');

const CHANGED = 'The folder changed since you looked. Look again, then press again. Nothing was moved.';
const GONE = 'A file you ticked isn\'t in the folder on the office computer. If you just added it, give it a few minutes, then look again. Nothing was moved.';
const LATE = 'A file hasn\'t reached the office computer yet. Press again in a few minutes. Nothing was moved.';
const before = msg => Object.assign(new Error(msg), { before: true });
const low = s => String(s).toLowerCase();

function idOf(abs, isFolder) { const m = /\/(?:folders|file\/d)\/([^/]+)/.exec(driveLink(abs, isFolder) || ''); return m ? m[1] : null; }

/* [IO.File]::Move throws when the new name is taken. The paths go in the environment, so no character in a name can be read as a command */
function winMove(from, to) {
  return new Promise((res, rej) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$ErrorActionPreference="Stop"; [IO.File]::Move($env:GVC_FROM, $env:GVC_TO)'],
    { env: Object.assign({}, process.env, { GVC_FROM: path.resolve(from), GVC_TO: path.resolve(to) }), timeout: 60000, windowsHide: true }, e => e ? rej(new Error('The file couldn\'t be moved.')) : res()));
}

function freeName(names, name) {
  const taken = new Set(names.map(low)), ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
  for (let n = 1; ; n++) { const c = n === 1 ? name : stem + ' (' + n + ')' + ext; if (!taken.has(low(c))) return c; }
}

/* an error from the disk itself ("EPERM … scandir …") is never shown, and until something has moved every error says so */
async function fileMarks(o) {
  const run = { moved: !!o.plan };
  try { return await work(o, run); } catch (e) {
    if (e.later) throw e;
    if (e.before) throw run.moved ? new Error(e.message.replace(/ Nothing was moved\.$/, '')) : e;   // taken up again after some had moved: it can't say nothing was
    const say = e.code ? 'The office computer couldn\'t read that folder.' : e.message;
    throw run.moved ? new Error(say) : before(say + ' Nothing was moved.');
  }
}
async function work(o, run) {
  const id = o.idOf || idOf, mv = o.mv || winMove, beat = o.beat || (async () => {});
  const held = n => M.held(n, o.home, o.tool), rel = abs => path.relative(o.jobAbs, abs).split(path.sep).join('/');
  const real = p => low(fs.realpathSync(p)), within = (p, q) => real(p).indexOf(real(q) + path.sep) === 0;

  /* ---------- where ---------- */
  const dir = findPieceDir(o.jobAbs, o.spec);
  if (!dir) throw before('There\'s no ' + o.spec.make + ' folder on the office computer yet. Nothing was moved.');
  if (!within(dir, o.jobAbs) || realTrouble(o.root, dir)) throw before('That folder points outside the listing\'s folder. Nothing was moved.');
  if (rel(dir).split('/').some(s => isPaperworkFolder(s) || hasPaperworkWord(s))) throw before('The workspace doesn\'t move files in that folder.');
  const archive = path.join(dir, 'Archive');
  const archiveOk = () => within(archive, dir) && !realTrouble(o.root, archive);
  if (fs.existsSync(archive) && !archiveOk()) throw before('Its Archive points outside the listing\'s folder. Nothing was moved.');

  const top = d => fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isFile() && !isJunk(x.name)).map(x => ({ name: x.name, id: id(path.join(d, x.name), false) }));
  const at = (list, one) => list.filter(f => f.id === one)[0] || null;
  const keepIds = o.keep.map(f => f.id), moveIds = o.move.map(f => f.id);

  /* ---------- the folder is what the person saw, then the plan ---------- */
  let plan = o.plan;
  if (!plan) {
    if (!keepIds.length || new Set(keepIds.concat(moveIds)).size !== keepIds.length + moveIds.length) throw before('The request didn\'t say which files. Nothing was moved.');
    if (id(dir, true) !== o.folderId) throw before(CHANGED);
    const now = top(dir), may = now.filter(f => !held(f.name));
    if (may.some(f => !f.id)) throw before(LATE);
    if (keepIds.some(k => !at(now, k))) throw before(GONE);
    if (may.length !== keepIds.length + moveIds.length || may.some(f => keepIds.indexOf(f.id) === -1 && moveIds.indexOf(f.id) === -1)) throw before(CHANGED);
    if (o.keep.concat(o.move).some(f => f.name && !M.same(f.name, at(now, f.id).name))) throw before(CHANGED);
    plan = { date: o.date, keep: keepIds.map(k => ({ id: k, was: at(now, k).name })), names: null };
    plan.names = names(now.filter(f => keepIds.indexOf(f.id) === -1 && moveIds.indexOf(f.id) === -1));
    if (plan.names.some(n => held(n.name))) throw before('The workspace can\'t give a file this listing\'s name. Nothing was moved.');
    await o.save(plan);
  }
  function names(others) { return M.newNames(plan.keep.map(k => ({ id: k.id, name: k.was })), { prefix: o.spec.prefix, label: o.label, date: plan.date, taken: others.map(f => f.name) }); }

  const out = { files: [], main: null, moved: [], left: [], unnamed: [], gone: 0, newcomers: 0 };
  const guarded = async (from, to) => {
    if (!insideJobPiece(from, o.jobAbs, dir) || !insideJobPiece(to, o.jobAbs, dir)) throw new Error('outside');
    run.moved = true;
    await mv(from, to);
  };

  /* ---------- the older ones, into Archive ---------- */
  for (const one of moveIds) {
    await beat();
    const f = at(top(dir), one);
    if (!f) {
      const done = fs.existsSync(archive) ? at(top(archive), one) : null;
      if (done) out.moved.push(done.name); else out.gone++;
      continue;
    }
    if (held(f.name)) { out.left.push({ name: null, why: 'private' }); continue; }   // renamed since: it stays, and its name isn't repeated
    try {
      fs.mkdirSync(archive, { recursive: true });
      if (!archiveOk()) throw new Error('no Archive');
      const to = freeName(fs.readdirSync(archive), f.name);
      await guarded(path.join(dir, f.name), path.join(archive, to));
      out.moved.push(to);
    } catch (e) { out.left.push({ name: f.name, why: 'stuck' }); }
  }

  /* ---------- the current ones, named. An older file that wouldn't move may hold a name, so they are looked at again ---------- */
  const settled = names(top(dir).filter(f => keepIds.indexOf(f.id) === -1));
  if (JSON.stringify(settled) !== JSON.stringify(plan.names)) { plan.names = settled; await o.save(plan); }
  for (const n of plan.names) {
    await beat();
    let list = top(dir), f = at(list, n.id);
    if (!f) { out.gone++; continue; }
    if (f.name !== n.name) {
      if (held(f.name)) { out.unnamed.push(null); continue; }   // renamed to something private since the press: it stays as it is, it is no piece, and its name goes nowhere
      try {
        const inWay = list.filter(x => low(x.name) === low(n.name) && x.id !== n.id)[0];
        if (inWay) {   // two ticked files that want each other's names: the one in the way steps aside first
          if (keepIds.indexOf(inWay.id) === -1) throw new Error('taken');
          await guarded(path.join(dir, inWay.name), path.join(dir, freeName(list.map(x => x.name), 'Moving ' + n.name)));
        }
        await guarded(path.join(dir, f.name), path.join(dir, n.name));
        f = { id: f.id, name: n.name };
      } catch (e) { out.unnamed.push(f.name); }
    }
    out.files.push({ id: f.id, name: f.name, main: n.main });
  }
  // looked at once more: one renamed or taken away since its own turn is said as it is now
  const end = top(dir);
  out.files = out.files.filter(f => {
    const x = at(end, f.id) || end.filter(e => !e.id && e.name === f.name)[0];   // Drive may not have given a file renamed a moment ago its number yet
    if (!x) { out.gone++; return false; }
    if (held(x.name)) { const i = out.unnamed.indexOf(f.name); if (i === -1) out.unnamed.push(null); else out.unnamed[i] = null; return false; }
    f.name = x.name; return true;
  });
  if (!out.files.length) throw new Error((out.unnamed.length ? 'The files you ticked were given another name, one the workspace leaves alone.' : 'The files you ticked are no longer in the folder.') + (out.moved.length ? ' ' + out.moved.length + ' older ' + (out.moved.length === 1 ? 'file is' : 'files are') + ' in Archive.' : ''));
  const main = out.files.filter(f => f.main)[0] || out.files[0];
  out.main = { id: main.id, name: main.name, path: rel(path.join(dir, main.name)) };
  out.files = out.files.map(f => ({ id: f.id, name: f.name }));
  out.newcomers = end.filter(f => keepIds.indexOf(f.id) === -1 && moveIds.indexOf(f.id) === -1 && !held(f.name)).length;
  return out;
}

module.exports = { fileMarks, idOf, winMove, CHANGED, LATE, GONE };
