import { volunteerProjection, completionModel } from './volunteer-model.mjs';

// A check belongs to a saved revision of a specific week, never to a screen.
// Switching views preserves the trial state; resetting or changing revision clears it.
export function createVolunteerBrowserState(){
 let cache=new Map();
 return {
  reset(){cache=new Map();},
  async read(service,pattern){
   const generation=cache;
   const data=volunteerProjection(await service.volunteerSnapshot(pattern));
   const key=data.planId;
   let entry=generation.get(key);
   if(!entry||entry.revision!==data.revision){
    entry={revision:data.revision,model:completionModel(data)};
    generation.set(key,entry);
   }
   return {data,model:entry.model};
  }
 };
}

export function mountVolunteer(root,view,data,model,hostDocument=document){
 root.innerHTML=view.html;
 const scope=root.querySelector('main');
 scope.querySelector('.trial').textContent += ' / v'+data.revision;
 if(!data.people.length){
  scope.querySelector('.switcher').hidden=true;
  scope.querySelector('#home').textContent='参加予定の奉仕者が登録されていません。';
  return;
 }
 // The original client receives a document-shaped, view-local interface.
 // All listeners live on detached nodes after switching, not on the host document.
 const localDocument={
  getElementById:id=>scope.querySelector('[id="'+id+'"]'),
  querySelectorAll:selector=>scope.querySelectorAll(selector),
  createElement:tag=>hostDocument.createElement(tag),
  addEventListener:(...args)=>scope.addEventListener(...args)
 };
 view.start(data,model,localDocument);
}
