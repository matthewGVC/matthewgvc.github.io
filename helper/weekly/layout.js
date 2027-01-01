/* ============================================================
   THE LOOK of the weekly emails, everybody's (stage 13, redesigned 2026-12-27). A navy band, one large line that says the week, then two
   grounds: white for what needs somebody, paper for what is only worth knowing. The most pressing home leads with its photo.
   Tables and inline styles, so Gmail, Outlook and Apple Mail lay it out the same; the one <style> block only fits it to a phone.
   Sky, cyan and the mark stay legible when a mail app turns the colours round for dark mode. Pure.

     page({ subject, preview, title, day, kicker, figures, sections, foot, site, photos }) → { html, images }
       images   the pictures the page uses, [{ cid, type, data }], for the message to carry (helper/mail/gmail.js)
       photos   photos.js's map, or none: every part stands without a picture
       figures  [{ n, label }] the row of numbers under the title
       sections { title, note, groups, rows, html, more, white }
         groups [{ title, say, go, rows, over, list, plain }] a thing to do: how to settle it, one button (go: { text, href }), the homes.
                 list: names, and whose, two abreast; plain: never lead with the large photo
         rows   [{ name, href, side, text, then, items, below, photo, hot, act }]
                 side: the date that matters; hot: within the week; text: whose it is, or with below what is to do; then: what comes first;
                 items: [{ name, href, text }] a list of links in one row; photo: a key into photos; act: { text, href } the row's own step
         html   a section's body drawn by its own code (weekly-report.js), with the helpers below
         more   { text, href } the line at a section's foot
   ============================================================ */
'use strict';

/* the GVC colours and the site's soft ink, rule, link and danger, written out because an email can't read tokens */
const C = { navy: '#00273A', sky: '#53C7DC', cyan: '#00A1C4', paper: '#EFEDE8', paper2: '#E7E4DC', white: '#FFFFFF', soft: '#33525F', rule: '#D3D4D0', link: '#0B7A95', danger: '#8C3A2B' };
const SERIF = "Georgia,'Times New Roman',serif", SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const T = '<table role="presentation" border="0" cellpadding="0" cellspacing="0" ', GAP = 28;

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/* a date never breaks across two lines */
const keep = s => esc(s).replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})\b(?:, (\d{4})\b)?/g, (m, mon, d, y) => mon + '&nbsp;' + d + (y ? ',&nbsp;' + y : ''))
  .replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b(?: (\d{4}))?/g, (m, d, mon, y) => d + '&nbsp;' + mon + (y ? '&nbsp;' + y : ''));   // the day first is still written by changed.js
const cap = t => String(t).charAt(0).toUpperCase() + String(t).slice(1);
const whole = n => String(n).length < 20 ? 'white-space:nowrap;' : '';   // an address stays on one line

/* a home's name opens its page, and looks as if it does */
const link = (name, href, size) => href ? '<a href="' + esc(href) + '" style="' + whole(name) + 'color:' + C.navy + ';font-weight:bold;' + (size ? 'font-size:' + size + 'px;' : '') + 'text-decoration:underline;text-decoration-color:' + C.cyan + ';text-underline-offset:3px">' + esc(name) + '</a>'
  : '<b style="color:' + C.navy + '">' + esc(name) + '</b>';
const quiet = (text, href) => '<a href="' + esc(href) + '" style="color:' + C.link + ';font-weight:bold;text-decoration:none">' + esc(text) + '&nbsp;&rsaquo;</a>';
const button = go => T + 'class="full" style="margin-top:22px"><tr><td align="center" bgcolor="' + C.navy + '" style="background:' + C.navy + ';mso-padding-alt:16px 26px"><a href="' + esc(go.href) +
  '" style="display:block;padding:16px 26px;font:bold 15px/1.1 ' + SANS + ';color:' + C.white + ';text-decoration:none">' + esc(go.text) + '</a></td></tr></table>';
const h2 = (title, note) => T + 'width="100%"><tr><td valign="bottom"><h2 style="margin:0;font:normal 25px/1.25 ' + SERIF + ';color:' + C.navy + '">' + esc(title) + '</h2></td>' +
  (note ? '<td valign="bottom" align="right" style="padding-left:12px;font:14px/1.7 ' + SANS + ';color:' + C.soft + '">' + esc(note) + '</td>' : '') + '</tr></table>';

function page(o) {
  const photos = o.photos || new Map(), images = [], used = {};
  /* a picture goes in the message once, however often the page shows it */
  const src = (key, size, type) => {
    const p = photos.get(key), id = key + '|' + size;
    if (!p || !p[size]) return '';
    if (!used[id]) { used[id] = size + (images.length + 1) + '@gvc'; images.push({ cid: used[id], type: type || 'image/jpeg', data: p[size] }); }
    return 'cid:' + used[id];
  };
  const names = r => r.items.map(i => link(i.name, i.href) + (i.text ? ' <span style="color:' + C.soft + '">(' + keep(i.text) + ')</span>' : '')).join(', ');

  function row(r, first, white, lead, single) {
    const wide = lead && src(r.photo, 'wide'), thumb = !wide && white && src(r.photo, 'thumb');
    const side = r.side ? r.hot ? '<span style="background:' + C.cyan + ';color:' + C.navy + ';font-weight:bold;padding:3px 8px">' + keep(cap(r.side)) + '</span>' : '<b style="color:' + C.navy + '">' + keep(cap(r.side)) + '</b>' : '';
    const own = r.text && !r.below ? '<span style="color:' + C.soft + '">' + keep(r.text) + '</span>' : '';
    const lines = [r.name ? link(r.name, r.href, white ? 17 : 0) : '', [side, own].filter(Boolean).join('&nbsp; '), r.items ? names(r) : '',
      r.text && r.below ? '<span style="color:' + C.navy + '">' + keep(r.text) + '</span>' : '', r.then ? keep(r.then) : '', r.act && !single ? quiet(r.act.text, r.act.href) : ''].filter(Boolean);
    const line = first ? '' : 'border-top:1px solid ' + C.rule + ';', pad = 'padding:' + (first ? 0 : white ? 16 : 11) + 'px 0 ' + (white ? 16 : 11) + 'px';
    const words = 'font:15px/1.55 ' + SANS + ';color:' + C.soft;
    return (wide ? '<tr><td colspan="2" style="padding:0 0 14px"><a href="' + esc(r.href) + '"><img class="wide" src="' + wide + '" width="544" height="363" alt="' + esc(r.name) + '" style="display:block;width:100%;max-width:544px;height:auto;border:0;background:' + C.paper2 + ';font:bold 17px/1.4 ' + SANS + ';color:' + C.navy + '"></a></td></tr>' : '') +
      '<tr>' + (thumb ? '<td width="105" valign="top" style="' + line + pad + '"><a href="' + esc(r.href) + '"><img src="' + thumb + '" width="105" height="70" alt="" style="display:block;border:0;background:' + C.paper2 + '"></a></td><td valign="top" style="' + line + pad + ' 16px;' + words + '">'
        : '<td colspan="2" valign="top" style="' + line + pad + ';' + words + '">') + lines.join('<br>') + '</td></tr>';
  }
  const table = (rows, white, lead) => T + 'width="100%">' + rows.map((r, i) => row(r, !i, white, lead && !i, white && rows.length === 1)).join('') + '</table>';

  /* two abreast: nothing to read but which, and whose */
  const pairs = rows => T + 'width="100%">' + rows.map((r, i) => i % 2 ? '' : '<tr>' + [r, rows[i + 1]].map(x => '<td width="50%" valign="top" style="padding:7px 10px 7px 0;font:15px/1.5 ' + SANS + '">' + (x ? link(x.name, x.href) + (x.text ? '<br><span style="color:' + C.soft + '">' + esc(x.text) + '</span>' : '') : '&nbsp;') + '</td>').join('') + '</tr>').join('') + '</table>';

  let led = false;
  function group(g, i) {
    const lead = !led && !g.plain && g.rows.length > 0 && !g.list; led = led || lead;
    const go = g.go || (g.rows.length === 1 && !g.over && g.rows[0].act);
    return (i ? '<div style="height:34px;font-size:0;line-height:0">&nbsp;</div><div style="height:1px;background:' + C.navy + ';font-size:0;line-height:0">&nbsp;</div><div style="height:28px;font-size:0;line-height:0">&nbsp;</div>' : '') +
      h2(g.title, g.rows.length + (g.over || 0) > 2 ? g.rows.length + (g.over || 0) : '') + (g.say ? '<p style="margin:6px 0 0;font:15px/1.55 ' + SANS + ';color:' + C.soft + '">' + esc(g.say) + '</p>' : '') +
      (g.rows.length ? '<div style="height:18px;font-size:0;line-height:0">&nbsp;</div>' + (g.list ? pairs(g.rows) : table(g.rows, true, lead)) : '') +
      (g.over ? '<p style="margin:8px 0 0;font:15px/1.5 ' + SANS + ';color:' + C.soft + '">and ' + g.over + ' more</p>' : '') + (go ? button(go) : '');
  }
  function section(s) {
    if (!s || !((s.rows || []).length || (s.groups || []).length || s.html)) return '';
    const more = s.more ? '<p style="margin:12px 0 0;font:15px/1.5 ' + SANS + '">' + quiet(s.more.text, s.more.href) + '</p>' : '';
    if ((s.groups || []).length) return '<tr><td class="pad" bgcolor="' + C.white + '" style="background:' + C.white + ';padding:34px ' + GAP + 'px 38px">' + s.groups.map(group).join('') +
      ((s.rows || []).length ? '<div style="height:26px;font-size:0;line-height:0">&nbsp;</div>' + table(s.rows, false) : '') + more + '</td></tr>';
    return '<tr><td class="pad" style="padding:36px ' + GAP + 'px 0">' + h2(s.title, s.note) + '<div style="height:12px;font-size:0;line-height:0">&nbsp;</div>' +
      (s.html || table(s.rows, false)) + more + '</td></tr>';
  }

  const mark = src('logo', 'mark', 'image/png');
  const figures = (o.figures || []).length ? T + 'width="100%" style="margin-top:26px"><tr>' + o.figures.map(f => '<td width="' + Math.floor(100 / o.figures.length) + '%" valign="top" style="border-top:2px solid ' + C.cyan + ';padding:10px 8px 0 0"><div style="font:bold 30px/1.1 ' + SANS + ';color:' + C.navy + '">' + esc(f.n) +
    '</div><div style="padding-top:4px;font:14px/1.35 ' + SANS + ';color:' + C.soft + '">' + esc(f.label) + '</div></td>').join('') + '</tr></table>' : '';
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>' + esc(o.subject) + '</title>' +
    '<style>@media (max-width:520px){.pad{padding-left:20px!important;padding-right:20px!important}.out{padding:0!important}.full{width:100%!important}.h1{font-size:35px!important}}</style></head>' +
    '<body style="margin:0;padding:0;background:' + C.paper2 + '">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.paper2 + '">' + esc(o.preview) + '&#847;&zwnj;&nbsp;'.repeat(60) + '</div>' +
    T + 'width="100%" bgcolor="' + C.paper2 + '" style="background:' + C.paper2 + '"><tr><td class="out" align="center" style="padding:28px 12px">' +
    '<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->' +
    T + 'width="100%" bgcolor="' + C.paper + '" style="width:100%;max-width:600px;background:' + C.paper + '">' +
    '<tr><td class="pad" bgcolor="' + C.navy + '" style="background:' + C.navy + ';padding:12px ' + GAP + 'px">' + T + 'width="100%"><tr>' +
    (mark ? '<td width="28"><img src="' + mark + '" width="28" height="43" alt="" style="display:block;border:0;color:' + C.white + '"></td>' : '') +
    '<td style="padding:12px 0 12px ' + (mark ? 12 : 0) + 'px;font:bold 15px/1.2 ' + SANS + ';color:' + C.white + ';white-space:nowrap">The GVC Team</td>' +
    '<td align="right" style="padding-left:10px;font:14px/1.3 ' + SANS + ';color:' + C.sky + '">' + esc(o.day) + '</td></tr></table></td></tr>' +
    '<tr><td class="pad" style="padding:38px ' + GAP + 'px 34px"><h1 class="h1" style="margin:0;font:normal 44px/1.14 ' + SERIF + ';color:' + C.navy + '">' + esc(o.title).replace(/ (\S+)$/, '&nbsp;$1') + '</h1>' +
    (o.kicker ? '<div style="padding-top:12px;font:15px/1.4 ' + SANS + ';color:' + C.soft + '">' + esc(o.kicker) + '</div>' : '') + figures + '</td></tr>' +
    o.sections.map(section).join('') +
    '<tr><td class="pad" style="padding:40px ' + GAP + 'px 36px"><div style="border-top:1px solid ' + C.rule + ';padding-top:18px;font:14px/1.6 ' + SANS + ';color:' + C.soft + '">' + quiet('Open the workspace', o.site) + '<br>' + esc(o.foot) + '</div></td></tr></table>' +
    '<!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>';
  return { html, images };
}

module.exports = { page, esc, keep, link, C, SANS, T };
