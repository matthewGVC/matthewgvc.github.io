/* ============================================================
   JOB PAGE: what opens in place (a marketing piece, "All dates", "All facts", the agents).

     GVC_JP.fold.is(key, def)            is it open? def is used until a person opens or shuts it
     GVC_JP.fold.set(key, open)          open or shut it, on the page as well when it is drawn
     GVC_JP.fold.attrs(key, def)         the attributes of its button (any number of buttons may share a key)
     GVC_JP.held.wait(card) / came(card) a card that is drawn late, once its own data is read: back() holds the note until it has come
     GVC_JP.held.of(el) / back(note)     where the focus is, and back to the same control after a redraw took it away (else to its card)
     GVC_JP.fold.panel(key, html, def, extra)   the part that opens; extra: more attributes, already escaped

   One listener on the document, so a redraw never has to wire it again, and what is open stays open across a redraw.
   It is kept for this visit only; a whole card's fold is ws-collapse.js's. localStorage gvc.collapse.all = 'open' opens
   everything here too (the page tests).
   ============================================================ */
(function (global) {
  'use strict';
  var JP = global.GVC_JP = global.GVC_JP || {}, doc = global.document, state = {}, all = false;
  try { all = global.localStorage.getItem('gvc.collapse.all') === 'open'; } catch (e) { /* private window: the defaults */ }

  function is(key, def) { return key in state ? state[key] : all || !!def; }
  function attrs(key, def) { return ' data-fold="' + key + '" aria-controls="fold-' + key + '" aria-expanded="' + is(key, def) + '"'; }
  function panel(key, html, def, extra) { return '<div id="fold-' + key + '"' + (extra || '') + (is(key, def) ? '' : ' hidden') + '>' + html + '</div>'; }
  function set(key, open) {
    state[key] = !!open;
    var p = doc.getElementById('fold-' + key);
    if (p) p.hidden = !open;
    [].forEach.call(doc.querySelectorAll('[data-fold="' + key + '"]'), function (b) { b.setAttribute('aria-expanded', open ? 'true' : 'false'); });
  }
  doc.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-fold]');
    if (b) set(b.dataset.fold, b.getAttribute('aria-expanded') !== 'true');
  });

  /* ---------- focus ----------
     A redraw replaces the control a person is on. of() notes which one it is (its id, else the data attribute that names it, else a link's address) and its card;
     back() returns to it, and to the place in a box being typed in, else to the card's own button or title. It never takes the focus from something that holds it. */
  function of(el) {
    if (!el || !el.closest || el === doc.body) return null;
    var sel = el.id ? '#' + CSS.escape(el.id) : '', card = el.closest('.card[id]');
    if (!sel) [].some.call(el.attributes, function (a) { if (/^data-/.test(a.name) && a.value) sel = '[' + a.name + '="' + CSS.escape(a.value) + '"]'; return !!sel; });
    if (!sel && el.tagName === 'A' && el.getAttribute('href')) sel = 'a[href="' + CSS.escape(el.getAttribute('href')) + '"]';
    if (!sel) [].some.call(el.attributes, function (a) { if (/^data-/.test(a.name)) sel = el.tagName + '[' + a.name + ']'; return !!sel; });   // a Cancel, named by a bare attribute
    var all = sel ? [].slice.call((card || doc).querySelectorAll(sel)) : [];
    return { sel: sel, card: card ? card.id : '', el: el, n: all.indexOf(el), of: all.length };
  }
  var waits = '', late = null;
  function wait(card) { waits = card; late = null; }
  function came(card) { if (waits !== card) return; var note = late; waits = ''; late = null; back(note); }
  function back(note) {
    var on = doc.activeElement;
    if (!note || (on && on !== doc.body)) return;
    var card = note.card && doc.getElementById(note.card);
    if (!card && note.card && note.card === waits) { late = note; return; }
    var can = function (e) { return e && !e.disabled && e.getClientRects().length ? e : null; };
    var all = note.sel ? (card || doc).querySelectorAll(note.sel) : [];
    var same = can(all[all.length === note.of && note.n > 0 ? note.n : 0]),   // two that share a name: the same one of them
      to = same || can(card && card.querySelector('.cz-btn')) || can(card ? card.querySelector('h2') : doc.querySelector('#moreMenu > summary'));
    if (!to) return;
    if (to.tagName === 'H2' && !to.hasAttribute('tabindex')) to.setAttribute('tabindex', '-1');
    to.focus({ preventScroll: true });
    var was = note.el; try { if (same && was && was !== to && to.value === was.value && typeof was.selectionStart === 'number') to.setSelectionRange(was.selectionStart, was.selectionEnd); } catch (e) { /* a box with no place in its text */ }
  }

  JP.held = { of: of, back: back, wait: wait, came: came };
  JP.fold = { all: all, is: is, set: set, attrs: attrs, panel: panel };
})(window);
