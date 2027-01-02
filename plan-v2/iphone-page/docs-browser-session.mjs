// Synthetic browser session only. A Picker-selected document must match the
// configured hash before any Docs request. IDs and tokens stay in memory.
import {createDocsApiReader} from '../light-view-trial/docs-api-reader.mjs';
const fail=(code,message)=>({ok:false,code,message});
export async function documentHash(id){
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))return null;
 const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id));
 return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export function createBrowserDocsSession({allowedHash,fetcher=globalThis.fetch}={}){
 if(typeof allowedHash!=='string'||! /^[0-9a-f]{64}$/.test(allowedHash))throw Error('Invalid synthetic document hash');
 let token=null,id=null,epoch=0;
 const disconnect=()=>{epoch++;token=null;id=null;};
 return {
  authorized:()=>Boolean(token&&id),
  authorize(accessToken){disconnect();if(typeof accessToken!=='string'||!accessToken||/\s/.test(accessToken))return false;token=accessToken;return true;},
  async select(documentId){const stamp=++epoch;id=null;const hash=await documentHash(documentId);if(epoch!==stamp||!token||hash!==allowedHash)return false;id=documentId;return true;},
  disconnect,
  async read(){
   if(!token||!id)return fail('docs-authorization-required','Googleに接続し、指定の検証文書を選択してください。');
   const stamp=epoch,selected=id,reader=createDocsApiReader({allowedDocumentId:selected,getAccessToken:async()=>epoch===stamp?token:null,fetcher});
   const r=await reader();if(epoch!==stamp)return fail('docs-session-changed','接続が変わりました。もう一度取得してください。');
   if(r.code==='docs-authorization-required')disconnect();return r;
  }
 };
}
