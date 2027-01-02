globalThis.TRIAL_VIEWS={"admin":{html:"<header><div class=\"head\"><span class=\"brand\">Jフレンズ｜運営計画</span><span class=\"badge\">架空データ専用</span></div></header>\n<main class=\"main\">\n<section class=\"hero\"><div><small id=\"date\"></small><h1 id=\"title\">読み込み中</h1><p>管理者統合試作v4・共通データ接続版</p></div><span class=\"badge\" id=\"revision\"></span></section>\n<div class=\"actions\"><a class=\"btn\" id=\"light\" href=\"/\">軽量ビューで確認 ↗</a><button class=\"btn\" id=\"reload\">保存済みを読み直す</button><button class=\"btn\" id=\"undo\">一つ前の保存に戻す</button></div>\n<label for=\"pattern\">見本の週を開く</label> <select id=\"pattern\"><option value=\"ordinary\">1月6日の見本（通常週）</option><option value=\"shortGame\">1月13日の見本（イベント・短いゲーム）</option><option value=\"noGame\">1月20日の見本（イベント・ゲームなし）</option><option value=\"festival\">1月27日の見本（祭り）</option></select>\n<p class=\"muted\">別の日の架空の計画を開きます。今週の型は変わりません。</p>\n<p id=\"status\" role=\"status\" aria-live=\"polite\"></p>\n<button class=\"btn issues-top\" id=\"issuesbutton\" aria-expanded=\"false\" aria-controls=\"issues-panel\">確認事項</button>\n<nav class=\"tabs\" id=\"tabs\" aria-label=\"運営計画の表示\"></nav>\n<div class=\"layout\"><section id=\"panel\" class=\"panel\" aria-live=\"polite\"></section><aside class=\"panel\" id=\"issues-panel\"><h2>確認・判断</h2><div id=\"issues\"></div><p class=\"muted\">資料・配置図の添付、実施手順・会場の編集、AI自由入力、公開は未接続です。</p></aside></div>\n</main>\n<footer class=\"footer\"><div class=\"footer-inner\"><small>両ビューは同じ試作用下書きを参照します。再読み込みで最新状態を確認できます。</small><span class=\"badge\">本番未接続</span></div></footer>\n<div class=\"overlay\" id=\"overlay\" hidden><section class=\"dialog\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"dialog-title\"><h2 id=\"dialog-title\" tabindex=\"-1\"></h2><div id=\"dialog-body\"></div><div class=\"buttons\" id=\"dialog-buttons\"></div></section></div>",start(fetch,location){
const $=id=>document.getElementById(id),token=document.querySelector('meta[name=trial-token]').content;
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,fn,primary=false)=>{const b=node('button',text,'btn'+(primary?' primary':''));b.onclick=fn;return b;};
const labels=[['flow','全体'],['people','担当'],['prep','準備・実施'],['venue','会場'],['teardown','撤収']];
let state,tab='flow',busy=false,review=null,editRequest=null;
const status=(s,error=false)=>{$('status').textContent=s;$('status').className=error?'notice':'muted';};
async function api(route,data){const res=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json','X-Trial-Token':token},body:JSON.stringify(data)});const r=await res.json();if(r.resolution)return r;if(!res.ok||!r.ok)throw Object.assign(Error(r.message??'操作を完了できませんでした。'),{reload:r.reload===true});return r;}
// A refusal keeps what was typed. When something newer was saved, offer to read it and check again.
function refused(e){
 if($('overlay').hidden){status(e.message,true);return;}
 for(const old of $('dialog-body').querySelectorAll('.refused'))old.remove();
 const box=node('div',undefined,'notice refused');box.setAttribute('role','alert');box.append(node('p',e.message));
 if(e.reload)box.append(button('入力を残したまま最新を読み直す',()=>run(async()=>{
  await load();box.remove();
  if(review&&!editRequest){$('overlay').hidden=true;review=null;status('最新を読み直しました（v'+state.revision+'）。もう一度選んでください。');}
  else if(review)await prepare(editRequest.edits,editRequest.options);
  else $('dialog-body').append(node('p','最新（v'+state.revision+'）を読み直しました。入力はそのままです。変更案で前後を確かめてください。','notice ok refused'));
 })));
 $('dialog-body').append(box);box.scrollIntoView({block:'nearest'});
}
async function run(fn){if(busy)return;busy=true;document.body.setAttribute('aria-busy','true');try{await fn();}catch(e){refused(e);}finally{busy=false;document.body.setAttribute('aria-busy','false');}}
function close(){if(busy)return;$('overlay').hidden=true;review=null;editRequest=null;}
function dialog(title){$('dialog-title').textContent=title;$('dialog-body').replaceChildren();$('dialog-buttons').replaceChildren();$('overlay').hidden=false;$('dialog-title').focus();return $('dialog-body');}
function actions(...b){$('dialog-buttons').replaceChildren(...b);}
function input(parent,label,type,value=''){const l=node('label',label),i=node('input');i.type=type;i.value=value??'';l.append(i);parent.append(l);return i;}
function personNames(ids){return ids.map(id=>state.controls.find(c=>c.id==='att-'+id)?.title??id).join('・')||'未定';}
const stateLabel=s=>({confirmed:'確定',provisional:'仮',proposed:'提案',undecided:'未定'}[s]??'未確認');
function check(parent,label,sub='',checked=false,cls='pick'){const l=node('label',undefined,cls),i=node('input'),s=node('span',label);i.type='checkbox';i.checked=checked;if(sub)s.append(node('small',sub));l.append(i,s);parent.append(l);return i;}
// People who usually do this duty come first, by class; everyone else stays one tap away.
function peopleInput(parent,ids,candidates=null){
 const all=state.controls.filter(c=>c.id.startsWith('att-')).map(c=>({...c,person:c.id.slice(4)})),chosen=new Set(ids),boxes=[];
 const first=all.filter(c=>chosen.has(c.person)||(candidates?candidates.includes(c.person):c.state==='参加')),rest=all.filter(c=>!first.includes(c));
 const add=(root,c)=>boxes.push([c.person,check(root,c.title,[c.role,c.className,c.state==='参加'?'':c.state].filter(Boolean).join('・'),chosen.has(c.person))]);
 parent.append(node('h3',candidates?.length?'担当者（いつもの役割で参加する人）':'担当者'));for(const c of first)add(parent,c);
 if(rest.length){const d=node('details');d.append(node('summary','ほかの奉仕者（'+rest.length+'人）'));for(const c of rest)add(d,c);parent.append(d);}
 return ()=>{const picked=boxes.filter(([,b])=>b.checked).map(([id])=>id);return [...ids.filter(id=>picked.includes(id)),...picked.filter(id=>!ids.includes(id))];};
}
// The person chosen here is the administrator's own decision, so it goes in its own field, not among the edits.
function coverInput(parent,choice,personId=choice.personId){
 const l=node('label','代わりに入る人'+(choice.className?'（'+choice.className+'）':'')),s=node('select');s.className='cover';
 const add=(value,text)=>{const o=node('option',text);o.value=value;o.selected=value===(personId??'');s.append(o);};
 add('','まだ決めない（未定）');for(const p of choice.options)add(p.id,p.name+'（'+p.note+'）');
 if(personId&&!choice.options.some(p=>p.id===personId))add(personId,(choice.personName??'今の人')+'（参加していません）');
 l.append(s);parent.append(l);return ()=>s.value||null;
}
function editCover(choice){const d=dialog(choice.name+'の代わり');d.append(node('p',choice.name+'（'+choice.className+'）は欠席です。この週だけの決まりで、共通マスターの担当クラスは変わりません。','muted'));
 const get=coverInput(d,choice);actions(button('キャンセル',close),button('変更案を確認',()=>run(()=>prepare([],{covers:get()===choice.personId?[]:[{id:choice.id,personId:get()}]})),true));}
const set=(collection,id,field,value)=>({type:'set',collection,id,field,value});
function editProgram(row){const d=dialog(row.title+'｜時刻・内容');const title=row.id==='transition'?null:input(d,'内容','text',row.title),start=input(d,'開始','time',row.start);
 const main=state.program.filter(r=>!r.parentId&&r.id!=='closing-cue'),before=main[main.findIndex(r=>r.id==='activity')-1],move=state.program.find(r=>r.id==='transition');
 // The part before the event may finish earlier than the event starts, to leave time to move.
 const ends=row.endKind==='week'||row.id===before?.id||row.id==='transition',end=ends?input(d,'終了','time',row.end):null;
 const beforeEnd=row.id==='activity'&&before?input(d,'前の「'+before.title+'」の終了','time',before.end):null,moveStart=row.id==='activity'&&move?input(d,'イベントへの移動の開始','time',move.start):null;
 if(row.startOrigin==='auto')d.append(node('p','この開始時刻は「後ろもずらす」で自動で動いたものです。ここで変えると、今週の指定になります。','muted'));
 d.append(node('p',ends&&row.endKind==='week'&&!['activity','transition'].includes(row.id)?'終了を空にすると「次の進行まで」に戻ります。':'次の進行と関連する時刻・担当も再計算されます。','muted'));
 const edits=()=>{const list=[],moved=start.value!==row.start,put=(id,field,value)=>list.push(set('program',id,field,value));
  if(title&&title.value!==row.title)put(row.id,'title',title.value);
  if(moved)put(row.id,'start',start.value);
  if(end&&(end.value||null)!==(row.end??null))put(row.id,'end',end.value||null);
  // The end shown on screen is what the user means, even when only the event start moved.
  if(beforeEnd&&(beforeEnd.value!==before.end||(moved&&before.endKind!=='week'&&beforeEnd.value!==start.value)))put(before.id,'end',beforeEnd.value||null);
  if(moveStart&&moveStart.value!==move.start)put('transition','start',moveStart.value);
  return list;};
 actions(button('キャンセル',close),button('変更案を確認',()=>run(()=>prepare(edits())),true));}
function editDuty(row){const d=dialog(row.title+'｜担当者');d.append(node('p','今の状態：'+stateLabel(row.decisionStatus)+(row.decisionStatus==='provisional'?'（毎週の仮の設定。まだ確定していません）':''),'muted'));
 const get=peopleInput(d,row.personIds,row.candidates);d.append(node('p','変更案を確認して保存すると担当が確定します。','muted'));actions(button('キャンセル',close),button('変更案を確認',()=>run(()=>prepare([set('duties',row.id,'personIds',get())])),true));}
function editMusic(row){const off=row.state==='none',d=dialog(row.title+(off?'｜使うに戻す':'｜今週は使わない'));d.append(node('p',off?'「なし」をやめて、いつもの設定に戻します。担当が決まっていない時は、確認事項に出ます。':'今週は「なし」にします。担当漏れとしては数えません。後で戻せます。'));actions(button('キャンセル',close),button('変更案を確認',()=>run(()=>prepare([set('controls',row.id,'state',off?'used':'none')])),true));}
function editControl(row){const d=dialog(row.title+'｜参加状況'),s=node('select');for(const label of ['参加','欠席','未回答']){const o=node('option',label);o.value=label;o.selected=row.state===label;s.append(o);}d.append(s);
 const now=state.covers.find(c=>'att-'+c.forId===row.id),choice=now??(state.coverOptions[row.id]?{...state.coverOptions[row.id],className:row.className,personId:null}:null),box=node('div');let get=null;
 if(choice){get=coverInput(box,choice);box.append(node('p','今決めなくても、欠席は保存できます。決まるまで確認事項に出ます。','muted'));d.append(box);const show=()=>{box.hidden=s.value!=='欠席';};s.onchange=show;show();}
 actions(button('キャンセル',close),button('変更案を確認',()=>run(()=>prepare(s.value===row.state?[]:[set('controls',row.id,'state',s.value)],get&&s.value==='欠席'&&get()!==choice.personId?{covers:[{id:choice.id,personId:get()}]}:{})),true));}
function editPrep(row){const fixed=Boolean(row?.jobId),d=dialog(row?'準備を編集':'準備を追加'),title=fixed?null:input(d,'準備内容','text',row?.title);if(fixed)d.append(node('p',row.title),node('p','毎回の決まりから出た準備です。ここで決めた日付・時刻・担当は今週だけに使い、共通マスターは変えません。','muted'));
 const date=input(d,'日付','date',row?.date),start=input(d,'時刻','time',row?.start),get=peopleInput(d,row?.personIds??[]);
 actions(button('キャンセル',close),button('変更案を確認',()=>run(()=>{const record={...(title?{title:title.value}:{}),date:date.value||null,start:start.value||null,personIds:get()};return prepare(row?Object.entries(record).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(row[k])).map(([k,v])=>set('preparations',row.id,k,v)):[{type:'add',collection:'preparations',record}]);}),true));}
function removePrep(row){const d=dialog(row.jobId?'今週の指定を外す':'準備を削除');d.append(node('p',row.title),node('p',row.jobId?'今週決めた日付・時刻・担当を外し、共通マスターの決まりに戻します。':'','muted'));actions(button('キャンセル',close),button('変更案を確認',()=>run(()=>prepare([{type:'remove',collection:'preparations',id:row.id}])),true));}
function lines(root,title,list,cls='notice'){if(!list.length)return;const n=node('div',undefined,cls),ul=node('ul');n.append(node('b',title+'：'+list.length+'件'));for(const x of list)ul.append(node('li',x));n.append(ul);root.append(n);}
function slotLines(root,slots){if(!slots?.length)return;const n=node('div',undefined,'slots');for(const s of slots)n.append(node('p',s.title+'　'+s.before+'分 → '+s.after+'分'+(s.usual!==null?'（基本'+s.usual+'分）':''),s.friends&&s.after<s.before?'less':''));root.append(n);}
function reviewDisplay(r){review=r;const d=dialog(r.undo?'一つ前に戻す内容の確認':'変更案の確認（まだ保存していません）');lines(d,'人が決めた内容への影響',r.importantImpacts);const list=node('ul');for(const x of r.descriptions)list.append(node('li',x));d.append(list);slotLines(d,r.slots);
 if(r.needsHuman.length)d.append(node('p','「'+r.needsHuman.map(x=>x.title+'」（今は'+x.status+'）').join('、「')+'を決めるには、人の確定が必要です。このままでは保存できません。','notice'));
 lines(d,'新しい確認事項',r.newIssues);lines(d,'条件が変わった確認事項',r.changedIssues);lines(d,'解消する確認事項',r.resolvedIssues,'notice ok');
 for(const a of r.absences){const n=node('div',undefined,'notice'),v=node('details');n.append(node('b',a.name+'が'+a.attendance+'になり、'+(a.duties.length?a.duties.length+'件の担当から外れます。':'外れる担当はありません。')));if(a.duties.length){v.append(node('summary','外れる担当を見る'),node('p',a.duties.join('、')));n.append(v);}d.append(n);}
 for(const c of r.covers){const n=node('div',undefined,'slots');n.append(node('b',c.name+'（'+c.className+'）の代わり：'+c.before+' → '+c.after));if(c.both)n.append(node('p',c.after+'は'+c.both+'を兼務します。'));if(c.added.length){const v=node('details');v.append(node('summary',c.after+'に加わる担当：'+c.added.length+'件'),node('p',c.added.join('、')));n.append(v);}for(const x of c.removed){const v=node('details');v.append(node('summary',x.name+'から外れる担当：'+x.duties.length+'件'),node('p',x.duties.join('、')));n.append(v);}d.append(n);}

 for(const p of r.program){const c=node('div',undefined,'change');c.append(node('p',p.title+' '+p.before,'before'),node('p',p.after,'after'));d.append(c);}
 if(r.hasDuty&&!r.needsHuman.length)d.append(node('p','保存すると、この担当者を確定します。','notice'));
 if(r.summary&&!r.summary.none){const details=node('details');details.append(node('summary','奉仕者・その他への影響'));if(r.summary.shifted?.length)details.append(node('p','関連時刻が動く奉仕者：'+r.summary.shifted.join('・')));for(const x of [...(r.summary.people??[]),...(r.summary.other??[])]){details.append(node('h3',x.about??x.who??'担当の変更'));if(x.away)details.append(node('p','参加から外れます'));if(x.joined)details.append(node('p','参加に変わります'));for(const s of x.gone??[])details.append(node('p','前：'+s));for(const s of x.added??[])details.append(node('p','後：'+s));}d.append(details);}
 d.append(node('p','前から続く確認事項：'+r.remainingCount+'件','muted'));
 const suggest=node('div',undefined,'suggest'),again=(text,label,options)=>{if(text)suggest.append(node('p',text));suggest.append(button(label,()=>run(()=>prepare(editRequest.edits,options))));};
 for(const c of r.coverChoices){const get=coverInput(suggest,c);suggest.append(button('この人で変更案を作り直す',()=>run(()=>prepare(editRequest.edits,{...editRequest.options,covers:[...(editRequest.options.covers??[]).filter(x=>x.id!==c.id),{id:c.id,personId:get()}]}))));}
 if(r.cueSuggestion)again(r.cueSuggestion.text,'声かけも合わせた変更案にする',{...editRequest.options,alignCue:true});
 if(r.restoreSuggestion)again(r.restoreSuggestion.text,'自動でずらした後続も元に戻す',{restoreFollowing:true});
 if(suggest.childNodes.length)d.append(suggest);
 const apply=button(r.importantImpacts.length?'外れる内容も確認して'+(r.undo?'戻す':'保存'):r.undo?'この内容に戻す':'確認して下書きに反映',()=>run(async()=>{const saved=await api('human-save',{confirmationId:review.confirmationId,acknowledgedEffectIds:review.effectIds});$('overlay').hidden=true;review=null;await load();status((r.undo?'一つ前の内容に戻しました':'共通下書きに反映しました')+'（v'+saved.revision+'）。');}),true);
 apply.disabled=!r.changed||r.needsHuman.length>0;
 actions(button('キャンセル',close),apply);if(!r.changed)d.append(node('p','変更はありません。'));
}
async function prepare(edits,options={}){if(!edits.length&&!options.alignCue&&!options.covers?.length){status('変更はありません。');const old=$('dialog-body').querySelector('.nochange');if(!old)$('dialog-body').append(node('p','変更した所がありません。','notice nochange'));return;}
 const request={edits,options},r=await api('human-edit-review',{pattern:state.pattern,revision:state.revision,edits,adjustments:options});editRequest=request;
 if(r.resolution){review=null;const d=dialog('時刻の調整が必要です');slotLines(d,r.resolution.slots);d.append(node('p',r.resolution.reason));actions(button('時刻を選び直す',close),...(r.resolution.canShift?[button('後ろもずらす案を見る',()=>run(()=>prepare(edits,{...options,shiftFollowing:true})),true)]:[]));return;}
 reviewDisplay(r);
}
function item(root,title,sub,...buttons){const r=node('div',undefined,'item'),info=node('div');info.append(node('b',title),node('p',sub,'muted'));r.append(info,...buttons);root.append(r);}
function titleOf(r){const s=node('span',r.title+(r.parentId?'（進行内）':'')),note=r.id==='closing-cue'&&state.cueMismatch?'解散の'+state.cueMismatch.minutes+'分前になっていません。押すと合わせる案を出します':{auto:'自動でずらした時刻',week:'今週の指定'}[r.startOrigin];if(note)s.append(node('small',note,'origin'));return s;}
function render(){const p=$('panel');p.replaceChildren(node('h2',labels.find(x=>x[0]===tab)[1],'section-title'));for(const b of $('tabs').children)b.classList.toggle('active',b.dataset.tab===tab);
 if(tab==='flow'){const timeline=node('div',undefined,'timeline');for(const r of [...state.program].sort((a,b)=>String(a.start).localeCompare(String(b.start)))){const b=node('button',undefined,'event');b.append(node('span',(r.start??'未定')+(r.end?'–'+r.end:''),'time'),titleOf(r),node('span','›','arrow'));b.disabled=(r.id==='closing-cue'&&!state.cueMismatch)||(state.timelinePattern==='ordinary'&&r.id==='prayer');b.onclick=()=>r.id==='closing-cue'?run(()=>prepare([],{alignCue:true})):editProgram(r);timeline.append(b);}p.append(timeline);const detail=node('details');detail.append(node('summary','進行ごとの担当・役割'));const box=node('div');box.innerHTML=state.sections.flow;detail.append(box);p.append(detail);}
 if(tab==='people'){const h=node('div');h.innerHTML=state.sections.people;p.append(h,node('h3','担当の変更'));for(const r of state.duties)item(p,r.title,personNames(r.personIds)+'／'+stateLabel(r.decisionStatus),button('編集',()=>editDuty(r)));p.append(node('h3','今週の楽器'));for(const c of state.controls.filter(c=>c.id.startsWith('music-')))item(p,c.title,{none:'なし',used:'使う',undecided:'使う（担当は未定）'}[c.state],button(c.state==='none'?'使うに戻す':'なしにする',()=>editMusic(c)));p.append(node('h3','参加状況'));for(const c of state.controls.filter(c=>c.id.startsWith('att-'))){const cover=state.covers.find(x=>'att-'+x.forId===c.id);item(p,c.title,c.state+(cover?'／代わり：'+(cover.personName??'未定')+(cover.also?'（'+cover.also+'と兼務）':'')+(cover.personName&&!cover.active?'（参加していません）':''):''),...(cover?[button('代わりの人',()=>editCover(cover))]:[]),button('変更',()=>editControl(c)));}}
 if(tab==='prep'){p.append(node('h3','事前の準備'));if(!state.preparations.length)p.append(node('p','今週の準備は、まだありません。','muted'));
  for(const r of state.preparations)item(p,r.title,(r.date??'日付未定')+' '+(r.start??'')+'／'+personNames(r.personIds)+(r.jobId?(r.origin==='master'?'／毎回の決まり':'／毎回の決まり・今週の指定あり'):''),button('編集',()=>editPrep(r)),...(r.origin==='master'?[]:[button(r.jobId?'指定を外す':'削除',()=>removePrep(r))]));
  for(const x of state.prepDetails??[]){const b=node('div',undefined,'card'),h=node('div');h.innerHTML=x.html;b.append(node('b',x.title),h);p.append(b);}
  p.append(button('＋ 準備を追加',()=>editPrep(null),true),node('h3','当日の朝の準備'));for(const m of state.morning)item(p,m.title,(m.start??'')+'　'+m.names.join('・'));
  p.append(node('p','礼拝中の進行と担当は「全体」、担当の変更は「担当」にあります。当日の実施方法の編集は未接続です。','muted'));}
 if(tab==='venue'||tab==='teardown'){if(tab==='venue'){for(const r of state.program.filter(r=>r.place))item(p,r.title,r.place);p.append(node('h3','使用物品・戻す場所'));}const h=node('div');h.innerHTML=state.sections[tab];p.append(h);}
}
async function load(){const pattern=$('pattern').value;$('light').href='/?pattern='+encodeURIComponent(pattern);state=await api('admin-state',{pattern});$('title').textContent=state.title;$('date').textContent=state.date;$('revision').textContent='保存済み v'+state.revision;$('issues').replaceChildren();const fix=state.issues.filter(i=>i.level==='error').length;$('issuesbutton').textContent='確認事項 '+state.issues.length+'件'+(fix?'（うち要修正 '+fix+'件）':'')+' ▾';$('undo').disabled=!state.canUndo;$('issuesbutton').append(node('small',state.issueGroups.map(g=>g.label+' '+g.count).join('・')));
 // 一行だけを重要な順に見せ、全文と操作は開いた所に置く。直すことと、代わりの人の選択は、初めから開いておく。
 for(const g of state.issueGroups){$('issues').append(node('h3',g.label+'　'+g.count+'件'));for(const i of state.issues.filter(i=>i.group===g.id)){const d=node('details',undefined,'notice issue'+(g.id==='fix'?' fix':''));d.open=g.id==='fix'||Boolean(i.cover);d.append(node('summary',i.short),node('p',i.message));for(const c of i.confirm)d.append(button(c.text+' と確認する',()=>run(async()=>{await api('confirm',{pattern:state.pattern,revision:state.revision,key:c.key});await load();})));if(i.cover)d.append(button('代わりに入る人を選ぶ',()=>editCover(state.covers.find(c=>c.id===i.cover))));$('issues').append(d);}}
 if(!state.issues.length)$('issues').append(node('p','確認事項なし'));render();status('保存済みの計画を読み込みました。');}
for(const [id,label] of labels){const b=node('button',label);b.dataset.tab=id;b.onclick=()=>{tab=id;if(state)render();};$('tabs').append(b);}
const pattern=new URLSearchParams(location.search).get('pattern');if(/^\d{4}-\d{2}-\d{2}$/.test(pattern??'')){const o=node('option',pattern.replaceAll('-','/')+'（新しい週）');o.value=pattern;$('pattern').append(o);}if([...$('pattern').options].some(o=>o.value===pattern))$('pattern').value=pattern;
$('pattern').onchange=()=>run(load);$('reload').onclick=()=>run(load);$('undo').onclick=()=>run(async()=>{editRequest=null;reviewDisplay(await api('undo-preview',{pattern:state.pattern,revision:state.revision}));});
$('issuesbutton').onclick=()=>{const open=$('issues-panel').classList.toggle('open');$('issuesbutton').setAttribute('aria-expanded',String(open));};
run(load);

}},
"light":{html:"<header><div class=\"head\"><div><span class=\"brand\">Jフレンズ</span><h1>今週の運営計画</h1></div><span class=\"trial\">架空データ</span></div></header>\n<main>\n<section class=\"week\"><label for=\"pattern\">見本の週を開く</label><select id=\"pattern\"><option value=\"ordinary\">1月6日の見本（通常週）</option><option value=\"shortGame\">1月13日の見本（イベント・短いゲーム）</option><option value=\"noGame\">1月20日の見本（イベント・ゲームなし）</option><option value=\"festival\">1月27日の見本（祭り）</option></select><p class=\"small\">別の日の架空の計画を開きます。今週の型は変わりません。</p><div class=\"weekline\"><div><p id=\"date\"></p><h2 id=\"title\">読み込み中</h2></div><span id=\"revision\" class=\"saved\"></span></div></section>\n<p><a id=\"admin-link\" href=\"/admin\">管理者用統合試作v4へ</a></p>\n<p role=\"status\" aria-live=\"polite\" id=\"status\"></p>\n<button id=\"refresh\" hidden>入力を残したまま最新を読み直す</button>\n<section class=\"card\" id=\"docs-receive-area\" hidden><h2>Google Docsから受け取る</h2><button class=\"primary\" id=\"docs-receive\">運営計画を取得</button><p class=\"small\">架空データ専用。取得後は届いた計画から確認します。</p></section>\n<section class=\"card\" id=\"arrivals\" hidden><h2>届いた計画</h2><p class=\"small\" id=\"arrivals-note\">会話で作った計画です。まだ何も保存していません。</p><div id=\"arrivals-list\"></div></section>\n<section id=\"overview\" class=\"card\"><h2>全体の流れ</h2><div id=\"overviewrows\"></div><button id=\"detail-flow\" class=\"quiet\">進行の詳細を見る</button></section>\n<section class=\"editor card\"><h2>今週の小さな変更</h2><label for=\"instruction\">変更したいことを入力</label><textarea id=\"instruction\" rows=\"2\" placeholder=\"賛美②の開始を9:13に\"></textarea><div class=\"examples\" aria-label=\"入力例\"><button data-example=\"賛美②の開始を9:13に\">時刻変更</button><button data-example=\"教師Eは欠席\">欠席</button><button data-example=\"教師Gの代わりは教師D\">代わりの人</button><button data-example=\"ピアノは教師E\">担当の変更</button><button data-example=\"ドラムなし\">楽器なし</button><button data-example=\"ドラムあり\">楽器を戻す</button></div><p class=\"small\">上の形式で直接修正できます。自由な企画・壁打ちはChatGPTやClaudeの会話で行います。</p><button class=\"primary\" id=\"preview\">変更案を確認</button></section>\n<section class=\"card\" id=\"handoff\">\n<h2 id=\"handoff-title\">AIとの壁打ちを反映</h2>\n<div id=\"handoff-paste\">\n<p class=\"small\">架空データ専用。ChatGPT・Claudeとの会話に今週の計画を渡し、返ってきた変更案を確認します。直接修正とは別の操作です。</p>\n<button id=\"handoff-export\" class=\"quiet\">今週の計画をコピー</button>\n<div id=\"handoff-outbox\" hidden><label for=\"handoff-out\">AIに渡す計画（コピーできない場合は手動で選択）</label><textarea id=\"handoff-out\" readonly rows=\"3\"></textarea></div>\n<label for=\"handoff-in\">AIから返った変更案を貼り付け</label><textarea id=\"handoff-in\" rows=\"3\" placeholder=\"AIから返ったJSONを貼り付け\"></textarea>\n<button id=\"handoff-receive\" class=\"primary\">変更案を受け取る</button>\n</div>\n<div id=\"handoff-notes\" role=\"status\" aria-live=\"polite\"></div>\n<button id=\"handoff-bulk\" class=\"quiet\" hidden>まとめて選ぶ（試作）</button>\n<div id=\"handoff-list\"></div>\n<button id=\"handoff-dependencies\" class=\"quiet\" hidden>必要な関連変更も選ぶ</button>\n<button id=\"handoff-review\" class=\"primary\" hidden>選んだ変更だけ確認</button>\n</section>\n<section id=\"time-conflict\" class=\"card review\" hidden aria-labelledby=\"conflict-title\"><h2 id=\"conflict-title\" tabindex=\"-1\">時刻の調整が必要です</h2><div id=\"conflict-reason\"></div><div class=\"actions\"><button id=\"shift\" class=\"primary\">後ろもずらす案を見る</button><button id=\"choose-time\">時刻を選び直す</button><button id=\"cancel-conflict\">取り消す</button></div></section>\n<section id=\"review\" class=\"card review\" hidden aria-labelledby=\"review-title\"><h2 id=\"review-title\" tabindex=\"-1\">変更案（まだ保存していません）</h2><div id=\"reviewbody\"></div><div id=\"suggest\" class=\"suggest\"></div><div class=\"actions\"><button id=\"cancel\">取り消す</button><button id=\"apply\" class=\"primary\">この変更を保存</button></div></section>\n<section class=\"plan\"><div class=\"planheading\"><h2>保存済みの計画</h2><span><button id=\"undo\" class=\"quiet\">一つ前の保存に戻す</button><button id=\"reload\" class=\"quiet\">読み直す</button></span></div><button id=\"issuesbutton\" class=\"attention\" aria-expanded=\"false\" aria-controls=\"issues\">確認事項</button><div id=\"issues\" class=\"card\" hidden></div><div id=\"proposals\" hidden></div><nav id=\"tabs\" aria-label=\"運営計画の表示切り替え\"></nav><div id=\"content\"></div></section>\n<footer>検証専用・公開不可。サーバー終了時に内容は消えます。</footer>\n</main>",start(fetch,location){
const $=id=>document.getElementById(id), token=document.querySelector('meta[name="trial-token"]').content;
let current=null,review=null,pending=null,asked=null,tab='flow',busy=false,reviewMode='direct',handoffBatch=null,handoffOptions={},handoffBoxes=new Map(),handoffInput=null,handoffId=null,noteHistory=new Map(),dismissedNotes=new Map(),replyIds=new Map();
const status=(text,error=false)=>{$('status').textContent=text;$('status').classList.toggle('error',error);};
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
function appendList(parent,items){if(!items?.length)return;const ul=el('ul');for(const t of items)ul.append(el('li',t));parent.append(ul);}
async function api(path,data){
 const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Trial-Token':token},body:JSON.stringify(data)});
 const r=await res.json();if((path==='human-text-review'||path==='human-selection-review')&&r.resolution)return r;if(path==='handoff-receive'||path==='handoff-open')return r;if(!res.ok||!r.ok)throw Object.assign(Error(r.message||'変更を確認できませんでした。'),{code:r.code,reload:r.reload===true});return r;
}
function control(){for(const id of ['undo','refresh','preview','apply','cancel','reload','pattern','instruction','shift','choose-time','cancel-conflict'])$(id).disabled=busy;$('preview').disabled=busy||!current||current.pattern!==$('pattern').value;$('undo').disabled=busy||!current?.canUndo;$('apply').disabled=busy||!review||!review.changed||review.needsHuman.length>0;document.querySelectorAll('[data-example],#issues button,#suggest button').forEach(b=>b.disabled=busy);for(const id of ['handoff-export','handoff-in','handoff-receive'])$(id).disabled=busy||!current;if($('docs-receive'))$('docs-receive').disabled=busy;for(const box of handoffBoxes.values())box.disabled=busy;updateHandoffButton();}
async function run(fn){if(busy)return;busy=true;control();$('refresh').hidden=true;try{await fn();}catch(e){$('refresh').hidden=!e.reload;status(e.message||'通信できませんでした。保存済みの内容を読み戻してください。',true);}finally{busy=false;control();}}
function clearReview(){reviewMode='direct';$('time-conflict').hidden=true;pending=null;$('review').hidden=true;review=null;control();}
function showTab(){const t=current?.tabs.find(x=>x.id===tab);$('content').innerHTML=t?.html??'';for(const b of $('tabs').children)b.setAttribute('aria-current',String(b.dataset.tab===tab));}
function render(s){
 current=s;$('overviewrows').replaceChildren();for(const r of s.overview){const d=el('div',undefined,'overview-row');d.append(el('b',r.start??'未定'),el('span',r.title));if(r.note)d.lastChild.append(el('small',r.note));$('overviewrows').append(d);}$('date').textContent=s.date.replaceAll('-','/');$('title').textContent=s.title;$('revision').textContent='保存済み v'+s.revision;
 $('issuesbutton').textContent='確認・決定が必要：'+s.issues.length+'件'+(s.issues.some(i=>i.level==='error')?'（うち要修正 '+s.issues.filter(i=>i.level==='error').length+'件）':'')+' ▾';$('issues').replaceChildren();
 $('issuesbutton').append(el('small',s.issueGroups.map(g=>g.label+' '+g.count).join('・')));let group=null;
 for(const i of s.issues){if(i.group!==group){group=i.group;const g=s.issueGroups.find(g=>g.id===group);$('issues').append(el('h3',g.label+'　'+g.count+'件'));}
  const node=el('details',undefined,'issue'+(group==='fix'?' fix':''));node.open=group==='fix'||Boolean(i.cover);node.append(el('summary',i.short),el('p',i.message));for(const c of i.confirm){const b=el('button',c.text+' と確認する');b.onclick=()=>run(async()=>{if(review||pending){status('変更案を取り消してから確認してください。',true);return;}const r=await api('confirm',{pattern:s.pattern,revision:s.revision,key:c.key});render(r);await refreshHandoff();status('確認結果を保存しました。');});node.append(b);}if(i.cover)coverPicker(node,s.covers.find(c=>c.id===i.cover),'この人で変更案を確認',x=>run(async()=>{clearReview();await askPreview({pattern:s.pattern,revision:s.revision,text:'',covers:[x]});$('review').scrollIntoView({block:'start'});}));$('issues').append(node);}
 const chosen=s.covers.filter(c=>c.active);if(chosen.length){const d=el('details',undefined,'issue');d.append(el('summary','代わりに入る人（決めたもの）：'+chosen.length+'件'));for(const c of chosen)coverPicker(d,c,'変更案を確認',x=>run(async()=>{clearReview();await askPreview({pattern:s.pattern,revision:s.revision,text:'',covers:[x]});$('review').scrollIntoView({block:'start'});}));$('issues').append(d);}
 if(!s.issues.length)$('issues').append(el('p','確認・決定事項はありません。'));
 $('proposals').replaceChildren();$('proposals').hidden=!s.proposals.length;if(s.proposals.length){$('proposals').className='proposals';$('proposals').append(el('b','担当の提案（未確定）'));appendList($('proposals'),s.proposals.map(p=>p.title+'：'+p.name));}
 $('tabs').replaceChildren();for(const t of s.tabs){const b=el('button',t.label);b.dataset.tab=t.id;b.onclick=()=>{tab=t.id;showTab();};$('tabs').append(b);}showTab();
}
function slotLines(root,slots){if(!slots?.length)return;const n=el('div',undefined,'slots');for(const s of slots)n.append(el('div',s.title+'　'+s.before+'分 → '+s.after+'分'+(s.usual!==null?'（基本'+s.usual+'分）':''),s.friends&&s.after<s.before?'less':''));root.append(n);}
function noted(root,title,list,cls='warning'){if(!list.length)return;const n=el('div',undefined,cls);n.append(el('b',title+'：'+list.length+'件'));appendList(n,list);root.append(n);}
function coverPicker(root,choice,label,done){
 const l=el('label',choice.name+'（'+choice.className+'）の代わりに入る人'+(choice.also?'（今は'+choice.personName+'が'+choice.also+'と兼務）':'')),s=el('select'),add=(value,text)=>{const o=el('option',text);o.value=value;o.selected=value===(choice.personId??'');s.append(o);};
 add('','まだ決めない（未定）');for(const p of choice.options)add(p.id,p.name+'（'+p.note+'）');if(choice.personId&&!choice.active)add(choice.personId,choice.personName+'（参加していません）');
 l.append(s);const b=el('button',label);b.onclick=()=>done({id:choice.id,personId:s.value||null});root.append(l,b);
}
function showReview(r){
 review=r;$('review').hidden=false;$('reviewbody').replaceChildren();$('suggest').replaceChildren();const body=$('reviewbody');$('review-title').textContent=r.undo?'一つ前に戻す内容（まだ保存していません）':'変更案（まだ保存していません）';noted(body,'人が決めた内容への影響',r.importantImpacts);appendList(body,r.descriptions);slotLines(body,r.slots);
 if(r.needsHuman.length)body.append(el('p','「'+r.needsHuman.map(x=>x.title+'」（今は'+x.status+'）').join('、「')+'を決めるには、人の確定が必要です。このままでは保存できません。','warning'));
 else if(r.hasDuty)body.append(el('p','保存すると、この担当者を確定します。','warning'));
 noted(body,'新しく確認が必要',r.newIssues);noted(body,'条件が変わった確認事項',r.changedIssues);noted(body,'解消する確認事項',r.resolvedIssues,'slots');
 for(const a of r.absences){const n=el('div',undefined,'warning'),v=el('details');n.append(el('b',a.name+'が'+a.attendance+'になり、'+(a.duties.length?a.duties.length+'件の担当から外れます。':'外れる担当はありません。')));if(a.duties.length){v.append(el('summary','外れる担当を見る'));appendList(v,a.duties);n.append(v);}body.append(n);}
 for(const c of r.covers){const n=el('div',undefined,'slots');n.append(el('b',c.name+'（'+c.className+'）の代わり：'+c.before+' → '+c.after));if(c.both)n.append(el('p',c.after+'は'+c.both+'を兼務します。'));if(c.added.length){const v=el('details');v.append(el('summary',c.after+'に加わる担当：'+c.added.length+'件'));appendList(v,c.added);n.append(v);}for(const x of c.removed){const v=el('details');v.append(el('summary',x.name+'から外れる担当：'+x.duties.length+'件'));appendList(v,x.duties);n.append(v);}body.append(n);}

 if(r.program.length){body.append(el('h3','前後の時刻も確認'));for(const p of r.program){const d=el('div',undefined,'diff');d.append(el('b',p.title),el('span','変更前 '+p.before,'old'),el('span','変更後 '+p.after,'new'));body.append(d);}}
 const sum=r.summary;if(sum&&!sum.none){const d=el('details');d.append(el('summary','奉仕者・その他への影響'));if(sum.shifted?.length)d.append(el('p','関連時刻が動く奉仕者：'+sum.shifted.join('・')));for(const x of [...(sum.people??[]),...(sum.other??[])]){d.append(el('h3',x.about??(typeof x.who==='string'?x.who:'担当の変更')));if(x.away)d.append(el('p','参加から外れます'));if(x.joined)d.append(el('p','参加に変わります'));appendList(d,(x.gone??[]).map(t=>'前：'+t));appendList(d,(x.added??[]).map(t=>'後：'+t));}body.append(d);}
 body.append(el('p','前から続く確認事項：'+r.remainingCount+'件','small'));
 if(!r.changed)body.append(el('p','変更する内容はありません。','small'));
 const reask=extra=>reviewMode==='handoff'?askHandoff({...handoffOptions,...extra}):askPreview({...asked,...extra});
 const again=(text,label,extra)=>{const b=el('button',label);b.onclick=()=>run(()=>reask(extra));if(text)$('suggest').append(el('p',text));$('suggest').append(b);};
 for(const c of r.coverChoices)coverPicker($('suggest'),c,'この人で変更案を作り直す',x=>run(()=>reask({covers:[...((reviewMode==='handoff'?handoffOptions:asked)?.covers??[]).filter(o=>o.id!==x.id),x]})));
 if(r.cueSuggestion)again(r.cueSuggestion.text,'声かけも合わせた変更案にする',{alignCue:true});
 if(r.restoreSuggestion)again(r.restoreSuggestion.text,'自動でずらした後続も元に戻す',{restoreFollowing:true});
 $('apply').textContent=r.importantImpacts.length?'外れる内容も確認して保存':'この変更を保存';control();$('review-title').focus();
}
async function load(){const keepId=handoffId&&current?.pattern===$('pattern').value?handoffId:null,retained=!keepId&&handoffInput?.basis?.pattern===$('pattern').value?handoffInput:null;clearHandoff();$('handoff-notes').replaceChildren();$('admin-link').href='/admin?pattern='+encodeURIComponent($('pattern').value);clearReview();current=null;$('overviewrows').replaceChildren();$('date').textContent='';$('title').textContent='読み込み中';$('revision').textContent='';$('content').replaceChildren();$('tabs').replaceChildren();$('issues').replaceChildren();$('issues').hidden=true;$('issuesbutton').setAttribute('aria-expanded','false');$('issuesbutton').textContent='確認事項（未読込）';$('proposals').hidden=true;const s=await api('state',{pattern:$('pattern').value});render(s);handoffInput=retained;handoffId=keepId;if(retained||keepId)await refreshHandoff();else handoffNotes({ok:true});status('保存済みの計画を読み込みました。');}
const initialPattern=new URLSearchParams(location.search).get('pattern');if([...$('pattern').options].some(o=>o.value===initialPattern))$('pattern').value=initialPattern;
$('pattern').onchange=()=>run(load);$('reload').onclick=()=>run(load);$('refresh').onclick=()=>run(async()=>{await load();status('最新を読み直しました。入力はそのままです。もう一度、変更案を確認してください。');});
$('undo').onclick=()=>run(async()=>{clearReview();const r=await api('undo-preview',{pattern:current.pattern,revision:current.revision});showReview(r);$('review').scrollIntoView({block:'start'});status('戻す内容を確かめてください。まだ保存していません。');});
$('issuesbutton').onclick=()=>{const closed=$('issues').hidden;$('issues').hidden=!closed;$('issuesbutton').setAttribute('aria-expanded',String(closed));};
$('instruction').oninput=clearReview;
document.querySelectorAll('[data-example]').forEach(b=>b.onclick=()=>{$('instruction').value=b.dataset.example;clearReview();$('instruction').focus();});
async function askPreview(data){asked=data;const {pattern,revision,text,...adjustments}=data;const r=await api('human-text-review',{pattern,revision,text,adjustments});if(r.resolution){pending=data;$('time-conflict').hidden=false;$('conflict-reason').replaceChildren();slotLines($('conflict-reason'),r.resolution.slots);$('conflict-reason').append(r.resolution.reason);$('shift').hidden=!r.resolution.canShift;$('conflict-title').focus();status('まだ変更していません。');return;}clearReview();showReview(r);status('変更案を作成しました。まだ保存していません。');}
$('preview').onclick=()=>run(async()=>{clearReview();if(!current)return;await askPreview({pattern:current.pattern,revision:current.revision,text:$('instruction').value});});
$('shift').onclick=()=>run(async()=>{if(reviewMode==='handoff')await askHandoff({...handoffOptions,shiftFollowing:true});else if(pending)await askPreview({...pending,shiftFollowing:true});});
$('choose-time').onclick=()=>{const imported=reviewMode==='handoff';clearReview();if(imported){$('handoff-list').scrollIntoView({block:'start'});$('handoff-list').querySelector('input')?.focus();}else $('instruction').focus();status('時刻を指定し直してください。まだ変更していません。');};
$('cancel-conflict').onclick=()=>{clearReview();status('取り消しました。保存済みの計画は変更していません。');};
$('detail-flow').onclick=()=>{tab='flow';showTab();$('content').scrollIntoView({block:'start'});};
$('cancel').onclick=()=>{clearReview();status('変更案を取り消しました。保存済みの内容は変わっていません。');};
const saveReview=async()=>{if(!review)return;const imported=reviewMode==='handoff',r=await api('human-save',{confirmationId:review.confirmationId,acknowledgedEffectIds:review.effectIds});render(r);clearReview();const refreshed=await refreshHandoff();if(imported)$('title').scrollIntoView({block:'start'});else $('instruction').value='';status('保存しました。運営計画 v'+r.revision+' に反映済みです。'+(imported&&!handoffBatch?.operations.length?' 直したい時は、下の「一つ前の保存に戻す」で戻せます。':imported&&refreshed?' 未反映の提案は最新の計画と照合し、選び直せる状態にしました。返答の原文は残しています。':imported?' 未反映の提案の再確認に失敗しました。原文は残っています。':''));};
$('apply').onclick=()=>run(saveReview);
// External AI handoff is separate from natural-language direct editing.
function selectedHandoff(){return [...handoffBoxes].filter(([,b])=>b.checked).map(([id])=>id);}
function updateHandoffButton(){
 const button=$('handoff-review'),selected=selectedHandoff();
 const ops=handoffBatch?.operations??[],eligible=ops.filter(o=>o.bulkEligible&&o.requiredIds.every(id=>selected.includes(id)||ops.some(x=>x.id===id&&x.bulkEligible)));
 const bulk=$('handoff-bulk'),deps=$('handoff-dependencies');
 bulk.hidden=!eligible.length;bulk.disabled=busy||eligible.every(o=>selected.includes(o.id));
 bulk.classList.toggle('quiet',!handoffBatch?.firstTime);
 bulk.textContent=handoffBatch?.firstTime?(eligible.length===ops.length?'全部選ぶ（'+ops.length+'件）':'まとめて選ぶ（'+eligible.length+'件。残りの'+(ops.length-eligible.length)+'件は一件ずつ）'):'まとめて選ぶ（試作・'+eligible.length+'件）';
 deps.hidden=!ops.some(o=>selected.includes(o.id)&&o.requiredIds.some(id=>!selected.includes(id)));deps.disabled=busy;
 const missing=handoffBatch?.operations.some(o=>selected.includes(o.id)&&o.requiredIds.some(id=>!selected.includes(id)));
 button.hidden=!handoffBatch?.operations.length;button.disabled=busy||!selected.length||Boolean(missing);
 button.textContent=missing?'必要な関連変更も選んでください':handoffBatch?.firstTime?'選んだ'+selected.length+'件を保存':'選んだ変更 '+selected.length+'件だけ確認';button.classList.toggle('float',Boolean(handoffBatch?.firstTime&&selected.length));
}
function clearHandoff(){
 handoffInput=null;handoffId=null;handoffBatch=null;handoffOptions={};handoffBoxes.clear();$('handoff-list').replaceChildren();$('handoff-outbox').hidden=true;$('handoff-out').value='';updateHandoffButton();showPaste();
}
function responseIdentity(input){
 if(!input)return null;
 const canonical=v=>v&&typeof v==='object'?(Array.isArray(v)?v.map(canonical):Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]))):v;
 const key=JSON.stringify(canonical(input));if(!replyIds.has(key))replyIds.set(key,replyIds.size+1);return replyIds.get(key);
}
function handoffNotes(r,input=null){
 const n=$('handoff-notes');n.replaceChildren();
 // Keep questions and unhandled source text across partial saves or a new conversation.
 const week=current?.pattern,history=noteHistory.get(week)??new Map(),dismissed=dismissedNotes.get(week)??new Set();
 const reply=['questions','suggestions','unhandled'].some(k=>r[k]?.length)?responseIdentity(input):null;
 if(reply!==null)for(const k of ['questions','suggestions','unhandled'])for(const [i,item] of (r[k]??[]).entries()){const key=reply+':'+k+':'+i;if(!dismissed.has(key))history.set(key,{k,item,key,from:r.handoffId??null});}
 // 前の版から持ち越した質問と提案。同じ受け渡しの中で一度閉じたものは、もう出さない。
 const carriedKey=(from,k,item)=>'carried:'+from+':'+k+':'+JSON.stringify(item),from=r.handoffId??null;
 const shut=keys=>{for(const key of keys){const x=history.get(key);dismissed.add(key);if(x?.from)dismissed.add(carriedKey(x.from,x.k,x.item));history.delete(key);}handoffNotes(r);};
 for(const k of ['questions','suggestions'])for(const item of r.carriedNotes?.[k]??[]){const key=carriedKey(from,k,item);if(!dismissed.has(key))history.set(key,{k,item,key,from});}
 noteHistory.set(week,history);dismissedNotes.set(week,dismissed);
 const errors=(r.errors??[]).map(x=>(x.index!==undefined?'元の提案 '+(x.index+1)+'件目／':'')+(x.field??'')+'：'+x.reason);
 if(!r.ok)n.append(el('p',r.message??'変更案を受け取れませんでした。','warning'));
 if(r.assumptions?.length)noted(n,'アプリが仮に置いたこと',r.assumptions);
 noted(n,'修正が必要な項目',errors);
 if(r.humanChoices?.length)noted(n,'案とは別の人に決めたもの（この決定を残します）',r.humanChoices.map(x=>x.title+'：案は'+x.proposed+'、決めたのは'+x.chosen),'slots');
 if(r.differences?.length)noted(n,'会話の画面とアプリで違う時刻',r.differences.map(x=>x.title+'：会話 '+x.view+'／アプリ '+x.app));
 if(r.stillSaved?.length)noted(n,'前に保存し、今回の案にはない変更（残しています）',r.stillSaved,'slots');
 if(r.leftBehind?.length)noted(n,'前の版にあり、今回の全部入りにない変更（保存していません）',r.leftBehind.map(x=>x.title+(x.after?'：'+x.after:'')));
 if(r.unchanged?.length)n.append(el('p','今の計画と同じ内容：'+r.unchanged.length+'件（選ぶ必要はありません）','small'));
 noted(n,'最新の計画で判断し直す項目（未反映）',(r.conflicts??[]).map(x=>x.display.title+' '+x.display.before+' → '+x.display.after+'：'+x.reason));
 if(r.applied?.length)n.append(el('p','この返答から反映済み：'+r.applied.length+'件','small'));
 for(const [k,title,cls] of [['questions','確認したいこと','slots'],['suggestions','AIの提案（未反映）','slots'],['unhandled','未対応の入力（原文のまま）','warning']]){
  const grouped=new Map();for(const x of history.values())if(x.k===k){const key=JSON.stringify(x.item);if(!grouped.has(key))grouped.set(key,{...x,keys:[]});grouped.get(key).keys.push(x.key);}
  const entries=[...grouped.values()];if(!entries.length)continue;
  const folded=k==='questions'&&entries.length>3,group=el(folded?'details':'div',undefined,cls),ul=el('ul');group.append(el(folded?'summary':'b',title+'：'+entries.length+'件'));
  for(const x of entries){const li=el('li',k==='unhandled'?x.item.text+'／'+x.item.reason:x.item),close=el('button','この項目を閉じる','quiet');close.onclick=()=>shut(x.keys);li.append(close);ul.append(li);}
  group.append(ul);n.append(group);
 }
 if(history.size){const close=el('button','質問・提案・未対応を閉じる');close.onclick=()=>shut([...history.keys()]);n.append(close);}
 if(!r.ok){
  n.append(el('p','貼り付けた原文は残しています。AIに修正を依頼できます。','small'));
  const repair=el('button','AIへの修正依頼をコピー');repair.onclick=async()=>{
   const msg='前の返答を修正してください。新しい変更を追加せず、元の指示・basis・未対応事項を保持してください。\n'+(errors.length?errors.join('\n'):(r.message??'返答形式を確認してください。'));
   try{await navigator.clipboard.writeText(msg);status('修正依頼をコピーしました。');}catch{const t=el('textarea');t.readOnly=true;t.value=msg;n.append(t);t.focus();t.select();status('手動でコピーしてください。');}
  };n.append(repair);
 }
}
function drawHandoff(r){
 handoffBatch=r;handoffBoxes.clear();const root=$('handoff-list');root.replaceChildren();
 const title=o=>o.display?.title??o.edit.id??'準備を追加';
 for(const o of r.operations){
  const label=el('label',undefined,'handoff-item'),box=el('input');box.type='checkbox';box.checked=false;
  handoffBoxes.set(o.id,box);const content=el('span');
  content.append(el('b',title(o)),el('span',(o.display?.before??'未定')+' → '+(o.display?.after??'未定'),'handoff-change'));
  const kind=o.origin==='user-stated'?'使用者の指示（AIの申告）':'AIの提案';
  const source=({'human-week':'今週、人が決めた内容','master-rule':'毎週の決まり','week-proposal':'今週の提案','default-proposal':'基本の候補'})[o.decisionOrigin]??{week:'今週の指定',master:'基本設定',auto:'自動調整'}[o.startOrigin]??'',state={confirmed:'確定',provisional:'仮',proposed:'提案',undecided:'未定'}[o.decisionStatus]??'',prior=[source,state].filter(Boolean).join('・');
  content.append(el('small',kind+(o.carried?'／前の版から（まだ保存していません）':'')+(prior?'／'+prior:'')),el('small',o.reason));
  for(const impact of o.impactNotes??[])content.append(el('small',impact,'warning'));
  if(o.requiredIds.length)content.append(el('small','一緒に選ぶ：'+o.requiredIds.map(id=>title(r.operations.find(x=>x.id===id))).join('・'),'warning'));
  box.onchange=()=>{clearReview();handoffOptions={};updateHandoffButton();};
  label.append(box,content);root.append(label);
 }
 updateHandoffButton();
}
$('handoff-export').onclick=()=>run(async()=>{
 clearReview();clearHandoff();
 const r=await api('handoff-context',{pattern:current.pattern,revision:current.revision});
 const instructions='この架空データについて自由に相談し、最後に次の形式のJSONだけ返してください。basisはそのまま、IDはdata内だけ使用。確定・保存は禁止。未対応の内容は原文と理由をunhandledに残す。edit: {type:"set",collection,id,field,value} または準備追加 {type:"add",collection:"preparations",record:{title,date,start,personIds}}、準備削除 {type:"remove",collection:"preparations",id}。originはuser-statedかai-suggested。時刻HH:MM、日付YYYY-MM-DD。';
 const example={protocolVersion:r.protocolVersion,basis:r.basis,edits:[],questions:[],suggestions:[],unhandled:[]};
 const out=$('handoff-out');out.value=instructions+'\n'+JSON.stringify({context:r,replyFormat:example,editEntry:{edit:{type:'set',collection:'program',id:'対象ID',field:'start',value:'09:10'},origin:'user-stated',reason:'理由'}});$('handoff-outbox').hidden=false;
 try{await navigator.clipboard.writeText(out.value);status('今週の架空計画をコピーしました。AIとの会話へ貼り付けてください。');}catch{out.focus();out.select();status('自動コピーできませんでした。表示された計画を手動でコピーできます。');}
});
$('handoff-in').oninput=()=>{clearReview();clearHandoff();};
// Accept a single JSON envelope even when the AI wraps it in prose or a code fence.
function parseHandoffText(raw){
 if(new TextEncoder().encode(raw).length>512000)throw Error('返答が512000バイトを超えています。分割してください。');
 try{return JSON.parse(raw);}catch{}
 // Track nested ranges so a stray unmatched opening brace in prose cannot hide
 // a later JSON object. Never promote a nested object inside a valid wrapper.
 const roots=[],stack=[];let quoted=false,escaped=false;
 for(let i=0;i<raw.length;i++){
  const c=raw[i];
  if(!stack.length){if(c==='{'){const node={start:i,children:[]};roots.push(node);stack.push(node);quoted=false;escaped=false;}continue;}
  if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
  if(c==='"'){quoted=true;continue;}
  if(c==='{'){const node={start:i,children:[]};stack.at(-1).children.push(node);stack.push(node);if(stack.length>2000)throw Error('返答の括弧が複雑すぎます。JSONを一つ返してください。');}
  else if(c==='}')stack.pop().end=i+1;
 }
 const candidates=[],pending=[...roots];let checked=0;
 while(pending.length){const node=pending.pop();
  if(node.end){checked+=node.end-node.start;if(checked>2048000)throw Error('返答の括弧が複雑すぎます。JSONを一つ返してください。');
   try{const x=JSON.parse(raw.slice(node.start,node.end));if(x&&Object.hasOwn(x,'protocolVersion'))candidates.push(x);continue;}catch{}
  }
  for(const child of node.children)pending.push(child);
 }
 if(candidates.length!==1)throw Error(candidates.length?'複数の変更案があります。どれか一つを返すようAIに依頼してください。':'変更案のJSONを特定できません。protocolVersionのあるJSONを一つ返すよう依頼してください。');
 return candidates[0];
}
// 会話から届いた計画の一覧。押すと、その週を開いて変更案を並べる。貼り付けは要らない。
let hasArrivals=false;
// 届いた計画がある時は、貼り付けの欄を出さない。
function showPaste(){$('handoff-paste').hidden=hasArrivals;$('handoff').hidden=hasArrivals&&!handoffId;$('handoff-title').textContent=hasArrivals?'届いた変更案':'AIとの壁打ちを反映';}
async function arrivals(){
 const list=(await api('handoff-inbox',{})).deliveries;hasArrivals=list.length>0;showPaste();$('arrivals').hidden=!hasArrivals;$('arrivals-note').textContent=list.every(d=>d.settled)?'会話で作った計画です。保存しました。':'会話で作った計画です。まだ保存していない変更があります。';$('arrivals-list').replaceChildren();
 for(const d of list){const b=el('button',d.date.replaceAll('-','/')+'　'+d.title+(d.isNew?'（新しい週）':'')+(d.settled?'　確認済み':''),d.settled?'quiet':'primary');b.onclick=()=>run(()=>openArrival(d));$('arrivals-list').append(b);}
}
async function openArrival(d){
 if(![...$('pattern').options].some(o=>o.value===d.key)){const o=el('option',d.date.replaceAll('-','/')+'（新しい週）');o.value=d.key;$('pattern').append(o);}
 $('pattern').value=d.key;clearHandoff();await load();handoffId=d.handoffId;const ok=await refreshHandoff();
 $('handoff').scrollIntoView({block:'start'});status(ok?'届いた変更案です。反映したいものを選んでください。まだ保存していません。':'届いた計画を確認できませんでした。',!ok);
}
async function refreshHandoff(){
 if(handoffId){
  const id=handoffId;handoffBatch=null;handoffOptions={};handoffBoxes.clear();$('handoff-list').replaceChildren();updateHandoffButton();
  try{const r=await api('handoff-open',{handoffId:id});handoffNotes(r,{id,version:r.version});if(r.ok)drawHandoff(r);await arrivals();return r.ok;}catch{handoffNotes({ok:false,message:'届いた変更案を確認できませんでした。もう一度開いてください。'});return false;}
 }
 if(!handoffInput){clearHandoff();return true;}
 handoffBatch=null;handoffOptions={};handoffBoxes.clear();$('handoff-list').replaceChildren();updateHandoffButton();
 try{const r=await api('handoff-receive',handoffInput);handoffNotes(r,handoffInput);if(r.ok)drawHandoff(r);return r.ok;}catch(e){handoffNotes({ok:false,message:'未反映の提案を再確認できませんでした。原文をもう一度受け取ってください。'});return false;}
}
if($('docs-receive'))$('docs-receive').onclick=()=>run(async()=>{
 status('Google Docsから取得中…');const r=await api('docs-receive',{});await arrivals();
 status(r.received==='already'?'同じ版を受信済みです。重複反映しません。':'計画を受け取りました。「届いた計画」から変更内容を確認してください。');
});
$('handoff-receive').onclick=()=>run(async()=>{
 clearReview();clearHandoff();let input;
 try{input=parseHandoffText($('handoff-in').value.trim());}catch(e){handoffNotes({ok:false,message:e.message});return;}
 if(input?.basis?.pattern&&input.basis.pattern!==current.pattern){handoffNotes({ok:false,message:'現在表示中の週と一致しません。今週の計画を渡し直してください。'});return;}
 const r=await api('handoff-receive',input);
 if(r.ok&&r.handoffId){await arrivals();await openArrival(r);return;}
 handoffNotes(r,input);
 if(!r.ok)return;
 handoffInput=input;drawHandoff(r);status(r.operations.length?'変更案を受け取りました。反映したい項目だけ選んでください。':r.conflicts?.length||(noteHistory.get(current.pattern)?.size??0)>0?'選べる変更案はありません。下の判断・質問・未対応事項を確認してください。':'選べる変更案はありません。');
});
async function askHandoff(options={}){
 const batch=handoffBatch,selectedIds=selectedHandoff();if(!batch||!selectedIds.length)return;
 clearReview();handoffOptions=options;
 const r=await api('human-selection-review',{batchId:batch.batchId,selectedIds,adjustments:options});
 reviewMode='handoff';
 if(r.resolution){$('time-conflict').hidden=false;$('conflict-reason').replaceChildren();slotLines($('conflict-reason'),r.resolution.slots);$('conflict-reason').append(r.resolution.reason);$('shift').hidden=!r.resolution.canShift;$('conflict-title').focus();status('まだ変更していません。');return;}
 // まだない週への初めての反映は、選んだ画面で見た内容をそのまま保存する（先生の採用 2027-01-02）。前に人が決めた内容が変わる時だけ、確認の画面を出す。
 if(batch.firstTime&&r.changed&&!r.importantImpacts.length&&!r.needsHuman.length){review=r;await saveReview();return;}
 showReview(r);$('review').scrollIntoView({block:'start'});status('選んだ変更案を確認してください。まだ保存していません。');
}
// A trial-only optional selection aid. It never previews or saves automatically.
$('handoff-bulk').onclick=()=>{
 if(busy||!handoffBatch)return;const ops=handoffBatch.operations,selected=selectedHandoff();
 for(const o of ops)if(o.bulkEligible&&o.requiredIds.every(id=>selected.includes(id)||ops.some(x=>x.id===id&&x.bulkEligible)))handoffBoxes.get(o.id).checked=true;
 clearReview();handoffOptions={};updateHandoffButton();status(handoffBatch.firstTime?'まとめて選びました。下の一覧でよければ保存してください。':'まとめて選びました。選んだ内容を確かめてから確認に進んでください。');
};
$('handoff-dependencies').onclick=()=>{
 if(busy||!handoffBatch)return;const ops=handoffBatch.operations,pending=[...selectedHandoff()],seen=new Set();
 while(pending.length){const id=pending.pop();if(seen.has(id))continue;seen.add(id);for(const dep of ops.find(o=>o.id===id)?.requiredIds??[]){handoffBoxes.get(dep).checked=true;pending.push(dep);}}
 clearReview();handoffOptions={};updateHandoffButton();status('必要な関連変更を選びました。内容を確かめてください。');
};
$('handoff-review').onclick=()=>run(()=>askHandoff());
run(async()=>{const key=initialPattern;if(/^\d{4}-\d{2}-\d{2}$/.test(key??'')){const o=el('option',key.replaceAll('-','/')+'（新しい週）');o.value=key;$('pattern').append(o);$('pattern').value=key;}await load();await arrivals();});


}},
volunteer:{html:"<main class=\"app\">\r\n<header class=\"top\"><div class=\"brand\">Jフレンズ</div><div class=\"trial\">架空データ・接続試作</div></header>\r\n<div class=\"switcher\"><label for=\"person\">奉仕者切替（検証用）</label><select id=\"person\"></select></div>\r\n<section id=\"home\">\r\n<div class=\"hero\" id=\"connected-hero\"></div><div class=\"section-head\"><h2>今週の自分の動き</h2><span id=\"role\"></span></div>\r\n<div class=\"mission hidden\" id=\"mission\"></div><div class=\"personal\" id=\"personal\"></div><div id=\"home-check-progress\" class=\"check-home-progress\"></div>\r\n<div class=\"attention\"><h2>今週のポイント</h2><div id=\"points\"></div></div>\r\n<div class=\"section-head\"><h2>詳しく見る</h2></div><nav class=\"grid\" aria-label=\"運営計画\"><button class=\"shortcut\" data-view=\"flow\"><span class=\"glyph\" aria-hidden=\"true\">◷</span>全体の流れ</button><button class=\"shortcut\" data-view=\"people\"><span class=\"glyph\" aria-hidden=\"true\">人</span>担当</button><button class=\"shortcut\" data-view=\"prep\"><span class=\"glyph\" aria-hidden=\"true\">日</span>準備</button><button class=\"shortcut\" data-view=\"venue\"><span class=\"glyph\" aria-hidden=\"true\">▦</span>会場・配置図</button><button class=\"shortcut\" data-view=\"items\"><span class=\"glyph\" aria-hidden=\"true\">□</span>物品</button><button class=\"shortcut\" data-view=\"cleanup\"><span class=\"glyph\" aria-hidden=\"true\">✓</span>片付け</button></nav>\r\n<details class=\"routine\"><summary>毎週共通の奉仕を確認</summary><ul id=\"routine\"></ul></details>\r\n</section><section id=\"detail\" class=\"detail\" aria-live=\"polite\"><button type=\"button\" class=\"back\" id=\"back\">ホームに戻る</button><h1 id=\"detail-title\"></h1><div id=\"detail-content\"></div></section>\r\n<p class=\"note\">表示・操作検証専用。完了状態はこのページ内の架空データです。再読み込みすると初期状態に戻ります。保存・公開・認証・外部通信は行いません。</p>\r\n</main>",start(data,cachedModel,document){const completionModel=()=>cachedModel;
// The only input is the generated snapshot. No week-specific constants.
const $=id=>document.getElementById(id), esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const fmt=t=>t?t.replace(/^0/,''):'', span=(a,b)=>[fmt(a),fmt(b)].filter(Boolean).join('〜')||'時刻未定';
const person=id=>data.people.find(p=>p.id===id), names=ids=>ids.map(id=>person(id)?.name).filter(Boolean).join('・')||'担当未定';
const selected=()=> $('person').value, mine=w=>w.owners.includes(selected()), by=(type,id)=>data.resources.filter(r=>r.refs.some(x=>x.type===type&&x.id===id));
const model=completionModel(data), done=id=>model.states.has(id), workByRef=id=>data.work.filter(w=>w.target===id);
let view='home';
const date=d=>d?`${Number(d.slice(5,7))}月${Number(d.slice(8,10))}日`:'';
const status=w=>w.status==='confirmed'?'確定':w.status==='provisional'?'仮の担当':'未確認';
const note=(...v)=>v.filter(Boolean).map(esc).join(' ／ ');
// Master routines are not necessarily low priority: assigned leadership,
// preparation and support should not disappear from one's main sequence.
// The three JOB IDs refer to common-master actions (free play, game support,
// class prayer), not to this week's fixture. Other routines remain accessible.
const mainWork=w=>w.origin!=='master'||['prep','lead','support','music','teardown','farewell'].includes(w.kind)||['JOB009','JOB014','JOB031'].includes(w.target);
const prepWhen=p=>[p.dueDate?date(p.dueDate)+'まで':p.date?date(p.date):'',fmt(p.dueTime||p.time)].filter(Boolean).join(' ')||'日時未定';
const homeRow=(when,title,description='')=>`<div class="task"><div class="time ${when.length>5?'long':''}">${esc(when).replace(/^(\d+月\d+日)まで/,'$1<br>まで')}</div><div><b>${esc(title)}</b>${description?`<div class="desc">${description}</div>`:''}</div></div>`;
const prepCard=p=>`<div class="prep-card ${mine(p)?'mine':p.owners.length?'':'pending'}"><strong>${esc(p.title)}</strong><div class="prep-meta">${note(prepWhen(p),names(p.owners),p.placeName)}</div>${p.note?`<p>${esc(p.note)}</p>`:''}${refs('preparation',p.id)}</div>`;
function detail(r){
 const extra=r.type==='item'?`<p>${r.count===null?'数量未定':esc(r.count)}　使用：${esc(r.place||'未確認')}　保管：${esc(r.storage||'未確認')}　返却：${esc(r.returnPlace||'未確認')}</p><p>${esc(({unconfirmed:'準備状態：未確認',ready:'準備済み',missing:'不足あり'})[r.status]||'準備状態：未確認')}</p>`:r.type==='material'?`<p>${esc(({unregistered:'未登録',registered:'登録済み'})[r.status]||'登録状態未確認')}</p>`:r.type==='layout'?`<p>${note(r.placeName,r.text,r.route)||'配置未確認'}</p>`:r.type==='step'?`<p>${note(fmt(r.start),r.place,names(r.owners))}</p>`:'';
 const related=r.refs.filter(x=>x.type==='duty').flatMap(x=>workByRef(x.id)).filter(w=>model.checkable.some(c=>c.id===w.id));
 return extra+(r.note?`<p>${esc(r.note)}</p>`:'')+related.map(w=>checkCard(w)).join('');
}
function ref(r){return `<details class="shared-ref" data-resource="${esc(r.id)}"><summary>${esc(r.title)}</summary><div class="ref-content">${detail(r)}</div></details>`;}
function refs(type,id){return by(type,id).map(ref).join('');}
function checkCard(w,embedded=false){
 const r=model.states.get(w.id),allowed=mine(w),label=r?'完了':w.owners.length>1?'共同作業':'未完了';
 return `<div class="action-check ${allowed?'is-own':''} ${r?'is-done':''}" data-task="${esc(w.id)}"><div class="check-head">${embedded===true?'':`<strong class="check-name">${esc(w.title)}${w.className?'（'+esc(w.className)+'）':''}</strong>`}<span class="check-tag ${r?'done':w.owners.length>1?'shared':''}">${label}</span></div>${embedded===true?'':`<div class="check-meta">${note(w.cue||span(w.start,w.end),names(w.owners),w.placeName,w.toPlaceName)}</div>`}${r?`<div class="done-state"><div>✓ ${esc(person(r.by)?.name)} が確認　${esc(new Date(r.time).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}))}</div>${allowed?`<button data-check="${esc(w.id)}" data-mode="undo">取り消す</button>`:''}</div>`:allowed?`<button class="done-main" data-check="${esc(w.id)}" data-mode="done"><span class="square"></span>作業全体の完了を確認</button>`:'<div class="check-none">未完了・閲覧のみ</div>'}</div>`;
}
function progress(list,label){const n=list.filter(w=>done(w.id)).length;return `<div class="check-progress"><div class="check-progress-top"><span>${esc(label)}</span><strong>${n}/${list.length}</strong></div><div class="check-bar"><i style="width:${list.length?n/list.length*100:0}%"></i></div><small>確定済みの確認対象のみ・ページ内の試験状態</small></div>`;}
function workCard(w){const check=model.checkable.some(c=>c.id===w.id);return `<div class="prep-card ${mine(w)?'mine':''}"><div class="prep-card-heading"><strong>${esc(w.title)}${w.className?'（'+esc(w.className)+'）':''}</strong>${mine(w)?'<span class="prep-label">自分の担当</span>':''}${w.status!=='confirmed'?`<span class="prep-label pending">${esc(status(w))}</span>`:''}</div><div class="prep-meta">${note(w.cue||span(w.start,w.end),names(w.owners),w.placeName,w.toPlaceName)}</div>${w.note?`<div class="prep-card-desc">${esc(w.note)}</div>`:''}${w.roles?.map(r=>`<p>${note(person(r.personId)?.name,r.text)}</p>`).join('')||''}${check?checkCard(w,true):''}${refs('duty',w.target)}</div>`;}
const heading=t=>`<div class="person-section">${esc(t)}</div>`;
const openCard=w=>`<div class="prep-card pending"><strong>${esc(w.title)}</strong><div class="prep-meta">${note(span(w.start,w.end),w.placeName,w.toPlaceName,'担当未定')}</div>${w.note?`<p>${esc(w.note)}</p>`:''}${refs('duty',w.target)}</div>`;
function renderFlow(){const first=data.program.find(p=>p.key==='worship-1'),end=data.program.find(p=>p.key==='farewell');
 const sum=(title,time,event=false)=>`<div class="flow-summary ${event?'highlight':''}"><strong>${esc(fmt(time)||'未定')}</strong><span>${esc(title)}</span></div>`;
 const summary=`<div class="flow-overview">${sum('礼拝開始',first?.start)}${data.activity?sum(data.activity.title,data.activity.start,true):''}${sum('解散・見送り',end?.start)}</div>`;
 const row=p=>{const duties=data.work.filter(w=>w.segment===p.key&&mine(w)), related=[...(p.songs??[]).map(s=>s.title),p.detail?.theme,p.detail?.reference].filter(Boolean);return `<div class="timeline-row ${duties.length?'is-own':''} ${p.key==='activity'?'is-event':''}"><div class="timeline-time">${esc(fmt(p.start)||'未定')}</div><div class="timeline-dot"></div><div class="timeline-body"><div class="timeline-title">${esc(p.title)}</div><div class="timeline-desc">${note(...related,p.placeName)}</div>${duties.map(w=>`<div class="own-action"><span class="own-label">自分</span>${esc(w.title)}${w.status!=='confirmed'?'（'+esc(status(w))+'）':''}</div>${refs('duty',w.target)}`).join('')}${p.detail?.content||p.detail?.body?`<details class="shared-ref"><summary>内容・手順</summary><p>${note(p.detail.body,p.detail.content)}</p></details>`:''}${refs('program',p.key)}</div></div>`;};
 const morning=data.program.filter(p=>p.start<first?.start),worship=data.program.filter(p=>!morning.includes(p));
 return summary+`<div class="flow-legend"><span>自分の担当を強調</span></div>`+heading('朝の準備・受け入れ')+`<div class="timeline">${morning.map(row).join('')}</div>`+heading('礼拝・その後')+`<div class="timeline">${worship.map(row).join('')}</div>`+heading('担当の確認が必要な作業')+data.open.map(openCard).join('');}
function renderPeople(){const p=person(selected()),own=data.work.filter(mine),checks=model.checkable.filter(mine),prep=data.preparations.filter(mine);return `<div class="person-profile"><div class="person-avatar">${esc(p.name.slice(-1))}</div><div><h2>${esc(p.name)}</h2><div class="person-role">${note(p.role,p.className)}</div></div></div>`+(checks.length?progress(checks,'自分の完了確認'):'')+(prep.length?heading('自分の事前準備')+prep.map(prepCard).join(''):'')+heading('今週固有の担当')+own.filter(w=>w.origin!=='master').map(workCard).join('')+heading('毎週の奉仕')+own.filter(w=>w.origin==='master').map(workCard).join('')+heading('ほかの奉仕者を見る')+data.people.map(p=>`<button class="member" data-person="${esc(p.id)}">${note(p.name,p.role,p.className)}</button>`).join('');}
function renderPrep(){const checks=model.checkable.filter(w=>w.kind==='prep'),own=data.work.filter(w=>w.kind==='prep'&&mine(w));return progress(checks,'準備の進捗')+heading('自分の当日準備')+own.map(workCard).join('')+heading('事前準備・期限')+data.preparations.map(p=>`<div class="prep-card ${mine(p)?'mine':p.owners.length?'':'pending'}"><strong>${esc(p.title)}</strong><div class="prep-meta">${note(p.date?date(p.date):null,fmt(p.time),p.dueDate?'期限 '+date(p.dueDate):null,fmt(p.dueTime),names(p.owners),p.placeName)}</div>${p.note?`<p>${esc(p.note)}</p>`:''}${refs('preparation',p.id)}</div>`).join('')+heading('ほかの当日準備')+data.work.filter(w=>w.kind==='prep'&&!mine(w)).map(workCard).join('')+data.open.filter(w=>w.kind==='prep').map(openCard).join('');}
function renderVenue(){const places=[...new Set(data.program.flatMap(p=>[p.placeName,p.nurseryPlaceName]).filter(Boolean))];return `<div class="venue-overview">${places.map(p=>`<div class="venue-room"><strong>${esc(p)}</strong></div>`).join('')}</div>`+heading('クラス・グループの場所')+data.groups.map(g=>`<div class="venue-current"><b>${esc(g.name)}</b><p>${esc(g.placeName||'場所未決定')}</p>${refs('group',g.id)}</div>`).join('')+heading('今週の配置・資料')+data.resources.filter(r=>['layout','material'].includes(r.type)).map(ref).join('')+heading('物品の場所')+data.resources.filter(r=>r.type==='item').map(ref).join('');}
function renderItems(){const rows=data.resources.filter(r=>r.type==='item');return (rows.length?rows.map(r=>`<div class="resource-panel"><div class="resource-top"><h2>${esc(r.title)}</h2><strong class="resource-count">${r.count===null?'数量未定':esc(r.count)}</strong></div>${detail(r)}</div>`).join(''):'<div class="check-note">登録された物品はありません。必要物品がないことを意味しません。</div>')+heading('関連資料・手順')+data.resources.filter(r=>r.type!=='item').map(ref).join('');}
function renderCleanup(){const checks=model.checkable.filter(w=>w.kind==='teardown'),own=checks.filter(mine),left=checks.filter(w=>!mine(w)&&!done(w.id));return progress(checks,'片付け全体の進捗')+heading('自分の担当')+own.map(workCard).join('')+(own.length&&own.every(w=>done(w.id))?'<div class="cleanup-finish">自分の担当は完了。ほかの作業を見て必要な支援をしましょう。</div>':'')+heading('ほかの未完了作業')+left.map(workCard).join('')+heading('完了済み')+checks.filter(w=>done(w.id)).map(checkCard).join('')+heading('仮・未定の担当（完了対象外）')+data.work.filter(w=>w.kind==='teardown'&&w.status!=='confirmed').map(workCard).join('')+data.open.filter(w=>!w.kind||w.kind==='teardown').map(openCard).join('');}
const views={flow:['全体の流れ',renderFlow],people:['自分の担当',renderPeople],prep:['準備スケジュール',renderPrep],venue:['会場・配置図',renderVenue],items:['物品',renderItems],cleanup:['片付け',renderCleanup]};
function render(){const p=person(selected());if(!p){$('role').textContent='参加する奉仕者未登録';$('personal').textContent='表示対象がありません';return;}const own=data.work.filter(mine),checkable=model.checkable.filter(mine),first=data.program.find(x=>x.key==='worship-1'),end=data.program.find(x=>x.key==='farewell'),verse=data.program.find(x=>x.key==='verse'),message=data.program.find(x=>x.key==='message');
 $('connected-hero').innerHTML=`<div class="date"><span>${esc(date(data.date))}（日）</span><span>${esc(span(first?.start,end?.start))} 礼拝</span></div><h1>${esc(data.activity?.title||data.title||'礼拝')}</h1>${data.activity?`<div class="event-time">${esc(span(data.activity.start,data.activity.end))}</div>`:''}<div class="verse"><small>${note('今週のみことば',verse?.detail?.reference||'未定')}</small><strong>${esc(message?.detail?.theme||'メッセージ主題未定')}</strong></div>`;
 $('role').textContent=[p.name,p.role,p.className].filter(Boolean).join('｜');
 const prep=data.preparations.filter(mine),primary=own.filter(mainWork);
 $('personal').innerHTML=prep.map(w=>homeRow(prepWhen(w),w.title,note(w.note,w.placeName))).concat(primary.map(w=>homeRow(fmt(w.start)||w.cue||'時刻未定',w.title,note(w.note,w.placeName,w.status!=='confirmed'?status(w):'')))).join('')||'<p>個別の担当はありません。</p>';
 $('routine').innerHTML=own.filter(w=>w.origin==='master').map(w=>`<li>${note(fmt(w.start),w.title)}</li>`).join('');
 const hp=$('home-check-progress');hp.classList.toggle('hidden',!checkable.length);hp.innerHTML=checkable.length?`自分の完了確認 <b>${checkable.filter(w=>done(w.id)).length}/${checkable.length}</b>`:'';
 const points=[data.activity?.safety, ...data.resources.filter(r=>r.type==='material'&&r.status==='unregistered').map(r=>r.title+'：未登録'),...(p.role==='全体責任者'&&data.open.length?[`担当未定の作業：${data.open.length}件`]:[]),...(own.some(w=>w.status!=='confirmed')?['自分の仮の担当を確認してください。']:[])].filter(Boolean);
 $('points').innerHTML=points.map(t=>`<p>${esc(t)}</p>`).join('')||'<p>特別な確認事項は登録されていません。</p>';
 if(view!=='home'){$('detail-title').textContent=views[view][0];$('detail-content').innerHTML=views[view][1]();}}
function show(next){view=next;$('home').classList.toggle('hidden',next!=='home');$('detail').classList.toggle('active',next!=='home');render();window.scrollTo(0,0);}
for(const p of data.people){const opt=document.createElement('option');opt.value=p.id;opt.textContent=[p.name,p.role,p.className].filter(Boolean).join('｜');$('person').append(opt);}
document.addEventListener('click',e=>{const b=e.target.closest('[data-check]');if(b){if(model.change(b.dataset.check,selected(),b.dataset.mode)){const y=window.scrollY;render();window.scrollTo(0,y);}return;}const p=e.target.closest('[data-person]');if(p){$('person').value=p.dataset.person;render();}});$('person').addEventListener('change',render);$('back').addEventListener('click',()=>show('home'));document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>show(b.dataset.view)));render();

}}};
