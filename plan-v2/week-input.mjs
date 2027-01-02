// 「今週の内容」を受け取る形。先生とAIの話し合いの結果を、この形にして渡す。
// 決めた形から外れるものは一つも計画にせず、どこが違うかを返す（半分だけ組んだ計画を作らない）。
// 知らない欄も断る。配慮の内容などの自由な書き込みが、計画に紛れ込まないようにするため。
import { isRealDate } from './master.mjs';
import { checkExtendedInput } from './extended-collections.mjs';

export const WEEK_FORMAT = 'jfriends-week-input';
export const WEEK_FORMAT_VERSION = 1;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTime = t => typeof t === 'string' && TIME.test(t);

const SHAPE = {
  week: ['format', 'formatVersion', 'planId', 'serviceDate', 'masterVersion', 'title', 'attendance', 'support', 'programChanges', 'activity', 'items', 'itemsComplete', 'available', 'cleaning', 'decisions', 'dayDuties', 'placeOverrides', 'nurseryGreeter', 'preparations', 'compatible', 'teacherExceptions', 'music', 'teacherCovers', 'programDetails', 'songs', 'steps', 'materials', 'layouts', 'dutyDetails'],
  attendance: ['default', 'people'],
  support: ['personId', 'confirmed'],
  programChanges: ['op', 'key', 'after', 'title', 'start', 'end', 'sameDutyAs', 'autoStart'],
  autoStart: ['by', 'from'],
  activity: ['title', 'start', 'end', 'transition', 'coordinatorId', 'coordinatorPlaceId', 'groups', 'extraSupport', 'safety'],
  transition: ['start', 'end'],
  groups: ['id', 'classIds', 'locationId', 'mode', 'setupTeacherId', 'minimumSupport', 'activityLeadAction', 'activityWatchAction', 'activitySupportAction'],
  extraSupport: ['personId', 'groupId'],
  safety: ['confirmed', 'about'],
  items: ['itemId', 'name', 'count', 'placeId', 'returnPlaceId', 'id', 'storagePlaceId', 'status', 'note', 'refs'],
  decisions: ['target', 'personIds', 'status', 'start', 'end', 'placeId', 'toPlaceId'],
  dayDuties: ['id', 'title', 'personIds', 'status', 'start', 'end', 'placeId', 'toPlaceId', 'kind'],
  placeOverrides: ['target', 'segment', 'classId', 'placeId'],
  preparations: ['id', 'title', 'jobId', 'date', 'time', 'personIds', 'dueDate', 'dueTime', 'placeId', 'note'],
  // 第4段階の全項目。型と参照の検査は extended-collections.mjs にまとめる。
  programDetails: ['key', 'theme', 'reference', 'body', 'content', 'placeId', 'nurseryPlaceId'],
  songs: ['id', 'programId', 'title', 'order', 'note'],
  steps: ['id', 'work', 'order', 'text', 'personIds', 'start', 'placeId'],
  materials: ['id', 'title', 'note', 'status', 'refs'],
  layouts: ['id', 'title', 'placeId', 'text', 'route', 'refs'],
  dutyDetails: ['target', 'mainPersonId', 'roles', 'cue', 'note', 'start', 'end', 'placeId', 'toPlaceId'],
  compatible: ['personId', 'targets'],
  teacherExceptions: ['personId', 'target'],
  teacherCovers: ['forPersonId', 'personId'],
};
// 欠席の教師の代わりに入れる役割。決めるのはいつも人で、ここでは候補の範囲だけを決める。
export const COVER_ROLES = ['教師', '教師補佐', '全体責任者'];
export const DAY_KINDS = ['prep', 'friends', 'support', 'teardown'];
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export function checkWeekInput(week, { master, settings }) {
  const errors = [];
  const bad = (code, where, value) => errors.push({ code, where, ...(value === undefined ? {} : { value }) });
  if (!isObject(week)) return [{ code: 'input-not-an-object', where: '全体' }];
  const shape = (value, name, where) => {
    if (!isObject(value)) { bad('input-wrong-shape', where); return false; }
    for (const k of Object.keys(value)) if (!SHAPE[name].includes(k)) bad('input-unknown-field', `${where}.${k}`);
    return true;
  };
  const list = key => {
    if (week[key] === undefined) return [];
    if (!Array.isArray(week[key])) { bad('input-wrong-shape', key); return []; }
    return week[key].map((v, i) => [v, `${key}[${i}]`]).filter(([v, w]) => shape(v, key, w));
  };
  shape(week, 'week', '全体');
  if (week.format !== WEEK_FORMAT) bad('input-wrong-format', 'format', week.format);
  if (week.formatVersion !== WEEK_FORMAT_VERSION) bad('input-wrong-version', 'formatVersion', week.formatVersion);
  if (typeof week.planId !== 'string' || !/^[A-Za-z0-9-]{3,60}$/.test(week.planId)) bad('input-plan-id', 'planId');
  if (!isRealDate(week.serviceDate)) bad('input-date', 'serviceDate', week.serviceDate);
  else if (new Date(`${week.serviceDate}T00:00:00Z`).getUTCDay() !== 0) bad('input-not-sunday', 'serviceDate', week.serviceDate);
  if (week.masterVersion !== undefined && week.masterVersion !== master.version) bad('input-master-changed', 'masterVersion');
  if (week.title !== undefined && typeof week.title !== 'string') bad('input-text', 'title');
  if (week.itemsComplete !== undefined && typeof week.itemsComplete !== 'boolean') bad('input-wrong-shape', 'itemsComplete');

  const ids = { person: new Set(master.people.map(p => p.id)), class: new Set(master.classes.map(c => c.id)), place: new Set(master.places.map(p => p.id)), item: new Set(master.items.map(i => i.id)) };
  const known = (kind, id, where) => { if (!ids[kind].has(id)) bad(`input-unknown-${kind}`, where, id); };
  const persons = (v, where, allowEmpty = false) => {
    if (!Array.isArray(v) || (!allowEmpty && !v.length)) { bad('input-wrong-shape', where); return; }
    if (new Set(v).size !== v.length) bad('input-duplicate', where);
    v.forEach(id => known('person', id, where));
  };
  const text = (v, where) => { if (typeof v !== 'string' || !v.trim() || v.length > 120) bad('input-text', where); };
  const window = (v, where) => {
    for (const k of ['start', 'end']) if (v[k] !== undefined && v[k] !== null && !isTime(v[k])) bad('input-time', `${where}.${k}`, v[k]);
    if (isTime(v.start) && isTime(v.end) && v.start >= v.end) bad('input-time-order', where);
  };
  // 「未定」は、人がまだ決めていないこと。その時だけ担当者は空でよい。
  const status = (d, where) => { if (!['confirmed', 'proposed', 'undecided'].includes(d.status) || (d.status === 'undecided') !== (Array.isArray(d.personIds) && !d.personIds.length)) bad('input-status', where, d.status); };
  const unique = (values, where) => { const s = new Set(); for (const v of values) { if (s.has(v)) bad('input-duplicate', where, v); s.add(v); } };

  if (week.attendance !== undefined && shape(week.attendance, 'attendance', 'attendance')) {
    const states = ['参加', '欠席', '未回答'];
    if (week.attendance.default !== undefined && !states.includes(week.attendance.default)) bad('input-attendance', 'attendance.default');
    if (week.attendance.people !== undefined) {
      if (!isObject(week.attendance.people)) bad('input-wrong-shape', 'attendance.people');
      else for (const [id, v] of Object.entries(week.attendance.people)) { known('person', id, 'attendance.people'); if (!states.includes(v)) bad('input-attendance', 'attendance.people', id); }
    }
  }
  const support = list('support');
  for (const [s, w] of support) { known('person', s.personId, w); if (typeof s.confirmed !== 'boolean') bad('input-wrong-shape', `${w}.confirmed`); }
  unique(support.map(([s]) => s.personId), 'support');

  const keys = new Set(settings.programs[week.activity ? 'activity' : 'ordinary'].map(s => s.key));
  for (const [c, w] of list('programChanges')) {
    window(c, w);
    if (c.title !== undefined) text(c.title, `${w}.title`);
    // 自動でずらした時刻の出所。どの変更に合わせて、元の何時から動いたか。
    if (c.autoStart !== undefined && (!settings.masterTimeline || c.op !== 'set' || !isTime(c.start) || !shape(c.autoStart, 'autoStart', `${w}.autoStart`) || !isTime(c.autoStart.from) || !(c.autoStart.by === null || keys.has(c.autoStart.by)))) bad('input-auto-start', w);
    if (c.op === 'insert') {
      if (typeof c.key !== 'string' || !/^[a-z][a-z0-9-]*$/.test(c.key) || keys.has(c.key)) bad('input-program-key', w, c.key);
      if (!keys.has(c.after)) bad('input-program-key', `${w}.after`, c.after);
      if (c.sameDutyAs !== undefined && !keys.has(c.sameDutyAs)) bad('input-program-key', `${w}.sameDutyAs`, c.sameDutyAs);
      text(c.title, `${w}.title`);
      if (!isTime(c.start) || !isTime(c.end)) bad('input-time', w);
      keys.add(c.key);
    } else if (c.op === 'set' || c.op === 'remove') {
      if (!keys.has(c.key)) bad('input-program-key', w, c.key);
      if (c.op === 'remove') { if (['farewell', 'prep', 'activity'].includes(c.key)) bad('input-program-required', w, c.key); keys.delete(c.key); }
    } else bad('input-program-op', w, c.op);
  }

  const a = week.activity;
  if (a !== undefined && a !== null && shape(a, 'activity', 'activity')) {
    text(a.title, 'activity.title');
    window(a, 'activity');
    if (!isTime(a.start) || !isTime(a.end)) bad('input-time', 'activity');
    if (a.transition !== undefined && shape(a.transition, 'transition', 'activity.transition')) { window(a.transition, 'activity.transition'); if (!isTime(a.transition.start)) bad('input-time', 'activity.transition.start'); }
    if (a.coordinatorId !== undefined) known('person', a.coordinatorId, 'activity.coordinatorId');
    if (a.coordinatorPlaceId !== undefined) known('place', a.coordinatorPlaceId, 'activity.coordinatorPlaceId');
    if (a.safety !== undefined && shape(a.safety, 'safety', 'activity.safety') && typeof a.safety.confirmed !== 'boolean') bad('input-wrong-shape', 'activity.safety.confirmed');
    if (a.safety?.about !== undefined) text(a.safety.about, 'activity.safety.about');
    const seenGroups = [], seenClasses = [];
    if (!Array.isArray(a.groups) || !a.groups.length) bad('input-wrong-shape', 'activity.groups');
    else a.groups.forEach((g, i) => {
      const w = `activity.groups[${i}]`;
      if (!shape(g, 'groups', w)) return;
      if (typeof g.id !== 'string' || !g.id) bad('input-text', `${w}.id`);
      seenGroups.push(g.id);
      if (!Array.isArray(g.classIds) || !g.classIds.length) bad('input-wrong-shape', `${w}.classIds`);
      else g.classIds.forEach(c => { known('class', c, w); seenClasses.push(c); });
      if (g.locationId !== undefined) known('place', g.locationId, w);
      if (g.setupTeacherId !== undefined) known('person', g.setupTeacherId, w);
      if (!['paired-teachers', 'teacher-guides'].includes(g.mode)) bad('input-group-mode', w, g.mode);
    });
    unique(seenGroups, 'activity.groups');
    unique(seenClasses, 'activity.groups.classIds');
    if (a.extraSupport !== undefined) {
      if (!Array.isArray(a.extraSupport)) bad('input-wrong-shape', 'activity.extraSupport');
      else a.extraSupport.forEach((e, i) => { if (shape(e, 'extraSupport', `activity.extraSupport[${i}]`)) known('person', e.personId, `activity.extraSupport[${i}]`); });
    }
  }

  for (const [it, w] of list('items')) {
    if ((it.itemId === undefined) === (it.name === undefined)) bad('input-item-id-or-name', w);
    if (it.itemId !== undefined) known('item', it.itemId, w);
    if (it.name !== undefined) text(it.name, `${w}.name`);
    if (it.count !== undefined && !(Number.isInteger(it.count) && it.count > 0)) bad('input-count', w);
    for (const k of ['placeId', 'returnPlaceId']) if (it[k] !== undefined) known('place', it[k], `${w}.${k}`);
  }
  if (week.available !== undefined) {
    if (!isObject(week.available)) bad('input-wrong-shape', 'available');
    else for (const [id, n] of Object.entries(week.available)) { known('item', id, 'available'); if (!Number.isInteger(n) || n < 0) bad('input-count', 'available', id); }
  }
  const cleaningIds = new Set(master.teardown.filter(t => t.occurs === '必要な場合').map(t => t.id));
  if (week.cleaning !== undefined) {
    if (!isObject(week.cleaning)) bad('input-wrong-shape', 'cleaning');
    else for (const [id, v] of Object.entries(week.cleaning)) if (!cleaningIds.has(id) || typeof v !== 'boolean') bad('input-cleaning', 'cleaning', id);
  }

  if(week.music!==undefined){
    if(!settings.masterTimeline || !isObject(week.music)) bad('input-music','music');
    else for(const [id,v] of Object.entries(week.music))
      if(!['TMP-PIANO','TMP-DRUM','TMP-GUITAR'].includes(id)||!['none','used','undecided'].includes(v)||v!=='used'&&(week.decisions??[]).some(d=>d.target===id)) bad('input-music','music',id);
  }
  const targets = new Set([...Object.keys(settings.jobSegments), ...settings.weeklyAdditions.map(j => j.id), ...master.teardown.map(t => t.id).filter(id => id !== 'RT-FAREWELL')]);
  const decisions = list('decisions');
  for (const [d, w] of decisions) {
    if (!targets.has(d.target)) bad('input-unknown-target', w, d.target);
    persons(d.personIds, `${w}.personIds`, d.status === 'undecided'); status(d, `${w}.status`); window(d, w);
    for (const k of ['placeId', 'toPlaceId']) if (d[k] !== undefined && d[k] !== null) known('place', d[k], `${w}.${k}`);
  }
  unique(decisions.map(([d]) => d.target), 'decisions');
  const day = list('dayDuties');
  for (const [d, w] of day) {
    if (typeof d.id !== 'string' || !/^DAY-[A-Z0-9-]+$/.test(d.id)) bad('input-day-duty-id', w, d.id);
    text(d.title, `${w}.title`); persons(d.personIds, `${w}.personIds`, d.status === 'undecided'); status(d, `${w}.status`); window(d, w);
    if (!DAY_KINDS.includes(d.kind)) bad('input-day-duty-kind', w, d.kind);
    for (const k of ['placeId', 'toPlaceId']) if (d[k] !== undefined && d[k] !== null) known('place', d[k], `${w}.${k}`);
  }
  unique(day.map(([d]) => d.id), 'dayDuties');
  for (const [o, w] of list('placeOverrides')) {
    if (!settings.jobSegments[o.target]) bad('input-unknown-target', w, o.target);
    if (!keys.has(o.segment)) bad('input-program-key', w, o.segment);
    known('class', o.classId, w); known('place', o.placeId, w);
  }
  if (week.nurseryGreeter !== undefined && week.nurseryGreeter !== null) known('person', week.nurseryGreeter, 'nurseryGreeter');
  for (const [p, w] of list('preparations')) {
    if (p.id !== undefined && (typeof p.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(p.id))) bad('input-preparation-id',w,p.id);
    text(p.title, `${w}.title`);
    if (p.jobId !== undefined && !settings.flyerJobs.includes(p.jobId)) bad('input-unknown-target', w, p.jobId);
    if (p.date !== undefined && !isRealDate(p.date)) bad('input-date', w, p.date);
    if (p.date !== undefined && isRealDate(p.date) && isRealDate(week.serviceDate) && p.date > week.serviceDate) bad('input-preparation-too-late', w, p.date);
    if (p.time !== undefined && !isTime(p.time)) bad('input-time', w, p.time);
    if (p.personIds !== undefined) persons(p.personIds, `${w}.personIds`, true);
  }
  if(Array.isArray(week.preparations)) unique(week.preparations.filter(p=>p?.id!==undefined).map(p=>p.id),'preparations.id');
  for (const [c, w] of list('compatible')) {
    known('person', c.personId, w);
    if (!Array.isArray(c.targets) || c.targets.length !== 2) bad('input-wrong-shape', `${w}.targets`);
  }
  // 教師が裏方に入ることを、先生が認めた時だけ書く。時刻が両立するか（compatible）とは別の確認。
  for (const [e, w] of list('teacherExceptions')) {
    known('person', e.personId, w);
    if (!targets.has(e.target) && !day.some(([d]) => d.id === e.target)) bad('input-unknown-target', w, e.target);
  }
  // 欠席の教師の代わり。共通マスターの所属は変えず、この週だけ、だれがどの教師の代わりかを持つ。
  const covers = list('teacherCovers'), member = id => master.people.find(p => p.id === id);
  if (covers.length && !settings.masterTimeline) bad('input-cover', 'teacherCovers');
  for (const [c, w] of covers) {
    known('person', c.forPersonId, `${w}.forPersonId`); known('person', c.personId, `${w}.personId`);
    const away = member(c.forPersonId), by = member(c.personId);
    if (!away || !by) continue;
    if (away.role !== '教師' || !away.classId || week.attendance?.people?.[away.id] !== '欠席') bad('input-cover-not-away', w);
    if (away.id === by.id || !COVER_ROLES.includes(by.role)) bad('input-cover-person', w);
  }
  unique(covers.map(([c]) => c.forPersonId), 'teacherCovers');
  checkExtendedInput(week, { bad, list, ids, keys, targets, settings });
  return errors;
}

