import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {getDatabase,ref,set,get,onValue,onChildAdded,onChildChanged,onDisconnect,update,remove} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import {getAuth,signInAnonymously} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

const firebaseConfig={
 apiKey:"AIzaSyAK2IXPwWSIuDpsS8pNYyDa3U4s-CYnDQE",
 authDomain:"photo-965c5.firebaseapp.com",
 databaseURL:"https://photo-965c5-default-rtdb.firebaseio.com",
 projectId:"photo-965c5",
 storageBucket:"photo-965c5.firebasestorage.app",
 messagingSenderId:"255207641333",
 appId:"1:255207641333:web:aacd71bebad652a8e375bc"
};
const app=initializeApp(firebaseConfig),db=getDatabase(app),auth=getAuth(app);
const $=id=>document.getElementById(id);
const WIDTH=320,HEIGHT=240,JPEG_QUALITY=0.48,FPS=24,FRAME_COUNT=24;
let uid=null,myName="",callId=null,peerId=null,peerName="",stream=null,timer=null,frameIndex=0;
let listeners=[];
const canvas=document.createElement("canvas");canvas.width=WIDTH;canvas.height=HEIGHT;
const ctx=canvas.getContext("2d",{alpha:false});
const status=m=>$("status").textContent=m;
const frameKey=n=>"f"+String(n).padStart(2,"0");
const sessionPath=()=>`callSessions/${callId}/participants`;

async function boot(){
 try{
  const cred=await signInAnonymously(auth);uid=cred.user.uid;
  const old=await get(ref(db,`profiles/${uid}/name`));
  if(old.exists())$("displayName").value=old.val();
  watchOnline();watchInvites();
  status("Connected. Enter your name and save to appear online.");
 }catch(e){status("Firebase error: "+e.message)}
}
async function saveName(){
 const name=$("displayName").value.trim().replace(/\\s+/g," ");
 if(!name)return status("Enter your name first.");
 if(!uid)return status("Firebase is connecting.");
 myName=name;
 try{
  await set(ref(db,`profiles/${uid}/name`),name);
  const r=ref(db,`onlineUsers/${uid}`);
  await set(r,{name,online:true,updatedAt:Date.now()});
  await onDisconnect(r).remove();
  status(`You are online as ${name}.`);
 }catch(e){status("Save failed: "+e.message)}
}
function watchOnline(){
 listeners.push(onValue(ref(db,"onlineUsers"),snap=>{
  const people=Object.entries(snap.val()||{}).filter(([id,p])=>id!==uid&&p?.online&&p.name);
  $("onlineCount").textContent=people.length;
  const list=$("onlineList");list.replaceChildren();
  if(!people.length){const s=document.createElement("small");s.textContent="No other people online right now.";list.append(s);return;}
  for(const [id,p] of people){
   const row=document.createElement("div");row.className="person";
   const name=document.createElement("b");name.textContent=p.name;
   const btn=document.createElement("button");btn.textContent="Join";btn.disabled=!myName||!!callId;
   btn.onclick=()=>invite(id,p.name);row.append(name,btn);list.append(row);
  }
 }));
}
async function invite(target,name){
 if(!myName)return status("Save your name first.");
 if(callId)return status("Leave your current call first.");
 const id=`${uid}_${target}_${Date.now().toString(36)}`;
 const r=ref(db,`callInvites/${target}/${id}`);
 try{
  await set(r,{from:uid,fromName:myName,callId:id,state:"ringing",createdAt:Date.now()});
  status(`Calling ${name}…`);
  const stop=onValue(r,async snap=>{
   const v=snap.val();
   if(v?.state==="accepted"){stop();await enterCall(id,target,name);await remove(r)}
   if(v?.state==="declined"){stop();await remove(r);status(`${name} declined.`)}
  });listeners.push(stop);
  setTimeout(async()=>{const s=await get(r);if(s.exists()&&s.val().state==="ringing"){await remove(r);status(`${name} did not answer.`)}},30000);
 }catch(e){status("Invite failed: "+e.message)}
}
function watchInvites(){
 listeners.push(onChildAdded(ref(db,`callInvites/${uid}`),async snap=>{
  const v=snap.val();if(!v||v.state!=="ringing"||callId)return;
  if(confirm(`${v.fromName||"Someone"} invites you to a silent video call. Accept?`)){
   await update(ref(db,`callInvites/${uid}/${snap.key}`),{state:"accepted"});
   await enterCall(v.callId,v.from,v.fromName||"Caller");
  }else await update(ref(db,`callInvites/${uid}/${snap.key}`),{state:"declined"});
 }));
}
async function enterCall(id,otherId,otherName){
 if(callId)return;
 callId=id;peerId=otherId;peerName=otherName;
 try{
  stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:WIDTH},height:{ideal:HEIGHT},frameRate:{ideal:FPS,max:FPS}},audio:false});
  $("localPreview").srcObject=stream;await $("localPreview").play();
  const mine=ref(db,`${sessionPath()}/${uid}`);
  await set(mine,{name:myName,joinedAt:Date.now(),audio:false,video:true});await onDisconnect(mine).remove();
  const remote=ref(db,`${sessionPath()}/${peerId}/Main1`);
  listeners.push(onChildAdded(remote,s=>showFrame(s.val())));
  listeners.push(onChildChanged(remote,s=>showFrame(s.val())));
  timer=setInterval(sendFrame,1000/FPS);
  $("leaveBtn").disabled=false;$("remoteTag").textContent=peerName+" · silent";
  status(`Connected with ${peerName}. Microphone off.`);
 }catch(e){status("Camera/call error: "+e.message);await leaveCall()}
}
async function sendFrame(){
 const video=$("localPreview");
 if(!stream||!callId||video.readyState<2)return;
 ctx.save();ctx.translate(WIDTH,0);ctx.scale(-1,1);ctx.drawImage(video,0,0,WIDTH,HEIGHT);ctx.restore();
 const data=canvas.toDataURL("image/jpeg",JPEG_QUALITY),key=frameKey(frameIndex);
 frameIndex=(frameIndex+1)%FRAME_COUNT;
 await set(ref(db,`${sessionPath()}/${uid}/Main1/${key}`),data);
}
function showFrame(data){if(typeof data==="string"&&data.startsWith("data:image/jpeg;base64,"))$("remotePreview").src=data}
async function leaveCall(){
 if(timer)clearInterval(timer);timer=null;
 if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$("localPreview").srcObject=null;
 $("remotePreview").removeAttribute("src");$("remoteTag").textContent="Remote · waiting";
 for(const stop of listeners.splice(0)){try{stop()}catch{}}
 if(callId&&uid)try{await remove(ref(db,`${sessionPath()}/${uid}`))}catch{}
 callId=null;peerId=null;peerName="";$("leaveBtn").disabled=true;
 status("Call ended. You remain online.");
}
$("saveNameBtn").onclick=saveName;$("leaveBtn").onclick=leaveCall;
window.addEventListener("beforeunload",()=>{if(timer)clearInterval(timer);if(stream)stream.getTracks().forEach(t=>t.stop())});
boot();
