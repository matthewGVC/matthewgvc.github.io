/* ============================================================
   HELPER CONFIG — the desktop helper's settings, kept OUTSIDE the repo.

   Lives in %USERPROFILE%\.gvc-helper\config.json (or $GVC_HELPER_HOME, used by
   tests). Created on first use with a random six-digit pairing code. The
   repo is public: never copy this file, its pairing code or
   the helper account's password into it.

     const cfg = loadConfig();   // { home, pairCode, siteBase, teamUrl, port, asana, supabaseUrl, publishableKey,
                                 //   asanaToken, asanaNameFix, nameFixSkip, driveFollowsNames, helperEmail,
                                 //   helperPassword, anthropicKey, mailFrom, weeklyTo }
                                 // (supabaseUrl and publishableKey come from the site's own supabase-config.js;
                                 // the rest of the private ones are in the helper's own config.json)
                                 // googleMailFile (optional): the Sunday email's Google sign-in, default <home>\google-mail.json
                                 // calendarSeenFile (optional): the calendar read's seen-events file (helper/calendar)
                                 // googleAuthFile (optional): the budget read's Google sign-in,
                                 // default <home>\google-auth.json (helper/budget/sign-in.js, D113)
                                 // googleCalendarFile (optional): the calendar read's Google sign-in,
                                 // default <home>\google-calendar.json (helper/calendar/sign-in.js, D143)
                                 // calendarAccount (optional): the account the calendar sign-in offers,
                                 // default info@gvcrealestateteam.com
     teamLists(cfg.asana)        the gids of the team's own list projects, never a development's
     DEFAULTS                    the shipped defaults (asana gids aren't secret)
   ============================================================ */
'use strict';

const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DEFAULTS = {
  siteBase: 'https://matthewgvc.github.io',
  teamUrl: 'https://www.elliman.com/team/gvc-real-estate-team/226645',
  port: 47610,
  /* the helper also answers the local preview (http://localhost:8080): off unless config.json or a test asks */
  allowLocalSite: false,
  /* the Asana name fix (asana-name-fix.js): off until Matt has read the dry run; nameFixSkip
     holds the task gids he said no to */
  asanaNameFix: false,
  nameFixSkip: [],
  /* a renamed Asana task renames its Drive folder in place (drive-follow.js): off here; switched on by
     <home>\drive-follow-on.json (below) or by config.json */
  driveFollowsNames: false,
  /* Asana: the gids aren't secret. The token (asanaToken) is the only private
     value and lives in the helper's own config.json. devPortfolios is filled
     in if the token can read them. */
  asana: {
    workspace: '1209165478401017',
    listings: { NYC: '1209188026968555', NJ: '1209188026968552', FL: '1209188026968549' },
    devs: ['1210736852899934', '1213810602302634', '1215033298674200', '1217076234712017'],
    devPortfolios: [],
    loose: ['1211384244337827', '1211306429530596', '1209322192180451'],
    people: '1209434796793215',
    posts: '1209188026768032',         // 💬 Social Media: posts counted per job
    /* ND Pipeline (helper/pipeline.js): the project and the six custom fields the read keeps, by gid (names carry
       emoji and can be renamed): 📍 City/Hood, 📍 State, # of Units, Development Company, 🗓️ Est. Listing Date,
       🗓️ Listing Date. Every other field is dropped (helper/asana/allow.js keepPipelineTask). */
    pipeline: '1209197618877705',
    pipelineFields: { town: '1209370730364671', state: '1209189737247080', units: '1209197618877781',
      company: '1209370730364667', estListing: '1210367559673940', listing: '1209205987722687' }
  }
};

/* Where the backfill, the history import, the facts move and the launch cleanup save their files by
   default: always the MAIN checkout's exports folder, even when the script is run from a worktree, so
   a run from a worktree doesn't leave its files in a folder that is deleted with it (exports/ is
   gitignored and stays on Matt's PC). This is deliberate, not the repo's own exports folder. */
const MAIN_EXPORTS = 'C:\\Users\\Matthew Bloomdield\\Desktop\\Claude\\GVC Workspace\\exports';

/* Not under AppData: Windows gives packaged apps (the Claude desktop app) a
   private copy of AppData, so a pairing code written from there never reached
   the real helper (2026-10-19). The user folder itself isn't virtualised. */
function home() {
  return process.env.GVC_HELPER_HOME || path.join(require('os').homedir(), '.gvc-helper');
}

/* Playwright's browser lives in the helper's home as well (the default,
   AppData\Local\ms-playwright, has the same private-copy problem). Set on
   load, before anything requires playwright. Install it with
   `node helper/install-browser.js`. */
if (!process.env.PLAYWRIGHT_BROWSERS_PATH) process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(home(), 'browsers');

/* The project address and its public key come from the site's own
   assets/js/supabase-config.js, so the helper and the pages never disagree. */
function siteSupabase() {
  try {
    const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'supabase-config.js'), 'utf8');
    const win = {};
    require('vm').runInNewContext(src, { window: win });
    return { supabaseUrl: win.GVC_SUPABASE.url, publishableKey: win.GVC_SUPABASE.publishableKey };
  } catch (e) { return {}; }
}

function loadConfig() {
  const dir = home(), file = path.join(dir, 'config.json');
  fs.mkdirSync(dir, { recursive: true });
  let saved = {};
  if (fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!saved.pairCode) {
    saved.pairCode = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    fs.writeFileSync(file, JSON.stringify(Object.assign({}, DEFAULTS, saved), null, 2));
  }
  const cfg = Object.assign({}, DEFAULTS, siteSupabase(), saved, { asana: mergeAsana(saved.asana) }, { home: dir });
  if (driveFollowSwitch(dir)) cfg.driveFollowsNames = true;
  return cfg;
}

/* Drive following an Asana rename can also be switched on by its own small file, <home>\drive-follow-on.json
   ({ "on": true }), so nobody has to open config.json to do it. Only an exact on: true counts; a missing or
   unreadable file leaves the setting as config.json has it. */
function driveFollowSwitch(dir) {
  try { const s = JSON.parse(fs.readFileSync(path.join(dir, 'drive-follow-on.json'), 'utf8')); return !!s && s.on === true; }
  catch (e) { return false; }
}

/* A user config naming only part of "asana" (say, its own loose list) keeps
   the default gids for the rest: one level deep, and "listings" one more. "pipelineFields" is re-filled from the
   defaults whenever the saved one lacks any of its six keys, so a partial one can never leave a field unread. */
function mergeAsana(own) {
  const o = own || {};
  return Object.assign({}, DEFAULTS.asana, o,
    { listings: Object.assign({}, DEFAULTS.asana.listings, o.listings || {}),
      pipelineFields: Object.keys(DEFAULTS.asana.pipelineFields).every(k => o.pipelineFields && o.pipelineFields[k])
        ? o.pipelineFields : Object.assign({}, DEFAULTS.asana.pipelineFields) });
}

/* the team's own list projects: the listings, the loose lists, the people, the posts and the pipeline. None is ever a development's project
   (R12: routes.js, and link_dev_project in 0054, which scripts/test-dev-requests-db.js holds to this). `devs` are developments' own projects,
   so they are not here */
function teamLists(a) {
  return Object.values(a.listings || {}).concat(a.loose || [], a.people, a.posts, a.pipeline).filter(Boolean).map(String);
}

module.exports = { loadConfig, home, teamLists, DEFAULTS, MAIN_EXPORTS };
