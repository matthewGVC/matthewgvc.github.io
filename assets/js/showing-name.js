/* ============================================================
   SHOWING NAME — how a showing is written on the shared calendar, said once (stage 10, decision 68).

     GVC_SHOWING_NAME.RULES     → the rules, as sentences
     GVC_SHOWING_NAME.EXAMPLES  → [{ name: the event's title, where: its Location }]

   "How we name and file" draws them as its last card (guide.js). Agents don't have that page (Matt, 2026-12-11), so the
   Calendar page says them too, folded away under the list: this file fills #showHow where a page has one.
   Loads in the browser (window.GVC_SHOWING_NAME) and in Node (require).
   ============================================================ */
(function (global) {
  'use strict';
  var PLACE = '400 E59 - 3H';
  var api = {
    RULES: [
      'The title is: your initials, " - Showing - ", the other agent\'s name, and their firm in parentheses.',
      'Location is our place\'s name, written as the workspace shows it, so the showing finds its listing.',
      'A canceled showing keeps its title, with CANCELED in front of it.',
      'Older events don\'t need renaming. The workspace only reads the calendar, and it never changes one.'
    ],
    EXAMPLES: [{ name: 'KC - Showing - Jane Smith (Compass)', where: PLACE }, { name: 'CANCELED KC - Showing - Jane Smith (Compass)', where: PLACE }]
  };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  global.GVC_SHOWING_NAME = api;
  var box = global.document.getElementById('showHow');
  if (!box) return;
  var el = function (tag, cls, text) { var n = global.document.createElement(tag); if (cls) n.className = cls; n.textContent = text; return n; };
  api.EXAMPLES.forEach(function (e) { var p = el('p', 'cal-how-ex', ''); p.appendChild(el('b', '', e.name)); p.appendChild(el('span', 'soft', 'Location: ' + e.where)); box.appendChild(p); });
  var ul = el('ul', 'cal-how-r', ''); api.RULES.forEach(function (r) { ul.appendChild(el('li', '', r)); }); box.appendChild(ul);
})(typeof window !== 'undefined' ? window : globalThis);
