import { issueView } from './issue-groups.mjs';
import { randomUUID } from '../iphone-page/browser-crypto.mjs';
import { preview, prepMore } from '../leader/preview.mjs';
import { EXTENDED_NAMES } from '../extended-collections.mjs';
export const statusLabel=s=>({confirmed:'確定',provisional:'仮',proposed:'提案',undecided:'未定'})[s]??'未確認';
const exact=(x,ks)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const allowed={program:['start','end','title'],duties:['personIds'],preparations:['title','date','start','personIds'],controls:['state'],covers:['personId']};
const bad=()=>({ok:false,code:'unsupported-structured-edit',message:'この変更は共通データ試作の対応範囲外です。'});
export function parseStructured(edits,editable){
 if(!Array.isArray(edits)||edits.length<1||edits.length>20)return bad();
 const names=ids=>ids.map(id=>editable.controls.find(c=>c.id==='att-'+id)?.title??id).join('・')||'未定';
 const LABEL={start:'開始',end:'終了',title:'名前',date:'日付',personIds:'担当',state:'',personId:''},STATE={none:'なし',used:'使う',undecided:'未定'};
 const value=(field,v)=>field==='state'?STATE[v]??v:field==='personIds'&&Array.isArray(v)?names(v):field==='personId'&&v?names([v]):v??'未定';
 const operations=[],descriptions=[];
 for(const [i,e] of edits.entries()){
  if(!e||!Object.hasOwn(allowed,e.collection))return bad();
  const opId='change-'+i;
  if(e.type==='add'&&e.collection==='preparations'&&exact(e,['type','collection','record'])&&exact(e.record,['title','date','start','personIds'])){
   const id='PREP-'+randomUUID();operations.push({...e,id,opId,record:{...e.record,id}});descriptions.push('準備を追加：'+e.record.title+'／'+value('date',e.record.date)+' '+value('start',e.record.start)+'／'+value('personIds',e.record.personIds));continue;
  }
  const row=editable[e.collection].find(x=>x.id===e.id);if(!row)return bad();
  if(e.type==='remove'&&e.collection==='preparations'&&exact(e,['type','collection','id'])){
   operations.push({...e,opId});descriptions.push('準備を削除：'+row.title+'／'+value('date',row.date)+' '+value('start',row.start)+'／'+names(row.personIds));continue;
  }
  if(e.type!=='set'||!exact(e,['type','collection','id','field','value'])||!allowed[e.collection].includes(e.field))return bad();
  const old=e.field==='end'&&row.endKind!=='week'?'次の進行まで':value(e.field,row[e.field]),next=e.field==='end'&&e.value===null?'次の進行まで':value(e.field,e.value);
  operations.push({...e,opId});descriptions.push(row.title+(LABEL[e.field]?'の'+LABEL[e.field]:'')+'：'+old+' → '+next);
 }
 return {ok:true,operations,descriptions};
}
// 欠席の教師ごとに、代わりに入る人と候補。候補は並べるだけで、すすめる人は決めない。
export function coverChoices({plan,editable,candidates}){
 return plan.people.filter(p=>p.role==='教師'&&p.classId&&p.attendance==='欠席').map(t=>{
  const row=editable.covers.find(c=>c.id==='cover-'+t.id),now=plan.people.find(p=>p.id===row.personId);
  return {id:row.id,forId:t.id,name:t.name,className:t.className,personId:row.personId,personName:now?.name??null,active:now?.attendance==='参加',also:now?.classId&&now.classId!==t.classId?now.className:null,options:coverOptions(plan,candidates[row.id]??[],t.classId)};
 });
}
export const coverOptions=(plan,ids,classId)=>ids.map(id=>{const p=plan.people.find(x=>x.id===id);return {id,name:p.name,note:[p.role,p.className].filter(Boolean).join('・')+(!p.classId?'':p.classId===classId?'／同じクラス':'／兼務')};});
export function adminProjection(v,key=v.week.timelinePattern){
 const {plan,editable}=v,cue=plan.milestones.find(m=>m.key==='closing-cue'),person=id=>plan.people.find(p=>'att-'+p.id===id);
 const sourceById=new Map([...(v.week.decisions??[]),...(v.week.dayDuties??[])].map(d=>[d.target??d.id,d]));
 const decisionOrigin=d=>{const source=sourceById.get(d.id);return source&&['confirmed','provisional'].includes(source.status)?'human-week':source?'week-proposal':d.decisionStatus==='confirmed'?'master-rule':'default-proposal';};
 const morning=new Map();for(const d of plan.duties.filter(d=>d.kind==='prep')){const k=d.title+d.start;if(!morning.has(k))morning.set(k,{title:d.title,start:d.start,names:[]});morning.get(k).names.push(d.personName);}
 return {ok:true,revision:v.revision,title:plan.title,date:v.week.serviceDate,pattern:key,timelinePattern:v.week.timelinePattern,canPublish:false,canUndo:v.canUndo,cueMismatch:v.issues.some(i=>i.code==='closing-cue-mismatch')?{title:cue.title,minutes:v.base.cueMinutes}:null,morning:[...morning.values()],
  program:editable.program.map(r=>({...r,place:(plan.program.find(p=>p.key===r.id)?.placeName??null)})),
  duties:editable.duties.filter(d=>!d.off).map(d=>({...d,decisionOrigin:decisionOrigin(d),candidates:v.candidates[d.id]??[]})),preparations:editable.preparations,controls:editable.controls.map(c=>{const p=person(c.id);return p?{...c,role:p.role,className:p.className}:{...c,explicit:v.week.music?.[c.id.slice(6)]??null};}),
  offDuties:editable.duties.filter(d=>d.off),...Object.fromEntries(EXTENDED_NAMES.map(c=>[c,editable[c]])),catalog:v.catalog,
  removedProgram:(v.week.programChanges??[]).filter(c=>c.op==='remove').map(c=>({id:c.key,title:v.base.titles[c.key]??c.key,start:v.base.starts[c.key]??null})),
  covers:coverChoices(v),coverOptions:Object.fromEntries(editable.covers.map(c=>['att-'+c.id.slice(6),{id:c.id,options:coverOptions(plan,v.candidates[c.id]??[],plan.people.find(p=>'cover-'+p.id===c.id).classId)}])),
  ...issueView(v.issues),
  sections:Object.fromEntries(['people','prep','venue','teardown','flow'].map(id=>[id,preview(plan,id)])),prepDetails:plan.preparations.flatMap(p=>{const html=prepMore(plan,p);return html?[{title:p.title,html}]:[];})};
}
