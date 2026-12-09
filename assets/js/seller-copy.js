/* ============================================================
   assets/js/seller-copy.js: the team's fixed listing copy, shared by the
   Seller Package (tools/seller-package) and the NYC Pitch (tools/nyc-pitch):
   the Marketing Plan rows, the client testimonials library, the social QRs
   under the plan, the listing films and the prose beside them.

   Moved here from tools/seller-package/content.js on 2026-12-09 unchanged,
   so the two decks cannot drift apart. The comments below were written for
   the Seller Package; "page 10" / "page 11" are its page numbers. Photo
   paths are relative to a tool page (tools/<slug>/), which is where both
   decks live.

   Exposes window.GVC_SELLER_COPY. Load before the tool's own scripts.
   ============================================================ */
(function (global) {
  'use strict';

  /* Default copy — the parts that are GVC boilerplate rather than
     per-client. Overwrite in the panel; these are only a starting point.
     Plan rows are Phase | Group | Title | detail — the phase groups the row
     into one of the three columns on the page.

     Four of the eighteen rows are market-specific, and used to print New York
     institutions to New Jersey sellers: REBNY is the Real Estate Board of *New
     York*, StreetEasy does not cover New Jersey, a New Jersey house has no
     offering plan to check against, and "targeted buildings" is a city idea.
     Those four carry an object of variants keyed by market; the other fourteen
     are plain strings and stay written once.

     The New Jersey rows name "the MLS" generically rather than a board.
     Monmouth Ocean would match the Fair Haven office and every NJ film, but
     naming an institution invites being wrong or going stale, and the generic
     reads correctly for any NJ listing. Matt has read all four New Jersey
     rows on the page and signed them off. */
  const PLAN_ROWS = [
    'Pre-Launch | Media Creation | Custom photography | A full shoot with our in-house photographer, timed to the property at its best.',
    'Pre-Launch | Media Creation | Professional floor plan | Produced in-house for every listing.',
    'Pre-Launch | Media Creation | Property video | A cinematic walkthrough cut for the launch and for social.',
    { nyc:'Pre-Launch | Property Info | Verify all pertinent information | Confirmed against the deed, offering plan and building records before anything goes out.',
      nj: 'Pre-Launch | Property Info | Verify all pertinent information | Confirmed against the deed, survey and tax records before anything goes out.' },
    { nyc:'Pre-Launch | Pre-Launch Marketing | Elliman &amp; REBNY notice | Immediate notice to all Elliman brokers, REBNY members and co-broke firms.',
      nj: 'Pre-Launch | Pre-Launch Marketing | Elliman &amp; MLS notice | Immediate notice to all Elliman brokers, MLS members and co-broke firms.' },
    'Pre-Launch | Pre-Launch Marketing | Teaser announcement | Social teaser ahead of the public listing date.',
    'Launch | Digital Launch | Elliman.com listing | Posted with professional photos, floor plan, description and all marketing information.',
    'Launch | Digital Launch | Brokerage &amp; contact announcement | Emailed to the entire brokerage community and our private contact lists.',
    { nyc:'Launch | Digital Launch | StreetEasy syndication | Posted with full professional details and marketing information.',
      nj: 'Launch | Digital Launch | MLS syndication | Posted to the MLS with full professional details, and syndicated to the major search portals.' },
    'Launch | Print Marketing | Marketing sheet | A professional sheet detailing the property, distributed to agents and prospective buyers.',
    'Launch | Print Marketing | Print placements | Placed in appropriate print publications.',
    { nyc:'Launch | Print Marketing | Just Listed cards | Sent to targeted buildings in the surrounding area.',
      nj: 'Launch | Print Marketing | Just Listed cards | Sent to targeted streets and neighborhoods in the surrounding area.' },
    'Ongoing | Communication | Weekly seller updates | Market traffic feedback, both buyer and web, delivered on a weekly cadence.',
    'Ongoing | Communication | Offer qualification | Every offer qualified before it is presented.',
    'Ongoing | Communication | Showings &amp; open houses | Scheduled as needed, public or broker-specific.',
    'Ongoing | Communication | Comparable tracking | Continued tracking of similar sales, so pricing stays defensible.',
    'Ongoing | Ongoing Marketing | Bi-weekly email blasts | Sent to the entire brokerage community.',
    'Ongoing | Ongoing Marketing | Continued print &amp; web ads | As needed through the life of the listing.'
  ];
  /* One market's eighteen rows as Phase | Group | Title | detail cells. */
  const planFor = m => PLAN_ROWS.map(r =>
    (typeof r === 'string' ? r : r[m]).split('|').map(x => x.trim()));

  /* Client testimonials — the library the page picks four from.

     Each entry names the agents it credits, so the page can follow the Agents
     section: pick John and Marli and the fill takes two of each, which reads
     better in a listing presentation than four of one voice. `agents: []`
     marks a review that names nobody, usable with any presenter. `market` is
     where the sale was, so a deck whose agents have no reviews of their own
     tops up from its own market: an NYC deck should not print a New Jersey
     seller's quote.

     Order within an agent matters, because the fill takes reviews in library
     order: seller-side reviews go first. A listing presentation should lead on
     what a seller is actually deciding between — pricing, and whether anyone
     will look after the sale — and several of the best-written reviews on the
     team site are buyer-side, which makes them weaker here.

     Sources: Marli's three were already in this file, abbreviated. The rest
     come from the carousel on gvcrealestateteam.com/about, which publishes
     them under full client names, so they keep those names here. Long ones are
     trimmed to fit the page, never reworded.

     Three reviews are deliberately absent and should not be reinstated without
     asking Matt: one names Jessica Wolf, who has left the team, and two name a
     Daniel Champoli, who is not on the roster. All three are strong, and the
     loss of the Jessica one is real — it is seller-side. But a client-facing
     deck cannot name someone it has no way to introduce, and cutting the name
     out of a quote is rewording rather than trimming.

     TJ Verdiglione has no publicly attributed review. At Matt's request
     (2026-10-15) he leads with a team review that credits nobody (generic:true):
     it sits in TJ's group and queue, and still counts as a Team review for
     everyone else. Never invent an attributed quote for him. */
  const REVIEWS = [
    { id:'lenny-z', agents:['marli-silver'], market:'nj',
      quote:'Marli was absolutely fantastic. We were selling a property in New Jersey while living in Florida, and she was instrumental in reducing the stress of a long-distance sale — incredibly responsive, and very open and honest about our expectations.',
      who:'Lenny Z., Seller' },
    { id:'jeff-b', agents:['marli-silver'], market:'nj',
      quote:'Marli has great knowledge of the area and is skilled in determining a strategic asking price. She is incredibly responsive in helping to work through any challenge that comes up along the way. The process was smooth and quick.',
      who:'Jeff B., Seller' },
    { id:'melinda-b', agents:['marli-silver'], market:'nj',
      quote:'This is my third closing with Marli and she is the best realtor I have ever worked with — and trust me, I have worked with quite a few. She makes finding and buying a home very easy, and her real estate expertise is outstanding.',
      who:'Melinda B., Buyer' },
    { id:'sally-siebold', agents:['john-gasdaska'], market:'nyc',
      quote:'I have had many experiences buying and selling real estate. My experience with the GVC Real Estate team was by far the best. They were honest and very experienced from start to finish. They handled everything, from the listing, pictures, to staging the apartment for us.',
      who:'Sally Siebold, Seller' },
    { id:'edward-whittemore', agents:['john-gasdaska','jonathan-conlon'], market:'nyc',
      quote:'My family worked with the GVC Team over the course of 2+ years to successfully sell two apartments in a small UES co-op in the East 70s. John and Jonathan and their entire team were professional, very responsive and outcome oriented. Top rate!',
      who:'Edward Whittemore, Seller' },
    { id:'conor-hagen', agents:['john-gasdaska'], market:'nyc',
      quote:'John and his associates at Gasdaska Conlon are top notch professionals. It was a very smooth, easy and overall enjoyable experience working with them to buy and sell our apartment in NYC.',
      who:'Conor Hagen, Buyer & Seller' },
    /* held out of the fill (fill:false): a referring agent's note, not a client review */
    { id:'bardia-fd', agents:['john-gasdaska'], market:'nyc', fill:false,
      quote:'I am a realtor in Orange County, California and I referred a client to John Gasdaska to work with. I knew John was the right recommendation for my client based on his knowledge and his style. He successfully navigated my buyer to a successful closing.',
      who:'Bardia Fd, Referring Agent' },
    { id:'jenny-kane', agents:['tj-verdiglione'], generic:true,
      quote:'The whole team is a pleasure to work with. Super responsive, knowledgeable and helpful. They helped us with both buying and selling and did a fantastic job. Highly recommend!',
      who:'Jenny Sharfstein Kane, Buyer & Seller' },
    { id:'megan-grant', agents:[], market:'nyc',
      quote:'Simply the best real estate team in NYC! Charismatic and treats you like family. Goes above and beyond for clients and expects nothing in return. I never thought buying a home could be so stress free and FUN!',
      who:'Megan Grant, Buyer' }
  ];

  /* p9 footer — one QR per channel, drawn as vector art so it stays sharp at
     any print size. label/handle are what's printed under the code. */
  const PLAN_SOCIAL = [
    ['YouTube',  '@gvcrealestateteam',       'https://youtube.com/@gvcrealestateteam'],
    ['Instagram','@gvcrealestateteam',       'https://instagram.com/gvcrealestateteam'],
    ['LinkedIn', 'The GVC Real Estate Team', 'https://www.linkedin.com/company/the-gvc-real-estate-team']
  ];

  /* ============================================================
     PROFESSIONAL VIDEOS  (page 11)  —  EDIT THIS BLOCK
     ------------------------------------------------------------
     The library the page picks up to three cards from. Today that is one
     New Jersey film and three New York; there are no Florida films, so a
     Florida property prints the neutral copy below with no cards. Fields:

       id      Stable key. This is what the panel's ticks and a saved deck
               store, so renaming one drops it out of any deck that had it.
       market  'nj' or 'nyc'. Groups the picker, and sets which three the
               deck offers when the video selection is still following the
               market toggle.
       title   The address printed on the band across the bottom.
       photo   Path to the listing still, relative to this file.
       qr      Path to a QR image you already have, same style of path.
               Use this if you would rather drop in your own PNGs.
       url     A video link. If `qr` is empty and this is set, the page draws
               the QR itself as vector art, which stays sharp at any print
               size — this is the better option of the two.

     With neither `qr` nor `url`, the card prints a "video link needed"
     placeholder rather than a dead code.

     Paths must be repo-relative, not G:\ paths — the published site is served
     from GitHub Pages, where nobody has the shared drive mounted, and a
     browser cannot read a local drive from an http page anyway. All the
     stills are committed in assets/videos/ at 1600x1067, cropped so the
     top-right stays light (the QR sits there) and the bottom third is floor
     (the address band sits there).

     `url` is used rather than `qr` throughout: these strings were decoded
     from the team's own QR PNGs, so they scan to exactly the same place, but
     drawn as vector they stay sharp at any print size.

     All four are real films the team chose, which is why the page no longer
     carries a "swap these out" stamp. Add another by adding a row here: it
     appears in the picker under its market with no other change. The page
     prints only the films that exist, so a market with one film shows one
     card. (A 'fl' row would also need a Florida tick list in the panel.)

     The two New York ZIPs, 10019 and 10022, were inferred from the street
     addresses rather than confirmed. Matt has read both and let them stand.
     ============================================================ */
  const VIDEOS = [
    { id:'14-ridge-road', market:'nj',
      title:'14 Ridge Road, Rumson, NJ 07760',
      photo:'../../assets/videos/14-ridge-road.jpg',
      qr:'', url:'https://youtube.com/shorts/CHApl_TPuz0?feature=shared' },
    /* 205 Parkway and 50 North Way were taken out 2026-10-28 (James's seller comments). */
    { id:'105-norfolk', market:'nyc',
      title:'105 Norfolk Street, Tower 15, NY 10002',
      photo:'../../assets/videos/105-norfolk.jpg',
      qr:'', url:'https://www.youtube.com/watch?v=ENtscLOAae8' },
    { id:'555-w59th', market:'nyc',
      title:'555 West 59th Street, PHC, NY 10019',
      photo:'../../assets/videos/555-w59th.jpg',
      qr:'', url:'https://www.youtube.com/watch?v=ZfUhrrHpiPY' },
    { id:'200-e-57th', market:'nyc',
      title:'200 East 57th Street, 17A, NY 10022',
      photo:'../../assets/videos/200-e-57th.jpg',
      qr:'', url:'https://www.youtube.com/watch?v=PhLajvl1p7M' }
  ];

  /* The prose beside the cards. Paragraph 3 is market-neutral and shared;
     1, 2 and 4 name a market, which is what the NJ/NYC toggle is for — a
     Manhattan selection under New Jersey copy contradicts itself.

     The New Jersey text is the approved marketing copy verbatim, with one
     correction Matt authorised: its closing line used to name "Bergen, Hudson
     and Essex County", which are North Jersey. GVC's New Jersey office is in
     Fair Haven and every NJ film is Monmouth or Ocean — Rumson, Point
     Pleasant Beach, Sea Bright — so the line now names those two counties.

     The New York paragraph 4 says New York City: the films are Manhattan,
     but the deck goes to every NYC seller, Brooklyn included. The NJ
     paragraph 2 used to promise "Manhattan skyline views", which contradicts
     the Monmouth / Ocean copy; it now says the Shore. */
  const VIDEO_COPY_SHARED =
    'Our team works with professional videographers whose skill and expertise capture the essence of ' +
    'these spaces, utilizing cutting-edge equipment and techniques to highlight every architectural ' +
    'detail and luxurious amenity. But don&rsquo;t take our word for it, watch examples of our listing ' +
    'videos by scanning the QR codes on this page.';
  const VIDEO_COPY = {
    nj: [
      'In the competitive landscape of the New Jersey real estate market, buyers have a wealth of media ' +
      'to sift through, and there are only a few ways to stand out. Price, photography, and copy writing ' +
      'are all important, but high-quality, professional video content has shown time and time again to ' +
      'be the most impactful.',
      'From center-hall colonials on tree-lined streets to waterfront homes along the Shore, ' +
      'each property tells a unique story.',
      VIDEO_COPY_SHARED,
      'In a digital age where first impressions are everything, investing in top-tier video content is a ' +
      'necessity for sellers looking to stand out across Monmouth and Ocean County, ultimately ' +
      'attracting discerning buyers and maximizing property value.'
    ],
    nyc: [
      'In the competitive landscape of the New York City real estate market, buyers have a wealth of media ' +
      'to sift through, and there are only a few ways to stand out. Price, photography, and copy writing ' +
      'are all important, but high-quality, professional video content has shown time and time again to ' +
      'be the most impactful.',
      'From prewar co-ops on Park Avenue to full-floor lofts and penthouses with skyline and river views, ' +
      'each property tells a unique story.',
      VIDEO_COPY_SHARED,
      'In a digital age where first impressions are everything, investing in top-tier video content is a ' +
      'necessity for sellers looking to stand out across New York City, ultimately attracting discerning ' +
      'buyers and maximizing property value.'
    ],
    /* Florida: no market names and no films yet, so no "scan the QR codes" line. */
    fl: [
      'In a competitive real estate market, buyers have a wealth of media to sift through, and there are ' +
      'only a few ways to stand out. Price, photography, and copy writing are all important, but ' +
      'high-quality, professional video content has shown time and time again to be the most impactful.',
      'Our team works with professional videographers whose skill and expertise capture the essence of ' +
      'each home, utilizing cutting-edge equipment and techniques to highlight every architectural ' +
      'detail and luxurious amenity.',
      'In a digital age where first impressions are everything, investing in top-tier video content is a ' +
      'necessity for sellers looking to stand out, ultimately attracting discerning buyers and ' +
      'maximizing property value.'
    ]
  };

  global.GVC_SELLER_COPY = {
    PLAN_ROWS, planFor, REVIEWS, PLAN_SOCIAL, VIDEOS, VIDEO_COPY_SHARED, VIDEO_COPY
  };
})(window);
