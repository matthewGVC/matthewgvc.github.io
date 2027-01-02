/* ============================================================
   The site screen (assets/js/site-board.js, assets/css/site.css, workspace/site/), plan R1b section 2c.

     BASE=http://localhost:8096 node scripts/test-site-board.js   (python -m http.server 8096 --bind localhost from the repo)
     SHOTS=<dir>  also saves site-board-phone.png and site-board-desktop.png from the real page

   Part one is pure (no browser): the buckets, the 30-day cut-off, parents hidden, the undated and older counts, the order of
   the houses, the sentence in each of its forms, the wording of days. Part two draws the screen on fixture data (made-up
   house and task names only, the repo is public): the headings for one state and for several, the no-schedule line, the
   foot, a failed read, a phone width with no sideways scroll, the real page's head and scripts, and that no word "Asana"
   (or a gid, or "helper") is on screen.
   ============================================================ */
'use strict';

const { chromium } = require('playwright');
const S = require('../assets/js/site-board.js');
const BASE = process.env.BASE || 'http://localhost:8080';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

// 10:00 in New York on Thu, Dec 17, 2026
const NOW = Date.parse('2026-12-17T15:00:00Z');
const TODAY = '2026-12-17';
const off = n => { const d = new Date(Date.UTC(2026, 11, 17 + n)); return d.toISOString().slice(0, 10); };
const at = (n, h) => off(n) + 'T' + (h || '16:00:00') + 'Z';
const t = (name, over) => Object.assign({ name, section: 'Framing', parent: false, startOn: null, dueOn: null, completed: false, completedAt: null, milestone: false }, over || {});

// one house with everything: late (incl. the 30-day edge), older, undated, next (incl. the 14-day edge), done, a parent, a milestone
const ONE = { slug: 'test-one', label: '10 Test Lane', market: 'NJ', town: 'Madeup Town', tasks: [
  t('Framing phase', { parent: true, dueOn: off(-2) }),                       // a heading: never listed, never counted
  t('Rough plumbing', { dueOn: off(-3), section: 'Plumbing' }),                // 3 days late
  t('Footings poured', { dueOn: off(-16) }),                                   // 16 days late
  t('Lath', { dueOn: off(-30) }),                                              // 30 days: still late
  t('Old punch item', { dueOn: off(-31) }),                                    // 31 days: older
  t('Older two', { dueOn: off(-90) }), t('Older three', { dueOn: off(-200), parent: false }),
  t('Orphan note', { dueOn: null }), t('Orphan two', { dueOn: null }),         // undated
  t('Hidden heading undated', { parent: true }),
  t('Today job', { dueOn: off(0) }),
  t('Insulation', { dueOn: off(5), milestone: true, section: 'Interior' }),
  t('Drywall', { dueOn: off(14) }),                                            // 14 days: in
  t('Paint', { dueOn: off(15) }),                                              // 15 days: out
  t('Done a', { completed: true, completedAt: at(0), dueOn: off(-9) }), t('Done b', { completed: true, completedAt: at(-1) }),
  t('Done c', { completed: true, completedAt: at(-2) }), t('Done d', { completed: true, completedAt: at(-3) }),
  t('Done e', { completed: true, completedAt: at(-4) }), t('Done f', { completed: true, completedAt: at(-7) }),   // 6 inside the week
  t('Done g', { completed: true, completedAt: at(-8) }), t('Done h', { completed: true, completedAt: null })       // outside the week, no time
] };
const QUIET = { slug: 'test-two', label: '20 Test Lane', market: 'NJ', town: '', tasks: [t('Far off', { dueOn: off(60) })] };
const LATE2 = { slug: 'test-late', label: '30 Test Lane', market: 'NJ', town: 'Otherville', tasks: [t('Slab', { dueOn: off(-1) }), t('Roof', { dueOn: off(2) })] };
const BARE1 = { slug: 'test-bare1', label: '40 Test Lane', market: 'NJ', town: '', tasks: [] };
const BARE2 = { slug: 'test-bare2', label: '50 Test Lane', market: 'NJ', town: '', tasks: [] };
const FL = { slug: 'test-fl', label: 'Palm Test', market: 'FL', town: 'Beachtown', tasks: [t('Pour', { dueOn: off(-4) })] };

(async () => {
  // ---------- pure ----------
  const gone = S.house(Object.assign({}, LATE2, { gone: true }), TODAY);
  check('its Asana project was deleted: nothing is late, what was ahead still is (P2-9)', [S.house(LATE2, TODAY).lateCount, gone.lateCount, gone.late.length, gone.next.map(x => x.name)], [1, 0, 0, ['Roof']]);
  const h = S.house(ONE, TODAY);
  check('late: 3, the least late first, the 30-day edge in, 31 days out', h.late.map(x => [x.name, x.daysLate]), [['Rough plumbing', 3], ['Footings poured', 16], ['Lath', 30]]);
  check('older: 2 beyond 30 days plus the 31st (3), unticked', [h.older.map(x => x.name), h.lateCount], [['Old punch item', 'Older two', 'Older three'], 6]);
  const maybe = S.house({ slug: 's', label: 'l', tasks: [t('Drone video (if applicable)', { dueOn: off(-3) }), t('Site video (If Applicable)', { dueOn: off(3) }), t(' ', { dueOn: off(-3) }), t('Trim', { dueOn: off(9) })] }, TODAY);
  check('a step that may not apply is never late and never next; a row with no name is left out', [maybe.lateCount, maybe.next.map(x => x.name), maybe.upcoming.name, maybe.undated], [0, ['Trim'], 'Trim', 0]);
  check('a day in another year says its year', [S.lateWords('2025-12-10', TODAY), S.dayWord('2027-01-04', TODAY)], ['due Dec 10, 2025, 53 weeks late', 'Mon, Jan 4, 2027']);
  check('undated: the unticked with no due date (parents never counted)', h.undated, 2);
  check('next: today to 14 days out in date order, 15 days out left off, a milestone marked', h.next.map(x => [x.name, x.milestone]), [['Today job', false], ['Insulation', true], ['Drywall', false]]);
  check('done: ticked in the last 7 days, newest first, at most 3, the rest counted; 8 days ago and no time left out', [h.done.map(x => x.name), h.doneMore], [['Done a', 'Done b', 'Done c'], 3]);
  check('a parent task is never in any bucket', [].concat(h.late, h.next, h.done).some(x => /phase|heading/i.test(x.name)), false);
  check('the next thing due, however far off', S.house(QUIET, TODAY).upcoming.name, 'Far off');
  check('a house with nothing in any bucket', (q => [q.late.length, q.next.length, q.done.length, q.older.length, q.undated])(S.house(QUIET, TODAY)), [0, 0, 0, 0, 0]);
  check('a house with no tasks has no schedule', S.house(BARE1, TODAY).hasSchedule, false);
  check('New York day: 11 pm Dec 17 is the 17th, 8 pm UTC on the 17th too; 03:00 UTC on the 18th is still the 17th', [S.nyDay(Date.parse('2026-12-18T04:00:00Z')), S.nyDay(Date.parse('2026-12-18T05:30:00Z'))], ['2026-12-17', '2026-12-18']);
  const doneAt = iso => S.house({ slug: 's', label: 'l', tasks: [t('x', { completed: true, completedAt: iso })] }, TODAY).done.length;
  check('done is counted by the New York day of completedAt: 03:00 UTC on the 17th is the 16th (in); 03:00 UTC on the 10th is the 9th, 8 days back (out)', [doneAt('2026-12-17T03:00:00Z'), doneAt('2026-12-10T03:00:00Z'), doneAt('2026-12-10T12:00:00Z')], [1, 0, 1]);

  // a date that does not parse is no date and never throws; a bare completedAt date is that calendar day (not UTC midnight shifted back)
  const odd = (over) => { try { const q = S.house({ slug: 's', label: 'l', tasks: [t('x', over)] }, TODAY); return [q.done.length, q.late.length, q.next.length, q.undated, q.older.length]; } catch (e) { return 'threw ' + e.message; } };
  check('an unparsable completedAt is not done and does not throw (also an empty one and a number)', [odd({ completed: true, completedAt: 'not a date' }), odd({ completed: true, completedAt: '2026-13-45' }), odd({ completed: true, completedAt: '' }), odd({ completed: true, completedAt: {} })], [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]);
  check('an unparsable dueOn is no date: counted as undated, never late or next, never a throw (a day not on the calendar too)', [odd({ dueOn: 'soon' }), odd({ dueOn: '2026-02-31' }), odd({ dueOn: '2026-13-01' }), odd({ dueOn: 'x', completed: true, completedAt: at(0) })], [[0, 0, 0, 1, 0], [0, 0, 0, 1, 0], [0, 0, 0, 1, 0], [1, 0, 0, 0, 0]]);
  check('nyDay of an invalid moment is null, not a throw', [S.nyDay(NaN), S.nyDay('garbage')], [null, null]);
  const doneOnOf = iso => S.house({ slug: 's', label: 'l', tasks: [t('x', { completed: true, completedAt: iso })] }, TODAY).done.map(x => x.doneOn);
  check('a bare completedAt date is that calendar day: the 17th is the 17th (today), the 10th is 7 days back and in, the 9th is out', [doneOnOf('2026-12-17'), doneOnOf('2026-12-10'), doneOnOf('2026-12-09')], [['2026-12-17'], ['2026-12-10'], []]);

  const ONEOLD = { slug: 'o', label: '80 Test Lane', market: 'NJ', town: '', tasks: [t('Old', { dueOn: off(-40) }), t('Undated one', { dueOn: null }), t('Soon', { dueOn: off(1) })] };
  const foot = (devs, readAt, now) => (S.render({ read_at: readAt, developments: devs }, { today: TODAY, now: now === undefined ? NOW : now }).html.match(/<p class="st-foot">(.*?)<\/p>/) || [])[1];
  check('the foot line wording: singular and plural', [foot([ONEOLD], null), foot([ONE], null)], ['1 item has no date.', '2 items have no date.']);
  const oldFold = devs => (S.render({ read_at: null, developments: devs }, { today: TODAY, now: NOW }).html.match(/<summary>(.*?)<i /) || [])[1];   // the build's own summary has a class
  check('the older ones fold under Late, singular and plural, and a house with only older ones is late', [oldFold([ONEOLD]), oldFold([ONE]), S.sentence(S.plan([ONEOLD], TODAY), TODAY)], ['1 over 4 weeks late', '3 over 4 weeks late', '1 thing is late at 80 Test Lane. Next: Soon at 80 Test Lane, tomorrow.']);
  check('with no schedule anywhere the page says so once, at the top', (S.render({ read_at: null, developments: [] }, { today: TODAY, now: NOW }).html.match(/schedule/gi) || []).length, 1);
  const readLine = (readAt, now) => (S.render({ read_at: readAt, developments: [ONEOLD] }, { today: TODAY, now }).html.match(/<footer class="st-end"><p>(.*?)<\/p>/) || [])[1];
  check('the read line: inside 24 hours is plain; over 24 hours adds "Out of date." in the late colour class; exactly 24 hours is not over; no time says not read yet',
    [readLine('2026-12-16T15:30:00Z', NOW), readLine('2026-12-16T14:59:00Z', NOW), readLine('2026-12-16T15:00:00Z', NOW), readLine('2026-12-17T20:20:00Z', NOW), readLine(null, NOW)],
    ['Schedule updated Wed, Dec 16, 10:30 am', 'Schedule updated Wed, Dec 16, 9:59 am. <span class="st-stale">Out of date.</span>', 'Schedule updated Wed, Dec 16, 10:00 am', 'Schedule updated Thu, Dec 17, 3:20 pm', 'The schedule isn\'t in yet']);

  const P1 = S.plan([ONE, QUIET, BARE1, BARE2], TODAY);
  check('houses: a late one first, then by next due, the no-schedule ones apart', [P1.houses.map(x => x.label), P1.bare.map(x => x.label)], [['10 Test Lane', '20 Test Lane'], ['40 Test Lane', '50 Test Lane']]);
  check('sentence, one house late', S.sentence(P1, TODAY), '6 things are late at 10 Test Lane. Next: Today job at 10 Test Lane, today.');
  const P2 = S.plan([QUIET, LATE2, ONE], TODAY);
  check('sentence, several houses late', S.sentence(P2, TODAY), '7 things are late across 2 builds. Next: Today job at 10 Test Lane, today.');
  check('order: both late houses before the quiet one, the one whose next date is sooner first', P2.houses.map(x => x.label), ['10 Test Lane', '30 Test Lane', '20 Test Lane']);
  const P3 = S.plan([QUIET, { slug: 'x', label: '60 Test Lane', market: 'NJ', tasks: [t('Frame', { dueOn: off(5) })] }], TODAY);
  check('sentence, nothing late', S.sentence(P3, TODAY), 'Nothing is late. Next: Frame at 60 Test Lane, ' + 'Tue, Dec 22' + '.');
  check('sentence, one late thing is singular', S.sentence(S.plan([{ slug: 'y', label: '70 Test Lane', market: 'NJ', tasks: [t('One', { dueOn: off(-1) })] }], TODAY), TODAY), '1 thing is late at 70 Test Lane.');
  check('sentence, no schedule at all', [S.sentence(S.plan([BARE1, BARE2], TODAY), TODAY), S.sentence(S.plan([], TODAY), TODAY)], ['No schedule has been entered yet.', 'No schedule has been entered yet.']);
  check('days: today, tomorrow, a weekday and date; late words singular and plural', [S.dayWord(off(0), TODAY), S.dayWord(off(1), TODAY), S.dayWord(off(5), TODAY), S.lateWords(off(-1), TODAY), S.lateWords(off(-3), TODAY)],
    ['today', 'tomorrow', 'Tue, Dec 22', 'due Dec 16, 1 day late', 'due Dec 14, 3 days late']);
  check('late words: 13 days is days; 14 on is whole weeks rounded down (14 is 2, 20 is 2, 21 is 3, 28 is 4, 30 is 4)', [13, 14, 20, 21, 28, 30].map(n => S.lateWords(off(-n), TODAY).replace(/^due [A-Z][a-z]{2} \d+, /, '')), ['13 days late', '2 weeks late', '2 weeks late', '3 weeks late', '4 weeks late', '4 weeks late']);
  check('read words are New York time', S.readWords('2026-12-17T20:20:00Z'), 'Thu, Dec 17, 3:20 pm');
  check('title: one state names it, several is Builds, the viewer\'s one state wins', [S.title(['NJ'], null), S.title(['NJ', 'FL'], null), S.title(['NJ', 'FL'], ['NJ']), S.title([], ['NJ']), S.title([], null)],
    ['New Jersey builds', 'Builds', 'New Jersey builds', 'New Jersey builds', 'Builds']);

  // ---------- the screen ----------
  const browser = await chromium.launch();
  async function open(opts) {
    const ctx = await browser.newContext(opts.phone ? { viewport: { width: 390, height: 844 } } : { viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errs = [], asked = []; let claimed = false;
    page.on('pageerror', e => errs.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    await page.route('**/rest/v1/**', r => {
      const table = new URL(r.request().url()).pathname.split('/').pop().replace(/_seen$/, '');
      const body = x => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
      asked.push(table);
      if (opts.nobody && table !== 'site_board') return body(table === 'claim_member' ? null : []);
      if (opts.first && table === 'members') return body([]);
      if (opts.first && table === 'claim_member') return setTimeout(() => { claimed = true; body({ role: 'site' }); }, 150);
      if (opts.first && table === 'site_board' && !claimed) return r.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"Not allowed."}' });
      if ((table === 'members' || table === 'my_member') && opts.whoFail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' });
      if (table === 'members' || table === 'my_member') return body([opts.member || { name: 'TJ Verdiglione', initials: 'TV', role: 'site', market: 'NJ', markets: ['NJ'] }]);
      if (table === 'site_board') {
        if (opts.fail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' });
        return body({ read_at: opts.readAt || '2026-12-17T20:20:00Z', developments: opts.devs });
      }
      return body([]);
    });
    await page.route('**/auth/v1/user', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', email: 'x@example.com' }) }));
    return { page, ctx, errs, asked };
  }
  const fixture = async (o) => {
    await o.page.goto(BASE + '/scripts/fixtures/site-board.html');
    return o.page.evaluate(now => GVC_SITE.mount(document.getElementById('siteHost'), { now }), NOW).catch(e => ({ failed: String(e) }));
  };
  const shape = page => page.evaluate(() => ({
    h1: (document.querySelector('h1') || {}).textContent,
    lead: (document.getElementById('stLead') || {}).textContent,
    states: [...document.querySelectorAll('.st-sh')].map(x => x.textContent),
    houses: [...document.querySelectorAll('.st-house')].map(x => x.querySelector('.st-hname').textContent),
    bare: [...document.querySelectorAll('.st-bare')].map(x => x.textContent),
    end: [...document.querySelectorAll('.st-end p')].map(x => x.textContent),
    text: document.body.innerText
  }));

  try {
    let o = await open({ devs: [QUIET, ONE, BARE1, BARE2, LATE2, FL] });
    const out = await fixture(o);
    const s = await shape(o.page);
    check('one state (a site lead\'s): the title, and no state heading; another state\'s house is not drawn', [s.h1, s.states, s.houses], ['New Jersey builds', [], ['10 Test Lane', '30 Test Lane', '20 Test Lane']]);
    check('the sentence on the page', s.lead, '7 things are late across 2 builds. Next: Today job at 10 Test Lane, today.');
    check('no-schedule houses are one closing line', s.bare, ['No schedule yet: 40 Test Lane, 50 Test Lane']);
    check('the foot: when it was read, whose it is (a read inside the day is not marked out of date)', s.end, ['Schedule updated Thu, Dec 17, 3:20 pm', 'Kept by James. Something wrong? Tell him.']);
    check('what the mount reports', [out.houses, out.bare, out.lateCount], [3, 2, 7]);
    const one = await o.page.evaluate(() => {
      const a = document.querySelector('.st-house[data-slug="test-one"]'), g = c => a.querySelector('.st-grp.' + c);
      const rows = c => [...g(c).querySelectorAll('.st-grp > .st-list > .st-row')].map(r => r.querySelector('.st-name').textContent.replace('Milestone: ', '') + ' | ' + r.querySelector('.st-when').textContent + ' | ' + ((r.querySelector('.st-sec') || {}).textContent || ''));
      return { head: a.querySelector('.st-hh').textContent, old: [a.querySelector('.st-old summary').textContent, a.querySelector('.st-old').open, [...g('late').querySelectorAll('.st-old .st-row .st-name')].map(x => x.textContent)], late: rows('late'), next: rows('next'), done: rows('done'), more: [a.querySelector('.st-more summary').textContent, [...a.querySelectorAll('.st-more .st-name')].map(x => x.textContent)], foot: a.querySelector('.st-foot').textContent,
        doneOneLine: [...g('done').querySelectorAll('.st-grp > .st-list > .st-row')].map(r => { const n = r.querySelector('.st-name').getBoundingClientRect(), w = r.querySelector('.st-when').getBoundingClientRect(); return Math.abs((n.top + n.bottom) / 2 - (w.top + w.bottom) / 2) < 8 && w.left > n.left; }),
        doneSec: g('done').querySelectorAll('.st-sec').length, glSize: getComputedStyle(g('late').querySelector('.st-gl')).fontSize,
        secStyle: (e => e && [getComputedStyle(e).fontSize, getComputedStyle(e).fontWeight])(a.querySelector('.st-sec')), doneStyle: [getComputedStyle(g('done').querySelector('.st-name')).fontSize, getComputedStyle(g('done').querySelector('.st-name')).fontWeight],
        nextLine: [...g('next').querySelectorAll('.st-row')].every(r => { const n = r.querySelector('.st-name').getBoundingClientRect(), w = r.querySelector('.st-when').getBoundingClientRect(); return w.left > n.left + 100 && w.top < n.bottom; }), nextName: getComputedStyle(g('next').querySelector('.st-name')).fontSize,
        diamonds: a.querySelectorAll('.st-ms').length, msRow: a.querySelector('.st-row.ms .st-name').textContent, labels: [...a.querySelectorAll('.st-gl')].map(x => x.textContent),
        lateColour: getComputedStyle(g('late').querySelector('.st-when')).color, lateBg: getComputedStyle(g('late')).backgroundColor, quiet: !!a.querySelector('.st-quiet') };
    });
    check('a build\'s line: its name, its town, what is late', one.head, '10 Test LaneMadeup Town6 late');
    check('late rows: name, due and days late, section small', one.late, ['Rough plumbing | due Dec 14, 3 days late | Plumbing', 'Footings poured | due Dec 1, 2 weeks late | Framing', 'Lath | due Nov 17, 4 weeks late | Framing']);
    check('next rows with their section; a milestone is marked and says so for a screen reader', [one.next, one.diamonds, one.msRow], [['Today job | Today | Framing', 'Insulation | Tue, Dec 22 | Interior', 'Drywall | Thu, Dec 31 | Framing'], 1, 'Milestone: Insulation']);
    check('done rows (3), the word Done dropped (the heading says it), the day right of the name, then "3 more", which opens to them', [one.done, one.more], [['Done a | today | ', 'Done b | Wed, Dec 16 | ', 'Done c | Tue, Dec 15 | '], ['3 more', ['Done d', 'Done e', 'Done f']]]);
    check('done rows: the name and the day on one line, no section', [one.doneOneLine, one.doneSec], [[true, true, true], 0]);
    check('the older late items fold under Late and open to their rows', one.old, ['3 over 4 weeks late', false, ['Old punch item', 'Older two', 'Older three']]);
    check('the muted foot line: the undated', one.foot, '2 items have no date.');
    check('group labels in order', one.labels, ['Late', 'Next two weeks', 'Done lately']);
    check('sizes: a 17px label, 15px sections, done at 15px beside next names at 18px', [one.glSize, one.secStyle, one.doneStyle, one.nextName], ['17px', ['15px', '600'], ['15px', '500'], '18px']);
    check('next: the day sits right of its name, on its line', one.nextLine, true);
    check('late is said in the alert colour, on the card\'s own ground', [one.lateColour, one.lateBg], ['rgb(140, 58, 43)', 'rgba(0, 0, 0, 0)']);
    check('only the first build is open, and it has something late; the others say what is late or next', await o.page.evaluate(() => [...document.querySelectorAll('.st-house')].map(x => [x.open, x.querySelector('.st-g').textContent])), [[true, '6 late'], [false, '1 late'], [false, 'Next: Far off, Mon, Feb 15, 2027']]);
    await o.page.focus('.st-house[data-slug="test-late"] > summary'); await o.page.keyboard.press('Enter');
    check('a folded build opens from the keyboard, and the open one stays open', await o.page.evaluate(() => [...document.querySelectorAll('.st-house')].map(x => x.open)), [true, true, false]);
    const folds = () => o.page.evaluate(() => [...document.querySelectorAll('.st-house')].map(x => x.open));
    await o.page.evaluate(() => dispatchEvent(new Event('beforeprint'))); const printing = await folds();
    await o.page.evaluate(() => dispatchEvent(new Event('afterprint')));
    check('printing opens every build, and the folded one folds again after', [printing, await folds()], [[true, true, true], [true, true, false]]);
    const q = await o.page.evaluate(() => { const a = document.querySelector('.st-house[data-slug="test-two"]'); return [a.querySelector('.st-quiet').textContent, a.querySelectorAll('.st-grp').length, !!a.querySelector('.st-foot'), !!a.querySelector('.st-town')]; });
    check('a house with nothing due says so, with no groups, no foot and no empty town', q, ['Nothing due in the next two weeks.', 0, false, false]);
    check('no button, input or link is on the screen (read-only: a build folds, and that is all)', await o.page.evaluate(() => document.querySelectorAll('.st button, .st input, .st a, .st select, .st textarea').length), 0);
    check('no word Asana, no gid, no helper', [/asana|helper/i.test(s.text), /\b\d{13,}\b/.test(s.text)], [false, false]);
    check('no page errors', o.errs, []);
    await o.ctx.close();

    // an old read: the foot says so, in the late colour
    o = await open({ devs: [ONE], readAt: '2026-12-15T20:20:00Z' });
    await fixture(o);
    check('a schedule read more than a day ago: "Out of date." follows the time, in the alert ink', await o.page.evaluate(() => [document.querySelector('.st-end p').textContent, getComputedStyle(document.querySelector('.st-stale')).color]), ['Schedule updated Tue, Dec 15, 3:20 pm. Out of date.', 'rgb(140, 58, 43)']);
    await o.ctx.close();

    // several states: the owner sees every state in the answer; each gets a heading, the title is just Builds
    o = await open({ member: { name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }, devs: [ONE, BARE1, FL] });
    await fixture(o);
    const m = await shape(o.page);
    check('several states: Builds, a heading per state in New Jersey-first order, its houses and its own no-schedule line under each', [m.h1, m.states, m.houses, m.bare],
      ['Builds', ['New Jersey', 'Florida'], ['10 Test Lane', 'Palm Test'], ['No schedule yet: 40 Test Lane']]);
    check('several states: a house sits under its own state', await o.page.evaluate(() => [...document.querySelectorAll('.st-state')].map(x => x.dataset.state + ':' + [...x.querySelectorAll('.st-hname')].map(y => y.textContent).join())), ['NJ:10 Test Lane', 'FL:Palm Test']);
    check('several states: the sentence counts every house', m.lead, '7 things are late across 2 builds. Next: Today job at 10 Test Lane, today.');
    await o.ctx.close();

    // nothing entered at all
    o = await open({ devs: [BARE1, BARE2] });
    await fixture(o);
    const e = await shape(o.page);
    check('no schedule anywhere: the sentence, the title, the closing line, no house block', [e.lead, e.h1, e.houses, e.bare], ['No schedule has been entered yet.', 'New Jersey builds', [], ['No schedule yet: 40 Test Lane, 50 Test Lane']]);
    await o.ctx.close();
    o = await open({ devs: [] });
    await fixture(o);
    check('no developments at all: still the title and the sentence', (x => [x.h1, x.lead, x.bare])(await shape(o.page)), ['New Jersey builds', 'No schedule has been entered yet.', []]);
    await o.ctx.close();

    // a failed read says so in plain words, never a blank screen
    o = await open({ fail: true, devs: [] });
    const failed = await fixture(o);
    check('a failed read: the shell\'s plain "couldn\'t load" line, nothing else drawn', [!!failed.failed, await o.page.evaluate(() => (document.querySelector('#couldntLoad b') || {}).textContent || null), await o.page.evaluate(() => document.querySelectorAll('.st-house').length)], [true, 'The builds couldn\'t load', 0]);
    await o.ctx.close();

    // who is here could not be checked: the plain "couldn't load" card, never "No schedule has been entered yet."
    o = await open({ whoFail: true, devs: [BARE1] });
    const noWho = await fixture(o);
    check('a failed check of who is here: the couldn\'t-load card, no schedule sentence, nothing else drawn', [!!noWho.failed, await o.page.evaluate(() => (document.querySelector('#couldntLoad b') || {}).textContent || null), await o.page.evaluate(() => /No schedule has been entered/.test(document.body.innerText)), await o.page.evaluate(() => document.querySelectorAll('.st-house, .st-lead').length)], [true, 'The builds couldn\'t load', false, 0]);
    await o.ctx.close();

    // his very first sign-in: his place on the list is taken first, then the builds are read
    o = await open({ first: true, devs: [BARE1] });
    const first = await fixture(o);
    check('a first sign-in draws the builds, no reload needed', [!!first.failed, (await shape(o.page)).h1], [false, 'New Jersey builds']);
    await o.ctx.close();

    // a Google account nobody invited: told so, with a way to use another, and the builds are never asked for
    o = await open({ nobody: true, devs: [BARE1] });
    await fixture(o);
    check('an account not on the list: says so, offers another, reads no builds', [await o.page.textContent('#notListed b'), await o.page.textContent('#notListed button'), o.asked.includes('site_board')], ['This Google account isn\'t on the list', 'Use another account', false]);
    // the button waits for the server, and says so when it couldn't be told
    await o.page.evaluate(() => { GVC_PROPS.leave = () => { window.left = (window.left || 0) + 1; return new Promise(() => {}); }; });
    await o.page.dblclick('#notListed button'); check('Use another account: pressed once, it waits', await o.page.evaluate(() => [window.left, document.querySelector('#notListed button').disabled, document.querySelector('#notListed button').textContent]), [1, true, 'Signing out…']);
    await o.ctx.close();

    // the phone: 390 wide, nothing past the edge
    o = await open({ phone: true, devs: [QUIET, ONE, BARE1, LATE2, { slug: 'long', label: 'A Very Long Madeup House Name That Keeps Going Past Any Sensible Width Ave', market: 'NJ', town: 'Averyveryverylongmadeuptownnamewithoutspaces', tasks: [t('An unbroken task name written without any spaces at all to try the wrapping', { dueOn: off(-2), section: 'Averyveryverylongsectionnamewithoutspaces' })] }] });
    await fixture(o);
    const ph = await o.page.evaluate(() => ({ sideways: document.documentElement.scrollWidth > window.innerWidth, over: [...document.querySelectorAll('.st *')].filter(x => x.getBoundingClientRect().right > window.innerWidth + 0.5).length,
      title: parseFloat(getComputedStyle(document.querySelector('.st-lead')).fontSize), name: parseFloat(getComputedStyle(document.querySelector('.st-name')).fontSize) }));
    check('phone: no sideways scroll and nothing past the right edge, even with long unbroken names', [ph.sideways, ph.over], [false, 0]);
    check('phone: big type (the sentence at least 20px, task names at least 17px)', [ph.title >= 20, ph.name >= 17], [true, true]);
    check('no page errors (phone)', o.errs, []);
    await o.ctx.close();

    // nothing late anywhere: the build whose next step is soonest is the open one
    o = await open({ devs: [QUIET, { slug: 'soon', label: '60 Test Lane', market: 'NJ', town: '', tasks: [t('Frame', { dueOn: off(5) })] }] });
    await fixture(o);
    check('nothing late: the build with the soonest step is open', await o.page.evaluate(() => [...document.querySelectorAll('.st-house')].map(x => [x.dataset.slug, x.open, x.querySelector('.st-g').textContent])), [['soon', true, 'Next: Frame, Tue, Dec 22'], ['test-two', false, 'Next: Far off, Mon, Feb 15, 2027']]);
    await o.ctx.close();

    // the real page: its head and script order, the shell around it, the screen inside
    for (const view of [{ name: 'phone', w: 390, h: 844 }, { name: 'desktop', w: 1280, h: 900 }]) {
      o = await open({ phone: view.name === 'phone', devs: [ONE, QUIET, LATE2, BARE1, BARE2] });
      await o.page.setViewportSize({ width: view.w, height: view.h });
      await o.page.addInitScript(n => { const D = Date; window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [n])); } static now() { return n; } }; }, NOW);
      await o.page.goto(BASE + '/workspace/site/');
      await o.page.waitForSelector('.st-house');
      const r = await o.page.evaluate(() => ({ h1: document.querySelector('.st h1').textContent, path: location.pathname, sideways: document.documentElement.scrollWidth > window.innerWidth,
        col: Math.round(document.querySelector('.st').getBoundingClientRect().width), colLeft: Math.round(document.querySelector('.st').getBoundingClientRect().left), text: document.body.innerText }));
      check('the real page (' + view.name + '): the screen drew inside the shell, the address stayed, no sideways scroll', [r.h1, r.path, r.sideways], ['New Jersey builds', '/workspace/site/', false]);
      check('the real page (' + view.name + '): no word Asana or helper on screen', /asana|helper/i.test(r.text), false);
      if (view.name === 'desktop') check('the real page (desktop): a centred column, not a stretched one', [r.col <= 640, r.colLeft > 40], [true, true]);
      check('the real page (' + view.name + '): a site lead\'s page asks for himself and his builds, and nothing else', o.asked.filter(x => !['members', 'my_member', 'claim_member', 'site_board'].includes(x)), []);
      if (view.name === 'phone') {
        const top = await o.page.evaluate(() => [getComputedStyle(document.querySelector('.brand')).display, getComputedStyle(document.querySelector('.nav')).display, document.querySelector('.top').getBoundingClientRect().height, getComputedStyle(document.querySelector('.top')).borderBottomWidth]);
        check('phone: the workspace\'s new top, his account alone in it, no tabs', top, ['none', 'none', 48, '0px']);
        await o.page.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await o.page.waitForTimeout(100);
        check('phone: text at twice its size, no sideways scroll', await o.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await o.page.evaluate(() => { document.documentElement.style.fontSize = ''; });
        await o.page.click('#wsMe'); await o.page.waitForSelector('#wsMenu .sh-top');
        check('phone: his account slides up, with a way out and Sign out', await o.page.evaluate(() => [!!document.querySelector('#wsMenu .sh-x'), /Sign out/.test(document.querySelector('#wsMenu').innerText)]), [true, true]);
        await o.page.keyboard.press('Escape');
      }
      check('the real page (' + view.name + '): no page errors', o.errs, []);
      if (process.env.SHOTS) await o.page.screenshot({ path: process.env.SHOTS + '/site-board-' + view.name + '.png', fullPage: true });
      await o.ctx.close();
    }
  } finally {
    await browser.close();
  }
  if (failures.length) { console.error('FAIL ' + failures.length + '\n  ' + failures.join('\n  ')); process.exit(1); }
  console.log('ok ' + pass + ' checks');
})().catch(e => { console.error(e); process.exit(1); });
