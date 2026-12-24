/* ============================================================
   tools/seller-package/content.js: the deck's state and its fixed copy
   (marketing plan, testimonials, prep lists, films, markets, agents), and
   which films and quotes a deck shows.

   The Seller Package's script is five classic scripts sharing one global
   scope, loaded in this order by index.html: content.js, photos.js,
   pages.js, panel.js, piece.js. Code that runs while a file loads may only
   use what an earlier file defines; functions called later may use any.
   ============================================================ */
'use strict';

const P = window.Pitch, esc = P.esc;
const PD = window.GVC_PHOTODND;
const DECK = 'Seller Package';

/* The website printed in every footer. Not editable — the footer, the
   social handles and the links are all fixed team boilerplate in all three
   builders, so none of them can print a wrong one. */
const SITE = 'gvcrealestateteam.com';

/* ============================================================
   STATE
   ============================================================ */
const state = {
  address:'', city:'', state:'', zip:'',
  beds:'', baths:'', sqft:'', ptype:'', year:'', maint:'', taxes:'', cc:'',
  blurb:'', features:'',
  client:'', date:'',
  photos:[], map:null,
  comps:[],
  priceLow:'', priceMid:'', priceHigh:'', recBand:'mid',
  showProperty:true,
  agents:[],
  /* a roster agent id, or '' - the Version pick: any agent presents their own copy */
  version:'',
  /* The deck's market - 'nj', 'nyc' or 'fl' (Florida prints New Jersey's wording: deckWords). Defaults from
     the State field typed on the property; 'nyc' for a deck with no property
     yet, the firm being New York-headquartered. */
  market:'nyc',
  /* Both null mean "follow": the video selection follows the market, the
     testimonials follow the Agents section. An array of ids means the agent
     has taken the choice over by hand. */
  videos:null,
  reviews:null,
  pos:{}
};

/* What a deck looks like before any property is loaded. The reset a property
   switch performs is derived from this rather than hand-listed, so a field
   added above is covered the day it is added — a hand-list is how the previous
   seller's name, recommended price and price band came to survive onto the
   next listing's deck. */
const BLANK = structuredClone(state);

/* The deck's fixed team copy (marketing plan rows, testimonials library,
   social QRs, listing films and the prose beside them) lives in
   assets/js/seller-copy.js, shared with the NYC Pitch so both print the same words. */
const { PLAN_ROWS, planFor, REVIEWS, PLAN_SOCIAL, VIDEOS, VIDEO_COPY_SHARED, VIDEO_COPY } = window.GVC_SELLER_COPY;

/* How many quotes page 10 has room for. */
const REVIEW_SLOTS = 4;

/* Where the closing page's QR sends a reader: the team's property page
   rather than the homepage, so a scan lands on the listings. */
const TEAM_QR_URL = 'https://www.gvcrealestateteam.com/property';


/* ------------------------------------------------------------
   PREPARING YOUR HOME — the seller checklist, verbatim from the
   team's printed sales plan. Group | icon | items (semicolon-separated).
   ------------------------------------------------------------ */
const PREP = [
  ['General Maintenance', 'box',
   'Oil squeaky doors;Tighten doorknobs;Replace burned out lights;Clean and repair windows;' +
   'Touch up chipped paint;Repair cracked plaster;Repair leaking taps and toilets'],
  ['Cleaning', 'home',
   'Shampoo carpets;Clean washer, dryer, and tubs;Clean furnace;Clean fridge and stove;' +
   'Clean and freshen bathrooms'],
  ['Showing Ready', 'pen',
   'Clean and tidy entrance;Functional doorbell;Polish door hardware;' +
   'Paint doors, railings, etc. <em>(as necessary)</em>'],
  ['Curb Appeal 101', 'trees',
   'Cut lawns;Trim shrubs and lawns;Weed and edge gardens;Pick up any litter;' +
   'Clear walk and driveway of leaves;Repair gutters and eaves;Touch up exterior paint'],
  ['That Extra Touch', 'sun',
   'Be absent during showings;Turn on all lights;Light fireplace;Open drapes in the day time;' +
   'Play quiet background music;Keep pets outdoors'],
  ['Tidy and Organized', 'check',
   'Clear stairs and halls;Store excess furniture;Clear counters and stove;Make closets neat and tidy']
];

/* The New York version, for an apartment rather than a house (drafted
   2026-10-07 for Matt's review, not from the printed plan): same six-group
   page, with the building taking Curb Appeal's place and the house-only lines
   (lawns, furnace, doorbell, fireplace) swapped for their apartment ones. */
const PREP_NYC = [
  ['General Maintenance', 'box',
   'Oil squeaky doors;Tighten doorknobs and cabinet pulls;Replace burned out lights;Clean and repair windows;' +
   'Touch up chipped paint;Repair cracked plaster;Repair leaking taps and toilets'],
  ['Cleaning', 'home',
   'Shampoo carpets and clean rugs;Clean washer, dryer, and tubs;Clean radiators and AC units;' +
   'Clean fridge, stove and dishwasher;Clean and freshen bathrooms'],
  ['Showing Ready', 'pen',
   'Clean and tidy entry;Check the buzzer and intercom;Polish door hardware;' +
   'Touch up the front door <em>(as necessary)</em>'],
  ['The Building', 'building',
   'Tell the managing agent and front desk you are selling;Confirm the building’s showing rules;' +
   'Leave keys and access for showings;Find your deed or co-op share certificate and lease;' +
   'Keep recent maintenance or common charge statements;Note any assessments or building projects'],
  ['That Extra Touch', 'sun',
   'Be absent during showings;Turn on all lights;Open blinds and shades in the day time;' +
   'Set the heat or AC to a comfortable temperature;Play quiet background music;Keep pets out during showings'],
  ['Tidy and Organized', 'check',
   'Clear entry and hallways;Store excess furniture;Clear counters and stove;Clear windowsills for the light;' +
   'Make closets neat and tidy']
];

/* How many video cards page 11 has room for. Picking fewer is fine — .vid
   is flex:1, so the cards simply grow. */
const VIDEO_SLOTS = 3;

/* Florida has its own costs, legal text, states line and Videos page (VIDEO_COPY.fl, no
   films yet), and no wording of its own: the rest prints New Jersey's (D100, GVC_MARKETS.deck). */
const deckWords = () => GVC_MARKETS.deck(state.market.toUpperCase());
/* The market of a saved deck. One saved before Florida had its button says 'nj' or 'nyc'
   on a Florida home, or on a Florida agent's copy with no State yet: both are Florida. */
const marketOf = s => {
  const st = String(s.state || '').trim().toUpperCase();
  const fl = st ? st === 'FL' : !!s.version && (window.GVC_AGENT(P.versionId(s.version)) || {}).market === 'FL';
  return s.market === 'fl' || fl ? 'fl' : s.market === 'nj' ? 'nj' : 'nyc';
};
/* The monthly costs this home has (GVC_FACTS.costsFor, the rule every page and piece shares), each with this deck's box
   for it. The boxes hold what the job holds, a figure per month; taxes print yearly where that is how they are quoted. */
const COST_BOX = { maintenance:'maint', commonCharges:'cc', taxesMonthly:'taxes' };
const costs = () => GVC_FACTS.costsFor(state.market, state.ptype).map(c => ({ ...c, box: COST_BOX[c.name] }));
const costText = c => {
  const n = GVC_LISTING.monthlyAmount(state[c.box]);
  if (!n) return '';
  return P.money(c.per === 'yr' ? n * 12 : n) + ' / ' + c.per;
};

/* The markets, in the order the toggle prints them. */
const MARKETS = [['nj', 'New Jersey'], ['nyc', 'New York'], ['fl', 'Florida']];
/* The three states, with the market's own first (as in the Buyer Package). */
const STATE_LINE = () => ({ nj: ['New Jersey', 'New York', 'Florida'], fl: ['Florida', 'New York', 'New Jersey'] })[state.market] ||
  ['New York', 'New Jersey', 'Florida'];

/* New Jersey stock photos, used in a slot nobody has dropped a photo into.
   Pexels (free licence): cover 22765211 (Asbury Park Convention Hall), hero 18500756 (Casino Pier,
   Seaside Heights), strategy 8932871 (Connor McKenzie, Little Egg Harbor canals). Copies are in the
   shared Stock Photos folder. */
const NJ_STOCK = {
  cover:    '../../assets/img/nj/stock-cover.jpg',
  hero:     '../../assets/img/nj/stock-hero.jpg',
  /* Marli's drone shot, a Monmouth County aerial (2026-10-28; final pick still open) */
  strategy: '../../assets/img/nj/marli-drone.webp'
};
const photoFor = name => slot(name) || (state.market === 'nj' ? NJ_STOCK[name] : null) || null;

/* ============================================================
   HELPERS
   ============================================================ */
const headshotFor = a => a.photo;
const hasMarli = () => state.agents.indexOf('marli-silver') >= 0;
/* The version's agent (roster row), or null for a team copy. */
const verAgent = () => { const v = P.versionId(state.version); return v ? GVC_AGENT(v) : null; };
/* A version agent's own Instagram (from the roster) replaces the team's
   channels in their copy. Agents without one keep the team's. */
const verIG = () => { const a = verAgent(); const h = a && (a.instagram || '').trim(); return h ? h.replace(/^@?/, '@') : ''; };
/* Marli Silver's admin is James Huber; a New Jersey deck's closing page prints him on her row
   (Pitch.agentRow's "Admin" line). His details come from the roster. */
const ADMINS = { 'marli-silver': 'james-huber' };
const agents = () => P.agentsOf(state).map(a => {
  const ad = deckWords() === 'nj' && ADMINS[a.id] && window.GVC_AGENT(ADMINS[a.id]);
  return ad ? Object.assign({}, a, { admin: ad.name + (ad.email ? ' · ' + ad.email : '') }) : a;
});
const listOf = txt => String(txt || '').split('\n').map(l => l.trim()).filter(Boolean);
/* Lazily creates the crop position for a photo slot, so a render function
   can always read state.pos.<key>.x/.y even before the drag helper wires
   the box after paint. */
function posFor(key) { return state.pos[key] || (state.pos[key] = { x: 50, y: 50 }); }

/* ---------- the three selections ----------
   All three answer the same question: given what the agent has ticked, and
   what they have left alone, what does this page print? Each degrades
   quietly past a stale id — a film or a review dropped from the library
   above should not throw in a deck that still names it, so every lookup
   ends in .filter(Boolean), the discipline P.agentsOf() already uses.

   Selections are always rebuilt in library order rather than click order,
   so a deck comes out the same however its ticks were reached. */

/* Page 11's cards. state.videos === null means the selection is still
   following the market toggle, which offers that market's three films. */
function videoIds() {
  return state.videos === null
    ? VIDEOS.filter(v => v.market === state.market).map(v => v.id)
    : state.videos;
}
function chosenVideos() {
  const ids = videoIds();
  return VIDEOS.filter(v => ids.indexOf(v.id) > -1).slice(0, VIDEO_SLOTS);
}

/* Page 10's quotes. state.reviews === null means the selection is still
   following the Agents section.

   Following fills round-robin across the picked agents in roster order,
   taking each agent's reviews in library order, then tops up from the
   reviews that name nobody, then from the deck's own market, then from
   whatever is left. Round-robin rather
   than agent-by-agent because John and Marli together should print two of
   each: four quotes in one voice reads like one agent's page, and this one
   is titled Testimonials. Most of the roster has no attributed
   review at all, so picking one of them fills from the team reviews and
   then the remainder — which is right rather than awkward. */
/* Credits nobody: unattributed, or a generic team review lent to an agent. */
const teamReview = r => !r.agents.length || r.generic;
function followedReviewIds() {
  const usable = REVIEWS.filter(r => r.fill !== false);
  const picked = agents().map(a => a.id);
  const queues = picked.map(id => usable.filter(r => r.agents.indexOf(id) > -1));
  const out = [];
  const take = r => { if (r && out.indexOf(r.id) < 0) out.push(r.id); };
  for (let i = 0; out.length < REVIEW_SLOTS && i < usable.length; i++)
    queues.forEach(q => { if (out.length < REVIEW_SLOTS) take(q[i]); });
  /* unattributed reviews: this market's own first, then any */
  usable.filter(r => teamReview(r) && r.market === deckWords()).forEach(r => { if (out.length < REVIEW_SLOTS) take(r); });
  usable.filter(teamReview).forEach(r => { if (out.length < REVIEW_SLOTS) take(r); });
  usable.filter(r => r.market === deckWords()).forEach(r => { if (out.length < REVIEW_SLOTS) take(r); });
  usable.forEach(r => { if (out.length < REVIEW_SLOTS) take(r); });
  return out;
}
function reviewIds() {
  return state.reviews === null ? followedReviewIds() : state.reviews;
}
function chosenReviews() {
  const ids = reviewIds();
  return REVIEWS.filter(r => ids.indexOf(r.id) > -1).slice(0, REVIEW_SLOTS);
}

/* QR as vector SVG — shared by all four builders, assets/js/qr.js */
const qrSvg = window.GVC_QR;

