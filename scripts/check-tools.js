/* ============================================================
   check-tools.js — do the tools follow the house conventions?

   Static check of every tools/<slug>/index.html, no server needed:
     node scripts/check-tools.js            every tool
     node scripts/check-tools.js signage    one tool (or a,b,c)

   What it holds a tool to is written up in
   .claude/skills/building-gvc-tools/SKILL.md. FAIL lines are rules a new
   tool must meet; WARN lines are worth fixing but older tools may carry
   them for a reason. Exit code 1 on any FAIL.

   Redirect stubs (a meta refresh, like tools/cma/ and tools/properties/) are
   skipped, and so are ARCHIVED tools: kept in the repo, but off the Tools
   page and tests. Every other tool is listed on the workspace's Tools page
   (workspace/tools/), except NO_TILE: Map Studio opens from a Seller Package's
   job (D16).
   ============================================================ */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');

const home = read('workspace/tools/index.html');
const verify = read('scripts/verify-local.js');
const interact = read('scripts/interact-local.js');

const slugs = process.argv[2]
  ? process.argv[2].split(',')
  : fs.readdirSync(path.join(ROOT, 'tools')).filter(d => fs.existsSync(path.join(ROOT, 'tools', d, 'index.html')));

const ARCHIVED = ['new-development'];
const NO_TILE = ['map-studio'];
/* the printed Cheat Sheet stays the team's, outside Matt's tool gate (Matt, Q26 "A. Cheat sheet is seperate") */
const UNGATED = ['cheat-sheet'];

/* pinned = an exact x.y.z version in the URL */
const PINNED = /[@/]v?\d+\.\d+\.\d+/;

let failures = 0;

for (const slug of slugs) {
  const file = `tools/${slug}/index.html`;
  if (!fs.existsSync(path.join(ROOT, file))) { console.log(`\n${slug}\n  FAIL no ${file}`); failures++; continue; }
  /* comments stripped: several pages carry notes like "do not put a
     fonts.googleapis.com link back", which must not count as the link */
  const html = read(file).replace(/<!--[\s\S]*?-->/g, '');
  if (/http-equiv=["']refresh/i.test(html)) { console.log(`\n${slug}  (redirect stub, skipped)`); continue; }
  if (ARCHIVED.includes(slug)) { console.log(`
${slug}  (archived, skipped)`); continue; }

  const fail = [], warn = [];
  const head = (html.match(/<head>([\s\S]*?)<\/head>/i) || [, ''])[1];
  const body = html.slice(html.search(/<body/i));
  const has = re => re.test(html);

  /* ---- head ---- */
  /* Matt's tool gate: supabase-config.js then tool-gate.js are the first two elements of <head> */
  if (!UNGATED.includes(slug) && !/^\s*<script src="(\.\.\/)+assets\/js\/supabase-config\.js"><\/script>\s*<script src="(\.\.\/)+assets\/js\/tool-gate\.js"><\/script>/.test(head)) fail.push('first two lines of <head> must be supabase-config.js then tool-gate.js (Matt\'s tool gate)');
  /* a second load of supabase-config.js would redeclare GVC_SUPABASE (and re-run the gate's setup) */
  if ((html.match(/<script[^>]+supabase-config\.js/g) || []).length > 1) fail.push('supabase-config.js is loaded more than once');
  if (!has(/<html lang="en">/)) fail.push('<html lang="en"> missing');
  if (!/<meta charset="UTF-8"\s*\/?>/i.test(head)) fail.push('<meta charset="UTF-8"> missing');
  if (!/name="viewport" content="width=device-width, initial-scale=1(\.0)?[",]/.test(head)) fail.push('standard viewport meta missing');
  const title = (head.match(/<title>([^<]*)<\/title>/) || [, ''])[1];
  if (!/ · GVC Workspace$/.test(title)) fail.push(`title should end " · GVC Workspace" (is "${title}")`);
  if (!/<meta name="description" content="[^"]+"\s*\/?>/.test(head)) fail.push('meta description missing');
  for (const icon of ['monogram.svg', 'monogram-32.png', 'apple-touch-icon-180.png'])
    if (!head.includes(`assets/logos/${icon}`)) fail.push(`icon link ${icon} missing`);
  if (/\/>/.test(head)) warn.push('XHTML-style "/>" in <head>; the house style is plain HTML');

  /* ---- type and styles ---- */
  if (has(/fonts\.googleapis\.com/)) fail.push('Google Fonts link: use ../../assets/css/fonts.css (static fonts embed in PDFs)');
  const css = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1].replace(/\?.*$/, ''));
  const local = css.filter(h => h.startsWith('../../assets/css/')).map(h => h.split('/').pop());
  if (local[0] !== 'fonts.css') fail.push('fonts.css must be the first shared stylesheet');
  if (local.indexOf('tokens.css') < 0 || local.indexOf('base.css') < local.indexOf('tokens.css'))
    fail.push('tokens.css then base.css must both be linked, in that order');

  /* ---- body / chrome ---- */
  const bodyTag = (html.match(/<body[^>]*>/i) || [''])[0];
  if (!/data-root="\.\.\/\.\.\/"/.test(bodyTag)) fail.push('<body data-root="../../"> missing');
  const scripts = [...body.matchAll(/<script([^>]*)>/g)].map(m => m[1]);
  const srcs = scripts.map(a => (a.match(/src="([^"]+)"/) || [, ''])[1]);
  const idx = name => srcs.findIndex(s => s.replace(/\?.*$/, '').endsWith('/' + name));
  /* A tool's own files beside its page (tools/<slug>/x.js, x.css) count as
     the page: a split tool is checked the same as one written inline. */
  const own = h => !!h && !/^(https?:|\.\.\/|\/)/.test(h);
  const ownFile = h => { const f = `tools/${slug}/${h.replace(/\?.*$/, '')}`; return fs.existsSync(path.join(ROOT, f)) ? read(f) : ''; };
  const ownJs = srcs.filter(own).map(ownFile).join('\n');
  const ownCss = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]).filter(own).map(ownFile).join('\n');
  if (idx('chrome.js') < 0) fail.push('assets/js/chrome.js not loaded (masthead, footer)');
  if (!/<h1[\s>]/.test(html)) fail.push('no <h1> (builders use <h1 class="visually-hidden">)');
  if ((html.match(/<main[\s>]/g) || []).length > 1) warn.push('more than one <main>: the builder #stage should be a <div>');

  /* ---- external scripts and styles ---- */
  const external = [...html.matchAll(/<(script|link)\b([^>]*(?:src|href)="(https?:\/\/[^"]+)"[^>]*)>/g)]
    .filter(m => m[1] === 'script' || /rel="stylesheet"/.test(m[2]));
  for (const [, , attrs, url] of external) {
    if (/fonts\.googleapis/.test(url)) continue;
    if (!PINNED.test(url)) fail.push(`CDN not pinned to an exact version: ${url}`);
    if (!/integrity="sha(256|384|512)-/.test(attrs)) fail.push(`CDN without SRI integrity: ${url}`);
    else if (!/crossorigin="anonymous"/.test(attrs)) fail.push(`SRI without crossorigin="anonymous": ${url}`);
  }

  /* ---- panel, labels, unsaved ---- */
  const panel = has(/id="editor"/) ? 'builder' : has(/class="sidebar"/) ? 'map' : has(/class="controls"/) ? 'watermark' : null;
  if (panel) {
    const pc = idx('panel-collapse.js');
    const lastInline = scripts.map((a, i) => (/src=/.test(a) && !own(srcs[i]) ? -1 : i)).reduce((a, b) => Math.max(a, b), -1);
    if (pc < 0) fail.push('side panel without assets/js/panel-collapse.js');
    else if (pc < lastInline) fail.push('panel-collapse.js must load after the tool script');
    if (!local.includes('panel-collapse.css')) fail.push('side panel without assets/css/panel-collapse.css');
    else if (local[local.length - 1] !== 'panel-collapse.css') warn.push('panel-collapse.css should be the last stylesheet');
    if (panel !== 'watermark' && !/data-foot="none"/.test(bodyTag)) (panel === 'builder' ? fail : warn).push('full-height panel tool without <body data-foot="none"> (footer lands under the app)');
  }
  /* controls in markup, in template strings, or built with createElement */
  const controls = /<(input|select|textarea)\b|createElement\(\s*['"](input|select|textarea)['"]/.test(body + ownJs);
  if (controls && idx('field-labels.js') < 0)
    fail.push('form controls without assets/js/field-labels.js (captions not linked to controls)');
  if (/id="editor"/.test(html) && controls && idx('unsaved.js') < 0)
    warn.push('builder with typed fields but no unsaved.js (no "leave page?" warning)');

  /* ---- colour: tokens, not hex, in the tool's own <style> and stylesheet ---- */
  const style = ((head.match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).join('') + ownCss)
    .replace(/<\/?style[^>]*>/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const hex = [...new Set(style.match(/#[0-9a-fA-F]{3,8}\b/g) || [])].filter(h => !/^#f{3}(f{3})?$/i.test(h)); /* white is fine */
  if (hex.length) warn.push(`hex colours in <style> (use tokens): ${hex.slice(0, 6).join(' ')}${hex.length > 6 ? ' …' : ''}`);

  /* ---- builder shell ---- */
  if (/id="btnPrint"/.test(html) && !/id="btnPrint"[^>]*>[\s\S]{0,400}?Print \/ Save PDF/.test(html))
    warn.push('print button label differs from "Print / Save PDF"');

  /* ---- site wiring ---- */
  if (!NO_TILE.includes(slug) && !home.includes(`href="../../tools/${slug}/"`)) fail.push('not listed on the Tools page (workspace/tools/index.html)');
  if (!verify.includes(`'/tools/${slug}/'`)) fail.push('not in scripts/verify-local.js PAGES');
  if (!new RegExp(`'${slug}'`).test(interact.match(/const ALL = \[[\s\S]*?\];/)[0])) fail.push('not in scripts/interact-local.js ALL');

  failures += fail.length;
  console.log(`\n${slug}${fail.length + warn.length ? '' : '  ok'}`);
  fail.forEach(m => console.log('  FAIL ' + m));
  warn.forEach(m => console.log('  warn ' + m));
}

/* tools/index.html (the tools folder's own page) carries the same gate */
if (!process.argv[2]) {
  const idxHtml = read('tools/index.html').replace(/<!--[\s\S]*?-->/g, '');
  const idxHead = (idxHtml.match(/<head>([\s\S]*?)<\/head>/i) || [, ''])[1];
  const bad = [];
  if (!/^\s*<script src="(\.\.\/)+assets\/js\/supabase-config\.js"><\/script>\s*<script src="(\.\.\/)+assets\/js\/tool-gate\.js"><\/script>/.test(idxHead)) bad.push('first two lines of <head> must be supabase-config.js then tool-gate.js');
  if ((idxHtml.match(/<script[^>]+supabase-config\.js/g) || []).length > 1) bad.push('supabase-config.js is loaded more than once');
  failures += bad.length;
  console.log(`\ntools/index.html${bad.length ? '' : '  ok'}`);
  bad.forEach(m => console.log('  FAIL ' + m));
}

console.log(failures ? `\n${failures} failure(s)` : '\nall tools follow the conventions');
process.exit(failures ? 1 : 0);
