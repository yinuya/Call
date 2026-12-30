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
let globalStops = [], callStops = [], qualityTimer = null, inviteWatchers = new Map();
let applyingQuality = false, lastQualityChange = 0, pendingIceCandidates = [], remoteDescriptionReady = false;
let previousRtpCounters = new Map();
let remoteMediaStream = null;
let remoteTrackSeen = false;
const status = message => { $("status").textContent = message; };
const sessionRef = () => ref(db, `callSessions/${callId}`);
const stopAll = list => { for (const stop of list.splice(0)) { try { stop(); } catch {} } };

let installPrompt = null;
let serviceWorkerRegistration = null;
function notify(title, body, tag = "silent-video") {
  if (Notification.permission !== "granted") return;
  const options = { body, icon: "./icon.svg", badge: "./icon.svg", tag, renotify: true, data: { url: "./" } };
  if (serviceWorkerRegistration?.showNotification) {
    serviceWorkerRegistration.showNotification(title, options).catch(() => {
      try { new Notification(title, options); } catch {}
    });
  } else {
    try { new Notification(title, options); } catch {}
  }
}
async function setupPWA() {
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    try { serviceWorkerRegistration = await navigator.serviceWorker.register("./sw.js"); }
    catch (error) { console.warn("Service worker registration failed", error); }
  }
}
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("installBtn").hidden = false;
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  $("installBtn").hidden = true;
  $("appHint").textContent = "Silent Video Connect is installed.";
});
$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) {
    status("In Chrome, open ⋮ menu → Add to Home screen or Install app.");
    return;
  }
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
});
$("notifyBtn").addEventListener("click", async () => {
  if (!("Notification" in window)) return status("This browser does not support notifications.");
  const permission = await Notification.requestPermission();
  $("notifyBtn").textContent = permission === "granted" ? "Notifications enabled" : "Enable notifications";
  status(permission === "granted" ? "Call notifications enabled." : "Notification permission was not granted.");
});
setupPWA();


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
    $("onlineCount").textContent = people.length;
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
        notify("Call accepted", `${targetName} accepted your video call.`, `accepted-${id}`);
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
  globalStops.push(onChildAdded(ref(db, `callInvites/${uid}`), async snapshot => {
    const inviteData = snapshot.val();
    if (!inviteData || inviteData.state !== "ringing" || callId) return;
    notify("Incoming video call", `${inviteData.fromName || "Someone"} is calling you. Open Silent Video Connect to answer.`, `incoming-${snapshot.key}`);
    const accepted = window.confirm(`${inviteData.fromName || "Someone"} is calling. Accept the silent video call?`);
    const inviteRef = ref(db, `callInvites/${uid}/${snapshot.key}`);
    if (accepted) {
      await update(inviteRef, { state: "accepted", acceptedAt: Date.now() });
      notify("Call accepted", `You accepted ${inviteData.fromName || "the caller"}'s call.`, `accepted-${snapshot.key}`);
      await enterCall(inviteData.callId, inviteData.from, inviteData.fromName || "Caller", false);
    } else {
      await update(inviteRef, { state: "declined", declinedAt: Date.now() });
      notify("Call declined", `You declined ${inviteData.fromName || "the caller"}'s call.`, `declined-${snapshot.key}`);
    }
  }));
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
      notify("Video call connected", `You are now connected to ${peerName}.`, `connected-${callId}`);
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
  callId = id; peerId = otherId; peerName = otherName;
  pendingIceCandidates = []; remoteDescriptionReady = false; previousRtpCounters.clear();
  remoteMediaStream = null; remoteTrackSeen = false;
  $("remotePreview").srcObject = null;
  $("remoteTag").textContent = `${peerName} · starting camera…`;
  $("leaveBtn").disabled = false;
  $("remoteTag").textContent = `${peerName} · connecting`;
  try {
    const initial = QUALITY[2];
    localStream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: initial.w }, height: { ideal: initial.h },
        frameRate: { ideal: initial.fps, max: 30 }, facingMode: "user"
      },
      audio: false
    });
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
    status(`Camera/call error: ${error.message}`);
    await leaveCall(true);
  }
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
    const sender = peerConnection?.getSenders().find(item => item.track?.kind === "video");
    if (sender) {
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
    try { await update(ref(db, `callSessions/${oldCallId}`), { state: "ended", endedBy: uid, endedAt: Date.now() }); }
    catch {}
  }
  if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.close();
  }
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
  callId = null; peerId = null; peerName = "";
  pendingIceCandidates = []; remoteDescriptionReady = false; previousRtpCounters.clear();
  $("leaveBtn").disabled = true;
  $("qualityInfo").textContent = "Adaptive video quality: waiting for a call";
  $("networkInfo").textContent = "Network: waiting";
  status("Call ended. You remain online.");
  notify("Call ended", "Your video call has ended.", `ended-${oldCallId || Date.now()}`);
}

$("saveNameBtn").onclick = saveName;
$("editNameBtn").onclick = editName;
$("leaveBtn").onclick = () => leaveCall(true);
$("displayName").addEventListener("keydown", event => { if (event.key === "Enter") saveName(); });
window.addEventListener("beforeunload", () => {
  if (qualityTimer) clearInterval(qualityTimer);
  if (localStream) localStream.getTracks().forEach(track => track.stop());
  if (peerConnection) peerConnection.close();
});
boot();
