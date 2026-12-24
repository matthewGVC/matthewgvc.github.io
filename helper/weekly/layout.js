/* ============================================================
   THE LOOK of the team's weekly emails (stage 13): tables and inline styles, so Gmail and Outlook lay them out the same.
   Pure. The one <style> block only narrows the margins on a phone.

     page({ kicker, title, day, sections, foot, preview, subject }) → the whole email
       sections: [{ title, groups, rows, more }]   rows: [{ name, href, text, then, side, items, below }]
         side: a short word on the right; then: a second line, what comes first; items: [{ name, href, text }] a list of links in one row; below: the text under the name
         groups: [{ title, say, link: { text, href }, rows, over }] a thing to do, how to settle it and the homes it is about
         more: { text, href } the line at a section's foot
   ============================================================ */
'use strict';

/* the five GVC colours and the site's soft ink, rule and danger (tokens.css), written out because an email can't read tokens */
const C = { navy: '#00273A', sky: '#53C7DC', cyan: '#00A1C4', bone: '#E5E5E5', paper: '#EFEDE8', soft: '#33525F', rule: '#D3D4D0' };
const SERIF = "Georgia,'Times New Roman',serif", SANS = 'Arial,Helvetica,sans-serif';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/* a date never breaks across two lines */
const keep = s => esc(s).replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b(?: (\d{4}))?/g, (m, d, mon, y) => d + '&nbsp;' + mon + (y ? '&nbsp;' + y : ''));
const link = (name, href) => href ? '<a href="' + esc(href) + '" style="' + (String(name).length < 28 ? 'white-space:nowrap;' : '') + 'color:' + C.navy + ';font-weight:bold;text-decoration:none;border-bottom:1px solid ' + C.cyan + '">' + esc(name) + '</a>'
  : '<b>' + esc(name) + '</b>';

function rowHtml(r, first) {
  const line = first ? '' : 'border-top:1px solid ' + C.rule + ';';
  const words = r.items ? r.items.map(i => link(i.name, i.href) + (i.text ? ' <span style="color:' + C.soft + '">(' + keep(i.text) + ')</span>' : '')).join(', ') : r.text ? keep(r.text) : '';
  return '<tr><td valign="top" style="padding:11px 0;' + line + 'font:15px/1.5 ' + SANS + ';color:' + C.navy + '">' + (r.name ? link(r.name, r.href) : '') +
    (words ? (r.name ? (r.items || r.below || r.then !== undefined || words.length > 30 ? '<br>' : '&ensp;') : '') + '<span style="color:' + (r.items || r.then ? C.navy : C.soft) + '">' + words + '</span>' : '') +
    (r.then ? '<br><span style="color:' + C.soft + '">' + keep(r.then) + '</span>' : '') + '</td>' +
    (r.side ? '<td valign="top" align="right" style="padding:11px 0 11px 16px;' + line + 'font:13px/1.7 ' + SANS + ';color:' + C.soft + ';white-space:nowrap">' + esc(r.side) + '</td>'
      : '<td style="' + line + 'font-size:0;line-height:0">&nbsp;</td>') + '</tr>';
}

/* a thing to do: the question, how to settle it, then the homes */
function groupHtml(g, i) {
  return '<h3 style="margin:' + (i ? 26 : 16) + 'px 0 0;font:bold 16px/1.4 ' + SANS + ';color:' + C.navy + '">' + esc(g.title) + '</h3>' +
    '<p style="margin:2px 0 4px;font:14px/1.5 ' + SANS + ';color:' + C.soft + '">' + esc(g.say) + (g.link ? (g.say ? ' ' : '') + link(g.link.text, g.link.href) : '') + '</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + g.rows.map(r => rowHtml(r, false)).join('') + '</table>' +
    (g.over ? '<p style="margin:8px 0 0;font:14px/1.5 ' + SANS + ';color:' + C.soft + '">and ' + g.over + ' more</p>' : '');
}

function section(s) {
  if (!s || !((s.rows || []).length || (s.groups || []).length)) return '';
  return '<tr><td class="pad" style="padding:32px 40px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="padding-bottom:8px;border-bottom:2px solid ' + C.navy + '"><h2 style="margin:0;font:normal 22px/1.2 ' + SERIF + ';color:' + C.navy + '">' + esc(s.title) + '</h2></td>' +
    '</tr></table>' + (s.groups || []).map(groupHtml).join('') +
    ((s.rows || []).length ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + s.rows.map((r, i) => rowHtml(r, !i)).join('') + '</table>' : '') +
    (s.more ? '<p style="margin:10px 0 0;font:14px/1.5 ' + SANS + '">' + link(s.more.text, s.more.href) + '</p>' : '') + '</td></tr>';
}

function page(o) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><title>' + esc(o.subject) + '</title>' +
    '<style>@media (max-width:520px){.pad{padding-left:20px!important;padding-right:20px!important}.out{padding:0!important}}</style></head>' +
    '<body style="margin:0;padding:0;background:' + C.bone + '">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:' + C.bone + '">' + esc(o.preview) + '&#847;&zwnj;&nbsp;'.repeat(60) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + C.bone + '"><tr><td class="out" align="center" style="padding:24px 12px">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:' + C.paper + '">' +
    '<tr><td class="pad" style="background:' + C.navy + ';padding:28px 40px 30px">' +
    '<div style="font:bold 12px/1 ' + SANS + ';letter-spacing:.24em;text-transform:uppercase;color:' + C.paper + '">The GVC Team</div>' +
    '<div style="height:1px;background:' + C.cyan + ';margin:14px 0 20px;font-size:0;line-height:0">&nbsp;</div>' +
    '<h1 style="margin:0;font:normal 34px/1.15 ' + SERIF + ';color:' + C.paper + '">' + esc(o.title) + '</h1>' +
    '<div style="padding-top:10px;font:14px/1.4 ' + SANS + ';color:' + C.sky + '">' + esc([o.day, o.kicker].filter(Boolean).join(' · ')) + '</div></td></tr>' +
    o.sections.map(section).join('') +
    '<tr><td class="pad" style="padding:36px 40px 32px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="background:' + C.navy + '"><a href="' + esc(o.site) + '" style="display:inline-block;padding:14px 22px;font:bold 14px/1 ' + SANS + ';color:' + C.paper + ';text-decoration:none">Open the workspace</a></td></tr></table>' +
    '<p style="margin:18px 0 0;font:12px/1.5 ' + SANS + ';color:' + C.soft + '">' + esc(o.foot) + '</p></td></tr></table></td></tr></table></body></html>';
}

module.exports = { page, section, esc };
