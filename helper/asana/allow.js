/* ============================================================
   ASANA ALLOWLIST — the only code that decides what of Asana the helper keeps.

   Everything read from Asana passes through one of these functions, and each
   returns a NEW object holding allowlisted keys only (D49, D68, D71). Custom
   fields are matched by exact name (emoji included) against KEPT_FIELDS;
   anything not on that list is dropped, so client names, GCI, contract price,
   source of business, notes, comment text and people's private details can
   never reach a recording, a report or the database.

     keepTask(raw, projectGid?)  → { gid, name, completed, completedAt, dueOn,
                                     modifiedAt, createdAt, assignee, section,
                                     projectGid, parentGid, permalink, fields }
     keepSubtask(raw)            → the same without fields, section or project, and { under, fixed }: how many steps are under it, and why it is
                                   changed in Asana only ('approval', 'elsewhere'), or null
     keepScheduleTask(raw)       → { gid, name, section, parentGid, startOn, dueOn,
                                     completed, completedAt, milestone, deps, link }
                                   (a 🚧 task or work item on the schedule, D110)
     keepStory(raw)              → { type, at, from, to } | null  (comments etc. → null); a deal date typed, changed or
                                   cleared is { type: 'date', key, at, from, to }, key as in asana-map.js (DEAL_KEYS)
     keepPerson(raw)             → { gid, name, section, title, state, team,
                                     deBioUrl, deProfileUrl, past }
     keepLoose(raw, projectGid?) → { gid, name, projectGid, dueOn, completedAt, assignee, side? }
     keepPost(raw, projectGid?)  → { gid, name, completed, completedAt, dueOn, section,
                                     projectGid, tags, format, stage, link }   (💬 Social Media)
     keepPipelineTask(raw, projectGid, fieldGids) → { gid, name, completed, modifiedAt, startOn, dueOn, section, town,
                                     state, units, company, estListing, listing, side }   (ND Pipeline, the daily read; side: its Deal Side, or
                                     undefined when the task has no such field: pipeline.js asks whose it is, and stores none of it;
                                     cfg.asana.pipeline and cfg.asana.pipelineFields { town, state, units, company,
                                     estListing, listing }, each field picked by its Asana gid, so a rename changes nothing)
     (projectGid: the project being read, used when Asana sent no memberships)
     missingKept(tasks)          → kept field names no task has at all (a renamed field)
     ALIASES, spaced             a field's one name ("📍 Zip Code" is "📍 Zip"), spaces collapsed
     findField(fields, name)     the custom field with that name, found the same way (asana-write.js, asana-name-fix.js)
                                 (helper/asana-backfill.js finds a field the same way)
     KEPT_FIELDS, TASK_FIELDS    the names kept; the opt_fields string asked for
     CREATE_FIELDS               the eight fields a new listing's or pitch's task is made with (and no others), by name
     POST_FIELDS                 the opt_fields string for the social posts project
     PIPELINE_FIELDS             the opt_fields string for the ND Pipeline read: a narrow list of its own (no assignee, link or
                                 created/completed times; a custom field's gid comes back by itself)
     SCHEDULE_FIELDS             what a 🚧 task adds for the schedule; with
                                 SUBTASK_SCHEDULE_FIELDS, what a work item is read with

   A kept field a task has but left empty is present as null; one the task
   doesn't have is absent. That difference is how a rename is noticed.
   ============================================================ */
'use strict';

const MAP = require('../../assets/js/asana-map.js');

const KEPT_FIELDS = [
  'Listing Status', 'Sale/Rent', 'Deal Side',
  '🗓️ Pitch', '🗓️ Exclusive Date', '🗓️ Est. Listing Date', '🗓️ Listing Date', '🗓️ AO Date', '🗓️ CS Date',
  '🗓️ BPS Date', '🗓️ BI Date', '🗓️ BA Date', '🗓️ CC Date', '🗓️ Closing Date', '🗓️ Exclusive Expires',
  '📍 State', '📍 County', '📍 City/Hood', '📍 Zip', '📍 MLS',
  '💵 Original Price', '💵 Current Price',
  'ℹ️ Property Type', 'ℹ️ Property Stats', 'ℹ️ INT SF', 'ℹ️ Acreage',
  '🛜 Elliman Link', '🛜 Google Drive Link', 'Google Maps Link', '🧑‍💼 Point Person', 'Listing Copy'
];

/* the survey saw the zip field called "Zip Code"; it is kept under one name */
const ALIASES = { '📍 Zip Code': '📍 Zip' };

/* the seven fields a new listing's task is made with (R6 part 2, helper/asana-write.js createListingTask): the creator and the proof
   find each by its name in the project's field list and send nothing else */
const CREATE_FIELDS = ['Listing Status', 'Deal Side', 'Sale/Rent', '📍 State', '📍 City/Hood', '🛜 Google Drive Link', '🧑‍💼 Point Person', '🗓️ Pitch'];

const TASK_FIELDS = [
  'name', 'completed', 'completed_at', 'due_on', 'modified_at', 'created_at', 'assignee.name', 'assignee.gid',
  'memberships.section.name', 'memberships.project.gid', 'parent.gid',
  'custom_fields.name', 'custom_fields.display_value', 'custom_fields.number_value',
  'custom_fields.date_value', 'custom_fields.enum_value.name', 'custom_fields.multi_enum_values.name',
  'permalink_url'
].join(',');

const SCHEDULE_FIELDS = 'start_on,resource_subtype,dependencies.gid,num_subtasks';
const SUBTASK_SCHEDULE_FIELDS = 'name,completed,completed_at,due_on,parent.gid,permalink_url,' + SCHEDULE_FIELDS;

const STORY_FIELDS = [
  'resource_subtype', 'created_at', 'custom_field.name', 'old_enum_value.name', 'new_enum_value.name',
  'old_dates', 'new_dates', 'old_date_value', 'new_date_value', 'old_section.name', 'new_section.name'
].join(',');

/* the one custom-field finder: the field of `fields` (a task's custom_fields) called `name`, by its one name
   (spaces collapsed, "📍 Zip Code" is "📍 Zip", capitals ignored), whichever spelling either side uses; undefined when none */
function findField(fields, name) {
  const one = n => (ALIASES[spaced(n)] || spaced(n)).toLowerCase();
  const want = one(name);
  return (fields || []).find(f => f && one(f.name) === want);
}

/* the value of one custom field, however Asana typed it; null when empty */
function valueOf(cf) {
  if (Array.isArray(cf.multi_enum_values) && cf.multi_enum_values.length) return cf.multi_enum_values.map(v => v.name);
  if (cf.enum_value && cf.enum_value.name) return cf.enum_value.name;
  if (cf.number_value !== null && cf.number_value !== undefined) return cf.number_value;
  if (cf.date_value && (cf.date_value.date || cf.date_value.start_on)) return cf.date_value.date || cf.date_value.start_on;
  if (cf.display_value !== null && cf.display_value !== undefined && cf.display_value !== '') return cf.display_value;
  return null;
}

/* Asana field names sometimes carry a double space after the icon ("ℹ️  Acreage"),
   so names are compared with runs of spaces collapsed. */
const spaced = s => String(s || '').replace(/\s+/g, ' ').trim();

function keptFields(raw) {
  const out = {};
  (raw.custom_fields || []).forEach(cf => {
    const name = ALIASES[spaced(cf.name)] || spaced(cf.name);
    if (KEPT_FIELDS.indexOf(name) !== -1) out[name] = valueOf(cf);
  });
  return out;
}

const nm = o => (o && o.name) || null;

/* a task's name without a PIN, passcode, password or account number someone typed into it: a schedule is seen by the whole team.
   The rest of that step of the name goes with it, up to " & ", " / ", " + ", an arrow or a comma: better a short name than half a number. */
const STEP = String.raw`(?:(?!\s+[&+→|/]\s|[,;](?:\s|$)).)`, STEP_END = String.raw`(?=\)?(?:\s+[&+→|/]\s|[,;](?:\s|$)|$))`;
const SECRETS = [
  new RegExp(String.raw`\b(pins?(?: ?codes?)?|account ?(?:no\.?|num\.?|number|#)|acct\.?|pass ?(?:words?|codes?)|pwd?)(?![a-z])(?=(?:${STEP}*?\d){3})${STEP}*?${STEP_END}`, 'gi'),
  new RegExp(String.raw`\b(pass ?(?:words?|codes?)|pwd?)(?:\s+is\b|\s*[:=(#]|-(?=\S*\d)|\s+[-–—]\s|\s+(?=\S*\d))\s*\S*?${STEP}*?${STEP_END}`, 'gi')
];
const nameOf = raw => typeof raw.name === 'string' && raw.name ? SECRETS.reduce((s, re) => s.replace(re, '$1').replace(s.search(re) === -1 ? /$^/ : /^([^(]*)\)/, '$1'), raw.name) : raw.name;
const gidOf = o => (o && o.gid) || null;

function membership(raw, projectGid) {
  const ms = raw.memberships || [];
  return ms.find(m => projectGid && m.project && m.project.gid === projectGid) || ms[0] || {};
}

/* `assigneeGid`: the account that has it, null for nobody. Written only when the read carried the assignee: a missing key means not known */
function keepWho(out, raw) {
  const a = raw.assignee;
  if (a === null || (a && a.gid)) out.assigneeGid = a ? String(a.gid) : null;
  return out;
}

function keepTask(raw, projectGid) {
  const m = membership(raw, projectGid);
  return keepWho({
    gid: raw.gid,
    name: nameOf(raw),
    completed: !!raw.completed,
    completedAt: raw.completed_at || null,
    dueOn: raw.due_on || null,
    modifiedAt: raw.modified_at || null,
    createdAt: raw.created_at || null,
    assignee: nm(raw.assignee),
    section: nm(m.section),
    projectGid: gidOf(m.project) || projectGid || null,
    parentGid: gidOf(raw.parent),
    permalink: raw.permalink_url || null,
    fields: keptFields(raw)
  }, raw);
}

function keepSubtask(raw) {
  return keepWho({
    gid: raw.gid,
    name: nameOf(raw),
    completed: !!raw.completed,
    completedAt: raw.completed_at || null,
    dueOn: raw.due_on || null,
    assignee: nm(raw.assignee),
    parentGid: gidOf(raw.parent),
    under: +raw.num_subtasks || 0,
    fixed: raw.resource_subtype === 'approval' ? 'approval' : (raw.memberships || []).some(m => m && m.project) ? 'elsewhere' : null   // ticked, or given to somebody, in Asana only (0099, 0089): an approval, or a step that is also in a project, whose own rules a change there starts
  }, raw);
}

/* a schedule row: dates, the milestone flag and what it waits on; never assignee, notes or fields */
function keepScheduleTask(raw, projectGid) {
  return {
    gid: raw.gid,
    name: nameOf(raw),
    section: nm(membership(raw, projectGid).section),
    parentGid: gidOf(raw.parent),
    startOn: raw.start_on || null,
    dueOn: raw.due_on || null,
    completed: !!raw.completed,
    completedAt: raw.completed_at || null,
    milestone: raw.resource_subtype === 'milestone',
    deps: (raw.dependencies || []).map(gidOf).filter(Boolean),
    link: raw.permalink_url || null
  };
}

function keepStory(raw) {
  const at = raw.created_at || null;
  const story = (type, from, to) => ({ type, at, from: from === undefined ? null : from, to: to === undefined ? null : to });
  switch (raw.resource_subtype) {
    case 'enum_custom_field_changed':
      return raw.custom_field && raw.custom_field.name === 'Listing Status'
        ? story('status', nm(raw.old_enum_value), nm(raw.new_enum_value)) : null;
    case 'date_custom_field_changed': {
      const name = spaced(raw.custom_field && raw.custom_field.name), one = MAP.DATE_FIELDS.find(d => d[1] === name && MAP.DEAL_KEYS.includes(d[0]));
      const day = v => String((v && (v.due_on || v.due_at || v.date)) || '').slice(0, 10) || undefined;
      return one ? Object.assign(story('date', day(raw.old_date_value), day(raw.new_date_value)), { key: one[0] }) : null;
    }
    case 'section_changed': return story('section', nm(raw.old_section), nm(raw.new_section));
    case 'due_date_changed': return story('due', raw.old_dates && raw.old_dates.due_on, raw.new_dates && raw.new_dates.due_on);
    case 'marked_complete': return story('complete');
    case 'marked_incomplete': return story('incomplete');
    default: return null;
  }
}

/* People: the few safe fields of the 👋 People project, by exact name. Phone,
   email, licence, birthday, address and the free-text "Agent Title" are never read. */
function keepPerson(raw) {
  const by = {};
  (raw.custom_fields || []).forEach(cf => { by[spaced(cf.name)] = valueOf(cf); });
  const section = nm(((raw.memberships || [])[0] || {}).section);
  const team = by['GVC Internal Team'];
  return {
    gid: raw.gid,
    name: nameOf(raw),
    section,
    title: by['Title'] || null,
    state: by['📍 State'] || null,
    team: Array.isArray(team) ? team : (team ? [team] : []),
    deBioUrl: by['DE Bio'] || null,
    deProfileUrl: by['Douglas Elliman'] || null,
    past: section === 'Past Team Members'
  };
}

function keepLoose(raw, projectGid) {
  const m = (raw.memberships || [])[0] || {}, side = (raw.custom_fields || []).filter(cf => spaced(cf.name) === 'Deal Side').map(valueOf)[0];
  return Object.assign({
    gid: raw.gid,
    name: nameOf(raw),
    projectGid: gidOf(m.project) || projectGid || null,
    dueOn: raw.due_on || null,
    completedAt: raw.completed_at || null,
    assignee: nm(raw.assignee)
  }, side ? { side: String(side) } : {});   // a deal's task put in this project too: apply.js asks whose it is
}

/* Social posts (💬 Social Media): only what a job's post count needs. The listing
   each post is for (any "🏡 <year> Properties" tag), its format and production stage,
   and the public post link (https only). Engagement figures, hooks, vendors, shoot
   dates, estimates and notes are never read. */
const POST_FIELDS = [
  'name', 'completed', 'completed_at', 'due_on', 'memberships.section.name', 'memberships.project.gid',
  'custom_fields.name', 'custom_fields.display_value', 'custom_fields.enum_value.name', 'custom_fields.multi_enum_values.name'
].join(',');
const PROPERTY_TAG = /^🏡\s*\d{4} Properties$/;

function keepPost(raw, projectGid) {
  const m = membership(raw, projectGid);
  const out = { gid: raw.gid, name: nameOf(raw), completed: !!raw.completed, completedAt: raw.completed_at || null,
    dueOn: raw.due_on || null, section: nm(m.section), projectGid: gidOf(m.project) || projectGid || null,
    tags: [], format: null, stage: null, link: null };
  (raw.custom_fields || []).forEach(cf => {
    const name = spaced(cf.name), v = valueOf(cf);
    if (PROPERTY_TAG.test(name) && v !== null) out.tags = out.tags.concat(Array.isArray(v) ? v : [String(v)]);
    else if (name === 'Deal Side' && v) out.side = String(v);   // a deal's task put in this project too: posts.js asks whose it is
    else if (name === 'Post Format' && typeof v === 'string') out.format = v;
    else if (name === 'Production Stage' && typeof v === 'string') out.stage = v;
    else if (name === 'Post Link' && typeof v === 'string' && /^https:\/\/\S+$/.test(v.trim())) out.link = v.trim();
  });
  return out;
}

/* ND Pipeline (the daily pipeline read, helper/pipeline.js): a development line's name, dates, section and six
   fields picked by their Asana gid. Asana returns every custom field of a task and cannot filter them, so money,
   people, phone, notes and the rest reach the helper's memory and are dropped here, by being absent from the
   six; a field added to the project later is dropped without a code change. The section is the ND Pipeline
   membership's own (a task can sit in two projects). Notes and comments are never requested. */
const PIPELINE_FIELDS = [
  'name', 'completed', 'modified_at', 'start_on', 'due_on', 'memberships.section.name', 'memberships.project.gid',
  'custom_fields.name', 'custom_fields.display_value', 'custom_fields.number_value', 'custom_fields.date_value', 'custom_fields.enum_value.name',
  'custom_fields.multi_enum_values.name'
].join(',');

function keepPipelineTask(raw, projectGid, fieldGids) {
  const ms = raw.memberships || [];
  const m = ms.find(x => x && x.project && x.project.gid === projectGid) || {};
  const f = fieldGids || {}, by = {};
  (raw.custom_fields || []).forEach(cf => { if (cf && cf.gid !== undefined) by[cf.gid] = cf; });
  const pick = key => (by[f[key]] ? valueOf(by[f[key]]) : null);
  return {
    gid: raw.gid,
    name: nameOf(raw),
    completed: !!raw.completed,
    modifiedAt: raw.modified_at || null,
    startOn: raw.start_on || null,
    dueOn: raw.due_on || null,
    section: nm(m.section),
    town: pick('town'),
    state: pick('state'),
    units: pick('units'),
    company: pick('company'),
    estListing: pick('estListing'),
    listing: pick('listing'),
    side: (raw.custom_fields || []).filter(cf => cf && spaced(cf.name) === 'Deal Side').map(valueOf)[0]
  };
}

function missingKept(tasks) {
  if (!tasks || !tasks.length) return [];
  return KEPT_FIELDS.filter(n => !tasks.some(t => t.fields && n in t.fields));
}

module.exports = { valueOf, keptFields, keepTask, keepSubtask, keepScheduleTask, keepStory, keepPerson, keepLoose, keepPost, keepPipelineTask, missingKept,
  KEPT_FIELDS, TASK_FIELDS, STORY_FIELDS, POST_FIELDS, PIPELINE_FIELDS, SCHEDULE_FIELDS, SUBTASK_SCHEDULE_FIELDS, ALIASES, spaced, findField, CREATE_FIELDS };
