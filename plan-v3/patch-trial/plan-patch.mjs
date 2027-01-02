// Isolated contract experiment. Not a replacement for the existing week-input,
// composeWeek, or transactional plan store. Input and output are JSON snapshots.
import { createHash } from '../iphone-page/browser-crypto.mjs';
import { EXTENDED, EXTENDED_NAMES, PREPARATION_FIELDS, emptyOf, valueOk } from '../extended-collections.mjs';
// 全項目の受け渡し（最大400件）と、それに伴う担当の状態の変更を一度に扱える有限の上限。
export const MAX_OPERATIONS = 1000;

const fields = Object.freeze({
  program: ['title', 'start', 'end', 'parentId', 'note', 'after'],
  duties: ['title', 'personId', 'personIds', 'programId', 'start', 'end', 'note', 'decisionStatus'],
  preparations: ['title', 'personId', 'personIds', 'date', 'start', 'note', 'dueDate', 'dueTime', 'placeId'],
  controls: ['title','state'],
  covers: ['title','personId'],
  ...Object.fromEntries(EXTENDED_NAMES.map(c => [c, Object.keys(EXTENDED[c].fields)])),
});
const extended = c => Object.hasOwn(EXTENDED, c) ? EXTENDED[c] : null;
const valueFits = (collection, field, value) => extended(collection) ? valueOk(EXTENDED[collection].fields[field], value)
  : collection === 'preparations' && ['note','dueDate','dueTime','placeId'].includes(field) ? valueOk(PREPARATION_FIELDS[field], value) : fieldValue(field, value);
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const own = (o, k) => Object.hasOwn(o, k);
const plain = x => x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
const clone = x => structuredClone(x);
const safeId = x => typeof x === 'string' && idPattern.test(x);
const fail = (code, detail = '') => { throw Object.assign(new Error(code), { code, detail }); };
function canonical(x) {
  if (x === null || typeof x === 'boolean' || typeof x === 'string' || (typeof x === 'number' && Number.isFinite(x))) return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (!plain(x)) fail('invalid-json');
  return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}';
}
const same = (a,b) => a === undefined || b === undefined ? a === b : canonical(a) === canonical(b);
const hash = v => createHash('sha256').update(canonical(v)).digest('hex');
export const fingerprint = hash;
function exactKeys(o, required) {
  return plain(o) && required.every(k => own(o,k)) && Object.keys(o).length === required.length;
}
function fieldValue(field, value) {
  if (field === 'state') return ['参加','欠席','未回答','none','undecided','used'].includes(value);
  if (field === 'decisionStatus') return ['proposed','confirmed','provisional','undecided'].includes(value);
  if (field === 'title') return typeof value === 'string' && value.trim().length > 0 && value.length <= 120;
  if (field === 'after') return safeId(value);
  if (field === 'note') return typeof value === 'string' && value.length <= 2000;
  if (field === 'personIds') return Array.isArray(value) && value.every(safeId) && new Set(value).size===value.length;
  if (field === 'start' || field === 'end') return value === null || (typeof value === 'string' && timePattern.test(value));
  if (field === 'date') return value === null || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value);
  return value === null || safeId(value);
}
function validateRecord(collection, record, isNew = false) {
  const def = extended(collection);
  if (def) {
    if (!plain(record) || !safeId(record.id)) fail('invalid-record',collection);
    for (const k of Object.keys(record)) if (isNew && k !== 'id' && !own(def.fields,k)) fail('unknown-field',k);
    if (isNew) for (const [k,f] of Object.entries(def.fields)) if (!own(record,k) || !valueOk(f,record[k])) fail('invalid-value',k);
    return;
  }
  if (!plain(record) || !safeId(record.id) || !fieldValue('title',record.title)) fail('invalid-record',collection);
  for (const [k,v] of Object.entries(record)) {
    if (k === 'id') continue;
    if (!fields[collection].includes(k)) { if (isNew) fail('unknown-field',k); continue; }
    if (!valueFits(collection,k,v)) fail('invalid-value',k);
  }
  if (record.start && record.end && record.start >= record.end && record.endKind!=='next-slot-boundary') fail('invalid-time-order',record.id);
}
function validatePlan(plan) {
  canonical(plan);
  if (!plain(plan) || !safeId(plan.planId) || typeof plan.masterVersion !== 'string' || !plan.masterVersion || !Number.isSafeInteger(plan.revision) || plan.revision < 0) fail('invalid-plan');
  for (const collection of Object.keys(fields)) {
    if((extended(collection)||['controls','covers'].includes(collection))&&plan[collection]===undefined)continue;
    if (!Array.isArray(plan[collection])) fail('invalid-collection',collection);
    const ids = new Set();
    for (const record of plan[collection]) {
      validateRecord(collection,record);
      if (ids.has(record.id)) fail('duplicate-record',record.id);
      ids.add(record.id);
    }
  }
  const program = new Map(plan.program.map(r => [r.id,r]));
  // In this experiment the weekly class summary/prayer has its own stable key,
  // even when visually nested inside class or event time.
  if (!program.has('prayer') || !program.get('prayer').start) fail('required-program','prayer');
  for (const row of plan.program) {
    const seen = new Set([row.id]);
    let parent = row.parentId;
    while (parent != null) {
      if (!program.has(parent) || seen.has(parent)) fail('invalid-parent',row.id);
      seen.add(parent); parent = program.get(parent).parentId;
    }
  }
  for (const row of plan.duties) if (row.programId != null && !program.has(row.programId)) fail('missing-program',row.id);
}
const find = (p,c,id) => (p[c]??[]).find(r => r.id === id);
const blocked = (code,detail,changes=[]) => ({ok:false,code,detail,changes});

// The trusted caller must supply the actual saved base, not a base invented by AI.
// An exact immutable base fingerprint and expected revision bind the operations.
export function previewPatch({base,current,patch,allowDecisionStatus=false}) {
  try {
    validatePlan(base); validatePlan(current); canonical(patch);
    if (!exactKeys(patch,['planId','masterVersion','baseRevision','baseFingerprint','operations']) || !Array.isArray(patch.operations) || patch.operations.length > MAX_OPERATIONS) fail('invalid-patch');
    if (base.planId !== current.planId || patch.planId !== base.planId) fail('wrong-plan');
    if (base.masterVersion !== current.masterVersion || patch.masterVersion !== base.masterVersion) fail('master-changed');
    if (patch.baseRevision !== base.revision || patch.baseFingerprint !== hash(base) || current.revision < base.revision || (current.revision === base.revision && !same(base,current))) fail('wrong-base');
    const next = clone(current), changes = [], opIds = new Set(), touched = new Map();
    // 同じ変更の中で足す進行・仕事の「詳しい中身」。まだ行がないので、空の行があるものとして比べる。
    const added = new Set(patch.operations.filter(o => o?.type === 'add').map(o => `${o.collection}/${o.id}`));
    const blank = op => (op.type === 'set' && (op.collection === 'details' && added.has('program/'+op.id) || op.collection === 'dutyDetails' && added.has('dayDuties/'+op.id)))
      ? {id:op.id,...Object.fromEntries(Object.entries(EXTENDED[op.collection].fields).map(([k,f]) => [k,emptyOf(f)]))} : undefined;
    for (const op of patch.operations) {
      if (!plain(op) || !safeId(op.opId) || opIds.has(op.opId) || !own(fields,op.collection) || !safeId(op.id)) fail('invalid-operation');
      opIds.add(op.opId);
      const keys = ['opId','type','collection','id'];
      if (op.type === 'set') keys.push('field','value');
      else if (op.type === 'add') keys.push('record');
      else if (op.type !== 'remove') fail('unknown-operation',op.type);
      if (!exactKeys(op,keys)) fail('invalid-operation',op.opId);
      const key = `${op.collection}/${op.id}`, field = op.type === 'set' ? op.field : '*';
      const used = touched.get(key) ?? new Set();
      if (used.has('*') || used.has(field) || (field === '*' && used.size)) fail('overlapping-operations',key);
      used.add(field); touched.set(key,used);
      const before = find(base,op.collection,op.id) ?? blank(op), now = find(current,op.collection,op.id) ?? blank(op);
      let from, to, state;
      if (op.type === 'set') {
        if ((op.field==='decisionStatus'&&!allowDecisionStatus)||!fields[op.collection].includes(op.field) || !valueFits(op.collection,op.field,op.value) || extended(op.collection)?.fields[op.field].createOnly || !before) fail('invalid-field-edit',op.opId);
        from = now?.[op.field]; to = op.value;
        // An end that merely follows the next start is not yet a decided end, even at the same minute.
        const decidesEnd = op.collection==='program' && op.field==='end' && now?.endKind==='next-slot-boundary' && to!==null;
        state = !now ? 'conflict' : same(from,to) && !decidesEnd ? 'unchanged' : same(from,before[op.field]) ? 'change' : 'conflict';
        if (state === 'change') {let row=find(next,op.collection,op.id);if(!row)next[op.collection].push(row=blank(op));row[op.field]=clone(to);if(op.collection==='program'&&op.field==='end')row.endKind='week';}
      } else if (op.type === 'add') {
        validateRecord(op.collection,op.record,true);
        if (op.record.id !== op.id || before) fail('invalid-add',op.opId);
        from = now; to = op.record;
        state = now ? same(now,to) ? 'unchanged' : 'conflict' : 'change';
        if (state === 'change') next[op.collection].push(clone(to));
      } else {
        if (!before) fail('invalid-remove',op.opId);
        from = now; to = undefined;
        state = !now ? 'unchanged' : same(now,before) ? 'change' : 'conflict';
        if (state === 'change') next[op.collection] = next[op.collection].filter(r => r.id !== op.id);
      }
      changes.push({opId:op.opId,type:op.type,collection:op.collection,id:op.id,field,state,before:from,after:to});
    }
    if (changes.some(c => c.state === 'conflict')) return blocked('conflict','same item changed elsewhere',changes);
    validatePlan(next);
    const changed = changes.filter(x => x.state === 'change');
    // Preview token is a digest binding the review to exact snapshots and operations,
    // not an authentication credential or proof that a human really approved.
    const clears = x => x.type === 'remove' || (x.type === 'set' && x.before != null && x.before !== '' && (x.after === null || x.after === '' || (Array.isArray(x.before)&&x.before.length>0&&Array.isArray(x.after)&&x.before.some(a=>!x.after.some(b=>same(a,b))))));
    return {ok:true,changes,requiresDeleteApproval:changed.filter(clears).map(x => x.opId),reviewToken:hash({base,current,patch}),candidate:next};
  } catch (e) { return blocked(e.code ?? 'invalid-input',e.detail ?? ''); }
}

// Apply only to an isolated working draft. The production store must still check
// revision/permissions atomically, recompose, and independently gate publication.
export function applyReviewedPatch({base,current,patch,reviewToken,explicitDeleteIds=[],allowDecisionStatus=false}) {
  const result = previewPatch({base,current,patch,allowDecisionStatus});
  if (!result.ok) return result;
  if (reviewToken !== result.reviewToken) return blocked('review-changed','review latest changes again');
  if (!Array.isArray(explicitDeleteIds) || result.requiresDeleteApproval.some(id => !explicitDeleteIds.includes(id))) return blocked('delete-not-approved','explicit deletion approval required');
  const changed = result.changes.some(c => c.state === 'change');
  if (changed && current.revision === Number.MAX_SAFE_INTEGER) return blocked('revision-overflow','');
  return {ok:true,status:changed?'applied':'unchanged',plan:{...result.candidate,revision:current.revision+(changed?1:0)},changes:result.changes};
}
