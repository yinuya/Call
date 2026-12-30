# Camera permission fix for Sketchware Pro

The website now uses a shared camera helper for direct and group calls. It checks for HTTPS/WebView camera API support, retries with basic video constraints when a device rejects the requested resolution, and shows clearer permission/device errors.

## 1. AndroidManifest.xml

Add this inside the manifest element (not inside application):

```xml
<uses-permission android:name="android.permission.CAMERA" />
```

No microphone permission is needed because this app requests `audio: false`.

## 2. Sketchware Pro MainActivity

Add these imports:

```java
import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
```

Add this field inside `MainActivity`:

```java
private PermissionRequest pendingCameraRequest;
private static final int CAMERA_PERMISSION_REQUEST = 501;
```

After creating/initializing your WebView, but BEFORE `loadUrl(...)`, install this WebChromeClient. Replace `your-host.example` with the exact hostname where the HTTPS website is hosted (without https:// or path):

```java
webView.getSettings().setJavaScriptEnabled(true);
webView.getSettings().setMediaPlaybackRequiresUserGesture(false);

webView.setWebChromeClient(new WebChromeClient() {
    @Override
    public void onPermissionRequest(final PermissionRequest request) {
        runOnUiThread(() -> {
            boolean trustedHost = false;
            try {
                Uri uri = Uri.parse(request.getOrigin().toString());
                trustedHost = "https".equalsIgnoreCase(uri.getScheme())
                    && "your-host.example".equalsIgnoreCase(uri.getHost());
            } catch (Exception ignored) {}

            boolean asksForCamera = false;
            for (String resource : request.getResources()) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                    asksForCamera = true;
                }
            }

            if (!trustedHost || !asksForCamera) {
                request.deny();
                return;
            }

            if (checkSelfPermission(Manifest.permission.CAMERA)
                    == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[] {
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE
                });
            } else {
                pendingCameraRequest = request;
                requestPermissions(
                    new String[] { Manifest.permission.CAMERA },
                    CAMERA_PERMISSION_REQUEST
                );
            }
        });
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest request) {
        if (pendingCameraRequest == request) {
            pendingCameraRequest = null;
        }
    }
});
```

Then add this Activity callback inside `MainActivity`:

```java
@Override
public void onRequestPermissionsResult(
        int requestCode, String[] permissions, int[] grantResults) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);

    if (requestCode == CAMERA_PERMISSION_REQUEST) {
        PermissionRequest request = pendingCameraRequest;
        pendingCameraRequest = null;

        if (request != null) {
            if (grantResults.length > 0
                    && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[] {
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE
                });
            } else {
                request.deny();
            }
        }
    }
}
```

Keep your existing `AndroidCall` JavaScript bridge registration. Do not replace the `WebChromeClient` with a second one elsewhere, because calling `setWebChromeClient` again replaces the first client.

## 3. Test

1. Host the website on HTTPS. `http://` addresses (except localhost) cannot access the camera.
2. Install/rebuild the Android app with the CAMERA manifest permission.
3. Open the website and tap Call or Accept. When Android asks for Camera permission, choose Allow.
4. If permission was previously denied, open Android Settings → Apps → your app → Permissions → Camera → Allow, then reopen the call.
5. Close other apps using the camera and test again.

The WebView grant is limited to video capture from the exact HTTPS hostname you configure. This does not add microphone access.

## Important

If the site is hosted on a different domain, update `your-host.example` to that exact host. Do not use a wildcard or grant every WebView origin. The Java code is a Sketchware integration snippet; exact placement can vary with the generated Activity structure.
