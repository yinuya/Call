# Sketchware Pro steps (untested)

## Firebase console
1. Authentication: enable **Google**, disable Anonymous if nothing else uses it.
2. Authentication > Settings > Authorized domains: add your website's host.
3. Realtime Database > Rules: merge `database.rules.json`. Keep rules your other data needs, and remove the old `rooms` rules.
4. Project settings: add an **Android app** with your Sketchware package name and your signing key's SHA-1.
5. Copy the **Web client ID** from the Google sign-in provider settings.

## Website
Upload `index.html`, `css/` and `js/` to HTTPS hosting.

## Sketchware
- WebView `webview1`, match_parent.
- Permissions: `INTERNET`, `CAMERA`, `POST_NOTIFICATIONS`, `USE_FULL_SCREEN_INTENT`. No microphone.
- Local Library Manager: add `com.google.android.gms:play-services-auth:21.3.0` with its dependencies (Google's older sign-in API, now deprecated).
- One "add source directly" block, the only and last block in onCreate. Edit `HOST` and `CLIENT_ID`. The last method has no closing `}` on purpose.

```java
final String HOST = "YOUR-SITE.web.app";
webview1.getSettings().setJavaScriptEnabled(true);
webview1.getSettings().setDomStorageEnabled(true);
webview1.getSettings().setMediaPlaybackRequiresUserGesture(false);
webview1.setWebViewClient(new android.webkit.WebViewClient() {
  @Override public boolean shouldOverrideUrlLoading(android.webkit.WebView v, String url) {
    return !HOST.equals(android.net.Uri.parse(url).getHost());
  }
  @Override public void onReceivedError(android.webkit.WebView v, int c, String d, String url) {
    android.util.Log.e("SVC", c + " " + d);
    android.widget.Toast.makeText(MainActivity.this, d, 1).show();
  }
});
webview1.setWebChromeClient(new android.webkit.WebChromeClient() {
  @Override public void onPermissionRequest(final android.webkit.PermissionRequest r) {
    runOnUiThread(new Runnable() { public void run() {
      String video = android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE;
      if (HOST.equals(r.getOrigin().getHost()) && granted(android.Manifest.permission.CAMERA)
          && java.util.Arrays.asList(r.getResources()).contains(video)) r.grant(new String[]{video});
      else r.deny();
    } });
  }
});
webview1.addJavascriptInterface(new Object() {
  @android.webkit.JavascriptInterface public void googleSignIn() {
    runOnUiThread(new Runnable() { public void run() {
      startActivityForResult(google().getSignInIntent(), 9);
    } });
  }
  @android.webkit.JavascriptInterface public void googleSignOut() { google().signOut(); }
  @android.webkit.JavascriptInterface public void incoming(final String name, final String kind) {
    runOnUiThread(new Runnable() { public void run() { showCall(name, kind); } });
  }
  @android.webkit.JavascriptInterface public void clear() {
    ((android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(7);
  }
  @android.webkit.JavascriptInterface public void screen(final boolean on) {
    runOnUiThread(new Runnable() { public void run() { wake(on); } });
  }
}, "Android");
if (android.os.Build.VERSION.SDK_INT >= 23) {
  java.util.ArrayList<String> need = new java.util.ArrayList<String>();
  if (!granted(android.Manifest.permission.CAMERA)) need.add(android.Manifest.permission.CAMERA);
  if (android.os.Build.VERSION.SDK_INT >= 33 && !granted("android.permission.POST_NOTIFICATIONS"))
    need.add("android.permission.POST_NOTIFICATIONS");
  if (!need.isEmpty()) requestPermissions(need.toArray(new String[0]), 1);
}
webview1.loadUrl("https://" + HOST + "/");
}

private boolean granted(String p) {
  return android.os.Build.VERSION.SDK_INT < 23 || checkSelfPermission(p) == 0;
}

private com.google.android.gms.auth.api.signin.GoogleSignInClient google() {
  final String CLIENT_ID = "YOUR-WEB-CLIENT-ID.apps.googleusercontent.com";
  return com.google.android.gms.auth.api.signin.GoogleSignIn.getClient(this,
      new com.google.android.gms.auth.api.signin.GoogleSignInOptions.Builder(
          com.google.android.gms.auth.api.signin.GoogleSignInOptions.DEFAULT_SIGN_IN)
          .requestIdToken(CLIENT_ID).requestEmail().build());
}

@Override public void onActivityResult(int req, int res, android.content.Intent data) {
  super.onActivityResult(req, res, data);
  if (req != 9) return;
  try {
    String token = com.google.android.gms.auth.api.signin.GoogleSignIn.getSignedInAccountFromIntent(data)
        .getResult(com.google.android.gms.common.api.ApiException.class).getIdToken();
    webview1.loadUrl("javascript:nativeLogin(" + org.json.JSONObject.quote(token) + ")");
  } catch (Exception e) {
    android.util.Log.e("SVC", "sign in", e);
    android.widget.Toast.makeText(this, "Google sign-in failed: " + e.getMessage(), 1).show();
  }
}

private void wake(boolean on) {
  int flags = 128; // keep screen on
  if (android.os.Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(on); setTurnScreenOn(on); }
  else flags |= 524288 | 2097152; // show when locked, turn screen on
  if (on) getWindow().addFlags(flags); else getWindow().clearFlags(flags);
}

private android.app.PendingIntent action(String a, int id) {
  android.content.Intent i = new android.content.Intent(this, MainActivity.class);
  i.setAction(a);
  i.addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP | android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP);
  return android.app.PendingIntent.getActivity(this, id, i,
      android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE);
}

private void showCall(String name, String kind) {
  wake(true);
  android.app.NotificationManager m = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
  android.app.Notification.Builder b;
  if (android.os.Build.VERSION.SDK_INT >= 26) {
    android.app.NotificationChannel c = new android.app.NotificationChannel("calls", "Calls", 4);
    c.enableVibration(true);
    c.setSound(android.media.RingtoneManager.getDefaultUri(1),
        new android.media.AudioAttributes.Builder().setUsage(6).build());
    m.createNotificationChannel(c);
    b = new android.app.Notification.Builder(this, "calls");
  } else {
    b = new android.app.Notification.Builder(this).setDefaults(-1).setPriority(1);
  }
  b.setSmallIcon(android.R.drawable.sym_call_incoming).setContentTitle(name).setContentText(kind)
   .setCategory("call").setVisibility(1).setAutoCancel(true)
   .setContentIntent(action("open", 1)).setFullScreenIntent(action("open", 1), true)
   .addAction(android.R.drawable.sym_action_call, "Accept", action("accept", 2))
   .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Decline", action("decline", 3));
  m.notify(7, b.build());
}

@Override protected void onDestroy() {
  webview1.destroy();
  super.onDestroy();
}

@Override public void onNewIntent(android.content.Intent i) {
  super.onNewIntent(i);
  if ("accept".equals(i.getAction())) webview1.loadUrl("javascript:answer(true)");
  if ("decline".equals(i.getAction())) webview1.loadUrl("javascript:answer(false)");
```

## Notes
- Android 14+: you may need to allow full-screen notifications in the app's settings.
- Ringing works only while the app is still running. A closed app needs FCM and a server.
