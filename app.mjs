import {isAllowedId,receiveProposal,compareProposal} from "./receiver.mjs";
import {config} from "./config.mjs";
const $=id=>document.getElementById(id), out=t=>$("status").textContent=t;
let token=null,previous=null,selected=null,busy=false,tokenClient=null;
const scope="https://www.googleapis.com/auth/drive.file";
function script(src){return new Promise((res,rej)=>{const s=document.createElement("script");s.src=src;s.onload=res;s.onerror=rej;document.head.append(s);});}
function show(p){for(const k of ["game","start","assignee","revision"])$(k).textContent=String(p[k]);}
async function refresh(){
 if(busy||!token||!selected)return;busy=true;$("refresh").disabled=true;out("読み取り中");
 try{const p=await receiveProposal({id:selected,token});const result=compareProposal(previous,p);previous=p;show(p);out(result==="same"?"同じ版です（重複反映なし）":"検証用の変更案を受信しました。");}
 catch(e){out(e.message);if(e.message.includes("再接続")){token=null;selected=null;}}
 finally{busy=false;$("refresh").disabled=!token||!selected;}
}
function pick(){
 const p=google.picker;
 new p.PickerBuilder().addView(new p.DocsView(p.ViewId.DOCUMENTS).setMimeTypes("application/vnd.google-apps.document").setQuery("JFriends_受け渡し検証_架空データ"))
 .setOAuthToken(token).setDeveloperKey(config.apiKey).setAppId(config.appId).setOrigin(location.origin)
 .setCallback(async data=>{if(data.action===p.Action.PICKED){if(data.docs?.length!==1||!(await isAllowedId(data.docs[0].id))){out("指定された架空データ専用文書を選択してください。");return;}selected=data.docs[0].id;refresh();}else if(data.action===p.Action.CANCEL){out("文書選択をキャンセルしました。");}}).build().setVisible(true);
}
async function init(){
 if(!config.clientId||!config.apiKey||!config.appId){out("未接続：Googleの検証専用設定が必要です。");return;}
 try{await Promise.all([script("https://accounts.google.com/gsi/client"),script("https://apis.google.com/js/api.js")]);await new Promise((resolve,reject)=>gapi.load("picker",{callback:resolve,onerror:reject,timeout:10000,ontimeout:reject}));
 tokenClient=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope,include_granted_scopes:false,callback:r=>{if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){out("検証文書へのアクセスを承認できませんでした。");return;}token=r.access_token;selected=null;$("refresh").disabled=true;pick();},error_callback:()=>out("Google認証を完了できませんでした。")});
 $("connect").disabled=false;out("Googleに接続して検証文書を選んでください。");}catch{out("Google接続部品を読み込めませんでした。");}
}
$("connect").addEventListener("click",()=>tokenClient?.requestAccessToken({prompt:token?"":"consent"}));$("refresh").addEventListener("click",refresh);init();
