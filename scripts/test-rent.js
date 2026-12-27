/* ============================================================
   Tests for the rent a rental's pieces print: Asana and Elliman fill `price`, the pieces read `rent`
   (assets/js/job-facts.js, entryOf). Invented homes and figures.

   Plain Node:  node scripts/test-rent.js
   ============================================================ */
'use strict';
const F = require('../assets/js/job-facts.js'), S = require('../assets/js/sheet-job.js'), J = require('../assets/js/piece-job.js');
let pass = 0; const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}
const rec = (value, source) => ({ value, source, bySource: { [source]: value } });
const home = (kind, facts, id) => ({ id: id || kind, kind, market: 'NYC', stage: 'Live', core: { address: '1 Example St', unit: '2A', facts } });
const rent = r => F.shownValue(r.core, r, 'rent'), price = r => F.shownValue(r.core, r, 'price');
const brochure = r => J.fill('brochure', {}, r, {}).state.price;

const sale = home('sale', { price: rec(2000000, 'DE') }), rental = home('rental', { price: rec(9000, 'Asana') });
const own = home('rental', { price: rec(9000, 'DE'), rent: rec(9500, 'Matt') });
check('a sale has no rent, and its price is its price', [rent(sale), price(sale), S.valueOf(sale, 'rent'), brochure(sale)], [null, 2000000, null, brochure(home('sale', { price: rec(2000000, 'Matt') }))]);
check('a rental prints the rent Asana holds', [rent(rental), S.valueOf(rental, 'rent')], [9000, 9000]);
check('a rental: on the brochure', brochure(rental), brochure(home('rental', { rent: rec(9000, 'Matt') })));
check('a rental with a rent of its own prints that one', [rent(own), S.valueOf(own, 'rent')], [9500, 9500]);
check('a rental shows where the figure came from', (e => [e.value, e.source, e.badge])(F.shown(own.core, rental).concat(F.shown(rental.core, rental)).filter(e => e.name === 'rent')[1]), [9000, 'Asana', F.shown(sale.core, sale).length && 'Asana']);
/* one home, for sale and for rent: two listings at one address */
const both = [home('sale', { price: rec(3000000, 'DE') }, 'a'), home('rental', { price: rec(12000, 'DE') }, 'b')];
check('for sale and for rent: each keeps its own figure', both.map(r => [rent(r), S.valueOf(r, 'rent')]), [[null, null], [12000, 12000]]);
check('for sale and for rent: neither brochure prints the other\'s', [brochure(both[0]) === brochure(both[1]), /12/.test(brochure(both[0])), /3,?000,?000/.test(brochure(both[1]))], [false, false, false]);
check('a sale price left on a rental never prints as a rent', [rent(home('rental', { price: rec(3000000, 'DE') })), brochure(home('rental', { price: rec(3000000, 'DE') }))], [null, '']);
check('a sale priced like a rent still prints no rent', rent(home('sale', { price: rec(12000, 'DE') })), null);
check('a rental with neither prints nothing', [rent(home('rental', {})), brochure(home('rental', {}))], [null, '']);

console.log(pass + ' passed' + (failures.length ? ', ' + failures.length + ' failed\n\n  FAIL ' + failures.join('\n  FAIL ') : ''));
process.exit(failures.length ? 1 : 0);
