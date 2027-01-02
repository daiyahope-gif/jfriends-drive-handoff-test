// Fictional-data integration only. No Firestore, browser or production wiring.
import { makePlanStore } from './plan-store.mjs';
import { isMemoryBackend } from './memory-backend.mjs';
import { publishedContent } from './published-content.mjs';
import { readEditable, previewWeekPatch, applyWeekPatch, compareIssues } from '../preview-week-patch.mjs';
import { initializeTrialDraft, previewMasterRebase, applyMasterRebase } from '../master-rebase.mjs';
import { fingerprint } from '../patch-trial/plan-patch.mjs';
const fail=code=>{throw Object.assign(new Error(code),{code});};
const equal=(a,b)=>fingerprint(a)===fingerprint(b);
const dateCheck=date=>{if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))fail('invalid-date');};
const sessionPath=(date,id)=>{dateCheck(date);if(typeof id!=='string'||! /^[a-zA-Z0-9_-]{1,80}$/.test(id))fail('invalid-session');return `operationPlanTrialSessions/${date}/bases/${id}`;};
const unpack=raw=>{if(!raw?.commonTrial||raw.commonTrial.schema!==1)fail('no-trial-draft');const week=JSON.parse(raw.text);if(week.masterVersion!==raw.masterVersion||week.serviceDate!==raw.serviceDate||week.planId!==raw.planId)fail('invalid-saved-draft');return {week,revision:raw.revision,masterSnapshot:raw.commonTrial.masterSnapshot,confirmations:raw.confirmations,receipt:raw.commonTrial.receipt,previous:raw.commonTrial.previous??null};};
const editable=d=>readEditable({week:d.week,revision:d.revision,masterSheets:d.masterSnapshot,pattern:d.week.timelinePattern,confirmations:d.confirmations});
const view=d=>{const r=editable(d);if(!r.ok)fail('cannot-compose');return {revision:d.revision,week:d.week,confirmations:d.confirmations,canUndo:Boolean(d.previous),plan:r.plan,editable:r.editable,candidates:r.candidates,catalog:r.catalog,base:r.base,granted:r.result.granted,issues:r.result.issues,content:publishedContent(r.plan),canPublish:false,canSubmitForReview:r.result.canSubmitForReview,publishBlockers:r.result.publishBlockers};};
const receipt=(kind,args)=>fingerprint({kind,args});
// Going back one save is itself a new save: compare first, bind to the revision
// that was compared, and never step over a change someone else saved meanwhile.
const lostItems=(now,then)=>[
 ...now.duties.flatMap(d=>{const old=then.duties.find(x=>x.id===d.id);return ['confirmed','provisional'].includes(d.decisionStatus)&&d.personIds.some(id=>!old?.personIds.includes(id))?[d.title]:[];}),
 ...now.covers.filter(c=>c.personId&&then.covers.find(x=>x.id===c.id)?.personId!==c.personId).map(c=>c.title),
 ...now.preparations.filter(p=>p.origin!=='master'&&!then.preparations.some(x=>x.id===p.id)).map(p=>p.title)];
const compareUndo=d=>{
 if(!d.previous)return {ok:false,code:'nothing-to-undo'};
 const now=view(d),then=view({...d,week:d.previous.week,confirmations:d.previous.confirmations});
 return {ok:true,now,then,lost:lostItems(now.editable,then.editable),...compareIssues({issues:now.issues,granted:now.granted},{issues:then.issues,granted:then.granted}),withdrawn:now.granted.filter(g=>!then.granted.some(x=>x.key===g.key)).map(g=>g.text),reviewToken:fingerprint({revision:d.revision,week:d.week,confirmations:d.confirmations,previous:d.previous})};
};
export function makeCommonTrialStore(backend,{today,loadMaster}){
 if(!isMemoryBackend(backend)||backend.uid!=='demo-admin')fail('trial-backend-required');
 const store=makePlanStore(backend,{today,commonTrialOnly:true,loadBasis:async()=>fail('trial-only')});
 const get=async date=>{dateCheck(date);const x=await store.readDay(date);if(x.head)fail('trial-boundary');return unpack(x.draft);};
 const save=async(d,expected,key)=>{view(d);const r=await store.saveDraft({date:d.week.serviceDate,planId:d.week.planId,text:JSON.stringify(d.week),confirmations:d.confirmations,masterVersion:d.week.masterVersion,expectedRevision:expected,expectedPublished:0,commonTrial:{schema:1,masterSnapshot:d.masterSnapshot,receipt:key,previous:d.previous??null}});return {...view({...d,revision:r.revision}),status:r.status};};
 const before=d=>({week:d.week,confirmations:d.confirmations});
 const context=async(date,id)=>{const path=sessionPath(date,id);return backend.run(async tx=>{const current=unpack(await tx.get(`operationPlanDrafts/${date}`)),base=await tx.get(path);if(!base)fail('no-session');if(base.week.masterVersion!==current.week.masterVersion||!equal(base.confirmations,current.confirmations))fail('session-basis-changed');return {base,current,masterSheets:current.masterSnapshot,pattern:current.week.timelinePattern,confirmations:current.confirmations};});};
 return {
  async initialize({week,pattern}){dateCheck(week?.serviceDate);const key=receipt('initialize',{week,pattern});const existing=await store.readDay(week.serviceDate);if(existing.head)fail('trial-boundary');if(existing.draft){const d=unpack(existing.draft);if(d.receipt===key)return {...view(d),status:'already'};fail('draft-exists');}const masterSheets=await loadMaster();const r=initializeTrialDraft({week,pattern,masterSheets});if(!r.ok)return r;return save(r.draft,0,key);},
  async read(date){return view(await get(date));},
  async openSession({date,sessionId,expectedRevision}){const path=sessionPath(date,sessionId);if(date<today())fail('day-over');return backend.run(async tx=>{const d=unpack(await tx.get(`operationPlanDrafts/${date}`));if(d.revision!==expectedRevision)fail('changed-elsewhere');const old=await tx.get(path);const base={week:d.week,revision:d.revision,confirmations:d.confirmations};if(old&&!equal(old,base))fail('session-exists');const e=editable(d);if(!e.ok)fail('cannot-compose');if(!old)tx.set(path,base);return {editable:e.editable,baseFingerprint:fingerprint(e.editable)};});},
  async previewPatch({date,sessionId,patch,confirmedDutyIds=[],adjust}){return previewWeekPatch({...await context(date,sessionId),patch,confirmedDutyIds,adjust});},
  async applyPatch({date,sessionId,patch,reviewToken,explicitDeleteIds=[],confirmedDutyIds=[],adjust}){const key=receipt('patch',{date,sessionId,patch,reviewToken,explicitDeleteIds,confirmedDutyIds,adjust:adjust??null});const saved=await get(date);if(saved.receipt===key)return {...view(saved),status:'already'};const c=await context(date,sessionId);if(c.current.receipt===key)return {...view(c.current),status:'already'};const r=applyWeekPatch({...c,patch,reviewToken,explicitDeleteIds,confirmedDutyIds,adjust});if(!r.ok)return r;if(r.revision===c.current.revision)return {...view(c.current),status:'unchanged'};return save({...c.current,week:r.week,previous:before(c.current)},c.current.revision,key);},
  async confirm({date,expectedRevision,key}){const d=await get(date),id=receipt('confirm',{date,expectedRevision,key});if(d.receipt===id)return {...view(d),status:'already'};if(d.revision!==expectedRevision)fail('changed-elsewhere');if(!view(d).issues.some(i=>(i.confirm??[]).some(x=>x.key===key)))fail('unknown-confirmation');return save({...d,confirmations:[...new Set([...d.confirmations,key])],previous:before(d)},d.revision,id);},
  async previewUndo({date,expectedRevision}){const d=await get(date);if(d.revision!==expectedRevision)fail('changed-elsewhere');return compareUndo(d);},
  async applyUndo({date,expectedRevision,reviewToken,approveLoss=false}){
   const d=await get(date),id=receipt('undo',{date,expectedRevision,reviewToken,approveLoss});
   if(d.receipt===id)return {...view(d),status:'already'};
   if(d.revision!==expectedRevision)fail('changed-elsewhere');
   const c=compareUndo(d);if(!c.ok)return c;
   if(c.reviewToken!==reviewToken)return {ok:false,code:'review-changed'};
   if(c.lost.length&&approveLoss!==true)return {ok:false,code:'delete-not-approved'};
   return save({...d,week:d.previous.week,confirmations:d.previous.confirmations,previous:before(d)},d.revision,id);
  },
  async previewMaster(date){const d=await get(date);return previewMasterRebase({draft:d,newMasterSheets:await loadMaster()});},
  async applyMaster({date,reviewToken,approved=false}){const d=await get(date),key=receipt('master',{date,reviewToken,approved});if(d.receipt===key)return {...view(d),status:'already'};const r=applyMasterRebase({draft:d,newMasterSheets:await loadMaster(),reviewToken,approved});if(!r.ok)return r;if(r.status==='unchanged')return {...view(d),status:'unchanged'};return save({...r.draft,previous:null},d.revision,key);},
  async publish(){fail('trial-only');},
 };
}
