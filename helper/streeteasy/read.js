/* ============================================================
   STREETEASY READ — reads one StreetEasy listing page as an ordinary visitor
   (stage 11, decision 55). It only reads: nothing here writes anywhere.

     classify({ status, error, html }) → { blocked } | { gone } | { couldNotLoad } | parse(html)
     parse(html) → { beds, baths, halfBaths, status, activity } | { blocked } | { gone }
     bathsTotal({ baths, halfBaths }) → full + half / 2
     readPages(urls, { pause, onPage, timeout }) → { pages: [{ url, status, result, html }], stopped }

   The bot-check rules (plan, "The bot-check rules"): the helper's own
   Chromium with its normal settings, no stealth, no proxy, no borrowed
   sign-in, no CAPTCHA solving, one page at a time with a 30-60 s pause, and
   the first bot check stops the whole run. A URL is never retried. A gone
   page (404) and a page that could not load (timeout, 5xx, no connection)
   are recorded and the run goes on; neither is ever called a robot check.
   A 200 page with no listing data stops the run too, as 'unreadable page'
   (it may be a redesign, not a robot check, and is never called one).
   ============================================================ */
'use strict';

const CHALLENGE = [
  [/px-captcha/i, 'challenge'],
  [/press\s*(?:&amp;|&)\s*hold/i, 'challenge'],
  [/access to this page has been denied/i, 'challenge'],
  [/verify (?:that )?you are (?:a )?human/i, 'challenge'],
  [/perimeterx|_pxAppId|captcha\.px-cdn/i, 'challenge'],
  [/cf-challenge|challenge-platform|cf_chl_/i, 'challenge']
];
const GONE = /(?:this listing is )?no longer (?:available|on the market)|page (?:not found|doesn['’]t exist)/i;

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

function bathsTotal(r) {
  if (!r || r.baths === null || r.baths === undefined) return null;
  return Number(r.baths) + (Number(r.halfBaths) || 0) / 2;
}

/* "1.5 baths" means one full and one half; "2 baths" two full */
function splitBaths(total) {
  if (total === null) return { baths: null, halfBaths: null };
  const full = Math.floor(total);
  return { baths: full, halfBaths: total - full >= 0.5 ? 1 : 0 };
}

function textOf(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

/* JSON-LD blocks: an Apartment / Residence / Offer with numberOfRooms, numberOfBedrooms, numberOfBathroomsTotal */
function fromJsonLd(html) {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  const found = [];
  while ((m = re.exec(html))) {
    let data;
    try { data = JSON.parse(m[1]); } catch (e) { continue; }
    (function walk(x) {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      const beds = num(x.numberOfBedrooms);
      const total = num(x.numberOfBathroomsTotal);
      const full = num(x.numberOfFullBathrooms), half = num(x.numberOfPartialBathrooms);
      if (beds !== null || total !== null || full !== null) {
        found.push(full !== null ? { beds, baths: full, halfBaths: half || 0 } : Object.assign({ beds }, splitBaths(total)));
      }
      Object.keys(x).forEach(k => walk(x[k]));
    })(data);
  }
  return found.find(f => f.beds !== null && f.baths !== null) || null;
}

/* the visible "2 beds · 1.5 baths" (or "Studio") */
function fromText(text) {
  const studio = /\bstudio\b/i.test(text.slice(0, 4000));
  const b = /(\d+(?:\.\d+)?)\s*(?:beds?|bedrooms?|br)\b/i.exec(text);
  const ba = /(\d+(?:\.\d+)?)\s*(?:baths?|bathrooms?|ba)\b/i.exec(text);
  const beds = b ? num(b[1]) : (studio ? 0 : null);
  if (beds === null || !ba) return null;
  return Object.assign({ beds }, splitBaths(num(ba[1])));
}

/* views or saves, when the public page shows them (decision 70's correction) */
function activityOf(text) {
  const out = {};
  const saves = /(\d[\d,]*)\s+(?:people\s+)?(?:saved|saves)\b/i.exec(text);
  const views = /(\d[\d,]*)\s+(?:people\s+)?(?:viewed|views)\b/i.exec(text);
  if (saves) out.saves = Number(saves[1].replace(/,/g, ''));
  if (views) out.views = Number(views[1].replace(/,/g, ''));
  return Object.keys(out).length ? out : null;
}

function statusOf(text) {
  const m = /\b(in contract|contract signed|sold|rented|off market|no longer available|active|for sale|for rent)\b/i.exec(text);
  return m ? m[1].toLowerCase() : null;
}

function parse(html) {
  const raw = String(html || '');
  for (const [re, why] of CHALLENGE) if (re.test(raw)) return { blocked: why, sign: String(re) };
  const text = textOf(raw);
  const facts = fromJsonLd(raw) || fromText(text);
  if (!facts) {
    if (GONE.test(text)) return { gone: true };
    return { blocked: 'unreadable page' };
  }
  return Object.assign(facts, { status: statusOf(text), activity: activityOf(text) });
}

function classify(r) {
  const status = r && r.status;
  if (r && r.error) return { couldNotLoad: String(r.error).slice(0, 200) };
  if (status === 403 || status === 429) {
    // StreetEasy serves its "Press & Hold" page with a 403: name it as the challenge it is
    const p = parse(r && r.html);
    return p.blocked === 'challenge' ? Object.assign(p, { httpStatus: status }) : { blocked: '403/429', httpStatus: status };
  }
  if (status === 404 || status === 410) return { gone: true };
  if (status >= 500) return { couldNotLoad: 'HTTP ' + status };
  const p = parse(r && r.html);
  return p;
}

function wait(ms) { return new Promise(res => setTimeout(res, ms)); }
function pauseMs() { return 30000 + Math.floor(Math.random() * 30001); }

async function readPages(urls, opts) {
  opts = opts || {};
  require('../config.js');   // points Playwright at the helper's own Chromium (as de/capture.js)
  const { chromium } = require('playwright');
  const pause = opts.pause || pauseMs;
  const out = { pages: [], stopped: null };
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    for (let i = 0; i < urls.length; i++) {
      if (i) await wait(pause());
      const url = urls[i];
      let r;
      try {
        const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: opts.timeout || 45000 });
        try { await page.waitForLoadState('networkidle', { timeout: 10000 }); } catch (e) { /* busy page: read what's there */ }
        r = { status: resp ? resp.status() : null, html: await page.content() };
      } catch (e) {
        r = { error: e.message };
      }
      const result = classify(r);
      const entry = { url, status: r.status || null, result, html: r.html || null };
      if (opts.onPage) await opts.onPage(entry, page);
      out.pages.push(entry);
      if (result.blocked) { out.stopped = { url, why: result.blocked }; break; }
    }
  } finally {
    await browser.close();
  }
  return out;
}

module.exports = { parse, classify, bathsTotal, readPages, CHALLENGE };
