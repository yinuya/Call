# Silent Video Connect — WebView-ready website update

This edition removes all Chrome/PWA installation UI and all browser notification APIs. It is intended to be hosted over HTTPS and loaded inside a Sketchware Pro Android WebView. Android owns notifications through the `AndroidCall` JavaScript bridge.

## Included website features

- Firebase anonymous sign-in, display names and online presence.
- Existing one-to-one camera-only WebRTC calling (microphone is never requested).
- Native Android notification bridge hooks for incoming direct and group invitations.
- In-page Accept and Decline fallback controls when the site is opened in an ordinary browser.
- Group call invitations to up to five other online people (six participants total including the host).
- WebRTC mesh signalling with a separate peer connection for each remote participant.
- Responsive participant tiles and a fullscreen call stage with an Exit fullscreen control.
- No Chrome install-shortcut button, PWA prompt, web manifest, service worker, browser notification permission request, or browser Notification API usage.

## Firebase setup

1. In Firebase Console, enable **Authentication → Sign-in method → Anonymous**.
2. Create/enable Realtime Database and publish `database.rules.json`.
3. Host this folder on HTTPS (or localhost). Camera access requires a secure origin.
4. Open the hosted page in the Android WebView or in two or more browsers.
5. Enter a display name on each device. Use **Video call** for one-to-one calls or **Call online group** to invite up to five people.

The Firebase configuration already present in `app.js` is retained from the supplied project. Review API-key restrictions and database rules before public deployment.

## Sketchware Pro Android bridge contract

Register a JavaScript interface named **`AndroidCall`** before loading the page. The website calls one of these methods when an incoming invitation arrives:

```java
@JavascriptInterface
public void notifyIncomingCall(String caller, String callId,
                               String inviteId, String callType) {
    // Show Android NotificationCompat notification.
    // Add Accept and Decline actions.
}

@JavascriptInterface
public void notifyIncomingGroupCall(String caller, String callId,
                                    String inviteId) {
    // Show Android NotificationCompat notification.
    // Add Accept group call and Decline actions.
}
```

When a user taps a native notification action, the Android activity must open/focus the WebView and, after the page has loaded, invoke:

```java
webView.evaluateJavascript(
    "window.SVCNativeAction('accept', 'INVITE_ID')", null);
```

For decline:

```java
webView.evaluateJavascript(
    "window.SVCNativeAction('decline', 'INVITE_ID')", null);
```

For the group notification's Accept group call action:

```java
webView.evaluateJavascript(
    "window.SVCNativeAction('accept_group', 'INVITE_ID')", null);
```

Replace `INVITE_ID` with the exact invite key received by the Java bridge. Safely escape it before inserting it into JavaScript; do not concatenate untrusted caller text into executable JavaScript. The JavaScript callback updates the Firebase invitation state and joins the correct call.

The Android notification must store `inviteId` as an Intent extra so the action can route the right invitation. Use immutable PendingIntents with unique request codes or distinct data URIs. Request `POST_NOTIFICATIONS` at runtime on Android 13+.

## Important background-call limitation

The JavaScript bridge only works while the WebView process and page are available. It does not independently wake a closed app. Reliable incoming calls while the app is closed or the WebView is suspended require Firebase Cloud Messaging, a trusted server/Cloud Function to send push messages, and Android notification handling in the native FCM service. Do not treat the WebView bridge alone as background push delivery.

## Group call behaviour and limits

- One local participant plus at most five remote participants.
- The host invites the first five currently-online people shown by Firebase.
- Each pair of participants negotiates a separate WebRTC peer connection using Firebase Realtime Database signalling.
- A participant leaving removes their membership and peer connections. The host ending the call ends the group session.
- This is a peer-to-peer mesh. Upload and download usage grows with participant count; a TURN service may be required on carrier NATs or restrictive networks. For larger or production-grade calls, use an SFU service rather than mesh.

## Camera and audio

The website deliberately requests `audio: false`; it does not request microphone access. The Android host should grant WebView camera permission only after Android camera runtime permission is granted and only for the trusted hosted origin.

## Testing checklist

1. Test one-to-one calling on two physical Android devices.
2. Test group calling on three, then six devices or browser instances.
3. Test Accept, Decline and Accept group call notification actions with the WebView already open.
4. Test fullscreen and Exit fullscreen on a small screen.
5. Test over mobile data and Wi-Fi. Add authenticated, short-lived TURN credentials for reliable cross-network calling.
6. Test Android background/terminated-app notifications only after FCM backend and native FCM service are configured.

This package is an updated source implementation, not a claim of device-tested production readiness. Validate the Firebase rules, WebRTC connectivity and native notification bridge on your target Sketchware Pro build.
