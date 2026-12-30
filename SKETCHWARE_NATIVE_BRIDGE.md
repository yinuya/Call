# Sketchware Pro native bridge — copy/paste contract

The website calls a JavaScript interface named `AndroidCall` with these signatures:

```java
@JavascriptInterface
public void notifyIncomingCall(String caller, String callId,
                               String inviteId, String callType) {
    // Create native incoming-call notification.
    // Actions: Accept, Decline.
    // Store inviteId in each action Intent.
}

@JavascriptInterface
public void notifyIncomingGroupCall(String caller, String callId,
                                    String inviteId) {
    // Create native group-call notification.
    // Actions: Accept group call, Decline.
    // Store inviteId in each action Intent.
}
```

Register before `loadUrl`:

```java
webView.getSettings().setJavaScriptEnabled(true);
webView.addJavascriptInterface(new AndroidCallBridge(), "AndroidCall");
```

After the user taps an action and the page is ready, dispatch one of these calls (replace the placeholder with the exact invite key and escape it safely):

```java
webView.evaluateJavascript("window.SVCNativeAction('accept', 'INVITE_ID')", null);
webView.evaluateJavascript("window.SVCNativeAction('decline', 'INVITE_ID')", null);
webView.evaluateJavascript("window.SVCNativeAction('accept_group', 'INVITE_ID')", null);
```

Do not invoke JavaScript with unescaped caller-provided text. The only value required for routing is the Firebase invite key.

**Background delivery:** these methods display notifications only after the website has detected an invitation. A closed/suspended WebView needs FCM plus a trusted sender backend and a native FirebaseMessagingService; the website bundle does not pretend to supply that backend.
