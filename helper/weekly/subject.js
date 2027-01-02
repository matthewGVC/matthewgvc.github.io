/* ============================================================
   THE SUBJECT AND THE INBOX LINE OF THE TEAM'S SUNDAY EMAIL, as short sentences (stage 13). Pure.

     news(name, text)   → ['5 Wren St moved to Active', 'Its price also changed']: a home's news for the last 7 days (the words of since.js and
                          changed.js, which stand under the home's name in the email) as sentences. The first names the home and is the subject's;
                          the rest follow it in the inbox line. Words no rule here knows are still said, after a colon
     counts(c)          → the subject's other parts, in the order they matter: ['2 homes are ready to make', ...]; c holds only numbers
     ask(key, row, n)   → the inbox line's words for the first row of a group in "Needs you"
   ============================================================ */
'use strict';
const SHOW = require('../../assets/js/showings.js');

const low = t => /^(Just|Asana's|Elliman) /.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1);
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const plural = t => / and |^\d+ (?!milestone\b)/.test(t);
const piece = t => t.replace(/\b(Seller Package|Map|Signage)\b/g, x => x.toLowerCase());
const a = t => /^signage\b/.test(t) ? '' : 'a ';   // "a new showsheet", "new signage"

/* one sentence for each form, said of w: { it: '5 Wren St', its: '5 Wren St\'s', at: ' at 5 Wren St' }, or It, Its and nothing once the home is named */
const FORMS = [
  [/^New on the board$/, w => w.it + ' is new on the board'],
  [/^Finished$/, w => w.it + ' is finished'],
  [/^Moved to (.+)$/, (w, m) => w.it + ' moved to ' + m[1]],
  [/^Ticked off (.+)$/, (w, m) => m[1] + (plural(m[1]) ? ' are' : ' is') + ' ticked off' + w.at],
  [/^(Price|Rent) changed$/, (w, m) => w.its + ' ' + low(m[1]) + ' changed'],
  [/^(Price|Rent) set$/, (w, m) => w.its + ' ' + low(m[1]) + ' was set'],
  [/^New agents$/, w => w.it + ' has new agents'],
  [/^New completion date$/, w => w.it + ' has a new completion date'],
  [/^Completion date set$/, w => w.its + ' completion date was set'],
  [/^Details updated$/, w => w.its + ' details were updated'],
  [/^(\d+) (date|detail)s? (changed|updated)$/, (w, m) => m[1] + ' ' + m[2] + (m[1] === '1' ? ' was ' : 's were ') + m[3] + w.at],
  [/^New piece ready$/, w => 'A new piece is ready' + w.at],
  [/^(\d+) new pieces ready$/, (w, m) => m[1] + ' new pieces are ready' + w.at],
  [/^Expected to list (.+)$/, (w, m) => w.it + ' is ' + (/ \(was /.test(m[1]) ? 'now ' : '') + 'expected to list ' + m[1]],
  [/^Exclusive now ends (.+)$/, (w, m) => w.its + ' exclusive now ends ' + m[1]],
  [/^Contract signed (.+)$/, (w, m) => w.its + ' contract was signed ' + m[1]],
  [/^(Listing date|Contract closing|Board package|Board interview|Board approval) (?!date taken out$)(.+)$/, (w, m) => w.its + ' ' + low(m[1]) + ' is ' + (/ \(was /.test(m[2]) ? 'now ' : '') + m[2]],
  [/^Exclusive's end date taken out$/, w => w.its + ' exclusive has no end date now'],
  [/^(.+ date) taken out$/, (w, m) => w.its + ' ' + low(m[1]) + ' was taken out'],
  [/^(.+) out of date( \(.+\))$/, (w, m) => w.its + ' ' + piece(low1(m[1])) + ' is out of date' + m[2]],
  [/^New (.+)$/, (w, m) => { const p = piece(m[1]); return w.it + ' has ' + a(p) + 'new ' + p; }]
];
function low1(t) { return /^(Showsheet|Brochure)$/.test(t) ? t.toLowerCase() : t; }   // "Just Listed postcard" keeps its name

const of = name => ({ it: name, its: name + '\'s', at: ' at ' + name });
const LATER = { it: 'It', its: 'Its', at: '' };
function one(text, w) {
  for (const [is, say] of FORMS) { const m = is.exec(text); if (m) return say(w, m); }
  // one home of a development: "House 2: Expected to list Apr 1"
  const h = /^([^:]+): (.+)$/.exec(text), said = h && FORMS.slice(0, -1).some(f => f[0].test(h[2]));
  if (said) return one(h[2], of(h[1] + w.at));
  return null;
}
/* since.js says several things in one line, "Moved to In contract, price and agents also changed, 2 new pieces ready": each is a part of its own */
function parts(text) {
  const out = []; let t = text, m;
  if ((m = /^(.+), (new piece ready|\d+ new pieces ready)$/.exec(t))) { out.unshift({ form: cap(m[2]) }); t = m[1]; }
  if ((m = /^(.+?), ((?:(?:price|rent|agents|dates|details|a date|the completion date|\d+ dates?|\d+ details?)(?:, | and |(?= also changed$)))+) also changed$/.exec(t))) { out.unshift({ also: m[2] }); t = m[1]; }
  if ((m = /^(Moved to .+?), (.+) ticked off$/.exec(t))) { out.unshift({ form: 'Ticked off ' + m[2] }); t = m[1]; }
  return [{ form: t }].concat(out);
}
function news(name, text) {
  const out = [];
  String(text || '').split(/\. (?=[A-Z\d])/).filter(Boolean).forEach(line => parts(line).forEach(p => {
    const w = out.length ? LATER : of(name);
    if (p.also) { out.push(/^(a date|\d)/.test(p.also) ? cap(p.also) + ' also changed' : 'Its ' + p.also.replace(/\bthe completion date\b/, 'completion date') + ' also changed'); return; }
    out.push(one(p.form, w) || (out.length ? cap(p.form) : name + ': ' + low(p.form)));
  }));
  return out;
}

const is = (n, one1, many1) => n ? n + ' ' + (n === 1 ? one1 : many1) : '';
/* making, blocked, ending, ended, closing, shown, steps, ahead: how many of each. What is nought isn't said */
function counts(c) {
  return [is(c.making, 'home is ready to make', 'homes are ready to make'), is(c.blocked, 'home is waiting', 'homes are waiting'),
    c.ending && c.ended ? is(c.ending, 'exclusive is ending', 'exclusives are ending') + ' and ' + c.ended + (c.ended === 1 ? ' has ended' : ' have ended')
      : is(c.ending, 'exclusive is ending', 'exclusives are ending') || is(c.ended, 'exclusive has ended', 'exclusives have ended'),
    is(c.closing, 'closing needs confirming', 'closings need confirming'), c.shown ? SHOW.waitingLine(c.shown) : '',
    is(c.steps, 'development is behind', 'developments are behind'), is(c.ahead, 'date is coming up', 'dates are coming up')].filter(Boolean);
}
const updates = n => is(n, 'update came in', 'updates came in'), open = n => is(n, 'task is still open in Asana', 'tasks are still open in Asana'), jobs = n => n + (n === 1 ? ' job is open' : ' jobs are open');

const ASK = {
  exclusive: x => x.name + '\'s exclusive ' + x.side, closing: x => x.name + ' ' + x.side.replace('was due', 'was due to close'), undated: x => x.name + ' has no closing date',
  feedback: x => x.name + ' needs showing feedback', steps: x => x.name + ' has ' + x.late + ' building step' + (x.late === 1 ? '' : 's') + ' past due',
  open: (x, n) => is(n, 'sold or rented home is still open in Asana', 'sold or rented homes are still open in Asana'),
  fix: x => x.name + ' has details to fix: ' + low(x.text), ready: x => x.name + ' is ready to make',
  sure: x => x.name + ' may be off the market: ' + low(x.then || x.text), wait: x => x.name + ' is waiting: ' + low(x.then || x.text)
};
const ask = (key, row, n) => ASK[key](row, n);

module.exports = { news, counts, updates, open, jobs, ask, ASK, low };
