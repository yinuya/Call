import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getDatabase, ref, set, update, get, onValue, onChildAdded, onChildChanged,
  onChildRemoved, onDisconnect, remove
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyAK2IXPwWSIuDpsS8pNYyDa3U4s-CYnDQE",
  authDomain: "photo-965c5.firebaseapp.com",
  databaseURL: "https://photo-965c5-default-rtdb.firebaseio.com",
  projectId: "photo-965c5",
  storageBucket: "photo-965c5.firebasestorage.app",
  messagingSenderId: "255207641333",
  appId: "1:255207641333:web:aacd71bebad652a8e375bc"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);
const $ = id => document.getElementById(id);

const WIDTH = 160, HEIGHT = 120, JPEG_QUALITY = 0.22, FPS = 6, FRAME_COUNT = 24;
let uid = null, myName = "", callId = null, peerId = null, peerName = "";
let stream = null, sendTimer = null, frameIndex = 0, callUnsubs = [];
let inviteUnsub = null, usersUnsub = null;

const localVideo = $("localPreview"), remoteImage = $("remotePreview");
const statusEl = $("status"), onlineList = $("onlineList");
const canvas = document.createElement("canvas");
canvas.width = WIDTH; canvas.height = HEIGHT;
const ctx = canvas.getContext("2d", { alpha: false });

function status(message) { statusEl.textContent = message; }
function key(n) { return `f${String(n).padStart(2, "0")}`; }
function makeCallId(a, b) { return [a, b].sort().join("_"); }

async function startApp() {
  try {
    status("Connecting to Firebase…");
    const cred = await signInAnonymously(auth);
    uid = cred.user.uid;
    const saved = await get(ref(db, `profiles/${uid}/name`));
    if (saved.exists()) $("displayName").value = saved.val();
    await loadOnlineUsers();
    listenForInvites();
    status("Connected. Enter your name and save to appear online.");
  } catch (e) {
    status(`Firebase connection failed: ${e.message}`);
  }
}

async function saveName() {
  const name = $("displayName").value.trim().replace(/\s+/g, " ");
  if (!name) return status("Please enter your name.");
  if (!uid) return status("Firebase is still connecting.");
  myName = name;
  try {
    await set(ref(db, `profiles/${uid}/name`), name);
    const onlineRef = ref(db, `onlineUsers/${uid}`);
    await set(onlineRef, { name, online: true, updatedAt: Date.now() });
    await onDisconnect(onlineRef).remove();
    status(`You are online as ${name}.`);
  } catch (e) {
    status(`Could not save your name: ${e.message}`);
  }
}

function loadOnlineUsers() {
  if (usersUnsub) usersUnsub();
  usersUnsub = onValue(ref(db, "onlineUsers"), snap => {
    const users = snap.val() || {};
    const entries = Object.entries(users).filter(([id, u]) => id !== uid && u && u.online && typeof u.name === "string");
    $("onlineCount").textContent = `${entries.length} online`;
    onlineList.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement("small");
      empty.textContent = "No other people online right now.";
      onlineList.append(empty);
      return;
    }
    for (const [id, user] of entries) {
      const item = document.createElement("div");
      item.className = "person";
      const label = document.createElement("span");
      label.className = "name";
      label.textContent = user.name;
      const join = document.createElement("button");
      join.textContent = "Join";
      join.disabled = !myName || !!callId;
      join.addEventListener("click", () => inviteUser(id, user.name));
      item.append(label, join);
      onlineList.append(item);
    }
  });
}

async function inviteUser(targetId, targetName) {
  if (!myName) return status("Save your name before joining someone.");
  if (callId) return status("Leave your current call first.");
  const id = makeCallId(uid, targetId) + "_" + Date.now().toString(36);
  const requestRef = ref(db, `callInvites/${targetId}/${id}`);
  try {
    await set(requestRef, { from: uid, fromName: myName, callId: id, createdAt: Date.now(), state: "ringing" });
    status(`Calling ${targetName}… waiting for them to accept.`);
    const stop = onValue(requestRef, async snap => {
      const invite = snap.val();
      if (!invite) return;
      if (invite.state === "accepted") {
        stop();
        await enterCall(id, targetId, targetName);
        await remove(requestRef);
      } else if (invite.state === "declined") {
        stop();
        await remove(requestRef);
        status(`${targetName} declined the call.`);
      }
    });
    callUnsubs.push(stop);
    setTimeout(async () => {
      const snap = await get(requestRef);
      if (snap.exists() && snap.val().state === "ringing") {
        await remove(requestRef);
        status(`${targetName} did not answer.`);
      }
    }, 30000);
  } catch (e) { status(`Could not invite: ${e.message}`); }
}

function listenForInvites() {
  inviteUnsub = onChildAdded(ref(db, `callInvites/${uid}`), async snap => {
    const invite = snap.val();
    if (!invite || invite.state !== "ringing" || callId) return;
    const accept = confirm(`${invite.fromName || "Someone"} is inviting you to a silent video call. Accept?`);
    if (accept) {
      await update(ref(db, `callInvites/${uid}/${snap.key}`), { state: "accepted" });
      await enterCall(invite.callId, invite.from, invite.fromName || "Caller");
    } else {
      await update(ref(db, `callInvites/${uid}/${snap.key}`), { state: "declined" });
    }
  });
}

async function enterCall(id, otherId, otherName) {
  if (callId) return;
  try {
    status("Starting camera…");
    callId = id; peerId = otherId; peerName = otherName;
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: WIDTH }, height: { ideal: HEIGHT }, frameRate: { ideal: FPS, max: FPS } },
      audio: false
    });
    localVideo.srcObject = stream;
    await localVideo.play();

    const myParticipant = ref(db, `callSessions/${callId}/participants/${uid}`);
    await set(myParticipant, { name: myName, joinedAt: Date.now(), audio: false, video: true });
    await onDisconnect(myParticipant).remove();

    const framesRef = ref(db, `callSessions/${callId}/participants/${peerId}/Main1`);
    callUnsubs.push(onChildAdded(framesRef, snap => displayFrame(snap.val())));
    callUnsubs.push(onChildChanged(framesRef, snap => displayFrame(snap.val())));

    sendTimer = setInterval(sendFrame, 1000 / FPS);
    $("leaveBtn").disabled = false;
    $("remoteTag").textContent = `${peerName} · silent`;
    status(`Connected with ${peerName}. Camera on; microphone off.`);
    loadOnlineUsers();
  } catch (e) {
    status(`Could not start call: ${e.message}`);
    await leaveCall();
  }
}

async function sendFrame() {
  if (!stream || !callId || localVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  ctx.save();
  ctx.translate(WIDTH, 0); ctx.scale(-1, 1);
  ctx.drawImage(localVideo, 0, 0, WIDTH, HEIGHT);
  ctx.restore();
  const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  const frameName = key(frameIndex);
  frameIndex = (frameIndex + 1) % FRAME_COUNT;
  await set(ref(db, `callSessions/${callId}/participants/${uid}/Main1/${frameName}`), dataUrl);
}

function displayFrame(dataUrl) {
  if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/jpeg;base64,")) {
    remoteImage.src = dataUrl;
  }
}

async function leaveCall() {
  if (sendTimer) clearInterval(sendTimer);
  sendTimer = null;
  callUnsubs.forEach(fn => { try { fn(); } catch {} });
  callUnsubs = [];
  if (stream) stream.getTracks().forEach(track => track.stop());
  stream = null; localVideo.srcObject = null;
  remoteImage.removeAttribute("src");
  $("remoteTag").textContent = "Remote · waiting";
  if (callId && uid) {
    try { await remove(ref(db, `callSessions/${callId}/participants/${uid}`)); } catch {}
  }
  callId = null; peerId = null; peerName = "";
  $("leaveBtn").disabled = true;
  status("You left the call. You remain online.");
  loadOnlineUsers();
}

$("saveNameBtn").addEventListener("click", saveName);
$("leaveBtn").addEventListener("click", leaveCall);
window.addEventListener("beforeunload", () => {
  if (sendTimer) clearInterval(sendTimer);
  if (stream) stream.getTracks().forEach(t => t.stop());
});
startApp();
