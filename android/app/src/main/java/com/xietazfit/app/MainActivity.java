package com.xietazfit.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.print.PrintManager;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileInputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Xietaz Fit para Android: o app web inteiro vai dentro do APK (assets/www) e roda offline.
 *
 * IMPORTANTE: os dados (localStorage e IndexedDB) ficam guardados pela origem
 * https://appassets.androidplatform.net. NUNCA mudar APP_URL, o domínio ou o applicationId,
 * senão o app "perde" todos os dados, como acontece ao renomear as chaves de armazenamento.
 */
public class MainActivity extends Activity {
    private static final String APP_URL = "https://" + WebViewAssetLoader.DEFAULT_DOMAIN + "/www/index.html";
    private static final int REQ_FILE = 1;
    private static final int COLOR_LIGHT = Color.parseColor("#F5F7F4");
    private static final int COLOR_DARK = Color.parseColor("#0D120F");

    private static final int REQ_NOTIF = 2;
    private static final long UPDATE_EVERY_MS = 30 * 60_000L;
    private static final long BOOT_TIMEOUT_MS = 15_000L;

    private WebView webView;
    private FrameLayout root;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;

    // Atualização do app web (ver WebUpdater)
    private WebUpdater updater;
    private int bundledVersion;
    private volatile int activeVersion;
    private volatile boolean useDownloaded;
    private volatile boolean bootConfirmed;
    private volatile int pendingVersion;
    private int bootGeneration;
    private long lastUpdateCheck;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Desenha atrás das barras do sistema e aplica as margens à mão (igual em todas as versões do Android)
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        root = new FrameLayout(this);
        root.setBackgroundColor(COLOR_LIGHT);
        webView = new WebView(this);
        webView.setBackgroundColor(COLOR_LIGHT);
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsetsCompat.CONSUMED;
        });
        applyBarColors(false);
        RestAlarm.ensureChannels(this);

        // Versão do app web: a do APK ou uma baixada mais nova (que ainda não falhou)
        updater = new WebUpdater(new File(getFilesDir(), "web"), WebUpdater.BASE_URL);
        bundledVersion = readBundledVersion();
        int downloaded = updater.installedVersion();
        if (downloaded > bundledVersion && downloaded != updater.badVersion()) {
            useDownloaded = true;
            activeVersion = downloaded;
        } else {
            if (downloaded > 0) updater.clear(); // o APK instalado já é igual ou mais novo
            activeVersion = bundledVersion;
        }

        final WebViewAssetLoader.AssetsPathHandler assets = new WebViewAssetLoader.AssetsPathHandler(this);
        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/www/", path -> {
                    if (useDownloaded && "index.html".equals(path)) {
                        try {
                            return new WebResourceResponse("text/html", "utf-8", new FileInputStream(updater.indexFile()));
                        } catch (Exception e) {
                            useDownloaded = false;
                            activeVersion = bundledVersion;
                        }
                    }
                    return assets.handle("www/" + path);
                })
                .build();

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new Bridge(), "XietazAndroid");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                // Versão baixada: se o app não confirmar que abriu, volta para a do APK
                if (!useDownloaded || bootConfirmed) return;
                final int gen = ++bootGeneration;
                final int tried = activeVersion;
                ui.postDelayed(() -> {
                    if (gen != bootGeneration || bootConfirmed || !useDownloaded) return;
                    updater.markBad(tried);
                    useDownloaded = false;
                    activeVersion = bundledVersion;
                    Toast.makeText(MainActivity.this, "A versão " + tried + " não abriu direito. Voltei para a versão " + bundledVersion + ".", Toast.LENGTH_LONG).show();
                    webView.reload();
                }, BOOT_TIMEOUT_MS);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if (WebViewAssetLoader.DEFAULT_DOMAIN.equals(u.getHost())) return false;
                // Links externos abrem no navegador
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) {}
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                return openFileChooser(params);
            }
        });

        if (savedInstanceState != null) webView.restoreState(savedInstanceState);
        else webView.loadUrl(APP_URL);
    }

    private boolean openFileChooser(WebChromeClient.FileChooserParams params) {
        boolean images = false;
        for (String t : params.getAcceptTypes()) if (t != null && t.startsWith("image")) images = true;
        cameraUri = null;
        Intent intent;
        if (images && params.isCaptureEnabled()) {
            // <input capture="environment">: abre a câmera direto
            try {
                File dir = new File(getCacheDir(), "camera");
                dir.mkdirs();
                File photo = new File(dir, "foto-" + System.currentTimeMillis() + ".jpg");
                cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".files", photo);
                intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception e) {
                cameraUri = null;
                intent = null;
            }
            if (intent != null) {
                try { startActivityForResult(intent, REQ_FILE); return true; } catch (ActivityNotFoundException ignored) { cameraUri = null; }
            }
        }
        intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(images ? "image/*" : "*/*");
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        try {
            startActivityForResult(Intent.createChooser(intent, "Escolher arquivo"), REQ_FILE);
            return true;
        } catch (ActivityNotFoundException e) {
            fileCallback = null;
            return false;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQ_FILE || fileCallback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK) {
            if (cameraUri != null) {
                result = new Uri[]{cameraUri};
            } else if (data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    List<Uri> list = new ArrayList<>();
                    for (int i = 0; i < clip.getItemCount(); i++) list.add(clip.getItemAt(i).getUri());
                    result = list.toArray(new Uri[0]);
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
        }
        fileCallback.onReceiveValue(result);
        fileCallback = null;
        cameraUri = null;
    }

    private void applyBarColors(boolean dark) {
        int c = dark ? COLOR_DARK : COLOR_LIGHT;
        root.setBackgroundColor(c);
        webView.setBackgroundColor(c);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
        }
        WindowInsetsControllerCompat ctl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        ctl.setAppearanceLightStatusBars(!dark);
        ctl.setAppearanceLightNavigationBars(!dark);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        webView.evaluateJavascript("window.__xietazBack ? window.__xietazBack() : false", value -> {
            if (!"true".equals(value)) moveTaskToBack(true);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        RestAlarm.appInForeground = true;
        RestAlarm.cancelNotifications(this);
        applyPendingVersion();
        checkForUpdate();
    }

    @Override
    protected void onDestroy() {
        worker.shutdownNow();
        super.onDestroy();
    }

    // ---------- Atualização do app web ----------
    @SuppressWarnings("deprecation")
    private int readBundledVersion() {
        try {
            if (Build.VERSION.SDK_INT >= 28) return (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    private void checkForUpdate() {
        long now = System.currentTimeMillis();
        if (now - lastUpdateCheck < UPDATE_EVERY_MS) return;
        lastUpdateCheck = now;
        worker.execute(() -> {
            try {
                int v = updater.checkAndDownload(Math.max(activeVersion, pendingVersion));
                if (v > 0) {
                    pendingVersion = v;
                    ui.post(() -> jsToast("Versão " + v + " baixada. Ela entra na próxima vez que você abrir o app fora de um treino."));
                }
            } catch (Exception ignored) {
                // sem internet ou site fora do ar: tenta de novo mais tarde
            }
        });
    }

    /** Troca para a versão baixada ao voltar ao app, se não houver treino em andamento. */
    private void applyPendingVersion() {
        final int v = pendingVersion;
        if (v <= activeVersion || v != updater.installedVersion()) return;
        webView.evaluateJavascript("(typeof activeSession !== 'undefined' && activeSession) ? 'treino' : 'livre'", r -> {
            if (!"\"livre\"".equals(r)) return;
            useDownloaded = true;
            activeVersion = v;
            bootConfirmed = false;
            webView.reload();
        });
    }

    private void jsToast(String msg) {
        String js = "typeof showToast === 'function' && showToast(" + org.json.JSONObject.quote(msg) + ")";
        webView.evaluateJavascript(js, null);
    }

    // ---------- Permissões do alarme do descanso ----------
    private boolean restSetupMissing() {
        boolean notif = Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        boolean battery = pm == null || pm.isIgnoringBatteryOptimizations(getPackageName());
        return !notif || !battery || !RestAlarm.canExact(this);
    }

    private void showRestSetup(boolean fromButton) {
        if (!restSetupMissing()) {
            if (fromButton) toast("Tudo certo: o alarme do descanso já está liberado.");
            return;
        }
        getSharedPreferences("app", MODE_PRIVATE).edit().putBoolean("restSetupAsked", true).apply();
        new AlertDialog.Builder(this)
                .setTitle("Alarme do descanso")
                .setMessage("Para o fim do descanso tocar com a tela apagada, o Android precisa de:\n\n"
                        + "1. Notificações: mostram a contagem e o aviso de fim, com +30s e Pular.\n"
                        + "2. Bateria sem restrição: impede que o celular coloque o app para dormir.\n\n"
                        + "O som toca no volume de ALARME, mesmo no modo vibrar.")
                .setPositiveButton("Configurar", (d, w) -> restSetupStep())
                .setNegativeButton("Agora não", null)
                .show();
    }

    private void restSetupStep() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
            return;
        }
        try {
            if (!RestAlarm.canExact(this) && Build.VERSION.SDK_INT >= 31) {
                startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName())));
                return;
            }
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                @SuppressWarnings("BatteryLife")
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()));
                startActivity(i);
            }
        } catch (ActivityNotFoundException e) {
            toast("Abra Configurações > Apps > Xietaz Fit > Bateria e escolha \"Sem restrições\".");
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIF) restSetupStep();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        RestAlarm.appInForeground = false;
        RestAlarm.showCountdown(this); // contagem na notificação enquanto o app está fora da tela
        // Garante que o localStorage vá para o disco se o sistema fechar o app
        android.webkit.CookieManager.getInstance().flush();
    }

    private File writeCacheFile(String folder, String name, byte[] bytes) throws Exception {
        File dir = new File(getCacheDir(), folder);
        dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        File f = new File(dir, safeName(name));
        try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
        return f;
    }

    private static final String AUTO_BACKUP_DIR = "Download/Xietaz Fit/";
    private static final int AUTO_BACKUP_KEEP = 7;

    private static String safeName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        return n.isEmpty() ? "arquivo" : n;
    }

    private void shareUri(Uri uri, String mime, String text) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(mime);
        send.putExtra(Intent.EXTRA_STREAM, uri);
        if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, "Compartilhar");
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivity(chooser);
    }

    /** Funções chamadas pelo android-bridge.js */
    private class Bridge {
        @JavascriptInterface
        public void shareFile(String name, String mime, String base64, String text) {
            runOnUiThread(() -> {
                try {
                    File f = writeCacheFile("share", name, Base64.decode(base64, Base64.DEFAULT));
                    shareUri(FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f), mime, text);
                } catch (Exception e) {
                    toast("Não foi possível compartilhar.");
                }
            });
        }

        @JavascriptInterface
        public void shareText(String title, String text) {
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_SUBJECT, title);
                send.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(send, "Compartilhar"));
            });
        }

        @JavascriptInterface
        public void saveFile(String name, String mime, String base64) {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 29) {
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.Downloads.DISPLAY_NAME, safeName(name));
                        v.put(MediaStore.Downloads.MIME_TYPE, mime);
                        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                        if (uri == null) throw new IllegalStateException();
                        try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(bytes); }
                        toast("Salvo em Downloads: " + safeName(name));
                    } else {
                        // Android 9 ou anterior: entrega pela folha de compartilhamento
                        File f = writeCacheFile("share", name, bytes);
                        shareUri(FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f), mime, "");
                    }
                } catch (Exception e) {
                    toast("Não foi possível salvar o arquivo.");
                }
            });
        }

        @JavascriptInterface
        public void print(String title) {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (pm != null) pm.print(title, webView.createPrintDocumentAdapter(title), null);
            });
        }

        @JavascriptInterface
        public void copyText(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Xietaz Fit", text));
            });
        }

        @JavascriptInterface
        public void toast(String msg) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show());
        }

        // ----- Alarme do descanso -----
        @JavascriptInterface
        public int scheduleRest(double endAt, String label, boolean sound) {
            int seq = RestAlarm.schedule(MainActivity.this, (long) endAt, label, sound);
            if (!getSharedPreferences("app", MODE_PRIVATE).getBoolean("restSetupAsked", false) && restSetupMissing()) {
                runOnUiThread(() -> showRestSetup(false));
            }
            return seq;
        }

        @JavascriptInterface
        public int cancelRest() { return RestAlarm.cancel(MainActivity.this); }

        @JavascriptInterface
        public String restState() { return RestAlarm.stateJson(MainActivity.this); }

        @JavascriptInterface
        public void openRestSetup() { runOnUiThread(() -> showRestSetup(true)); }

        // ----- Atualização -----
        @JavascriptInterface
        public void bootOk() { bootConfirmed = true; }

        @JavascriptInterface
        public int appVersion() { return activeVersion; }

        @JavascriptInterface
        public void setDark(boolean dark) {
            runOnUiThread(() -> applyBarColors(dark));
        }

        // Backup automático: grava o JSON em Downloads/Xietaz Fit, sem perguntar.
        // Mesmo nome no mesmo dia: sobrescreve. Mantém os 7 mais recentes feitos por este app.
        // Retorna "ok" ou o motivo da falha.
        @JavascriptInterface
        public String autoBackup(String name, String json) {
            if (Build.VERSION.SDK_INT < 29) return "android-antigo";
            try {
                String file = safeName(name);
                byte[] bytes = json.getBytes(java.nio.charset.StandardCharsets.UTF_8);
                Uri col = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                String[] proj = { MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME };
                String sel = MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + " LIKE ?";
                String[] args = { AUTO_BACKUP_DIR, "xietaz-fit-auto-%" };
                Uri target = null;
                try (Cursor c = getContentResolver().query(col, proj, sel, args, null)) {
                    while (c != null && c.moveToNext()) {
                        if (file.equals(c.getString(1))) { target = android.content.ContentUris.withAppendedId(col, c.getLong(0)); break; }
                    }
                }
                if (target == null) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, file);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, AUTO_BACKUP_DIR);
                    target = getContentResolver().insert(col, v);
                    if (target == null) return "sem-acesso";
                }
                try (OutputStream out = getContentResolver().openOutputStream(target, "wt")) { out.write(bytes); }
                // Apaga os mais antigos (só os que este app criou: são os únicos que ele enxerga)
                try (Cursor c = getContentResolver().query(col, proj, sel, args, MediaStore.MediaColumns.DISPLAY_NAME + " DESC")) {
                    int i = 0;
                    while (c != null && c.moveToNext()) {
                        if (++i > AUTO_BACKUP_KEEP) getContentResolver().delete(android.content.ContentUris.withAppendedId(col, c.getLong(0)), null, null);
                    }
                }
                return "ok";
            } catch (Exception e) {
                return "erro";
            }
        }

        // Tela acesa durante o treino (o WebView não tem a Wake Lock API).
        // A flag só vale com o app na tela; ao sair dele, o Android apaga a tela normalmente.
        @JavascriptInterface
        public void keepScreenOn(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }
}
