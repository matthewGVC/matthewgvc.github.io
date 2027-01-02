/* ============================================================
   THE SUBJECT AND THE INBOX LINE OF THE TEAM'S SUNDAY EMAIL, as short sentences (stage 13). Pure.

     news(name, says, from?, base?) → ['5 Wren St moved to Active', 'Its price also changed']: a home's news for the last 7 days (its lines from since.js
                          and changed.js, a list, which stand under the home's name in the email) as sentences. The first names the home and is the
                          subject's. from 1 leaves that one out, and the next names the home instead: what the inbox line adds to the subject.
                          Words no rule here knows are still said, after a colon
     counts(c)          → the subject's other parts, in the order they matter: ['2 homes are ready to make', ...]; c holds only numbers
     line(says, name)   → 'Your week: 1 date is coming up, the price for 5 Wren St changed'
     ask(key, row, n, base?) → the inbox line's words for the first row of a group in "Needs you"
   ============================================================ */
'use strict';
const SHOW = require('../../assets/js/showings.js');

const low = t => /^(Just|Asana|Asana's|Elliman|Drive|Point Person|Property Type)\b/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1);
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
/* "12 Sample Ct, Rumson", a street name two towns share, is "12 Sample Ct in Rumson" in a sentence. base: the name without its town (changed.js ownNames), so a unit after a comma is never read as a town */
const place = (n, base) => base && n.indexOf(base + ', ') === 0 ? base + ' in ' + n.slice(base.length + 2) : String(n);
/* "showsheet, brochure and Map" → "a new showsheet, brochure and map"; signage takes no "a", so it goes last */
function pieces(t) {
  const l = t.split(/, | and /).map(x => /^(Seller Package|Map|Signage)$/.test(x) ? x.toLowerCase() : x).sort((a, b) => (a === 'signage') - (b === 'signage'));
  return (l[0] === 'signage' ? '' : 'a ') + 'new ' + (l.length < 2 ? l[0] : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
}
const piece = t => /^(Seller Package|Map|Signage|Showsheet|Brochure)$/.test(t) ? t.toLowerCase() : t;   // "Just Listed postcard" keeps its name

/* one sentence for each form. w.it: '5 Wren St'; w.the('price'): 'The price for 5 Wren St'; w.at: ' at 5 Wren St'. Once the home is named: 'It',
   'Its price' and nothing. No form has a possessive of the name, which goes wrong on "12 Sample Ct in Rumson", nor a verb that hangs on a step's
   own name ("Renders is") */
const FORMS = [
  [/^New on the board$/, w => w.it + ' is new on the board'],
  [/^Finished$/, w => w.it + ' is finished'],
  [/^Moved to Off market(?: · (.+))?$/, (w, m) => w.it + ' is off the market' + (!m[1] ? '' : m[1] === 'for now' ? ' for now' : ' (' + m[1] + ')')],
  [/^Moved to (.+)$/, (w, m) => w.it + ' moved to ' + m[1]],
  [/^Ticked off (\d+) milestones?$/, (w, m) => m[1] + (m[1] === '1' ? ' milestone was' : ' milestones were') + ' ticked off' + w.at],
  [/^Ticked off (.+)$/, (w, m) => w.it + ' has ' + m[1] + ' ticked off'],
  [/^(Price|Rent) changed$/, (w, m) => w.the(low(m[1])) + ' changed'],
  [/^(Price|Rent) set$/, (w, m) => w.the(low(m[1])) + ' was set'],
  [/^New agents$/, w => w.it + ' has new agents'],
  [/^New completion date$/, w => w.it + ' has a new completion date'],
  [/^Completion date set$/, w => w.the('completion date') + ' was set'],
  [/^Details updated$/, w => w.the('details') + ' were updated'],
  [/^(\d+) (date|detail)s? (changed|updated)$/, (w, m) => m[1] + ' ' + m[2] + (m[1] === '1' ? ' was ' : 's were ') + m[3] + w.at],
  [/^New piece ready$/, w => 'A new piece is ready' + w.at],
  [/^(\d+) new pieces ready$/, (w, m) => m[1] + ' new pieces are ready' + w.at],
  [/^Expected to list (.+)$/, (w, m) => w.it + ' is ' + (/ \(was /.test(m[1]) ? 'now ' : '') + 'expected to list ' + m[1]],
  [/^Exclusive now ends (.+)$/, (w, m) => w.the('exclusive') + ' now ends ' + m[1]],
  [/^Contract signed (.+)$/, (w, m) => w.the('contract') + ' was signed ' + m[1]],
  [/^(Listing date|Contract closing|Board package|Board interview|Board approval) (?!date taken out$)(.+)$/, (w, m) => w.the(low(m[1])) + ' is ' + (/ \(was /.test(m[2]) ? 'now ' : '') + m[2]],
  [/^Exclusive's end date taken out$/, w => w.the('exclusive') + ' has no end date now'],
  [/^(.+ date) taken out$/, (w, m) => w.the(low(m[1])) + ' was taken out'],
  [/^(.+) out of date( \(.+\))$/, (w, m) => w.the(piece(m[1])) + ' is out of date' + m[2]],
  [/^New (.+)$/, (w, m) => w.it + ' has ' + pieces(m[1])]
];

const of = name => ({ it: name, the: x => 'The ' + x + ' for ' + name, at: ' at ' + name });
const LATER = { it: 'It', the: x => 'Its ' + x, at: '' };
function one(text, w, name, base) {
  for (const [is, say] of FORMS) { const m = is.exec(text); if (m) return say(w, m); }
  // one home of a development: "House 2: Expected to list Apr 1". A house on its own can have its development's name, or begin with it
  const h = /^(.+?): (.+)$/.exec(text);
  if (!h || !FORMS.slice(0, -1).some(f => f[0].test(h[2]))) return null;
  return one(h[2], of(h[1] === (base || name) ? name : h[1].indexOf(base || name) === 0 ? h[1] : h[1] + w.at), name, base);
}
/* since.js says several things in one line, "Moved to In contract, price and agents also changed, 2 new pieces ready": each is a part of its own */
function parts(text) {
  const out = []; let t = text, m;
  if ((m = /^(.+), (new piece ready|\d+ new pieces ready)$/.exec(t))) { out.unshift({ form: cap(m[2]) }); t = m[1]; }
  if ((m = /^(.+?), ((?:(?:price|rent|agents|dates|details|a date|the completion date|\d+ dates?|\d+ details?)(?:, | and |(?= also changed$)))+) also changed$/.exec(t))) { out.unshift({ also: m[2] }); t = m[1]; }
  if ((m = /^(Moved to .+?), (.+) ticked off$/.exec(t))) { out.unshift({ form: 'Ticked off ' + m[2] }); t = m[1]; }
  return [{ form: t }].concat(out);
}
function news(name0, says, from, base) {
  const name = place(name0, base);
  return [].concat.apply([], says.filter(Boolean).map(parts)).slice(from || 0).map((p, i) => {
    const w = i ? LATER : of(name);
    if (p.also) return (/^(a date|\d)/.test(p.also) ? cap(p.also) + w.at : w.the(p.also.replace(/\bthe completion date\b/, 'completion date'))) + ' also changed';
    return one(p.form, w, name, base) || (i ? cap(p.form) : name + ': ' + low(p.form));
  });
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
  exclusive: x => 'The exclusive for ' + x.name + ' ' + x.side, closing: x => x.name + ' ' + x.side.replace('was due', 'was due to close'), undated: x => x.name + ' has no closing date',
  feedback: x => x.name + ' needs showing feedback', steps: x => x.name + ' has ' + x.late + ' building step' + (x.late === 1 ? '' : 's') + ' past due',
  open: (x, n) => x.name + (n > 1 ? ' and ' + (n - 1) + ' more are' : ' is') + ' still open in Asana',
  fix: x => x.name + ' has details to fix: ' + low(x.text), ready: x => x.name + ' is ready to make',
  sure: x => x.name + ' may be off the market: ' + low(x.why), wait: x => x.name + ' is waiting: ' + low(x.why)
};
const ask = (key, row, n, base) => ASK[key](Object.assign({}, row, { name: place(row.name, base) }), n);

/* the whole subject: two or so sentences in one line, so "The price for ..." and "A new piece ..." start small; a home called
   "The Arc" keeps its capital (name: the home the last of them is about) */
const line = (says, name) => 'Your week: ' + says.map(t => name && t.indexOf(name) === 0 ? t : t.replace(/^(The|A) /, x => x.toLowerCase())).join(', ');

module.exports = { line, place, news, counts, updates, open, jobs, ask, ASK, low };
