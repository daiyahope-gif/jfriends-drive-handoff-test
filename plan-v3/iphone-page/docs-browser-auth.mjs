// Only used on the separately approved synthetic test page. The Google OAuth
// client and restricted Picker key are reused from its existing config.mjs.
import {createBrowserDocsSession} from './docs-browser-session.mjs';
const scope='https://www.googleapis.com/auth/drive.file';
const loadScript=src=>new Promise((resolve,reject)=>{const script=document.createElement('script'),timer=setTimeout(()=>{script.remove();reject(Error('Google script timeout'));},12000);script.src=src;script.onload=()=>{clearTimeout(timer);resolve();};script.onerror=()=>{clearTimeout(timer);reject(Error('Google script unavailable'));};document.head.append(script);});

export async function initDocsBrowserAuth({config,allowedHash,title}){
 const session=createBrowserDocsSession({allowedHash}),status=document.getElementById('docs-auth-status'),connect=document.getElementById('docs-connect'),disconnect=document.getElementById('docs-disconnect');
 const out=t=>{status.textContent=t;};
 let client=null,picker=null,attempt=0;
 const clear=()=>{attempt++;session.disconnect();if(picker){picker.setVisible(false);picker=null;}disconnect.disabled=true;};
 const update=()=>{disconnect.disabled=!session.authorized();};
 const choose=(token,stamp)=>{
  const p=google.picker;
  picker=new p.PickerBuilder().addView(new p.DocsView(p.ViewId.DOCUMENTS).setMimeTypes('application/vnd.google-apps.document').setQuery(title))
   .setOAuthToken(token).setDeveloperKey(config.apiKey).setAppId(config.appId).setOrigin(location.origin)
   .setCallback(async d=>{
    if(stamp!==attempt)return;
    if(d.action===p.Action.PICKED){picker=null;const valid=d.docs?.length===1&&await session.select(d.docs[0].id);if(stamp!==attempt)return;if(!valid){clear();out('指定された架空データ専用文書を選択してください。');}else{update();out('検証文書に接続しました。「運営計画を取得」を押してください。');}}
    else if(d.action===p.Action.CANCEL){clear();out('文書選択をキャンセルしました。');}
   }).build();picker.setVisible(true);
 };
 disconnect.onclick=()=>{clear();out('この画面のGoogle接続を解除しました。');};
 connect.disabled=true;disconnect.disabled=true;
 if(!config?.clientId||!config?.apiKey||!config?.appId){out('検証専用Google設定が見つかりません。');return {read:()=>session.read()};}
 try{
  await Promise.all([loadScript('https://accounts.google.com/gsi/client'),loadScript('https://apis.google.com/js/api.js')]);
  await new Promise((resolve,reject)=>gapi.load('picker',{callback:resolve,onerror:reject,timeout:10000,ontimeout:reject}));
  connect.onclick=()=>{
   clear();const stamp=attempt;
   client=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope,include_granted_scopes:false,callback:r=>{
    if(stamp!==attempt)return;
    if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)||!session.authorize(r.access_token)){clear();out('Googleへの接続を承認できませんでした。');return;}
    try{choose(r.access_token,stamp);}catch{clear();out('検証文書を選択できませんでした。');}
   },error_callback:()=>{if(stamp===attempt){clear();out('Google認証を完了できませんでした。');}}});
   try{client.requestAccessToken({prompt:'consent'});}catch{clear();out('Google認証を開始できませんでした。');}
  };
  connect.disabled=false;out('Googleに接続し、検証文書を選んでください。');
 }catch{out('Google接続部品を読み込めませんでした。');}
 return {read:async()=>{const r=await session.read();if(r.code==='docs-authorization-required'){update();out('Googleへの再接続が必要です。');}return r;}};
}
