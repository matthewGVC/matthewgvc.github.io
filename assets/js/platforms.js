/* ============================================================
   PLATFORMS WE USE — every app and site the team works in (workspace/platforms/).

   Built 2026-12-16 from: the Follow Up Boss export of 2026-12-15, the Subscriptions and SOPs projects in Asana,
   Matt's mailbox, the team's websites, this repo, and Elliman's and the MLSs' own pages.
     seen    true  = the team's own records show it in use (a subscription, an SOP, Follow Up Boss, mail, this repo)
             false = likely: it comes with Elliman or the market's MLS, but nothing of ours shows it yet
     fub     'yes'  its people land in Follow Up Boss on their own
             'past' it used to send people there and has stopped
             'in'   it works inside Follow Up Boss
             ''     neither
     logo    a file in assets/logos/platforms/ (each site's own icon, saved once); none = a letter tile
   No prices, keys, logins or client data here: the page is for the whole team.
   Pure data, so `node scripts/test-platforms.js` checks it.
   ============================================================ */
(function (global, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.GVC_PLATFORMS = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var GROUPS = [
    ['leads', 'Where leads come in', 'Sites, forms and portals that bring us new people.'],
    ['touch', 'Staying in touch', 'Follow Up Boss and the email, text and video tools around it.'],
    ['listings', 'Listings, MLSs and showings', 'Where listings are entered, found and shown, market by market.'],
    ['elliman', 'Elliman', 'What comes with being an Elliman agent.'],
    ['web', 'Websites and ads', 'The sites we run and the ads that point to them.'],
    ['social', 'Social media', 'Our pages and the tools that post to them.'],
    ['make', 'Design, photo and video', 'What the marketing is made with.'],
    ['print', 'Print and floorplans', 'Printed pieces and floorplan scans.'],
    ['team', 'Running the team', 'Email, files, calendars, tasks, logins and meetings.'],
    ['ai', 'AI', 'The AI tools the team pays for.'],
    ['old', 'No longer used', 'Kept here so nobody signs up again by mistake.']
  ];

  function p(group, id, name, url, logo, seen, fub, what, who, more) {
    return { group: group, id: id, name: name, url: url || '', logo: logo || '', seen: seen, fub: fub || '', what: what, who: who, more: more || '' };
  }

  var LIST = [
    /* ---------- where leads come in ---------- */
    p('leads', 'meta-ads', 'Facebook and Instagram lead ads', 'https://business.facebook.com/', 'meta', true, 'yes',
      'Paid ads with a built-in form, mostly for the Florida developments.', 'Matt builds them; Karl and Nicole work the leads.',
      'Run from Meta Ads Manager. Everyone who fills in the form lands in Follow Up Boss on their own, with the project it came from.'),
    p('leads', 'casa-site', 'casaavenidadelray.com', 'https://casaavenidadelray.com/', 'casa', true, 'yes',
      'The Casa Avenida website, with its contact and tour forms.', 'Matt builds it; Karl and Nicole get the inquiries.',
      'Built in Framer. Its forms send people to Follow Up Boss on their own.'),
    p('leads', 'edge-site', 'theedgedelray.com', 'https://theedgedelray.com/', 'edge', true, 'yes',
      'The Edge website and its inquiry form.', 'Karl and Nicole get the inquiries.',
      'Built in Framer. Its form sends people to Follow Up Boss on their own.'),
    p('leads', 'lereve-site', 'lerevebocaraton.com', 'https://lerevebocaraton.com/', 'lereve', true, 'yes',
      'The Le Reve website and its inquiry form.', 'Matt builds it; Karl and Nicole get the inquiries.',
      'Reconnected to Follow Up Boss on 2026-12-15. The form also emails Matt a copy.'),
    p('leads', 'gvc-site', 'gvcrealestateteam.com', 'https://gvcrealestateteam.com/', 'gvcsite', true, '',
      'The team\'s own website, with a newsletter sign-up.', 'Matt keeps it up.',
      'Sign-ups go to MailerLite, not to Follow Up Boss.'),
    p('leads', 'spacio', 'Spacio', 'https://spac.io/', '', true, 'yes',
      'Open-house sign-in on a tablet.', 'Agents at open houses.',
      'Every visitor who signs in lands in Follow Up Boss on their own.'),
    p('leads', 'jotform', 'Jotform', 'https://www.jotform.com/', 'jotform', true, 'past',
      'Online forms: interest lists and open-house RSVPs.', 'Matt builds them.',
      'The Westwood (NJ) interest form fed Follow Up Boss until July 2026. The RSVP forms email Matt instead.'),
    p('leads', 'streeteasy', 'StreetEasy', 'https://streeteasy.com/', 'streeteasy', true, 'past',
      'NYC listings and buyer and renter inquiries.', 'NYC agents and Ayuen.',
      'Inquiries go to the listing agent directly; nothing has reached Follow Up Boss since early 2024. We link to StreetEasy and never read it automatically.'),
    p('leads', 'zillow', 'Zillow', 'https://www.zillow.com/', 'zillow', true, 'past',
      'Listings and buyer and rental inquiries.', 'Agents.',
      'Inquiries go to the listing agent directly; the last one in Follow Up Boss was in January 2025.'),
    p('leads', 'realtor', 'Realtor.com', 'https://www.realtor.com/', 'realtor', true, 'past',
      'Listings and buyer inquiries.', 'Agents.', 'Inquiries go to the listing agent directly.'),
    p('leads', 'homes', 'Homes.com', 'https://www.homes.com/', 'homes', true, 'past',
      'Listings and buyer inquiries.', 'Agents.', 'Inquiries go to the listing agent directly.'),
    p('leads', 'apartments', 'Apartments.com', 'https://www.apartments.com/', 'apartments', true, 'past',
      'Rental listings and inquiries.', 'Agents with rentals.', 'Inquiries go to the listing agent directly.'),
    p('leads', 'paperless-post', 'Paperless Post', 'https://www.paperlesspost.com/', 'paperlesspost', true, '',
      'Event invitations and RSVPs, such as Art Basel at Le Reve.', 'Matt co-hosts; the account is the event partner\'s.',
      'Guest lists stay in Paperless Post.'),

    /* ---------- staying in touch ---------- */
    p('touch', 'fub', 'Follow Up Boss', 'https://app.followupboss.com/', 'fub', true, 'in',
      'The team\'s lead desk: every new person, their emails, texts, calls and follow-up plans.', 'Karl and Nicole (Florida), James and Marli (New Jersey); Matt is the admin.',
      'Each project has its own inbox and welcome plan. The team phone numbers are set up here too (see the SOP "Set Up Follow Up Boss Phone Numbers"). The workspace can read its counts, never names.'),
    p('touch', 'texting-betty', 'Texting Betty', 'https://textingbetty.com/', 'textingbetty', true, 'in',
      'Automatic text conversations with new leads, inside Follow Up Boss.', 'Set up per development by marketing.',
      'Turned on for each new development (SOP "Apply Betty to a New Development").'),
    p('touch', 'mailerlite', 'MailerLite', 'https://www.mailerlite.com/', 'mailerlite', true, 'past',
      'Newsletters from info@: the monthly Delray email, the team newsletter, new-listing and price emails.', 'Matt and marketing.',
      'See the SOP "Sending Mailerlite Emails". Subscribers were copied into Follow Up Boss until April 2024; the two unsubscribe lists don\'t talk to each other.'),
    p('touch', 'cloze', 'Cloze', 'https://www.cloze.com/', 'cloze', true, '',
      'A contact manager that also sends email campaigns.', 'James, from his own account (the 619 Bradley open-house invite went out through it).', ''),
    p('touch', 'bombbomb', 'BombBomb', 'https://bombbomb.com/', 'bombbomb', true, '',
      'Video emails.', 'Paid for in the Subscriptions list; who records with it today isn\'t written down.', ''),
    p('touch', 'zapier', 'Zapier', 'https://zapier.com/', 'zapier', true, '',
      'Joins one app to another without code.', 'Marketing.',
      'Still a paid subscription. Two older links into Follow Up Boss haven\'t run in months.'),
    p('touch', 'zoom', 'Zoom', 'https://zoom.us/', 'zoom', true, '',
      'Video calls and webinars.', 'Karl and Nicole host the Florida webinars; partners send Zoom links.', ''),

    /* ---------- listings, MLSs and showings ---------- */
    p('listings', 'rls', 'REBNY RLS', 'https://www.rebny.com/', 'rebny', true, '',
      'NYC\'s shared listing service: where Manhattan listings are entered and shared with other brokers.', 'NYC agents and Ayuen.', ''),
    p('listings', 'moremls', 'Monmouth Ocean MLS (MOREMLS)', 'https://www.moremls.com/', 'moremls', true, '',
      'The Jersey Shore MLS, run on Flexmls.', 'NJ agents, James and Marli.', ''),
    p('listings', 'gsmls', 'Garden State MLS (GSMLS)', 'https://www.gsmls.com/', '', false, '',
      'The MLS for north and central New Jersey.', 'NJ agents with listings outside the Shore.', 'Not confirmed: nothing of ours shows it yet.'),
    p('listings', 'njmls', 'New Jersey MLS (NJMLS)', 'https://www.njmls.com/', '', false, '',
      'The MLS for Bergen, Passaic and nearby counties.', 'NJ agents with listings there, such as Westwood.', 'Not confirmed: nothing of ours shows it yet.'),
    p('listings', 'beaches', 'BeachesMLS', 'https://www.beachesmls.com/', 'beachesmls', true, '',
      'The Palm Beach and Broward MLS.', 'Florida agents.', ''),
    p('listings', 'miami', 'Miami MLS', 'https://www.miamirealtors.com/', 'miamimls', false, '',
      'The Miami-Dade MLS.', 'Florida agents with Miami listings.', 'Not confirmed: nothing of ours shows it yet.'),
    p('listings', 'showingtime', 'ShowingTime', 'https://www.showingtime.com/', 'showingtime', true, '',
      'Books showings and collects feedback on NJ and Florida listings, through the MLS.', 'Agents.', ''),
    p('listings', 'supra', 'Supra lockboxes', 'https://www.supraekey.com/', '', false, '',
      'Electronic lockboxes opened from a phone app.', 'NJ agents.', 'Not confirmed: offered through MOREMLS.'),
    p('listings', 'rpr', 'RPR (Realtors Property Resource)', 'https://www.narrpr.com/', '', false, '',
      'Property records, values and market reports, free to Realtors.', 'Agents.', 'Not confirmed: offered through MOREMLS and the Realtor associations.'),
    p('listings', 'propertyshark', 'PropertyShark', 'https://www.propertyshark.com/', 'propertyshark', true, '',
      'Property records and owners, mostly for NYC.', 'In the Subscriptions list.', ''),

    /* ---------- Elliman ---------- */
    p('elliman', 'elliman-site', 'elliman.com', 'https://www.elliman.com/', 'elliman', true, '',
      'Every listing\'s public page and each agent\'s profile, with an inquiry form.', 'All agents.',
      'The workspace checks our listings against it. Where its inquiries land (an agent\'s Elliman email or Elliman\'s portal) still needs asking.'),
    p('elliman', 'mydouglas', 'MyDouglas', '', 'elliman', true, '',
      'Elliman\'s agent portal: forms, training, the help desk and password resets.', 'All agents.',
      'See the SOPs "Contact Help Desk" and "Reset Douglas Elliman Password".'),
    p('elliman', 'studiopro', 'StudioPro (Rechat)', 'https://rechat.com/', 'rechat', true, '',
      'Elliman\'s marketing studio and contact manager: listing email blasts, designs and daily stats.', 'TJ sends the blasts per market office; Karl uses it in Florida.',
      'Just Listed emails are built here, not in MailerLite (SOP "Sending StudioPro Emails").'),
    p('elliman', 'outlook', 'Elliman email (Outlook)', 'https://outlook.office.com/', 'outlook', true, '',
      'Each agent\'s @elliman.com email.', 'All agents.', ''),
    p('elliman', 'elli', 'Elli and Elius', '', 'elliman', false, '',
      'Elliman\'s AI assistant and its newer AI platform.', 'Offered to all agents.', 'Not confirmed: nothing of ours shows the team using it yet.'),

    /* ---------- websites and ads ---------- */
    p('web', 'framer', 'Framer', 'https://www.framer.com/', 'framer', true, '',
      'Builds the team, Casa Avenida and Edge websites.', 'Matt.', 'See the SOP "Build A Framer Website".'),
    p('web', 'vercel', 'Vercel and Resend', 'https://vercel.com/', 'vercel', true, '',
      'Host the Le Reve website and send its inquiry emails.', 'Matt.', ''),
    p('web', 'godaddy', 'GoDaddy', 'https://www.godaddy.com/', 'godaddy', true, '',
      'Holds the team\'s web addresses (gvcrealestateteam.com and the others).', 'Marketing.',
      'See the SOP on updating web address records for the Framer sites.'),
    p('web', 'siteground', 'SiteGround', 'https://www.siteground.com/', 'siteground', true, '',
      'Hosting for the older team site, and where extra Google Workspace seats are bought.', 'Marketing.', 'See the SOP "Employee Onboarding".'),
    p('web', 'google-ads', 'Google Ads', 'https://ads.google.com/', 'googleads', true, '',
      'Search ads, such as Casa Avenida\'s.', 'Matt.', ''),
    p('web', 'analytics', 'Google Analytics', 'https://analytics.google.com/', 'analytics', true, '',
      'Visitor counts on the team site.', 'Matt.', ''),
    p('web', 'gbp', 'Google Business Profile', 'https://business.google.com/', 'gbp', true, '',
      'The team\'s listing on Google Search and Maps, and its reviews.', 'Marketing.',
      'See the SOPs on Google Business listings and review responses.'),
    p('web', 'haven', 'Haven magazine ads', '', '', true, '',
      'Print ads in Haven magazine, issue by issue.', 'Sydney sends the artwork.', ''),

    /* ---------- social media ---------- */
    p('social', 'instagram', 'Instagram', 'https://www.instagram.com/', 'instagram', true, '',
      'The team\'s main social page: listings, reels and developments.', 'Sydney and Matt; agents tag in.', ''),
    p('social', 'facebook', 'Facebook', 'https://www.facebook.com/', 'facebook', true, '',
      'The team\'s Facebook page.', 'Sydney and Matt.', ''),
    p('social', 'linkedin', 'LinkedIn', 'https://www.linkedin.com/', 'linkedin', true, '',
      'The team\'s LinkedIn page.', 'Sydney and Matt.', ''),
    p('social', 'tiktok', 'TikTok', 'https://www.tiktok.com/', 'tiktok', true, '',
      'Vertical listing videos.', 'Sydney and Matt.', ''),
    p('social', 'youtube', 'YouTube', 'https://www.youtube.com/', 'youtube', true, '',
      'Listing and development videos, each with its own thumbnail.', 'Matt and Sydney.', 'See the SOP "NYC Listing Updates".'),
    p('social', 'grambutler', 'Grambutler', 'https://grambutler.com/', 'grambutler', true, '',
      'Schedules Instagram posts ahead of time.', 'Sydney.', ''),

    /* ---------- design, photo and video ---------- */
    p('make', 'adobe', 'Adobe Creative Cloud', 'https://www.adobe.com/creativecloud.html', 'adobe', true, '',
      'Illustrator, Photoshop, InDesign and Premiere: the brochures, signs, floorplans and videos.', 'Matt and the marketing team.', 'Team licences in the Subscriptions list.'),
    p('make', 'adobe-stock', 'Adobe Stock', 'https://stock.adobe.com/', 'adobe', true, '',
      'Licensed stock photos and video.', 'Marketing.', ''),
    p('make', 'envato', 'Envato Elements', 'https://elements.envato.com/', 'envato', true, '',
      'Licensed stock photos, templates, music and video.', 'Marketing.', ''),
    p('make', 'canva', 'Canva', 'https://www.canva.com/', 'canva', true, '',
      'Quick designs and social graphics.', 'Marketing.', ''),
    p('make', 'artlist', 'Artlist', 'https://artlist.io/', 'artlist', true, '',
      'Licensed music and footage for videos.', 'Marketing.', ''),
    p('make', 'lens-distortion', 'Lens Distortion', 'https://lensdistortions.com/', 'lensdistortion', true, '',
      'Light and lens effects for video.', 'Marketing.', ''),
    p('make', 'elevenlabs', 'ElevenLabs', 'https://elevenlabs.io/', 'elevenlabs', true, '',
      'AI voice-overs for videos.', 'Marketing.', ''),
    p('make', 'captivate', 'Captivate', 'https://www.captivate.fm/', '', true, '',
      'Podcast hosting.', 'Marketing.', ''),
    p('make', 'cinema4d', 'Cinema 4D and Octane Render', 'https://www.maxon.net/en/cinema-4d', 'cinema4d', true, '',
      '3D models and renderings.', 'Marketing.', ''),
    p('make', 'applydesign', 'Apply Design', 'https://www.applydesign.io/', 'applydesign', true, '',
      'Virtual staging of empty rooms.', 'Jonathan\'s account; Matt and Ilin order.', ''),

    /* ---------- print and floorplans ---------- */
    p('print', 'cubicasa', 'CubiCasa', 'https://www.cubicasa.com/', 'cubicasa', true, '',
      'Floorplans from a phone scan, bought in credits.', 'Matt and agents.', 'The workspace redraws its plans in the GVC style.'),
    p('print', 'vistaprint', 'Vistaprint', 'https://www.vistaprint.com/', 'vistaprint', true, '',
      'Printing: cards, postcards, flyers and signs, shipped to the Fair Haven office.', 'Matt orders.', ''),
    p('print', 'custom-print', 'Custom Print Center', '', '', true, '',
      'Larger print jobs, shipped by UPS.', 'Matt orders.', ''),

    /* ---------- running the team ---------- */
    p('team', 'workspace', 'GVC Workspace', 'https://matthewgvc.github.io/workspace/', 'gvcsite', true, '',
      'This site: every listing and development, its facts, milestones, files and pieces.', 'The whole team.',
      'It keeps Asana, Drive and Elliman in step, and reads Follow Up Boss counts.'),
    p('team', 'google-workspace', 'Google Workspace', 'https://workspace.google.com/', 'workspace', true, '',
      'Our @gvcrealestateteam.com accounts: Gmail, Drive, Calendar and Meet.', 'The whole team.', 'New accounts follow the SOP "Employee Onboarding".'),
    p('team', 'gmail', 'Gmail', 'https://mail.google.com/', 'gmail', true, '',
      'Team email on the GVC address, and info@.', 'The whole team.', ''),
    p('team', 'drive', 'Google Drive', 'https://drive.google.com/', 'drive', true, '',
      'The shared drives: every job\'s files, photos and pieces.', 'The whole team.', 'See "How we name and file" in this footer.'),
    p('team', 'calendar', 'Google Calendar', 'https://calendar.google.com/', 'calendar', true, '',
      'Showings, shoots and open houses, one colour per market.', 'The whole team; the workspace reads it.',
      'A small script copies each person\'s calendar into their market\'s shared one (SOP "Elliman & GVC Calendar Sync Setup").'),
    p('team', 'meet', 'Google Meet', 'https://meet.google.com/', 'meet', true, '',
      'Video calls, with Gemini notes.', 'The whole team.', ''),
    p('team', 'asana', 'Asana', 'https://app.asana.com/', 'asana', true, '',
      'Tasks, each listing\'s checklist, the SOPs and the People roster.', 'The whole team.', 'A fact changed in the workspace reaches the listing\'s Asana task.'),
    p('team', '1password', '1Password', 'https://1password.com/', 'onepassword', true, '',
      'Shared logins, kept in vaults by role.', 'The whole team, added by Jonathan.', ''),
    p('team', 'notion', 'Notion', 'https://www.notion.so/', 'notion', true, '',
      'Notes and cheat sheets.', 'Ayuen.', 'His NYC listing cheat sheets now live in the workspace.'),
    p('team', 'fathom', 'Fathom', 'https://fathom.video/', 'fathom', true, '',
      'Records and summarises video calls.', 'In the Subscriptions list.', ''),
    p('team', 'granola', 'Granola', 'https://www.granola.ai/', 'granola', true, '',
      'Meeting notes.', 'Matt.', ''),
    p('team', 'indeed', 'Indeed', 'https://www.indeed.com/', 'indeed', true, '',
      'Job posts when we hire.', 'Marketing and ops.', 'See the SOP "Post A Job on Indeed".'),
    p('team', 'metropolis', 'Metropolis', 'https://www.metropolis.io/', 'metropolis', true, '',
      'Monthly garage parking.', 'In the Subscriptions list.', ''),

    /* ---------- AI ---------- */
    p('ai', 'claude', 'Claude', 'https://claude.ai/', 'claude', true, '',
      'Writing, research and building the workspace.', 'Matt and the team\'s seats.', ''),
    p('ai', 'chatgpt', 'ChatGPT', 'https://chatgpt.com/', 'chatgpt', true, '',
      'Writing and research.', 'In the Subscriptions list.', ''),
    p('ai', 'gemini', 'Gemini', 'https://gemini.google.com/', 'gemini', true, '',
      'Google\'s AI, built into Gmail, Docs and Meet notes.', 'The whole team.', ''),

    /* ---------- no longer used ---------- */
    p('old', 'mojo', 'Mojo', 'https://www.mojosells.com/', 'mojo', true, 'past',
      'A dialer with bought lists of expired listings.', '', 'Nothing since 2024.'),
    p('old', 'redx', 'RedX', 'https://www.theredx.com/', 'redx', true, 'past',
      'Expired-listing and prospecting lists.', '', 'Nothing since about 2025.'),
    p('old', 'flodesk', 'Flodesk', 'https://flodesk.com/', 'flodesk', true, 'past',
      'An older newsletter tool.', '', 'Replaced by MailerLite.'),
    p('old', 'clickup', 'ClickUp', 'https://clickup.com/', 'clickup', true, '',
      'An older task manager.', '', 'Replaced by Asana.'),
    p('old', 'runway', 'Runway', 'https://runwayml.com/', 'runway', true, '',
      'AI video.', '', 'In Past Subscriptions.'),
    p('old', 'musicbed', 'Musicbed', 'https://www.musicbed.com/', 'musicbed', true, '',
      'Licensed music for videos.', '', 'No renewal since; Artlist is used instead.')
  ];

  var FUB_WORDS = { yes: 'Feeds Follow Up Boss', past: 'Used to feed Follow Up Boss', 'in': 'Works inside Follow Up Boss' };

  function groupOf(id) { return GROUPS.filter(function (g) { return g[0] === id; })[0] || null; }
  function inGroup(id) { return LIST.filter(function (x) { return x.group === id; }); }
  /* every word of the query must appear in the name, purpose, people or note */
  function matches(item, q) {
    var hay = (item.name + ' ' + item.what + ' ' + item.who + ' ' + item.more).toLowerCase();
    return String(q || '').toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) !== -1; });
  }

  return { GROUPS: GROUPS, LIST: LIST, FUB_WORDS: FUB_WORDS, groupOf: groupOf, inGroup: inGroup, matches: matches };
});
