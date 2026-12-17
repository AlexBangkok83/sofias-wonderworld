package io.github.alexbangkok83.sofiasvillage;

import android.app.Activity;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.DisplayCutout;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Sofia's Village as an Android app: the whole app is this one screen.
 *
 * The game itself is the web build, copied into the app's assets/www by
 * scripts/build-android.mjs, running in a WebView. Nothing is downloaded:
 * the page is served from the app's own files at a made-up https address,
 * so it plays with no connection at all and saves stay on the phone.
 *
 * What the app adds around the page:
 *   - full screen, kept clear of the camera cutout;
 *   - the back button steps back out of whatever is open in the game
 *     (window.__sofiaBack in src/main.js), and leaves the app from the pause
 *     menu or the title screen;
 *   - villager voices: the WebView has no speech of its own, so the phone's
 *     text-to-speech is lent to the page as window.SofiaApp
 *     (src/npc/native-speech.js);
 *   - turning the phone resizes the game instead of restarting it
 *     (configChanges in AndroidManifest.xml).
 */
public class MainActivity extends Activity {

    /**
     * Where the game is served from. Android sets this name aside for apps
     * serving their own files, so it never reaches the internet: every
     * request to it is answered from assets/www below.
     */
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/index.html";
    static final int BACKGROUND = 0xff1b1622;

    private FrameLayout root;
    private WebView web;
    private Speech speech;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        speech = new Speech();

        root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        setContentView(root);
        keepClearOfCameraCutout();
        goFullScreen();
        listenForBack();
        startGame();
    }

    private void startGame() {
        web = new WebView(this);
        web.setBackgroundColor(BACKGROUND);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // The game sizes its own text to the screen; the phone's font-size
        // setting would make it overflow its buttons.
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        web.setWebViewClient(new GameClient());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "SofiaApp");

        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        web.loadUrl(START);
    }

    // ------------------------------------------------------------------
    // Serving the game from the app's own files
    // ------------------------------------------------------------------

    private final class GameClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            // The game has no reason to go online, so nothing else is let out.
            if (!HOST.equals(url.getHost())) return notFound();
            String path = url.getPath();
            if (path == null || path.isEmpty() || path.equals("/")) path = "/index.html";
            try {
                InputStream data = getAssets().open("www" + path);
                return new WebResourceResponse(mimeType(path), encoding(path), 200, "OK", headers(), data);
            } catch (IOException missing) {
                return notFound();
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // Stay on the game; there are no links out of it.
            return !HOST.equals(request.getUrl().getHost());
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The page crashed, or Android reclaimed its memory while the app
            // was in the background. Open the game again (her save is on the
            // phone) rather than letting the whole app close.
            root.removeView(web);
            web.destroy();
            startGame();
            return true;
        }
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers(),
                new ByteArrayInputStream(new byte[0]));
    }

    private static Map<String, String> headers() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache");
        return headers;
    }

    private static String mimeType(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        return "application/octet-stream";
    }

    private static String encoding(String path) {
        String type = mimeType(path);
        return type.startsWith("text/") || type.contains("json") || type.contains("svg") ? "utf-8" : null;
    }

    // ------------------------------------------------------------------
    // Full screen
    // ------------------------------------------------------------------

    @SuppressWarnings("deprecation")
    private void goFullScreen() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.systemBars());
                // A swipe from the edge shows the bars for a moment, on top.
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    /**
     * Fill the whole screen, but keep the game itself out from under a camera
     * notch or hole: that strip is left in the game's background colour.
     */
    @SuppressWarnings("deprecation")
    private void keepClearOfCameraCutout() {
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams attrs = getWindow().getAttributes();
            attrs.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attrs);
        }
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                int left = 0, top = 0, right = 0, bottom = 0;
                if (Build.VERSION.SDK_INT >= 28) {
                    DisplayCutout cutout = insets.getDisplayCutout();
                    if (cutout != null) {
                        left = cutout.getSafeInsetLeft();
                        top = cutout.getSafeInsetTop();
                        right = cutout.getSafeInsetRight();
                        bottom = cutout.getSafeInsetBottom();
                    }
                }
                view.setPadding(left, top, right, bottom);
                return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) goFullScreen();
    }

    // ------------------------------------------------------------------
    // The back button
    // ------------------------------------------------------------------

    private void listenForBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    new OnBackInvokedCallback() {
                        @Override
                        public void onBackInvoked() {
                            stepBack();
                        }
                    });
        }
    }

    /** Android 12 and older. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        stepBack();
    }

    /** Let the game close whatever is open; if nothing was, leave the app. */
    private void stepBack() {
        web.evaluateJavascript("window.__sofiaBack ? window.__sofiaBack() : false",
                new android.webkit.ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String handled) {
                        // The game stays as she left it; coming back opens it there.
                        if (!"true".equals(handled)) moveTaskToBack(true);
                    }
                });
    }

    // ------------------------------------------------------------------
    // Pausing
    // ------------------------------------------------------------------

    @Override
    protected void onPause() {
        // Hides the page, which is when the game saves (src/main.js).
        speech.stop();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        goFullScreen();
    }

    @Override
    protected void onDestroy() {
        speech.shutdown();
        web.destroy();
        super.onDestroy();
    }

    // ------------------------------------------------------------------
    // Villager voices
    // ------------------------------------------------------------------

    /** What the page sees as window.SofiaApp. Called from the page's thread. */
    private final class Bridge {
        @JavascriptInterface
        public void speak(String text, float pitch, float rate, String id) {
            speech.say(text, pitch, rate, id);
        }

        @JavascriptInterface
        public void stopSpeaking() {
            speech.stop();
        }
    }

    /** Tell the page a line has finished (or was cut off, or couldn't be said). */
    private void lineFinished(final String id) {
        if (id == null) return;
        final String script = "window.__sofiaSpeechDone && window.__sofiaSpeechDone(" + JSONObject.quote(id) + ")";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (web != null) web.evaluateJavascript(script, null);
            }
        });
    }

    /** The phone's text-to-speech, in English whatever language the phone is set to. */
    private final class Speech implements TextToSpeech.OnInitListener {
        private final TextToSpeech tts;
        private volatile boolean ready;

        Speech() {
            tts = new TextToSpeech(MainActivity.this, this);
        }

        @Override
        public void onInit(int status) {
            if (status != TextToSpeech.SUCCESS) return;
            int result = tts.setLanguage(Locale.US);
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.ENGLISH);
            }
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {
                }

                @Override
                public void onDone(String id) {
                    lineFinished(id);
                }

                @Override
                @SuppressWarnings("deprecation")
                public void onError(String id) {
                    lineFinished(id);
                }

                @Override
                public void onError(String id, int code) {
                    lineFinished(id);
                }

                @Override
                public void onStop(String id, boolean interrupted) {
                    lineFinished(id);
                }
            });
            ready = true;
        }

        void say(String text, float pitch, float rate, String id) {
            if (!ready) {
                lineFinished(id);
                return;
            }
            tts.setPitch(pitch);
            tts.setSpeechRate(rate);
            if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) lineFinished(id);
        }

        void stop() {
            if (ready) tts.stop();
        }

        void shutdown() {
            ready = false;
            tts.shutdown();
        }
    }
}
