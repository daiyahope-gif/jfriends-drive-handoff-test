// Read-only transport. No OAuth client configuration, storage, logging or
// production document IDs. The caller supplies an in-memory access token.
// This module may be used from a browser or the isolated Node trial.
import {readDocsText} from './handoff-adapter.mjs';

const fail=(code,message)=>({ok:false,code,message});
const MAX_RESPONSE_BYTES=4*1024*1024;
const ID=/^[A-Za-z0-9_-]{1,128}$/;

async function boundedJson(response,limit){
 const declared=Number(response.headers.get('content-length'));
 if(declared>limit){await response.body?.cancel();return fail('docs-response-too-large','文書応答が上限を超えています。');}
 if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')??'')||!response.body){await response.body?.cancel();return fail('docs-response-invalid','Google Docsの応答形式が正しくありません。');}
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,text='';
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();return fail('docs-response-too-large','文書応答が上限を超えています。');}text+=decoder.decode(value,{stream:true});}
  text+=decoder.decode();return {ok:true,doc:JSON.parse(text)};
 }finally{reader.releaseLock();}
}

// The allowed ID is fixed by the isolated environment, not by the webpage or
// the received document. Redirects, arbitrary origins and writes are excluded.
export function createDocsApiReader({allowedDocumentId,getAccessToken,fetcher=globalThis.fetch,timeoutMs=15000,maxResponseBytes=MAX_RESPONSE_BYTES}={}){
 if(typeof allowedDocumentId!=='string'||!ID.test(allowedDocumentId)||typeof getAccessToken!=='function'||typeof fetcher!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000||!Number.isSafeInteger(maxResponseBytes)||maxResponseBytes<1||maxResponseBytes>MAX_RESPONSE_BYTES)throw Error('Invalid Docs reader configuration');
 const url='https://docs.googleapis.com/v1/documents/'+encodeURIComponent(allowedDocumentId)+'?includeTabsContent=true&suggestionsViewMode=SUGGESTIONS_INLINE';
 return async()=>{
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),timeoutMs);
  try{
   const interrupted=new Promise((_,reject)=>abort.signal.addEventListener('abort',()=>reject(Error('timeout')),{once:true}));
   let token;try{token=await Promise.race([getAccessToken({signal:abort.signal}),interrupted]);}catch{return abort.signal.aborted?fail('docs-timeout','取得時間を超えました。もう一度確認してください。'):fail('docs-authorization-required','Googleへの接続が必要です。');}
   if(abort.signal.aborted)return fail('docs-timeout','取得時間を超えました。もう一度確認してください。');
   if(typeof token!=='string'||!token||/\s/.test(token))return fail('docs-authorization-required','Googleへの接続が必要です。');
   const response=await fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},cache:'no-store',redirect:'error',credentials:'omit',signal:abort.signal});
   if(response.redirected||(response.url&&response.url!==url)){await response.body?.cancel();return fail('docs-fetch-failed','Google Docsから取得できませんでした。保存済みの計画はそのままです。');}
   if(!response.ok){await response.body?.cancel();if(response.status===401||response.status===403)return fail('docs-authorization-required','Googleへの接続または文書のアクセス許可を確認してください。');return fail('docs-fetch-failed','Google Docsから取得できませんでした。保存済みの計画はそのままです。');}
   const r=await boundedJson(response,maxResponseBytes);if(!r.ok)return r;
   if(abort.signal.aborted)return fail('docs-timeout','取得時間を超えました。もう一度確認してください。');
   if(r.doc?.documentId!==allowedDocumentId)return fail('docs-document-id','指定した検証文書と一致しません。');
   if(r.doc?.suggestionsViewMode!=='SUGGESTIONS_INLINE')return fail('docs-response-invalid','提案を確認できる文書形式が必要です。');
   const shape=readDocsText(r.doc);if(!shape.ok)return shape;
   return r;
  }catch{return abort.signal.aborted?fail('docs-timeout','取得時間を超えました。もう一度確認してください。'):fail('docs-fetch-failed','Google Docsから取得できませんでした。保存済みの計画はそのままです。');}
  finally{clearTimeout(timer);}
 };
}
