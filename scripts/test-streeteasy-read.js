/* ============================================================
   Tests for the StreetEasy reader (helper/streeteasy/read.js, stage 11, decision 55):
   parse() and classify() on made-up saved pages (helper/fixtures/synthetic/streeteasy/),
   never a real StreetEasy page or address (the repo is public). No browser, no network.

   Plain Node:  node scripts/test-streeteasy-read.js
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
globalThis.fetch = async () => { throw new Error('a real fetch was made'); };
const SE = require('../helper/streeteasy/read.js');

const FIX = path.join(__dirname, '..', 'helper', 'fixtures', 'synthetic', 'streeteasy');
const page = f => fs.readFileSync(path.join(FIX, f), 'utf8');

let pass = 0;
const failures = [];
function check(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++; else failures.push(name + '\n   got  ' + a + '\n   want ' + b);
}

/* a listing page: structured data first */
const l = SE.parse(page('listing.html'));
check('listing: beds', l.beds, 2);
check('listing: 1.5 baths is one full and one half', [l.baths, l.halfBaths], [1, 1]);
check('listing: total', SE.bathsTotal(l), 1.5);
check('listing: status', l.status, 'active');
check('listing: activity numbers when the page shows them', l.activity, { saves: 42 });

/* no structured data: the visible text, a studio is 0 beds */
const s = SE.parse(page('studio-text.html'));
check('studio: 0 beds', s.beds, 0);
check('studio: 1 bath', [s.baths, s.halfBaths], [1, 0]);
check('studio: in contract', s.status, 'in contract');
check('studio: no activity', s.activity, null);

/* bot checks: each sign stops the run */
check('challenge page is blocked', SE.parse(page('challenge.html')).blocked, 'challenge');
['<div id="px-captcha">', 'Press &amp; Hold', 'Access to this page has been denied', 'Please verify you are a human',
 '<script src="https://captcha.px-cdn.net/x.js"></script>', '<form id="cf-challenge">']
  .forEach(sign => check('challenge sign ' + sign, SE.parse('<html><body>' + sign + '</body></html>').blocked, 'challenge'));

/* gone, and a page with no listing data */
check('gone page', SE.parse(page('gone.html')), { gone: true });
check('page with no listing data is unreadable, never called a robot check', SE.parse(page('empty.html')), { blocked: 'unreadable page' });

/* classify: the HTTP side */
check('403 is a bot check', SE.classify({ status: 403 }).blocked, '403/429');
check('a 403 carrying the challenge page is a challenge', SE.classify({ status: 403, html: page('challenge.html') }).blocked, 'challenge');
check('429 is a bot check', SE.classify({ status: 429 }).blocked, '403/429');
check('404 is gone', SE.classify({ status: 404 }), { gone: true });
check('a 5xx could not load (no stop)', SE.classify({ status: 503 }), { couldNotLoad: 'HTTP 503' });
check('a timeout could not load (no stop)', !!SE.classify({ error: 'Timeout 45000ms exceeded' }).couldNotLoad, true);
check('a 200 page is parsed', SE.classify({ status: 200, html: page('listing.html') }).beds, 2);

/* bathsTotal */
check('bathsTotal 2 + 1 half', SE.bathsTotal({ baths: 2, halfBaths: 1 }), 2.5);
check('bathsTotal no half', SE.bathsTotal({ baths: 1 }), 1);
check('bathsTotal unknown', SE.bathsTotal({ baths: null }), null);

failures.forEach(f => console.log('FAIL ' + f));
console.log(pass + ' passed, ' + failures.length + ' failed');
process.exit(failures.length ? 1 : 0);
