function start(name){
 session.splice(0).forEach(off=>off());me.name=name;$("hello").textContent=name;show("home");
 const mine=db.ref("users/"+me.uid),inbox=db.ref("invites/"+me.uid);
 watch(session,db.ref(".info/serverTimeOffset"),"value",s=>skew=s.val()||0);
 watch(session,db.ref(".info/connected"),"value",s=>{if(s.val()){mine.child("online").onDisconnect().set(false);mine.child("online").set(true).catch(fail)}});
 watch(session,db.ref("users"),"value",s=>{users=s.val()||{};render()});
 watch(session,inbox,"child_added",s=>{const v=s.val();
  if(Date.now()+skew-v.ts>60000)return s.ref.remove().catch(fail);
  if(call||pending){db.ref(`calls/${s.key}/declined/${me.uid}`).set(true).catch(fail);return s.ref.remove().catch(fail)}
  pending={id:s.key,...v};
  $("who").textContent=v.name;$("avatar").textContent=v.name.charAt(0).toUpperCase();
  $("kind").textContent=v.group?"Group video call: "+v.label:"Video call";
  show("incoming");native("incoming",String(v.name),$("kind").textContent);
 });
 watch(session,inbox,"child_removed",s=>{if(pending&&pending.id===s.key){pending=null;show("home");native("clear");native("screen",false);say("Missed call")}});
}
function render(){
 const list=$("people");list.textContent="";
 for(const [id,u] of Object.entries(users)){
  if(id===me.uid||!u.name)continue;
  const li=document.createElement("li"),label=document.createElement("label"),box=document.createElement("input"),state=document.createElement("small");
  box.type="checkbox";box.checked=sel.has(id);
  box.onchange=()=>{box.checked?sel.add(id):sel.delete(id);button()};
  state.textContent=u.online?"online":"offline";
  label.append(box,u.name,state);li.append(label);list.append(li);
 }
 if(!list.children.length)list.textContent="No one else has joined yet.";
 button();
}
function button(){$("start").hidden=!sel.size;$("start").textContent=sel.size>1?`Group call (${sel.size})`:"Video call"}
