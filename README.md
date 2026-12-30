# Silent Video Connect — WebRTC edition

A camera-only, peer-to-peer video-call website. Firebase Realtime Database is used for anonymous sign-in, saved display names, online presence, invitations and WebRTC signalling. Video frames are **not** uploaded to Firebase as Base64 images.

## Features
- Saves a display name to Firebase and automatically restores it and publishes online presence on the next visit.
- Edit the saved display name at any time.
- Live online list and call invitation/accept/decline flow; no room code.
- WebRTC peer-to-peer video with camera only. The app never requests microphone access (`audio: false`).
- Adaptive camera resolution, frame rate and sender bitrate using WebRTC connection statistics and browser network estimates.
- Quality profiles from 320×240/15 FPS to 1280×720/30 FPS. Actual quality is negotiated by the browser and hardware.
- Responsive video elements use `object-fit: cover`; local preview is mirrored without stretching.
- Firebase handles signalling only; media flows through WebRTC.

## Firebase setup
1. In Firebase Console, enable **Authentication → Sign-in method → Anonymous**.
2. Create/enable Realtime Database and publish `database.rules.json`.
3. Serve this folder on HTTPS (or localhost). Camera APIs are not available on ordinary insecure HTTP origins.
4. Open the site on two devices/browsers, enter a name on each, then press **Video call** next to the other person.

## TURN server (important)
The app currently includes public STUN servers. STUN can establish direct peer-to-peer connections, but it cannot relay media when both networks prevent direct connectivity. For dependable connectivity across carrier NATs, office/school Wi-Fi and restrictive firewalls, configure a TURN service and add its `urls`, `username`, and `credential` to `rtcConfig.iceServers` in `app.js`. Use a reputable managed TURN provider or your own properly secured coturn deployment. Never publish permanent TURN credentials in a public repository; use short-lived credentials from a backend.

## Quality expectations
This is a WebRTC implementation and is substantially more suitable for real-time calls than repeatedly writing Base64 frames to Realtime Database. It cannot guarantee WhatsApp quality: that depends on both devices, upload/download bandwidth, latency, packet loss, camera hardware, browser implementation and TURN availability. 720p/30 FPS is a target profile, not a guarantee. The app automatically lowers resolution, frame rate and bitrate when the connection degrades.

## Security notes
- The supplied Firebase web config is client-side project configuration, not a database password. Restrict the API key where appropriate and keep database rules enabled.
- Review the RTDB rules before public deployment. These rules are a practical starting point for the included data model, not a complete abuse-prevention system.
- Anonymous accounts can be recreated. For a public service, add rate limiting, abuse reporting, account lifecycle controls and server-issued TURN credentials.
- Firebase signalling data is not end-to-end identity verification. Only accept calls from people you recognize.
