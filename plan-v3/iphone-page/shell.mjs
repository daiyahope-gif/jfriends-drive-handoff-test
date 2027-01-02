// 隔離した架空データを、この端末のメモリーだけで動かす。通信はしない。server.mjs と同じ入口の名前で、同じ service を呼ぶ。
import { createConfirmationBoundary } from '../light-view-trial/confirmation-boundary.mjs';
import { trialRoutes } from '../light-view-trial/trial-routes.mjs';
import { explain } from '../light-view-trial/messages.mjs';
import { receivePayload,receiveDocsResponse } from '../light-view-trial/handoff-adapter.mjs';
import {createVolunteerBrowserState,mountVolunteer} from '../volunteer-ui-prototype/browser-volunteer.mjs';
const volunteerState=createVolunteerBrowserState();
const VIEWS=globalThis.TRIAL_VIEWS,root=document.getElementById('trial-view'),bar=document.getElementById('trial-bar');
// 届いた計画（架空）があれば、アプリの入口と同じ点検を通してから始める。通信はしない。
const ARRIVAL=globalThis.TRIAL_ARRIVAL??null,DOCS=globalThis.TRIAL_DOCS_SESSION??null,first=ARRIVAL||DOCS?'light':'admin';
const begin=async()=>{const s=await createConfirmationBoundary();if(ARRIVAL){const r=await receivePayload(s,JSON.stringify(ARRIVAL));if(!r.ok)throw Error('arrival '+r.code);}return s;};
let service=await begin(),pattern='ordinary',turn=0;
async function call(url,options){
 let result;
 try{const data=JSON.parse(options.body),routes=trialRoutes(service),key=url.replace('/api/','');
  if(DOCS)routes['docs-receive']=async d=>{if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length)return {ok:false,code:'docs-invalid-request',message:'検証文書以外は指定できません。'};const r=await DOCS.read();return r.ok?receiveDocsResponse(service,r.doc):r;};
  if(!Object.hasOwn(routes,key))throw Error('not-found');if(data.pattern)pattern=data.pattern;result=structuredClone(await routes[key](data));}
 catch(e){result=explain(e.code?e:{code:'request-failed',detail:'操作を完了できませんでした。保存済みの内容を読み直して確かめてください。'});}
 return {ok:result.ok!==false,status:result.ok===false?409:200,json:async()=>result};
}
async function show(name){
 if(document.body.getAttribute('aria-busy')==='true')return;
 const mine=++turn;
 for(const id of Object.keys(VIEWS))document.getElementById('style-'+id).media=id===name?'all':'not all';
 if(name==='volunteer'){
  // Read only from the exact same committed week as admin/light.
  root.textContent='読み込み中…';
  for(const b of bar.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===name));
  try{
   const {data,model}=await volunteerState.read(service,pattern);
   if(mine!==turn)return;
   mountVolunteer(root,VIEWS[name],data,model);
   scrollTo(0,0);
  }catch{
   if(mine===turn)root.textContent='保存済みの計画を読み込めませんでした。軽量ビューで確認してください。';
  }
  return;
 }
 root.innerHTML=VIEWS[name].html;
 if(DOCS&&name==='light')document.getElementById('docs-receive-area').hidden=false;
 for(const b of bar.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===name));
 // 前の画面で待っていた返事が、切り替えた後の画面を書き換えないようにする。
 const fetch=(url,options)=>call(url,options).then(r=>mine===turn?r:new Promise(()=>{}));
 VIEWS[name].start(fetch,{search:'?pattern='+encodeURIComponent(pattern)});
 scrollTo(0,0);
}
root.addEventListener('click',e=>{const a=e.target.closest('a');if(!a)return;e.preventDefault();if(a.id==='light')show('light');if(a.id==='admin-link')show('admin');});
root.addEventListener('submit',e=>e.preventDefault());
for(const b of bar.querySelectorAll('[data-view]'))b.onclick=()=>show(b.dataset.view);
const reset=document.getElementById('trial-reset');let armed=null;
reset.onclick=async()=>{if(!armed){reset.textContent='もう一度押すと消えます';armed=setTimeout(()=>{armed=null;reset.textContent='最初から';},4000);return;}clearTimeout(armed);armed=null;reset.textContent='最初から';++turn;service=await begin();volunteerState.reset();pattern='ordinary';show(first);};
show(first);
