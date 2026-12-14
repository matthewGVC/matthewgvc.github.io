/* ============================================================
   PDF RENDER — prints a tool's pages to PDF in a hidden browser, the
   same way "Save as PDF" in Chrome would.

     const { pdf, label, pages } = await renderPiece({
       tool: 'showsheet' | 'brochure' | 'postcard-listed' | 'postcard-sold' | 'seller' | 'signage',
       state: { ... },                       // the piece's state, photos and plans inline (pdf/lay.js makes it)
       paper: 'a5' | 'letter' | 'half',      // the showsheet's paper toggle; the others carry their own
       siteBase: 'https://matthewgvc.github.io'   // http://localhost:8080 in tests
     });

   Opens the tool's page in a hidden browser with outside requests blocked (guardRequests),
   has it draw the given state (window.__render), and prints it to PDF the way "Save as PDF" in
   Chrome would. Every tool in TOOLS is drawn from a state only. { pdf, label, pages }: label is the
   address the page shows (the sign has none: piece.js names the file for the job's).
   Nothing here writes a file: name.js does.
   ============================================================ */
'use strict';

require('../config.js');   // points Playwright at the helper's own browser

const TOOLS = {
  showsheet: {
    path: '/tools/showsheet/',
    label: () => [state.address, typeof GVC_PROPS !== 'undefined' ? GVC_PROPS.unitDisplay(state.unit) : state.unit].filter(Boolean).join(' '),  // eslint-disable-line no-undef
    paper: async (page, paper) => { await page.click('#paperSeg button[data-v="' + paper + '"]'); }
  },
  /* drawn only from a given state, which carries its own paper */
  brochure: { path: '/tools/brochure/?draw=1', label: () => window.__piece.state.address },
  'postcard-listed': { path: '/tools/postcard/?draw=1', label: () => [window.__piece.state.address, window.__piece.state.unit].filter(Boolean).join(' ') },
  'postcard-sold': { path: '/tools/postcard/?draw=1', label: () => [window.__piece.state.address, window.__piece.state.unit].filter(Boolean).join(' ') },
  seller: { path: '/tools/seller-package/?draw=1', label: () => window.__piece.state.address },
  // the sign carries no address: the file name takes the job's, as every piece's does (piece.js)
  signage: { path: '/tools/signage/?draw=1', label: () => '' }
};

/* A drawn state may only show pictures it carries inline, and nothing it carries may reach out:
   the hidden browser loads from the site itself, plus the two outside hosts the tools' pages
   need (their pinned CDN scripts and Google's fonts), and nothing else, of any kind. */
const OUTSIDE = { 'https://cdn.jsdelivr.net': ['script'], 'https://fonts.googleapis.com': ['stylesheet'], 'https://fonts.gstatic.com': ['font'] };
async function guardRequests(page, siteBase) {
  const origin = new URL(siteBase).origin;
  await page.route('**/*', route => {
    const q = route.request(), kind = q.resourceType();
    let u;
    try { u = new URL(q.url()); } catch (e) { return route.abort(); }
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.origin === origin) return route.continue();
    if ((OUTSIDE[u.origin] || []).indexOf(kind) !== -1) return route.continue();
    return route.abort();
  });
  if (page.routeWebSocket) await page.routeWebSocket(/.*/, ws => ws.close());
}

async function renderPiece(opts) {
  const tool = Object.prototype.hasOwnProperty.call(TOOLS, opts.tool) ? TOOLS[opts.tool] : null;
  if (!tool) throw Object.assign(new Error('The helper can\'t make a ' + opts.tool + ' yet.'), { status: 400 });
  if (!opts.state || typeof opts.state !== 'object') throw Object.assign(new Error('The ' + opts.tool + ' is drawn from a state only.'), { status: 400 });
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await guardRequests(page, opts.siteBase);
    await page.goto(opts.siteBase.replace(/\/$/, '') + tool.path, { waitUntil: 'networkidle', timeout: 90000 });
    const drawn = await page.evaluate(s => window.__render(s).then(() => ({ ok: window.__rendered === true }), e => ({ error: String(e && e.message || e) })), opts.state);
    if (!drawn.ok) throw new Error('The ' + opts.tool + ' could not be drawn: ' + (drawn.error || 'it never finished'));
    if (opts.paper && tool.paper) await tool.paper(page, opts.paper);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => Array.from(document.images).every(i => !i.src || (i.complete && i.naturalWidth > 0)), null, { timeout: 30000 });
    await page.waitForTimeout(500);   // the sheet's autofit runs after images settle
    await page.emulateMedia({ media: 'print' });
    const label = await page.evaluate(tool.label);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    if (errors.length) throw new Error('The ' + opts.tool + ' page reported an error: ' + errors[0]);
    return { pdf, label, pages };
  } finally {
    await browser.close();
  }
}

module.exports = { renderPiece, guardRequests, TOOLS };
