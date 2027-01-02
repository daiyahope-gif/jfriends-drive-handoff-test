// 第4段階：届いた中身を、受け取りの約束（版2）に渡すだけの入口。通信・認証・文書の番号・鍵は持たない。
// Google Docs の応答は「一つの段落に、JSONを文字だけで入れた文書」だけを読む。表・画像・提案中の文字があれば、読み替えずに断る。
import { MAX_HANDOFF_BYTES } from './handoff-protocol.mjs';
import { MAX_DEPTH,tooDeep } from './handoff-protocol-v2.mjs';

const no=(code,message)=>({ok:false,code,message});
const bytes=t=>new TextEncoder().encode(t).length;
// 同じキーが二度出るJSONは、読む側によって意味が変わるので断る。入れ子の深さもここで止める。
export function readStrictJson(text){
 if(typeof text!=='string'||!text.trim())return no('payload-empty','中身が空です。');
 if(bytes(text)>MAX_HANDOFF_BYTES)return no('payload-too-large','上限（'+MAX_HANDOFF_BYTES+'バイト）を超えています。一部だけを受け取ることはしません。');
 const stack=[];
 for(const m of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/gs)){
  const t=m[0],top=stack.at(-1);
  if(t==='{'||t==='['){if(stack.push(t==='{'?{keys:new Set(),key:true}:{})>MAX_DEPTH+2)return no('payload-too-deep','入れ子が深すぎます。');}
  else if(t==='}'||t===']')stack.pop();
  else if(t===','){if(top?.keys)top.key=true;}
  else if(t!==':'&&top?.keys&&top.key){
   let k;try{k=JSON.parse(t);}catch{return no('payload-not-json','JSONとして読めません。');}
   if(top.keys.has(k))return no('payload-duplicate-key','同じキーが二度出ています：'+k.slice(0,60));
   top.keys.add(k);top.key=false;
  }
 }
 let value;try{value=JSON.parse(text);}catch{return no('payload-not-json','JSONとして読めません。');}
 return tooDeep(value)?no('payload-too-deep','入れ子が深すぎます。'):{ok:true,value};
}
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const some=x=>Array.isArray(x)?x.length>0:plain(x)?Object.keys(x).length>0:Boolean(x);
// Docs API の documents.get の応答（タブあり・なしの両方）から、文字だけを取り出す。
export function readDocsText(doc){
 const bad=message=>no('document-shape',message);
 if(!plain(doc))return bad('文書の形が正しくありません。');
 if(some(doc.suggestionsViewMode)&&doc.suggestionsViewMode!=='SUGGESTIONS_INLINE'&&doc.suggestionsViewMode!=='PREVIEW_WITHOUT_SUGGESTIONS')return bad('提案を反映した見え方の文書は受け取れません。');
 let body=doc.body,part=doc;
 if(doc.tabs!==undefined){
  if(!Array.isArray(doc.tabs)||doc.tabs.length!==1||some(doc.tabs[0]?.childTabs))return bad('タブは一つだけにしてください。');
  part=doc.tabs[0].documentTab;if(body!==undefined&&body!==null)return bad('本文が二か所にあります。');body=part?.body;
 }
 for(const k of ['headers','footers','footnotes','inlineObjects','positionedObjects'])if(some(part?.[k]))return bad('見出し・注・画像のある文書は受け取れません。');
 if(!plain(body)||!Array.isArray(body.content))return bad('本文がありません。');
 const texts=[];
 for(const [i,block] of body.content.entries()){
  if(!plain(block))return bad('本文の形が正しくありません。');
  if(block.sectionBreak!==undefined&&i===0)continue;
  if(!plain(block.paragraph)||!Array.isArray(block.paragraph.elements)||block.paragraph.bullet)return bad('表・箇条書きなどのある文書は受け取れません。');
  let text='';
  for(const e of block.paragraph.elements){
   if(!plain(e)||!plain(e.textRun)||typeof e.textRun.content!=='string')return bad('文字以外の物が入っています。');
   if(some(e.textRun.suggestedInsertionIds)||some(e.textRun.suggestedDeletionIds)||some(e.textRun.suggestedTextStyleChanges))return bad('提案中（未確定）の書き換えがあります。');
   text+=e.textRun.content;
  }
  if(text.trim())texts.push(text);
 }
 return texts.length===1?{ok:true,text:texts[0]}:bad(texts.length?'中身は一つの段落だけにしてください。':'中身が空です。');
}
export const receivePayload=async(service,text)=>{const r=readStrictJson(text);return r.ok?service.handoff.receive(r.value):r;};
export const receiveDocsResponse=async(service,response)=>{const r=readDocsText(response);return r.ok?receivePayload(service,r.text):r;};
