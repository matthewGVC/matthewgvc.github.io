/* ============================================================
   DE COVER: a listing's photo address that still opens.

   Elliman's team list can keep giving a photo that was replaced on the listing's own page (120 E75 - 1C, 2026-12-27), and a
   listing that left the site takes its photo with it. So each address is asked for once a run, and one the photo host says is
   gone is replaced by the listing page's own photo, else by none.

     isGone(url, fetch)      → true only on a 404 or 410 from Elliman's own photo hosts; any other address is never asked,
                               a redirect is never followed, and a timeout or any other answer is no news
     readPagePhoto(page, row) → the photo the listing's public page shares (og:image), or null
     coverFor(job, row, { gone, pagePhoto, moved }) → the address to keep
   ============================================================ */
'use strict';

const PAGES_A_RUN = 3;      // at most this many extra pages opened on elliman.com a run
const https = u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u);
/* where Elliman keeps its photos: its own site and its one storage account */
function isPhotoHost(url) {
  if (!https(url)) return false;
  let h;
  try { h = new URL(url).hostname.toLowerCase(); } catch (e) { return false; }
  return h === 'samlsprod.blob.core.windows.net' || h === 'elliman.com' || h.endsWith('.elliman.com');
}

async function isGone(url, doFetch) {
  if (!isPhotoHost(url)) return false;
  try {
    const r = await (doFetch || fetch)(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(10000) });
    return r.status === 404 || r.status === 410;
  } catch (e) { return false; }
}

async function readPagePhoto(page, row) {
  if (!require('./page-facts.js').isDePage(row.listingUrl)) return null;
  await page.goto(row.listingUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const u = await page.evaluate(() => (document.querySelector('meta[property="og:image"]') || {}).content || null);
  return https(u) ? u : null;
}

async function coverFor(job, row, o) {
  const listed = row.cover || null;
  if (!listed || !(await o.gone(listed))) return listed;
  const kept = !o.moved && job && job.de && job.de.cover;       // found on the page by an earlier run
  if (kept && kept !== listed && !(await o.gone(kept))) return kept;
  const found = await o.pagePhoto(row);
  return found && found !== listed && !(await o.gone(found)) ? found : null;
}

module.exports = { isGone, readPagePhoto, coverFor, PAGES_A_RUN };
