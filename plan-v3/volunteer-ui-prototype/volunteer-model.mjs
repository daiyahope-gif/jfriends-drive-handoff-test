const pick=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o[k]??null]));
const order=(a,b)=>(a.start??'').localeCompare(b.start??'');
const unique=xs=>[...new Set(xs)];
export function volunteerProjection(snapshot){
 if(!snapshot?.ok)throw Error('保存済み計画を取得できません');
 const {plan,week,revision}=snapshot, details=plan.details??{}, people=plan.people.filter(p=>p.attendance==='参加').map(p=>pick(p,['id','name','role','classId','className']));
 const present=new Set(people.map(p=>p.id));
 const explicit=new Set((week.dayDuties??[]).map(d=>d.id));
 const works=new Map();
 for(const d of plan.duties){
  if(!present.has(d.personId))continue;
  // A week-specific work is one operation. Class preparation is separately scoped
  // by class, not by person or the room name (several classes share a room).
  // Other recurring work remains individual until its shared scope is known.
  const scope=explicit.has(d.target)?['work',d.workId]:d.target==='JOB006'&&d.classId?['class',d.workId,d.classId]:['individual',d.id];
  const id=JSON.stringify(scope);
  let w=works.get(id);
  if(!w){w={id,target:d.target,workId:d.workId,title:d.title,kind:d.kind,status:d.status,start:d.start,end:d.end,segment:d.segment,cue:d.cue,note:d.note,placeName:d.placeName,toPlaceName:d.toPlaceName,origin:d.origin,className:scope[0]==='class'?d.className:null,owners:[],roles:[]};works.set(id,w);}
  if(w.status!==d.status)w.status='provisional';
  w.owners.push(d.personId);if(d.roleText)w.roles.push({personId:d.personId,text:d.roleText});
 }
 const work=[...works.values()].map(w=>({...w,owners:unique(w.owners)}));
 const preparations=plan.preparations.map(p=>({id:p.id??'PREP-'+p.jobId,...pick(p,['title','date','time','dueDate','dueTime','placeName','note','origin']),owners:p.personIds.filter(id=>present.has(id))}));
 const program=[...plan.program,...(plan.milestones??[])].sort(order).map(p=>({...pick(p,['key','title','start','end','parentKey','placeName','nurseryPlaceName']),detail:details.program?.find(d=>d.key===p.key)??null,songs:(details.songs??[]).filter(s=>s.programId===p.key)}));
 const resources=[];
 for(const i of plan.items){for(const r of i.rows??[]){resources.push({id:r.id,type:'item',title:i.name,count:r.count,status:r.status,place:r.placeName,storage:r.storagePlaceName,returnPlace:i.returnPlaceName,note:r.note,refs:r.refs??[]});}if(!i.rows?.length)resources.push({id:'legacy-'+i.itemId,type:'item',title:i.name,count:i.countUnknown?null:i.total,place:i.places.map(p=>p.placeName).filter(Boolean).join('・'),returnPlace:i.returnPlaceName,refs:[]});}
 for(const m of details.materials??[])resources.push({...m,type:'material'});
 for(const l of details.layouts??[])resources.push({...l,type:'layout'});
 for(const s of details.steps??[])resources.push({id:s.id,type:'step',title:s.text,start:s.start,place:s.placeName,owners:s.personIds.filter(id=>present.has(id)),refs:[s.work]});
 const open=plan.open.map(d=>({...pick(d,['target','title','start','end','placeName','toPlaceName','note']),kind:week.dayDuties?.find(w=>w.id===d.target)?.kind??null}));
 // No proposed assignees, candidates, attendance records, or admin-only catalog.
 return {planId:plan.planId,date:plan.serviceDate,revision,title:plan.title,activity:plan.activity?pick(plan.activity,['title','start','end','safety']):null,people,program,work,preparations,resources,open,groups:details.groups??[]};
}

// Completion is deliberately page-local. IDs are derived from the work, not from
// the selected person or a screen. A new rendered revision starts empty.
export function completionModel(data){
 const checkable=data.work.filter(w=>w.status==='confirmed'&&['prep','teardown'].includes(w.kind)&&w.owners.length);
 const states=new Map(),find=id=>checkable.find(w=>w.id===id);
 return {checkable,states,change(id,person,mode,at=new Date()){
  const w=find(id);if(!w||!w.owners.includes(person))return false;
  if(mode==='done'&&!states.has(id)){states.set(id,{by:person,time:at.toISOString()});return true;}
  if(mode==='undo'&&states.has(id)){states.delete(id);return true;}return false;
 }};
}

