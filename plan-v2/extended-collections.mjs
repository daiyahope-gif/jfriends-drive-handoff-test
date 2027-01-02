// 第4段階：運営計画の「全項目」の定義。ここが項目・型・操作の唯一の一覧で、
// 受け取りの検査、差分、週の元情報の検査、変更前後の言葉は、すべてこの表を使う。
// 別の計画データは作らない。どの欄も、いまある「今週の内容」（week）の中に入る。
import { isRealDate } from './master.mjs';

const ID=/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/,CLOCK=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
// 一覧に出る名前は1行。説明だけ改行を許す。見えない制御文字はどちらも断る。
const clean=(v,long)=>!(long?/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u:/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u).test(v);
export const REF_TYPES={program:'進行',duty:'担当',preparation:'準備',group:'グループ',place:'場所',item:'物品',step:'手順'};
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const keysOf=(x,ks)=>plain(x)&&Object.keys(x).length===ks.length&&ks.every(k=>Object.hasOwn(x,k));
const isRef=x=>keysOf(x,['type','id'])&&typeof x.type==='string'&&Object.hasOwn(REF_TYPES,x.type)&&typeof x.id==='string'&&ID.test(x.id);
const uniqueBy=(xs,f)=>new Set(xs.map(f)).size===xs.length;
const field=(kind,label,more={})=>({kind,label,required:false,...more});
const must=f=>({...f,required:true}),once=f=>({...f,createOnly:true});
const text=(label,max,long=false)=>field('text',label,{max,long}),clock=label=>field('clock',label),date=label=>field('date',label);
const person=label=>field('person',label),persons=label=>field('persons',label),place=label=>field('place',label),refs=label=>field('refs',label);
const choice=(label,values)=>field('choice',label,{values}),count=(label,min,max)=>field('count',label,{min,max}),flag=(label,words)=>field('flag',label,{words});
export const LIST_MAX=30;
export function valueOk(f,v){
 if(v===null)return !f.required;
 switch(f.kind){
  case 'text':return typeof v==='string'&&v.trim().length>0&&v.length<=f.max&&clean(v,f.long);
  case 'clock':return typeof v==='string'&&CLOCK.test(v);
  case 'date':return isRealDate(v);
  case 'person':case 'place':case 'class':case 'item':case 'program':case 'id':return typeof v==='string'&&ID.test(v);
  case 'persons':case 'classes':return Array.isArray(v)&&v.length<=LIST_MAX&&v.every(x=>typeof x==='string'&&ID.test(x))&&uniqueBy(v,x=>x)&&!(f.required&&!v.length);
  case 'refs':return Array.isArray(v)&&v.length<=LIST_MAX&&v.every(isRef)&&uniqueBy(v,x=>x.type+'/'+x.id);
  case 'ref':return isRef(v);
  case 'roles':return Array.isArray(v)&&v.length<=LIST_MAX&&v.every(x=>keysOf(x,['personId','text'])&&typeof x.personId==='string'&&ID.test(x.personId)&&typeof x.text==='string'&&x.text.trim().length>0&&x.text.length<=120&&clean(x.text,false))&&uniqueBy(v,x=>x.personId);
  case 'choice':return typeof v==='string'&&Object.hasOwn(f.values,v);
  case 'count':return Number.isInteger(v)&&v>=f.min&&v<=f.max;
  case 'flag':return typeof v==='boolean';
  default:return false;
 }
}
const isList=f=>['persons','classes','refs','roles'].includes(f.kind);
export const emptyOf=f=>isList(f)?[]:null;

// ops：受け取れる操作。source：週の元情報のどこに入るか。key：その中での番号の欄。
export const EXTENDED={
 week:{label:'今週の計画',ops:['set'],fields:{title:must(text('題名',120)),itemsComplete:must(flag('使う物の一覧',['これで全部','まだ途中']))}},
 activity:{label:'イベント全体',ops:['set'],fields:{coordinatorId:person('全体の責任者'),coordinatorPlaceId:place('全体の責任者の場所'),safety:text('安全の注意',120)}},
 groups:{label:'グループ',ops:['set','add','remove'],fields:{classIds:must(field('classes','クラス')),locationId:place('活動場所'),mode:must(choice('受け持ち方',{'paired-teachers':'教師二人で準備と見守りを分ける','teacher-guides':'教師が導き、補佐が支える'})),setupTeacherId:person('準備をする教師'),minimumSupport:count('必要な補佐の人数',0,20),activityLeadAction:text('導く人の動き',300),activityWatchAction:text('見守る人の動き',300),activitySupportAction:text('支える人の動き',300),extraSupportIds:persons('加わる奉仕者')}},
 details:{label:'進行の内容',ops:['set'],source:'programDetails',key:'key',fields:{theme:text('主題',200),reference:text('聖書箇所',200),body:text('聖句の本文',2000,true),content:text('内容・やり方',2000,true),placeId:place('場所'),nurseryPlaceId:place('ラブリーの場所')}},
 songs:{label:'賛美の曲',ops:['set','add','remove'],source:'songs',key:'id',fields:{programId:must(field('program','進行')),title:must(text('曲名',120)),order:must(count('順番',1,99)),note:text('補足',500,true)}},
 steps:{label:'手順',ops:['set','add','remove'],source:'steps',key:'id',fields:{work:must(field('ref','どの仕事の手順か')),order:must(count('順番',1,99)),text:must(text('すること',500,true)),personIds:persons('する人'),start:clock('時刻'),placeId:place('場所')}},
 materials:{label:'資料の枠',ops:['set','add','remove'],source:'materials',key:'id',fields:{title:must(text('名前',120)),note:text('補足',500,true),status:must(choice('登録',{unregistered:'未登録',registered:'登録済'})),refs:refs('見る所')}},
 layouts:{label:'会場の配置',ops:['set','add','remove'],source:'layouts',key:'id',fields:{title:must(text('名前',120)),placeId:must(place('場所')),text:text('配置',2000,true),route:text('動線',1000,true),refs:refs('見る所')}},
 items:{label:'使う物',ops:['set','add','remove'],source:'items',key:'id',fields:{itemId:once(field('item','登録済みの物品')),name:once(text('今回だけの物の名前',120)),count:count('必要な数',1,9999),placeId:place('使う場所'),storagePlaceId:place('保管場所'),returnPlaceId:place('戻す場所'),status:must(choice('準備の状態',{unconfirmed:'未確認',ready:'準備済',missing:'足りない'})),note:text('補足',500,true),refs:refs('使う所')}},
 supplies:{label:'用意できる数',ops:['set'],fields:{available:count('用意できる数',0,9999)}},
 cleaning:{label:'必要に応じた清掃',ops:['set'],fields:{needed:flag('今週するか',['する','しない'])}},
 dutyDetails:{label:'担当の詳しい指定',ops:['set'],source:'dutyDetails',key:'target',fields:{mainPersonId:person('主担当'),roles:field('roles','一人ずつの役割'),cue:text('始めるきっかけ',200),note:text('作業の指示',1000,true),start:clock('開始'),end:clock('終了'),placeId:place('場所'),toPlaceId:place('移動先・戻す場所')}},
 dayDuties:{label:'その日だけの仕事',ops:['set','add','remove'],source:'dayDuties',key:'id',fields:{title:must(text('名前',120)),kind:must(choice('種類',{prep:'当日の準備',friends:'お友だちと',support:'裏方',teardown:'撤収'})),personIds:once(persons('担当')),start:clock('開始'),end:clock('終了'),placeId:place('場所'),toPlaceId:place('移動先・戻す場所')}},
 placements:{label:'クラスごとの場所',ops:['set','add','remove'],fields:{target:must(once(field('id','担当'))),segment:must(once(field('program','進行'))),classId:must(once(field('class','クラス'))),placeId:must(place('場所'))}},
};
// 前からある二つの集まりに、第4段階で足す欄。
export const PREPARATION_FIELDS={title:must(text('名前',120)),date:date('日付'),start:clock('時刻'),personIds:persons('担当'),dueDate:date('期限の日'),dueTime:clock('期限の時刻'),placeId:place('場所'),note:text('補足',500,true)};
export const PROGRAM_FIELDS={title:must(text('内容',120)),start:must(clock('開始')),end:clock('終了'),after:must(once(field('program','どの進行の後か')))};
export const EXTENDED_NAMES=Object.keys(EXTENDED);
// 教師のまとめ・祈りと、礼拝の骨組み。どの週でも外せない。
export const REQUIRED_PROGRAM=['prep','worship-1','message','class','activity','transition','prayer','closing-cue','farewell','handover'];
export const placementId=o=>[o.target,o.segment,o.classId].join('_');
export const legacyItemId=(row,i,hash)=>row.id??'ITEM-'+hash(row).slice(0,20)+'-'+i;
// 番号の形。元の仕組みの番号と混ざらないように、新しく作る物の頭をそろえる。
export const NEW_ID={program:/^x-[a-z0-9][a-z0-9-]{0,40}$/,dayDuties:/^DAY-[A-Z0-9-]{1,40}$/,preparations:/^WP-[A-Za-z0-9_-]{1,60}$/,items:/^ITEM-[A-Za-z0-9_-]{1,60}$/,songs:/^SONG-[A-Za-z0-9_-]{1,60}$/,steps:/^STEP-[A-Za-z0-9_-]{1,60}$/,materials:/^MAT-[A-Za-z0-9_-]{1,60}$/,layouts:/^LAY-[A-Za-z0-9_-]{1,60}$/,groups:/^G-[A-Za-z0-9_-]{1,60}$/};

const orNull=(row,fields)=>Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,row?.[k]??emptyOf(f)]));
// 今の値の一覧。まだ書かれていない欄も「未定（null）」として見せ、「なし」と混同しない。
export function readExtended({week,plan,settings,master,dutyIds}){
 const list=(name,rows=week[EXTENDED[name].source]??[])=>rows.map(r=>({id:r[EXTENDED[name].key],...orNull(r,EXTENDED[name].fields)}));
 const details=new Map((week.programDetails??[]).map(r=>[r.key,r])),more=new Map((week.dutyDetails??[]).map(r=>[r.target,r])),said=new Map((week.decisions??[]).map(r=>[r.target,r]));
 const a=week.activity;
 return {
  week:[{id:'week',title:week.title??'',itemsComplete:week.itemsComplete??false}],
  activity:a?[{id:'activity',title:a.title,coordinatorId:a.coordinatorId??null,coordinatorPlaceId:a.coordinatorPlaceId??null,safety:a.safety?.about??null}]:[],
  groups:(a?.groups??[]).map(g=>({id:g.id,...orNull({...g,extraSupportIds:(a.extraSupport??[]).filter(e=>e.groupId===g.id).map(e=>e.personId)},EXTENDED.groups.fields)})),
  details:[...plan.program,...plan.milestones].map(r=>({id:r.key,title:r.title,...orNull(details.get(r.key),EXTENDED.details.fields)})),
  songs:list('songs'),steps:list('steps'),materials:list('materials'),layouts:list('layouts'),
  items:(week.items??[]).map(r=>({id:r.id,...orNull({status:'unconfirmed',...r},EXTENDED.items.fields)})),
  supplies:master.items.map(i=>({id:i.id,title:i.name,available:week.available?.[i.id]??null})),
  cleaning:master.teardown.filter(t=>t.occurs==='必要な場合').map(t=>({id:t.id,title:t.title,needed:week.cleaning?.[t.id]??null})),
  dutyDetails:dutyIds.map(id=>{const d=said.get(id),r={...(d?Object.fromEntries(['start','end','placeId','toPlaceId'].filter(k=>d[k]!=null).map(k=>[k,d[k]])):{}),...more.get(id)};return {id,...orNull(r,EXTENDED.dutyDetails.fields)};}),
  dayDuties:list('dayDuties'),
  placements:(week.placeOverrides??[]).map(o=>({id:placementId(o),...orNull(o,EXTENDED.placements.fields)})),
 };
}

const without=(row,keep)=>Object.fromEntries(Object.entries(row).filter(([k,v])=>keep.includes(k)||v!==null&&!(Array.isArray(v)&&!v.length)));
const drop=(w,k)=>{if(Array.isArray(w[k])&&!w[k].length||w[k]&&!Array.isArray(w[k])&&typeof w[k]==='object'&&!Object.keys(w[k]).length)delete w[k];};
const stop=(code,detail='')=>({ok:false,code,detail});
// 一つの変更を、週の元情報（写し）に書く。ここでも計画の生成結果は直接さわらない。
export function applyExtended(week,op,{confirmedDutyIds=[]}={}){
 const c=op.collection,def=EXTENDED[c];
 if(!def.ops.includes(op.type))return stop('unsupported-extended-edit','この操作には対応していません。');
 const value=structuredClone(op.value),put=(row,k,v)=>{if(v===null||Array.isArray(v)&&!v.length&&!def.fields[k].required)delete row[k];else row[k]=v;};
 if(c==='week'){week[op.field]=value;return {ok:true};}
 if(c==='activity'){
  if(!week.activity)return stop('unsupported-extended-edit','イベントのない週です。');
  // 安全の注意を書き換えたら、前に確かめた印は使わない。
  if(op.field==='safety'){if(value===null)delete week.activity.safety;else week.activity.safety={confirmed:false,about:value};}
  else put(week.activity,op.field,value);
  return {ok:true};
 }
 if(c==='groups'){
  const a=week.activity;if(!a)return stop('unsupported-extended-edit','イベントのない週です。');
  const support=(id,ids)=>{a.extraSupport=[...(a.extraSupport??[]).filter(e=>e.groupId!==id),...ids.map(personId=>({personId,groupId:id}))];if(!a.extraSupport.length)delete a.extraSupport;};
  if(op.type==='add'){const {extraSupportIds,...r}=op.record;a.groups.push(without(structuredClone(r),['id','classIds','mode']));support(op.id,extraSupportIds);return {ok:true};}
  if(op.type==='remove'){a.groups=a.groups.filter(g=>g.id!==op.id);support(op.id,[]);return {ok:true};}
  if(op.field==='extraSupportIds')support(op.id,value);else put(a.groups.find(g=>g.id===op.id),op.field,value);
  return {ok:true};
 }
 if(c==='supplies'||c==='cleaning'){
  const k=c==='supplies'?'available':'cleaning';week[k]={...week[k]};
  if(value===null)delete week[k][op.id];else week[k][op.id]=value;
  drop(week,k);return {ok:true};
 }
 if(c==='placements'){
  const rows=week.placeOverrides??=[];
  if(op.type==='add'){const {id,...r}=op.record;rows.push(structuredClone(r));}
  else if(op.type==='remove')week.placeOverrides=rows.filter(o=>placementId(o)!==op.id);
  else rows.find(o=>placementId(o)===op.id).placeId=value;
  drop(week,'placeOverrides');return {ok:true};
 }
 const {source,key}=def,rows=week[source]??=[];
 if(op.type==='add'){
  const {id,...r}=structuredClone(op.record),row={[key]:id,...without(r,[])};
  if(c==='dayDuties'){row.personIds=r.personIds;row.status=!r.personIds.length?'undecided':confirmedDutyIds.includes(id)?'confirmed':'proposed';}
  rows.push(row);return {ok:true};
 }
 if(op.type==='remove'){
  week[source]=rows.filter(r=>r[key]!==op.id);
  if(c==='dayDuties')week.dutyDetails=(week.dutyDetails??[]).filter(r=>r.target!==op.id);
  drop(week,source);drop(week,'dutyDetails');return {ok:true};
 }
 let row=rows.find(r=>r[key]===op.id);
 if(!row){if(!['details','dutyDetails'].includes(c))return stop('source-conflict');rows.push(row={[key]:op.id});}
 put(row,op.field,value);
 if(c==='dutyDetails'){ // 前からある「決めた担当」の時刻・場所は、こちらへ一つにまとめる。
  const d=(week.decisions??[]).find(x=>x.target===op.id);if(d)delete d[op.field];
  if(Object.keys(row).length===1)week[source]=rows.filter(r=>r!==row);
 }
 if(c==='details'&&Object.keys(row).length===1)week[source]=rows.filter(r=>r!==row);
 drop(week,source);return {ok:true};
}

// 週の元情報の検査。参照の先がない行は、計画にせず理由を返す。
export function checkExtendedInput(week,{bad,list,ids,keys,targets,settings}){
 const day=new Set((Array.isArray(week.dayDuties)?week.dayDuties:[]).map(d=>d?.id));
 const known={program:new Set([...keys,...(week.activity?['transition']:[])]),duty:new Set([...targets,...day]),
  preparation:new Set([...(Array.isArray(week.preparations)?week.preparations:[]).map(p=>p?.id),...(week.activity?settings.flyerJobs.map(id=>'PREP-'+id):[])].filter(Boolean)),
  group:new Set((week.activity?.groups??[]).map?.(g=>g?.id)??[]),place:ids.place,item:new Set((Array.isArray(week.items)?week.items:[]).map(i=>i?.id).filter(Boolean)),step:new Set((Array.isArray(week.steps)?week.steps:[]).map(s=>s?.id))};
 const point=(r,w)=>{if(isRef(r)&&!known[r.type].has(r.id))bad('input-missing-reference',w,r.type+'/'+r.id);};
 const check=(row,fields,w,skip=[])=>{
  for(const [k,f] of Object.entries(fields)){
   if(skip.includes(k))continue;
   const v=row[k];
   if(v===undefined){if(f.required)bad('input-wrong-shape',w+'.'+k);continue;}
   if(!valueOk(f,v)){bad(f.kind==='clock'?'input-time':f.kind==='date'?'input-date':f.kind==='text'?'input-text':'input-wrong-shape',w+'.'+k);continue;}
   if(v===null)continue;
   if(f.kind==='person'&&!ids.person.has(v))bad('input-unknown-person',w,v);
   if(f.kind==='persons')v.forEach(id=>{if(!ids.person.has(id))bad('input-unknown-person',w,id);});
   if(f.kind==='roles')v.forEach(x=>{if(!ids.person.has(x.personId))bad('input-unknown-person',w,x.personId);});
   if(f.kind==='place'&&!ids.place.has(v))bad('input-unknown-place',w,v);
   if(f.kind==='program'&&!keys.has(v))bad('input-program-key',w,v);
   if(f.kind==='ref')point(v,w);
   if(f.kind==='refs')v.forEach(x=>point(x,w));
  }
  if(row.start&&row.end&&row.start>=row.end)bad('input-time-order',w);
 };
 const unique=(rows,key,w)=>{if(!uniqueBy(rows,([r])=>r[key]))bad('input-duplicate',w);};
 for(const name of ['details','songs','steps','materials','layouts','dutyDetails']){
  const {source,key,fields}=EXTENDED[name],rows=list(source);
  unique(rows,key,source);
  for(const [r,w] of rows){
   if(typeof r[key]!=='string'||!ID.test(r[key]))bad('input-text',w+'.'+key);
   if(name==='details'&&!keys.has(r.key))bad('input-program-key',w,r.key);
   if(name==='dutyDetails'){
    if(!known.duty.has(r.target))bad('input-unknown-target',w,r.target);
    if((r.start||r.end)&&!String(r.target).startsWith('RT-'))bad('input-duty-time',w,r.target);
    if(day.has(r.target)&&(r.placeId||r.toPlaceId))bad('input-wrong-shape',w);
   }
   if(name==='steps'&&r.work?.type==='step')bad('input-wrong-shape',w+'.work');
   check(r,fields,w);
  }
 }
 const items=list('items').filter(([r])=>r.id!==undefined);unique(items,'id','items.id');
 for(const [r,w] of items)if(typeof r.id!=='string'||!ID.test(r.id))bad('input-text',w+'.id');
 for(const [r,w] of list('items'))check(r,{status:{...EXTENDED.items.fields.status,required:false},storagePlaceId:EXTENDED.items.fields.storagePlaceId,note:EXTENDED.items.fields.note,refs:EXTENDED.items.fields.refs},w);
 for(const [r,w] of list('preparations'))check(r,{dueDate:PREPARATION_FIELDS.dueDate,dueTime:PREPARATION_FIELDS.dueTime,placeId:PREPARATION_FIELDS.placeId,note:PREPARATION_FIELDS.note},w);
}

// 画面と差分の言葉。番号は見せない。名前が見つからない時だけ番号を出して、消えたように見せない。
export function wordsFor(state){
 const person=id=>state.controls.find(c=>c.id==='att-'+id)?.title??id,at=(rows,id)=>(rows??[]).find(r=>r.id===id);
 const cat=state.catalog??{},place=id=>at(cat.places,id)?.name??id,cls=id=>at(cat.classes,id)?.name??id,item=id=>at(cat.items,id)?.name??id;
 const itemName=r=>r?r.itemId?item(r.itemId):r.name:null;
 const ref=(r,adds=[])=>{
  const extra=(collection)=>adds.find(e=>e.type==='add'&&e.collection===collection&&e.record.id===r.id)?.record;
  const t={program:()=>(at(state.program,r.id)??extra('program'))?.title,duty:()=>(at(state.duties,r.id)??at(state.dayDuties,r.id)??extra('dayDuties'))?.title,preparation:()=>(at(state.preparations,r.id)??extra('preparations'))?.title,group:()=>(at(state.groups,r.id)??extra('groups'))?.classIds?.map(cls).join('・'),place:()=>place(r.id),item:()=>itemName(at(state.items,r.id)??extra('items')),step:()=>(at(state.steps,r.id)??extra('steps'))?.text}[r.type]();
  return REF_TYPES[r.type]+'「'+(t??r.id)+'」';
 };
 const value=(f,v,adds)=>{
  if(v===null||v===undefined||Array.isArray(v)&&!v.length)return '未定';
  switch(f.kind){
   case 'person':return person(v);case 'persons':return v.map(person).join('・');case 'place':return place(v);case 'class':return cls(v);case 'classes':return v.map(cls).join('・');case 'item':return item(v);
   case 'program':return (at(state.program,v)??adds?.find(e=>e.type==='add'&&e.collection==='program'&&e.record.id===v)?.record)?.title??v;
   case 'id':return at(state.duties,v)?.title??v;
   case 'ref':return ref(v,adds);case 'refs':return v.map(x=>ref(x,adds)).join('、');case 'roles':return v.map(x=>person(x.personId)+'：'+x.text).join('／');
   case 'choice':return f.values[v]??v;case 'flag':return f.words[v?0:1];default:return String(v);
  }
 };
 const title=(c,row,adds)=>{
  if(!row)return EXTENDED[c]?.label??'項目';
  if(c==='items')return '物「'+itemName(row)+'」';
  if(c==='groups')return 'グループ「'+row.classIds.map(cls).join('・')+'」';
  if(c==='steps')return ref(row.work,adds)+'の手順'+row.order;
  if(c==='placements')return (at(state.duties,row.target)?.title??row.target)+'（'+cls(row.classId)+'）の場所';
  if(c==='dutyDetails')return (at(state.duties,row.id)??at(state.dayDuties,row.id))?.title??row.id;
  if(c==='songs')return '賛美の曲「'+row.title+'」';
  if(c==='materials')return '資料の枠「'+row.title+'」';
  if(c==='layouts')return '配置「'+row.title+'」';
  if(c==='supplies')return row.title+'の用意できる数';
  if(c==='activity')return 'イベント「'+row.title+'」';
  if(c==='week')return '今週の計画';
  return row.title??row.id;
 };
 const record=(fields,r,adds)=>Object.entries(fields).filter(([k])=>r[k]!==null&&r[k]!==undefined&&!(Array.isArray(r[k])&&!r[k].length)).map(([k,f])=>f.label+'：'+value(f,r[k],adds)).join('／');
 return {person,place,cls,ref,value,title,record};
}
export const fieldsOf=collection=>EXTENDED[collection]?.fields??(collection==='preparations'?PREPARATION_FIELDS:collection==='program'?PROGRAM_FIELDS:null);
