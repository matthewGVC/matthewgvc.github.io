/* ============================================================
   See the team's weekly emails without sending anything (stage 13). It writes files; it never loads the mail module.

     node helper/weekly/preview.js [--from exports/supabase-nightly-2026-12-23] [--at 2026-12-27T23:00:00Z] [--out exports/weekly-preview]
       reads a local backup folder (the newest nightly one by default), never the live database (the photos come from Elliman's site and Drive), and writes one
       <name>.html for each person who would get an email.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path');
const { build } = require('./person.js');
const T = require('./team.js'), PH = require('./photos.js');

const ROOT = path.join(__dirname, '..', '..');
const arg = n => { const i = process.argv.indexOf('--' + n); return i === -1 ? null : process.argv[i + 1]; };

/* the people the previews are drawn for: the roster's agents and ops managers, whoever has signed in or not */
const PEOPLE = [
  ['Ayuen Gai', 'ops', ['NYC']], ['James Huber', 'ops', ['NJ', 'FL']], ['Karl Brisard', 'ops', ['FL']], ['Sydney Manno', 'marketing', null],
  ['John Gasdaska', 'team', ['NYC']], ['Katie Cook', 'team', ['NYC']], ['Nicole Sobol', 'team', ['NYC']], ['Gary Kasparov', 'team', ['NYC']],
  ['Marli Silver', 'team', ['NJ']], ['George Putykewycz', 'team', ['NJ']], ['Nicole Melveney', 'team', ['FL']]
].map(p => ({ name: p[0], role: p[1], market: p[2] ? p[2][0] : null, markets: p[2] }));

async function main() {
  const exportsDir = path.join(ROOT, 'exports');
  const from = arg('from') || (() => { const n = fs.readdirSync(exportsDir).filter(f => /^supabase-nightly-/.test(f)).sort().pop(); return path.join(exportsDir, n); })();
  const now = arg('at') ? new Date(arg('at')) : new Date(), out = path.resolve(arg('out') || path.join(exportsDir, 'weekly-preview'));
  const rows = await T.readRows(T.fromBackup(from), now), roster = require('../roster.js').roster(), photos = await PH.load(rows.properties, { driveRoot: 'G:\\Shared drives' });
  const team = n => n.split(' ')[0].toLowerCase() + '@gvcrealestateteam.com', ops = T.opsOf(PEOPLE.map(p => Object.assign({ email: team(p.name) }, p)));   // stand-in addresses: the real ones are in the members table
  fs.mkdirSync(out, { recursive: true });
  for (const who of PEOPLE) {
    const m = await build(rows, who, { now, roster, ops, photos }), f = path.join(out, who.name.toLowerCase().replace(/\W+/g, '-') + '.html');
    if (!m) { console.log(who.name + ': no email'); if (fs.existsSync(f)) fs.unlinkSync(f); continue; }
    fs.writeFileSync(f, PH.inline(m.html, m.images));
    console.log(who.name + ': "' + m.subject + '" ' + m.sections.map(s => s.key + ' ' + (s.rows || []).length).join(', '));
  }
  console.log('Written: ' + out + '. Nothing was sent.');
}
main().catch(e => { console.error(e.message); process.exit(1); });
