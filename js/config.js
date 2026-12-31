firebase.initializeApp({apiKey:"AIzaSyAK2IXPwWSIuDpsS8pNYyDa3U4s-CYnDQE",authDomain:"photo-965c5.firebaseapp.com",databaseURL:"https://photo-965c5-default-rtdb.firebaseio.com",projectId:"photo-965c5",storageBucket:"photo-965c5.firebasestorage.app",messagingSenderId:"255207641333",appId:"1:255207641333:web:aacd71bebad652a8e375bc"});
const auth=firebase.auth(),db=firebase.database(),TS=firebase.database.ServerValue.TIMESTAMP;
const $=id=>document.getElementById(id);
let me=null,pending=null,call=null,users={},skew=0,toastTimer;
const session=[],sel=new Set();
function say(t){$("toast").textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").textContent="",5000)}
function fail(e){console.error("SVC",e);say(e.name==="NotAllowedError"?"Allow camera access in Settings.":e.message)}
function show(id){["login","setup","home","incoming","call"].forEach(s=>$(s).hidden=s!==id)}
function watch(list,ref,event,fn){ref.on(event,fn,fail);list.push(()=>ref.off(event,fn))}
const native=(fn,...a)=>window.Android&&window.Android[fn](...a);
