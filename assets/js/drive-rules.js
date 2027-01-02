/* ============================================================
   DRIVE RULES — what the workspace may read inside a job folder (plan §9).

   Job folders hold deal paperwork beside the marketing: exclusives,
   contracts, offers, commission bills, often loose at the top level. The
   workspace never opens any of it. These rules are checked BEFORE a file
   handle is touched (assets/js/drive.js) and by the desktop helper.

     GVC_DRIVE_RULES.allowedInJob('Photos/Edited/a.jpg')  → true
     GVC_DRIVE_RULES.allowedInJob('Exclusive signed.pdf') → false
     GVC_DRIVE_RULES.isPaperworkFolder('Offers')          → true  (skipped by the folder scan)
     GVC_DRIVE_RULES.isPaperwork('Offer Docs')            → true  (folder rule or paperwork word: the walkers
                                                            never open such a folder, at any depth)
     GVC_DRIVE_RULES.hasPaperworkWord('Signed Contract.pdf') → true (whole word, anywhere)
     GVC_DRIVE_RULES.rel('\\Photos\\Edited\\')            → 'Photos/Edited' ('..' → null)
     GVC_DRIVE_RULES.allowedInJob('Marketing/Offer 2.pdf') → false (paperwork in ANY segment)
     GVC_DRIVE_RULES.jobTree(rawTree)                   → the tree cut down to what may be shown
     GVC_DRIVE_RULES.planPlace('Floorplan/Unbranded/x v5.svg') → 'unbranded': the standard subfolder
                                                            directly under the floorplan folder (the
                                                            first segment): 'design' | 'unbranded' |
                                                            'branded', any case; else null. Design/ files
                                                            are never plans. Also GVC_SHEETJOB.planPlace.
     GVC_DRIVE_RULES.layout('sfh')                      → the standard folders of a job type (resale, rental,
                                                            sfh, newdev): flat and numbered, each made only when
                                                            first needed. missingFolders(type, existing) →
                                                            { missing: [] always (a missing empty folder is never
                                                            flagged), renames: [{ from, to }] }
     GVC_DRIVE_RULES.standardName('Pictures/Edited')    → 'Photos/2 Edits': a folder's standard path, every
                                                            parent too; a folder in Marketing moves up
                                                            ('Marketing/Show Sheets' → 'Showsheet'); null when
                                                            already standard, not in the table, or paperwork.
                                                            ownChange(path): its own name changes, or it moves up
     GVC_DRIVE_RULES.photoSet('Matt Edits')             → 'edits' (raw, edits, ps, staged, finals, selects,
                                                            print, web; old or new name; else null)
     GVC_DRIVE_RULES.usablePhotos({ finals: 3, edits: 9 }) → { list: ['finals'], first: 'finals' }: Selects
                                                            first when it has photos, then Finals, else Edits
     GVC_DRIVE_RULES.STARTER                            → ['Photos', 'Photos/1 Raw', 'Floorplan']: a new place
     GVC_DRIVE_RULES.DEAL_FOLDER                        → a deal's year folder inside a place ('2026 Sale',
                                                            '2016 Purchase', '2025 - Rental'): see-through
     GVC_DRIVE_RULES.LISTING_FOLDER                     → a listing's own year folder ('2026 listing', '2026 rental',
                                                            '2026 listing 2'; exact case, D166): it belongs to the
                                                            listing linked to it and is never see-through
     GVC_DRIVE_RULES.isYearFolder(name)                 → either of the two; isDealFolder(name) → the see-through one
     GVC_DRIVE_RULES.freshBase(path)                    → the path less a last year folder ('…/5A/2026 listing' → '…/5A')
     GVC_DRIVE_RULES.freshName('sale', 2026, 2)         → '2026 listing 2' (a rental: '2026 rental 2')
     GVC_DRIVE_RULES.freshOf(row)                       → row.scan.fresh { since, earlierUrl, own }, only while the row's
                                                            folder is a LISTING_FOLDER; else null
     GVC_DRIVE_RULES.finishFile('0 - Approved Assets/Finishes/Le Reve Finish Schedule.pdf') → true: a PDF
                                                            in a folder or with a name that says "finish",
                                                            never paperwork (a development's Finishes card)
     GVC_DRIVE_RULES.isJunk('a.m4v.xmpses.xmp')         → true: a sidecar or system file (*.xmp,
                                                            *.xmpses, desktop.ini, Thumbs.db, .DS_Store,
                                                            ~$ Office temp files, ._ AppleDouble, any
                                                            dot file, a template's _keep.txt). Never a piece, a photo or a count:
                                                            jobTree drops them, the walkers skip them.

     GVC_DRIVE_RULES.of(listing)                        → the same rules for one home: its own address is left out of a name
                                                            before the words are read, so "510 Deal Lake Dr floorplan.pdf" is a
                                                            floorplan and "510 Deal Lake Dr deal sheet.pdf" is still paperwork.
                                                            listing: its row, its folder's path, or { address, unit, label, city }.
                                                            Every reader of a listing's own files asks these, never the bare rules
     GVC_DRIVE_RULES.folderShown('Brochure/Smith CMA')  → false: a folder with a private word is only counted, like such a file

   Paths are relative to the job folder; "\" or "/" both work.
   Loads in the browser (window.GVC_DRIVE_RULES) and in Node (require).
   ============================================================ */
(function (global, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.GVC_DRIVE_RULES = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* First folder inside a job that may be read: the standard names plus the
     names today's folders already use for the same things. Lower case. */
  var READABLE = ['floorplan', 'floorplans', 'floor plan', 'floor plans', 'photos', 'photo', 'pictures', 'marketing',
    'showsheet', 'showsheets', 'show sheet', 'show sheets', 'brochure', 'brochures', 'copy', 'video', 'videos', 'film',
    'open house', 'open houses', 'postcard', 'postcards', 'signage', 'signs', 'pitch', 'pitches',
    'seller pitch', 'seller pitches'];   // the old pitch folders the helper still finds (helper/pieces.js)

  /* a paperwork folder: its name starts with one of these whole words ("Docs", "Offers 2024",
     "Deal Sheet"); "Dock photos" and "Offering plan" are not paperwork */
  var PAPERWORK = /^(paper ?works?|docs?|documents?|offers?|contracts?|deals?|commissions?|exclusives?|closings?)\b/i;

  /* Windows drops trailing dots and spaces from a name, so ".. " or "..."
     could still mean "up a folder": any segment made only of dots and
     spaces is refused, like ".." itself. */
  function rel(path) {
    var parts = String(path == null ? '' : path).split(/[\\/]+/).filter(Boolean);
    for (var i = 0; i < parts.length; i++) if (/^[.\s]+$/.test(parts[i])) return null;
    return parts.join('/');
  }

  /* "Offer details.docx" is paperwork whatever else its name says */
  var PAPER_WORDS = /\b(offer|contract|exclusive|commission|closing|deal|lease|agreement)s?\b/i;

  /* a paperwork word anywhere in a name, as a whole word: "Signed Contract Floorplan.pdf"
     is paperwork; "Dealer.pdf" and "Floorplan v2.pdf" are not. NYC co-op paperwork too (12-01): a board
     package ("BP Cover.doc", "Board Package.pdf"), a seller's disclosure, a bona fide offer form */
  var PAPER_ANYWHERE = /\b(offers?|contracts?|exclusives?|commissions?|closings?|deals?|leases?|agreements?|signed|board\s*packages?|bp|disclosures?|bona\s*fide)\b/i;
  /* where a listing stands, not its papers: "Under Contract Postcard", "In Contract.jpg", "For Lease Sign". A list of what may be beside those words, not
     of what may not: one word that isn't here ("Under Contract - Smith", "… to sign", "Rider …") and the name is a paper's. Without a piece's own word it
     must be a picture or a video with nothing else in its name: "Under Contract.pdf" and "Under Contract 2.jpg" may be the contract */
  var STAGE_WORDS = /\b(?:under|in) contract\b|\bfor lease(?: signs?(?: riders?)?\b)?/ig, STAGE_FILE = /\.(jpe?g|png|webp|gif|hei[cf]|psd|ai|mp4|mov|m4v)$/i,
    STAGE_PIECE = /\b(post ?cards?|signage|flyers?|graphics?|banners?|e ?blasts?|social|story|stories|reels?|show ?sheets?|brochures?)\b/ig,
    STAGE_BESIDE = /\b(post|posts|announcement|instagram|ig|facebook|fb|linkedin|just|now|new|final|finals|draft|copy|front|back|web|print|square|vertical|horizontal|portrait|landscape|small|large|edit|edits|gvc|logo|template|open house|home|v ?\d+|\d+ ?x ?\d+|\d+|st|nd|rd|th|px)\b/ig;
  function withoutStage(s) {
    var cut = s.replace(STAGE_WORDS, ' ');
    if (cut === s) return s;
    var words = cut.slice(0, cut.length - ending(cut).length).replace(/\|/g, ' '), rest = words.replace(STAGE_PIECE, ' '), piece = rest !== words || /\bfor lease sign/i.test(s);
    return (piece ? /[a-z0-9]/i.test(rest.replace(STAGE_BESIDE, ' ')) : !STAGE_FILE.test(s) || /[a-z0-9]/i.test(rest)) ? s : cut;
  }
  function hasPaperworkWord(name, home) {
    var s = withoutOwn(name, home).replace(/_/g, ' ');   // "1A_Offer_Smith.pdf": an underscore parts words too
    s = withoutStage(s);
    return PAPER_ANYWHERE.test(s) || PAPER_ANYWHERE.test(s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2'));   // and so do a capital and a figure: "ContractSigned.pdf", "Offer2.pdf"
  }

  /* ---------- the home's own address, left out of a name before its words are read ---------- */
  var TYPES_OF = { st: 'street', street: 'st', ave: 'avenue', av: 'avenue', avenue: 'ave', rd: 'road', road: 'rd', dr: 'drive', drive: 'dr', ln: 'lane', lane: 'ln', ct: 'court', court: 'ct',
    pl: 'place', place: 'pl', blvd: 'boulevard', boulevard: 'blvd', ter: 'terrace', terr: 'terrace', terrace: 'ter', cir: 'circle', circle: 'cir', way: 'way', hwy: 'highway', highway: 'hwy', pkwy: 'parkway', parkway: 'pkwy' };
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function str(v) { return String(v == null ? '' : v); }
  function ending(name) { var m = /\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,12}$/i.exec(str(name)); return m ? m[0].toLowerCase() : ''; }
  /* words parted by single spaces, the ending gone */
  function wordsOf(name) { var s = str(name); return s.slice(0, s.length - ending(s).length).replace(/['’‘`]/g, '').replace(/[-–—_.+,()#\s]+/g, ' ').trim(); }
  var UNIT = /^#? ?((unit|apt|apartment|penthouse|ph|th|townhouse) ?)?#? ?([a-z]{0,2} ?-?\d{1,4} ?[a-z]{0,2}|[a-z]{1,2})$|^(penthouse|ph)$/i;   // what a folder's name is taken to be a unit for: "4C", "PH 2", never "Offers"
  var OWN_PIECE = /\b(floor ?plans?|show ?sheets?|brochures?|post ?cards?|signage|for (?:sale|lease) signs?|maps?|flyers?)\b/i;   // not "sign", "front" or "back": a form is signed, and has a front
  function listedWord(s) { return PRIVATE.test(s) || PAPER_ANYWHERE.test(s); }
  // words that make a name read as papers even when it ends like a street: "2 Offers In Place", "1 Offer Pending Ct", "3 Signed Contracts Way"
  var NO_STREET = /\b(in|from|under|pending|to|of|for|with|signed|executed|accepted|final|draft|offers|contracts|exclusives|commissions|closings|deals|leases|agreements|disclosures)\b/i;
  /* a listing's row, its folder's path, or { address, unit, label, city } → { address, unit, label, city, at: [{ address, unit }] }, at = what its folder is called */
  function homeOf(x) {
    if (!x || (typeof x !== 'string' && typeof x !== 'object')) return null;   // a list's own .some(R.isPaperwork) passes a number here
    if (Array.isArray(x.at)) return x;
    var c = x.core || x, folder = typeof x === 'string' ? x : x.drive_folder, at = [], town = '';
    segsOf(folder).forEach(function (s, i, all) {
      if (!/^\d+[a-z]?(-\d+)? +\S*[a-z]/i.test(s) || isYearFolder(s)) return;
      var parts = s.split(','), next = str(parts[1] || all[i + 1]).trim();
      town = town || all[i - 1] || '';   // used only with the state after it, so a folder that is no town does no harm
      at.push({ address: parts[0], unit: UNIT.test(next) ? next : '' });
    });
    return typeof x === 'string' ? { city: town, at: at } : { address: c.address, unit: c.unit, label: x.label, city: c.city || town, at: at };
  }
  /* the street address in a name, however its last word is written ("Drive", "Dr" or left off), then the unit after it. It must
     start with a number: a bare street name could be a word that means something. A street named with a listed word ("12 Lease St") is
     taken out only with its type: "12 Lease.pdf" may be a lease */
  function withoutHome(name, home) {
    var s = wordsOf(name), h = homeOf(home) || {}, list = [{ address: h.address, unit: h.unit, own: true }, { address: h.label, unit: h.unit, own: true }].concat(h.at || []);
    list.forEach(function (x) {
      var w = wordsOf(str(x.address) + ' ').toLowerCase().split(' ').filter(Boolean);
      if (w.length < 2 || !/^\d/.test(w[0])) return;
      var last = w[w.length - 1], type = TYPES_OF[last], unit = wordsOf(str(x.unit) + ' ').toLowerCase(), street = w.slice(1, type ? -1 : undefined).join(' ');
      var words = street.split(' '), end = words[words.length - 1], listed = listedWord(street);
      if (listed && (!type || (!x.own && NO_STREET.test(street)))) return;   // the record's own street is a street ("9 Forest of Deal Rd"); a folder's name may not be
      var needs = listed && (listedWord(end) || !listedWord(words.slice(0, -1).join(' ')));   // the street ends on the word: "12 Old Lease" may be one; "510 Deal Lake" isn't
      // "W9" or "BP" may be the unit or the form: the record's own unit is, in a name that also says what piece it is
      if (unit && listedWord(unit) && !(x.own && UNIT.test(unit) && OWN_PIECE.test(s))) unit = '';
      var body = (type ? w.slice(0, -1) : w).map(esc).join(' ');
      if (type && w.length > 2) body += '(?: (?:' + Object.keys(TYPES_OF).filter(function (k) { return k === last || TYPES_OF[k] === last || k === type || TYPES_OF[k] === type; }).join('|') + '))' + (needs ? '' : '?');
      else if (type) body += ' ' + esc(last);
      if (unit) body += '(?: (?:unit |apt )?' + esc(unit) + ')?';
      // its town too, only with the state after it ("… Deal NJ"): "12 Ocean Ave Deal sheet" is still a deal sheet
      if (wordsOf(str(h.city) + ' ')) body += '(?: ' + esc(wordsOf(str(h.city) + ' ')) + ' (?:nj|ny|fl)(?: \\d{5})?)?';
      s = s.replace(new RegExp('(^| )' + body + '(?= |$)', 'ig'), function (m, lead, off, all) {
        // written without its type, the street's last word may belong to what follows: "12 Bank Details" on Bank St
        var next = all.slice(off + m.length).trim().split(' ').slice(0, 2).join(' ');
        return m.toLowerCase().trim() === w[0] + ' ' + street && !listed && listedWord(end + ' ' + next) && !listedWord(next) ? m : lead + '|';
      });
    });
    s = s.replace(/\b(show ?sheets?|brochures?|postcards?)( v ?\d+)?( us)? letter\b/ig, '$1');   // the paper size, not a letter to somebody
    return s.replace(/\s+/g, ' ').trim();
  }
  /* the name as it is when the home's address isn't in it */
  function withoutOwn(name, home) {
    var n = str(name), w = home ? withoutHome(n, home) : '';
    return w.indexOf('|') === -1 ? n : w + ending(n);
  }

  /* "2026 Sale", "2016 Purchase", "2025 - Rental": a deal's year folder inside a place, holding that deal's
     own pieces and paperwork. It is see-through: the pieces inside (Floorplan, Photos, Showsheet...) count
     as if they were at the top, and everything else in it is refused like any other top file, so its
     paperwork is still never listed or opened */
  var DEAL_FOLDER = /^(19|20)\d{2}\s*[-–]?\s*(sale|rental|purchase)s?$/i;
  /* "2026 listing", "2026 rental 2": the clean folder the desktop app makes for a home that comes back (D166). Lower case on
     purpose: people write "2026 Rental" for the see-through kind above */
  var LISTING_FOLDER = /^(19|20)\d{2} (listing|rental)( [2-9])?$/;
  function isYearFolder(name) { var s = String(name == null ? '' : name); return DEAL_FOLDER.test(s) || LISTING_FOLDER.test(s); }
  function isDealFolder(name) { var s = String(name == null ? '' : name); return DEAL_FOLDER.test(s) && !LISTING_FOLDER.test(s); }
  function segsOf(path) { return String(path == null ? '' : path).split(/[\\/]+/).filter(Boolean); }
  function freshBase(path) {
    var s = segsOf(path);
    if (s.length > 1 && isYearFolder(s[s.length - 1])) s.pop();
    return s.join('/');
  }
  function freshName(kind, year, n) { return year + (kind === 'rental' ? ' rental' : ' listing') + (n > 1 ? ' ' + n : ''); }
  function freshOf(row) {
    var f = row && row.scan && row.scan.fresh, s = segsOf(row && row.drive_folder);
    return f && LISTING_FOLDER.test(s[s.length - 1] || '') ? f : null;
  }

  /* showable('Photos/5 Finals/01.jpg') → may the page name this file, find it and show its picture (files.js). A list of what may
     be, not of what may not: a picture, a video, a PDF or a design file, inside one of the piece folders, on a path with no raw
     set, no archive, no paperwork and no private word. A PDF is what paperwork comes as, so its name must also say it is a piece
     ("Floorplan v2") or give the address ("77W55 4C"): "Jane Doe.pdf" is only counted. Everything else is only counted too.
     Tried on the team's folders by name, 2026-12-31; a private picture saved in Photos under a plain name can't be told apart */
  var SHOW_TYPES = /\.(jpe?g|png|webp|gif|heic|heif|tiff?|dng|psd|psb|ai|eps|svg|indd|pdf|mp4|mov|m4v|dwg|dxf)$/i;
  var SHOW_TOPS = /^(photos?|pictures|floor ?plans?|show ?sheets?|brochures?|postcards?|signage|signs|videos?|film)$/i;
  var SHOW_OFF = /\b(archives?|archived|old|previous|raws?)\b|\b(docs?|documents?)$/i;
  var PIECE_WORD = /\b(floor ?plans?|fps?|plans?|layouts?|show ?sheets?|ss|brochures?|post ?cards?|signs?|signage|maps?|flyers?|mailers?|coming soon|just (listed|sold|leased|rented|reduced)|open house|(feature|home|listing|spec|fact) sheets?|one ?pagers?|elevations?|renderings?|floors?|(un)?branded|trifold|booklet|front|back)\b/i;
  var ADDRESS_ONLY = new RegExp('^(?!(19|20)\\d{2}\\b(?! (e|w|n|s|east|west|north|south|broadway)\\b))(?=.*[a-z|])(\\|( (' + Object.keys(TYPES_OF).join('|') + '))?( (e|w|n|s|east|west|north|south))?|\\d+[a-z]?( \\d+)? ?((e|w|n|s|east|west|north|south) ?)?(\\d+ ?(st|nd|rd|th)?( (street|st))?|broadway|park ave(nue)?( south)?|central park( (s|w|south|west))?|([a-z]+ ){1,4}(' + Object.keys(TYPES_OF).join('|') + ')( (e|w|n|s))?))( (unit|apt|apartment|penthouse|ph|th|residence|res|no))?(( #?| ph| th)([a-z]|\\d{1,4}([a-z]|st|nd|rd|th)?|[a-z]\\d{1,4}[a-z]?)){0,2}( ([a-z]+ ){1,3}(nj|ny|fl)( \\d{5})?)?( (alt|v ?\\d+|final|finals|copy|\\d+|small|web|print|letter|a5|gvc|branding|no background|new|updated?|rev( ?\\d+)?|(for )?print|(high|hi|low|lo) ?res|((with|no) )?bleed|proof|mls|\\d+ ?x ?\\d+|(new|reduced) price|reduced))*$', 'i');   // "77 W 55 4 C", "12 Elm Street 2 B v2", and nothing else: "12 Elm St Bank Info" says more than an address; not "2024 …", a year. | is the home's own, taken out
  /* in the Floorplan folder a plan is often named by its home alone: "Unit 4C", "PH A", "Residence 301", "A1" */
  var HOME = /^((unit|apt|apartment|residence|res|penthouse|ph|th|town ?(home|house)|model|lot|building|bldg|level|house|type|plan) ?)?(\d{1,4} ?[a-z]?|[a-z] ?\d{0,3})( ?(alt|v ?\d+))?$|^(penthouse|basement|cellar|roof|(lower|main|upper|ground|first|second|third) (level|fl))$/i;
  // every one is read off plainName, so a space here is any space, dash, dot, underscore or join in the name
  var PRIVATE = new RegExp('\\b(' + ['invoices?', 'inv \\d+', 'budgets?', 'cmas?', '(market|cost) analysis', 'valuations?', 'price (opinion|reduction|change)', 'bpo', 'comparables', 'comps?', 'net ?sheets?', 'net (proceeds|to sellers?)', '(owner)s? (net|reports?|list|docs?|documents?|info|details|contacts?)',
    'buyers?', 'sellers?', 'clients?', 'tenants?', 'landlords?', 'for (the )?owners?', 'best (and|&) final', 'highest (and|&) best', 'term ?sheets?', 'agrmts?', 'agmts?', 'agts?', 'addend(um|a)', 'listing extension',
    'pre ?approv\\w*', 'approval letters?', 'pre ?qual\\w*', 'w ?9s?', 'w ?2s?', '1099s?', 'passports?', 'licen[cs]es?', 'ids?', 'ssn', 'social security', 'proof ?of ?funds', 'pof', 'loi', 'emd', 'earnest',
    '(guest|client|price|contact|mailing|email|lead) ?lists?', 'leads', 'contacts', 'attendees?', 'sign ?ins?', 'call ?notes?', 'feedback', 'wires?', 'wiring', 'escrows?', 'deposits?', 'pay ?stubs?', 'settlement', 'mortgages?', 'appraisals?',
    'credit ?(reports?|scores?)', 'power of attorney', 'poa', 'deeds?', 'surveys?', 'alta', 'hud(?= ?1\\b|$)', 'pcds', 'terminations?', 'amendments?', '(offering|estate|business|marketing|listing) plans?', 'trust', 'board (minutes|app\\w*)', 'listing auth\\w*', 'erts', 'coi', 'insurance', 'decree', 'certificates?', 'questionnaires?', 'pay ?offs?', 'estoppel', 'ledgers?', 'arrears', 'lien', 'nda', '(traffic|sales|engineers?) reports?', '(showing|visitor) logs?', 'visitors', 'resumes?', '\\w+ letter', 'text messages?', 'phone numbers?', 'emails?(?! ?(header|banner|blast|graphic|version|size))', 'passwords?', 'keys and codes', '(green card|dl) (front|back)', '(tax|mls input|agency|consent|status change) (records?|forms?)', 'taxes', '(inspection|title) (reports?|search)', 'inspections?', 'bank ?(statements?|details|letters?)', 'stmts?', 'tax (returns?|bills?|forms?)', 'financ(e|es|ing|ials?)(?! district)', 'loans?', 'rent ?rolls?', 'pricing',
    'expenses?', 'estimates?', 'quotes?', 'bills?', 'applications?', 'payments?', 'proposals?', 'receipts?', 'referral', 'comm splits?', 'counter ?offers?', '(alarm|door|lock ?box|access|gate) ?codes?', 'lock ?box', 'pro ?formas?',
    'confidential', 'internal(?! (stair|courtyard|way))', 'private(?! (terrace|garden|patio|roof|deck|balcony|elevator|entrance|entry|entryway|dining|outdoor|beach|dock|pool|yard|backyard|courtyard|landing|foyer|study|office|garage|street|lane|road|cabanas?|lanai|club|spa|gym|porch|screened|storage|lobby|theat(er|re)|wine|cellar|marina|lake|fitness|bath|bathroom|bedroom|suite|hall|hallway|golf|park|pier|slip|sauna|drive|driveway|way)(s|es)?\\b)(?! balconies)', 'checks?(?! ?in (desk|area|counter|lobby))', 'cheques?', '(fully )?executed', 'counter ?signed', 'bank ?info(rmation)?', 'paper ?works?'].join('|') + ')\\b|\\bstatements?( \\d+)?$|contract(?!or)|agreement|disclosure|commission|invoice|counteroffer', 'i');
  /* a name as its words: no ending, no apostrophes, every dash, dot and underscore a space, joined words and digits parted ("OfferLetter",
     "CMA2024"); "69 W9" and "20 W2" are streets, not tax forms */
  function plainName(n) {
    return String(n).replace(/\.g(doc|sheet|slides|draw|form|map|site|jam|script|link)$/i, '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/['’‘`]/g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z]{3,})(\d)/g, '$1 $2').replace(/(\d)([A-Z][a-z]{2,})/g, '$1 $2').replace(/[-–—_.+,()\s]+/g, ' ').trim()
      .replace(/\b\d{2,3} (w|west) ?[29]\b/ig, '0 street');
  }
  /* a private or paperwork word in a file's name or a folder's: such a picture is never drawn, in any photo set (photos.js, kit.js) */
  function privateName(path, home) {
    return (rel(path) || '').split('/').some(function (x, i, all) { var o = withoutStage(withoutOwn(x, home).replace(/_/g, ' ')), p = plainName(i < all.length - 1 ? o + '.dir' : o).replace(/ *\| */g, ' home '); return PRIVATE.test(p) || hasPaperworkWord(o) || hasPaperworkWord(p); });
  }
  /* may a folder's own name be shown? path: the folder's, every folder above it read too */
  function folderShown(path, home) {
    return !(rel(path) || '').split('/').some(function (x) { var o = withoutOwn(x, home), p = plainName(o + '.dir').replace(/ *\| */g, ' home '); return isPaperworkFolder(x) || PRIVATE.test(p) || hasPaperworkWord(o) || hasPaperworkWord(p); });
  }
  function showable(path, home) {
    if (!allowedInJob(path, home)) return false;
    var s = rel(path).split('/'), name = s[s.length - 1], dirs = s.slice(0, -1).map(function (x) { return plainName(x + '.dir'); });
    if (isJunk(name) || !SHOW_TYPES.test(name)) return false;
    if (isDealFolder(s[0])) { s.shift(); dirs.shift(); }
    if (/^marketing$/i.test(s[0])) { s.shift(); dirs.shift(); }
    if (s.length < 2 || !SHOW_TOPS.test(s[0].trim())) return false;
    if (dirs.some(function (x, i) { return SHOW_OFF.test(x) || photoSet(s[i]) === 'raw'; })) return false;
    var plain = plainName(withoutOwn(name, home));
    if (privateName(s.join('/'), home)) return false;
    return !/\.pdf$/i.test(name) || PIECE_WORD.test(plain) || ADDRESS_ONLY.test(plain) || (/^floor ?plans?$/i.test(s[0].trim()) && HOME.test(plain));
  }
  /* Google's small copy of a file: only from the one host it serves them on */
  function thumbOk(u) { return /^https:\/\/lh3\.googleusercontent\.com\//.test(u || ''); }

  function allowedInJob(path, home) {
    var r = rel(path);
    if (!r) return false;
    var parts = r.split('/');
    // a paperwork folder name (prefix rule) in any FOLDER segment, or a paperwork word (whole word)
    // in any segment, file name included: "Marketing/Offer from Buyer.pdf" is paperwork,
    // "Marketing/Offering plan.pdf" and "Photos/Edited/Dock view.jpg" are not
    for (var i = 0; i < parts.length; i++) {
      if (hasPaperworkWord(parts[i], home)) return false;
      if (i < parts.length - 1 && isPaperworkFolder(parts[i])) return false;
    }
    if (isDealFolder(parts[0])) {
      if (parts.length === 1) return true;
      parts = parts.slice(1);
    }
    if (parts.length === 1) {
      var name = parts[0].toLowerCase();
      if (READABLE.indexOf(name) !== -1) return true;              // the folder itself
      return /\.docx$/.test(name) && name.indexOf('details') !== -1 && !PAPER_WORDS.test(withoutOwn(name, home).replace(/_/g, ' '));
    }
    return READABLE.indexOf(parts[0].toLowerCase()) !== -1;
  }

  /* a development's finish sheet: a PDF (finished and shareable; the builder's working sheets carry
     allowances and prices, so they are never shown), with "finish" in its own name or in a folder
     above it, and no paperwork anywhere in its path. Relative to the development's folder. */
  function finishFile(path) {
    var r = rel(path);
    if (!r) return false;
    var parts = r.split('/'), name = parts[parts.length - 1];
    if (!/\.pdf$/i.test(name) || isJunk(name)) return false;
    for (var i = 0; i < parts.length; i++) {
      if (hasPaperworkWord(parts[i])) return false;
      if (i < parts.length - 1 && isPaperworkFolder(parts[i])) return false;
    }
    return parts.some(function (x) { return /finish/i.test(x); });
  }

  /* sidecars and system files: Lightroom / Premiere .xmp and .xmpses (also after another
     extension, "clip.m4v.xmpses.xmp"), Windows desktop.ini and Thumbs.db, Office's "~$" lock
     files, a download that hasn't finished, macOS ._ AppleDouble files, .DS_Store and any other dot file, and the _keep.txt a folder template
     leaves in its empty folders (The Edge had 36 of them counted as marketing). A readme is a person's file and stays one:
     a folder that holds one isn't empty (helper/folder-make.js) */
  var JUNK = /(\.xmp|\.xmpses|\.crdownload|\.part|\.partial|\.download|\.tmp)$|^(desktop\.ini|thumbs\.db|_keep\.txt)$|^~\$|^\./i;
  function isJunk(name) { return JUNK.test(String(name == null ? '' : name).trim()); }

  function isPaperworkFolder(name) { return PAPERWORK.test(String(name || '').replace(/_/g, ' ').trim()); }

  /* what kind of papers a paperwork folder holds, by the word its name starts with: "Offers - Smith" → 'Offers', "Signed lease" → 'Other'.
     The page labels its link with this, so the folder's own name, which can hold a client's, is never drawn */
  var PAPER_KINDS = { doc: 'Docs', document: 'Docs', offer: 'Offers', contract: 'Contracts', deal: 'Deals', commission: 'Commissions', exclusive: 'Exclusives', closing: 'Closings' };
  function paperKind(name) {
    var m = PAPERWORK.exec(String(name || '').replace(/_/g, ' ').trim());
    return (m && PAPER_KINDS[m[1].toLowerCase().replace(/s$/, '')]) || 'Other';
  }
  function isPaperKind(k) { return k === 'Other' || Object.keys(PAPER_KINDS).some(function (x) { return PAPER_KINDS[x] === k; }); }

  /* the floorplan process's three subfolders (Floorplan/Unbranded, Branded, Design): which one a
     floorplan file sits directly inside, the floorplan folder being the path's first segment */
  var PLACES = /^(design|unbranded|branded)$/;
  function planPlace(path) {
    var segs = String(path == null ? '' : path).split(/[\\/]/);
    if (segs.length < 3) return null;
    var s = segs[1].toLowerCase();
    return PLACES.test(s) ? s : null;
  }
  /* is this file what a showsheet, brochure, postcard or sign was made with (Brochure/Links, Brochure/Design/v2...)?
     Only folders inside the piece's own folder are asked, so Design/Brochure/x.pdf is a brochure.
     Archive isn't one: its files carry their own mark (archived), and count as older versions */
  var PIECE_DIR = /^(show ?sheets?|brochures?|postcards?|signage|signs)$/i;
  /* a folder is one only when its whole name says so ("Brochure Design", "2 - Links & Fonts", "Old Versions", "Archive 2026"): "New Design", "Final Design",
     "Photo Finals" or "Link St" may hold the finished one, and a piece is never lost to its folder's name */
  var WORK_WORD = /^(designs?|indesign|links?|sources?|working|photos?|renders?|renderings?|fonts?|old|previous|archived?|archives)$/, PAST_WORD = /^(old|previous|archived?|archives)$/;
  var WITH_WORD = /^(and|files?|folders?|docs?|documents?|assets?|art|images?|versions?|drafts?|prices?|v\d+|show|sheets?|showsheets?|brochures?|postcards?|signs?|signage)$/;
  function workDir(name) {
    var words = String(name).toLowerCase().replace(/^\s*\d{1,2}(?=[\s._-])/, '').split(/[^a-z0-9]+/).filter(Boolean), past = words.some(function (w) { return PAST_WORD.test(w); });
    return words.some(function (w) { return WORK_WORD.test(w); }) && words.every(function (w) { return WORK_WORD.test(w) || WITH_WORD.test(w) || (past && /^\d+$/.test(w)); });
  }
  function inWorkFolder(path) {
    var dirs = String(path == null ? '' : path).split(/[\\/]/).slice(0, -1), at = -1;
    dirs.some(function (d, i) { if (PIECE_DIR.test(d.trim())) { at = i; return true; } return false; });
    dirs = at === -1 ? [] : dirs.slice(at + 1);
    return !dirs.some(function (d) { return d.trim().toLowerCase() === 'archive'; }) && dirs.some(workDir);
  }
  /* a floorplan file of an alternate layout, by its name: "x Alternate v2.jpg", "x_Alternate.jpg", "Alt.png", "Option B.pdf" */
  function isAlternate(name) { return /(^|[^a-z0-9])(alt|alternate|option)([^a-z0-9]|$)/i.test(String(name == null ? '' : name)); }
  function isPaperwork(name, home) { return isPaperworkFolder(name) || hasPaperworkWord(name, home); }

  /* A job folder's listing cut down to what the workspace may show (plan §9):
       - a paperwork folder at the top stays as one { name: 'Docs' | 'Paperwork',
         kind: 'directory', skipped: true } line, its own name never kept;
       - another top folder that isn't readable is only counted (otherCount);
       - a paperwork file at the top is only counted (looseCount), never named;
       - any other top file stays (the details doc, or a loose file that
         GVC_HEALTH counts or reports as a piece at the top);
       - below the top, anything allowedInJob refuses is only counted on its folder (held, heldDirs).
       - papers: where each paperwork folder is on Google Drive ({ kind, url, in: the deal folder it is in, or '' }), from
         GVC_DRIVE.tree alone, for the people GVC_SEES mayOpenPaperwork lets have the link. No name, and the night scan has none.
     The input is not changed; running it twice gives the same tree. */
  var DRIVE_URL = /^https:\/\/drive\.google\.com\//;
  function jobTree(raw, home) {
    if (!raw || raw.kind !== 'directory' || raw.broken) return raw;
    var out = { name: raw.name, kind: 'directory', children: [], looseCount: +raw.looseCount || 0, otherCount: +raw.otherCount || 0 };
    if (DRIVE_URL.test(raw.url || '')) out.url = raw.url;
    var papers = (raw.papers || []).filter(function (p) { return p && isPaperKind(p.kind) && DRIVE_URL.test(p.url || '') && (!p.in || isDealFolder(p.in)); })
      .map(function (p) { return { kind: p.kind, url: p.url, in: p.in || '' }; });
    if (papers.length) out.papers = papers;
    function file(c, path) {
      var f = { name: c.name, kind: 'file' };
      if (c.size != null) f.size = c.size;
      if (c.modified != null) f.modified = c.modified;
      if (c.clock === 'google') f.clock = 'google';   // the date is Google's, not G:'s
      if (DRIVE_URL.test(c.url || '')) f.url = c.url;   // Drive through Google: the file's real link
      if (path && thumbOk(c.thumb) && showable(path, home)) f.thumb = c.thumb;
      return f;
    }
    function inside(node, segs) {
      var d = { name: node.name, kind: 'directory', children: [] };
      if (DRIVE_URL.test(node.url || '')) d.url = node.url;
      if (node.more) d.more = true;
      if (+node.held) d.held = +node.held;   // refused before it got here: counted, never named
      if (+node.heldDirs) d.heldDirs = +node.heldDirs;
      (node.children || []).forEach(function (c) {
        if (!c || c.skipped || (c.kind !== 'directory' && isJunk(c.name))) return;
        var path = segs.concat(String(c.name));
        if (!allowedInJob(path.join('/'), home) || (c.kind === 'directory' && isPaperwork(c.name, home))) { if (c.kind === 'directory') d.heldDirs = (d.heldDirs || 0) + 1; else d.held = (d.held || 0) + 1; return; }
        d.children.push(c.kind === 'directory' ? inside(c, path) : file(c, path.join('/')));
      });
      return d;
    }
    (raw.children || []).forEach(function (c) {
      if (!c) return;
      var name = String(c.name == null ? '' : c.name);
      if (c.kind !== 'directory' && isJunk(name)) return;     // never named, never counted
      var paper = c.skipped || isPaperwork(name, home);
      if (c.kind === 'directory') {
        if (paper) out.children.push({ name: /^docs?$/i.test(name.trim()) ? 'Docs' : 'Paperwork', kind: 'directory', skipped: true });
        else if (allowedInJob(name, home)) out.children.push(inside(c, [name]));
        else out.otherCount++;
      } else if (paper) out.looseCount++;
      else if (rel(name)) out.children.push(file(c));
    });
    return out;
  }

  /* ---------- THE FOLDER STANDARD (decisions 19-23, 26, 75) ----------
     Flat and numbered: a place's pieces sit at its top (no Marketing folder), and a folder is made only
     when first needed, so a missing empty folder is never flagged. A new place gets only STARTER. Archive
     is never listed here: the helper makes it inside a piece folder the first time it moves a file there.
     Docs is never opened. A development (newdev) is the FL template; its units have no folders. */
  var LISTING = [
    ['Photos', ['1 Raw', '2 Edits', '3 PS', '4 Virtual Staged', '5 Finals', '6 Selects', 'Print', 'Web']],
    ['Floorplan', ['Design', 'Unbranded', 'Branded']],
    ['Video', []], ['Showsheet', []], ['Brochure', []], ['Open House', []], ['Postcard', []], ['Signage', []],
    ['Pitch', []], ['Docs', []]
  ];
  var BUILD = [['Architecturals & Site Plan', []], ['Finishes', []], ['Final Renders', []],
    ['3D File Assets and Archive - For Matt and Ilin', []]];
  var DEVELOPMENT = ['0 - Approved Assets', '1 - Branding', '2 - Marketing - Working Files', '3 - Assets from Developer',
    '4 - MLS & Listing Info', '5 - Reporting, Pricing & Comps', '6 - Documents', '7 - Construction Schedule']
    .map(function (n) { return [n, []]; });
  var TYPES = {
    resale: LISTING,
    rental: LISTING,
    sfh: LISTING.concat(BUILD),
    newdev: DEVELOPMENT
  };
  var STARTER = ['Photos', 'Photos/1 Raw', 'Floorplan'];

  /* old → new names, on the lower-cased, trimmed name. TOP: a folder at the place's top, or directly in
     its Marketing (which it then leaves). The standard names are in TOP too, so "Marketing/Showsheet" is
     known and moves up; only the old names (TOP_OLD) are renamed where they stand. */
  var TOP = { 'floorplan': 'Floorplan', 'floorplans': 'Floorplan', 'floor plan': 'Floorplan', 'floor plans': 'Floorplan',
    'photos': 'Photos', 'photo': 'Photos', 'pictures': 'Photos',
    'showsheet': 'Showsheet', 'showsheets': 'Showsheet', 'show sheet': 'Showsheet', 'show sheets': 'Showsheet',
    'brochure': 'Brochure', 'brochures': 'Brochure', 'postcard': 'Postcard', 'postcards': 'Postcard',
    'signage': 'Signage', 'signs': 'Signage', 'video': 'Video', 'videos': 'Video', 'film': 'Video',
    'open house': 'Open House', 'open houses': 'Open House', 'pitch': 'Pitch', 'pitches': 'Pitch' };
  var TOP_OLD = { 'floorplans': 1, 'floor plan': 1, 'floor plans': 1, 'photo': 1, 'pictures': 1, 'showsheets': 1,
    'show sheet': 1, 'show sheets': 1, 'brochures': 1, 'postcards': 1, 'signs': 1, 'videos': 1, 'film': 1,
    'open houses': 1, 'pitches': 1 };
  /* inside Photos: set key → [standard name, every name it goes by, lower case] */
  var SETS = {
    raw: ['1 Raw', ['raw', 'raws', '1 raw']],
    edits: ['2 Edits', ['edited', 'edits', 'edited photos', 'matt edits', 'matt-edits', '2 edits']],
    ps: ['3 PS', ['ps', '3 ps']],
    staged: ['4 Virtual Staged', ['staged', 'virtual staged', 'virtually staged', '4 virtual staged']],
    finals: ['5 Finals', ['final', 'finals', 'final photos', '5 finals']],
    selects: ['6 Selects', ['selects', '6 selects']],
    print: ['Print', ['print']],
    web: ['Web', ['web']]
  };
  var PHOTO_NAME = {};
  Object.keys(SETS).forEach(function (k) { SETS[k][1].forEach(function (n) { PHOTO_NAME[n] = k; }); });
  var PLAN_NAME = { 'design': 'Design', 'unbranded': 'Unbranded', 'branded': 'Branded' };

  function low(name) { return String(name == null ? '' : name).trim().toLowerCase(); }

  /* photoSet('Matt Edits') → 'edits': which photo set a folder directly inside Photos is */
  function photoSet(name) { return PHOTO_NAME[low(name)] || null; }
  /* Print and Web keep their names; every other set takes its numbered one */
  function photoName(name) {
    var k = photoSet(name);
    if (!k || k === 'print' || k === 'web') return name;
    return SETS[k][0];
  }

  /* usablePhotos({ finals: 3, edits: 9, selects: 0 }) → { list: ['finals'], first: 'finals' } (75):
     Selects first when it has photos; Finals when it has photos, else Edits. Raw, PS, Staged: never. */
  function usablePhotos(sets) {
    sets = sets || {};
    var list = [];
    if (+sets.selects > 0) list.push('selects');
    if (+sets.finals > 0) list.push('finals');
    else if (+sets.edits > 0) list.push('edits');
    return { list: list, first: list.length ? list[0] : null };
  }

  /* a path split into a leading deal folder (kept as it is) and the rest; null when the path is bad */
  function split(relPath) {
    var r = rel(relPath);
    if (!r) return null;
    var parts = r.split('/');
    var deal = isDealFolder(parts[0]) ? [parts.shift()] : [];
    return { deal: deal, parts: parts };
  }

  /* the rest of the path, standardised segment by segment; moved: it left Marketing */
  function standardParts(parts) {
    var out = parts.slice(), moved = false;
    if (out.length > 1 && low(out[0]) === 'marketing' && TOP[low(out[1])]) { out.shift(); moved = true; }
    var top = low(out[0]);
    if (TOP_OLD[top] || (moved && TOP[top])) out[0] = TOP[top];
    var parent = TOP[low(out[0])];
    if (out.length > 1 && parent === 'Photos') out[1] = photoName(out[1]);
    if (out.length > 1 && parent === 'Floorplan' && PLAN_NAME[low(out[1])]) out[1] = PLAN_NAME[low(out[1])];
    return { parts: out, moved: moved };
  }

  /* standardName('Floorplans/Unbranded') → 'Floorplan/Unbranded'; a leading deal folder is kept; null
     when the whole path is already standard, not in the table, or paperwork (never renamed or moved) */
  function standardName(relPath) {
    var sp = split(relPath);
    if (!sp || !sp.parts.length) return null;
    if (sp.deal.concat(sp.parts).some(isPaperwork)) return null;
    var now = sp.deal.concat(standardParts(sp.parts).parts).join('/');
    return now === sp.deal.concat(sp.parts).join('/') ? null : now;
  }

  /* ownChange('Floorplans/Design') → false (only a parent changes); ('Photos/Edited') → true;
     ('Marketing/Showsheet') → true: it moves up out of Marketing */
  function ownChange(relPath) {
    if (standardName(relPath) == null) return false;
    var sp = split(relPath), st = standardParts(sp.parts);
    if (st.moved && sp.parts.length === 2) return true;
    return st.parts[st.parts.length - 1] !== sp.parts[sp.parts.length - 1];
  }

  /* layout('sfh') → [{ name, children: [name] }] in creation order; null for an unknown type */
  function layout(type) {
    var t = TYPES[String(type || '').toLowerCase()];
    return t ? t.map(function (x) { return { name: x[0], children: x[1].slice() }; }) : null;
  }
  /* missingFolders('resale', ['Photos/Edited', 'Floorplans']) → { missing: [], renames: [{ from:
     'Photos/Edited', to: 'Photos/2 Edits' }, { from: 'Floorplans', to: 'Floorplan' }] }. missing is always
     empty (23: a folder is made when first needed, so an empty one is never flagged); renames list each
     folder whose own name changes. existing: the job's folder paths, relative, any case. Nothing here
     touches a drive. */
  function missingFolders(type, existing) {
    if (!layout(type)) return null;
    var seen = {}, renames = [];
    (existing || []).forEach(function (p) {
      var from = rel(p);
      if (!from || seen[from] || !ownChange(from)) return;
      seen[from] = true;
      renames.push({ from: from, to: standardName(from) });
    });
    return { missing: [], renames: renames };
  }

  /* every rule above, for one home */
  function of(x) {
    var h = homeOf(x), o = {};
    Object.keys(api).forEach(function (k) { o[k] = api[k]; });
    ['allowedInJob', 'showable', 'privateName', 'folderShown', 'hasPaperworkWord', 'isPaperwork', 'jobTree'].forEach(function (k) { o[k] = function (v) { return api[k](v, h); }; });
    return o;
  }

  var api = { rel: rel, allowedInJob: allowedInJob, showable: showable, privateName: privateName, thumbOk: thumbOk, finishFile: finishFile, isPaperworkFolder: isPaperworkFolder, hasPaperworkWord: hasPaperworkWord,
    of: of, homeOf: homeOf, withoutHome: withoutHome, ending: ending, folderShown: folderShown,
    isPaperwork: isPaperwork, paperKind: paperKind, isJunk: isJunk, jobTree: jobTree, planPlace: planPlace, inWorkFolder: inWorkFolder, isAlternate: isAlternate,
    layout: layout, missingFolders: missingFolders, TYPES: Object.keys(TYPES),
    standardName: standardName, ownChange: ownChange, photoSet: photoSet, usablePhotos: usablePhotos,
    STARTER: STARTER.slice(), DEAL_FOLDER: DEAL_FOLDER, LISTING_FOLDER: LISTING_FOLDER, isYearFolder: isYearFolder, isDealFolder: isDealFolder,
    freshBase: freshBase, freshName: freshName, freshOf: freshOf };
  return api;
});
