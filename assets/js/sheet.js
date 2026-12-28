/* ============================================================
   SHEET: what slides up from the bottom of a phone (assets/css/workspace-phone.css draws it).

     GVC_SHEET.open({ title, html | node, onClose })   → the dialog. A native one: focus stays in it, Escape closes it, and focus goes back.
     GVC_SHEET.dress(el, close, title)   gives a panel the page already has (the account menu, the search, the sync rows) its title, its
                                         Close button and the drag. On a computer that top is not drawn, and the panel is as it was.

   It closes by its Close button, a tap outside, Escape, or a drag down. A drag follows the finger and may be taken back.
   ============================================================ */
(function (global) {
  'use strict';
  var doc = global.document, still = function () { return global.matchMedia('(prefers-reduced-motion: reduce)').matches; };

  function topOf(title, close) {
    var t = doc.createElement('div'); t.className = 'sh-top ph-only';
    t.innerHTML = '<i class="sh-grab" aria-hidden="true"></i><b></b><button type="button" class="sh-x" aria-label="Close"><i class="ph ph-x" aria-hidden="true"></i></button>';
    t.querySelector('b').textContent = title || '';
    t.querySelector('.sh-x').addEventListener('click', function (e) { e.stopPropagation(); close(); });
    return t;
  }

  /* dragged by its top: down with the finger, a little give upwards; let go past a third of it, or with a flick, and it closes */
  function drag(handle, el, close) {
    var y0 = null, at = [], dy = 0;
    handle.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button') || (e.button && e.pointerType === 'mouse')) return;
      y0 = e.clientY; dy = 0; at = [[e.timeStamp, e.clientY]]; handle.setPointerCapture(e.pointerId); el.style.animation = 'none'; el.style.transition = 'none';
    });
    handle.addEventListener('pointermove', function (e) {
      if (y0 === null) return;
      dy = e.clientY - y0; if (dy < 0) dy = -Math.pow(-dy, .7);
      at.push([e.timeStamp, e.clientY]); if (at.length > 5) at.shift();
      el.style.transform = 'translateY(' + dy + 'px)';
    });
    var end = function (e) {
      if (y0 === null) return;
      y0 = null;
      var a = at[0], b = at[at.length - 1], v = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;   // px a millisecond
      el.style.transition = '';
      if (e.type === 'pointerup' && (dy > el.offsetHeight / 3 || (v > .5 && dy > 12))) leave(el, close); else { el.style.transform = ''; }
    };
    handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', end);
  }

  /* out the way it came in, then closed. Something that never finishes moving closes all the same */
  function leave(el, close) {
    if (still() || global.innerWidth > 720) { close(); return; }
    var done = false, go = function () { if (done) return; done = true; el.style.transform = ''; close(); };
    el.addEventListener('transitionend', go, { once: true }); setTimeout(go, 320);
    el.style.animation = 'none'; el.style.transform = el.style.transform || 'translateY(0)'; void el.offsetHeight; el.style.transform = 'translateY(100%)';
  }

  function dress(el, close, title) {
    var old = el.querySelector(':scope > .sh-top'), was = el.previousElementSibling; if (old) old.remove();
    el.parentNode.querySelectorAll(':scope > .sh-dim').forEach(function (d) { if (d !== was) d.remove(); });
    if (!was || !was.classList.contains('sh-dim')) { was = doc.createElement('div'); was.className = 'sh-dim'; el.parentNode.insertBefore(was, el); }   // the dark behind it, which also takes the tap outside
    el.style.animation = ''; el.style.transform = '';
    var t = topOf(title, close); el.insertBefore(t, el.firstChild); drag(t, el, close);
  }

  function open(o) {
    var d = doc.createElement('dialog'), box = doc.createElement('div'); d.className = 'sheet'; box.className = 'sh-b';
    var shut = function () { if (d.open) d.close(); }, t = topOf(o.title, function () { leave(d, shut); });
    d.setAttribute('aria-label', o.title || '');
    if (o.node) box.appendChild(o.node); else box.innerHTML = o.html || '';
    d.append(t, box); doc.body.appendChild(d);
    d.addEventListener('click', function (e) { if (e.target === d) leave(d, shut); });   // the dark around it
    d.addEventListener('cancel', function (e) { e.preventDefault(); leave(d, shut); });
    d.addEventListener('close', function () { d.remove(); if (o.onClose) o.onClose(); });
    drag(t, d, shut); d.showModal();
    return d;
  }

  global.GVC_SHEET = { open: open, dress: dress };
})(window);
