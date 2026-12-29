# Silent Video Connect — Firebase Realtime Database

## What changed
- Users enter a display name and save it to Firebase.
- Saved users appear in a live **People online** list.
- No room ID is needed.
- Press **Join** beside an online person to send an invitation.
- The other person accepts or declines.
- On acceptance, both clients use a private call session ID.
- Silent video only; the microphone is never requested.
- 24 rotating Base64 JPEG slots (`Main1/f01` through `Main1/f24`).

## Firebase setup
1. Use the Firebase project configured in `app.js`.
2. Firebase Console → Authentication → Sign-in method → enable **Anonymous**.
3. Create/enable Realtime Database.
4. Publish `database.rules.json` as the Realtime Database rules.
5. Host the files on HTTPS (or localhost for testing).
6. Open the site on two devices, save a name on each, then press Join next to the other person.

## Database paths
- `profiles/{uid}/name` — saved display name
- `onlineUsers/{uid}` — online name and status
- `callInvites/{targetUid}/{inviteId}` — incoming call invitation
- `callSessions/{callId}/participants/{uid}/Main1/f01...f24` — video frames

## Notes and limitations
This is a lightweight demonstration, not a production calling service. Firebase RTDB is not designed to transport continuous video; Base64 adds overhead and may incur substantial bandwidth, write, and billing costs. For production, use WebRTC for video and Firebase only for signaling. Add stricter room/invite authorization and abuse controls before public deployment. Presence cleanup uses `onDisconnect`; browser close/network-loss timing depends on Firebase connection detection.
