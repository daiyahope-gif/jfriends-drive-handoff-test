// 確認事項を、重要な順のまとまりと短い一行にする。減らしたり消したりはしない。全文は、押すと開く所に残す。
export const GROUPS=[['fix','直すこと'],['friends','お友だちのそば・安全'],['duty','担当を決める'],['time','時刻'],['other','準備・その他']];
const FRIENDS=/^(teacher-cover-needed|cover-|class-|teacher-away-from-friends|nursery-|missing-class-teacher|insufficient-support|paired-teacher|support-needs|safety|leader-or-location)/;
const DUTY=/^(assignee-|missing-assignee|fixed-duty|proposal|helper-|attendance-|decided-duty|required-cleanup|missing-action|segment-duty)/;
const TIME=/time|overlap|window|transition|slot|cue|start|short/;
export const groupOf=i=>i.level==='error'?'fix':FRIENDS.test(i.code)?'friends':DUTY.test(i.code)?'duty':TIME.test(i.code)?'time':'other';
// 一文目だけを取り出す。括弧の中の句点やコロンでは切らない。
export function shortText(message){
 let depth=0,end=message.length;
 for(let k=0;k<message.length;k++){const c=message[k];if('（「'.includes(c))depth++;else if('）」'.includes(c))depth=Math.max(0,depth-1);else if(!depth&&'。：'.includes(c)){end=k;break;}}
 const first=message.slice(0,end);
 return first.length>34?first.replace(/（[^（）]*）/g,''):first;
}
// よく出る三つは、することと案が一行で分かる形にする。
export function shortOf(i){
 const short=shortText(i.message);
 if(i.code==='teacher-cover-needed')return short.replace(/です$/,'')+'。代わりに入る人を決める';
 if(i.code==='assignee-needed'){const hint=/案：([^。]+)。/.exec(i.message);return i.message.split('の担当を決めてください')[0].replace('（時刻なし）','')+(hint?'　案：'+hint[1]:'　案なし');}
 return short.replace('について、次の内容を確かめてください','の確認');
}
// 場所が決まっていない活動グループは、一つにまとめて名前を並べる。
function joinPlaces(all){
 const name=i=>i.code==='missing-location'?/^活動グループ（(.+)）の場所が決まっていません。$/.exec(i.message)?.[1]:null,rows=all.filter(name);
 if(rows.length<2)return all;
 const one={...rows[0],message:'活動グループ'+rows.length+'つの場所が決まっていません：'+rows.map(name).join('、')+'。'};
 return all.flatMap(i=>i===rows[0]?[one]:rows.includes(i)?[]:[i]);
}
// 両画面へ同じ並び・同じ件数で渡す。
export function issueView(all){
 const list=joinPlaces(all).filter(i=>i.level!=='info').map(i=>({level:i.level,message:i.message,short:shortOf(i),group:groupOf(i),confirm:i.confirm??[],...(i.coverFor?{cover:'cover-'+i.coverFor}:{})}));
 const issueGroups=GROUPS.map(([id,label])=>({id,label,count:list.filter(i=>i.group===id).length})).filter(g=>g.count);
 return {issueGroups,issues:issueGroups.flatMap(g=>list.filter(i=>i.group===g.id))};
}
