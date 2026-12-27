/* ============================================================
   A private copy of the workspace, for trying it as a teammate with real rows and nothing at stake (stage 11c).

   The database is a local Postgres in memory (PGlite): every migration is run, then the rows of a backup folder
   (node helper/backup.js writes one) are loaded, so the real rules decide what each person reads and a save really
   saves, into a copy that is thrown away. The pages come from this checkout. Drive's folders are read from the G: drive
   on this PC (names and files, never changed). Nothing reaches the live database, Asana, Elliman or Google.

   The private tables (every table whose name starts deal_, and the sellers) are never read from the backup: the copy has
   made-up deals instead, so nobody using it sees a real client.

     const copy = await require('./audit-copy.js').make({ backup, cache });   // cache: a file to keep the built copy in
     const { ctx, page, events } = await copy.open(browser, 'katie', 'phone', '/workspace/');

   scripts/audit-tester.js drives it one step at a time for a tester; scripts/audit-sweep.js walks every page and link.
   ============================================================ */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { PGlite } = require('@electric-sql/pglite');

const ROOT = path.join(__dirname, '..');
const PRIVATE = /seller|^deal_/;
const DRIVES = process.env.DRIVES || 'G:\\Shared drives';
const D = 'gvcrealestateteam.com';

/* the people. Everyone without a members row yet signs in the way they will on the day: an invite, a Google sign-in, claim_member */
const WHO = {
  matt:     { email: 'matthew@' + D, name: 'Matt Bloomfield' },
  jonathan: { email: 'jonathan@' + D, name: 'Jonathan Conlon' },
  sydney:   { email: 'sydney@' + D, name: 'Sydney Manno' },
  james:    { email: 'james@' + D, name: 'James Huber' },
  ayuen:    { email: 'ayuen@' + D, name: 'Ayuen Gai' },
  karl:     { email: 'karl@' + D, name: 'Karl Brisard' },
  katie:    { email: 'katie@' + D, name: 'Katie Cook' },
  john:     { email: 'john@' + D, name: 'John Gasdaska' },
  gary:     { email: 'gary@' + D, name: 'Gary Kasparov', invite: { initials: 'GK', role: 'team', market: 'NYC', roster_id: 'gary-kasparov' } },
  marli:    { email: 'marli@' + D, name: 'Marli Silver', invite: { initials: 'MS', role: 'team', market: 'NJ', roster_id: 'marli-silver' } },
  george:   { email: 'george@' + D, name: 'George Putykewycz' },
  nicole:   { email: 'nicole@' + D, name: 'Nicole Melveney' },
  tj:       { email: 'tj@' + D, name: 'TJ Verdiglione' },
  tv:       { email: 'tv@' + D, name: 'The office TV' },
  stranger: { email: 'someone@example.com', name: 'Nobody on the team' }
};
const SIZES = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

const STUBS = `
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, email_confirmed_at timestamptz);
  create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit integer);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant select on auth.users to authenticated;
  grant all on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;
const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const id = s => '"' + String(s).replace(/"/g, '""') + '"';

/* ---------- build ---------- */
async function build(backup) {
  const db = new PGlite(), read = t => JSON.parse(fs.readFileSync(path.join(backup, t + '.json'), 'utf8'));
  await db.exec(STUBS);
  const backed = read('members'), users = {};
  const emailOf = m => m.role === 'helper' ? 'helper@' + D : m.role === 'shared' ? 'team@' + D : (Object.values(WHO).filter(w => w.name === m.name)[0] || {}).email || m.user_id + '@example.com';
  for (const m of backed) { users[emailOf(m)] = m.user_id; await db.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [m.user_id, emailOf(m)]); }
  for (const w of Object.values(WHO)) if (!users[w.email]) users[w.email] = (await db.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [w.email])).rows[0].id;
  for (const e in users) await db.query('insert into auth.identities (user_id, provider, email) values ($1, $2, $3)', [users[e], 'google', e]);
  const dir = path.join(ROOT, 'supabase', 'migrations');
  for (const f of fs.readdirSync(dir).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort()) {
    try { await db.exec(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { throw new Error('migration ' + f + ': ' + e.message); }
  }
  const tables = (await db.query("select table_name t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")).rows.map(r => r.t);
  const files = fs.readdirSync(backup).filter(f => /\.json$/.test(f) && f !== 'manifest.json').map(f => f.slice(0, -5)).filter(t => !PRIVATE.test(t) && tables.includes(t));
  await db.exec('set session_replication_role = replica');   // no triggers and no link checks while the rows go in as they were
  const loaded = {};
  for (const t of files) {
    const rows = read(t); if (!rows.length) { await db.exec('delete from public.' + id(t)); continue; }
    const gen = (await db.query("select column_name c, is_generated g, is_identity i from information_schema.columns where table_schema = 'public' and table_name = $1", [t])).rows;
    const cols = gen.filter(c => c.g !== 'ALWAYS' && c.c in rows[0]).map(c => id(c.c)).join(',');
    await db.exec('delete from public.' + id(t));
    for (let i = 0; i < rows.length; i += 500)
      await db.query('insert into public.' + id(t) + ' (' + cols + ') overriding system value select ' + cols + ' from json_populate_recordset(null::public.' + id(t) + ', $1::json)', [JSON.stringify(rows.slice(i, i + 500))]);
    loaded[t] = rows.length;
  }
  const seqs = (await db.query("select s.relname s, t.relname t, a.attname c from pg_class s join pg_depend d on d.objid = s.oid and d.deptype in ('a','i') join pg_class t on t.oid = d.refobjid join pg_attribute a on a.attrelid = t.oid and a.attnum = d.refobjsubid join pg_namespace n on n.oid = t.relnamespace where s.relkind = 'S' and n.nspname = 'public'")).rows;
  for (const s of seqs) await db.query('select setval(' + q('public.' + id(s.s)) + ', coalesce((select max(' + id(s.c) + ') from public.' + id(s.t) + '), 0) + 1, false)');
  await madeUpDeals(db);
  await db.exec('set session_replication_role = origin');
  for (const w of Object.values(WHO)) if (w.invite && !(await db.query('select 1 from public.invites where email = $1', [w.email])).rows.length)
    await db.query('insert into public.invites (email, name, initials, role, market, markets, roster_id) values ($1, $2, $3, $4, $5, $6, $7)', [w.email, w.name, w.invite.initials, w.invite.role, w.invite.market, [w.invite.market], w.invite.roster_id]);
  await db.query('insert into public.screen_logins (user_id) values ($1) on conflict do nothing', [users[WHO.tv.email]]).catch(async () => { throw new Error('screen_logins has another shape now'); });
  return { db, loaded, users };
}

/* made-up deals: every name, address and price here is invented */
async function madeUpDeals(db) {
  const K = (() => { try { return require('../assets/js/track-map.js'); } catch (e) { return null; } })();
  const rows = [], points = [];
  const S = [['NYC', 'Example', null, '10022', 40.758, -73.968, 'Katie Cook'], ['NYC', 'Sample', null, '10128', 40.782, -73.951, 'John Gasdaska'], ['NJ', 'Example', 'Red Bank', '07701', 40.347, -74.064, 'Marli Silver'], ['FL', 'Sample', 'Delray Beach', '33483', 26.461, -80.07, 'Nicole Melveney']];
  for (let i = 0; i < 96; i++) {
    const s = S[i % 4], year = 2026 - (i % 7), a = (10 + (i % 24) * 7) + ' ' + s[1] + (i % 3 ? ' St' : ' Ave'), contract = i % 31 === 30;
    rows.push({ market: s[0], state: contract ? 'contract' : 'closed', kind: i % 9 === 8 ? 'rental' : 'sale', side: contract ? 'buy' : ['list', 'buy', 'both'][i % 3], address: a, unit: i % 4 < 2 ? (i % 12 + 1) + 'ABCD'[i % 4] : null, town: s[2], zip: s[3],
      closed_on: contract ? null : year + '-' + String(i % 11 + 1).padStart(2, '0') + '-15', price: contract || i % 9 === 8 ? null : 400000 + i * 25000, agents: [s[6]] });
    const key = K && K.keyOf && K.keyOf(rows[rows.length - 1]);
    if (key && !contract && !points.some(p => p.key === key)) points.push({ key, market: s[0], lat: s[4] + (i % 5) * 0.004, lng: s[5] - (i % 6) * 0.003, zip: s[3] });
  }
  for (const r of rows) await db.query('insert into public.deal_closings (market, state, kind, side, address, unit, town, zip, closed_on, price, price_from, agents) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [r.market, r.state, r.kind, r.side, r.address, r.unit, r.town, r.zip, r.closed_on, r.price, r.price == null ? null : 'list', r.agents]);
  for (const p of points) await db.query("insert into public.deal_points (key, market, status, lat, lng, zip, source) values ($1,$2,'placed',$3,$4,$5,$6)", [p.key, p.market, p.lat, p.lng, p.zip, p.market === 'NYC' ? 'geosearch' : 'census']);
}

/* ---------- the database's web address, as the pages use it ---------- */
function pathSql(k, t) {
  const m = k.split(/(->>|->)/); let s = (t ? t + '.' : '') + id(m[0]);
  for (let i = 1; i < m.length; i += 2) s += m[i] + (/^-?\d+$/.test(m[i + 1]) ? m[i + 1] : q(m[i + 1]));
  return s;
}
function splitTop(s) { const out = []; let d = 0, cur = '', inq = false; for (const c of s) { if (c === '"') inq = !inq; if (!inq && c === '(') d++; if (!inq && c === ')') d--; if (c === ',' && !d && !inq) { out.push(cur); cur = ''; } else cur += c; } if (cur) out.push(cur); return out; }
const unq = s => /^".*"$/.test(s) ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s;
function cond(col, expr) {
  let not = '';
  if (/^not\./.test(expr)) { not = 'not '; expr = expr.slice(4); }
  const i = expr.indexOf('.'), op = expr.slice(0, i), v = expr.slice(i + 1), c = pathSql(col);
  const two = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
  let s;
  if (two[op]) s = c + ' ' + two[op] + ' ' + q(unq(v));
  else if (op === 'in') { const xs = splitTop(v.replace(/^\(|\)$/g, '')).map(x => q(unq(x))); s = xs.length ? c + ' in (' + xs.join(',') + ')' : 'false'; }
  else if (op === 'is') s = c + ' is ' + ({ null: 'null', true: 'true', false: 'false' }[v] || (() => { throw new Error('is.' + v); })());
  else if (op === 'like' || op === 'ilike') s = c + ' ' + op + ' ' + q(v.replace(/\*/g, '%'));
  else if (op === 'cs' || op === 'cd') s = c + (op === 'cs' ? ' @> ' : ' <@ ') + q(v);
  else if (op === 'ov') s = c + ' && ' + q(v);
  else throw new Error('filter not understood: ' + col + '=' + expr);
  return not + '(' + s + ')';
}
function group(word, body) {
  return '(' + splitTop(body.replace(/^\(|\)$/g, '')).map(p => {
    let m = /^(not\.)?(or|and)(\(.*\))$/.exec(p); if (m) return (m[1] ? 'not ' : '') + group(m[2], m[3]);
    m = /^((?:[^.]|\.(?![a-z]+\.))+?)\.(.*)$/.exec(p); return cond(m[1], m[2]);
  }).join(' ' + word + ' ') + ')';
}

class Copy {
  constructor(o) { Object.assign(this, o); this.lock = Promise.resolve(); this.ids = new Map(); this.paths = new Map(); }
  one(fn) { const run = this.lock.then(fn); this.lock = run.catch(() => {}); return run; }
  as(uid, fn) {
    return this.one(async () => {
      await this.db.exec('begin');
      try {
        await this.db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || '']);
        await this.db.exec('set local role ' + (uid ? 'authenticated' : 'anon'));
        const r = await fn(this.db); await this.db.exec('commit'); return r;
      } catch (e) { await this.db.exec('rollback'); throw e; }
    });
  }
  async shape() {
    if (this.fk) return;
    this.fk = (await this.one(() => this.db.query("select c.conrelid::regclass::text t, a.attname c, c.confrelid::regclass::text r, b.attname rc from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1] where c.contype = 'f' and array_length(c.conkey, 1) = 1"))).rows.map(r => ({ t: r.t.replace('public.', ''), c: r.c, r: r.r.replace('public.', ''), rc: r.rc }));
    this.fns = {};
    for (const f of (await this.one(() => this.db.query("select p.proname n, p.proargnames a, p.proretset s, (select array_agg(format_type(x, null) order by o) from unnest(p.proargtypes) with ordinality u(x, o)) t, format_type(p.prorettype, null) r from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'"))).rows) this.fns[f.n] = f;
  }
  select(t, sel) {
    return splitTop(sel || '*').map(p => {
      const em = /^(?:([a-z_]+):)?([a-z_]+)(?:![a-z_]+)?\((.*)\)$/.exec(p);
      if (em) {
        const down = this.fk.filter(f => f.t === t && f.r === em[2])[0], up = this.fk.filter(f => f.t === em[2] && f.r === t)[0], as = id(em[1] || em[2]);
        if (down) return '(select row_to_json(e) from (select ' + this.select(em[2], em[3]) + ' from public.' + id(em[2]) + ' x where x.' + id(down.rc) + ' = public.' + id(t) + '.' + id(down.c) + ') e) as ' + as;
        if (up) return "(select coalesce(json_agg(e), '[]') from (select " + this.select(em[2], em[3]) + ' from public.' + id(em[2]) + ' x where x.' + id(up.c) + ' = public.' + id(t) + '.' + id(up.rc) + ') e) as ' + as;
        throw new Error('no link between ' + t + ' and ' + em[2]);
      }
      if (p === '*') return '*';
      const m = /^(?:([A-Za-z_][\w]*):)?([^:]+)(?:::(\w+))?$/.exec(p), parts = m[2].split(/->>|->/);
      return pathSql(m[2]) + (m[3] ? '::' + m[3] : '') + ' as ' + id(m[1] || parts[parts.length - 1]);
    }).join(', ');
  }
  async rest(uid, method, url, headers, body) {
    await this.shape();
    const u = new URL(url), seg = u.pathname.split('/rest/v1/')[1].split('/'), P = [...u.searchParams], prefer = headers.prefer || '';
    let sel = '*', order = '', limit = 1000, offset = 0; const where = [], conflict = u.searchParams.get('on_conflict');
    const fn = seg[0] === 'rpc' ? this.fns[seg[1]] : null;
    if (seg[0] === 'rpc' && !fn) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.' + seg[1] } };
    for (const [k, v] of P) {
      if (k === 'select') sel = v; else if (k === 'limit') limit = Math.min(1000, +v); else if (k === 'offset') offset = +v;
      else if (k === 'order') order = ' order by ' + splitTop(v).map(o => { const m = /^(.*?)((?:\.(?:asc|desc|nullsfirst|nullslast))*)$/.exec(o); return pathSql(m[1]) + (/\.desc/.test(m[2]) ? ' desc' : '') + (/nullsfirst/.test(m[2]) ? ' nulls first' : /nullslast/.test(m[2]) ? ' nulls last' : ''); }).join(', ');
      else if (k === 'on_conflict' || k === 'columns') continue;
      else if (k === 'or' || k === 'and') where.push(group(k, v)); else if (!fn || fn.s) where.push(cond(k, v));
    }
    const W = where.length ? ' where ' + where.join(' and ') : '', L = order + ' limit ' + limit + ' offset ' + offset;
    const data = body ? JSON.parse(body) : null;
    try {
      if (fn) {
        const args = Object.keys(data || {}).map(k => {
          const i = (fn.a || []).indexOf(k), t = (fn.t || [])[i]; if (i < 0) throw Object.assign(new Error('no argument ' + k + ' on ' + seg[1]), { code: 'PGRST202' });
          const v = data[k];
          const lit = v === null ? 'null' : /^jsonb?$/.test(t) ? q(JSON.stringify(v)) : /\[\]$/.test(t) ? (Array.isArray(v) ? 'array[' + v.map(x => x === null ? 'null' : q(x)).join(',') + ']' : q(v)) : q(typeof v === 'object' ? JSON.stringify(v) : v);
          return id(k) + ' := ' + lit + '::' + t;
        }).join(', ');
        const call = 'public.' + id(seg[1]) + '(' + args + ')';
        const r = await this.as(uid, db => db.query(fn.s ? "select coalesce(json_agg(t), '[]') j from (select * from " + call + ' t' + W + L + ') t' : 'select to_json(' + call + ') j'));
        return fn.r === 'void' ? { status: 204, body: null } : { status: 200, body: r.rows[0].j };
      }
      const t = seg[0], T = 'public.' + id(t);
      if (t === 'sync_state') await this.one(() => this.db.exec("update public.sync_state set checked_at = now() where ok"));   // the desktop app's switches stay as fresh as they are on the day
      const cols = this.select(t, sel);
      if (method === 'GET' || method === 'HEAD') {
        const r = await this.as(uid, db => db.query("select coalesce(json_agg(t), '[]') j from (select " + cols + ' from ' + T + W + L + ') t'));
        return { status: 200, body: r.rows[0].j, range: offset + '-' + (offset + r.rows[0].j.length - 1) + '/*' };
      }
      const back = /return=representation/.test(prefer), ret = back ? ' returning *' : '';
      let sql, args = [];
      if (method === 'POST') {
        const list = Array.isArray(data) ? data : [data], ks = [...new Set(list.flatMap(r => Object.keys(r)))], kc = ks.map(id).join(',');
        const oc = /merge-duplicates/.test(prefer) ? ' on conflict (' + (conflict ? conflict.split(',').map(id).join(',') : 'id') + ') do update set ' + ks.map(k => id(k) + ' = excluded.' + id(k)).join(', ') : /ignore-duplicates/.test(prefer) ? ' on conflict do nothing' : '';
        sql = 'insert into ' + T + ' (' + kc + ') select ' + kc + ' from json_populate_recordset(null::' + T + ', $1::json)' + oc + ret; args = [JSON.stringify(list)];
      } else if (method === 'PATCH') {
        const ks = Object.keys(data); sql = 'update ' + T + ' set ' + ks.map(k => id(k) + ' = (select ' + id(k) + ' from json_populate_record(null::' + T + ', $1::json))').join(', ') + W + ret; args = [JSON.stringify(data)];
      } else if (method === 'DELETE') sql = 'delete from ' + T + W + ret;
      const r = await this.as(uid, async db => { const x = await db.query(sql, args); return back ? { rows: JSON.parse(JSON.stringify(x.rows)) } : { n: x.affectedRows }; });
      return { status: method === 'POST' ? 201 : back ? 200 : 204, body: back ? r.rows : null, wrote: method + ' ' + t };
    } catch (e) {
      const c = e.code || '', st = c === '42501' ? (uid ? 403 : 401) : c === '23505' ? 409 : c === '23503' ? 409 : c === '42P01' || c === 'PGRST202' ? 404 : 400;
      return { status: st, body: { code: c, message: e.message, details: null, hint: e.hint || null } };
    }
  }
  /* Google Drive, from the G: drive: names and files, read only */
  gid(rel) { if (!this.paths.has(rel)) { const g = 'copy' + (this.ids.size + 1); this.ids.set(g, rel); this.paths.set(rel, g); } return this.paths.get(rel); }
  meta(rel) { const f = path.join(DRIVES, rel), s = fs.statSync(f), parent = rel.split('/').slice(0, -1).join('/'); return { id: this.gid(rel), name: path.basename(rel), mimeType: s.isDirectory() ? 'application/vnd.google-apps.folder' : 'application/octet-stream', size: s.isDirectory() ? undefined : String(s.size), modifiedTime: s.mtime.toISOString(), driveId: this.gid(rel.split('/')[0]), parents: parent ? [this.gid(parent)] : [] }; }
  drive(url) {
    const u = new URL(url), p = u.pathname.replace('/drive/v3', '');
    if (p === '/drives') return { json: { drives: fs.readdirSync(DRIVES, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== 'South Street Development Docs').map(d => ({ id: this.gid(d.name), name: d.name })) } };
    const one = /^\/(files|drives)\/(.+)$/.exec(p);
    if (one) {
      const rel = this.ids.get(decodeURIComponent(one[2])); if (!rel) return { status: 404, json: { error: { message: 'File not found' } } };
      if (u.searchParams.get('alt') === 'media') { const f = path.join(DRIVES, rel); return { file: f }; }
      return { json: one[1] === 'drives' ? { name: rel } : this.meta(rel) };
    }
    const m = /'([^']+)' in parents/.exec(u.searchParams.get('q') || ''), rel = m && this.ids.get(m[1]); if (!rel) return { json: { files: [] } };
    return { json: { files: fs.readdirSync(path.join(DRIVES, rel)).filter(n => n !== 'desktop.ini').map(n => { try { return this.meta(rel + '/' + n); } catch (e) { return null; } }).filter(Boolean) } };
  }
  photo(rel) { for (const d of this.photoDirs) { const f = path.join(d, 'files', rel); if (fs.existsSync(f)) return f; } return null; }

  /* one person's browser on the copy. events: what happened that a person would notice (a tab opened, a print window) or an auditor would (errors, refused reads, saves) */
  async open(browser, who, size, at, o) {
    o = o || {};
    const w = WHO[who], uid = w && this.users[w.email], events = [], say = (kind, text) => events.push({ kind, text });
    const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: size === 'phone' ? 2 : 1, isMobile: size === 'phone', hasTouch: size === 'phone', acceptDownloads: true, locale: 'en-US', timezoneId: 'America/New_York' });
    await ctx.addInitScript(a => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false });   // the pages treat this browser as a person's
      if (location.origin !== a.base) return;
      if (a.signed && !localStorage.getItem('gvc.props.session') && !sessionStorage.getItem('copy.out')) localStorage.setItem('gvc.props.session', JSON.stringify({ access_token: 'copy', refresh_token: 'copy', expires_at: Date.now() + 1e10 }));
      if (!a.tour) localStorage.setItem('gvc.walk.off', '1');
      window.print = () => { window.__copyPrint && window.__copyPrint(); };
    }, { base: this.base, signed: !!uid && !o.first, tour: !!o.tour });
    await ctx.route('**/*', async r => {
      const rq = r.request(), url = rq.url(), h = rq.headers(), json = (s, b, hd) => r.fulfill({ status: s, headers: Object.assign({ 'content-type': 'application/json', 'access-control-allow-origin': '*' }, hd), body: b == null ? '' : JSON.stringify(b) });
      try {
        if (url.startsWith(this.base + '/') || /^(data|blob|about):/.test(url)) return r.continue();
        if (rq.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
        const su = /^https:\/\/[a-z]+\.supabase\.co(\/.*)$/.exec(url);
        if (su) {
          if (su[1].startsWith('/rest/v1/')) {
            const a = await this.rest(uid, rq.method(), url, h, rq.postData());
            const nm = url.split('/rest/v1/')[1].split('?')[0];
            if (a.status >= 400) say('refused', rq.method() + ' ' + nm + ' ' + a.status + ' ' + (a.body || {}).message);
            else if (rq.method() !== 'GET') say('saved', rq.method() + ' ' + nm);
            return json(a.status, a.body, a.range ? { 'content-range': a.range } : {});
          }
          if (su[1].startsWith('/auth/v1/user')) return uid ? json(200, { id: uid, email: w.email }) : json(401, { msg: 'no session' });
          if (su[1].startsWith('/auth/v1/token')) return json(200, { access_token: 'copy', refresh_token: 'copy', expires_in: 1e6 });
          if (su[1].startsWith('/functions/v1/drive-token')) return json(200, { access_token: 'copy', expires_in: 3600 });
          if (su[1].startsWith('/storage/v1/object/sign/')) {
            if (rq.method() === 'POST') return json(200, (JSON.parse(rq.postData() || '{}').paths || []).map(p => ({ path: p, signedURL: '/object/sign/property-photos/' + p + '?token=copy' })));
            const f = this.photo(decodeURIComponent(su[1].split('/property-photos/')[1].split('?')[0])); return f ? r.fulfill({ path: f, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 404 });
          }
          say('note', 'not in the copy: ' + rq.method() + ' ' + su[1].split('?')[0]); return json(200, {});
        }
        if (url.startsWith('https://www.googleapis.com/drive/v3')) { const a = this.drive(url); return a.file ? r.fulfill({ path: a.file, headers: { 'access-control-allow-origin': '*' } }) : json(a.status || 200, a.json); }
        if (/localhost:47610|127\.0\.0\.1:47610/.test(url)) return r.abort();
        if (rq.isNavigationRequest()) {
          const g = /\/(?:file\/d|folders)\/([^/?]+)/.exec(url), rel = g && this.ids.get(decodeURIComponent(g[1])), u = new URL(url);
          const what = rel ? 'Google Drive: ' + rel : u.hostname + (o.links ? u.pathname + u.search : '');
          say('outside', what);
          return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Outside</title><body style="font:18px system-ui;padding:40px"><p>This would open <b>' + what.replace(/</g, '&lt;') + '</b>, outside the workspace.</p>' });
        }
        if (rq.method() === 'GET' && ['image', 'font', 'stylesheet', 'media', 'script'].includes(rq.resourceType()) && !/streeteasy/i.test(url)) return r.continue();
        say('note', 'stopped a call outside: ' + rq.method() + ' ' + new URL(url).hostname); return r.abort();
      } catch (e) { say('copy fault', url.split('?')[0].slice(-60) + ': ' + e.message.split('\n')[0]); try { return json(500, { message: 'copy: ' + e.message }); } catch (x) { /* the page has gone */ } }
    });
    const watch = p => {
      p.on('pageerror', e => say('page error', e.message.slice(0, 300)));
      p.on('console', m => { if (m.type() === 'error') say('console', m.text().slice(0, 200)); });
      p.on('dialog', d => { say('dialog', d.message()); d.accept().catch(() => {}); });
      p.on('download', d => say('download', d.suggestedFilename()));
    };
    await ctx.exposeBinding('__copyPrint', () => say('print', 'The print window opened.'));
    ctx.on('page', watch);
    const page = await ctx.newPage();
    if (uid && who !== 'tv' && who !== 'stranger' && !o.first) await this.as(uid, db => db.query('select public.claim_member()')).catch(() => {});   // o.first: their very first sign-in
    // back from Google, as a first sign-in is: the trip's mark is remembered first (property-library.js)
    if (o.first && uid) await page.addInitScript(() => { try { if (/[?&]signin=copy\b/.test(location.search)) localStorage.setItem('gvc.signin.ask.copy', String(Date.now())); } catch (e) { /* not this page */ } });
    if (at) await this.goto(page, o.first && uid ? at + (at.indexOf('?') === -1 ? '?' : '&') + 'signin=copy#access_token=copy&refresh_token=copy&expires_in=1000000' : at);
    return { ctx, page, events };
  }
  async goto(page, at) { await page.goto(this.base + at, { waitUntil: 'load' }); await this.settle(page); }
  async settle(page) { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400); }
  async fresh() { const n = new Copy(Object.assign({}, this, { db: new PGlite({ loadDataDir: this.dump }), fk: null })); await n.db.waitReady; return n; }   // the same rows again, untouched by anyone's saves
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4', '.pdf': 'application/pdf' };
/* the pages, answered the way GitHub Pages does: a folder's index, a slash added, the site's own 404 */
function serve(port) {
  return new Promise((ok, no) => {
    const s = http.createServer((rq, rs) => {
      const u = new URL(rq.url, 'http://x'), p = decodeURIComponent(u.pathname); let f = path.join(ROOT, p);
      if (path.relative(ROOT, f).startsWith('..') || /^\/(exports|docs|helper|\.git|scripts|supabase)\b/.test(p)) f = path.join(ROOT, 'nothing');
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) { if (!p.endsWith('/')) { rs.writeHead(301, { location: p + '/' + u.search }); return rs.end(); } f = path.join(f, 'index.html'); }
      const there = fs.existsSync(f); if (!there) f = path.join(ROOT, '404.html');
      rs.writeHead(there ? 200 : 404, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(rs);
    });
    s.on('error', no); s.listen(port, '127.0.0.1', () => ok(s));
  });
}

async function make(o) {
  const port = o.port || 8140, stamp = path.basename(o.backup);
  let db, users, loaded, dump;
  const known = o.cache && fs.existsSync(o.cache + '.json') && JSON.parse(fs.readFileSync(o.cache + '.json', 'utf8'));
  if (known && known.backup === stamp) { dump = new Blob([fs.readFileSync(o.cache)]); db = new PGlite({ loadDataDir: dump }); await db.waitReady; users = known.users; loaded = known.loaded; }
  else {
    ({ db, users, loaded } = await build(o.backup)); dump = await db.dumpDataDir('none');
    if (o.cache) { fs.writeFileSync(o.cache, Buffer.from(await dump.arrayBuffer())); fs.writeFileSync(o.cache + '.json', JSON.stringify({ backup: stamp, users, loaded })); }
  }
  const server = o.serve === false ? null : await serve(port);
  return new Copy({ db, users, loaded, dump, server, base: 'http://localhost:' + port, photoDirs: o.photoDirs || [o.backup] });
}
module.exports = { make, WHO, SIZES, serve, ROOT };
