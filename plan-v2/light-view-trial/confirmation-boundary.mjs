// Stage 2A, isolated fictional-data service. The loopback UI uses this boundary;
// real identity/authentication is not implemented here.
// The old service is private here; no caller-supplied humanDuty/reviewId/deletion flag.
import {randomUUID} from '../iphone-page/browser-crypto.mjs';
import {createLightView} from './service.mjs';
import {PROTOCOL_VERSION,envelopeErrors,contextData,priority,checkItems,proposalLabel} from './handoff-protocol.mjs';
import {PROTOCOL,PROTOCOL_VERSION_2,MAX_EDITS,INSTRUCTIONS_V2,isVersion2,readEnvelope,transferState,checkTransfer,transferLabel,contextDataV2,keyOf,renames} from './handoff-protocol-v2.mjs';
import {EXTENDED,placementId,wordsFor} from '../extended-collections.mjs';
import {fingerprint} from '../patch-trial/plan-patch.mjs';

const errors={'unknown-basis':'計画の基準の版が、この会話で最初に受け取ったものと違います。渡された基準（basis）のまま渡し直してください。','leftover-conflict':'前の版でまだ保存していない変更と、続きの変更を合わせられません。前の版を先に保存するか、最初からの変更を全部入れて（basedOnVersionを0にして）渡し直してください。','superseded-version':'この会話の、より新しい版が届いています。古い版の確認からは保存しません。「届いた計画」を開き直して、新しい版を確かめてください。','older-version':'この会話の、より新しい版をすでに受け取っています。古い版では上書きしません。','version-content-mismatch':'同じ番号の版なのに、中身が前と違います。どちらが正しいか決められないため、受け取りません。版の番号を一つ増やして渡し直してください。','missing-intermediate':'間の版がまだ届いていません。届いていない版から順に渡すか、最初からの変更を全部入れて（basedOnVersion を0にして）渡し直してください。','intermediate-not-applied':'前の版をまだ保存していません。先に前の版を確かめて保存するか、最初からの変更を全部入れて渡し直してください。','different-plan':'この受け渡しは、別の日・別の計画のものです。','ledger-full':'受け渡しの記録がいっぱいです。','unknown-handoff':'受け渡しが見つかりません。','unsupported-proposal':'対応していない変更案です。入力は保存されていません。','invalid-selection':'反映する変更を選び直してください。','effect-not-acknowledged':'外れる内容を含め、変更案をもう一度確認してください。','unknown-target':'変更する項目が見つかりません。','conflicting-proposal':'同じ項目の変更が重複しています。','stale-proposal':'別の画面で先に保存されました。最新を読み直してください。','stale-confirmation':'この確認は期限切れ、または別の変更案で置き換えられました。未保存の変更は反映されていません。最新の計画で選び直してください。'};
const no=code=>({ok:false,code,message:errors[code]??'変更案を確認し直してください。未保存の変更は反映されていません。',reload:['superseded-version','stale-proposal','stale-confirmation','recheck-required'].includes(code)});
const exact=(x,keys)=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const copy=structuredClone;
// All compared records are JSON-shaped. Keep browser and Node comparison identical.
const equal=(a,b)=>Object.is(a,b)||Boolean(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k])));
const collections={program:['start','end','title'],duties:['personIds'],preparations:['title','date','start','personIds'],controls:['state'],covers:['personId']};
const short=x=>typeof x==='string'&&x.length>0&&x.length<=500;
const ids=x=>Array.isArray(x)&&x.length<=30&&x.every(short)&&new Set(x).size===x.length;
const valueOk=(field,value)=>field==='personIds'?ids(value):field==='personId'?value===null||short(value):field==='start'||field==='end'||field==='date'?value===null||short(value):short(value);
function validEdit(e){
 if(!e||!Object.hasOwn(collections,e.collection))return false;
 if(e.type==='add')return e.collection==='preparations'&&exact(e,['type','collection','record'])&&exact(e.record,['title','date','start','personIds'])&&short(e.record.title)&&valueOk('date',e.record.date)&&valueOk('start',e.record.start)&&ids(e.record.personIds);
 if(e.type==='remove')return e.collection==='preparations'&&exact(e,['type','collection','id'])&&short(e.id);
 return e.type==='set'&&exact(e,['type','collection','id','field','value'])&&short(e.id)&&collections[e.collection].includes(e.field)&&valueOk(e.field,e.value);
}
const sorted=x=>[...x].sort();
// 「書いていない・未定・空の一覧」を、値の比べ方では同じに扱う。
const blank=v=>v===undefined||Array.isArray(v)&&!v.length?null:v;
// その日だけの仕事の担当は duties で変えるので、同じ物として追う。
const thing=e=>keyOf(e).replace(/^dayDuties\//,'duties/');
const fieldKey=e=>thing(e)+(e.type==='set'?'/'+e.field:'');
function rowDiff(before=[],after=[],key){
 const b=new Map(before.map(x=>[key(x),x])),a=new Map(after.map(x=>[key(x),x]));
 return [...new Set([...b.keys(),...a.keys()])].sort().flatMap(id=>{
  const old=b.get(id)??null,next=a.get(id)??null;
  return equal(old,next)?[]:[{id,before:old,after:next}];
 });
}
// Compare actual source records, effective assignments and valid issue confirmations.
// A retained decision is not described as deleted merely because its duty is inactive.
function effects({before,after}){
 const source=[],impact=[];
 for(const [field,key] of [['decisions',x=>x.target],['dayDuties',x=>x.target??x.id],['teacherCovers',x=>x.forPersonId],['preparations',x=>x.id??JSON.stringify(x)],['programChanges',x=>x.key]]){
  for(const d of rowDiff(before.week[field],after.week[field],key)){
   source.push({id:field+':'+d.id,field,before:d.before,after:d.after});
   if(d.before&&!d.after)impact.push({id:'source:'+field+':'+d.id,kind:'source-removed',before:d.before,after:null});
   else if(d.before&&d.after&&(['decisions','dayDuties'].includes(field)&&d.before.personIds?.some(id=>!d.after.personIds?.includes(id))||field==='teacherCovers'&&d.before.personId!==d.after.personId))impact.push({id:'source:'+field+':'+d.id,kind:'source-choice-changed',before:d.before,after:d.after});
  }
 }
 const words=wordsFor({...before.editable,catalog:before.catalog}),rowTitle=(c,r)=>words.title(c,{...r,id:r.key??r.target??r.id});
 for(const [name,field,key] of [['details','programDetails',x=>x.key],['dutyDetails','dutyDetails',x=>x.target],...['songs','steps','materials','layouts'].map(c=>[c,c,x=>x.id]),['items','items',x=>x.id??JSON.stringify(x)],['placements','placeOverrides',placementId]]){
  // 番号のなかった物に番号が付くだけの変化は、中身の変更として見せない。
  const plainRows=(rows=[])=>name==='items'?rows.map(({id,...r})=>JSON.stringify(r)):null,was=plainRows(before.week[field]),now=plainRows(after.week[field]);
  for(const d of rowDiff(before.week[field],after.week[field],key)){
   if(name==='items'&&(d.before&&!d.before.id&&now.includes(JSON.stringify(d.before))||!d.before&&d.after&&was.includes(JSON.stringify((({id,...r})=>r)(d.after)))))continue;
   source.push({id:field+':'+d.id,field,before:d.before,after:d.after});
   if(d.before&&!d.after)impact.push({id:'source:'+field+':'+d.id,kind:'source-removed',before:d.before,after:null,description:(name==='details'?before.plan.program.find(r=>r.key===d.id)?.title??d.id:rowTitle(name,d.before))+'の今週の内容が外れます。'});
  }
 }
 for(const key of ['attendance','music','activity','available','cleaning','title','itemsComplete'])if(!equal(before.week[key],after.week[key]))source.push({id:key,field:key,before:before.week[key]??null,after:after.week[key]??null});
 const duties=rowDiff(before.plan.duties,after.plan.duties,x=>x.id);
 for(const d of duties){
  if(d.before&&(!d.after||d.before.personId!==d.after.personId)){
   const retained=[...(after.week.decisions??[]),...(after.week.dayDuties??[])].some(x=>(x.target??x.id)===d.before.target&&x.personIds?.includes(d.before.personId))||(after.week.teacherCovers??[]).some(x=>x.forPersonId===d.before.coverFor&&x.personId===d.before.personId);
   impact.push({id:'duty:'+d.id,kind:retained?'inactive-source-retained':'effective-duty-lost',before:d.before,after:d.after});
  }
 }
 for(const d of rowDiff(before.granted??[],after.granted??[],x=>x.key))if(d.before&&!d.after)impact.push({id:'confirmation:'+d.id,kind:'confirmation-no-longer-valid',before:d.before,after:null});
 const people=before.plan.people;
 const name=id=>people.find(p=>p.id===id)?.name??id;
 const names=xs=>(xs??[]).map(name).join('・')||'未定';
 for(const i of impact){
  const old=i.before;
  if(i.description)continue;
  if(i.kind==='confirmation-no-longer-valid')i.description='前に確かめた内容が無効になります：'+old.text;
  else if(i.id.startsWith('duty:'))i.description=(old.start?old.start+' ':'')+old.title+'：'+(old.personName??name(old.personId))+'の担当が外れます'+(i.kind==='inactive-source-retained'?'（元の担当決定は保持）':'');
  else if(i.id.startsWith('source:teacherCovers:'))i.description=name(old.forPersonId)+'の代わり：'+name(old.personId)+' → '+(i.after?name(i.after.personId):'解除');
  else if(i.id.startsWith('source:decisions:')||i.id.startsWith('source:dayDuties:')){
   const title=before.editable?.duties.find(d=>d.id===(old.target??old.id))?.title??old.title??old.target??old.id;
   i.description=title+'の元の担当決定：'+names(old.personIds)+' → '+(i.after?names(i.after.personIds):'解除');
  }else if(i.id.startsWith('source:preparations:'))i.description='今週の準備「'+old.title+'」の指定が外れます。';
  else if(i.id.startsWith('source:programChanges:'))i.description='今週の「'+(before.editable?.program.find(r=>r.id===old.key)?.title??old.key)+'」の指定が外れます。';
 }
 // Display groups are independent of the full, exact acknowledgement required for save.
 const groups=new Map();
 const autoOnly=row=>row?.autoStart&&!Object.hasOwn(row,'end')&&!Object.hasOwn(row,'title');
 for(const i of impact.filter(i=>!i.id.startsWith('duty:'))){
  if(i.id.startsWith('source:programChanges:')&&autoOnly(i.before))continue;
  if(i.id.startsWith('source:decisions:')&&i.before.status==='proposed')continue;
  groups.set(i.id,i.description);
 }
 // A field can be removed without removing its parent row. This does not change
 // the acknowledgement IDs (explicit loss already covers it).
 for(const d of source.filter(d=>d.before&&d.after&&['preparations','programChanges'].includes(d.field))){
  const fields=(d.field==='preparations'?['date','time','personIds','dueDate','dueTime','placeId','note']:['start','end','title']).filter(k=>d.before[k]!=null&&(d.after[k]==null||k==='personIds'&&d.before[k].some(id=>!d.after[k]?.includes(id)))&&!(k==='start'&&d.before.autoStart));
  if(fields.length)groups.set('source:'+d.id,(d.field==='preparations'?'今週の準備「'+d.before.title:'今週の「'+(before.editable?.program.find(r=>r.id===d.before.key)?.title??d.before.key))+'」の'+fields.map(k=>({date:'日付',time:'時刻',personIds:'担当',dueDate:'期限の日',dueTime:'期限の時刻',placeId:'場所',note:'補足',start:'開始時刻',end:'終了時刻',title:'名前'}[k])).join('・')+'の指定が外れます。');
 }
 const retainedGroups=new Map();
 for(const i of impact.filter(i=>i.id.startsWith('duty:'))){
  const old=i.before;
  let key;
  for(const field of ['decisions','dayDuties']){
   const row=(before.week[field]??[]).find(x=>(x.target??x.id)===old.target&&x.personIds?.includes(old.personId));
   if(row&&row.status!=='proposed'){key='source:'+field+':'+(row.target??row.id);break;}
  }
  const cover=(before.week.teacherCovers??[]).find(x=>x.forPersonId===old.coverFor&&x.personId===old.personId);
  if(cover){
   key='source:teacherCovers:'+cover.forPersonId;
   if(!groups.has(key))groups.set(key,name(cover.forPersonId)+'の代わり：'+name(cover.personId)+'の担当が外れます（元の代替決定は保持）');
  }
  if(key&&!groups.has(key)){
   const g=retainedGroups.get(key)??{title:before.editable?.duties.find(x=>x.id===old.target)?.title??old.title,people:new Set()};
   g.people.add(old.personName??name(old.personId));retainedGroups.set(key,g);
  }
 }
 for(const [key,g] of retainedGroups)groups.set(key,g.title+'：'+[...g.people].join('・')+'の担当が外れます（元の担当決定は保持）');
 return {source,duties,impact,importantImpacts:[...groups.values()]};
}
function beforeValue(state,e){
 if(e.type==='add')return null;
 let row=state[e.collection]?.find(x=>x.id===e.id);
 if(e.collection==='covers'&&!row){
  const c=Object.values(state.coverOptions??{}).find(x=>x.id===e.id);
  if(c)row={id:e.id,personId:null,title:state.controls.find(x=>x.id==='att-'+e.id.slice(6))?.title};
 }
 return !row?undefined:e.type==='remove'?row:row[e.field];
}
const sourceStamp=(w,e)=>{
    if(e.collection==='duties')return [...(w.decisions??[]),...(w.dayDuties??[])].find(x=>(x.target??x.id)===e.id);
    if(e.collection==='covers')return (w.teacherCovers??[]).find(x=>x.forPersonId===e.id.slice(6));
    if(e.collection==='controls'&&e.id.startsWith('att-'))return w.attendance?.people?.[e.id.slice(4)];
    if(e.collection==='controls'&&e.id.startsWith('music-'))return w.music?.[e.id.slice(6)];
    if(e.collection==='program'){
     const row=w.programChanges?.find(x=>x.key===e.id),r=e.id==='activity'?w.activity:e.id==='transition'?w.activity?.transition:row;
     return {value:r?.[e.field],auto:e.field==='start'?row?.autoStart:undefined};
    }
    return undefined;
   };
   const stamp=(s,w,e)=>{
    if(e.type==='add')return s.preparations.filter(r=>['title','date','start','personIds'].every(k=>equal(r[k],e.record[k]))).map(r=>r.id).sort();
    const r=contextData(s)[e.collection].find(x=>x.id===e.id);
    if(!r)return undefined;
    return {source:sourceStamp(w,e),value:beforeValue(s,e),decisionStatus:r.decisionStatus,decisionOrigin:r.decisionOrigin,startOrigin:r.startOrigin,endKind:r.endKind,origin:r.origin,parentId:r.parentId};
   };

// いまの値と同じで、保存しても何も変わらない変更。仮・提案の担当を人が確定する場合や、終わりを初めて決める場合は含めない。
function unchangedEdit(x,state){
 const e=x.edit;
 if(x.aliases?.length>1)return false;
 // 番号つきの追加（版2）は、ほかの変更がその番号を指すので、中身が同じでも別の物として残す。
 if(e.type==='add')return e.collection==='preparations'&&e.record.id===undefined&&state.preparations.some(r=>r.title===e.record.title&&r.date===e.record.date&&r.start===e.record.start&&equal(r.personIds,e.record.personIds)&&['dueDate','dueTime','placeId','note'].every(k=>(r[k]??null)===(e.record[k]??null)));
 if(e.type!=='set')return false;
 const row=state[e.collection]?.find(r=>r.id===e.id);
 if(e.collection==='program'&&e.field==='end'&&row?.endKind!=='week')return e.value===null;
 if(e.collection==='duties')return equal(row.personIds,e.value)&&(row.decisionStatus==='confirmed'||!e.value.length&&row.decisionStatus==='undecided');
 return equal(beforeValue(state,e)??null,e.value);
}
// 人が決めた担当・代わりが外れうる変更に添える一言。
function impactOf(e,rows){
 const protectedDuties=rows.duties.filter(d=>d.decisionOrigin==='human-week'&&d.personIds.length&&(
  e.collection==='controls'&&e.id.startsWith('music-')&&e.value!=='used'&&d.id===e.id.slice(6)||
  e.collection==='controls'&&e.id.startsWith('att-')&&e.value!=='参加'&&d.personIds.includes(e.id.slice(4))));
 const protectedCover=e.collection==='controls'&&e.id.startsWith('att-')&&e.value!=='参加'&&rows.covers.some(c=>c.personId===e.id.slice(4)||c.id==='cover-'+e.id.slice(4)&&c.personId);
 const impactNotes=protectedDuties.map(d=>'人が決めた担当：'+d.title+'（'+d.personIds.map(id=>rows.controls.find(c=>c.id==='att-'+id)?.title??id).join('・')+'）'+(e.id.startsWith('music-')&&e.value==='none'?'が外れます。':'が外れる可能性があります。'));
 if(protectedCover)impactNotes.push('人が決めた代わりの担当に影響する可能性があります。');
 return impactNotes;
}
// 一件ずつ見なくてよい、まだ決まっていない所への変更だけを「まとめて選ぶ」の対象にする。
function bulkable(e,row,source){
 const explicitControl=e.collection==='controls'&&(e.id.startsWith('att-')?Object.hasOwn(source.attendance?.people??{},e.id.slice(4)):e.id.startsWith('music-')&&Object.hasOwn(source.music??{},e.id.slice(6)));
 return !explicitControl&&e.type!=='remove'&&e.collection!=='program'&&e.collection!=='covers'&&(e.collection!=='duties'||row?.decisionStatus==='undecided'||row?.decisionStatus==='proposed');
}
// 現場で見て確かめた事実は、空いている欄への追加でも一件ずつ選ぶ。
const witnessed=e=>{const now=k=>e.type==='add'?e.record[k]:e.type==='set'&&e.field===k?e.value:undefined;return e.collection==='items'&&now('status')==='ready'||e.collection==='materials'&&now('status')==='registered'||e.collection==='week'&&now('itemsComplete')===true;};
const humanChoice=(x,rows,now)=>{const l=proposalLabel(rows[x.edit.collection].find(r=>r.id===x.edit.id),{...x.edit,value:now},rows,x.edit.value);return {index:x.index,title:l.title,proposed:l.before,chosen:l.after,message:'AIの案とは別の人を選んで保存しました。この決定を残します。'};};
// 版2の照合。全項目の行をそのまま比べる。担当・代わり・参加・進行は、版1と同じく決まり方（人の確定など）も比べる。
function stampV2(state,week,e){
 if(e.type==='add')return state[e.collection].find(r=>r.id===e.record.id)??null;
 const row=state[e.collection].find(r=>r.id===e.id)??null;
 if(e.type==='remove')return row;
 // この週だけの仕事は、担当に関わる所だけを比べる。場所や時刻の変更で、担当の変更を止めない。
 const own=e.collection==='duties'&&(week.dayDuties??[]).find(x=>x.id===e.id),from=own?{personIds:own.personIds??[],status:own.status??null}:sourceStamp(week,e)??null;
 return ['program','duties','controls','covers'].includes(e.collection)?{at:stampRow(state,e),from}:row?.[e.field]??null;
}
function stampRow(state,e){
 const r=state[e.collection].find(x=>x.id===e.id);
 return e.collection==='program'?r&&{value:r[e.field],startOrigin:r.startOrigin??null,endKind:e.field==='end'?r.endKind:null}:e.collection==='duties'?r&&{value:r.personIds,status:r.decisionStatus}:beforeValue(state,e)??null;
}

export async function createConfirmationBoundary(){
 let observed;
 const core=await createLightView({observeReview:(id,data)=>{observed={id,data};}});
 const batches=new Map(),reviews=new Map(),activeDirect=new Map(),contexts=new Map(),ledger=new Map();
 const keep=(map,id,value)=>{while(map.size>=40)map.delete(map.keys().next().value);map.set(id,value);};
 // Serialise review/save across the isolated facade, including the observation hook.
 let tail=Promise.resolve();
 const serial=fn=>{const p=tail.then(fn);tail=p.catch(()=>{});return p;};
 const run=fn=>serial(async()=>{try{return await fn();}catch{return no('recheck-required');}});
 const finishReview=(p,pattern,revision,extra={})=>{
  if(!p.ok)return p;
  if(observed?.id!==p.reviewId||!observed.data)return no('review-unavailable');
  const diff=effects(observed.data),confirmationId=randomUUID();
  for(const [i,description] of p.removed.entries())diff.impact.push({id:'explicit-loss:'+i,kind:'explicit-loss',description});
  const effectIds=sorted(diff.impact.map(x=>x.id));
  keep(reviews,confirmationId,{pattern,revision,reviewId:p.reviewId,effectIds,used:false,undo:Boolean(p.undo)});
  const {reviewId,humanDuty,...visible}=p;
  return copy({...visible,confirmationId,...extra,...diff,effectIds});
 };
 const revoke=id=>{if(id&&!reviews.get(id)?.used)reviews.delete(id);};
 // A direct edit is made in the human UI, not imported from AI. All supplied
 // edits are shown together before the one save; optional adjustments are explicit.
 const validAdjustments=a=>{
  if(!a||Object.getPrototypeOf(a)!==Object.prototype||!Object.keys(a).every(k=>['alignCue','shiftFollowing','restoreFollowing','covers'].includes(k))||['alignCue','shiftFollowing','restoreFollowing'].some(k=>Object.hasOwn(a,k)&&typeof a[k]!=='boolean')||a.shiftFollowing&&a.restoreFollowing)return false;
  if(Object.hasOwn(a,'covers')&&(!Array.isArray(a.covers)||a.covers.length>10||a.covers.some(c=>!exact(c,['id','personId'])||!short(c.id)||!valueOk('personId',c.personId))||new Set(a.covers.map(c=>c.id)).size!==a.covers.length))return false;
  return true;
 };
 const direct=(input,structured)=>run(async()=>{
  const keys=['pattern','revision',structured?'edits':'text'];
  if(!input||!Object.keys(input).every(k=>keys.includes(k)||k==='adjustments')||!keys.every(k=>Object.hasOwn(input,k))||typeof input.pattern!=='string'||!Number.isInteger(input.revision))return no('invalid-direct-edit');
  if(!validAdjustments(input.adjustments??{}))return no('invalid-adjustment');
  if(structured?(!Array.isArray(input.edits)||input.edits.length>20||!input.edits.every(validEdit)):typeof input.text!=='string'||input.text.length>500)return no('invalid-direct-edit');
  input=copy(input);
  const key=input.pattern+':'+(structured?'admin':'light');
  revoke(activeDirect.get(key));
  if((await core.adminState(input.pattern)).revision!==input.revision)return no('stale-proposal');
  observed=null;
  const {adjustments,...request}=input;
  const p=await (structured?core.prepareStructured:core.prepare)({...request,...adjustments,humanDuty:true});
  const r=finishReview(p,input.pattern,input.revision);
  if(r.ok)activeDirect.set(key,r.confirmationId);
  return r;
 });
 const receive=async input=>{
  // Import is read-only with respect to the week. Unknown types/targets are rejected, not truncated.
   if(!exact(input,['pattern','revision','edits'])||typeof input.pattern!=='string'||!Number.isInteger(input.revision)||!Array.isArray(input.edits)||input.edits.length<1||input.edits.length>20||!input.edits.every(validEdit))return no('unsupported-proposal');
   input=copy(input);
   const state=await core.adminState(input.pattern);
   if(!state.ok||state.revision!==input.revision)return no('stale-proposal');
   const keys=input.edits.map((e,i)=>e.type==='add'?'add:'+i:e.collection+':'+e.id+':'+(e.field??'*'));
   if(new Set(keys).size!==keys.length||input.edits.some(e=>e.type==='remove'&&input.edits.some(f=>f!==e&&f.collection===e.collection&&f.id===e.id)))return no('conflicting-proposal');
   const operations=input.edits.map((e,i)=>({id:'op-'+i,edit:copy(e),before:beforeValue(state,e),selected:false,priority:e.collection==='program'||e.type==='remove'||e.collection==='duties'||e.collection==='covers'||e.collection==='controls'}));
   if(operations.some(o=>o.before===undefined))return no('unknown-target');
   const batchId=randomUUID();
   keep(batches,batchId,{pattern:input.pattern,revision:input.revision,operations});
   return copy({ok:true,batchId,pattern:input.pattern,revision:input.revision,operations:[...operations].sort((a,b)=>Number(b.priority)-Number(a.priority))});
 };
 const proposal={receive:input=>run(()=>receive(input))};

 // ---- 第4段階：全項目のまとめての受け渡し（版2） ----
 // 受け渡しの記録。版・基準・中身の指紋は、アプリが受け取った時に自分で記す。AIの申告だけで版を進めない。
 const entrySummary=e=>{const v=e.versions.get(e.latest),name=v?.edits.find(x=>x.edit.collection==='week'&&x.edit.field==='title')?.edit.value;return {handoffId:e.handoffId,version:e.latest,key:e.key,date:e.date,timelinePattern:e.pattern,isNew:e.kind==='new',title:name??e.title,settled:v?.settled===true};};
 const exportTransfer=async input=>{
  const state=await core.adminState(input.pattern),basis=await core.handoffBasis(input.pattern);
  if(!state.ok||!basis||basis.revision!==input.revision)return no('stale-proposal');
  const contextId=randomUUID(),snapshot={contextId,...basis,pattern:state.timelinePattern};
  keep(contexts,contextId,{key:input.pattern,basis:snapshot,state:copy(state),source:await core.handoffSource(input.pattern),consumed:[],previousConsumed:[]});
  return copy({ok:true,protocol:PROTOCOL,protocolVersion:PROTOCOL_VERSION_2,basis:{kind:'existing',...snapshot},data:contextDataV2(state),instructions:INSTRUCTIONS_V2});
 };
 // まだない週の材料。会話はここから始める。計画は作らず、基本の草案と共通マスターの版だけを渡す。
 const exportNewWeek=async input=>{
  const draft=await core.createWeek({date:input.date,pattern:input.pattern},{dryRun:true});
  if(!draft.ok)return draft;
  return copy({ok:true,protocol:PROTOCOL,protocolVersion:PROTOCOL_VERSION_2,basis:{kind:'new',pattern:input.pattern,date:input.date,masterVersion:draft.masterVersion},assumptions:draft.assumptions,data:contextDataV2(draft.state),instructions:INSTRUCTIONS_V2});
 };
 const versionProblem=(entry,input,hash)=>{
  const {version,basedOnVersion}=input.transfer,b=input.basis;
  if(!entry)return basedOnVersion===0?null:'missing-intermediate';
  if(entry.kind!==b.kind||entry.date!==b.date||entry.pattern!==b.pattern||b.kind==='existing'&&entry.contextId!==b.contextId)return 'different-plan';
  // 基準はアプリが発行した時のまま。新しい週は、草案を作った共通マスターの版を後から名乗る時だけ認める。
  if(!equal(entry.basis,b)&&!(b.kind==='new'&&b.masterVersion===entry.ctx.basis.masterVersion))return 'unknown-basis';
  const seen=entry.versions.get(version);
  if(seen)return seen.hash!==hash?'version-content-mismatch':version<entry.latest?'older-version':null;
  if(version<entry.latest)return 'older-version';
  if(basedOnVersion===0)return null;
  if(basedOnVersion!==entry.latest)return 'missing-intermediate';
  const last=entry.versions.get(entry.latest);
  return !last.input.edits.length||entry.ctx.consumed.some(v=>v.version===entry.latest)||last.settled?null:'intermediate-not-applied';
 };
 const receiveTransfer=async input=>{
  const read=readEnvelope(input),notes=n=>({questions:list(n?.questions),suggestions:list(n?.suggestions),unhandled:Array.isArray(n?.unhandled)?n.unhandled.filter(x=>x&&typeof x.text==='string'&&typeof x.reason==='string').slice(0,100):[]}),list=x=>Array.isArray(x)?x.filter(t=>typeof t==='string').slice(0,100):[];
  if(read.errors.length)return {...no('unsupported-proposal'),errors:read.errors,...(read.errors[0].field==='受け渡し'?{}:copy(notes(input)))};
  input=copy(input);
  const {handoffId,version}=input.transfer,hash=fingerprint(input),old=ledger.get(handoffId),problem=versionProblem(old,input,hash);
  if(problem)return {...no(problem),...notes(input)};
  if(old?.versions.has(version))return evaluate(old,'already');
  if(!old&&ledger.size>=200)return {...no('ledger-full'),...notes(input)};
  let entry=old,draft=null;
  if(!entry){
   let ctx;
   if(input.basis.kind==='new'){
    draft=await core.createWeek({date:input.basis.date,pattern:input.basis.pattern,masterVersion:input.basis.masterVersion},{dryRun:true});
    if(!draft.ok)return {...draft,...notes(input)};
    ctx={key:draft.key,basis:null,state:copy(draft.state),source:null,consumed:[],previousConsumed:[]};
   }else{
    ctx=contexts.get(input.basis.contextId);const {kind,...claimed}=input.basis;
    if(!ctx||!equal(ctx.basis,claimed))return {...no('stale-proposal'),...notes(input)};
    // 何を保存したかの記録は、受け渡しごとに分ける。同じ計画から始めた別の会話の保存を、自分の保存と取り違えない。
    ctx={...ctx,consumed:[],previousConsumed:[]};
   }
   entry={handoffId,basis:input.basis,kind:input.basis.kind,contextId:input.basis.contextId??null,date:input.basis.date,pattern:input.basis.pattern,key:ctx.key,ctx,title:ctx.state.title,latest:0,versions:new Map(),assumptions:draft?.assumptions??[]};
  }
  const previous=entry.versions.get(entry.latest),next={hash,input,edits:read.edits,carried:{questions:[],suggestions:[]},left:[]};
  // 前の版の残りと合わせる前に、届いた変更だけで確かめる。合わせた後では、食い違いが見えなくなる。
  const twice=doubled(read.edits);
  if(twice)return {...no(twice.code),errors:twice.errors,...notes(input)};
  if(previous){
   const then=await evaluate(entry,'opened');
   if(!then.ok)return {...then,...notes(input)};
   for(const k of ['questions','suggestions'])next.carried[k]=[...new Set([...previous.carried[k],...previous.input[k]])].filter(t=>!input[k].includes(t));
   const open=[...then.operations,...then.conflicts],waiting=unsaved(previous,entry.ctx.state,new Set(open.map(o=>o.index)));
   if(input.transfer.basedOnVersion){
    const merged=continued(waiting,read.edits,entry.ctx.state,transferState(await core.adminState(entry.key)));
    if(merged.errors||merged.edits.length>MAX_EDITS)return {...no('leftover-conflict'),...(merged.errors?{errors:merged.errors}:{}),...notes(input)};
    next.edits=merged.edits;
   }
   // 全部入りは置き換え。ただし、保存しないまま書かれなくなった変更は、足す物の中の一つの欄でも、黙って消さずに知らせる。
   const gone=new Map(previous.left.map(x=>[fieldKey(x.edit),x]));
   if(!input.transfer.basedOnVersion)for(const x of waiting)gone.set(fieldKey(x.edit),{edit:x.edit,given:x.given,...(({title,after})=>({title,after}))(open.find(o=>o.index===x.index)?.display??{title:'前の版の変更',after:''})});
   next.left=[...gone.values()].flatMap(x=>unwritten(x,read.edits,entry.ctx.state));
  }
  const mine=read.edits.length,leftover=x=>x.index>=mine;
  const staged={...entry,latest:version,versions:new Map(entry.versions).set(version,next)};
  // 中身の検査に通るまで、記録も新しい週の草案も作らない。
  const first=inspect(staged,entry.ctx.state,entry.ctx.consumed.length>0);
  if(first?.errors.some(leftover))return {...no('leftover-conflict'),...notes(input)};
  if(first)return {...no(first.code),errors:first.errors,...notes(input)};
  if(draft){
   const made=await core.createWeek({date:entry.date,pattern:entry.pattern,masterVersion:input.basis.masterVersion});
   if(!made.ok)return {...made,...notes(input)};
   Object.assign(entry.ctx,{basis:await core.handoffBasis(entry.key),state:copy(await core.adminState(entry.key)),source:await core.handoffSource(entry.key)});
  }
  const before={latest:entry.latest,versions:entry.versions};
  Object.assign(entry,{latest:version,versions:staged.versions});
  const r=await evaluate(entry,draft?'created':'received');
  if(r.ok)ledger.set(handoffId,entry);else Object.assign(entry,before);
  return !r.ok&&r.errors?.some(leftover)?{...no('leftover-conflict'),...notes(input)}:r;
 };
 // 前の版のうち、まだ保存していない変更。分級と連動する祈りは、分級と一緒に残す。
 function unsaved(version,base,open){
  return linkPrayer(version.edits,base).raw.filter(x=>open.has(x.index)).flatMap(x=>x.aliases.map(a=>({...version.edits.find(y=>y.edit===a),index:x.index})));
 }
 // 前の版の変更のうち、新しい版のどこにも書かれていない部分。
 function unwritten(old,edits,base){
  const e=old.edit,about=edits.filter(x=>thing(x.edit)===thing(e)),added=about.find(x=>x.edit.type==='add');
  if(about.some(x=>x.edit.type==='remove'))return [];
  if(e.type==='set')return about.some(x=>x.edit.type==='set'?x.edit.field===e.field:x.given.includes(e.field))?[]:[old];
  if(e.type==='remove')return about.length?[]:[old];
  if(!added)return [old];
  const state=transferState(base),shown={...state,[e.collection]:[...state[e.collection].filter(r=>r.id!==e.record.id),e.record]};
  return Object.entries(e.record).filter(([k,v])=>k!=='id'&&blank(v)!==null&&!written(added,k)).map(([field,value])=>{
   const edit={type:'set',collection:e.collection,id:e.record.id,field,value},l=transferLabel(edit,shown,null,[e]);return {edit,title:l.title,after:l.after};});
 }
 // 物品の「登録済みの物」と「今回だけの名前」は、どちらか一つを書けば、もう一方も書いたことになる。
 function written(x,field){return x.given.includes(field)||x.edit.collection==='items'&&['itemId','name'].includes(field)&&x.given.some(k=>k==='itemId'||k==='name');}
 // 続きの版に、前の版の保存していない変更を持ち越す。同じ所は新しい版を使う。番号は、続きの版の変更の後ろに付ける。
 const backwards=r=>Boolean(r.start&&r.end&&r.start>=r.end);
 function continued(waiting,edits,base,now){
  const parent=base.program.find(r=>r.id==='prayer')?.parentId,fresh=copy(edits),start=(e,id)=>e.type==='set'&&e.collection==='program'&&e.id===id&&e.field==='start',moved=Boolean(parent)&&fresh.some(x=>start(x.edit,parent)),kept=[],errors=[];
  const refuse=(x,reason)=>errors.push({index:x.index,reason}),seen='会話で見ていた元の値が、前の版でまだ保存していない内容と違います。';
  for(const w of waiting){
   const old=copy(w),e=old.edit,same=x=>x.edit.type==='set'&&(keyOf(x.edit)===keyOf(e)||e.collection==='dayDuties'&&x.edit.collection==='duties'&&x.edit.id===(e.record?.id??e.id));
   if(moved&&start(e,'prayer'))continue;
   if(e.type==='set'){
    const x=fresh.find(x=>keyOf(x.edit)===keyOf(e)&&(x.edit.type!=='set'||x.edit.field===e.field));
    if(x&&Object.hasOwn(x,'expected')){ // 見ていた値は、前の版の案か、アプリの計画のどちらか。
     if(equal(blank(x.expected),blank(e.value))){delete x.expected;if(Object.hasOwn(old,'expected'))x.expected=old.expected;}
     else if(![base,now].some(s=>equal(blank(x.expected),blank(beforeValue(s,e)))))refuse(x,seen);
    }
    if(x)continue;
   }
   if(e.type==='remove'&&fresh.some(x=>x.edit.type==='remove'&&keyOf(x.edit)===keyOf(e)))continue;
   const again=e.type==='add'&&fresh.find(x=>x.edit.type==='add'&&keyOf(x.edit)===keyOf(e));
   if(again){ // まだ足していない物の書き直し。書かれていない欄は、前の版のまま残す。
    for(const k of Object.keys(e.record))if(k!=='id'&&!written(again,k))again.edit.record[k]=e.record[k];
    again.given=[...new Set([...old.given,...again.given])];if(old.origin==='ai-suggested')again.origin=old.origin;
    if(backwards(again.edit.record))refuse(again,'前の版の時刻と合わせると、終わりが始まりと同じか前になります。');
    continue;
   }
   if(e.type==='add')for(const x of fresh.filter(same))if(Object.hasOwn(e.record,x.edit.field)){ // まだ足していない物の直しは、足す内容に入れる。
    if(Object.hasOwn(x,'expected')&&!equal(blank(x.expected),blank(e.record[x.edit.field])))refuse(x,seen);
    old.touched=x;if(!old.given.includes(x.edit.field))old.given.push(x.edit.field);
    e.record[x.edit.field]=x.edit.value;old.reason=x.reason;if(x.origin==='ai-suggested')old.origin=x.origin;fresh.splice(fresh.indexOf(x),1);
   }
   if(old.touched&&backwards(e.record))refuse(old.touched,'前の版の時刻と合わせると、終わりが始まりと同じか前になります。');
   delete old.touched;kept.push(old);
  }
  return errors.length?{errors}:{edits:[...fresh,...kept.map((x,i)=>({...x,index:edits.length+i,carried:true}))]};
 }
 // 一つの受け渡しの中で、同じ項目の同じ欄を二度変えていないか。違う欄なら、いくつでもよい。
 function doubled(edits){
  const targets=edits.map(x=>fieldKey(x.edit)),whole=new Set(edits.filter(x=>x.edit.type!=='set').map(x=>thing(x.edit)));
  const twice=edits.filter((x,i)=>targets.indexOf(targets[i])!==i||x.edit.type==='set'&&whole.has(thing(x.edit)));
  return twice.length?{code:'conflicting-proposal',errors:twice.map(x=>({index:x.index,reason:'同じ項目への変更が、二つ入っています。'}))}:null;
 }
 // 一度も保存していない受け渡しを、話していた時の計画だけと合わせて検査する。
 function inspect(entry,base,partlySaved){
  const edits=entry.versions.get(entry.latest).edits,state=transferState(base);
  const twice=doubled(edits);
  if(twice)return twice;
  const {raw,errors}=linkPrayer(edits,base);
  if(errors)return {code:'unsupported-proposal',errors};
  if(partlySaved)return null;
  const checked=checkTransfer(raw.map(x=>x.edit),state,beforeValue);
  return checked.errors.length?{code:'unsupported-proposal',errors:checked.errors.map(x=>({...x,index:raw[x.index].index}))}:null;
 }
 // 分級に連動する祈りは、独立した変更にしない。
 function linkPrayer(edits,base){
  const raw=edits.map(x=>({...x,aliases:[x.edit]})),prayer=base.program.find(r=>r.id==='prayer');
  if(!prayer?.parentId)return {raw};
  const at=(id)=>raw.find(x=>x.edit.type==='set'&&x.edit.collection==='program'&&x.edit.id===id&&x.edit.field==='start'),linked=at('prayer'),parent=at(prayer.parentId);
  if(!linked)return {raw};
  if(!parent||parent.edit.value!==linked.edit.value)return {errors:[{index:linked.index,reason:'クラスのまとめ・祈りの開始は分級と連動します。分級と同じ開始にしてください。'}]};
  parent.aliases.push(linked.edit);parent.reason+='（分級と連動するまとめ・祈りも同時に変更）';raw.splice(raw.indexOf(linked),1);
  return {raw};
 }
 const evaluate=async(entry,status)=>{
  const {ctx,key}=entry,version=entry.versions.get(entry.latest),input=version.input,actual=await core.handoffBasis(key),now=await core.adminState(key);
  const said=new Map();for(const v of entry.versions.values())for(const x of v.input.unhandled)said.set(JSON.stringify(x),x);
  const notes={questions:input.questions,suggestions:input.suggestions,unhandled:[...said.values()],carriedNotes:version.carried},basis=ctx.basis;
  if(!actual||!now.ok||['planId','date','masterVersion'].some(k=>basis[k]!==actual[k])||actual.revision<basis.revision||actual.revision===basis.revision&&actual.baseFingerprint!==basis.baseFingerprint)return {...no('stale-proposal'),...notes};
  const state=transferState(now),week=await core.handoffSource(key),origin=transferState(ctx.state),{raw}=linkPrayer(version.edits,ctx.state);
  const conflicts=[],applied=[],humanChoices=[],unchanged=[],label=(x,s=state)=>transferLabel(x.edit,s,x.edit.type==='set'?beforeValue(s,x.edit)??null:null,version.edits.map(v=>v.edit).filter(e=>e.type==='add'||renames(e)));
  const conflict=(x,reason)=>{let display;try{display=label(x,origin);}catch{display={title:'選んだ項目',before:'',after:''};}conflicts.push({index:x.index,reason,display});};
  // この会話から最後に保存した時の計画。人がその後に変えていなければ、次の版で続きから変えられる。
  const last=(e)=>ctx.consumed.findLast(v=>thing(v.edit)===thing(e)&&(e.type!=='set'||v.edit.type!=='set'||v.edit.field===e.field));
  // 足した記録は、その後に欄を直しても失わない。外した後なら、足したことにはしない。
  const made=e=>{const v=ctx.consumed.findLast(v=>thing(v.edit)===thing(e)&&v.edit.type!=='set');return v?.edit.type==='add'?v:null;};
  let pending=[];
  const untold=[];
  for(const x of raw){
   const e=x.edit,recorded=x.aliases.map(a=>ctx.consumed.findLast(v=>equal(v.edit,a))),mine=last(e);
   if(recorded.every(Boolean)&&(!mine||recorded.includes(mine))){
    const kept=recorded.every(v=>equal(v.after,stampV2(state,week,v.edit)));
    if(kept&&recorded.every(v=>v.matched))applied.push(x.index);
    else if(kept)humanChoices.push(humanChoice(x,contextData(now),beforeValue(now,e)));
    else conflict(x,'この会話から一度保存した内容が、その後変わりました。最新の計画で判断し直してください。');
    continue;
   }
   const added=e.type==='add'?made(e):null;
   if(added){ // 前の版で足した物の直し。足し直さずに、変わった欄だけを変える。
    const row=state[e.collection].find(r=>r.id===e.record.id);
    if(!row){conflict(x,'この会話から足した物が、その後外されました。');continue;}
    for(const [field,value] of Object.entries(e.record)){
     if(field==='id')continue;
     const person=e.collection==='dayDuties'&&field==='personIds',edit=person?{type:'set',collection:'duties',id:e.record.id,field,value}:{type:'set',collection:e.collection,id:e.record.id,field,value};
     // 最後に保存した時の内容と比べる（前の版で直していれば、その直した内容）。
     const ref=last(edit)??added,said=ref.edit.type==='set'?ref.edit.value:added.edit.record[field];
     if(equal(value??null,said??null)){
      if(!equal(beforeValue(ref.at.state,edit)??null,beforeValue(state,edit)??null))conflict(x,'この会話から一度保存した内容が、その後変わりました。最新の計画で判断し直してください。');
      continue;
     }
     // 書かれていない欄は、今のまま。全部入りの時は、残したことを知らせる。
     if(!written(x,field)){if(blank(beforeValue(state,edit))!==null)untold.push(transferLabel({...edit,collection:e.collection},{...state,[e.collection]:[...state[e.collection].filter(r=>r.id!==row.id),row]},null,[]).title);continue;}
     if(!person&&Object.hasOwn(EXTENDED,e.collection)&&EXTENDED[e.collection].fields[field].createOnly||e.collection==='program'&&field==='after'){conflict(x,'足した後では変えられない欄が変わっています。一度外して、新しく足してください。');continue;}
     const part={...x,edit,aliases:[edit],whole:e},seen=ctx.consumed.findLast(v=>equal(v.edit,edit));
     if(seen&&equal(seen.after,stampV2(state,week,edit))){if(!applied.includes(x.index))applied.push(x.index);}
     else if(equal(stampV2(ref.at.state,ref.at.week,edit),stampV2(state,week,edit)))pending.push(part);
     else conflict(x,'この会話から一度保存した内容が、その後変わりました。最新の計画で判断し直してください。');
    }
    if(!pending.some(p=>p.index===x.index)&&!conflicts.some(c=>c.index===x.index)&&!applied.includes(x.index))applied.push(x.index);
    continue;
   }
   const ref=mine?.at??{state:origin,week:ctx.source};
   if(!equal(stampV2(ref.state,ref.week,e),stampV2(state,week,e))){conflict(x,mine?'この会話の後に、別の変更が保存されています。最新の計画で判断し直してください。':'元の値・確定状態が変わりました。最新の計画で判断し直してください。');continue;}
   if(Object.hasOwn(x,'expected')&&!equal(x.expected,beforeValue(ref.state,e)??null)&&!(mine&&equal(x.expected,beforeValue(origin,e)??null))){conflict(x,'会話で見ていた元の値が、アプリの計画と違います。');continue;}
   pending.push(x);
  }
  let checked;
  while(true){
   checked=checkTransfer(pending.map(x=>x.edit),state,beforeValue);
   if(!checked.errors.length)break;
   // この会話の後に計画が動いていなければ、食い違いではなく渡し方の誤り。受け取らずに、直す所を返す。
   if(status==='received'&&actual.revision===Math.max(basis.revision,...ctx.consumed.map(v=>v.revision)))return {...no('unsupported-proposal'),errors:checked.errors.map(e=>({...e,index:pending[e.index].index})),...notes};
   for(const e of checked.errors)conflict(pending[e.index],e.reason);
   pending=pending.filter((_,i)=>!checked.errors.some(e=>e.index===i));
  }
  const still=pending.filter(x=>!unchangedEdit(x,state)||!unchanged.push({index:x.index,display:label(x)}));
  if(still.length!==pending.length){pending=still;checked=checkTransfer(pending.map(x=>x.edit),state,beforeValue);}
  version.settled=!pending.length&&!conflicts.length;
  // 前の版で保存したのに、今回の「全部入り」にない変更。取り消しとは決めつけず、残したまま知らせる。
  const mentioned=new Set(raw.flatMap(x=>x.aliases.map(e=>keyOf(e)+(e.type==='set'?'/'+e.field:'')))),kept=new Map();
  if(input.transfer.basedOnVersion===0)for(const v of ctx.consumed){const k=keyOf(v.edit)+(v.edit.type==='set'?'/'+v.edit.field:'');if(!mentioned.has(k)&&!mentioned.has(keyOf(v.edit))&&v.version<entry.latest&&equal(v.after,stampV2(state,week,v.edit)))kept.set(k,transferLabel(v.edit,v.at.state,null,[]).title);}
  const rest={...notes,conflicts,applied,humanChoices,unchanged,stillSaved:[...kept.values(),...(input.transfer.basedOnVersion?[]:untold)],leftBehind:version.left.map(({title,after})=>({title,after})),differences:await differences(input.snapshot,state,pending.map(x=>x.edit),key,now.revision),received:status,...entrySummary(entry),assumptions:entry.assumptions};
  if(!pending.length)return copy({ok:true,batchId:null,operations:[],revision:now.revision,...rest});
  const batchId=randomUUID(),source=week;
  // まだない週への初めての反映。アプリの基本の草案だけ（保存を戻した後も同じ）なので、守る「前の決定」がない。先生の言葉はまとめて選べる（先生の採用 2027-01-02）。
  // 代わりの教師、現場で確かめた事実、AIの案、二重かもしれない準備は、この時も一件ずつ選ぶ。
  const firstTime=entry.kind==='new'&&(now.revision===1||equal(contextDataV2(state),contextDataV2(origin)));
  const operations=pending.map((x,i)=>{
   const e=x.edit,rows=checked.rows,row=rows[e.collection]?.find(r=>r.id===e.id),before=e.type==='add'?null:e.type==='remove'?state[e.collection].find(r=>r.id===e.id):beforeValue(state,e)??null;
   const old=['program','duties','controls','covers'].includes(e.collection),impactNotes=old?impactOf(e,rows):e.type==='add'&&e.collection==='preparations'&&state.preparations.some(r=>r.title===e.record.title&&r.date===e.record.date&&r.start===e.record.start)?['同じ名前・日時の準備が、すでにあります。二重でないか確かめてください。']:[];
   // 新しい週の基本から入った値は、まだ人が決めたものではない。
   const filled=e.type==='set'&&!old&&before!==null&&!equal(before,[])&&!(entry.kind==='new'&&equal(before,beforeValue(origin,e)??null)),rank=Math.min(old||e.collection==='preparations'?priority(row,e):e.type==='remove'||e.value===null?3:filled?2:4,e.collection==='program'?1:4,impactNotes.length?2:4);
   return {id:'op-'+i,index:x.index,edit:copy(e),before,selected:false,origin:x.origin,reason:x.reason,carried:x.carried===true,rank,impactNotes,priority:rank<4,bulkEligible:x.origin==='user-stated'&&!witnessed(e)&&(firstTime?e.collection!=='covers'&&!impactNotes.length:rank===4&&bulkable(e,row,source)),requiredIds:checked.dependencies['op-'+i],decisionStatus:row?.decisionStatus??null,decisionOrigin:row?.decisionOrigin??null,startOrigin:row?.startOrigin??null,display:transferLabel(e,state,before,pending.map(p=>p.edit).filter(a=>a.type==='add'||renames(a))),aliases:x.aliases};
  });
  keep(batches,batchId,{pattern:key,revision:now.revision,operations,handoff:true,transfer:true,version:entry.latest,entry,ctx});
  return copy({ok:true,batchId,pattern:key,revision:now.revision,operations:[...operations].sort((a,b)=>a.rank-b.rank).map(({aliases,...o})=>o),firstTime,...rest});
 };
 // 会話で見ていた全体の時刻と、アプリが作る計画の時刻の違い。直さずに知らせる。
 const differences=async(snapshot,state,edits,pattern,revision)=>{
  if(!snapshot)return [];
  const program=edits.filter(e=>e.collection==='program'),after=program.length?await core.startsAfter({pattern,revision,edits:program}):null,starts=after&&new Map(after);
  return snapshot.program.flatMap(s=>{
   const row=state.program.find(r=>r.id===s.id),add=program.find(e=>e.type==='add'&&e.record.id===s.id),start=id=>program.find(e=>e.type==='set'&&e.id===id&&e.field==='start')?.value;
   // 重なりなどでまだ組めない時は、書かれた時刻と、分級と一緒に動くまとめ・祈りだけで比べる。
   const app=starts?starts.get(s.id)??null:add?.record.start??start(s.id)??(s.id==='prayer'&&row?.parentId?start(row.parentId):null)??row?.start??null;
   return app===s.start?[]:[{title:row?.title??add?.record.title??'アプリにない進行',view:s.start??'未定',app:app??(row&&(!starts||starts.has(s.id))?'未定':'なし')}];
  });
 };
 const handoff={
  exportContext:input=>run(async()=>{
   if(exact(input,['pattern','revision','protocolVersion'])&&input.protocolVersion===PROTOCOL_VERSION_2)return exportTransfer(input);
   if(exact(input,['pattern','date','protocolVersion'])&&input.protocolVersion===PROTOCOL_VERSION_2&&valueOk({kind:'date'},input.date)&&input.date!==null)return exportNewWeek(input);
   if(!exact(input,['pattern','revision']))return no('unsupported-proposal');
   const state=await core.adminState(input.pattern),basis=await core.handoffBasis(input.pattern);
   if(!state.ok||!basis||basis.revision!==input.revision)return no('stale-proposal');
   const contextId=randomUUID(),snapshot={contextId,...basis};
   keep(contexts,contextId,{key:input.pattern,basis:snapshot,state:copy(state),source:await core.handoffSource(input.pattern),consumed:[],previousConsumed:[]});
   return copy({ok:true,protocolVersion:PROTOCOL_VERSION,basis:snapshot,data:contextData(state),
    instructions:'架空データ専用。現在の値は変更しない。対応するIDのみ使い、変更案・質問・提案・未対応を分ける。確定や保存は行わない。返却JSONは protocolVersion, basis, edits (edit, origin, reason), questions, suggestions, unhandled (text, reason) のみ。origin は user-stated または ai-suggested。人の選択はアプリで行う。礼拝開始9:00は自動変更しない。欠席教師の代替は人が決め、AIは候補のみ提案する。分級・まとめ・祈りが短くなる場合は必ず知らせ、活動形態が変わっても教師のまとめ・祈りは残す。分級に連動する祈りは単独で時刻変更せず、分級の開始を変更する。話していない値を変えず、改善案はsuggestionsに理由と共に残す。返答は全体512000バイト以内。'});
  }),
  // 受け取ったまとまりの一覧と、今の計画との照合し直し。どちらも計画は変えない。
  inbox:()=>run(async()=>({ok:true,deliveries:[...ledger.values()].map(entrySummary)})),
  open:input=>run(async()=>{
   if(!exact(input,['handoffId'])||typeof input.handoffId!=='string')return no('unsupported-proposal');
   const entry=ledger.get(input.handoffId);return entry?evaluate(entry,'opened'):no('unknown-handoff');
  }),
  receive:input=>run(async()=>{
   if(isVersion2(input))return receiveTransfer(input);
   const invalid=envelopeErrors(input,validEdit);
   if(invalid.length)return {...no('unsupported-proposal'),errors:invalid};
   input=copy(input);
   const ctx=contexts.get(input.basis.contextId),basis=ctx?.basis;
   const actual=await core.handoffBasis(input.basis.pattern);
   if(!basis||!equal(basis,input.basis)||!actual||['pattern','planId','date','masterVersion'].some(k=>basis[k]!==actual[k])||actual.revision<basis.revision||actual.revision===basis.revision&&actual.baseFingerprint!==basis.baseFingerprint)return no('stale-proposal');
   const state=await core.adminState(basis.pattern),source=await core.handoffSource(basis.pattern),notes={questions:input.questions,suggestions:input.suggestions,unhandled:input.unhandled};
   const originalRows=contextData(ctx.state),raw=input.edits.map((x,index)=>({...x,index,aliases:[x.edit]}));
   // A linked class prayer is not an independently timed slot. Do not stage a misleading edit.
   const prayer=originalRows.program.find(r=>r.id==='prayer');
   if(prayer?.parentId){
    const linked=raw.filter(x=>x.edit.collection==='program'&&x.edit.id==='prayer'&&x.edit.field==='start');
    const parent=raw.find(x=>x.edit.collection==='program'&&x.edit.id===prayer.parentId&&x.edit.field==='start');
    if(linked.length&&(linked.length!==1||!parent||linked[0].edit.value!==parent.edit.value))return {...no('unsupported-proposal'),errors:linked.map(x=>({index:x.index,reason:'クラスのまとめ・祈りの開始は分級と連動します。分級と同じ開始にしてください。'})),...notes};
    if(linked.length){parent.aliases.push(linked[0].edit);parent.reason+='（分級と連動するまとめ・祈りも同時に変更）';raw.splice(raw.indexOf(linked[0]),1);}
   }
   const all=raw.map(x=>x.edit),original=checkItems(all,ctx.state,beforeValue);
   if(original.errors.length)return {...no('unsupported-proposal'),errors:original.errors.map(x=>({...x,index:raw[x.index].index})),...notes};
   const targets=all.map(e=>e.type==='add'?e:e.collection+':'+e.id+':'+(e.field??'*'));
   if(targets.some((x,i)=>targets.slice(0,i).some(y=>equal(x,y)))||all.some(e=>e.type==='remove'&&all.some(f=>f!==e&&f.collection===e.collection&&f.id===e.id)))return {...no('conflicting-proposal'),...notes};
   const conflicts=[],applied=[],humanChoices=[],unchanged=[];
   // Compare the server-issued original snapshot, not a replacement basis supplied by AI.
   const conflict=(x,reason)=>conflicts.push({index:x.index,reason,display:proposalLabel(originalRows[x.edit.collection].find(r=>r.id===x.edit.id),x.edit,originalRows,beforeValue(ctx.state,x.edit))});
   let pending=raw.filter(x=>{
    const recorded=x.aliases.map(e=>ctx.consumed.find(v=>equal(v.edit,e))).filter(Boolean);
    if(recorded.length){
     const kept=recorded.every(v=>equal(v.after,stamp(state,source,v.edit)));
     if(kept&&recorded.every(v=>v.matched))applied.push(x.index);
     // 確認の画面で、案とは別の人を選んで保存したもの。競合ではなく、人の決定として示す。
     else if(kept)humanChoices.push(humanChoice(x,contextData(state),beforeValue(state,x.edit)));
     else conflict(x,'この会話から一度保存した内容が、その後変わりました。最新の計画をコピーし直してください。');
     return false;
    }
    if(!equal(stamp(ctx.state,ctx.source,x.edit),stamp(state,source,x.edit))){conflict(x,ctx.consumed.some(v=>v.edit.collection===x.edit.collection&&v.edit.id===x.edit.id&&v.edit.field===x.edit.field)?'この会話の後に保存した内容です。計画をコピーし直すと続けられます。':'元の値・確定状態が変わりました。最新の計画で判断し直してください。');return false;}
    return true;
   });
   let checked;
   while(true){
    checked=checkItems(pending.map(x=>x.edit),state,beforeValue);
    if(!checked.errors.length)break;
    if(actual.revision===basis.revision)return {...no('unsupported-proposal'),errors:checked.errors.map(x=>({...x,index:pending[x.index].index})),...notes};
    for(const err of checked.errors)conflict(pending[err.index],err.reason);
    pending=pending.filter((_,i)=>!checked.errors.some(e=>e.index===i));
   }
   pending=pending.filter(x=>!unchangedEdit(x,state)||!unchanged.push({index:x.index,display:proposalLabel(originalRows[x.edit.collection].find(r=>r.id===x.edit.id),x.edit,originalRows,beforeValue(state,x.edit))}));
   if(pending.length)checked=checkItems(pending.map(x=>x.edit),state,beforeValue);
   const rest={...notes,conflicts,applied,humanChoices,unchanged};
   if(!pending.length)return {ok:true,batchId:null,operations:[],...rest};
   const r=await receive({pattern:basis.pattern,revision:actual.revision,edits:pending.map(x=>x.edit)});
   if(!r.ok)return {...r,...rest};
   const b=batches.get(r.batchId);b.handoff=true;b.ctx=ctx;
   for(const [i,o] of b.operations.entries()){
    const e=o.edit,row=checked.rows[e.collection].find(x=>x.id===e.id),x=pending[i];
    const impactNotes=impactOf(e,checked.rows);
    const rank=Math.min(priority(row,e),impactNotes.length?2:4);
    const bulkEligible=rank===4&&x.origin==='user-stated'&&bulkable(e,row,source)&&(e.collection!=='preparations'||e.type==='add');
    Object.assign(o,{origin:x.origin,reason:x.reason,rank,impactNotes,bulkEligible,requiredIds:checked.dependencies[o.id]??[],decisionStatus:row?.decisionStatus??null,decisionOrigin:row?.decisionOrigin??null,startOrigin:row?.startOrigin??null,display:proposalLabel(row,e,checked.rows,o.before),aliases:x.aliases});
   }
   return copy({...r,operations:[...b.operations].sort((a,b)=>a.rank-b.rank).map(({aliases,...o})=>o),...rest});
  })
 };
 // Mirror the store's one-step undo/redo: the previous plan and its receipt ledger
 // travel together. A later independent save replaces the previous snapshot.
 const advanceConsumption=(pattern,undo=false)=>{
  for(const ctx of new Set([...contexts.values(),...[...ledger.values()].map(e=>e.ctx)]))if(ctx.key===pattern){
   if(undo)[ctx.consumed,ctx.previousConsumed]=[ctx.previousConsumed,ctx.consumed];
   else ctx.previousConsumed=[...ctx.consumed];
  }
 };
 // 同じ会話の新しい版が届いた後は、開いたままの古い版の確認を使わせない。
 const superseded=x=>Boolean(x.entry)&&x.version!==x.entry.latest;
 const human={
  review:input=>run(async()=>{
   if(!(exact(input,['batchId','selectedIds'])||exact(input,['batchId','selectedIds','adjustments']))||!Array.isArray(input.selectedIds)||input.selectedIds.length>MAX_EDITS||!input.selectedIds.every(short)||new Set(input.selectedIds).size!==input.selectedIds.length||!input.selectedIds.length)return no('invalid-selection');
   input=copy(input);
   const b=batches.get(input.batchId);
   if(!b||input.selectedIds.some(id=>!b.operations.some(o=>o.id===id)))return no('invalid-selection');
   if(Object.hasOwn(input,'adjustments')&&(!b.handoff||!validAdjustments(input.adjustments)))return no('invalid-adjustment');
   // A changed selection replaces the previous unused confirmation for this batch.
   revoke(b.activeReview);
   if(superseded(b))return no('superseded-version');
   if((await core.adminState(b.pattern)).revision!==b.revision)return no('stale-proposal');
   const selected=b.operations.filter(o=>input.selectedIds.includes(o.id)),edits=selected.map(o=>o.edit);
   if(selected.some(o=>o.requiredIds?.some(id=>!input.selectedIds.includes(id))))return {...no('invalid-selection'),message:b.transfer?'この変更に必要な、ほかの変更も一緒に選んでください。':'この変更に必要な参加・欠席の変更も選んでください。'};
   observed=null;
   const p=await (b.transfer?core.prepareTransfer:core.prepareStructured)({pattern:b.pattern,revision:b.revision,edits,...(input.adjustments??{}),humanDuty:true});
   const r=finishReview(p,b.pattern,b.revision,{selectedIds:input.selectedIds});
   if(r.ok){b.activeReview=r.confirmationId;if(b.handoff)Object.assign(reviews.get(r.confirmationId),{ctx:b.ctx,transfer:b.transfer,version:b.version,entry:b.entry,consumed:selected.flatMap(o=>o.aliases)});}
   return r;
  }),
  save:input=>run(async()=>{
   if(!exact(input,['confirmationId','acknowledgedEffectIds'])||!Array.isArray(input.acknowledgedEffectIds)||!input.acknowledgedEffectIds.every(x=>typeof x==='string')||new Set(input.acknowledgedEffectIds).size!==input.acknowledgedEffectIds.length)return no('invalid-confirmation');
   input=copy(input);
   const r=reviews.get(input.confirmationId);
   if(!r)return no('stale-confirmation');
   if(!equal(sorted(input.acknowledgedEffectIds),r.effectIds))return no('effect-not-acknowledged');
   const now=await core.adminState(r.pattern);
   if(r.used)return now.revision===r.result.revision?copy({...r.result,saveStatus:'already'}):no('stale-confirmation');
   if(now.revision!==r.revision)return no('stale-confirmation');
   if(superseded(r))return no('superseded-version');
   const saved=await core.apply({reviewId:r.reviewId,approveDeletion:true});
   if(saved.ok){
    r.used=true;r.result=copy(saved);
    if(saved.revision!==r.revision){
     advanceConsumption(r.pattern,r.undo);
     const ctx=r.ctx;
     if(ctx){
      const after=await core.adminState(r.pattern),source=await core.handoffSource(r.pattern);
      const at=r.transfer?{state:transferState(after),week:source}:null;
      if(at)for(const e of r.consumed)ctx.consumed.push({edit:copy(e),version:r.version,revision:saved.revision,at,after:stampV2(at.state,at.week,e),matched:e.collection==='covers'?equal(beforeValue(after,e),e.value):true});
      else for(const e of r.consumed)if(!ctx.consumed.some(v=>equal(v.edit,e))){
       const afterStamp=stamp(after,source,e),matched=e.collection==='covers'?equal(beforeValue(after,e),e.value):true;
       ctx.consumed.push({edit:copy(e),revision:saved.revision,after:afterStamp,matched});
      }
     }
    }
   }
   return saved;
  }),
  directText:input=>direct(input,false),
  directStructured:input=>direct(input,true),
  confirmIssue:input=>run(async()=>{
   if(!exact(input,['pattern','revision','key'])||typeof input.pattern!=='string'||!Number.isInteger(input.revision)||typeof input.key!=='string'||input.key.length>10000)return no('invalid-confirmation');
   const saved=await core.confirm(copy(input));if(saved.ok&&saved.revision!==input.revision)advanceConsumption(input.pattern);return saved;
  }),
  // Separate from proposal confirmation, with the same derived-loss comparison.
  reviewUndo:input=>run(async()=>{
   if(!exact(input,['pattern','revision']))return no('invalid-undo');
   observed=null;
   const p=await core.prepareUndo(input);
   return finishReview(p,input.pattern,input.revision);
  })
 };
 // In-process separation ONLY. A later route must provide real human identity.
 return {handoff:Object.freeze(handoff),proposal:Object.freeze(proposal),human:Object.freeze(human),state:pattern=>core.state(pattern),adminState:pattern=>core.adminState(pattern),volunteerSnapshot:pattern=>core.volunteerSnapshot(pattern)};
}
