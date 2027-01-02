/* ============================================================
   HELPER ↔ SUPABASE — the desktop helper's own connection to the database.

   The helper signs in as its own account (spec C5), so the database rules
   apply to it like anyone else and every change it makes is stamped
   "Desktop helper". Its email and password live in the helper's config
   (%USERPROFILE%\.gvc-helper\config.json: helperEmail, helperPassword),
   never in the repo. Without them, ready() is false and nothing runs.

     const db = createClient(cfg)            // cfg from loadConfig()
     await db.select('properties', { stage: 'Live' })
     await db.select('sync_runs', { kind: 'de' }, 'kind,started_at', { order: 'started_at.desc', limit: 1 })
         → just the newest rows, one request (order alone still reads every page);
           a match key like 'totals->>full' filters on a JSON field
     await db.insert('changes', [{ … }])
     await db.update('properties', { id }, { stage: 'Sold' }, { version: 4 })
         → throws ConflictError when someone else changed the row first
     await db.upsert('de_listings', rows, 'de_listing_id')
     await db.count('properties')
     await db.listBucket('property-photos')  → every file path, folders walked
     await db.download('property-photos', path) → Buffer
     await db.upload('covers', path, buffer, type)   → a new file (one already there is left as it is)
     await db.removeFiles('covers', [paths])         → only from the small-photo bucket, whose copies can be made again
     await db.rpc('save_piece_build', { p_request, … })  → the function's answer (its first row)
     await db.remove('piece_requests', { id })          → the rows deleted (never without a match)
     await db.select('calendar_events', {}, 'event_key', { where: ['starts_at=gt.2027-12-13T00:00:00.000Z'] })
     await db.remove('calendar_events', {}, { where: ['starts_at=gt.2027-12-13T00:00:00.000Z'] })
         → where: extra filters that aren't "equals", each '<column>=<gt|gte|lt|lte>.<value>' or '<column>=is.null'
     await db.select('asana_tasks', {}, 'gid,name', { where: ['name=ilike.12 %'], limit: 200 })
         → where also takes '<column>=ilike.<digits>%' or '<digits> %' (a street number, then anything), on a plain column or on
           core->>address, and nothing else: the value is digits, at most one space and one trailing %; or '% <digits> %', the number
           after a name or an emoji

   Everything in one running program shares one sign-in, renewed once for all of them, and the program ends that one sign-in as it
   closes (sign-out.js), however many jobs it ran. A job that finishes ends nothing: others may still be using it.

   Errors carry .status (404 = the table doesn't exist yet).
   ============================================================ */
'use strict';

class ConflictError extends Error {
  constructor(table) {
    super('Someone else changed this ' + table + ' row first, so it wasn\'t overwritten.');
    this.name = 'ConflictError';
  }
}

/* one holder for each account this program signs in as: { session, going }. A test's own fetch gets a holder of its own */
const holders = new Map();
function holderOf(base, cfg) {
  const id = JSON.stringify([base, cfg.publishableKey, cfg.helperEmail, cfg.helperPassword]);
  if (!holders.has(id)) {
    if (!holders.size) process.on('exit', signOutAll);
    holders.set(id, { base, key: cfg.publishableKey, session: null, going: null });
  }
  return holders.get(id);
}
/* A program that is closing can't wait for an answer of its own, so another one asks for it and this one waits, 6 seconds at most.
   The sign-in goes over its input, never on its command line. One that was stopped by force can't do this: its sign-in stays open. */
function signOutAll() {
  const ends = Array.from(holders.values()).filter(h => h.session).map(h => ({ base: h.base, key: h.key, access: h.session.access, refresh: h.session.refresh, over: Date.now() >= h.session.expires }));
  if (!ends.length) return;
  try { require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, 'sign-out.js')], { input: JSON.stringify(ends), stdio: ['pipe', 'ignore', 'ignore'], timeout: 6000, windowsHide: true }); }
  catch (e) { /* it closes all the same */ }
}

function createClient(cfg, opts) {
  const doFetch = (opts && opts.fetch) || globalThis.fetch;
  const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
  const held = (opts && opts.fetch) ? { session: null, going: null } : holderOf(base, cfg);

  function ready() { return !!(cfg.helperEmail && cfg.helperPassword && base && cfg.publishableKey); }

  async function token() {
    if (held.session && Date.now() < held.session.expires) return held.session.access;
    if (!ready()) throw new Error('No helper account yet: add helperEmail and helperPassword to the helper\'s config.');
    if (!held.going) held.going = signIn().finally(() => { held.going = null; });   // the jobs that ask meanwhile wait for the same one
    return held.going;
  }
  async function signIn() {
    const session = held.session;
    const body = session ? { refresh_token: session.refresh } : { email: cfg.helperEmail, password: cfg.helperPassword };
    const r = await doFetch(base + '/auth/v1/token?grant_type=' + (session ? 'refresh_token' : 'password'), {
      method: 'POST', headers: { apikey: cfg.publishableKey, 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    const j = await r.json();
    if (!r.ok || !j.access_token) {
      if (session) { held.session = null; return signIn(); }
      throw new Error('The helper account couldn\'t sign in (' + (j.error_description || j.msg || r.status) + ').');
    }
    held.session = { access: j.access_token, refresh: j.refresh_token, expires: Date.now() + Math.max(0, (j.expires_in || 3600) - 60) * 1000 };
    return held.session.access;
  }

  async function request(method, path, body, headers) {
    const t = await token();
    const r = await doFetch(base + path, {
      method,
      headers: Object.assign({ apikey: cfg.publishableKey, authorization: 'Bearer ' + t, 'content-type': 'application/json' }, headers || {}),
      body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body)
    });
    if (!r.ok) {
      let detail = '', code; try { const j = await r.json(); detail = j.message || ''; code = j.code; } catch (e) { /* no body */ }
      const e = new Error(method + ' ' + path.split('?')[0] + ' failed (' + r.status + ')' + (detail ? ': ' + detail : ''));
      e.status = r.status; e.code = code;
      throw e;
    }
    return r;
  }

  function query(match, extra, where) {
    const q = Object.keys(match || {}).map(k => encodeURIComponent(k) + '=eq.' + encodeURIComponent(match[k]));
    return q.concat(filters(where), extra || []).join('&');
  }
  /* opts.where: comparisons, and in.(a,b,…) over plain ids, so a typo can never widen a read or a delete into something else */
  function filters(where) { return filtersOf(where); }

  /* pages are read in key order: without an order, Postgres may hand rows back
     in a different order per page and a long read could skip or repeat rows */
  const KEY = { members: 'user_id', de_listings: 'de_listing_id', documents: 'property_id,pitch_id,tool', asana_tasks: 'gid', asana_people: 'gid',
    dev_budgets: 'dev_project_id', streeteasy: 'property_id', deal_sellers: 'property_id', sync_state: 'kind', lead_days: 'door_id,day', deal_points: 'key', job_video: 'property_id', asana_users: 'gid', buy_side_answers: 'task_gid', piece_ask_tasks: 'ask_id' };   // scripts/test-migrations.js fails on a table with no id that isn't here
  /* opts.keep: a table read again and again (the Asana sync, every half hour) is kept here, and only what changed is asked for. First
     each row's key and version (xmin: Postgres gives a row a new one at every write, whoever makes it), then the rows whose version is new;
     a key that has gone is a row that was deleted. So the answer is the table as it is now, at about a tenth of the traffic. A copy is
     thrown away after a day, or once a row comes back with other columns (adding one writes no row: restart the app after a migration). The backup never uses it. */
  const kept = new Map(), KEPT_MS = 24 * 3600 * 1000, KEPT_ASK = 50;
  async function selectKept(table, match, cols, opts) {
    const o = Object.assign({}, opts, { keep: false }), key = KEY[table] || 'id', what = cols || '*';
    const id = JSON.stringify([table, match || null, what, o.where || null]);
    let had = kept.get(id);
    if (had && Math.abs(Date.now() - had.at) > KEPT_MS) had = null;
    const open = r => { const v = r.xmin, row = Object.assign({}, r); delete row.xmin; return { v, row }; };
    const store = (rows, at) => { const m = new Map(rows.map(r => [String(r[key]), open(r)])); kept.set(id, { at, rows: m }); return m; };
    const out = m => Array.from(m.values(), x => structuredClone(x.row));   // a caller may change its rows, never the kept ones
    const whole = async () => out(store(await select(table, match, what + ',xmin', o), Date.now()));
    if (!had) return whole();
    const now = await select(table, match, key + ',xmin', o);
    const news = now.filter(r => { const h = had.rows.get(String(r[key])); return !h || h.v !== r.xmin; }).map(r => String(r[key]));
    if (news.length > 200 || news.length * 2 > now.length || news.some(k => !/^[A-Za-z0-9_-]+$/.test(k))) return whole();
    const got = new Map();
    for (let i = 0; i < news.length; i += KEPT_ASK) {
      (await select(table, match, what + ',xmin', { where: (o.where || []).concat(key + '=in.(' + news.slice(i, i + KEPT_ASK).join(',') + ')') }))
        .forEach(r => got.set(String(r[key]), open(r)));
    }
    const shape = r => Object.keys(r).sort().join(), one = had.rows.values().next().value, two = got.values().next().value;
    if (one && two && shape(one.row) !== shape(two.row)) return whole();   // a column came or went: the kept rows are the old shape
    const m = new Map(), fresh = new Set(news);
    now.forEach(r => { const k = String(r[key]), x = fresh.has(k) ? got.get(k) : had.rows.get(k); if (x) m.set(k, x); });   // deleted between the two reads: gone
    kept.set(id, { at: had.at, rows: m });
    return out(m);
  }

  let rowsRead = 0;   // rows this client has read with select(), for the daily usage line (helper/usage.js)
  async function select(table, match, cols, opts) {
    const o = opts || {}, key = KEY[table] || 'id';
    if (o.keep && !o.limit && !o.order && key.indexOf(',') === -1) return selectKept(table, match, cols, o);
    const order = 'order=' + (o.order ? o.order + ',' + key : key);
    if (o.limit) {
      const r = await request('GET', '/rest/v1/' + table + '?' + query(match, ['select=' + (cols || '*'), order, 'limit=' + o.limit], o.where));
      const got = await r.json();
      rowsRead += Array.isArray(got) ? got.length : 0;
      return got;
    }
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const r = await request('GET', '/rest/v1/' + table + '?' + query(match, ['select=' + (cols || '*'), order,
        'limit=1000', 'offset=' + offset], o.where));
      const page = await r.json();
      rows.push.apply(rows, page);
      rowsRead += page.length;
      if (page.length < 1000) return rows;
    }
  }

  async function insert(table, rows) {
    const r = await request('POST', '/rest/v1/' + table, [].concat(rows), { prefer: 'return=representation' });
    return r.json();
  }

  /* opts.quiet: nobody reads the rows back, so they aren't sent back */
  async function upsert(table, rows, onConflict, opts) {
    const quiet = !!(opts && opts.quiet);
    const r = await request('POST', '/rest/v1/' + table + '?on_conflict=' + encodeURIComponent(onConflict), [].concat(rows),
      { prefer: 'resolution=merge-duplicates,return=' + (quiet ? 'minimal' : 'representation') });
    return quiet ? [] : r.json();
  }

  async function update(table, match, patch, o) {
    const m = Object.assign({}, match);
    if (o && o.version !== undefined) m.version = o.version;
    const r = await request('PATCH', '/rest/v1/' + table + '?' + query(m), patch, { prefer: 'return=representation' });
    const rows = await r.json();
    if (o && o.version !== undefined && !rows.length) throw new ConflictError(table);
    return rows;
  }

  async function count(table) {
    const r = await request('HEAD', '/rest/v1/' + table + '?select=*', undefined, { prefer: 'count=exact' });
    const range = r.headers.get('content-range') || '';
    return Number(range.split('/')[1]);
  }

  async function listBucket(bucket, prefix) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const r = await request('POST', '/storage/v1/object/list/' + bucket, { prefix: prefix || '', limit: 1000, offset });
      const items = await r.json();
      for (const it of items) {
        const p = (prefix ? prefix + '/' : '') + it.name;
        if (it.id) out.push(p); else out.push.apply(out, await listBucket(bucket, p));
      }
      if (items.length < 1000) return out;
    }
  }

  async function download(bucket, path) {
    const r = await request('GET', '/storage/v1/object/' + bucket + '/' + path.split('/').map(encodeURIComponent).join('/'));
    return Buffer.from(await r.arrayBuffer());
  }

  /* a file into a bucket; the browser may keep it for a year, since a changed photo has another name */
  async function upload(bucket, path, body, type) {
    try { await request('POST', '/storage/v1/object/' + bucket + '/' + path.split('/').map(encodeURIComponent).join('/'), body, { 'content-type': type, 'cache-control': 'max-age=31536000' }); }
    catch (e) { if (e.status !== 409 && !/already exists/i.test(e.message)) throw e; }
  }

  async function removeFiles(bucket, paths) {
    if (bucket !== 'covers') throw new Error('The helper clears files from the small-photo bucket only.');
    for (let i = 0; i < paths.length; i += 100) await request('DELETE', '/storage/v1/object/' + bucket, { prefixes: paths.slice(i, i + 100) });
  }

  /* rows matching every key (0017: finished piece requests the helper clears) */
  async function remove(table, match, opts) {
    const where = (opts && opts.where) || [];
    if (!Object.keys(match || {}).length && !where.length) throw new Error('The helper never deletes a whole table.');
    const r = await request('DELETE', '/rest/v1/' + table + '?' + query(match, [], where), undefined, { prefer: 'return=representation' });
    return r.json();
  }

  /* a database function (0017: save_piece_build); its error message (e.g. 'conflict') is kept */
  async function rpc(name, args) {
    const r = await request('POST', '/rest/v1/rpc/' + name, args || {});
    const out = await r.json();
    return Array.isArray(out) ? out[0] : out;
  }

  /* true when the API refuses a whole schema by name, as it must `extensions` (0063: the web-calling add-on is kept away by that alone);
     false when it answers for it in any other way; no clear answer throws */
  async function schemaShut(name) {
    try { await request('GET', '/rest/v1/nothing_here', undefined, { 'accept-profile': name }); return false; }
    catch (e) { if (e.code === 'PGRST106') return true; if ((e.status === 404 || e.status === 403) && /^(PGRST|42)/.test(e.code || '')) return false; throw e; }
  }

  return { schemaShut, ready, rowsRead: () => rowsRead, select, insert, upsert, update, remove, count, listBucket, download, upload, removeFiles, rpc };
}

/* the where lines as they are sent; also what the tests' made-up databases check a read against */
function filtersOf(where) {
  return (where || []).map(w => {
    const i = /^([a-z_][a-z0-9_]*)=in\.\(([A-Za-z0-9_-]+(?:,[A-Za-z0-9_-]+)*)\)$/.exec(String(w));
    if (i) return i[1] + '=in.(' + i[2] + ')';
    if (/^[a-z_][a-z0-9_]*=is\.null$/.test(String(w))) return w;   // nothing in that column (near-check.js: a task with no page here)
    if (w === 'or=(field.neq.step,asked_by.not.is.null)') return w;   // what people asked for: it goes on while the app's own work waits (notices.js)
    // a name or an address that starts with these digits: the one pattern search, `<target>=ilike.<digits>[ ]%` (R6). The
    // target is a plain column or the one json path core->>address, and the value is only digits, at most one space, one
    // trailing % (sent as *), or the same number between spaces anywhere in it (`% 12 %`): nothing a person typed can widen it
    const l = /^(core->>address|[a-z_][a-z0-9_]*)=ilike\.([0-9]+ ?%|% [0-9]+ %)$/.exec(String(w));
    if (l) return encodeURIComponent(l[1]) + '=ilike.' + encodeURIComponent(l[2].replace(/%/g, '*'));
    const m = /^([a-z_][a-z0-9_]*)=(gt|gte|lt|lte)\.(.+)$/.exec(String(w));
    if (!m) throw new Error('Not a filter the helper knows: ' + w);
    return m[1] + '=' + m[2] + '.' + encodeURIComponent(m[3]);
  });
}
module.exports = { createClient, ConflictError, filtersOf };
