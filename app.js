import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getDatabase, ref, set, get, onValue, onChildAdded, onDisconnect, update, remove, push } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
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
const QUALITY = [
  { w: 320, h: 240, fps: 15, bitrate: 350_000, label: "Data saver · 320×240 · 15 FPS" },
  { w: 640, h: 360, fps: 20, bitrate: 700_000, label: "Balanced · 640×360 · 20 FPS" },
  { w: 960, h: 540, fps: 24, bitrate: 1_300_000, label: "High · 960×540 · 24 FPS" },
  { w: 1280, h: 720, fps: 30, bitrate: 2_000_000, label: "HD · 1280×720 · 30 FPS" }
];
const rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
    // Add your own TURN server here for better connectivity on restrictive networks.
  ],
  iceCandidatePoolSize: 10
};

let uid = null, myName = "", callId = null, peerId = null, peerName = "";
let localStream = null, peerConnection = null, qualityIndex = 2;
let callMode = "direct", groupHostUid = null, onlinePeople = [], activeIncoming = null;
const groupPeers = new Map(), groupPeerStops = new Map(), groupPendingIce = new Map(), groupRemoteReady = new Set();
let globalStops = [], callStops = [], qualityTimer = null, inviteWatchers = new Map();
let applyingQuality = false, lastQualityChange = 0, pendingIceCandidates = [], remoteDescriptionReady = false;
let previousRtpCounters = new Map();
let remoteMediaStream = null;
let remoteTrackSeen = false;
const status = message => { $("status").textContent = message; };

async function requestCameraStream(preset) {
  if (!window.isSecureContext) {
    throw new Error("Camera requires HTTPS. Open the hosted website using an https:// address.");
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    throw new Error("Camera API is unavailable. Update Android System WebView/Chrome and enable WebView camera permission.");
  }

  const constraints = {
    audio: false,
    video: {
      width: { ideal: preset.w },
      height: { ideal: preset.h },
      frameRate: { ideal: preset.fps, max: preset.fps },
      facingMode: { ideal: "user" }
    }
  };

  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (error) {
    // Some Android WebView camera providers reject ideal resolution/facing constraints.
    if (error.name === "OverconstrainedError" || error.name === "ConstraintNotSatisfiedError") {
      return await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
    const messages = {
      NotAllowedError: "Camera permission was denied. Allow Camera permission for the Android app and this website, then try again.",
      PermissionDeniedError: "Camera permission was denied. Allow Camera permission for the Android app and this website, then try again.",
      NotFoundError: "No camera was found on this device.",
      NotReadableError: "The camera is busy or unavailable. Close other camera apps and try again.",
      AbortError: "Android could not start the camera. Close other camera apps and retry.",
      SecurityError: "Camera access is blocked. Use HTTPS and grant WebView camera permission.",
      TypeError: "Camera access is unavailable. Check the HTTPS address and Android WebView settings."
    };
    throw new Error(messages[error.name] || `Camera could not start (${error.name || "unknown error"}): ${error.message || "check Android camera permission"}`);
  }
}

const sessionRef = () => ref(db, `callSessions/${callId}`);
const stopAll = list => { for (const stop of list.splice(0)) { try { stop(); } catch {} } };

// Notifications are owned by the Android host app. The website never requests
// browser notification permission and never creates browser notifications.
function showNativeIncoming(inviteId, inviteData) {
  const caller = inviteData.fromName || "Someone";
  const group = inviteData.type === "group";
  activeIncoming = { id: inviteId, data: inviteData };
  $("incomingTitle").textContent = group ? "Incoming group video call" : "Incoming video call";
  $("incomingText").textContent = group
    ? `${caller} invited you to a group call. Up to 6 people can join.`
    : `${caller} is calling you.`;
  $("incomingBanner").classList.add("show");
  try {
    if (window.AndroidCall) {
      if (group && typeof AndroidCall.notifyIncomingGroupCall === "function") {
        AndroidCall.notifyIncomingGroupCall(caller, inviteData.callId, inviteId);
      } else if (typeof AndroidCall.notifyIncomingCall === "function") {
        AndroidCall.notifyIncomingCall(caller, inviteData.callId, inviteId, group ? "group" : "direct");
      }
    }
  } catch (error) { console.warn("Android notification bridge unavailable", error); }
}

async function respondToInvite(action, inviteId = activeIncoming?.id) {
  if (!inviteId || !uid) return;
  const inviteRef = ref(db, `callInvites/${uid}/${inviteId}`);
  const snap = await get(inviteRef);
  if (!snap.exists()) return;
  const inviteData = snap.val();
  $("incomingBanner").classList.remove("show");
  if (activeIncoming?.id === inviteId) activeIncoming = null;
  if (action === "decline") {
    await update(inviteRef, { state: "declined", declinedAt: Date.now() });
    status(`Declined ${inviteData.fromName || "the caller"}'s invitation.`);
    return;
  }
  await update(inviteRef, { state: "accepted", acceptedAt: Date.now() });
  if (inviteData.type === "group") {
    await enterGroupCall(inviteData.callId, false, inviteData.from, inviteData.fromName || "Group host");
  } else {
    await enterCall(inviteData.callId, inviteData.from, inviteData.fromName || "Caller", false);
  }
}

window.SVCNativeAction = function(action, inviteId) {
  const normalized = String(action || "").toLowerCase();
  if (normalized === "decline") return respondToInvite("decline", inviteId);
  if (normalized === "accept" || normalized === "accept_group" || normalized === "accept_group_call") {
    return respondToInvite("accept", inviteId);
  }
};


function setProfileUI() {
  $("profileName").textContent = myName;
  $("profileSaved").hidden = !myName;
  $("profileEditor").hidden = !!myName;
  $("editNameBtn").hidden = !myName;
}

async function boot() {
  try {
    const credential = await signInAnonymously(auth);
    uid = credential.user.uid;
    const saved = await get(ref(db, `profiles/${uid}/name`));
    if (saved.exists() && String(saved.val()).trim()) {
      myName = String(saved.val()).trim();
      $("displayName").value = myName;
      setProfileUI();
      await publishOnline();
      status(`Welcome back, ${myName}. You are online.`);
    } else {
      const cached = localStorage.getItem("silentVideoDisplayName");
      if (cached) $("displayName").value = cached;
      setProfileUI();
      status("Choose a display name to go online.");
    }
    watchOnline();
    watchInvites();
  } catch (error) {
    status(`Firebase connection error: ${error.message}`);
  }
}

async function publishOnline() {
  if (!uid || !myName) return;
  const presence = ref(db, `onlineUsers/${uid}`);
  await set(presence, { name: myName, online: true, updatedAt: Date.now() });
  await onDisconnect(presence).remove();
}

async function saveName() {
  const name = $("displayName").value.trim().replace(/\s+/g, " ");
  if (!name) return status("Enter your name first.");
  if (!uid) return status("Firebase is still connecting.");
  try {
    await set(ref(db, `profiles/${uid}/name`), name);
    myName = name;
    localStorage.setItem("silentVideoDisplayName", name);
    await publishOnline();
    setProfileUI();
    status(`You are online as ${name}.`);
  } catch (error) { status(`Could not save name: ${error.message}`); }
}

function editName() {
  $("displayName").value = myName;
  $("profileSaved").hidden = true;
  $("profileEditor").hidden = false;
  $("editNameBtn").hidden = true;
  $("displayName").focus();
}

function watchOnline() {
  globalStops.push(onValue(ref(db, "onlineUsers"), snapshot => {
    const people = Object.entries(snapshot.val() || {}).filter(([id, person]) => id !== uid && person?.online && person.name);
    onlinePeople = people;
    $("onlineCount").textContent = people.length;
    $("groupCallBtn").disabled = !myName || !!callId || people.length < 1;
    const list = $("onlineList");
    list.replaceChildren();
    if (!people.length) {
      const note = document.createElement("small");
      note.textContent = "No other people online right now.";
      list.append(note);
      return;
    }
    for (const [id, person] of people) {
      const row = document.createElement("div"); row.className = "person";
      const name = document.createElement("b"); name.textContent = person.name;
      const button = document.createElement("button"); button.textContent = "Video call";
      button.disabled = !myName || !!callId;
      button.onclick = () => invite(id, person.name);
      row.append(name, button); list.append(row);
    }
  }));
}

async function invite(targetId, targetName) {
  if (!myName) return status("Save your name first.");
  if (callId) return status("End your current call first.");
  const id = `${uid}_${targetId}_${Date.now().toString(36)}`;
  const inviteRef = ref(db, `callInvites/${targetId}/${id}`);
  try {
    await set(inviteRef, { from: uid, fromName: myName, callId: id, state: "ringing", createdAt: Date.now() });
    status(`Calling ${targetName}…`);
    let stop;
    stop = onValue(inviteRef, async snapshot => {
      const inviteData = snapshot.val();
      if (!inviteData) return;
      if (inviteData.state === "accepted") {
        stop?.(); inviteWatchers.delete(id);
        await enterCall(id, targetId, targetName, true);
        await remove(inviteRef);
      } else if (inviteData.state === "declined") {
        stop?.(); inviteWatchers.delete(id);
        await remove(inviteRef); status(`${targetName} declined the call.`);
      }
    });
    inviteWatchers.set(id, stop);
    setTimeout(async () => {
      const current = await get(inviteRef);
      if (current.exists() && current.val().state === "ringing") {
        await remove(inviteRef); stop?.(); inviteWatchers.delete(id);
        status(`${targetName} did not answer.`);
      }
    }, 35_000);
  } catch (error) { status(`Call invite failed: ${error.message}`); }
}

function watchInvites() {
  globalStops.push(onChildAdded(ref(db, `callInvites/${uid}`), snapshot => {
    const inviteData = snapshot.val();
    if (!inviteData || inviteData.state !== "ringing" || callId) return;
    showNativeIncoming(snapshot.key, inviteData);
  }));
}

async function startGroupCall() {
  if (!myName || !uid) return status("Save your name and wait until Firebase connects.");
  if (callId) return status("End your current call first.");
  const targets = onlinePeople.slice(0, 5);
  if (!targets.length) return status("No one else is online.");
  if (onlinePeople.length > 5) status("Inviting the first five people. Group limit is six including you.");
  const id = `group_${uid}_${Date.now().toString(36)}`;
  try {
    await update(ref(db, `callSessions/${id}`), {
      state: "active", type: "group", hostUid: uid,
      [`members/${uid}`]: true,
      [`memberInfo/${uid}`]: { name: myName, joinedAt: Date.now() }
    });
    await enterGroupCall(id, true, uid, myName);
    for (const [targetId, person] of targets) {
      const inviteId = `${id}_${targetId}`;
      await set(ref(db, `callInvites/${targetId}/${inviteId}`), {
        from: uid, fromName: myName, callId: id, type: "group", state: "ringing", createdAt: Date.now()
      });
    }
    status(`Group call started. Invited ${targets.length} people; maximum 6 participants total.`);
  } catch (error) {
    status(`Could not start group call: ${error.message}`);
    await leaveCall(false);
  }
}


function createPeerConnection() {
  const pc = new RTCPeerConnection(rtcConfig);
  pc.onicecandidate = event => {
    if (!event.candidate || !callId) return;
    const candidateRef = push(ref(db, `callSessions/${callId}/candidates/${uid}`));
    set(candidateRef, event.candidate.toJSON()).catch(error => status(`ICE signalling error: ${error.message}`));
  };
  pc.ontrack = async event => {
    const remoteVideo = $("remotePreview");
    // Some browsers (notably mobile WebViews) omit event.streams. Build a
    // MediaStream from the received track so the remote video still renders.
    if (event.streams && event.streams[0]) {
      remoteMediaStream = event.streams[0];
    } else {
      if (!remoteMediaStream) remoteMediaStream = new MediaStream();
      if (!remoteMediaStream.getTracks().some(track => track.id === event.track.id)) {
        remoteMediaStream.addTrack(event.track);
      }
    }
    remoteVideo.srcObject = remoteMediaStream;
    remoteVideo.autoplay = true;
    remoteVideo.playsInline = true;
    remoteTrackSeen = true;
    $("remoteTag").textContent = `${peerName} · video received`;
    try { await remoteVideo.play(); }
    catch (error) {
      $("remoteTag").textContent = `${peerName} · tap video to play`;
      console.debug("Remote autoplay was blocked", error);
    }
    event.track.onunmute = () => {
      remoteVideo.play().catch(() => {});
      $("remoteTag").textContent = `${peerName} · live`;
    };
    event.track.onended = () => {
      $("remoteTag").textContent = `${peerName} · video paused`;
    };
  };
  pc.onconnectionstatechange = () => {
    const state = pc.connectionState;
    if (state === "connected") {
      status(`Connected to ${peerName}. Camera on, microphone off.`);
      if (!remoteTrackSeen) $("remoteTag").textContent = `${peerName} · connected, waiting for video`;
    }
    if (state === "connecting") $("remoteTag").textContent = `${peerName} · connecting…`;
    if (state === "disconnected") {
      status("Connection interrupted. Trying to reconnect…");
      $("remoteTag").textContent = `${peerName} · reconnecting…`;
    }
    if (state === "failed") {
      status("Connection failed. Check TURN relay and Firebase signalling settings.");
      $("remoteTag").textContent = `${peerName} · connection failed`;
    }
  };
  pc.oniceconnectionstatechange = () => {
    const ice = pc.iceConnectionState;
    if (ice === "checking") $("remoteTag").textContent = `${peerName} · checking network…`;
    if (ice === "connected" || ice === "completed") {
      if (!remoteTrackSeen) $("remoteTag").textContent = `${peerName} · network connected, waiting for video`;
    }
    if (ice === "failed") {
      $("remoteTag").textContent = `${peerName} · network failed (TURN may be needed)`;
      try { pc.restartIce(); } catch {}
    }
  };
  return pc;
}

async function enterCall(id, otherId, otherName, isCaller) {
  if (callId) return;
  callId = id; peerId = otherId; peerName = otherName; callMode = "direct"; groupHostUid = null; $("groupCallBtn").disabled = true;
  $("singleRemoteBox").hidden = false; $("groupTiles").replaceChildren(); $("fullscreenBtn").disabled = false;
  pendingIceCandidates = []; remoteDescriptionReady = false; previousRtpCounters.clear();
  remoteMediaStream = null; remoteTrackSeen = false;
  $("remotePreview").srcObject = null;
  $("remoteTag").textContent = `${peerName} · starting camera…`;
  $("leaveBtn").disabled = false;
  $("remoteTag").textContent = `${peerName} · connecting`;
  try {
    const initial = QUALITY[2];
    localStream = await requestCameraStream(initial);
    $("localPreview").srcObject = localStream;
    await $("localPreview").play();

    const root = ref(db, `callSessions/${callId}`);
    // Use update on both sides. A root-level set() can erase the other
    // participant's candidates/offer if both devices enter at nearly the same time.
    await update(root, {
      [`members/${uid}`]: true,
      [`members/${peerId}`]: true,
      state: "active",
      [`joinedAt/${uid}`]: Date.now()
    });
    await onDisconnect(ref(db, `callSessions/${callId}/members/${uid}`)).remove();

    peerConnection = createPeerConnection();
    for (const track of localStream.getTracks()) {
      const sender = peerConnection.addTrack(track, localStream);
      if (track.kind === "video") {
        const params = sender.getParameters();
        params.encodings = params.encodings?.length ? params.encodings : [{}];
        params.encodings[0].maxBitrate = initial.bitrate;
        params.encodings[0].maxFramerate = initial.fps;
        params.degradationPreference = "balanced";
        await sender.setParameters(params).catch(() => {});
      }
    }

    const remoteCandidates = ref(db, `callSessions/${callId}/candidates/${peerId}`);
    callStops.push(onChildAdded(remoteCandidates, async snapshot => {
      const candidate = snapshot.val();
      if (!candidate) return;
      if (!remoteDescriptionReady) { pendingIceCandidates.push(candidate); return; }
      try { await peerConnection?.addIceCandidate(new RTCIceCandidate(candidate)); }
      catch (error) { console.warn("ICE candidate could not be added", error); }
    }));
    callStops.push(onValue(ref(db, `callSessions/${callId}/state`), snapshot => {
      if (snapshot.val() === "ended" && callId) leaveCall(false);
    }));

    if (isCaller) {
      const offer = await peerConnection.createOffer();
      await peerConnection.setLocalDescription(offer);
      await set(ref(db, `callSessions/${callId}/offer`), { type: offer.type, sdp: offer.sdp });
      callStops.push(onValue(ref(db, `callSessions/${callId}/answer`), async snapshot => {
        const answer = snapshot.val();
        if (answer && peerConnection?.signalingState === "have-local-offer") {
          await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
          remoteDescriptionReady = true;
          for (const candidate of pendingIceCandidates.splice(0)) {
            try { await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); } catch {}
          }
        }
      }));
    } else {
      callStops.push(onValue(ref(db, `callSessions/${callId}/offer`), async snapshot => {
        const offer = snapshot.val();
        if (offer && peerConnection?.signalingState === "stable") {
          await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
          remoteDescriptionReady = true;
          for (const candidate of pendingIceCandidates.splice(0)) {
            try { await peerConnection.addIceCandidate(new RTCIceCandidate(candidate)); } catch {}
          }
          const answer = await peerConnection.createAnswer();
          await peerConnection.setLocalDescription(answer);
          await set(ref(db, `callSessions/${callId}/answer`), { type: answer.type, sdp: answer.sdp });
        }
      }));
    }

    qualityIndex = 2;
    await applyQuality(qualityIndex, true);
    qualityTimer = setInterval(monitorConnection, 4000);
    status(`Calling ${peerName}…`);
  } catch (error) {
    const message = error.message || "Unknown camera/call error";
    await leaveCall(false);
    status(`Camera/call error: ${message}`);
  }
}


function pairKey(a, b) { return [a, b].sort().join("__"); }
function addGroupTile(remoteUid, remoteName, stream) {
  let tile = document.getElementById(`group_${remoteUid}`);
  if (!tile) {
    tile = document.createElement("div"); tile.className = "videoBox"; tile.id = `group_${remoteUid}`;
    const video = document.createElement("video"); video.autoplay = true; video.playsInline = true;
    const label = document.createElement("span"); label.textContent = remoteName || "Participant";
    tile.append(video, label); $("groupTiles").append(tile);
  }
  const video = tile.querySelector("video");
  if (video.srcObject !== stream) video.srcObject = stream;
  video.play().catch(() => {});
}
function removeGroupTile(remoteUid) {
  document.getElementById(`group_${remoteUid}`)?.remove();
}
async function enterGroupCall(id, isHost, hostUid, hostName) {
  if (callId) return;
  callId = id; callMode = "group"; groupHostUid = hostUid || null; peerId = null; $("groupCallBtn").disabled = true;
  peerName = "Group call"; groupPeers.clear(); groupPeerStops.clear(); groupPendingIce.clear(); groupRemoteReady.clear();
  $("singleRemoteBox").hidden = true; $("groupTiles").replaceChildren();
  $("leaveBtn").disabled = false; $("fullscreenBtn").disabled = false;
  status("Starting group video call…");
  try {
    const initial = QUALITY[1];
    localStream = await requestCameraStream(initial);
    $("localPreview").srcObject = localStream;
    await $("localPreview").play();
    const root = ref(db, `callSessions/${id}`);
    await update(root, {
      state: "active", type: "group",
      [`members/${uid}`]: true,
      [`memberInfo/${uid}`]: { name: myName, joinedAt: Date.now() }
    });
    await onDisconnect(ref(db, `callSessions/${id}/members/${uid}`)).remove();
    callStops.push(onValue(ref(db, `callSessions/${id}/members`), async snap => {
      const members = snap.val() || {};
      const joined = Object.entries(members).filter(([memberId, active]) => memberId !== uid && active === true);
      if (Object.keys(members).filter(k => members[k] === true).length > 6) {
        status("Group limit reached: only 6 participants are allowed.");
      }
      for (const [remoteUid] of joined) {
        if (groupPeers.has(remoteUid)) continue;
        const infoSnap = await get(ref(db, `callSessions/${id}/memberInfo/${remoteUid}`));
        const remoteName = infoSnap.val()?.name || "Participant";
        await createGroupPeer(remoteUid, remoteName, uid.localeCompare(remoteUid) < 0);
      }
      for (const remoteUid of [...groupPeers.keys()]) {
        if (!members[remoteUid]) {
          const stop = groupPeerStops.get(remoteUid); if (stop) stop();
          groupPeerStops.delete(remoteUid);
          groupPeers.get(remoteUid)?.close(); groupPeers.delete(remoteUid);
          groupRemoteReady.delete(remoteUid); groupPendingIce.delete(remoteUid);
          removeGroupTile(remoteUid);
        }
      }
      status(`Group call · ${Object.values(members).filter(Boolean).length}/6 participants`);
    }));
    callStops.push(onValue(ref(db, `callSessions/${id}/state`), snap => {
      if (snap.val() === "ended" && callId) leaveCall(false);
    }));
    qualityIndex = 1;
    qualityTimer = setInterval(monitorConnection, 5000);
    status(isHost ? "Group call started. Waiting for participants…" : `Joining ${hostName}'s group call…`);
  } catch (error) {
    const message = error.message || "Unknown camera error";
    await leaveCall(false);
    status(`Group call error: ${message}`);
  }
}

async function createGroupPeer(remoteUid, remoteName, shouldOffer) {
  if (groupPeers.has(remoteUid) || !callId || callMode !== "group") return;
  const roomId = callId, key = pairKey(uid, remoteUid);
  const base = `callSessions/${roomId}/peers/${key}`;
  const pc = new RTCPeerConnection(rtcConfig);
  groupPeers.set(remoteUid, pc);
  groupPendingIce.set(remoteUid, []);
  for (const track of localStream.getTracks()) pc.addTrack(track, localStream);
  pc.onicecandidate = event => {
    if (!event.candidate) return;
    set(push(ref(db, `${base}/candidates/${uid}`)), event.candidate.toJSON()).catch(err => console.warn("Group ICE write failed", err));
  };
  pc.ontrack = event => {
    let stream = event.streams?.[0];
    if (!stream) {
      stream = new MediaStream();
      if (event.track) stream.addTrack(event.track);
    }
    addGroupTile(remoteUid, remoteName, stream);
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") status(`Connection to ${remoteName} failed. A TURN relay may be required.`);
  };
  let stopOffer = null, stopAnswer = null;
  const flushIce = async () => {
    groupRemoteReady.add(remoteUid);
    for (const candidate of groupPendingIce.get(remoteUid).splice(0)) {
      try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch (err) { console.debug("Group ICE candidate skipped", err); }
    }
  };
  const stopCandidates = onChildAdded(ref(db, `${base}/candidates/${remoteUid}`), async snap => {
    const candidate = snap.val(); if (!candidate) return;
    if (!groupRemoteReady.has(remoteUid)) groupPendingIce.get(remoteUid).push(candidate);
    else try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch (err) { console.debug("Group ICE candidate skipped", err); }
  });
  if (shouldOffer) {
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    await set(ref(db, `${base}/offer`), { type: offer.type, sdp: offer.sdp, from: uid });
    stopAnswer = onValue(ref(db, `${base}/answer`), async snap => {
      const answer = snap.val();
      if (answer && answer.from === remoteUid && pc.signalingState === "have-local-offer") {
        await pc.setRemoteDescription(new RTCSessionDescription(answer)); await flushIce();
      }
    });
  } else {
    stopOffer = onValue(ref(db, `${base}/offer`), async snap => {
      const offer = snap.val();
      if (offer && offer.from === remoteUid && pc.signalingState === "stable") {
        await pc.setRemoteDescription(new RTCSessionDescription(offer)); await flushIce();
        const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
        await set(ref(db, `${base}/answer`), { type: answer.type, sdp: answer.sdp, from: uid });
      }
    });
  }
  groupPeerStops.set(remoteUid, () => { stopCandidates(); stopOffer?.(); stopAnswer?.(); });
}

function toggleFullscreen() {
  const stage = $("callStage");
  const active = stage.classList.toggle("fullscreenStage");
  $("fullscreenBtn").textContent = active ? "Exit fullscreen" : "Fullscreen";
  if (active && stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
  else if (!active && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

async function applyQuality(index, force = false) {
  if (!localStream || applyingQuality) return;
  if (!force && index === qualityIndex) return;
  applyingQuality = true;
  try {
    const preset = QUALITY[index];
    const track = localStream.getVideoTracks()[0];
    await track.applyConstraints({
      width: { ideal: preset.w }, height: { ideal: preset.h },
      frameRate: { ideal: preset.fps, max: preset.fps }
    });
    const senders = [...(peerConnection?.getSenders() || []), ...[...groupPeers.values()].flatMap(pc => pc.getSenders())].filter(item => item.track?.kind === "video");
    for (const sender of senders) {
      const params = sender.getParameters();
      params.encodings = params.encodings?.length ? params.encodings : [{}];
      params.encodings[0].maxBitrate = preset.bitrate;
      params.encodings[0].maxFramerate = preset.fps;
      params.degradationPreference = "balanced";
      await sender.setParameters(params).catch(() => {});
    }
    qualityIndex = index;
    const settings = track.getSettings();
    $("qualityInfo").textContent = `${preset.label} · actual ${settings.width || "?"}×${settings.height || "?"} · ${settings.frameRate || "?"} FPS`;
  } catch (error) {
    console.warn("Adaptive quality change failed", error);
  } finally { applyingQuality = false; }
}

async function monitorConnection() {
  const pc = peerConnection;
  if (!pc || pc.connectionState === "closed") return;

  let rttMs = null;
  let lossPercent = null;
  let available = null;
  try {
    const stats = await pc.getStats();
    const reports = [];
    stats.forEach(report => reports.push(report));

    // The selected pair is exposed through transport.selectedCandidatePairId
    // in modern browsers. Older browsers may expose selected/nominated flags.
    let selectedPair = null;
    for (const report of reports) {
      if (report.type === "transport" && report.selectedCandidatePairId) {
        selectedPair = stats.get(report.selectedCandidatePairId) || null;
        if (selectedPair) break;
      }
    }
    if (!selectedPair) {
      selectedPair = reports.find(report => report.type === "candidate-pair" &&
        (report.selected === true || (report.state === "succeeded" && report.nominated === true))) || null;
    }
    if (selectedPair) {
      if (Number.isFinite(selectedPair.currentRoundTripTime)) {
        rttMs = selectedPair.currentRoundTripTime * 1000;
      }
      if (Number.isFinite(selectedPair.availableOutgoingBitrate)) {
        available = selectedPair.availableOutgoingBitrate;
      }
    }

    // Prefer the receiver's remote-inbound RTP report for video loss.
    // Use counter deltas, not lifetime totals, so the percentage reflects
    // current network behaviour. A first sample is deliberately "measuring".
    const inbound = reports.filter(report => report.type === "remote-inbound-rtp" &&
      (report.kind === "video" || report.mediaType === "video"));
    if (inbound.length) {
      let receivedDelta = 0, lostDelta = 0, hasDelta = false;
      for (const report of inbound) {
        if (!Number.isFinite(report.packetsReceived) || !Number.isFinite(report.packetsLost)) continue;
        const key = report.id;
        const previous = previousRtpCounters.get(key);
        previousRtpCounters.set(key, {
          received: report.packetsReceived,
          lost: report.packetsLost
        });
        if (previous) {
          const received = Math.max(0, report.packetsReceived - previous.received);
          const lost = Math.max(0, report.packetsLost - previous.lost);
          receivedDelta += received;
          lostDelta += lost;
          hasDelta = true;
        }
        if (rttMs === null && Number.isFinite(report.roundTripTime)) {
          rttMs = report.roundTripTime * 1000;
        }
      }
      if (hasDelta && receivedDelta + lostDelta > 0) {
        lossPercent = (lostDelta / (receivedDelta + lostDelta)) * 100;
      } else if (hasDelta) {
        lossPercent = 0;
      }
    }
  } catch (error) {
    console.debug("WebRTC network stats not available yet", error);
  }

  // Browser network estimates are supplementary; they are not universally supported.
  const net = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const downlink = Number(net?.downlink) || null;
  let next = qualityIndex;
  const measuredLoss = lossPercent !== null;
  if ((rttMs !== null && rttMs > 550) || (measuredLoss && lossPercent > 12) ||
      (downlink !== null && downlink < 0.8) || (available !== null && available < 300_000)) next = 0;
  else if ((rttMs !== null && rttMs > 300) || (measuredLoss && lossPercent > 7) ||
      (downlink !== null && downlink < 2) || (available !== null && available < 650_000)) next = 1;
  else if (rttMs !== null && rttMs < 100 && (!measuredLoss || lossPercent < 2.5) &&
      ((downlink !== null && downlink >= 8) || (available !== null && available > 2_000_000))) next = 3;
  else if (rttMs !== null || downlink !== null || available !== null) next = 2;

  const now = Date.now();
  if (next !== qualityIndex && now - lastQualityChange > 12_000) {
    lastQualityChange = now;
    await applyQuality(next);
  }

  const rttText = rttMs === null ? "measuring RTT" : `${Math.round(rttMs)} ms RTT`;
  const lossText = lossPercent === null ? "measuring packet loss" : `${lossPercent.toFixed(1)}% packet loss`;
  $("networkInfo").textContent = `Network: ${rttText} · ${lossText}`;
}
async function leaveCall(notifyPeer = true) {
  const oldCallId = callId;
  if (qualityTimer) clearInterval(qualityTimer);
  qualityTimer = null;
  stopAll(callStops);
  if (notifyPeer && oldCallId && uid) {
    try {
      if (callMode === "group" && groupHostUid !== uid) {
        await remove(ref(db, `callSessions/${oldCallId}/members/${uid}`));
      } else {
        await update(ref(db, `callSessions/${oldCallId}`), { state: "ended", endedBy: uid, endedAt: Date.now() });
      }
    } catch {}
  }
  if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.close();
  }
  for (const [remoteUid, pc] of groupPeers) {
    try { groupPeerStops.get(remoteUid)?.(); pc.close(); } catch {}
    removeGroupTile(remoteUid);
  }
  groupPeers.clear(); groupPeerStops.clear(); groupPendingIce.clear(); groupRemoteReady.clear();
  peerConnection = null;
  if (localStream) localStream.getTracks().forEach(track => track.stop());
  localStream = null;
  $("localPreview").srcObject = null;
  $("remotePreview").srcObject = null;
  remoteMediaStream = null; remoteTrackSeen = false;
  $("remoteTag").textContent = "Remote · waiting";
  if (oldCallId && uid) {
    try { await remove(ref(db, `callSessions/${oldCallId}/members/${uid}`)); } catch {}
  }
  callId = null; peerId = null; peerName = ""; callMode = "direct"; groupHostUid = null; $("groupCallBtn").disabled = !myName || onlinePeople.length < 1;
  $("singleRemoteBox").hidden = false; $("groupTiles").replaceChildren(); $("fullscreenBtn").disabled = true; $("callStage").classList.remove("fullscreenStage"); $("fullscreenBtn").textContent = "Fullscreen";
  pendingIceCandidates = []; remoteDescriptionReady = false; previousRtpCounters.clear();
  $("leaveBtn").disabled = true;
  $("qualityInfo").textContent = "Adaptive video quality: waiting for a call";
  $("networkInfo").textContent = "Network: waiting";
  status("Call ended. You remain online.");
}

$("saveNameBtn").onclick = saveName;
$("editNameBtn").onclick = editName;
$("leaveBtn").onclick = () => leaveCall(true);
$("groupCallBtn").onclick = startGroupCall;
$("fullscreenBtn").onclick = toggleFullscreen;
$("acceptIncomingBtn").onclick = () => respondToInvite("accept");
$("declineIncomingBtn").onclick = () => respondToInvite("decline");
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && $("callStage").classList.contains("fullscreenStage")) { $("callStage").classList.remove("fullscreenStage"); $("fullscreenBtn").textContent = "Fullscreen"; } });
$("displayName").addEventListener("keydown", event => { if (event.key === "Enter") saveName(); });
window.addEventListener("beforeunload", () => {
  if (qualityTimer) clearInterval(qualityTimer);
  if (localStream) localStream.getTracks().forEach(track => track.stop());
  if (peerConnection) peerConnection.close();
});
boot();
