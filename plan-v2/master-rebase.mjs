import { composeMasterWeek } from './compose-master-week.mjs';
import { fingerprint } from './patch-trial/plan-patch.mjs';
import { migratePreparationIds,migrateItemIds } from './preview-week-patch.mjs';
import { whatChanges,publishedContent } from './publish/published-content.mjs';
const clone=structuredClone;
const block=(code,detail='',extra={})=>({ok:false,code,detail,...extra});
const digest=x=>fingerprint(JSON.parse(JSON.stringify(x)));
const normalize=(v,k='')=>Array.isArray(v)?v.map(x=>normalize(x,k)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([key])=>key!=='masterVersion').map(([key,val])=>[key,normalize(val,key)])):typeof v==='string'&&k==='note'?v.replace(/[。．.]+$/u,''):v;
const projection=r=>normalize({plan:r.plan,issues:r.issues,granted:r.granted,publishBlockers:r.publishBlockers});
// The stored master snapshot is private storage metadata, never supplied by AI.
// This is an in-memory trial; database persistence and permissions are not connected.
export function initializeTrialDraft({week,revision=0,masterSheets,pattern,confirmations=[]}){
  if(!Number.isSafeInteger(revision)||revision<0)return block('invalid-revision');
  const r=composeMasterWeek({week,masterSheets,pattern,confirmations});
  if(!r.plan)return block('cannot-compose','',{issues:r.issues});
  let source;
  try{source=migrateItemIds(migratePreparationIds(week));}catch(e){return block(String(e.message));}
  source.masterVersion=r.plan.masterVersion;source.timelinePattern=pattern;
  return {ok:true,draft:{week:source,revision,masterSnapshot:clone(masterSheets),confirmations:clone(confirmations)}};
}
export function previewMasterRebase({draft,newMasterSheets}){
  if(!draft?.masterSnapshot||!draft.week?.masterVersion||!draft.week?.timelinePattern)return block('missing-trusted-basis','作成時点のマスターが確認できません。');
  const {week,revision,masterSnapshot,confirmations=[]}=draft,pattern=week.timelinePattern;
  const before=composeMasterWeek({week,masterSheets:masterSnapshot,pattern,confirmations});
  if(!before.plan)return block('old-basis-invalid','',{issues:before.issues});
  const next=clone(week);delete next.masterVersion;
  const after=composeMasterWeek({week:next,masterSheets:newMasterSheets,pattern,confirmations});
  if(!after.plan)return block('new-basis-invalid','共通マスター更新後の内容を確認してください。',{issues:after.issues});
  next.masterVersion=after.plan.masterVersion;
  const changed=before.plan.masterVersion!==after.plan.masterVersion;
  const needsApproval=digest(projection(before))!==digest(projection(after));
  const changes=whatChanges(publishedContent(before.plan),publishedContent(after.plan));
  const newIssues=after.issues.filter(i=>!before.issues.some(j=>digest(i)===digest(j)));
  return {ok:true,changed,needsApproval,changes,newIssues,
    // Actual full change is accessible to review, even if public-facing summary is unchanged.
    before:before.plan,after:after.plan,sourceCandidate:next,
    reviewToken:digest({draft,newMasterSheets,sourceCandidate:next,needsApproval})};
}
export function applyMasterRebase({draft,newMasterSheets,reviewToken,approved=false}){
  const p=previewMasterRebase({draft,newMasterSheets});
  if(!p.ok)return p;
  if(p.reviewToken!==reviewToken)return block('review-changed');
  if(p.needsApproval&&approved!==true)return block('master-change-needs-approval');
  if(!p.changed)return {ok:true,status:'unchanged',draft:clone(draft),canPublish:false};
  if(draft.revision===Number.MAX_SAFE_INTEGER)return block('revision-overflow');
  return {ok:true,status:'rebased',draft:{...clone(draft),week:p.sourceCandidate,masterSnapshot:clone(newMasterSheets),revision:draft.revision+1},canPublish:false};
}
