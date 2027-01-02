// Isolated compatibility trial. Never publish this output; v1 storage and UI
// do not yet understand pattern/milestones/workId or derived slot boundaries.
import { readMasterBasis } from './master-timeline.mjs';
import { provisionalSettings } from './provisional-settings.mjs';
import { composeWeek } from './compose-week.mjs';

const migrated = new Set(['TMP-MEETING','TMP-MESSAGE','TMP-PRAYER','TMP-FLAG']);
const newJobs = ['JOB027','JOB028','JOB029','JOB030','JOB031','JOB032'];
const rejected = (code, detail) => ({status:'rejected',canSubmitForReview:false,canPublish:false,plan:null,issues:[{level:'error',code,message:detail}]});

export function buildMasterSettings(basis) {
  const settings = structuredClone(provisionalSettings), kind = basis.pattern==='ordinary'?'ordinary':'activity';
  const previous = new Map(settings.programs[kind].map(s=>[s.key,s]));
  const segments = basis.program.map(x=>({key:x.key,title:x.title,start:x.start,end:x.nextStart,masterOrder:null,placeId:previous.get(x.key)?.placeId??null,nurseryPlaceId:previous.get(x.key)?.nurseryPlaceId??null}));
  for(const x of basis.milestones) {
    if(x.key==='handover') continue;
    const parent=x.parentKey, index=segments.findIndex(s=>s.start>=x.start);
    const m={key:x.key,title:x.title,start:x.start,end:null,masterOrder:null,milestone:true,parentKey:parent,placeId:previous.get(x.key)?.placeId??null,nurseryPlaceId:previous.get(x.key)?.nurseryPlaceId??null};
    segments.splice(index<0?segments.length:index,0,m);
  }
  // 基本の長さ（次の開始まで）。解散のように次がないものや、合図・分級の中の祈りには、長さを作らない。
  const at=k=>[...basis.program,...basis.milestones].find(x=>x.key===k)?.start??null, minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  settings.masterTimeline={pattern:basis.pattern,
    slotMinutes:Object.fromEntries(basis.program.filter(x=>x.nextStart).map(x=>[x.key,minutes(x.nextStart)-minutes(x.start)])),
    starts:Object.fromEntries([...basis.program,...basis.milestones].map(x=>[x.key,x.start])),
    titles:Object.fromEntries([...basis.program,...basis.milestones].map(x=>[x.key,x.title])),
    cueMinutes:minutes(at('farewell'))-minutes(at('closing-cue'))};
  settings.programs[kind]=segments;
  settings.handover=basis.handover;
  settings.adopted.segments=segments.map(s=>`${kind}:${s.key}`);
  settings.adopted.handover=true;
  settings.jobSegments={...settings.jobSegments,JOB027:[['meeting','meeting']],JOB028:[['message','message']],JOB029:[],JOB031:[['prayer','prayer']],JOB032:[]};
  // Lovely's parallel message and flag completion condition have no confirmed
  // exact minute in the master. Preserve them as untimed, not missing.
  settings.untimedJobs.push('JOB029','JOB032');
  settings.weeklyAdditions=settings.weeklyAdditions.filter(j=>!migrated.has(j.id));
  const piano=settings.weeklyAdditions.find(j=>j.id==='TMP-PIANO');
  piano.candidates=basis.master.fixedDuties.filter(d=>d.duty==='ピアノ').map(d=>d.personId);
  if(basis.pattern==='festival') for(const j of settings.weeklyAdditions) if(j.id==='TMP-CLASS-LEAD'||j.id==='TMP-CLASS-SUPPORT') delete j.only;
  settings.segmentNeeds={...settings.segmentNeeds,meeting:'JOB027',message:'JOB028',prayer:'JOB031'};
  settings.teardownWindows.default=['closing-cue','handover']; // not ordinary prayer at 09:35
  return settings;
}

export function composeMasterWeek({masterSheets,week,pattern,confirmations=[]}) {
  if (week?.timelinePattern!==undefined && week.timelinePattern!==pattern) return rejected('pattern-mismatch','保存済みのパターンと一致しません。');
  // Do not guess a pattern from an event title, or replace an existing event.
  if (!week || !['ordinary','shortGame','noGame','festival'].includes(pattern) || Boolean(week.activity)!==(pattern!=='ordinary')) return rejected('pattern-mismatch','基本パターンと今週のイベントの有無を確認してください。');
  let basis;
  try { basis=readMasterBasis(masterSheets,{date:week.serviceDate,pattern}); } catch(e) { return rejected('master-timeline-invalid',String(e.message)); }
  if(!basis.ok) return {status:'rejected',canSubmitForReview:false,canPublish:false,plan:null,issues:basis.issues};
  if(newJobs.some(id=>!basis.jobs.some(j=>j.id===id))) return rejected('missing-master-job','登録済みの共通業務が不足しています。');
  if(week.masterVersion!==undefined && week.masterVersion!==basis.masterVersion) return rejected('master-changed','共通マスターが変わりました。差分を確認してください。');
  if((week.decisions??[]).some(d=>migrated.has(d.target)) || (week.teacherExceptions??[]).some(d=>migrated.has(d.target)) || (week.compatible??[]).some(d=>d.targets?.some(x=>migrated.has(x)))) return rejected('legacy-decision-review','旧仮設定への確定指示があります。登録済み業務への対応を確認してください。');
  if((week.programChanges??[]).some(c=>c.op==='remove'&&['prayer','closing-cue'].includes(c.key))) return rejected('required-program','毎週のまとめ・祈りと終了の合図は削除できません。');
  const settings=buildMasterSettings(basis), input=structuredClone(week);
  // Bridge combined version to the v1 reader without altering the source week.
  input.masterVersion=basis.master.version;
  delete input.timelinePattern;
  let result;
  try {result=composeWeek({masterSheets,week:input,settings,confirmed:confirmations});} catch(e) {return rejected('legacy-generator-error',String(e.message));}
  if(!result.plan) return result;
  const plan=result.plan;
  plan.masterVersion=basis.masterVersion;
  // The master contains starts only. Legacy calculation uses slot boundaries
  // as ends; mark their source explicitly; do not claim confirmed durations.
  for(const row of plan.program) row.endKind=row.end==null?'unknown':row.source==='week'&&((week.programChanges??[]).some(c=>c.key===row.key&&c.end!==undefined)||row.key==='activity')?'week':'next-slot-boundary';
  for(const row of plan.duties) if(row.end!=null) row.endKind='calculated-slot-or-explicit';
  if(pattern==='ordinary') {
    const prayer=plan.milestones.find(x=>x.key==='prayer'), cls=plan.program.find(x=>x.key==='class');
    if(!prayer||!cls||prayer.start!==cls.start) return rejected('class-prayer-mismatch','通常週のまとめ・祈りは分級開始と同時です。');
  }
  if(new Set(plan.duties.map(d=>d.id)).size!==plan.duties.length) return rejected('duplicate-assignment-id','担当IDが重複しています。');
  plan.trialOnly=true;
  return {...result,plan,canPublish:false};
}
