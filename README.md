# Silent Video Connect

- Enter a name and save it to Firebase.
- Online names appear automatically.
- No room code: select Join beside a person.
- The recipient can accept or decline.
- Silent camera stream, no microphone permission.
- 24 rotating Base64 JPEG frame slots: Main1/f01–f24.

## Quality profile
- 320 × 240 resolution
- JPEG quality 0.48
- Target 24 FPS (device and network dependent)
- 24 rotating frame slots

## Setup
1. Enable Firebase Authentication → Anonymous.
2. Enable Realtime Database.
3. Publish `database.rules.json` as your database rules.
4. Host the files over HTTPS.
5. Open on two devices, save names, then use Join.

## Important
The 24 FPS setting is a target, not a guarantee. Firebase Realtime Database may not sustain this update rate reliably, especially on slower networks or devices.
This is a demonstration. Firebase RTDB is not a video transport service; Base64 frames create substantial writes, bandwidth, latency and possible billing. WebRTC is recommended for production video calls. The included rules are a starting point and should be hardened before public deployment.
