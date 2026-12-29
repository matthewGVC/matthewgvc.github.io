/* ============================================================
   DE PAGE FACTS — monthly tax, maintenance / common charges, lot size, year
   built and MLS id, read from a live listing's public DE page (plan D47, S20).
   DE's feed doesn't carry them. They come in at DE's rank (apply.js).

     parsePageFacts(text, propertyType) → { taxesMonthly?, maintenance? | commonCharges?, lotSize?, yearBuilt?, mlsId? }
       subject listing only (cut as the courtesy check cuts it). Co-op / Condop
       maintenance is `maintenance`; any other known type is `commonCharges`; with
       no property type neither is read (which one it is can't be told).
       Money is a number per month; lotSize is DE's own words ("0.35 acres").
     homeTypeOf(text) → 'Townhouse' | 'Single family' | 'Co-op' | 'Condop' | 'Condo' | null, the type in the page's DETAILS
       block only (a description's "townhouse-style" says nothing). Kept in the snapshot as de.homeType, never put in the
       listing's own facts: Asana's type is the finer one (a Condop is a Co-Op on DE). The team website uses it for a listing with none.
     needsPage(job, deRow, now) → true when the page was never read, the price
       changed since it was read, it has no type and the page wasn't asked for one, it was read 7 or more days ago, or the job has
       been linked to another listing since (moved(job, deRow)).
     await readPageFacts(page, row, propertyType)  opens row.listingUrl, only when it is an
       https page on elliman.com; anything else throws, and the DE run logs it
       ("DE page not read: ...") and skips the page.
   The page's DETAILS block puts the value before the label ("3,369 Sq Ft Condo
   $6,428 Monthly Maintenance/CC $5,588 Monthly Tax Built in 2007 MLS/Listing ID
   23748057"). Money is read only that way round: label-first, the figure after
   a label is the next fact's ("Monthly Maintenance/CC $1,234 Monthly Tax").
   Lot size: "<x> Acres Lot", "<x> Sq Ft Lot" or "Lot Size <x>".
   ============================================================ */
'use strict';

const { subjectOf } = require('./courtesy.js');

const FACTS = require('../../assets/js/job-facts.js');
const PAGE_FACTS = ['taxesMonthly', 'maintenance', 'commonCharges', 'lotSize', 'yearBuilt', 'mlsId'];
const WEEK = 7 * 24 * 3600 * 1000;

/* The real page writes the value first ("$5,588 Monthly Tax"); that is the only form read. */
function money(subject, label) {
  const m = new RegExp('\\$\\s*([\\d,]+(?:\\.\\d+)?)\\s+' + label + '\\b', 'i').exec(subject);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return isFinite(n) ? n : null;
}

const LOT_NUM = '(\\d[\\d,]*(?:\\.\\d+)?)';
function lotSize(subject) {
  // "0.35 Acres Lot", "7,500 Sq Ft Lot" (value first), then "Lot Size 0.35 acres"; the home's own "3,369 Sq Ft" is never a lot
  let m = new RegExp(LOT_NUM + '\\s*(acres?|sq\\.?\\s*ft\\.?)\\s+Lot\\b', 'i').exec(subject);
  if (m) return (m[1] + ' ' + m[2]).replace(/\s+/g, ' ');
  m = new RegExp('Lot\\s+Size:?\\s*' + LOT_NUM + '(?:\\s*(acres?|sq\\.?\\s*ft|sf|square feet))?', 'i').exec(subject);
  return m ? (m[1] + (m[2] ? ' ' + m[2] : '')).replace(/\s+/g, ' ') : null;
}

function parsePageFacts(text, propertyType) {
  const t = FACTS.typeOf(propertyType);
  const subject = subjectOf(text), out = {};
  const tax = money(subject, 'Monthly\\s+Tax(?:es)?');
  if (tax != null) out.taxesMonthly = tax;
  const mcc = t ? money(subject, 'Monthly\\s+Maintenance\\s*/\\s*CC') : null;
  if (mcc != null) out[t === 'Co-op' || t === 'Condop' ? 'maintenance' : 'commonCharges'] = mcc;
  const lot = lotSize(subject);
  if (lot) out.lotSize = lot;
  const yr = /(?:\bBuilt\s+in|Year\s+Built:?)\s*((?:1[6-9]|20)\d\d)\b/i.exec(subject);
  if (yr) out.yearBuilt = Number(yr[1]);
  const mls = /MLS(?:\/Listing)?\s+ID:?\s*([A-Z0-9-]+)/i.exec(subject);
  if (mls) out.mlsId = mls[1];
  return out;
}

const HOME_TYPES = [[/\b(?:Single Family )?Town ?(?:house|home)\b/i, 'Townhouse'], [/\bSingle Family\b/i, 'Single family'],
  [/\bCond-?op\b/i, 'Condop'], [/\bCo-?op\b/i, 'Co-op'], [/\bCondo(?:minium)?\b/i, 'Condo']];
function homeTypeOf(text) {
  // the heading, then the type, before the block's first money, year or id
  const block = /\bDETAILS\s([\s\S]{0,160}?)(?:\$|Built in|MLS)/.exec(subjectOf(text));
  const hit = block && HOME_TYPES.find(x => x[0].test(block[1]));
  return hit ? hit[1] : null;
}

/* the job's snapshot is of another listing: it was relinked since the last run */
function moved(job, deRow) {
  const url = ((job && job.de) || {}).listingUrl;
  return !!(url && deRow && deRow.id && !FACTS.isListingUrl(url, deRow.id));
}

function needsPage(job, deRow, now) {
  const de = (job && job.de) || {};
  if (moved(job, deRow)) return true;
  if (!de.pageFactsAt) return true;
  if (job.core && !job.core.propertyType && de.homeType === undefined) return true;
  if (deRow && deRow.price != null && de.pageFactsPrice !== deRow.price) return true;
  return (now || new Date()).getTime() - new Date(de.pageFactsAt).getTime() >= WEEK;
}

/* DE's own public pages only: https on elliman.com or a subdomain of it */
function isDePage(url) {
  let u;
  try { u = new URL(String(url || '')); } catch (e) { return false; }
  const h = u.hostname.toLowerCase();
  return u.protocol === 'https:' && (h === 'elliman.com' || h.endsWith('.elliman.com'));
}

async function readPageFacts(page, row, propertyType) {
  if (!isDePage(row.listingUrl)) throw new Error('the listing address isn\'t an https page on elliman.com.');
  await page.goto(row.listingUrl, { waitUntil: 'networkidle', timeout: 90000 });
  const text = await page.evaluate(() => document.body.innerText);
  return Object.assign(parsePageFacts(text, propertyType), { homeType: homeTypeOf(text) });
}

module.exports = { parsePageFacts, homeTypeOf, moved, needsPage, readPageFacts, isDePage, PAGE_FACTS };
