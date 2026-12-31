function login(){
 if(window.Android)return native("googleSignIn");
 auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(fail);
}
function nativeLogin(token){auth.signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token)).catch(fail)}
async function saveName(){
 const name=$("name").value.trim();if(!name)return say("Enter your name.");
 try{await db.ref("users/"+me.uid).update({name});start(name)}catch(e){fail(e)}
}
async function logout(){
 leave();
 try{if(me)await db.ref("users/"+me.uid+"/online").set(false)}catch(e){fail(e)}
 native("googleSignOut");auth.signOut().catch(fail);
}
auth.onAuthStateChanged(async u=>{
 session.splice(0).forEach(off=>off());sel.clear();pending=null;
 if(!u){me=null;return show("login")}
 me={uid:u.uid};
 try{const name=(await db.ref("users/"+u.uid+"/name").get()).val();
  if(name)start(name);else{$("name").value=u.displayName||"";show("setup")}}catch(e){fail(e)}
});
