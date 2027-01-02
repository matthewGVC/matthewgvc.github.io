/* ============================================================
   The team's plain words (assets/js/words.js, overhaul step 2).
     node scripts/test-words.js
   ============================================================ */
const W = require('../assets/js/words.js');
const MK = require('../assets/js/markets.js');
let pass = 0, fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got));
}
check('DE says', W.plain('Asana says $2.1M; DE says $2.25M.'), 'Asana says $2.1M; Elliman says $2.25M.');
check('DE id and status', W.plain('DE STATUS · DE id 31794304'), 'ELLIMAN STATUS · Elliman listing ID 31794304');
check('a word with DE inside is left alone', W.plain('DEPOSIT, IDEA'), 'DEPOSIT, IDEA');
check('the helper', W.plain('Sync now works only on the PC that runs the helper.'), 'Sync now works only on Matt\'s computer.');
check('a and an', W.plain('Not matched to a DE listing. A DE row.'), 'Not matched to an Elliman listing. An Elliman row.');
check('the emoji', W.plain('from the 🚧 Asana project'), 'from the Asana project');
check('plain twice is the same', W.plain(W.plain('DE says')), 'Elliman says');
check('a check by name', [W.check('M3'), W.check('M28'), W.check('roster')], ['Price', 'Closed, task open', 'roster']);
check('M33 and M34 have short names', [W.check('M33'), W.check('M34')], ['Closing date ahead', 'Contract closing passed']);
check('M43\'s line when the records disagree reads Elliman too', W.plain('Asana has no zip code for this listing, and our records disagree: DE says 10021 and 10022 was typed in the workspace.'), 'Asana has no zip code for this listing, and our records disagree: Elliman says 10021 and 10022 was typed in the workspace.');
check('M43 has a short name, and its line reads Elliman', [W.check('M43'), W.plain('Asana has no zip code for this listing. DE says 10021.')], ['No zip code', 'Asana has no zip code for this listing. Elliman says 10021.']);
check('M47 has a short name and a question', [W.check('M47'), W.ask('M47')], ['Asana project gone', 'Where is its Asana project?']);
check('M45 has a short name', W.check('M45'), 'Doesn\'t match its source');
check('M46 and M48 have a short name and a question', [W.check('M46'), W.ask('M46'), W.check('M48'), W.ask('M48')], ['Section agents don\'t see', 'May agents see these steps?', 'Asana section renamed', 'What is the section called?']);
check('M35 has a short name, and no check name mentions the helper or DE', [W.check('M35'), Object.keys(W.CHECK).some(c => /\bhelper\b|\bDE\b/i.test(W.CHECK[c]))], ['New folder', false]);
check('an Asana date field is said in words, with the field\'s own name beside it', ['Asana says Accepted offer but has no AO Date.', 'Asana says In contract but has no CS Date.', 'Asana still has an AO Date of 1 Oct and a CS Date of 2 Nov, but'].map(t => W.plain(t)),
  ['Asana says Accepted offer but has no accepted offer date (AO Date in Asana).', 'Asana says In contract but has no contract signed date (CS Date in Asana).', 'Asana still has an accepted offer date (AO Date) of 1 Oct and a contract signed date (CS Date) of 2 Nov, but']);
check('M30 has a short name', W.check('M30'), 'Name rule');
check('M31 and M32 have short names', [W.check('M31'), W.check('M32')], ['Property Type', 'Folder name']);
check('every check has a name', Array.from({ length: 35 }, (_, i) => 'M' + (i + 1)).filter(c => !W.CHECK[c]), []);
check('M25 is retired but keeps its name for stored lines', W.check('M25'), 'Not on Elliman');
check('a refusal for the person\'s role has one plain sentence', [W.REFUSED, W.refused({ message: 'not allowed' }), W.refused(new Error('Only the owner, admins and ops managers can change a listing\'s details.')),
  W.refused({ message: 'new row violates row-level security policy', status: 403 }), W.refused({ message: 'conflict' }), W.refused(null)],
  ['Only the owner, admins and ops managers can change this.', true, true, true, false, false]);
check('refused(): a text that merely contains 403 is not a refusal; a 403 status, code 42501 and "permission denied" are',
  [W.refused({ message: 'Listing 4031 not found' }), W.refused('error 403 in the feed'), W.refused({ message: 'Listing 4031 not found', status: 500 }), W.refused({ message: 'x', status: 403 }), W.refused({ message: 'x', code: '42501' }), W.refused(new Error('permission denied for table properties'))],
  [false, false, false, true, true, true]);
check('the plain refusal never says DE or helper', W.BANNED.some(b => b.test(W.REFUSED)), false);
check('Elliman words the job page writes need no swap', ['Change it in Elliman first', 'Typed here until Elliman or Asana has it', 'Building: Pets set to No'].map(t => W.plain(t) === t), [true, true, true]);
check('the fact badge DE reads as Elliman', W.plain('DE says $2,250,000'), 'Elliman says $2,250,000');
check('the stored stage Live reads Active where it stands as the stage', [W.plain('Live'), W.plain(' Live '), W.plain('Sale · Live'), W.plain('Live · NYC'), W.plain('the listing is Live.'), W.plain('went back to Live on 8 May'),
  W.plain('still says Live'), W.plain('once Live: the price'), W.plain('Elliman shows it Live'), W.plain('Prep, Live, Accepted offer')],
  ['Active', ' Active ', 'Sale · Active', 'Active · NYC', 'the listing is Active.', 'went back to Active on 8 May', 'still says Active', 'once Active: the price', 'Elliman shows it Active', 'Prep, Active, Accepted offer']);
check('Live stays as written inside names, tasks and facts', ['Final Review before Go-Live', 'Go Live', 'Live-in superintendent', 'Live-in Super', '12 Live Oak Ln', 'Sale · Live Oak', 'moved to Live Oak', 'Delivery', 'Live Oak', 'Website live'].map(t => W.plain(t) === t), Array(10).fill(true));
check('every Live pattern in the swaps has a BANNED twin, so tidy acts on it', ['Live', 'Sale · Live', 'Live · NYC', 'is Live', 'Prep, Live'].map(t => W.BANNED.some(b => b.test(t))), [true, true, true, true, true]);
check('Le Rêve has its accent wherever it is read, and a folder\'s path keeps its own spelling', ['Le Reve', 'Go through finishes for Le Reve', 'Le Reve\'s units', 'Le Rêve', 'GVC - Florida/New Development/3 - Le Reve', 'In Drive: 3 - Le Reve', 'Le Reve/2 - Marketing', 'le-reve'].map(W.plain),
  ['Le Rêve', 'Go through finishes for Le Rêve', 'Le Rêve\'s units', 'Le Rêve', 'GVC - Florida/New Development/3 - Le Reve', 'In Drive: 3 - Le Reve', 'Le Reve/2 - Marketing', 'le-reve']);
check('the page\'s tidy acts on the plain spelling, and never on the right one or on a path', ['Le Reve', 'Le Rêve', '3 - Le Reve', '', null].map(t => W.BANNED.some(b => b.test(t))), [true, false, false, false, false]);
check('a name that is missing is an empty text, never "undefined"', [W.named(null), W.named(undefined), W.named('')], ['', '', '']);
check('plain Live twice is the same', W.plain(W.plain('Sale · Live')), 'Sale · Active');
check('markets', [MK.CODES, MK.byState('ny').code, MK.signage('NYC'), MK.signage('NJ'), MK.houses('FL'), MK.deck('FL'), MK.name('NJ'), MK.get('XX')],
  [['NYC', 'NJ', 'FL'], 'NYC', false, true, true, 'nj', 'New Jersey', null]);
check('byState takes the full names ND Pipeline uses, in any case, and nothing else', [MK.byState('New York').code, MK.byState('New Jersey').code, MK.byState('florida').code, MK.byState(' FL ').code, MK.byState('Colorado'), MK.byState('Multiple'), MK.byState(''), MK.byState(null)],
  ['NYC', 'NJ', 'FL', 'FL', null, null, null, null]);
check('StreetEasy links: New York City only', [MK.hasStreetEasy('NYC'), MK.hasStreetEasy('NJ'), MK.hasStreetEasy('FL'), MK.hasStreetEasy('XX'), MK.hasStreetEasy()], [true, false, false, false, false]);
check('what a new development usually is there: a house in New Jersey, a building in Florida, none in New York', [MK.usualDev('NJ'), MK.usualDev('FL'), MK.usualDev('NYC'), MK.usualDev('XX')], ['house', 'building', null, null]);
check('coming to market nearby: New Jersey and Florida only', [MK.comingUp('NYC'), MK.comingUp('NJ'), MK.comingUp('FL'), MK.comingUp('XX'), MK.comingUp()], [false, true, true, false, false]);
check('a calendar event\'s kind in words', [W.kind('listing_showing'), W.kind('buyer_showing'), W.kind('open_house'), W.kind('other_work'), W.kind('nope')],
  ['Showing', 'Buyer-side showing', 'Open house', 'Other work', 'Other work']);
check('a stage with no steps, and Claude turning a question down, are rewritten on the page too (a swap needs its BANNED twin)', ['Not tracked yet', 'Claude turned the question down (429: x); nothing asks again until tomorrow'].map(t => [W.BANNED.some(b => b.test(t)), W.BANNED.some(b => b.test(W.plain(t)))]), [[true, false], [true, false]]);
check('a development with no phase begun isn\'t said to have no steps', W.plain('Not tracked yet'), 'No phase set yet');
check('no kind word says DE or helper', Object.values(W.KINDS).some(t => W.BANNED.some(b => b.test(t))), false);
check('market time zones: all three are New York\'s today, shown as ET', [MK.timeZone('NYC'), MK.timeZone('NJ'), MK.timeZone('FL'), MK.zoneLabel('FL'), MK.timeZone('XX')],
  ['America/New_York', 'America/New_York', 'America/New_York', 'ET', 'America/New_York']);

check('a calendar title: as typed, but for DE', ['KC - Showing [DE - John]', '[DE]', 'DEMO at Adele\'s, the helper', null].map(W.title), ['KC - Showing [Elliman - John]', '[Elliman]', 'DEMO at Adele\'s, the helper', '']);

/* data-words="raw" (stage 10): what the team typed is left as written, and tidy() still rewrites the rest. This needs a
   real DOM, so it runs in the browser engine the other page tests use (no page is served: the script is added to a blank one). */
(async () => {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<body><p id="plain">DE says hello</p><p id="rawp" data-words="raw">[DE - John] the helper <b id="rawb">DE inside</b> <i id="rawt" title="DE hover">x</i></p>' +
    '<p id="plainTitle" title="DE hover">y</p><div id="host"></div><div id="rawhost" data-words="raw"></div></body>');
  await page.addScriptTag({ path: require('path').join(__dirname, '..', 'assets', 'js', 'words.js') });
  await page.evaluate(() => GVC_WORDS.tidy(document.body));
  const text = id => page.$eval('#' + id, e => e.textContent);
  const attr = id => page.$eval('#' + id, e => e.getAttribute('title'));
  check('raw: the page\'s own words are rewritten', await text('plain'), 'Elliman says hello');
  check('raw: an element marked raw and everything in it stays as written', [await text('rawp'), await text('rawb')], ['[DE - John] the helper DE inside x', 'DE inside']);
  check('raw: a hover title inside raw stays; one outside is rewritten', [await attr('rawt'), await attr('plainTitle')], ['DE hover', 'Elliman hover']);
  // the observer: a node handed to it inside a raw element (added, or a text change) is skipped; the same outside is rewritten
  await page.evaluate(() => {
    const r = document.getElementById('rawhost'), h = document.getElementById('host');
    const a = document.createElement('span'); a.id = 'rawadd'; a.textContent = 'DE new in raw'; r.appendChild(a);
    const b = document.createElement('span'); b.id = 'plainadd'; b.textContent = 'DE new outside'; h.appendChild(b);
    document.getElementById('rawb').firstChild.nodeValue = 'DE edited in raw';
    const t = document.createElement('span'); t.id = 'rawdeep'; t.innerHTML = '<em>DE deep</em>'; r.appendChild(t);
  });
  await page.waitForTimeout(200);
  check('raw: the observer leaves what is added inside raw, and a text edit inside it', [await text('rawadd'), await text('rawb'), await text('rawdeep')], ['DE new in raw', 'DE edited in raw', 'DE deep']);
  check('raw: the observer still rewrites what is added outside it', await text('plainadd'), 'Elliman new outside');
  // a stage chip is a text that is the one word; a street called Live Oak is not
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<span id="chip">Live</span><span id="street">12 Live Oak Ln</span><span id="rawchip" data-raw>Live</span><span id="tl">Final Review before Go-Live</span>');
    GVC_WORDS.tidy(document.body);
  });
  check('a page\'s tidy rewrites a Live chip and leaves a street, a task name and typed text', [await text('chip'), await text('street'), await text('rawchip'), await text('tl')], ['Active', '12 Live Oak Ln', 'Live', 'Final Review before Go-Live']);
  await browser.close();
  console.log('\n' + pass + ' passed' + (fail ? ', ' + fail + ' failed' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  FAIL ' + (e.stack || e)); process.exit(1); });
