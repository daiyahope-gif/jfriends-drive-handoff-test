// Isolated bridge; the stored week is the only editable source. The generated
// plan is a projection and is never directly patched or published.
import { CLASS_WORK } from './compose-week.mjs';
import { composeMasterWeek,buildMasterSettings } from './compose-master-week.mjs';
import { publishedContent,whatChanges } from './publish/published-content.mjs';
import { readMasterBasis } from './master-timeline.mjs';
import { COVER_ROLES } from './week-input.mjs';
import { setAssignees,setAttendance,canReassign } from './publish/edit-week.mjs';
import { EXTENDED,EXTENDED_NAMES,REQUIRED_PROGRAM,readExtended,applyExtended,legacyItemId } from './extended-collections.mjs';
import { fingerprint,previewPatch,applyReviewedPatch } from './patch-trial/plan-patch.mjs';

const clone=structuredClone;
const json=x=>JSON.parse(JSON.stringify(x));
const same=(a,b)=>a===undefined||b===undefined?a===b:fingerprint(json(a))===fingerprint(json(b));
const blocked=(code,detail='',extra={})=>({ok:false,code,detail,...extra});
const allowProgram=new Set(['title','start','end']);
const morePrep=['dueDate','dueTime','placeId','note'];
const allowPrep=new Set(['id','title','date','start','personIds',...morePrep]);
const editableTime=(row,k)=>row[k]??null;
const prepId=(row,i)=>row.id??'legacy-'+fingerprint(json(row)).slice(0,24)+'-'+i;
export function migratePreparationIds(week){
  const w=clone(week);
  if(w.preparations)w.preparations=w.preparations.map((p,i)=>({...p,id:prepId(p,i)}));
  if(new Set((w.preparations??[]).map(p=>p.id)).size!==(w.preparations??[]).length)throw Error('preparation-id-conflict');
  return w;
}
// 手順や資料から指せるように、使う物にも変わらない番号を付ける。中身は変えない。
export function migrateItemIds(week){
  const w=clone(week);
  if(w.items)w.items=w.items.map((r,i)=>({...r,id:legacyItemId(json(r),i,fingerprint)}));
  return w;
}
const musicNames={'TMP-PIANO':'ピアノ','TMP-DRUM':'ドラム','TMP-GUITAR':'ギター'},musicIds=Object.keys(musicNames);
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
// Decisions made by the trusted caller about the same edits, never by the patch
// itself: move the cue with dismissal, or mark which starts were moved for the user.
const noAdjust=Object.freeze({alignCue:false,shiftedBy:null,restored:[]});
const readAdjust=a=>{const r={...noAdjust,...(a??{})};return Object.keys(r).length===3&&typeof r.alignCue==='boolean'&&(r.shiftedBy===null||typeof r.shiftedBy==='string')&&Array.isArray(r.restored)&&r.restored.every(k=>typeof k==='string')?r:null;};
// Who would normally do this duty. Only orders the choices; it never assigns.
function usualPeople(target,plan,settings,master){
  const job=master.jobs.find(j=>j.id===target),extra=settings.weeklyAdditions.find(j=>j.id===target),tidy=master.teardown.find(t=>t.id===target);
  const fixed=extra?.fixedDuty??(job?.mode==='固定担当'?job.target:null),roles=extra?.roles??tidy?.roles??(job&&!fixed?job.target.split('・').filter(Boolean):[]);
  const holders=master.fixedDuties.filter(f=>f.duty===fixed).map(f=>f.personId);
  return plan.people.filter(p=>p.attendance==='参加'&&(extra?.candidates?.includes(p.id)||holders.includes(p.id)||roles.includes(p.role))).map(p=>p.id);
}
export const coverId=personId=>'cover-'+personId;
// Who may stand in for this teacher this week. The order starts near the class; it is not a recommendation.
function coverCandidates(teacher,plan){
  const order=p=>p.classId===teacher.classId?0:COVER_ROLES.indexOf(p.role)+1;
  return plan.people.filter(p=>p.id!==teacher.id&&p.attendance==='参加'&&COVER_ROLES.includes(p.role)).sort((a,b)=>order(a)-order(b)).map(p=>p.id);
}
function coverView(plan){
  const teachers=plan.people.filter(p=>p.role==='教師'&&p.classId);
  return {plan,editable:{covers:teachers.map(p=>({id:coverId(p.id),title:p.name+'の代わり',personId:plan.covers.find(c=>c.forId===p.id)?.personId??null}))},
    candidates:Object.fromEntries(teachers.map(t=>[coverId(t.id),coverCandidates(t,plan)]))};
}
export const masterPrepId=jobId=>'PREP-'+jobId;
// Stable defaults make a resend of a short natural-language preparation add
// equal to the source row after generation. Do not mutate the original patch.
function normalizePatch(patch){
  if(!Array.isArray(patch?.operations))return patch;
  return {...patch,operations:patch.operations.map(op=>op?.collection==='preparations'&&op.type==='add'&&op.record&&typeof op.record==='object'&&!Array.isArray(op.record)?{...op,record:{date:null,start:null,personIds:[],...op.record}}:op)};
}

export function readEditable({week,revision,masterSheets,pattern,confirmations=[]}) {
  const result=composeMasterWeek({masterSheets,week,pattern,confirmations});
  if(!result.plan) return blocked('cannot-compose','生成できません',{issues:result.issues});
  const basis=readMasterBasis(masterSheets,{date:week.serviceDate,pattern}), settings=buildMasterSettings(basis), plan=result.plan;
  const d=new Map(),source=migrateItemIds(week);
  for(const row of [...plan.duties,...plan.proposals,...plan.open]) {
    if(!canReassign(week,row.target,{settings,master:basis.master})) continue;
    if(!d.has(row.target)) d.set(row.target,{id:row.target,title:row.baseTitle??row.title,personIds:[],decisionStatus:row.status==='proposed'?'proposed':!row.personId?'undecided':row.status==='provisional'?'provisional':'confirmed'});
    if(row.personId&&!d.get(row.target).personIds.includes(row.personId)) d.get(row.target).personIds.push(row.personId);
  }
  // Explicit decisions are the source of truth, including an AI proposal that
  // has not become an assignment. Expose it for review but don't promote it.
  for(const row of [...(week.decisions??[]),...(week.dayDuties??[])]) {
    const key=row.target??row.id;
    if(canReassign(week,key,{settings,master:basis.master})) d.set(key,{id:key,title:d.get(key)?.title??row.title??[...basis.master.jobs,...settings.weeklyAdditions,...basis.master.teardown].find(j=>j.id===key)?.title??'名前のない仕事',personIds:[...row.personIds],decisionStatus:row.status});
  }
  // 「なし」にした楽器も、「使う」と担当者を一度に決められるように、変更の先としてだけ残す。
  for(const id of musicIds)if(week.music?.[id]==='none')d.set(id,{id,title:musicNames[id],personIds:[],decisionStatus:'undecided',off:true});
  const editable={planId:week.planId,masterVersion:plan.masterVersion,revision,sourceFingerprint:fingerprint(json(week)),
    program:[...plan.program,...plan.milestones].map(row=>({id:row.key,title:row.title,start:editableTime(row,'start'),end:editableTime(row,'end'),endKind:row.endKind??'unknown',parentId:row.parentKey??null,...(row.startOrigin?{startOrigin:row.startOrigin}:{})})),
    duties:[...d.values()],preparations:[...(week.preparations??[]).map((x,i)=>({id:prepId(x,i),title:x.title,date:x.date??null,start:x.time??null,personIds:x.personIds??[],...Object.fromEntries(morePrep.map(k=>[k,x[k]??null])),...(x.jobId?{jobId:x.jobId,origin:'week'}:{})})),
      // Master preparations are shown for editing too; an edit becomes this week's own row and the master stays as it is.
      ...plan.preparations.filter(p=>p.origin==='master').map(p=>({id:masterPrepId(p.jobId),title:p.title,date:null,start:p.time??null,personIds:[],...Object.fromEntries(morePrep.map(k=>[k,null])),jobId:p.jobId,origin:'master'}))],
    controls:[...plan.people.map(p=>({id:'att-'+p.id,title:p.name,state:p.attendance})),...musicIds.map(id=>({id:'music-'+id,title:musicNames[id],state:week.music?.[id]??(plan.duties.some(d=>d.target===id)?'used':'undecided')}))]};
  const covers=coverView(plan);editable.covers=covers.editable.covers;
  if(plan.activity) editable.program.push({id:'transition',title:'イベントへの移動',start:plan.activity.transition.start,end:plan.activity.transition.end,endKind:plan.activity.transition.end?'week':'unknown',parentId:'activity'});
  Object.assign(editable,readExtended({week:source,plan,settings,master:basis.master,dutyIds:[...d.values()].filter(r=>!r.off).map(r=>r.id)}));
  const catalog={places:basis.master.places.map(p=>({id:p.id,name:p.name})),items:basis.master.items.map(i=>({id:i.id,name:i.name,homePlaceId:i.homePlaceId})),classes:basis.master.classes.map(c=>({id:c.id,name:c.name}))};
  const candidates=Object.fromEntries([...d.keys()].map(id=>[id,usualPeople(id,plan,settings,basis.master)]));
  Object.assign(candidates,covers.candidates);
  return {ok:true,editable,plan,result,candidates,catalog,base:settings.masterTimeline};
}
const rawProgram=(week,id,field)=>{
  if(id==='transition')return week.activity?.transition?.[field];
  const found=(week.programChanges??[]).findLast(c=>c.key===id&&c.op!=='remove'&&Object.hasOwn(c,field));
  return found?found[field]:id==='activity'?week.activity?.[field]:undefined;
};
function setProgram(week,id,field,value,autoStart=null){
  if(id==='activity'&&week.activity) week.activity[field]=value;
  let found=(week.programChanges??[]).findLast(c=>c.key===id&&c.op!=='remove');
  if(found) found[field]=value;
  else if(id!=='activity') (week.programChanges??=[]).push(found={op:'set',key:id,[field]:value});
  if(field==='start'&&found){if(autoStart)found.autoStart=autoStart;else delete found.autoStart;}
}
function clearProgram(week,id,field){
  for(const c of week.programChanges??[]) if(c.key===id&&c.op==='set'){delete c[field];if(field==='start')delete c.autoStart;}
  week.programChanges=week.programChanges.filter(c=>c.op!=='set'||Object.keys(c).length>2);
  if(!week.programChanges.length)delete week.programChanges;
}
const autoStartOf=(week,id)=>(week.programChanges??[]).findLast(c=>c.key===id&&c.op==='set')?.autoStart??null;
const prepToSource=(record)=>({id:record.id,title:record.title,...(record.date!=null?{date:record.date}:{}),...(record.start!=null?{time:record.start}:{}),...(record.personIds?{personIds:[...record.personIds]}:{}),...Object.fromEntries(morePrep.filter(k=>record[k]!=null).map(k=>[k,record[k]]))});

function translate({base,current,patch,pattern,review,confirmedDutyIds,adjust,view}) {
  let week=clone(current.week), linked=[];
  // Keep a moved start's origin: the time it had before it was first moved for this change.
  const start=(id,value,as=id)=>{ // the prayer inside class follows class, so it takes the same origin
    const old=autoStartOf(week,id);
    if(adjust.restored.includes(as)){
      if(value===view.base.starts[id])clearProgram(week,id,'start');else setProgram(week,id,'start',value,{by:null,from:view.base.starts[id]});
    }else if(adjust.shiftedBy!==null&&as!==adjust.shiftedBy)setProgram(week,id,'start',value,{by:adjust.shiftedBy,from:old?.by===adjust.shiftedBy?old.from:view.editable.program.find(r=>r.id===id).start});
    else setProgram(week,id,'start',value);
  };
  const active=new Set(review.changes.filter(x=>x.state==='change').map(x=>x.opId));
  const ops=patch.operations.filter(x=>active.has(x.opId));
  if(ops.some(o=>o.collection==='preparations')){try{week=migratePreparationIds(week);}catch{return blocked("preparation-id-conflict");}}
  for(const op of ops){
    if(op.collection==='duties'&&op.field==='decisionStatus') continue;
    if(Object.hasOwn(EXTENDED,op.collection)){
      if(['items','steps','materials','layouts'].includes(op.collection))week=migrateItemIds(week);
      const r=applyExtended(week,op,{confirmedDutyIds});if(!r.ok)return blocked(r.code,r.detail);
      continue;
    }
    if(op.collection==='program'&&op.type!=='set'){const r=changeProgram(week,op,view);if(!r.ok)return r;continue;}
    if(op.collection==='program'){
      const clearsEnd=op.type==='set'&&op.field==='end'&&op.value===null&&!['activity','transition'].includes(op.id)&&rawProgram(week,op.id,'end')!==undefined;
      // The cue never moves by itself or by an ordinary edit, only together with dismissal when the user asks for that.
      const cueMove=op.id==='closing-cue'&&adjust.alignCue&&op.type==='set'&&op.field==='start';
      if(!allowProgram.has(op.field)||(op.value===null&&!clearsEnd)||clearsEnd&&(week.programChanges??[]).some(c=>c.op==='insert'&&c.key===op.id)||(op.id==='closing-cue'&&!cueMove)||(op.id==='transition'&&op.field==='title')) return blocked('unsupported-program-edit','この進行の合図・空欄化は、この試作の対象外です。');
      if(!same(rawProgram(base.week,op.id,op.field),rawProgram(current.week,op.id,op.field))) return blocked('source-conflict','同じ進行の元情報が変更されています。');
      if(pattern==='ordinary'&&op.id==='prayer'&&op.field==='start') return blocked('linked-prayer','通常週は分級の開始時刻を変更してください。');
      // 元に戻すのは開始時刻だけ。同じ行の名前や終わりの変更は、衝突ではない。
      if(op.field==='start'&&adjust.restored.includes(op.id)&&autoStartOf(current.week,op.id)?.from!==op.value) return blocked('source-conflict','自動でずらした時刻が、その後に変わっています。');
      if(op.id==='transition'){const t=(week.activity.transition??={start:view.plan.activity.transition.start});t[op.field]=op.value;continue;}
      if(clearsEnd){clearProgram(week,op.id,'end');continue;}
      if(op.field==='start')start(op.id,op.value);else setProgram(week,op.id,op.field,op.value);
      if(pattern==='ordinary'&&op.id==='class'&&op.field==='start') {
        if(!same(rawProgram(base.week,'prayer','start'),rawProgram(current.week,'prayer','start'))) return blocked('source-conflict','分級内の祈りの元時刻が変更されています。');
        start('prayer',op.value,'class');linked.push({key:'prayer',field:'start',value:op.value,reason:'分級の最初にまとめ・祈り'});
      }
    }else if(op.collection==='duties'){
      if(op.type!=='set'||op.field!=='personIds') return blocked('unsupported-duty-edit','この試作では担当者の明示的な選択のみ対応します。');
      const source=w=>[...(w.decisions??[]),...(w.dayDuties??[])].find(x=>(x.target??x.id)===op.id);
      if(!same(source(base.week),source(current.week))) return blocked('source-conflict','担当の元情報が変更されています。');
      week=setAssignees(week,op.id,op.value);
      const d=[...(week.decisions??[]),...(week.dayDuties??[])].find(x=>(x.target??x.id)===op.id);
      d.status=!op.value.length?'undecided':confirmedDutyIds.includes(op.id)?'confirmed':'proposed';
    }else if(op.collection==='controls'){
      if(op.type!=='set'||op.field!=='state')return blocked('unsupported-control');
      if(op.id.startsWith('att-')){
        const id=op.id.slice(4);
        if(!['参加','欠席','未回答'].includes(op.value)||!same(base.week.attendance?.people?.[id],current.week.attendance?.people?.[id]))return blocked('attendance-conflict');
        week=setAttendance(week,id,op.value);
        // A teacher who is no longer absent has no stand-in. The duties that go with it are shown in the review.
        if(op.value!=='欠席'&&!ops.some(o=>o.collection==='covers'&&o.id===coverId(id)))week=setCover(week,id,null);
      }else if(op.id.startsWith('music-')){
        const id=op.id.slice(6);
        // 「使う」は楽器を使うという意思だけ。だれが弾くかは担当の変更で決め、ここでは確定も解除もしない。
        if(musicIds.includes(id)&&op.value==='used'){(week.music??={})[id]='used';continue;}
        if(!musicIds.includes(id)||!['none','undecided'].includes(op.value))return blocked('unsupported-control');
        // A decided player is released only with an explicit approval of that loss (requiresDeleteApproval below).
        const decided=w=>(w.decisions??[]).find(d=>d.target===id);
        if(!same(decided(base.week),decided(current.week)))return blocked('source-conflict','担当の元情報が変更されています。');
        if(decided(week)){week.decisions=week.decisions.filter(d=>d.target!==id);if(!week.decisions.length)delete week.decisions;}
        (week.music??={})[id]=op.value;
      }else return blocked('unsupported-control');
    }else if(op.collection==='covers'){
      if(op.type!=='set'||op.field!=='personId')return blocked('unsupported-control');
      week=setCover(week,op.id.slice(6),op.value);
    }else if(op.collection==='preparations'){
      if(op.type==='add'){
        if(Object.keys(op.record).some(k=>!allowPrep.has(k))) return blocked('unsupported-prep-field','未対応の準備項目です。');
        const source=prepToSource(op.record);
        // 番号（WP-）つきで足す準備は、ほかの変更が指す別の物。同じ内容でも、人が見て選んだ時は足す。
        const duplicate=!/^WP-/.test(source.id??'')&&(week.preparations??[]).some(p=>p.title===source.title&&(p.date??null)===(source.date??null)&&(p.time??null)===(source.time??null)&&same(p.personIds??[],source.personIds??[]));
        if(duplicate)return blocked('duplicate-preparation','同じ準備が既にあります。');
        (week.preparations??=[]).push(source);
      }else if(op.type==='remove'){
        if(!week.preparations?.some(p=>p.id===op.id))return blocked('unsupported-prep-remove','共通マスターの準備は、ここでは消せません。');
        week.preparations=week.preparations.filter(p=>p.id!==op.id);
      }else if(allowPrep.has(op.field)&&op.field!=='id'){
        // 共通マスターの準備は、今週の行に写してから変える。
        const usual=view.plan.preparations.find(x=>x.origin==='master'&&masterPrepId(x.jobId)===op.id);
        if(usual){
          if(!week.preparations?.some(x=>x.id===op.id))(week.preparations??=[]).push({id:op.id,title:usual.title,jobId:usual.jobId,...(usual.time?{time:usual.time}:{})});
        }
        if(op.field==='title'&&(week.preparations??[]).some(x=>x.id===op.id&&x.jobId))return blocked('unsupported-prep-field','共通マスターの準備の名前は、ここでは変えられません。日付・時刻・担当を変えられます。');
        const p=week.preparations?.find(x=>x.id===op.id),field=op.field==='start'?'time':op.field;
        if(!p)return blocked('source-conflict');
        p.id??=op.id;
        if(op.value===null) delete p[field];else p[field]=clone(op.value);
      }else return blocked('unsupported-prep-field','未対応の準備項目です。');
    }
  }
  for(const op of ops.filter(o=>o.collection==='duties'&&o.field==='decisionStatus')){
    // Confirming a provisional duty without changing who does it: record the same people as the decision.
    const find=()=>[...(week.decisions??[]),...(week.dayDuties??[])].find(x=>(x.target??x.id)===op.id),row=view.editable.duties.find(x=>x.id===op.id);
    if(!find()&&op.value==='confirmed'&&row?.personIds.length)week=setAssignees(week,op.id,row.personIds);
    const d=find();
    const old=w=>[...(w.decisions??[]),...(w.dayDuties??[])].find(x=>(x.target??x.id)===op.id);
    if(!same(old(base.week),old(current.week)))return blocked('source-conflict');
    if(!d||op.value==='confirmed'&&!confirmedDutyIds.includes(op.id))return blocked('human-confirmation-required');
    d.status=op.value;
  }
  return {ok:true,week,linked};
}

// 進行の追加・取り外し。教師のまとめ・祈りと礼拝の骨組みは、どの週でも外せない。
function changeProgram(week,op,view){
  const all=week.programChanges??[];
  if(op.type==='remove'){
    if(REQUIRED_PROGRAM.includes(op.id))return blocked('required-program','この進行は外せません。教師のまとめ・祈りと礼拝の骨組みは、毎週残します。');
    const inserted=all.find(c=>c.op==='insert'&&c.key===op.id);
    // 外す進行の後ろに入れていた今週の進行は、その前の進行の後ろにつなぎ直す。
    week.programChanges=[...all.filter(c=>c.key!==op.id).map(c=>inserted&&c.op==='insert'&&c.after===op.id?{...c,after:inserted.after}:c),...(inserted?[]:[{op:'remove',key:op.id}])];
    if(week.programDetails){week.programDetails=week.programDetails.filter(d=>d.key!==op.id);if(!week.programDetails.length)delete week.programDetails;}
    if(!week.programChanges.length)delete week.programChanges;
    return {ok:true};
  }
  const {id,title,start,end,after}=op.record,removed=all.some(c=>c.op==='remove'&&c.key===id);
  if(removed){ // 今週外した進行を戻す。基本の時刻と違う時だけ、今週の時刻として書く。
    week.programChanges=all.filter(c=>c.key!==id);
    const own={...(title!==view.base.titles[id]?{title}:{}),...(start!==view.base.starts[id]?{start}:{}),...(end!==null?{end}:{})};
    if(Object.keys(own).length)week.programChanges.push({op:'set',key:id,...own});
    if(!week.programChanges.length)delete week.programChanges;
    return {ok:true};
  }
  if(!id.startsWith('x-')||!end)return blocked('unsupported-program-edit','今週だけの進行には、始まりと終わりの両方が要ります。');
  (week.programChanges??=[]).push({op:'insert',key:id,after,title,start,end});
  return {ok:true};
}
function setCover(week,forPersonId,personId){
  const w=clone(week),rest=(w.teacherCovers??[]).filter(c=>c.forPersonId!==forPersonId);
  if(personId)rest.push({forPersonId,personId});
  if(rest.length)w.teacherCovers=rest.sort((a,b)=>a.forPersonId<b.forPersonId?-1:1);else delete w.teacherCovers;
  return w;
}
function byIdDiff(oldRows,newRows,id){
  const a=new Map(oldRows.map(x=>[id(x),x])), b=new Map(newRows.map(x=>[id(x),x]));
  return [...new Set([...a.keys(),...b.keys()])].filter(k=>!same(a.get(k),b.get(k))).map(k=>({id:k,before:a.get(k)??null,after:b.get(k)??null}));
}
// What an issue is about, without its times or wording. The same subject with other
// details is a changed condition, not a new problem, and must not be hidden as old.
const subjectOf=i=>fingerprint([i.code,i.segment??'',i.target??'',i.personId??'',i.classId??'',i.groupId??'',i.duty??'',i.earlier??'',i.later??'',i.code==='time-overlap'||i.code==='teardown-windows-overlap'?[...(i.targets??[])].sort():[]]);
// Suggested people may differ each time; that alone does not change the condition.
const conditionsOf=({candidates,suggestion,...i})=>({...i,message:i.message.replace(/(?:案|候補|そのクラスの参加者|同じクラスの奉仕者)：[^。]*。/gu,'')});
const askedAgain={together:['time-overlap','teardown-windows-overlap'],teacher:['teacher-away-from-friends'],cover:['cover-two-classes'],support:['support-needs-confirmation'],safety:['safety-unconfirmed','safety-not-stated']};
export function compareIssues(before,after){
  const pool=new Map();
  for(const i of before.issues)pool.set(subjectOf(i),[...(pool.get(subjectOf(i))??[]),i]);
  const lost=(before.granted??[]).filter(g=>!(after.granted??[]).some(x=>x.key===g.key)).map(g=>({...g,parts:JSON.parse(g.key)}));
  const r={newIssues:[],changedIssues:[],remainingIssues:[],resolvedIssues:[]};
  for(const i of after.issues){
    const old=pool.get(subjectOf(i))?.shift();
    if(old){r[same(conditionsOf(old),conditionsOf(i))?'remainingIssues':'changedIssues'].push(i);continue;}
    const was=lost.find(g=>askedAgain[g.parts[0]]?.includes(i.code)&&(g.parts[0]==='safety'||g.parts[1]===i.personId||i.personIds?.includes(g.parts[1])));
    if(was)r.changedIssues.push({...i,message:i.message+'（前に確かめた「'+was.text+'」から条件が変わったため、もう一度確かめてください）'});
    else r.newIssues.push(i);
  }
  r.resolvedIssues=[...pool.values()].flat();
  return r;
}
export function previewWeekPatch({base,current,patch,masterSheets,pattern,confirmedDutyIds=[],confirmations=[],adjust}){
  adjust=readAdjust(adjust);if(!adjust)return blocked('invalid-adjust');
  patch=normalizePatch(patch);
  // base/current are trusted stored source snapshots, never AI-supplied copies.
  const b=readEditable({...base,masterSheets,pattern,confirmations}),c=readEditable({...current,masterSheets,pattern,confirmations});
  if(!b.ok||!c.ok)return !b.ok?b:c;
  if(!Array.isArray(patch?.operations)||patch.operations.some(o=>!o||typeof o!=='object'))return blocked('invalid-patch');
  if(!Array.isArray(confirmedDutyIds))return blocked('invalid-human-confirmation');
  if(patch.operations?.some(o=>o.collection==='duties'&&o.field==='decisionStatus')) return blocked('unsupported-ai-status','提案の承認は管理者の操作で行います。');
  const statusOps=patch.operations.filter(o=>o.collection==='duties'&&o.field==='personIds').flatMap(o=>{
    const row=c.editable.duties.find(d=>d.id===o.id);
    if(!row)return [];
    const status=!o.value.length?'undecided':confirmedDutyIds.includes(o.id)?'confirmed':same(row.personIds,o.value)?row.decisionStatus:'proposed';
    if(row.decisionStatus===status||!o.value.length&&row.decisionStatus==='undecided')return [];
    return [{opId:'status-'+o.opId,type:'set',collection:'duties',id:o.id,field:'decisionStatus',value:status}];
  });
  const effectivePatch={...patch,operations:[...patch.operations,...statusOps]};
  const review=previewPatch({base:b.editable,current:c.editable,patch:effectivePatch,allowDecisionStatus:true});
  if(!review.ok)return review;
  const translated=translate({base,current,patch:effectivePatch,pattern,review,confirmedDutyIds,adjust,view:c});
  if(!translated.ok)return translated;
  const changed=review.changes.some(x=>x.state==='change');
  if(changed){translated.week.masterVersion=c.plan.masterVersion;translated.week.timelinePattern=pattern;}
  const generated=composeMasterWeek({masterSheets,week:translated.week,pattern,confirmations});
  if(!generated.plan && generated.issues?.some(i=>i.code==='following-start-conflict'))return blocked('following-start-conflict','後ろもずらしますか？',{issues:generated.issues});
  if(!generated.plan)return blocked('recompose-rejected','変更後の計画を生成できません。',{issues:generated.issues});
  if(adjust.alignCue){
    const at=k=>[...generated.plan.program,...generated.plan.milestones].find(r=>r.key===k)?.start;
    if(minutes(at('farewell'))-minutes(at('closing-cue'))!==c.base.cueMinutes)return blocked('cue-not-aligned','声かけの時刻を解散に合わせられません。');
  }
  const derived={program:byIdDiff([...c.plan.program,...c.plan.milestones],[...generated.plan.program,...generated.plan.milestones],x=>x.key),duties:byIdDiff(c.plan.duties,generated.plan.duties,x=>x.id),preparations:{before:c.plan.preparations,after:generated.plan.preparations},other:{before:{open:c.plan.open,proposals:c.plan.proposals,items:c.plan.items},after:{open:generated.plan.open,proposals:generated.plan.proposals,items:generated.plan.items}}};
  // An unrequested assignment disappearance is blocked. An explicitly edited
  // assignment target may change assignees, and those changes remain visible.
  const editedTargets=new Set(patch.operations.filter(o=>o.collection==='duties'&&review.changes.some(c=>c.opId===o.opId&&c.state==='change')).map(o=>o.id));
  const attendanceChanges=new Set(patch.operations.filter(o=>o.collection==='controls'&&o.id.startsWith('att-')&&o.value!=='参加').map(o=>o.id.slice(4)));
  const disabledMusic=new Set(patch.operations.filter(o=>o.collection==='controls'&&o.id.startsWith('music-')&&o.value!=='used').map(o=>o.id.slice(6)));
  // 進行を外す・清掃をしない・物やグループを変えるなど、人が頼んだ変更に伴って動く担当。消えることは影響の一覧に必ず出る。
  const has=(c,f=()=>true)=>patch.operations.filter(o=>o.collection===c&&f(o)),gonePrograms=new Set(has('program',o=>o.type==='remove').map(o=>o.id)),goneDay=new Set(has('dayDuties',o=>o.type==='remove').map(o=>o.id)),tidied=has('items').length||has('cleaning').length||has('week',o=>o.field==='itemsComplete').length,regrouped=has('groups').length||has('activity').length;
  const followsRequest=d=>gonePrograms.has(d.segment)||goneDay.has(d.target)||Boolean(tidied)&&d.kind==='teardown'&&d.target.startsWith('RT-')||Boolean(regrouped)&&['transition','activity'].includes(d.kind)||has('program',o=>o.type!=='set').length>0&&generated.plan.duties.some(n=>n.target===d.target&&n.personId===d.personId);
  // Changing who stands in moves only that class's duties: the previous stand-in gives them back,
  // and a helper of the same class or group leads instead of supporting. Anything else is still unexpected.
  const active=p=>new Map(p.covers.filter(x=>x.active).map(x=>[x.forId,x])),was=active(c.plan),now=active(generated.plan);
  const movedBy=d=>{const x=was.get(d.coverFor),y=now.get(d.coverFor);return Boolean(d.coverFor)&&x?.personId===d.personId&&y?.personId!==x.personId;};
  const newIn=[...now.values()].filter(x=>was.get(x.forId)?.personId!==x.personId);
  const ledInstead=d=>newIn.some(x=>x.personId===d.personId)&&(CLASS_WORK.includes(d.target)||d.target==='TMP-CLASS-SUPPORT'||['transition','activity'].includes(d.kind)&&d.groupId)&&generated.plan.duties.some(n=>n.personId===d.personId&&n.coverFor);
  const unexpected=derived.duties.filter(d=>d.before&&!d.after&&!editedTargets.has(d.before.target)&&!attendanceChanges.has(d.before.personId)&&!disabledMusic.has(d.before.target)&&!movedBy(d.before)&&!ledInstead(d.before)&&!followsRequest(d.before));
  if(unexpected.length)return blocked('unexpected-duty-loss','「'+[...new Set(unexpected.map(d=>d.before.title))].join('」「')+'」の、指定していない人の担当まで外れるため、止めました。先にその担当を選び直してください。',{unexpected});
  // A new or changed stand-in must be able to come, as the week will be after this change. An earlier choice is
  // left as it is when that person becomes absent later; it shows up as something to fix.
  for(const op of patch.operations.filter(o=>o.collection==='covers'&&o.value!==null&&review.changes.some(x=>x.opId===o.opId&&x.state==='change'))){
    const cover=generated.plan.covers.find(x=>coverId(x.forId)===op.id);
    if(!cover?.active)return blocked('cover-person-not-attending','代わりに選んだ'+(cover?.personName??'人')+'は、この変更の後は参加になっていません。参加する人を選び直すか、代わりを「未定」にして欠席だけを保存してください。');
  }
  // 片方だけ時刻を変えた仕事は、もう片方に基本の時刻が入る。合わせた後に逆になるなら保存させない。
  const retimed=new Set(patch.operations.filter(o=>o.collection==='dutyDetails'&&['start','end'].includes(o.field)&&o.value!==null).map(o=>o.id));
  const reversed=[...generated.plan.duties,...generated.plan.open].find(d=>retimed.has(d.target)&&d.start&&d.end&&d.start>=d.end);
  if(reversed)return blocked('duty-time-reversed','「'+(reversed.baseTitle??reversed.title)+'」が、始まり'+reversed.start+'・終わり'+reversed.end+'になります。始まりと終わりを一緒に決めてください。');
  const releases=musicReleases(patch,review,current.week);
  const token=fingerprint(json({reviewToken:review.reviewToken,week:translated.week,generated,pattern,confirmedDutyIds,confirmations,adjust}));
  const compared=compareIssues(c.result,generated);
  return {ok:true,effectivePatch,reviewToken:token,...compared,needsHuman:needsHuman(patch,c.editable,confirmedDutyIds),summary:whatChanges(publishedContent(c.plan),publishedContent(generated.plan)),changes:review.changes,requiresDeleteApproval:[...review.requiresDeleteApproval,...releases],releases,linked:translated.linked,derived,issues:generated.issues,sourceCandidate:translated.week,plan:generated.plan,granted:generated.granted,coverView:coverView(generated.plan),coreReview:review.reviewToken,changed,baseEditable:b.editable,currentEditable:c.editable};
}
const musicReleases=(patch,review,week)=>patch.operations.filter(o=>o.collection==='controls'&&o.id.startsWith('music-')&&o.value!=='used'&&(week.decisions??[]).some(d=>d.target===o.id.slice(6))&&review.changes.some(x=>x.opId===o.opId&&x.state==='change')).map(o=>o.opId);
// Replacing people who already hold the duty (fixed or provisional) needs a person to say so.
const needsHuman=(patch,editable,confirmedDutyIds)=>[...patch.operations.filter(o=>o.collection==='covers'&&o.field==='personId'&&o.value!==null&&!confirmedDutyIds.includes(o.id)).flatMap(op=>{
  const row=editable.covers.find(x=>x.id===op.id);
  return row&&row.personId!==op.value?[{id:row.id,title:row.title,decisionStatus:row.personId?'confirmed':'undecided'}]:[];
}),...patch.operations.filter(o=>o.collection==='duties'&&o.field==='personIds').flatMap(op=>{
  const old=editable.duties.find(d=>d.id===op.id);
  return ['confirmed','provisional'].includes(old?.decisionStatus)&&!same(old.personIds,op.value)&&!confirmedDutyIds.includes(op.id)?[{id:old.id,title:old.title,decisionStatus:old.decisionStatus}]:[];
})];
export function applyWeekPatch({base,current,patch,masterSheets,pattern,reviewToken,explicitDeleteIds=[],confirmedDutyIds=[],confirmations=[],adjust}){
  patch=normalizePatch(patch);
  const r=previewWeekPatch({base,current,patch,masterSheets,pattern,confirmedDutyIds,confirmations,adjust});
  if(!r.ok)return r;
  if(r.reviewToken!==reviewToken)return blocked('review-changed','差分を見直してください。');
  if(!Array.isArray(explicitDeleteIds)||r.releases.some(id=>!explicitDeleteIds.includes(id)))return blocked('delete-not-approved');
  const core=applyReviewedPatch({base:r.baseEditable,current:r.currentEditable,patch:r.effectivePatch,reviewToken:r.coreReview,explicitDeleteIds,allowDecisionStatus:true});
  if(!core.ok)return core;
  if(r.needsHuman.length)return blocked('human-confirmation-required','「'+r.needsHuman.map(x=>x.title).join('」「')+'」を決めるには、人の確定が必要です。「私が確定する」を選んで、変更案を作り直してください。');
  // Returning a working-copy result is not a database write or publication.
  return {ok:true,status:core.status,week:r.sourceCandidate,revision:core.plan.revision,plan:r.plan,issues:r.issues,canPublish:false};
}

// A helper for the administrator, not an automatic assignment. The generated
// operation still goes through preview, explicit confirmation and conflict checks.
export function prayerDelegateOperation(plan,classId,personId){
  const p=plan.people.find(p=>p.id===personId);
  if(!p||p.classId!==classId||p.attendance!=='参加'||!['教師','教師補佐'].includes(p.role))
    return blocked('invalid-prayer-delegate');
  const duties=plan.duties.filter(d=>d.target==='JOB031');
  if(duties.some(d=>d.classId===classId))return blocked('class-already-covered');
  return {ok:true,operation:{type:'set',opId:'prayer-'+classId,collection:'duties',id:'JOB031',field:'personIds',value:[...new Set([...duties.map(d=>d.personId),personId])]}};
}
