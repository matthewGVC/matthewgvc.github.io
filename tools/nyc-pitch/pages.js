/* ============================================================
   tools/nyc-pitch/pages.js: the page list and one builder per page, keyed
   in RENDER. Third of the scripts (see content.js).

   The company pages (Our Team, Marketing), the plan, the films and the
   close are the Seller Package's New York pages, copied from
   tools/seller-package/pages.js. Change the copy in both, or move it into
   assets/js/seller-copy.js the next time either changes.
   ============================================================ */
'use strict';

/* ============================================================
   PAGE LIST — the model deck's order. With "blank backs" on, every page is
   followed by its reverse, so the deck prints two-sided with each page on
   its own sheet. Page numbers count the printed pages only.
   ============================================================ */
const CONTENT = [
  { key:'cover',        title:'Cover' },
  { key:'about',        title:'Our Team' },
  { key:'studio',       title:'Marketing' },
  { key:'reviews',      title:'Client Testimonials' },
  { key:'past',         title:'Past Sales' },
  { key:'map',          title:'Where We Have Sold' },
  { key:'building',     title:'Comparable Building Sales' },
  { key:'neighborhood', title:'Comparable Neighborhood Sales' },
  { key:'videos',       title:'Professional Videos' },
  { key:'plan',         title:'Marketing Plan' },
  { key:'reach',        title:'Our Digital Reach' },
  { key:'contact',      title:'Thank You' }
];
function pageList() {
  const out = [];
  CONTENT.forEach((p, i) => {
    out.push(Object.assign({ n: i + 1 }, p));
    if (state.backs) out.push({ key:'back', title:'Back of ' + p.title });
  });
  return out;
}
let PAGES = pageList();
const OF = CONTENT.length;

/* ============================================================
   PAGE RENDERERS
   ============================================================ */
function pgCover() {
  return P.frameCover({
    kicker: '',
    title: state.address || 'Property Address',
    foot: coverFoot(),
    image: slot('cover'),
    pos: posFor('cover')
  });
}
function coverFoot() {
  const name = String(state.client || '').trim();
  const who = name && 'Prepared for ' + (window.GVC_NAMECASE ? window.GVC_NAMECASE(name) : name);
  const line = [who, String(state.date || '').trim()].filter(Boolean).join(' · ');
  return line || STATE_LINE.join(' · ');
}

/* The reverse of a sheet: the monogram, large and faint, as on the model
   deck. Inline vector, not a CSS mask, which prints thin lines in Chrome's PDF. */
const BACK_MONO = '<svg class="back-mono" viewBox="603.7 329.9 792.7 1340.3" aria-hidden="true"><path  d="M1057.97,1061.9l-6.62-19.22c39.61-16.17,82.73-24.78,126.91-24.78,27.65,0,53.96,2.59,78.33,7.11,7.73,1.45,15.26,3.08,22.58,4.89,30.16,7.48,56.76,17.98,78.56,30.14l-25.27,137.34-11.82-1.68c-8.77-54.3-29.34-94.5-57.9-121.25-5.9-5.51-12.11-10.45-18.63-14.82-25.74-17.25-56.24-25.71-89.46-25.71-35.1,0-68.01,9.55-96.7,27.99Z"/><path  d="M1340.87,1479.67l9.29,3.39c-34.56,81.72-98.59,149.14-213.19,149.14-160.96,0-280.6-132.3-280.6-299.13,0-90.88,35.23-167.04,90.49-221.72l24.47,68.35c-12.68,36.81-19.74,80.25-19.74,129.79,0,166,88.47,264.59,214.02,264.59,82.57,0,144.09-43.82,175.26-94.4Z"/><path  d="M1215.85,1064.39l-126.38,341.21c-.52,1.39-1.84,2.31-3.32,2.31h-10.23c-1.5,0-2.83-.94-3.34-2.35l-178.09-495.63c-22.12-61.44-54.58-86.31-88.11-91.57-1.74-.27-3.04-1.73-3.04-3.5v-.98c0-1.96,1.59-3.55,3.55-3.55h214.89c1.96,0,3.55,1.59,3.55,3.55v.56c0,1.94-1.57,3.48-3.5,3.54-43.76,1.14-59.32,24.12-41.23,76.76l133.46,385.54c1.09,3.16,5.55,3.19,6.68.05l80.24-221.65"/><path  d="M1221.54,1001.87l16.47-45.5c31.48-88.64,1.17-136.62-59.81-138.37-1.93-.06-3.49-1.6-3.49-3.53v-.57c0-1.96,1.59-3.55,3.55-3.55h195.64v7.6c-48.95,4.22-86.93,54.02-116.48,134.2l-19.1,51.58"/><path  d="M1209.14,703.75h-231.76c-1.97,0-3.54,1.58-3.54,3.54v.03c0,1.81,1.35,3.31,3.13,3.52,33.24,4.01,86.33,19.84,86.33,70.55v94.55c0,35.16-15.08,62.32-42.43,78.33l7.24,21.03c44.62-10.04,84.59-26.49,113.51-41.83,1.16-.62,1.86-1.81,1.86-3.13v-148.95c0-50.88,28.71-66.64,66.02-70.57,1.81-.21,3.18-1.71,3.18-3.52,0-1.97-1.58-3.54-3.54-3.54ZM724.41,625.75c10.45-143.39,87.57-244.44,209.77-244.44,89.61,0,153.46,59.86,174.23,167.17.28,1.48,1.47,2.64,2.95,2.85l5.95.85c1.89.26,3.65-1.01,3.98-2.9l24.29-138.43c.26-1.5-.44-3.03-1.79-3.75-37.07-19.84-110.85-39.3-191.9-39.3-184.01,0-325.8,126.6-325.8,309.76,0,151.57,110.51,283.27,274.42,304.3l-7.11-19.92c-102.36-31.04-170.24-144.76-170.24-302.1,0-5.12.08-10.22.23-15.26.21-6.36.54-12.65,1.01-18.83Z"/></svg>';
function pgBack() { return '<div class="pg back">' + BACK_MONO + '</div>'; }

/* Company page (the Seller Package's, New York). */
const FOUNDERS = ['jonathan-conlon', 'john-gasdaska', 'tj-verdiglione'];
function pgAbout(n) {
  const names = FOUNDERS.map(id => { const a = window.GVC_AGENT(id); return a ? a.name : ''; }).filter(Boolean).join(' &middot; ');
  const body =
    '<div class="duo" data-pos="about0">' +
      '<img src="../../assets/team/founders-lifestyle.jpg" alt="" style="object-position:' +
        posFor('about0').x + '% ' + posFor('about0').y + '%">' +
      '<div class="cap">' + names + '</div>' +
    '</div>' +
    '<div class="dline"><b>Over ' + GVC_TEAM.SOLD_TITLE + '</b> Sold</div>' +
    '<div class="about-copy">Driven by their shared commitment to <b>excellence</b>, <b>integrity</b>, ' +
    '<b>innovation</b>, and <b>collaboration</b>, TJ, John, and Jonathan merged The Gasdaska Conlon Team ' +
    'and The Verdiglione Group in 2024 to form The Gasdaska Verdiglione Conlon Team. Their diverse ' +
    'knowledge, extensive experience, and unwavering commitment have earned them the trust of countless ' +
    'clients and partners. Known for consistently delivering <b>exceptional results</b>, the team has ' +
    'become a proven leader in <b>luxury residential transactions</b>, <b>major commercial deals</b>, and ' +
    'significant <b>new development</b> and redevelopment projects across ' +
    'New York City, New Jersey, and Florida.</div>' +
    '<div class="tri">' +
      '<div class="tb c1"><h4>Ethical and Client Centric</h4><p>Though we come from diverse backgrounds, ' +
        'we have the same values &mdash; integrity, putting our client&rsquo;s best interests first, and ' +
        'serving as advisors, not salespeople.</p></div>' +
      '<div class="tb c2"><h4>Excellence Through Experience</h4><p>With ' + GVC_TEAM.YEARS + ' years of combined experience ' +
        'across our team, we have the knowledge required to stand as a pillar of excellence within the ' +
        'industry. We are consistently recognized as top producers.</p></div>' +
      '<div class="tb c3"><h4>Personalized Listings</h4><p>Each listing is unique, and we use our ' +
        'meticulous attention to detail, creativity, and comprehensive market knowledge to craft a ' +
        'customized strategy for selling your most precious asset: your home.</p></div>' +
    '</div>' +
    '<div class="dline sm">Present <b>Your Property</b> Right</div>' +
    '<div class="tri flat">' +
      '<div class="tb c0"><h4><b>Tailored Experience</b><br>for Each Client</h4></div>' +
      '<div class="tb c3"><h4>Hosted <b>Open Houses</b><br>Personal Showings, No Lockboxes</h4></div>' +
      '<div class="tb c2"><h4>We <b>Gather Info Directly</b><br>from the Buyer</h4></div>' +
    '</div>';
  return P.page({ deck:DECK, n, of:OF, site:SITE, title:'Our Team', body });
}

/* The in-house marketing & design division (the Seller Package's). */
function pgStudio(n) {
  const crew = [
    ['ilin-graves',        'Ilin Graves-Stowe',  'Lead Graphic Designer',                         'n1', 'l'],
    ['sydney-manno',       'Sydney Manno',       'Digital Marketing &amp; Social Media Specialist','n2', 'r'],
    ['matthew-bloomfield', 'Matthew Bloomfield', 'Creative Design Assistant',                     'n3', 'r'],
    ['eric-elfstrom',      'Eric Elfstrom',      'Photographer &amp; Videographer',               'n4', 'l']
  ];
  const photo = (id, i) =>
    '<div class="cell ph" data-pos="crew' + i + '">' +
      '<img src="../../assets/team/' + id + '.jpg" alt="" style="object-position:' +
        posFor('crew' + i).x + '% ' + posFor('crew' + i).y + '%"></div>';
  const label = (nm, tt, tone, side) =>
    '<div class="cell lab ' + tone + (side === 'r' ? ' r' : '') + '">' +
      '<div class="nm">' + nm + '</div><div class="tt">' + tt + '</div></div>';
  const member = (c, i) => {
    const [id, nm, tt, tone, side] = c;
    return side === 'r' ? label(nm, tt, tone, side) + photo(id, i) : photo(id, i) + label(nm, tt, tone, side);
  };
  const ico = name => (window.icon ? window.icon(name, 'ci') : '');
  const body =
    '<div class="crew">' + crew.map(member).join('') + '</div>' +
    '<div class="dline"><b>In-House</b> Design Team</div>' +
    '<div class="about-copy">Based in Boulder, Colorado, the GVC Team&rsquo;s Marketing &amp; Design ' +
    'division is the <b>creative force behind the brand</b>, delivering <b>high-impact visual ' +
    'storytelling, strategic marketing, and cutting-edge design</b> that elevate luxury real estate to ' +
    'its highest potential. From compelling digital campaigns and dynamic social media strategies to ' +
    'world-class photography, videography, and branding, this team ensures that every property and new ' +
    'development is positioned for <b>maximum exposure and success</b>.</div>' +
    '<div class="dline sm">Our Marketing <b>Advantage</b></div>' +
    '<div class="tri">' +
      '<div class="tb c1">' + ico('pen') +
        '<h4>Immersive Visual Design</h4><p>Led by Ilin Graves-Stowe, Graphic Designer &amp; 3D Artist, we ' +
        'create stunning renderings and innovative visuals that bring properties to life and highlight ' +
        'every architectural detail.</p></div>' +
      '<div class="tb c2">' + ico('megaphone') +
        '<h4>Digital Strategy &amp; Social Media Reach</h4><p>Sydney Manno, Digital Marketing &amp; ' +
        'Social Media Specialist, curates and executes cutting-edge campaigns to expand visibility and ' +
        'engage the right audience across all platforms.</p></div>' +
      '<div class="tb c3">' + ico('clapper') +
        '<h4>Cinematic Storytelling</h4><p>Eric Elfstrom, our Photographer &amp; Videographer, produces ' +
        'breathtaking films and photography, capturing each home&rsquo;s essence and showcasing it at ' +
        'its absolute best.</p></div>' +
    '</div>';
  return P.page({ deck:DECK, n, of:OF, site:SITE, title:'Marketing', body });
}

/* Testimonials: the model deck's opening line, then the quotes picked in the
   panel (following the agents until the agent ticks something). */
const REVIEWS_URL = 'https://gvcrealestateteam.com/about';
function pgReviews(n) {
  const revQr = qrSvg(REVIEWS_URL);
  const body =
    '<div class="rev-badge">' +
      (revQr ? '<div class="rb-qr">' + revQr + '</div>' : '') +
      '<div class="rb-txt">' +
        '<div class="rb-stars">&#9733;&#9733;&#9733;&#9733;&#9733;</div>' +
        '<div class="rb-n">50+</div>' +
        '<div class="rb-l">5-star reviews</div>' +
      '</div>' +
    '</div>' +
    '<p class="rev-intro">' + REVIEWS_INTRO + '</p>' +
    '<div class="quotes">' + chosenReviews().map(r =>
      '<div class="quote"><p>' + esc(r.quote) + '</p>' +
      (r.who ? '<div class="who">' + esc(r.who) + '</div>' : '') + '</div>').join('') + '</div>';
  return P.page({ deck:DECK, n, of:OF, site:SITE, title:'Client Testimonials', body });
}

/* A divider: one photo full-bleed under the section's title, no footer.
   The model deck's photo unless the agent pinned one of theirs here. */
function pgDivider(n, p) {
  const d = DIVIDERS[p.key];
  const mine = slot(p.key);
  const pos = state.pos[p.key] || (state.pos[p.key] = Object.assign({}, d.pos));
  return '<div class="pg dv">' +
    '<div class="dv-ph" data-drop="' + p.key + '" data-pos="' + p.key + '">' +
      '<img src="' + (mine || d.img) + '" alt="" style="object-position:' + pos.x + '% ' + pos.y + '%">' +
    '</div>' +
    '<div class="dv-t"><h2>' + esc(d.title) + '</h2></div>' +
  '</div>';
}

function pgMap(n) {
  const body =
    '<div class="map-wrap"' + (state.map ? ' data-pos="map"' : '') + '>' + (state.map
      ? '<img src="' + esc(state.map.url) + '" alt="" style="object-position:' + posFor('map').x + '% ' + posFor('map').y + '%">'
      : '<div class="empty-note on-white">Drop a map export<br>in the Photos panel</div>') + '</div>';
  return P.page({ deck:DECK, n, of:OF, site:SITE, title:'Where We Have Sold', body });
}

/* The New York films, with the Seller Package's New York prose beside them. */
function pgVideos(n) {
  const body =
    '<div class="vids">' +
      '<div class="vids-copy">' + VIDEO_COPY[MARKET].map(t => '<p>' + t + '</p>').join('') + '</div>' +
      '<div class="vids-list">' + chosenVideos().map(v => {
        const code = v.qr ? '<img src="' + esc(v.qr) + '" alt="">' : qrSvg(v.url);
        return '<div class="vid">' +
          '<img src="' + v.photo + '" alt="">' +
          '<div class="vqr' + (code ? '' : ' todo') + '">' + (code || 'Video<br>link<br>needed') + '</div>' +
          '<div class="vt">' + esc(v.title) + '</div>' +
        '</div>';
      }).join('') + '</div>' +
    '</div>';
  return P.page({ deck:DECK, n, of:OF, site:SITE, title:'Professional Videos', body });
}

/* The Seller Package's plan, New York rows. */
function pgPlan(n) {
  const rows = planFor(MARKET);
  const phases = ['Pre-Launch', 'Launch', 'Ongoing'];
  const col = (phase, i) => {
    const groups = [];
    rows.filter(r => r[0] === phase).forEach(r => {
      let g = groups.filter(x => x.name === r[1])[0];
      if (!g) { g = { name: r[1], items: [] }; groups.push(g); }
      g.items.push(r[2] + (r[3] ? ' — ' + r[3] : ''));
    });
    return '<div class="ph3 p' + (i + 1) + '"><div class="ph3-h">' + phase + '</div>' +
      groups.map(g => '<div class="grp"><div class="grp-t">' + g.name + '</div><ul>' +
        g.items.map(t => '<li>' + t + '</li>').join('') + '</ul></div>').join('') + '</div>';
  };
  const social = '<div class="plan-social">' + PLAN_SOCIAL.map(([label, handle, url]) =>
    '<div class="ps"><div class="qbox">' + (qrSvg(url) || '') + '</div>' +
      '<div class="pl">' + esc(label) + '</div><div class="pv">' + esc(handle) + '</div></div>').join('') + '</div>';
  return P.page({ deck:DECK, n, of:OF, site:SITE, title:'Marketing Plan',
    body: '<div class="plan3">' + phases.map(col).join('') + '</div>' + social });
}

/* Our Digital Reach: the founders photo over the four figures, on navy. */
function pgReach(n) {
  const mine = slot('reach');
  const pos = state.pos.reach || (state.pos.reach = { x: 50, y: 30 });
  const body =
    '<div class="reach-ph" data-drop="reach" data-pos="reach">' +
      '<img src="' + (mine || REACH_PHOTO) + '" alt="" style="object-position:' + pos.x + '% ' + pos.y + '%">' +
    '</div>' +
    '<div class="reach-stats">' + REACH.map(([ic, k, v, l]) =>
      '<div class="rs">' + (window.icon ? window.icon(ic, 'ri') : '') +
        '<div class="rs-t"><div class="rs-k">' + k + '</div>' +
        '<div class="rs-v">' + v + '</div><div class="rs-l">' + l + '</div></div></div>').join('') +
    '</div>';
  return P.page({ deck:DECK, n, of:OF, site:SITE, title:'Our Digital Reach', reversed:true, body });
}

/* The close, shared with every deck (Pitch.closingPage). Three agents sit
   side by side ('trio', nyc-pitch.css), as on the model deck. */
/* The close, after the model deck's last page (Matt, 2026-12-09: "simplify the
   last page to match the old pitch"): the three states over their photos, the
   founders standing in front, their details on a navy band, then the date, the
   lockup and New York. The listing disclaimer stays, small, at the foot. */
const CLOSE_PHOTOS = [
  ['New Jersey', 'new-jersey'],
  ['New York',   'new-york'],
  ['Florida',    'florida']
];
function pgContact() {
  const list = agents().length ? agents() : FOUNDERS.map(id => window.GVC_AGENT(id)).filter(Boolean);
  const esc = P.esc;
  const ny = P.STATES.filter(s => s[0] === 'New York')[0];
  // Titles shortened the way the model deck prints them: "Lic. Assoc. R. E. Broker"
  const short = t => String(t || '').replace(/\bLicensed\b/g, 'Lic.')
    .replace(/\bAssociate\b/g, 'Assoc.').replace(/\bReal Estate\b/g, 'R. E.');
  const who = a =>
    '<div class="cl-who">' +
      '<div class="nm">' + esc(a.name) + '</div>' +
      '<div class="tt">' + esc(short(a.title)) + '</div>' +
      (a.phone ? '<div class="ln">Cell: ' + esc(a.phone) + '</div>' : '') +
      (a.office ? '<div class="ln">Office: ' + esc(a.office) + '</div>' : '') +
      (a.email ? '<div class="ln em">' + esc(a.email) + '</div>' : '') +
    '</div>';
  return '<div class="pg close3">' +
    '<div class="cl-photos">' + CLOSE_PHOTOS.map(([nm, f]) =>
      '<div class="cl-ph"><div class="cl-st">' + esc(nm) + '</div>' +
        '<img src="../../assets/img/closing/' + f + '.jpg" alt=""></div>').join('') +
    '</div>' +
    '<div class="cl-people n' + list.length + '">' + list.map(a =>
      '<div class="cl-p"><img src="' + esc(headshotFor(a)) + '" alt=""></div>').join('') +
    '</div>' +
    '<div class="cl-band n' + list.length + '">' + list.map(who).join('') + '</div>' +
    '<div class="cl-foot">' +
      '<div class="cl-date">' + esc(String(state.date || '').trim()) + '</div>' +
      '<div class="cl-lk">' + P.LOCKUP + '<div class="cl-de">Douglas Elliman Real Estate</div></div>' +
      '<div class="cl-ny">' + (ny ? P.stateMark(ny[1]) : '') + '</div>' +
    '</div>' +
    GVC_LEGAL.block('listing', MARKET) +
  '</div>';
}

const RENDER = {
  cover:pgCover, about:pgAbout, studio:pgStudio, reviews:pgReviews,
  past:pgDivider, map:pgMap, building:pgDivider, neighborhood:pgDivider,
  videos:pgVideos, plan:pgPlan, reach:pgReach, contact:pgContact, back:pgBack
};
