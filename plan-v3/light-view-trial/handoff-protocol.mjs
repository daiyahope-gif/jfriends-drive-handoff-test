// 2B: fictional data only. External AI receives data, never authority or session secrets.
export const PROTOCOL_VERSION=1;
const exact=(x,keys)=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const short=(x,max=500)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const list=(x,fn)=>Array.isArray(x)&&x.length<=20&&x.every(fn);
const clock=x=>x===null||typeof x==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x);
const date=x=>x===null||typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
export const basisKeys=['contextId','pattern','planId','date','revision','masterVersion','baseFingerprint'];
export const MAX_HANDOFF_BYTES=512000;
export function envelopeErrors(p,validEdit){
 const errors=[],bad=(field,reason,index)=>errors.push({field,reason,...(index===undefined?{}:{index})});
 const shape=(x,keys,field,index)=>{
  if(!x||Object.getPrototypeOf(x)!==Object.prototype){bad(field,'オブジェクトを指定してください。',index);return false;}
  const missing=keys.filter(k=>!Object.hasOwn(x,k)),extra=Object.keys(x).filter(k=>!keys.includes(k));
  if(missing.length)bad(field,'不足: '+missing.join('、'),index);
  if(extra.length)bad(field,'未対応のキー: '+extra.join('、'),index);
  return !missing.length&&!extra.length;
 };
 if(!shape(p,['protocolVersion','basis','edits','questions','suggestions','unhandled'],'返答'))return errors;
 if(new TextEncoder().encode(JSON.stringify(p)).length>MAX_HANDOFF_BYTES)return [{field:'返答',reason:'512000バイトを超えています。返答を分割してください。'}];
 if(p.protocolVersion!==PROTOCOL_VERSION)bad('protocolVersion','対応版は1です。');
 shape(p.basis,basisKeys,'basis');
 for(const k of ['edits','questions','suggestions','unhandled']){
  if(!Array.isArray(p[k])||p[k].length>20){bad(k,'配列で20件以内にしてください。');continue;}
  for(const [i,x] of p[k].entries()){
   if(k==='edits'){
    if(!shape(x,['edit','origin','reason'],k,i))continue;
    if(!['user-stated','ai-suggested'].includes(x.origin))bad('edits.origin','user-stated または ai-suggested を指定してください。',i);
    if(!short(x.reason))bad('edits.reason','1〜500文字で理由を指定してください。',i);
    const e=x.edit,keys=e?.type==='add'?['type','collection','record']:e?.type==='remove'?['type','collection','id']:['type','collection','id','field','value'];
    if(shape(e,keys,'edits.edit',i)&&!validEdit(e))bad('edits.edit','操作・対象・項目・値の型を確認してください（'+String(e.collection)+' / '+String(e.field??e.type)+'）。',i);
   }else if(k==='unhandled'){
    if(shape(x,['text','reason'],k,i)&&(!short(x.text,2000)||!short(x.reason)))bad(k,'原文は1〜2000文字、理由は1〜500文字です。',i);
   }else if(!short(x))bad(k,'1〜500文字の文字列を指定してください。',i);
  }
 }
 return errors;
}
export const envelopeOk=(p,validEdit)=>!envelopeErrors(p,validEdit).length;
export function contextData(state){
 // Explicit allowlist. No review IDs, human confirmation keys, credentials or original source documents.
 return {
  program:state.program.map(({id,title,start,end,endKind,parentId,startOrigin})=>({id,title,start,end,endKind,parentId,startOrigin:startOrigin??'unknown'})),
  duties:state.duties.map(({id,title,personIds,decisionStatus,decisionOrigin})=>({id,title,personIds,decisionStatus,decisionOrigin})),
  preparations:state.preparations.map(({id,title,date,start,personIds,origin})=>({id,title,date,start,personIds,origin:origin??'week'})),
  controls:state.controls.map(({id,title,state,role,className})=>({id,title,state,role:role??null,className:className??null})),
  issues:state.issues.map(({level,short,message,group})=>({level,short,message,group})),
  covers:Object.values(state.coverOptions).map(({id,options})=>({id,personId:state.covers.find(x=>x.id===id)?.personId??null,candidateIds:options.map(x=>x.id)}))
 };
}
export function priority(row,e){
 if(e.collection==='program'&&['start','end'].includes(e.field))return 1;
 if(row?.decisionOrigin==='human-week'||e.collection==='covers'&&row?.personId||e.collection==='program'&&row?.startOrigin==='week'||e.collection==='preparations'&&row?.origin!=='master'&&e.type!=='add')return 2;
 if(e.type==='remove'||e.value===null||Array.isArray(e.value)&&!e.value.length)return 3;
 return 4;
}
// Reject invalid entries by index instead of silently dropping or guessing. No proposal is staged
// until all entries pass this first check. Cross-plan/time overlap is still reviewed by the core.
export function checkItems(edits,state,beforeValue){
 const people=new Map(state.controls.filter(c=>c.id.startsWith('att-')).map(c=>[c.id.slice(4),c]));
 const rows=contextData(state),errors=[],dependencies={};
 const attendance=(id)=>edits.findIndex(e=>e.collection==='controls'&&e.id==='att-'+id&&e.field==='state');
 for(const [i,e] of edits.entries()){
  const fail=reason=>errors.push({index:i,reason});
  if(beforeValue(state,e)===undefined){fail('対象のIDが見つかりません。');continue;}
  const v=e.type==='add'?e.record:{[e.field]:e.value};
  if(('start'in v&&!clock(v.start))||('end'in v&&!clock(v.end))||('date'in v&&!date(v.date))){fail('時刻または日付の形式が正しくありません。');continue;}
  if('title'in v&&!short(v.title,120)){fail('名前は1〜120文字で指定してください。');continue;}
  const assignees=v.personIds??(v.personId?[v.personId]:[]);
  if(assignees.some(id=>!people.has(id))){fail('奉仕者IDが登録されていません。');continue;}
  if(e.collection==='controls'&&!(e.id.startsWith('att-')?['参加','欠席','未回答']:['none','used','undecided']).includes(e.value)){fail('この項目の状態として指定できません。');continue;}
  if(e.collection==='covers'&&e.value!==null){
   const target=e.id.slice(6),a=attendance(target),b=attendance(e.value);
   const effective=(id,j)=>j<0?people.get(id)?.state:edits[j].value;
   if(target===e.value||effective(target,a)!=='欠席'||effective(e.value,b)!=='参加'){fail('代わりの人は欠席する教師とは別の、参加する奉仕者である必要があります。');continue;}
   const required=[];
   if(people.get(target)?.state!=='欠席'&&a>=0)required.push('op-'+a);
   if(people.get(e.value)?.state!=='参加'&&b>=0)required.push('op-'+b);
   dependencies['op-'+i]=required;
  }
  if(e.collection==='duties'&&assignees.some(id=>(attendance(id)<0?people.get(id)?.state:edits[attendance(id)].value)!=='参加')){fail('担当者が参加することを確認してください。');continue;}
  if(e.collection==='duties')dependencies['op-'+i]=assignees.filter(id=>people.get(id)?.state!=='参加'&&attendance(id)>=0).map(id=>'op-'+attendance(id));
 }
 return {errors,dependencies,rows};
}

// Human-readable proposal preview, not a save permission. Stable IDs remain in edit.
export function proposalLabel(row,e,rows,before){
 const name=id=>rows.controls.find(c=>c.id==='att-'+id)?.title??id;
 const val=(k,v)=>v==null?'未定':k==='personIds'?v.map(name).join('・')||'未定':k==='personId'?name(v):k==='state'?({none:'なし',used:'使う',undecided:'未定'}[v]??v):String(v);
 const fields={start:'開始',end:'終了',title:'内容',date:'日付',personIds:'担当',personId:'代わり',state:'状態'};
 const title=row?.title??(e.collection==='covers'?name(e.id.slice(6))+'の代わり':e.id);
 if(e.type==='add')return {title:'準備を追加：'+e.record.title,before:'なし',after:[e.record.date??'日付未定',e.record.start??'時刻未定',val('personIds',e.record.personIds)].join('／')};
 if(e.type==='remove')return {title, before:row?.title??title,after:'削除／今週の指定を解除'};
 return {title:title+(['state','personId'].includes(e.field)?'':'（'+fields[e.field]+'）'),before:val(e.field,before),after:val(e.field,e.value)};
}
