const allowedHash="61239e1b116d2a5c1d1b062dd5c52599132cda8c088b34d7f468066e9a5a48c1";
export async function isAllowedId(id){if(typeof id!=="string"||!globalThis.crypto?.subtle)return false;const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(id));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("")===allowedHash;}
const fields=["protocolVersion","testOnly","planId","revision","game","start","assignee","transferId","status","baseRevision"];
export async function parseProposal(doc){
 if(!(await isAllowedId(doc?.documentId))||!Array.isArray(doc.tabs)||doc.tabs.length!==1||doc.tabs[0].childTabs?.length)throw Error("検証文書の識別情報が一致しません。");
 const blocks=doc.tabs[0].documentTab?.body?.content;
 if(!Array.isArray(blocks))throw Error("文書の本文を取得できません。");
 const paragraphs=blocks.filter(b=>b.paragraph);
 if(paragraphs.length!==1||blocks.some(b=>!b.paragraph&&!b.sectionBreak))throw Error("検証データの形式が違います。");
 const runs=paragraphs[0].paragraph.elements;
 if(!runs?.length||runs.some(r=>typeof r.textRun?.content!=="string"))throw Error("検証データが文字列ではありません。");
 const raw=runs.map(r=>r.textRun.content).join("").replace(/\n$/,"");
 if(raw.length>10000)throw Error("検証データが大きすぎます。");
 let p;try{p=JSON.parse(raw)}catch{throw Error("データの解析に失敗しました。");}
 if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!fields.includes(k))||p.testOnly!==true||p.protocolVersion!==1||p.planId!=="fictional-week-01"||!Number.isSafeInteger(p.revision)||p.revision<0||p.game!=="椅子取りゲーム"||typeof p.start!=="string"||!/^(09:[0-5]\d|10:00)$/.test(p.start)||!["スタッフA","スタッフB","スタッフC"].includes(p.assignee))throw Error("架空データの検証に失敗しました。");
 if(p.revision===0){if(p.status!=="baseline"||p.transferId!==null||Object.hasOwn(p,"baseRevision"))throw Error("初期版の形式が違います。");}
 else if(p.status!=="proposal"||typeof p.transferId!=="string"||!/^fictional-test-\d+$/.test(p.transferId)||p.baseRevision!==p.revision-1)throw Error("変更案の版や識別子が不正です。");
 return Object.freeze(p);
}
export function compareProposal(previous,next){
 if(!previous)return "new";
 if(next.revision<previous.revision)throw Error("古い版を受信しました。");
 if(next.revision===previous.revision){
  if(fields.every(k=>Object.is(previous[k],next[k])))return "same";
  throw Error("同じ版で異なる内容を受信しました。");
 }
 if(next.transferId===previous.transferId)throw Error("変更案の識別子が重複しています。");
 return "new";
}
export async function receiveProposal({id,token,fetcher=fetch}){
 if(!(await isAllowedId(id)))throw Error("指定した検証文書以外は読み取れません。");
 if(typeof token!=="string"||!token)throw Error("Googleへの接続が必要です。");
 const url="https://docs.googleapis.com/v1/documents/"+encodeURIComponent(id)+"?includeTabsContent=true";
 const r=await fetcher(url,{method:"GET",headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error",credentials:"omit"});
 if(!r.ok)throw Error(r.status===401||r.status===403?"アクセスが承認されていません。再接続してください。":"Google Driveから取得できません。");
 const doc=await r.json();if(doc?.documentId!==id)throw Error("受信した文書が選択内容と一致しません。");return parseProposal(doc);
}
