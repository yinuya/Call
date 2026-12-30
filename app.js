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
const FRAME_COUNT=24,MAX_FPS=24;
const PRESETS=[
 {w:160,h:120,fps:8,q:.28,label:"Low · 160×120 · 8 FPS"},
 {w:320,h:240,fps:12,q:.42,label:"Balanced · 320×240 · 12 FPS"},
 {w:480,h:360,fps:18,q:.48,label:"Good · 480×360 · 18 FPS"},
 {w:640,h:480,fps:MAX_FPS,q:.52,label:"High · 640×480 · 24 FPS"}
];
let uid=null,myName="",callId=null,peerId=null,peerName="",stream=null,timer=null,frameIndex=0;
let globalStops=[],callStops=[],profileReady=false,frameBusy=false,activePreset=1,lastNetworkCheck=0,avgWriteMs=0,writeSamples=0;
let canvas=document.createElement("canvas"),ctx=canvas.getContext("2d",{alpha:false});
const status=m=>$("status").textContent=m;
const frameKey=n=>"f"+String(n).padStart(2,"0");
const sessionPath=()=>`callSessions/${callId}/participants`;
function setCanvasSize(w,h){canvas.width=w;canvas.height=h;}
function setProfileUI(){
 $("profileName").textContent=myName;
 $("profileSaved").hidden=!myName;
 $("profileEditor").hidden=!!myName;
 $("editNameBtn").hidden=!myName;
}
async function boot(){
 try{
  const cred=await signInAnonymously(auth);uid=cred.user.uid;
  const old=await get(ref(db,`profiles/${uid}/name`));
  if(old.exists()&&String(old.val()).trim()){
   myName=String(old.val()).trim();$("displayName").value=myName;setProfileUI();await publishOnline();
   status(`Welcome back, ${myName}. You are online.`);
  }else{
   const cached=localStorage.getItem("silentVideoDisplayName");
   if(cached){$("displayName").value=cached;}
   setProfileUI();status("Choose your display name to go online.");
  }
  watchOnline();watchInvites();
 }catch(e){status("Firebase error: "+e.message)}
}
async function publishOnline(){
 if(!uid||!myName)return;
 const r=ref(db,`onlineUsers/${uid}`);
 await set(r,{name:myName,online:true,updatedAt:Date.now()});
 await onDisconnect(r).remove();
}
async function saveName(){
 const name=$("displayName").value.trim().replace(/\s+/g," ");
 if(!name)return status("Enter your name first.");
 if(!uid)return status("Firebase is connecting.");
 try{
  await set(ref(db,`profiles/${uid}/name`),name);myName=name;
  localStorage.setItem("silentVideoDisplayName",name);
  await publishOnline();setProfileUI();status(`Saved. You are online as ${name}.`);
 }catch(e){status("Save failed: "+e.message)}
}
function editName(){
 $("displayName").value=myName;$("profileSaved").hidden=true;$("profileEditor").hidden=false;$("editNameBtn").hidden=true;$("displayName").focus();
}
function watchOnline(){
 globalStops.push(onValue(ref(db,"onlineUsers"),snap=>{
  const people=Object.entries(snap.val()||{}).filter(([id,p])=>id!==uid&&p?.online&&p.name);
  $("onlineCount").textContent=people.length;const list=$("onlineList");list.replaceChildren();
  if(!people.length){const s=document.createElement("small");s.textContent="No other people online right now.";list.append(s);return;}
  for(const [id,p] of people){const row=document.createElement("div");row.className="person";const name=document.createElement("b");name.textContent=p.name;const btn=document.createElement("button");btn.textContent="Join";btn.disabled=!myName||!!callId;btn.onclick=()=>invite(id,p.name);row.append(name,btn);list.append(row);}
 }));
}
async function invite(target,name){
 if(!myName)return status("Save your name first.");if(callId)return status("Leave your current call first.");
 const id=`${uid}_${target}_${Date.now().toString(36)}`,r=ref(db,`callInvites/${target}/${id}`);
 try{
  await set(r,{from:uid,fromName:myName,callId:id,state:"ringing",createdAt:Date.now()});status(`Calling ${name}…`);
  let stop;stop=onValue(r,async snap=>{const v=snap.val();if(v?.state==="accepted"){stop();await enterCall(id,target,name);await remove(r)}if(v?.state==="declined"){stop();await remove(r);status(`${name} declined.`)}});globalStops.push(stop);
  setTimeout(async()=>{const s=await get(r);if(s.exists()&&s.val().state==="ringing"){await remove(r);status(`${name} did not answer.`)}},30000);
 }catch(e){status("Invite failed: "+e.message)}
}
function watchInvites(){
 globalStops.push(onChildAdded(ref(db,`callInvites/${uid}`),async snap=>{
  const v=snap.val();if(!v||v.state!=="ringing"||callId)return;
  if(confirm(`${v.fromName||"Someone"} invites you to a silent video call. Accept?`)){await update(ref(db,`callInvites/${uid}/${snap.key}`),{state:"accepted"});await enterCall(v.callId,v.from,v.fromName||"Caller");}
  else await update(ref(db,`callInvites/${uid}/${snap.key}`),{state:"declined"});
 }));
}
function networkPreset(){
 const net=navigator.connection||navigator.mozConnection||navigator.webkitConnection;
 const down=Number(net?.downlink)||0,rtt=Number(net?.rtt)||0;
 let score=1;
 if(down>=8&&rtt<120)score=3;else if(down>=3&&rtt<250)score=2;else if(down>0&&down<1.2||rtt>500)score=0;
 if(writeSamples>=3&&avgWriteMs>850)score=Math.max(0,score-2);
 else if(writeSamples>=3&&avgWriteMs>450)score=Math.max(0,score-1);
 else if(writeSamples>=4&&avgWriteMs<130&&down>=5)score=Math.min(3,score+1);
 return score;
}
async function applyAdaptiveQuality(force=false){
 if(!stream)return;
 const next=networkPreset();if(!force&&next===activePreset)return;
 activePreset=next;const p=PRESETS[next],track=stream.getVideoTracks()[0];
 try{await track.applyConstraints({width:{ideal:p.w},height:{ideal:p.h},frameRate:{ideal:p.fps,max:p.fps}})}catch{}
 const settings=track.getSettings();const w=Math.min(settings.width||p.w,p.w),h=Math.min(settings.height||p.h,p.h);
 setCanvasSize(w,h);if(timer)clearInterval(timer);timer=setInterval(sendFrame,1000/p.fps);
 $("qualityInfo").textContent=`Adaptive quality: ${p.label} · camera ${w}×${h}`;
}
async function enterCall(id,otherId,otherName){
 if(callId)return;callId=id;peerId=otherId;peerName=otherName;
 try{
  const start=PRESETS[1];stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:start.w},height:{ideal:start.h},frameRate:{ideal:start.fps,max:start.fps}},audio:false});
  $("localPreview").srcObject=stream;await $("localPreview").play();
  const mine=ref(db,`${sessionPath()}/${uid}`);await set(mine,{name:myName,joinedAt:Date.now(),audio:false,video:true});await onDisconnect(mine).remove();
  const remote=ref(db,`${sessionPath()}/${peerId}/Main1`);
  callStops.push(onChildAdded(remote,s=>showFrame(s.val())));callStops.push(onChildChanged(remote,s=>showFrame(s.val())));
  activePreset=1;await applyAdaptiveQuality(true);
  lastNetworkCheck=setInterval(()=>applyAdaptiveQuality(),10000);
  $("leaveBtn").disabled=false;$("remoteTag").textContent=peerName+" · silent";
  status(`Connected with ${peerName}. Microphone is off.`);
 }catch(e){status("Camera/call error: "+e.message);await leaveCall()}
}
function drawCover(video,w,h){
 const vw=video.videoWidth||w,vh=video.videoHeight||h,scale=Math.max(w/vw,h/vh),sw=w/scale,sh=h/scale,sx=(vw-sw)/2,sy=(vh-sh)/2;
 ctx.save();ctx.translate(w,0);ctx.scale(-1,1);ctx.drawImage(video,sx,sy,sw,sh,0,0,w,h);ctx.restore();
}
async function sendFrame(){
 const video=$("localPreview");if(frameBusy||!stream||!callId||video.readyState<2)return;frameBusy=true;
 try{
  const w=canvas.width,h=canvas.height;drawCover(video,w,h);
  const data=canvas.toDataURL("image/jpeg",PRESETS[activePreset].q),key=frameKey(frameIndex);frameIndex=(frameIndex+1)%FRAME_COUNT;
  const started=performance.now();await set(ref(db,`${sessionPath()}/${uid}/Main1/${key}`),data);
  const elapsed=performance.now()-started;avgWriteMs=writeSamples?avgWriteMs*.7+elapsed*.3:elapsed;writeSamples++;
 }catch(e){status("Network sending issue: "+e.message)}finally{frameBusy=false;}
}
function showFrame(data){if(typeof data==="string"&&data.startsWith("data:image/"))$("remotePreview").src=data}
async function leaveCall(){
 if(timer)clearInterval(timer);timer=null;if(lastNetworkCheck)clearInterval(lastNetworkCheck);lastNetworkCheck=0;
 if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$("localPreview").srcObject=null;$("remotePreview").removeAttribute("src");$("remoteTag").textContent="Remote · waiting";
 for(const stop of callStops.splice(0)){try{stop()}catch{}}
 if(callId&&uid)try{await remove(ref(db,`${sessionPath()}/${uid}`))}catch{}
 callId=null;peerId=null;peerName="";$("leaveBtn").disabled=true;$("qualityInfo").textContent="Adaptive quality: waiting for a call";status("Call ended. You remain online.");
}
$("saveNameBtn").onclick=saveName;$("editNameBtn").onclick=editName;$("leaveBtn").onclick=leaveCall;
window.addEventListener("beforeunload",()=>{if(timer)clearInterval(timer);if(lastNetworkCheck)clearInterval(lastNetworkCheck);if(stream)stream.getTracks().forEach(t=>t.stop())});
boot();
