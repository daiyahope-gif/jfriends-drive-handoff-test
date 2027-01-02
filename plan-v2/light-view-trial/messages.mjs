// 断った理由を、内部の番号や英語を出さずに日本語で伝える。何も保存していないことは、いつも同じ。
import { inputReason } from '../check-plan.mjs';
const RELOAD='読み直すと、入力を残したまま最新の内容で確かめ直せます。';
const TEXT={
 'changed-elsewhere':['別の画面で先に保存されています。上書きはしていません。'+RELOAD,true],
 'review-changed':['変更案を作った後に、計画が変わっています。上書きはしていません。'+RELOAD,true],
 'session-basis-changed':['変更案を作った後に、確かめた印か共通マスターが変わっています。'+RELOAD,true],
 'source-conflict':['同じ項目が、別の画面で先に変わっています。上書きはしていません。'+RELOAD,true],
 'attendance-conflict':['同じ人の参加状況が、別の画面で先に変わっています。'+RELOAD,true],
 'wrong-base':['見ていた計画が最新ではありません。'+RELOAD,true],
 'master-changed':['共通マスターが変わっています。違いを確かめるまで保存できません。',true],
 'no-session':['変更案の期限が切れました。もう一度、変更案を作ってください。',true],
 'review-expired':['変更案の期限が切れました。もう一度、変更案を作ってください。',true],
 'nothing-to-undo':['戻せる直前の保存がありません。',false],
 'unknown-confirmation':['確かめる条件が、すでに変わっています。読み直して、今の内容を確かめてください。',true],
 'overlapping-operations':['同じ項目への変更が二つ入っています。一つにしてください。',false],
 'delete-not-approved':['外れる内容を確かめて、承認の印を付けてください。',false],
 'day-over':['この日曜は終わっているので、変えられません。',false],
 'no-trial-draft':['保存済みの計画が見つかりません。',true],
};
const FIELD={title:'名前',start:'開始時刻',end:'終了時刻',date:'日付',personIds:'担当者',state:'状態',personId:'人'};
export function explain(p,editable=null,operations=[]){
 const say=(message,reload=false)=>({ok:false,code:p.code??'request-failed',message,...(reload?{reload:true}:{})});
 const titleOf=id=>editable&&Object.values(editable).filter(Array.isArray).flat().find(r=>r.id===id)?.title;
 if(p.code==='conflict'){
  const names=[...new Set((p.changes??[]).filter(c=>c.state==='conflict').map(c=>'「'+(titleOf(c.id)??'選んだ項目')+'」の'+(FIELD[c.field]??'内容')))];
  return say((names.join('、')||'同じ項目')+'が、別の画面で先に変わっています。上書きはしていません。'+RELOAD,true);
 }
 if(TEXT[p.code])return say(...TEXT[p.code]);
 if(p.code==='invalid-time-order')return say('「'+(titleOf(p.detail)??'この項目')+'」の終わりが、始まりと同じか前になっています。時刻を直してください。');
 if(p.code==='invalid-value'||p.code==='invalid-field-edit')return say((FIELD[p.detail]??FIELD[operations.find(o=>o.opId===p.detail)?.field]??'入力')+'が正しくありません。空か、形が違います。');
 if(p.code==='recompose-rejected'||p.code==='cannot-compose'){
  const why=[...new Set((p.issues??[]).map(i=>inputReason(i.code)??(/[ぁ-んァ-ヶ一-龠]/u.test(i.message??'')&&!/[A-Za-z]{3}/.test(i.message)?i.message:null)).filter(Boolean))];
  return say('この変更では計画を組めないため、止めました。'+(why.length?why.join('。').replace(/。。/g,'。').replace(/([^。])$/,'$1。'):'入力を確かめてください。'));
 }
 // Only wording that is already Japanese is shown; internal ids and English never are.
 const detail=typeof p.detail==='string'&&/[ぁ-ん]/u.test(p.detail)?p.detail:null;
 return say(detail??'この変更は受け付けられませんでした。保存はしていません。入力を確かめてください。');
}
