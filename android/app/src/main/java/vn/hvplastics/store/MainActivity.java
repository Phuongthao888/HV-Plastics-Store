package vn.hvplastics.store;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Mở web bán hàng HV Plastics toàn màn hình. Web gọi window.HVNativePrinter.postMessage(...) để in:
 * app gửi lệnh thẳng tới máy in IP trong WiFi của cửa hàng (không cần Cầu nối in).
 * File tải về (Excel, ảnh hóa đơn…) được lưu vào Tải về và mở bảng chia sẻ (gửi Zalo, Drive…).
 */
public class MainActivity extends Activity {
    private static final int REQ_FILE = 41;

    /** Chạy trước mọi script của trang: báo cho web biết đang ở trong app và nối lệnh in sang Java. */
    private static final String BRIDGE_JS =
        "(function(){if(window.HVNativePrinter)return;var cbs={},seq=0;" +
        "window.__hvNative={done:function(id,err){var c=cbs[id];if(!c)return;delete cbs[id];" +
        "if(err)c.reject(new Error(err));else c.resolve(true);}};" +
        "window.HVNativePrinter={version:1,platform:'android',postMessage:function(msg){" +
        "return new Promise(function(res,rej){var id=String(++seq);cbs[id]={resolve:res,reject:rej};" +
        "HVAndroid.print(JSON.stringify(msg||{}),id);});}};})();";

    private WebView webView;
    private ProgressBar progress;
    private ValueCallback<Uri[]> fileCallback;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean documentStartScript;

    private Uri home() {
        return Uri.parse(BuildConfig.SERVER_URL);
    }

    private boolean night() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(night() ? Color.parseColor("#111111") : Color.WHITE);
        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setIndeterminate(false);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP);
        root.addView(progress, lp);
        setContentView(root);

        // Web chạy sát mép: chừa thanh trạng thái, thanh điều hướng và bàn phím bằng padding.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets b = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(getWindow(), root);
        bars.setAppearanceLightStatusBars(!night());
        bars.setAppearanceLightNavigationBars(!night());

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        s.setSupportMultipleWindows(false);
        s.setUserAgentString(s.getUserAgentString() + " HVPlasticsApp/1.0 Android");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new Bridge(), "HVAndroid");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(webView, BRIDGE_JS, Collections.singleton("*"));
            documentStartScript = true;
        }

        webView.setWebViewClient(new Client());
        webView.setWebChromeClient(new Chrome());
        webView.setDownloadListener((url, userAgent, disposition, mime, length) -> download(url, userAgent, disposition, mime));

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(home().toString());
        }
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        webView.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        webView.onPause();
        CookieManager.getInstance().flush(); // giữ đăng nhập khi tắt app
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onDestroy() {
        io.shutdown();
        webView.destroy();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    // ---------- Điều hướng ----------

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase();
            if (scheme.equals("about") || scheme.equals("blob") || scheme.equals("data") || scheme.equals("javascript")) return false;
            if ((scheme.equals("http") || scheme.equals("https")) && sameHost(url)) return false;
            // Trang khác (Google Sheet…), tel:, zalo:, mailto: … mở bằng app tương ứng.
            openExternal(url);
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            if (!documentStartScript) view.evaluateJavascript(BRIDGE_JS, null);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) showOffline();
        }
    }

    private boolean sameHost(Uri url) {
        String h = home().getHost();
        return h != null && h.equalsIgnoreCase(url.getHost());
    }

    private void openExternal(Uri url) {
        try {
            Intent i = "intent".equalsIgnoreCase(url.getScheme())
                ? Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME)
                : new Intent(Intent.ACTION_VIEW, url);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(i);
        } catch (Exception e) {
            toast("Không mở được liên kết này trên máy.");
        }
    }

    private void showOffline() {
        String url = home().toString();
        String bg = night() ? "#111" : "#fff";
        String fg = night() ? "#eee" : "#222";
        String html = "<!DOCTYPE html><html lang=\"vi\"><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><style>" +
            "body{font:16px sans-serif;margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;" +
            "justify-content:center;text-align:center;padding:24px;box-sizing:border-box;background:" + bg + ";color:" + fg + "}" +
            "a{display:inline-block;margin-top:18px;padding:12px 28px;border-radius:10px;background:" + fg + ";color:" + bg + ";" +
            "text-decoration:none;font-weight:600}</style></head><body><b>Không mở được trang bán hàng</b>" +
            "<p>Kiểm tra điện thoại đã có mạng. Máy chủ có thể đang khởi động, chờ khoảng 1 phút rồi thử lại.</p>" +
            "<a href=\"" + url + "\">Thử lại</a></body></html>";
        webView.loadDataWithBaseURL(url, html, "text/html", "utf-8", null);
    }

    // ---------- Thanh tải trang, chọn file ----------

    private final class Chrome extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int p) {
            progress.setProgress(p);
            progress.setVisibility(p >= 100 ? View.GONE : View.VISIBLE);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), REQ_FILE);
                return true;
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                toast("Máy không có ứng dụng chọn file.");
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE || fileCallback == null) return;
        fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
        fileCallback = null;
    }

    // ---------- Cầu nối JavaScript: in, lưu file ----------

    private final class Bridge {
        /** json: { host, port, data (base64) }. Xong gọi window.__hvNative.done(id, lỗi hoặc null). */
        @JavascriptInterface
        public void print(String json, String id) {
            io.execute(() -> {
                String err;
                try {
                    JSONObject o = new JSONObject(json);
                    String data = o.optString("data", "");
                    byte[] bytes = data.isEmpty() ? new byte[0] : Base64.decode(data, Base64.DEFAULT);
                    err = RawPrinter.send(o.optString("host", ""), o.optInt("port", 9100), bytes);
                } catch (Exception e) {
                    err = "Lệnh in không hợp lệ.";
                }
                String js = "window.__hvNative&&window.__hvNative.done(" + JSONObject.quote(id) + "," + (err == null ? "null" : JSONObject.quote(err)) + ")";
                main.post(() -> webView.evaluateJavascript(js, null));
            });
        }

        /** Web gọi khi tải file (Excel, ảnh…): lưu vào Tải về rồi mở bảng chia sẻ. */
        @JavascriptInterface
        public void saveFile(String name, String mime, String base64) {
            byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                main.post(() -> toast("File tải về bị lỗi."));
                return;
            }
            main.post(() -> saveAndShare(name, mime, bytes));
        }
    }

    private static String safeName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|]+", "-").trim();
        return n.isEmpty() ? "tai-ve" : n;
    }

    private void saveAndShare(String name, String mime, byte[] bytes) {
        String file = safeName(name);
        String type = mime;
        if (type == null || type.isEmpty()) {
            String ext = MimeTypeMap.getFileExtensionFromUrl(Uri.encode(file));
            type = ext == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase());
            if (type == null) type = "application/octet-stream";
        }
        boolean saved = saveToDownloads(file, type, bytes);
        try {
            File dir = new File(getCacheDir(), "shared");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            File f = new File(dir, file);
            try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(type);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(send, saved ? "Đã lưu vào Tải về. Gửi file qua…" : "Gửi file qua…"));
        } catch (Exception e) {
            toast(saved ? "Đã lưu " + file + " vào thư mục Tải về." : "Không lưu được file: " + e.getMessage());
        }
    }

    /** Android 10 trở lên: lưu vào thư mục Tải về chung (không cần xin quyền). Máy cũ hơn chỉ chia sẻ. */
    private boolean saveToDownloads(String name, String mime, byte[] bytes) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, mime);
            v.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return false;
            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                if (out == null) return false;
                out.write(bytes);
            }
            v.clear();
            v.put(MediaStore.Downloads.IS_PENDING, 0);
            getContentResolver().update(uri, v, null, null);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Link tải file thường (http/https, vd sao lưu dữ liệu): tải bằng trình quản lý tải xuống của Android. */
    private void download(String url, String userAgent, String disposition, String mime) {
        if (url.startsWith("blob:") || url.startsWith("data:")) {
            // Phòng khi trang tải file bằng blob mà không qua HVAndroid.saveFile.
            String js = "(function(){fetch(" + JSONObject.quote(url) + ").then(function(r){return r.blob()}).then(function(b){" +
                "var fr=new FileReader();fr.onload=function(){HVAndroid.saveFile('tai-ve',b.type||'',String(fr.result).split(',')[1]||'')};" +
                "fr.readAsDataURL(b)})})()";
            webView.evaluateJavascript(js, null);
            return;
        }
        try {
            String name = URLUtil.guessFileName(url, disposition, mime);
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null) req.addRequestHeader("Cookie", cookie);
            req.addRequestHeader("User-Agent", userAgent);
            req.setMimeType(mime);
            req.setTitle(name);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            else req.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            dm.enqueue(req);
            toast("Đang tải " + name + "…");
        } catch (Exception e) {
            toast("Không tải được file: " + e.getMessage());
        }
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_LONG).show();
    }
}
