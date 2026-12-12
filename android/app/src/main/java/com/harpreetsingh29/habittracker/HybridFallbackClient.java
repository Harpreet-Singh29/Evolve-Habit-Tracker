package com.harpreetsingh29.habittracker;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.util.Log;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.net.http.SslError;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Hybrid WebView client.
 *
 * LIVE mode: behave exactly like Capacitor's BridgeWebViewClient (the live
 * Vercel origin is loaded by the WebView's network stack).
 *
 * OFFLINE_FALLBACK mode: requests for the locked origin are served from the
 * bundled web copy in assets/public instead of the network — under the SAME
 * origin, so localStorage (habits etc.) is shared with the live app and no
 * data is stranded. Everything else (plugin file URLs such as
 * convertFileSrc media, external links) is delegated to the superclass,
 * i.e. Capacitor's own handling, unchanged.
 *
 * Mode is locked per launch (set at startup from connectivity, or switched
 * once by a main-frame load failure) so a page never mixes bundled HTML with
 * live JS. See MainActivity for mode selection and the bridge surface.
 */
public class HybridFallbackClient extends BridgeWebViewClient {

    private static final String TAG = "EvolveHybridClient";

    public enum Mode { LIVE, OFFLINE_FALLBACK }

    public interface Listener {
        String getLiveUrl();
        void onFallbackActivated();
        void onLoadFailed();
    }

    private final Context context;
    private final Listener listener;
    private final String lockedHost;
    private volatile Mode mode;
    private volatile boolean fallbackAttempted = false;

    public HybridFallbackClient(Context context, Bridge bridge, Listener listener, Mode initialMode, String lockedHost) {
        super(bridge);
        this.context = context.getApplicationContext();
        this.listener = listener;
        this.mode = initialMode;
        this.lockedHost = lockedHost;
    }

    public Mode getMode() {
        return mode;
    }

    public boolean isOfflineFallback() {
        return mode == Mode.OFFLINE_FALLBACK;
    }

    /** Reset for an explicit retry: fresh fallback budget, mode from connectivity. */
    public void resetForRetry(boolean online) {
        fallbackAttempted = false;
        mode = online ? Mode.LIVE : Mode.OFFLINE_FALLBACK;
    }

    public void setMode(Mode newMode) {
        mode = newMode;
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (mode == Mode.OFFLINE_FALLBACK && shouldServeFromBundle(request)) {
            WebResourceResponse response = serveFromBundle(request);
            if (response != null) {
                return response;
            }
            // Bundle miss: navigations get the SPA index; sub-resources
            // delegate to Capacitor's local server (it owns any non-bundle
            // routes like _capacitor_file_) instead of a hard 404.
            if (request.isForMainFrame()) {
                return serveIndex();
            }
            return super.shouldInterceptRequest(view, request);
        }
        return super.shouldInterceptRequest(view, request);
    }

    private boolean shouldServeFromBundle(WebResourceRequest request) {
        if (request == null || request.getUrl() == null) return false;
        if (!"GET".equalsIgnoreCase(request.getMethod())) return false;
        // Capacitor internal proxy routes (_capacitor_file_ etc.) carry
        // native files (e.g. Kick Starter media) at the app origin — they
        // are NOT bundle assets and must be handled by Capacitor's local
        // server (super). Intercepting them here caused a hard 404 for
        // media in offline mode.
        String path = request.getUrl().getPath();
        if (path != null && (path.startsWith(Bridge.CAPACITOR_FILE_START)
                || path.startsWith(Bridge.CAPACITOR_CONTENT_START)
                || path.startsWith(Bridge.CAPACITOR_HTTP_INTERCEPTOR_START))) {
            return false;
        }
        // Range requests (media) are never bundle assets; let Capacitor deal.
        Map<String, String> headers = request.getRequestHeaders();
        if (headers != null && headers.containsKey("Range")) return false;
        return lockedHost.equalsIgnoreCase(request.getUrl().getHost());
    }

    private WebResourceResponse serveFromBundle(WebResourceRequest request) {
        String path = normalizePath(request.getUrl().getPath());
        if (path == null) return notFound();
        if ("/".equals(path) || isSpaRoute(path)) {
            return serveIndex();
        }
        try {
            return openAsset(path);
        } catch (IOException e) {
            Log.w(TAG, "Bundle asset missing: " + path);
            return null;
        }
    }

    /** Navigation requests without a file extension are SPA routes -> index. */
    private boolean isSpaRoute(String path) {
        String last = path.substring(path.lastIndexOf('/') + 1);
        return !last.contains(".");
    }

    private WebResourceResponse serveIndex() {
        try {
            return openAsset("/index.html");
        } catch (IOException e) {
            Log.e(TAG, "Bundled index.html missing — bundle not generated? Run npm run cap:sync");
            return notFound();
        }
    }

    private WebResourceResponse openAsset(String path) throws IOException {
        AssetManager assets = context.getAssets();
        InputStream stream = assets.open("public" + path, AssetManager.ACCESS_STREAMING);
        WebResourceResponse response = new WebResourceResponse(mimeTypeFor(path), "UTF-8", stream);
        Map<String, String> headers = new HashMap<>();
        if (path.startsWith("/assets/")) {
            headers.put("Cache-Control", "public, max-age=31536000, immutable");
        } else {
            headers.put("Cache-Control", "no-cache");
        }
        response.setResponseHeaders(headers);
        return response;
    }

    private WebResourceResponse notFound() {
        WebResourceResponse response = new WebResourceResponse(
                "text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
        response.setStatusCodeAndReasonPhrase(404, "Not Found");
        return response;
    }

    /**
     * Collapse "." / empty segments and reject traversal. Returns null for
     * absolute/traversal attempts that escape the bundle root.
     */
    private String normalizePath(String rawPath) {
        if (rawPath == null || rawPath.isEmpty()) return "/";
        StringBuilder out = new StringBuilder();
        for (String segment : rawPath.split("/")) {
            if (segment.isEmpty() || ".".equals(segment)) continue;
            if ("..".equals(segment)) return null;
            out.append('/').append(segment);
        }
        return out.length() == 0 ? "/" : out.toString();
    }

    private String mimeTypeFor(String path) {
        String last = path.substring(path.lastIndexOf('/') + 1);
        int dot = last.lastIndexOf('.');
        String ext = dot >= 0 ? last.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        String mime = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (mime != null) return mime;
        switch (ext) {
            case "js": return "text/javascript";
            case "html": return "text/html";
            case "css": return "text/css";
            case "json": case "webmanifest": return "application/json";
            case "svg": return "image/svg+xml";
            default: return "application/octet-stream";
        }
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        boolean isMain = request != null && request.isForMainFrame();
        if (isMain && mode == Mode.LIVE && !fallbackAttempted && isNetworkError(error.getErrorCode())) {
            activateFallback(view, request.getUrl().toString());
            return;
        }
        if (isMain && mode == Mode.OFFLINE_FALLBACK) {
            listener.onLoadFailed();
            return;
        }
        super.onReceivedError(view, request, error);
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        boolean isMain = request != null && request.isForMainFrame();
        int status = errorResponse != null ? errorResponse.getStatusCode() : 0;
        if (isMain && mode == Mode.LIVE && !fallbackAttempted && status >= 500) {
            activateFallback(view, request.getUrl().toString());
            return;
        }
        if (isMain && mode == Mode.OFFLINE_FALLBACK && status >= 400) {
            listener.onLoadFailed();
            return;
        }
        super.onReceivedHttpError(view, request, errorResponse);
    }

    @Override
    public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
        // Never proceed, and never mask a certificate problem by silently
        // falling back: cancel and surface the load-error overlay instead.
        Log.e(TAG, "SSL error, cancelling: " + (error != null ? error.getUrl() : "?"));
        handler.cancel();
        listener.onLoadFailed();
    }

    private void activateFallback(WebView view, String url) {
        fallbackAttempted = true;
        mode = Mode.OFFLINE_FALLBACK;
        Log.i(TAG, "Live load failed — activating bundled offline fallback");
        listener.onFallbackActivated();
        view.loadUrl(url);
    }

    private boolean isNetworkError(int code) {
        return code == WebViewClient.ERROR_HOST_LOOKUP
                || code == WebViewClient.ERROR_CONNECT
                || code == WebViewClient.ERROR_IO
                || code == WebViewClient.ERROR_TIMEOUT;
    }
}
