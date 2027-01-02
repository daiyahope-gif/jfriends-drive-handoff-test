import { issueView } from './issue-groups.mjs';
import { randomUUID } from '../iphone-page/browser-crypto.mjs';
import { fingerprint } from '../patch-trial/plan-patch.mjs';
import { memoryBackend } from '../publish/memory-backend.mjs';
import { makeCommonTrialStore } from '../publish/common-trial-store.mjs';
import { preview as existingPreview, slotMore, openMore, TABS } from '../leader/preview.mjs';
import { esc } from '../render-tables.mjs';
import { adminProjection, coverChoices, parseStructured, statusLabel } from './admin-projection.mjs';
import { explain } from './messages.mjs';
import { transferOperations,transferState } from './handoff-protocol-v2.mjs';
import { EXTENDED,wordsFor } from '../extended-collections.mjs';
import { readMasterBasis } from '../master-timeline.mjs';
import { FRIEND_SLOTS, slotMinutes } from '../check-plan.mjs';
import { whatChanges, publishedContent } from '../publish/published-content.mjs';
import { demoMasterV2 as integratedMaster } from '../fixtures/integration-demo-master-v2.mjs';
import { ordinaryMinimal as integratedOrdinary, kiteWeek as integratedEvent } from '../fixtures/integration-demo-weeks.mjs';
const PATTERNS = {ordinary:'通常週',shortGame:'イベント週（短いゲーム）',noGame:'イベント週（ゲームなし）',festival:'祭り'};
const no=(code,message)=>({ok:false,code,message});
const norm=x=>x.normalize('NFKC').trim();
const find=(list,title)=>{const x=list.filter(r=>norm(r.title)===norm(title));return x.length===1?x[0]:null;};
const music={'ピアノ':'TMP-PIANO','ギター':'TMP-GUITAR','ドラム':'TMP-DRUM'};
const set=(id,collection,field,value,i)=>({type:'set',opId:'change-'+i,id,collection,field,value});
export const timeLine=(row,field,value)=>row.title+'の'+(field==='start'?'開始':'終了')+' '+(field==='end'&&row.endKind!=='week'?'（次の進行まで）':row[field]??'未定')+' → '+(value??'次の進行まで');
export function interpret(text,editable){
 if(typeof text!=='string'||text.length>500)return no('unsupported-input','短い変更を入力してください。');
 const lines=text.split(/\n/).map(norm).filter(Boolean);
 if(!lines.length||lines.length>5)return no('unsupported-input','1〜5件の変更を1行ずつ入力してください。');
 const operations=[],descriptions=[];let alignCue=false;
 for(const [i,line] of lines.entries()){
  let m,op,description;
  if(/^(?:終了5分前の)?声かけを解散(?:の5分前)?に合わせる[。]?$/u.test(line)){alignCue=true;continue;}
  if((m=line.match(/^(.+?)の(開始|終了)を([0-9]{1,2}):([0-9]{2})に(?:変更)?[。]?$/u))){
   const target=find(editable.program,m[1]),h=Number(m[3]),min=Number(m[4]),field=m[2]==='開始'?'start':'end';if(!target||h>23||min>59)return no('unknown-program','進行の名前または時刻が特定できません。');
   const value=String(h).padStart(2,'0')+':'+m[4];op=set(target.id,'program',field,value,i);description=timeLine(target,field,value);
  }else if((m=line.match(/^(.+?)の代わり(?:は|に)(.+?)(?:が入る)?[。]?$/u))){
   const t=find(editable.covers,m[1]+'の代わり'),none=['未定','なし'].includes(m[2]),p=none?null:find(editable.controls.filter(x=>x.id.startsWith('att-')),m[2]);
   if(!t)return no('unknown-person','代わりの人を選べるのは、クラスを受け持つ教師だけです。名前を確かめてください。');
   if(!none&&!p)return no('unknown-person','代わりに入る奉仕者の名前を特定できません。');
   op=set(t.id,'covers','personId',none?null:p.id.slice(4),i);description=t.title+'：'+(editable.controls.find(x=>x.id==='att-'+t.personId)?.title??'未定')+' → '+(p?.title??'未定');
  }else if((m=line.match(/^(.+?)は(参加|欠席|未回答)[。]?$/u))){
   const p=find(editable.controls.filter(x=>x.id.startsWith('att-')),m[1]);if(!p)return no('unknown-person','奉仕者の名前を特定できません。');
   op=set(p.id,'controls','state',m[2],i);description=p.title+' '+p.state+' → '+m[2];
  }else if((m=line.match(/^(ピアノ|ギター|ドラム)(?:は|を)?(?:あり|使う)[。]?$/u))){
   const p=editable.controls.find(x=>x.id==='music-'+music[m[1]]);if(!p)return no('unknown-duty','楽器が特定できません。');
   op=set(p.id,'controls','state','used',i);description=m[1]+'：'+({none:'なし',used:'使う',undecided:'未定'}[p.state])+' → 使う（弾く人は変えません）';
  }else if((m=line.match(/^(ピアノ|ギター|ドラム)(?:は)?なし[。]?$/u))){
   const id=music[m[1]],p=editable.controls.find(x=>x.id==='music-'+id);if(!p)return no('unknown-duty','楽器が特定できません。');
   op=set(p.id,'controls','state','none',i);description=m[1]+'：使わない（現在 '+(p.state==='used'?'使用':p.state==='none'?'使用なし':'未決定')+'）';
  }else if((m=line.match(/^(ピアノ|ギター|ドラム)は(.+?)[。]?$/u))){
   const p=find(editable.controls.filter(x=>x.id.startsWith('att-')),m[2]),d=editable.duties.find(x=>x.id===music[m[1]]);
   if(editable.controls.find(x=>x.id==='music-'+music[m[1]])?.state==='none'&&!operations.some(o=>o.id==='music-'+music[m[1]]&&o.value==='used'))return no('music-off','「'+m[1]+'」は今週「なし」です。先に「'+m[1]+'あり」で戻してください。');
   if(!p||!d||p.state!=='参加')return no('unknown-assignee','参加する奉仕者と担当を特定できません。');
   op=set(d.id,'duties','personIds',[p.id.slice(4)],i);const old=d.personIds.map(id=>editable.controls.find(x=>x.id==='att-'+id)?.title??id).join('・')||'未決定';description=d.title+'：'+old+' → '+p.title;
  }else return no('unsupported-input','この試作では解釈できません。例の形式で伝えてください。保存はしていません。');
  operations.push(op);descriptions.push(description);
 }
 return {ok:true,operations,descriptions,alignCue};
}
const seed=(pattern,dates,ordinary,event)=>{
 if(pattern==='ordinary')return ordinary();
 const w=event();w.serviceDate=dates[pattern];w.planId='DEMO-'+w.serviceDate.replaceAll('-','');w.title=PATTERNS[pattern]+'（架空）';w.activity.start=pattern==='festival'?'09:05':'09:30';w.activity.end=pattern==='festival'?'09:30':'09:55';w.activity.transition={start:w.activity.start};delete w.decisions;return w;
};
const time=s=>s.start??'未定';
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
// Only an explicit second request can propose moving subsequent master slots.
// Never move week-specific slots, fixed boundaries or independently timed milestones.
function followingProposal(plan,operations){
 const unavailable=reason=>({canShift:false,reason});
 const timing=operations.filter(o=>o.collection==='program'&&['start','end'].includes(o.field));
 if(timing.length!==1||timing[0].field!=='start')return unavailable('時刻を一つずつ指定してください。');
 const op=timing[0],rows=plan.program,index=rows.findIndex(r=>r.key===op.id),target=rows[index];
 if(!target||index<0||!target.start||['farewell','handover','activity'].includes(target.key)||target.endKind==='week')return unavailable('固定時刻や個別に決めた活動は自動調整しません。');
 const delta=minutes(op.value)-minutes(target.start),worship=rows.findIndex(r=>r.key==='worship-1');
 if(delta<=0)return unavailable('前の進行と重なっています。時刻を選び直してください。');
 const fixed=plan.milestones.filter(m=>m.key==='closing-cue'||(!m.parentKey&&m.key!=='prayer')).map(m=>m.start).filter(Boolean);
 const shifted=[op];
 for(const r of rows.slice(index+1)){
  if(['farewell','handover'].includes(r.key))break;
  // Preparation may be tight, but it never moves the start of worship for you.
  if(r.key==='worship-1'){
   if(minutes(shifted.at(-1).value)>=minutes(r.start))return unavailable('礼拝開始（'+r.start+'「'+r.title+'」）は自動では動かしません。礼拝前の時刻を選び直してください。礼拝開始そのものを変える時は、「'+r.title+'」の開始を直接変更してください。');
   break;
  }
  if(r.startOrigin==='week'||r.endKind!=='next-slot-boundary'||!r.start)return unavailable('今週固有の予定や確定時刻があるため、自動でずらせません。');
  const next=minutes(r.start)+delta;
  if(next>=1440||fixed.some(t=>minutes(t)>minutes(target.start)&&next>=minutes(t)))return unavailable('終了前の合図・終了時刻を守れないため、自動でずらせません。');
  shifted.push(set(r.key,'program','start',clock(next),operations.length+shifted.length));
 }
 if(shifted.length===1)return unavailable(index<worship?'礼拝開始は自動では動かしません。礼拝前の時刻を選び直してください。':'後続の固定時刻は変更できません。');
 return {canShift:true,reason:'後続の基本進行だけを同じ分数ずらし、'+(index<worship?'礼拝開始':'終了時刻')+'は維持する案です。変更内容を確認してから保存できます。',operations:[...operations,...shifted.slice(1)],triggerId:op.id};
}
// Starts that this app moved for an earlier change of the same row. When that row
// goes back early enough, offer (never assume) to put them back where they were.
function followingRestore(plan,operations){
 const timing=operations.filter(o=>o.collection==='program'&&['start','end'].includes(o.field));
 if(timing.length!==1||timing[0].field!=='start')return null;
 const op=timing[0];
 const moved=plan.program.filter(r=>r.autoStart?.by===op.id&&r.startOrigin==='auto');
 if(!moved.length||moved.some(r=>op.value>=r.autoStart.from))return null;
 return {keys:moved.map(r=>r.key),operations:[...operations,...moved.map((r,i)=>set(r.key,'program','start',r.autoStart.from,operations.length+i))]};
}
// What the change does to the length of each part. Time with the children comes first.
const slotChanges=(before,after,base)=>after.program.flatMap(r=>{
 const a=slotMinutes(before.program.find(x=>x.key===r.key)),b=slotMinutes(r);
 return a===null||b===null||a===b?[]:[{title:r.title,before:a,after:b,usual:base.slotMinutes[r.key]??null,friends:FRIEND_SLOTS.includes(r.key)}];
}).sort((x,y)=>Number(y.friends)-Number(x.friends));
const shorterText=list=>list.filter(x=>x.friends&&x.after<x.before).map(x=>'「'+x.title+'」が'+x.before+'分から'+x.after+'分になります。').join('');
const overview=plan=>[...plan.program,...plan.milestones.filter(m=>m.key==='closing-cue'||(m.key==='prayer'&&!m.parentKey))].filter(r=>['worship-1','game','worship-2','activity','message','class','prayer','closing-cue','farewell'].includes(r.key)).sort((a,b)=>String(a.start).localeCompare(String(b.start))).map(r=>({key:r.key,start:r.start,title:r.title,...(r.key==='class'&&plan.milestones.some(m=>m.key==='prayer'&&m.parentKey==='class')?{note:'はじめに、まとめ・祈り'}:{})}));
// イベントへの移動は、時刻の行がない。イベントと違う時刻に始まる時や中身がある時は、イベントの中に名前を付けて出す。
const movement=plan=>{const more=slotMore(plan,'transition'),at=plan.activity?.transition?.start,own=at&&at!==plan.activity.start;return more||own?'<div class="milestone">'+(own?esc(at)+'　':'')+'イベントへの移動'+more+'</div>':'';};
const flow=plan=>{
 const milestones=plan.milestones??[], parented=new Set(milestones.filter(m=>m.parentKey).map(m=>m.key)), rows=[...plan.program,...milestones.filter(m=>!parented.has(m.key))].sort((a,b)=>String(a.start).localeCompare(String(b.start)));
 return rows.map(s=>'<article class="flow-row'+(s.key==='activity'?' activity':'')+'"><div class="when">'+esc(time(s))+'</div><div><b>'+esc(s.title)+'</b>'+ (s.end?'<small>〜'+esc(s.end)+(s.endKind==='next-slot-boundary'?'（次の開始まで）':'')+'</small>':'')+(s.placeName?'<small>'+esc(s.placeName)+(s.nurseryPlaceName&&s.nurseryPlaceName!==s.placeName?' ／ ラブリー：'+esc(s.nurseryPlaceName):'')+'</small>':'')+(s.key==='activity'&&!rows.some(r=>r.key==='transition')?movement(plan):'')+milestones.filter(m=>m.parentKey===s.key).map(m=>'<div class="milestone">'+esc(time(m))+'　'+esc(m.title)+slotMore(plan,m.key)+'</div>').join('')+slotMore(plan,s.key)+'</div></article>').join('');
};
const pack=(v,key=v.week.timelinePattern)=>({ok:true,revision:v.revision,title:v.plan.title,date:v.week.serviceDate,pattern:key,timelinePattern:v.week.timelinePattern,canPublish:false,canUndo:v.canUndo,overview:overview(v.plan),covers:coverChoices(v),...issueView(v.issues),proposals:v.plan.proposals.map(p=>({title:p.title,name:p.personName??v.plan.people.find(x=>x.id===p.personId)?.name??'未定'})),tabs:TABS.map(([id,label])=>({id,label,html:id==='flow'?flow(v.plan):id==='teardown'?existingPreview({...v.plan,open:[]},id)+'<p class="small">未確定の仕事は確認事項で確認してください。</p>'+openMore(v.plan):existingPreview(v.plan,id)}))});
export async function createLightView({observeReview}={}){
 const dateMap={ordinary:'2030-01-06',shortGame:'2030-01-13',noGame:'2030-01-20',festival:'2030-01-27'};
 const backend=memoryBackend(),store=makeCommonTrialStore(backend,{today:()=> '2026-12-31',loadMaster:async()=>integratedMaster()}),reviews=new Map();
 for(const pattern of Object.keys(PATTERNS)){const r=await store.initialize({week:seed(pattern,dateMap,integratedOrdinary,integratedEvent),pattern});if(r.ok===false)throw Error('demo init '+pattern+' '+r.code);}
 // 見本の4週は型の名前で、新しく作った週は日付で開く。
 const added=new Map(),dateOf=p=>Object.hasOwn(dateMap,p)?dateMap[p]:added.get(p)?.date;
 const valid=p=>typeof p==='string'&&(Object.hasOwn(PATTERNS,p)||added.has(p)),state=async p=>{if(!valid(p))return no('bad-pattern','パターンを確認してください。');return pack(await store.read(dateOf(p)),p);};
 // 新しい週は、AIの話からではなく、共通マスターの基本からアプリが作る。話した変更は、この草案との違いとして別に確かめる。
 const createWeek=async({date,pattern,masterVersion=null},{dryRun=false}={})=>{
  if(Object.values(dateMap).includes(date)||added.has(date))return no('week-exists','この日の計画は、もうあります。その週の計画を読み込んでから渡し直してください。');
  if(!Object.hasOwn(PATTERNS,pattern)||new Date(date+'T00:00:00Z').getUTCDay()!==0)return no('new-week-date','新しい週は、日曜日の日付と基本の型で指定してください。');
  if(date<'2026-12-31')return no('day-over','終わった日の計画は、新しく作れません。');
  const sheets=integratedMaster(),basis=readMasterBasis(sheets,{date,pattern});
  if(!basis.ok)return no('master-not-ready','共通マスターを読めないため、草案を作れません。');
  if(masterVersion!==null&&masterVersion!==basis.masterVersion)return no('stale-proposal','話していた時の共通マスターが、今のものと違います。最新の基本で確かめ直してください。');
  const week={format:'jfriends-week-input',formatVersion:1,planId:'PLAN-'+date.replaceAll('-',''),serviceDate:date,title:PATTERNS[pattern],attendance:{default:'参加'}};
  const assumptions=['奉仕者は全員参加として組んでいます。欠席はまだ反映していません。'];
  if(pattern!=='ordinary'){
   const at=basis.program.find(r=>r.key==='activity');
   week.activity={title:'イベント（内容は未定）',start:at.start,end:at.nextStart,groups:basis.master.classes.map(c=>({id:'G-'+c.id,classIds:[c.id],mode:'teacher-guides'}))};
   assumptions.push('イベントはクラスごとのグループにしています。場所・人数・動きは未定です。');
  }
  if(dryRun){ // 保存せずに、できる草案だけを見る。受け取る変更を先に検査するため。
   const scratch=makeCommonTrialStore(memoryBackend(),{today:()=>'2026-12-31',loadMaster:async()=>sheets}),r=await scratch.initialize({week,pattern});
   return r.ok===false?explain(r):{ok:true,key:date,assumptions,masterVersion:basis.masterVersion,state:adminProjection(r,date)};
  }
  const r=await store.initialize({week,pattern});if(r.ok===false)return explain(r);
  added.set(date,{date,pattern});return {ok:true,key:date,assumptions};
 };
 const trim=()=>{while(reviews.size>=50)reviews.delete(reviews.keys().next().value);};
 const keep=r=>{const reviewId=randomUUID();trim();reviews.set(reviewId,r);return reviewId;};
 const messages=list=>list.filter(i=>i.level!=='info').map(i=>i.message);
 const programChanges=(before,after)=>{
  const rows=p=>[...p.program,...p.milestones],text=r=>r?r.start+'〜'+(r.end??''):'なし',old=new Map(rows(before).map(r=>[r.key,r]));
  return rows(after).filter(r=>text(old.get(r.key))!==text(r)).map(r=>({title:r.title,before:text(old.get(r.key)),after:text(r)}));
 };
 // Both views show the same review, for an ordinary change and for going back one save.
 const describe=({before,after,base,compared,summary})=>({
  program:programChanges(before,after),slots:slotChanges(before,after,base),summary,
  newIssues:messages(compared.newIssues),changedIssues:messages(compared.changedIssues),resolvedIssues:messages(compared.resolvedIssues),
  remainingCount:compared.remainingIssues.filter(i=>i.level!=='info').length,
  covers:after.covers.concat(before.covers.filter(b=>!after.covers.some(a=>a.forId===b.forId)).map(b=>({...b,personId:null,personName:after.people.find(p=>p.id===b.forId)?.attendance==='欠席'?'未定':'なし'}))).flatMap(c=>{
   const old=before.covers.find(b=>b.forId===c.forId);if(old?.personId===c.personId)return [];
   const line=d=>(d.start?d.start+' ':'')+d.title,mine=(p,id)=>p.duties.filter(d=>d.personId===id),gone=(id)=>id?mine(before,id).filter(d=>!mine(after,id).some(x=>x.id===d.id)).map(line):[];
   const own=after.people.find(p=>p.id===c.personId),both=own?.classId&&own.classId!==c.classId?own.className+'と'+c.className:null;
   return [{name:c.forName,className:c.className,both,before:old?.personName??'未定',after:c.personName,
    added:c.personId?mine(after,c.personId).filter(d=>d.coverFor===c.forId).map(line):[],removed:[old&&old.personId!==c.personId?{name:old.personName,duties:gone(old.personId)}:null,c.personId?{name:c.personName,duties:gone(c.personId)}:null].filter(x=>x?.duties.length)}];
  }),
  absences:after.people.filter(p=>p.attendance!=='参加'&&before.people.find(x=>x.id===p.id)?.attendance==='参加').map(p=>({name:p.name,attendance:p.attendance,duties:before.duties.filter(d=>d.personId===p.id).map(d=>(d.start?d.start+' ':'')+d.title)})),
 });
 const dutyLine=(op,editable,human)=>{
  const row=editable.duties.find(d=>d.id===op.id),names=ids=>ids.map(id=>editable.controls.find(c=>c.id==='att-'+id)?.title??id).join('・')||'未定';
  const kept=JSON.stringify(row.personIds)===JSON.stringify(op.value),status=human?'confirmed':kept?row.decisionStatus:'proposed';
  if(!kept)return row.title+'：'+names(row.personIds)+'（'+statusLabel(row.decisionStatus)+'） → '+names(op.value)+'（'+statusLabel(status)+'）';
  return row.title+'：担当者は'+names(row.personIds)+'のまま、'+(status===row.decisionStatus?'状態も'+statusLabel(status)+'のまま':'状態だけを'+statusLabel(row.decisionStatus)+' → '+statusLabel(status));
 };
 const prepare=async(input,structured=false)=>{
   const {pattern,revision,text,edits,humanDuty=false,shiftFollowing=false,restoreFollowing=false,alignCue=false,covers=[],transfer=false}=input??{};
   if(!valid(pattern)||[humanDuty,shiftFollowing,restoreFollowing,alignCue].some(x=>typeof x!=='boolean')||(shiftFollowing&&restoreFollowing))return no('invalid','変更の入力を確認してください。');
   const date=dateOf(pattern),sessionId=randomUUID(),base=await store.openSession({date,sessionId,expectedRevision:revision});
   // covers：画面で先生が人を選んだものだけが入る欄。文章やAIの案（text / edits）とは入口を分け、ここだけを人の確定として扱う。
   if(!Array.isArray(covers)||covers.length>10||covers.some(c=>!c||Object.keys(c).length!==2||!base.editable.covers.some(x=>x.id===c.id)||!(c.personId===null||base.editable.controls.some(x=>x.id==='att-'+c.personId)))||new Set(covers.map(c=>c.id)).size!==covers.length)return no('invalid','代わりに入る人の選択を確認してください。');
   const saved=await store.read(date);if(saved.revision!==revision)return explain({code:'changed-elsewhere'});
   const full={...base.editable,catalog:saved.catalog},words={...wordsFor(full),state:full};
   const only=covers.length&&(structured?Array.isArray(edits)&&!edits.length:text===undefined||text==='');
   const parsed=only||structured&&alignCue&&Array.isArray(edits)&&!edits.length?{ok:true,operations:[],descriptions:[]}:transfer?transferOperations(edits,words.state,beforeIn):structured?parseStructured(edits,base.editable):interpret(text,base.editable);
   if(!parsed.ok)return parsed;
   if(covers.length){ // 選び直した人を優先する
    const kept=parsed.operations.map((o,i)=>[o,parsed.descriptions[i]]).filter(([o])=>!covers.some(c=>o.collection==='covers'&&o.id===c.id)),nameOf=id=>id?base.editable.controls.find(x=>x.id==='att-'+id).title:'未定';
    parsed.operations=[...kept.map(x=>x[0]),...covers.map((c,i)=>({...set(c.id,'covers','personId',c.personId,0),opId:'cover-choice-'+i}))];
    parsed.descriptions=[...kept.map(x=>x[1]),...covers.map(c=>{const row=base.editable.covers.find(x=>x.id===c.id);return row.title+'：'+nameOf(row.personId)+' → '+nameOf(c.personId);})];
   }
   const confirmedDutyIds=[...(humanDuty?parsed.operations.filter(x=>['duties','covers'].includes(x.collection)||x.collection==='dayDuties'&&x.type==='add').map(x=>x.id):[]),...covers.map(c=>c.id)],descriptions=parsed.operations.map((op,i)=>op.collection==='duties'&&op.field==='personIds'?dutyLine(op,base.editable,humanDuty):parsed.descriptions[i]);
   let operations=parsed.operations;const adjust={alignCue:false,shiftedBy:null,restored:[]};
   if(operations.some(o=>o.collection==='program'&&o.id==='worship-1'&&o.field==='start'))descriptions.push('礼拝開始そのものの時刻を変えます。');
   if(alignCue||parsed.alignCue){
    const start=operations.find(o=>o.id==='farewell'&&o.field==='start')?.value??saved.plan.program.find(r=>r.key==='farewell').start,cue=saved.plan.milestones.find(m=>m.key==='closing-cue'),value=clock(minutes(start)-saved.base.cueMinutes);
    operations=[...operations,set('closing-cue','program','start',value,operations.length)];adjust.alignCue=true;
    descriptions.push('「'+cue.title+'」を解散の'+saved.base.cueMinutes+'分前に合わせる '+cue.start+' → '+value);
   }
   const restore=followingRestore(saved.plan,operations);
   if(restoreFollowing){
    if(!restore)return no('nothing-to-restore','元に戻せる、自動でずらした時刻がありません。');
    operations=restore.operations;adjust.restored=restore.keys;descriptions.push('自動でずらした後続の時刻も、ずらす前に戻す');
   }
   const patch={planId:base.editable.planId,masterVersion:base.editable.masterVersion,baseRevision:revision,baseFingerprint:base.baseFingerprint,operations};
   const args={date,sessionId,patch,confirmedDutyIds,adjust};let p=await store.previewPatch(args);
   if(!p.ok&&p.code==='following-start-conflict'){
    const stop=reason=>({...no(p.code,'進行が重なります。'),resolution:{canShift:false,reason}}),proposal=followingProposal(saved.plan,operations);
    if(!proposal.canShift)return stop(proposal.reason);
    const shifted={...args,patch:{...patch,operations:proposal.operations},adjust:{...adjust,shiftedBy:proposal.triggerId}},check=await store.previewPatch(shifted);
    if(!check.ok)return stop('終了時刻や他の予定との整合を保てないため、時刻を選び直してください。');
    const slots=slotChanges(saved.plan,check.plan,saved.base);
    if(!shiftFollowing)return {...no(p.code,'後続の進行と重なります。'),resolution:{canShift:true,reason:shorterText(slots)+proposal.reason,slots}};
    Object.assign(args,shifted);p=check;descriptions.push('後続の基本進行を同じ分数ずらす（'+(proposal.reason.includes('礼拝開始')?'礼拝開始':'終了時刻')+'は維持）');
   }
   if(!p.ok)return explain(p,base.editable,args.patch.operations);
   const lost=p.changes.filter(c=>p.requiresDeleteApproval.includes(c.opId)).map(c=>{
    if(Object.hasOwn(EXTENDED,c.collection)){const f=EXTENDED[c.collection].fields[c.field];return c.type==='remove'?words.title(c.collection,c.before)+'（'+words.record(EXTENDED[c.collection].fields,c.before)+'）':words.title(c.collection,base.editable[c.collection].find(r=>r.id===c.id))+'の'+f.label+'：'+words.value(f,Array.isArray(c.before)&&c.after?c.before.filter(x=>!c.after.some(y=>JSON.stringify(x)===JSON.stringify(y))):c.before);}
    const title=c.before?.title??base.editable[c.collection].find(r=>r.id===c.id)?.title??'選んだ項目';
    if(c.type==='remove')return title+'（'+(c.collection==='program'?'進行 '+c.before.start:c.before.jobId?'今週の指定':'準備')+'）';
    if(c.collection==='controls')return title+'の決まっていた担当：'+(base.editable.duties.find(d=>d.id===c.id.slice(6))?.personIds??[]).map(id=>base.editable.controls.find(x=>x.id==='att-'+id)?.title??'登録のない人').join('・');
    if(c.field==='personId')return title+'：'+(base.editable.controls.find(x=>x.id==='att-'+c.before)?.title??'登録のない人');
    return title+'：'+(c.field==='personIds'?c.before.filter(id=>!c.after.includes(id)).map(id=>base.editable.controls.find(x=>x.id==='att-'+id)?.title??'登録のない人').join('・'):{end:'決めた終了時刻',date:'日付',start:'時刻',dueDate:'期限の日',dueTime:'期限の時刻',placeId:'場所',note:'補足'}[c.field]??'内容');
   });
   const reviewId=keep({kind:'patch',args,reviewToken:p.reviewToken,requiresDeleteApproval:p.requiresDeleteApproval,revision});
   observeReview?.(reviewId,{before:saved,after:{week:p.sourceCandidate,plan:p.plan,granted:p.granted},changes:p.changes,operations:args.patch.operations});
   const end=p.plan.program.find(r=>r.key==='farewell').start,cue=p.plan.milestones.find(m=>m.key==='closing-cue'),cueAt=clock(minutes(end)-saved.base.cueMinutes);
   return {ok:true,reviewId,descriptions,...describe({before:saved.plan,after:p.plan,base:saved.base,compared:p,summary:p.summary}),
    requiresDeletion:p.requiresDeleteApproval.length>0,removed:lost,hasDuty:operations.some(x=>x.collection==='duties'||x.collection==='dayDuties'&&x.type==='add'&&x.record.personIds.length),humanDuty,needsHuman:p.needsHuman.map(x=>({title:x.title,status:statusLabel(x.decisionStatus)})),
    coverChoices:choicesFor(saved.plan,p.coverView,operations),
    cueSuggestion:!adjust.alignCue&&cue.start!==cueAt?{text:'「'+cue.title+'」は'+cue.start+'のままです。解散の'+saved.base.cueMinutes+'分前（'+cueAt+'）に合わせることもできます。'}:null,
    restoreSuggestion:restore&&!restoreFollowing&&!adjust.shiftedBy&&!args.adjust.shiftedBy?{text:'前に「後ろもずらす」で動いた'+restore.keys.length+'件は、今の時刻のままです。ずらす前の時刻に戻すこともできます。'}:null,changed:p.changed};
  };
 // 変更案の中で新しく欠席になった教師と、代わりの人を変えた教師だけ、その場で選べるようにする。
 const choicesFor=(before,after,operations)=>coverChoices(after).filter(c=>before.people.find(p=>p.id===c.forId).attendance!=='欠席'||operations.some(o=>o.id===c.id));
 const prepareUndo=async({pattern,revision})=>{
  if(!valid(pattern))return no('bad-pattern','パターンを確認してください。');
  const date=dateOf(pattern),p=await store.previewUndo({date,expectedRevision:revision});if(!p.ok)return explain(p);
  const reviewId=keep({kind:'undo',date,revision,reviewToken:p.reviewToken,requiresDeleteApproval:p.lost});
   observeReview?.(reviewId,{before:p.now,after:p.then,changes:[],operations:[]});
  const status=v=>new Map(v.editable.duties.filter(d=>!d.off).map(d=>[d.id,d])),old=status(p.now),duties=[...status(p.then)].flatMap(([id,d])=>{const was=old.get(id);return was&&was.decisionStatus!==d.decisionStatus?[dutyLine({id,value:d.personIds},p.now.editable,false).split('：')[0]+'：'+statusLabel(was.decisionStatus)+' → '+statusLabel(d.decisionStatus)]:[];});
  return {ok:true,undo:true,reviewId,descriptions:['直前の保存（v'+revision+'）の前の内容に戻します。新しい版として保存します。',...duties],
   ...describe({before:p.now.plan,after:p.then.plan,base:p.now.base,compared:p,summary:whatChanges(publishedContent(p.now.plan),publishedContent(p.then.plan))}),
   requiresDeletion:p.lost.length>0,removed:p.lost,hasDuty:false,humanDuty:false,needsHuman:[],coverChoices:[],cueSuggestion:null,restoreSuggestion:null,changed:true};
 };
 // 同じ変更の中で足す進行・仕事の中身は、まだ行がないので「未定」から始まる。
 const beforeIn=(state,e)=>{const row=state[e.collection].find(r=>r.id===e.id);return e.type==='add'?null:e.type==='remove'?row:row?row[e.field]:null;};
 return {
  state,createWeek,
  async volunteerSnapshot(pattern){if(!valid(pattern))return no('bad-pattern','Unknown week');const v=await store.read(dateOf(pattern));return structuredClone({ok:true,revision:v.revision,plan:v.plan,week:{dayDuties:v.week.dayDuties??[]}});},
  async handoffSource(pattern){return valid(pattern)?structuredClone((await store.read(dateOf(pattern))).week):null;},
  async handoffBasis(pattern){
   if(!valid(pattern))return null;
   const v=await store.read(dateOf(pattern));
   return {pattern,planId:v.editable.planId,date:v.week.serviceDate,revision:v.revision,masterVersion:v.editable.masterVersion,baseFingerprint:fingerprint(v.editable)};
  },
  async adminState(pattern){if(!valid(pattern))return no('bad-pattern','パターンを確認してください。');return adminProjection(await store.read(dateOf(pattern)),pattern);},
  prepare:data=>prepare(data),
  prepareStructured:data=>prepare(data,true),
  prepareTransfer:data=>prepare({...data,transfer:true},true),
  // 受け取った進行の変更を全部入れたら、どの進行が何時に始まるか。一緒に動く進行も含む。試すだけで、確認も保存もしない。作れない時は null。
  async startsAfter({pattern,revision,edits}){
   const date=dateOf(pattern),sessionId=randomUUID(),base=await store.openSession({date,sessionId,expectedRevision:revision}),saved=await store.read(date);
   const parsed=transferOperations(edits,{...base.editable,catalog:saved.catalog},beforeIn);if(!parsed.ok)return null;
   const p=await store.previewPatch({date,sessionId,patch:{planId:base.editable.planId,masterVersion:base.editable.masterVersion,baseRevision:revision,baseFingerprint:base.baseFingerprint,operations:parsed.operations},confirmedDutyIds:[],adjust:{alignCue:false,shiftedBy:null,restored:[]}});
   return p.ok?[...p.plan.program.map(r=>[r.key,r.start]),...p.plan.milestones.map(r=>[r.key,r.start]),...(p.plan.activity?[['transition',p.plan.activity.transition.start]]:[])]:null;
  },
  prepareUndo,
  async apply({reviewId,approveDeletion=false}){
   if(typeof approveDeletion!=='boolean')return no('invalid','削除の確認が必要です。');
   const r=reviews.get(reviewId);if(!r)return no('review-expired','変更案をもう一度確認してください。');
   if(r.requiresDeleteApproval.length&&!approveDeletion)return no('delete-approval-required','外れる内容（'+[...new Set(r.requiresDeleteApproval)].length+'件）を確かめて、承認の印を付けてください。');
   const result=r.kind==='undo'?await store.applyUndo({date:r.date,expectedRevision:r.revision,reviewToken:r.reviewToken,approveLoss:approveDeletion}):await store.applyPatch({...r.args,reviewToken:r.reviewToken,explicitDeleteIds:approveDeletion===true?r.requiresDeleteApproval:[]});
   if(result.ok===false)return explain(result);
   const key=Object.keys(dateMap).find(k=>dateMap[k]===result.week.serviceDate)??result.week.serviceDate;
   return {...pack(result,key),saveStatus:result.status};
  },
  async confirm({pattern,revision,key}){if(!valid(pattern))return no('bad-pattern','パターンを確認してください。');return pack(await store.confirm({date:dateOf(pattern),expectedRevision:revision,key}),pattern);},
 };
}
