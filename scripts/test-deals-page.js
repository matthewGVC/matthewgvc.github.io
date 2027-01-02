/* ============================================================
   Browser test for the deal sheet on screen (workspace/deals/, assets/js/deals-page.js, assets/js/deal-sheet.js,
   assets/css/deals.css), stage R5 second half.

   What it holds the page to (the sheets' list is ./?view=sheets; ./ alone is the track record, with its own part below):
     THE GATE  the owner, an admin and an ops manager read; an agent and marketing get the track record alone, without
               prices, from a function of its own (their part is below); the shared sign-in, no role, an unknown role, a failed account check, the shell's 20-second fallback and the owner viewing as an agent get no page
               and make NO REQUEST to either deal table. An ops manager's reads carry their own markets; one with no
               market reads nothing.
     THE READS every claim about what is asked for is made on the request URLs the page sent (the fake below answers
               `eq.` and `in.()` only: it ignores select, is.null, order and limit, so only the URL proves them). The
               list asks for no price, no terms and no person; a deal asks for its record, then its people; a bad id
               asks for nothing.
     THE PAGE  the tab stays "GVC Workspace"; nothing from the tables in localStorage, sessionStorage or the Ctrl K
               search; grouping by year with the two no-date groups; a blank address, an unknown side and kind; search
               by address finds, search by a person's name finds nothing; the deal in the sheet's order with absent
               parts absent, the label table, an unknown term not drawn; a number or an email that is not one stays
               plain text; hostile text is escaped; the 1,000 line; a failed read says so and Try again works; a
               phone has no sideways scroll and 44px lines to tap.
     PRINT     one thing prints, from one deal's page: the transaction sheet, for the same three roles. Its button calls
               window.print once and makes no request. In print the shell and the screen layout are gone and the sheet
               is one US Letter page for the fullest usual deal (counted in a real PDF), two for an overlong one. The
               sheet is sent outside the team, so: a seller or purchaser by name only, nobody's cell or home number, no
               commission, referral, asking price, listing number or date, no progress date, no source line. The list
               and the not-found state print one plain line; a refused person prints nothing.
     ALSO      scripts/walk-roles.js answers every table whose name starts deal_ empty (it draws real backups).

   Every address, person, firm and price below is made up. Supabase is mocked by request interception.

     BASE=http://localhost:8097 node scripts/test-deals-page.js
     SHOTS=<dir>  also saves the review screenshots and the printed sheet (PDF and picture), from these made-up rows only
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const DS = require('../assets/js/deal-sheet.js');
const BASE = process.env.BASE || 'http://localhost:8080';
const SHOTS = process.env.SHOTS || '';

let pass = 0;
const failures = [];
function check(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { pass++; return; }
  failures.push(name + '\n      expected ' + w + '\n      got      ' + g);
}

const id = n => '0d0d0000-0000-4000-8000-' + String(n).padStart(12, '0');
const D = { coop: id(1), condo: id(2), y23: id(3), sparse: id(4), contract: id(5), closing: id(6), blank: id(7), nj: id(8), gone: id(9), hostile: id(10), open: id(11), full: id(12), long: id(13), thin: id(14), edge18: id(15), edge30: id(16), edgelong: id(17) };
const rec = (key, o) => Object.assign({ id: D[key], source: 'nyc-closed', source_tab: 'tab ' + key, market: 'NYC', side: null, address: null, unit: null, property_name: null, kind: null,
  sale_price: null, shares: null, closing_date: null, contract_date: null, terms: {}, place_id: null, corrected_at: null, gone_at: null }, o);
const RECORDS = [
  rec('coop', { source_tab: '100 Example 4A', side: 'list', address: '100 Example St', unit: '4A', property_name: 'Example House', kind: 'coop', sale_price: 1250000, shares: 450,
    closing_date: '2024-03-14', contract_date: '2024-01-10', place_id: 'pl1', corrected_at: '2026-12-18T10:00:00Z',
    terms: { propertyName: 'Example House', salePrice: '$1,250,000', shares: '450', signedContract: '1/10/2024', closingDate: '3/14/2024',
      boardApproved: '2/20/2024', askingPrice: '1300000', maintenance: '$1,900 incl. electric', flipTax: '2% paid by seller', financing: '75%', inclusions: 'Washer, dryer, all window treatments',
      acceptedOffer: '12/1/23', interviewDate: 'week of 2/12', commission: '5', referral: '25% to Sample Referral Co', listingNumber: 'L-0000123', exclusiveDate: '9/1/2023', mystery: 'NOT A KEPT TERM' } }),
  rec('condo', { side: 'buy', address: '12 West 9 Street', unit: '7C', kind: 'condo', sale_price: 2000000, closing_date: '2024-01-05', terms: { commonInterest: '0.5%' } }),
  rec('y23', { side: 'both', address: '200 Sample Ave', unit: 'PH', closing_date: '2023-06-30' }),
  rec('sparse', { source_tab: 'Sample Court', property_name: 'Sample Court', terms: { salePrice: 'see rider' } }),
  rec('contract', { source: 'nyc-progress', side: 'list', address: '300 Example Blvd', unit: '2B', kind: 'coop', contract_date: '2026-11-03' }),
  rec('closing', { source: 'nyc-progress', address: '400 Sample Rd', closing_date: '2027-02-03', contract_date: '2026-12-01' }),
  rec('open', { source: 'nyc-progress', address: '500 Example Pl' }),
  rec('blank', { source_tab: 'SECRET TAB TITLE', closing_date: '2023-02-01' }),
  rec('nj', { market: 'NJ', address: '5 Shore Example Rd', closing_date: '2024-05-05' }),
  rec('gone', { address: '9 Gone Example St', closing_date: '2024-02-02', gone_at: '2026-12-01T00:00:00Z' }),
  rec('hostile', { address: '<img src=x onerror="window.__x=1">', unit: '"><b>bold</b>', property_name: '<i>name</i>', closing_date: '2022-04-04', terms: { inclusions: '<script>window.__x=2</script>' } })
];
const party = (deal, role, position, o) => Object.assign({ id: deal + role + position, deal_id: D[deal], role, position, name: null, firm: null, address: null, office: null, cell: null, home: null, fax: null, phone: null, email: null, ours: false }, o);
const PARTIES = [   // out of order on purpose: the page puts the roles in the sheet's order and the people by position
  party('coop', 'closing_agent', 1, { name: 'Casey Sample', phone: '212-555-0109' }),
  party('coop', 'purchaser', 1, { name: 'Robin Sample', cell: '(917) 555-0102', email: 'robin@example.com' }),
  party('coop', 'seller', 2, { name: 'Sam Sample' }),
  party('coop', 'seller', 1, { name: 'Pat Sample', address: '77 Private Example Rd, Sampleton', home: '212-555-0101 ext 4', email: 'pat+deal@example.com' }),
  party('coop', 'buyer_agent', 1, { name: 'Jordan Sample', firm: 'Sample Realty', office: '212-555-0106' }),
  party('coop', 'seller_agent', 1, { name: 'Avery Sample', ours: true }),
  party('coop', 'manager_assistant', 1, { name: 'Lee Sample', email: 'lee at example dot com' }),
  party('coop', 'manager', 1, { name: 'Morgan Sample', firm: 'Sample Management Co', office: '212-555-0107', fax: '212-555-0117' }),
  party('coop', 'purchaser_attorney', 1, { name: 'Jamie Sample', firm: 'Example & Example PC', office: '212-555-0104' }),
  party('coop', 'seller_attorney', 1, { name: 'Alex Sample', firm: 'Sample & Sample LLP', address: '1 Example Plaza, New York', office: '212-555-0103', fax: '212-555-0113', email: 'alex@example.com' }),
  party('condo', 'purchaser', 1, { name: 'Lou Sample', cell: '212-555-0121' }),
  party('condo', 'seller_attorney', 1, { name: 'Kim Sample', office: '212-555-0122' }),
  party('y23', 'seller', 1, { name: 'Max Sample' }),
  party('y23', 'purchaser', 1, { name: 'Ned Sample' }),
  party('sparse', 'seller_attorney', 1, { firm: 'Sample & Sample LLP', phone: 'call the office', email: 'not an email' }),
  party('hostile', 'seller', 1, { name: '<script>window.__x=3</script>', firm: '<img src=x onerror="window.__x=4">', email: 'x@example.com"onmouseover="window.__x=5', office: '212-555-0100<b>' })
];
/* The printed sheet's own made-up deals, handed to the page only where a test asks for them (the list above is unchanged).
   FULL is the fullest usual deal: two sellers, two purchasers, every role, every sent term, and a value in every never-sent term
   and every private column, each one marked so a leak is seen: ZZ, the year 1999, 9,990,000, a 555-07xx number, the word private. */
const FULL = rec('full', { source_tab: 'ZZ TAB', side: 'list', address: '250 Example Avenue', unit: '12C', property_name: 'The Example', kind: 'coop', sale_price: 2350000, shares: 620,
  contract_date: '2026-10-06', closing_date: '2027-01-15', corrected_at: '2026-12-18T10:00:00Z',
  terms: { propertyName: 'The Example', salePrice: '2350000', shares: '620', signedContract: '10/6/2026', closingDate: '1/15/2027',
    commonInterest: '1.2345%', maintenance: '2450', commonCharges: '$1,180', taxes: '$14,200 a year', assessment: '$210 a month through December 2027', flipTax: '2% of the price', flipTaxPaidBy: 'Seller',
    mansionTax: 'Paid by the purchaser', capitalContribution: 'Two months of maintenance', financing: '70%', financingAmount: '1645000', financingContingency: 'Yes, 30 days',
    inclusions: 'Washer, dryer, all window treatments and the dining room chandelier', exclusions: 'Wall-mounted televisions', type: 'Co-op apartment', rooms: '5', bedrooms: '2', baths: '2', proposedClosing: '1/30/2027',
    askingPrice: '9990000', commission: 'ZZ 6%', referral: 'ZZ 25% to Sample Referral Co', listingNumber: 'ZZ-0000123', exclusiveDate: '3/1/1999', acceptedOffer: '3/2/1999', transactionSheetOut: '3/3/1999',
    dueDiligenceOut: '3/4/1999', contractsOut: '3/5/1999', rfcDone: '3/6/1999', boardPackageSent: '3/7/1999', boardPackageSubmitted: '3/8/1999', interviewDate: 'ZZ week of 3/9', boardApproved: '3/10/1999', mystery: 'ZZ NOT A KEPT TERM' } });
const pro = (n, o) => Object.assign({ address: n + ' Example Plaza, Suite ' + n + '00, New York, NY', office: '212-555-01' + n + '0 x' + n, cell: '917-555-07' + n + '1', home: '212-555-07' + n + '2', fax: '212-555-01' + n + '3', phone: '212-555-01' + n + '4', email: 'office' + n + '@example.com' }, o);
const FULL_PARTIES = [
  party('full', 'seller', 1, { name: 'Dana Sample', address: '4 Private Example Ct', cell: '917-555-0701', email: 'dana@private.example' }),
  party('full', 'seller', 2, { name: 'Erin Sample', home: '212-555-0702' }),
  party('full', 'purchaser', 1, { name: 'Frankie Sample', address: '6 Private Example Way', cell: '917-555-0703', email: 'frankie@private.example' }),
  party('full', 'purchaser', 2, { name: 'Glenn Sample', phone: '212-555-0704', office: '212-555-0705' }),
  party('full', 'seller_attorney', 1, pro(1, { name: 'Harper Sample', firm: 'Sample & Sample LLP' })),
  party('full', 'purchaser_attorney', 1, pro(2, { name: 'Indy Sample', firm: 'Example & Example PC' })),
  party('full', 'seller_agent', 1, { name: 'Jules Sample', ours: true, cell: '917-555-0706', email: 'jules@private.example' }),
  party('full', 'buyer_agent', 1, pro(3, { name: 'Kit Sample', firm: 'Sample Realty Group', fax: null, phone: null })),
  party('full', 'manager', 1, pro(4, { name: 'Lane Sample', firm: 'Sample Management Co', phone: null })),
  party('full', 'manager_assistant', 1, { name: 'Micah Sample', office: '212-555-0145', email: 'micah@example.com', cell: '917-555-0707' }),
  party('full', 'closing_agent', 1, pro(5, { name: 'Noel Sample', firm: 'Example Closing Services', address: null, fax: null, phone: null }))
];
const LEAK = /ZZ|1999|9,990,000|9990000|555-07\d\d|private/i;
// an overlong deal: the full one with four more attorneys a side and two more managing agents, to run to a second page
const LONG = Object.assign({}, FULL, { id: D.long });
const LONG_PARTIES = FULL_PARTIES.map(x => Object.assign({}, x, { id: 'long' + x.id, deal_id: D.long })).concat(
  [2, 3, 4, 5].map(n => party('long', 'seller_attorney', n, pro(n, { name: 'Seller Counsel ' + n, firm: 'Sample & Sample LLP' }))),
  [2, 3, 4, 5].map(n => party('long', 'purchaser_attorney', n, pro(n, { name: 'Purchaser Counsel ' + n, firm: 'Example & Example PC' }))),
  [2, 3].map(n => party('long', 'manager', n, pro(n, { name: 'Manager ' + n, firm: 'Sample Management Co' }))));
// a sparse deal: two parties and three lines
const THIN = rec('thin', { side: 'buy', address: '18 Sample Lane', unit: '3B', kind: 'condo', sale_price: 985000, contract_date: '2026-11-20', closing_date: '2027-02-12', terms: { maintenance: '2129.63', financingContingency: 'N/A' } });
// a buyer's agent whose only content is "N/A" is nobody; a bare money number reads as dollars, a placeholder term as written
const THIN_PARTIES = [party('thin', 'seller', 1, { name: 'Oakley Sample' }), party('thin', 'purchaser', 1, { name: 'Perry Sample' }), party('thin', 'buyer_agent', 1, { name: 'N/A', firm: 'n/a' })];
// the most a deal can hold and still be set at each larger size: both must still be one page
const EDGE18 = rec('edge18', { address: '31 Example Mews', unit: '2', kind: 'coop', sale_price: 640000, shares: 210, contract_date: '2026-09-01', closing_date: '2026-12-01',
  terms: { maintenance: '1100', taxes: '$4,000 a year', flipTax: '1%', financing: '80%' } });
const EDGE18_PARTIES = [party('edge18', 'seller', 1, { name: 'Quinn Sample' }), party('edge18', 'purchaser', 1, { name: 'Reese Sample' }), party('edge18', 'seller_attorney', 1, pro(1, { name: 'Sky Sample', firm: 'Sample & Sample LLP', address: '1 Example Plaza, New York' }))];
const EDGE30 = rec('edge30', { address: '32 Example Mews', unit: '5', kind: 'condo', sale_price: 1640000, contract_date: '2026-09-01', closing_date: '2026-12-01',
  terms: { commonInterest: '0.9%', commonCharges: '900', taxes: '$9,000 a year', flipTax: '1%', financing: '80%', financingAmount: '1312000' } });
const EDGE30_PARTIES = [party('edge30', 'seller', 1, { name: 'Tate Sample' }), party('edge30', 'seller', 2, { name: 'Uma Sample' }), party('edge30', 'purchaser', 1, { name: 'Val Sample' }),
  party('edge30', 'seller_attorney', 1, pro(1, { name: 'Wren Sample', firm: 'Sample & Sample LLP', address: '1 Example Plaza, New York' })), party('edge30', 'purchaser_attorney', 1, pro(2, { name: 'Xan Sample', firm: 'Example & Example PC', address: '2 Example Plaza, New York' })),
  party('edge30', 'buyer_agent', 1, pro(3, { name: 'Yael Sample', firm: 'Sample Realty Group', address: '3 Example Plaza, New York', fax: null, phone: null })), party('edge30', 'manager', 1, pro(4, { name: 'Zed Sample', firm: 'Sample Management Co', address: '4 Example Plaza, New York' }))];
// long party lines in every role: long names, firms and addresses (and the assistant), each wrapping to several lines in a half-width cell; still one page
const lng = (n, o) => Object.assign({ name: 'Bartholomew Alexander Sample-Example', firm: 'Sample Example & Associates Legal Services LLP', address: n + '200 Example Blvd, Suite 4500, North Example Heights, NY 10099',
  office: '212-555-01' + n + '0 ext 4455', email: 'bartholomew.' + n + '@sample-example.example' }, o);
const EDGELONG = rec('edgelong', { side: 'list', address: '1200 Example Boulevard North, Penthouse Residence 12', unit: 'PH12', property_name: 'The Sample Example Residences at North Example Heights', kind: 'condo', sale_price: 3850000, contract_date: '2026-09-01', closing_date: '2026-12-01',
  terms: { commonCharges: '$2,180 a month', taxes: '$31,200 a year', financing: '60%', inclusions: 'All window treatments, the dining room chandelier, the wine refrigerator and the built-in bookcases in the library', exclusions: 'Wall-mounted televisions' } });
const EDGELONG_PARTIES = [['seller', {}], ['purchaser', {}], ['seller_attorney', lng(1)], ['purchaser_attorney', lng(2)], ['seller_agent', { name: 'Bartholomew Alexander Sample-Example', ours: true }], ['buyer_agent', lng(3)],
  ['manager', lng(4)], ['manager_assistant', lng(5)], ['closing_agent', lng(6)]].map(([r, o]) => party('edgelong', r, 1, r === 'seller' || r === 'purchaser' ? { name: 'Bartholomew Alexander Sample-Example' } : o));
const SHEET_RECORDS = RECORDS.concat([FULL, LONG, THIN, EDGE18, EDGE30, EDGELONG]), SHEET_PARTIES = PARTIES.concat(FULL_PARTIES, LONG_PARTIES, THIN_PARTIES, EDGE18_PARTIES, EDGE30_PARTIES, EDGELONG_PARTIES);

const NAMES = /Pat Sample|Sam Sample|Lou Sample|Kim Sample|Max Sample|Ned Sample|Robin Sample|Alex Sample|Jamie Sample|Avery Sample|Jordan Sample|Morgan Sample|Lee Sample|Casey Sample|Sample & Sample|Example & Example|Sample Realty|Sample Management/;
const PRICES = /1,250,000|1250000|2,000,000|2000000|1,300,000|1300000|see rider/;

const WHO = {
  owner: [{ name: 'Matt Bloomfield', initials: 'MB', role: 'owner' }],
  admin: [{ name: 'Jonathan Conlon', initials: 'JC', role: 'admin' }],
  ops: [{ name: 'Ayuen Gai', initials: 'AG', role: 'ops', market: 'NYC', markets: ['NYC'] }],
  opsNjFl: [{ name: 'James Huber', initials: 'JH', role: 'ops', market: 'NJ', markets: ['NJ', 'FL'] }],
  opsNone: [{ name: 'Olly Ops', initials: 'OO', role: 'ops' }],
  marketing: [{ name: 'Sydney Test', initials: 'ST', role: 'marketing' }],
  agent: [{ name: 'Katie Cook', initials: 'KC', role: 'team', market: 'NYC', markets: ['NYC'] }],
  shared: [{ name: 'GVC Team', initials: 'GT', role: 'shared' }],
  unknown: [{ name: 'Nobody Known', initials: 'NK', role: 'nonsense' }],
  none: []
};
const REFUSAL = 'This page isn\'t part of your workspace. If you need it, ask Matt. Go to the Overview';
const LIST_SELECT = 'id,source,market,side,address,unit,property_name,kind,closing_date,contract_date,place_id,gone_at,fell_at';
const DEAL_SELECT = 'id,source,source_tab,market,side,address,unit,property_name,kind,sale_price,shares,closing_date,contract_date,terms,place_id,corrected_at,gone_at,fell_at';
const PEOPLE_SELECT = 'role,position,name,firm,address,office,cell,home,fax,phone,email,ours';

(async () => {
  const browser = await chromium.launch();
  const open = async (opts) => {
    opts = opts || {};
    const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await ctx.newPage();
    const errors = [], reads = [], all = [], posts = [];
    let fail = opts.fail || 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { all.push(r.url()); if (/\/rest\/v1\//.test(r.url())) reads.push(decodeURIComponent(r.url().split('/rest/v1/')[1])); });
    await page.addInitScript(() => localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: Date.now() + 1e8 })));
    await page.addInitScript(() => { delete window.showDirectoryPicker; });
    if (opts.viewAs) await page.addInitScript(k => sessionStorage.setItem('gvc.viewas', k), opts.viewAs);
    if (opts.fastFallback) await page.addInitScript(() => { const st = window.setTimeout; window.setTimeout = function (fn, ms) { return st.call(window, fn, ms === 20000 ? 50 : ms, ...[].slice.call(arguments, 2)); }; });
    const T = { properties: opts.properties || [], deal_records: opts.records || RECORDS, deal_parties: opts.parties || PARTIES, deal_closings: opts.closings || [], client_deals: opts.under || [], team_track_record: opts.team || [], team_deal_points: opts.points || [], buildings: opts.closings ? [{ id: 'b1', label: 'Example House' }, { id: 'b2', label: 'Sample Court' }] : [] };
    const json = b => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    await page.route('**/rest/v1/**', async r => {
      const u = new URL(r.request().url()), table = u.pathname.split('/').pop().replace(/_seen$/, '');
      if (table === 'members') {
        if (opts.hang) return;                                   // never answered: nobody is decided
        if (opts.checkFails) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' });
        return r.fulfill(json(WHO[opts.who || 'owner']));
      }
      if (table === 'deal_back') { posts.push(r.request().postData()); if (opts.backFails) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' }); T.deal_records.forEach(x => { if (x.id === JSON.parse(r.request().postData()).p_id) x.fell_at = null; }); return r.fulfill(json(null)); }
      if (table === 'client_deals' && opts.underOnce && posts.length) opts.underFails = true;   // the page opens, and the read after a save fails
      if (table === 'client_deals' && opts.underFails) return r.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"no such function"}' });
      if (table === 'set_client_deal_agents') {
        if (opts.chooseSlow) await new Promise(ok => setTimeout(ok, 600));
        posts.push(r.request().postData()); const b = JSON.parse(r.request().postData());
        if (opts.chooseFails) return r.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"P0001","message":"This deal has changed since the page opened. Reload the page."}' });
        const at = T.client_deals.filter(x => x.deal === b.p_deal)[0]; if (opts.first) { Object.assign(at, opts.first); opts.first = null; }   // somebody else's save, in first
        if (String(b.p_seen) !== String(at.agents)) return r.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"P0001","message":"The agent was changed after this page was opened. Reload the page."}' });
        T.client_deals.forEach(x => { if (x.deal === b.p_deal) Object.assign(x, { agents: b.p_agents, chosen_by: b.p_agents.length ? 'James' : null, chosen_at: b.p_agents.length ? new Date().toISOString() : null }); });
        return r.fulfill({ status: 204, body: '' });
      }
      if (table === 'claim_member' || table === 'my_member') return r.fulfill(json(null));
      if (r.request().method() !== 'GET') return r.fulfill(json([]));
      if (/^deal_/.test(table) && fail > 0) { fail--; return r.abort(); }
      if (table === 'properties' && opts.propertiesFail) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' });
      let rows = T[table] || [];
      for (const [k, v] of u.searchParams) {                     // eq. and in.() only: select, is.null, order and limit are ignored on purpose
        if (/^eq\./.test(v)) rows = rows.filter(x => String(x[k]) === v.slice(3));
        else if (/^in\.\(/.test(v)) { const set = v.slice(4, -1).split(','); rows = rows.filter(x => set.includes(String(x[k]))); }
      }
      r.fulfill(json(rows));
    });
    await page.route('**/auth/v1/user', r => opts.userDown ? r.abort('internetdisconnected') : r.fulfill(json({ id: 'u1', email: 'a@example.com' })));
    await page.route('http://localhost:47610/**', r => r.abort());
    await page.goto(BASE + '/workspace/deals/' + (opts.query || (opts.closings ? '' : '?view=sheets')), { waitUntil: opts.hang ? 'domcontentloaded' : 'networkidle' });
    await page.waitForTimeout(opts.hang ? 900 : 250);
    return { ctx, page, errors, reads, all, posts, again: o => { opts.first = o; }, underDown: () => { opts.underFails = true; } };
  };
  // the printed page as a real PDF: how many pages, and each page's size in points
  const pdfOf = async page => {
    await page.emulateMedia({ media: 'print' });
    await page.evaluate(() => document.fonts.ready);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    await page.emulateMedia({ media: 'screen' });
    const s = pdf.toString('latin1');
    return { pdf, pages: (s.match(/\/Type\s*\/Page[^s]/g) || []).length, boxes: [...new Set((s.match(/\/MediaBox\s*\[[^\]]*\]/g) || []).map(b => b.replace(/[^\d. ]/g, '').trim().split(/\s+/).map(n => Math.round(Number(n))).join(' ')))] };
  };
  const TODAY = (() => { const n = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][n.getMonth()] + ' ' + n.getDate() + ', ' + n.getFullYear(); })();
  const cellsOf = page => page.$$eval('.ts-cell', c => c.map(x => [x.dataset.role, [...x.children].map(k => k.matches('.ts-person') ? [...k.children].map(l => l.innerText.replace(/\s+/g, ' ').trim()).join(' | ') : k.innerText.trim())]));
  const bodyText = page => page.evaluate(() => document.body.innerText);
  const texts = (page, sel) => page.$$eval(sel, els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const has = async (page, sel) => (await page.$(sel)) !== null;
  const dealReads = reads => reads.filter(x => /^deal_/.test(x));
  const param = (read, k) => new URLSearchParams(read.split('?')[1] || '').get(k);
  const state = page => page.evaluate(() => ({ hidden: document.querySelector('main').hidden, refusal: document.querySelector('.ws-refuse') ? document.querySelector('.ws-refuse').innerText.replace(/\s+/g, ' ').trim() : null, board: document.getElementById('board').innerHTML }));
  // a review screenshot: the window is made as tall as the page first, so the phone's tab bar sits at the foot and covers nothing
  const shot = async (page, name) => {
    const w = page.viewportSize().width, h = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOTS, name) });
  };
  let t, p;

  /* ---------- the owner's list: one read, of the light columns only ---------- */
  t = await open();
  p = t.page;
  let dr = dealReads(t.reads);
  check('the list makes two requests, the records and the track record\'s matches for the in-progress ones, and none for people', dr.map(x => x.split('?')[0]), ['deal_records', 'deal_closings']);
  check('the second asks for no price and no address, for the in-progress records alone; the blank form is not asked for', [param(dr[1], 'select'), param(dr[1], 'deal_id'), param(dr[0], 'source_tab')], ['deal_id,state,closed_on', 'in.(' + [D.contract, D.closing, D.open].join(',') + ')', 'neq.TEMPLATE']);
  check('the list\'s read, on its URL: the thirteen light columns, only rows still in their file or fallen through, newest closing first, 1,000 at most, no market filter for the owner',
    [param(dr[0], 'select'), param(dr[0], 'or'), param(dr[0], 'order'), param(dr[0], 'limit'), param(dr[0], 'market')], [LIST_SELECT, '(gone_at.is.null,fell_at.not.is.null)', 'closing_date.desc.nullslast', '1000', null]);
  check('the list\'s read asks for no price, no shares, no terms, no tab title and no person', param(dr[0], 'select').split(',').filter(c => /^(sale_price|shares|terms|source_tab|name|firm|address_line|email|phone|cell|home|office|fax|role|ours|\*)$/.test(c)), []);
  check('the list\'s columns are the ones the page says it reads', await p.evaluate(() => [GVC_DEALS.LIST, GVC_DEALS.DEAL, GVC_DEALS.PEOPLE, GVC_DEALS.CAP]), [LIST_SELECT, DEAL_SELECT, PEOPLE_SELECT, 1000]);
  check('the tab says GVC Workspace, and the one heading is Deal sheets', [await p.title(), await texts(p, 'h1')], ['GVC Workspace', ['Deal sheets']]);
  check('grouped by year of closing, newest first; the in-progress sheets first (none here has a listing) and No closing date last', await texts(p, '.dl-year > h2'), ['No listing matches', '2024', '2023', '2022', 'No closing date']);
  check('a list of 30 or fewer is all open as it was: headings, no folds', [await has(p, 'details'), await has(p, 'summary'), await p.$$eval('.dl-year', s => s.map(x => x.tagName))], [false, false, Array(5).fill('SECTION')]);
  check('each group\'s rows: the address and apartment in weight (a record that left its file is not drawn)', await p.$$eval('.dl-year', s => s.map(x => [...x.querySelectorAll('.dl-row b')].map(b => b.textContent))), [
    ['300 Example Blvd, 2B', '400 Sample Rd', '500 Example Pl'], ['5 Shore Example Rd', '100 Example St, 4A', '12 West 9 Street, 7C'], ['200 Sample Ave, PH', 'No address on the sheet'],
    ['<img src=x onerror="window.__x=1">, "><b>bold</b>'], ['Sample Court']]);
  check('the soft line: our side, co-op or condo, the date words; an unknown side or kind is left out; an in-progress sheet with no listing says its date is the sheet\'s word, and with no date there is no line at all', await p.$$eval('.dl-row', a => a.map(x => x.querySelector('small') ? x.querySelector('small').textContent : '')), [
    'We listed it \u00b7 Co-op \u00b7 The sheet says contract signed Nov 3, 2026', 'The sheet says closing Feb 3, 2027', '', 'Closed May 5, 2024', 'We listed it \u00b7 Co-op \u00b7 Closed Mar 14, 2024', 'We brought the buyer \u00b7 Condo \u00b7 Closed Jan 5, 2024',
    'Both sides \u00b7 Closed Jun 30, 2023', 'Closed Feb 1, 2023', 'Closed Apr 4, 2022', 'Closed']);
  check('an in-progress record with a closing date that nothing confirms is not under its year', await p.$$eval('.dl-year[data-year="lost"] .dl-row b', b => b.map(x => x.textContent).filter(x => x === '400 Sample Rd')), ['400 Sample Rd']);
  check('a row is a link to its deal', await p.$eval('.dl-year[data-year="2024"] .dl-row', a => a.getAttribute('href')), '?id=' + D.nj);
  let body = await bodyText(p), html = await p.content();
  check('the list holds no name, no price and no tab title', [NAMES.test(html), PRICES.test(html), /SECRET TAB TITLE|tab coop|100 Example 4A/.test(html)], [false, false, false]);
  check('every value from a sheet is marked data-raw (the workspace\'s word swaps leave it alone)', await p.$$eval('.dl-row b, .dl-row small', e => e.filter(x => !x.hasAttribute('data-raw')).length), 0);
  check('hostile text in an address is shown as text, never run', [await p.evaluate(() => window.__x), await p.$$eval('.dl img, .dl b b, .dl script', e => e.length)], [undefined, 0]);
  check('the search box: its words, and the browser keeps no history of what is typed', await p.$eval('#dlSearch', e => [e.placeholder, e.getAttribute('autocomplete'), !!document.querySelector('label[for="dlSearch"]')]), ['Search an address', 'off', true]);
  check('no 1,000 line on a short list', await has(p, '#dlCap'), false);

  // search: an address finds, a person finds nothing
  const search = async q => { await p.fill('#dlSearch', q); await p.waitForTimeout(60); return { rows: await p.$$eval('.dl-year li', l => l.filter(x => !x.hidden && x.offsetParent !== null).map(x => x.querySelector('b').textContent)), years: await p.$$eval('.dl-year', s => s.filter(x => !x.hidden).map(x => x.dataset.year)), miss: await p.$eval('#dlNoMatch', e => e.hidden ? null : e.textContent) }; };
  check('search "W 9th" finds 12 West 9 Street, and years with no match fold away', await search('W 9th'), { rows: ['12 West 9 Street, 7C'], years: ['2024'], miss: null });
  check('search by apartment and by building name', [(await search('4a')).rows, (await search('sample court')).rows, (await search('example house')).rows], [['100 Example St, 4A'], ['Sample Court'], ['100 Example St, 4A']]);
  check('search by a person\'s name finds nothing, and says so in the plain line', await search('Pat Sample'), { rows: [], years: [], miss: 'No deal at that address in the record.' });
  check('search by a side, a price or a tab title finds nothing', [(await search('We listed it')).rows, (await search('1250000')).rows, (await search('SECRET TAB')).rows], [[], [], []]);
  check('clearing the search brings every row back', (await search('')).rows.length, 10);
  check('searching made no request', dealReads(t.reads).length, 2);

  // storage, the title, the Ctrl K search
  const stored = await p.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  check('nothing from the tables is in localStorage or sessionStorage', /Example St|Sample|West 9|0d0d0000|deal/i.test(stored), false);
  await p.keyboard.press('Control+k'); await p.waitForTimeout(300);
  if (await has(p, '#wsSearchPop')) { await p.fill('#wsSearchPop input', '100 Example'); await p.waitForTimeout(400); }
  check('Ctrl K opens the workspace search, and it offers no deal record', [await has(p, '#wsSearchPop'), await p.$$eval('#wsSearchPop a[href*="deals"], #wsSearchPop [data-href*="deals"]', e => e.length), /100 Example St, 4A/.test(await p.$eval('#wsSearchPop', e => e.innerText).catch(() => ''))], [true, 0, false]);
  await p.keyboard.press('Escape');
  check('the list: no page errors', t.errors, []);

  // print: neither the list nor a word of it
  await p.emulateMedia({ media: 'print' });
  check('printing the list prints one line and none of the list', [await p.isVisible('#dlMain'), await p.isVisible('.dl-print'), await texts(p, '.dl-print'), /Example St|Sample/.test(await p.$eval('main', m => m.innerText))], [false, true, ['Deal records are not printed from this list.'], false]);
  check('the list\'s print line brings its own half-inch margin, and the shell is off the paper', [await p.$eval('.dl-print', e => getComputedStyle(e).paddingLeft), await p.$$eval('.top, .foot, .skip-link', e => e.filter(x => x.checkVisibility()).length)], ['48px', 0]);
  await p.emulateMedia({ media: 'screen' });
  check('on screen that line is not shown', await p.isVisible('.dl-print'), false);
  check('the list has no print button and no transaction sheet', [await has(p, '#dsPrint'), await has(p, '.ts')], [false, false]);
  await t.ctx.close();

  /* ---------- who gets in, and who makes no request at all ---------- */
  for (const who of ['owner', 'admin', 'ops']) {
    t = await open({ who });
    const s = await state(t.page);
    check(who + ': let in, the list is drawn, the footer has the Track record link', [s.hidden, s.refusal, await has(t.page, '#dlMain'), await t.page.$eval('.foot-links [data-foot="deals"]', a => [a.hidden, a.textContent, a.getAttribute('href')])], [false, null, true, [false, 'Track record', '../deals/']]);
    await t.ctx.close();
  }
  for (const who of ['shared']) {   // an agent and marketing: with the track record, below
    for (const query of ['', '?id=' + D.coop]) {
      t = await open({ who, query });
      const s = await state(t.page);
      check(who + ' on ' + (query ? 'a deal' : 'the list') + ': the page is not theirs, nothing is drawn, and NO request reaches either deal table', [s.hidden, s.refusal, s.board, dealReads(t.reads)], [true, REFUSAL, '', []]);
      check(who + ' on ' + (query ? 'a deal' : 'the list') + ': no name, price or address anywhere, no footer link, no page errors', [NAMES.test(await t.page.content()), /Example St/.test(await bodyText(t.page)), await t.page.$eval('.foot-links [data-foot="deals"]', a => a.hidden), t.errors], [false, false, true, []]);
      await t.page.emulateMedia({ media: 'print' });
      check(who + ' on ' + (query ? 'a deal' : 'the list') + ': no print button, no sheet, and printing puts nothing on the paper', [await has(t.page, '#dsPrint'), await has(t.page, '.ts'), (await bodyText(t.page)).trim()], [false, false, '']);
      await t.ctx.close();
    }
  }
  // the owner viewing as someone: the page is drawn as that person would get it
  for (const [key, query] of [['agent-nyc', ''], ['agent-nyc', '?id=' + D.coop], ['agent-nj', ''], ['site', '']]) {
    t = await open({ who: 'owner', viewAs: key, query });
    await t.page.waitForTimeout(300);
    check('the owner viewing as ' + key + (query ? ' on a deal' : '') + ': nothing is fetched from either deal table and nothing is drawn', [dealReads(t.reads), NAMES.test(await t.page.content()), /Example St/.test(await bodyText(t.page))], [[], false, false]);
    if (key !== 'site') check('the owner viewing as ' + key + (query ? ' on a deal' : '') + ': the plain line that the sheets are not theirs', await texts(t.page, '#dsClosed b'), ['Deal sheets are open to admins and ops managers.']);
    await t.ctx.close();
  }
  t = await open({ who: 'owner', viewAs: 'ops-nyc' });
  check('the owner viewing as the New York ops manager: the read is narrowed as hers would be', dealReads(t.reads).map(x => param(x, 'market')), ['in.(NYC)', 'in.(NYC)']);
  await t.ctx.close();
  t = await open({ who: 'owner', viewAs: 'admin' });
  check('the owner viewing as Jonathan: the list, with no market filter', [await has(t.page, '#dlMain'), dealReads(t.reads).map(x => param(x, 'market'))], [true, [null, null]]);
  await t.ctx.close();
  // no role, an unknown role, a check that failed, the shell's 20-second fallback
  for (const [name, opts, gateWords] of [['no role', { who: 'none' }, 'Not on the team list'], ['an unknown role', { who: 'unknown' }, null], ['a failed account check', { checkFails: true }, 'Couldn\'t check your account'], ['the shell\'s 20-second fallback', { hang: true, fastFallback: true }, null]]) {
    for (const query of ['', '?id=' + D.coop]) {
      t = await open(Object.assign({ query }, opts));
      if (opts.checkFails) await t.page.waitForSelector('#gate b', { timeout: 30000 }).catch(() => {});   // the members read is retried before the page gives up
      const s = await state(t.page);
      check(name + (query ? ', a deal' : ', the list') + ': the page draws nothing from the tables and makes no request to them', [s.board, dealReads(t.reads), NAMES.test(await t.page.content())], ['', [], false]);
      if (gateWords) check(name + (query ? ', a deal' : ', the list') + ': the plain line', (await texts(t.page, '#gate b'))[0], gateWords);
      if (opts.hang) check(name + ': the shell did show the page (so the page\'s own gate is what held)', [await t.page.evaluate(() => document.body.classList.contains('who-ready')), s.hidden], [true, false]);
      check(name + (query ? ', a deal' : ', the list') + ': the footer has no Deal records link', await t.page.$eval('.foot-links [data-foot="deals"]', a => a.hidden), true);
      await t.ctx.close();
    }
  }

  // the account check got no answer at all: a plain line, never a blank page, nothing read, and a reload opens it once it answers
  for (const query of ['./', '', '?id=' + D.coop]) {
    const o = { query, userDown: true };
    t = await open(o);
    check('no answer to the account check, ' + (query || 'the sheets') + ': it says so, and reads nothing', [/Reload the page/.test(await t.page.textContent('#gate')), await t.page.isVisible('#gate'), dealReads(t.reads)], [true, true, []]);
    o.userDown = false;
    await t.page.reload(); await t.page.waitForTimeout(900);
    check('no answer to the account check, ' + (query || 'the sheets') + ': a reload opens it', [await t.page.isVisible('#gate'), await t.page.evaluate(() => !!document.getElementById('board').dataset.view), t.errors], [false, true, []]);
    await t.ctx.close();
  }

  /* ---------- an ops manager: their own markets, on the URL and on the page ---------- */
  t = await open({ who: 'ops' });
  dr = dealReads(t.reads);
  check('a New York ops manager: the read carries market=in.(NYC), and the New Jersey record is not on the page', [dr.map(x => param(x, 'market')), (await bodyText(t.page)).includes('5 Shore Example Rd'), (await bodyText(t.page)).includes('100 Example St, 4A')], [['in.(NYC)', 'in.(NYC)'], false, true]);
  await t.ctx.close();
  t = await open({ who: 'opsNjFl' });
  check('a New Jersey and Florida ops manager: market=in.(NJ,FL), and only their record is drawn', [dealReads(t.reads).map(x => param(x, 'market')), await texts(t.page, '.dl-row b')], [['in.(NJ,FL)'], ['5 Shore Example Rd']]);
  await t.ctx.close();
  t = await open({ who: 'opsNjFl', query: '?id=' + D.coop });
  dr = dealReads(t.reads);
  check('that ops manager on a New York deal: the record is asked for with their markets, it is not theirs, and its people are never asked for', [dr.map(x => x.split('?')[0]), param(dr[0], 'market'), await texts(t.page, '#dsNone b'), NAMES.test(await t.page.content())], [['deal_records'], 'in.(NJ,FL)', ['That deal is not in the record.'], false]);
  await t.ctx.close();
  for (const query of ['', '?id=' + D.coop]) {
    t = await open({ who: 'opsNone', query });
    check('an ops manager with no market' + (query ? ', a deal' : '') + ': the plain line and no read at all', [dealReads(t.reads), await texts(t.page, query ? '#dsNone b' : '#dlEmpty')], [[], [query ? 'That deal is not in the record.' : 'No deal records for your markets.']]);
    await t.ctx.close();
  }

  /* ---------- one deal: a co-op, laid out as the sheet ---------- */
  for (const [name, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    t = await open({ query: '?id=' + D.coop, viewport: vp });
    p = t.page;
    if (name === 'desktop') {
      dr = dealReads(t.reads);
      check('a deal makes two requests, the record and then its people', dr.map(x => x.split('?')[0]), ['deal_records', 'deal_parties']);
      check('the record\'s read, on its URL: this id, still in its file or fallen through, the eighteen columns, no market filter for the owner', [param(dr[0], 'id'), param(dr[0], 'or'), param(dr[0], 'select'), param(dr[0], 'market')], ['eq.' + D.coop, '(gone_at.is.null,fell_at.not.is.null)', DEAL_SELECT, null]);
      check('the people\'s read, on its URL: this deal, by position, 100 at most, the twelve columns', [param(dr[1], 'deal_id'), param(dr[1], 'order'), param(dr[1], 'limit'), param(dr[1], 'select')], ['eq.' + D.coop, 'position', '100', PEOPLE_SELECT]);
      check('the tab still says GVC Workspace, and no address is in the page\'s title', [await p.title(), await p.evaluate(() => document.title)], ['GVC Workspace', 'GVC Workspace']);
      check('the heading: the address and apartment; under it the building, co-op, our side', [await texts(p, '.ds-head h1'), await texts(p, '.ds-sub')], [['100 Example St, 4A'], ['Example House \u00b7 Co-op \u00b7 We listed it']]);
      check('the parts, in the sheet\'s order', await p.$$eval('#dsMain > *', e => e.map(x => x.id || x.className)), ['dsBack', 'ds-head', 'dsDeal', 'ds-cols', 'dsFrom']);
      check('inside the columns: People, then Terms and dates', await p.$$eval('.ds-cols > *', e => e.map(x => x.id)), ['dsPeople', 'dsTerms']);
      check('The deal: price, shares, contract, closing, each from its own column', await p.$$eval('#dsDeal .ds-fact', e => e.map(x => [x.dataset.term, x.querySelector('dt').textContent, x.querySelector('dd').textContent])),
        [['salePrice', 'Sale price', '$1,250,000'], ['shares', 'Shares', '450'], ['signedContract', 'Contract signed', 'Jan 10, 2024'], ['closingDate', 'Closing', 'Mar 14, 2024']]);
      check('Terms and dates: every other kept term, in the table\'s order and under its labels; a head term is not drawn again, an unknown key is not drawn at all',
        await p.$$eval('#dsTerms .ds-row', e => e.map(x => [x.dataset.term, x.querySelector('dt').textContent, x.querySelector('dd').textContent])), [
          ['askingPrice', 'Asking price', '$1,300,000'], ['maintenance', 'Maintenance', '$1,900 incl. electric'], ['flipTax', 'Flip tax', '2% paid by seller'], ['commission', 'Commission', '5'], ['referral', 'Referral', '25% to Sample Referral Co'], ['financing', 'Financing', '75%'],
          ['inclusions', 'Inclusions', 'Washer, dryer, all window treatments'], ['listingNumber', 'Listing number', 'L-0000123'], ['exclusiveDate', 'Listed on', 'Sep 1, 2023'], ['acceptedOffer', 'Accepted offer', 'Dec 1, 2023'], ['interviewDate', 'Board interview', 'week of 2/12'], ['boardApproved', 'Board approved', 'Feb 20, 2024']]);
      check('the terms keep the table\'s order', await p.$$eval('#dsTerms .ds-row', e => e.map(x => x.dataset.term)), DS.TERMS.map(x => x[0]).filter(k => ['askingPrice', 'maintenance', 'flipTax', 'commission', 'referral', 'financing', 'inclusions', 'listingNumber', 'exclusiveDate', 'acceptedOffer', 'interviewDate', 'boardApproved'].includes(k)));
      check('the unknown key\'s value is nowhere on the page', (await p.content()).includes('NOT A KEPT TERM'), false);
      check('People of a deal we listed: Other side, Our side, Building, each holding its roles in order, the role heading plural when there are several', await p.$$eval('.ds-grp', g => g.map(x => [x.querySelector('h3').textContent, [...x.querySelectorAll('.ds-role')].map(r => [r.dataset.role, r.querySelector('h4').textContent])])), [
        ['Other side', [['purchaser_attorney', 'Purchaser\'s attorney'], ['buyer_agent', 'Buyer\'s agent'], ['purchaser', 'Purchaser']]],
        ['Our side', [['seller_attorney', 'Seller\'s attorney'], ['seller_agent', 'Seller\'s agent'], ['seller', 'Sellers']]],
        ['Building', [['manager', 'Managing agent'], ['manager_assistant', 'Assistant'], ['closing_agent', 'Closing agent']]]]);
      check('several people in one role: the role heading once, each person a name row (a paragraph, never a heading), the second with a 1px line above and 16px between', await p.$eval('.ds-role[data-role="seller"]', r => { const ps = [...r.querySelectorAll('.ds-person')], cs = getComputedStyle(ps[1]);
        return [r.querySelectorAll('h4').length, r.querySelectorAll('h1,h2,h3,h4,h5,h6').length, ps.map(x => x.querySelector('.ds-name').tagName), cs.borderTopWidth, cs.borderTopStyle, parseFloat(cs.marginTop) + parseFloat(cs.paddingTop), getComputedStyle(ps[0]).borderTopWidth, getComputedStyle(ps[0].querySelector('.ds-name')).fontSize]; }),
        [1, 1, ['P', 'P'], '1px', 'solid', 16, '0px', '16px']);
      check('people within a role are in the sheet\'s position order', await texts(p, '.ds-role[data-role="seller"] .ds-name'), ['Pat Sample', 'Sam Sample']);
      check('a person: name first, the firm beneath, the address, then each number that exists with its label, then the email', await p.$eval('.ds-role[data-role="seller_attorney"] .ds-person', x => [...x.children].map(c => c.className + ': ' + c.innerText.replace(/\s+/g, ' ').trim())),
        ['ds-name: Alex Sample', 'ds-firm: Sample & Sample LLP', 'ds-addr: 1 Example Plaza, New York', 'ds-lines: Office 212-555-0103 Email alex@example.com Fax 212-555-0113']);
      check('a number is a tel: link of its digits; a fax is plain text; an email is a mailto: link', await p.$$eval('.ds-role[data-role="seller_attorney"] .ds-lines li', l => l.map(x => [x.querySelector('.ds-k').textContent, (x.querySelector('a') || {}).href || null])),
        [['Office', 'tel:2125550103'], ['Email', 'mailto:alex@example.com'], ['Fax', null]]);
      check('a number with words in it stays plain text; an email with a plus is encoded in its link', await p.$$eval('.ds-role[data-role="seller"] .ds-person:first-of-type .ds-lines li', l => l.map(x => [x.querySelector('.ds-k').textContent, x.querySelector('a') ? x.querySelector('a').getAttribute('href') : 'plain: ' + x.querySelector('.ds-v').textContent])),
        [['Note', 'plain: 212-555-0101 ext 4'], ['Email', 'mailto:pat%2Bdeal@example.com']]);
      check('an email that is not one stays plain text and is labelled Note, never Email', await p.$$eval('.ds-role[data-role="manager_assistant"] .ds-lines li', l => l.map(x => [x.querySelector('.ds-k').textContent, !!x.querySelector('a'), x.querySelector('.ds-v').textContent])), [['Note', false, 'lee at example dot com']]);
      check('a contact line: the label in a 56px column, the value beside it, 44px to tap with no padding stacked on the height', await p.$eval('.ds-role[data-role="seller_attorney"] .ds-lines li', li => { const k = li.querySelector('.ds-k').getBoundingClientRect(), a = li.querySelector('a').getBoundingClientRect(), cs = getComputedStyle(li), h4 = getComputedStyle(li.closest('.ds-role').querySelector('h4'));
        return [Math.round(a.left - k.left), Math.round(li.getBoundingClientRect().height), Math.round(a.height), cs.paddingTop + cs.paddingBottom, h4.fontSize]; }), [56, 44, 44, '0px0px', '12px']);
      check('our own agent\'s line says GVC', await texts(p, '.ds-role[data-role="seller_agent"] .ds-name'), ['Avery Sample GVC']);
      check('the last line: the file and tab it came from, and that it was corrected', await texts(p, '#dsFrom'), ['From the closed-deals sheet, tab 100 Example 4A. Corrected by Matt.']);
      check('a link back to the list, and no link to a listing', [await p.$eval('#dsBack', a => [a.textContent, a.getAttribute('href')]), await p.$$eval('#dsMain a[href*="job/"]', a => a.length)], [['Back to the deal sheets', '?view=sheets'], 0]);
      check('every value from the sheet is marked data-raw', await p.$$eval('.ds-head h1, .ds-sub, .ds-sec dd, .ds-name span:not(.ds-ours), .ds-firm, .ds-addr, .ds-lines a, .ds-v, #dsFrom', e => e.filter(x => !x.closest('[data-raw]')).length), 0);
      check('nothing to copy, export or edit with: no input, and one button only, the print button', [await p.$$eval('#dsMain input, #dsMain textarea, #dsMain select', e => e.length), await p.$$eval('#dsMain button', e => e.map(x => x.id))], [0, ['dsPrint']]);
      check('the print button: its words, in the header after the title, with one soft line beneath that is not a sub line', await p.$eval('#dsPrint', b => [b.textContent, b.type, !!b.closest('.ds-head'), b.closest('.ds-head').firstElementChild.className, b.parentElement.querySelector('p').textContent, b.parentElement.querySelector('p').className]),
        ['Print the transaction sheet', 'button', true, 'ds-headline', 'Choose Save as PDF to send it.', 'ds-hint']);
      for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
        await p.setViewportSize(vp);
        check('the print button reads as the page\'s one action at ' + vp.width + ' wide: 44px tall, a navy 1px outline, navy words, no fill, the corners of the workspace\'s buttons', await p.$eval('#dsPrint', b => { const c = getComputedStyle(b); return [Math.round(b.getBoundingClientRect().height), c.borderTopWidth, c.borderTopColor, c.color, c.backgroundColor, c.borderTopLeftRadius]; }), [44, '1px', 'rgb(0, 39, 58)', 'rgb(0, 39, 58)', 'rgba(0, 0, 0, 0)', vp.width > 720 ? '999px' : '12px']);
      }
      await p.setViewportSize({ width: 1280, height: 900 });
      check('on a wide screen the button sits right of the title', await p.evaluate(() => { const b = document.getElementById('dsPrint').getBoundingClientRect(), h = document.querySelector('.ds-head h1').getBoundingClientRect(), hd = document.querySelector('.ds-head').getBoundingClientRect(); return [b.left >= h.right - 1, Math.round(hd.right - b.right)]; }), [true, 0]);
      const st = await p.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
      check('a deal: nothing from the tables in localStorage or sessionStorage', /Example St|Sample|0d0d0000|1250000|deal/i.test(st), false);
      // the button: one call to window.print, and not one request
      check('on screen the transaction sheet is drawn but not shown', [await has(p, '.dl-print .ts'), await p.isVisible('.ts')], [true, false]);
      await p.evaluate(() => { window.__prints = 0; window.print = () => { window.__prints++; }; document.getElementById('tsDate').textContent = 'stale'; });
      const before = t.all.length;
      await p.click('#dsPrint'); await p.waitForTimeout(300);
      check('the button calls window.print once, writes the day of printing, and makes no request of any kind', [await p.evaluate(() => window.__prints), await texts(p, '#tsDate'), t.all.length - before, dealReads(t.reads).length], [1, [TODAY], 0, 2]);
      await p.evaluate(() => { document.getElementById('tsDate').textContent = 'stale'; window.dispatchEvent(new Event('beforeprint')); });
      check('a print started any other way (Ctrl P) writes the day too', await texts(p, '#tsDate'), [TODAY]);
      check('printing changes nothing in storage and the tab still says GVC Workspace', [/Example St|Sample|0d0d0000|1250000|deal/i.test(await p.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]))), await p.title()], [false, 'GVC Workspace']);

      await p.emulateMedia({ media: 'print' });
      await p.evaluate(() => document.fonts.ready);
      check('in print the screen layout and the whole shell are gone and only the sheet shows', [await p.isVisible('#dsMain'), await p.isVisible('#dsPrint'), await p.isVisible('.ts'),
        await p.$$eval('.top, .foot, .banner, .skip-link, .viewas, #gate', e => e.filter(x => x.checkVisibility()).length), await p.evaluate(() => [...document.body.children].filter(e => e.tagName !== 'SCRIPT' && e.tagName !== 'MAIN' && e.checkVisibility()).map(e => e.tagName + '.' + e.className))], [false, false, true, 0, []]);
      check('in print the sheet starts at the paper\'s own corner on a white ground: no shell padding left around it', await p.evaluate(() => { const r = document.querySelector('.ts').getBoundingClientRect(), cs = getComputedStyle(document.querySelector('.ts'));
        return [Math.round(r.left), Math.round(r.top + scrollY), getComputedStyle(document.body).backgroundColor, getComputedStyle(document.documentElement).backgroundColor, cs.paddingTop, cs.paddingLeft, cs.paddingBottom]; }), [0, 0, 'rgb(255, 255, 255)', 'rgb(255, 255, 255)', '48px', '52.8px', '43.2px']);
      check('the sheet\'s heading: Transaction sheet, the address, the building and Co-op (not our side); the team at the right', [await texts(p, '.ts-label'), await texts(p, '.ts-title'), await texts(p, '.ts-sub'), await texts(p, '.ts-team')], [['TRANSACTION SHEET'], ['100 Example St, 4A'], ['Example House \u00b7 Co-op'], ['The GVC Team Douglas Elliman']]);
      check('The parties: the paper form\'s pairs in order, each cell headed by its role; a seller and a purchaser by name only, a professional with firm, address and business lines, ours as The GVC Team, the assistant under the managing agent', await cellsOf(p), [
        ['seller', ['SELLERS', 'Pat Sample', 'Sam Sample']], ['purchaser', ['PURCHASER', 'Robin Sample']],
        ['seller_attorney', ['SELLER\'S ATTORNEY', 'Alex Sample | Sample & Sample LLP | 1 Example Plaza, New York | Office 212-555-0103 Fax 212-555-0113 Email alex@example.com']], ['purchaser_attorney', ['PURCHASER\'S ATTORNEY', 'Jamie Sample | Example & Example PC | Office 212-555-0104']],
        ['seller_agent', ['SELLER\'S AGENT', 'Avery Sample | The GVC Team']], ['buyer_agent', ['BUYER\'S AGENT', 'Jordan Sample | Sample Realty | Office 212-555-0106']],
        ['manager', ['MANAGING AGENT', 'Morgan Sample | Sample Management Co | Office 212-555-0107 Fax 212-555-0117', 'ASSISTANT | Lee Sample | Email lee at example dot com']], ['closing_agent', ['CLOSING AGENT', 'Casey Sample | Phone 212-555-0109']]]);
      check('The deal opens with the four head figures as a strip, then only the sent terms, in the printed order', [await p.$$eval('.ts-fig', e => e.map(x => [x.dataset.term, x.querySelector('dt').textContent, x.querySelector('dd').textContent])), await p.$$eval('.ts-row', e => e.map(x => [x.dataset.term, x.querySelector('dt').textContent, x.querySelector('dd').textContent]))], [[
        ['salePrice', 'Sale price', '$1,250,000'], ['shares', 'Shares', '450'], ['signedContract', 'Contract signed', 'Jan 10, 2024'], ['closingDate', 'Closing', 'Mar 14, 2024']], [
        ['maintenance', 'Maintenance', '$1,900 incl. electric'], ['flipTax', 'Flip tax', '2% paid by seller'], ['financing', 'Financing', '75%'], ['inclusions', 'Inclusions', 'Washer, dryer, all window treatments']]]);
      check('a fax-weight page: values and body text at 500 (labels heavier), the sub line and the footer at 500, the footer 7.5pt, ligatures off everywhere', await p.evaluate(() => { const c = s => getComputedStyle(document.querySelector(s));
        return [c('.ts').fontWeight, c('.ts-row dd').fontWeight, c('.ts-row dt').fontWeight, c('.ts-lines dt').fontWeight, c('.ts-sub').fontWeight, c('.ts-foot').fontWeight, c('.ts-foot').fontSize, c('.ts-fig dd').fontWeight, [...document.querySelectorAll('.ts, .ts *')].filter(e => getComputedStyle(e).fontVariantLigatures !== 'none').length]; }),
        ['500', '500', '700', '700', '500', '500', '10px', '700', 0]);
      const CSS = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'deals.css'), 'utf8');
      check('the rules, as written (the browser rounds a hairline to a whole pixel, so the stylesheet is read): 1.2pt under the title, .8pt navy section underlines, .5pt solid #9aa8b0 party rows, a .5pt strip hairline, the assistant\'s .5pt rule; no opacity, and nothing over 1px on screen',
        [/\.ts-head\{[^}]*border-bottom:1\.2pt solid var\(--gvc-navy\)/.test(CSS), /\.ts-sec h3\{[^}]*border-bottom:\.8pt solid var\(--gvc-navy\)/.test(CSS), /--ts-soft:#9aa8b0/.test(CSS), /\.ts-pair\{[^}]*border-bottom:\.5pt solid var\(--ts-soft\)/.test(CSS),
         /\.ts-strip\{[^}]*border-bottom:\.5pt solid var\(--ts-soft\)/.test(CSS), /\.ts-person\.ts-under\{[^}]*border-left:\.5pt solid var\(--ts-soft\)/.test(CSS), /\.ts[^{]*\{[^}]*opacity/.test(CSS.slice(CSS.indexOf('@media print')))], [true, true, true, true, true, true, false]);
      check('the head strip: four figures sharing the row evenly, the label 7pt, the value 13pt, a .5pt hairline beneath; three or two would share it evenly too', await p.evaluate(() => { const s = document.querySelector('.ts-strip'), figs = [...s.children], w = figs.map(f => Math.round(f.getBoundingClientRect().width)), c = x => getComputedStyle(x), dd = c(figs[0].querySelector('dd')), dt = c(figs[0].querySelector('dt'));
        return [figs.length, Math.max(...w) - Math.min(...w) <= 1, dt.fontSize, dd.fontSize, c(s).borderBottomWidth, c(s).borderBottomColor, c(s).opacity]; }), [4, true, '10.64px', '19.76px', '1px', 'rgb(154, 168, 176)', '1']);
      check('the rules: 1.2pt under the title, .8pt navy under each section heading, .5pt solid #9aa8b0 between party rows (no opacity), none under the last row, none between the heading and the first row', await p.evaluate(() => { const c = s => getComputedStyle(document.querySelector(s)), pairs = [...document.querySelectorAll('.ts-pair')].map(x => getComputedStyle(x));
        return [c('.ts-head').borderBottomWidth, c('.ts-sec h3').borderBottomWidth, c('.ts-sec h3').borderBottomColor, pairs.map(x => [x.borderBottomWidth, x.borderBottomColor, x.opacity, x.borderTopWidth]), c('#tsParties h3 + .ts-pair').borderTopWidth]; }),
        ['1px', '1px', 'rgb(0, 39, 58)', [['1px', 'rgb(154, 168, 176)', '1', '0px'], ['1px', 'rgb(154, 168, 176)', '1', '0px'], ['1px', 'rgb(154, 168, 176)', '1', '0px'], ['0px', 'rgb(0, 39, 58)', '1', '0px']], '0px']);
      check('the assistant is a sub-entry of the managing agent: a small label, indented .14in under a .5pt lighter rule, .09in above', await p.evaluate(() => { const a = document.querySelector('.ts-under'), c = getComputedStyle(a), r = a.getBoundingClientRect(), m = a.previousElementSibling.getBoundingClientRect(); return [a.querySelector('.ts-small').textContent, c.marginLeft, c.marginTop, c.borderLeftWidth, c.borderLeftColor, Math.round(r.left - m.left)]; }),
        ['Assistant', '13.44px', '8.64px', '1px', 'rgb(154, 168, 176)', 13]);
      const paper = await p.$eval('main', m => m.innerText);
      check('the printed page holds no commission, referral, asking price, listing number or date, and no progress date, though the record has them all',
        [/commission|referral|asking|listing number|listed on|accepted offer|board|1,300,000|L-0000123|Sep 1, 2023|Dec 1, 2023|week of 2\/12|Feb 20, 2024/i.test(paper), /NOT A KEPT TERM/.test(paper)], [false, false]);
      check('the printed page holds no seller\'s or purchaser\'s address, phone or email, nobody\'s cell or home number, and no line labelled Note', [/77 Private|Sampleton|\(917\) 555-0102|robin@example|212-555-0101|pat\+deal/.test(paper), /\bnote\b|\bcell\b|\bhome\b/i.test(paper)], [false, false]);
      check('the printed page holds no source line and no "Corrected by"', /closed-deals|100 Example 4A|\btab\b|corrected|we listed it/i.test(paper), false);
      check('the footer: the team at the left, the day of printing at the right', await texts(p, '.ts-foot > span'), ['The GVC Team \u00b7 Douglas Elliman', 'Printed ' + TODAY]);
      check('every value from the record on the sheet is marked data-raw', await p.$$eval('.ts-title, .ts-sub, .ts-name, .ts-firm, .ts-addr, .ts dd', e => e.filter(x => !x.hasAttribute('data-raw')).length), 0);
      check('the sheet\'s faces are the printed Cheat Sheet\'s static families, and its ink is navy', await p.evaluate(() => { const f = s => getComputedStyle(document.querySelector(s)).fontFamily.split(',')[0].replace(/"/g, '').trim(); return [f('.ts-title'), f('.ts'), f('.ts-name'), f('.ts-label'), f('.ts-cell h4'), f('.ts-row dt'),
        getComputedStyle(document.querySelector('.ts')).color, [...document.fonts].filter(x => x.status === 'loaded').map(x => x.family.replace(/"/g, '')).filter((x, i, a) => a.indexOf(x) === i && /Playfair|Raleway|Nunito/.test(x)).sort()]; }),
        ['Playfair Display', 'Raleway', 'Raleway', 'Nunito Sans', 'Nunito Sans', 'Nunito Sans', 'rgb(0, 39, 58)', ['Nunito Sans', 'Playfair Display', 'Raleway']]);
      check('a form to fax: hairlines only (nothing 2px or more), no fill, no picture, icon, card or pill', await p.evaluate(() => { const all = [document.querySelector('.ts'), ...document.querySelectorAll('.ts *')]; return [
        all.filter(e => ['Top', 'Bottom', 'Left', 'Right'].some(s => parseFloat(getComputedStyle(e)['border' + s + 'Width']) >= 2)).length, all.filter(e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)' || getComputedStyle(e).backgroundImage !== 'none').length,
        document.querySelectorAll('.ts img, .ts svg, .ts .ph, .ts .card, .ts .chip, .ts a, .ts button').length]; }), [0, 0, 0]);
      check('the sheet fits the paper\'s width: nothing past the right edge of a Letter page', await p.evaluate(() => { const w = document.querySelector('.ts').getBoundingClientRect().right; return [...document.querySelectorAll('.ts *')].filter(e => e.getBoundingClientRect().right > w + 1).length; }), 0);
      await p.emulateMedia({ media: 'screen' });
      const one = await pdfOf(p);
      check('printed for real: one US Letter page (612 by 792 points)', [one.pages, one.boxes], [1, ['0 0 612 792']]);
    }
    const m = await p.evaluate(() => { const b = document.querySelector('.ds').getBoundingClientRect(), mn = document.querySelector('main').getBoundingClientRect(); return {
      sideways: document.documentElement.scrollWidth > window.innerWidth, over: [...document.querySelectorAll('.ds *')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 1).length,
      col: Math.round(b.width), centred: Math.abs((b.left - mn.left) - (mn.right - b.right)) <= 2, tap: [...document.querySelectorAll('.ds a')].map(a => Math.round(a.getBoundingClientRect().height)),
      cards: document.querySelectorAll('.ds .card, .ds table, .ds img, .ds svg, .ds .ph, .ds .chip').length }; });
    check('a deal at ' + name + ': no sideways scroll, nothing past the right edge, one column no wider than 720', [m.sideways, m.over, m.col <= (name === 'desktop' ? 1040 : 720)], [false, 0, true]);
    check('a deal at ' + name + ': every link (back, each number, each email) is at least 44 px tall', m.tap.filter(h => h < 44), []);
    check('a deal at ' + name + ': a document, not a dashboard: no card, table, picture, icon or pill inside it', m.cards, 0);
    if (name === 'desktop') check('a deal on a desktop: the column is centred', m.centred, true);
    const lay = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), pe = r('#dsPeople'), te = r('#dsTerms'), row = document.querySelector('#dsTerms .ds-row'), dt = row.querySelector('dt'), dd = row.querySelector('dd'),
      cs = getComputedStyle(dd), edge = e => ['Top', 'Bottom'].some(s => parseFloat(getComputedStyle(e)['border' + s + 'Width']) >= 2 && getComputedStyle(e)['border' + s + 'Style'] !== 'none');
      return { beside: te.left >= pe.right - 1, below: te.top >= pe.bottom - 1, ratio: Math.round(pe.width / te.width * 10), labels: Math.round(dt.getBoundingClientRect().width / dd.getBoundingClientRect().width * 100), dd: [cs.fontSize, cs.fontWeight], dtPad: getComputedStyle(dt).paddingTop,
        heavy: [...document.querySelectorAll('main, main *')].filter(edge).map(e => e.className), peopleFirst: pe.top < te.top + 1 || te.left > pe.left }; });
    check('a deal at ' + name + ': ' + (name === 'desktop' ? 'people on the left and terms on the right, 7 parts to 5' : 'one column, people above terms'), name === 'desktop' ? [lay.beside, lay.ratio] : [lay.below], name === 'desktop' ? [true, 14] : [true]);
    check('a deal at ' + name + ': terms in 4fr and 7fr columns, the value 15px at weight 600, the label 1px down so baselines sit together', [lay.labels, lay.dd, lay.dtPad], [57, ['15px', '600'], '1px']);
    check('a deal at ' + name + ': one heavy navy rule on the page (under the header), not two', lay.heavy, ['ds-head']);
    if (name === 'phone') check('a deal on a phone: the print button sits under the sub line, 44px tall, with its hint inside the page', await p.evaluate(() => { const b = document.getElementById('dsPrint').getBoundingClientRect(), s = document.querySelector('.ds-sub').getBoundingClientRect(), h = document.querySelector('.ds-hint').getBoundingClientRect();
      return [b.top >= s.bottom, Math.round(b.height), h.top >= b.bottom, h.right <= window.innerWidth]; }), [true, 44, true, true]);
    check('a deal at ' + name + ': no page errors', t.errors, []);
    await t.ctx.close();
  }
  // the other two readers print too; their reads are what they were
  for (const who of ['admin', 'ops']) {
    t = await open({ who, query: '?id=' + D.coop });
    check(who + ' on a deal: the print button and the sheet are there, and the reads are the same two', [await has(t.page, '#dsPrint'), await has(t.page, '.dl-print .ts'), dealReads(t.reads).map(x => x.split('?')[0]), dealReads(t.reads).map(x => param(x, 'select'))], [true, true, ['deal_records', 'deal_parties'], [DEAL_SELECT, PEOPLE_SELECT]]);
    await t.ctx.close();
  }

  /* ---------- the printed sheet: the fullest usual deal on one page, an overlong one on two, a sparse one set larger ---------- */
  /* ---------- a deal that fell through (0065) ---------- */
  {
    const FELL = () => RECORDS.map(r => Object.assign({}, r)).concat([rec('full', { source: 'nyc-progress', side: 'list', address: '600 Fell Example St', unit: '1', kind: 'coop', contract_date: '2026-11-03', fell_at: '2026-12-02T15:00:00Z' }),
      rec('long', { source: 'nyc-progress', side: 'list', address: '700 Fell Example St', unit: '2', fell_at: '2026-12-05T15:00:00Z', gone_at: '2026-12-20T00:00:00Z' })]);
    const box = pg => pg.$eval('#dsFell', b => b.innerText.replace(/\s+/g, ' ').trim()), btn = pg => pg.$eval('#dsBackOn', b => [b.textContent, b.disabled, Math.round(b.getBoundingClientRect().height)]);
    t = await open({ records: FELL() });
    check('fell through, the list: a group of their own at the foot, newest first, kept after the tab left its file', [(await texts(t.page, '.dl-year > h2')).slice(-1), await t.page.$$eval('.dl-year', s => [...s[s.length - 1].querySelectorAll('.dl-row b')].map(b => b.textContent)), t.errors], [['Fell through'], ['700 Fell Example St, 2', '600 Fell Example St, 1'], []]);
    await t.ctx.close();
    for (const who of ['owner', 'admin', 'ops']) {
      t = await open({ who, query: '?id=' + D.full, records: FELL(), viewport: { width: 390, height: 844 } });
      check('fell through, ' + who + ': the day and one quiet button, a full tap high, inside a phone\'s width', [await box(t.page), await btn(t.page), await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)], ['Fell through Dec 2, 2026 Put it back in progress', ['Put it back in progress', false, 44], true]);
      if (SHOTS) await t.page.screenshot({ path: require('path').join(SHOTS, 'fell-' + who + '.png') });
      await t.page.click('#dsBackOn'); await t.page.waitForFunction(() => document.activeElement.tagName === 'H1');
      check('fell through, ' + who + ': pressed, it asks once and the page is drawn again without it, the title focused', [t.posts, await t.page.evaluate(() => document.activeElement.tagName), [await has(t.page, '#dsFell'), await has(t.page, '#dsPrint')], t.errors], [[JSON.stringify({ p_id: D.full })], 'H1', [false, true], []]);
      await t.ctx.close();
    }
    t = await open({ query: '?id=' + D.long, records: FELL() });
    check('fell through and gone from its file: the day, and no button (with the mark off no page would show it)', [await box(t.page), await has(t.page, '#dsBackOn'), t.errors], ['Fell through Dec 5, 2026', false, []]);
    if (SHOTS) await t.page.screenshot({ path: require('path').join(SHOTS, 'fell-gone.png') });
    await t.ctx.close();
    t = await open({ query: '?id=' + D.full, records: FELL(), backFails: true });
    await t.page.click('#dsBackOn'); await t.page.waitForFunction(() => document.getElementById('dsFellMsg').textContent);
    check('fell through, a press that fails: one line, and it can be pressed again', [await t.page.$eval('#dsFellMsg', m => m.textContent), (await btn(t.page))[1]], ['That did not go through. Try again.', false]);
    await t.ctx.close();
    t = await open({ query: '?id=' + D.full, records: FELL(), viewAs: 'ops-nyc' });
    check('fell through, View as: the button is off and says why', [await box(t.page), (await btn(t.page))[1]], ['Fell through Dec 2, 2026 Put it back in progress Preview only', true]);
    await t.ctx.close();
    t = await open({ query: '?id=' + D.contract, records: FELL() });
    check('a deal still on has no such line', await has(t.page, '#dsFell'), false);
    await t.ctx.close();
  }
  const sheetOpts = key => ({ query: '?id=' + D[key], records: SHEET_RECORDS, parties: SHEET_PARTIES, viewport: { width: 816, height: 1056 } });
  t = await open(sheetOpts('full'));
  p = t.page;
  const full = await pdfOf(p);
  check('the fullest usual deal (two sellers, two purchasers, every role, every sent term) prints on one US Letter page', [full.pages, full.boxes], [1, ['0 0 612 792']]);
  await p.emulateMedia({ media: 'print' });
  await p.evaluate(() => document.fonts.ready);
  check('the fullest deal: every sent term is on the sheet, the head figures in the strip and the rest in the printed order, and nothing else', [await p.$$eval('.ts-fig', e => e.map(x => x.dataset.term)), await p.$$eval('.ts-row', e => e.map(x => x.dataset.term))], [['salePrice', 'shares', 'signedContract', 'closingDate'], DS.PRINT_ORDER]);
  try { const txt = require('child_process').spawnSync('pdftotext', ['-', '-'], { input: full.pdf, encoding: 'utf8' });
    if (txt.status === 0) check('the fullest deal\'s PDF text reads plainly when copied or searched (no ligature glyphs; "Office" and "Financing" are found)', [/[\ufb00-\ufb06]/.test(txt.stdout), /Office/.test(txt.stdout), /Financing/.test(txt.stdout)], [false, true, true]); } catch (e) { /* no pdftotext on this machine: the ligature rule is held by the computed-style check above */ }
  check('the fullest deal: nothing never-sent and nothing private is on the paper, though every such field has a value', [LEAK.test(await p.$eval('main', m => m.innerText)), LEAK.test(await p.$eval('.dl-print', m => m.innerHTML)), LEAK.test(await p.$eval('#dsMain', m => m.textContent))], [false, false, true]);
  check('the fullest deal: clients by name only; one of ours as The GVC Team; a professional\'s office line whole, extension and all', (await cellsOf(p)).filter(c => ['seller', 'purchaser', 'seller_agent', 'seller_attorney'].includes(c[0])), [
    ['seller', ['SELLERS', 'Dana Sample', 'Erin Sample']], ['purchaser', ['PURCHASERS', 'Frankie Sample', 'Glenn Sample']],
    ['seller_attorney', ['SELLER\'S ATTORNEY', 'Harper Sample | Sample & Sample LLP | 1 Example Plaza, Suite 100, New York, NY | Office 212-555-0110 x1 Phone 212-555-0114 Fax 212-555-0113 Email office1@example.com']],
    ['seller_agent', ['SELLER\'S AGENT', 'Jules Sample | The GVC Team']]]);
  check('the fullest deal is set at the base size (8.6pt body), inside the page: the footer ends above the paper\'s foot', await p.evaluate(() => { const ts = document.querySelector('.ts'), f = document.querySelector('.ts-foot').getBoundingClientRect(); return [ts.dataset.fit, Math.round(parseFloat(getComputedStyle(ts).fontSize) * 100) / 100, f.bottom <= 1056, Math.round(ts.getBoundingClientRect().height) <= 1056]; }), ['full', 11.47, true, true]);
  if (SHOTS) { fs.writeFileSync(path.join(SHOTS, 'ts-full.pdf'), full.pdf); await p.screenshot({ path: path.join(SHOTS, 'ts-full.png') }); }
  await t.ctx.close();

  t = await open(sheetOpts('long'));
  const long = await pdfOf(t.page);
  check('an overlong deal runs to a second Letter page', [long.pages, long.boxes], [2, ['0 0 612 792']]);
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'ts-overlong.pdf'), long.pdf);
  await t.ctx.close();

  t = await open(sheetOpts('thin'));
  p = t.page;
  const thin = await pdfOf(p);
  await p.emulateMedia({ media: 'print' });
  await p.evaluate(() => document.fonts.ready);
  check('a sparse deal (two parties, three lines): one page, every pair still drawn, None listed where a role has nobody', [thin.pages, (await cellsOf(p)).map(c => c[1].slice(1).join(''))], [1, ['Oakley Sample', 'Perry Sample', 'None listed', 'None listed', 'None listed', 'None listed', 'None listed', 'None listed']]);
  check('print: a placeholder-only party is None listed; a bare money term is dollars with cents; a placeholder term is as written', [await p.$eval('.ts-cell[data-role="buyer_agent"]', e => e.textContent.replace(/^Buyer.s agent/, '')),
    await p.$eval('#tsDeal .ts-row[data-term="maintenance"] dd', e => e.textContent), await p.$eval('#tsDeal .ts-row[data-term="financingContingency"] dd', e => e.textContent)], ['None listed', '$2,129.63', 'N/A']);
  check('screen: the placeholder-only party draws no role; the money term and the placeholder term read the same', [await p.$$eval('#dsMain .ds-role[data-role="buyer_agent"]', e => e.length), await p.$eval('#dsMain .ds-row[data-term="maintenance"] dd', e => e.textContent),
    await p.$eval('#dsMain .ds-row[data-term="financingContingency"] dd', e => e.textContent)], [0, '$2,129.63', 'N/A']);
  check('None listed is weight 500, at the body size, in navy (it faxes), not a dash', await p.$eval('.ts-none', e => { const c = getComputedStyle(e), b = getComputedStyle(document.querySelector('.ts')); return [c.fontWeight, c.fontSize === b.fontSize, c.color, e.textContent]; }), ['500', true, 'rgb(0, 39, 58)', 'None listed']);
  check('a sparse deal is set larger, never small type at the top of an empty page: body 11pt or more, the title 27pt or more, the footer at the foot of the paper', await p.evaluate(() => { const ts = document.querySelector('.ts'), pt = s => parseFloat(getComputedStyle(document.querySelector(s)).fontSize) * .75, f = document.querySelector('.ts-foot').getBoundingClientRect();
    return [ts.dataset.fit, pt('.ts') >= 11, pt('.ts-title') >= 27, pt('.ts-name') >= 12.5, f.bottom > 1000 && f.bottom <= 1056]; }), ['roomy', true, true, true, true]);
  check('a sparse deal: its three lines are the strip, three figures sharing the row, and two term rows beneath (maintenance and the contingency)', [await p.$$eval('.ts-fig', e => e.map(x => [x.querySelector('dt').textContent, x.querySelector('dd').textContent])), await p.$$eval('.ts-row', e => e.length), await p.$$eval('.ts-fig', e => { const w = e.map(x => Math.round(x.getBoundingClientRect().width)); return Math.max(...w) - Math.min(...w) <= 1; })], [[['Sale price', '$985,000'], ['Contract signed', 'Nov 20, 2026'], ['Closing', 'Feb 12, 2027']], 2, true]);
  if (SHOTS) { fs.writeFileSync(path.join(SHOTS, 'ts-sparse.pdf'), thin.pdf); await p.screenshot({ path: path.join(SHOTS, 'ts-sparse.png') }); }
  await t.ctx.close();
  /* an iPhone keeps its own margins and lays the page out 7.5in by about 9.25in (measured from a print preview, 2026-12-29). The paper here is that
     size, and the iPhone's own rules are switched on by hand: this browser doesn't know -webkit-touch-callout */
  const asPhone = (page, on) => page.evaluate(([css, on]) => {
    document.querySelectorAll('link[href*="deals.css"], #asPhone').forEach(x => x.remove());
    const s = document.createElement('style'); s.id = 'asPhone';
    s.textContent = (on ? css.replace('@supports (-webkit-touch-callout:none)', '@supports (display:block)') : css).replace('@page{size:letter portrait;margin:0}', '@page{size:7.5in 9.25in;margin:0}');
    document.head.appendChild(s);
  }, [fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'deals.css'), 'utf8'), on]);
  for (const key of ['thin', 'edge18', 'edge30', 'full', 'edgelong']) {
    t = await open(sheetOpts(key));
    const pages = [];
    for (const on of [false, true]) { await asPhone(t.page, on);
      const pdf = await pdfOf(t.page); pages.push(pdf.pages); if (SHOTS && on) fs.writeFileSync(path.join(SHOTS, 'ts-iphone-' + key + '.pdf'), pdf.pdf); }
    check('from an iPhone, ' + key + ': the full-size sheet would run on to a second page, the iPhone\'s own size keeps it on one', pages, [2, 1]);
    await t.ctx.close();
  }
  for (const [key, fit] of [['edge18', 'roomy'], ['edge30', 'even']]) {
    t = await open(sheetOpts(key));
    const edge = await pdfOf(t.page);
    check('the most a deal can hold at the ' + fit + ' size still prints on one page', [await t.page.$eval('.ts', e => e.dataset.fit), DS.sheetForPrint(key === 'edge18' ? EDGE18 : EDGE30, key === 'edge18' ? EDGE18_PARTIES : EDGE30_PARTIES, {}).fit, edge.pages], [fit, fit, 1]);
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'ts-' + key + '.pdf'), edge.pdf);
    await t.ctx.close();
  }
  t = await open(sheetOpts('edgelong'));
  const lg = await pdfOf(t.page);
  check('long party lines in every role (long names, firms, addresses; the assistant too) still print on one Letter page, set no larger than fits', [lg.pages, lg.boxes, await t.page.$eval('.ts', e => e.dataset.fit), DS.sheetForPrint(EDGELONG, EDGELONG_PARTIES, {}).fit], [1, ['0 0 612 792'], 'full', 'full']);
  await t.page.emulateMedia({ media: 'print' });
  check('long party lines: the footer ends inside the paper and nothing runs past the sheet\'s right edge', await t.page.evaluate(() => { const ts = document.querySelector('.ts'), r = ts.getBoundingClientRect().right; return [document.querySelector('.ts-foot').getBoundingClientRect().bottom <= 1056, Math.round(ts.getBoundingClientRect().height) <= 1056, [...ts.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > r + 1).length]; }), [true, true, 0]);
  if (SHOTS) { fs.writeFileSync(path.join(SHOTS, 'ts-long.pdf'), lg.pdf); await t.page.screenshot({ path: path.join(SHOTS, 'ts-long.png') }); }
  await t.ctx.close();
  t = await open({ query: '?id=' + D.coop, viewport: { width: 900, height: 900 } });
  check('a deal at 900 wide (under 960): still one column, people above terms', await t.page.evaluate(() => document.querySelector('#dsTerms').getBoundingClientRect().top >= document.querySelector('#dsPeople').getBoundingClientRect().bottom - 1), true);
  await t.ctx.close();
  // the other sides: derived from the record's side alone
  t = await open({ query: '?id=' + D.condo });
  check('a deal we brought the buyer on: the mirror (the seller\'s side is Other side, ours holds the purchaser)', await t.page.$$eval('.ds-grp', g => g.map(x => [x.querySelector('h3').textContent, [...x.querySelectorAll('.ds-role')].map(r => r.dataset.role)])), [['Other side', ['seller_attorney']], ['Our side', ['purchaser']]]);
  await t.ctx.close();
  t = await open({ query: '?id=' + D.y23 });
  check('a deal with both sides: no side headings, the sheet\'s own role order', [await has(t.page, '.ds-grp'), await t.page.$$eval('.ds-role', r => r.map(x => x.dataset.role))], [false, ['seller', 'purchaser']]);
  await t.ctx.close();

  /* ---------- a sparse deal: absent parts are absent ---------- */
  t = await open({ query: '?id=' + D.sparse, viewport: { width: 390, height: 844 } });
  p = t.page;
  check('a deal with no address: the building\'s name is the title and is not said twice; an unknown side and kind say nothing', [await texts(p, '.ds-head h1'), await has(p, '.ds-sub')], [['Sample Court'], false]);
  check('a price that is only the sheet\'s words is shown as written; no shares, no dates', await p.$$eval('#dsDeal .ds-fact', e => e.map(x => [x.querySelector('dt').textContent, x.querySelector('dd').textContent])), [['Sale price', 'see rider']]);
  check('no other term: no Terms and dates part at all', await has(p, '#dsTerms'), false);
  check('one person with no name: the firm, and a number and an email that are not ones stay plain text', [await p.$$eval('.ds-role', e => e.map(x => x.dataset.role)), await has(p, '.ds-name'), await texts(p, '.ds-firm'),
    await p.$$eval('.ds-lines li', l => l.map(x => [x.querySelector('.ds-k').textContent, !!x.querySelector('a'), x.querySelector('.ds-v').textContent]))], [['seller_attorney'], false, ['Sample & Sample LLP'], [['Note', false, 'call the office'], ['Note', false, 'not an email']]]);
  check('not corrected: the last line is the file and tab alone', await texts(p, '#dsFrom'), ['From the closed-deals sheet, tab Sample Court.']);
  check('a sparse deal on a phone: no sideways scroll, no page errors', [await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), t.errors], [false, []]);
  await t.ctx.close();
  t = await open({ query: '?id=' + D.blank });
  check('a deal with no address and no building name: the plain title (never the tab), and no People part', [await texts(t.page, '.ds-head h1'), await has(t.page, '#dsPeople'), await has(t.page, '#dsDeal')], [['No address on the sheet'], false, true]);
  await t.ctx.close();
  t = await open({ query: '?id=' + D.contract });
  check('an in-progress deal: the contract date under The deal, its file in the last line', [await t.page.$$eval('#dsDeal .ds-fact', e => e.map(x => [x.querySelector('dt').textContent, x.querySelector('dd').textContent])), await texts(t.page, '#dsFrom')], [[['Contract signed', 'Nov 3, 2026']], ['From the in-progress sheet, tab tab contract.']]);
  await t.ctx.close();

  /* ---------- hostile text ---------- */
  t = await open({ query: '?id=' + D.hostile });
  p = t.page;
  check('hostile text in an address, a name, a firm, a term, a number and an email is shown as text and never run', [await p.evaluate(() => window.__x), await p.$$eval('#dsMain img, #dsMain script, #dsMain b, #dsMain i, #dsMain [onmouseover], #dsMain [onerror]', e => e.length),
    await texts(p, '.ds-head h1'), await texts(p, '.ds-name')], [undefined, 0, ['<img src=x onerror="window.__x=1">, "><b>bold</b>'], ['<script>window.__x=3</script>']]);
  check('an email with a quote in it is no link; a number with a tag in it is no link', await p.$$eval('.ds-lines li', l => l.map(x => !!x.querySelector('a'))), [false, false]);
  await p.emulateMedia({ media: 'print' });
  check('hostile text on the printed sheet is text too: nothing run, no element made of it', [await p.evaluate(() => window.__x), await p.$$eval('.ts img, .ts script, .ts b b, .ts i, .ts [onmouseover], .ts [onerror]', e => e.length), await texts(p, '.ts-title'), await texts(p, '.ts-name')],
    [undefined, 0, ['<img src=x onerror="window.__x=1">, "><b>bold</b>'], ['<script>window.__x=3</script>']]);
  check('hostile text: no page errors', t.errors, []);
  await t.ctx.close();

  /* ---------- an id that is not one, is not found, or has left its file ---------- */
  for (const [name, query] of [['a malformed id', '?id=not-an-id'], ['a nearly-uuid id', '?id=' + D.coop.slice(0, -1) + 'z'], ['an injected id', '?id=' + encodeURIComponent(D.coop + '&select=*')], ['an empty id', '?id=']]) {
    t = await open({ query });
    check(name + ': the plain line and a way back, with no request to either deal table', [await texts(t.page, '#dsNone b'), await t.page.$eval('#dsNone a', a => a.getAttribute('href')), dealReads(t.reads), t.errors], [['That deal is not in the record.'], '?view=sheets', [], []]);
    check(name + ': no print button, no sheet, and its print line says the same', [await has(t.page, '#dsPrint'), await has(t.page, '.ts'), await t.page.$$eval('.dl-print', e => e.map(x => x.textContent))], [false, false, ['That deal is not in the record.']]);
    await t.ctx.close();
  }
  t = await open({ query: '?id=' + id(999) });
  check('an id that matches no record: the same line, and its people are never asked for', [await texts(t.page, '#dsNone b'), dealReads(t.reads).map(x => x.split('?')[0])], [['That deal is not in the record.'], ['deal_records']]);
  await t.ctx.close();
  t = await open({ query: '?id=' + D.gone });
  check('a record that has left its file: the same line, though the fake handed it over', [await texts(t.page, '#dsNone b'), (await bodyText(t.page)).includes('9 Gone Example St'), dealReads(t.reads).map(x => x.split('?')[0])], [['That deal is not in the record.'], false, ['deal_records']]);
  await t.ctx.close();

  /* ---------- a read that fails says so, and Try again reads again ---------- */
  for (const [name, query, words, ok] of [['the list', '', 'The deal records couldn\'t load.', '#dlMain'], ['a deal', '?id=' + D.coop, 'That deal couldn\'t load.', '#dsMain']]) {
    t = await open({ query, fail: 9 });
    await t.page.waitForSelector('#dlFailed', { timeout: 30000 }).catch(() => {});
    check(name + ', a failed read: plain words and Try again, no loading shapes left, no code message', [await texts(t.page, '#dlFailed b'), await texts(t.page, '#dlRetry'), await t.page.$$eval('.skel', e => e.length), /TypeError|fetch|undefined/i.test(await t.page.$eval('#board', b => b.innerText))], [[words], ['Try again'], 0, false]);
    await t.ctx.unroute('**/rest/v1/**');
    await t.page.route('**/rest/v1/**', r => { const u = new URL(r.request().url()), tb = u.pathname.split('/').pop().replace(/_seen$/, ''); if (tb === 'members') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(WHO.owner) });
      let rows = tb === 'deal_records' ? RECORDS : tb === 'deal_parties' ? PARTIES : []; for (const [k, v] of u.searchParams) if (/^eq\./.test(v)) rows = rows.filter(x => String(x[k]) === v.slice(3)); r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }); });
    await t.page.click('#dlRetry');
    await t.page.waitForSelector(ok, { timeout: 30000 }).catch(() => {});
    check(name + ': Try again reads again and draws it', [await has(t.page, ok), await has(t.page, '#dlFailed')], [true, false]);
    await t.ctx.close();
  }

  /* ---------- nothing on file, and the 1,000 line ---------- */
  t = await open({ records: [] });
  check('no records: the plain line, and no search to miss in', [await texts(t.page, '#dlEmpty'), await t.page.$eval('#dlNoMatch', e => e.hidden)], [['No deal records yet.'], true]);
  await t.ctx.close();
  const FOLD = Array.from({ length: 34 }, (_, i) => rec('coop', { id: id(6000 + i), address: (i + 1) + ' Fold Example St', closing_date: (2020 + (i % 5)) + '-0' + (1 + (i % 9)) + '-15' })).concat([
    rec('open', { id: id(6100), source: 'nyc-progress', address: '1 Open Example St', contract_date: '2026-11-03' }), rec('open', { id: id(6101), source: 'nyc-progress', address: '2 Open Example St' }), rec('blank', { id: id(6102), address: '1 Nodate Example St' })]);
  const many = Array.from({ length: 1003 }, (_, i) => rec('coop', { id: id(5000 + i), address: (i + 1) + ' Example St', closing_date: '20' + String(10 + (i % 15)).padStart(2, '0') + '-01-15' }));
  t = await open({ records: many });
  check('at the cap the page says so, and draws no more than 1,000 rows', [await texts(t.page, '#dlCap'), await t.page.$$eval('.dl-row', r => r.length)], [['Showing the newest 1,000.'], 1000]);
  await t.ctx.close();

  /* ---------- a long list folds by year ---------- */
  t = await open({ records: FOLD, viewport: { width: 390, height: 844 } });
  p = t.page;
  const yr = async () => p.$$eval('details.dl-year', d => d.map(x => [x.querySelector('summary').textContent, x.open]));
  check('over 30 records: each year is a details reading "2024 (6)", only the newest open; the group with no date is folded too', await yr(), [['2024 (6)', true], ['2023 (7)', false], ['2022 (7)', false], ['2021 (7)', false], ['2020 (7)', false], ['No closing date (1)', false]]);
  check('over 30 records: the in-progress sheets are a plain open section with its heading, not a details', await p.$eval('.dl-year[data-year="lost"]', s => [s.tagName, s.querySelector('h2').textContent, s.querySelectorAll('li').length, !!s.querySelector('summary')]), ['SECTION', 'No listing matches', 2, false]);
  check('over 30 records: every summary is 44px tall, and the closed years show no rows', [await p.$$eval('summary', s => s.map(x => Math.round(x.getBoundingClientRect().height))), await p.$$eval('details.dl-year:not([open]) .dl-row', r => r.filter(x => x.checkVisibility()).length)], [Array(6).fill(44), 0]);
  await p.click('summary:has-text("2023 (7)")');
  check('a year opens on its summary', (await yr()).map(x => x[1]), [true, true, false, false, false, false]);
  await p.fill('#dlSearch', 'Fold Example'); await p.waitForTimeout(80);
  check('while the search has text: one flat list, every year open, no summary or heading to see, only the matches', await p.evaluate(() => [[...document.querySelectorAll('details.dl-year')].every(d => d.open), [...document.querySelectorAll('summary, .dl-year > h2')].filter(e => e.offsetParent !== null).length,
    [...document.querySelectorAll('.dl-row')].filter(e => e.offsetParent !== null).length]), [true, 0, 34]);
  await p.fill('#dlSearch', ''); await p.waitForTimeout(80);
  check('clearing the search puts the folds back as they were', await yr(), [['2024 (6)', true], ['2023 (7)', true], ['2022 (7)', false], ['2021 (7)', false], ['2020 (7)', false], ['No closing date (1)', false]]);
  check('a long list: no sideways scroll, no page errors', [await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), t.errors], [false, []]);
  await t.ctx.close();

  /* ---------- the in-progress sheets by what really happened to each home (Matt, 2026-12-29) ---------- */
  {
    const P = (n, o) => rec('open', Object.assign({ id: id(6200 + n), source: 'nyc-progress', source_tab: 'x', side: 'list', kind: 'coop', address: n + ' Status Example St', unit: '1A', place_id: 'ps' + n }, o)), on = d => ({ on: d, planned: false });
    const recs = [P(1), P(2), P(3), P(4, { source_tab: '4 S-1A-Secretname 2' }), P(5, { place_id: 'ps4', address: '4 Status Example St', source_tab: '4 S-1A-Secretname' }), P(6, { place_id: null, side: 'buy' }), P(7, { place_id: null }), rec('coop', { id: id(6300), closing_date: '2026-05-01' })];
    const L = (n, stage, ms) => ({ id: 'l' + n, place_id: 'ps' + n, side: 'list', stage, milestones: ms || {} });
    const opts = { records: recs, viewport: { width: 390, height: 844 }, query: '?view=sheets', properties: [L(1, 'Sold', { closedOn: on('2026-12-11') }), L(2, 'Live'), L(3, 'In contract', { contractOn: on('2026-10-01') }), L(4, 'In contract', { contractOn: on('2026-11-03') })], closings: [{ deal_id: id(6206), state: 'closed', closed_on: '2026-10-01' }] };
    const seen = page => page.$$eval('.dl-year', s => s.map(x => [x.querySelector('h2').textContent, [...x.querySelectorAll('li')].map(l => l.querySelector('b').textContent + ' | ' + l.querySelector('small').textContent)]));
    t = await open(opts); p = t.page;
    const W = 'We listed it \u00b7 Co-op \u00b7 ';
    check('sheets by real status: in a deal, not in one, no match, and a closed home in the year it closed', await seen(p), [
      ['In progress', ['4 Status Example St, 1A | ' + W + 'In contract since Nov 3, 2026; which sheet isn\'t recorded', '3 Status Example St, 1A | ' + W + 'In contract since Oct 1, 2026']],
      ['Not in a deal now', ['2 Status Example St, 1A | ' + W + 'The listing is Active']], ['No listing matches', ['7 Status Example St, 1A | We listed it \u00b7 Co-op']],
      ['2026', ['1 Status Example St, 1A | ' + W + 'Closed Dec 11, 2026', '6 Status Example St, 1A | We brought the buyer \u00b7 Co-op \u00b7 Closed Oct 1, 2026', 'No address on the sheet | Closed May 1, 2026']]]);
    check('a home with two sheets is there once, with a link to each, 44px tall, told apart by the tab\'s number', await p.$$eval('.dl-sheets a', a => a.map(x => [x.textContent, x.getAttribute('href'), x.getBoundingClientRect().height >= 44])), [['Sheet with no number', '?id=' + id(6205), true], ['Sheet 2', '?id=' + id(6204), true]]);
    check('nothing else of a tab\'s name is on the page, and only those two tabs were asked for', [/Secretname/.test(await p.content()), t.reads.filter(x => /^deal_records/.test(x)).map(x => param(x, 'id')), t.errors], [false, [null, 'in.(' + id(6204) + ',' + id(6205) + ')'], []]);
    await p.fill('#dlSearch', '4 status'); await p.waitForTimeout(80);
    check('a search finds a home with several sheets', await p.$$eval('.dl-year li', l => l.filter(x => x.offsetParent !== null).map(x => x.querySelector('b').textContent)), ['4 Status Example St, 1A']);
    if (SHOTS) { await p.fill('#dlSearch', ''); await p.screenshot({ path: path.join(SHOTS, 'sheets-phone.png'), fullPage: true }); }
    await t.ctx.close();
    t = await open(Object.assign({}, opts, { propertiesFail: true }));
    await t.page.waitForSelector('.dl-year', { timeout: 20000 });
    check('the listings can\'t be read: the sheets are all there, under a heading that claims nothing', (await seen(t.page).catch(() => t.page.$$eval('.dl-year > h2', h => h.map(x => x.textContent)))).slice(0, 2).map(x => Array.isArray(x) ? x[0] : x), ['In the in-progress workbook', '2026']);
    await t.ctx.close();
    t = await open(Object.assign({}, opts, { who: 'ops' }));
    check('an ops manager\'s reads of the listings, the matches and the tabs carry their own market', t.reads.filter(x => /^(deal_|properties\?select=place_id)/.test(x)).map(x => param(x, 'market')), Array(4).fill('in.(NYC)'));
    await t.ctx.close();
  }

  /* ---------- the list on a phone ---------- */
  t = await open({ viewport: { width: 390, height: 844 } });
  p = t.page;
  const lm = await p.evaluate(() => ({ sideways: document.documentElement.scrollWidth > window.innerWidth, over: [...document.querySelectorAll('.dl *')].filter(e => !e.hidden && e.getBoundingClientRect().right > window.innerWidth + 1).length,
    tap: [...document.querySelectorAll('.dl-row')].map(a => Math.round(a.getBoundingClientRect().height)), search: Math.round(document.getElementById('dlSearch').getBoundingClientRect().height), cards: document.querySelectorAll('.dl .card, .dl table, .dl img, .dl .ph, .dl .chip').length }));
  check('the list on a phone (390): no sideways scroll, nothing past the right edge, every row and the search box at least 44 px tall, no card, icon or pill', [lm.sideways, lm.over, lm.tap.filter(h => h < 44), lm.search >= 44, lm.cards], [false, 0, [], true, 0]);
  const con = await p.evaluate(() => { const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number), lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }, L = a => 0.2126 * lin(a[0]) + 0.7152 * lin(a[1]) + 0.0722 * lin(a[2]);
    const fg = rgb(getComputedStyle(document.querySelector('.dl-row small')).color), bg = rgb(getComputedStyle(document.body).backgroundColor), x = L(fg), y = L(bg); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); });
  check('the soft line has at least 4.5:1 contrast on the page ground', con >= 4.5, true);
  await t.ctx.close();

  /* ---------- the track record (the page with no view and no id) ---------- */
  const TRACK_SELECT = 'id,market,state,kind,side,address,unit,town,closed_on,price,agents,building_id,deal_id';
  const cl = (n, o) => Object.assign({ id: id(7000 + n), market: 'NYC', state: 'closed', kind: 'sale', side: 'list', address: n + ' Ledger Example St', unit: null, town: 'New York', closed_on: '2024-03-14', price: 1000000, agents: [], building_id: null, deal_id: null, property_id: 'SECRETPROP', asana_gids: ['SECRETGID'] }, o);
  const CLOSINGS = [cl(1, { address: '100 Example St', unit: '4A', price: 1250000, deal_id: D.coop, building_id: 'b1', agents: ['john-gasdaska'] }), cl(2, { address: '100 Example St', unit: '5B', closed_on: '2006-05-01', price: 2000000, building_id: 'b1' }), cl(3, { price: null, side: 'buy' }),
    cl(4, { market: 'NJ', town: 'Sampleton', closed_on: '2025-01-02', price: 3000000 }), cl(5, { market: 'FL', town: '<i>Palm</i>', closed_on: null, price: 4000000 }), cl(6, { kind: 'rental', side: 'buy', price: 7777 }), cl(7, { state: 'contract', side: 'buy', closed_on: null, price: null })];
  const tk = o => open(Object.assign({ query: '', closings: CLOSINGS }, o));
  t = await tk(); p = t.page;
  dr = dealReads(t.reads);
  check('the track record: one read, of its own table and its own columns, newest first, 1,000 a page, no market filter for the owner', [dr.length, dr[0].split('?')[0], param(dr[0], 'select'), param(dr[0], 'order'), param(dr[0], 'limit'), param(dr[0], 'offset'), param(dr[0], 'market')], [1, 'deal_closings', TRACK_SELECT, 'closed_on.desc.nullslast,id', '1000', null, null]);
  check('its columns are the ones the page says it reads', await p.evaluate(() => GVC_DEALS.TRACK), TRACK_SELECT);
  check('it opens on the answer, by year, with a way to the deal sheets', [await texts(p, 'h1'), await texts(p, '#trSay'), await texts(p, '.tr-title'), await p.$eval('#trSheets', a => a.getAttribute('href')), await p.title()], [['Track record'], ['5 sales since 2006, $10.2 million in all.'], ['2025', '2024', '2006', 'No date'], '?view=sheets', 'GVC Workspace']);
  check('what is not in the total, and what is not checked, is said', await texts(p, '#trNotes'), ['Homes we sold and homes we bought for clients. The total leaves out 1 with no price on record. New Jersey and Florida sales are not checked with the agents yet.']);
  check('a group says its count and total', await texts(p, '.tr-sum'), ['1 sale, $3 million', '2 sales, $1.2 million', '1 sale, $2 million', '1 sale, $4 million']);
  check('a row with a deal sheet links to it, and no other row is a link', await p.$$eval('#trResults a', a => a.map(x => [x.getAttribute('href'), x.querySelector('b').textContent, x.querySelector('.tr-price').textContent])), [['?id=' + D.coop + '&from=record', '100 Example St, 4A', '$1,250,000']]);
  check('our buyers\' deals under way sit above, with no price', [await texts(p, '#trOpen h2'), await texts(p, '#trOpen b'), await p.$$eval('#trOpen .tr-price', e => e.length), await p.evaluate(() => !!(document.getElementById('trOpen').compareDocumentPosition(document.querySelector('[data-group]')) & 4))], [['Our buyers\' deals, not counted yet'], ['7 Ledger Example St'], 0, true]);
  check('a value from the table is shown as text and marked data-raw', [await p.$$eval('#trResults :not(.tr-bar) > i', e => e.length), await p.$$eval('#trResults b, #trResults small, #trResults .tr-price:not(.tr-none)', e => e.filter(x => !x.hasAttribute('data-raw')).length)], [0, 0]);
  await p.selectOption('#trBy', 'building');
  check('by building', await p.$$eval('[data-group]', g => g.map(x => [x.querySelector('.tr-title').textContent, x.querySelectorAll('li').length])), [['Example House', 2], ['Buildings with one sale', 1], ['New Jersey and Florida', 2]]);
  await p.selectOption('#trBy', 'agent');
  check('by agent: named from the roster, and a shared deal is explained', [await texts(p, '.tr-title'), /counted under each of its agents/.test((await texts(p, '#trNotes'))[0])], [['John Gasdaska', 'No agent recorded'], true]);
  await p.selectOption('#trBy', 'building'); await p.selectOption('#trMarket', 'NJ');
  check('New Jersey: the sentence follows, and grouping by building is gone', [await texts(p, '#trSay'), await p.$$eval('#trBy option', o => o.map(x => x.value)), await p.$eval('#trBy', s => s.value)], [['1 sale in 2025, $3 million.'], ['year', 'town', 'agent'], 'year']);
  await p.selectOption('#trMarket', ''); await p.selectOption('#trKind', 'rental');
  check('rentals: counted, with no dollar anywhere', [await texts(p, '#trSay'), await texts(p, '#trResults small'), /\$|7,?777/.test(await p.$eval('#trResults', e => e.innerText))], [['1 rental in 2024.'], ['We brought the tenant \u00b7 Mar 14, 2024'], false]);
  await p.selectOption('#trKind', 'sale'); await p.fill('#trSearch', 'example house');
  check('search by a building: one flat list, and the sentence follows it aloud', [await texts(p, '#trFlat b'), await texts(p, '#trSay'), await p.$eval('#trStatus', e => e.textContent), await p.$$eval('[data-group]', e => e.length)], [['100 Example St, 4A', '100 Example St, 5B'], ['2 sales since 2006, $3.2 million in all.'], '2 sales since 2006, $3.2 million in all.', 0]);
  check('...with nothing to group or fold, and no map in the way, while it is typed', [await p.isVisible('#trBy'), await p.isVisible('#trFolds'), await p.isVisible('#trMap').catch(() => false)], [false, false, false]);
  await p.evaluate(() => { window.__copied = []; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copied.push(t); return Promise.resolve(); } } }); });
  await p.click('#trCopy'); await p.waitForFunction(() => /^Copied/.test(document.querySelector('#trCopy').textContent));
  check('the addresses in view can be copied for a pitch, one a line, with no price or person', [await p.evaluate(() => window.__copied), await texts(p, '#trCopy'), await p.$eval('#trStatus', e => e.textContent)], [['100 Example Street, 4A\n100 Example Street, 5B'], ['Copied 2 addresses'], 'Copied 2 addresses']);
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })); await p.click('#trCopy');
  check('...and a browser that can\'t copy says so', await p.waitForFunction(() => /didn't copy/.test(document.querySelector('#trCopy').textContent), null, { timeout: 3000 }).then(() => true, () => false), true);
  await p.fill('#trSearch', 'Pat Sample');
  check('search by a person finds nothing, and there is nothing to copy', [await texts(p, '#trNoMatch'), await p.$$eval('#trSay, #trCopy', e => e.length)], [['No closed deal matches that.'], 0]);
  await p.fill('#trSearch', '');
  check('none of it asked for anything more, and nothing is kept', [dealReads(t.reads).length, /Example St|Ledger|deal/i.test(await p.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]))), /SECRET/.test(await p.content()), t.errors], [1, false, false, []]);
  await p.emulateMedia({ media: 'print' });
  check('printing it prints one line, no row and no price', [await p.isVisible('#trMain'), await texts(p, '.dl-print'), /\$|Example St/.test(await p.$eval('main', m => m.innerText))], [false, ['The track record is not printed from this page.'], false]);
  await t.ctx.close();

  /* ---------- a buyer's or tenant's deal under way: stage, days, whose, its task (0083) ---------- */
  const und = (n, o) => Object.assign({ deal: id(7000 + n), market: 'NJ', kind: 'sale', address: n + ' Ledger Example St', unit: null, town: 'Sampleton', stage: 'In contract', offer_on: null, signed_on: '2026-12-01', closing_on: '2099-01-15', asana_gid: '90' + n, built_at: new Date().toISOString(), agents: [], chosen_by: null, chosen_at: null }, o);
  const ROWS = () => CLOSINGS.filter(c => c.state === 'closed').concat([cl(21, { market: 'NJ', town: 'Sampleton', state: 'contract', side: 'buy', closed_on: null, price: null }), cl(22, { market: 'NJ', town: '<i>Sampleton</i>', state: 'contract', side: 'buy', closed_on: null, price: null }), cl(23, { market: 'NJ', state: 'contract', kind: 'rental', side: 'buy', closed_on: null, price: null })]);
  const UNDER = () => [und(21), und(22, { town: '<i>Sampleton</i>', agents: ['john-gasdaska'] }), und(23, { kind: 'rental', stage: 'Accepted offer', signed_on: null, closing_on: null })];
  const sub = async (p, n) => p.$$eval('[data-open="' + id(7000 + n) + '"] .tr-what small', e => e.map(x => x.textContent));
  for (const who of ['owner', 'opsNjFl']) {
    t = await tk({ who, closings: ROWS(), under: UNDER() }); p = t.page;
    check('under way, ' + who + ': the line, whose it is and the day it was read', [await sub(p, 21), (await sub(p, 22))[1], await texts(p, '.tr-from')], [['Sampleton \u00b7 In contract, signed Dec 1' + (new Date().getFullYear() === 2026 ? '' : ', 2026') + ' \u00b7 Closing Jan 15, 2099', 'No agent we can match'], 'John Gasdaska', ['From Asana today']]);
    check('...its task opens in Asana, and only where Asana names nobody is there a choice', [await p.$$eval('[data-open] a', a => a.map(x => x.getAttribute('href'))), await p.$$eval('[data-choose]', b => b.map(x => x.closest('[data-open]').getAttribute('data-open')))], [['https://app.asana.com/0/0/9021', 'https://app.asana.com/0/0/9022'], [id(7021)]]);
    check('...a town is text, not markup', [await p.$$eval('#trOpen i', e => e.length), (await sub(p, 22))[0].startsWith('<i>Sampleton</i>')], [0, true]);
    await p.click('[data-choose]');
    check('...the two lists open, on the first', [await p.$$eval('.tr-whose select', s => s.length), await p.evaluate(() => document.activeElement.name), await p.$eval('.tr-whose [name="a"]', s => s.value)], [2, 'a', '']);
    await p.click('[data-cancel]'); check('...Cancel saves nothing', [t.posts, await has(p, '.tr-whose')], [[], false]);
    await p.click('[data-choose]'); await p.selectOption('.tr-whose [name="a"]', 'john-gasdaska'); await p.selectOption('.tr-whose [name="b"]', 'john-gasdaska'); await p.click('.tr-whose [type="submit"]'); await p.waitForSelector('.tr-whose', { state: 'detached' });
    check('...chosen: sent once, and the page says by whom', [t.posts.map(x => JSON.parse(x)), /^John Gasdaska, chosen here by James on [A-Z][a-z]{2} \d+/.test((await sub(p, 21))[1]), await texts(p, '[data-choose]'), await p.evaluate(() => document.activeElement.hasAttribute('data-choose'))], [[{ p_deal: id(7021), p_agents: ['john-gasdaska'], p_seen: [] }], true, ['Change'], true]);
    await p.click('[data-choose]'); check('...Change opens on the one chosen', await p.$eval('.tr-whose [name="a"]', s => s.value), 'john-gasdaska');
    await p.selectOption('.tr-whose [name="a"]', ''); await p.click('.tr-whose [type="submit"]'); await p.waitForSelector('.tr-whose', { state: 'detached' });
    check('...and can take it away', [JSON.parse(t.posts[1]).p_agents, (await sub(p, 21))[1]], [[], 'No agent we can match']);
    await p.selectOption('#trKind', 'rental'); check('...a tenant\'s, in a rental\'s words', [await texts(p, '#trOpen h2'), await sub(p, 23)], [['Our tenants\' deals, not counted yet'], ['Sampleton \u00b7 Application accepted', 'No agent we can match']]);
    check('...no page errors', t.errors, []); await t.ctx.close();
  }
  t = await tk({ closings: ROWS(), under: UNDER(), chooseFails: true }); p = t.page;
  await p.click('[data-choose]'); await p.selectOption('.tr-whose [name="a"]', 'john-gasdaska'); await p.click('.tr-whose [type="submit"]'); await p.waitForFunction(() => /changed/.test(document.querySelector('.tr-msg').textContent));
  check('a choice that is refused says why, keeps what was picked and lets them try again', [await texts(p, '.tr-msg'), await p.$eval('.tr-whose [name="a"]', s => [s.value, s.disabled])], [['This deal has changed since the page opened. Reload the page.'], ['john-gasdaska', false]]); await t.ctx.close();
  /* two people at once: somebody else's save got in first */
  const pick = async o => { t = await tk(Object.assign({ closings: ROWS(), under: UNDER() }, o)); p = t.page; await p.click('[data-choose]'); await p.selectOption('.tr-whose [name="a"]', 'john-gasdaska'); await p.click('.tr-whose [type="submit"]'); };
  await pick({ first: { agents: ['marli-silver'], chosen_by: 'Jonathan', chosen_at: '2026-12-31T17:00:00Z' } }); await p.waitForFunction(() => /^Not saved/.test((document.querySelector('.tr-msg') || {}).textContent));
  check('somebody else chose first: nothing is saved, theirs is shown, and what was picked here stays', [/^Not saved\. The agent was changed while you had this open: Marli Silver, chosen here by Jonathan on .*Dec.*\. Save again to use yours\.$/.test((await texts(p, '.tr-msg'))[0]), /^Marli Silver, chosen here by Jonathan/.test((await sub(p, 21))[1]), await p.$eval('.tr-whose [name="a"]', s => [s.value, s.disabled]), await p.evaluate(() => document.activeElement.type), t.errors], [true, true, ['john-gasdaska', false], 'submit', []]);
  await p.click('.tr-whose [type="submit"]'); await p.waitForSelector('.tr-whose', { state: 'detached' });
  check('...Save again, having seen it, uses mine', [t.posts.map(x => JSON.parse(x).p_seen), /^John Gasdaska, chosen here/.test((await sub(p, 21))[1])], [[[], ['marli-silver']], true]); await t.ctx.close();
  await pick({ first: { agents: ['marli-silver'], chosen_by: 'Jonathan', chosen_at: '2026-12-31T17:00:00Z' } }); await p.waitForFunction(() => /^Not saved/.test((document.querySelector('.tr-msg') || {}).textContent)); await p.click('[data-cancel]'); await p.click('[data-choose]');
  check('...or Cancel keeps theirs, and Change opens on it with no old message', [await p.$eval('.tr-whose [name="a"]', s => s.value), (await p.$eval('.tr-msg', e => e.textContent)), t.posts.length], ['marli-silver', '', 1]); await t.ctx.close();
  await pick({ first: { agents: ['marli-silver'] } }); await p.waitForSelector('.tr-whose', { state: 'detached' });
  check('Asana named somebody meanwhile: the form goes, and it says nothing was saved', [await p.$eval('#trStatus', e => e.textContent), (await sub(p, 21))[1], t.errors], ['Asana names the agent now, so nothing was saved.', 'Marli Silver', []]); await t.ctx.close();
  /* taken off meanwhile, a second agent picked, then another clash on top, then a read that fails after a good save */
  await pick({ under: UNDER().map(d => d.deal === id(7021) ? Object.assign(d, { agents: ['marli-silver'], chosen_by: 'Jonathan', chosen_at: '2026-12-31T17:00:00Z' }) : d), first: { agents: [], chosen_by: null, chosen_at: null } }); await p.waitForFunction(() => /^Not saved/.test((document.querySelector('.tr-msg') || {}).textContent));
  check('the agent was taken off meanwhile: said in those words, and read with the Save button', [await texts(p, '.tr-msg'), await p.evaluate(() => document.getElementById(document.activeElement.getAttribute('aria-describedby')).textContent === document.querySelector('.tr-msg').textContent)], [['Not saved. The agent was taken off while you had this open. Save again to use yours.'], true]);
  await p.selectOption('.tr-whose [name="b"]', 'katie-cook'); t.again({ agents: ['nicole-sobol'], chosen_by: 'James', chosen_at: '2026-12-31T17:00:00Z' }); await p.click('.tr-whose [type="submit"]'); await p.waitForFunction(() => /Nicole Sobol/.test((document.querySelector('.tr-msg') || {}).textContent));
  check('...changed again before the second try: refused again, and both picked people stay', [await p.$eval('.tr-whose [name="a"]', s => s.value), await p.$eval('.tr-whose [name="b"]', s => s.value), t.errors], ['john-gasdaska', 'katie-cook', []]);
  t.underDown(); await p.click('.tr-whose [type="submit"]'); await p.waitForFunction(() => /^Saved/.test((document.querySelector('.tr-msg') || {}).textContent)); await p.fill('#trSearch', 'Ledger'); await p.fill('#trSearch', ''); await p.waitForTimeout(150);
  check('...a save whose answer can\'t be read again never says "Not saved" afterwards', /Not saved/.test(await p.$eval('#trOpen', e => e.textContent)), false); await t.ctx.close();
  await pick({ first: { agents: ['marli-silver'], chosen_by: 'Jonathan', chosen_at: '2026-12-31T17:00:00Z' }, underOnce: true }); await p.waitForFunction(() => /Reload/.test((document.querySelector('.tr-msg') || {}).textContent));
  check('refused, and the new choice can\'t be read: it says to reload, and what was picked stays', [await texts(p, '.tr-msg'), await p.$eval('.tr-whose [name="a"]', s => [s.value, s.disabled])], [['The agent was changed after this page was opened. Reload the page.'], ['john-gasdaska', false]]); await t.ctx.close();
  t = await tk({ closings: ROWS(), under: UNDER().map(d => Object.assign(d, { agents: [] })), chooseSlow: true }); p = t.page;
  await p.click('[data-open="' + id(7021) + '"] [data-choose]'); await p.selectOption('.tr-whose [name="a"]', 'john-gasdaska'); await p.click('.tr-whose [type="submit"]'); await p.click('[data-open="' + id(7022) + '"] [data-choose]');
  check('while one is saving no other opens', await p.$$eval('.tr-whose', f => f.map(x => x.closest('[data-open]').getAttribute('data-open'))), [id(7021)]);
  await p.fill('#trSearch', 'nothing is called this'); await p.waitForTimeout(1200);
  check('...and a search meanwhile breaks nothing', [t.posts.length, t.errors], [1, []]); await p.fill('#trSearch', ''); check('...the choice is there after it', /^John Gasdaska, chosen here/.test((await sub(p, 21))[1]), true); await t.ctx.close();
  t = await tk({ closings: ROWS(), underFails: true });
  check('when it can\'t be read the lines are the plain ones and nothing else is lost', [await texts(t.page, '#trOpen small'), await t.page.$$eval('#trOpen button, #trOpen a', e => e.length), t.errors], [['Sampleton', '<i>Sampleton</i>'], 0, []]); await t.ctx.close();
  t = await tk({ closings: ROWS(), under: UNDER(), viewAs: 'ops-nj-fl' });
  check('View as: drawn, and nothing can be chosen', [await t.page.$eval('[data-choose]', b => b.disabled), /Preview only/.test(await t.page.$eval('#trOpen', e => e.textContent))], [true, true]); await t.ctx.close();
  t = await tk({ closings: ROWS(), under: UNDER(), viewport: { width: 375, height: 812 } }); p = t.page; await p.click('[data-choose]');
  check('on a phone (375): no sideways scroll, and 44 px to tap', [await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), await p.$$eval('#trOpen a, #trOpen button, #trOpen select', e => e.map(x => Math.round(x.getBoundingClientRect().height)).filter(h => h < 44))], [false, []]);
  if (SHOTS) { await p.evaluate(() => { document.querySelectorAll('#trOpen small').forEach(e => { e.textContent = e.textContent.replace(/<\/?i>/g, ''); }); scrollTo(0, 0); }); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, 'under-way-phone.png') }); await p.evaluate(() => scrollTo(0, 20)); await p.waitForTimeout(400); await p.screenshot({ path: path.join(SHOTS, 'under-way-phone-scrolled.png') }); } await t.ctx.close();
  if (SHOTS) { t = await tk({ closings: ROWS(), under: UNDER() }); await t.page.screenshot({ path: path.join(SHOTS, 'under-way.png') }); await t.ctx.close(); }

  const TEAM = [{ market: 'NYC', kind: 'sale', side: 'list', address: '100 Example St', unit: '4A', town: 'New York', building: 'Example House', year: 2024, agents: ['john-gasdaska'] }, { market: 'NJ', kind: 'sale', side: 'buy', address: '4 Ledger Example St', unit: null, town: 'Sampleton', building: null, year: 2025, agents: [] },
    { market: 'FL', kind: 'sale', side: null, address: '5 Ledger Example St', unit: null, town: '<i>Palm</i>', building: null, year: null, agents: [] }, { market: 'NYC', kind: 'rental', side: 'buy', address: '6 Ledger Example St', unit: null, town: 'New York', building: null, year: 2024, agents: [] }];
  for (const o of [{ who: 'agent' }, { who: 'marketing' }, { viewAs: 'agent-nyc' }]) {
    const as = 'the track record as ' + JSON.stringify(o);
    t = await tk(Object.assign({ team: TEAM }, o)); p = t.page;
    check(as + ': one request, the function with no price to give, and no table', [dealReads(t.reads), t.reads.filter(x => /^rpc\/|^buildings/.test(x))], [[], ['rpc/team_track_record?limit=1000', 'rpc/team_deal_points?limit=1000']]);
    await p.click('#trFolds');
    check(as + ': every market, counted, with no dollar, no day, no link to a sheet and nothing under contract', [await texts(p, '#trSay'), await texts(p, '.tr-title'), await texts(p, '.tr-sum'), await texts(p, '#trResults small'), /\$|price|under contract/i.test(await p.$eval('#trMain', e => e.innerText)), await p.$$eval('#trMain a', a => a.length), await p.$$eval('#trMarket option', x => x.length)],
      [['3 sales since 2024.'], ['2025', '2024', 'No date'], ['1 sale', '1 sale', '1 sale'], ['Sampleton \u00b7 We brought the buyer \u00b7 2025', 'We listed it \u00b7 2024', '<i>Palm</i> \u00b7 No date'], false, 0, 4]);
    await p.selectOption('#trBy', 'building'); await p.fill('#trSearch', 'example house');
    check(as + ': the search and the groups work as they do for everyone', [await texts(p, '#trFlat b'), await p.$eval('#trStatus', e => e.textContent), t.errors], [['100 Example St, 4A'], '1 sale in 2024.', []]);
    await t.ctx.close();
    for (const query of ['?view=sheets', '?id=' + D.coop, '?id=' + D.coop + '&from=record']) {
      t = await tk(Object.assign({ team: TEAM, query }, o));
      check(as + ', ' + query.slice(0, 12) + ': one plain line, the way back, and NO request', [dealReads(t.reads), t.reads.filter(x => /^rpc\/|^buildings\?select=id,label$/.test(x)), await texts(t.page, '#dsClosed b'), await t.page.$eval('#dsClosed a', a => a.getAttribute('href')), /Example St/.test(await t.page.content())], [[], [], ['Deal sheets are open to admins and ops managers.'], './', false]);
      await t.ctx.close();
    }
  }
  if (SHOTS) { t = await tk({ who: 'agent', team: Array.from({ length: 60 }, (_, i) => Object.assign({}, TEAM[i % 2], { address: i + ' Ledger Example St', year: 2026 - i % 9 })), viewport: { width: 390, height: 844 } }); await t.page.screenshot({ path: path.join(SHOTS, 'track-agent-phone.png') }); await t.ctx.close(); }

  for (const o of [{ who: 'shared' }, { who: 'none' }, { who: 'unknown' }, { checkFails: true }, { viewAs: 'site' }]) {
    t = await tk(o);
    check('the track record as ' + JSON.stringify(o) + ': nothing is drawn and NO request is made', [dealReads(t.reads), t.reads.filter(x => /^buildings\?select=id,label$/.test(x)), await has(t.page, '#trMain'), /Example St|Ledger/.test(await t.page.content())], [[], [], false, false]);
    await t.ctx.close();
  }
  t = await tk({ who: 'opsNjFl' }); await t.page.click('#trFolds');
  check('an ops manager: their markets on the URL and on the page', [dealReads(t.reads).map(x => param(x, 'market')), await texts(t.page, '#trResults b')], [['in.(NJ,FL)'], ['4 Ledger Example St', '5 Ledger Example St']]);
  check('...and no grouping by building without New York', await t.page.$$eval('#trBy option', o => o.map(x => x.value)), ['year', 'town', 'agent']);
  await t.ctx.close();
  t = await tk({ who: 'ops' });
  check('...one market: no market to choose, and nothing said about the other two', [await has(t.page, '#trMarket'), /not checked/.test(await bodyText(t.page))], [false, false]);
  await t.ctx.close();
  t = await tk({ who: 'opsNone' });
  check('...no market: the plain line and no read', [await texts(t.page, '#trEmpty'), dealReads(t.reads)], [['No closed deals for your markets.'], []]);
  await t.ctx.close();
  t = await tk({ closings: [] });
  check('nothing in it: one plain line, no zero total, no controls', [await texts(t.page, '#trEmpty'), await t.page.$$eval('#trSay, #trSearch, select', e => e.length)], [['No closed deals here yet.'], 0]);
  await t.ctx.close();
  t = await tk({ fail: 9 });
  await t.page.waitForSelector('#dlFailed', { timeout: 30000 }).catch(() => {});
  check('a failed read says so, with Try again', [await texts(t.page, '#dlFailed b'), await has(t.page, '#dlRetry')], [['The track record couldn\'t load.'], true]);
  await t.ctx.close();
  const LEDGER = Array.from({ length: 1000 }, (_, i) => cl(i + 100, { closed_on: (2006 + i % 21) + '-02-03' }));
  t = await tk({ closings: LEDGER });   // the fake ignores the offset, so every page comes back full
  check('three pages at most, and past them the total says it is partial', [dealReads(t.reads).map(x => param(x, 'offset')), /partial/.test((await texts(t.page, '#trCap'))[0])], [[null, '1000', '2000'], true]);
  await t.ctx.close();
  const SOME = LEDGER.slice(0, 60).map((r, i) => Object.assign({}, r, i % 5 ? { building_id: 'b' + (1 + i % 2), agents: [i % 2 ? 'john-gasdaska' : 'katie-cook'], deal_id: D.coop } : { market: i % 2 ? 'NJ' : 'FL', town: 'North Sampleton Beach', address: i + ' Very Long Example Boulevard North' })).concat([CLOSINGS[6]]);
  t = await tk({ closings: SOME, viewport: { width: 390, height: 844 } }); p = t.page;
  check('every year starts closed', [await p.$$eval('details', d => d.some(x => x.open)), await p.$$eval('details', d => d.length > 3)], [false, true]);
  check('one button opens them all and closes them again', [await p.$$eval('details[open]', e => e.length), await texts(p, '#trFolds'), await p.click('#trFolds').then(() => p.$$eval('details', e => e.every(x => x.open))), await texts(p, '#trFolds'), await p.click('#trFolds').then(() => p.$$eval('details[open]', e => e.length))], [0, ['Expand all'], true, ['Collapse all'], 0]);
  const tm = await p.evaluate(() => ({ sideways: document.documentElement.scrollWidth > window.innerWidth, over: [...document.querySelectorAll('.dl *')].filter(e => e.checkVisibility() && !e.closest('.sr') && e.getBoundingClientRect().right > window.innerWidth + 1).length, small: [...document.querySelectorAll('.dl a, .dl summary, .dl select, .dl input')].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 43.5).map(e => e.id || e.className) }));
  check('on a phone: no sideways scroll, nothing past the edge, everything to tap 44px', [tm.sideways, tm.over, tm.small], [false, 0, []]);
  await t.ctx.close();
  t = await tk({ closings: SOME }); p = t.page;
  await p.selectOption('#trBy', 'agent'); await p.click('summary >> nth=1'); await p.click('details[open] a.tr-row >> nth=0'); await p.waitForSelector('#dsBack');
  check('a deal opened from the track record leads back to it', await p.$eval('#dsBack', a => [a.textContent, a.getAttribute('href')]), ['Back to the track record', './']);
  await p.goBack(); await p.waitForSelector('#trBy');
  check('...and the browser\'s Back finds the grouping and the open fold as they were left', [await p.$eval('#trBy', s => s.value), await p.$$eval('details', d => d.map(x => x.open).slice(0, 2))], ['agent', [false, true]]);
  await p.click('details[open] a.tr-row >> nth=0'); await p.waitForSelector('#dsBack'); await p.click('#dsBack'); await p.waitForSelector('#trBy');
  check('...and so does the page\'s own link', [await p.$eval('#trBy', s => s.value), await p.$$eval('details', d => d.map(x => x.open).slice(0, 2))], ['agent', [false, true]]);
  check('...with no address in what the browser keeps', /Example|Sample/.test(await p.evaluate(() => JSON.stringify(history.state))), false);
  // the list a search narrowed isn't kept, so neither is the place in it
  await p.fill('#trSearch', 'Example'); await p.waitForTimeout(400); await p.evaluate(() => scrollTo({ top: 300, behavior: 'instant' })); await p.waitForTimeout(200); const searched = await p.evaluate(() => scrollY);
  await p.evaluate(() => document.querySelector('a.tr-row').click()); await p.waitForSelector('#dsBack'); await p.goBack(); await p.waitForSelector('#trBy'); await p.waitForTimeout(500);
  check('back after a search: the whole list, from the top', [searched > 100, await p.$eval('#trSearch', e => e.value), await p.evaluate(() => scrollY)], [true, '', 0]);
  await t.ctx.close();
  t = await tk({ query: '?id=' + D.coop + '&from=record' }); await t.page.click('#dsBack'); await t.page.waitForSelector('#trMain');
  check('a copied link to a deal still leads back to the track record', await has(t.page, '#trSay'), true);
  await t.ctx.close();
  if (SHOTS) for (const [file, vp, by] of [['track-phone.png', { width: 390, height: 844 }, 'year'], ['track-desktop.png', { width: 1280, height: 900 }, 'year'], ['track-building-phone.png', { width: 390, height: 844 }, 'building'], ['track-building-desktop.png', { width: 1280, height: 900 }, 'building']]) {
    t = await tk({ closings: SOME, viewport: vp }); await t.page.selectOption('#trBy', by); await t.page.screenshot({ path: path.join(SHOTS, file) }); await t.ctx.close();
  }

  /* ---------- the map: real streets (its outlines are real), made-up deals ---------- */
  const MK = require('../assets/js/track-map.js');
  const spot = (n, address, lat, lng, o) => { const r = cl(n, Object.assign({ address }, o)); return { r, p: { key: MK.keyOf(r), lat, lng } }; };
  const ON = [spot(1, '12 East 70th Street', 40.7705, -73.9665, { unit: '4A', closed_on: '2025-03-01' }), spot(2, '12 East 70th Street', 40.7705, -73.9665, { unit: '5B', closed_on: '2024-03-01' }), spot(3, '200 West 78th Street', 40.7822, -73.9795, { closed_on: '2023-03-01' }), spot(4, '7 Sample Way', 40.3479, -74.0643, { market: 'NJ', town: 'Red Bank', closed_on: '2022-03-01' })];
  const MAPPED = ON.map(x => x.r).concat([cl(5, { address: '99 Nowhere Street', closed_on: '2021-03-01' })]), POINTS = ON.map(x => x.p).filter((x, i, l) => l.findIndex(y => y.key === x.key) === i);
  const rowsOf = q => q.$$eval('#trResults li b', e => e.map(x => x.textContent));
  t = await tk({ closings: MAPPED, points: POINTS }); p = t.page;
  check('the map: one read more, of the points alone; and one of the deals under way', t.reads.filter(x => /^rpc\//.test(x)).sort(), ['rpc/client_deals', 'rpc/team_deal_points?limit=1000']);
  check('a plate for each market with a deal, each with its count, and what is not on the map is counted', [await texts(p, '.tm-plate b'), (await texts(p, '#tmOff'))[0]], [['New York', 'New Jersey'], '1 not on the map']);
  await p.click('.tm-plate[data-m="NYC"]'); await p.waitForSelector('.tm-live');
  check('a plate opens its market, on the map and in the list', [await p.$eval('#trMarket', e => e.value), await texts(p, '#trSay')], ['NYC', ['4 sales since 2021, $4 million in all.']]);
  await p.selectOption('#tmPlace', { index: 1 });
  check('a place chosen by name keeps its own deals only, and is outlined', [await p.$eval('#tmPlace', e => e.value), await rowsOf(p), await p.$$eval('.tm-ring', e => e.length), (await texts(p, '#trSay'))[0]], ['Upper East Side', ['12 East 70th Street, 4A', '12 East 70th Street, 5B'], 1, '2 sales on the Upper East Side since 2024, $2 million in all.']);
  await p.selectOption('#tmPlace', ''); await p.focus('.tm-live'); await p.keyboard.press('ArrowRight');
  check('by keyboard: an arrow says a place aloud, Enter chooses it, Escape shows every place again', [await p.$eval('#tmBody [role="status"]', e => e.textContent), await p.keyboard.press('Enter').then(() => rowsOf(p)).then(x => x.length), await p.focus('.tm-live').then(() => p.keyboard.press('Escape')).then(() => rowsOf(p)).then(x => x.length)], ['Upper East Side, 2 sales', 2, 4]);
  await p.evaluate(() => document.activeElement.blur()); await p.selectOption('#tmPlace', { index: 1 }); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(600);
  const dot = await p.$eval('.tm-hit', e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }); await p.mouse.click(dot[0], dot[1]);
  check('one press on a dot, with the map not yet in use, chooses that address, and its few deals are simply listed', [await texts(p, '#tmClear'), (await texts(p, '#trSay'))[0], await p.$$eval('#trFlat li', e => e.length), await p.isVisible('#trListbar')], [['12 East 70th Street Show every place again'], '2 sales at 12 East 70th Street since 2024, $2 million in all.', 2, false]);
  await p.click('#tmClear');
  await p.click('#tmOff');
  check('...with a line that says why', /couldn't place these addresses for certain/.test((await texts(p, '#trNotes'))[0]), true);
  check('the ones not on the map can be listed, and the way back is beside them', [await rowsOf(p), await p.$$eval('#tmClear', e => e.length), await p.click('#tmClear').then(() => rowsOf(p)).then(x => x.length)], [['99 Nowhere Street'], 1, 4]);
  await p.selectOption('#tmPlace', { index: 1 }); await p.fill('#trSearch', 'example st'); await p.fill('#trSearch', 'West 78th');
  check('a search looks everywhere, not only in the place chosen on the map', await rowsOf(p), ['200 West 78th Street']);
  await p.fill('#trSearch', ''); await p.selectOption('#trKind', 'rental');
  check('nothing to show: no map, and nothing to group or fold', [await texts(p, '#trNoMatch'), await p.isVisible('#trMap'), await p.isVisible('#trListbar')], [['No rentals here yet.'], false, false]);
  await p.selectOption('#trKind', 'sale'); await p.waitForTimeout(600);
  check('...and back on sales the whole map is there again, not zoomed in', [await p.isVisible('#trMap'), await p.$$eval('.tm-near', e => e.length), await p.isVisible('#trListbar')], [true, 0, true]);
  await p.click('#tmAll'); check('and one press goes back to every market', [await p.$eval('#trMarket', e => e.value), await p.$$eval('.tm-plate', e => e.length)], ['', 2]);
  check('nothing kept by the browser holds an address, and no request left for a map service', [/70th|78th|Nowhere/.test(await p.evaluate(() => JSON.stringify([history.state, Object.entries(localStorage), Object.entries(sessionStorage)]))), t.all.filter(u => !/^(http:\/\/localhost|data:|blob:)/.test(u) && !/\/(rest|auth)\/v1\//.test(u)), t.errors], [false, [], []]);
  await t.ctx.close();
  t = await tk({ closings: MAPPED, points: [] });
  check('no points: no map, and the list is as it was', [await p === t.page, await has(t.page, '#trMap'), (await texts(t.page, '#trSay'))[0], t.errors], [false, false, '5 sales since 2021, $5 million in all.', []]);
  await t.ctx.close();
  t = await tk({ who: 'agent', closings: MAPPED, points: POINTS, team: ON.map(x => ({ market: x.r.market, kind: 'sale', side: 'list', address: x.r.address, unit: x.r.unit, town: x.r.town, building: null, year: 2024, agents: [] })) });
  check('an agent has the map with no price on it', [await p === t.page, (await texts(t.page, '.tm-plate b')).length, /\$/.test(await t.page.$eval('main', e => e.innerText)), t.errors], [false, 2, false, []]);
  await t.ctx.close();
  t = await tk({ who: 'opsNjFl', closings: MAPPED, points: POINTS.filter(x => /^NJ/.test(x.key)) });
  check('an ops manager\'s map has their own markets only: one of them has deals, so it is drawn at once', [await texts(t.page, '.tm-plate b'), /^Map of New Jersey\./.test(await t.page.$eval('.tm-live', e => e.getAttribute('aria-label')))], [[], true]);
  await t.ctx.close();
  t = await tk({ closings: MAPPED, points: POINTS, viewport: { width: 390, height: 844 } }); p = t.page; await p.click('.tm-plate[data-m="NYC"]'); await p.waitForSelector('.tm-live');
  check('the map on a phone: no sideways scroll, and every control 44px', await p.evaluate(() => [document.documentElement.scrollWidth > window.innerWidth, [...document.querySelectorAll('.tm button, .tm select, #trFolds, #trBy')].filter(e => e.checkVisibility() && e.getBoundingClientRect().height < 43.5).map(e => e.id || e.className)]), [false, []]);
  await t.ctx.close();

  /* ---------- the review screenshots (SHOTS=<dir>), from the made-up rows above and nothing else ---------- */
  if (SHOTS) {
    const CLEAN = RECORDS.filter(r => [D.hostile, D.gone, D.nj].indexOf(r.id) === -1);
    const PHONE = { width: 390, height: 844 }, DESK = { width: 1280, height: 900 };
    for (const [file, o] of [['deals-list-phone.png', { viewport: PHONE }], ['deals-list-desktop.png', { viewport: DESK }], ['deals-list-folded-phone.png', { viewport: PHONE, records: FOLD }], ['deal-coop-phone.png', { viewport: PHONE, query: '?id=' + D.coop }], ['deal-coop-desktop.png', { viewport: DESK, query: '?id=' + D.coop }],
      ['deal-sparse-phone.png', { viewport: PHONE, query: '?id=' + D.sparse }], ['deals-notforyou-phone.png', { viewport: PHONE, who: 'agent' }]]) {
      t = await open(Object.assign({ records: CLEAN }, o));
      await shot(t.page, file);
      await t.ctx.close();
    }
    // the print button as it is first seen: the top of a deal's page, not the whole page
    for (const [file, viewport] of [['deal-print-button-phone.png', PHONE], ['deal-print-button-desktop.png', DESK]]) {
      t = await open({ records: CLEAN, viewport, query: '?id=' + D.coop });
      await t.page.screenshot({ path: path.join(SHOTS, file) });
      await t.ctx.close();
    }
  }

  /* ---------- the walk script never answers a deal table from a backup ---------- */
  const walk = fs.readFileSync(path.join(__dirname, 'walk-roles.js'), 'utf8');
  const pm = /const PRIVATE = \/(.+?)\/([a-z]*);/.exec(walk);
  const PRIVATE = pm ? new RegExp(pm[1], pm[2]) : null;
  check('walk-roles.js answers every table whose name starts deal_ empty, and the sellers\' tables still', pm ? ['deal_records', 'deal_parties', 'deal_anything_new', 'deal_sellers', 'deal_seller_changes'].map(n => PRIVATE.test(n)) : null, [true, true, true, true, true]);
  check('that pattern leaves the ordinary tables alone', pm ? ['properties', 'places', 'buildings', 'members', 'ideal_rows'].map(n => PRIVATE.test(n)) : null, [false, false, false, false, false]);
  check('walk-roles.js has no deals page to walk, and uses the pattern where it answers a table', [/workspace\/deals|['"]deals['"]/.test(walk), /if \(PRIVATE\.test\(name\)\) return \[\];/.test(walk)], [false, true]);

  await browser.close();
  if (failures.length) { console.log(failures.length + ' FAILED, ' + pass + ' passed\n\n' + failures.join('\n\n')); process.exit(1); }
  console.log(pass + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
