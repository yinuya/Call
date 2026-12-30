# Silent Video Connect

A camera-only Firebase Realtime Database video-call prototype. It has name-based online presence, join invitations, editable saved display names, and adaptive camera quality.

## Features
- Saves the display name to Firebase and restores it on the next visit; a local browser copy is used to prefill the editor.
- Automatically publishes online presence after the name is saved or restored.
- Edit the display name at any time.
- Live online list and invite/accept/decline flow; no room code.
- Never requests microphone access (`audio: false`).
- Adapts camera resolution, JPEG quality, and send frame rate using browser network estimates and observed Firebase write latency. Target presets range from 160×120 at 8 FPS to 640×480 at 24 FPS.
- Uses centered cover-cropping for the transmitted image and `object-fit: cover` for local and remote display, preventing stretched video.
- Keeps online/invitation listeners active when a call ends.

## Setup
1. Enable **Authentication → Sign-in method → Anonymous** in Firebase.
2. Create/enable a Realtime Database and apply `database.rules.json` as a starting point. Review and tighten the rules before public deployment.
3. Serve this folder over HTTPS (or localhost). Camera access generally does not work on ordinary HTTP origins.
4. Open the site in two browsers/devices, save a name in each, and use Join.

## Important limitations
This prototype stores JPEG Base64 frames in Realtime Database. The 24 FPS value is a maximum target, not a guarantee. Firebase write throughput, mobile hardware, browser support for network estimates, and connection quality can reduce actual frame rate. Frequent Base64 writes can be expensive and are not a production video transport. For dependable real-time video, use WebRTC for media and Firebase only for signaling/presence.

The Firebase web config is client-side configuration, not a secret. Database security rules are essential; do not expose unrestricted write access.
