/* ============================================================
   tools/nyc-pitch/content.js: the deck's state, its own fixed copy (the
   Digital Reach figures, the divider pages) and which films and quotes it
   shows.

   The NYC Pitch is the team's standard New York listing proposal (the
   250 West 94th Street #11B deck, August 2026, was the model), built on the
   Seller Package's code. It is a standalone tool for now: no job, no
   property library (Matt, 2026-12-09: "link to jobs later").

   Five classic scripts share one global scope, loaded in this order by
   index.html: content.js, photos.js, pages.js, panel.js. Code that runs
   while a file loads may only use what an earlier file defines.

   The plan rows, the testimonials library, the plan's social QRs, the films
   and the prose beside them come from assets/js/seller-copy.js, shared with
   the Seller Package, so the two decks print the same words.
   ============================================================ */
'use strict';

const P = window.Pitch, esc = P.esc;
const PD = window.GVC_PHOTODND;
const DECK = 'NYC Pitch';
const SITE = 'gvcrealestateteam.com';
const MARKET = 'nyc';
const { planFor, REVIEWS, PLAN_SOCIAL, VIDEOS, VIDEO_COPY } = window.GVC_SELLER_COPY;

/* ============================================================
   STATE
   ============================================================ */
const state = {
  address:'', client:'', date:'',
  photos:[], map:null,
  /* a blank back after every page, for two-sided printing, as the model
     deck has: each sheet's reverse carries the monogram and nothing else */
  backs:true,
  /* the three founders, as on the model deck's closing page */
  agents:['john-gasdaska', 'tj-verdiglione', 'jonathan-conlon'],
  /* null = follow: the films are New York's, the quotes follow the agents */
  videos:null,
  reviews:null,
  pos:{}
};

/* ============================================================
   FIXED COPY
   ============================================================ */
/* Where the closing page's QR sends a reader. */
const TEAM_QR_URL = 'https://www.gvcrealestateteam.com/property';

/* The testimonials page's opening line, from the model deck. */
const REVIEWS_INTRO =
  'We&rsquo;re incredibly grateful to have worked with incredible clients throughout our 20+ years in ' +
  'NYC real estate. There&rsquo;s no one better to hear about our performance as a team than from them directly.';

/* Our Digital Reach. The four figures are the model deck's (August 2026).
   Matt, 2026-12-09: use these "unless we have newer ones somewhere"; mail
   and Drive held none newer that day. Update them here when they move.
   icon | channel | figure | what it counts */
const REACH = [
  ['instagram', 'Instagram',              '25K',       'Combined followers'],
  ['youtube',   'YouTube',                '6,000+',    'All-time watch hours'],
  ['mic',       'Podcast',                '15,000+',   'Total listens'],
  ['globe',     'Elliman &amp; StreetEasy','Thousands', 'Of daily views']
];

/* The three divider pages. Each prints a photo full-bleed under its title.
   The photos are the model deck's own (August 2026), copied out of its PDF
   into assets/img/nyc/; their original source is not recorded. A photo
   pinned to the divider in the Photos panel takes its place. */
const DIVIDERS = {
  past:         { title:'Past Sales',                     img:'../../assets/img/nyc/past-sales.jpg',        pos:{ x:50, y:40 } },
  building:     { title:'Comparable Building Sales',      img:'../../assets/img/nyc/comp-building.jpg',     pos:{ x:50, y:50 } },
  neighborhood: { title:'Comparable Neighborhood Sales',  img:'../../assets/img/nyc/comp-neighborhood.jpg', pos:{ x:50, y:50 } }
};
const REACH_PHOTO = '../../assets/img/nyc/digital-reach.jpg';

/* How many quotes and films the pages have room for. The model deck runs
   three of each. */
const REVIEW_SLOTS = 3;
const VIDEO_SLOTS = 3;

/* The states, New York first. */
const STATE_LINE = ['New York', 'New Jersey', 'Florida'];

/* ============================================================
   HELPERS
   ============================================================ */
const headshotFor = a => a.photo;
const agents = () => P.agentsOf(state);
function posFor(key) { return state.pos[key] || (state.pos[key] = { x: 50, y: 50 }); }

/* The films: New York's, or what the agent ticked. */
const NYC_FILMS = VIDEOS.filter(v => v.market === MARKET);
function videoIds() { return state.videos === null ? NYC_FILMS.map(v => v.id) : state.videos; }
function chosenVideos() {
  const ids = videoIds();
  return NYC_FILMS.filter(v => ids.indexOf(v.id) > -1).slice(0, VIDEO_SLOTS);
}

/* The quotes, following the picked agents the way the Seller Package does:
   round-robin across the agents in roster order, then the reviews that name
   nobody, then New York's, then anything left. Never Daniel Champoli or
   Jessica Wolf: the shared library leaves them out (see seller-copy.js). */
const teamReview = r => !r.agents.length || r.generic;
function followedReviewIds() {
  const usable = REVIEWS.filter(r => r.fill !== false);
  const queues = agents().map(a => usable.filter(r => r.agents.indexOf(a.id) > -1));
  const out = [];
  const take = r => { if (r && out.indexOf(r.id) < 0) out.push(r.id); };
  for (let i = 0; out.length < REVIEW_SLOTS && i < usable.length; i++)
    queues.forEach(q => { if (out.length < REVIEW_SLOTS) take(q[i]); });
  usable.filter(r => teamReview(r) && r.market === MARKET).forEach(r => { if (out.length < REVIEW_SLOTS) take(r); });
  usable.filter(teamReview).forEach(r => { if (out.length < REVIEW_SLOTS) take(r); });
  usable.filter(r => r.market === MARKET).forEach(r => { if (out.length < REVIEW_SLOTS) take(r); });
  return out;
}
function reviewIds() { return state.reviews === null ? followedReviewIds() : state.reviews; }
function chosenReviews() {
  const ids = reviewIds();
  return REVIEWS.filter(r => ids.indexOf(r.id) > -1).slice(0, REVIEW_SLOTS);
}

const qrSvg = window.GVC_QR;
