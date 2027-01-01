/* ============================================================
   Drive through Google (assets/js/drive-web.js, overhaul step 9): the
   team reads the shared drives over the web, and drive.js's rules hold.
     BASE=http://localhost:8080 node scripts/test-drive-web.js
   Google is faked: nothing leaves this computer.
   ============================================================ */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8080';
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}

const F = 'application/vnd.google-apps.folder';
const FILES = {   // folder id → its children
  d1: [{ id: 'f1', name: 'ACTIVE LISTINGS & DEALS', mimeType: F }],
  f1: [{ id: 'f2', name: '1 Test St', mimeType: F }, { id: 'f9', name: '2 Test Ln.', mimeType: F }, { id: 'e1', name: '3 Test Rd', mimeType: F }],
  e1: [{ id: 'e2', name: 'Photos', mimeType: F }],   // files saved with no ending (435 E57 12B, 2027-01-01)
  e2: [{ id: 'e3', name: 'Bathroom 1 ', mimeType: 'image/jpeg', size: '3' }, { id: 'e4', name: 'Den.JPG', mimeType: 'image/jpeg', size: '3' }, { id: 'e5', name: 'Hall', mimeType: 'image/jpeg', size: '3' }, { id: 'e6', name: 'Hall.jpg', mimeType: 'image/jpeg', size: '3' },
    { id: 'e7', name: 'Sheet', mimeType: 'application/pdf', size: '3' }, { id: 'e8', name: 'Notes', mimeType: 'application/vnd.google-apps.document' },
    { id: 'e10', name: 'Bath 2', mimeType: 'image/jpeg', size: '3' }, { id: 'e11', name: 'Bath 2.JPG', mimeType: 'image/jpeg', size: '3' }, { id: 'e12', name: 'Porch', mimeType: 'image/jpeg', size: '3' }, { id: 'e13', name: 'Porch', mimeType: 'image/jpeg', size: '3' }],
  f9: [{ id: 'g9', name: 'Floorplan', mimeType: F }],
  g9: [{ id: 'g8', name: 'plan.png', mimeType: 'image/png', size: '3', createdTime: '2026-12-30T10:00:00.000Z' }],
  f2: [{ id: 'f3', name: 'Photos', mimeType: F }, { id: 'f4', name: 'Contracts', mimeType: F }, { id: 'f6', name: 'Floorplan ', mimeType: F }, { id: 'f7', name: 'Offers ', mimeType: F }, { id: 'f8', name: 'Photos ', mimeType: F }, { id: 'x1', name: 'Listing Agreement.pdf', mimeType: 'application/pdf', size: '9' }],
  f3: [{ id: 'r1', name: '1 Raw', mimeType: F }, { id: 'j1', name: '.DS_Store', mimeType: 'x', size: '1' }, { id: 'p1', name: 'a.jpg', mimeType: 'image/jpeg', size: '3', modifiedTime: '2026-11-01T10:00:00.000Z', thumbnailLink: 'https://lh3.googleusercontent.com/p1=s220' }],
  f6: [{ id: 'g1', name: 'plan.png', mimeType: 'image/png', size: '3', modifiedTime: '2026-11-02T10:00:00.000Z' }],
  r1: [{ id: 'w1', name: 'one.jpg', mimeType: 'image/jpeg', size: '3' }],
  r2: [{ id: 'w2', name: 'two.jpg', mimeType: 'image/jpeg', size: '3' }],
  f8: [{ id: 'r2', name: '1 Raw', mimeType: F }, { id: 'j2', name: '.DS_Store', mimeType: 'x', size: '1' }, { id: 'p2', name: 'a.jpg', mimeType: 'image/jpeg', size: '3', modifiedTime: '2026-11-03T10:00:00.000Z' }, { id: 'p3', name: 'b.jpg', mimeType: 'image/jpeg', size: '3', modifiedTime: '2026-11-03T10:00:00.000Z' }],
  f7: [{ id: 'c2', name: 'offer.pdf', mimeType: 'application/pdf', size: '5' }],
  f4: [{ id: 'c1', name: 'contract.pdf', mimeType: 'application/pdf', size: '5' }]
};
const META = {   // files.get answers, for a pasted folder link (ids as long as Google's)
  f2linkedfold: { id: 'f2linkedfold', name: '1 Test St ', mimeType: F, parents: ['f1'], driveId: 'd1' },
  f1: { id: 'f1', name: 'ACTIVE LISTINGS & DEALS', mimeType: F, parents: ['d1'], driveId: 'd1' },
  f5abcdefghij: { id: 'f5abcdefghij', name: 'brochure.pdf', mimeType: 'application/pdf', parents: ['f1'], driveId: 'd1' }
};

// server: what the drive-token function answers for a fresh pass (409: no permission kept)
async function page(browser, who, token, server) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const asked = [];
  await p.route('https://www.googleapis.com/drive/v3/**', r => {
    const u = new URL(r.request().url()); asked.push(u.pathname + (/thumbnailLink/.test(u.searchParams.get('fields') || '') ? ' +pic' : '') + (/createdTime/.test(u.searchParams.get('fields') || '') ? ' +made' : '') + (u.searchParams.get('q') ? ' ' + u.searchParams.get('q') : '') + (u.searchParams.get('alt') ? ' media' : ''));
    if (r.request().headers().authorization !== 'Bearer tok') return r.fulfill({ status: 401, body: '{}' });
    if (u.pathname.endsWith('/drives')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ drives: [{ id: 'd1', name: 'GVC - New York' }] }) });
    const one = u.pathname.match(/\/drives\/([^/]+)$/);
    if (one) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'GVC - New York' }) });
    const meta = u.pathname.match(/\/files\/([^/]+)$/);
    if (meta && !u.searchParams.get('alt')) return r.fulfill(META[meta[1]] ? { status: 200, contentType: 'application/json', body: JSON.stringify(META[meta[1]]) } : { status: 404, body: '{}' });
    const media = u.pathname.match(/\/files\/([^/]+)$/);
    if (media) return r.fulfill({ status: 200, contentType: 'image/jpeg', body: 'abc' });
    const parent = (u.searchParams.get('q') || '').match(/'([^']+)' in parents/)[1];
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: FILES[parent] || [] }) });
  });
  await p.goto(BASE + '/tools/todo/', { waitUntil: 'domcontentloaded' });
  await p.evaluate(([w, t, sv]) => {
    window.__passes = 0; window.__signIns = [];
    window.GVC_PROPS = { signedIn: () => true, whoAmI: () => Promise.resolve(w),
      drivePass: () => { window.__passes++; return Promise.resolve(new Response(JSON.stringify(sv ? sv.body : { need: 'consent' }), { status: sv ? sv.status : 409 })); },
      googleSignIn: o => window.__signIns.push(o) };
    if (t) sessionStorage.setItem('gvc.drive.web.token', JSON.stringify({ value: t, until: Date.now() + 3600e3 }));
  }, [who, token, server]);
  for (const f of ['markets.js', 'drive-rules.js', 'drive-web.js', 'drive.js']) await p.addScriptTag({ url: BASE + '/assets/js/' + f });
  return { p, ctx, asked };
}

(async () => {
  const browser = await chromium.launch();
  const MATT = { email: 'matthew@gvcrealestateteam.com', role: 'owner' };

  let t = await page(browser, MATT, 'tok');
  const p = t.p;
  check('Matt: Drive through Google, connected', [await p.evaluate(() => GVC_DRIVE_WEB.active()), await p.evaluate(() => GVC_DRIVE.state())], [true, 'connected']);
  check('list a shared drive folder', await p.evaluate(() => GVC_DRIVE.list('GVC - New York/ACTIVE LISTINGS & DEALS')), [{ name: '1 Test St', kind: 'directory' }, { name: '2 Test Ln', kind: 'directory' }, { name: '3 Test Rd', kind: 'directory' }]);
  const tree = await p.evaluate(() => GVC_DRIVE.tree('GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St'));
  check('the job tree: photos with size and date, paperwork never opened', [JSON.stringify(tree).includes('"a.jpg"'), JSON.stringify(tree).includes('2026-11-01'),
    JSON.stringify(tree).includes('contract.pdf'), t.asked.some(a => a.includes("'f4' in parents")), t.asked.some(a => / media$/.test(a))], [true, true, false, false, false]);
  const picOf = t => (t.children.filter(c => c.name === 'Photos')[0].children.filter(c => c.name === 'a.jpg')[0] || {}).thumb;
  check('Google is asked for its small picture, and a photo carries it', [t.asked.some(a => / \+pic /.test(a)), picOf(tree)], [true, 'https://lh3.googleusercontent.com/p1=s220']);
  {
    const reads = () => t.asked.filter(a => a.includes("'f3' in parents")).length, JOB = 'GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St', was = reads();
    FILES.f3[2].thumbnailLink = 'https://lh3.googleusercontent.com/p1new=s220';
    const again = await p.evaluate(j => GVC_DRIVE.tree(j), JOB), kept = reads() - was;
    const next = await p.evaluate(j => { GVC_DRIVE_WEB.fresh(); return GVC_DRIVE.tree(j); }, JOB);
    check('a folder is read once and kept; fresh() makes the next read ask Google again', [kept, picOf(again), reads() - was, picOf(next)], [0, 'https://lh3.googleusercontent.com/p1=s220', 1, 'https://lh3.googleusercontent.com/p1new=s220']);
    check('a folder listed on its own: its files with link and picture, a folder in it marked as not read', await p.evaluate(j => GVC_DRIVE.listJob(j, 'Photos').then(x => x.filter(f => /^(a\.jpg|1 Raw)$/.test(f.name)).map(f => [f.name, !!f.url, !!f.thumb, !!f.more])), JOB), [['1 Raw', true, false, true], ['a.jpg', true, true, false]]);
  }
  const bare = await p.evaluate(() => GVC_DRIVE.tree('GVC - New York/ACTIVE LISTINGS & DEALS/3 Test Rd', { depth: 2 }).then(t => t.children[0].children.map(c => c.name).sort()));
  check('a photo or a PDF saved with no ending has its own, as on a PC; one whose name is taken, in capitals too, or is there twice, is told apart; a Google Doc is left alone', bare,
    ['Bath 2 (2).jpg', 'Bath 2.JPG', 'Bathroom 1 .jpg', 'Den.JPG', 'Hall (2).jpg', 'Hall.jpg', 'Notes', 'Porch (2).jpg', 'Porch.jpg', 'Sheet.pdf']);
  await p.evaluate(() => Promise.all(['Porch.jpg', 'Porch (2).jpg', 'Bath 2 (2).jpg', 'Bath 2.JPG'].map(n => GVC_DRIVE.readJobFile('GVC - New York/ACTIVE LISTINGS & DEALS/3 Test Rd', 'Photos/' + n).then(f => f.text()))));
  check('...and each opens its own file', ['e10', 'e11', 'e12', 'e13'].map(i => t.asked.filter(a => a.endsWith('/' + i + ' media')).length), [1, 1, 1, 1]);
  const opened = await p.evaluate(() => GVC_DRIVE.readJobFile('GVC - New York/ACTIVE LISTINGS & DEALS/3 Test Rd', 'Photos/Bathroom 1 .jpg').then(f => f.text()));
  check('and it opens by that name', [opened, t.asked.some(a => a.includes('/files/e3'))], ['abc', true]);
  const file = await p.evaluate(() => GVC_DRIVE.readJobFile('GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St', 'Photos/a.jpg').then(f => f.text()));
  check('a photo is read through Google', file, 'abc');
  // "Floorplan " in Drive is "Floorplan" on a PC, which drops the space at the end
  check('a folder named with a space at the end is that folder, and paperwork named so stays shut', [JSON.stringify(tree).includes('"plan.png"'), tree.children.filter(c => c.kind === 'directory').map(c => c.name).sort(),
    await p.evaluate(() => GVC_DRIVE.readJobFile('GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St', 'Floorplan/plan.png').then(f => f.text(), e => e.message)), t.asked.some(a => a.includes("'f7' in parents"))], [true, ['Floorplan', 'Paperwork', 'Paperwork', 'Photos'], 'abc', false]);
  check('"Photos" and "Photos " side by side: one Photos with the files of both, each opened as itself, and the plain one is what a link opens', [tree.children.filter(c => c.name === 'Photos').map(c => [c.children.map(x => x.name).sort(), /f3$/.test(c.url)]),
    await p.evaluate(() => Promise.all(['a.jpg', 'a (2).jpg', 'b.jpg'].map(n => GVC_DRIVE.readJobFile('GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St', 'Photos/' + n).then(() => n, e => e.message)))), ['p1', 'p2', 'p3'].map(i => t.asked.some(a => a.includes('/files/' + i + ' media')))],
    [[[['1 Raw', 'a (2).jpg', 'a.jpg', 'b.jpg'], true]], ['a.jpg', 'a (2).jpg', 'b.jpg'], [true, true, true]]);
  check('a folder named with a full stop at the end opens by the name a PC gives it',
    await p.evaluate(() => GVC_DRIVE.readJobFile('GVC - New York/ACTIVE LISTINGS & DEALS/2 Test Ln', 'Floorplan/plan.png').then(f => f.name, e => e.message)), 'plan.png');
  check('a folder inside both is one too, junk stays out, and a path saved with the space still opens', [
    await p.evaluate(() => GVC_DRIVE.listJob('GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St', 'Photos/1 Raw').then(x => x.map(f => f.name), e => e.message)), JSON.stringify(tree).includes('DS_Store'),
    await p.evaluate(() => GVC_DRIVE_WEB.root().then(r => r.getDirectoryHandle('GVC - New York')).then(d => d.getDirectoryHandle('ACTIVE LISTINGS & DEALS ')).then(d => d.name, e => e.message))], [['one.jpg', 'two.jpg'], false, 'ACTIVE LISTINGS & DEALS']);
  // Add files (add-files.js): one piece's folder, each file by its Drive id
  const pieceOf = (job, re) => p.evaluate(([j, re]) => GVC_DRIVE.pieceFolder(j, { folder: new RegExp(re, 'i'), held: n => /^\./.test(n) ? 'junk' : null, loose: () => true }).then(r => [r.state, r.id, (r.files || []).map(f => [f.id, f.name, f.url, f.created]), r.names, r.loose], e => e.message), ['GVC - New York/ACTIVE LISTINGS & DEALS/' + job, re]);
  check('one folder of a job: its id, and its files with id, link and the day each came to Drive', await pieceOf('2 Test Ln', '^floorplan$'), ['one', 'g9', [['g8', 'plan.png', 'https://drive.google.com/file/d/g8/view', '2026-12-30T10:00:00.000Z']], null, 0]);
  check('two folders that differ by a space at the end are never taken for one', (await pieceOf('1 Test St', '^photos$')).slice(0, 2), ['several', null]);
  check('Google is asked when each file came to Drive', t.asked.some(a => / \+made/.test(a)), true);
  check('a paperwork file is refused before Google is asked', await p.evaluate(() => GVC_DRIVE.readJobFile('GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St', 'Contracts/contract.pdf').then(() => 'read', e => 'refused')), 'refused');
  check('a missing job folder is "broken", as with the local folder', await p.evaluate(() => GVC_DRIVE.tree('GVC - New York/ACTIVE LISTINGS & DEALS/Gone St').then(t => t.broken)), true);
  { const no = (path, how) => p.evaluate(([j, h]) => (h === 'tree' ? GVC_DRIVE.tree(j) : h === 'job' ? GVC_DRIVE.listJob(j, 'Photos') : GVC_DRIVE.listFinishes(j, 'Finishes')).then(() => 'read', e => [e.name, e.message]), [path, how]);
    const says = (where, who) => ['NoDriveError', `You don't have access to the shared drive this folder is in (${where}). ${who}`];
    check('a shared drive the person isn\'t on: said so with who can add them, never "moved" or empty, each way a page reads a folder',
      [await no('GVC - New Jersey/Rentals/1 Test St', 'tree'), await no('GVC - Florida/Resale/1 Test St', 'job'), await no('GVC - New Jersey/New Development/1 Test St', 'finishes'), await no('GVC - Marketing/02 - Assets/Pitches/1 Test St', 'tree'), await no('South Street Development Docs/1. Projects/1 Test St', 'tree')],
      [says('New Jersey', 'James Huber can add you.'), says('Florida', 'James Huber can add you.'), says('New Jersey', 'James Huber can add you.'), says('Marketing', 'Sydney Manno can add you.'), says('South Street Development Docs', 'Ask Matt who can add you.')]);
    const before = t.asked.filter(a => /\/drives/.test(a)).length; await no('GVC - New Jersey/Rentals/1 Test St', 'tree'); await p.evaluate(() => GVC_DRIVE.list('GVC - New York'));
    check('the drives are asked for again after that, since somebody may have added them, and one they are on still reads', [t.asked.filter(a => /\/drives/.test(a)).length > before, await p.evaluate(() => GVC_DRIVE.list('GVC - New York').then(x => x.length > 0))], [true, true]); }
  check('Google is only ever asked to read', t.asked.every(a => !/POST|PATCH|DELETE/.test(a)), true);
  await t.ctx.close();

  // 9b: the hour runs out, the server hands a fresh pass, nobody clicks
  const FRESH = { status: 200, body: { access_token: 'tok', expires_in: 3600 } };
  t = await page(browser, MATT, null, FRESH);
  check('no pass in this tab: a fresh one from the server, connected, no click', [await t.p.evaluate(() => GVC_DRIVE.state()),
    await t.p.evaluate(() => GVC_DRIVE.list('GVC - New York').then(x => x.length)), await t.p.evaluate(() => window.__passes), await t.p.evaluate(() => window.__signIns.length)], ['connected', 1, 1, 0]);
  await t.ctx.close();
  t = await page(browser, MATT, 'expired-or-wrong', FRESH);
  check('a pass Google refuses: one fresh pass and it carries on', await t.p.evaluate(() => GVC_DRIVE.list('GVC - New York').then(x => x.length, e => e.message)), 1);
  await t.ctx.close();
  t = await page(browser, MATT, null);
  check('no permission kept: one click, which signs in with Google showing its page', [await t.p.evaluate(() => GVC_DRIVE.state()),
    await t.p.evaluate(async () => { GVC_DRIVE.connect(); await new Promise(r => setTimeout(r, 100)); return window.__signIns; })], ['needs-click', [{ consent: true }]]);
  await t.ctx.close();
  t = await page(browser, MATT, null, { status: 503, body: { error: 'Drive through Google isn\'t set up yet (the server key is missing).' } });
  check('the server key not set yet: an error, not an endless click', [await t.p.evaluate(() => GVC_DRIVE.state()),
    await t.p.evaluate(() => GVC_DRIVE.list('GVC - New York').then(() => 'ok', e => e.message))], ['error', 'Drive through Google isn\'t set up yet (the server key is missing).']);
  await t.ctx.close();

  t = await page(browser, { email: 'katie@gvcrealestateteam.com', role: 'team' }, 'tok');
  check('everyone on a GVC Google sign-in gets Drive through Google', await t.p.evaluate(() => GVC_DRIVE_WEB.active()), true);
  await t.ctx.close();
  t = await page(browser, { email: null, name: 'Team (shared)', role: 'shared' }, 'tok');
  check('the shared team password: the local folder, as before', await t.p.evaluate(() => GVC_DRIVE_WEB.active()), false);
  await t.ctx.close();
  t = await page(browser, { email: 'someone@gmail.com', role: null }, 'tok');
  check('a Google account outside GVC: the local folder', await t.p.evaluate(() => GVC_DRIVE_WEB.active()), false);
  await t.ctx.close();
  t = await page(browser, { email: null, name: 'Team (shared)', role: 'shared' }, 'tok');
  check('no Google account: Connect Drive, and nothing is read', [await t.p.evaluate(() => GVC_DRIVE.state()),
    await t.p.evaluate(() => GVC_DRIVE.list('GVC - New York').then(() => 'read', e => e.message))], ['not-connected', 'Drive isn\'t connected. Sign in with Google to read it.']);
  await t.ctx.close();

  // a pasted folder link → its path, walking up to the shared drive
  t = await page(browser, MATT, 'tok');
  check('a pasted Drive folder link → its path', await t.p.evaluate(() => GVC_DRIVE.pathOfLink('https://drive.google.com/drive/folders/f2linkedfold?usp=sharing')), 'GVC - New York/ACTIVE LISTINGS & DEALS/1 Test St');
  check('a link that isn\'t Drive is refused before Google is asked', await t.p.evaluate(() => GVC_DRIVE.pathOfLink('https://example.com/x').then(() => 'ok', e => e.message)), 'That isn\'t a Google Drive folder link.');
  check('a file link is not a folder', await t.p.evaluate(() => GVC_DRIVE.pathOfLink('https://drive.google.com/drive/folders/f5abcdefghij').then(() => 'ok', e => e.message)), 'That link is a file, not a folder.');
  await t.ctx.close();

  await browser.close();
  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})();
