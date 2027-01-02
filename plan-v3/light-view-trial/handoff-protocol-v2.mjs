// 第4段階：計画の全項目を、まとめて一度で受け取る約束（版2）。版1（20件・直接修正）の約束は変えない。
// 項目・型・言葉は extended-collections.mjs の一つの表だけを見る。ここにあるのは「受け取ってよいか」の判断だけで、保存の権限はない。
import { EXTENDED,EXTENDED_NAMES,PREPARATION_FIELDS,PROGRAM_FIELDS,REQUIRED_PROGRAM,NEW_ID,LIST_MAX,emptyOf,fieldsOf,placementId,valueOk,wordsFor } from '../extended-collections.mjs';
import { basisKeys,checkItems,contextData,MAX_HANDOFF_BYTES,proposalLabel } from './handoff-protocol.mjs';

export const PROTOCOL='jfriends-plan-handoff',PROTOCOL_VERSION_2=2;
// 上限の根拠は STAGE4-HANDOFF.md。越えたものは切り捨てずに、全体を断る。
export const MAX_EDITS=400,MAX_NOTES=100,MAX_DEPTH=10,MAX_VERSION=999;
const PATTERNS=['ordinary','shortGame','noGame','festival'],SHA=/^[0-9a-f]{64}$/,HANDOFF_ID=/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/;
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const short=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const isVersion2=x=>plain(x)&&(Object.hasOwn(x,'protocol')||x.protocolVersion===PROTOCOL_VERSION_2);
const LEGACY={duties:{personIds:{kind:'persons',label:'担当',required:true}},controls:{state:{kind:'choice',label:'状態',required:true,values:{'参加':'参加','欠席':'欠席','未回答':'未回答',none:'なし',used:'使う',undecided:'未定'}}},covers:{personId:{kind:'person',label:'代わり',required:false}}};
const fieldTable=c=>Object.hasOwn(LEGACY,c)?LEGACY[c]:fieldsOf(c);
const OPS={program:['set','add','remove'],preparations:['set','add','remove'],duties:['set'],controls:['set'],covers:['set'],...Object.fromEntries(EXTENDED_NAMES.map(c=>[c,EXTENDED[c].ops]))};
export const COLLECTIONS=Object.keys(OPS);
const LINK=/(?:https?:|ftp:|file:|data:|blob:|www\.|drive\.google|docs\.google)/iu;
const texts=v=>typeof v==='string'?[v]:Array.isArray(v)?v.flatMap(texts):plain(v)?Object.values(v).flatMap(texts):[];
// 入れ子が深すぎるものは、読み進める前に断る（再帰を使わない）。
export function tooDeep(x,max=MAX_DEPTH){
 let level=[x];
 for(let d=0;level.length;d++){if(d>max)return true;level=level.flatMap(v=>v!==null&&typeof v==='object'?Object.values(v).filter(c=>c!==null&&typeof c==='object'):[]);}
 return false;
}

// 追加の時だけ、書かなかった任意の欄を「未定」にそろえる。必須の欄と知らない欄は、補わずに断る。
function readEdit(e){
 if(!plain(e))return {reason:'変更の形が正しくありません。'};
 if(typeof e.collection!=='string'||!Object.hasOwn(OPS,e.collection))return {reason:'対応していない項目の種類です。'};
 if(!OPS[e.collection].includes(e.type))return {reason:'この項目では、その操作（'+String(e.type).slice(0,20)+'）はできません。'};
 const need={set:['type','collection','id','field','value'],add:['type','collection','record'],remove:['type','collection','id']}[e.type],extra=Object.keys(e).filter(k=>!need.includes(k)),missing=need.filter(k=>!Object.hasOwn(e,k));
 if(extra.length||missing.length)return {reason:(missing.length?'不足: '+missing.join('、'):'未対応のキー: '+extra.join('、'))};
 const fields=fieldTable(e.collection),wrong=(f,k)=>'「'+(f?.label??k)+'」の値が正しくありません。';
 if(e.type==='remove')return typeof e.id==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(e.id)?{edit:e}:{reason:'IDが正しくありません。'};
 if(e.type==='set'){
  if(typeof e.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(e.id))return {reason:'IDが正しくありません。'};
  if(typeof e.field!=='string'||!Object.hasOwn(fields,e.field))return {reason:'この項目にない欄です。'};
  const f=fields[e.field];
  if(f.createOnly)return {reason:'「'+f.label+'」は、追加する時だけ決められます。'+(e.collection==='dayDuties'?'担当を変える時は duties を使ってください。':'')};
  // 「未定に戻す」の null は、追加の時と同じく、その欄の空の形（一覧なら空の一覧）にそろえる。
  if(e.value===null&&valueOk(f,null))return {edit:{...e,value:emptyOf(f)}};
  return valueOk(f,e.value)||e.collection==='duties'&&Array.isArray(e.value)&&!e.value.length?{edit:e}:{reason:wrong(f,e.field)};
 }
 if(!plain(e.record))return {reason:'追加する内容（record）が正しくありません。'};
 const record={...e.record};
 if(e.collection==='placements'&&!Object.hasOwn(record,'id')&&['target','segment','classId'].every(k=>typeof record[k]==='string'))record.id=placementId(record);
 const unknown=Object.keys(record).filter(k=>k!=='id'&&!Object.hasOwn(fields,k));
 if(unknown.length)return {reason:'未対応のキー: '+unknown.join('、')};
 if(typeof record.id!=='string'||e.collection==='placements'&&record.id!==placementId(record)||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(record.id))return {reason:'追加する物のID（record.id）が正しくありません。'};
 for(const [k,f] of Object.entries(fields)){
  if(!Object.hasOwn(record,k)){if(f.required)return {reason:'不足: '+f.label+'（'+k+'）'};record[k]=emptyOf(f);}
  else if(!valueOk(f,record[k]))return {reason:wrong(f,k)};
  else if(record[k]===null)record[k]=emptyOf(f);
 }
 if(record.start&&record.end&&record.start>=record.end)return {reason:'終わりが、始まりと同じか前になっています。'};
 if(e.collection==='items'&&(record.itemId===null)===(record.name===null))return {reason:'登録済みの物品（itemId）か、今回だけの名前（name）の、どちらか一つを指定してください。'};
 return {edit:{type:'add',collection:e.collection,record:{id:record.id,...Object.fromEntries(Object.keys(fields).map(k=>[k,record[k]]))}}};
}
// 形だけの検査。計画の中身とは比べない。一つでも違えば、全体を断る（一部だけ受け取った計画を作らない）。
export function readEnvelope(p){
 const errors=[],bad=(field,reason,index)=>errors.push({field,reason,...(index===undefined?{}:{index})});
 const shape=(x,keys,field,index,optional=[])=>{
  if(!plain(x)){bad(field,'オブジェクトを指定してください。',index);return false;}
  const missing=keys.filter(k=>!Object.hasOwn(x,k)),extra=Object.keys(x).filter(k=>!keys.includes(k)&&!optional.includes(k));
  if(missing.length)bad(field,'不足: '+missing.join('、'),index);
  if(extra.length)bad(field,'未対応のキー: '+extra.map(k=>k.slice(0,60)).join('、'),index);
  return !missing.length&&!extra.length;
 };
 const done=(edits=[])=>({errors,edits});
 if(!plain(p)){bad('受け渡し','オブジェクトを指定してください。');return done();}
 if(p.protocol!==PROTOCOL||p.protocolVersion!==PROTOCOL_VERSION_2){bad('protocolVersion','対応していない約束の版です。');return done();}
 if(tooDeep(p)){bad('受け渡し','入れ子が深すぎます。');return done();}
 if(new TextEncoder().encode(JSON.stringify(p)).length>MAX_HANDOFF_BYTES){bad('受け渡し',MAX_HANDOFF_BYTES+'バイトを超えています。一部だけを受け取ることはしません。');return done();}
 if(!shape(p,['protocol','protocolVersion','transfer','basis','edits','snapshot','questions','suggestions','unhandled'],'受け渡し'))return done();
 if(shape(p.transfer,['handoffId','version','basedOnVersion'],'transfer')){
  const {handoffId,version,basedOnVersion}=p.transfer;
  if(typeof handoffId!=='string'||!HANDOFF_ID.test(handoffId))bad('transfer','handoffId は英数字・記号（-_）の8〜80文字です。');
  if(!Number.isInteger(version)||version<1||version>MAX_VERSION)bad('transfer','version は1から'+MAX_VERSION+'の整数です。');
  else if(!Number.isInteger(basedOnVersion)||basedOnVersion<0||basedOnVersion>=version)bad('transfer','basedOnVersion は、全部入りなら0、前の版の続きなら前の版の番号です。');
 }
 const b=p.basis;
 if(b?.kind==='existing'){
  if(shape(b,['kind',...basisKeys],'basis')&&(!Number.isInteger(b.revision)||b.revision<1||!SHA.test(String(b.baseFingerprint))||!PATTERNS.includes(b.pattern)||!['contextId','planId','date','masterVersion'].every(k=>short(b[k],200))))bad('basis','基準の版の形が正しくありません。');
 }else if(b?.kind==='new'){
  if(shape(b,['kind','pattern','date','masterVersion'],'basis')&&(!PATTERNS.includes(b.pattern)||!valueOk({kind:'date'},b.date)||b.date===null||!(b.masterVersion===null||short(b.masterVersion,200))))bad('basis','新しい週の型・日付の形が正しくありません。');
 }else bad('basis','kind は existing（作ってある週）か new（新しい週）です。');
 const edits=[];
 if(!Array.isArray(p.edits)||p.edits.length>MAX_EDITS)bad('edits','変更は'+MAX_EDITS+'件以内の配列にしてください。一部だけを受け取ることはしません。');
 else for(const [i,x] of p.edits.entries()){
  if(!shape(x,['edit','origin','reason'],'edits',i,['expected']))continue;
  if(!['user-stated','ai-suggested'].includes(x.origin))bad('edits','origin は user-stated か ai-suggested です。',i);
  if(!short(x.reason,500))bad('edits','reason は1〜500文字です。',i);
  const r=readEdit(x.edit);if(r.reason){bad('edits',r.reason,i);continue;}
  if(Object.hasOwn(x,'expected')&&x.edit.type!=='set')bad('edits','expected は、値を変える時（set）だけ使えます。',i);
  const e=r.edit,c=e.collection;
  // 画像の本体・リンク・実ファイルの番号は持ち込まない。資料は「枠」だけを受け取る。
  if(texts(e.type==='add'?e.record:e.value).some(t=>LINK.test(t)))bad('edits','リンクやファイルの場所は受け取れません。資料は名前と登録の状態だけにしてください。',i);
  // 見て確かめた事実は、AIの案では「済み」にしない。
  const now=k=>e.type==='add'?e.record[k]:e.field===k?e.value:undefined;
  if(x.origin==='ai-suggested'&&(c==='items'&&now('status')==='ready'||c==='materials'&&now('status')==='registered'||c==='week'&&now('itemsComplete')===true))bad('edits','「準備済」「登録済」「これで全部」は、人が確かめた時だけ指定できます。',i);
  // 追加の時に、会話で実際に書かれていた欄。書かれていない欄の null と、はっきり書かれた null を区別する。
  edits.push({edit:e,origin:x.origin,reason:x.reason,index:i,...(e.type==='add'?{given:Object.keys(x.edit.record).filter(k=>k!=='id')}:{}),...(Object.hasOwn(x,'expected')?{expected:x.expected}:{})});
 }
 if(p.snapshot!==null&&shape(p.snapshot,['program'],'snapshot')&&(!Array.isArray(p.snapshot.program)||p.snapshot.program.length>100||!p.snapshot.program.every(r=>plain(r)&&Object.keys(r).length===2&&short(r.id,80)&&Object.hasOwn(r,'start')&&valueOk({kind:'clock'},r.start))))bad('snapshot','program は {id,start} の100件以内の配列です。');
 for(const [k,max] of [['questions',2000],['suggestions',2000]])if(!Array.isArray(p[k])||p[k].length>MAX_NOTES||!p[k].every(x=>short(x,max)))bad(k,MAX_NOTES+'件以内、各'+max+'文字以内の文にしてください。');
 if(!Array.isArray(p.unhandled)||p.unhandled.length>MAX_NOTES)bad('unhandled',MAX_NOTES+'件以内の配列にしてください。');
 else for(const [i,x] of p.unhandled.entries())if(shape(x,['text','reason'],'unhandled',i)&&!(short(x.text,2000)&&short(x.reason,500)))bad('unhandled','text は2000文字、reason は500文字以内です。',i);
 return done(edits);
}

export const keyOf=e=>e.collection+'/'+(e.type==='add'?e.record.id:e.id);
const REF_COLLECTION={program:'program',duty:'duties',preparation:'preparations',group:'groups',item:'items',step:'steps'};
// 画面に出していない「使わない楽器」の行も、変更の先としては見つかるようにする。
export const transferState=state=>({...state,duties:[...state.duties,...(state.offDuties??[])]});
// 計画の中身と合わせた検査。理由は元の番号（index）つきで返す。
export function checkTransfer(edits,state,beforeValue){
 const before=e=>{
  const row=state[e.collection]?.find(r=>r.id===(e.type==='add'?e.record.id:e.id));
  if(e.type==='add')return row?undefined:null;
  if(!row&&e.type==='set'&&(e.collection==='details'&&adds.has('program/'+e.id)||e.collection==='dutyDetails'&&adds.has('dayDuties/'+e.id)))return emptyOf(EXTENDED[e.collection].fields[e.field]);
  return Object.hasOwn(EXTENDED,e.collection)||['program','preparations'].includes(e.collection)?!row?undefined:e.type==='remove'?row:row[e.field]:beforeValue(state,e);
 };
 const adds=new Map(),removes=new Map(),sets=new Map();
 for(const [i,e] of edits.entries()){if(e.type==='add')adds.set(keyOf(e),i);if(e.type==='remove')removes.set(keyOf(e),i);if(e.type==='set')sets.set(keyOf(e)+'/'+e.field,i);}
 const old=checkItems(edits,state,(s,e)=>before(e)),errors=old.errors.map(x=>{const e=edits[x.index];return e.type==='add'&&before(e)===undefined?{...x,reason:'同じIDの物が、すでにあります。'}:x;}),wrong=new Set(errors.map(e=>e.index));
 const need=edits.map((_,i)=>new Set((old.dependencies['op-'+i]??[]).map(id=>Number(id.slice(3)))));
 const fail=(i,reason)=>{if(!wrong.has(i)){wrong.add(i);errors.push({index:i,reason});}};
 const people=new Set(state.controls.filter(c=>c.id.startsWith('att-')).map(c=>c.id.slice(4))),cat=Object.fromEntries(['places','items','classes'].map(k=>[k,new Set(state.catalog[k].map(x=>x.id))]));
 const words=wordsFor(state),event=state.activity.length>0;
 // ある物を指す時、それがこの変更の後にもあるか。一緒に足す物なら、そちらも選ぶ必要がある。
 const points=(i,collection,id)=>{
  const key=collection+'/'+id,alt=collection==='duties'?'dayDuties/'+id:null;
  if(removes.has(key)||alt&&removes.has(alt))return '外す予定の物を指しています。';
  const j=adds.get(key)??(alt?adds.get(alt):undefined);if(j!==undefined){if(j!==i)need[i].add(j);return null;}
  return state[collection].some(r=>r.id===id)?null:'指している先が見つかりません（'+String(id).slice(0,80)+'）。';
 };
 const reference=(i,f,v)=>{
  if(v===null||v===undefined)return null;
  const missing=(set,ids,what)=>ids.some(id=>!set.has(id))?what+'のIDが登録されていません。':null;
  switch(f.kind){
   case 'person':return missing(people,[v],'奉仕者');case 'persons':return missing(people,v,'奉仕者');case 'roles':return missing(people,v.map(x=>x.personId),'奉仕者');
   case 'place':return missing(cat.places,[v],'場所');case 'item':return missing(cat.items,[v],'物品');case 'class':return missing(cat.classes,[v],'クラス');case 'classes':return missing(cat.classes,v,'クラス');
   case 'program':return v==='transition'?'「イベントへの移動」には付けられません。前かイベントの進行を指してください。':points(i,'program',v);
   case 'ref':if(v.type==='step')return '手順は、ほかの手順には付けられません。同じ仕事・進行などに付けて、順番で並べてください。'; // falls through
   case 'refs':for(const r of [v].flat()){const e=r.type==='place'?missing(cat.places,[r.id],'場所'):points(i,REF_COLLECTION[r.type],r.id);if(e)return e;}return null;
   default:return null;
  }
 };
 for(const [i,e] of edits.entries()){
  if(wrong.has(i))continue;
  const c=e.collection,id=e.type==='add'?e.record.id:e.id,fields=fieldTable(c);
  if(['groups','activity'].includes(c)&&!event){fail(i,'イベントのない週です。');continue;}
  if(e.type==='add'){
   const back=c==='program'&&state.removedProgram.some(r=>r.id===id);
   if(!back&&NEW_ID[c]&&!NEW_ID[c].test(id)){fail(i,'新しいIDの形が正しくありません（例：'+({program:'x-craft-talk',dayDuties:'DAY-GUIDE-1',preparations:'WP-1',items:'ITEM-1',songs:'SONG-1',steps:'STEP-1',materials:'MAT-1',layouts:'LAY-1',groups:'G-1'}[c])+'）。');continue;}
   if(c==='program'&&!back&&!e.record.end){fail(i,'今週だけの進行には、始まりと終わりの両方が要ります。');continue;}
   if(c==='program'&&!back){ // 互いの後ろを指し合うと、入れる所が決まらない。
    const seen=new Set([id]);let at=e.record.after,loop=false;
    while(adds.has('program/'+at)&&!loop){loop=seen.has(at);seen.add(at);at=edits[adds.get('program/'+at)].record.after;}
    if(loop){fail(i,'足す進行どうしが、互いの後ろを指しています。どこに入れるかを決め直してください。');continue;}
   }
   if(c==='placements'&&!state.duties.some(d=>d.id===e.record.target)){fail(i,'担当が見つかりません。');continue;}
  }
  if(c==='program'){
   if(e.type==='remove'&&REQUIRED_PROGRAM.includes(id)){fail(i,'この進行は外せません。教師のまとめ・祈りと礼拝の骨組みは、毎週残します。');continue;}
   if(e.type==='set'&&id==='worship-1'&&e.field==='start'&&e.value!==before(e)){fail(i,'礼拝開始（'+before(e)+'）は、まとめての受け渡しでは変えられません。');continue;}
   if(e.type==='set'&&id==='closing-cue'){fail(i,'終わり前の声かけは解散に合わせます。解散の時刻を変えると、確認の画面で一緒に合わせられます。');continue;}
   if(e.type==='set'&&id==='transition'&&e.field==='title'){fail(i,'この名前は変えられません。');continue;}
   if(e.type==='set'&&e.field==='end'&&e.value===null&&(['activity','transition'].includes(id)||id.startsWith('x-'))){fail(i,'この進行には、終わりの時刻が要ります。');continue;}
  }
  if(c==='preparations'&&e.type!=='add'){
   const row=state.preparations.find(r=>r.id===id);
   if(e.type==='remove'&&row.origin==='master'){fail(i,'毎回の決まった準備は、ここでは消せません。');continue;}
   if(e.field==='title'&&row.jobId){fail(i,'毎回の決まった準備の名前は変えられません。');continue;}
  }
  if(c==='dutyDetails'&&['placeId','toPlaceId'].includes(e.field)&&(adds.has('dayDuties/'+id)||state.dayDuties.some(r=>r.id===id))){fail(i,'その日だけの仕事の場所は、dayDuties の'+e.field+'で変えてください。');continue;}
  if(c==='dutyDetails'&&['start','end'].includes(e.field)&&e.value!==null&&!id.startsWith('RT-')){fail(i,'時刻を別に決められるのは片付けの仕事だけです。ほかの仕事は、進行の時刻に合わせます。');continue;}
  for(const [k,v] of e.type==='add'?Object.entries(e.record).filter(([k])=>k!=='id'):e.type==='set'?[[e.field,e.value]]:[]){const r=reference(i,fields[k],v);if(r){fail(i,r);break;}}
  if(wrong.has(i))continue;
  if(['details','dutyDetails','songs','steps'].includes(c)&&e.type==='set'){ // 外す物の中身は変えない
   const r=c==='details'?points(i,'program',id):c==='dutyDetails'?points(i,'duties',id):null;if(r){fail(i,r);continue;}
  }
  if(c==='duties'&&id.startsWith('TMP-')&&e.value.length){
   const k='controls/music-'+id,j=sets.get(k+'/state'),music=state.controls.find(x=>x.id==='music-'+id);
   if(music){
    const after=j===undefined?music.state:edits[j].value;
    if(after==='none'||j!==undefined&&after!=='used'||music.explicit==='undecided'&&j===undefined){fail(i,'楽器を「使う」にしてから、弾く人を決めてください。「使わない・未定」と弾く人は、同時に決められません。');continue;}
    if(j!==undefined&&(music.state==='none'||music.explicit==='undecided'))need[i].add(j);
   }
  }
 }
 // 外す物を、ほかの行がまだ指していないか。指している行も一緒に外す・直すなら、それも選ぶ。
 for(const [key,i] of removes){
  if(wrong.has(i))continue;
  const [collection,id]=[key.slice(0,key.indexOf('/')),key.slice(key.indexOf('/')+1)];
  const hits=v=>(f=>f.kind==='program'?collection==='program'&&v===id:['ref','refs'].includes(f.kind)&&[v].flat().some(r=>r&&r.id===id&&(REF_COLLECTION[r.type]===collection||r.type==='duty'&&collection==='dayDuties')));
  for(const c of ['songs','steps','materials','layouts','items','placements'])for(const row of state[c])for(const [k,f] of Object.entries(EXTENDED[c].fields)){
   if(row[k]==null||!hits(row[k])(f))continue;
   const gone=removes.get(c+'/'+row.id),edited=sets.get(c+'/'+row.id+'/'+k);
   if(gone!==undefined)need[i].add(gone);else if(edited!==undefined&&!hits(edits[edited].value)(f))need[i].add(edited);
   else fail(i,words.title(c,row)+'が、まだこれを指しています。一緒に外すか、指す先を変えてください。');
  }
 }
 // 仕事の時刻。変えた後の始まりと終わりを比べる。片方だけでは逆になる時は、もう片方も一緒に選ぶ。
 for(const [i,e] of edits.entries()){
  if(wrong.has(i)||e.type!=='set'||!['dayDuties','dutyDetails'].includes(e.collection)||!['start','end'].includes(e.field)||e.value===null)continue;
  const row=state[e.collection].find(r=>r.id===e.id),other=e.field==='start'?'end':'start',j=sets.get(keyOf(e)+'/'+other),backwards=v=>v&&(e.field==='start'?e.value>=v:v>=e.value);
  if(backwards(j===undefined?row?.[other]:edits[j].value))fail(i,'終わりが、始まりと同じか前になります。始まりと終わりを一緒に決めてください。');
  else if(j!==undefined&&backwards(row?.[other]))need[i].add(j);
 }
 // クラスの組み替えは、片方だけでは重なりや抜けが出るので、まとめて選ぶ。
 const regroup=edits.flatMap((e,i)=>e.collection==='groups'&&(e.type!=='set'||e.field==='classIds')?[i]:[]);
 for(const i of regroup)for(const j of regroup)if(i!==j)need[i].add(j);
 if(regroup.length){ // 組み替えた後に、同じクラスが二つのグループに入っていないか。
  const after=new Map(state.groups.map(g=>[g.id,g.classIds]));
  for(const i of regroup){const e=edits[i];if(e.type==='remove')after.delete(e.id);else after.set(e.type==='add'?e.record.id:e.id,e.type==='add'?e.record.classIds:e.value);}
  const all=[...after.values()].flat(),twice=new Set(all.filter((x,k)=>all.indexOf(x)!==k));
  for(const i of regroup)if(edits[i].type!=='remove'&&after.get(edits[i].type==='add'?edits[i].record.id:edits[i].id).some(x=>twice.has(x)))fail(i,'同じクラスが、二つのグループに入ります。ほかのグループからも外してください。');
 }
 return {errors:errors.sort((a,b)=>a.index-b.index),dependencies:Object.fromEntries(need.map((s,i)=>['op-'+i,[...s].sort((a,b)=>a-b).map(j=>'op-'+j)])),rows:old.rows};
}

const OLD_FIELDS={program:['start','end','title'],duties:['personIds'],preparations:['title','date','start','personIds'],controls:['state'],covers:['personId']};
// 一緒に届いた進行の名前の変更。ほかの変更を、新しい名前で呼ぶために使う。
export const renames=e=>e.type==='set'&&e.collection==='program'&&e.field==='title'&&typeof e.value==='string';
function retitled(state,edits){
 const names=new Map(edits.filter(renames).map(e=>[e.id,e.value]));if(!names.size)return state;
 const to=rows=>rows?.map(r=>names.has(r.id)?{...r,title:names.get(r.id)}:r);
 return {...state,program:to(state.program),details:to(state.details),activity:to(state.activity)};
}
// 変更前と変更後を、番号を出さずに同じ形で見せる。
export function transferLabel(e,state,before,adds=[]){
 if(!renames(e))state=retitled(state,adds);
 const c=e.collection,row=state[c]?.find(r=>r.id===e.id),words=wordsFor(state),fields=fieldTable(c);
 if(e.type==='set'&&OLD_FIELDS[c]?.includes(e.field)){
  const l=proposalLabel(row,e,{controls:state.controls},before);
  // 同じ人のまま、仮の担当を決める時。「同じ → 同じ」では、何が変わるか分からない。
  return c==='duties'&&e.value?.length&&l.before===l.after&&row?.decisionStatus!=='confirmed'?{...l,before:l.before+'（仮）',after:l.after+'（決定）'}:l;
 }
 const named=(r)=>c==='program'?'進行「'+r.title+'」':c==='preparations'?'準備「'+r.title+'」':c==='dayDuties'?'その日だけの仕事「'+r.title+'」':words.title(c,r,adds);
 if(e.type==='add')return {title:named(e.record)+'を追加',before:'なし',after:words.record(fields,e.record,adds)};
 if(e.type==='remove')return {title:named(row)+'を外す',before:words.record(fields,row,adds),after:'なし'};
 const head=c==='details'||c==='dutyDetails'?(row?.title??[...adds].find(a=>a.type==='add'&&['program','dayDuties'].includes(a.collection)&&a.record.id===e.id)?.record.title??words.title(c,row??{id:e.id},adds)):words.title(c,row,adds);
 const say=v=>e.field==='state'&&c==='controls'?fields.state.values[v]??v:words.value(fields[e.field],v,adds);
 return {title:head+(['supplies','cleaning'].includes(c)?'':'（'+fields[e.field].label+'）'),before:say(before),after:say(e.value)};
}
// 足す進行が、別の足す進行の後ろに入る時は、先に要る方から書く。ほかの変更の順は変えない。
function programOrder(edits){
 const added=new Map(edits.filter(e=>e.type==='add'&&e.collection==='program').map(e=>[e.record.id,e])),out=[],done=new Set();
 const put=e=>{if(done.has(e))return;done.add(e);if(added.get(e.record?.id)===e&&added.has(e.record.after))put(added.get(e.record.after));out.push(e);};
 edits.forEach(put);return out;
}
// 選ばれた変更を、共通データの差分の形にする。入口（境界）で検査したものだけが来る。
export function transferOperations(edits,state,beforeValue){
 const adds=edits.filter(e=>e.type==='add'||renames(e)),operations=[],descriptions=[];
 for(const [i,e] of programOrder(edits).entries()){
  const l=transferLabel(e,state,beforeValue(state,e),adds);
  operations.push({...structuredClone(e),opId:'change-'+i,...(e.type==='add'?{id:e.record.id}:{})});descriptions.push(l.title+'：'+l.before+' → '+l.after);
 }
 return {ok:true,operations,descriptions};
}

const fieldHelp=c=>({operations:OPS[c],...(NEW_ID[c]?{newId:NEW_ID[c].source}:{}),fields:Object.fromEntries(Object.entries(fieldTable(c)).map(([k,f])=>[k,{label:f.label,type:f.kind,...(f.required?{required:true}:{}),...(f.createOnly?{addOnly:true}:{}),...(f.max!==undefined?{max:f.max}:{}),...(f.min!==undefined?{min:f.min}:{}),...(f.values?{values:f.values}:{})}]))});
// AIに渡す今の計画。版1の中身に、全項目・選べる場所と物・欄の説明を足す。認証や保存の番号は入れない。
export function contextDataV2(state){
 const base=contextData(state);
 return {...base,
  preparations:base.preparations.map(p=>{const r=state.preparations.find(x=>x.id===p.id);return {...p,...Object.fromEntries(['dueDate','dueTime','placeId','note'].map(k=>[k,r[k]??null]))};}),
  ...Object.fromEntries(EXTENDED_NAMES.map(c=>[c,state[c]])),removedProgram:state.removedProgram,catalog:state.catalog,
  contract:{collections:Object.fromEntries(COLLECTIONS.map(c=>[c,fieldHelp(c)])),limits:{edits:MAX_EDITS,listItems:LIST_MAX,notes:MAX_NOTES,bytes:MAX_HANDOFF_BYTES}}};
}
export const INSTRUCTIONS_V2='架空データ専用。会話の終わりに、変えた所だけを一度にまとめて返す。形は {protocol:"'+PROTOCOL+'",protocolVersion:2,transfer:{handoffId,version,basedOnVersion},basis,edits,snapshot,questions,suggestions,unhandled}。basis は渡されたまま返す。handoffId は会話で一つ、送り直すたびに version を1つ増やす。basedOnVersion は、最初からの変更を全部入れる時は0、前の版の続きだけの時は前の版の番号。edits は {edit,origin,reason} の配列で、edit は set（一つの欄を変える。null は「未定に戻す」）・add（record に新しい id を付ける）・remove（外す）。話していない欄は書かない（書かない欄は今のまま残る）。未定・使わない・外すを区別する。origin は user-stated か ai-suggested。会話で見ていた元の値があれば expected に入れる。snapshot は {program:[{id,start}]} か null。イベントへの移動に時間を取る時は、イベントの開始だけでなく、前の進行（多くは報告）の終了も書く。礼拝開始は変えない。教師のまとめ・祈りは外さない。欠席する教師の代わりは人が決める。楽器を使うかどうかと、弾く人は別に書く。リンク・画像・ファイルの番号は書かない。決まっていないことは questions、AIの改善案は suggestions、項目に入れられなかった言葉は原文のまま unhandled に入れる。確定や保存はアプリで人が行う。';
