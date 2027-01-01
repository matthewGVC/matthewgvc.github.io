/* ============================================================
   DEALS FOR OUR BUYERS AND TENANTS: the words of one line (the Track record and an agent's Overview). Pure: no read, no page.

     GVC_CLIENT_DEALS.title(d)               '12 Example St, 4A'
     GVC_CLIENT_DEALS.line(d, o)             'Sampleton · In contract, signed Dec 1 · Closing Jan 15'
     GVC_CLIENT_DEALS.whose(d, o)            'Jo Sample' | 'Jo Sample, chosen here by James on Jan 2' | 'No agent we can match'
     GVC_CLIENT_DEALS.from(list, o)          'From Asana today' | 'From Asana on Dec 31' | ''
     GVC_CLIENT_DEALS.asana(d)               the task's address, or null

   d = a row the database gives for a deal under way (migration "client deals"); o = { today: '2027-01-02' (New York's), names: { id: name } }.
   A day is shown only when Asana has it. A client's name is never in a row.
   ============================================================ */
(function (global, make) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = make(require('./workspace-data.js'));
  else global.GVC_CLIENT_DEALS = make(global.GVC_WS);
})(typeof window !== 'undefined' ? window : globalThis, function (WS) {
  'use strict';
  function txt(v) { return v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim(); }
  function nyDay(at) {   // the day it is in New York
    var t = new Date(at); if (isNaN(t)) return '';
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
  }
  function say(on, today) { return on.slice(0, 4) === today.slice(0, 4) ? WS.fmtDayYear(on).replace(/, \d{4}$/, '') : WS.fmtDayYear(on); }   // the year only when it isn't New York's own (fmtDay goes by this device's clock)
  function title(d) { return [txt(d.address), txt(d.unit)].filter(Boolean).join(', '); }
  function line(d, o) {
    var signed = d.stage === 'In contract', on = signed ? d.signed_on : d.offer_on, stage = WS.stageWord(d.stage, d.kind), today = o.today;
    if (on && on <= today) stage += (signed && d.kind !== 'rental' ? ', signed ' : ' ') + say(on, today);   // "Lease signed Dec 1"
    var closing = d.closing_on ? (d.closing_on < today ? 'Closing was due ' : 'Closing ') + say(d.closing_on, today) : '';
    return [d.market === 'NYC' ? '' : txt(d.town), stage, closing].filter(Boolean).join(' \u00b7 ');
  }
  function whose(d, o) {
    var names = (d.agents || []).map(function (id) { return (o.names || {})[id]; }).filter(Boolean).join(' and ');
    if (!names) return 'No agent we can match';
    return names + (d.chosen_by ? ', chosen here by ' + txt(d.chosen_by) + (d.chosen_at ? ' on ' + say(nyDay(d.chosen_at), o.today) : '') : '');
  }
  function from(list, o) {
    var d = (list || []).map(function (x) { return x.built_at ? nyDay(x.built_at) : ''; }).filter(Boolean).sort()[0];
    return !d ? '' : d === o.today ? 'From Asana today' : 'From Asana on ' + say(d, o.today);
  }
  function asana(d) { return /^\d+$/.test(String(d.asana_gid || '')) ? 'https://app.asana.com/0/0/' + d.asana_gid : null; }
  return { title: title, line: line, whose: whose, from: from, asana: asana, nyDay: nyDay };
});
