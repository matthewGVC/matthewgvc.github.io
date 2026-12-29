/* ============================================================
   TEAM WEBSITE — what the workspace would change on gvcrealestateteam.com.
   Reads the workspace and a saved copy of the site's homes, and writes a
   report. It never writes to or publishes the site.

     node helper/site-sync.js --site <site-items.json> [--out <folder>]
     The saved copy is helper/site/framer.js read()'s list; that file also holds the write, which only helper/site/job.js uses.

   Report: <main checkout>\exports\team-site\<date-time>\changes.txt, with
   plan.json beside it (the homes as the site would show them; exports\ is not
   in git, because these hold prices).
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { loadConfig, MAIN_EXPORTS } = require('./config.js');
const { createClient } = require('./supabase.js');
const P = require('./site/plan.js');

async function read(client) {
  const rows = await client.select('de_listings', { kind: 'sale', feed: 'featured' },
    'de_listing_id,kind,feed,last_seen,gvc_listed,ignored,property_id,raw');
  const jobs = await client.select('properties', {}, 'id,label,side,stage,core,de,de_listing_id,milestones');
  return { rows, jobs };
}

async function main(argv) {
  const arg = n => { const i = argv.indexOf(n); return i === -1 ? '' : argv[i + 1]; };
  if (!arg('--site')) throw new Error('Say which saved copy of the site to compare with: --site <file>.');
  const items = JSON.parse(fs.readFileSync(arg('--site'), 'utf8'));
  const { rows, jobs } = await read(createClient(loadConfig()));
  const plan = P.wanted(rows, jobs), diff = P.compare(items, plan), stop = P.hold(items, diff, plan);
  const out = arg('--out') || path.join(MAIN_EXPORTS, 'team-site', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-'));
  fs.mkdirSync(out, { recursive: true });
  const text = P.report(diff, plan) + (stop ? '\nHeld: ' + stop + '\n' : '') +
    (items.some(i => i.priceMark) ? '\nThis saved copy holds no prices, so a price that moves a lot isn\'t flagged here; the write checks that itself.\n' : '');
  fs.writeFileSync(path.join(out, 'changes.txt'), text);
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ plan, diff }, null, 1));
  console.log(text + '\nSaved in ' + out);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
