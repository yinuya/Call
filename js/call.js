let cam=null,facing="user",busy=false;
const canvas=document.createElement("canvas");canvas.width=240;canvas.height=320;
const openCamera=f=>navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:f||facing}});
async function startCall(){
 if(call||busy||!sel.size)return;busy=true;let stream;
 try{
  stream=await openCamera();
  const ids=[...sel],id=db.ref("calls").push().key,members={[me.uid]:true};ids.forEach(i=>members[i]=true);
  await db.ref(`calls/${id}/members`).set(members);
  join(id,stream,ids);
  const label=[me.name,...ids.map(i=>users[i].name)].join(", ");
  for(const i of ids){const r=db.ref(`invites/${i}/${id}`);r.onDisconnect().remove();call.sent.push(r);
   await r.set({from:me.uid,name:me.name,group:ids.length>1,label,ts:TS})}
  sel.clear();render();
 }catch(e){fail(e);if(call)leave();else stream&&stream.getTracks().forEach(t=>t.stop())}finally{busy=false}
}
async function answer(ok){
 const v=pending;if(!v||busy)return;pending=null;native("clear");show("home");
 const base=db.ref("calls/"+v.id);
 try{
  await db.ref(`invites/${me.uid}/${v.id}`).remove();
  if(!ok){native("screen",false);return await base.child("declined/"+me.uid).set(true)}
  if(!(await base.child("joined").get()).exists()){native("screen",false);return say("Call already ended")}
  busy=true;join(v.id,await openCamera(),[]);
 }catch(e){native("screen",false);fail(e)}finally{busy=false}
}
function join(id,stream,invited){
 cam=stream;$("self").srcObject=cam;show("call");native("screen",true);
 const c=call={id,off:[],sent:[],others:new Set(),no:0,had:false,sending:false};
 const base=db.ref("calls/"+id),mine=base.child("joined/"+me.uid),frames=db.ref("frames/"+id);
 c.mine=mine;c.frame=frames.child(me.uid);
 watch(c.off,db.ref(".info/connected"),"value",s=>{if(s.val()){mine.onDisconnect().remove();c.frame.onDisconnect().remove();mine.set(me.name).catch(fail)}});
 watch(c.off,base.child("joined"),"child_added",s=>{if(s.key!==me.uid){c.others.add(s.key);c.had=true;tile(s.key,s.val())}});
 watch(c.off,base.child("joined"),"child_removed",s=>{if(s.key===me.uid)return;c.others.delete(s.key);const f=$("t"+s.key);f&&f.remove();if(c.had&&!c.others.size)leave("Call ended")});
 watch(c.off,base.child("declined"),"child_added",()=>{if(++c.no===invited.length&&!c.had)leave("Call declined")});
 const draw=s=>{const f=$("t"+s.key),v=s.val();if(f&&v.startsWith("data:image/jpeg"))f.firstChild.src=v};
 watch(c.off,frames,"child_added",draw);watch(c.off,frames,"child_changed",draw);
 watch(c.off,frames,"child_removed",s=>{const f=$("t"+s.key);f&&f.firstChild.removeAttribute("src")});
 const began=Date.now();
 c.timer=setInterval(()=>{
  const t=(Date.now()-began)/1000|0;$("time").textContent=c.had?(t/60|0)+":"+String(t%60).padStart(2,"0"):"Ringing…";
  if(!c.had&&t>45)return leave("No answer");
  const v=$("self"),track=cam.getVideoTracks()[0];
  if(c.sending||!c.others.size||!track.enabled||!v.videoWidth)return;
  const w=Math.min(v.videoWidth,v.videoHeight*.75),h=w/.75;
  canvas.getContext("2d").drawImage(v,(v.videoWidth-w)/2,(v.videoHeight-h)/2,w,h,0,0,240,320);
  c.sending=true;c.frame.set(canvas.toDataURL("image/jpeg",.5)).catch(fail).finally(()=>{c.sending=false;if(call!==c)c.frame.remove().catch(fail)});
 },200);
}
function tile(id,name){
 if($("t"+id))return;const f=document.createElement("figure"),img=document.createElement("img"),cap=document.createElement("figcaption");
 f.id="t"+id;img.alt=name;cap.textContent=name;f.append(img,cap);$("remote").append(f);
 db.ref(`frames/${call.id}/${id}`).get().then(s=>{if(s.val())img.src=s.val()}).catch(fail);
}
function toggleCam(b){const t=cam.getVideoTracks()[0];t.enabled=!t.enabled;b.textContent=t.enabled?"Camera off":"Camera on";if(!t.enabled)call.frame.remove().catch(fail)}
async function flip(){
 if(!call||busy)return;busy=true;const c=call,on=cam.getVideoTracks()[0].enabled;cam.getTracks().forEach(t=>t.stop());
 try{facing=facing==="user"?"environment":"user";const s=await openCamera();
  if(call!==c)return s.getTracks().forEach(t=>t.stop());
  cam=s;s.getVideoTracks()[0].enabled=on;$("self").srcObject=s}catch(e){fail(e);leave()}finally{busy=false}
}
function leave(message){
 const c=call;if(!c)return;call=null;clearInterval(c.timer);c.off.forEach(off=>off());
 cam&&cam.getTracks().forEach(t=>t.stop());cam=null;
 [c.mine,c.frame,...c.sent].forEach(r=>{r.onDisconnect().cancel();r.remove().catch(fail)});
 $("remote").textContent="";$("self").srcObject=null;document.querySelector("nav button").textContent="Camera off";
 native("screen",false);show("home");if(message)say(message);
}
