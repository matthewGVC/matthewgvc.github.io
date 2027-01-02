/* node scripts/test-dev-seen-reads.js: whose read of a development goes to the cleaned copy (dev_projects_seen, 0101), and whose to the table itself
   (assets/js/property-library.js, call). No browser and no network: the page around the file is stood in for. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const WORDS = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'words.js'), 'utf8');
const SRC = fs.readFileSync(process.env.LIB || path.join(__dirname, '..', 'assets', 'js', 'property-library.js'), 'utf8');
let pass = 0, fail = 0;
const check = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else { fail++; console.log('FAIL ' + name + '\n      expected ' + JSON.stringify(want) + '\n      got      ' + JSON.stringify(got)); } };
const res = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body, headers: { get: () => null } });
const page = (role, o) => {
  o = o || {}; const asked = [], kept = new Map([['gvc.props.session', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: Date.now() + 9e6 })]]), tab = new Map(o.viewAs ? [['gvc.viewas', o.viewAs]] : []);
  const store = m => ({ getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) });
  const w = { location: { origin: 'https://x', pathname: '/workspace/', search: '', hash: '', assign() {}, reload() {} }, history: { replaceState() {} }, navigator: { onLine: true }, console, localStorage: store(kept), sessionStorage: store(tab),
    URLSearchParams, URL, setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 5)), clearTimeout, AbortController, TextEncoder, crypto: globalThis.crypto, addEventListener() {}, GVC_SUPABASE: { url: 'https://db', publishableKey: 'k' },
    fetch: async (u, opt) => { const at = String(u).replace('https://db', ''); asked.push((opt && opt.method || 'GET') + ' ' + at);
      if (/auth\/v1\/user/.test(at)) return res(200, { id: 'u', email: 'x@y.z' });
      if (/\/members\?/.test(at)) return o.down ? res(503, {}) : res(200, role ? [{ name: 'X', initials: 'X', role, market: 'NJ', markets: ['NJ'] }] : []);
      return res(200, o.rows || []); } };
  w.window = w; vm.createContext(w); vm.runInContext(WORDS, w); vm.runInContext(SRC, w);
  return { P: w.GVC_PROPS, devs: () => asked.filter(a => /dev_projects/.test(a)), asked };
};
(async () => {
  const Q = '/rest/v1/dev_projects?select=id,slug&archived_at=is.null';
  const got = {}; for (const r of ['owner', 'admin', 'marketing', 'ops', 'helper', 'team', 'shared']) { const p = page(r); await p.P.call(Q); got[r] = p.devs(); }
  const T = ['GET ' + Q], S = ['GET ' + Q.replace('dev_projects', 'dev_projects_seen')];
  check('an agent and the shared sign-in read the cleaned copy, everyone else the table', got, { owner: T, admin: T, marketing: T, ops: T, helper: T, team: S, shared: S });
  { const p = page('team', { down: true }); await p.P.call(Q).catch(() => {}); check('whose place can\'t be read just now: the cleaned copy, never an empty table', p.devs(), S); }
  { const p = page('owner', { viewAs: 'agentNJ' }); await p.P.call(Q); check('Matt, viewing as an agent, reads as Matt', p.devs(), T); }
  { const p = page('team'); await p.P.call('/rest/v1/dev_projects?id=eq.1', { method: 'PATCH', body: '{}' }); check('a save goes to the table', p.devs(), ['PATCH /rest/v1/dev_projects?id=eq.1']); }
  { const p = page('team'); await p.P.call('/rest/v1/dev_projects_seen?select=id'); await p.P.call('/rest/v1/changes?dev_project_id=eq.1&select=*'); await p.P.call('/rest/v1/piece_asks?select=*,dev_projects(slug)');
    check('no other read is touched', p.asked.filter(a => !/auth|members/.test(a)), ['GET /rest/v1/dev_projects_seen?select=id', 'GET /rest/v1/changes?dev_project_id=eq.1&select=*', 'GET /rest/v1/piece_asks?select=*,dev_projects(slug)']); }
  { const p = page('team'); await Promise.all([p.P.call(Q), p.P.call(Q), p.P.call(Q)]); check('three reads at once ask who it is once', [p.devs().length, p.asked.filter(a => /members/.test(a)).length], [3, 1]); }
  /* a development's name has its accent as the rows arrive (GVC_WORDS.named); its folder, its steps and every other table stay as they are */
  const LR = () => ({ id: '1', slug: 'le-reve', label: 'Le Reve', name: 'Le Reve', job_name: 'Le Reve - B', drive_folder: 'GVC - Florida/New Development/3 - Le Reve', schedule: { tasks: [{ name: 'Le Reve' }] } });
  const gets = async (at, rows, o) => page('owner', { rows }).P.call('/rest/v1/' + at, o);
  { const r = (await gets('dev_projects?select=*', [LR()]))[0]; check('a development: its name only', [r.label, r.name, r.slug, r.drive_folder, r.schedule.tasks[0].name], ['Le Rêve', 'Le Reve', 'le-reve', 'GVC - Florida/New Development/3 - Le Reve', 'Le Reve']); }
  check('a pipeline line, a request', [(await gets('dev_pipeline?select=name', [LR()]))[0].name, (await gets('piece_asks?select=*', [LR()]))[0].job_name], ['Le Rêve', 'Le Rêve - B']);
  check('what a form edits and saves back comes as stored: a place leads come from, and a pipeline line asked for that way', [(await gets('lead_doors?select=*', [{ label: 'Le Reve website' }]))[0].label, (await gets('dev_pipeline?select=name', [LR()], { asStored: true }))[0].name], ['Le Reve website', 'Le Reve']);
  const P1 = { method: 'POST', body: '{}' };
  check('an office screen, and TJ\'s page', [(await gets('rpc/tv_board', { devs: [LR()] }, P1)).devs[0].label, (await gets('rpc/site_board', { read_at: null, developments: [LR()] }, P1)).developments[0].label], ['Le Rêve', 'Le Rêve']);
  check('any other table is given as it is', [(await gets('changes?select=*', [LR()]))[0].label, (await gets('properties?select=*', [LR()]))[0].label], ['Le Reve', 'Le Reve']);
  check('an answer with no rows, or none at all, still comes back', [await gets('dev_projects?select=id', []), await gets('rpc/ask_dev', null, P1)], [[], []]);
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
