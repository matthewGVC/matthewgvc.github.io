/* node scripts/test-shoots.js: which calendar events are a listing's shoot, and the line said about them (assets/js/shoots.js). No browser. */
'use strict';
const S = require('../assets/js/shoots.js'), W = require('../assets/js/workspace-data.js');
let pass = 0; const bad = [];
const check = (n, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) pass++; else bad.push(n + '\n    got  ' + JSON.stringify(got) + '\n    want ' + JSON.stringify(want)); };
const kinds = ts => ts.map(S.kindOf);

check('a shoot, as the team writes them', kinds(['AB/CD - Apartment Shoot', 'Re-shoot PH', 'Reshoot', 'Photos - AB - 1 Test Plaza', 'NJ - Avery - Photo/Video - 1 Test St', 'AB/CD to shoot video at 1 Test St - 1A', 'Video - AB/CD', 'Photographer at 1A', 'Photoshoot', 'Videography', 'Filming at 1A',
  'Floor plan', 'Matterport', 'Drone', 'Pics 1A', 'Meeting photographer at 1 Test St', 'Meet the videographer',
  'Videoshoot', 'Photoshoot/Videoshoot', 'Shoot 1A - pick up keys at 10', 'Photos - call box 12', 'Shoot - meet at lobby', 'Meeting with Avery the photographer']),
  ['plain', 'plain', 'plain', 'photo', 'both', 'video', 'video', 'photo', 'photo', 'video', 'video', 'plain', 'plain', 'plain', 'photo', 'photo', 'video',
  'video', 'both', 'plain', 'photo', 'plain', 'photo']);
check('work about the pictures, and everything else', kinds(['AB/CD to discuss 1A video', 'Review photos', 'Photo edits due', 'Reviewing video', 'Send photos', 'Photos sent', 'Photo delivery', 'Drop off photos', 'Pick up pics', 'Choose photos', 'Photo selection', 'Video call', 'Call about photos', 'Meeting re video',
  'Photo shoot declined', 'Shoot TBC', 'Declined: photo shoot', 'Photo shoot postponed', 'Shoot rescheduled', 'Cancelled: shoot', 'Video approval', 'Showing 1A', 'Inspection', '', null, 'Overshoot', 'Topics',
  'NO SHOOT today', 'Hold: shoot', 'Order photos', 'Upload photos', 'Photos ready', 'Photographer invoice', 'Pay the photographer', 'Post video on Instagram', 'Publish video', 'OK video with Avery', 'Sign off on video', 'Watch video', 'Floor plans to print', 'Open house - bring floor plans', 'Meeting about photographer',
  'Photos back', 'Video draft', 'Photo shoot CXLD', 'Photo shoot CXL\'D', 'Possible shoot', 'Maybe shoot 1A', 'Video first cut']), Array(49).fill(null));

check('a stager beside a shoot, or something else declined, hides nothing', kinds(['Photo shoot after the stager', 'Photo shoot (stager on site)', 'Photo shoot - broker declined parking', 'Stager visit']), ['photo', 'photo', 'photo', null]);
check('"back" in an address or a place is no reason to hide a shoot; pictures that are back are', kinds(['Photo shoot 12 Back Bay Rd', 'Photo shoot 12 Back Creek Rd', 'Drone shoot back yard', 'Photo shoot - back unit 4A', 'Photo shoot - Back River Rd', 'Video - enter through back gate', 'Drone shoot back pool', 'Photos of back lawn', 'Photoshoot - access via back alley',
  'Photos are back', 'Videos back today', 'Photos back from Avery', 'Photos back unit 4', 'Pics for Apt 2 back', 'Photos for #5 back', 'Photos: 619 back', 'Floor plans back', 'Photos for 1A are back Friday']),
  ['photo', 'photo', 'plain', 'photo', 'photo', 'video', 'plain', 'photo', 'photo'].concat(Array(9).fill(null)));
check('called off, moved, not settled, or still to arrange', kinds(['CXL shoot', 'Shoot called off', 'Shoot pushed to next week', 'Photo shoot - moved to Friday', 'Shoot - TBD', 'Tentative shoot', 'Schedule photo shoot', 'Book photographer', 'Confirm photographer', 'Prep for photo shoot', 'Floor plan revisions', 'Request floor plan', 'Filming notice', 'Remind Avery: photos', 'Follow up on photos']).filter(Boolean), []);
check('called off in other words, wanted, or about something else', kinds(['Photo shoot off', 'No photos', 'Need photos', 'Get photos from seller', 'Appraisal photos', 'Inspection - photos', 'Team photo', 'Headshots and video', 'Virtual showing video', 'Video walkthrough for buyer', 'Floor plan update']).filter(Boolean), []);
check('a home\'s number is no "no"', kinds(['Photos - No. 4', 'Photos no.4']), ['photo', 'photo']);
check('...and one that is settled', kinds(['Confirmed: photo shoot', 'Scheduled shoot', 'Booked - video']), ['photo', 'plain', 'video']);

const Y = new Date().getFullYear(), ev = (title, starts_at, o) => Object.assign({ title, starts_at, ends_at: null, all_day: false, cancelled: false }, o), at = (es, now) => S.lines(es, 'NYC', now);
const d = s => W.fmtDay(s);
check('ahead, and past', [at([ev('Photos 1A', Y + '-06-10T14:00:00Z')], Y + '-06-09T12:00:00Z').photos, at([ev('Photos 1A', Y + '-06-10T14:00:00Z')], Y + '-06-11T12:00:00Z').photos],
  ['Photo shoot on the calendar: ' + d(Y + '-06-10'), 'A photo shoot was on the calendar for ' + d(Y + '-06-10')]);
check('the next one before the last, and the latest past one', [at([ev('Photos', Y + '-06-01T14:00:00Z'), ev('Re-shoot', Y + '-06-20T14:00:00Z'), ev('Shoot', Y + '-06-25T14:00:00Z')], Y + '-06-10T12:00:00Z').photos, at([ev('Photos', Y + '-06-03T14:00:00Z'), ev('Shoot', Y + '-06-01T14:00:00Z')], Y + '-06-10T12:00:00Z').photos],
  ['Shoot on the calendar: ' + d(Y + '-06-20'), 'A photo shoot was on the calendar for ' + d(Y + '-06-03')]);
check('photo and video apart; both on both', [at([ev('Photos', Y + '-06-10T14:00:00Z'), ev('Video', Y + '-06-10T18:00:00Z')], Y + '-06-09T12:00:00Z'), at([ev('Photo/Video', Y + '-06-10T14:00:00Z')], Y + '-06-09T12:00:00Z').video],
  [{ photos: 'Photo shoot on the calendar: ' + d(Y + '-06-10'), video: 'Video shoot on the calendar: ' + d(Y + '-06-10') }, 'Photo and video shoot on the calendar: ' + d(Y + '-06-10')]);
const all = ev('Shoot', Y + '-06-10T04:00:00Z', { all_day: true, ends_at: Y + '-06-11T04:00:00Z' });
check('an all-day one is ahead all that day, on New York\'s clock', [at([all], Y + '-06-11T03:59:00Z').photos, at([all], Y + '-06-11T04:01:00Z').photos], ['Shoot on the calendar: ' + d(Y + '-06-10'), 'A shoot was on the calendar for ' + d(Y + '-06-10')]);
check('one going on now is still ahead', at([ev('Shoot', Y + '-06-10T14:00:00Z', { ends_at: Y + '-06-10T16:00:00Z' })], Y + '-06-10T15:00:00Z').photos, 'Shoot on the calendar: ' + d(Y + '-06-10'));
check('late in the evening is still that day in New York', at([ev('Shoot', Y + '-06-11T01:00:00Z')], Y + '-06-09T12:00:00Z').photos, 'Shoot on the calendar: ' + d(Y + '-06-10'));
check('nothing, cancelled, no market, rubbish', [at([]), at(null), at([ev('Shoot', Y + '-06-10T14:00:00Z', { cancelled: true }), null, {}]), S.lines([ev('Shoot', Y + '-06-10T14:00:00Z')], null, Y + '-06-09T12:00:00Z').photos],
  [{ photos: '', video: '' }, { photos: '', video: '' }, { photos: '', video: '' }, 'Shoot on the calendar: ' + d(Y + '-06-10')]);
check('never a time, a title or a person', /[AP]M|Avery|Test|:\d\d/.test(JSON.stringify(at([ev('Avery - Photos 1 Test St', Y + '-06-10T14:00:00Z')], Y + '-06-09T12:00:00Z'))), false);

if (bad.length) { console.log(pass + ' passed, ' + bad.length + ' failed\n' + bad.map(b => '  FAIL ' + b).join('\n')); process.exit(1); }
console.log(pass + ' passed');
