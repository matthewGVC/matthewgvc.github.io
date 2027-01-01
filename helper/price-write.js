/* ============================================================
   PRICE WRITE: the desktop app's half of a price change and a contract price. One row of asana_writes (field 'price', value { field, from, to,
   stage }, or field 'contract', value { from, to, stage }, left by ask_price) writes ONE number into ONE field of ONE Asana task, once, or says in
   one stored sentence why not. The rules and every sentence are assets/js/price-fix.js; helper/asana-write.js takes the row from its queue and is
   the only caller.
     - The switch is fix-write.json's markets, only while its `prices` is exactly true (as `names`). Its word goes to sync_state (kind
       'price-write'), which the page and ask_price need. No code makes the file.
     - Nothing is sent before everything has passed: not too old, the listing still linked and fit, the switch, then the task as Asana has it at that
       moment and again just before every try (lastLook): in its market's listings project, not a duplicate, a sale or a rental as the listing is,
       not complete (an asking price only: a sold one is ticked done), at the stage it was asked at, the field there, and holding what the person saw.
     - Then 30 a New York day (price-write-count.json, counted first), the people told (notices.js), ONE PUT of that one number, and the read back.
     - A row left half-done is never sent again: Asana is asked at the next start and at ten minutes.
   The record. An asking price: `asana.priceAsk` { field, from, to, at, elliman } on the listing, which the Errors page reads (match-check.js M3, M22),
   and a line in the listing's log only where the sync will write none (the page's price isn't Asana's, or doesn't change). A contract price:
   nothing anywhere but its own row, which only the owner, admins and that market's ops can read; the app's log holds no figure.
   ============================================================ */
'use strict';

const F = require('../assets/js/price-fix.js');
const FACTS = require('../assets/js/job-facts.js');
const MAP = require('../assets/js/asana-map.js');
const LINK = require('./asana/link.js');
const { findField, keptFields } = require('./asana/allow.js');
const AW = () => require('./asana-write.js');   // asked for when used: that file requires this one

const PRICE_DAILY = 30;            // prices in a New York day, over every market, both kinds
const OLD_READ = 50;               // the half-done rows looked at in a run
const KINDS = [F.ASKING, F.CONTRACT];
const STATE = { at: 0 };           // when the switch's word last went to sync_state
const TASK_READ = '?opt_fields=name,completed,memberships.project.gid,memberships.section.name,custom_fields.name,custom_fields.type,custom_fields.resource_subtype,custom_fields.display_value,custom_fields.number_value,custom_fields.enum_value.name';
const taskPath = gid => '/tasks/' + encodeURIComponent(gid) + TASK_READ;

/* a refusal: its reason is both the row's and the log's (none of them holds a figure) */
function stop(said, more) { return Object.assign(new Error(said), { said }, more || {}); }
const isContract = w => w.field === F.CONTRACT;
const nameOf = w => F.ASANA[isContract(w) ? 'contract' : w.value.field];
/* only ask_price's own shape: an older kind of 'price' row held a bare number */
function shaped(w) {
  const v = w.value;
  return !!v && typeof v === 'object' && Number.isInteger(v.to) && v.to >= F.LOW && v.to <= F.HIGH && (v.from === null || typeof v.from === 'number') && typeof v.stage === 'string' &&
    (isContract(w) ? !('field' in v) : v.field === 'current' || v.field === 'original');
}
const holds = (task, name) => { const f = findField(task && task.custom_fields, name); return f ? F.num(f.number_value) : undefined; };

/* an asking price has landed: what the Errors page needs to know, and the log's line where the sync will write none */
async function keepPrice(db, w, at, log) {
  const p = ((await db.select('properties', { id: w.property_id }, 'id,core,de,asana', { limit: 1 })) || [])[0];
  if (!p) return;
  const v = w.value, elliman = F.num((p.de || {}).price);
  await AW().storeWhy(db, p, asana => (String(asana.gid || '') === String(w.task_gid) ? Object.assign(asana, { priceAsk: { field: v.field, from: v.from, to: v.to, at: at.toISOString(), elliman } }) : asana), log, 'A price change could not be noted on the listing');
  if (v.field !== 'current') return;   // the sync's own line says an original price
  const core = p.core || {}, now = F.num(core.price), next = FACTS.applyFact(core.facts || {}, 'price', 'Asana', v.to).facts.price;
  if (now === null || F.num(next.value) !== now) return;   // the page's price follows, and the sync says so
  // it is Asana's, and already this one: the sync has said so (a half-done row, looked at later), unless Current was filled in with what Original already said
  if (next.source === 'Asana' && !(v.from === null && F.held(p, 'original') === v.to)) return;
  await db.insert('changes', [{ property_id: w.property_id, field: null, note: F.logNote(v.to, elliman), asked_by: w.asked_by || null, source: 'Helper' }]);
}
async function priceDone(db, w, at, wrote, log) {
  const hit = await db.update('asana_writes', { id: w.id, status: 'working' }, { status: 'done', done_at: at.toISOString(), error: null });
  if (!hit || !hit.length) return;
  if (isContract(w)) { try { log('contract price: done'); } catch (e) { /* never why it looks failed */ } return; }
  if (wrote) try { await keepPrice(db, w, at, log); } catch (e) { /* the price landed: a missing note is never why it looks failed */ }
}

/* a row left working (the app stopped part-way) is never sent again: Asana is asked on the first run after a start and at ten minutes */
async function finishHalfDonePrices(db, x) {
  let done = 0, failed = 0;
  for (const kind of KINDS) for (const w of (await db.select('asana_writes', { field: kind, status: 'working' }, '*', { order: 'asked_at.asc', limit: OLD_READ })) || []) {
    const old = tooOld(w, x.at);
    if (x.looked.has(w.id) && !old) continue;
    x.looked.add(w.id);
    let there = false;
    if (shaped(w)) try { there = holds(await x.call('GET', taskPath(w.task_gid)), nameOf(w)) === w.value.to; } catch (e) { /* no answer */ }
    if (there) {
      if (x.sent && !isContract(w)) x.sent(w);
      await priceDone(db, w, x.at, true, x.log || console.log); done++;
    } else if (old) {
      await db.update('asana_writes', { id: w.id, status: 'working' }, { status: 'failed', done_at: x.at.toISOString(), error: F.SAY.unsure }); failed++;
    }
  }
  return { done, failed };
}
const tooOld = (w, at) => { const t = Date.parse(w && w.asked_at); return !Number.isFinite(t) || at.getTime() - t > F.WAIT_MS; };

/* one price row, already claimed → { wrote } once Asana holds the price; throws a stop otherwise (`seen` on it when Asana holds another).
   x: { db, call (with who is asking), at, sw, listings, countFile } */
async function writePriceRow(w, x) {
  const S = F.SAY, gid = String(w.task_gid || ''), contract = isContract(w);
  if (tooOld(w, x.at)) throw stop(S.old);
  if (!shaped(w)) throw stop(S.wrong);
  const v = w.value, name = nameOf(w);
  const p = w.property_id ? ((await x.db.select('properties', { id: w.property_id }, 'id,market,kind,side,stage,dev_project_id,asana_gid,asana', { limit: 1 })) || [])[0] : null;
  if (!p || !gid || String(p.asana_gid || '') !== gid) throw stop(S.link);
  if (!x.sw.on || x.sw.markets.indexOf(p.market) === -1) throw stop(S.dark);
  if (p.stage !== v.stage) throw stop(S.moved);
  const project = x.listings[p.market], at = taskPath(gid);
  let field, now;
  // the task as it is at this moment, by the page's own rules: nothing the workspace read earlier is trusted for it
  const look = async () => {
    const task = await x.call('GET', at), inside = ((task && task.memberships) || []).find(m => m && m.project && String(m.project.gid) === String(project));
    if (!project || !inside) throw stop(S.link);
    if (LINK.isDuplicate(task.name)) throw stop(S.duplicate);
    if (task.completed && !contract) throw stop(S.complete);
    const fields = keptFields(task), section = String((inside.section && inside.section.name) || '');
    // the section and the status each name the stage it was asked at; one that names no stage we know leaves it to the other
    const said = [{ fields: { 'Listing Status': fields['Listing Status'] }, section: null }, { fields: {}, section }]
      .map(s => MAP.stageOf({ name: task.name, section: s.section, fields: Object.assign({ 'Sale/Rent': fields['Sale/Rent'] }, s.fields) }).stage).filter(Boolean);
    if (!said.length || said.some(s => s !== v.stage)) throw stop(S.moved);
    const live = Object.assign({}, p, { asana: Object.assign({}, p.asana, { gid, name: task.name, section, fields, gone: undefined }) });
    if (F.saleRent(live.asana) !== (p.kind === 'rental' ? 'rental' : 'sale')) throw stop(S.kind);
    field = findField(task.custom_fields, name);
    if (!field) throw stop(S.field);
    if (contract ? !F.fitsContract(live) : !F.fits(live).ok) throw stop(S.fit);
    if ((field.resource_subtype || field.type) !== 'number') throw stop(S.number);
    now = F.num(field.number_value);
    if (now === v.to) return true;
    // the field this stage changes may be the other one by now: Current was filled in, or emptied, since
    if (!contract && F.fieldFor(live) !== v.field) throw stop(S.changed);
    if (now !== v.from) throw stop(S.changed, { seen: { v: now } });
    return false;
  };
  if (await look()) return { wrote: false };

  const c = AW().readCount(x.countFile, x.at);
  if (c.bad) throw stop(S.count);
  if (c.n >= PRICE_DAILY) throw stop(S.cap);
  try { AW().writeCount(x.countFile, { day: c.day, n: c.n + 1 }); } catch (e) { throw stop(S.count); }
  const giveBack = () => { try { AW().writeCount(x.countFile, c); } catch (e) { /* the day has one fewer */ } };   // nothing was sent, so it isn't one of the day's
  let answer = null, lost = false;
  try {
    const put = await AW().lastLook(x.call, 'PUT', at, { data: { custom_fields: { [field.gid]: v.to } } }, look);
    if (put.there) { giveBack(); return { wrote: false }; }
    answer = put.data;
  } catch (e) { if (e.notSent) giveBack(); if (e.notSent || e.status >= 400 && e.status < 500) throw e; lost = true; }   // refused: nothing was written. Anything else may have landed, or may still
  if (holds(answer, name) === v.to) return { wrote: true };
  let back;
  try { back = await x.call('GET', at); } catch (e) { throw stop(S.maybe, { later: true }); }   // Asana isn't answering: the row stays half-done, and is looked up (never sent) on the next run and at ten minutes
  if (holds(back, name) === v.to) return { wrote: true };
  throw stop(!lost && holds(back, name) === v.from ? S.unsaved : S.maybe);
}

/* one waiting price row: claimed, written, marked → 'done' | 'failed' | null (someone else had it)
   x: writePriceRow's, and { clock, sent(w), log } */
async function runPriceRow(w, x) {
  const db = x.db, got = await db.update('asana_writes', { id: w.id, status: 'waiting' }, { status: 'working' });
  if (!got || !got.length) return null;
  const sent = () => { if (!isContract(w)) x.sent(w); };   // the sync never reads a contract price: nothing to read again
  let res = null;
  try {
    res = await writePriceRow(w, Object.assign({}, x, { at: x.clock() }));
    await priceDone(db, w, x.clock(), res.wrote, x.log);
    sent();
    return 'done';
  } catch (e) {
    sent();   // it may have landed, or a person changed it: read what Asana says now
    if (res || e && e.later) return 'failed';   // Asana has it and our own row could not be marked, or nobody could ask: it stays half-done, and the next run looks
    const said = e && e.said && Object.values(F.SAY).indexOf(e.said) !== -1 ? e.said : AW().fixReason(e);
    const patch = Object.assign({ status: 'failed', done_at: x.clock().toISOString(), error: said }, e && e.seen ? { seen: e.seen } : {});
    await db.update('asana_writes', { id: w.id }, patch).catch(() => db.update('asana_writes', { id: w.id }, patch)).catch(() => {});
    return 'failed';
  }
}

module.exports = { PRICE_DAILY, KINDS, STATE, finishHalfDonePrices, writePriceRow, runPriceRow };
