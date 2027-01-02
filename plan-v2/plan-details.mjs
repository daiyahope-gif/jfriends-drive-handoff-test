// 計画の「詳しい中身」を、番号から名前・場所の分かる形にそろえる。元は今週の内容だけで、ここでは足さない。
// 全体・担当・準備・会場・片付けは、どれもこの一つを見る。資料は一つの枠を、いくつの所からでも指す。
export function buildDetails({week,plan,master}){
 const place=id=>master.places.find(p=>p.id===id)?.name??null,person=id=>plan.people.find(p=>p.id===id)?.name??null;
 const placed=r=>({placeId:r.placeId??null,placeName:place(r.placeId)});
 const order=(a,b)=>a.order-b.order||(a.id<b.id?-1:1);
 const title=t=>plan.duties.find(d=>d.target===t)?.title??plan.open.find(d=>d.target===t)?.title??[...master.jobs,...master.teardown].find(j=>j.id===t)?.title??'今週はない仕事';
 return {
  program:(week.programDetails??[]).map(d=>({key:d.key,theme:d.theme??null,reference:d.reference??null,body:d.body??null,content:d.content??null})),
  songs:(week.songs??[]).map(s=>({id:s.id,programId:s.programId,title:s.title,order:s.order,note:s.note??null})).sort(order),
  steps:(week.steps??[]).map(s=>({id:s.id,work:{...s.work},...(s.work.type==='place'?{workPlaceName:place(s.work.id)}:{}),order:s.order,text:s.text,start:s.start??null,personIds:[...(s.personIds??[])],personNames:(s.personIds??[]).map(person),...placed(s)})).sort(order),
  materials:(week.materials??[]).map(m=>({id:m.id,title:m.title,note:m.note??null,status:m.status,refs:(m.refs??[]).map(r=>({...r}))})),
  layouts:(week.layouts??[]).map(l=>({id:l.id,title:l.title,text:l.text??null,route:l.route??null,refs:(l.refs??[]).map(r=>({...r})),...placed(l)})),
  duties:(week.dutyDetails??[]).map(d=>({target:d.target,title:title(d.target),mainPersonId:d.mainPersonId??null,roles:(d.roles??[]).map(r=>({...r}))})),
  groups:(week.activity?.groups??[]).map(g=>({id:g.id,name:g.classIds.map(c=>master.classes.find(x=>x.id===c)?.name??c).join('・'),placeName:place(g.locationId),minimumSupport:g.minimumSupport??null})),
  music:Object.entries(week.music??{}).map(([id,state])=>({id,state})),
 };
}
